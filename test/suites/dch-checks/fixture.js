// 2.8.0 M3: characters with problems, Dialogic's default portrait scene, a typed portrait scene, a style.
const fs = require('fs');
const path = require('path');

const q = value => JSON.stringify(value); // a Godot string (same escaping for these values)

// Line numbers matter: the suite checks the problems by line.
const CHECKS = [
  '{',                                                                         // 0
  '"custom_info": {',                                                          // 1
  '"sound_mood_default": "calm",',                                             // 2  dchSoundMood (not declared)
  '"sound_moods": {',                                                          // 3
  '"happy": {}',                                                               // 4
  '},',                                                                        // 5
  '"style": "NoSuchStyle"',                                                    // 6  dchStyle
  '},',                                                                        // 7
  '"default_portrait": "Smile",',                                              // 8
  '"portraits": {',                                                            // 9
  `"Smile": { "export_overrides": { "image": ${q('"res://assets/dialogic_examples/Princess/joy.png"')} }, "scene": "", "sound_mood": "happy" },`, // 10 fine
  `"Missing": { "export_overrides": { "image": ${q('"res://assets/nope.png"')} }, "scene": "", "sound_mood": "angry" },`, // 11 dchMissingFile + dchSoundMood
  '"Raw": { "export_overrides": { "image": "res://assets/nope2.png" }, "scene": "" },', // 12 dchMissingFile (raw text, kept by a String variable)
  `"Unknown": { "export_overrides": { "imag": ${q('"res://assets/dialogic_examples/Princess/joy.png"')} }, "scene": "" },`, // 13 dchExportOverride (no such @export)
  '"NotText": { "export_overrides": { "image": 5 }, "scene": "" },',          // 14 dchExportOverride (not a string)
  `"Typed": { "export_overrides": { "image": "", "blink": "yes", "speed": ${q('"fast"')}, "tint": "Color(1, 0, 0, 1)", "count": "3" }, "scene": "res://characters/typed_portrait.tscn" },`, // 15 blink + speed wrong; tint, count fine; "image": "" is Dialogic's own leftover (no warning)
  `"Inherited": { "export_overrides": { "tint": "Color(1, 0, 0, 1)", "_speed": "2.0", "mode": "1", "folder": ${q('"res://characters/"')} }, "scene": "res://characters/child_portrait.tscn" },`, // 16 fine: inherited, _name, multi-line annotation, a folder
  `"Lenient": { "export_overrides": { "blink": "1", "speed": ${q('"2.5"')}, "tint": ${q('"#ff0000"')} }, "scene": "res://characters/typed_portrait.tscn", "extra": Object(Resource,"resource_name":"a"), "nothing": nil }`, // 17 fine: what Godot converts, Object(), nil
  '}',                                                                         // 18
  '}',                                                                         // 19
  '',
].join('\n');

const BROKEN_WORD = ['{', '"display_name": "Broken",', '"mirror": flase', '}', ''].join('\n'); // line 2: unknown word
const BROKEN_TYPE = ['{', '"offset": Vecor2(0, 0)', '}', ''].join('\n');                         // line 1: unknown type
const UNCLOSED = ['{', '"display_name": "Unclosed",', '"portraits": {', '"A": {', '}', ''].join('\n'); // never closed

const TYPED_SCRIPT = [
  '@tool',
  'extends Node2D',
  '@export var blink: bool = true',
  '@export var speed := 1.0',
  '@export var tint: Color = Color(1, 1, 1, 1)',
  '@export var count: int = 1',
  '',
].join('\n');
const NL = String.fromCodePoint(10);
const TAB = String.fromCodePoint(9);
const BASE_SCRIPT = ['@tool', 'extends DialogicPortrait', '@export var tint: Color = Color(1, 1, 1, 1)', ''].join(NL);
const CHILD_SCRIPT = [
  '@tool',
  'extends "res://characters/base_portrait.gd"',
  '@export var _speed := 1.0',
  '@export_enum("A",',
  TAB + '"B") var mode: int',
  '@export_dir var folder := ""',
  '',
].join(NL);
const CHILD_SCENE = ['[gd_scene format=3]', '', '[ext_resource type="Script" path="res://characters/child_portrait.gd" id="1_c"]', '', '[node name="ChildPortrait" type="Node2D"]', 'script = ExtResource("1_c")', ''].join(NL);
const TYPED_SCENE = [
  '[gd_scene load_steps=2 format=3]',
  '',
  '[ext_resource type="Script" path="res://characters/typed_portrait.gd" id="1_a"]',
  '',
  '[node name="TypedPortrait" type="Node2D"]',
  'script = ExtResource("1_a")',
  '',
].join('\n');

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.writeFileSync(at('characters', 'Checks.dch'), CHECKS);
  fs.writeFileSync(at('characters', 'BrokenWord.dch'), BROKEN_WORD);
  fs.writeFileSync(at('characters', 'BrokenType.dch'), BROKEN_TYPE);
  fs.writeFileSync(at('characters', 'Unclosed.dch'), UNCLOSED);
  fs.writeFileSync(at('characters', 'typed_portrait.gd'), TYPED_SCRIPT);
  fs.writeFileSync(at('characters', 'typed_portrait.tscn'), TYPED_SCENE);
  fs.writeFileSync(at('characters', 'base_portrait.gd'), BASE_SCRIPT);
  fs.writeFileSync(at('characters', 'child_portrait.gd'), CHILD_SCRIPT);
  fs.writeFileSync(at('characters', 'child_portrait.tscn'), CHILD_SCENE);
  // Dialogic's own default portrait scene (Modules/Character), where Dialogic keeps it.
  const character = at('addons', 'dialogic', 'Modules', 'Character');
  fs.mkdirSync(character, { recursive: true });
  for (const file of ['default_portrait.tscn', 'default_portrait.gd']) {
    fs.copyFileSync(path.join(__dirname, 'dialogic_character', file), path.join(character, file));
  }
  // One style, by name (project.godot dialogic/layout/style_directory).
  const projectFile = at('project.godot');
  const text = fs.readFileSync(projectFile, 'utf8');
  fs.writeFileSync(projectFile, text.replace('[dialogic]\n', '[dialogic]\n\nlayout/style_directory={\n"Speech": "res://styles/speech.tres"\n}\n').replace('[dialogic]\r\n', '[dialogic]\r\n\r\nlayout/style_directory={\r\n"Speech": "res://styles/speech.tres"\r\n}\r\n'));
};
