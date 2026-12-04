// -----------------------------------------------------------------------------
// 2.8.0: what the portrait preview shows, read from the texts (no VS Code here):
// the portrait at the cursor in a .dch, its values (scene, image, scale, offset,
// mirror), and the nodes of its scene (.tscn), for portrait-layout.js.
// -----------------------------------------------------------------------------
const variantText = require('../../godot/variant-text');

const LAYERED_SCRIPT = 'res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd';
const DEFAULT_SCRIPT = 'res://addons/dialogic/Modules/Character/default_portrait.gd';

const stringOf = node => (node && node.kind === 'string' ? node.value : null);
/** A number written in a .dch / .tscn (1, 1.5, -2e3), else the fallback. */
const numberOf = (node, text, fallback) => {
  if (!node || node.kind !== 'other' || node.word) { return fallback; }
  const value = Number(text.slice(node.start, node.end).replace(/_/g, ''));
  return Number.isFinite(value) ? value : fallback;
};
const boolOf = (node, fallback) => (node && node.kind === 'other' && (node.word === 'true' || node.word === 'false') ? node.word === 'true' : fallback);
/** Vector2(x, y) / Vector2i(x, y), else the fallback. */
const vectorOf = (node, text, fallback) => {
  if (!node || node.kind !== 'call' || !/^Vector2i?$/.test(node.name) || node.args.length !== 2) { return fallback; }
  const x = numberOf(node.args[0], text, NaN);
  const y = numberOf(node.args[1], text, NaN);
  return Number.isFinite(x) && Number.isFinite(y) ? [x, y] : fallback;
};

/** A .dch's root dictionary and its portraits dictionary (null when Godot couldn't read it). */
function readCharacter(text) {
  let root;
  try { root = variantText.parseVariant(text, 0); } catch { return null; }
  if (root.kind !== 'dict') { return null; }
  const portraits = variantText.dictEntry(root, 'portraits');
  return { root, portraits: portraits && portraits.value.kind === 'dict' ? portraits.value : null };
}

/**
 * The portraits of a .dch, in order, and which one the cursor is in.
 *
 * @param {string} text
 * @param {number} offset
 * @returns {{names: string[], at: string | null, defaultPortrait: string} | null} null when Godot can't read it
 */
function portraitsOf(text, offset) {
  const character = readCharacter(text);
  if (!character) { return null; }
  const names = [];
  let at = null;
  for (const entry of character.portraits ? character.portraits.entries : []) {
    const name = stringOf(entry.key);
    if (name === null) { continue; }
    names.push(name);
    if (offset >= entry.key.start && offset <= entry.value.end) { at = name; }
  }
  return { names, at, defaultPortrait: stringOf((variantText.dictEntry(character.root, 'default_portrait') || {}).value) || '' };
}

/**
 * A portrait's values, as Dialogic's character editor previews it
 * (character_editor.gd update_preview): its scene (else the project's default
 * portrait scene), its image override, scale (the character's times the
 * portrait's, unless ignore_char_scale), offset (added), mirror (either one).
 *
 * @param {string} text
 * @param {string} name
 * @param {string} defaultScene
 */
function portraitValues(text, name, defaultScene) {
  const character = readCharacter(text);
  const entry = character && character.portraits ? character.portraits.entries.find(candidate => stringOf(candidate.key) === name) : null;
  if (!entry || entry.value.kind !== 'dict') { return null; }
  const of = (dict, key) => (variantText.dictEntry(dict, key) || {}).value;
  const portrait = entry.value;
  const own = { scale: numberOf(of(portrait, 'scale'), text, 1), offset: vectorOf(of(portrait, 'offset'), text, [0, 0]), mirror: boolOf(of(portrait, 'mirror'), false) };
  const whole = { scale: numberOf(of(character.root, 'scale'), text, 1), offset: vectorOf(of(character.root, 'offset'), text, [0, 0]), mirror: boolOf(of(character.root, 'mirror'), false) };
  // export_overrides: each a string Godot reads with str_to_var(); a String variable keeps the raw text when it can't.
  const overrides = {};
  const overridesNode = of(portrait, 'export_overrides');
  for (const override of overridesNode && overridesNode.kind === 'dict' ? overridesNode.entries : []) {
    const key = stringOf(override.key);
    const raw = stringOf(override.value);
    if (key === null || raw === null) { continue; }
    let value = raw;
    try {
      const node = variantText.parseVariant(raw, 0);
      if (raw.slice(node.end).trim() === '') {
        value = node.kind === 'string' ? node.value : node.kind === 'other' && node.word ? node.word : raw.slice(node.start, node.end);
      }
    } catch { /* kept as text */ }
    overrides[key] = value;
  }
  return {
    name,
    scene: stringOf(of(portrait, 'scene')) || defaultScene,
    ownScene: !!stringOf(of(portrait, 'scene')),
    overrides,
    image: overrides.image || '',
    fallbackImage: stringOf(of(portrait, 'image')) || '', // "image" outside the overrides: Dialogic's alpha-era leftover, used when the override's file doesn't exist (apply_texture)
    scale: boolOf(of(portrait, 'ignore_char_scale'), false) ? own.scale : own.scale * whole.scale,
    offset: [own.offset[0] + whole.offset[0], own.offset[1] + whole.offset[1]],
    mirror: own.mirror !== whole.mirror,
  };
}

/** A section's "key = value" properties, up to the next section: name -> parsed value. */
function readProperties(text, bodyStart, bodyEnd) {
  const properties = new Map();
  const pattern = /^([A-Za-z_][A-Za-z0-9_/]*)[ \t]*=[ \t]*/gm;
  pattern.lastIndex = bodyStart;
  let match;
  while ((match = pattern.exec(text)) !== null && match.index < bodyEnd) {
    let value;
    try { value = variantText.parseVariant(text, match.index + match[0].length); } catch { break; }
    properties.set(match[1], value);
    pattern.lastIndex = value.end;
  }
  return properties;
}

/** The sections of a .tscn ([ext_resource], [sub_resource], [node]...) with where their bodies are. */
function sectionsOf(text) {
  const headers = [...text.matchAll(/^\[([a-z_]+)\b([^\n]*)\]\s*$/gm)];
  return headers.map((header, index) => ({
    kind: header[1],
    attributes: header[2],
    bodyStart: header.index + header[0].length,
    bodyEnd: index + 1 < headers.length ? headers[index + 1].index : text.length,
  }));
}

/**
 * The nodes of a .tscn, for portrait-layout.js and for a custom viewer, and
 * its root's script. Each node has what the layout needs (position, scale,
 * texture, the part of it drawn...) and, for a viewer, its `script` and all
 * its `props` as plain values: NodePath("a") -> {nodePath: "a"},
 * ExtResource -> {resource: path}, a SubResource -> its own properties (with
 * its `script`), Vector2 -> [x, y], typed arrays -> arrays.
 *
 * @param {string} text
 * @returns {{nodes: object[], script: string | null, rootProps: object}}
 */
function parseSceneNodes(text) {
  const sections = sectionsOf(text);
  const resources = new Map(); // ext_resource id -> path
  const subResources = new Map(); // sub_resource id -> {type, properties}
  for (const section of sections) {
    const id = (/\bid="?([^"\s\]]+)"?/.exec(section.attributes) || [])[1];
    if (section.kind === 'ext_resource') {
      const path = /\bpath="([^"]*)"/.exec(section.attributes);
      if (id && path) { resources.set(id, path[1]); }
    } else if (section.kind === 'sub_resource' && id) {
      subResources.set(id, { type: (/\btype="([^"]+)"/.exec(section.attributes) || [])[1] || '', properties: readProperties(text, section.bodyStart, section.bodyEnd) });
    }
  }
  const idOf = node => (node.args[0] ? (node.args[0].kind === 'string' ? node.args[0].value : text.slice(node.args[0].start, node.args[0].end)) : '');
  const resourceOf = node => (node && node.kind === 'call' && node.name === 'ExtResource' ? resources.get(idOf(node)) || null : null);

  // A parsed value as plain JSON (for a viewer).
  const plain = (node, depth = 0) => {
    if (!node || depth > 12) { return null; }
    switch (node.kind) {
      case 'string': return node.value;
      case 'dict': { const out = {}; for (const entry of node.entries) { out[entry.key.kind === 'string' ? entry.key.value : text.slice(entry.key.start, entry.key.end)] = plain(entry.value, depth + 1); } return out; }
      case 'array': return node.items.map(item => plain(item, depth + 1));
      case 'other':
        if (node.word === 'true' || node.word === 'false') { return node.word === 'true'; }
        if (node.word === 'null' || node.word === 'nil') { return null; }
        if (node.word) { return node.word; }
        return numberOf(node, text, text.slice(node.start, node.end));
      case 'call': {
        if (node.name === 'NodePath') { return { nodePath: node.args[0] && node.args[0].kind === 'string' ? node.args[0].value : '' }; }
        if (node.name === 'ExtResource') { return { resource: resources.get(idOf(node)) || null }; }
        if (node.name === 'SubResource') {
          const sub = subResources.get(idOf(node));
          if (!sub) { return null; }
          const out = { type: sub.type };
          for (const [key, value] of sub.properties) { out[key] = key === 'script' ? resourceOf(value) : plain(value, depth + 1); }
          return out;
        }
        if (/^(Array|Dictionary)$/.test(node.name) && node.args.length === 1) { return plain(node.args[0], depth + 1); } // Array[Node2D]([...])
        const args = node.args.map(arg => plain(arg, depth + 1));
        if (/^(Vector[234]i?|Rect2i?|Color)$/.test(node.name) && args.every(arg => typeof arg === 'number')) { return args; }
        return { call: node.name, args };
      }
      default: return null;
    }
  };

  const nodes = [];
  let script = null;
  let rootProps = {};
  for (const section of sections) {
    if (section.kind !== 'node') { continue; }
    const attributes = section.attributes;
    const name = (/\bname="((?:[^"\\]|\\.)*)"/.exec(attributes) || [])[1];
    if (name === undefined) { continue; }
    const parentMatch = /\bparent="([^"]*)"/.exec(attributes);
    const parent = parentMatch ? (parentMatch[1] === '.' ? '' : parentMatch[1]) : null;
    const instance = /\binstance=ExtResource\(\s*"?([^")\s]+)"?\s*\)/.exec(attributes);
    const node = {
      path: parent === null ? '' : parent === '' ? name : `${parent}/${name}`,
      parent,
      name,
      type: (/\btype="([^"]+)"/.exec(attributes) || [])[1] || (instance ? 'Instance' : 'Node'),
      position: [0, 0], scale: [1, 1], offset: [0, 0], centered: true, flipH: false, flipV: false, visible: true,
      texture: null, textureNote: null, region: null, frames: null, size: null, rotation: 0, zIndex: 0, zRelative: true,
      instance: instance ? resources.get(instance[1]) || instance[1] : null,
      script: null,
      props: {},
    };
    const properties = readProperties(text, section.bodyStart, section.bodyEnd);
    const control = {};
    let regionEnabled = false;
    let regionRect = null;
    const frames = { h: 1, v: 1, frame: 0 };
    for (const [key, value] of properties) {
      node.props[key] = key === 'script' ? resourceOf(value) : plain(value);
      switch (key) {
        case 'position': node.position = vectorOf(value, text, node.position); break;
        case 'scale': node.scale = vectorOf(value, text, node.scale); break;
        case 'offset': node.offset = vectorOf(value, text, node.offset); break;
        case 'size': node.size = vectorOf(value, text, node.size); break;
        case 'offset_left': case 'offset_top': case 'offset_right': case 'offset_bottom': control[key] = numberOf(value, text, 0); break;
        case 'centered': node.centered = boolOf(value, true); break;
        case 'flip_h': node.flipH = boolOf(value, false); break;
        case 'flip_v': node.flipV = boolOf(value, false); break;
        case 'visible': node.visible = boolOf(value, true); break;
        case 'rotation': node.rotation = numberOf(value, text, 0); break;
        case 'z_index': node.zIndex = numberOf(value, text, 0); break;
        case 'z_as_relative': node.zRelative = boolOf(value, true); break;
        case 'region_enabled': regionEnabled = boolOf(value, false); break;
        case 'region_rect': regionRect = plain(value); break;
        case 'hframes': frames.h = Math.max(1, numberOf(value, text, 1)); break;
        case 'vframes': frames.v = Math.max(1, numberOf(value, text, 1)); break;
        case 'frame': frames.frame = numberOf(value, text, 0); break;
        case 'texture':
          if (value.kind === 'call' && value.name === 'SubResource') {
            // An AtlasTexture: a part of another picture.
            const sub = subResources.get(idOf(value));
            const atlas = sub && sub.type === 'AtlasTexture' ? resourceOf(sub.properties.get('atlas')) : null;
            const region = sub && sub.properties.get('region') ? plain(sub.properties.get('region')) : null;
            if (atlas && Array.isArray(region) && region.length === 4) { node.texture = atlas; node.region = region; } else { node.textureNote = `its texture is a ${sub ? sub.type || 'resource' : 'resource'} inside the scene, not drawn here`; }
          } else {
            node.texture = resourceOf(value);
          }
          break;
        case 'script': if (parent === null) { script = resourceOf(value); } node.script = resourceOf(value); break;
        default: break;
      }
    }
    if (regionEnabled && Array.isArray(regionRect) && regionRect.length === 4 && !node.region) { node.region = regionRect; }
    if (frames.h > 1 || frames.v > 1) { node.frames = frames; }
    // A Control (TextureRect) is saved with its offsets (anchors at the top left).
    if ('offset_left' in control || 'offset_top' in control) {
      node.position = [control.offset_left || 0, control.offset_top || 0];
      if ('offset_right' in control && 'offset_bottom' in control) { node.size = [control.offset_right - (control.offset_left || 0), control.offset_bottom - (control.offset_top || 0)]; }
    }
    if (parent === null) { rootProps = node.props; }
    nodes.push(node);
  }
  return { nodes, script, rootProps };
}

/**
 * The Dialogic variables (project.godot dialogic/variables) as path -> default
 * value, the way Godot's str() writes them ("grandma", "true", "1").
 *
 * @param {Map<string, {value: string|null, children: Map|null}>} tree
 * @returns {Object<string, string>}
 */
function flattenVariables(tree, prefix = '', out = {}) {
  for (const [key, entry] of tree || []) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (entry.children) { flattenVariables(entry.children, path, out); continue; }
    const raw = String(entry.value === null || entry.value === undefined ? '' : entry.value).trim();
    let value = raw;
    try {
      const node = variantText.parseVariant(raw, 0);
      if (node.kind === 'string') { value = node.value; }
    } catch { /* kept as written */ }
    out[path] = value;
  }
  return out;
}

/** The script a GDScript extends by path (`extends "res://..."`, also after `class_name X`), else null. */
const extendsPath = scriptText => (/^\s*(?:class_name\s+\w+\s+)?extends\s+"([^"]+)"/m.exec(scriptText || '') || [])[1] || null;

/**
 * How a scene is drawn: Dialogic's default portrait, a layered portrait (its
 * script is layered_portrait.gd or extends it, as the preset's copy does), or
 * any other scene (approximate).
 *
 * @param {string | null} script - the scene root's script
 * @param {(path: string) => (string | null)} readScript - a script's text, null when unreadable
 * @returns {'default' | 'layered' | 'custom'}
 */
function sceneKind(script, readScript) {
  let path = script;
  for (let depth = 0; path && depth < 8; depth++) {
    if (path === LAYERED_SCRIPT) { return 'layered'; }
    if (path === DEFAULT_SCRIPT) { return 'default'; }
    path = extendsPath(readScript(path));
  }
  return 'custom';
}

module.exports = { portraitsOf, portraitValues, parseSceneNodes, flattenVariables, sceneKind, extendsPath, LAYERED_SCRIPT, DEFAULT_SCRIPT };
