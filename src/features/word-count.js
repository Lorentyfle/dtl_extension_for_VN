// -----------------------------------------------------------------------------
// Word count in the status bar, beside "Ln, Col" (like Google Docs): what the
// player will read in this timeline - dialogue, narration and choice texts,
// without speaker names, BBCode, text effects, #id or command lines - and the
// lines shown in the game. In translation mode, the chosen language's text.
// With a selection, "x of y words". The tooltip has the details.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const syntax = require('../timeline/syntax');
const state = require('../state');

/** The characters whose lines count as narration (dtlReader.narratorCharacters). */
function narratorCharacters() {
  const list = vscode.workspace.getConfiguration('dtlReader').get('narratorCharacters', []) || [];
  return new Set(Array.isArray(list) ? list.map(String) : []);
}

/**
 * A reading time, in minutes and hours when needed.
 *
 * @param {number} words
 * @returns {string}
 */
function readingTime(words) {
  const minutes = Math.round(words / WORDS_PER_MINUTE);
  if (words <= 0) { return 'nothing to read'; }
  if (minutes < 1) { return 'under a minute'; }
  if (minutes < 60) { return `about ${minutes} min`; }
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `about ${hours} h${rest > 0 ? ` ${rest} min` : ''}`;
}

/** `Name:` or `Name (portrait):` at the start of a text line (built once, on first use). @type {RegExp | null} */
let speakerPattern = null;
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
function shownText(line, language, narrators = null) {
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
    const speakerMatch = body.match(speakerPattern || (speakerPattern = new RegExp(`^\\s*(${syntax.CHARACTER_NAME_SOURCE})\\s*(?:\\([^)]*\\))?\\s*:\\s*`, 'u')));
    speaker = speakerMatch ? syntax.stripCharacterNameQuotes(speakerMatch[1]) : '';
    // A character listed in dtlReader.narratorCharacters speaks as the narration.
    kind = speakerMatch && !(narrators || narratorCharacters()).has(speaker) ? 'dialogue' : 'narration';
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
  const narrators = narratorCharacters(); // read once per count
  // The original language is the text itself, not a translation.
  if (language && language === require('../translation/translations').getOriginalLocale()) { language = null; }
  for (const line of joinContinuedLines(lines)) {
    const shown = shownText(line, language, narrators);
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
/** @type {{key: string, total: object} | null} the active timeline's last whole count */
let lastTotal = null;

/** Create the status bar item (once). */
function createWordCountItem(context) {
  // Just left of "Ln, Col" (a higher priority is further left on the right side).
  item = vscode.window.createStatusBarItem('dtlReader.wordCount', vscode.StatusBarAlignment.Right, 101);
  item.name = 'DTL Reader: words';
  item.command = 'dtlReader.wordCountDetails';
  context.subscriptions.push(item);
  // 2.7.0: counted once the project is read (its translations known), not during the startup rush.
  require('../project').whenProjectRead().then(updateWordCount);
}

/** Recount a moment after the editing stops. */
function scheduleWordCount() {
  clearTimeout(pending);
  pending = setTimeout(updateWordCount, 300);
}

const format = n => n.toLocaleString('en-US');

/** Recount the active timeline (and its selection). */
function updateWordCount() {
  if (!item || !state.projectReadOnce) { return; } // the first count comes when the project is read
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'dtl' || vscode.workspace.getConfiguration('dtlReader').get('wordCount', true) === false) { item.hide(); return; }
  const translations = require('../translation/translations');
  const language = translations.getTranslationLanguage();
  const lines = syntax.documentLines(editor.document);
  // 2.7.0: the whole timeline is counted again only when it (or what the count depends on) changed,
  // not each time the cursor moves.
  const totalKey = [editor.document.uri.toString(), editor.document.version, language, state.translationsVersion, [...narratorCharacters()].join('\n')].join('|');
  if (!lastTotal || lastTotal.key !== totalKey) { lastTotal = { key: totalKey, total: countLines(lines, language) }; }
  const total = lastTotal.total;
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
  // Counting a translation that misses lines: the untranslated ones are counted in the original.
  const notExact = !!language && language !== translations.getOriginalLocale() && total.untranslated > 0;
  item.text = `$(book) ${words} · ${format(shownLines)} line${shownLines === 1 ? '' : 's'}${language ? ` · ${language}` : ''}${notExact ? ' [NOT EXACT]' : ''}`;
  item.backgroundColor = notExact ? new vscode.ThemeColor('statusBarItem.errorBackground') : undefined;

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
  tooltip.appendMarkdown(`Reading time: ${readingTime(total.words)} at ${WORDS_PER_MINUTE} words a minute.\n\n`);
  const speakers = [...total.bySpeaker].sort((a, b) => b[1] - a[1]).slice(0, 6);
  if (speakers.length > 0) { tooltip.appendMarkdown(`Words by speaker: ${speakers.map(([name, n]) => `${name} ${format(n)}`).join(' · ')}\n\n`); }
  if (language && total.untranslated > 0) { tooltip.appendMarkdown(`$(warning) ${format(total.untranslated)} line(s) not translated into ${language} yet: counted in the original.\n\n`); }
  tooltip.appendMarkdown('_Not counted: speaker names, commands, comments, BBCode and text effects, #id. A {variable} is one word._\n\n_Click for every language, and the characters counted as narration._');
  tooltip.supportThemeIcons = true;
  item.tooltip = tooltip;
  item.show();
}

/**
 * The lines counted for the menu: the selection's, if any, else the whole timeline.
 *
 * @param {vscode.TextEditor} editor
 * @returns {{lines: string[], selection: boolean}}
 */
function countedLines(editor) {
  const lines = syntax.documentLines(editor.document);
  const selection = editor.selection;
  if (selection.isEmpty) { return { lines, selection: false }; }
  const chosen = [];
  for (let line = selection.start.line; line <= selection.end.line; line++) {
    if (line === selection.end.line && selection.end.character === 0 && line > selection.start.line) { break; }
    chosen.push(lines[line]);
  }
  return { lines: chosen, selection: true };
}

/**
 * The word count's menu (a click on the status bar): the scope (this
 * timeline, the whole game, timelines selected just for now), every language
 * of the project's translations with its count, the chosen one's details, and
 * the settings. Picking a language shows its details.
 *
 * @param {{scope?: string, chosen?: string, selected?: {files: Map<string, string[]>}}} [start]
 *   how to open it again after a pick list (the scope, the language, the selected timelines)
 */
async function showWordCountDetails(start = {}) {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'dtl') { return; }
  const state = require('../state');
  const translations = require('../translation/translations');
  const knownOriginal = translations.getOriginalLocale();
  const original = knownOriginal || 'original';
  const languages = [original, ...(state.cachedTranslationLocales || []).filter(locale => locale !== original)];
  let chosen = start.chosen && languages.includes(start.chosen) ? start.chosen : translations.getTranslationLanguage() || original;
  const { lines, selection } = countedLines(editor);
  // The scope: this timeline (or its selection), the whole game (the timelines
  // of dtlReader.wordCountTimelines), or timelines selected just for now.
  let scope = start.scope || 'timeline';
  let game = null; // {files: Map<resPath, string[]>}, read when first shown
  const selected = start.selected || null; // the "Selected .dtl" timelines, read
  if (scope === 'selected' && !selected) { scope = 'timeline'; }
  if (scope === 'game') { game = { files: await readGameTimelines() }; }
  const cache = new Map();
  const countFor = locale => {
    const key = `${scope}|${locale}`;
    if (!cache.has(key)) {
      const language = locale === original ? null : locale;
      cache.set(key, scope === 'game' ? countFiles(game.files, language) : scope === 'selected' ? countFiles(selected.files, language) : countLines(lines, language));
    }
    return cache.get(key);
  };
  const quickPick = vscode.window.createQuickPick();
  quickPick.matchOnDescription = true;
  testHooks.menu = quickPick;
  // Closed for real (hidden and disposed): only then may the next pick list
  // open. quickPick.hide() is sent to VS Code a moment later, so a list shown
  // at once was closed by it, and its choice lost (seen on Linux).
  const hidden = new Promise(resolve => quickPick.onDidHide(() => { quickPick.dispose(); resolve(); }));
  const close = async () => { quickPick.hide(); await hidden; };
  const NARRATORS = '$(person) Characters counted as narration...';
  const TIMELINES = '$(checklist) Timelines counted in the whole game...';
  const UPDATE = '$(sync) Update translations...';
  const UNSAVED = '$(warning) The workspace settings file has unsaved changes';
  const build = () => {
    const counts = countFor(chosen);
    const gameSize = gameTimelinePaths().length;
    const items = [{ label: 'Count', kind: vscode.QuickPickItemKind.Separator }];
    items.push({ label: `${scope === 'timeline' ? '$(circle-filled)' : '$(circle-outline)'} This timeline${selection ? ' (selection)' : ''}`, scope: 'timeline' });
    items.push({ label: `${scope === 'game' ? '$(circle-filled)' : '$(circle-outline)'} Whole game`, description: `${gameSize} timeline${gameSize === 1 ? '' : 's'}`, scope: 'game' });
    const selectedSize = selected ? selected.files.size : 0;
    items.push({ label: `${scope === 'selected' ? '$(circle-filled)' : '$(circle-outline)'} Selected .dtl...`, description: selected ? `${selectedSize} timeline${selectedSize === 1 ? '' : 's'}, just for now (pick again to change)` : 'choose timelines to count, without changing the whole game', scope: 'selected' });
    items.push({ label: 'Languages', kind: vscode.QuickPickItemKind.Separator });
    for (const locale of languages) {
      const c = locale === chosen ? counts : countFor(locale);
      const notExact = locale !== original && c.untranslated > 0;
      items.push({
        // A NOT EXACT row: only its red mark (the shown one says "shown").
        label: `${notExact ? '' : `${locale === chosen ? '$(circle-filled)' : '$(circle-outline)'} `}${locale}${locale === original && knownOriginal ? ' (original)' : ''}${notExact ? `  [NOT EXACT]${locale === chosen ? '  (shown)' : ''}` : ''}`,
        iconPath: notExact ? new vscode.ThemeIcon('error', new vscode.ThemeColor('errorForeground')) : undefined,
        description: `${format(c.words)} words · ${format(c.textLines)} lines · ${readingTime(c.words)}`,
        detail: locale !== original && c.untranslated > 0 ? `$(warning) ${format(c.untranslated)} line(s) not translated: counted in the original` : undefined,
        locale,
      });
    }
    const scopeName = scope === 'game' ? `whole game (${game.files.size} timelines)` : scope === 'selected' ? `selected (${selected.files.size} timeline${selected.files.size === 1 ? '' : 's'})` : selection ? 'selection' : 'this timeline';
    items.push({ label: `${chosen} - ${scopeName}`, kind: vscode.QuickPickItemKind.Separator });
    const row = (label, value) => items.push({ label, description: value, info: true });
    row('$(comment-discussion) Dialogue', `${format(counts.byKind.dialogue.lines)} lines · ${format(counts.byKind.dialogue.words)} words`);
    row('$(book) Narration', `${format(counts.byKind.narration.lines)} lines · ${format(counts.byKind.narration.words)} words`);
    row('$(list-selection) Choices', `${format(counts.byKind.choice.lines)} · ${format(counts.byKind.choice.words)} words`);
    if (counts.byKind.prompt.lines > 0) { row('$(edit) Text input questions', `${format(counts.byKind.prompt.lines)} · ${format(counts.byKind.prompt.words)} words`); }
    row('$(window) Text boxes in the game', `${format(counts.boxes)} (a line, plus one per [n])`);
    row('$(symbol-text) Characters', `${format(counts.characters)} (no spaces)`);
    row('$(watch) Reading time', `${readingTime(counts.words)} at ${WORDS_PER_MINUTE} words a minute`);
    const speakers = [...counts.bySpeaker].sort((a, b) => b[1] - a[1]);
    for (const [name, words] of speakers.slice(0, 8)) { row(`$(account) ${name}`, `${format(words)} words${narratorCharacters().has(name) ? ' (counted as narration)' : ''}`); }
    items.push({ label: 'Settings', kind: vscode.QuickPickItemKind.Separator });
    // VS Code refuses to write the settings while their file has unsaved changes: said before a choice is lost.
    if (unsavedSettingsDocument()) {
      items.push({ label: UNSAVED, description: 'the choices below can\'t be saved until it is saved or reverted: pick to open it' });
    }
    items.push({ label: NARRATORS, description: [...narratorCharacters()].join(', ') || 'none' });
    const chosenTimelines = vscode.workspace.getConfiguration('dtlReader').get('wordCountTimelines', []) || [];
    items.push({ label: TIMELINES, description: chosenTimelines.length > 0 ? `${gameSize} chosen` : 'all of them' });
    items.push({ label: UPDATE, description: 'like Dialogic\'s button: #id on new lines, CSV rows (shows what changes first)' });
    quickPick.items = items;
    const where = scope === 'game' ? 'the whole game' : scope === 'selected' ? 'the selected timelines' : selection ? 'the selection' : 'this timeline';
    quickPick.title = `What the player reads in ${where}: ${format(counts.words)} words in ${chosen}${chosen !== original && counts.untranslated > 0 ? ' [NOT EXACT]' : ''}`;
    quickPick.placeholder = 'Pick a language to see its details';
  };
  build();
  quickPick.onDidAccept(async () => {
    const picked = quickPick.selectedItems[0];
    if (!picked) { return; }
    if (picked.locale) { chosen = picked.locale; build(); return; }
    if (picked.scope === 'selected') {
      // Always opens the pick list: the first time to choose, then to change the choice.
      const before = { scope, chosen, selected };
      await close();
      const paths = await pickSelectedTimelines(editor.document);
      if (!paths) { await showWordCountDetails(before); return; } // cancelled: back as it was
      await showWordCountDetails({ scope: 'selected', chosen, selected: { files: await readTimelines(paths) } });
      return;
    }
    if (picked.scope) {
      if (picked.scope === 'game' && !game) {
        quickPick.busy = true;
        game = { files: await readGameTimelines() };
        quickPick.busy = false;
      }
      scope = picked.scope;
      build();
      return;
    }
    if (picked.label === NARRATORS) {
      await close();
      await pickNarrators();
      return;
    }
    if (picked.label === TIMELINES) {
      await close();
      await pickGameTimelines();
      return;
    }
    if (picked.label === UNSAVED) {
      await close();
      await vscode.window.showTextDocument(unsavedSettingsDocument() || settingsFileUri());
      return;
    }
    if (picked.label === UPDATE) {
      await close();
      await vscode.commands.executeCommand('dtlReader.updateTranslations');
      return;
    }
    build(); // a details row: nothing to do
  });
  quickPick.show();
}

/** Every timeline of the project (res:// paths), sorted. */
function allTimelinePaths() {
  const state = require('../state');
  return [...new Set((state.cachedResourcePaths || []).filter(resPath => /\.dtl$/i.test(resPath)))].sort((a, b) => a.localeCompare(b));
}

/** The timelines counted in the whole game: dtlReader.wordCountTimelines, or every timeline when it is empty. */
function gameTimelinePaths() {
  const all = allTimelinePaths();
  const chosen = vscode.workspace.getConfiguration('dtlReader').get('wordCountTimelines', []) || [];
  if (!Array.isArray(chosen) || chosen.length === 0) { return all; }
  const wanted = new Set(chosen.map(path => String(path).toLowerCase()));
  return all.filter(resPath => wanted.has(resPath.toLowerCase()));
}

/**
 * The whole game's timelines, read: an open one as it is in its editor
 * (unsaved changes count), the others from disk.
 *
 * @returns {Promise<Map<string, string[]>>} res path -> lines
 */
async function readGameTimelines() {
  return readTimelines(gameTimelinePaths());
}

/**
 * Timelines, read: an open one as it is in its editor (unsaved changes
 * count), the others from disk.
 *
 * @param {string[]} resPaths
 * @returns {Promise<Map<string, string[]>>} res path -> lines
 */
async function readTimelines(resPaths) {
  const project = require('../project');
  const open = new Map();
  for (const document of vscode.workspace.textDocuments) {
    const resPath = document.languageId === 'dtl' ? project.toResPath(document.uri) : null;
    if (resPath) { open.set(resPath.toLowerCase(), syntax.documentLines(document)); }
  }
  const files = new Map();
  for (const resPath of resPaths) {
    if (open.has(resPath.toLowerCase())) { files.set(resPath, open.get(resPath.toLowerCase())); continue; }
    try { files.set(resPath, Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(resPath))).toString('utf8').split(/\r?\n/)); } catch (error) { /* unreadable: left out */ }
  }
  return files;
}

/**
 * The counts of several timelines, added up (each counted on its own, so a
 * line continued with "\" never runs into the next file).
 *
 * @param {Map<string, string[]>} files
 * @param {string | null} language
 */
function countFiles(files, language) {
  const total = countLines([], language);
  for (const lines of files.values()) {
    const part = countLines(lines, language);
    for (const key of ['words', 'characters', 'textLines', 'boxes', 'choices', 'untranslated']) { total[key] += part[key]; }
    for (const kind of Object.keys(total.byKind)) { total.byKind[kind].lines += part.byKind[kind].lines; total.byKind[kind].words += part.byKind[kind].words; }
    for (const [speaker, words] of part.bySpeaker) { total.bySpeaker.set(speaker, (total.bySpeaker.get(speaker) || 0) + words); }
  }
  return total;
}

/** Choose the timelines counted in the whole game (dtlReader.wordCountTimelines). */
async function pickGameTimelines() {
  const all = allTimelinePaths();
  if (all.length === 0) { vscode.window.showInformationMessage('DTL Reader: no .dtl file in this project.'); return; }
  const counted = new Set(gameTimelinePaths());
  const picked = await vscode.window.showQuickPick(all.map(resPath => ({ label: resPath.replace(/^res:\/\//, ''), resPath, picked: counted.has(resPath) })), {
    canPickMany: true, matchOnDescription: true, title: 'Timelines counted in the whole game', placeHolder: 'Leave out tests, demos, mods...',
  });
  testHooks.lastPick = { list: 'timelines', result: picked ? 'picked' : 'cancelled' };
  if (!picked) { return; }
  if (picked.length === 0) { vscode.window.showInformationMessage('DTL Reader: pick at least one timeline for the whole game (nothing was changed).'); return; }
  // All of them: saved as [] (a new timeline is then counted too).
  const value = picked.length === all.length ? [] : picked.map(item => item.resPath);
  await saveSetting('wordCountTimelines', value);
}

/**
 * Saves a dtlReader setting of the word count menu (the workspace's, else the
 * user's). When VS Code can't write it (a read-only settings file, a settings
 * file it can't read...), says so instead of losing the choice silently.
 *
 * @returns {Promise<boolean>} saved
 */
async function saveSetting(key, value) {
  const target = vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  try {
    await vscode.workspace.getConfiguration('dtlReader').update(key, value, target);
    return true;
  } catch (error) {
    const reason = error && error.message ? error.message : String(error);
    const unsaved = unsavedSettingsDocument();
    const SAVE = 'Save settings.json and retry';
    const OPEN = 'Open settings.json';
    const buttons = unsaved ? [SAVE, OPEN] : settingsFileUri() ? [OPEN] : [];
    // Not awaited: the buttons answer later (a test or a caller never waits on the person).
    vscode.window.showErrorMessage(`DTL Reader: your choice could not be saved in dtlReader.${key} (${reason}).`, ...buttons).then(async answer => {
      if (answer === SAVE) {
        const document = unsavedSettingsDocument();
        if (document && !(await document.save())) { vscode.window.showErrorMessage('DTL Reader: settings.json could not be saved (read-only?). Nothing was changed.'); return; }
        await saveSetting(key, value); // says so again if it still fails
        if (key === 'narratorCharacters') { updateWordCount(); }
      } else if (answer === OPEN) {
        await vscode.window.showTextDocument(unsavedSettingsDocument() || settingsFileUri());
      }
    });
    return false;
  }
}

/** The workspace settings file: a .code-workspace file, else the first folder's .vscode/settings.json (null: no folder open). */
function settingsFileUri() {
  if (vscode.workspace.workspaceFile && vscode.workspace.workspaceFile.scheme === 'file') { return vscode.workspace.workspaceFile; }
  const folder = (vscode.workspace.workspaceFolders || [])[0];
  return folder ? vscode.Uri.joinPath(folder.uri, '.vscode', 'settings.json') : null;
}

/** The workspace settings file, when it is open with unsaved changes (VS Code then refuses to write any setting). */
function unsavedSettingsDocument() {
  const uri = settingsFileUri();
  if (!uri) { return null; }
  return vscode.workspace.textDocuments.find(document => document.isDirty && document.uri.toString() === uri.toString()) || null;
}

/** For the tests only: the open menu, and how the last pick list ended. */
const testHooks = { menu: null, lastPick: null };

/** The "Selected .dtl" choice, kept until VS Code closes (never saved in the settings). @type {string[]} */
let lastSelected = [];

/**
 * Choose timelines to count just for now ("Selected .dtl"): not saved, so the
 * whole game's list (dtlReader.wordCountTimelines) stays as it is. Opens with
 * the last choice ticked, or the current timeline the first time.
 *
 * @param {vscode.TextDocument} document the current timeline
 * @returns {Promise<string[] | undefined>} the res paths, or undefined when cancelled
 */
async function pickSelectedTimelines(document) {
  const all = allTimelinePaths();
  if (all.length === 0) { vscode.window.showInformationMessage('DTL Reader: no .dtl file in this project.'); return undefined; }
  const current = require('../project').toResPath(document.uri);
  const ticked = new Set((lastSelected.length > 0 ? lastSelected : [current]).filter(Boolean).map(path => path.toLowerCase()));
  const picked = await vscode.window.showQuickPick(all.map(resPath => ({ label: resPath.replace(/^res:\/\//, ''), resPath, picked: ticked.has(resPath.toLowerCase()) })), {
    canPickMany: true, matchOnDescription: true, title: 'Timelines to count, just for now', placeHolder: 'Not saved: the whole game\'s list stays as it is',
  });
  testHooks.lastPick = { list: 'selected', result: picked ? 'picked' : 'cancelled' };
  if (!picked) { return undefined; }
  if (picked.length === 0) { vscode.window.showInformationMessage('DTL Reader: pick at least one timeline to count.'); return undefined; }
  lastSelected = picked.map(item => item.resPath);
  return lastSelected;
}

/** Choose the characters counted as narration (dtlReader.narratorCharacters), from the project's. */
async function pickNarrators() {
  const state = require('../state');
  const current = narratorCharacters();
  const names = [...new Set([...(state.cachedCharacterNames || []), ...current])].sort((a, b) => a.localeCompare(b));
  if (names.length === 0) { vscode.window.showInformationMessage('DTL Reader: this project has no Dialogic characters (project.godot dch_directory).'); return; }
  const picked = await vscode.window.showQuickPick(names.map(name => ({ label: name, picked: current.has(name) })), {
    canPickMany: true, title: 'Characters whose lines count as narration', placeHolder: 'A narrator character, an inner voice...',
  });
  testHooks.lastPick = { list: 'narrators', result: picked ? 'picked' : 'cancelled' };
  if (!picked) { return; }
  if (await saveSetting('narratorCharacters', picked.map(item => item.label))) { updateWordCount(); }
}

Object.assign(module.exports, {
  testHooks,
  saveSetting,
  unsavedSettingsDocument,
  readingTime,
  showWordCountDetails,
  pickNarrators,
  pickGameTimelines,
  gameTimelinePaths,
  readTimelines,
  readGameTimelines,
  countFiles,
  readableText,
  countWords,
  shownText,
  countLines,
  createWordCountItem,
  scheduleWordCount,
  updateWordCount,
});
