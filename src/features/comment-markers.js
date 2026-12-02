// -----------------------------------------------------------------------------
// Comment markers: TODO, FIXME, NOTE... in a timeline's `#` / `##` comment
// lines, coloured like Godot's script editor does (Editor Settings > Text
// Editor > Theme > Highlighting > Comment Markers): three groups - critical,
// warning, notice - each with its words and colour, plus a mark in the
// scrollbar so what is left to change is easy to find.
// -----------------------------------------------------------------------------
const vscode = require('vscode');

/** Godot's default comment markers (text_editor/theme/highlighting/comment_markers). */
const DEFAULT_MARKERS = {
  critical: { words: ['ALERT', 'ATTENTION', 'CAUTION', 'CRITICAL', 'DANGER', 'SECURITY'], color: '#E06C75' },
  warning: { words: ['BUG', 'DEPRECATED', 'FIXME', 'HACK', 'TASK', 'TBD', 'TODO', 'WARNING'], color: '#E5C07B' },
  notice: { words: ['INFO', 'NOTE', 'NOTICE', 'TEST', 'TESTING'], color: '#98C379' },
};

/** The marker groups: Godot's, with the dtlReader.commentMarkers setting on top. */
function markerGroups() {
  const setting = vscode.workspace.getConfiguration('dtlReader').get('commentMarkers', {}) || {};
  const groups = [];
  for (const [name, defaults] of Object.entries(DEFAULT_MARKERS)) {
    const own = setting[name] || {};
    const words = (Array.isArray(own.words) ? own.words : defaults.words).filter(word => /^[A-Za-z0-9_]+$/.test(String(word)));
    const color = typeof own.color === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(own.color) ? own.color : defaults.color;
    if (words.length > 0) { groups.push({ name, words, color }); }
  }
  return groups;
}

/**
 * Where the markers are in a document's comment lines: group -> ranges.
 *
 * @param {string[]} lines
 * @param {{name: string, words: string[], color: string}[]} groups
 * @returns {Map<string, {line: number, start: number, end: number}[]>}
 */
function findMarkers(lines, groups) {
  const out = new Map(groups.map(group => [group.name, []]));
  const byWord = new Map();
  for (const group of groups) { for (const word of group.words) { byWord.set(word, group.name); } }
  if (byWord.size === 0) { return out; }
  const pattern = new RegExp(`(?<![A-Za-z0-9_])(${[...byWord.keys()].join('|')})(?![A-Za-z0-9_])`, 'g');
  lines.forEach((text, line) => {
    const hash = text.search(/\S/);
    if (hash === -1 || text[hash] !== '#') { return; } // only comment lines (Dialogic: a line starting with #)
    for (const match of text.slice(hash).matchAll(pattern)) {
      out.get(byWord.get(match[1])).push({ line, start: hash + match.index, end: hash + match.index + match[1].length });
    }
  });
  return out;
}

/** Decoration types, by group and colour. @type {Map<string, vscode.TextEditorDecorationType>} */
const types = new Map();

/**
 * Colour an editor's comment markers.
 *
 * @param {vscode.TextEditor} editor
 */
function updateMarkerDecorations(editor) {
  if (!editor || editor.document.languageId !== 'dtl') { return; }
  const syntax = require('../timeline/syntax');
  const groups = markerGroups();
  const found = findMarkers(syntax.documentLines(editor.document), groups);
  const used = new Set();
  for (const group of groups) {
    const key = `${group.name}:${group.color}`;
    used.add(key);
    if (!types.has(key)) {
      types.set(key, vscode.window.createTextEditorDecorationType({
        color: group.color, fontWeight: 'bold',
        overviewRulerColor: group.color, overviewRulerLane: vscode.OverviewRulerLane.Right,
      }));
    }
    editor.setDecorations(types.get(key), (found.get(group.name) || []).map(range => new vscode.Range(range.line, range.start, range.line, range.end)));
  }
  for (const [key, type] of types) { if (!used.has(key)) { editor.setDecorations(type, []); } }
}

/** Forget the decoration types (the colours changed). */
function resetMarkerDecorations() {
  for (const type of types.values()) { type.dispose(); }
  types.clear();
}

Object.assign(module.exports, {
  DEFAULT_MARKERS,
  markerGroups,
  findMarkers,
  updateMarkerDecorations,
  resetMarkerDecorations,
});
