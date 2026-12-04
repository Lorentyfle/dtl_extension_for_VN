// 2.8.0 M4: the portrait preview. The layout against numbers worked out by hand
// from Dialogic's scripts, the model read from real files, then the panel itself
// on the test room's demo characters (Dialogic's example pictures).
const vscode = require('vscode');
const path = require('path');
const fs = require('fs');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const src = path.join(__dirname, '..', '..', '..', 'src', 'dch', 'preview');
const layout = require(path.join(src, 'portrait-layout.js'));
const model = require(path.join(src, 'preview-model.js'));
const near = (a, b) => Math.abs(a - b) < 0.01;

exports.run = suite(async () => {
  const { at, internals, root } = await start();
  const demo = (...parts) => path.join(root.fsPath, 'assets', 'dialogic_examples', ...parts);
  const SIZES = {
    'res://assets/dialogic_examples/Princess/princess_blank.png': [1238, 1775],
    'res://assets/dialogic_examples/Antonio/pl5.png': [512, 768],
  };
  for (const face of ['anger', 'frown', 'joy', 'neutral', 'shock', 'smile']) { SIZES[`res://assets/dialogic_examples/Princess/${face}.png`] = [229, 243]; }
  const sizeOf = texture => SIZES[texture] || null;

  // ---- the default portrait (dialogic_portrait.gd apply_texture)
  const defaultScene = model.parseSceneNodes(fs.readFileSync(path.join(__dirname, '..', 'dch-checks', 'dialogic_character', 'default_portrait.tscn'), 'utf8'));
  const defaultModel = { kind: 'default', image: 'res://assets/dialogic_examples/Antonio/pl5.png', nodes: defaultScene.nodes };
  const plain = layout.layoutPortrait(defaultModel, sizeOf);
  check('default portrait: the image\'s bottom middle at the origin (not centered, scale 1)', plain.draws.length === 1 && plain.draws[0].x === -256 && plain.draws[0].y === -768 && plain.draws[0].w === 512 && !plain.draws[0].flipH, plain.draws);
  check('default portrait: its covered rect is the image', JSON.stringify(plain.rect) === JSON.stringify({ x: -256, y: -768, w: 512, h: 768 }), plain.rect);
  check('default portrait mirrored: flip_h, same place', layout.layoutPortrait(defaultModel, sizeOf, { mirror: true }).draws[0].flipH === true);
  check('default portrait without an image: nothing drawn, said so', layout.layoutPortrait({ ...defaultModel, image: '' }, sizeOf).draws.length === 0 && layout.layoutPortrait({ ...defaultModel, image: '' }, sizeOf).notes.some(note => /no image/.test(note)));
  check('the scene\'s script is Dialogic\'s default portrait script', model.sceneKind(defaultScene.script, () => null) === 'default', defaultScene.script);

  // ---- the layered portrait (layered_portrait.gd)
  const layeredScene = model.parseSceneNodes(fs.readFileSync(demo('princess_layered.tscn'), 'utf8'));
  check('layered scene: nodes, paths and parents read', layeredScene.nodes.map(node => node.path).join(',') === ',Body,Faces,Faces/Anger,Faces/Frown,Faces/Joy,Faces/Neutral,Faces/Shock,Faces/Smile'
    && layeredScene.nodes[3].parent === 'Faces' && layeredScene.nodes[1].centered === false && near(layeredScene.nodes[1].scale[0], 0.287561) && layeredScene.nodes[3].visible === false, layeredScene.nodes.map(node => `${node.path}<${node.parent}>`));
  check('layered scene: its script is layered_portrait.gd', model.sceneKind(layeredScene.script, () => null) === 'layered', layeredScene.script);
  check('a script extending layered_portrait.gd by path (the preset\'s copy) is layered too',
    model.sceneKind('res://characters/custom.gd', p => (p === 'res://characters/custom.gd' ? '@tool\nextends "res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd"\n' : null)) === 'layered');
  const layeredModel = { kind: 'layered', fixOffset: true, nodes: layeredScene.nodes };
  const layered = layout.layoutPortrait(layeredModel, sizeOf);
  // By hand: body 1238x1775 x0.287561 at (-182,-465) -> 356.0 x 510.42; Neutral at (2-38, -397-41) = (-36,-438);
  // merged with Rect2(0,0,0,0): x -182..174.0, y -465..45.42 -> 356.0 x 510.42, moved to (-178.0, -510.42).
  const body = layered.draws.find(draw => draw.path === 'Body');
  const neutral = layered.draws.find(draw => draw.path === 'Faces/Neutral');
  check('layered: the covered rect is the sprites\' merged with the origin, its bottom middle at the origin',
    near(layered.rect.w, 1238 * 0.287561) && near(layered.rect.h, 465 + 1775 * 0.287561 - 465) && near(layered.rect.x, -layered.rect.w / 2) && near(layered.rect.y, -layered.rect.h), layered.rect);
  check('layered: only the visible layers are drawn (Body, Faces/Neutral)', layered.draws.map(draw => draw.path).join(',') === 'Body,Faces/Neutral', layered.draws.map(draw => draw.path));
  check('layered: the first child is moved to the rect\'s corner (fix_offset), the others keep their place to it',
    near(body.x, layered.rect.x) && near(body.y, layered.rect.y) && near(neutral.x - body.x, 146) && near(neutral.y - body.y, 27), { body, neutral });
  const mirrored = layout.layoutPortrait(layeredModel, sizeOf, { mirror: true });
  const mirroredNeutral = mirrored.draws.find(draw => draw.path === 'Faces/Neutral');
  check('layered mirrored: each top node\'s x and scale.x negated (_set_mirror), the face flipped to the other side',
    mirroredNeutral.flipH && near(mirroredNeutral.x, -(neutral.x + neutral.w)) && near(mirroredNeutral.w, neutral.w) && mirrored.draws.find(draw => draw.path === 'Body').flipH, { neutral, mirroredNeutral });
  const joy = layout.layoutPortrait(layeredModel, sizeOf, { extraData: 'set Faces/Joy' });
  check('extra data "set Faces/Joy": its Sprite2D siblings hidden, Joy shown', joy.draws.map(draw => draw.path).join(',') === 'Body,Faces/Joy', joy.draws.map(draw => draw.path));
  const many = layout.layoutPortrait(layeredModel, sizeOf, { extraData: 'show Faces/Joy, hide Body,dance Body, set Nope' });
  check('extra data: show and hide, a bad command and an unknown node are said, not drawn',
    many.draws.map(draw => draw.path).join(',') === 'Faces/Joy,Faces/Neutral' && many.notes.some(note => /"dance Body" is not a layer command/.test(note)) && many.notes.some(note => /No node "Nope"/.test(note)), many);
  const byHand = layout.layoutPortrait(layeredModel, sizeOf, { visibility: { 'Faces/Neutral': false, 'Faces/Smile': true } });
  check('nodes shown or hidden by hand in the menu', byHand.draws.map(draw => draw.path).join(',') === 'Body,Faces/Smile' && byHand.visible['Faces/Smile'] === true, byHand.draws.map(draw => draw.path));
  check('a hidden parent hides its children', layout.layoutPortrait(layeredModel, sizeOf, { visibility: { Faces: false } }).draws.map(draw => draw.path).join(',') === 'Body');
  const noFix = layout.layoutPortrait({ ...layeredModel, fixOffset: false }, sizeOf);
  check('fix_offset false: the first child keeps its own position', near(noFix.draws[0].x, layered.rect.x - 182), noFix.draws[0]);

  // ---- any other scene: drawn approximately
  const atlas = model.parseSceneNodes(fs.readFileSync(demo('princess_face_atlas.tscn'), 'utf8'));
  const custom = layout.layoutPortrait({ kind: 'custom', nodes: atlas.nodes }, sizeOf, { mirror: true });
  check('custom scene: its sprites drawn where the scene puts them, said approximate and not mirrored',
    model.sceneKind(atlas.script, () => null) === 'custom' && custom.draws.length === 7 && near(custom.draws[0].x, -182) && custom.notes[0].startsWith('Approximate') && custom.notes.some(note => /Mirroring is not shown/.test(note)), custom);

  // ---- where it goes in the preview (character_editor.gd)
  const fit = layout.placeInPreview(layered.rect, { w: 400, h: 600 }, { fit: true, scale: 2, offset: [10, 0] });
  check('fit: the whole portrait in the area, its bottom at the area\'s bottom when height decides',
    near(fit.scale, Math.min(400 / layered.rect.w, 600 / layered.rect.h)) && near(fit.x, 200) && near(fit.y + layered.rect.y * fit.scale, 0), fit);
  const real = layout.placeInPreview(layered.rect, { w: 400, h: 600 }, { fit: false, scale: 2, offset: [10, -5] });
  check('real size: the origin at the bottom middle, moved by the offset, scaled by the scale', real.x === 210 && real.y === 595 && real.scale === 2, real);

  // ---- the model of a character
  const antonioText = fs.readFileSync(demo('Antonio.dch'), 'utf8');
  const small = model.portraitValues(antonioText, 'Small and moved', 'res://addons/dialogic/Modules/Character/default_portrait.tscn');
  check('portrait values: the default scene, its image override read, scale and offset', small.scene === 'res://addons/dialogic/Modules/Character/default_portrait.tscn'
    && small.image === 'res://assets/dialogic_examples/Antonio/pl5 shy.png' && small.scale === 0.5 && small.offset[0] === 60 && small.offset[1] === -20 && small.mirror === false, small);
  const flipped = model.portraitValues(antonioText.replace(/"mirror": false,(\r?\n)"nicknames"/, '"mirror": true,$1"nicknames"').replace(/\r?\n"scale": 1\.0/, '\n"scale": 2.0'), 'Mirrored', '');
  check('portrait values: a mirrored portrait of a mirrored character is not mirrored; the scales multiply', flipped.mirror === false && flipped.scale === 2, flipped);
  const where = model.portraitsOf(antonioText, antonioText.indexOf('pl5 doubt'));
  check('the portrait the cursor is in', where.at === 'Doubt' && where.names.length === 6 && where.defaultPortrait === 'Neutral', where);
  check('outside any portrait: none', model.portraitsOf(antonioText, 3).at === null);

  // ---- a custom viewer: Emotion Manager 2 (laripo_patches/em2_portrait_viewer.js)
  let em2 = null;
  global.registerPortraitViewer = definition => { em2 = definition; };
  require(path.join(__dirname, 'em2_portrait_viewer.js'));
  delete global.registerPortraitViewer;
  const em2Scene = model.parseSceneNodes(require('./fixture').EM2_SCENE);
  const em2Node = name => em2Scene.nodes.find(node => node.path === name);
  check('scene props for a viewer: node arrays as NodePaths, sub-resources (AccessoryVariant) with their script and values, the script of each node',
    JSON.stringify(em2Node('Emotion/Happy').props.emotion) === JSON.stringify([{ nodePath: '../../Faces/Joy' }]) && em2Node('Emotion/Happy').script === 'res://dialogic/character/SpriteEmotion.gd'
    && em2Node('Crown').props.variants[0].value === 'gold' && JSON.stringify(em2Node('Crown').props.variants[0].nodes) === JSON.stringify([{ nodePath: 'Gold' }]) && em2Node('Crown').props.variants[1].value === undefined
    && em2Node('Crown').props.variants[0].script === 'res://scripts/global/variable_manager/accessory_variant.gd' && JSON.stringify(em2Node('Crown').props.not_worn) === JSON.stringify([{ nodePath: 'None' }]),
    { happy: em2Node('Emotion/Happy').props, crown: em2Node('Crown').props });
  const em2Info = variables => ({ kind: 'layered', path: 'res://em2/em2_princess.tscn', portrait: 'Em2', nodes: em2Scene.nodes, variables, resolvePath: layout.resolvePath });
  const declared = { 'Princess.inventory.wear.crown': 'gold' };
  const controls = em2.controls(em2Info(declared));
  check('EM2 controls: the emotions, one list per AccessoryGroup ((start value) shows the variable\'s default)',
    controls.map(control => control.id).join(',') === 'emotion,wear:Crown' && controls[0].options.slice(1).join(',') === 'Happy,Angry,Doubt,Calm,Blank'
    && controls[1].options.map(option => option.value).join(',') === '(start value),(not worn),gold,(worn)' && controls[1].options[0].label === '(start value): "gold"' && controls[1].value === '(start value)', controls);
  check('EM2 controls: none for a scene without an EmotionManager (Dialogic\'s own logic)', em2.controls({ ...em2Info(declared), nodes: layeredScene.nodes }) === null);
  const em2Draw = (values, options = {}) => layout.layoutPortrait({ kind: 'layered', fixOffset: true, nodes: em2Scene.nodes }, sizeOf, { ...options, viewer: nodes => em2.apply(nodes, values, em2Info(options.variables || declared)) });
  const drawnPaths = result => result.draws.map(draw => draw.path).join(',');
  check('EM2 Happy, crown at its start value "gold": the joy face, the gold crown', drawnPaths(em2Draw({ emotion: 'Happy' })) === 'Body,Faces/Joy,Crown/Gold', drawnPaths(em2Draw({ emotion: 'Happy' })));
  check('EM2 Calm lists nothing: its category shows the default layer (Faces/Neutral)', drawnPaths(em2Draw({ emotion: 'Calm' })) === 'Body,Faces/Neutral,Crown/Gold', drawnPaths(em2Draw({ emotion: 'Calm' })));
  check('EM2 Doubt reuses Angry\'s drawing (sprite reuse)', drawnPaths(em2Draw({ emotion: 'Doubt' })) === 'Body,Faces/Anger,Crown/Gold', drawnPaths(em2Draw({ emotion: 'Doubt' })));
  check('EM2 Blank lists the category itself: nothing from it', drawnPaths(em2Draw({ emotion: 'Blank' })) === 'Body,Crown/Gold', drawnPaths(em2Draw({ emotion: 'Blank' })));
  check('EM2 crown (not worn): its not_worn layer', drawnPaths(em2Draw({ emotion: 'Happy', 'wear:Crown': '(not worn)' })) === 'Body,Faces/Joy,Crown/None', drawnPaths(em2Draw({ emotion: 'Happy', 'wear:Crown': '(not worn)' })));
  check('EM2 crown (worn) with another value: the variant for any value (the first match wins)', drawnPaths(em2Draw({ emotion: 'Happy', 'wear:Crown': '(worn)' })) === 'Body,Faces/Joy,Crown/Silver', drawnPaths(em2Draw({ emotion: 'Happy', 'wear:Crown': '(worn)' })));
  const fromExtra = em2Draw({ emotion: '(as in the scene / extra data)' }, { extraData: 'set Emotion/Angry' });
  check('EM2 after Dialogic\'s "set Emotion/Angry" (extra data): the emotion made visible is drawn', drawnPaths(fromExtra) === 'Body,Faces/Anger,Crown/Gold', drawnPaths(fromExtra));
  const noEmotion = em2Draw({ emotion: '(as in the scene / extra data)' });
  check('EM2 with no emotion shown: only what isn\'t worn is hidden, and it says so', drawnPaths(noEmotion) === 'Body,Faces/Neutral' && noEmotion.notes.some(note => /No emotion shown/.test(note)), noEmotion);
  const undeclared = em2Draw({ emotion: 'Happy' }, { variables: {} });
  check('EM2 with an undeclared wear variable: not worn at start, said', drawnPaths(undeclared) === 'Body,Faces/Joy,Crown/None' && undeclared.notes.some(note => /not a declared Dialogic variable/.test(note)), undeclared);
  const hiddenManager = em2Draw({ emotion: 'Happy' }, { visibility: { Emotion: false } });
  check('EM2 with the Emotion node hidden: the layers left as they are (apply() needs it visible), said', drawnPaths(hiddenManager) === 'Body,Faces/Neutral' && hiddenManager.notes.some(note => /is hidden: EM2 leaves/.test(note)), hiddenManager);
  const silverScene = model.parseSceneNodes(require('./fixture').EM2_SCENE.replace('wear_variable = "Princess.inventory.wear.crown"', 'wear_variable = "Princess.inventory.wear.crown"\npreview_value = "silver"'));
  const silverInfo = { ...em2Info(declared), nodes: silverScene.nodes };
  const silverControls = em2.controls(silverInfo);
  const silverDraw = layout.layoutPortrait({ kind: 'layered', fixOffset: true, nodes: silverScene.nodes }, sizeOf, { viewer: nodes => em2.apply(nodes, { emotion: 'Happy', 'wear:Crown': silverControls[1].value }, silverInfo) });
  check('EM2 preview_value that is no variant\'s value ("silver"): kept as a choice, previewed as Godot does (here the variant for any value)',
    silverControls[1].value === 'silver' && silverControls[1].options.some(option => option.value === 'silver' && /preview value/.test(option.label)) && drawnPaths(silverDraw) === 'Body,Faces/Joy,Crown/Silver', { controls: silverControls[1], draws: drawnPaths(silverDraw) });
  const failing = layout.layoutPortrait(layeredModel, sizeOf, { viewer: () => { throw new Error('boom'); } });
  check('a viewer that fails: Dialogic\'s drawing kept, the error said', drawnPaths(failing) === 'Body,Faces/Neutral' && failing.notes.some(note => /custom viewer failed: boom/.test(note)), failing.notes);

  // ---- what the verifier found: sheets, atlases, z_index, a sprite root, the scene's fix_offset
  const sheet = model.parseSceneNodes([
    '[gd_scene format=3]',
    '[ext_resource type="Texture2D" path="res://assets/dialogic_examples/Princess/princess_blank.png" id="1"]',
    '[sub_resource type="AtlasTexture" id="A"]',
    'atlas = ExtResource("1")',
    'region = Rect2(100, 200, 300, 400)',
    '[node name="Root" type="Sprite2D"]',
    'texture = ExtResource("1")',
    'fix_offset = false',
    '[node name="Frames" type="Sprite2D" parent="."]',
    'z_index = -1',
    'texture = ExtResource("1")',
    'centered = false',
    'hframes = 2',
    'vframes = 5',
    'frame = 3',
    '[node name="Atlas" type="Sprite2D" parent="."]',
    'texture = SubResource("A")',
    'centered = false',
    '[node name="Rect" type="TextureRect" parent="."]',
    'offset_left = 10.0',
    'offset_top = 20.0',
    'offset_right = 110.0',
    'offset_bottom = 70.0',
    'texture = ExtResource("1")',
    '',
  ].join(String.fromCodePoint(10)));
  const sheetDraw = layout.layoutPortrait({ kind: 'custom', nodes: sheet.nodes }, sizeOf);
  const drawOf = name => sheetDraw.draws.find(draw => draw.path === name);
  check('a sprite sheet frame: its size is one frame, the right frame shown', drawOf('Frames') && near(drawOf('Frames').w, 619) && near(drawOf('Frames').h, 355) && near(drawOf('Frames').source.x, 619) && near(drawOf('Frames').source.y, 355), drawOf('Frames'));
  check('an AtlasTexture: the atlas picture, its region', drawOf('Atlas') && drawOf('Atlas').w === 300 && drawOf('Atlas').source.x === 100 && drawOf('Atlas').texture.endsWith('princess_blank.png'), drawOf('Atlas'));
  check('a TextureRect placed by its offsets', drawOf('Rect') && drawOf('Rect').x === 10 && drawOf('Rect').y === 20 && drawOf('Rect').w === 100 && drawOf('Rect').h === 50, drawOf('Rect'));
  check('a custom scene whose root is the sprite: drawn', !!drawOf(''), sheetDraw.draws.map(draw => draw.path));
  check('z_index: a node with a lower z_index is drawn first', sheetDraw.draws[0].path === 'Frames', sheetDraw.draws.map(draw => draw.path));
  check('the root\'s saved properties (fix_offset) are read', sheet.rootProps.fix_offset === false, sheet.rootProps);
  check('class_name X extends "res://...layered_portrait.gd" on one line is layered', model.extendsPath('class_name Mine extends "res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd"') === 'res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd');
  check('the Dialogic variables flattened, strings unquoted', JSON.stringify(model.flattenVariables(new Map([['A', { value: null, children: new Map([['b', { value: '"x"', children: null }], ['c', { value: 'true', children: null }]]) }]]))) === JSON.stringify({ 'A.b': 'x', 'A.c': 'true' }));

  // Nothing is ever written by the preview: every file of the project, before and after (the settings file aside).
  const snapshot = () => {
    const files = [];
    const walk = folder => {
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        if (entry.name === '.vscode') { continue; }
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) { walk(full); } else { const stat = fs.statSync(full); files.push(`${full}|${stat.size}|${stat.mtimeMs}`); }
      }
    };
    walk(root.fsPath);
    return files.sort().join(String.fromCodePoint(10));
  };
  const before = snapshot();

  // ---- the panel
  const antonio = vscode.Uri.file(demo('Antonio.dch'));
  const editor = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(antonio));
  await vscode.commands.executeCommand('dtlReader.previewPortraits');
  await waitFor(() => internals.portraitPreviewDrawn() && internals.portraitPreviewDrawn().draws.length > 0, 20000);
  let drawn = internals.portraitPreviewDrawn();
  let sent = internals.portraitPreview();
  check('the preview opens beside the character, on its default portrait, drawn at the picture\'s real size (measured in the page)',
    sent && sent.portrait === 'Neutral' && sent.kind === 'default' && drawn.draws.length === 1 && drawn.draws[0].w === 512 && drawn.draws[0].h === 768, { sent: sent && { portrait: sent.portrait, kind: sent.kind, notes: sent.notes }, drawn });
  check('the Dialogic default portrait scene is drawn even without the project\'s copy of Dialogic', sent.scene === 'res://addons/dialogic/Modules/Character/default_portrait.tscn' && sent.notes.length === 0, sent.notes);

  const document = editor.document;
  const mirroredAt = document.positionAt(document.getText().indexOf('pl5 scoff'));
  editor.selection = new vscode.Selection(mirroredAt, mirroredAt);
  await waitFor(() => (internals.portraitPreviewDrawn() || {}).portrait === 'Mirrored');
  drawn = internals.portraitPreviewDrawn();
  check('it follows the cursor: the mirrored portrait, flipped', drawn.portrait === 'Mirrored' && drawn.draws.length === 1 && drawn.draws[0].flipH === true, drawn);

  const princess = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(vscode.Uri.file(demo('Princess.dch'))), vscode.ViewColumn.One);
  await waitFor(() => (internals.portraitPreviewDrawn() || {}).portrait === 'Layered');
  drawn = internals.portraitPreviewDrawn();
  check('another character in front: the preview follows it (its layered default portrait, two layers drawn)', drawn.portrait === 'Layered' && drawn.draws.map(draw => draw.path).join(',') === 'Body,Faces/Neutral', drawn);
  check('...and both pictures take room on the page, unsquashed', drawn.onScreen === 2 && drawn.squashed === 0, { onScreen: drawn.onScreen, squashed: drawn.squashed });
  const atlasAt = princess.document.positionAt(princess.document.getText().indexOf('princess_face_atlas'));
  princess.selection = new vscode.Selection(atlasAt, atlasAt);
  await waitFor(() => (internals.portraitPreviewDrawn() || {}).portrait === 'Face atlas (approximate)');
  drawn = internals.portraitPreviewDrawn();
  check('a custom scene: drawn, said approximate', drawn.draws.length === 7 && drawn.notes.some(note => note.startsWith('Approximate')), drawn);
  // On the page itself: VS Code's webview style (img max-width: 100%) once shrank every picture to nothing.
  check('the pictures really show on the page: every one takes room, none squashed (atlas parts included)', drawn.onScreen === 7 && drawn.squashed === 0, { onScreen: drawn.onScreen, squashed: drawn.squashed });

  // Typing redraws, and the Mirror box follows a "mirror" edited in the portrait under the cursor.
  const layeredAt = princess.document.positionAt(princess.document.getText().indexOf('princess_layered.tscn'));
  princess.selection = new vscode.Selection(layeredAt, layeredAt);
  await waitFor(() => (internals.portraitPreviewDrawn() || {}).portrait === 'Layered');
  const text = princess.document.getText();
  const mirrorAt = text.indexOf('"mirror": false', text.indexOf('"Layered": {'));
  const edit = new vscode.WorkspaceEdit();
  edit.replace(princess.document.uri, new vscode.Range(princess.document.positionAt(mirrorAt), princess.document.positionAt(mirrorAt + '"mirror": false'.length)), '"mirror": true');
  await vscode.workspace.applyEdit(edit);
  await waitFor(() => { const now = internals.portraitPreviewDrawn() || {}; return now.portrait === 'Layered' && (now.draws || []).some(draw => draw.path === 'Body' && draw.flipH); });
  drawn = internals.portraitPreviewDrawn();
  check('typing redraws: "mirror": true typed in the portrait, the preview mirrors it', drawn.draws.some(draw => draw.path === 'Body' && draw.flipH), drawn.draws);
  await vscode.commands.executeCommand('workbench.action.files.revert');

  // ---- the custom viewer setting, on the real panel
  const configuration = vscode.workspace.getConfiguration('dtlReader');
  await configuration.update('portraitPreview.viewer', 'viewers/em2_portrait_viewer.js', vscode.ConfigurationTarget.Workspace);
  const em2Character = await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(at('em2', 'Em2Princess.dch')), vscode.ViewColumn.One);
  await waitFor(() => { const now = internals.portraitPreviewDrawn() || {}; return now.portrait === 'Em2' && now.viewer === true; }, 20000);
  drawn = internals.portraitPreviewDrawn();
  check('with the setting, the EM2 viewer file is loaded: its lists shown, its logic used (no emotion visible in the scene: said)',
    drawn.viewer === true && drawn.controls.join(',') === 'emotion,wear:Crown' && drawn.notes.some(note => /No emotion shown/.test(note)) && drawn.draws.map(draw => draw.path).join(',') === 'Body,Faces/Neutral', drawn);
  const plainAt = em2Character.document.positionAt(em2Character.document.getText().indexOf('Plain layered'));
  em2Character.selection = new vscode.Selection(plainAt, plainAt);
  await waitFor(() => (internals.portraitPreviewDrawn() || {}).portrait === 'Plain layered');
  drawn = internals.portraitPreviewDrawn();
  check('a portrait without an EmotionManager: Dialogic\'s own logic, no lists', drawn.viewer === false && drawn.draws.map(draw => draw.path).join(',') === 'Body,Faces/Neutral', drawn);
  await configuration.update('portraitPreview.viewer', 'viewers/nope.js', vscode.ConfigurationTarget.Workspace);
  await waitFor(() => (internals.portraitPreview() || { notes: [] }).notes.some(note => /doesn't exist/.test(note)));
  check('a viewer file that doesn\'t exist: said, Dialogic\'s logic shown', internals.portraitPreview().notes.some(note => /viewers\/nope\.js doesn't exist/.test(note)), internals.portraitPreview().notes);
  // Created afterwards: loaded without touching the setting.
  const em2At = em2Character.document.positionAt(em2Character.document.getText().indexOf('em2_princess.tscn'));
  em2Character.selection = new vscode.Selection(em2At, em2At);
  fs.copyFileSync(path.join(root.fsPath, 'viewers', 'em2_portrait_viewer.js'), path.join(root.fsPath, 'viewers', 'nope.js'));
  await waitFor(() => { const now = internals.portraitPreviewDrawn() || {}; return now.portrait === 'Em2' && now.viewer === true; }, 20000);
  check('the viewer file created after the setting names it: loaded', internals.portraitPreviewDrawn().viewer === true, internals.portraitPreviewDrawn());
  fs.rmSync(path.join(root.fsPath, 'viewers', 'nope.js'));
  await configuration.update('portraitPreview.viewer', undefined, vscode.ConfigurationTarget.Workspace);

  await vscode.commands.executeCommand('workbench.action.closeAllEditors');
  await sleep(300);
  check('closing it: nothing kept', internals.portraitPreview() === null);
  check('the preview changed no file of the project', snapshot() === before);
  void open;
});
