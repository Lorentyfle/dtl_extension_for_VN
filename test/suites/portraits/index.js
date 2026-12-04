// 2.8.0 M1: add portraits to a .dch, named and filled like Dialogic's import.
const vscode = require('vscode');
const path = require('path');
const { check, start, open, sleep, suite } = require('../../harness');
const { GROUPED, BARE } = require('./fixture');

exports.run = suite(async () => {
  const { at } = await start();
  const core = require(path.resolve(__dirname, '../../../src/dch/add-portraits.js'));
  const variantText = require(path.resolve(__dirname, '../../../src/godot/variant-text.js'));
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---- Godot's String.capitalize() (core/string/ustring.cpp), with the examples of Godot's docs
  const caps = ['move_local_x', 'sceneFile_path', '2D, FPS, PNG', 'happy_face', 'heroAngry2', 'HTTPServer', '  spaced  out ', 'hero-sad', 'émotion_Été', 'ABC'].map(core.godotCapitalize);
  check('capitalize: like Godot (Move Local X, Scene File Path, 2d, Fps, Png...)',
    same(caps, ['Move Local X', 'Scene File Path', '2d, Fps, Png', 'Happy Face', 'Hero Angry 2', 'Http Server', 'Spaced Out', 'Hero Sad', 'Émotion Été', 'Abc']), caps);

  const cp = String.fromCodePoint;
  const roman = core.godotCapitalize('a' + cp(0x2163)); // a + ROMAN NUMERAL FOUR: Unicode "Uppercase", not Lu
  check('capitalize: Godot\'s Uppercase / Lowercase sets (a Roman numeral is a capital: split)', roman === 'A ' + cp(0x2163), roman);
  const emoji = core.dialogicImport(['res://' + cp(0x1F600) + '.png', 'res://' + cp(0x1F601) + '.png']);
  check('the prefix is cut by whole characters (two emoji files keep whole emoji names)', same(emoji.portraits.map(p => p.name), [cp(0x1F600), cp(0x1F601)]), emoji.portraits.map(p => p.name));

  // ---- the import: Dialogic's prefix (letter by letter), names, values, skipped files
  const pair = core.dialogicImport(['res://chars/hero_happy.png', 'res://chars/hero_hat.png']);
  check('two files: the common prefix is cut letter by letter, like Dialogic (hero_ha -> "Ppy", "T")', same(pair.portraits.map(p => p.name), ['Ppy', 'T']), pair);
  const lone = core.dialogicImport(['res://chars/hero_happy.png']);
  check('one file: the prefix is its folder ("Hero Happy"), an image is an image override with no scene', lone.portraits.length === 1 && lone.portraits[0].name === 'Hero Happy' && lone.portraits[0].image === 'res://chars/hero_happy.png' && lone.portraits[0].scene === '', lone);
  const mixed = core.dialogicImport(['res://chars/a/smile.png', 'res://chars/b/layers.tscn', 'res://chars/a/anim.gif', 'res://chars/a/BIG.PNG']);
  check('a scene becomes the portrait\'s scene; .gif and .PNG (Godot compares extensions case-sensitively) are skipped',
    mixed.portraits.length === 2 && mixed.portraits[1].scene === 'res://chars/b/layers.tscn' && mixed.portraits[1].image === '' && mixed.portraits[0].name === 'A/smile' && same(mixed.skipped, ['res://chars/a/anim.gif', 'res://chars/a/BIG.PNG']), mixed);

  // ---- the edits
  const apply = (text, offset, portraits) => { const plan = core.planAddPortraits(text, offset, portraits); return { plan, text: variantText.applyTextEdits(text, plan.edits) }; };
  const image = (name, file) => ({ file, name, scene: '', image: file });
  const read = text => variantText.parseVariant(text, 0);
  const portraitNames = text => variantText.dictEntry(read(text), 'portraits').value.entries.map(entry => entry.key.value);

  const end = apply(GROUPED, null, [image('Sad', 'res://sad.png'), image('Default', 'res://default.png')]);
  check('no cursor: added at the end of portraits; a name already used gets " 2"; default_portrait kept',
    same(portraitNames(end.text), ['Default', 'Faces/Happy', 'Sad', 'Default 2']) && end.plan.defaultPortrait === '' && end.plan.added[1].wanted === 'Default', { names: portraitNames(end.text), plan: end.plan });
  const sad = variantText.dictEntry(variantText.dictEntry(read(end.text), 'portraits').value, 'Sad').value;
  const sadImage = variantText.dictEntry(variantText.dictEntry(sad, 'export_overrides').value, 'image').value;
  check('an image portrait: image override written as var_to_str (a quoted string in the string), scene "", the keys as StringNames like the file',
    sadImage.value === '"res://sad.png"' && variantText.dictEntry(sad, 'scene').value.value === '' && sadImage.stringName === false && sad.entries.every(entry => entry.key.stringName), end.text);

  const inDefault = apply(GROUPED, GROUPED.indexOf('&"mirror"'), [image('Sad', 'res://sad.png')]);
  check('cursor inside "Default": added right after it', same(portraitNames(inDefault.text), ['Default', 'Sad', 'Faces/Happy']), portraitNames(inDefault.text));
  const inGroup = apply(GROUPED, GROUPED.indexOf('&"Faces/Happy"') + 3, [image('Angry', 'res://angry.png'), image('Happy', 'res://happy.png')]);
  check('cursor on a group\'s portrait: the new ones join the group (Faces/Angry), a taken name is numbered (Faces/Happy 2)',
    same(portraitNames(inGroup.text), ['Default', 'Faces/Happy', 'Faces/Angry', 'Faces/Happy 2']), portraitNames(inGroup.text));
  const beforeFirst = apply(GROUPED, GROUPED.indexOf('&"Default": {'), [image('First', 'res://first.png')]);
  check('cursor before the first portrait (inside portraits): added before it', same(portraitNames(beforeFirst.text), ['First', 'Default', 'Faces/Happy']), portraitNames(beforeFirst.text));

  const bare = apply(BARE, null, [image('Smile', 'res://smile.png'), { file: 'res://l.tscn', name: 'Layers', scene: 'res://l.tscn', image: '' }]);
  const bareRoot = read(bare.text);
  check('no portraits, no default: both added; the first portrait becomes default_portrait; a scene portrait has empty overrides',
    same(portraitNames(bare.text), ['Smile', 'Layers']) && variantText.dictEntry(bareRoot, 'default_portrait').value.value === 'Smile' && bare.text.includes('&"export_overrides": {},') && bare.text.includes('&"scene": "res://l.tscn"'), bare.text);
  const emptyDefault = apply(GROUPED.replace('"default_portrait": "Default"', '"default_portrait": ""'), null, [image('Sad', 'res://sad.png')]);
  check('an empty default_portrait is filled with the first new portrait', variantText.dictEntry(read(emptyDefault.text), 'default_portrait').value.value === 'Sad', emptyDefault.text);
  const blank = apply('', null, [image('Smile', 'res://smile.png')]);
  check('an empty file becomes a character with that portrait as default', same(portraitNames(blank.text), ['Smile']) && variantText.dictEntry(read(blank.text), 'default_portrait').value.value === 'Smile', blank.text);
  const mixedKeys = apply('{\n&"display_name": "M",\n&"portraits": {\n"Old": {\n"scale": 1.0\n}\n}\n}\n', null, [image('New', 'res://new.png')]);
  check('the new portrait copies the key style of the existing portraits (plain "keys" here), not the character\'s (&"keys")',
    variantText.dictEntry(read(mixedKeys.text), 'portraits').value.entries.every(entry => !entry.key.stringName) && mixedKeys.text.includes('"New": {\n"export_overrides"'), mixedKeys.text);
  const firstUnnamed = apply(BARE, null, [image('', 'res://pl5.png'), image('Blink', 'res://pl5 blink.png')]);
  check('default_portrait: the first added portrait that has a name (an empty name is skipped)', firstUnnamed.plan.defaultPortrait === 'Blink', firstUnnamed.plan);
  let broken = '';
  try { core.planAddPortraits('{\n&"portraits": {\n', null, [image('Smile', 'res://smile.png')]); } catch (error) { broken = error.message; }
  check('a .dch that can\'t be read is refused with the reason', /can't be read/.test(broken), broken);

  // ---- the command, the lightbulb, the drop provider (on a real document)
  const grouped = at('characters', 'Grouped.dch');
  const editor = await open(grouped);
  await sleep(300);
  const asset = vscode.Uri.file(at('assets', 'new_face.png').fsPath);
  const result = await vscode.commands.executeCommand('dtlReader.addPortraits', { uri: grouped, files: [asset, vscode.Uri.file('C:/outside/elsewhere.png')], position: new vscode.Position(0, 0) });
  const after = (await vscode.workspace.openTextDocument(grouped)).getText();
  check('the command adds the file as Dialogic names it, and says which files were outside the project',
    !!result && result.added.length === 1 && result.added[0].name === 'New Face' && portraitNames(after).includes('New Face') && /Outside the Godot project, skipped: elsewhere\.png/.test(result.summary) && after.includes('"\\"res://assets/new_face.png\\""'), { result, after });
  void editor;

  const document = await vscode.workspace.openTextDocument(grouped);
  const portraitsLine = document.getText().split('\n').findIndex(line => line.startsWith('&"portraits"'));
  const actions = (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', grouped, new vscode.Range(portraitsLine, 2, portraitsLine, 2))) || [];
  const lightbulb = actions.find(action => action.title.startsWith('Add portraits from'));
  check('lightbulb on the "portraits" line runs the command', !!lightbulb && lightbulb.command && lightbulb.command.command === 'dtlReader.addPortraits', actions.map(action => action.title));
  const otherLine = (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', grouped, new vscode.Range(1, 2, 1, 2))) || [];
  check('no lightbulb on another line of a character that has portraits', !otherLine.some(action => action.title.startsWith('Add portraits from')), otherLine.map(action => action.title));

  const commandModule = require(path.resolve(__dirname, '../../../src/dch/add-portraits-command.js'));
  const transfer = new vscode.DataTransfer();
  transfer.set('text/uri-list', new vscode.DataTransferItem(vscode.Uri.file(at('assets', 'grin.png').fsPath).toString()));
  const dropText = document.getText();
  const drop = await commandModule.dropProvider.provideDocumentDropEdits(document, document.positionAt(dropText.indexOf('&"Faces/Happy"') + 2), transfer);
  check('a dropped file: a drop edit adding it to the group it was dropped on (Faces/Grin)', !!drop && !!drop.additionalEdit && drop.additionalEdit.get(grouped).some(edit => edit.newText.includes('"Faces/Grin"')), drop && drop.additionalEdit && drop.additionalEdit.get(grouped).map(edit => edit.newText));
  await vscode.commands.executeCommand('workbench.action.files.revert');

  // ---- Dialogic's own test character + Dialogic's example portraits (test-room/assets/dialogic_examples)
  const unitTest = at('characters', 'unit_test_character.dch');
  await open(unitTest);
  await sleep(300);
  const antonio = ['pl5 blink.png', 'pl5 sad.png', 'pl5.png'].map(file => vscode.Uri.file(at('assets', 'dialogic_examples', 'Antonio', file).fsPath));
  const added = await vscode.commands.executeCommand('dtlReader.addPortraits', { uri: unitTest, files: antonio });
  const unitText = (await vscode.workspace.openTextDocument(unitTest)).getText();
  const unitRoot = read(unitText);
  const unitPortraits = variantText.dictEntry(unitRoot, 'portraits').value;
  check('Antonio\'s files into Dialogic\'s test character: prefix "pl5" cut, so "Blink", "Sad", and "" for pl5.png (as Dialogic names it), with a warning',
    !!added && same(added.added.map(item => item.name), ['Blink', 'Sad', '']) && /empty name/.test(added.summary), added);
  check('its plain "keys" are kept (no &), its empty portraits {} filled, default_portrait "" set to Blink',
    unitPortraits.entries.length === 3 && unitPortraits.entries.every(entry => !entry.key.stringName) && !/&"/.test(unitText) && variantText.dictEntry(unitRoot, 'default_portrait').value.value === 'Blink', unitText);
  const blinkImage = variantText.dictEntry(variantText.dictEntry(variantText.dictEntry(unitPortraits, 'Blink').value, 'export_overrides').value, 'image').value.value;
  check('the image override keeps the space of the file name', blinkImage === '"res://assets/dialogic_examples/Antonio/pl5 blink.png"', blinkImage);
  await vscode.commands.executeCommand('workbench.action.files.revert');

  // ==== M2: a layered portrait from Dialogic's preset (DialogicUtil.make_file_custom)
  const fs = require('fs');
  const preset = require(path.resolve(__dirname, '../../../src/dch/layered-preset.js'));
  const presetDir = at('addons', 'dialogic', 'Modules', 'LayeredPortrait').fsPath;
  const presetFiles = new Map(['layered_portrait.tscn', 'custom_layered_portrait.gd', 'layered_portrait.gd'].map(file => [`res://addons/dialogic/Modules/LayeredPortrait/${file}`, fs.readFileSync(path.join(presetDir, file), 'utf8')]));
  const copies = preset.customizeFile(preset.PRESET_PATH, 'res://characters/princess/layered_portrait_princess.tscn', resPath => (presetFiles.has(resPath) ? presetFiles.get(resPath) : null));
  const scene = copies[0];
  check('the copy: the scene first, its own uid removed from [gd_scene], the script it uses from the preset folder copied next to it and pointed to',
    copies.length === 2 && scene.path === 'res://characters/princess/layered_portrait_princess.tscn' && !/^\[gd_scene[^\n]*uid=/.test(scene.text)
    && scene.text.includes('path="res://characters/princess/custom_layered_portrait.gd"') && !scene.text.includes('Modules/LayeredPortrait/custom_layered_portrait.gd')
    && copies[1].path === 'res://characters/princess/custom_layered_portrait.gd' && copies[1].text.includes('extends "res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd"'), copies);
  check('one deviation from Dialogic: the copied script\'s ext_resource loses the original\'s uid=, so Godot uses the copy (kept, it would load the original by uid)',
    /\[ext_resource type="Script" path="res:\/\/characters\/princess\/custom_layered_portrait\.gd"/.test(scene.text) && !scene.text.includes('uid://cfwf5d8exox4f'), scene.text);
  const groupedNoPrefix = core.planAddPortraits(GROUPED, GROUPED.indexOf('&"Faces/Happy"') + 3, [image('Princess', 'res://p.tscn')], { group: false });
  check('{group: false} (a layered portrait\'s typed name): no group prefix from the portrait at the cursor', groupedNoPrefix.added[0].name === 'Princess', groupedNoPrefix.added);
  check('Dialogic\'s default name comes from the character\'s identifier, else its file name', preset.characterNameOf(unitTest) === 'unit_test_character', preset.characterNameOf(unitTest));

  // a new portrait using a new layered scene, in Dialogic's test character
  await open(unitTest);
  const layeredTarget = vscode.Uri.file(at('characters', 'layered_portrait_unit_test_character.tscn').fsPath);
  const made = await vscode.commands.executeCommand('dtlReader.addLayeredPortrait', { uri: unitTest, target: layeredTarget, portrait: null, name: 'Princess' });
  const madeText = (await vscode.workspace.openTextDocument(unitTest)).getText();
  const princess = variantText.dictEntry(variantText.dictEntry(read(madeText), 'portraits').value, 'Princess');
  const writtenScene = fs.existsSync(layeredTarget.fsPath) ? fs.readFileSync(layeredTarget.fsPath, 'utf8') : '';
  check('Add a layered portrait: the scene and its script written next to the character, a new portrait "Princess" using it, made default_portrait',
    !!made && made.error === '' && same(made.written, ['res://characters/layered_portrait_unit_test_character.tscn', 'res://characters/custom_layered_portrait.gd'])
    && writtenScene.includes('path="res://characters/custom_layered_portrait.gd"') && fs.existsSync(at('characters', 'custom_layered_portrait.gd').fsPath)
    && !!princess && variantText.dictEntry(princess.value, 'scene').value.value === 'res://characters/layered_portrait_unit_test_character.tscn'
    && variantText.dictEntry(read(madeText), 'default_portrait').value.value === 'Princess', { made, madeText });
  await vscode.commands.executeCommand('workbench.action.files.revert');

  // an existing portrait made layered (Dialogic: the preset chosen for the selected portrait); a changed script is kept
  fs.writeFileSync(at('characters', 'custom_layered_portrait.gd').fsPath, '@tool\nextends "res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd"\n# my own changes\n');
  await open(grouped);
  const groupedDoc = await vscode.workspace.openTextDocument(grouped);
  const keyLine = groupedDoc.getText().split('\n').findIndex(line => line.startsWith('&"Default"'));
  const lineActions = (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', grouped, new vscode.Range(keyLine, 3, keyLine, 3))) || [];
  const makeLayered = lineActions.find(action => action.title.startsWith('Make "Default" a layered portrait'));
  check('lightbulb on a portrait\'s name: Make "Default" a layered portrait', !!makeLayered && makeLayered.command.command === 'dtlReader.addLayeredPortrait' && makeLayered.command.arguments[0].portrait === 'Default', lineActions.map(action => action.title));
  const refused = await vscode.commands.executeCommand('dtlReader.addLayeredPortrait', { uri: grouped, target: vscode.Uri.file(at('addons', 'dialogic', 'Modules', 'LayeredPortrait', 'sub', 'x.tscn').fsPath), portrait: 'Default' });
  check('a scene inside Dialogic\'s LayeredPortrait folder (or below it) is refused, nothing written', !!refused && /outside Dialogic/.test(refused.error) && !fs.existsSync(at('addons', 'dialogic', 'Modules', 'LayeredPortrait', 'sub').fsPath), refused);
  const noExtension = await vscode.commands.executeCommand('dtlReader.addLayeredPortrait', { uri: grouped, target: vscode.Uri.file(at('characters', 'faces_layers').fsPath), portrait: 'Faces/Happy' });
  check('a name without .tscn (or .scn, Godot\'s binary form) gets ".tscn", as Dialogic does', !!noExtension && noExtension.scene === 'res://characters/faces_layers.tscn' && fs.existsSync(at('characters', 'faces_layers.tscn').fsPath), noExtension);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  const second = await vscode.commands.executeCommand('dtlReader.addLayeredPortrait', { uri: grouped, target: vscode.Uri.file(at('characters', 'layered_portrait_grouped.tscn').fsPath), portrait: 'Default' });
  const secondText = (await vscode.workspace.openTextDocument(grouped)).getText();
  const defaultPortrait = variantText.dictEntry(variantText.dictEntry(read(secondText), 'portraits').value, 'Default').value;
  check('Make "Default" layered: its "scene" added (it had none), no new portrait; the changed custom_layered_portrait.gd is kept, not overwritten',
    !!second && second.portrait === 'Default' && variantText.dictEntry(defaultPortrait, 'scene').value.value === 'res://characters/layered_portrait_grouped.tscn'
    && portraitNames(secondText).length === 2 && same(second.kept, ['res://characters/custom_layered_portrait.gd']) && fs.readFileSync(at('characters', 'custom_layered_portrait.gd').fsPath, 'utf8').includes('my own changes'), { second, secondText });
  await vscode.commands.executeCommand('workbench.action.files.revert');
});
