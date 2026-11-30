// Adds to the copy of test-room (2.5.0, M5): Dialogic features read from the
// project (positions, animations, styles), the events the reader didn't know
// ([save], [history], setting), audio and choice options, do arguments.

const fs = require('fs');
const path = require('path');

const ANIMATIONS = [
  'extends DialogicAnimation',
  '',
  'func _get_named_variations() -> Dictionary:',
  '\treturn {',
  '\t\t"fade in": {"reversed": false, "type": AnimationType.IN},',
  '\t\t"fade out": {"reversed": true, "type": AnimationType.OUT},',
  '\t\t"fade cross": {"type": AnimationType.CROSSFADE},',
  '\t}',
];
const BOUNCE = [
  'extends DialogicAnimation',
  '',
  'func _get_named_variations() -> Dictionary:',
  '\treturn {"bounce": {"type": AnimationType.ACTION}}',
];

const LINES = [
  '[save slot="Auto"]',                                    // 0  ok
  '[history action="pause"]',                              // 1  ok
  '[history actoin="pause"]',                              // 2  unknownParameter
  'setting "text_speed" = 0.5',                            // 3  ok (not text)
  'join TestCharacter center [animation="Fade In"]',       // 4  ok
  'join TestCharacter center [animation="Fade Inn"]',      // 5  unknownAnimation
  'update TestCharacter [animation="Bounce"]',             // 6  ok
  'update TestCharacter [fade="Fade Cross"]',              // 7  ok
  'update TestCharacter [fade="Sparkle"]',                 // 8  unknownAnimation
  'leave TestCharacter [animation="fade out"]',            // 9  ok (Dialogic lowercases)
  '[style name="Main"]',                                   // 10 ok
  '[style name="Mian"]',                                   // 11 unknownStyle
  '[background arg="res://nope.png"]',                     // 12 missingPath
  'do Global.apply_tint(1, 2)',                            // 13 unknownDoCall: too many arguments
  'do Global.has_achievement()',                           // 14 unknownDoCall: too few
  'do Global.has_achievement({answer})',                   // 15 ok
  'do Global.has_achievement(1 +)',                        // 16 badExpression
  'audio music "res://assets/bg.png" [',                   // 17 completion: audio options
  '- Yes | [',                                             // 18 completion: choice options
  '- No | [else=',                                         // 19 completion: else values
  'join TestCharacter ',                                   // 20 completion: positions
  '[background arg="res://assets/"]',                       // 21 ok: a folder
  '[style name="Style"]',                                  // 22 ok: a style left named Style (no name line)
  'do Global.has_achievement({})',                         // 23 ok: {} is a dictionary literal
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  const animations = at('addons', 'dialogic', 'Modules', 'Character', 'DefaultAnimations');
  fs.mkdirSync(animations, { recursive: true });
  fs.writeFileSync(path.join(animations, 'fade_in_out.gd'), ANIMATIONS.join('\n') + '\n');
  fs.writeFileSync(path.join(animations, 'bounce.gd'), BOUNCE.join('\n') + '\n');
  fs.mkdirSync(at('styles'), { recursive: true });
  fs.writeFileSync(at('styles', 'main.tres'), '[gd_resource type="Resource" format=3]\n\n[resource]\nname = "Main"\n');
  fs.writeFileSync(at('styles', 'unnamed.tres'), '[gd_resource type="Resource" format=3]\n\n[resource]\n'); // name left at "Style": no name line
  let project = fs.readFileSync(at('project.godot'), 'utf8');
  const eol = project.includes('\r\n') ? '\r\n' : '\n';
  if (!project.includes('[dialogic]')) { throw new Error('test-room project.godot changed: update this fixture'); }
  project = project.replace('[dialogic]', ['[dialogic]', '', 'portraits/position_suggestion_names="stage_left, center, stage_right"', 'layout/style_list=["res://styles/main.tres", "res://styles/unnamed.tres"]'].join(eol));
  fs.writeFileSync(at('project.godot'), project);
  fs.writeFileSync(at('timelines', 'features.dtl'), LINES.join('\n') + '\n');
};
