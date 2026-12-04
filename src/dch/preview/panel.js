// -----------------------------------------------------------------------------
// 2.8.0: the portrait preview, beside a character (.dch). It shows the portrait
// the cursor is in, drawn the way Dialogic places it (portrait-layout.js), with
// a menu of a layered portrait's nodes to show or hide and a box for extra data
// (set / show / hide). A visual aid only: it never changes a file.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const crypto = require('crypto');
const state = require('../../state');
const project = require('../../project');
const model = require('./preview-model');

/** @type {{panel: vscode.WebviewPanel, uri: vscode.Uri, portrait: string | null, watcher: vscode.Disposable, timer: any, last: object | null} | null} */
let preview = null;

const isCharacter = document => !!document && document.languageId === 'dch';

/** Dialogic's Modules/Character/default_portrait.tscn, as it is. */
const BUILT_IN_DEFAULT_PORTRAIT = [
  '[gd_scene format=3]',
  '[ext_resource type="Script" path="res://addons/dialogic/Modules/Character/default_portrait.gd" id="1"]',
  '[node name="DefaultPortrait" type="Node2D"]',
  'script = ExtResource("1")',
  '[node name="Portrait" type="Sprite2D" parent="."]',
  'centered = false',
  '',
].join(String.fromCodePoint(10));

/** A project file's text, or null. */
async function readText(resPath) {
  if (!resPath || !resPath.startsWith('res://') || !state.projectRootUri) { return null; }
  try { return Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(resPath))).toString('utf8'); } catch { return null; }
}

/** What the webview draws for the previewed character's current portrait. */
async function buildMessage(preview) {
  const document = vscode.workspace.textDocuments.find(candidate => candidate.uri.toString() === preview.uri.toString());
  if (!document) { return { type: 'show', title: 'No character', notes: ['The character is closed.'] }; }
  const editor = vscode.window.visibleTextEditors.find(candidate => candidate.document === document);
  const text = document.getText();
  const portraits = model.portraitsOf(text, editor ? document.offsetAt(editor.selection.active) : -1);
  const title = document.uri.path.split('/').pop();
  if (!portraits) { return { type: 'show', title, notes: ['Godot can\'t read this character (see its problems): nothing to preview.'] }; }
  if (portraits.names.length === 0) { return { type: 'show', title, notes: ['This character has no portraits yet.'] }; }
  // The portrait asked from a timeline (kept until the cursor moves in the character); else the one the cursor
  // is in; else the one shown before; else the default one.
  const notes = [];
  if (portraits.at && !preview.pinned) { preview.portrait = portraits.at; }
  if (!preview.portrait || !portraits.names.includes(preview.portrait)) {
    if (preview.pinned && preview.portrait) { notes.push(`This character has no portrait "${preview.portrait}": its default portrait is shown.`); }
    preview.portrait = portraits.names.includes(portraits.defaultPortrait) ? portraits.defaultPortrait : portraits.names[0];
  }
  const defaultScene = require('../../features/dialogic-project').defaultPortraitScene();
  const values = model.portraitValues(text, preview.portrait, defaultScene);
  const base = { type: 'show', title, portraits: portraits.names, portrait: preview.portrait, defaultPortrait: portraits.defaultPortrait };
  if (!values) { return { ...base, notes: [...notes, `"${preview.portrait}" is not a dictionary: nothing to preview.`] }; }
  let sceneText = await readText(values.scene);
  // Dialogic's own default portrait scene, when the project's copy of Dialogic isn't there to read (the same scene).
  const dialogicDefault = require('../../features/dialogic-project').DIALOGIC_DEFAULT_PORTRAIT_SCENE;
  if (sceneText === null && values.scene === dialogicDefault) { sceneText = BUILT_IN_DEFAULT_PORTRAIT; }
  if (sceneText === null) {
    return { ...base, scene: values.scene, notes: [...notes, `${values.scene} can't be read (it doesn't exist?): Dialogic shows nothing for this portrait.`] };
  }
  const scene = model.parseSceneNodes(sceneText);
  // The scripts it extends, read first (sceneKind reads them by path).
  const scripts = new Map();
  for (let path = scene.script, depth = 0; path && depth < 8 && !scripts.has(path); depth++) {
    scripts.set(path, await readText(path));
    path = model.extendsPath(scripts.get(path));
  }
  const kind = model.sceneKind(scene.script, path => scripts.get(path) || null);
  // Pictures as the webview can load them (a picture outside the project, or missing, can't be).
  const webview = preview.panel.webview;
  // Each picture checked on disk (the project's file list may be being read again).
  const pictures = {};
  const picture = async resPath => {
    if (!resPath || pictures[resPath] !== undefined) { return; }
    pictures[resPath] = null;
    if (!resPath.startsWith('res://') || !/\.(png|jpe?g|webp|svg|bmp|gif)$/i.test(resPath) || !state.projectRootUri) { return; }
    const file = project.resolveResourcePath(resPath);
    try { await vscode.workspace.fs.stat(file); pictures[resPath] = webview.asWebviewUri(file).toString(); } catch { /* missing */ }
  };
  for (const node of scene.nodes) { await picture(node.texture); }
  if (kind === 'default') { await picture(values.image); await picture(values.fallbackImage); }
  // fix_offset: the portrait's override, else the value saved in the scene, else the script's default (true).
  const fixOffset = 'fix_offset' in values.overrides ? String(values.overrides.fix_offset) !== 'false' : scene.rootProps.fix_offset !== false;
  return {
    ...base,
    scene: values.scene,
    kind,
    model: { kind, image: kind === 'default' ? values.image : null, fallbackImage: kind === 'default' ? values.fallbackImage : null, fixOffset, nodes: scene.nodes },
    variables: model.flattenVariables(state.cachedVariablesTree),
    pictures,
    scale: values.scale,
    offset: values.offset,
    mirror: values.mirror,
    viewer: preview.viewerName || null,
    notes: [...(preview.viewerNote ? [preview.viewerNote] : []), ...notes],
  };
}

/** Redraw (now). An update finishing after a newer one (or after the panel closed) is dropped. */
async function update() {
  if (!preview) { return; }
  const current = preview;
  const sequence = ++current.sequence;
  let message;
  try {
    message = await buildMessage(current);
  } catch (error) {
    message = { type: 'show', title: 'Portrait preview', notes: [`The preview failed: ${error && error.message ? error.message : error}`] };
  }
  if (preview !== current || sequence !== current.sequence) { return; }
  message.viewer = current.viewerName || null; // every message: the Viewer button keeps its name on any screen
  // Extra data sent from a timeline: in every message until the page says it applied it (a page still loading misses some).
  if (current.extraRequest) { message.setExtra = current.extraRequest; }
  current.last = message;
  current.panel.title = `Portrait: ${message.portrait || message.title}`;
  current.panel.webview.postMessage(message);
}

/** Redraw soon (typing, moving the cursor). */
function scheduleUpdate(delay = 150) {
  if (!preview) { return; }
  clearTimeout(preview.timer);
  preview.timer = setTimeout(() => { update(); }, delay);
}

/** Where a viewer path points (res://, absolute, or relative to the workspace folder), or null. */
function viewerTarget(setting, scope) {
  if (setting.startsWith('res://')) { return state.projectRootUri ? project.resolveResourcePath(setting) : null; }
  if (/^([A-Za-z]:[\\/]|\/)/.test(setting)) { return vscode.Uri.file(setting); }
  const folder = (scope && vscode.workspace.getWorkspaceFolder(scope)) || (vscode.workspace.workspaceFolders || [])[0];
  return folder ? vscode.Uri.joinPath(folder.uri, setting) : null;
}

/** A key for "the same viewer file" whatever its spelling (res://, relative, absolute; case on Windows). */
function viewerKey(setting, scope) {
  const target = viewerTarget(/^([A-Za-z]:[\\/]|\/)/.test(setting) ? setting : setting.replace(/\\/g, '/'), scope);
  const key = target ? target.toString() : setting;
  return process.platform === 'win32' ? key.toLowerCase() : key;
}

/** The viewer setting's text for this character. */
function viewerSetting(scope) {
  return String(vscode.workspace.getConfiguration('dtlReader', scope).get('portraitPreview.viewer') || '').trim();
}

/**
 * The custom viewer file (setting dtlReader.portraitPreview.viewer): a res://
 * path, a path relative to the workspace, or an absolute one. Run only in a
 * trusted workspace (it is code from the project), inside the preview's page.
 *
 * @param {vscode.Uri} [scope] - the character previewed (a folder's own setting counts)
 * @returns {Promise<{uri: vscode.Uri | null, target: vscode.Uri | null, name: string | null, note: string | null}>}
 *   uri: the file to load; target: where the setting points, even when missing (watched)
 */
async function viewerFile(scope) {
  const setting = viewerSetting(scope);
  const none = { uri: null, target: null, name: null, note: null };
  if (setting === '') { return none; }
  if (!vscode.workspace.isTrusted) { return { ...none, note: `The custom viewer (${setting}) runs only in a trusted workspace: Dialogic's own logic is shown.` }; }
  const target = viewerTarget(setting, scope);
  if (!target || !/\.js$/i.test(target.path)) { return { ...none, note: `The custom viewer must be a .js file (${setting}): Dialogic's own logic is shown.` }; }
  try { await vscode.workspace.fs.stat(target); } catch { return { ...none, target, note: `The custom viewer ${setting} doesn't exist: Dialogic's own logic is shown.` }; }
  return { uri: target, target, name: target.path.split('/').pop(), note: null };
}

const escapeHtml = text => String(text).replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);

function webviewHtml(webview, extensionUri, viewer, viewerName) {
  const nonce = crypto.randomBytes(16).toString('base64');
  const file = name => webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'src', 'dch', 'preview', name));
  // ?v= : a changed viewer file is loaded again, not taken from the cache.
  const viewerScript = viewer ? `<script nonce="${nonce}" src="${webview.asWebviewUri(viewer).toString()}?v=${Date.now()}"></script>` : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link rel="stylesheet" href="${file('preview.css')}">
<title>Portrait preview</title>
</head>
<body>
<header>
  <select id="portrait" title="The portrait shown (it follows the cursor in the character)"></select>
  <span id="scene"></span>
  <span class="spacer"></span>
  <button id="viewerPick" title="Which logic draws the portrait: Dialogic's own, or a custom viewer file (setting Portrait Preview: Viewer)">Viewer: ${escapeHtml(viewerName || 'Dialogic')}</button>
  <label title="As Dialogic's character editor: the whole portrait in the area, or its real size with the character's scale and offset"><input type="checkbox" id="fit" checked> Fit</label>
  <label title="Mirrored (the portrait's mirror, flipped by the character's)"><input type="checkbox" id="mirror"> Mirror</label>
</header>
<main>
  <div id="stage"><div id="sceneRoot"></div><div id="empty"></div></div>
  <aside id="side">
    <div id="viewerBox" hidden>
      <h3 id="viewerName"></h3>
      <div id="viewerControls"></div>
    </div>
    <h3>Extra data</h3>
    <input id="extra" type="text" placeholder="set Group1/Layer1, hide Hat" spellcheck="false" title="What a [join] or [update] with extra_data=&quot;...&quot; does to a layered portrait">
    <h3>Nodes <button id="reset" title="Back to the scene as saved">Reset</button></h3>
    <div id="tree"></div>
  </aside>
</main>
<ul id="notes"></ul>
<footer>A visual aid: nothing here changes your files.</footer>
<script nonce="${nonce}" src="${file('portrait-layout.js')}"></script>
<script nonce="${nonce}" src="${file('preview-webview.js')}"></script>
${viewerScript}
</body>
</html>`;
}

/**
 * (Re)loads the page, with the custom viewer the setting names: the folders
 * the page may read follow the setting, and the viewer's file is watched
 * wherever it is (even before it exists). A newer load wins.
 */
async function loadPage(current, extensionUri) {
  const sequence = ++current.pageSequence;
  current.viewerSetting = viewerSetting(current.uri); // the settings listener reloads only when it changes
  const viewer = await viewerFile(current.uri);
  if (preview !== current || sequence !== current.pageSequence) { return; }
  current.viewerName = viewer.name;
  current.viewerNote = viewer.note;
  current.viewerUri = viewer.uri;
  const roots = [vscode.Uri.joinPath(extensionUri, 'src', 'dch', 'preview')];
  if (state.projectRootUri) { roots.push(state.projectRootUri); }
  for (const folder of vscode.workspace.workspaceFolders || []) { roots.push(folder.uri); }
  if (viewer.uri) { roots.push(vscode.Uri.joinPath(viewer.uri, '..')); } // only that file's folder, wherever it is
  current.panel.webview.options = { enableScripts: true, localResourceRoots: roots };
  // Watch the viewer's file (created, saved, deleted): loaded again, once per burst of events.
  const targetKey = viewer.target ? viewer.target.toString() : '';
  if (current.viewerWatchKey !== targetKey) {
    if (current.viewerWatcher) { current.viewerWatcher.dispose(); current.viewerWatcher = null; }
    current.viewerWatchKey = targetKey;
    if (viewer.target) {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.joinPath(viewer.target, '..'), viewer.target.path.split('/').pop()));
      const reload = () => {
        if (preview !== current) { return; }
        clearTimeout(current.pageTimer);
        current.pageTimer = setTimeout(() => loadPage(current, extensionUri), 200);
      };
      watcher.onDidChange(reload);
      watcher.onDidCreate(reload);
      watcher.onDidDelete(reload);
      current.viewerWatcher = watcher;
    }
  }
  current.panel.webview.html = webviewHtml(current.panel.webview, extensionUri, viewer.uri, viewer.name);
}

/**
 * DTL Reader: Preview portraits - opens (or shows) the preview beside the
 * character being edited.
 *
 * @param {vscode.ExtensionContext} context
 * @param {vscode.Uri} [uri]
 */
async function showPortraitPreview(context, uri, request) {
  const editor = vscode.window.activeTextEditor;
  // From a timeline (Ctrl+click on extra_data, a hover's Preview link): this portrait, this extra data.
  const asked = request && typeof request === 'object' ? request : null;
  const extraRequest = asked ? { id: `${Date.now()}-${Math.random()}`, value: String(asked.extraData || '') } : null;
  const target = uri instanceof vscode.Uri ? uri : editor && isCharacter(editor.document) ? editor.document.uri : null;
  if (!target) { vscode.window.showInformationMessage('DTL Reader: open a character (.dch) to preview its portraits.'); return; }
  if (!vscode.workspace.textDocuments.some(document => document.uri.toString() === target.toString())) { await vscode.workspace.openTextDocument(target); }
  if (preview) {
    preview.uri = target;
    preview.portrait = asked && asked.portrait ? String(asked.portrait) : null;
    preview.pinned = !!asked;
    if (extraRequest) { preview.extraRequest = extraRequest; }
    preview.panel.reveal(vscode.ViewColumn.Beside, true);
    await update();
    return;
  }
  const panel = vscode.window.createWebviewPanel('dtlReader.portraitPreview', 'Portrait preview', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, {
    enableScripts: true,
    retainContextWhenHidden: false,
    localResourceRoots: [vscode.Uri.joinPath(context.extensionUri, 'src', 'dch', 'preview')], // loadPage sets them all
  });
  panel.iconPath = new vscode.ThemeIcon('person');
  // Scenes, scripts and pictures changing: redraw (the viewer's own file is watched by loadPage).
  const watcher = vscode.workspace.createFileSystemWatcher('**/*.{tscn,gd,png,jpg,jpeg,webp,svg}');
  const current = { panel, uri: target, portrait: null, timer: null, last: null, drawn: null, sequence: 0, pageSequence: 0, pageTimer: null, viewerName: null, viewerNote: null, viewerUri: null, viewerWatcher: null, viewerWatchKey: '', pinned: !!asked, extraRequest };
  if (asked && asked.portrait) { current.portrait = String(asked.portrait); }
  preview = current;
  const onFile = () => { if (preview === current) { scheduleUpdate(300); } };
  const subscriptions = [
    watcher, watcher.onDidChange(onFile), watcher.onDidCreate(onFile), watcher.onDidDelete(onFile),
    // The cursor moving in the character: the preview follows it again (a portrait asked from a timeline is let go).
    vscode.window.onDidChangeTextEditorSelection(event => {
      if (!preview || event.textEditor.document.uri.toString() !== preview.uri.toString()) { return; }
      if (event.kind !== undefined) { preview.pinned = false; } // keyboard, mouse or command: not the editor just being shown
      scheduleUpdate(80);
    }),
    vscode.workspace.onDidChangeTextDocument(event => { if (preview && event.document.uri.toString() === preview.uri.toString()) { scheduleUpdate(); } }),
    vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('dtlReader.portraitPreview') && preview === current && viewerSetting(current.uri) !== current.viewerSetting) { loadPage(current, context.extensionUri); } }),
    vscode.workspace.onDidGrantWorkspaceTrust(() => { if (preview === current) { loadPage(current, context.extensionUri); } }),
    // Another character in front: the preview follows it.
    vscode.window.onDidChangeActiveTextEditor(active => {
      if (preview && active && isCharacter(active.document) && active.document.uri.toString() !== preview.uri.toString()) {
        preview.uri = active.document.uri;
        preview.portrait = null;
        preview.pinned = false;
        if (viewerSetting(preview.uri) !== current.viewerSetting) { loadPage(current, context.extensionUri); } else { scheduleUpdate(0); }
      }
    }),
    panel.webview.onDidReceiveMessage(message => {
      if (preview !== current) { return; }
      if (message.type === 'ready') { update(); }
      if (message.type === 'drawn') {
        current.drawn = message;
        if (current.extraRequest && message.extraId === current.extraRequest.id) { current.extraRequest = null; } // applied
      }
      if (message.type === 'portrait' && typeof message.name === 'string') { revealPortrait(message.name); }
      if (message.type === 'pickViewer') { pickViewer(current.uri); }
    }),
  ];
  panel.onDidDispose(() => {
    clearTimeout(current.timer);
    clearTimeout(current.pageTimer);
    if (current.viewerWatcher) { current.viewerWatcher.dispose(); }
    if (preview === current) { preview = null; }
    subscriptions.forEach(subscription => subscription.dispose());
  });
  await loadPage(current, context.extensionUri);
}

/** The viewer files of dtlReader.portraitPreview.viewers: split at ",", trimmed, no empty or repeated ones. */
function viewerList(text) {
  const out = [];
  for (const part of String(text || '').split(',')) {
    const file = part.trim();
    if (file !== '' && !out.includes(file)) { out.push(file); }
  }
  return out;
}

/**
 * The Viewer button's choices: Dialogic's logic, each listed viewer, the one in
 * use when not listed, a file to pick. key: "the same file" whatever its
 * spelling (the list holding res://x.js while the setting says x.js).
 */
function viewerChoices(setting, list, key = file => file) {
  const inUse = setting !== '' ? key(setting) : null;
  const files = inUse !== null && !list.some(file => key(file) === inUse) ? [...list, setting] : list;
  return [
    { label: 'Dialogic\'s own logic', description: setting === '' ? '(in use)' : '', value: '' },
    ...files.map(file => ({ label: file.split(/[\\/]/).pop(), description: `${file}${key(file) === inUse ? '  (in use)' : ''}`, value: file })),
    { label: 'Choose a .js viewer file...', description: 'added to the suggested viewers', value: null },
  ];
}

/**
 * The preview's Viewer button: Dialogic's own logic, one of the suggested
 * viewers (dtlReader.portraitPreview.viewers), or a .js file to pick (then
 * added to that list, as res://... when it is in the Godot project). The
 * choice is saved in dtlReader.portraitPreview.viewer for this workspace;
 * the page reloads through the settings listener.
 */
async function pickViewer(scope) {
  const config = vscode.workspace.getConfiguration('dtlReader', scope);
  const setting = String(config.get('portraitPreview.viewer') || '').trim();
  const list = viewerList(config.get('portraitPreview.viewers'));
  const key = file => viewerKey(file, scope);
  const items = viewerChoices(setting, list, key);
  const choice = await vscode.window.showQuickPick(items, { placeHolder: 'Which logic draws portraits in the preview' });
  if (!choice) { return; }
  let value = choice.value;
  if (value === null) {
    const files = await vscode.window.showOpenDialog({ canSelectMany: false, filters: { 'JavaScript viewer': ['js'] }, defaultUri: state.projectRootUri || undefined, openLabel: 'Use as viewer' });
    if (!files || files.length === 0) { return; }
    const file = files[0];
    // Inside the Godot project: res://... (paths compared without case only on Windows).
    const root = state.projectRootUri && state.projectRootUri.authority === file.authority ? state.projectRootUri.path.replace(/\/$/, '') : '';
    const fold = text => (process.platform === 'win32' ? text.toLowerCase() : text);
    value = root !== '' && fold(file.path).startsWith(`${fold(root)}/`) ? `res://${file.path.slice(root.length + 1)}` : file.fsPath;
  }
  const folder = scope ? vscode.workspace.getWorkspaceFolder(scope) : null;
  const target = folder ? vscode.ConfigurationTarget.WorkspaceFolder : vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
  try {
    // The choice first (it lands even if the list can't be written), then a picked file joins the suggested
    // viewers: not when listed already (any spelling), nor a path with a "," (it is only used).
    if (value !== setting) { await config.update('portraitPreview.viewer', value, target); }
    if (choice.value === null && !list.some(file => key(file) === key(value)) && !value.includes(',')) {
      await config.update('portraitPreview.viewers', [...list, value].join(', '), target);
    }
  } catch (error) {
    vscode.window.showErrorMessage(`DTL Reader: the viewer setting couldn't be saved (${error && error.message ? error.message : error}).`);
  }
}

/** The portrait picked in the preview: the cursor goes to its name in the character. */
async function revealPortrait(name) {
  if (!preview) { return; }
  preview.portrait = name;
  const document = await vscode.workspace.openTextDocument(preview.uri);
  if (!preview) { return; }
  const text = document.getText();
  const portraits = model.portraitsOf(text, -1);
  if (!portraits || !portraits.names.includes(name)) { return; }
  // The key's place: found again with the parser (the same entry portraitsOf saw).
  const variantText = require('../../godot/variant-text');
  const root = variantText.parseVariant(text, 0);
  const entry = variantText.dictEntry(root, 'portraits').value.entries.find(candidate => candidate.key.kind === 'string' && candidate.key.value === name);
  if (!entry) { return; }
  const editor = vscode.window.visibleTextEditors.find(candidate => candidate.document === document) || await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.One, preserveFocus: false });
  const position = document.positionAt(entry.key.start + 1);
  editor.selection = new vscode.Selection(position, position);
  editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenterIfOutsideViewport);
  update();
}

/** For the tests: the last thing sent to the preview (null when closed). */
const lastPreviewMessage = () => (preview ? preview.last : null);
/** For the tests: what the webview last drew (its pictures' places, notes). */
const lastDrawn = () => (preview ? preview.drawn || null : null);
/** For the tests: the preview's panel. */
const previewPanel = () => (preview ? preview.panel : null);

module.exports = { showPortraitPreview, lastPreviewMessage, lastDrawn, previewPanel, buildMessage, viewerList, viewerChoices, pickViewer };
