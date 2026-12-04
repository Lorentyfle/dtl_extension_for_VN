// -----------------------------------------------------------------------------
// 2.8.0: the checks of a character (.dch) beyond its default portrait and
// scenes (features.js): what Godot can't read at all, files that don't exist,
// export overrides the portrait's scene doesn't have (or can't take), an
// unknown style, an undeclared sound mood.
//
// Dialogic loads a .dch with str_to_var() (Resources/CharacterResourceLoader.gd)
// and applies each export override with str_to_var() too, keeping the raw text
// only for a String variable (Core/DialogicUtil.gd apply_scene_export_overrides).
// -----------------------------------------------------------------------------

const vscode = require('vscode');
const state = require('../state');
const variantText = require('../godot/variant-text');
const problems = require('../diagnostics/index');

/** The words Godot's text form knows (VariantParser). */
const KNOWN_WORDS = new Set(['true', 'false', 'null', 'nil', 'nan', 'inf', 'inf_neg']);

/** The constructors Godot's text form knows (VariantParser: the built-in types, and resources). */
const KNOWN_CALLS = new Set([
  'Vector2', 'Vector2i', 'Rect2', 'Rect2i', 'Vector3', 'Vector3i', 'Transform2D', 'Vector4', 'Vector4i', 'Plane', 'Quaternion', 'Quat',
  'AABB', 'Rect3', 'Basis', 'Transform3D', 'Transform', 'Projection', 'Color', 'NodePath', 'RID', 'Signal', 'Callable', 'Object',
  'Resource', 'ExtResource', 'SubResource', 'Dictionary', 'Array', 'String', 'StringName',
  'PackedByteArray', 'PackedInt32Array', 'PackedInt64Array', 'PackedFloat32Array', 'PackedFloat64Array', 'PackedStringArray',
  'PackedVector2Array', 'PackedVector3Array', 'PackedColorArray', 'PackedVector4Array',
  'PoolByteArray', 'PoolIntArray', 'PoolRealArray', 'PoolStringArray', 'PoolVector2Array', 'PoolVector3Array', 'PoolColorArray',
]);

/**
 * The variables of portrait scenes' scripts, read in the background:
 * res path -> {exports, names} or 'pending'.
 * @type {Map<string, {exports: Map<string, object>, names: Set<string> | null} | 'pending'>}
 */
const sceneExports = new Map();
/** Bumped by each clear: a read started before it is thrown away. */
let generation = 0;

/** Forget the scenes' variables (a scene or script changed). */
function clearSceneExportsCache() { sceneExports.clear(); generation++; }

/** Bases that add no script variables of their own (Dialogic's portrait class, Godot's nodes). */
const BARE_BASES = new Set(['DialogicPortrait', 'Node', 'Node2D', 'CanvasItem', 'CanvasGroup', 'Control', 'Sprite2D', 'AnimatedSprite2D', 'TextureRect', 'Marker2D', 'Container']);

/**
 * A portrait scene's script variables, through the scripts it extends by path:
 * `exports` (the @export ones the parser reads, with their types) and `names`
 * (every variable declared, any way it's written - an override of another
 * name is surely ignored). names is null when that can't be known (no script,
 * or a base class other than Dialogic's or Godot's): then no name is checked.
 *
 * @param {string} scenePath
 */
async function readSceneVariables(scenePath) {
  const project = require('../project');
  const gdscript = require('../godot/gdscript');
  const read = async resPath => Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(resPath))).toString('utf8');
  const exports = new Map();
  const names = new Set();
  try {
    let script = require('../godot/resources').extractSceneRootScriptPath(await read(scenePath));
    for (let depth = 0; depth < 8; depth++) {
      if (!script || !script.startsWith('res://') || !script.endsWith('.gd')) { return { exports, names: null }; }
      const text = await read(script);
      const parsed = gdscript.parseGdScript(text);
      for (const [name, info] of parsed.variables) {
        if (info.isExported && !exports.has(name)) { exports.set(name, info); } // the script's own wins over its base's
      }
      for (const match of text.matchAll(/\bvar\s+([A-Za-z_][A-Za-z0-9_]*)/g)) { names.add(match[1]); }
      const base = parsed.extendsName || 'RefCounted';
      if (BARE_BASES.has(base)) { return { exports, names }; }
      script = base.startsWith('res://') ? base : null;
    }
  } catch { /* unreadable */ }
  return { exports, names: null };
}

/**
 * A scene's variables when already read; else starts reading them and
 * re-checks the open characters once read.
 *
 * @param {string} scenePath
 * @returns {{exports: Map<string, object>, names: Set<string> | null} | null} null while unknown
 */
function exportsOf(scenePath) {
  const known = sceneExports.get(scenePath);
  if (known && known !== 'pending') { return known; }
  if (known === 'pending') { return null; }
  sceneExports.set(scenePath, 'pending');
  const started = generation;
  readSceneVariables(scenePath).then(variables => {
    if (started !== generation) { return; } // a scene or script changed meanwhile: read again when asked
    sceneExports.set(scenePath, variables);
    for (const document of vscode.workspace.textDocuments) {
      if (document.languageId === 'dch') { problems.updateDiagnostics(document); }
    }
  });
  return null;
}

/** An @export variable's type: written, else from its default value (`var image := ""`). */
function exportType(info) {
  if (info.type) { return info.type.trim(); }
  const value = (info.defaultValue || '').trim();
  if (/^(true|false)$/.test(value)) { return 'bool'; }
  if (/^-?\d+$/.test(value)) { return 'int'; }
  if (/^-?(\d+\.\d*|\.\d+)([eE][-+]?\d+)?$/.test(value)) { return 'float'; }
  if (/^"/.test(value)) { return 'String'; }
  const call = /^([A-Za-z0-9_]+)\(/.exec(value);
  return call ? call[1] : '';
}

/**
 * What str_to_var() gives for an override's text: the value read, or null when
 * Godot can't read it whole.
 */
function readOverride(text) {
  try {
    const node = variantText.parseVariant(text, 0);
    if (text.slice(node.end).trim() !== '') { return null; }
    if (node.kind === 'other' && node.word && !KNOWN_WORDS.has(node.word)) { return null; }
    if (node.kind === 'call' && !KNOWN_CALLS.has(node.name)) { return null; }
    return node;
  } catch { return null; }
}

/**
 * Whether a value read from an override fits a variable type (unknown types
 * fit). Lenient: what Godot converts when it sets a typed variable passes
 * (a number for a bool, a number in a string for a number, "#ff0000" for a
 * Color, Vector2i for Vector2...); only values it can't make into that type fail.
 */
function fitsType(node, type, text) {
  const isNumber = node.kind === 'other' && (!node.word || /^(nan|inf|inf_neg)$/.test(node.word)) && text.slice(node.start, node.end) !== '';
  const isBool = node.kind === 'other' && (node.word === 'true' || node.word === 'false');
  const numericText = node.kind === 'string' && /^\s*[-+]?(\d[\d_]*\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(node.value);
  const family = name => name.replace(/i$/, '');
  switch (type) {
    case 'bool': return isBool || isNumber;
    case 'int': case 'float': return isNumber || isBool || numericText;
    case 'String': case 'StringName': return true;
    case 'Color': return (node.kind === 'call' && node.name === 'Color') || node.kind === 'string';
    case 'Vector2': case 'Vector2i': case 'Vector3': case 'Vector3i': case 'Vector4': case 'Vector4i': case 'Rect2': case 'Rect2i':
      return node.kind === 'call' && family(node.name) === family(type);
    default: return true;
  }
}

/**
 * The checks of a .dch (see the top of this file).
 *
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findDchChecks(document) {
  const text = document.getText();
  const diagnostics = [];
  const at = (start, end) => new vscode.Range(document.positionAt(start), document.positionAt(Math.max(end, start + 1)));
  // Inside a string's quotes (after &/^ and the opening quote).
  const inside = node => at(node.start + (text[node.start] === '"' ? 1 : 2), node.end - 1);

  let root;
  try {
    root = variantText.parseVariant(text, 0);
  } catch (error) {
    const offset = Math.min(typeof error.offset === 'number' ? error.offset : 0, Math.max(0, text.length - 1));
    problems.pushDiagnostic(diagnostics, 'dchSyntax', at(offset, offset + 1),
      `Godot can't read this character here: ${error.message}. Dialogic loads a .dch with str_to_var(), which gives nothing for it: the character doesn't load.`);
    return diagnostics;
  }
  if (root.kind !== 'dict') {
    problems.pushDiagnostic(diagnostics, 'dchSyntax', at(root.start, root.end), 'A character is a dictionary ({ ... }): Dialogic can\'t make a character from anything else.');
    return diagnostics;
  }
  // Words and constructors Godot doesn't know make str_to_var() fail too.
  const walk = node => {
    if (node.kind === 'other' && node.word && !KNOWN_WORDS.has(node.word)) {
      problems.pushDiagnostic(diagnostics, 'dchSyntax', at(node.start, node.end), `Godot doesn't know "${node.word}" (true, false, null...): str_to_var() can't read the character, it doesn't load.`);
    } else if (node.kind === 'call' && !KNOWN_CALLS.has(node.name)) {
      problems.pushDiagnostic(diagnostics, 'dchSyntax', at(node.start, node.start + node.name.length), `Godot has no type "${node.name}": str_to_var() can't read the character, it doesn't load.`);
    }
    // Object(ClassName, ...): its first argument is a class name, not a value.
    const children = node.kind === 'dict' ? node.entries.flatMap(entry => [entry.key, entry.value]) : node.kind === 'array' ? node.items
      : node.kind === 'call' ? (node.name === 'Object' ? node.args.slice(1) : node.args) : [];
    for (const child of children) { walk(child); }
  };
  walk(root);

  const stringOf = node => (node && node.kind === 'string' ? node.value : null);
  const customInfo = variantText.dictEntry(root, 'custom_info');
  const info = customInfo && customInfo.value.kind === 'dict' ? customInfo.value : null;
  const moodsEntry = info ? variantText.dictEntry(info, 'sound_moods') : null;
  const moods = moodsEntry && moodsEntry.value.kind === 'dict' ? new Set(moodsEntry.value.entries.map(entry => stringOf(entry.key)).filter(name => name !== null)) : new Set();
  const moodProblem = (node, what) => {
    const mood = stringOf(node);
    if (!mood || moods.has(mood)) { return; }
    problems.pushDiagnostic(diagnostics, 'dchSoundMood', inside(node),
      `${what} "${mood}" is not one of this character's sound moods (custom_info > sound_moods${moods.size > 0 ? `: ${[...moods].join(', ')}` : ', empty'}): Dialogic ${moods.size === 0 ? 'uses no sound mood for this character' : what === 'sound_mood_default' ? 'plays no typing sound mood' : 'uses sound_mood_default instead'} (subsystem_text.gd update_typing_sound_mood_from_character).`);
  };

  if (info) {
    const style = variantText.dictEntry(info, 'style');
    const styleName = stringOf(style && style.value);
    // A res:// or uid:// path works too (DialogicStylesUtil.get_style_path: ResourceLoader.exists).
    if (styleName && !/^(res|uid):\/\//.test(styleName)
      && require('../features/dialogic-project').styleExists(styleName) === false) {
      problems.pushDiagnostic(diagnostics, 'dchStyle', inside(style.value),
        `"${styleName}" is not one of the project's styles (Dialogic Settings > Layout, project.godot dialogic/layout/style_list): Dialogic uses the default style instead (DialogicStylesUtil.get_style_path).`);
    }
    const defaultMood = variantText.dictEntry(info, 'sound_mood_default');
    if (defaultMood) { moodProblem(defaultMood.value, 'sound_mood_default'); }
  }

  const known = (state.cachedResourcePaths || []).length > 0 ? new Set(state.cachedResourcePaths) : null;
  const portraits = variantText.dictEntry(root, 'portraits');
  if (!portraits || portraits.value.kind !== 'dict') { return diagnostics; }
  const defaultScene = require('../features/dialogic-project').defaultPortraitScene();
  for (const portrait of portraits.value.entries) {
    const name = stringOf(portrait.key);
    if (name === null || portrait.value.kind !== 'dict') { continue; }
    const mood = variantText.dictEntry(portrait.value, 'sound_mood');
    if (mood) { moodProblem(mood.value, `"${name}"'s sound_mood`); }

    const overrides = variantText.dictEntry(portrait.value, 'export_overrides');
    if (!overrides || overrides.value.kind !== 'dict') { continue; }
    const scene = stringOf((variantText.dictEntry(portrait.value, 'scene') || {}).value) || defaultScene;
    const exports = state.projectRootUri ? exportsOf(scene) : null;
    for (const override of overrides.value.entries) {
      const variable = stringOf(override.key);
      if (variable === null) { continue; }
      if (override.value.kind !== 'string') {
        problems.pushDiagnostic(diagnostics, 'dchExportOverride', at(override.value.start, override.value.end),
          `Dialogic keeps an export override as text (a value inside a string, e.g. "${variable === 'image' ? '\\"res://...\\"' : '1.0'}"): it reads this one with str_to_var(), which needs a string.`);
        continue;
      }
      const value = readOverride(override.value.value);
      // The file it names: a "res://..." string, or the raw text when str_to_var can't read it (a String variable keeps it).
      const file = value && value.kind === 'string' ? value.value : value === null ? override.value.value : null;
      if (known && file && file.startsWith('res://') && !file.endsWith('/') && !known.has(file)) { // a folder (@export_dir) isn't listed
        problems.pushDiagnostic(diagnostics, 'dchMissingFile', inside(override.value), `"${file}" doesn't exist in this project: the portrait shows ${variable === 'image' ? 'no image' : 'nothing for it'}.`);
      }
      if (!exports) { continue; } // not read yet
      // Dialogic gives every new portrait "image": "" and keeps it when another scene is picked: not the user's doing.
      const dialogicLeftover = variable === 'image' && override.value.value === '';
      if (exports.names && !exports.names.has(variable) && !dialogicLeftover) {
        const list = [...exports.exports.keys()];
        problems.pushDiagnostic(diagnostics, 'dchExportOverride', inside(override.key),
          `"${variable}" is not an @export variable of ${scene}'s script (${list.length > 0 ? list.join(', ') : 'it has none'}): Dialogic ignores it.`);
        continue;
      }
      const exported = exports.exports.get(variable);
      if (!exported) { continue; } // written in a way the parser doesn't read: no type to check
      const type = exportType(exported);
      if (value === null && type && type !== 'String' && type !== 'StringName') {
        problems.pushDiagnostic(diagnostics, 'dchExportOverride', inside(override.value),
          `Godot can't read "${override.value.value}" as a value (str_to_var() gives null): "${variable}" (${type}) is set to null.`);
      } else if (value !== null && type && !fitsType(value, type, override.value.value)) {
        problems.pushDiagnostic(diagnostics, 'dchExportOverride', inside(override.value),
          `"${variable}" is a ${type}: "${override.value.value}" is not one${type === 'bool' ? ' (true or false)' : ''}.`);
      }
    }
  }
  return diagnostics;
}

module.exports = { findDchChecks, clearSceneExportsCache, exportType, readOverride, KNOWN_WORDS, KNOWN_CALLS };
