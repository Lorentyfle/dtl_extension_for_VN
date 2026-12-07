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
  const sizes = new Map();    // picture uri -> [w, h] | null
  const sources = new Map();  // picture uri -> the address that loaded (a retry's)
  const failedAt = new Map(); // picture uri -> when it last failed
  let message = null;
  let mirror = false;
  let viewer = null;
  let viewerError = null;
  let appliedExtraId = null; // the last extra data sent from a timeline that was applied
  let resetNextScene = false; // that request's reset of hand-made changes, not done yet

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
    // The browser's own warning when a resize redraw changes the size again: harmless, nobody's error.
    if (/^ResizeObserver loop/.test(String(event.message || ''))) { return; }
    viewerError = `The custom viewer failed: ${event.message || 'an error while loading it'}`;
    if (message) { render(); }
  });

  /**
   * Measures the pictures. A load that fails is tried twice more (right after VS
   * Code reloads the page, e.g. a viewer picked, a load can fail); the address
   * that worked is the one drawn. first: the pictures never measured (waited
   * for). again: the ones that failed before, tried in the background at most
   * every 2 s (typing never waits on a broken picture); true when one now loads.
   */
  function measure(pictures) {
    const load = (uri, attempt) => new Promise(resolve => {
      const src = attempt === 0 ? uri : `${uri}${uri.includes('?') ? '&' : '?'}retry=${attempt}`;
      const image = new Image();
      image.onload = () => { sources.set(uri, src); resolve([image.naturalWidth, image.naturalHeight]); };
      image.onerror = () => (attempt < 2 ? setTimeout(() => load(uri, attempt + 1).then(resolve), 300 * (attempt + 1)) : resolve(null));
      image.src = src;
    });
    const store = uri => size => { sizes.set(uri, size); if (size === null) { failedAt.set(uri, Date.now()); } return size !== null; };
    const uris = [...new Set(Object.values(pictures).filter(Boolean))];
    const first = Promise.all(uris.filter(uri => !sizes.has(uri)).map(uri => load(uri, 0).then(store(uri))));
    const retry = uris.filter(uri => sizes.get(uri) === null && Date.now() - (failedAt.get(uri) || 0) > 2000);
    retry.forEach(uri => failedAt.set(uri, Date.now()));
    const again = Promise.all(retry.map(uri => load(uri, 0).then(store(uri)))).then(loaded => loaded.some(Boolean));
    return { first, again };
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
    $('viewerPick').textContent = `Viewer: ${message && message.viewer ? message.viewer : 'Dialogic'}`;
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
        image.src = sources.get(pictureOf(draw.texture)) || pictureOf(draw.texture);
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
    // Pictures that really take room on screen (a page style shrinking them to nothing would show here).
    const onScreen = [...root.querySelectorAll('img')].filter(image => { const box = image.getBoundingClientRect(); return box.width > 0 && box.height > 0; }).length;
    // Pictures laid out smaller than the size given them (squashed by a page style: offsetWidth ignores the zoom).
    const squashed = [...root.querySelectorAll('img')].filter(image => image.offsetWidth + 1 < parseFloat(image.style.width) || image.offsetHeight + 1 < parseFloat(image.style.height)).length;
    vscode.postMessage({ type: 'drawn', extraId: appliedExtraId, extra: ui.extra, onScreen, squashed, stage: { w: stage.clientWidth, h: stage.clientHeight }, portrait: message && message.portrait, viewer: !!controls, controls: controls ? controls.map(control => control.id) : [], draws: drawn ? drawn.draws : [], rect: drawn ? drawn.rect : null, visible: drawn ? drawn.visible : {}, notes });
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
    const mine = event.data;
    message = mine;
    // Extra data from a timeline line: exactly that line's, on the portrait as saved (hand-made changes of this scene dropped).
    if (mine.setExtra && mine.setExtra.id !== appliedExtraId) {
      appliedExtraId = mine.setExtra.id;
      ui.extra = String(mine.setExtra.value || '');
      $('extra').value = ui.extra;
      resetNextScene = true;
    }
    // 4: the reset waits for a screen with a scene (a character Godot can't read yet has none).
    if (resetNextScene && mine.scene) {
      resetNextScene = false;
      delete ui.visibility[mine.scene];
      delete ui.viewerValues[mine.scene];
    }
    if (mine.setExtra) { save(); }
    // The mirror box follows the portrait's mirror: another portrait, or its "mirror" edited.
    if (!before || message.portrait !== before.portrait || message.scene !== before.scene || message.mirror !== before.mirror) { mirror = !!message.mirror; }
    const measuring = measure(message.pictures || {});
    await measuring.first;
    if (message !== mine) { return; } // a newer update came meanwhile: it draws
    render();
    // Pictures that still failed (right after a page reload, loads can fail for a while): measured again by
    // themselves a little later, redrawn when they load.
    if (Object.values(mine.pictures || {}).some(uri => uri && sizes.get(uri) === null)) {
      setTimeout(() => {
        if (message !== mine) { return; }
        measure(mine.pictures || {}).again.then(loaded => { if (loaded && message === mine) { render(); } });
      }, 2100);
    }
    if (await measuring.again && message === mine) { render(); }
  });
  $('portrait').addEventListener('change', event => vscode.postMessage({ type: 'portrait', name: event.target.value }));
  $('viewerPick').addEventListener('click', () => vscode.postMessage({ type: 'pickViewer' }));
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
  // Redrawn on the next frame (not inside the observer: no resize loop).
  let resizeFrame = 0;
  new ResizeObserver(() => {
    cancelAnimationFrame(resizeFrame);
    resizeFrame = requestAnimationFrame(() => { if (message) { render(); } });
  }).observe($('stage'));
  vscode.postMessage({ type: 'ready' });
}());
