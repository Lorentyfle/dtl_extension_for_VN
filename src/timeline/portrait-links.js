// -----------------------------------------------------------------------------
// 2.8.0: from a timeline to the portrait preview. Ctrl+click on the value of
// `extra_data="..."` in a join / update line opens the preview beside the
// timeline, on that character's portrait (the line's `(mood)`, else the
// default one) with exactly that extra data; a mood's hover gets a
// "Preview this portrait" link doing the same. Nothing is written.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const project = require('../project');
const syntax = require('./syntax');

const COMMAND = 'dtlReader.previewPortraitFromTimeline';

/**
 * A join / update line: its character, its `(mood)` (null when none), and its
 * extra_data value with where the value's text is (inside the quotes).
 *
 * @param {string} line
 * @returns {{character: string, mood: string | null, extraData: string | null, extraStart: number, extraEnd: number} | null}
 */
function portraitLineAt(line) {
  const head = line.match(new RegExp(`^\\s*(?:join|update)\\s+(${syntax.CHARACTER_NAME_SOURCE})(?:\\s*\\((${syntax.PORTRAIT_NAME_SOURCE})\\))?`, 'u'));
  if (!head) { return null; }
  const character = syntax.stripCharacterNameQuotes(head[1]);
  if (syntax.RESERVED_LINE_KEYWORDS.has(character)) { return null; }
  const mood = head[2] !== undefined ? head[2].trim() : null;
  // extra_data="..." in the line's [...] (a \" inside stays part of the value).
  const extraPattern = /\bextra_data\s*=\s*"((?:[^"\\]|\\.)*)"/g;
  extraPattern.lastIndex = head[0].length;
  const extra = extraPattern.exec(line);
  if (!extra) { return { character, mood, extraData: null, extraStart: -1, extraEnd: -1 }; }
  const extraStart = extra.index + extra[0].length - 1 - extra[1].length;
  return { character, mood, extraData: extra[1].replace(/\\"/g, '"'), extraStart, extraEnd: extraStart + extra[1].length };
}

/**
 * The command link (text) that opens the preview on this portrait with this
 * extra data. Fully encoded, ( ) too: it also goes inside a markdown link.
 */
function previewCommandLink(character, mood, extraData) {
  const args = encodeURIComponent(JSON.stringify([{ character, portrait: mood, extraData: extraData || '' }]))
    .replace(/[()!'*]/g, char => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `command:${COMMAND}?${args}`;
}

/** The same, as a Uri (a document link's target). */
function previewCommandUri(character, mood, extraData) {
  return vscode.Uri.parse(previewCommandLink(character, mood, extraData));
}

/** Links on every extra_data value of a join / update line (Ctrl+click: the preview). */
function provideDocumentLinks(document) {
  // Off: no link, so no underline (VS Code underlines every link); the value's hover keeps a Preview link.
  if (vscode.workspace.getConfiguration('dtlReader', document.uri).get('portraitPreview.extraDataLinks') === false) { return []; }
  const links = [];
  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text;
    if (!text.includes('extra_data')) { continue; }
    const found = portraitLineAt(text);
    if (!found || found.extraData === null || found.extraEnd <= found.extraStart) { continue; }
    const link = new vscode.DocumentLink(new vscode.Range(line, found.extraStart, line, found.extraEnd), previewCommandUri(found.character, found.mood, found.extraData));
    link.tooltip = `Preview ${found.character}${found.mood ? ` (${found.mood})` : ''} with this extra data`;
    links.push(link);
  }
  return links;
}

/**
 * The hover's "Preview this portrait" line for a mood (with the line's extra
 * data when it is a join / update line), or null for an unknown character.
 */
function previewHoverLink(characterName, mood, lineText) {
  if (!state.cachedCharacterPaths.get(characterName)) { return null; }
  mood = String(mood || '').trim() || null;
  const found = portraitLineAt(lineText);
  const extraData = found && found.character === characterName ? found.extraData : null;
  return `[Preview this portrait${extraData ? ' with this extra data' : ''}](${previewCommandLink(characterName, mood, extraData)})`;
}

/**
 * The Preview link for the extra_data value under the cursor (its hover), or
 * null when the cursor isn't in a join / update line's extra_data value.
 */
function previewLinkForExtraData(lineText, character) {
  const found = portraitLineAt(lineText);
  if (!found || found.extraData === null || character < found.extraStart || character > found.extraEnd) { return null; }
  const link = previewHoverLink(found.character, found.mood, lineText);
  return link ? { link, range: { start: found.extraStart, end: found.extraEnd } } : null;
}

/** The command: the character's .dch found, the preview opened beside (focus stays in the timeline). */
async function previewFromTimeline(context, request) {
  const asked = request && typeof request === 'object' ? request : {};
  const resPath = state.cachedCharacterPaths.get(String(asked.character || ''));
  if (!resPath || !state.projectRootUri) {
    vscode.window.showInformationMessage(`DTL Reader: no character "${asked.character}" in this project (its .dch isn't known yet?).`);
    return;
  }
  const portrait = String(asked.portrait || '').trim() || null;
  await require('../dch/preview/panel').showPortraitPreview(context, project.resolveResourcePath(resPath), { portrait, extraData: asked.extraData || '' });
}

module.exports = { COMMAND, portraitLineAt, previewCommandLink, previewCommandUri, provideDocumentLinks, previewHoverLink, previewLinkForExtraData, previewFromTimeline };
