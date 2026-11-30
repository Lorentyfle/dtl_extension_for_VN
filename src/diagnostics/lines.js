// -----------------------------------------------------------------------------
// Lines Dialogic reads differently from how they look: text read as an event,
// a "#" in the middle of a command, shortcode values without quotes.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const syntax = require('../timeline/syntax');
const lines = require('../timeline/dialogic-lines');

// =============================================================================
// TEXT READ AS AN EVENT
// =============================================================================
// Dialogic picks a line's event by how the line starts (see dialogic-lines.js):
// "settle down." becomes a `set`, "done." a `do`, "- Hello," a choice, "#1 fan"
// a comment. The line is then never shown, or breaks. Always an error.

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findTextReadAsEventDiagnostics(document) {
  const problems = require('./index');
  const diagnostics = [];
  const texts = syntax.documentLines(document);
  lines.forEachEventStart(texts, event => {
    if (!event.claim) { return; }
    const start = event.indent.length;
    const range = new vscode.Range(event.line, start, event.line, texts[event.line].length);
    if (event.claim.event === 'choice') {
      if (lines.isLoneChoice(texts, event.line)) {
        problems.pushDiagnostic(diagnostics, 'textReadAsEvent', range,
          'Dialogic reads this line as a choice (it starts with "-"), with one option and nothing under it. If it is a dialogue dash, use "–" or "—" instead. (Modules/Choice/event_choice.gd:122)');
      }
      return;
    }
    const problem = lines.textReadAsEventProblem(event.stripped, event.claim);
    if (!problem) { return; }
    const what = event.claim.event === 'comment' ? 'a comment' : `a \`${event.claim.event}\` event`;
    const advice = problem.speaker
      ? ` If "${problem.speaker}" is a speaker, quote the name: "${problem.speaker}": …`
      : ' If it is text, start it differently (a capital letter, or a speaker).';
    problems.pushDiagnostic(diagnostics, 'textReadAsEvent', range,
      `Dialogic reads this line as ${what}, not as text: ${problem.reason}.${advice} (${event.claim.source})`);
  }, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: require('./structure').dialogicClosesIds() });
  return diagnostics;
}

// =============================================================================
// "#" IN THE MIDDLE OF A COMMAND
// =============================================================================
// Only a line STARTING with "#" is a comment (Modules/Comment/event_comment.gd:50).
// On a command line, "# note" is part of the event: `set {a} = 1 # note` sets
// the value "1 # note", `if {a}: # note` keeps its ":" in the condition.
// In text, "#" is just shown, which is fine.

/**
 * The events whose line a mid-line "#" breaks. Not `else` (everything after
 * it is ignored: event_condition.gd:83-85) and not `label` (a "#" is part of
 * the label's name: event_label.gd:62).
 */
const COMMAND_EVENTS = new Set(['set', 'setting', 'do', 'join', 'leave', 'update', 'audio', 'if', 'elif', 'jump']);

/**
 * Where a comment-looking "#" starts on a command line: outside quotes,
 * braces and brackets, after a space, and not a translation id (`#id:`).
 *
 * @param {string} text
 * @param {number} from - where the command starts (after the indent)
 * @returns {number} the index of "#", or -1
 */
function findInlineHash(text, from) {
  let quote = '';
  let depth = 0;
  for (let index = from; index < text.length; index++) {
    const char = text[index];
    if ((char === '"' || char === "'") && text[index - 1] !== '\\' && (!quote || quote === char)) { quote = quote ? '' : char; continue; }
    if (quote) { continue; }
    if (char === '{' || char === '[' || char === '(') { depth++; continue; }
    if (char === '}' || char === ']' || char === ')') { depth = Math.max(0, depth - 1); continue; }
    if (char === '#' && depth === 0 && /\s/.test(text[index - 1] || '') && !text.startsWith('#id:', index)) { return index; }
  }
  return -1;
}

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findInlineCommentDiagnostics(document) {
  const problems = require('./index');
  const diagnostics = [];
  const texts = syntax.documentLines(document);
  lines.forEachEventStart(texts, event => {
    if (!event.claim || !COMMAND_EVENTS.has(event.claim.event)) { return; }
    if (lines.textReadAsEventProblem(event.stripped, event.claim)) { return; } // already an error: text read as an event
    const text = texts[event.line];
    const hash = findInlineHash(text, event.indent.length);
    if (hash === -1) { return; }
    problems.pushDiagnostic(diagnostics, 'inlineComment', new vscode.Range(event.line, hash, event.line, text.length),
      `Not a comment: Dialogic only treats a line STARTING with "#" as one, so this "#…" is part of the \`${event.claim.event}\` event and breaks it. Put the comment on its own line. (Modules/Comment/event_comment.gd:50)`);
  }, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: require('./structure').dialogicClosesIds() });
  return diagnostics;
}

// =============================================================================
// SHORTCODE VALUES WITHOUT QUOTES
// =============================================================================
// Dialogic reads shortcode parameters with one regex that requires the quotes
// (Resources/event.gd:449, parse_shortcode_parameters): `time=1.5` is
// silently ignored, `time="1.5"` works. That covers bracket events
// (`[wait time="1"]`) and the `[...]` part of join/update/leave, audio and
// choices. Text effects inside text (`[pause=1]`, `[speed=2]`) are not
// shortcodes and take no quotes.

/** The line events whose trailing `[...]` is read with parse_shortcode_parameters. */
const SHORTCODE_TAIL_EVENTS = new Set(['join', 'leave', 'update', 'audio', 'choice']);

/**
 * The unquoted `key=value` pairs of a `[...]` segment.
 *
 * @param {string} text - the whole line
 * @param {number} from - index just after "["
 * @param {number} to - index of the closing "]" (or the line's end)
 * @returns {{key: string, valueStart: number, valueEnd: number}[]}
 */
function findUnquotedValues(text, from, to) {
  const found = [];
  let quote = false;
  let depth = 0;
  for (let index = from; index < to; index++) {
    const char = text[index];
    if (char === '"' && text[index - 1] !== '\\') { quote = !quote; continue; }
    if (quote) { continue; }
    if (char === '{') { depth++; continue; }
    if (char === '}') { depth = Math.max(0, depth - 1); continue; }
    if (depth > 0 || char !== '=') { continue; }
    if (text[index + 1] === '=' || /[=!<>]/.test(text[index - 1] || '')) { continue; } // ==, !=, <=, >=
    const key = (text.slice(from, index).match(/([A-Za-z_][A-Za-z0-9_]*)\s*$/) || [])[1];
    if (!key) { continue; }
    let valueStart = index + 1;
    while (valueStart < to && text[valueStart] === ' ') { valueStart++; }
    if (valueStart >= to || text[valueStart] === '"') { continue; }
    let valueEnd = valueStart;
    while (valueEnd < to && !/[\s\]]/.test(text[valueEnd])) { valueEnd++; }
    if (valueEnd > valueStart) { found.push({ key, valueStart, valueEnd }); }
  }
  return found;
}

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findUnquotedValueDiagnostics(document) {
  const problems = require('./index');
  const diagnostics = [];
  const texts = syntax.documentLines(document);
  lines.forEachEventStart(texts, event => {
    const isTail = event.claim && SHORTCODE_TAIL_EVENTS.has(event.claim.event);
    if (!event.isShortcode && !isTail) { return; }
    for (let line = event.line; line <= event.endLine; line++) {
      const text = texts[line];
      // The [...] segments of the line (a bracket event: its own, from its "[").
      // A choice's text runs up to `|` or `[if ...]` (event_choice.gd:30): BBCode
      // in it ([color=red]) is text; only the brackets after are shortcodes.
      let scanFrom = line === event.line ? event.indent.length : 0;
      if (event.claim && event.claim.event === 'choice' && line === event.line) {
        // Any unescaped "|" ends the text (even after an [if]); without one, the [if ...] does.
        const pipe = text.search(/(?<!\\)\|/);
        const bar = pipe !== -1 ? pipe : text.search(/\[if[\s{]/);
        if (bar === -1) { continue; }
        scanFrom = bar;
      }
      const segments = [];
      for (let index = scanFrom; index < text.length; index++) {
        if (text[index] !== '[') { continue; }
        const close = text.indexOf(']', index);
        segments.push({ from: index + 1, to: close === -1 ? text.length : close });
        if (close === -1) { break; }
        index = close;
      }
      for (const segment of segments) {
        if (event.claim && event.claim.event === 'choice' && /^\s*if\b/.test(text.slice(segment.from, segment.to))) { continue; } // `[if {...}]` is a condition
        // A bracket event's first word is its name, not a parameter.
        const from = event.isShortcode && line === event.line && segment.from === event.indent.length + 1
          ? segment.from + (text.slice(segment.from).match(/^[A-Za-z_][A-Za-z0-9_]*/) || [''])[0].length : segment.from;
        for (const pair of findUnquotedValues(text, from, segment.to)) {
          problems.pushDiagnostic(diagnostics, 'unquotedValue', new vscode.Range(line, pair.valueStart, line, pair.valueEnd),
            `Dialogic ignores ${pair.key}=${text.slice(pair.valueStart, pair.valueEnd)}: shortcode values must be in quotes (${pair.key}="${text.slice(pair.valueStart, pair.valueEnd)}"). (Resources/event.gd:449)`);
        }
      }
    }
  }, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: require('./structure').dialogicClosesIds() });
  return diagnostics;
}

Object.assign(module.exports, {
  findTextReadAsEventDiagnostics,
  findInlineCommentDiagnostics,
  findInlineHash,
  findUnquotedValueDiagnostics,
  findUnquotedValues,
});
