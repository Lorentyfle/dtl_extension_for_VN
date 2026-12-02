// -----------------------------------------------------------------------------
// The shape of a timeline the way Dialogic builds it: empty and orphan
// branches, indentation, duplicate labels and translation ids, lines a
// bracket event swallows, shortcodes Dialogic doesn't know.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const fs = require('fs');
const state = require('../state');
const events = require('../docs/events');
const bbcode = require('../docs/bbcode');
const textEffects = require('../docs/text-effects');
const syntax = require('../timeline/syntax');
const dialogicLines = require('../timeline/dialogic-lines');

// =============================================================================
// IS THE PROJECT'S DIALOGIC PATCHED FOR " #id:" AFTER A SHORTCODE?
// =============================================================================
// Dialogic writes a translatable bracket event as `[text_input ...] #id:4d1`
// (Resources/event.gd _store_as_string), but its own is_string_full_event()
// only checks that the line ends with "]": the lines after are glued into the
// event until an empty line, and the next save writes them back flattened.
// A project may have patched is_string_full_event() to remove the id first;
// then a trailing id is fine. Read from the project's own Dialogic.

/** @type {{root: string, mtime: number, patched: boolean} | null} */
let patchCache = null;

/**
 * Whether the project's Dialogic removes " #id:" before checking for "]".
 *
 * @returns {boolean}
 */
function dialogicClosesIds() {
  if (!state.projectRootUri) { return false; }
  const file = vscode.Uri.joinPath(state.projectRootUri, 'addons', 'dialogic', 'Resources', 'event.gd').fsPath;
  let mtime = -1;
  try { mtime = fs.statSync(file).mtimeMs; } catch (error) { return false; }
  if (patchCache && patchCache.root === file && patchCache.mtime === mtime) { return patchCache.patched; }
  let patched = false;
  try {
    const text = fs.readFileSync(file, 'utf8');
    const start = text.indexOf('func is_string_full_event');
    const end = start === -1 ? -1 : text.indexOf('\nfunc ', start + 10);
    patched = start !== -1 && text.slice(start, end === -1 ? undefined : end).includes('#id:');
  } catch (error) { patched = false; }
  patchCache = { root: file, mtime, patched };
  return patched;
}

// =============================================================================
// THE CHECKS
// =============================================================================

/** The events that open a block (their lines indented under them). */
const OPENERS = new Set(['if', 'elif', 'else', 'choice']);

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findStructureDiagnostics(document) {
  const problems = require('./index');
  const diagnostics = [];
  const texts = syntax.documentLines(document);
  const closesIds = dialogicClosesIds();
  /** @type {{line: number, endLine: number, stripped: string, indent: string, claim: object | null, isShortcode: boolean}[]} */
  const list = [];
  dialogicLines.forEachEventStart(texts, event => list.push(event), { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: closesIds });
  const whole = line => new vscode.Range(line, texts[line].length - dialogicLines.stripLeft(texts[line]).length, line, texts[line].length);
  const eventOf = item => (item.claim ? item.claim.event : (item.isShortcode ? 'shortcode' : 'text'));

  let unit = '';
  const labels = new Map();
  for (let index = 0; index < list.length; index++) {
    const item = list[index];
    const kind = eventOf(item);
    const previous = index > 0 ? list[index - 1] : null;

    // ---- indentation: Dialogic takes the first indent it sees as the unit
    // (Resources/timeline.gd:132-137) and measures levels by length.
    let mixed = false;
    if (item.indent) {
      if (!unit) { unit = item.indent; }
      else if (!item.indent.includes(unit) || item.indent.split(unit).join('') !== '') {
        mixed = true;
        problems.pushDiagnostic(diagnostics, 'mixedIndent', new vscode.Range(item.line, 0, item.line, item.indent.length),
          `This indent mixes ${describeIndent(item.indent)} with the timeline's ${describeIndent(unit)} (its first indent): Dialogic counts levels by length, so the line may land in the wrong block. (Resources/timeline.gd:132)`);
      }
    }
    if (previous && !mixed && kind !== 'comment' && item.indent.length > previous.indent.length && unit) { // a mixed indent is reported once
      const prevKind = eventOf(previous);
      if (!OPENERS.has(prevKind)) {
        problems.pushDiagnostic(diagnostics, 'indentJump', whole(item.line),
          `Indented under a line that opens no block (${prevKind === 'text' ? 'a text line' : `\`${prevKind}\``} at line ${previous.line + 1}): Dialogic runs it as if it weren't indented.`);
      } else if (Math.floor(item.indent.length / unit.length) - Math.floor(previous.indent.length / unit.length) > 1) {
        problems.pushDiagnostic(diagnostics, 'indentJump', whole(item.line),
          `Indented two levels or more under line ${previous.line + 1}: one level is expected.`);
      }
    }

    // ---- empty if / elif / else (an empty choice option is valid).
    if (['if', 'elif', 'else'].includes(kind)) {
      const next = list[index + 1];
      if (!next || next.indent.length <= item.indent.length) {
        problems.pushDiagnostic(diagnostics, 'emptyBlock', whole(item.line),
          `Nothing is indented under this \`${kind}\`: its block is empty${next && next.indent.length === item.indent.length && next.claim && ['elif', 'else'].includes(next.claim.event) ? '' : ' (the lines after it are probably missing a tab)'}.`);
      }
    }

    // ---- elif / else: right after an if / elif at the same indent.
    if (kind === 'elif' || kind === 'else') {
      let sibling = null;
      for (let back = index - 1; back >= 0; back--) {
        if (list[back].indent.length > item.indent.length) { continue; }
        sibling = list[back];
        break;
      }
      const siblingKind = sibling && sibling.indent.length === item.indent.length ? eventOf(sibling) : null;
      if (siblingKind === 'else') {
        problems.pushDiagnostic(diagnostics, 'orphanBranch', whole(item.line),
          `This \`${kind}\` comes after an \`else\` (line ${sibling.line + 1}): Dialogic never runs it.`);
      } else if (siblingKind !== 'if' && siblingKind !== 'elif') {
        // An end branch only skips an elif / else right after it; any other line
        // in between ends the chain (event_end_branch.gd:20-37): an else then runs
        // every time (event_condition.gd:21), an elif like a plain if.
        const cause = sibling && sibling.indent.length === item.indent.length
          ? `the ${siblingKind === 'comment' ? 'comment' : siblingKind === 'text' ? 'text line' : `\`${siblingKind}\``} at line ${sibling.line + 1} ends the if chain`
          : 'no `if` comes before it at this indent';
        problems.pushDiagnostic(diagnostics, 'orphanBranch', whole(item.line),
          `This \`${kind}\` isn't part of an if chain (${cause}): Dialogic ${kind === 'else' ? 'runs its block every time' : 'runs it like a plain `if`'}.${sibling && sibling.indent.length < item.indent.length ? ' It may be indented one tab too deep.' : ''}`);
      }
    }

    // ---- duplicate labels (a jump goes to the first one).
    if (kind === 'label') {
      const label = syntax.parseLabelLine(texts[item.line]);
      if (label && label.name) {
        if (labels.has(label.name)) {
          problems.pushDiagnostic(diagnostics, 'duplicateLabel', new vscode.Range(item.line, label.nameStart, item.line, label.nameStart + label.name.length),
            `"label ${label.name}" is already at line ${labels.get(label.name) + 1}: jumps go to the first one, this one is only reached by running into it.`);
        } else {
          labels.set(label.name, item.line);
        }
      }
    }

    // ---- lines a bracket event swallows.
    let lastLine = item.endLine;
    while (lastLine > item.line && texts[lastLine].trim() === '') { lastLine--; } // the empty line ending it isn't swallowed
    if (item.isShortcode && lastLine > item.line) {
      const first = texts[item.line];
      const closedThenId = /\]\s*#id:\S+\s*$/.test(first);
      const lastText = texts[lastLine];
      const closedAtEnd = (closesIds ? lastText.split('#id:')[0] : lastText).trim().endsWith(']');
      if (closedThenId || !closedAtEnd) {
        const name = syntax.bracketEventName(item.stripped);
        problems.pushDiagnostic(diagnostics, 'shortcodeSwallowsLines', new vscode.Range(item.line + 1, 0, lastLine, texts[lastLine].length),
          closedThenId
            ? `Swallowed by the [${name}] above: its line ends with " #id:…" after "]", so this Dialogic doesn't see it as finished and glues these lines into it (they never run, and a save writes them back unindented). Remove the id, or patch Resources/event.gd is_string_full_event().`
            : `Swallowed by the [${name}] above: it has no closing "]", so Dialogic glues these lines into it until an empty line.`);
      }
    }

    // ---- shortcodes Dialogic doesn't know / parameters it ignores.
    if (kind === 'text') {
      const unknown = /^\[([A-Za-z_][A-Za-z0-9_]*)\s+[A-Za-z_][A-Za-z0-9_]*\s*=\s*"/.exec(item.stripped);
      // A tag closed on the line ([rainbow freq="1"]Hi[/rainbow]) is a BBCode
      // effect (the project's RichTextEffects included), not a would-be event.
      if (unknown && !isTextTag(unknown[1]) && !texts[item.line].includes(`[/${unknown[1]}]`)) {
        const start = item.indent.length + 1;
        problems.pushDiagnostic(diagnostics, 'unknownShortcode', new vscode.Range(item.line, start, item.line, start + unknown[1].length),
          `[${unknown[1]} ...] is not a Dialogic event of this project: Dialogic shows this line as text.`);
      }
    }
    if (item.isShortcode) {
      const name = syntax.bracketEventName(item.stripped);
      const entry = events.DTL_ENTRIES.find(candidate => candidate.type === 'bracket' && candidate.name === name);
      if (entry && entry.variables && Object.keys(entry.variables).length > 0) {
        const text = texts[item.line];
        const close = text.indexOf(']', item.indent.length);
        const inside = text.slice(0, close === -1 ? text.length : close);
        const paramPattern = /(^|\s)([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)/g;
        let quote = false;
        let param;
        while ((param = paramPattern.exec(inside)) !== null) {
          quote = (inside.slice(0, param.index).match(/"/g) || []).length % 2 === 1;
          if (quote || param[2] in entry.variables) { continue; }
          const start = param.index + param[1].length;
          problems.pushDiagnostic(diagnostics, 'unknownParameter', new vscode.Range(item.line, start, item.line, start + param[2].length),
            `[${name}] has no "${param[2]}" parameter: Dialogic ignores it. Known: ${Object.keys(entry.variables).join(', ')}.`);
        }
      }
    }
  }

  // ---- duplicate translation ids (one CSV row for two lines).
  const ids = new Map();
  for (let line = 0; line < texts.length; line++) {
    const match = /\s#id:(\S+)\s*$/.exec(texts[line]);
    if (!match || /^\s*#/.test(texts[line])) { continue; }
    if (ids.has(match[1])) {
      const start = match.index + match[0].indexOf('#');
      problems.pushDiagnostic(diagnostics, 'duplicateTranslationId', new vscode.Range(line, start, line, texts[line].length),
        `#id:${match[1]} is already used at line ${ids.get(match[1]) + 1}: both lines get the same translation. Remove this id (Dialogic's Update translations gives the line a new one).`);
    } else {
      ids.set(match[1], line);
    }
  }
  return diagnostics;
}

/**
 * Whether `[name ...]` at the start of a text line is meant as text: a Godot
 * BBCode tag or one of Dialogic's text effects.
 *
 * @param {string} name
 * @returns {boolean}
 */
function isTextTag(name) {
  return bbcode.DTL_BBCODES.some(entry => entry.name === name) || textEffects.TEXT_EFFECT_NAMES.has(name) || bbcode.SELF_CLOSING_BBCODE_NAMES.has(name) || !!require('../features/text-tags').findTextTag(name);
}

/**
 * "tabs", "4 spaces", "a tab and 2 spaces".
 *
 * @param {string} indent
 * @returns {string}
 */
function describeIndent(indent) {
  const tabs = (indent.match(/\t/g) || []).length;
  const spaces = (indent.match(/ /g) || []).length;
  const parts = [];
  if (tabs) { parts.push(tabs === 1 ? 'a tab' : `${tabs} tabs`); }
  if (spaces) { parts.push(spaces === 1 ? 'a space' : `${spaces} spaces`); }
  return parts.join(' and ') || 'nothing';
}

Object.assign(module.exports, {
  dialogicClosesIds,
  findStructureDiagnostics,
});
