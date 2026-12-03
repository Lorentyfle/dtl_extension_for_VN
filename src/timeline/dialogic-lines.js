// -----------------------------------------------------------------------------
// Which Dialogic event a timeline line is, exactly the way Dialogic decides it,
// and the lines Dialogic reads as an event although they were meant as text.
// -----------------------------------------------------------------------------

// =============================================================================
// HOW DIALOGIC PICKS THE EVENT OF A LINE
// =============================================================================
// DialogicTimeline.process() (Resources/timeline.gd) gives each line, its
// indent removed, to event_from_string(), which asks every event in turn
// `is_valid_event()` and takes the FIRST that says yes; the text event is
// asked last. The order is DialogicUtil.get_indexers(): Dialogic's module
// folders in alphabetical order, then the extensions folder's. Most events
// only look at how the line STARTS - `begins_with("set")`, no word boundary,
// case-sensitive - so "settle down." is a `set` event, "done." a `do` call,
// "- Hi," a choice and "#1 fan" a comment. Bracket events (`[wait ...]`,
// custom shortcodes) start with `[` and never clash with these.

/**
 * The line-start events of Dialogic, in the order Dialogic asks them, each
 * with the test of its `is_valid_event()` (on the line without its indent).
 * `keyword`: the word the event starts with (null for `-` and `#`).
 *
 * @type {{event: string, keyword: string | null, source: string, test: (line: string) => boolean}[]}
 */
/** Godot's strip_edges(): only characters up to the space (not NBSP or other Unicode spaces, unlike JS trim()). */
const strip = text => text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');

const LINE_CLAIMS = [
  { event: 'audio', keyword: 'audio', source: 'Modules/Audio/event_audio.gd:191', test: (line, s = strip(line)) => line.startsWith('audio') },
  // The old audio shortcodes: always one line (the Audio event keeps the default
  // shortcode, so is_string_full_event() is always true: Resources/event.gd:433).
  { event: 'audio', keyword: null, source: 'Modules/Audio/event_audio.gd:194', test: (line, s = strip(line)) => s.startsWith('[music ') || s.startsWith('[sound ') },
  { event: 'do', keyword: 'do', source: 'Modules/Call/event_call.gd:129', test: (line, s = strip(line)) => s.startsWith('do') },
  { event: 'join', keyword: 'join', source: 'Modules/Character/event_character.gd:333', test: (line, s = strip(line)) => line.startsWith('join') },
  { event: 'leave', keyword: 'leave', source: 'Modules/Character/event_character.gd:333', test: (line, s = strip(line)) => line.startsWith('leave') },
  { event: 'update', keyword: 'update', source: 'Modules/Character/event_character.gd:333', test: (line, s = strip(line)) => line.startsWith('update') },
  { event: 'choice', keyword: null, source: 'Modules/Choice/event_choice.gd:122', test: (line, s = strip(line)) => s.startsWith('-') },
  { event: 'comment', keyword: null, source: 'Modules/Comment/event_comment.gd:50', test: (line, s = strip(line)) => s.startsWith('#') },
  { event: 'if', keyword: 'if', source: 'Modules/Condition/event_condition.gd:89', test: (line, s = strip(line)) => s === 'if' || s.startsWith('if ') },
  { event: 'elif', keyword: 'elif', source: 'Modules/Condition/event_condition.gd:89', test: (line, s = strip(line)) => s === 'elif' || s.startsWith('elif ') },
  { event: 'else', keyword: 'else', source: 'Modules/Condition/event_condition.gd:89', test: (line, s = strip(line)) => s.startsWith('else') },
  { event: 'jump', keyword: 'jump', source: 'Modules/Jump/event_jump.gd:92', test: (line, s = strip(line)) => s.startsWith('jump') },
  { event: 'label', keyword: 'label', source: 'Modules/Jump/event_label.gd:70', test: (line, s = strip(line)) => s.startsWith('label') },
  { event: 'return', keyword: 'return', source: 'Modules/Jump/event_return.gd:50', test: (line, s = strip(line)) => s === 'return' },
  { event: 'setting', keyword: 'setting', source: 'Modules/Settings/event_setting.gd', test: (line, s = strip(line)) => line.startsWith('setting') },
  { event: 'set', keyword: 'set', source: 'Modules/Variable/event_variable.gd:230', test: (line, s = strip(line)) => line.startsWith('set') },
];

/**
 * Line-start events added by the project (custom line events, read from the
 * addons' syntax descriptions): asked after Dialogic's own, like Dialogic
 * does with the extensions folder. Filled by the addon syntax reader.
 *
 * @type {{event: string, keyword: string, source: string, test: (line: string) => boolean}[]}
 */
const customLineClaims = [];

/**
 * The line-start event Dialogic gives a line (its indent already removed),
 * or null when it's text (or a bracket event, which starts with `[`).
 *
 * @param {string} line - the line without its indent
 * @returns {{event: string, keyword: string | null, source: string} | null}
 */
function claimOf(line) {
  if (line.startsWith('[') && !/^\[(?:music|sound) /.test(line)) { return null; }
  const stripped = strip(line); // 2.7.0: once for every test, not once per test
  return LINE_CLAIMS.find(claim => claim.test(line, stripped)) || customLineClaims.find(claim => claim.test(line)) || null;
}

// =============================================================================
// WALKING THE EVENTS OF A TIMELINE
// =============================================================================

/** Godot's strip_edges(true, false): the indent (and any control character) removed. */
const stripLeft = text => text.replace(/^[\x00-\x20]+/, '');

/**
 * Calls `visit` for the first line of every event of a timeline, the way
 * DialogicTimeline.process() reads it: an event whose text isn't "full"
 * goes on over the next lines (until an empty line) - a text ending with
 * `\`, a bracket event not closed by `]` (a trailing ` #id:` counts as
 * closed only when `idClosesShortcodes`).
 *
 * @param {string[]} lines
 * @param {(event: {line: number, endLine: number, stripped: string, indent: string, claim: object | null, isShortcode: boolean}) => void} visit
 * @param {{isShortcode: (stripped: string) => boolean, idClosesShortcodes?: boolean}} options
 */
function forEachEventStart(lines, visit, options) {
  for (let line = 0; line < lines.length; line++) {
    const stripped = stripLeft(lines[line]);
    if (stripped === '') { continue; }
    const start = line;
    const indent = lines[line].slice(0, lines[line].length - stripped.length);
    const lineClaim = claimOf(stripped); // `[music ...]` / `[sound ...]` are audio events, always one line
    const isShortcode = !lineClaim && options.isShortcode(stripped);
    const claim = isShortcode ? null : lineClaim;
    let content = stripped;
    const isFull = () => {
      if (isShortcode) { return (options.idClosesShortcodes ? content.split('#id:')[0] : content).trim().endsWith(']'); }
      return claim !== null || !content.endsWith('\\');
    };
    while (!isFull() && line + 1 < lines.length) {
      line++;
      const next = stripLeft(lines[line]);
      if (next === '') { break; }
      content += '\n' + next;
    }
    visit({ line: start, endLine: line, stripped, indent, claim, isShortcode });
  }
}

// =============================================================================
// TEXT READ AS AN EVENT
// =============================================================================

/** A word character right after an event's keyword: the keyword is the start of a word ("settle", "done", "jumped"). */
const GLUED_PATTERN = /^[\p{L}\p{N}_'’]/u;
/** `name:` or `name (portrait):` at the start of a line: a speaker, the way the text event reads it (Modules/Text/event_text.gd:40). */
const SPEAKER_PATTERN = /^([^\s(:"]+)(\s*\([^)]*\))?\s*(?<!\\):/;

/**
 * Why Dialogic reads this line as an event when it doesn't look like one,
 * or null. Only the line itself is looked at (the lone `-` needs the lines
 * around it: see isLoneChoice).
 *
 * @param {string} stripped - the line without its indent
 * @param {{event: string, keyword: string | null, source: string}} claim - claimOf(stripped)
 * @returns {{reason: string, speaker: string | null} | null} speaker: the speaker name, when the line looks like `name: text`
 */
function textReadAsEventProblem(stripped, claim) {
  const trimmed = strip(stripped);
  const speakerMatch = SPEAKER_PATTERN.exec(trimmed);
  // A speaker only when the name is a longer word than the keyword ("dorian:"
  // for do) - never "else:" itself, never a comment or a choice.
  const speaker = speakerMatch && claim.keyword && speakerMatch[1].length > claim.keyword.length && speakerMatch[1].startsWith(claim.keyword) ? speakerMatch[1] : null;
  const rest = claim.keyword ? trimmed.slice(claim.keyword.length) : '';
  if (claim.keyword && claim.event !== 'return' && GLUED_PATTERN.test(rest) && !(claim.event === 'if' || claim.event === 'elif')) {
    return { reason: `it starts with "${claim.keyword}"`, speaker };
  }
  switch (claim.event) {
    case 'do':
      // event_call.gd:27 `do (?<autoload>[^\(]*)\.((?<method>[^.(]*)(\((?<arguments>.*)\))?)?`
      return /^do\s+[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\.[A-Za-z_][A-Za-z0-9_]*\s*(?:\(.*\))?\s*$/.test(trimmed)
        ? null : { reason: 'it starts with "do" but isn\'t `do Autoload.method(...)`', speaker };
    case 'set':
      // event_variable.gd:184 `set(?<name>[^=+\-*\/]*)?(?<operation>=|\+=|-=|\*=|\/=)?(?<value>.*)`
      // The braces are optional (event_variable.gd:186 strips them): `set a = 1` works.
      return /^set\s*(?:\{[^}]*\}|[A-Za-z_][A-Za-z0-9_.]*)\s*(?:[+\-*/])?=/.test(trimmed)
        ? null : { reason: 'it starts with "set" but isn\'t `set {variable} = value`', speaker };
    case 'setting':
      // event_setting.gd:113 `setting (?<reset>reset)? *("(?<name>...)")?( *= *(?<value>.*))?`
      return /^setting\s+(?:reset\b|")/.test(trimmed)
        ? null : { reason: 'it starts with "setting" but isn\'t `setting "name" = value` or `setting reset`', speaker };
    case 'if':
    case 'elif': {
      // event_condition.gd:78 trims an ending ":" if there is one (Dialogic always
      // writes it), so a condition works without it. Without ":" AND without
      // anything an expression has ({var}, an operator, a call, a dot, true/false),
      // it's words: "if only I knew".
      if (trimmed === claim.keyword || trimmed.endsWith(':')) { return null; }
      const condition = trimmed.slice(claim.keyword.length);
      return /[{}()=<>!.0-9]|\b(?:and|or|not|in|true|false|null)\b/.test(condition) || /^\s*[A-Za-z_][A-Za-z0-9_]*\s*$/.test(condition)
        ? null : { reason: `it starts with "${claim.keyword} " and what follows reads like words, not a condition (no ":" either)`, speaker };
    }
    case 'else':
      // Dialogic ignores the rest of an else line (event_condition.gd:83-85), so a
      // trailing comment is harmless; anything else ("elsewhere", "else if") isn't.
      return /^else\s*:?\s*(?:#.*)?$/.test(trimmed)
        ? null : { reason: 'it starts with "else" (everything starting with "else" is an else)', speaker };
    case 'label': {
      // event_label.gd:62 `label +(?<name>[^(]+)(\((?<display_name>.+)\))?`
      const name = (trimmed.match(/^label\s+([^(]*)/) || [])[1];
      if (name === undefined || name.trim() === '') { return { reason: 'it starts with "label" but names no label', speaker }; }
      // Any name but "(" is valid (event_label.gd:62): only a name made of
      // several words that ends like a sentence, or has ", ", reads as text.
      const labelName = name.split('#id:')[0].trim();
      return /\s/.test(labelName) && (/[.!?…]$/.test(labelName) || /, /.test(labelName))
        ? { reason: 'it starts with "label" and the label name reads like a sentence', speaker } : null;
    }
    case 'comment':
      // event_comment.gd:50: the whole line is a comment, never shown.
      return /^#\d/.test(trimmed) ? { reason: 'it starts with "#", so the whole line is a comment and never shown', speaker: null } : null;
    default:
      return null;
  }
}

/**
 * Whether the choice line at `index` is alone: no other `-` line at its
 * indent in its group (only deeper lines, blank lines and comments between)
 * and nothing indented under it - a choice with one empty option, almost
 * always a dialogue dash ("- Hello,") rather than a menu.
 *
 * @param {string[]} lines
 * @param {number} index
 * @returns {boolean}
 */
function isLoneChoice(lines, index) {
  const indentOf = text => text.length - stripLeft(text).length;
  const own = indentOf(lines[index]);
  const scan = step => {
    for (let line = index + step; line >= 0 && line < lines.length; line += step) {
      const stripped = stripLeft(lines[line]);
      if (stripped === '' || stripped.startsWith('#')) { continue; }
      const indent = indentOf(lines[line]);
      if (indent > own) { if (step === 1 && line === nextContentLine(lines, index)) { return 'body'; } continue; }
      if (indent < own) { return 'none'; }
      return stripped.startsWith('-') ? 'sibling' : 'none';
    }
    return 'none';
  };
  // Choice syntax on the line itself (a condition, `|`, else=): meant as a choice.
  if (/\[if\s|\[else\s*=|\s\|\s|\|\s*\[/.test(lines[index])) { return false; }
  // A one-option choice ("- Continue") is valid Dialogic: only text that reads
  // like dialogue (a comma, quotes, or an end of sentence) is taken for a dash.
  const optionText = strip(stripLeft(lines[index]).replace(/^-\s*/, '').split('#id:')[0]);
  if (!(/, |[«»"“”]/.test(optionText) || /[.!?…]$/.test(optionText))) { return false; }
  const below = scan(1);
  if (below === 'body' || below === 'sibling') { return false; }
  return scan(-1) !== 'sibling';
}

/**
 * The next line after `index` that isn't blank or a comment, or -1.
 *
 * @param {string[]} lines
 * @param {number} index
 * @returns {number}
 */
function nextContentLine(lines, index) {
  for (let line = index + 1; line < lines.length; line++) {
    const stripped = stripLeft(lines[line]);
    if (stripped !== '' && !stripped.startsWith('#')) { return line; }
  }
  return -1;
}

Object.assign(module.exports, {
  LINE_CLAIMS,
  customLineClaims,
  claimOf,
  stripLeft,
  forEachEventStart,
  textReadAsEventProblem,
  isLoneChoice,
  SPEAKER_PATTERN,
});
