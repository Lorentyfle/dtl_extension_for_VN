// -----------------------------------------------------------------------------
// 2.8.0: a layered portrait for a character - Dialogic's "Layered Portrait"
// preset copied next to it, as Dialogic's character editor does it
// (char_edit_p_section_main.gd create_new_portrait_scene ->
// DialogicUtil.make_file_custom / customize_file), then used by a portrait.
// -----------------------------------------------------------------------------

const vscode = require('vscode');
const state = require('../state');
const variantText = require('../godot/variant-text');
const core = require('./add-portraits');

/** Dialogic's preset (Modules/LayeredPortrait/index.gd _get_portrait_scene_presets). */
const PRESET_PATH = 'res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.tscn';

/** Godot's path_join(). */
function pathJoin(base, file) {
  if (file === '') { return base; }
  if (base.endsWith('/') || file.startsWith('/')) { return base + file; }
  return `${base}/${file}`;
}

/**
 * What DialogicUtil.customize_file() does to a file's text: a scene loses its
 * own uid, and every resource it uses from its own folder is copied next to the
 * new file too (then customized the same way), the scene pointing to the copy.
 *
 * @param {string} originalFile - res:// path
 * @param {string} targetFile - res:// path
 * @param {(resPath: string) => string | null} readText - a file's text, null when unreadable
 * @returns {{path: string, text: string}[]} every file to write, the target first
 */
function customizeFile(originalFile, targetFile, readText) {
  const out = [];
  const visit = (original, target, depth) => {
    let text = readText(original);
    if (text === null) { throw new Error(`${original} can't be read`); }
    if (text.startsWith('[gd_') && depth < 16) {
      const basePath = core.godotBaseDir(original);
      const header = /\[gd_.* (uid="uid:[^"]*")/.exec(text);
      if (header) { text = text.split(header[1]).join(''); }
      const escaped = basePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const filePattern = new RegExp(`(uid="[^"]*" )?path="${escaped}([^"]*)"`);
      let match = filePattern.exec(text);
      while (match) {
        const foundFile = pathJoin(basePath, match[2]);
        const targetPath = pathJoin(core.godotBaseDir(target), match[2]);
        if (foundFile === targetPath) { break; } // the same folder: Dialogic would loop forever
        visit(foundFile, targetPath, depth + 1);
        // One deviation: the copy's ext_resource also loses the uid= of the original file, as
        // Dialogic's own comment intends ("also removes the UID referencing the original
        // resource"); kept, Godot would load the original by its uid and never use the copy.
        if (match[1]) { text = text.split(`${match[1]}path="${foundFile}"`).join(`path="${foundFile}"`); }
        text = text.split(foundFile).join(targetPath);
        match = filePattern.exec(text);
      }
    }
    out.push({ path: target, text });
  };
  visit(originalFile, targetFile, 0);
  // The scene first, then what it uses.
  return [out[out.length - 1], ...out.slice(0, -1)];
}

/** The character's name as Dialogic's get_character_name() gives it: its identifier, else its file name. */
function characterNameOf(dchUri) {
  const resPath = require('../project').toResPath(dchUri);
  for (const [identifier, path] of state.cachedCharacterPaths || []) {
    if (path === resPath) { return identifier; }
  }
  return dchUri.path.split('/').pop().replace(/\.dch$/, '');
}

/** The portrait entries of a .dch's text (none when it can't be read). */
function portraitEntries(text) {
  let root;
  try { root = variantText.parseVariant(text, 0); } catch { return []; }
  const portraits = root.kind === 'dict' ? variantText.dictEntry(root, 'portraits') : null;
  if (!portraits || portraits.value.kind !== 'dict') { return []; }
  return portraits.value.entries.filter(entry => entry.key.kind === 'string')
    .map(entry => ({ name: entry.key.value, entry, keyPrefix: entry.key.stringName ? '&' : '' }));
}

/**
 * The portrait entry the offset is in.
 *
 * @param {string} text
 * @param {number} offset
 * @returns {{name: string, entry: object, keyPrefix: string} | null}
 */
function portraitAt(text, offset) {
  return portraitEntries(text).find(portrait => portrait.entry.key.start <= offset && offset <= portrait.entry.value.end) || null;
}

/** The portrait entry of that name (the last one, as Godot keeps it). */
function portraitNamed(text, name) {
  return portraitEntries(text).filter(portrait => portrait.name === name).pop() || null;
}

/**
 * The edit pointing a portrait to a scene (its "scene" replaced, or added).
 *
 * @param {string} text
 * @param {{entry: object, keyPrefix: string}} portrait
 * @param {string} scene - res:// path
 */
function setSceneEdit(text, portrait, scene) {
  const value = portrait.entry.value;
  if (value.kind !== 'dict') { return null; }
  const sceneEntry = variantText.dictEntry(value, 'scene');
  if (sceneEntry) { return { start: sceneEntry.value.start, end: sceneEntry.value.end, text: variantText.quote(scene) }; }
  const keyStyle = value.entries.find(entry => entry.key.kind === 'string');
  const prefix = keyStyle ? (keyStyle.key.stringName ? '&' : '') : portrait.keyPrefix;
  return variantText.appendToDict(text, value, [`${prefix}"scene": ${variantText.quote(scene)}`]);
}

/**
 * DTL Reader: Add a layered portrait... - copy Dialogic's preset next to the
 * character, then use it: for the portrait the cursor is in (as choosing the
 * preset for a portrait in Dialogic), else for a new portrait.
 *
 * @param {{uri?: vscode.Uri, target?: vscode.Uri, portrait?: string | null, name?: string, position?: vscode.Position}} [options]
 *   for the lightbulbs and the tests: portrait null = a new portrait; name = the new portrait's name
 * @returns {Promise<{scene: string, portrait: string, written: string[], kept: string[], error: string} | undefined>}
 */
async function addLayeredPortraitCommand(options = {}) {
  const fail = message => { vscode.window.showErrorMessage(message); return { scene: '', portrait: '', written: [], kept: [], error: message }; };
  const editor = vscode.window.activeTextEditor;
  const uri = options.uri || (editor && editor.document.languageId === 'dch' ? editor.document.uri : null);
  if (!uri) { vscode.window.showWarningMessage('Open a character (.dch) to add a layered portrait to it.'); return undefined; }
  if (!state.projectRootUri) { return fail('No Godot project (project.godot) is open.'); }
  const project = require('../project');
  const presetUri = vscode.Uri.joinPath(state.projectRootUri, PRESET_PATH.slice('res://'.length));
  const decoder = new TextDecoder('utf-8');
  const readUri = async target => { try { return await vscode.workspace.fs.readFile(target); } catch { return null; } };
  if (!(await readUri(presetUri))) { return fail(`Dialogic's layered portrait preset isn't in this project (${PRESET_PATH}).`); }

  const document = await vscode.workspace.openTextDocument(uri);
  const position = options.position || (editor && editor.document.uri.toString() === uri.toString() ? editor.selection.active : null);
  const current = options.portrait === null || !position ? null : portraitAt(document.getText(), document.offsetAt(position));
  const forPortrait = typeof options.portrait === 'string' ? portraitNamed(document.getText(), options.portrait) : current;
  if (typeof options.portrait === 'string' && !forPortrait) { return fail(`The character has no portrait "${options.portrait}".`); }

  let target = options.target;
  if (!target) {
    target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.joinPath(uri, '..', `layered_portrait_${characterNameOf(uri).toLowerCase()}.tscn`),
      filters: { 'Scenes (text)': ['tscn'] },
      title: 'Where to save the new layered portrait scene',
      saveLabel: 'Create the scene',
    });
    if (!target) { return undefined; }
  }
  let targetPath = project.toResPath(target);
  if (!targetPath) { return fail('The scene must be inside the Godot project.'); }
  // A text scene (.tscn): any other name gets ".tscn" added, as Dialogic's make_file_custom does.
  if (!/\.tscn$/.test(targetPath)) {
    targetPath += '.tscn';
    target = vscode.Uri.joinPath(state.projectRootUri, targetPath.slice('res://'.length));
    if (!options.target && await readUri(target)) {
      const replace = await vscode.window.showWarningMessage(`${targetPath} already exists. Replace it?`, { modal: true }, 'Replace');
      if (replace !== 'Replace') { return undefined; }
    }
  }
  const presetFolderLower = core.godotBaseDir(PRESET_PATH).toLowerCase();
  if (targetPath.toLowerCase().startsWith(presetFolderLower + '/')) { return fail('Save the scene outside Dialogic\'s LayeredPortrait folder.'); }

  // The new portrait's name, asked before anything is written.
  let newName = null;
  if (!forPortrait) {
    const suggested = core.dialogicImport([targetPath]).portraits[0].name;
    newName = options.name !== undefined ? options.name : await vscode.window.showInputBox({ title: 'Name of the new layered portrait', value: suggested, prompt: 'Its name in the .dch (Group/Name for a group)' });
    if (newName === undefined) { return undefined; }
  }

  // Read every file the copy needs first (async), then work out the copy (sync, like Dialogic's).
  const texts = new Map();
  const toUri = resPath => vscode.Uri.joinPath(state.projectRootUri, resPath.slice('res://'.length));
  const presetFolder = core.godotBaseDir(PRESET_PATH);
  const pending = [PRESET_PATH];
  while (pending.length > 0) {
    const next = pending.pop();
    if (texts.has(next)) { continue; }
    const bytes = await readUri(toUri(next));
    texts.set(next, bytes ? decoder.decode(bytes) : null);
    const text = texts.get(next);
    if (text && text.startsWith('[gd_')) {
      for (const match of text.matchAll(/path="([^"]*)"/g)) { if (match[1].startsWith(presetFolder)) { pending.push(match[1]); } }
    }
  }
  let files;
  try { files = customizeFile(PRESET_PATH, targetPath, resPath => (texts.has(resPath) ? texts.get(resPath) : null)); } catch (error) { return fail(`The preset can't be copied: ${error.message}.`); }

  // The scene is written (the save dialog asked before replacing a file); a file
  // it uses that already exists with other content is kept, never overwritten.
  const written = [];
  const kept = [];
  const encoder = new TextEncoder();
  for (const [index, file] of files.entries()) {
    const fileUri = toUri(file.path);
    const existing = await readUri(fileUri);
    if (index > 0 && existing) {
      if (decoder.decode(existing).replace(/\r\n/g, '\n') !== file.text.replace(/\r\n/g, '\n')) { kept.push(file.path); }
      continue;
    }
    await vscode.workspace.fs.writeFile(fileUri, encoder.encode(file.text));
    written.push(file.path);
  }

  // Use it: the portrait the cursor is in (found again: the .dch may have changed meanwhile), else a new one.
  const text = document.getText();
  const edit = new vscode.WorkspaceEdit();
  let portraitName = '';
  if (forPortrait) {
    const now = portraitNamed(text, forPortrait.name);
    const change = now ? setSceneEdit(text, now, targetPath) : null;
    if (!change) { return fail(`${targetPath} was created, but the portrait "${forPortrait.name}" is gone or not a dictionary: set its "scene" yourself.`); }
    edit.replace(uri, new vscode.Range(document.positionAt(change.start), document.positionAt(change.end)), change.text);
    portraitName = forPortrait.name;
  } else {
    let plan;
    // The name as typed: no group prefix added from the portraits around the cursor.
    try { plan = core.planAddPortraits(text, position ? document.offsetAt(position) : null, [{ file: targetPath, name: newName, scene: targetPath, image: '' }], { group: false }); } catch (error) { return fail(`${targetPath} was created, but the portrait can't be added: ${error.message}.`); }
    for (const change of plan.edits) { edit.replace(uri, new vscode.Range(document.positionAt(change.start), document.positionAt(change.end)), change.text); }
    portraitName = plan.added[0].name;
  }
  if (!(await vscode.workspace.applyEdit(edit))) { return fail('The .dch could not be changed: VS Code refused the edit.'); }
  const notes = [`Created ${targetPath} from Dialogic's Layered Portrait preset; "${portraitName}" uses it.`];
  if (kept.length > 0) { notes.push(`Kept your existing ${kept.join(', ')} (not overwritten; Dialogic would replace it with the preset's): the new scene uses it.`); }
  notes.push('Give its Sprite2D layers their textures in Godot.');
  vscode.window.showInformationMessage(notes.join(' '));
  return { scene: targetPath, portrait: portraitName, written, kept, error: '' };
}

module.exports = { PRESET_PATH, customizeFile, characterNameOf, portraitAt, portraitNamed, setSceneEdit, addLayeredPortraitCommand };
