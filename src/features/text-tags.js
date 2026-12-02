// -----------------------------------------------------------------------------
// The project's own in-text tags (issue #3): tags used inside a dialogue line
// that aren't Godot BBCode needing a closer, so `[mytag]` alone isn't an
// "unclosed balise". Three sources:
//   1. the project's Dialogic indexers: the "command" of their
//      _get_text_effects() / _get_text_modifiers() (Core/index_class.gd) -
//      Dialogic runs them as effects, they never close;
//   2. an addon's dtl_syntax.json "text_tags": {"name": {"doc": "...", "closes": false}};
//   3. the dtlReader.textTags setting (names that never close).
// And the project's RichTextEffect scripts (`var bbcode = "ghost"`): real
// BBCode, closed with [/ghost], documented on hover.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');

/**
 * The project's text tags: name -> {closes, doc, source}.
 *
 * @type {Map<string, {closes: boolean, doc: string, source: string}>}
 */
const projectTextTags = new Map();

/**
 * Re-read the project's text effects, modifiers and RichTextEffect scripts
 * (Dialogic's own are already known to the reader).
 */
async function refreshTextTags() {
  projectTextTags.clear();
  if (!state.projectRootUri) { return; }
  const project = require('../project');
  for (const resPath of state.cachedResourcePaths) {
    if (!resPath.toLowerCase().endsWith('.gd') || resPath.toLowerCase().startsWith('res://addons/dialogic/')) { continue; }
    let text;
    try { text = Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(resPath))).toString('utf8'); } catch (error) { continue; }
    for (const header of text.matchAll(/func\s+(_get_text_effects|_get_text_modifiers)\s*\([^)]*\)[^:\n]*:/g)) {
      const next = text.indexOf('\nfunc ', header.index + header[0].length);
      const body = text.slice(header.index + header[0].length, next === -1 ? text.length : next);
      for (const command of body.matchAll(/["']command["']\s*:\s*["']([A-Za-z_][A-Za-z0-9_]*)["']/g)) {
        projectTextTags.set(command[1], { closes: false, doc: `A Dialogic text ${header[1] === '_get_text_effects' ? 'effect' : 'modifier'} of this project (${resPath}).`, source: resPath });
      }
    }
    if (/^\s*extends\s+RichTextEffect\b/m.test(text)) {
      const bbcodeName = (/^[ \t]*(?:@export[^\n]*?\s)?var\s+bbcode\s*(?::\s*\w+\s*)?:?=\s*&?["']([A-Za-z_][A-Za-z0-9_]*)["']/m.exec(text) || [])[1];
      if (bbcodeName) { projectTextTags.set(bbcodeName, { closes: true, doc: `A custom RichTextEffect of this project (${resPath}): [${bbcodeName}]text[/${bbcodeName}].`, source: resPath }); }
    }
  }
  const addonSyntax = require('./addon-syntax');
  for (const [name, tag] of addonSyntax.textTags) { projectTextTags.set(name, tag); }
}

/**
 * A custom text tag, by name: the project's, an addon's, or the setting's.
 *
 * @param {string} name
 * @returns {{closes: boolean, doc: string, source: string} | null}
 */
function findTextTag(name) {
  const setting = vscode.workspace.getConfiguration('dtlReader').get('textTags', []) || [];
  if (Array.isArray(setting) && setting.includes(name)) { return { closes: false, doc: 'A custom tag of this project (the dtlReader.textTags setting).', source: 'dtlReader.textTags' }; }
  return projectTextTags.get(name) || null;
}

/** Whether `[name]` in a dialogue line is one of the project's tags that never close. */
const isOpenTextTag = name => { const tag = findTextTag(name); return !!tag && !tag.closes; };

/**
 * Hover on a custom text tag in a line: its doc and where it comes from.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.Hover | undefined}
 */
function provideTextTagHover(document, position) {
  const text = document.lineAt(position.line).text;
  for (const match of text.matchAll(/\[\/?([A-Za-z_][A-Za-z0-9_]*)/g)) {
    if (position.character < match.index || position.character > match.index + match[0].length) { continue; }
    const tag = findTextTag(match[1]);
    if (!tag) { return undefined; }
    const markdown = new vscode.MarkdownString();
    markdown.appendMarkdown(`**[${match[1]}]** _(${tag.closes ? 'custom BBCode, closed with' + ` [/${match[1]}]` : 'custom tag, never closed'})_\n\n${tag.doc}`);
    return new vscode.Hover(markdown, new vscode.Range(position.line, match.index, position.line, match.index + match[0].length));
  }
  return undefined;
}

/**
 * The quick fix of an unclosed tag that is really a custom tag: add it to
 * the workspace's dtlReader.textTags.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Diagnostic} diagnostic
 * @returns {vscode.CodeAction[]}
 */
function createCustomTagFixes(document, diagnostic) {
  const name = (/"\[([A-Za-z_][A-Za-z0-9_]*)\]"/.exec(diagnostic.message) || [])[1];
  if (!name) { return []; }
  const action = new vscode.CodeAction(`Treat [${name}] as a custom tag of this project (never closed)`, vscode.CodeActionKind.QuickFix);
  action.command = { command: 'dtlReader.addTextTag', title: 'Add a custom tag', arguments: [name] };
  action.diagnostics = [diagnostic];
  return [action];
}

/**
 * Add a name to the workspace's dtlReader.textTags (the quick fix's command).
 *
 * @param {string} name
 */
async function addTextTag(name) {
  const config = vscode.workspace.getConfiguration('dtlReader');
  const current = config.get('textTags', []) || [];
  if (current.includes(name)) { return; }
  await config.update('textTags', [...current, name], vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
}

Object.assign(module.exports, {
  projectTextTags,
  refreshTextTags,
  findTextTag,
  isOpenTextTag,
  provideTextTagHover,
  createCustomTagFixes,
  addTextTag,
});
