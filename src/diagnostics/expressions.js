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
      return found ? found.kind : null;
    },
  };
}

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
      const call = /^do\s+([A-Za-z_][A-Za-z0-9_]*)\.([A-Za-z_][A-Za-z0-9_]*)/.exec(text.slice(event.indent.length));
      if (call && context.isAutoload(call[1])) {
        const memberKind = context.autoloadMember(call[1], call[2]);
        const start = event.indent.length + call[0].length - call[2].length;
        if (memberKind === null) {
          report('unknownDoCall', event.line, start, start + call[2].length, `The autoload ${call[1]} has no function "${call[2]}": the do call fails in the game.`);
        } else if (memberKind && memberKind !== 'function') {
          report('unknownDoCall', event.line, start, start + call[2].length, `${call[1]}.${call[2]} is a ${memberKind}, not a function: do can only call a function.`);
        }
      } else if (call && state.cachedAutoloadNames.size > 0 && !context.isAutoload(call[1])) { // event_call.gd calls autoloads only
        const start = event.indent.length + call[0].indexOf(call[1]);
        report('unknownDoCall', event.line, start, start + call[1].length, `"${call[1]}" is not an autoload of the project: do can only call an autoload's function.`);
      }
    }

    // ---- [text_input var="..."]
    if (event.isShortcode && /^\[text_input\b/.test(event.stripped) && state.declaredProjectData.variables) {
      const variable = /\bvar\s*=\s*"([^"]*)"/.exec(text);
      if (variable && variable[1] && !variable[1].includes('{')) {
        const name = variable[1].replace(/^\{|\}$/g, '');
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
    if (value.startsWith('"') && value.endsWith('"') && (value.match(/"/g) || []).length - (value.match(/\\"/g) || []).length === 2) { valueType = 'String'; }
    else if (value.startsWith('{') && value.endsWith('}') && (value.match(/\{/g) || []).length === 1) { valueType = context.variableType(value.slice(1, -1).trim()) || 'any'; }
    else if (value === 'true' || value === 'false') { valueType = 'bool'; }
    else if (value.startsWith('range(') && value.endsWith(').pick_random()')) { valueType = 'int'; }
    else if (/^-?\d+(?:\.\d+)?(?:e-?\d+)?$/i.test(value)) { valueType = 'number'; }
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
        else if (valueType !== 'String') { report('badSet', line, valueStart, lineEnd, '"+=" on a text variable adds only a text in quotes: anything else makes Dialogic set nothing.'); }
      } else if ((targetType === 'int' || targetType === 'float') && (valueType === 'String' || valueType === 'bool')) {
        report('badSet', line, valueStart, lineEnd, `"${operation}" on a number with a ${valueType === 'bool' ? 'bool' : 'text'}: Dialogic needs two numbers and sets nothing.`);
      }
    }
  }

  return diagnostics;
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
