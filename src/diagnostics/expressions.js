// -----------------------------------------------------------------------------
// Expressions that fail in the game: in a text's {...}, an if / elif or a
// choice's [if ...], a set's value, a do call, a text_input's variable.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const syntax = require('../timeline/syntax');
const dialogicLines = require('../timeline/dialogic-lines');
const expression = require('../timeline/expression');
const variables = require('../timeline/variables');
const autoloads = require('../timeline/autoloads');

// =============================================================================
// WHAT THE PROJECT KNOWS
// =============================================================================

/**
 * A Dialogic variable's node in project.godot's variables, or null.
 *
 * @param {string} path - "folder.name"
 * @returns {{value: string | null, children: Map | null} | null}
 */
function variableNode(path) {
  let level = state.cachedVariablesTree;
  let node = null;
  for (const segment of path.split('.')) {
    node = level && level.get(segment);
    if (!node) { return null; }
    level = node.children;
  }
  return node;
}

/**
 * The expression context of the project (variables' declared types, autoloads).
 *
 * @returns {import('../timeline/expression').ExpressionContext}
 */
function projectContext() {
  return {
    variableType: path => {
      if (!state.declaredProjectData.variables) { return null; }
      const node = variableNode(path);
      if (!node) { return undefined; }
      return node.children ? 'Dictionary' : variables.inferGdValueType(node.value);
    },
    isAutoload: name => state.cachedAutoloadNames.has(name),
    autoloadMember: (autoload, member) => {
      const symbols = state.cachedAutoloadSymbols.get(autoload);
      if (!symbols) { return undefined; } // an addon's autoload, not read: can't be checked
      const found = autoloads.findAutoloadMember(symbols, member);
      if (found) { return found.kind; }
      if (symbols.signals && symbols.signals.has(member)) { return 'signal'; }
      if (symbols.classes && symbols.classes.has(member)) { return 'class'; }
      if (symbols.hidden && symbols.hidden.has(member)) { return 'function'; } // a "_" member (not suggested, but there)
      // Inherited members: only Node / Object / RefCounted ones are known here;
      // a script extending anything else (a parent script, Control...) can't be checked.
      const base = symbols.extendsName || 'RefCounted';
      if (!['Node', 'Object', 'RefCounted'].includes(base)) { return undefined; }
      // Godot's Node / Object API is large: a known member, or one named like
      // its methods (set_, get_, is_, rpc...), is never reported.
      return ENGINE_MEMBERS.has(member) || ENGINE_MEMBER_PREFIX.test(member) ? 'function' : null;
    },
    enumHasValue: (autoload, enumName, value) => {
      const symbols = state.cachedAutoloadSymbols.get(autoload);
      const enumInfo = symbols && symbols.enums.get(enumName);
      if (!enumInfo || value.startsWith('_')) { return undefined; } // not an enum (or not read), or a "_" value (left out of the list): nothing to check
      // An enum is also a Dictionary in Godot: State.keys(), State.size()... are fine.
      return enumInfo.values.some(entry => entry.name === value) || DICTIONARY_METHODS.has(value);
    },
  };
}

/** Methods of a Dictionary, which a GDScript enum also is (Global.State.keys()). */
const DICTIONARY_METHODS = new Set(['keys', 'values', 'size', 'has', 'has_all', 'get', 'find_key', 'is_empty', 'duplicate', 'hash', 'is_read_only',
  'merge', 'merged', 'recursive_equal', 'is_same_typed', 'is_same_typed_key', 'is_same_typed_value', 'is_typed', 'is_typed_key', 'is_typed_value',
  'get_typed_key', 'get_typed_value', 'get_typed_key_builtin', 'get_typed_value_builtin', 'get_typed_key_class_name', 'get_typed_value_class_name',
  'get_typed_key_script', 'get_typed_value_script', 'make_read_only', 'sort', 'set', 'erase', 'clear', 'assign', 'get_or_add']);

/** Members every autoload has (Godot's Object and Node), so never reported as missing. */
const ENGINE_MEMBERS = new Set([
  // Object
  'call', 'call_deferred', 'callv', 'connect', 'disconnect', 'emit_signal', 'get', 'set', 'set_deferred', 'get_class', 'is_class', 'has_method',
  'has_signal', 'is_connected', 'notification', 'get_meta', 'set_meta', 'has_meta', 'remove_meta', 'get_property_list', 'get_method_list',
  'get_signal_list', 'get_script', 'set_script', 'free', 'get_instance_id', 'is_queued_for_deletion', 'property_list_changed', 'to_string', 'tr', 'tr_n',
  'get_indexed', 'set_indexed', 'script_changed',
  // Node
  'name', 'owner', 'process_mode', 'unique_name_in_owner', 'scene_file_path', 'add_child', 'remove_child', 'get_child', 'get_children', 'get_child_count',
  'get_node', 'get_node_or_null', 'has_node', 'find_child', 'find_children', 'get_parent', 'get_tree', 'get_viewport', 'get_window', 'is_inside_tree',
  'is_node_ready', 'queue_free', 'get_path', 'get_index', 'move_child', 'reparent', 'set_process', 'set_physics_process', 'set_process_input',
  'is_processing', 'add_to_group', 'remove_from_group', 'is_in_group', 'get_groups', 'duplicate', 'print_tree', 'propagate_call', 'ready', 'tree_entered',
  'tree_exiting', 'tree_exited', 'child_entered_tree', 'child_exiting_tree', 'renamed', 'process_priority', 'process_physics_priority',
  'editor_description', 'multiplayer', 'physics_interpolation_mode', 'auto_translate_mode', 'process_thread_group', 'add_sibling', 'can_process',
  'print_tree_pretty', 'create_tween', 'set_block_signals', 'is_blocking_signals', 'show', 'hide', 'visible',
]);

/** Names shaped like Godot's Node / Object methods (create_tween, set_process_mode, get_path_to, rpc_id...). */
const ENGINE_MEMBER_PREFIX = /^(?:set_|get_|is_|has_|can_|add_|remove_|create_|print_|notify_|rpc|call_|emit_|connect|propagate_|update_|queue_|request_|force_|reset_|find_|move_|replace_|atr)/;

/** The diagnostic code of a problem found in a context. */
const codeFor = (problem, fallback) => (problem.kind === 'unknownMember' ? 'unknownVariable' : fallback);

// =============================================================================
// THE CHECKS
// =============================================================================

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findExpressionDiagnostics(document) {
  const problems = require('./index');
  const diagnostics = [];
  if (!state.projectRootUri) { return diagnostics; } // no project: names and types can't be known
  const context = projectContext();
  const texts = syntax.documentLines(document);
  const report = (code, line, start, end, message) => problems.pushDiagnostic(diagnostics, code, new vscode.Range(line, start, line, Math.max(end, start + 1)), message);
  const reportAll = (found, line, offset, fallback, prefix) => {
    for (const problem of found) {
      report(codeFor(problem, fallback), line, offset + problem.start, offset + problem.end, `${prefix}${problem.message}.`);
    }
  };

  dialogicLines.forEachEventStart(texts, event => {
    const text = texts[event.line];
    const kind = event.claim ? event.claim.event : (event.isShortcode ? 'shortcode' : 'text');
    if (event.claim && dialogicLines.textReadAsEventProblem(event.stripped, event.claim)) { return; } // textReadAsEvent already reports it

    // ---- a text's {...} (text lines, a choice's text)
    if (kind === 'text' || kind === 'choice') {
      let end = text.length;
      if (kind === 'choice') {
        const pipe = text.search(/(?<!\\)\|/);
        const condition = text.search(/\[if[\s{]/);
        end = pipe !== -1 ? pipe : (condition !== -1 ? condition : text.length);
      }
      for (const block of textBlocks(text, event.indent.length, end)) {
        if (expression.braceDepth(block.text) > 2) {
          report('badExpression', event.line, block.start, block.end,
            'Dialogic only finds one level of braces inside a text\'s {...} (subsystem_variables.gd:65): this one is shown as it is, braces included.');
          continue;
        }
        const inner = block.text.slice(1, -1);
        if (/^\s*[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\s*$/.test(inner)) { continue; } // a plain {variable}: unknownVariable checks it
        const result = expression.checkExpression(inner, context);
        reportAll(result.problems, event.line, block.start + 1, 'badExpression', 'In the game this shows "<NOT FOUND>": ');
      }
    }

    // ---- if / elif
    if (kind === 'if' || kind === 'elif') {
      const keywordAt = text.indexOf(kind, event.indent.length);
      let start = keywordAt + kind.length;
      let condition = text.slice(start).replace(/\s*:\s*$/, '');
      if (condition.trim() === '') {
        report('emptyCondition', event.line, keywordAt, text.length,
          `This \`${kind}\` has no condition: Dialogic then treats it as true (event_condition.gd:25), so its block always runs.`);
        return;
      }
      start += condition.length - condition.trimStart().length;
      condition = condition.trim();
      checkCondition(condition, start, event.line);
    }

    // ---- a choice's [if ...]
    if (kind === 'choice') {
      const open = text.search(/\[if[\s{]/);
      if (open !== -1) {
        const close = matchingBracket(text, open);
        const inner = text.slice(open + 3, close === -1 ? text.length : close);
        const start = open + 3 + (inner.length - inner.trimStart().length);
        if (inner.trim() === '') {
          report('emptyCondition', event.line, open, close === -1 ? text.length : close + 1, 'This [if] has no condition.');
        } else {
          checkCondition(inner.trim(), start, event.line);
        }
      }
    }

    // ---- set
    if (kind === 'set') { checkSet(text, event.indent.length, event.line); }

    // ---- do Autoload.method(...)
    if (kind === 'do') {
      // Autoload.method( only: event_call.gd takes everything up to the last "." as
      // an object path (do Global.obj.method() walks properties), not checked here.
      const call = /^do\s+([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)(?=\s*(?:\(|$))/.exec(text.slice(event.indent.length));
      if (call && context.isAutoload(call[1])) {
        const memberKind = context.autoloadMember(call[1], call[2]);
        const start = event.indent.length + call[0].length - call[2].length;
        if (memberKind === null) {
          report('unknownDoCall', event.line, start, start + call[2].length, `The autoload ${call[1]} has no function "${call[2]}": the do call fails in the game.`);
        } else if (memberKind && memberKind !== 'function') {
          report('unknownDoCall', event.line, start, start + call[2].length, `${call[1]}.${call[2]} is a ${memberKind}, not a function: do can only call a function.`);
        }
        // The arguments (event_call.gd from_text): a literal str_to_var() reads
        // is passed as it is; anything else is evaluated as an expression.
        const open = text.indexOf('(', event.indent.length + call[0].length);
        const close = open === -1 ? -1 : matchingParen(text, open);
        if (open !== -1 && close !== -1) {
          const args = splitArguments(text.slice(open + 1, close)).map(arg => ({ ...arg, start: arg.start + open + 1 }));
          for (const arg of args) {
            if (isGodotLiteral(arg.text)) { continue; }
            const result = expression.checkExpression(arg.text, context);
            reportAll(result.problems, event.line, arg.start, 'badExpression', 'This argument is evaluated as an expression and fails (the function gets null): ');
          }
          const symbols = state.cachedAutoloadSymbols.get(call[1]);
          const info = memberKind === 'function' && symbols && symbols.functions.get(call[2]);
          if (info) {
            const params = splitArguments(info.params).map(param => param.text).filter(Boolean);
            const variadic = params.some(param => param.startsWith('...')); // func f(...args): any count (Godot 4.5+)
            const required = params.filter(param => !param.includes('=') && !param.startsWith('...')).length;
            // Dialogic splits arguments with its own regex: a constructor or a dictionary
            // with commas inside isn't counted the same way, so the count is skipped then.
            const countable = !args.some(arg => /[({][^)}]*,/.test(arg.text));
            if (countable && ((!variadic && args.length > params.length) || args.length < required)) {
              report('unknownDoCall', event.line, open, close + 1,
                `${call[1]}.${call[2]}(${info.params}) takes ${required === params.length ? params.length : `${required} to ${params.length}`} argument${params.length === 1 ? '' : 's'}, not ${args.length}: the call fails in the game.`);
            }
          }
        }
      } else if (call && state.cachedAutoloadNames.size > 0 && !context.isAutoload(call[1])) { // event_call.gd calls autoloads only
        const start = event.indent.length + call[0].indexOf(call[1]);
        report('unknownDoCall', event.line, start, start + call[1].length, `"${call[1]}" is not an autoload of the project: do can only call an autoload's function.`);
      }
    }

    // ---- [text_input var="..."]
    if (event.isShortcode && /^\[text_input\b/.test(event.stripped) && state.declaredProjectData.variables) {
      const variable = /\bvar\s*=\s*"([^"]*)"/.exec(text);
      const name = variable ? variable[1].trim().replace(/^\{|\}$/g, '') : '';
      // An autoload's property is accepted too (subsystem_variables.gd set_variable).
      if (name && !name.includes('{') && !context.isAutoload(name.split('.')[0])) {
        if (!variableNode(name)) {
          const start = variable.index + variable[0].indexOf('"') + 1;
          report('textInputVariable', event.line, start, start + variable[1].length,
            `"${name}" is not a Dialogic variable of project.godot: Dialogic refuses to set it, so the answer is lost.`);
        }
      }
    }
  }, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: require('./structure').dialogicClosesIds() });

  /**
   * Check a condition (an if / elif, a choice's [if]).
   *
   * @param {string} condition
   * @param {number} start - its column
   * @param {number} line
   */
  function checkCondition(condition, start, line) {
    let source = condition;
    let offset = start;
    // A whole condition in one pair of braces holding more braces: Dialogic
    // unwraps it after the inner ones are replaced ({1+{x}} == ... no; {1+{x}} yes).
    if (source.startsWith('{') && matchingBrace(source, 0) === source.length - 1 && source.slice(1, -1).includes('{')) {
      source = source.slice(1, -1);
      offset += 1;
    }
    const result = expression.checkExpression(source, context);
    reportAll(result.problems, line, offset, 'badCondition', 'This condition fails in the game (it counts as false): ');
    // A range of one value: almost always a typo.
    for (const range of source.matchAll(/\brange\(\s*(-?\d+)\s*(?:,\s*(-?\d+)\s*)?\)/g)) {
      const from = range[2] === undefined ? 0 : parseInt(range[1], 10);
      const to = range[2] === undefined ? parseInt(range[1], 10) : parseInt(range[2], 10);
      if (to - from === 1) {
        report('singleValueRange', line, offset + range.index, offset + range.index + range[0].length,
          `${range[0]} only gives ${from} (the end isn't included).`);
      }
    }
  }

  /**
   * Check a set line the way event_variable.gd reads it (from_text, _execute).
   *
   * @param {string} text
   * @param {number} indent
   * @param {number} line
   */
  function checkSet(text, indent, line) {
    const match = /^set(\s*)([^=+\-*/]*)(=|\+=|-=|\*=|\/=)?(.*)$/.exec(text.slice(indent));
    if (!match || !match[3]) { return; } // no operation: textReadAsEvent reports it
    const name = match[2].trim().replace(/[{}]/g, '');
    const operation = match[3];
    const rawValue = match[4];
    const valueStart = indent + 3 + match[1].length + match[2].length + operation.length + (rawValue.length - rawValue.trimStart().length);
    const value = rawValue.trim();
    const lineEnd = text.length;
    if (value === '') { report('badSet', line, indent, lineEnd, 'This set has no value: it sets nothing.'); return; }
    if (value.startsWith('=')) {
      report('badSet', line, valueStart - 1, valueStart + 1, '"==" compares, it doesn\'t set: Dialogic reads "= …" as the value and sets nothing. Use "=".');
      return;
    }
    // event_variable.gd from_text: how Dialogic classifies the value.
    let valueType;
    let quoted = false; // a "text" literal (event_variable.gd VarValueType.STRING)
    if (value.startsWith('"') && value.endsWith('"') && (value.match(/"/g) || []).length - (value.match(/\\"/g) || []).length === 2) { valueType = 'String'; quoted = true; }
    else if (value.startsWith('{') && value.endsWith('}') && (value.match(/\{/g) || []).length === 1) { valueType = context.variableType(value.slice(1, -1).trim()) || 'any'; }
    else if (value === 'true' || value === 'false') { valueType = 'bool'; }
    else if (value.startsWith('range(') && value.endsWith(').pick_random()')) { valueType = 'int'; }
    else if (/^-?(?:\d+\.?\d*|\.\d+)(?:e-?\d+)?$/i.test(value)) { valueType = 'number'; } // String.is_valid_float(): "5." too
    // A bare variable path: get_variable() looks it up as a variable first (subsystem_variables.gd).
    else if (/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*$/.test(value) && variableNode(value)) { valueType = context.variableType(value) || 'any'; }
    else {
      const result = expression.checkExpression(value, context);
      const bareWord = /^[A-Za-z_][A-Za-z0-9_ ]*$/.test(value) && !context.isAutoload(value.split('.')[0]);
      if (result.problems.length > 0) {
        reportAll(result.problems, line, valueStart, 'badSet',
          bareWord ? `Dialogic reads this value as an expression, so it sets nothing - for a text, write it in quotes ("${value}"): ` : 'Dialogic evaluates this value as an expression and it fails, so nothing is set: ');
        return;
      }
      valueType = result.type === 'int' || result.type === 'float' ? 'number' : result.type;
    }
    // _execute: +=, -=, *=, /= need two numbers, except += on a text with a text.
    if (operation !== '=' && name) {
      const targetType = context.variableType(name);
      if (targetType === 'bool') {
        report('badSet', line, indent, lineEnd, `"${operation}" on a bool: Dialogic needs numbers and sets nothing (event_variable.gd _execute).`);
      } else if (targetType === 'String') {
        if (operation !== '+=') { report('badSet', line, indent, lineEnd, `"${operation}" on a text variable: Dialogic needs numbers and sets nothing.`); }
        else if (!quoted) { report('badSet', line, valueStart, lineEnd, '"+=" on a text variable adds only a text in quotes: anything else makes Dialogic set nothing.'); }
      } else if ((targetType === 'int' || targetType === 'float') && ((valueType === 'String' && !(quoted && /^"\s*-?(?:\d+\.?\d*|\.\d+)\s*"$/.test(value))) || valueType === 'bool')) { // "5" is a number for is_valid_float
        report('badSet', line, valueStart, lineEnd, `"${operation}" on a number with a ${valueType === 'bool' ? 'bool' : 'text'}: Dialogic needs two numbers and sets nothing.`);
      }
    }
  }

  return diagnostics;
}

/**
 * Whether Godot's str_to_var() reads an argument as a value (then Dialogic
 * passes it as it is): a number, a quoted text, true / false / null, an
 * array, or a built-in constructor of literals.
 *
 * @param {string} text
 * @returns {boolean}
 */
function isGodotLiteral(text) {
  const value = text.trim();
  return /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(value) || /^"(?:[^"\\]|\\.)*"$/.test(value) || /^'(?:[^'\\]|\\.)*'$/.test(value)
    || /^(?:true|false|null|inf|nan)$/.test(value) || /^&"/.test(value) || /^\^"/.test(value)
    || (/^\[.*\]$/.test(value) && !value.includes('{')) || /^[A-Z][A-Za-z0-9]*\(.*\)$/.test(value)
    || /^\{\s*\}$/.test(value) || /^\{\s*"/.test(value); // {} and {"key": ...}: str_to_var reads a dictionary
}

/**
 * Split a parameter or argument list at its top-level commas.
 *
 * @param {string} text
 * @returns {{text: string, start: number}[]}
 */
function splitArguments(text) {
  const parts = [];
  let depth = 0;
  let quote = '';
  let start = 0;
  for (let index = 0; index <= text.length; index++) {
    const char = text[index];
    if (index < text.length && quote) { if (char === quote && text[index - 1] !== '\\') { quote = ''; } continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '(' || char === '[' || char === '{') { depth++; continue; }
    if (char === ')' || char === ']' || char === '}') { depth--; continue; }
    if (index === text.length || (char === ',' && depth === 0)) {
      const part = text.slice(start, index);
      const trimmed = part.trim();
      if (trimmed !== '') { parts.push({ text: trimmed, start: start + part.indexOf(trimmed) }); }
      start = index + 1;
    }
  }
  return parts;
}

/**
 * The `)` closing the `(` at `open` (quotes skipped), or -1.
 *
 * @param {string} text
 * @param {number} open
 * @returns {number}
 */
function matchingParen(text, open) {
  let depth = 0;
  let quote = '';
  for (let index = open; index < text.length; index++) {
    const char = text[index];
    if (quote) { if (char === quote && text[index - 1] !== '\\') { quote = ''; } continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '(') { depth++; } else if (char === ')') { depth--; if (depth === 0) { return index; } }
  }
  return -1;
}

/**
 * The top-level `{...}` blocks of a text (not `\{` escaped), from `from` to `to`.
 *
 * @param {string} text
 * @param {number} from
 * @param {number} to
 * @returns {{text: string, start: number, end: number}[]}
 */
function textBlocks(text, from, to) {
  const blocks = [];
  for (let index = from; index < to; index++) {
    if (text[index] !== '{' || text[index - 1] === '\\') { continue; }
    const close = matchingBrace(text, index);
    if (close === -1 || close >= to) { break; }
    blocks.push({ text: text.slice(index, close + 1), start: index, end: close + 1 });
    index = close;
  }
  return blocks;
}

/**
 * The `}` closing the `{` at `open`, or -1.
 *
 * @param {string} text
 * @param {number} open
 * @returns {number}
 */
function matchingBrace(text, open) {
  let depth = 0;
  for (let index = open; index < text.length; index++) {
    if (text[index] === '{') { depth++; } else if (text[index] === '}') { depth--; if (depth === 0) { return index; } }
  }
  return -1;
}

/**
 * The `]` closing the `[` at `open` (nested brackets and quotes skipped), or -1.
 *
 * @param {string} text
 * @param {number} open
 * @returns {number}
 */
function matchingBracket(text, open) {
  let depth = 0;
  let quote = '';
  for (let index = open; index < text.length; index++) {
    const char = text[index];
    if (quote) { if (char === quote && text[index - 1] !== '\\') { quote = ''; } continue; }
    if (char === '"' || char === "'") { quote = char; continue; }
    if (char === '[') { depth++; } else if (char === ']') { depth--; if (depth === 0) { return index; } }
  }
  return -1;
}

Object.assign(module.exports, {
  findExpressionDiagnostics,
  projectContext,
  variableNode,
});
