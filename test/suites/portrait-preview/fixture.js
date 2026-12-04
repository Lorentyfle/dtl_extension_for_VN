// 2.8.0 M4: an Emotion Manager 2 portrait (the custom viewer test), made from
// Dialogic's Princess pictures, written the way Godot saves EM2 nodes; a wear
// variable for it; the EM2 viewer file (a copy of laripo_patches/em2_portrait_viewer.js).
const fs = require('fs');
const path = require('path');

const NL = String.fromCodePoint(10);
const PICTURE = face => `res://assets/dialogic_examples/Princess/${face}.png`;
const FACES = ['anger', 'joy', 'neutral', 'smile'];

const ext = [
  '[ext_resource type="Script" path="res://addons/dialogic/Modules/LayeredPortrait/layered_portrait.gd" id="1_lp"]',
  '[ext_resource type="Script" path="res://dialogic/character/emotion_manager.gd" id="2_em"]',
  '[ext_resource type="Script" path="res://dialogic/character/SpriteEmotion.gd" id="3_se"]',
  '[ext_resource type="Script" path="res://scripts/global/variable_manager/accessory_group.gd" id="4_ag"]',
  '[ext_resource type="Script" path="res://scripts/global/variable_manager/accessory_variant.gd" id="5_av"]',
  '[ext_resource type="Texture2D" path="res://assets/dialogic_examples/Princess/princess_blank.png" id="6_body"]',
  ...FACES.map(face => `[ext_resource type="Texture2D" path="${PICTURE(face)}" id="7_${face}"]`),
];
const sprite = (name, parent, texture, more = []) => [
  `[node name="${name}" type="Sprite2D" parent="${parent}"]`,
  ...more,
  'position = Vector2(-38, -41)',
  'scale = Vector2(0.290393, 0.288066)',
  `texture = ExtResource("7_${texture}")`,
  'centered = false',
  '',
];
const emotion = (name, layers) => [
  `[node name="${name}" type="Sprite2D" parent="Emotion" node_paths=PackedStringArray("emotion")]`,
  'visible = false',
  'script = ExtResource("3_se")',
  `emotion = [${layers.map(layer => `NodePath("${layer}")`).join(', ')}]`, // as Godot saves it (laripo's portraits)
  '',
];
const EM2_SCENE = [
  '[gd_scene format=3]',
  '',
  ...ext,
  '',
  '[sub_resource type="Resource" id="Resource_gold"]',
  'script = ExtResource("5_av")',
  'value = "gold"',
  'nodes = Array[NodePath]([NodePath("Gold")])',
  '',
  '[sub_resource type="Resource" id="Resource_any"]',
  'script = ExtResource("5_av")',
  'nodes = Array[NodePath]([NodePath("Silver")])',
  '',
  '[node name="Em2Princess" type="CanvasGroup"]',
  'script = ExtResource("1_lp")',
  '',
  '[node name="Body" type="Sprite2D" parent="."]',
  'position = Vector2(-182, -465)',
  'scale = Vector2(0.287561, 0.287561)',
  'texture = ExtResource("6_body")',
  'centered = false',
  '',
  '[node name="Faces" type="Node2D" parent="."]',
  'position = Vector2(2, -397)',
  '',
  ...sprite('Anger', 'Faces', 'anger', ['visible = false']),
  ...sprite('Joy', 'Faces', 'joy', ['visible = false']),
  ...sprite('Neutral', 'Faces', 'neutral'),
  // A wear item: gold crown for "gold", silver for any other worn value, the empty slot when not worn.
  '[node name="Crown" type="Node2D" parent="." node_paths=PackedStringArray("not_worn")]',
  'position = Vector2(2, -500)',
  'script = ExtResource("4_ag")',
  'wear_variable = "Princess.inventory.wear.crown"',
  'variants = Array[ExtResource("5_av")]([SubResource("Resource_gold"), SubResource("Resource_any")])',
  'not_worn = [NodePath("None")]',
  '',
  ...sprite('Gold', 'Crown', 'smile', ['visible = false']),
  ...sprite('Silver', 'Crown', 'joy', ['visible = false']),
  ...sprite('None', 'Crown', 'neutral', ['visible = false']),
  '[node name="Emotion" type="Node2D" parent="." node_paths=PackedStringArray("default_layers")]',
  'script = ExtResource("2_em")',
  'default_layers = Array[Node2D]([NodePath("../Faces/Neutral")])', // the typed form parses too
  '',
  ...emotion('Happy', ['../../Faces/Joy']),
  ...emotion('Angry', ['../../Faces/Anger']),
  ...emotion('Doubt', ['../../Faces/Anger']), // sprite reuse: another emotion's drawing
  ...emotion('Calm', []),                    // nothing listed: the default face
  ...emotion('Blank', ['../../Faces']),      // the category itself: no face at all
].join(NL);

const EM2_CHARACTER = [
  '{',
  '"display_name": "Em2Princess",',
  '"default_portrait": "Em2",',
  '"portraits": {',
  '"Em2": { "export_overrides": {}, "scene": "res://em2/em2_princess.tscn" },',
  '"Plain layered": { "export_overrides": {}, "scene": "res://assets/dialogic_examples/princess_layered.tscn" }',
  '}',
  '}',
  '',
].join(NL);

exports.prepare = root => {
  fs.mkdirSync(path.join(root, 'em2'), { recursive: true });
  fs.writeFileSync(path.join(root, 'em2', 'em2_princess.tscn'), EM2_SCENE);
  fs.writeFileSync(path.join(root, 'em2', 'Em2Princess.dch'), EM2_CHARACTER);
  fs.mkdirSync(path.join(root, 'viewers'), { recursive: true });
  fs.copyFileSync(path.join(__dirname, 'em2_portrait_viewer.js'), path.join(root, 'viewers', 'em2_portrait_viewer.js'));
  // A timeline whose extra_data / moods open the preview (Ctrl+click, hover link).
  fs.writeFileSync(path.join(root, 'em2', 'preview_links.dtl'), [
    'join Princess (Layered) center [extra_data="set Faces/Joy"]', // 0: link -> Layered, Faces/Joy
    'update Princess [extra_data="hide Body"]',                    // 1: no mood: the default portrait
    'Princess (Layered): Hello.',                                  // 2: a mood on a text line (hover link)
    '',
  ].join(NL));
  // The wear variable, declared in Dialogic's variables, its start value "gold".
  const projectFile = path.join(root, 'project.godot');
  const text = fs.readFileSync(projectFile, 'utf8');
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  // Princess (Dialogic's demo character) listed as a character, as Dialogic lists them: the timeline links find her.
  fs.writeFileSync(projectFile, text
    .replace(`variables={${eol}`, `variables={${eol}"Princess": {${eol}"inventory": {${eol}"wear": {${eol}"crown": "gold"${eol}}${eol}}${eol}},${eol}`)
    .replace(`directories/dch_directory={${eol}`, `directories/dch_directory={${eol}"Princess": "res://assets/dialogic_examples/Princess.dch",${eol}`));
};
exports.EM2_SCENE = EM2_SCENE;
