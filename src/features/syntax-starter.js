// -----------------------------------------------------------------------------
// STARTER dtl_syntax.json (2.7.0): for someone who doesn't know the format,
// "DTL Reader: Create a dtl_syntax.json" writes one with placeholder parts,
// in a folder they pick (an addon's, a Dialogic extension's, or a new addon
// folder). Offered too by the quick fix of commentTagUndeclared: a `## @tag`
// while no dtl_syntax.json of the project describes any tag.
// -----------------------------------------------------------------------------

const vscode = require('vscode');
const state = require('../state');

/** The starter's content: every part optional, each one an example to rename or delete. */
const STARTER = {
  _help: 'Tells DTL Reader how to read this addon\'s syntax. Every part is optional: rename the examples, delete what you don\'t need. JSON has no comments, so the "_help" and "doc" texts explain each part. Once a "comment_tags" part exists, a ## @tag that no dtl_syntax.json declares is reported as unknown. README: "Teaching DTL Reader your addon\'s syntax".',
  comment_tags: {
    example_tag: {
      doc: 'A ## @example_tag line: what it means for your tool (shown on hover).',
      above: ['label'],
      args: [{ name: 'text', role: 'string', rest: true, doc: 'The rest of the line.' }],
    },
    example_block: {
      doc: 'A block: ## @example_block ... ## @end_example_block (folds, shows in the outline, gets a gutter bar).',
      block: 'end_example_block',
      args: [{ name: 'name', role: 'string', rest: true, optional: true }],
      show: { fold: true, outline: true },
    },
  },
  text_tags: {
    example_text_tag: { doc: 'Your own [example_text_tag] inside dialogue that isn\'t BBCode ("closes": true if it needs [/example_text_tag]).', closes: false },
  },
  roles: {},
  events: {},
  deadbranch: {
    _help: 'For the dead-branch check: folders of variables written from outside the project ("external"), scripts to ignore as writers ("ignore_writers").',
    external: [],
    ignore_writers: [],
  },
};

/** The starter, as written to the file. @returns {string} */
const starterText = () => `${JSON.stringify(STARTER, null, 2)}\n`;

/**
 * The folders a dtl_syntax.json can go in: each addon's folder (Dialogic's
 * own left out) and each extension folder of Dialogic's extensions folder.
 *
 * @returns {{resPath: string, kind: string, hasOne: boolean}[]} res:// folders ending with "/"
 */
function candidateFolders() {
  const extensionsFolder = require('./custom-events').dialogicExtensionsFolder();
  const paths = state.cachedResourcePaths || [];
  const has = folder => paths.some(resPath => resPath.toLowerCase() === `${folder}dtl_syntax.json`.toLowerCase());
  const folders = new Map();
  const isDialogic = folder => /^res:\/\/addons\/dialogic\/$/i.test(folder); // Dialogic's own folder: an update can replace it
  for (const resPath of paths) {
    const addon = /^(res:\/\/addons\/([^/]+)\/)/.exec(resPath);
    if (addon && !isDialogic(addon[1]) && addon[1] !== extensionsFolder) { folders.set(addon[1], 'addon'); }
    if (resPath.startsWith(extensionsFolder)) {
      const extension = /^([^/]+)\//.exec(resPath.slice(extensionsFolder.length));
      const folder = extension ? `${extensionsFolder}${extension[1]}/` : null;
      if (folder && !isDialogic(folder) && !folders.has(folder)) { folders.set(folder, 'Dialogic extension'); }
    }
  }
  return [...folders].sort((a, b) => a[0].localeCompare(b[0])).map(([resPath, kind]) => ({ resPath, kind, hasOne: has(resPath) }));
}

/**
 * Write the starter in a folder (made if missing). A folder that already has
 * a dtl_syntax.json keeps it (nothing is written).
 *
 * @param {string} folderResPath - res:// folder ending with "/"
 * @returns {Promise<vscode.Uri & {created?: boolean}>} the file (created: whether it was written now)
 */
async function writeStarter(folderResPath) {
  const project = require('../project');
  const uri = project.resolveResourcePath(`${folderResPath}dtl_syntax.json`);
  let exists = false;
  try { await vscode.workspace.fs.stat(uri); exists = true; } catch (error) { /* a new file */ }
  if (!exists) {
    await vscode.workspace.fs.createDirectory(vscode.Uri.joinPath(uri, '..'));
    await vscode.workspace.fs.writeFile(uri, Buffer.from(starterText(), 'utf8'));
  }
  return Object.assign(uri, { created: !exists });
}

/** The command: pick a folder, write the starter there (or open the one already there). */
async function createSyntaxFile() {
  if (!state.projectRootUri) { vscode.window.showInformationMessage('DTL Reader: open a Godot project (with its project.godot) first.'); return; }
  const NEW = '$(new-folder) New addon folder...';
  const items = candidateFolders().map(folder => ({ label: folder.resPath, description: folder.hasOne ? `${folder.kind} · has a dtl_syntax.json: opens it` : folder.kind, resPath: folder.resPath }));
  items.push({ label: NEW, description: 'res://addons/<name>/' });
  const picked = await vscode.window.showQuickPick(items, { title: 'Where should the dtl_syntax.json go?', placeHolder: 'Next to the addon or Dialogic extension whose syntax it describes' });
  if (!picked) { return; }
  let folder = picked.resPath;
  if (picked.label === NEW) {
    const name = await vscode.window.showInputBox({ title: 'New addon folder (res://addons/<name>/)', prompt: 'Letters, digits, _ and -', validateInput: value => (!/^[A-Za-z0-9_-]+$/.test(value) ? 'Letters, digits, _ and - only' : /^dialogic$/i.test(value) ? 'That is Dialogic\'s own folder (an update of Dialogic can replace it): pick another name' : null) });
    if (!name) { return; }
    folder = `res://addons/${name}/`;
  }
  let uri;
  try {
    uri = await writeStarter(folder);
    await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri));
  } catch (error) {
    vscode.window.showErrorMessage(`DTL Reader: could not create ${folder}dtl_syntax.json (${error && error.message ? error.message : error}).`);
    return;
  }
  if (uri.created) { vscode.window.showInformationMessage(`DTL Reader: ${folder}dtl_syntax.json created. Its example tags work right away: rename them to yours, or delete them.`); }
}

/**
 * The quick fix of commentTagUndeclared: create a dtl_syntax.json.
 *
 * @param {vscode.Diagnostic} diagnostic
 * @returns {vscode.CodeAction[]}
 */
function undeclaredTagFixes(diagnostic) {
  const action = new vscode.CodeAction('Create a dtl_syntax.json to describe your ## @tags (a starter with examples)', vscode.CodeActionKind.QuickFix);
  action.command = { command: 'dtlReader.createSyntaxFile', title: 'Create a dtl_syntax.json' };
  action.diagnostics = [diagnostic];
  return [action];
}

module.exports = { STARTER, starterText, candidateFolders, writeStarter, createSyntaxFile, undeclaredTagFixes };
