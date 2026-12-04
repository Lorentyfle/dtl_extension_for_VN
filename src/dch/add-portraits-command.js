// -----------------------------------------------------------------------------
// 2.8.0: DTL Reader: Add portraits... (a file picker), files dropped into a
// .dch (Shift+drop) and the lightbulb on its "portraits" line. Names and
// values as Dialogic's import gives them (see add-portraits.js).
// -----------------------------------------------------------------------------

const vscode = require('vscode');
const state = require('../state');
const core = require('./add-portraits');

/**
 * The res:// paths of files, and the ones outside the Godot project.
 *
 * @param {vscode.Uri[]} uris
 * @returns {{files: string[], outside: string[]}}
 */
function resPathsOf(uris) {
  const project = require('../project');
  const files = [];
  const outside = [];
  for (const uri of uris) {
    const resPath = project.toResPath(uri);
    if (resPath) { files.push(resPath); } else { outside.push(uri.fsPath || uri.toString()); }
  }
  return { files, outside };
}

/**
 * What adding these files to the .dch would do: the edit and a summary.
 *
 * @param {vscode.TextDocument} document - the .dch
 * @param {vscode.Uri[]} uris - the files
 * @param {vscode.Position | null} position - the cursor / drop spot
 * @returns {{edit: vscode.WorkspaceEdit | null, summary: string, added: {file: string, name: string, wanted: string}[], error: string}}
 */
function planForDocument(document, uris, position) {
  if (!state.projectRootUri) { return { edit: null, summary: '', added: [], error: 'No Godot project (project.godot) is open: portraits need res:// paths.' }; }
  const { files, outside } = resPathsOf(uris);
  const imported = core.dialogicImport(files);
  const text = document.getText();
  let plan;
  try {
    plan = core.planAddPortraits(text, position ? document.offsetAt(position) : null, imported.portraits);
  } catch (error) {
    return { edit: null, summary: '', added: [], error: `Can't add portraits: ${error.message}.` };
  }
  const notes = [];
  if (plan.added.length > 0) {
    notes.push(`Added ${plan.added.length} portrait${plan.added.length === 1 ? '' : 's'}: ${plan.added.map(item => item.name).join(', ')}.`);
    const renamed = plan.added.filter(item => item.name !== item.wanted);
    const unnamed = plan.added.filter(item => item.name === '' || /\/$/.test(item.name));
    if (unnamed.length > 0) { notes.push(`An empty name, as Dialogic gives it (the file name is the common part of all the files): ${unnamed.map(item => item.file.split('/').pop()).join(', ')}. Rename it.`); }
    if (renamed.length > 0) { notes.push(`Already used, so numbered: ${renamed.map(item => `"${item.wanted}" -> "${item.name}"`).join(', ')}.`); }
    if (plan.defaultPortrait) { notes.push(`default_portrait is now "${plan.defaultPortrait}".`); }
  }
  if (imported.skipped.length > 0) { notes.push(`Skipped (Dialogic only imports ${[...core.IMAGE_EXTENSIONS, ...core.SCENE_EXTENSIONS].map(ext => '.' + ext).join(' ')}): ${imported.skipped.map(file => file.split('/').pop()).join(', ')}.`); }
  if (outside.length > 0) { notes.push(`Outside the Godot project, skipped: ${outside.map(file => file.split(/[\\/]/).pop()).join(', ')}.`); }
  if (plan.edits.length === 0) { return { edit: null, summary: notes.join(' '), added: [], error: plan.added.length === 0 && notes.length === 0 ? 'No files to add.' : '' }; }
  const edit = new vscode.WorkspaceEdit();
  for (const change of plan.edits) {
    edit.replace(document.uri, new vscode.Range(document.positionAt(change.start), document.positionAt(change.end)), change.text);
  }
  return { edit, summary: notes.join(' '), added: plan.added, error: '' };
}

/**
 * DTL Reader: Add portraits... - pick image / scene files, add them to the .dch.
 *
 * @param {{uri?: vscode.Uri, files?: vscode.Uri[], position?: vscode.Position}} [options] - for the lightbulb and the tests
 * @returns {Promise<{added: object[], summary: string, error: string} | undefined>}
 */
async function addPortraitsCommand(options = {}) {
  const editor = vscode.window.activeTextEditor;
  const uri = options.uri || (editor && editor.document.languageId === 'dch' ? editor.document.uri : null);
  if (!uri) {
    vscode.window.showWarningMessage('Open a character (.dch) to add portraits to it.');
    return undefined;
  }
  const document = await vscode.workspace.openTextDocument(uri);
  let files = options.files;
  if (!files) {
    files = await vscode.window.showOpenDialog({
      canSelectMany: true,
      defaultUri: vscode.Uri.joinPath(uri, '..'),
      openLabel: 'Add as portraits',
      title: 'Add portraits (images or portrait scenes)',
      filters: { 'Images and scenes': [...core.IMAGE_EXTENSIONS, ...core.SCENE_EXTENSIONS], 'All files': ['*'] },
    });
    if (!files || files.length === 0) { return undefined; }
  }
  const position = options.position
    || (editor && editor.document.uri.toString() === uri.toString() ? editor.selection.active : null);
  const plan = planForDocument(document, files, position);
  if (plan.error) {
    vscode.window.showErrorMessage(plan.error);
    return { added: [], summary: '', error: plan.error };
  }
  if (plan.edit && !(await vscode.workspace.applyEdit(plan.edit))) {
    const error = 'The portraits could not be added: VS Code refused the edit (the file may have changed meanwhile).';
    vscode.window.showErrorMessage(error);
    return { added: [], summary: '', error };
  }
  if (plan.summary) { vscode.window.showInformationMessage(plan.summary); }
  return { added: plan.added, summary: plan.summary, error: '' };
}

/**
 * Files dropped into a .dch (VS Code drops into the editor with Shift held):
 * added as portraits at the drop spot.
 */
const dropProvider = {
  async provideDocumentDropEdits(document, position, dataTransfer) {
    const item = dataTransfer.get('text/uri-list');
    if (!item) { return undefined; }
    const list = await item.asString();
    const uris = list.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')).map(line => vscode.Uri.parse(line));
    if (uris.length === 0) { return undefined; }
    const plan = planForDocument(document, uris, position);
    if (plan.error) { vscode.window.showErrorMessage(plan.error); return undefined; }
    if (!plan.edit) { if (plan.summary) { vscode.window.showInformationMessage(plan.summary); } return undefined; }
    const drop = new vscode.DocumentDropEdit('');
    drop.additionalEdit = plan.edit;
    if (plan.summary) { setTimeout(() => vscode.window.showInformationMessage(plan.summary), 0); }
    return drop;
  },
};

/**
 * The lightbulb on a .dch's "portraits" line (and anywhere in a character
 * without portraits): Add portraits from files...
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Range} range
 * @returns {vscode.CodeAction[]}
 */
function provideAddPortraitsActions(document, range) {
  const actions = [];
  const line = document.lineAt(range.start.line).text;
  const onPortraitsLine = /&?"portraits"\s*:/.test(line);
  const noPortraits = !/&?"portraits"\s*:\s*\{\s*&?"/.test(document.getText());
  if (onPortraitsLine || noPortraits) {
    const add = new vscode.CodeAction('Add portraits from image or scene files...', vscode.CodeActionKind.RefactorRewrite);
    add.command = { command: 'dtlReader.addPortraits', title: 'Add portraits...', arguments: [{ uri: document.uri, position: range.start }] };
    const layered = new vscode.CodeAction('Add a layered portrait (a copy of Dialogic\'s preset)...', vscode.CodeActionKind.RefactorRewrite);
    layered.command = { command: 'dtlReader.addLayeredPortrait', title: 'Add a layered portrait...', arguments: [{ uri: document.uri, portrait: null, position: range.start }] };
    actions.push(add, layered);
  }
  // On a portrait's own line (its name): make it a layered portrait, as choosing the preset for it in Dialogic.
  const preset = require('./layered-preset');
  const portrait = preset.portraitAt(document.getText(), document.offsetAt(range.start));
  if (portrait && document.positionAt(portrait.entry.key.start).line === range.start.line) {
    const make = new vscode.CodeAction(`Make "${portrait.name}" a layered portrait (a copy of Dialogic's preset)...`, vscode.CodeActionKind.RefactorRewrite);
    make.command = { command: 'dtlReader.addLayeredPortrait', title: 'Make it a layered portrait...', arguments: [{ uri: document.uri, portrait: portrait.name }] };
    actions.push(make);
  }
  return actions;
}

module.exports = { addPortraitsCommand, planForDocument, dropProvider, provideAddPortraitsActions };
