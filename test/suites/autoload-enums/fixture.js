// Adds to the copy of test-room (2.5.0): autoloads declared by uid://, an
// enum whose "{" is on the next line, an enum alias (const X = Class.Enum),
// and enum values checked in conditions.

const fs = require('fs');
const path = require('path');

const OTHER = [
  'extends Node',
  '',
  '## When the story is.',
  'enum TimeId',
  '{##What time zones exist.',
  '\tNONE,##No time zone.',
  '\tCHAP1,## Chapter 1',
  '\tCHAP2,',
  '}',
  '',
  'enum Layer {##Who asks for music.',
  '\tMAP = 0,##The world.',
  '\tBOSS = 30,',
  '}',
  '',
  'const LightSource = EnumOwner.LightSource   # an alias of another script\'s enum',
  'const NOT_AN_ENUM = EnumOwner.MAX_LIGHT',
  'var time := TimeId.NONE',
  'var layer: Layer = Layer.MAP',
  'var dict = TimeId',
];
const OWNER = [
  'extends RefCounted',
  'class_name EnumOwner',
  '',
  'enum LightSource { TORCH, LAMP, _SPARE }',
  'const MAX_LIGHT = 3',
];
const SCENE_ROOT = [
  'extends Node',
  '',
  'enum Phase { CORE, WORLD }',
];

const LINES = [
  'if Other.TimeId.CHAP1 == 1:',                 // 0  ok: enum with "{" on the next line
  '\tTestCharacter: a',
  'if Other.TimeId.CHAP9 == 1:',                 // 2  unknownVariable: no such value
  '\tTestCharacter: b',
  'if Other.LightSource.TORCH == 0:',            // 4  ok: alias of EnumOwner.LightSource
  '\tTestCharacter: c',
  'if Other.LightSource.CANDLE == 0:',           // 6  unknownVariable: not a value of the alias
  '\tTestCharacter: d',
  'if SceneLoad.Phase.WORLD == 1:',              // 8  ok: a scene autoload by uid
  '\tTestCharacter: e',
  'if Other.Nope == 1:',                         // 10 unknownVariable: not a member
  '\tTestCharacter: f',
  'if Other.TimeId.keys().size() == 3:',         // 12 ok: an enum is a Dictionary
  '\tTestCharacter: g',
  'TestCharacter: {Other.TimeId.CHAP2} {Other.Layer.BOSS}', // 14 ok
  'if Other.NOT_AN_ENUM.foo == 1:',              // 15 ok: a constant, not checked further
  '\tTestCharacter: h',
  'if Other.TimeId.',                            // 17 completion: the values
  'if Other.LightSource.',                       // 18 completion: the alias's values
  'if Other.LightSource._SPARE == 2:',           // 19 ok: a "_" value exists (it is only not suggested)
  '\tTestCharacter: i',
  'if Other.LightSource.CANDLE2 == 0:',          // 21 unknownVariable at first; fine once EnumOwner gains CANDLE2 and is saved
  '\tTestCharacter: j',
  'set Other.time = ',                          // 23 completion: Other.TimeId.* first (a set without braces)
  'if Other.time == ',                           // 24 completion: Other.TimeId.* (compared variable)
  'do Global.has_achievement(Other.TimeId.',     // 25 completion: values inside a do call's arguments
  '- Yes | [if Other.Layer.',                    // 26 completion: a choice's [if]
  '- Yes | [if Other.time == Other.Layer.BOSS]', // 27 hover: in a choice condition
  '- Go Other.time | [if Other.time == 1] [',    // 28 completion: the choice's options after its [if]; no hover on the text's Other.time
  '- Yes [if Other.Layer.',                      // 29 completion: a choice without "|"
  'set Other.dict = ',                           // 30 completion: no enum values (dict holds the enum itself)
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.writeFileSync(at('scripts', 'other.gd'), OTHER.join('\n') + '\n');
  fs.writeFileSync(at('scripts', 'other.gd.uid'), 'uid://dtltestother1\n');
  fs.mkdirSync(at('scripts', 'deep'), { recursive: true });
  fs.writeFileSync(at('scripts', 'deep', 'enum_owner.gd'), OWNER.join('\n') + '\n');
  fs.writeFileSync(at('scripts', 'scene_root.gd'), SCENE_ROOT.join('\n') + '\n');
  fs.writeFileSync(at('scripts', 'scene_root.gd.uid'), 'uid://dtltestroot1\n');
  fs.writeFileSync(at('scripts', 'scene_load.tscn'), [
    '[gd_scene format=3 uid="uid://dtltestscene1"]',
    '',
    '[ext_resource type="Script" uid="uid://dtltestroot1" path="res://scripts/scene_root.gd" id="1_a"]',
    '',
    '[node name="SceneLoad" type="Node"]',
    'script = ExtResource("1_a")',
  ].join('\n') + '\n');
  let project = fs.readFileSync(at('project.godot'), 'utf8');
  const eol = project.includes('\r\n') ? '\r\n' : '\n';
  if (!project.includes('[autoload]')) { throw new Error('test-room project.godot changed: update this fixture'); }
  project = project.replace('[autoload]', ['[autoload]', '', 'Other="*uid://dtltestother1"', 'SceneLoad="*uid://dtltestscene1"'].join(eol));
  fs.writeFileSync(at('project.godot'), project);
  fs.writeFileSync(at('timelines', 'enums.dtl'), LINES.join('\n') + '\n');
};
