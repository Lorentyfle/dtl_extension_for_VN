// -----------------------------------------------------------------------------
// "DTL Reader: Update translations" (2.7.0): Dialogic's "Update translations"
// button, from VS Code. Reads every timeline and CSV, shows what it would
// change (update-core.js plans it), and writes only once confirmed:
//   - ` #id:<hex>` after each translatable line that has none (nothing else
//     in the timeline changes: Dialogic would re-save it whole);
//   - the timeline CSV files, rebuilt the way Dialogic rebuilds them (the rows
//     of lines that are gone are dropped: the preview lists them first);
//   - project.godot: the id counter, and the "intern" settings Dialogic notes.
// Glossaries and character names: still with Dialogic's button (M6b).
//
// Risky cases are left to Dialogic unless `dtlReader.translation.dialogicLike`
// is on: the translation settings changed since the last Update (Dialogic
// erases everything and rebuilds), and the `dialogic/translation/locales`
// setting (Dialogic empties it).
// -----------------------------------------------------------------------------

const vscode = require('vscode');
const state = require('../state');
const core = require('./update-core');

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
 * Every .dtl of the project, in the order Dialogic goes through them
 * (DialogicResourceUtil.scan_folder(): folders starting with "." and folders
 * with a .gdignore left out).
 *
 * @returns {Promise<string[]>} res:// paths
 */
async function listTimelines() {
  const found = [];
  const scan = async (uri, resPath) => {
    let entries;
    try { entries = await vscode.workspace.fs.readDirectory(uri); } catch (error) { return; }
    if (entries.some(([name]) => name === '.gdignore')) { return; }
    const types = new Map(entries);
    for (const name of core.godotListingOrder(entries.map(([entryName]) => entryName))) {
      const isFolder = (types.get(name) & vscode.FileType.Directory) !== 0;
      // Godot lists no hidden entry (list_dir_begin(), include_hidden false): dot names outside Windows.
      if (process.platform !== 'win32' && name.startsWith('.')) { continue; }
      if (isFolder && !name.startsWith('.')) { await scan(vscode.Uri.joinPath(uri, name), `${resPath}${name}/`); }
      else if (!isFolder && name.endsWith('.dtl')) { found.push(`${resPath}${name}`); }
    }
  };
  await scan(state.projectRootUri, 'res://');
  return found;
}

/** A file's text, or null when it doesn't exist. */
async function readText(uri) {
  try { return Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'); } catch (error) {
    if (error && (error.code === 'FileNotFound' || error.name === 'EntryNotFound (FileSystemError)' || /ENOENT|EntryNotFound|FileNotFound/.test(String(error.message || error.code)))) { return null; }
    throw error;
  }
}

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * The preview: settings used, what each file gets, what is dropped.
 *
 * @param {ReturnType<typeof core.planUpdate>} plan
 * @param {{dialogicLike: boolean, projectChanges: string[]}} extra
 */
function previewText(plan, extra) {
  const { settings } = plan;
  const out = [];
  const modeName = settings.fileMode === core.FILE_MODE.PER_TIMELINE ? 'one CSV per timeline' : 'one CSV for the project';
  out.push('# Update translations - preview', '');
  out.push('Nothing is written until you confirm. Close Godot first: an open Godot keeps its own id counter and may save the timelines over these changes.', '');
  out.push('## Settings (project.godot, as Dialogic reads them)', '');
  out.push(`- ${modeName}${settings.fileMode === core.FILE_MODE.PER_TIMELINE ? (settings.saveMode === core.SAVE_MODE.INSIDE_TRANSLATION_FOLDER ? ', inside the translation folder' : ', next to each timeline') : ''}`);
  out.push(`- translation folder: ${settings.folder}`, `- original locale: ${settings.originalLocale}`, `- separator rows: ${settings.addSeparator ? 'yes' : 'no'}`, '');
  const added = plan.timelines.reduce((sum, timeline) => sum + timeline.added.length, 0);
  out.push(`## Timelines: ${plural(added, 'new id')}`, '');
  for (const timeline of plan.timelines) {
    if (timeline.added.length === 0 && timeline.skipped.length === 0) { continue; }
    out.push(`### ${timeline.resPath}`);
    for (const item of timeline.added) { out.push(`- line ${item.line + 1}: \`#id:${item.key.split('/').pop()}\` (${item.key.split('/')[0]})`); }
    for (const item of timeline.skipped) { out.push(`- line ${item.line + 1}: NOT given an id: ${item.reason}. Fix the line, then update again.`); }
    out.push('');
  }
  out.push('## CSV files', '');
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
  for (const change of extra.projectChanges) { out.push(`- ${change}`); }
  if (extra.projectChanges.length === 0) { out.push('- unchanged'); }
  out.push('', 'Glossaries and character names are not updated here yet: Dialogic\'s button does them.');
  return out.join('\n');
}

/**
 * The command.
 *
 * @param {{confirm?: boolean}} [options] - confirm: skip the question (tests)
 * @returns {Promise<object | undefined>} the plan, once written (tests)
 */
async function updateTranslations(options = {}) {
  const say = message => vscode.window.showInformationMessage(`DTL Reader: ${message}`);
  if (!state.projectRootUri) { say('Update translations needs the Godot project: open the folder with project.godot.'); return undefined; }
  // Which lines are events depends on the project's custom events: read it all now (a refresh
  // still running at startup would leave them out, and a `[custom_event]` would look like text).
  await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'DTL Reader: reading the project for Update translations' }, () => require('../project').refreshProjectGodotData());
  const projectUri = vscode.Uri.joinPath(state.projectRootUri, 'project.godot');
  const projectText = await readText(projectUri);
  if (projectText === null) { say('project.godot could not be read.'); return undefined; }
  const settings = core.readTranslationSettings(projectText);
  const dialogicLike = vscode.workspace.getConfiguration('dtlReader').get('translation.dialogicLike', false) === true;
  if (settings.changed.length > 0) {
    // Dialogic erases every translation file and id, then rebuilds (settings_translation.gd _delete_and_update()).
    say(`the translation settings changed since the last update (${settings.changed.join(', ')}). Dialogic then erases every translation CSV and #id and rebuilds them: do this one with Dialogic's own Update button (Settings > Translation)${dialogicLike ? '' : ', or turn on dtlReader.translation.dialogicLike'}.`);
    return undefined;
  }
  const project = require('../project');
  try { await vscode.workspace.fs.stat(project.resolveResourcePath(settings.folder)); } catch (error) {
    say(`the translation folder ${settings.folder} doesn't exist (Dialogic's Update button is greyed out too). Pick one in Dialogic's Settings > Translation.`);
    return undefined;
  }
  const syntax = require('../timeline/syntax');
  const { dialogicClosesIds } = require('../diagnostics/structure');
  const { parseCsv, refreshTranslations } = require('./translations');
  let plan;
  const texts = new Map();
  const read = []; // every file the plan is made from
  const csvTexts = new Map();
  try {
    const paths = await listTimelines();
    const timelines = [];
    for (const resPath of paths) {
      const text = await readText(project.resolveResourcePath(resPath));
      if (text === null) { throw new Error(`${resPath} could not be read`); }
      texts.set(resPath, text);
      timelines.push({ resPath, text });
    }
    const csvPaths = [...new Set(paths.map(resPath => core.csvPathOf(resPath, settings)))];
    read.push(projectUri, ...paths.map(resPath => project.resolveResourcePath(resPath)), ...csvPaths.map(resPath => project.resolveResourcePath(resPath)));
    for (const resPath of csvPaths) { csvTexts.set(resPath, await readText(project.resolveResourcePath(resPath))); }
    plan = core.planUpdate(settings, timelines, csvTexts, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: dialogicClosesIds(), parseCsv });
  } catch (error) {
    vscode.window.showErrorMessage(`DTL Reader: nothing written - ${error && error.message ? error.message : error}.`);
    return undefined;
  }
  // The plan is made from the files on disk: an unsaved change would be missed, then lost. Refused.
  const dirty = read.filter(uri => vscode.workspace.textDocuments.some(document => document.isDirty && project.normalizeFsPath(document.uri.fsPath || '') === project.normalizeFsPath(uri.fsPath)));
  if (dirty.length > 0) {
    say(`save or revert these files first (nothing written): ${dirty.map(uri => vscode.workspace.asRelativePath(uri)).join(', ')}.`);
    return undefined;
  }
  // project.godot: what Dialogic sets (update_csv_files(), get_next_translation_id()).
  const projectSettings = new Map();
  const projectChanges = [];
  if (plan.counterAfter !== plan.counterBefore) {
    projectSettings.set('translation/id_counter', String(plan.counterAfter));
    projectChanges.push(`translation/id_counter: ${plan.counterBefore} -> ${plan.counterAfter}`);
  }
  const quote = value => `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  const intern = [
    ['translation/intern/file_mode', settings.intern.fileMode, String(settings.fileMode)],
    ['translation/intern/save_mode', settings.intern.saveMode, String(settings.saveMode)],
    ['translation/intern/translation_folder', settings.intern.folder, quote(settings.folder)],
  ].filter(([, current]) => current === undefined);
  for (const [key, , value] of intern) { projectSettings.set(key, value); }
  if (intern.length > 0) { projectChanges.push(`${intern.map(([key]) => key).join(', ')}: noted (Dialogic notes the settings of each update, to see when they change)`); }
  if (dialogicLike && !/^translation\/locales=\[\]\s*$/m.test(dialogicSection(projectText))) {
    projectSettings.set('translation/locales', '[]');
    projectChanges.push('translation/locales: emptied (like Dialogic; its "Collect translations" fills it again)');
  }
  const timelineWrites = plan.timelines.filter(timeline => timeline.edits.size > 0);
  const csvWrites = plan.csvs.filter(csv => csv.write);
  if (timelineWrites.length === 0 && csvWrites.length === 0 && projectSettings.size === 0) {
    const skipped = plan.timelines.reduce((sum, timeline) => sum + timeline.skipped.length, 0);
    say(`translations are up to date${skipped ? ` (${plural(skipped, 'line')} can't get an id: see the preview)` : ''}.`);
    if (skipped && !options.confirm) { await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri(previewText(plan, { dialogicLike, projectChanges }))), { preview: true }); }
    return options.confirm ? plan : undefined;
  }
  if (!options.confirm) {
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(previewUri(previewText(plan, { dialogicLike, projectChanges }))), { preview: true, viewColumn: vscode.ViewColumn.Beside });
    const added = plan.timelines.reduce((sum, timeline) => sum + timeline.added.length, 0);
    const dropped = csvWrites.reduce((sum, csv) => sum + csv.dropped.length, 0);
    const droppedTranslated = csvWrites.reduce((sum, csv) => sum + csv.dropped.filter(row => row.translated.length).length, 0);
    const detail = [
      `${plural(added, 'new id')} in ${plural(timelineWrites.length, 'timeline')}.`,
      `${plural(csvWrites.length, 'CSV file')} written.`,
      dropped ? `${plural(dropped, 'row')} dropped (lines no longer in the timelines)${droppedTranslated ? `, ${droppedTranslated} of them with translations` : ''}.` : null,
      'Close Godot first. Details in the preview.',
    ].filter(Boolean).join('\n');
    const answer = await vscode.window.showWarningMessage('Update translations like Dialogic\'s button?', { modal: true, detail }, 'Update');
    if (answer !== 'Update') { return undefined; }
  }
  // While the preview was open, Godot (or anything else) may have saved one of these files:
  // writing the plan would lose that save. Every file is checked before the first write.
  const unchanged = [
    [projectUri, projectText],
    ...timelineWrites.map(timeline => [project.resolveResourcePath(timeline.resPath), texts.get(timeline.resPath)]),
    ...csvWrites.map(csv => [project.resolveResourcePath(csv.resPath), csvTexts.get(csv.resPath)]),
  ];
  const changedSince = [];
  for (const [uri, before] of unchanged) {
    let now;
    try { now = await readText(uri); } catch (error) { now = undefined; }
    const dirtyNow = vscode.workspace.textDocuments.some(document => document.isDirty && project.normalizeFsPath(document.uri.fsPath || '') === project.normalizeFsPath(uri.fsPath));
    if (now !== (before === undefined ? null : before) || dirtyNow) { changedSince.push(uri); }
  }
  if (changedSince.length > 0) {
    say(`nothing written: these files changed since the preview (run Update translations again): ${changedSince.map(uri => vscode.workspace.asRelativePath(uri)).join(', ')}.`);
    return undefined;
  }
  try {
    // project.godot first: a counter already raised never gives an id twice, even if a later write fails.
    if (projectSettings.size) {
      const newText = core.setDialogicSettings(projectText, projectSettings);
      if (newText === null) { throw new Error('project.godot has no [dialogic] section'); }
      await vscode.workspace.fs.writeFile(projectUri, Buffer.from(newText, 'utf8'));
    }
    for (const timeline of timelineWrites) {
      await vscode.workspace.fs.writeFile(project.resolveResourcePath(timeline.resPath), Buffer.from(core.applyEdits(texts.get(timeline.resPath), timeline.edits), 'utf8'));
    }
    for (const csv of csvWrites) {
      const uri = project.resolveResourcePath(csv.resPath);
      await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, '..'));
      await vscode.workspace.fs.writeFile(uri, Buffer.from(csv.text, 'utf8'));
    }
  } catch (error) {
    vscode.window.showErrorMessage(`DTL Reader: Update translations stopped - ${error && error.message ? error.message : error}. Files written before this point stay written.`);
    return undefined;
  }
  await refreshTranslations();
  require('../diagnostics/index').refreshAllDiagnostics();
  const added = plan.timelines.reduce((sum, timeline) => sum + timeline.added.length, 0);
  say(`translations updated: ${plural(added, 'new id')}, ${plural(csvWrites.length, 'CSV file')} written. Godot reimports the CSVs when it next has focus.`);
  return plan;
}

/** project.godot's [dialogic] section. */
function dialogicSection(text) {
  const match = /(?:^|\n)\[dialogic\][^\n]*\n([\s\S]*?)(?=\n\[[^\]\n]+\]|$)/.exec(text);
  return match ? match[1] : '';
}

module.exports = { updateTranslations, listTimelines, previewText };
