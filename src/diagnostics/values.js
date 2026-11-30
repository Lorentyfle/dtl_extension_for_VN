// -----------------------------------------------------------------------------
// Values Dialogic can't find in the project: a portrait animation, a style,
// a res:// file.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const syntax = require('../timeline/syntax');
const dialogicLines = require('../timeline/dialogic-lines');
const dialogicProject = require('../features/dialogic-project');

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findValueDiagnostics(document) {
  const problems = require('./index');
  const diagnostics = [];
  if (!state.projectRootUri) { return diagnostics; }
  const texts = syntax.documentLines(document);
  const paths = pathSet();
  dialogicLines.forEachEventStart(texts, event => {
    const text = texts[event.line];
    const kind = event.claim ? event.claim.event : (event.isShortcode ? syntax.bracketEventName(event.stripped) : 'text');
    if (kind === 'text' || kind === 'comment' || kind === 'choice') { return; }

    // ---- join / update / leave: animation and fade
    if (kind === 'join' || kind === 'update' || kind === 'leave') {
      for (const param of text.matchAll(/\b(animation|fade)\s*=\s*"([^"]*)"/g)) {
        const type = param[1] === 'fade' ? 'crossfade' : { join: 'in', leave: 'out', update: 'action' }[kind];
        const exists = dialogicProject.animationExists(param[2], type);
        if (exists !== false) { continue; }
        const start = param.index + param[0].indexOf('"') + 1;
        problems.pushDiagnostic(diagnostics, 'unknownAnimation', new vscode.Range(event.line, start, event.line, start + param[2].length),
          `Dialogic has no ${type === 'crossfade' ? 'crossfade' : type === 'in' ? 'join' : type === 'out' ? 'leave' : 'update'} animation "${param[2]}" in this project: it prints an error and plays none (DialogicResourceUtil.guess_special_resource).`);
      }
    }

    // ---- [style name="..."]
    if (kind === 'style') {
      const style = /\bname\s*=\s*"([^"]*)"/.exec(text);
      if (style && !(style[1].startsWith('res://') && pathExists(paths, style[1])) && dialogicProject.styleExists(style[1]) === false) { // a style's path works too
        const start = style.index + style[0].indexOf('"') + 1;
        problems.pushDiagnostic(diagnostics, 'unknownStyle', new vscode.Range(event.line, start, event.line, start + style[1].length),
          `"${style[1]}" is not one of the project's styles (Dialogic Settings > Layout, project.godot dialogic/layout/style_list).`);
      }
    }

    // ---- res:// files that don't exist (quoted, on an event line)
    if (paths.files.size > 0) {
      for (const found of text.matchAll(/"(res:\/\/[^"{}]+)"/g)) {
        if (pathExists(paths, found[1])) { continue; }
        const start = found.index + 1;
        problems.pushDiagnostic(diagnostics, 'missingPath', new vscode.Range(event.line, start, event.line, start + found[1].length),
          `${found[1]} doesn't exist in the project.`);
      }
    }
  }, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: require('./structure').dialogicClosesIds() });
  return diagnostics;
}

/** The project's res:// paths in lowercase, and their folders - rebuilt when the path list changes. */
let pathCache = { source: null, files: new Set(), folders: new Set() };

/** @returns {{files: Set<string>, folders: Set<string>}} */
function pathSet() {
  if (pathCache.source !== state.cachedResourcePaths) {
    const files = new Set();
    const folders = new Set();
    for (const resPath of state.cachedResourcePaths) {
      const lower = resPath.toLowerCase();
      files.add(lower);
      for (let slash = lower.indexOf('/', 'res://'.length); slash !== -1; slash = lower.indexOf('/', slash + 1)) { folders.add(lower.slice(0, slash)); }
    }
    pathCache = { source: state.cachedResourcePaths, files, folders };
  }
  return pathCache;
}

/**
 * Whether a res:// path is a file or a folder of the project.
 *
 * @param {{files: Set<string>, folders: Set<string>}} paths
 * @param {string} resPath
 * @returns {boolean}
 */
function pathExists(paths, resPath) {
  const lower = resPath.toLowerCase().replace(/\/+$/, '');
  return lower === 'res:' || paths.files.has(lower) || paths.folders.has(lower);
}

Object.assign(module.exports, {
  findValueDiagnostics,
});
