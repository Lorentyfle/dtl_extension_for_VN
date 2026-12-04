// -----------------------------------------------------------------------------
// 2.8.0: where a portrait's pictures go, the way Godot and Dialogic place them.
// Used by the portrait preview's webview (it measures the pictures) and by the
// tests (they give the sizes). Plain JavaScript, no VS Code: loaded both with
// require() and as a <script> (window.portraitLayout).
//
// Dialogic's sources it follows:
// - Modules/Character/dialogic_portrait.gd apply_texture() (the default portrait)
// - Modules/LayeredPortrait/layered_portrait.gd (_apply_layer_adjustments,
//   _find_largest_coverage_rect, _set_mirror, _set_extra_data)
// - Editor/CharacterEditor/character_editor.gd update_preview() (fit / real size)
//
// A model (made by preview-model.js) is:
//   { kind: 'default' | 'layered' | 'custom', image, fallbackImage, fixOffset,
//     nodes: [{ path, parent, name, type, position, scale, centered, offset,
//               flipH, flipV, visible, texture, region, frames, size, rotation,
//               zIndex, zRelative, instance, script, props }] }
// path is '' for the scene root, else as Godot writes node paths ('Group1/Layer2');
// nodes are in the scene's order (Godot draws them in that order).
// -----------------------------------------------------------------------------
(function (root, factory) {
  if (typeof module === 'object' && module.exports) { module.exports = factory(); } else { root.portraitLayout = factory(); }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  /** Types that are not a Node2D (`is Node2D` false): plain nodes and Controls. */
  const NOT_NODE2D = /^(Node|Instance|Control|Label|RichTextLabel|Button|Panel|ColorRect|TextureRect|NinePatchRect|ReferenceRect|Range|ProgressBar|TextureProgressBar|LineEdit|TextEdit|.*Container|AnimationPlayer|AnimationTree|Timer|AudioStreamPlayer|CanvasLayer|Viewport|SubViewport|HTTPRequest)$/;
  const COMMAND = /(hide|show|set) (\S+)/;    // layered_portrait.gd _REGEX (searched, not anchored)

  /** Rect2.merge(): the smallest rectangle holding both (a 0-size rectangle at 0,0 counts: Godot starts from one). */
  const merge = (a, b) => {
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
  };

  /**
   * The commands of extra data ("set Head/Smile, hide Hat"), as layered_portrait.gd reads them.
   *
   * @param {string} data
   * @returns {{commands: {type: string, path: string, text: string}[], invalid: string[]}}
   */
  function parseLayerCommands(data) {
    const commands = [];
    const invalid = [];
    for (const part of String(data || '').split(',')) {
      if (part === '') { continue; }
      const text = part.trim();
      const match = COMMAND.exec(text);
      if (!match) { invalid.push(text); continue; }
      commands.push({ type: match[1], path: match[2].replace(/\\/g, '').trim(), text });
    }
    return { commands, invalid };
  }

  /**
   * The node a NodePath leads to from another node, as a scene path ('' the root).
   *
   * @param {string} from - the scene path of the node the path is written on
   * @param {string} relative - "../Hat/Angry", "Child", "." ...
   * @returns {string | null} null when it leaves the scene
   */
  function resolvePath(from, relative) {
    const parts = from === '' ? [] : from.split('/');
    for (const part of String(relative || '').split('/')) {
      if (part === '' || part === '.') { continue; }
      if (part === '..') { if (parts.length === 0) { return null; } parts.pop(); } else { parts.push(part); }
    }
    return parts.join('/');
  }

  /**
   * Where each picture of a portrait goes, in the portrait scene's own space
   * (before the character's scale and offset).
   *
   * @param {object} model - see the top of this file
   * @param {(texture: string) => ([number, number] | null)} sizeOf - a picture's size, null when it can't be shown
   * @param {{mirror?: boolean, extraData?: string, visibility?: Object<string, boolean>,
   *   viewer?: (nodes: object[]) => ({visibility?: Object<string, boolean>, notes?: string[]} | null)}} [options]
   *   visibility: nodes shown or hidden by hand in the preview (path -> visible), before the extra data;
   *   viewer: a custom viewer's logic, run last (after the extra data, as a portrait's own script runs in game)
   * @returns {{draws: object[], rect: {x: number, y: number, w: number, h: number}, visible: Object<string, boolean>, notes: string[]}}
   */
  function layoutPortrait(model, sizeOf, options = {}) {
    const notes = [];
    const nodes = model.nodes.map(node => ({
      ...node,
      position: [...(node.position || [0, 0])],
      scale: [...(node.scale || [1, 1])],
      offset: [...(node.offset || [0, 0])],
      visible: node.visible !== false,
      centered: node.type === 'Sprite2D' ? node.centered !== false : false,
    }));
    const byPath = new Map(nodes.map(node => [node.path, node]));
    const childrenOf = path => nodes.filter(node => node.parent === path);
    // The part of its texture a Sprite2D shows (region, atlas, or one frame of a sheet), and the whole texture's size.
    const frameOf = node => {
      const full = node.texture ? sizeOf(node.texture) : null;
      if (!full) { return null; }
      if (node.region) { return { w: node.region[2], h: node.region[3], source: { x: node.region[0], y: node.region[1], w: node.region[2], h: node.region[3] }, full }; }
      if (node.frames && node.type === 'Sprite2D') {
        const w = full[0] / node.frames.h;
        const h = full[1] / node.frames.v;
        const frame = Math.max(0, Math.floor(node.frames.frame || 0));
        return { w, h, source: { x: (frame % node.frames.h) * w, y: Math.floor(frame / node.frames.h) * h, w, h }, full };
      }
      return { w: full[0], h: full[1], source: null, full };
    };
    const sizeOfNode = node => { const frame = frameOf(node); return frame ? [frame.w, frame.h] : null; };
    for (const node of nodes) {
      const label = node.path || node.name;
      if (node.instance) { notes.push(`"${label}" is another scene (${node.instance}): it isn't drawn.`); }
      if (node.rotation) { notes.push(`"${label}" is rotated: drawn without its rotation.`); }
      if (node.textureNote) { notes.push(`"${label}": ${node.textureNote}.`); }
      if (node.texture && !sizeOf(node.texture) && !(model.kind === 'default' && node.path === 'Portrait')) { notes.push(`"${label}": ${node.texture} can't be shown here (missing, or not an image file).`); }
    }

    // Each node's place in the scene, from its parents (position and scale; rotation is left out).
    // The root's own position and scale don't count: Dialogic sets them.
    const globals = () => {
      const result = new Map();
      for (const node of nodes) { // parents come before their children in a .tscn
        if (node.path === '') { result.set('', { x: 0, y: 0, sx: 1, sy: 1 }); continue; }
        const parent = result.get(node.parent) || { x: 0, y: 0, sx: 1, sy: 1 }; // a parent not in the file: from the root
        result.set(node.path, {
          x: parent.x + parent.sx * node.position[0],
          y: parent.y + parent.sy * node.position[1],
          sx: parent.sx * node.scale[0],
          sy: parent.sy * node.scale[1],
        });
      }
      return result;
    };
    // A Sprite2D's get_rect(): centered around its position, or from it; moved by its offset.
    const localRect = (node, size) => ({
      x: (node.centered ? -size[0] / 2 : 0) + node.offset[0],
      y: (node.centered ? -size[1] / 2 : 0) + node.offset[1],
      w: size[0],
      h: size[1],
    });

    let rect = { x: 0, y: 0, w: 0, h: 0 };
    const mirror = !!options.mirror;

    if (model.kind === 'default') {
      // apply_texture($Portrait, image): not centered, scale 1, its bottom middle at the scene's origin.
      const portrait = byPath.get('Portrait');
      if (portrait) {
        // The override's file, else the portrait's own "image" (Dialogic's alpha-era leftover).
        portrait.texture = model.image && sizeOf(model.image) ? model.image : model.fallbackImage && sizeOf(model.fallbackImage) ? model.fallbackImage : model.image || null;
        const size = sizeOfNode(portrait);
        if (size) {
          portrait.centered = false;
          portrait.scale = [1, 1];
          portrait.offset = [0, 0];
          portrait.position = [-size[0] / 2, -size[1]];
          portrait.flipH = mirror; // dialogic_portrait.gd _set_mirror(): flip_h
          rect = { x: portrait.position[0], y: portrait.position[1], w: size[0], h: size[1] };
        } else if (model.image) {
          notes.push(`${model.image} can't be shown here (missing, or not an image file).`);
        } else {
          notes.push('This portrait has no image.');
        }
      }
    } else if (model.kind === 'layered') {
      // _find_largest_coverage_rect(), from the scene as saved.
      const before = globals();
      for (const node of nodes) {
        const size = node.type === 'Sprite2D' ? sizeOfNode(node) : null;
        if (!size) { continue; }
        const at = before.get(node.path);
        let x = at.x;
        let y = at.y;
        if (node.centered) { x -= size[0] / 2; y -= size[1] / 2; } // the unscaled size, as layered_portrait.gd does
        rect = merge(rect, { x, y, w: size[0] * node.scale[0], h: size[1] * node.scale[1] });
      }
      rect = { x: rect.w * -0.5, y: rect.h * -1, w: rect.w, h: rect.h };
      // _apply_layer_adjustments(): the first child's position undone, then all moved by the rectangle.
      const top = childrenOf('');
      let fix = [0, 0];
      if (model.fixOffset !== false && top.length > 0) {
        fix = [-top[0].position[0], -top[0].position[1]];
        if (top[0].type === 'Sprite2D' && top[0].centered) {
          const size = sizeOfNode(top[0]) || [0, 0];
          fix = [fix[0] + size[0] / 2, fix[1] + size[1] / 2];
        }
      }
      for (const node of top) {
        node.position = [rect.w * -0.5 + node.position[0] + fix[0], rect.h * -1 + node.position[1] + fix[1]];
        if (mirror) { node.position[0] *= -1; node.scale[0] = -node.scale[0]; } // _set_mirror()
      }
    } else if (mirror) {
      notes.push('Mirroring is not shown for this scene (what it does depends on its own script).');
    }

    // Shown or hidden: the scene, then by hand, then the extra data (layered portraits), then a custom viewer.
    for (const [path, shown] of Object.entries(options.visibility || {})) {
      if (byPath.has(path)) { byPath.get(path).visible = !!shown; }
    }
    if (options.extraData && String(options.extraData).trim() !== '') {
      if (model.kind !== 'layered') {
        notes.push('Only a layered portrait uses extra data this way (set / show / hide): this scene\'s own script decides what it does.');
      } else {
        const { commands, invalid } = parseLayerCommands(options.extraData);
        for (const text of invalid) { notes.push(`"${text}" is not a layer command (set, show or hide, then a node path): Dialogic ignores it.`); }
        for (const command of commands) {
          const target = command.path === '' ? null : byPath.get(command.path);
          if (!target || target.path === '') { notes.push(`No node "${command.path}" in this scene: Dialogic ignores "${command.text}".`); continue; }
          if (NOT_NODE2D.test(target.type || 'Node')) { notes.push(`"${command.path}" is a ${target.type || 'node'}, not a Sprite2D or Node2D: Dialogic ignores "${command.text}".`); continue; }
          if (command.type === 'show') { target.visible = true; }
          if (command.type === 'hide') { target.visible = false; }
          if (command.type === 'set') { // its Sprite2D siblings hidden, it shown
            for (const sibling of childrenOf(target.parent)) { if (sibling.type === 'Sprite2D') { sibling.visible = false; } }
            target.visible = true;
          }
        }
      }
    }
    if (typeof options.viewer === 'function') {
      let result = null;
      try {
        result = options.viewer(nodes.map(node => ({ path: node.path, parent: node.parent, name: node.name, type: node.type, script: node.script || null, props: node.props || {}, visible: node.visible, texture: node.texture })));
      } catch (error) {
        notes.push(`The custom viewer failed: ${error && error.message ? error.message : error}`);
      }
      if (result) {
        for (const [path, shown] of Object.entries(result.visibility || {})) {
          if (byPath.has(path)) { byPath.get(path).visible = !!shown; }
        }
        notes.push(...(result.notes || []).map(String));
      }
    }

    // What is drawn: visible nodes with a picture (Sprite2D, and TextureRect for other scenes), by z_index then scene order.
    const after = globals();
    const shown = new Map();
    const z = new Map();
    for (const node of nodes) {
      const parentShown = node.path === '' ? true : shown.get(node.parent) !== false;
      shown.set(node.path, node.visible && parentShown);
      const parentZ = node.path === '' ? 0 : z.get(node.parent) || 0;
      z.set(node.path, (node.zRelative === false ? 0 : parentZ) + (node.zIndex || 0));
    }
    const draws = [];
    nodes.forEach((node, order) => {
      if (!shown.get(node.path)) { return; }
      if (node.path === '' && model.kind !== 'custom') { return; } // a layered portrait's root (CanvasGroup) draws nothing itself
      const drawable = node.type === 'Sprite2D' || (model.kind === 'custom' && node.type === 'TextureRect');
      const frame = drawable ? frameOf(node) : null;
      if (!frame) { return; }
      const local = node.type === 'TextureRect'
        ? { x: 0, y: 0, w: node.size ? node.size[0] : frame.w, h: node.size ? node.size[1] : frame.h }
        : localRect(node, [frame.w, frame.h]);
      const at = after.get(node.path);
      let x = at.x + at.sx * local.x;
      let w = at.sx * local.w;
      let y = at.y + at.sy * local.y;
      let h = at.sy * local.h;
      let flipH = !!node.flipH;
      let flipV = !!node.flipV;
      if (w < 0) { x += w; w = -w; flipH = !flipH; }
      if (h < 0) { y += h; h = -h; flipV = !flipV; }
      draws.push({ path: node.path, texture: node.texture, x, y, w, h, flipH, flipV, source: frame.source, full: frame.full, z: z.get(node.path), order });
    });
    draws.sort((a, b) => a.z - b.z || a.order - b.order);
    if (model.kind === 'custom') {
      rect = draws.length > 0 ? draws.slice(1).reduce((all, draw) => merge(all, draw), { x: draws[0].x, y: draws[0].y, w: draws[0].w, h: draws[0].h }) : rect;
      notes.unshift('Approximate: this scene\'s own script may place or change its pictures in ways not shown here.');
    }
    const visible = {};
    for (const node of nodes) { if (node.path !== '') { visible[node.path] = node.visible; } }
    return { draws, rect, visible, notes };
  }

  /**
   * Where the portrait scene goes in the preview, as Dialogic's character editor
   * shows it: fit (the whole portrait in the area, the character's scale and
   * offset left out) or real size (the scene at the area's bottom middle, moved
   * by the offset, scaled by the scale).
   *
   * @param {{x: number, y: number, w: number, h: number}} rect - the portrait's covered rectangle
   * @param {{w: number, h: number}} area
   * @param {{fit: boolean, scale: number, offset: [number, number]}} view
   * @returns {{x: number, y: number, scale: number}} the scene origin on screen, and its scale
   */
  function placeInPreview(rect, area, view) {
    if (view.fit) {
      if (!(rect.w > 0 && rect.h > 0)) { return { x: area.w / 2, y: area.h, scale: 1 }; }
      const scale = Math.min(area.w / rect.w, area.h / rect.h);
      return { x: area.w / 2, y: -rect.y * scale, scale };
    }
    return { x: area.w / 2 + view.offset[0], y: area.h + view.offset[1], scale: view.scale };
  }

  return { layoutPortrait, placeInPreview, parseLayerCommands, resolvePath };
}));
