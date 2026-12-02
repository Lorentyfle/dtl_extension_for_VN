// -----------------------------------------------------------------------------
// Word count in the status bar, beside "Ln, Col" (like Google Docs): what the
// player will read in this timeline - dialogue, narration and choice texts,
// without speaker names, BBCode, text effects, #id or command lines - and the
// lines shown in the game. In translation mode, the chosen language's text.
// With a selection, "x of y words". The tooltip has the details.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const syntax = require('../timeline/syntax');

/** Reading speed for the time estimate, in words a minute. */
const WORDS_PER_MINUTE = 200;
/** Letters of languages written without spaces: each one counts as a word (as Google Docs does). */
const CJK = /[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/g;

/**
 * The text the player reads, from a line's shown part: tags and effects
 * removed, each {variable} one word.
 *
 * @param {string} text
 * @returns {string}
 */
function readableText(text) {
  let out = text;
  // {variables}, innermost first (Dialogic replaces them): one word each.
  for (let guard = 0; guard < 5 && /\{[^{}]*\}/.test(out); guard++) { out = out.replace(/\{[^{}]*\}/g, ' X '); }
  return out
    .replace(/\[img\b[^\]]*\][^[]*\[\/img\]/gi, ' ') // an image: its path isn't read
    .replace(/\[\/?[A-Za-z_][A-Za-z0-9_]*\+?(?:[=\s][^\]]*)?\]/g, ' ') // BBCode, text effects ([pause=1], [n])
    .replace(/\\(.)/g, '$1');
}

/**
 * Count the words of a text: words separated by spaces, and each letter of a
 * language written without spaces.
 *
 * @param {string} text
 * @returns {{words: number, characters: number}}
 */
function countWords(text) {
  const cjk = (text.match(CJK) || []).length;
  const rest = text.replace(CJK, ' ');
  const words = rest.split(/\s+/).filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  return { words: words + cjk, characters: text.replace(/\s+/g, '').length };
}

/**
 * What the player reads on one line, or null when it shows nothing (a
 * command, a comment, a label...).
 *
 * @param {string} line
 * @param {string | null} language - the translation language, or null
 * @returns {{kind: 'dialogue' | 'narration' | 'choice' | 'prompt', speaker: string, text: string, boxes: number, untranslated: boolean} | null}
 */
function shownText(line, language) {
  const trimmed = line.trim();
  if (trimmed === '' || trimmed.startsWith('#')) { return null; }
  const body = trimmed.replace(/\s+#id:\S+\s*$/, '');
  let kind;
  let speaker = '';
  let text;
  const prompt = /^\[text_input\b[^\]]*?\btext="([^"]*)"/.exec(body);
  if (prompt) {
    kind = 'prompt'; // a text input's question: the player reads it
    text = prompt[1];
  } else if (/^-\s/.test(body)) {
    kind = 'choice';
    text = body.slice(1).split('|')[0].replace(/\[if\b[^\]]*\]/, '').trim();
  } else {
    if (!syntax.isPlayerFacingTextLine(body)) { return null; }
    if (require('../timeline/dialogic-lines').claimOf(body)) { return null; } // Dialogic reads it as an event
    const speakerMatch = body.match(new RegExp(`^\\s*(${syntax.CHARACTER_NAME_SOURCE})\\s*(?:\\([^)]*\\))?\\s*:\\s*`, 'u'));
    kind = speakerMatch ? 'dialogue' : 'narration';
    speaker = speakerMatch ? syntax.stripCharacterNameQuotes(speakerMatch[1]) : '';
    text = speakerMatch ? body.slice(speakerMatch[0].length) : body;
  }
  let untranslated = false;
  if (language) {
    const translations = require('../translation/translations');
    const entry = translations.parseTranslatableLine(line);
    const translated = entry ? translations.getTranslation(entry.key, language) : '';
    if (translated) { text = translated; } else { untranslated = true; } // the CSV holds only the text (no speaker)
  }
  // [n] / [n+]: the text goes on in a new text box.
  const boxes = kind === 'choice' || kind === 'prompt' ? 0 : 1 + (text.match(/\[n\+?\]/g) || []).length;
  return { kind, speaker, text: readableText(text), boxes, untranslated };
}

/**
 * The counts of some lines.
 *
 * @param {string[]} lines
 * @param {string | null} language
 */
function countLines(lines, language) {
  const total = { words: 0, characters: 0, textLines: 0, boxes: 0, choices: 0, untranslated: 0,
    byKind: { dialogue: { lines: 0, words: 0 }, narration: { lines: 0, words: 0 }, choice: { lines: 0, words: 0 }, prompt: { lines: 0, words: 0 } }, bySpeaker: new Map() };
  for (const line of joinContinuedLines(lines)) {
    const shown = shownText(line, language);
    if (!shown) { continue; }
    const { words, characters } = countWords(shown.text);
    total.words += words;
    total.characters += characters;
    total.byKind[shown.kind].lines++;
    total.byKind[shown.kind].words += words;
    if (shown.kind === 'choice') { total.choices++; } else if (shown.kind !== 'prompt') { total.textLines++; total.boxes += shown.boxes; }
    if (shown.untranslated) { total.untranslated++; }
    if (shown.speaker) { total.bySpeaker.set(shown.speaker, (total.bySpeaker.get(shown.speaker) || 0) + words); }
  }
  return total;
}

/**
 * The lines as Dialogic reads its text events: a text line ending with "\"
 * goes on on the next line (Modules/Text/event_text.gd is_string_full_event).
 *
 * @param {string[]} lines
 * @returns {string[]}
 */
function joinContinuedLines(lines) {
  const out = [];
  for (let index = 0; index < lines.length; index++) {
    let line = lines[index];
    const trimmed = line.trim();
    const isText = trimmed !== '' && !trimmed.startsWith('#') && !/^-\s/.test(trimmed) && syntax.isPlayerFacingTextLine(trimmed) && !require('../timeline/dialogic-lines').claimOf(trimmed);
    while (isText && /\\\s*$/.test(line) && index + 1 < lines.length) {
      index++;
      line = line.replace(/\\\s*$/, ' ') + lines[index].trim();
    }
    out.push(line);
  }
  return out;
}

/** @type {vscode.StatusBarItem | null} */
let item = null;
let pending = null;

/** Create the status bar item (once). */
function createWordCountItem(context) {
  // Just left of "Ln, Col" (a higher priority is further left on the right side).
  item = vscode.window.createStatusBarItem('dtlReader.wordCount', vscode.StatusBarAlignment.Right, 101);
  item.name = 'DTL Reader: words';
  context.subscriptions.push(item);
  updateWordCount();
}

/** Recount a moment after the editing stops. */
function scheduleWordCount() {
  clearTimeout(pending);
  pending = setTimeout(updateWordCount, 300);
}

const format = n => n.toLocaleString('en-US');

/** Recount the active timeline (and its selection). */
function updateWordCount() {
  if (!item) { return; }
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'dtl' || vscode.workspace.getConfiguration('dtlReader').get('wordCount', true) === false) { item.hide(); return; }
  const translations = require('../translation/translations');
  const language = translations.getTranslationLanguage();
  const lines = syntax.documentLines(editor.document);
  const total = countLines(lines, language);
  const selection = editor.selection;
  let selected = null;
  if (!selection.isEmpty) {
    const chosen = [];
    for (let line = selection.start.line; line <= selection.end.line; line++) {
      if (line === selection.end.line && selection.end.character === 0 && line > selection.start.line) { break; }
      chosen.push(lines[line]);
    }
    selected = countLines(chosen, language);
  }
  const words = selected ? `${format(selected.words)} of ${format(total.words)} words` : `${format(total.words)} words`;
  const shownLines = selected ? selected.textLines : total.textLines;
  item.text = `$(book) ${words} · ${format(shownLines)} line${shownLines === 1 ? '' : 's'}${language ? ` · ${language}` : ''}`;

  const tooltip = new vscode.MarkdownString();
  tooltip.appendMarkdown(`**What the player reads${selected ? ' (selection / whole timeline)' : ''}**${language ? ` - in **${language}**` : ''}\n\n`);
  const both = (part, whole) => (selected ? `${format(part)} / ${format(whole)}` : format(whole));
  const s = selected || total;
  tooltip.appendMarkdown('| | Lines | Words |\n|---|---:|---:|\n');
  tooltip.appendMarkdown(`| Dialogue | ${both(s.byKind.dialogue.lines, total.byKind.dialogue.lines)} | ${both(s.byKind.dialogue.words, total.byKind.dialogue.words)} |\n`);
  tooltip.appendMarkdown(`| Narration | ${both(s.byKind.narration.lines, total.byKind.narration.lines)} | ${both(s.byKind.narration.words, total.byKind.narration.words)} |\n`);
  tooltip.appendMarkdown(`| Choices | ${both(s.byKind.choice.lines, total.byKind.choice.lines)} | ${both(s.byKind.choice.words, total.byKind.choice.words)} |\n`);
  if (total.byKind.prompt.lines > 0) { tooltip.appendMarkdown(`| Text input questions | ${both(s.byKind.prompt.lines, total.byKind.prompt.lines)} | ${both(s.byKind.prompt.words, total.byKind.prompt.words)} |\n`); }
  tooltip.appendMarkdown(`| **All** | ${both(s.textLines + s.choices + s.byKind.prompt.lines, total.textLines + total.choices + total.byKind.prompt.lines)} | **${both(s.words, total.words)}** |\n\n`);
  tooltip.appendMarkdown(`Text boxes shown in the game: **${both(s.boxes, total.boxes)}** (a line, plus one per \`[n]\`) · characters (no spaces): ${both(s.characters, total.characters)}\n\n`);
  tooltip.appendMarkdown(`Reading time: about ${Math.max(1, Math.round(total.words / WORDS_PER_MINUTE))} min at ${WORDS_PER_MINUTE} words a minute.\n\n`);
  const speakers = [...total.bySpeaker].sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (speakers.length > 0) { tooltip.appendMarkdown(`Words by speaker: ${speakers.map(([name, n]) => `${name} ${format(n)}`).join(' · ')}\n\n`); }
  if (language && total.untranslated > 0) { tooltip.appendMarkdown(`$(warning) ${format(total.untranslated)} line(s) not translated into ${language} yet: counted in the original.\n\n`); }
  tooltip.appendMarkdown('_Not counted: speaker names, commands, comments, BBCode and text effects, #id. A {variable} is one word._');
  tooltip.supportThemeIcons = true;
  item.tooltip = tooltip;
  item.show();
}

Object.assign(module.exports, {
  readableText,
  countWords,
  shownText,
  countLines,
  createWordCountItem,
  scheduleWordCount,
  updateWordCount,
});
