// -----------------------------------------------------------------------------
// Emotion Manager 2 (EM2) viewer for DTL Reader's portrait preview (2.8.0).
//
// Put this file in the project (e.g. res://editor/em2_portrait_viewer.js) and
// set DTL Reader's setting "Portrait Preview: Viewer" to its path
// ("res://editor/em2_portrait_viewer.js"). A portrait whose scene has an
// EmotionManager is then drawn the way EM2 draws it, with a list to pick the
// emotion and one list per AccessoryGroup (what is worn); any other portrait
// keeps Dialogic's own logic.
//
// It does what laripo's EmotionManager.apply() does (dialogic/character/emotion_manager.gd):
//   1. every AccessoryGroup shows the layers of what is worn;
//   2. every category is reset (all its children hidden): the parent of any
//      layer an emotion or default_layers lists, plus emot_category;
//   3. the emotion's layers are shown; a category it lists nothing in shows its
//      default_layers instead (listing the category node itself = nothing from it);
//      the other emotions are hidden;
//   4. every AccessoryGroup hides the layers of what is NOT worn.
// What is worn: the group's list in the preview, starting at its preview_value
// (the value the Godot editor previews), "(start value)" being the wear
// variable's default in Dialogic's variables (as a new game).
// Sprite reuse (Doubt -> Hat/Angry) works as in game: a layer is just a node.
// -----------------------------------------------------------------------------
/* global registerPortraitViewer */
(function () {
  'use strict';

  const EMOTION_SHOWN = '(as in the scene / extra data)'; // the visible emotion (Dialogic's "set Emotion/X")
  const START_LABEL = '(start value)';   // AccessoryGroup.START_LABEL
  const NOT_WORN_LABEL = '(not worn)';   // AccessoryGroup.NOT_WORN_LABEL
  const ANY_LABEL = '(worn)';            // AccessoryGroup.ANY_LABEL
  const UNUSED = '(unused)';             // AccessoryVariant.UNUSED
  const NOT_WORN = ['false', '0', '0.0', '', 'none']; // WearVariables.NOT_WORN
  const NOT_CANVAS = /^(Node|AnimationPlayer|AnimationTree|Timer|AudioStreamPlayer.*|HTTPRequest|ResourcePreloader)$/;

  const hasScript = (node, file) => typeof node.script === 'string' && node.script.split('/').pop() === file;
  const parentOf = path => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '');
  const isUnder = (path, root) => root === '' ? path !== '' : path.startsWith(root + '/');

  /** The EM2 parts of a portrait scene, or null when it has no EmotionManager. */
  function read(scene) {
    const manager = scene.nodes.find(node => hasScript(node, 'emotion_manager.gd'));
    if (!manager) { return null; }
    const known = new Set(scene.nodes.map(node => node.path));
    // NodePaths -> scene paths (only nodes that exist), relative to the node they're written on.
    const pathsOf = (list, from) => (Array.isArray(list) ? list : [])
      .map(item => (item && typeof item === 'object' && 'nodePath' in item ? scene.resolvePath(from, item.nodePath) : null))
      .filter(path => path !== null && known.has(path));
    const props = manager.props || {};
    const rootRef = props.LayeredPortrait && typeof props.LayeredPortrait === 'object' && 'nodePath' in props.LayeredPortrait ? scene.resolvePath(manager.path, props.LayeredPortrait.nodePath) : null;
    const root = rootRef !== null ? rootRef : parentOf(manager.path);
    const emotions = scene.nodes.filter(node => node.parent === manager.path && hasScript(node, 'SpriteEmotion.gd'))
      .map(node => ({ path: node.path, name: node.name, layers: pathsOf((node.props || {}).emotion, node.path) }));
    const groupNodes = scene.nodes.filter(node => hasScript(node, 'accessory_group.gd') && (isUnder(node.path, root) || pathsOf(props.accessory, manager.path).includes(node.path)));
    const groups = groupNodes.map(node => {
      const p = node.props || {};
      return {
        path: node.path,
        name: node.name,
        variable: String(p.wear_variable || ''),
        variants: (Array.isArray(p.variants) ? p.variants : []).filter(Boolean).map(variant => ({ value: variant.value === undefined || variant.value === null ? '' : String(variant.value), nodes: pathsOf(variant.nodes, node.path) })),
        notWorn: pathsOf(p.not_worn, node.path),
        preview: String(p.preview_value || ''),
        oldFormat: !!p.vdolp && !Array.isArray(p.variants),
      };
    });
    const gbodyRef = props.Gbody && typeof props.Gbody === 'object' && 'nodePath' in props.Gbody ? scene.resolvePath(manager.path, props.Gbody.nodePath) : null;
    return {
      manager,
      root,
      emotions,
      groups,
      defaults: pathsOf(props.default_layers, manager.path),
      extraCategories: pathsOf(props.emot_category, manager.path),
      disabled: props.disabled === true,
      gbody: gbodyRef !== null ? gbodyRef : (known.has(root === '' ? 'GBody' : `${root}/GBody`) ? (root === '' ? 'GBody' : `${root}/GBody`) : null),
    };
  }

  /** A group's list: (start value) / (not worn) / each variant's value, the first time each. */
  function labelsOf(group) {
    const labels = [START_LABEL, NOT_WORN_LABEL];
    for (const variant of group.variants) {
      if (variant.value === UNUSED) { continue; }
      const label = variant.value === '' ? ANY_LABEL : variant.value;
      if (!labels.includes(label)) { labels.push(label); }
    }
    return labels;
  }

  /** EmotionManager.all_categories(). */
  function categoriesOf(info) {
    const layers = [];
    for (const emotion of info.emotions) { layers.push(...emotion.layers); }
    layers.push(...info.defaults);
    const parents = new Set(layers.map(parentOf));
    const out = [];
    const add = path => { if (path !== info.root && path !== info.manager.path && !out.includes(path)) { out.push(path); } };
    info.extraCategories.forEach(add);
    for (const layer of layers) {
      if (!parents.has(layer) && !info.extraCategories.includes(layer)) { add(parentOf(layer)); }
    }
    return out;
  }

  registerPortraitViewer({
    name: 'Emotion Manager 2',

    controls(scene) {
      const info = read(scene);
      if (!info) { return null; } // not an EM2 portrait: Dialogic's own logic
      const controls = [{
        id: 'emotion',
        label: 'Emotion',
        options: [EMOTION_SHOWN, ...info.emotions.map(emotion => emotion.name)],
        value: EMOTION_SHOWN,
      }];
      for (const group of info.groups) {
        const start = group.variable in scene.variables ? scene.variables[group.variable] : null;
        const labels = labelsOf(group);
        // A preview_value that is no variant's value: Godot previews that value as is (the variant for any
        // value if there is one, else not worn); kept as a choice.
        const preview = group.preview === '' ? START_LABEL : group.preview;
        if (!labels.includes(preview)) { labels.push(preview); }
        controls.push({
          id: `wear:${group.path}`,
          label: `${group.name}  (${group.variable || 'no item'})`,
          options: labels.map(label => ({
            value: label,
            label: label === START_LABEL ? `${START_LABEL}: ${start === null ? 'not declared' : JSON.stringify(start)}` : labelsOf(group).includes(label) ? label : `${label} (preview value)`,
          })),
          value: preview,
        });
      }
      return controls;
    },

    apply(nodes, values, scene) {
      const info = read(scene);
      if (!info) { return null; }
      const notes = [];
      if (info.disabled) { return { notes: ['This EmotionManager is disabled: the layers stay as they are.'] }; }
      const visible = {};
      for (const node of nodes) { visible[node.path] = node.visible; }
      const isCanvas = path => { const node = nodes.find(candidate => candidate.path === path); return !!node && !NOT_CANVAS.test(node.type || 'Node'); };
      const show = path => { visible[path] = true; };
      const hide = path => { visible[path] = false; };
      // activate_password() at _ready, without the password: every child of the root shown, then GBody hidden
      // (only when the portrait has a GBody: otherwise it stops before).
      if (info.gbody) {
        for (const node of nodes) { if (node.parent === info.root && node.path !== info.root && isCanvas(node.path)) { show(node.path); } }
        hide(info.gbody);
      }
      // apply() does nothing when the manager isn't visible in the tree (itself or a parent hidden).
      for (let path = info.manager.path; ; path = parentOf(path)) {
        if (visible[path] === false) { return { visibility: visible, notes: ['The EmotionManager (or a parent of it) is hidden: EM2 leaves the layers as they are.'] }; }
        if (path === '') { break; }
      }

      // What each group shows (AccessoryGroup.selected / show_selected / hide_unselected).
      const selected = group => {
        const label = values[`wear:${group.path}`] || START_LABEL;
        let current;
        if (label === START_LABEL || label === '') {
          current = group.variable in scene.variables ? scene.variables[group.variable] : null;
        } else if (label === NOT_WORN_LABEL) {
          current = null;
        } else if (label === ANY_LABEL) {
          current = 'true';
        } else {
          current = label;
        }
        if (current === null || current === undefined || NOT_WORN.includes(String(current).toLowerCase())) { return -1; }
        return group.variants.findIndex(variant => variant.value !== UNUSED && (variant.value === '' || variant.value === String(current)));
      };
      const layersOf = (group, index) => (index === -1 ? group.notWorn : group.variants[index] ? group.variants[index].nodes : []);
      const showSelected = group => layersOf(group, selected(group)).forEach(show);
      const hideUnselected = group => {
        const keep = selected(group);
        for (let index = -1; index < group.variants.length; index++) { if (index !== keep) { layersOf(group, index).forEach(hide); } }
      };
      for (const group of info.groups) {
        if (group.oldFormat) { notes.push(`AccessoryGroup "${group.name}" is still in the old format: open the portrait in Godot and save it.`); }
        if (!group.variable) { notes.push(`AccessoryGroup "${group.name}" has no item.`); } else if (!(group.variable in scene.variables)) { notes.push(`"${group.variable}" (AccessoryGroup "${group.name}") is not a declared Dialogic variable: its start value is "not worn".`); }
      }

      // The emotion: picked in the list, else the visible one (the scene's, or what "set Emotion/X" made visible).
      const picked = values.emotion && values.emotion !== EMOTION_SHOWN ? info.emotions.find(emotion => emotion.name === values.emotion) : null;
      const emotion = picked || info.emotions.find(candidate => visible[candidate.path]);
      if (!emotion) {
        info.groups.forEach(hideUnselected);
        notes.push('No emotion shown: pick one in the Emotion list (or "set Emotion/<name>" in the extra data).');
        return { visibility: visible, notes };
      }
      info.groups.forEach(showSelected);
      const categories = categoriesOf(info);
      for (const category of categories) {
        for (const node of nodes) { if (node.parent === category && isCanvas(node.path)) { hide(node.path); } }
      }
      const covered = new Set();
      for (const layer of emotion.layers) {
        show(layer);
        covered.add(categories.includes(layer) ? layer : parentOf(layer));
      }
      for (const layer of info.defaults) { if (!covered.has(parentOf(layer))) { show(layer); } }
      for (const node of nodes) { if (node.parent === info.manager.path && node.path !== emotion.path && isCanvas(node.path)) { hide(node.path); } }
      show(emotion.path);
      info.groups.forEach(hideUnselected);
      return { visibility: visible, notes };
    },
  });
}());
