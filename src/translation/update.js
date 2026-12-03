// -----------------------------------------------------------------------------
// "DTL Reader: Update translations" (2.7.0): Dialogic's "Update translations"
// button, from VS Code. Reads every timeline, glossary, character and CSV,
// shows what it would change (update-core.js / update-resources.js plan it),
// and writes only once confirmed:
//   - ` #id:<hex>` after each translatable line that has none (nothing else
//     in the timeline changes: Dialogic would re-save it whole);
//   - glossaries: their ids, alias entries and translation keys; characters:
//     their id (each file changed in place, not re-saved);
//   - the CSV files, rebuilt the way Dialogic rebuilds them (the rows of
//     lines that are gone are dropped: the preview lists them first);
//   - project.godot: the id counter, and the "intern" settings Dialogic notes.
//
// Risky cases are left to Dialogic unless `dtlReader.translation.dialogicLike`
// is on: the translation settings changed since the last Update (Dialogic
// erases every translation CSV and id first, then rebuilds: the CSVs go to the
// recycle bin here), and the `dialogic/translation/locales` setting (emptied).
// -----------------------------------------------------------------------------

const vscode = require('vscode');
const state = require('../state');
const core = require('./update-core');
const extra = require('./update-resources');
const variant = require('../godot/variant-text');

const PREVIEW_SCHEME = 'dtl-update-translations';
/** The preview's text, by uri path. @type {Map<string, string>} */
const previews = new Map();
let previewProvider = null;
const previewChanged = new vscode.EventEmitter();

/** The read-only preview document (no "save?" when it's closed). */
function previewUri(text) {
  if (!previewProvider) {
    previewProvider = vscode.workspace.registerTextDocumentContentProvider(PREVIEW_SCHEME, {
      onDidChange: previewChanged.event,
      provideTextDocumentContent: uri => previews.get(uri.path) || '',
    });
  }
  const uri = vscode.Uri.from({ scheme: PREVIEW_SCHEME, path: '/Update translations - preview.md' });
  previews.set(uri.path, text);
  previewChanged.fire(uri);
  return uri;
}

/**
 * Every file of the project with one of these extensions, in the order
 * Dialogic finds them (DialogicResourceUtil.scan_folder(): folders starting
 * with "." and folders with a .gdignore left out, no hidden entries).
 *
 * @param {string[]} extensions - e.g. [".dtl"]
 * @returns {Promise<Map<string, string[]>>} extension -> res:// paths
 */
async function listProjectFiles(extensions) {
  const found = new Map(extensions.map(extension => [extension, []]));
  const scan = async (uri, resPath) => {
    let entries;
    try { entries = await vscode.workspace.fs.readDirectory(uri); } catch (error) { return; }
    if (entries.some(([name]) => name === '.gdignore')) { return; }
    const types = new Map(entries);
    for (const name of core.godotListingOrder(entries.map(([entryName]) => entryName))) {
      const isFolder = (types.get(name) & vscode.FileType.Directory) !== 0;
      // Godot lists no hidden entry (list_dir_begin(), include_hidden false): dot names outside Windows.
      if (process.platform !== 'win32' && name.startsWith('.')) { continue; }
      if (isFolder && !name.startsWith('.')) { await scan(vscode.Uri.joinPath(uri, name), `${resPath}${name}/`); continue; }
      if (isFolder) { continue; }
      const extension = extensions.find(candidate => name.endsWith(candidate));
      if (extension) { found.get(extension).push(`${resPath}${name}`); }
    }
  };
  await scan(state.projectRootUri, 'res://');
  return found;
}

/** Every .dtl of the project, in Dialogic's order. @returns {Promise<string[]>} */
async function listTimelines() {
  return (await listProjectFiles(['.dtl'])).get('.dtl');
}

/** A file's text, or null when it doesn't exist. */
async function readText(uri) {
  try { return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'); } catch (error) {
    if (error && (error.code === 'FileNotFound' || error.name === 'EntryNotFound (FileSystemError)' || /ENOENT|EntryNotFound|FileNotFound/.test(String(error.message || error.code)))) { return null; }
    throw error;
  }
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/** The strings of a project.godot array value (["a", "b"], PackedStringArray("a")). */
function projectStringList(raw) {
  if (!raw) { return []; }
  try { return variant.stringItems(variant.parseVariant(raw, 0), raw) || []; } catch (error) { return []; }
}

/**
 * The preview: settings used, what each file gets, what is dropped.
 *
 * @param {ReturnType<typeof core.planUpdate>} plan
 * @param {{dialogicLike: boolean, projectChanges: string[], erase?: object}} info
 */
function previewText(plan, info) {
  const { settings } = plan;
  const out = [];
  const modeName = settings.fileMode === core.FILE_MODE.PER_TIMELINE ? 'one CSV per timeline' : 'one CSV for the project';
  out.push('# Update translations - preview', '');
  out.push('Nothing is written until you confirm. Close Godot first: an open Godot keeps its own id counter and may save these files over the changes.', '');
  out.push('## Settings (project.godot, as Dialogic reads them)', '');
  out.push(`- ${modeName}${settings.fileMode === core.FILE_MODE.PER_TIMELINE ? (settings.saveMode === core.SAVE_MODE.INSIDE_TRANSLATION_FOLDER ? ', inside the translation folder' : ', next to each timeline') : ''}`);
  out.push(`- translation folder: ${settings.folder}`, `- original locale: ${settings.originalLocale}`, `- separator rows: ${settings.addSeparator ? 'yes' : 'no'}`, '');
  if (info.erase) {
    const erase = info.erase;
    out.push(`## ERASE first (the settings changed: ${erase.changed.join(', ')}; dtlReader.translation.dialogicLike is on)`, '');
    out.push('Like Dialogic: every translation CSV and #id is removed, then everything is rebuilt with new ids. The rebuilt CSVs start without translations: the old CSVs go to the recycle bin (restore them from there to copy translations back).', '');
    for (const resPath of erase.csvs) { out.push(`- to the recycle bin: ${resPath}`); }
    for (const resPath of erase.translations) { out.push(`- to the recycle bin: ${resPath} (and out of internationalization/locale/translations)`); }
    out.push(`- ${plural(erase.timelineIds, 'line id')} removed from the timelines, then given again below`);
    out.push(`- glossary and character ids removed, then given again below; the id counter starts again at 16`, '');
  }
  const added = plan.timelines.reduce((sum, timeline) => sum + timeline.added.length, 0);
  out.push(`## Timelines: ${plural(added, 'new id')}`, '');
  for (const timeline of plan.timelines) {
    if (timeline.added.length === 0 && timeline.skipped.length === 0) { continue; }
    out.push(`### ${timeline.resPath}`);
    for (const item of timeline.added) { out.push(`- line ${item.line + 1}: \`#id:${item.key.split('/').pop()}\` (${item.key.split('/')[0]})`); }
    for (const item of timeline.skipped) { out.push(`- line ${item.line + 1}: NOT given an id: ${item.reason}. Fix the line, then update again.`); }
    out.push('');
  }
  out.push('## Glossaries', '');
  if (plan.glossaries.length === 0) { out.push('- none listed in project.godot (dialogic/glossary/glossary_files)'); }
  for (const glossary of plan.glossaries) {
    const parts = [];
    if (glossary.newIds.length) { parts.push(`new ids: ${glossary.newIds.map(item => `${item.what} ${item.id}`).join(', ')}`); }
    if (glossary.aliasesAdded) { parts.push(`${plural(glossary.aliasesAdded, 'Glossary/... entry')} added (Dialogic's lookup of translated names)`); }
    if (glossary.write && parts.length === 0) { parts.push('its translation keys updated'); }
    out.push(`- ${glossary.resPath}: ${parts.length ? parts.join('; ') : 'unchanged'}`);
    for (const item of glossary.skipped) { out.push(`  - entry ${item.entry} skipped: ${item.reason}`); }
  }
  out.push('', '## Characters', '');
  const newCharacters = plan.characters.filter(character => character.newId);
  out.push(newCharacters.length ? `- new ids: ${newCharacters.map(character => `${character.resPath} ${character.id}`).join(', ')}` : '- every character already has its id');
  if (plan.characterDuplicates.length) { out.push(`- the same id in ${plan.characterDuplicates.join(', ')}: only the last one gets CSV rows (like Dialogic)`); }
  out.push('', '## CSV files', '');
  for (const csv of plan.csvs) {
    if (!csv.write && !csv.created) { out.push(`- ${csv.resPath}: unchanged`); continue; }
    if (!csv.write) { out.push(`- ${csv.resPath}: not created (nothing to translate)`); continue; }
    out.push(`- ${csv.resPath}: ${csv.created ? 'created' : 'rewritten'} - ${plural(csv.newRows, 'new row')}, ${plural(csv.keptRows, 'row')} kept with their translations${csv.dropped.length ? `, ${plural(csv.dropped.length, 'row')} DROPPED` : ''}`);
    if (csv.localeColumn) { out.push(`  - its first locale column is "${csv.localeColumn}", the original locale is "${settings.originalLocale}": that column is rewritten with the original texts (like Dialogic)`); }
    if (csv.sharedBy && csv.sharedBy.length) { out.push(`  - shared by ${csv.sharedBy.join(', ')} (same file name): both timelines' rows are kept here, where Dialogic's button would keep only the last one's - rename one of them`); }
    for (const key of csv.duplicates) { out.push(`  - \`${key}\` is used by more than one line (a copied #id): both rows get the same translations`); }
    for (const row of csv.dropped) { out.push(`  - dropped \`${row.key}\`${row.translated.length ? ` - had translations: ${row.translated.join(', ')}` : ' (no translations)'}`); }
  }
  out.push('', '## project.godot', '');
  for (const change of info.projectChanges) { out.push(`- ${change}`); }
  if (info.projectChanges.length === 0) { out.push('- unchanged'); }
  return out.join('\n');
}

/**
 * The command.
 *
 * @param {{confirm?: boolean, useTrash?: boolean}} [options] - tests: confirm skips the question, useTrash false deletes for good
 * @returns {Promise<object | undefined>} the plan, once written (tests)
 */
async function updateTranslations(options = {}) {
  const say = message => vscode.window.showInformationMessage(`DTL Reader: ${message}`);
  if (!state.projectRootUri) { say('Update translations needs the Godot project: open the folder with project.godot.'); return undefined; }
  // Which lines are events depends on the project's custom events: read it all now (a refresh
  // still running at startup would leave them out, and a `[custom_event]` would look like text).
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'DTL Reader: reading the project for Update translations' }, () => require('../project').refreshProjectGodotData());
  const project = require('../project');
  const projectUri = vscode.Uri.joinPath(state.projectRootUri, 'project.godot');
  const projectText = await readText(projectUri);
  if (projectText === null) { say('project.godot could not be read.'); return undefined; }
  const settings = core.readTranslationSettings(projectText);
  const dialogicLike = vscode.workspace.getConfiguration('dtlReader').get('translation.dialogicLike', false) === true;
  const erasing = settings.changed.length > 0;
  if (erasing && !dialogicLike) {
    // Dialogic erases every translation file and id, then rebuilds (settings_translation.gd _delete_and_update()).
    say(`the translation settings changed since the last update (${settings.changed.join(', ')}). Dialogic then erases every translation CSV and #id and rebuilds them: do this one with Dialogic's own Update button (Settings > Translation), or turn on dtlReader.translation.dialogicLike.`);
    return undefined;
  }
  try { await vscode.workspace.fs.stat(project.resolveResourcePath(settings.folder)); } catch (error) {
    say(`the translation folder ${settings.folder} doesn't exist (Dialogic's Update button is greyed out too). Pick one in Dialogic's Settings > Translation.`);
    return undefined;
  }
  const syntax = require('../timeline/syntax');
  const { dialogicClosesIds } = require('../diagnostics/structure');
  const { parseCsv, refreshTranslations } = require('./translations');
  const values = core.readProjectValues(projectText);
  const lineOptions = { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: dialogicClosesIds() };
  let plan;
  const texts = new Map(); // res:// -> the text read (timelines, glossaries, characters)
  const csvTexts = new Map();
  const read = []; // every file the plan is made from
  let erase = null;
  // Paths from the folder listing and from the settings may differ in case: on Windows they are one file.
  const samePath = (a, b) => (process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b);
  const isErasedCsv = resPath => !!erase && erase.csvs.some(csv => samePath(csv, resPath));
  try {
    const files = await listProjectFiles(['.dtl', '.dch', '.csv', '.translation']);
    const readAll = async paths => {
      for (const resPath of paths) {
        const text = await readText(project.resolveResourcePath(resPath));
        if (text === null) { throw new Error(`${resPath} could not be read`); }
        texts.set(resPath, text);
      }
    };
    const glossaryPaths = projectStringList(values.get('dialogic/glossary/glossary_files'));
    await readAll([...files.get('.dtl'), ...glossaryPaths, ...files.get('.dch')]);
    let planSettings = settings;
    const inputs = resPath => texts.get(resPath);
    let source = inputs;
    if (erasing) {
      // erase_translations(): the files it deletes, every id removed, the counter back to 16.
      const deleted = extra.erasedFiles(files.get('.csv'), files.get('.translation'));
      const erased = new Map();
      let timelineIds = 0;
      for (const resPath of files.get('.dtl')) {
        const result = extra.eraseTimelineIds(texts.get(resPath), lineOptions);
        timelineIds += result.removed;
        erased.set(resPath, result.text);
      }
      for (const resPath of glossaryPaths) { erased.set(resPath, extra.eraseGlossary(texts.get(resPath))); }
      for (const resPath of files.get('.dch')) { erased.set(resPath, extra.eraseCharacter(texts.get(resPath))); }
      source = resPath => erased.get(resPath);
      erase = { changed: settings.changed, csvs: deleted.csvs, translations: deleted.translations, timelineIds };
      planSettings = { ...settings, idCounter: 16, intern: { fileMode: undefined, saveMode: undefined, folder: undefined } };
    }
    const timelines = files.get('.dtl').map(resPath => ({ resPath, text: source(resPath) }));
    const glossaries = glossaryPaths.map(resPath => ({ resPath, text: source(resPath) }));
    const characters = files.get('.dch').map(resPath => ({ resPath, text: source(resPath) }));
    const csvPaths = new Set(files.get('.dtl').map(resPath => core.csvPathOf(resPath, settings)));
    glossaryPaths.forEach(resPath => csvPaths.add(extra.glossaryCsvPathOf(resPath, settings, glossaryPaths[0])));
    csvPaths.add(extra.characterCsvPath(settings));
    for (const resPath of csvPaths) {
      const text = await readText(project.resolveResourcePath(resPath));
      csvTexts.set(resPath, text);
    }
    const planCsvTexts = erasing ? new Map([...csvTexts].map(([resPath, text]) => [resPath, isErasedCsv(resPath) ? null : text])) : csvTexts;
    read.push(projectUri, ...[...texts.keys()].map(resPath => project.resolveResourcePath(resPath)), ...[...csvPaths].map(resPath => project.resolveResourcePath(resPath)));
    plan = core.planUpdate(planSettings, timelines, planCsvTexts, { ...lineOptions, parseCsv }, { glossaries, characters });
    plan.source = source;
  } catch (error) {
    vscode.window.showErrorMessage(`DTL Reader: nothing written - ${error && error.message ? error.message : error}.`);
    return undefined;
  }
  if (plan.errors.length > 0) {
    vscode.window.showErrorMessage(`DTL Reader: nothing written - ${plan.errors.join('; ')}. Dialogic's own Update would stop on it too.`);
    return undefined;
  }
  // The plan is made from the files on disk: an unsaved change would be missed, then lost. Refused.
  const isDirty = uri => vscode.workspace.textDocuments.some(document => document.isDirty && project.normalizeFsPath(document.uri.fsPath || '') === project.normalizeFsPath(uri.fsPath));
  const dirty = read.filter(isDirty);
  if (dirty.length > 0) {
    say(`save or revert these files first (nothing written): ${dirty.map(uri => vscode.workspace.asRelativePath(uri)).join(', ')}.`);
    return undefined;
  }
  // project.godot: what Dialogic sets (update_csv_files(), get_next_translation_id(), erase_translations()).
  const projectSettings = new Map();
  const projectChanges = [];
  if (plan.counterAfter !== settings.idCounter) {
    projectSettings.set('translation/id_counter', String(plan.counterAfter));
    projectChanges.push(`translation/id_counter: ${settings.idCounter} -> ${plan.counterAfter}`);
  }
  const quote = value => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const intern = [
    ['translation/intern/file_mode', settings.intern.fileMode, settings.fileMode, String(settings.fileMode)],
    ['translation/intern/save_mode', settings.intern.saveMode, settings.saveMode, String(settings.saveMode)],
    ['translation/intern/translation_folder', settings.intern.folder, settings.folder, quote(settings.folder)],
  ].filter(([, current, wanted]) => current !== wanted);
  for (const [key, , , value] of intern) { projectSettings.set(key, value); }
  if (intern.length > 0) { projectChanges.push(`${intern.map(([key]) => key).join(', ')}: set to the current settings (Dialogic notes the settings of each update, to see when they change)`); }
  if (dialogicLike && !/^translation\/locales=\[\]\s*$/m.test(dialogicSection(projectText))) {
    projectSettings.set('translation/locales', '[]');
    projectChanges.push('translation/locales: emptied (like Dialogic; its "Collect translations" fills it again)');
  }
  const translationSettings = new Map();
  if (erase && erase.translations.length) {
    const listed = projectStringList(values.get('internationalization/locale/translations'));
    const kept = listed.filter(resPath => !erase.translations.some(deleted => samePath(deleted, resPath)));
    if (kept.length !== listed.length) {
      translationSettings.set('locale/translations', `PackedStringArray(${kept.map(quote).join(', ')})`);
      projectChanges.push(`internationalization/locale/translations: ${plural(listed.length - kept.length, 'deleted file')} taken out`);
    }
  }
  const finalText = resPath => {
    const timeline = plan.timelines.find(item => item.resPath === resPath);
    if (timeline) { return core.applyEdits(plan.source(resPath), timeline.edits); }
    const glossary = plan.glossaries.filter(item => item.resPath === resPath).pop(); // listed twice: the last pass
    if (glossary) { return glossary.text; }
    const character = plan.characters.find(item => item.resPath === resPath);
    if (character && character.text !== null) { return character.text; }
    return plan.source(resPath);
  };
  const fileWrites = [...texts.keys()].map(resPath => ({ resPath, text: finalText(resPath) })).filter(item => item.text !== texts.get(item.resPath));
  const csvWrites = plan.csvs.filter(csv => csv.write); // after an erase, every rebuilt CSV is "created"
  const trash = erase ? [...erase.csvs.filter(resPath => !csvWrites.some(csv => samePath(csv.resPath, resPath))), ...erase.translations] : [];
  if (fileWrites.length === 0 && csvWrites.length === 0 && projectSettings.size === 0 && translationSettings.size === 0 && trash.length === 0) {
    const skipped = plan.timelines.reduce((sum, timeline) => sum + timeline.skipped.length, 0);
    say(`translations are up to date${skipped ? ` (${plural(skipped, 'line')} can't get an id: see the preview)` : ''}.`);
    if (skipped && !options.confirm) { await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri(previewText(plan, { dialogicLike, projectChanges }))), { preview: true }); }
    return options.confirm ? plan : undefined;
  }
  if (!options.confirm) {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri(previewText(plan, { dialogicLike, projectChanges, erase }))), { preview: true, viewColumn: vscode.ViewColumn.Beside });
    const added = plan.timelines.reduce((sum, timeline) => sum + timeline.added.length, 0);
    const dropped = csvWrites.reduce((sum, csv) => sum + csv.dropped.length, 0);
    const droppedTranslated = csvWrites.reduce((sum, csv) => sum + csv.dropped.filter(row => row.translated.length).length, 0);
    const detail = [
      erase ? `ERASE FIRST: ${plural(erase.csvs.length + erase.translations.length, 'translation file')} to the recycle bin, every id given again.` : null,
      `${plural(added, 'new line id')}; ${plural(fileWrites.length, 'file')} changed (timelines, glossaries, characters).`,
      `${plural(csvWrites.length, 'CSV file')} written.`,
      dropped ? `${plural(dropped, 'row')} dropped (lines no longer in the timelines)${droppedTranslated ? `, ${droppedTranslated} of them with translations` : ''}.` : null,
      'Close Godot first. Details in the preview.',
    ].filter(Boolean).join('\n');
    const answer = await vscode.window.showWarningMessage(erase ? 'Erase and rebuild the translations like Dialogic\'s button?' : 'Update translations like Dialogic\'s button?', { modal: true, detail }, erase ? 'Erase and rebuild' : 'Update');
    if (answer !== (erase ? 'Erase and rebuild' : 'Update')) { return undefined; }
  }
  // While the preview was open, Godot (or anything else) may have saved one of these files:
  // writing the plan would lose that save. Every file is checked before the first write.
  const unchanged = [
    [projectUri, projectText],
    ...fileWrites.map(item => [project.resolveResourcePath(item.resPath), texts.get(item.resPath)]),
    ...csvWrites.map(csv => [project.resolveResourcePath(csv.resPath), csvTexts.has(csv.resPath) ? csvTexts.get(csv.resPath) : null]),
  ];
  const changedSince = [];
  for (const [uri, before] of unchanged) {
    let now;
    try { now = await readText(uri); } catch (error) { now = undefined; }
    if (now !== before || isDirty(uri)) { changedSince.push(uri); }
  }
  if (changedSince.length > 0) {
    say(`nothing written: these files changed since the preview (run Update translations again): ${changedSince.map(uri => vscode.workspace.asRelativePath(uri)).join(', ')}.`);
    return undefined;
  }
  try {
    let newProjectText = null;
    if (projectSettings.size || translationSettings.size) {
      newProjectText = projectSettings.size ? core.setDialogicSettings(projectText, projectSettings) : projectText;
      if (newProjectText === null) { throw new Error('project.godot has no [dialogic] section'); }
      if (translationSettings.size) { newProjectText = core.setSectionSettings(newProjectText, 'internationalization', translationSettings) || newProjectText; }
    }
    const writeProject = async () => { if (newProjectText !== null) { await vscode.workspace.fs.writeFile(projectUri, Buffer.from(newProjectText, 'utf8')); } };
    // A plain update writes project.godot first: a counter already raised never gives an id twice,
    // even if a later write fails. An erase lowers the counter (and clears the noted settings):
    // written last, so a failed erase leaves the old counter, which still covers every old id.
    if (!erase) { await writeProject(); }
    for (const resPath of trash) {
      await vscode.workspace.fs.delete(project.resolveResourcePath(resPath), { useTrash: options.useTrash !== false });
    }
    for (const item of fileWrites) {
      await vscode.workspace.fs.writeFile(project.resolveResourcePath(item.resPath), Buffer.from(item.text, 'utf8'));
    }
    for (const csv of csvWrites) {
      const uri = project.resolveResourcePath(csv.resPath);
      if (erase && isErasedCsv(csv.resPath)) { await vscode.workspace.fs.delete(uri, { useTrash: options.useTrash !== false }); } // the old one kept in the recycle bin
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, '..'));
      await vscode.workspace.fs.writeFile(uri, Buffer.from(csv.text, 'utf8'));
    }
    if (erase) { await writeProject(); }
  } catch (error) {
    vscode.window.showErrorMessage(`DTL Reader: Update translations stopped - ${error && error.message ? error.message : error}. Files written before this point stay written.`);
    return undefined;
  }
  await refreshTranslations();
  require('../diagnostics/index').refreshAllDiagnostics();
  const added = plan.timelines.reduce((sum, timeline) => sum + timeline.added.length, 0);
  say(`translations ${erase ? 'erased and rebuilt' : 'updated'}: ${plural(added, 'new line id')}, ${plural(fileWrites.length, 'file')} changed, ${plural(csvWrites.length, 'CSV file')} written. Godot reimports the CSVs when it next has focus.`);
  plan.erase = erase;
  return plan;
}

/** project.godot's [dialogic] section. */
function dialogicSection(text) {
  const match = /(?:^|\n)\[dialogic\][^\n]*\n([\s\S]*?)(?=\n\[[^\]\n]+\]|$)/.exec(text);
  return match ? match[1] : '';
}

module.exports = { updateTranslations, listTimelines, listProjectFiles, previewText };
