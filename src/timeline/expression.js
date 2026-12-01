// -----------------------------------------------------------------------------
// Dialogic expressions, read the way Dialogic and Godot read them, to find the
// ones that fail in the game (silently: "<NOT FOUND>" in a text, false in a
// condition, nothing set by `set`).
// -----------------------------------------------------------------------------

// =============================================================================
// WHAT DIALOGIC DOES WITH AN EXPRESSION
// =============================================================================
// Modules/Core/subsystem_expression.gd execute_string():
//   1. `range(` `len(` `regex(` become Dialogic's own d_range / d_len / d_regex;
//   2. every innermost `{...}` is replaced by var_to_str() of its value
//      (`{chapter}` -> `2`, a text variable -> `"Bob"` WITH quotes; a `{...}`
//      that isn't a variable is itself evaluated: `{1+2}` -> `3`);
//   3. a whole string still wrapped in one `{...}` is unwrapped;
//   4. Godot's Expression parses it (the autoloads are its input names, the
//      expression subsystem its base instance) and executes it.
// A parse error or a failed execution (an int + a bool...) prints an error
// in the Output panel only, and gives the default (null / false).

/** Godot @GlobalScope constants usable in an Expression. */
const GLOBAL_CONSTANTS = new Set(['PI', 'TAU', 'INF', 'NAN']);

/** Godot's built-in types (constructors, and `Type.CONSTANT`). */
const BUILTIN_TYPES = new Set(['bool', 'int', 'float', 'String', 'StringName', 'NodePath', 'Vector2', 'Vector2i', 'Vector3', 'Vector3i', 'Vector4', 'Vector4i',
  'Rect2', 'Rect2i', 'Transform2D', 'Transform3D', 'Plane', 'Quaternion', 'AABB', 'Basis', 'Projection', 'Color', 'RID', 'Callable', 'Signal', 'Dictionary', 'Array',
  'PackedByteArray', 'PackedInt32Array', 'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array', 'PackedStringArray', 'PackedVector2Array',
  'PackedVector3Array', 'PackedColorArray', 'PackedVector4Array']);

// =============================================================================
// TOKENS
// =============================================================================

/**
 * @typedef {{kind: 'number' | 'string' | 'name' | 'op' | 'var' | 'end', text: string, start: number, end: number}} Token
 */

const OPERATORS = ['**', '==', '!=', '<=', '>=', '&&', '||', '<<', '>>', '+', '-', '*', '/', '%', '<', '>', '!', '~', '&', '|', '^', '(', ')', '[', ']', ',', '.', ':'];

/**
 * Split an expression into tokens. An innermost `{...}` is one `var` token
 * (what Dialogic replaces before Godot sees it).
 *
 * @param {string} source
 * @returns {{tokens: Token[], error: {message: string, start: number, end: number} | null}}
 */
function tokenize(source) {
  const tokens = [];
  let index = 0;
  while (index < source.length) {
    const char = source[index];
    if (/\s/.test(char)) { index++; continue; }
    if (char === '{') {
      // Dialogic replaces the INNERMOST braces first: a `{` holding more braces
      // is a nesting Godot would see as a dictionary (an error).
      let depth = 0;
      let close = -1;
      for (let at = index; at < source.length; at++) {
        if (source[at] === '{') { depth++; } else if (source[at] === '}') { depth--; if (depth === 0) { close = at; break; } }
      }
      if (close === -1) { return { tokens, error: { message: 'a "{" is never closed', start: index, end: index + 1 } }; }
      tokens.push({ kind: 'var', text: source.slice(index + 1, close), start: index, end: close + 1 });
      index = close + 1;
      continue;
    }
    if (char === '}') { return { tokens, error: { message: 'a "}" closes nothing', start: index, end: index + 1 } }; }
    if (char === '"' || char === "'") {
      let at = index + 1;
      while (at < source.length && source[at] !== char) { at += source[at] === '\\' ? 2 : 1; }
      if (at >= source.length) { return { tokens, error: { message: 'a text in quotes is never closed', start: index, end: source.length } }; }
      tokens.push({ kind: 'string', text: source.slice(index, at + 1), start: index, end: at + 1 });
      index = at + 1;
      continue;
    }
    // 12, 1.5, 5. (Godot reads "5." as 5.0), .5, 1e3, 0x1F, 0b101.
    const number = /^(?:0x[0-9A-Fa-f_]+|0b[01_]+|\d[\d_]*(?:\.(?![A-Za-z_])[\d_]*)?(?:[eE][+-]?\d+)?|\.\d[\d_]*(?:[eE][+-]?\d+)?)/.exec(source.slice(index));
    if (number && number[0] && /[\d]/.test(number[0][0] === '.' ? number[0][1] || '' : number[0][0])) {
      tokens.push({ kind: 'number', text: number[0], start: index, end: index + number[0].length });
      index += number[0].length;
      continue;
    }
    const name = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(index));
    if (name) {
      tokens.push({ kind: 'name', text: name[0], start: index, end: index + name[0].length });
      index += name[0].length;
      continue;
    }
    const operator = OPERATORS.find(candidate => source.startsWith(candidate, index));
    if (operator) {
      tokens.push({ kind: 'op', text: operator, start: index, end: index + operator.length });
      index += operator.length;
      continue;
    }
    if (char === '=') { return { tokens, error: { message: 'a single "=" (a comparison is "==")', start: index, end: index + 1 } }; }
    return { tokens, error: { message: `"${char}" can't be in an expression`, start: index, end: index + 1 } };
  }
  tokens.push({ kind: 'end', text: '', start: source.length, end: source.length });
  return { tokens, error: null };
}

// =============================================================================
// PARSING AND CHECKING
// =============================================================================

/**
 * @typedef {object} ExpressionContext
 * @property {(path: string) => (string | null | undefined)} variableType - a Dialogic variable's type ('int', 'float', 'bool', 'String'...), null when its type isn't known, undefined when it isn't a variable
 * @property {(name: string) => boolean} isAutoload
 * @property {(autoload: string, member: string) => (string | null | undefined)} autoloadMember - its kind, null when it has no such member, undefined when it can't be checked
 * @property {(autoload: string, enumName: string, value: string) => (boolean | undefined)} [enumHasValue] - whether an autoload's enum has this value, undefined when it isn't a known enum
 *
 * @typedef {{message: string, start: number, end: number, kind?: string}} ExpressionProblem
 */

/**
 * Check an expression the way Godot's Expression would run it after
 * Dialogic's replacements: syntax, names, and the operations Godot refuses
 * between known types (a number + a bool, a text + a number...).
 *
 * @param {string} source
 * @param {ExpressionContext} context
 * @returns {{problems: ExpressionProblem[], type: string}} type: what it gives ('int', 'bool', 'any'...)
 */
function checkExpression(source, context) {
  const problems = [];
  const { tokens, error } = tokenize(source);
  if (error) { return { problems: [error], type: 'any' }; }
  let position = 0;
  const peek = () => tokens[position];
  const next = () => tokens[position++];
  const isOp = (...texts) => peek().kind === 'op' && texts.includes(peek().text);
  const isWord = (...words) => peek().kind === 'name' && words.includes(peek().text);
  const fail = (message, token) => { throw { message, start: token.start, end: Math.max(token.end, token.start + 1) }; };
  const numeric = type => type === 'int' || type === 'float';

  /** Godot's verdict on `left op right` between known types (null: fine or unknown). */
  const arithmeticProblem = (operator, left, right) => {
    if (left === 'any' || right === 'any') { return null; }
    if (left === 'bool' || right === 'bool') { return `Godot can't use a bool with "${operator}" (true / false aren't numbers)`; }
    if (left === 'null' || right === 'null') { return `Godot can't use null with "${operator}"`; }
    if (operator === '%' && left === 'String') { return null; } // "%s" % value: formatting
    if (left === 'String' && right === 'String') { return operator === '+' ? null : `Godot can't use "${operator}" between two texts`; }
    if (left === 'String' || right === 'String') { return `Godot can't use "${operator}" between a text and a number (a text variable is replaced by its text in quotes)`; }
    return null;
  };
  const arithmeticType = (left, right) => (left === 'float' || right === 'float' ? 'float' : (left === 'int' && right === 'int' ? 'int' : (left === 'String' && right === 'String' ? 'String' : 'any')));

  const parseExpression = () => parseOr();
  const binary = (parseOperand, operators, combine) => () => {
    let left = parseOperand();
    while ((peek().kind === 'op' && operators.includes(peek().text)) || (peek().kind === 'name' && operators.includes(peek().text))) {
      const operator = next();
      const leftStart = left.start;
      const right = parseOperand();
      left = { type: combine(operator, left, right), start: leftStart, end: right.end };
    }
    return left;
  };
  const toBool = () => 'bool';
  const parseOr = () => binary(parseAnd, ['or', '||'], toBool)();
  const parseAnd = () => binary(parseNot, ['and', '&&'], toBool)();
  const parseNot = () => {
    if (isWord('not') || isOp('!')) { const operator = next(); const operand = parseNot(); return { type: 'bool', start: operator.start, end: operand.end }; }
    return parseComparison();
  };
  const parseComparison = () => binary(parseBitOr, ['==', '!=', '<', '>', '<=', '>=', 'in'], toBool)();
  const parseBitOr = () => binary(parseBitXor, ['|'], () => 'int')();
  const parseBitXor = () => binary(parseBitAnd, ['^'], () => 'int')();
  const parseBitAnd = () => binary(parseShift, ['&'], () => 'int')();
  const parseShift = () => binary(parseAdd, ['<<', '>>'], () => 'int')();
  const arithmetic = (operator, left, right) => {
    const problem = arithmeticProblem(operator.text, left.type, right.type);
    if (problem) { problems.push({ message: problem, start: left.start, end: right.end, kind: 'type' }); }
    return arithmeticType(left.type, right.type);
  };
  const parseAdd = () => binary(parseMultiply, ['+', '-'], arithmetic)();
  const parseMultiply = () => binary(parseUnary, ['*', '/', '%'], arithmetic)();
  const parseUnary = () => {
    if (isOp('-', '+', '~')) {
      const operator = next();
      const operand = parseUnary();
      if (operand.type === 'bool' || operand.type === 'String') { problems.push({ message: `Godot can't use "${operator.text}" on a ${operand.type === 'bool' ? 'bool' : 'text'}`, start: operator.start, end: operand.end, kind: 'type' }); }
      return { type: numeric(operand.type) ? operand.type : 'any', start: operator.start, end: operand.end };
    }
    return parsePower();
  };
  const parsePower = () => {
    const base = parsePostfix();
    if (isOp('**')) {
      const operator = next();
      const exponent = parseUnary();
      const problem = arithmeticProblem('**', base.type, exponent.type);
      if (problem) { problems.push({ message: problem, start: base.start, end: exponent.end, kind: 'type' }); }
      return { type: arithmeticType(base.type, exponent.type), start: base.start, end: exponent.end };
    }
    return base;
  };
  const parseArguments = () => {
    next(); // (
    if (!isOp(')')) {
      parseExpression();
      while (isOp(',')) { next(); parseExpression(); }
    }
    if (!isOp(')')) { fail(`a "(" is never closed (found ${describe(peek())})`, peek()); }
    return next();
  };
  const parsePostfix = () => {
    let value = parsePrimary();
    for (;;) {
      if (isOp('.')) {
        next();
        if (peek().kind !== 'name') { fail('a name is missing after "."', peek()); }
        const member = next();
        if (value.autoload && value.chain && value.chain.length === 1) {
          const kind = context.autoloadMember(value.autoload, member.text);
          if (kind === null) { problems.push({ message: `"${member.text}" is not a variable, constant, enum or function of the autoload ${value.autoload}`, start: member.start, end: member.end, kind: 'unknownMember' }); }
        } else if (value.autoload && value.chain && value.chain.length === 2 && context.enumHasValue) {
          // Global.State.IDLE: a value of the autoload's enum.
          if (context.enumHasValue(value.autoload, value.chain[1], member.text) === false) { problems.push({ message: `"${member.text}" is not a value of the enum ${value.autoload}.${value.chain[1]}`, start: member.start, end: member.end, kind: 'unknownMember' }); }
        }
        value = { type: 'any', start: value.start, end: member.end, autoload: value.autoload, chain: value.chain ? [...value.chain, member.text] : null };
      } else if (isOp('(')) {
        const close = parseArguments();
        value = { type: value.callType || 'any', start: value.start, end: close.end };
      } else if (isOp('[')) {
        next();
        parseExpression();
        if (!isOp(']')) { fail(`a "[" is never closed (found ${describe(peek())})`, peek()); }
        const close = next();
        value = { type: 'any', start: value.start, end: close.end };
      } else {
        return value;
      }
    }
  };
  const parsePrimary = () => {
    const token = peek();
    if (token.kind === 'number') { next(); return { type: /[.eE]/.test(token.text) && !/^0x/i.test(token.text) ? 'float' : 'int', start: token.start, end: token.end }; }
    if (token.kind === 'string') { next(); return { type: 'String', start: token.start, end: token.end }; }
    if (token.kind === 'var') {
      next();
      return { type: braceType(token, context, problems), start: token.start, end: token.end };
    }
    if (token.kind === 'name') {
      next();
      if (token.text === 'true' || token.text === 'false') { return { type: 'bool', start: token.start, end: token.end }; }
      if (token.text === 'null') { return { type: 'null', start: token.start, end: token.end }; }
      if (token.text === 'self') { return { type: 'any', start: token.start, end: token.end }; } // Dialogic's expression subsystem (the base instance)
      if (GLOBAL_CONSTANTS.has(token.text)) { return { type: 'float', start: token.start, end: token.end }; }
      if (context.isAutoload(token.text)) { return { type: 'any', start: token.start, end: token.end, autoload: token.text, chain: [token.text] }; }
      if (isOp('(')) {
        // A call: a Godot function (str, abs, randi_range...), a type's
        // constructor, or a method of Dialogic's expression subsystem.
        const callType = { str: 'String', int: 'int', float: 'float', bool: 'bool', d_len: 'int', len: 'int', randi: 'int', randi_range: 'int', randf: 'float', randf_range: 'float', regex: 'bool', d_regex: 'bool' }[token.text] || 'any';
        return { type: 'any', callType, start: token.start, end: token.end };
      }
      if (BUILTIN_TYPES.has(token.text)) { return { type: 'any', start: token.start, end: token.end }; }
      problems.push({ message: `"${token.text}" is not something Godot knows here: a Dialogic variable must be in braces ({${token.text}}), text in quotes ("${token.text}")`, start: token.start, end: token.end, kind: 'unknownName' });
      return { type: 'any', start: token.start, end: token.end };
    }
    if (isOp('(')) {
      const open = next();
      const inner = parseExpression();
      if (!isOp(')')) { fail(`a "(" is never closed (found ${describe(peek())})`, peek()); }
      const close = next();
      return { type: inner.type, start: open.start, end: close.end };
    }
    if (isOp('[')) {
      const open = next();
      if (!isOp(']')) {
        parseExpression();
        while (isOp(',')) { next(); if (isOp(']')) { break; } parseExpression(); }
      }
      if (!isOp(']')) { fail(`a "[" is never closed (found ${describe(peek())})`, peek()); }
      const close = next();
      return { type: 'Array', start: open.start, end: close.end };
    }
    if (token.kind === 'end') { fail('the expression ends where a value is expected', token); }
    return fail(`${describe(token)} where a value is expected`, token);
  };

  let type = 'any';
  try {
    if (peek().kind === 'end') { return { problems: [{ message: 'the expression is empty', start: 0, end: Math.max(1, source.length) }], type }; }
    type = parseExpression().type;
    if (peek().kind !== 'end') {
      const extra = peek();
      fail(extra.kind === 'name' || extra.kind === 'var' || extra.kind === 'number' || extra.kind === 'string'
        ? `${describe(extra)} follows a value with nothing between them (a missing operator, "and" / "or"?)`
        : `${describe(extra)} can't come here`, extra);
    }
  } catch (problem) {
    if (problem && typeof problem.message === 'string') { problems.unshift(problem); } else { throw problem; }
  }
  return { problems, type };
}

/**
 * The type of what Dialogic puts in place of an innermost `{...}`: a
 * variable's value, or (not a variable) the value of the expression inside.
 *
 * @param {Token} token
 * @param {ExpressionContext} context
 * @param {ExpressionProblem[]} problems
 * @returns {string}
 */
function braceType(token, context, problems) {
  const inner = token.text.trim();
  if (inner.includes('{')) {
    // Dialogic only replaces the innermost braces (subsystem_expression.gd:18):
    // these outer ones are left for Godot, which can't read them.
    problems.push({ message: 'braces inside braces: Dialogic only replaces the inner ones, so Godot is left with "{...}" it can\'t read (only a text, or a whole condition, may wrap one level)', start: token.start, end: token.end, kind: 'nesting' });
    return 'any';
  }
  if (/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(inner)) {
    const type = context.variableType(inner);
    if (type === 'int' || type === 'float' || type === 'bool' || type === 'String') { return type; }
    return 'any'; // unknown variables are reported by unknownVariable; an autoload member, an Array... can't be told
  }
  const offset = token.start + 1 + token.text.indexOf(inner);
  const nested = checkExpression(inner, context);
  for (const problem of nested.problems) { problems.push({ ...problem, start: problem.start + offset, end: problem.end + offset }); }
  return nested.type;
}

/**
 * A short name for a token in a message.
 *
 * @param {Token} token
 * @returns {string}
 */
function describe(token) {
  if (token.kind === 'end') { return 'the end'; }
  if (token.kind === 'var') { return `{${token.text}}`; }
  return `"${token.text}"`;
}

/**
 * How deep the braces of a text's `{...}` go: Dialogic's text regex
 * (subsystem_variables.gd:65) only finds one level inside (`{1+{x}}`).
 *
 * @param {string} block - a `{...}` with its braces
 * @returns {number}
 */
function braceDepth(block) {
  let depth = 0;
  let deepest = 0;
  for (const char of block) {
    if (char === '{') { depth++; deepest = Math.max(deepest, depth); } else if (char === '}') { depth--; }
  }
  return deepest;
}

Object.assign(module.exports, {
  GLOBAL_CONSTANTS,
  BUILTIN_TYPES,
  tokenize,
  checkExpression,
  braceDepth,
});
