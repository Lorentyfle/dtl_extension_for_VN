// -----------------------------------------------------------------------------
// Dialogic glossaries: words colored in text, hover, Ctrl+Click, suggestions.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const resources = require('../godot/resources');
const documentation = require('../documentation');
const project = require('../project');
const csvTranslations = require('../translation/translations');
const translationView = require('../translation/view');
const bbcodePreview = require('./bbcode-preview');

// =============================================================================
// GLOSSARY
// =============================================================================
// Dialogic's glossaries (.tres DialogicGlossary resources listed in
// project.godot's `dialogic/glossary/glossary_files`): words that get a
// colored link in the game's text, with a title, a text and extra info.
// Here, those words get their color with a dotted underline in dialogue,
// narration and choices, and hovering one shows the entry.

/** project.godot's `dialogic/glossary/default_color` (Godot's POWDER_BLUE by default), as CSS. @type {string} */
let glossaryDefaultColor = 'rgba(176, 224, 230, 1)';

/** project.godot's `dialogic/glossary/default_case_sensitive` (true by default). @type {boolean} */
let glossaryDefaultCaseSensitive = true;

/** One regular expression per entry (its name and alternatives, plus their translation in translation mode). @type {{entry: GlossaryEntry, pattern: RegExp}[]} */
let glossaryPatterns = [];

/**
 * The glossary patterns for the current translation language: like
 * Dialogic in a translated game, an entry is also recognized by its
 * translated name and alternatives (CSV keys .../name and .../alternatives,
 * comma-separated).
 *
 * @returns {{entry: GlossaryEntry, pattern: RegExp}[]}
 */
function getGlossaryPatterns() {
  const language = csvTranslations.getTranslationLanguage() || '';
  const key = `${language}|${state.translationsVersion}`;
  if (key === state.glossaryPatternsKey) { return glossaryPatterns; }
  const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  glossaryPatterns = state.cachedGlossaryEntries.filter(entry => entry.name).map(entry => {
    const words = [entry.name, ...entry.alternatives];
    if (language && entry.glossaryId && entry.entryId) {
      const base = `Glossary/${entry.glossaryId}/${entry.entryId}`;
      words.push(csvTranslations.getTranslation(`${base}/name`, language), ...csvTranslations.getTranslation(`${base}/alternatives`, language).split(',').map(word => word.trim()));
    }
    const unique = [...new Set(words.filter(Boolean))].sort((a, b) => b.length - a.length).map(escapeRegex);
    const caseSensitive = entry.caseSensitive === null ? glossaryDefaultCaseSensitive : entry.caseSensitive;
    // Whole words, like Dialogic's (?<=\W|^)(?<!\\)(word)(?!])(?=\W|$)
    return { entry, pattern: new RegExp(`(?<![\\p{L}\\p{N}_\\\\])(?:${unique.join('|')})(?![\\p{L}\\p{N}_\\]])`, caseSensitive ? 'gu' : 'giu') };
  });
  state.glossaryPatternsKey = key;
  return glossaryPatterns;
}

/**
 * Parse a DialogicGlossary `.tres` file into its entries. Its `entries`
 * dictionary maps each entry name to the entry (a dictionary), and each
 * alternative word to the entry's name (a plain string) - only the
 * dictionaries are entries.
 *
 * @param {string} text - raw .tres content
 * @param {string} file - its res:// path
 * @returns {GlossaryEntry[]}
 */
function parseGlossaryResource(text, file) {
  const resourceSection = text.slice(Math.max(0, text.indexOf('[resource]')));
  if (/(?:^|\n)enabled\s*=\s*false/.test(resourceSection)) { return []; }
  const glossaryIdMatch = resourceSection.match(/(?:^|\n)_translation_id\s*=\s*"([^"]*)"/);
  const headerMatch = resourceSection.match(/(?:^|\n)entries\s*=\s*\{/);
  if (!headerMatch) { return []; }
  const body = resources.extractBalancedBraces(resourceSection, headerMatch.index + headerMatch[0].length - 1);
  if (body === null) { return []; }
  const entries = [];
  for (const { key, childBody } of resources.scanDictEntries(body)) {
    if (childBody === null) { continue; } // an alternative -> entry name alias
    const fields = new Map(resources.scanDictEntries(childBody).map(field => [field.key, field.rawValue]));
    if (fields.get('enabled') === 'false') { continue; }
    const caseSensitive = fields.get('case_sensitive');
    entries.push({
      key,
      name: resources.gdLiteralToText(fields.get('name')) || key,
      alternatives: resources.gdArrayToStrings(fields.get('alternatives')),
      title: resources.gdLiteralToText(fields.get('title')),
      text: resources.gdLiteralToText(fields.get('text')),
      extra: resources.gdLiteralToText(fields.get('extra')),
      color: fields.get('color') ? resources.parseGodotColor(fields.get('color')) : null,
      caseSensitive: caseSensitive === 'true' ? true : caseSensitive === 'false' ? false : null,
      file,
      glossaryId: glossaryIdMatch ? glossaryIdMatch[1] : null,
      entryId: fields.has('_translation_id') ? resources.gdLiteralToText(fields.get('_translation_id')) : null,
    });
  }
  return entries;
}

// =============================================================================
// GLOSSARY ENTRIES DIALOGIC CAN'T TRANSLATE (2.4.0)
// =============================================================================
// With translations on, Dialogic finds an entry's translation by the key
// Glossary/<glossary id>/<entry id>/<property>; with no entry id (an entry
// added by hand) or no glossary id, get_property_translation_key() returns ""
// (Modules/Glossary/glossary_resource.gd:275-277) and the entry is never
// translated. Dialogic's Update translations gives them ids
// (Editor/Settings/CoreSettingsPages/csv_file.gd:243); the quick fix does what
// DialogicUtil.get_next_translation_id() does (Core/DialogicUtil.gd:226).

/** project.godot's `dialogic/translation/enabled`. @type {boolean} */
let translationEnabled = false;
/** The glossary files' problems (own collection: closing the .tres mustn't clear them). @type {vscode.DiagnosticCollection | null} */
let glossaryCollection = null;

/** @returns {vscode.DiagnosticCollection} */
function glossaryDiagnostics() {
  if (!glossaryCollection) { glossaryCollection = vscode.languages.createDiagnosticCollection('dtl-glossary'); }
  return glossaryCollection;
}

/**
 * The line of an entry's `"key": {` in a glossary .tres, or -1.
 *
 * @param {string[]} lines
 * @param {string} key
 * @returns {number}
 */
function findEntryLine(lines, key) {
  const quoted = JSON.stringify(key);
  return lines.findIndex(line => line.trimStart().startsWith(`${quoted}:`) && line.trimEnd().endsWith('{'));
}

/**
 * Report the entries of one glossary file Dialogic can't translate.
 *
 * @param {string} text - the .tres
 * @param {string} file - its res:// path
 * @param {GlossaryEntry[]} parsed
 */
function publishGlossaryTranslationProblems(text, file, parsed) {
  if (!translationEnabled || parsed.length === 0 || !state.projectRootUri) { return; }
  // Only a DialogicGlossary resource (not any .tres project.godot might list by mistake).
  const head = text.split(/\r?\n/).slice(0, 12).join('\n');
  if (!/script_class\s*=\s*"DialogicGlossary"/.test(head) && !/Modules\/Glossary\/glossary_resource\.gd"/.test(head)) { return; }
  const problems = require('../diagnostics/index');
  const lines = text.split(/\r?\n/);
  const diagnostics = [];
  if (!parsed[0].glossaryId) {
    const line = Math.max(0, lines.findIndex(candidate => candidate.trim() === '[resource]'));
    problems.pushDiagnostic(diagnostics, 'glossaryMissingTranslationId', new vscode.Range(line, 0, line, lines[line].length),
      'This glossary has no translation id (_translation_id): with translations on, none of its entries is translated. Dialogic\'s Settings > Translation > Update translations gives it one.');
  } else {
    for (const entry of parsed) {
      if (entry.entryId) { continue; }
      const line = findEntryLine(lines, entry.key);
      if (line === -1) { continue; }
      const start = lines[line].indexOf('"');
      problems.pushDiagnostic(diagnostics, 'glossaryMissingTranslationId', new vscode.Range(line, start, line, start + JSON.stringify(entry.key).length),
        `"${entry.key}" has no translation id (_translation_id), so Dialogic never translates it (glossary_resource.gd:275). Quick fix: give it one; then Dialogic's Update translations adds its CSV rows.`);
    }
  }
  glossaryDiagnostics().set(project.resolveResourcePath(file), diagnostics);
}

/**
 * Quick fix: give a glossary entry a translation id, the way Dialogic does
 * (project.godot's dialogic/translation/id_counter + 1, written in hex).
 *
 * @param {vscode.TextDocument} document - the glossary .tres
 * @param {vscode.Range} range
 * @param {vscode.CodeActionContext} context
 * @returns {Promise<vscode.CodeAction[]>}
 */
async function provideGlossaryFixes(document, range, context) {
  const fixes = [];
  const diagnostic = context.diagnostics.find(candidate => candidate.code === 'glossaryMissingTranslationId' && candidate.range.start.line !== undefined);
  if (!diagnostic || !state.projectRootUri) { return fixes; }
  const line = document.lineAt(diagnostic.range.start.line).text;
  const key = (line.match(/^\s*("(?:[^"\\]|\\.)*")\s*:\s*\{\s*$/) || [])[1];
  if (!key) { return fixes; }
  const projectUri = vscode.Uri.joinPath(state.projectRootUri, 'project.godot');
  const projectDoc = await vscode.workspace.openTextDocument(projectUri);
  const projectText = projectDoc.getText();
  const projectLines = projectText.split(/\r?\n/);
  const section = projectLines.findIndex(candidate => candidate.trim() === '[dialogic]');
  if (section === -1) { return fixes; }
  let end = projectLines.findIndex((candidate, index) => index > section && /^\[.+\]\s*$/.test(candidate.trim()));
  if (end === -1) { end = projectLines.length; }
  const counterLine = projectLines.findIndex((candidate, index) => index > section && index < end && /^translation\/id_counter\s*=/.test(candidate.trim()));
  const counter = (counterLine === -1 ? 16 : parseInt(projectLines[counterLine].split('=')[1], 10)) + 1;
  if (!Number.isFinite(counter)) { return fixes; }
  const id = counter.toString(16);
  const indent = line.slice(0, line.length - line.trimStart().length);
  const action = new vscode.CodeAction(`Give ${key} a translation id (${id}) - close Godot first: an open Godot keeps its own id counter`, vscode.CodeActionKind.QuickFix);
  action.edit = new vscode.WorkspaceEdit();
  // Dialogic's "Remove translation ids" leaves `"_translation_id": ""`
  // (glossary_resource.gd:243): replace it - a second key would lose to it.
  let existing = -1;
  for (let at = diagnostic.range.start.line + 1, depth = 1; at < document.lineCount && depth > 0; at++) {
    const text = document.lineAt(at).text;
    if (depth === 1 && /^\s*"_translation_id"\s*:/.test(text)) { existing = at; break; }
    depth += (text.match(/\{/g) || []).length - (text.match(/\}/g) || []).length;
  }
  if (existing !== -1) {
    const text = document.lineAt(existing).text;
    action.edit.replace(document.uri, new vscode.Range(existing, 0, existing, text.length), text.replace(/("_translation_id"\s*:\s*)"[^"]*"/, `$1"${id}"`));
  } else {
    action.edit.insert(document.uri, new vscode.Position(diagnostic.range.start.line + 1, 0), `${indent}"_translation_id": "${id}",${document.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'}`);
  }
  if (counterLine === -1) {
    action.edit.insert(projectUri, new vscode.Position(section + 1, 0), `translation/id_counter=${counter}${projectDoc.eol === vscode.EndOfLine.CRLF ? '\r\n' : '\n'}`);
  } else {
    action.edit.replace(projectUri, new vscode.Range(counterLine, 0, counterLine, projectLines[counterLine].length), `translation/id_counter=${counter}`);
  }
  action.diagnostics = [diagnostic];
  action.isPreferred = true;
  // Both files are saved right away: an id counter left unsaved in project.godot
  // would give the same id twice later.
  action.command = { command: 'dtlReader.saveFiles', title: 'Save the glossary and project.godot', arguments: [document.uri, projectUri] };
  fixes.push(action);
  return fixes;
}

/**
 * Re-read the glossary settings and files listed in project.godot.
 *
 * @param {string} dialogicSection - project.godot's [dialogic] section text
 */
async function refreshGlossaries(dialogicSection) {
  const filesMatch = dialogicSection.match(/(?:^|\n)glossary\/glossary_files\s*=\s*([^\n]*)/);
  const colorMatch = dialogicSection.match(/(?:^|\n)glossary\/default_color\s*=\s*(Color\([^)]*\))/);
  const caseMatch = dialogicSection.match(/(?:^|\n)glossary\/default_case_sensitive\s*=\s*(true|false)/);
  glossaryDefaultColor = (colorMatch && resources.parseGodotColor(colorMatch[1])) || 'rgba(176, 224, 230, 1)';
  glossaryDefaultCaseSensitive = caseMatch ? caseMatch[1] === 'true' : true;
  const entries = [];
  translationEnabled = /(?:^|\n)translation\/enabled\s*=\s*true/.test(dialogicSection);
  glossaryDiagnostics().clear();
  for (const file of resources.gdArrayToStrings(filesMatch ? filesMatch[1] : '')) {
    try {
      const text = Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(file))).toString('utf8');
      const parsed = parseGlossaryResource(text, file);
      entries.push(...parsed);
      publishGlossaryTranslationProblems(text, file, parsed);
    } catch (error) {
      console.error(`DTL Reader: glossary "${file}" (from project.godot) could not be read.`, error);
    }
  }
  state.cachedGlossaryEntries = entries;
  state.cachedGlossaryFiles = resources.gdArrayToStrings(filesMatch ? filesMatch[1] : '');
  state.glossaryPatternsKey = null; // rebuilt on next use
  vscode.workspace.textDocuments.forEach(applyGlossaryLanguage); // glossary files already open get their language
}

/**
 * Glossary words of one line: which entry, and where - only in its
 * player-facing text, never inside a `[tag]` or a `{variable}`.
 *
 * @param {vscode.TextDocument} document
 * @param {string} text
 * @returns {{entry: GlossaryEntry, start: number, end: number}[]}
 */
function findGlossaryWords(document, text) {
  const patterns = getGlossaryPatterns();
  if (patterns.length === 0) { return []; }
  const from = bbcodePreview.bbcodePreviewStart(document, text);
  if (from === -1) { return []; }
  const blocked = new Array(text.length).fill(false);
  const blockPattern = /\[[^\]]*\]|\{[^}]*\}|#id:\S+/g;
  let block;
  while ((block = blockPattern.exec(text)) !== null) { for (let i = block.index; i < block.index + block[0].length; i++) { blocked[i] = true; } }
  const found = [];
  const taken = new Array(text.length).fill(false);
  for (const { entry, pattern } of patterns) {
    pattern.lastIndex = from;
    let match;
    while ((match = pattern.exec(text)) !== null) {
      const start = match.index;
      const end = start + match[0].length;
      let free = true;
      for (let i = start; i < end; i++) { if (blocked[i] || taken[i]) { free = false; break; } }
      if (!free) { continue; }
      for (let i = start; i < end; i++) { taken[i] = true; }
      found.push({ entry, start, end });
    }
  }
  return found;
}

/**
 * Hover on a glossary word: its title, text and extra info (translated in
 * translation mode), and the glossary it comes from.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.Hover | undefined}
 */
function provideGlossaryHover(document, position) {
  const text = document.lineAt(position.line).text;
  const hit = findGlossaryWords(document, text).find(word => position.character >= word.start && position.character <= word.end);
  if (!hit) { return undefined; }
  const { entry } = hit;
  const language = csvTranslations.getTranslationLanguage();
  const translated = property => {
    if (!language || !entry.glossaryId || !entry.entryId) { return ''; }
    return csvTranslations.getTranslation(`Glossary/${entry.glossaryId}/${entry.entryId}/${property}`, language);
  };
  const markdown = new vscode.MarkdownString();
  const title = translated('title') || (language ? translated('name') : '') || entry.title || entry.name;
  markdown.appendMarkdown(entry.color || glossaryDefaultColor ? `${documentation.createColoredTitleMarkdown(title, entry.color || glossaryDefaultColor)}\n\n` : `**${title}**\n\n`);
  const body = translated('text') || entry.text;
  if (body) { markdown.appendMarkdown(`${body}\n\n`); }
  const extra = translated('extra') || entry.extra;
  if (extra) { markdown.appendMarkdown(`_${extra}_\n\n`); }
  const words = [entry.name, ...entry.alternatives].filter(word => word !== title);
  markdown.appendMarkdown(`Glossary \`${entry.file}\`${words.length > 0 ? ` - also written: ${words.map(word => `\`${word}\``).join(', ')}` : ''}`);
  if (translationEnabled && (!entry.glossaryId || !entry.entryId)) {
    markdown.appendMarkdown(`\n\n⚠ Not translated: ${entry.glossaryId ? 'this entry' : 'its glossary'} has no translation id.`);
  }
  return new vscode.Hover(markdown, new vscode.Range(position.line, hit.start, position.line, hit.end));
}

/**
 * Go to Definition (Ctrl+click) on a glossary word: the entry in its
 * glossary `.tres` file - the line of its key in the `entries` dictionary.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {Promise<vscode.Location | undefined>}
 */
async function provideGlossaryDefinition(document, position) {
  const hit = findGlossaryWords(document, document.lineAt(position.line).text)
    .find(word => position.character >= word.start && position.character <= word.end);
  if (!hit || !state.projectRootUri) { return undefined; }
  const uri = project.resolveResourcePath(hit.entry.file);
  let text;
  try { text = await project.readDocumentText(uri); } catch (error) { return undefined; }
  const entriesStart = Math.max(0, text.search(/(?:^|\n)entries\s*=\s*\{/));
  const escapedKey = hit.entry.key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/"/g, '\\\\"');
  const keyMatch = new RegExp(`&?"${escapedKey}"\\s*:\\s*\\{`).exec(text.slice(entriesStart));
  const offset = keyMatch ? entriesStart + keyMatch.index + (keyMatch[0].startsWith('&') ? 1 : 0) : 0;
  const before = text.slice(0, offset);
  const line = (before.match(/\n/g) || []).length;
  const character = offset - (before.lastIndexOf('\n') + 1);
  return new vscode.Location(uri, new vscode.Position(line, character));
}

/** Decoration type per glossary color. @type {Map<string, vscode.TextEditorDecorationType>} */
const glossaryDecorationTypes = new Map();

/**
 * Color the glossary words of an editor (`dtlReader.preview.glossary`),
 * like Dialogic does in the game, with a dotted underline to show they
 * can be hovered.
 *
 * @param {vscode.TextEditor} editor
 */
function updateGlossaryDecorations(editor) {
  if (!editor) { return; }
  const document = editor.document;
  const glossaryFile = isGlossaryFile(document);
  const applies = document.languageId === 'dtl' || document.uri.scheme === translationView.TRANSLATION_VIEW_SCHEME || glossaryFile;
  const enabled = applies && vscode.workspace.getConfiguration('dtlReader').get('preview.glossary', true);
  const byColor = new Map();
  if (enabled && glossaryFile) {
    // 2.4.0: in the glossary .tres itself, each entry's name (and each
    // alternative pointing to it) in the entry's colour, like in a timeline.
    const lines = document.getText().split(/\r?\n/);
    const entries = parseGlossaryResource(document.getText(), '');
    const colorOf = new Map(entries.map(entry => [entry.key, entry.color || glossaryDefaultColor]));
    for (let line = 0; line < lines.length; line++) {
      const match = /^(\s*)("(?:[^"\\]|\\.)*")\s*:\s*(\{|"((?:[^"\\]|\\.)*)")/.exec(lines[line]);
      if (!match) { continue; }
      let key;
      try { key = JSON.parse(match[2]); } catch (error) { continue; }
      const color = match[3] === '{' ? colorOf.get(key) : colorOf.get(match[4]);
      if (!color) { continue; }
      if (!byColor.has(color)) { byColor.set(color, []); }
      byColor.get(color).push(new vscode.Range(line, match[1].length, line, match[1].length + match[2].length));
    }
  } else if (enabled) {
    for (let line = 0; line < document.lineCount; line++) {
      for (const word of findGlossaryWords(document, document.lineAt(line).text)) {
        const color = word.entry.color || glossaryDefaultColor;
        if (!byColor.has(color)) { byColor.set(color, []); }
        byColor.get(color).push(new vscode.Range(line, word.start, line, word.end));
      }
    }
  }
  for (const color of byColor.keys()) {
    if (!glossaryDecorationTypes.has(color)) {
      glossaryDecorationTypes.set(color, vscode.window.createTextEditorDecorationType({ color, textDecoration: 'underline dotted' }));
    }
  }
  for (const [color, type] of glossaryDecorationTypes) { editor.setDecorations(type, byColor.get(color) || []); }
}

/**
 * Whether a document is for sure a glossary: one of the files project.godot
 * lists (`dialogic/glossary/glossary_files`) AND a DialogicGlossary resource
 * itself (`script_class="DialogicGlossary"` in its header, or Dialogic's
 * glossary_resource.gd as its script). Every other .tres is left alone.
 *
 * @param {vscode.TextDocument} document
 * @returns {boolean}
 */
function isGlossaryFile(document) {
  if (!state.projectRootUri || !document.uri.fsPath.toLowerCase().endsWith('.tres')) { return false; }
  const path = document.uri.fsPath.toLowerCase();
  if (!(state.cachedGlossaryFiles || []).some(file => project.resolveResourcePath(file).fsPath.toLowerCase() === path)) { return false; }
  const head = document.getText(new vscode.Range(0, 0, Math.min(document.lineCount, 12), 0));
  return /script_class\s*=\s*"DialogicGlossary"/.test(head) || /Modules\/Glossary\/glossary_resource\.gd"/.test(head);
}

/**
 * Where a position is in a glossary .tres: a resource property (`enabled =`),
 * an entry's name (a key of `entries`), or an entry's field (a key inside an
 * entry), with the `{ }` depth of its line.
 *
 * @param {vscode.TextDocument} document
 * @param {number} line
 * @returns {{depth: number, entryKey: string | null}} entryKey: the entry the line is inside (depth 2)
 */
function glossaryDepthAt(document, line) {
  let depth = 0;
  let entryKey = null;
  for (let at = 0; at < line; at++) {
    const text = document.lineAt(at).text.replace(/"(?:[^"\\]|\\.)*"/g, '""'); // braces inside strings don't count
    const key = /^\s*("(?:[^"\\]|\\.)*")\s*:\s*\{/.exec(document.lineAt(at).text);
    if (depth === 1 && key) { try { entryKey = JSON.parse(key[1]); } catch (error) { entryKey = null; } }
    depth += (text.match(/\{/g) || []).length - (text.match(/\}/g) || []).length;
    if (depth < 2) { entryKey = depth === 1 ? entryKey : null; }
  }
  return { depth, entryKey };
}

/**
 * Hover in a glossary .tres: what a resource property or an entry field
 * means, and an entry's name with its colour.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.Hover | undefined}
 */
function provideGlossaryFileHover(document, position) {
  if (!isGlossaryFile(document)) { return undefined; }
  const glossaryKeys = require('../docs/glossary-keys');
  const text = document.lineAt(position.line).text;
  const { depth } = glossaryDepthAt(document, position.line);
  const property = /^([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(text);
  const key = /^(\s*)("(?:[^"\\]|\\.)*")\s*:/.exec(text);
  const show = (name, info, where, start, length) => {
    const markdown = new vscode.MarkdownString(`**${name}**: \`${info.type}\` _(${where})_\n\n${info.doc}`);
    return new vscode.Hover(markdown, new vscode.Range(position.line, start, position.line, start + length));
  };
  if (property && depth === 0 && position.character <= property[1].length && glossaryKeys.GLOSSARY_RESOURCE_KEYS[property[1]]) {
    return show(property[1], glossaryKeys.GLOSSARY_RESOURCE_KEYS[property[1]], 'glossary', 0, property[1].length);
  }
  if (!key || position.character < key[1].length || position.character > key[1].length + key[2].length) { return undefined; }
  let name;
  try { name = JSON.parse(key[2]); } catch (error) { return undefined; }
  if (depth === 2 && glossaryKeys.GLOSSARY_ENTRY_KEYS[name]) {
    return show(name, glossaryKeys.GLOSSARY_ENTRY_KEYS[name], 'glossary entry', key[1].length, key[2].length);
  }
  if (depth === 1) {
    const entry = parseGlossaryResource(document.getText(), '').find(candidate => candidate.key === name);
    const markdown = new vscode.MarkdownString();
    if (entry) {
      markdown.appendMarkdown(`${documentation.createColoredTitleMarkdown(entry.title || entry.name, entry.color || glossaryDefaultColor)}\n\n`);
      if (entry.text) { markdown.appendMarkdown(`${entry.text}\n\n`); }
      markdown.appendMarkdown(`_Glossary entry${entry.alternatives.length ? ` - also written: ${entry.alternatives.map(word => `\`${word}\``).join(', ')}` : ''}_`);
    } else {
      markdown.appendMarkdown(`_An alternative word: it shows the entry it names._`);
    }
    return new vscode.Hover(markdown, new vscode.Range(position.line, key[1].length, position.line, key[1].length + key[2].length));
  }
  return undefined;
}

/**
 * Suggestions in a glossary .tres: inside an entry, the fields it doesn't
 * have yet; at the start of a line of `[resource]`, its properties.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.CompletionItem[] | undefined}
 */
function provideGlossaryFileCompletions(document, position) {
  if (!isGlossaryFile(document)) { return undefined; }
  const glossaryKeys = require('../docs/glossary-keys');
  const before = document.lineAt(position.line).text.slice(0, position.character);
  const { depth, entryKey } = glossaryDepthAt(document, position.line);
  if (depth === 2 && /^\s*"?[A-Za-z_]*$/.test(before)) {
    const quoted = before.trimStart().startsWith('"');
    // The fields this entry already has: its lines, from its `"Name": {` to its `}`.
    const present = new Set();
    for (let at = position.line - 1; at >= 0; at--) {
      const text = document.lineAt(at).text;
      if (/^\s*"(?:[^"\\]|\\.)*"\s*:\s*\{\s*$/.test(text)) { break; }
      const field = /^\s*"([A-Za-z_]+)"\s*:/.exec(text);
      if (field) { present.add(field[1]); }
    }
    for (let at = position.line + 1; at < document.lineCount; at++) {
      const text = document.lineAt(at).text;
      if (text.trim().startsWith('}')) { break; }
      const field = /^\s*"([A-Za-z_]+)"\s*:/.exec(text);
      if (field) { present.add(field[1]); }
    }
    void entryKey;
    return Object.entries(glossaryKeys.GLOSSARY_ENTRY_KEYS).filter(([name]) => !present.has(name) && name !== 'regex_options').map(([name, info]) => {
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Property);
      item.detail = info.type;
      item.documentation = new vscode.MarkdownString(info.doc);
      item.insertText = new vscode.SnippetString(`${quoted ? '' : '"'}${name}": \${1:${info.value.replace(/[$}\\]/g, '\\$&')}},`);
      if (quoted) { item.range = new vscode.Range(position.line, before.lastIndexOf('"') + 1, position.line, position.character + (document.lineAt(position.line).text[position.character] === '"' ? 1 : 0)); }
      return item;
    });
  }
  if (depth === 0 && /^[A-Za-z_]*$/.test(before)) {
    return Object.entries(glossaryKeys.GLOSSARY_RESOURCE_KEYS).map(([name, info]) => {
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Property);
      item.detail = info.type;
      item.documentation = new vscode.MarkdownString(info.doc);
      return item;
    });
  }
  return undefined;
}

/**
 * Give a glossary file the Dialogic Glossary language (dtlReader.glossary.ownLanguage).
 *
 * @param {vscode.TextDocument} document
 */
function applyGlossaryLanguage(document) {
  if (document.languageId === 'dtl-glossary' || !vscode.workspace.getConfiguration('dtlReader').get('glossary.ownLanguage', true)) { return; }
  if (isGlossaryFile(document)) { vscode.languages.setTextDocumentLanguage(document, 'dtl-glossary').then(undefined, () => undefined); }
}

/** Token types of a glossary .tres: standard ones, so every theme colours them. */
const GLOSSARY_FILE_LEGEND = new vscode.SemanticTokensLegend(['type', 'property', 'class', 'string', 'number', 'keyword', 'function', 'comment']);

/**
 * Colours for a glossary .tres (2.4.0): plain text otherwise when no
 * extension knows Godot resources. Section headers, properties, entry names
 * (their own colour comes from a decoration), field names, strings, numbers,
 * true / false, Color() / ExtResource().
 *
 * @param {vscode.TextDocument} document
 * @returns {vscode.SemanticTokens}
 */
function provideGlossaryFileTokens(document) {
  const builder = new vscode.SemanticTokensBuilder(GLOSSARY_FILE_LEGEND);
  // In the Dialogic Glossary language, its grammar colours the file with the DTL palette.
  if (document.languageId === 'dtl-glossary' || !isGlossaryFile(document)) { return builder.build(); }
  const type = name => GLOSSARY_FILE_LEGEND.tokenTypes.indexOf(name);
  let depth = 0;
  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text;
    const header = /^\[([A-Za-z_]+)/.exec(text);
    if (header) {
      builder.push(line, 1, header[1].length, type('type'));
      for (const attribute of text.matchAll(/\s([A-Za-z_]+)=/g)) { builder.push(line, attribute.index + 1, attribute[1].length, type('property')); }
      for (const value of text.matchAll(/"[^"]*"/g)) { builder.push(line, value.index, value[0].length, type('string')); }
      continue;
    }
    if (depth === 0) {
      const property = /^([A-Za-z_][A-Za-z0-9_/]*)\s*=/.exec(text);
      if (property) { builder.push(line, 0, property[1].length, type('property')); }
    }
    // Strings, keys, numbers, words - outside strings, tracking the { } depth.
    const token = /("(?:[^"\\]|\\.)*")(\s*:)?|(-?\b\d+(?:\.\d+)?\b)|\b(true|false|null)\b|\b(Color|ExtResource|SubResource|Vector2|PackedStringArray)(?=\()|([{}])/g;
    let match;
    while ((match = token.exec(text)) !== null) {
      if (match[1]) {
        // A key: an entry's name at depth 1, a field's name deeper.
        const kind = match[2] ? (depth === 1 ? 'class' : 'property') : 'string';
        builder.push(line, match.index, match[1].length, type(kind));
      } else if (match[3]) {
        builder.push(line, match.index, match[3].length, type('number'));
      } else if (match[4]) {
        builder.push(line, match.index, match[4].length, type('keyword'));
      } else if (match[5]) {
        builder.push(line, match.index, match[5].length, type('function'));
      } else if (match[6]) {
        depth += match[6] === '{' ? 1 : -1;
      }
    }
  }
  return builder.build();
}

Object.assign(module.exports, {
  GLOSSARY_FILE_LEGEND,
  provideGlossaryFileTokens,
  provideGlossaryFileHover,
  provideGlossaryFileCompletions,
  applyGlossaryLanguage,
  isGlossaryFile,
  parseGlossaryResource,
  refreshGlossaries,
  provideGlossaryHover,
  provideGlossaryDefinition,
  glossaryDecorationTypes,
  updateGlossaryDecorations,
  provideGlossaryFixes,
  publishGlossaryTranslationProblems,
});
