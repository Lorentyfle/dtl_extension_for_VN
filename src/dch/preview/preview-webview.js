// 2.8.0: the portrait preview's page. Measures the pictures, places them with
// portrait-layout.js, keeps what was shown or hidden by hand (per scene), and
// runs a custom viewer when the setting dtlReader.portraitPreview.viewer names one.
//
// A custom viewer is a .js file that calls, once:
//   registerPortraitViewer({
//     name: 'My viewer',
//     // Its lists for this portrait, or null when it doesn't apply (Dialogic's own logic is shown).
//     controls(scene) { return [{ id, label, options: [value | {value, label}], value }]; },
//     // What is shown, after Dialogic's set / show / hide: {visibility: {nodePath: bool}, notes: [text]}.
//     apply(nodes, values, scene) { ... },
//   });
// scene: {kind, path, portrait, nodes, variables (Dialogic variable -> default value as text), resolvePath(from, nodePath)}
// nodes: [{path, parent, name, type, script, props, visible, texture}] (props: the node's saved properties as plain values).
/* global acquireVsCodeApi, portraitLayout */
(function () {
  'use strict';
  const vscode = acquireVsCodeApi();
  const saved = vscode.getState() || {};
  const ui = {
    fit: saved.fit !== false,
    extra: saved.extra || '',
    visibility: saved.visibility || {},     // scene -> {node path: visible}
    viewerValues: saved.viewerValues || {}, // scene -> {control id: value}
  };
  const $ = id => document.getElementById(id);
  const sizes = new Map(); // picture uri -> [w, h] | null
  let message = null;
  let mirror = false;
  let viewer = null;
  let viewerError = null;

  const save = () => vscode.setState({ fit: ui.fit, extra: ui.extra, visibility: ui.visibility, viewerValues: ui.viewerValues });

  /** Called by a custom viewer file. */
  window.registerPortraitViewer = definition => {
    if (!definition || typeof definition.apply !== 'function') { viewerError = 'The custom viewer gave no apply() function.'; return; }
    viewer = definition;
    if (message) { render(); }
  };
  // The page's own two scripts; any other error comes from the viewer (a hidden file name too: "Script error.").
  const ownScripts = [...document.scripts].map(script => script.src.split('?')[0]).filter(Boolean);
  window.addEventListener('error', event => {
    const from = String(event.filename || '').split('?')[0];
    if (ownScripts.includes(from)) { return; }
    viewerError = `The custom viewer failed: ${event.message || 'an error while loading it'}`;
    if (message) { render(); }
  });

  /** Every picture measured (an image that fails to load counts as unshowable). */
  function measure(pictures) {
    const waiting = Object.values(pictures).filter(uri => uri && !sizes.has(uri));
    return Promise.all(waiting.map(uri => new Promise(resolve => {
      const image = new Image();
      image.onload = () => { sizes.set(uri, [image.naturalWidth, image.naturalHeight]); resolve(); };
      image.onerror = () => { sizes.set(uri, null); resolve(); };
      image.src = uri;
    })));
  }

  /** The custom viewer's lists for this portrait (null: it doesn't apply). */
  function viewerControls(scene, notes) {
    if (!viewer || typeof viewer.controls !== 'function') { return viewer ? [] : null; }
    try {
      const controls = viewer.controls(scene);
      return Array.isArray(controls) ? controls : null;
    } catch (error) {
      notes.push(`The custom viewer failed: ${error && error.message ? error.message : error}`);
      return null;
    }
  }

  function renderViewerControls(controls, values) {
    const box = $('viewerControls');
    box.textContent = '';
    for (const control of controls) {
      const row = document.createElement('label');
      row.className = 'control';
      row.append(document.createTextNode(String(control.label || control.id)));
      const select = document.createElement('select');
      for (const option of control.options || []) {
        const value = typeof option === 'object' && option !== null ? String(option.value) : String(option);
        const item = document.createElement('option');
        item.value = value;
        item.textContent = typeof option === 'object' && option !== null && option.label !== undefined ? String(option.label) : value;
        item.selected = value === values[control.id];
        select.appendChild(item);
      }
      select.addEventListener('change', () => {
        const scene = (ui.viewerValues[message.scene] = ui.viewerValues[message.scene] || {});
        scene[control.id] = select.value;
        save();
        render();
      });
      row.appendChild(select);
      box.appendChild(row);
    }
  }

  function render() {
    const stage = $('stage');
    const root = $('sceneRoot');
    root.textContent = '';
    $('notes').textContent = '';
    $('empty').textContent = '';
    const notes = [...(message && message.notes || [])];
    if (viewerError) { notes.push(viewerError); }
    // A viewer named by the setting that never registered (blocked, or no registerPortraitViewer call).
    if (message && message.viewer && !viewer && !viewerError && document.readyState === 'complete') { notes.push(`The custom viewer ${message.viewer} didn't call registerPortraitViewer(): Dialogic's own logic is shown.`); }
    const select = $('portrait');
    select.textContent = '';
    for (const name of (message && message.portraits) || []) {
      const option = document.createElement('option');
      option.value = name;
      option.textContent = name + (name === message.defaultPortrait ? '  (default)' : '');
      option.selected = name === message.portrait;
      select.appendChild(option);
    }
    select.disabled = !message || !message.portraits;
    $('scene').textContent = message && message.scene ? `${message.scene}${message.kind ? `  -  ${{ default: 'default portrait', layered: 'layered portrait', custom: 'custom scene' }[message.kind]}` : ''}` : '';
    $('fit').checked = ui.fit;
    $('mirror').checked = mirror;

    let drawn = null;
    let controls = null;
    if (message && message.model) {
      const pictureOf = resPath => (resPath ? message.pictures[resPath] || null : null);
      const visibility = ui.visibility[message.scene] || {};
      // The viewer works on copies: it can't change what the preview draws next time.
      const copy = value => JSON.parse(JSON.stringify(value));
      const scene = {
        kind: message.kind, path: message.scene, portrait: message.portrait,
        nodes: copy(message.model.nodes), variables: copy(message.variables || {}), resolvePath: portraitLayout.resolvePath,
      };
      controls = viewerControls(scene, notes);
      const values = {};
      for (const control of controls || []) {
        const kept = (ui.viewerValues[message.scene] || {})[control.id];
        const options = (control.options || []).map(option => String(typeof option === 'object' && option !== null ? option.value : option));
        values[control.id] = kept !== undefined && options.includes(kept) ? kept : String(control.value !== undefined ? control.value : options[0] || '');
      }
      drawn = portraitLayout.layoutPortrait(message.model, resPath => {
        const uri = pictureOf(resPath);
        return uri ? sizes.get(uri) || null : null;
      }, {
        mirror,
        extraData: ui.extra,
        visibility,
        viewer: controls ? nodes => viewer.apply(copy(nodes), { ...values }, scene) : undefined,
      });
      notes.push(...drawn.notes);
      $('viewerBox').hidden = !controls;
      $('viewerName').textContent = viewer && controls ? String(viewer.name || message.viewer || 'Custom viewer') : '';
      if (controls) { renderViewerControls(controls, values); }
      const area = { w: stage.clientWidth, h: stage.clientHeight };
      const place = portraitLayout.placeInPreview(drawn.rect, area, { fit: ui.fit, scale: message.scale, offset: message.offset });
      root.style.transform = `translate(${place.x}px, ${place.y}px) scale(${place.scale})`;
      for (const draw of drawn.draws) {
        const image = document.createElement('img');
        image.src = pictureOf(draw.texture);
        image.title = draw.path || '(root)';
        const flip = draw.flipH || draw.flipV ? `scale(${draw.flipH ? -1 : 1}, ${draw.flipV ? -1 : 1})` : '';
        if (draw.source) {
          // A part of the picture (region, atlas, a frame of a sheet): the picture moved inside a clipping box.
          const box = document.createElement('div');
          box.className = 'clip';
          box.title = image.title;
          Object.assign(box.style, { left: `${draw.x}px`, top: `${draw.y}px`, width: `${draw.w}px`, height: `${draw.h}px`, transform: flip });
          const sx = draw.w / draw.source.w;
          const sy = draw.h / draw.source.h;
          Object.assign(image.style, { left: `${-draw.source.x * sx}px`, top: `${-draw.source.y * sy}px`, width: `${draw.full[0] * sx}px`, height: `${draw.full[1] * sy}px` });
          box.appendChild(image);
          root.appendChild(box);
          continue;
        }
        Object.assign(image.style, { left: `${draw.x}px`, top: `${draw.y}px`, width: `${draw.w}px`, height: `${draw.h}px`, transform: flip });
        root.appendChild(image);
      }
      // The covered rectangle Dialogic sizes the portrait by, and the origin (the portrait position's point).
      const rect = document.createElement('div');
      rect.className = 'rect';
      Object.assign(rect.style, { left: `${drawn.rect.x}px`, top: `${drawn.rect.y}px`, width: `${drawn.rect.w}px`, height: `${drawn.rect.h}px`, borderWidth: `${1 / place.scale}px` });
      root.appendChild(rect);
      const origin = document.createElement('div');
      origin.className = 'origin';
      origin.style.transform = `scale(${1 / place.scale})`;
      origin.title = 'The scene\'s origin: where Dialogic puts the portrait position';
      root.appendChild(origin);
      if (drawn.draws.length === 0) { $('empty').textContent = 'Nothing to draw.'; }
      renderTree(drawn.visible);
    } else {
      $('empty').textContent = message ? (message.notes && message.notes[0]) || '' : 'Loading...';
      notes.shift();
    }
    $('side').hidden = !(message && message.model && (message.kind !== 'default' || controls));
    for (const note of notes) {
      const item = document.createElement('li');
      item.textContent = note;
      $('notes').appendChild(item);
    }
    vscode.postMessage({ type: 'drawn', portrait: message && message.portrait, viewer: !!controls, controls: controls ? controls.map(control => control.id) : [], draws: drawn ? drawn.draws : [], rect: drawn ? drawn.rect : null, visible: drawn ? drawn.visible : {}, notes });
  }

  /** The scene's nodes, indented, each with a box to show or hide it here. */
  function renderTree(visible) {
    const tree = $('tree');
    tree.textContent = '';
    for (const node of message.model.nodes) {
      if (node.path === '') { continue; }
      const row = document.createElement('label');
      row.className = 'node';
      row.style.paddingLeft = `${(node.path.split('/').length - 1) * 14 + 4}px`;
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = visible[node.path] !== false;
      box.addEventListener('change', () => {
        const scene = (ui.visibility[message.scene] = ui.visibility[message.scene] || {});
        scene[node.path] = box.checked;
        save();
        render();
      });
      row.append(box, document.createTextNode(` ${node.name}`));
      const type = document.createElement('span');
      type.className = 'type';
      type.textContent = node.type + (node.texture ? `  ${node.texture.split('/').pop()}` : '');
      row.appendChild(type);
      row.title = node.path;
      tree.appendChild(row);
    }
  }

  window.addEventListener('message', async event => {
    if (!event.data || event.data.type !== 'show') { return; }
    const before = message;
    message = event.data;
    // The mirror box follows the portrait's mirror: another portrait, or its "mirror" edited.
    if (!before || message.portrait !== before.portrait || message.scene !== before.scene || message.mirror !== before.mirror) { mirror = !!message.mirror; }
    await measure(message.pictures || {});
    render();
  });
  $('portrait').addEventListener('change', event => vscode.postMessage({ type: 'portrait', name: event.target.value }));
  $('fit').addEventListener('change', event => { ui.fit = event.target.checked; save(); render(); });
  $('mirror').addEventListener('change', event => { mirror = event.target.checked; render(); });
  const extra = $('extra');
  extra.value = ui.extra;
  extra.addEventListener('input', () => { ui.extra = extra.value; save(); render(); });
  $('reset').addEventListener('click', () => {
    if (message) { delete ui.visibility[message.scene]; delete ui.viewerValues[message.scene]; }
    ui.extra = '';
    extra.value = '';
    save();
    render();
  });
  new ResizeObserver(() => { if (message) { render(); } }).observe($('stage'));
  vscode.postMessage({ type: 'ready' });
}());
