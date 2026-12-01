// Adds to the copy of test-room (2.6.0, M7): variables with known writes, a
// script that writes one and reads another, a mod timeline not registered,
// an addon's deadbranch settings, and conditions dead or alive.

const fs = require('fs');
const path = require('path');

const VARIABLES = [
  '"db": {',
  '"never": 0,',
  '"choice": 0,',
  '"flag": false,',
  '"counted": 0,',
  '"script": 0,',
  '"read_by_script": 0,',
  '"asked": "",',
  '"silenced": 0,',
  '"modded": 0,',
  '},',
  '"db_ext": {',
  '"x": 0,',
  '},',
];

const LINES = [
  'set {db.choice} = 1',                         // 0
  'set {db.choice} = 2',                         // 1
  'set {db.flag} = true',                        // 2
  'set {db.counted} += 1',                       // 3
  '[text_input var="db.asked"]',                 // 4
  'if {db.never} > 0:',                          // 5  DEAD (never written: always 0)
  '\tTestCharacter: a',                          // 6
  'if {db.choice} == 5:',                        // 7  DEAD (0 / 1 / 2)
  '\tTestCharacter: b',                          // 8
  'elif {db.choice} == 1:',                      // 9  alive
  '\tTestCharacter: c',                          // 10
  'else:',                                       // 11 alive (0, 2)
  '\tTestCharacter: d',                          // 12
  'if {db.flag}:',                               // 13 alive
  '\tTestCharacter: e',                          // 14
  'if {db.counted} > 3 and {db.counted} < 2:',   // 15 DEAD (a contradiction, whatever its value)
  '\tTestCharacter: f',                          // 16
  'if {db.counted} > 3:',                        // 17 alive (computed: anything)
  '\tTestCharacter: g',                          // 18
  'if {db.script} == 3:',                        // 19 alive (a script writes it)
  '\tTestCharacter: h',                          // 20
  'if {db.read_by_script} == 1:',                // 21 DEAD (a script only reads it)
  '\tTestCharacter: i',                          // 22
  'if {db.asked} == "Bob":',                     // 23 alive (text_input)
  '\tTestCharacter: j',                          // 24
  '## @not_dead set by a cutscene',              // 25
  'if {db.silenced} == 1:',                      // 26 silenced
  '\tTestCharacter: k',                          // 27
  'if 1 > 2:',                                   // 28 DEAD (constant)
  '\tTestCharacter: l',                          // 29
  'if true:',                                    // 30 alive
  '\tTestCharacter: m',                          // 31
  'else:',                                       // 32 DEAD (always true above)
  '\tTestCharacter: n',                          // 33
  'if {db.choice} == Global.MAX_HEARTS:',        // 34 not judged (a member)
  '\tTestCharacter: o',                          // 35
  'if {db.modded} == 7:',                        // 36 alive (a mod's timeline writes 7)
  '\tTestCharacter: p',                          // 37
  'if {db_ext.x} == 1:',                         // 38 alive (folder marked external)
  '\tTestCharacter: q',                          // 39
  '- Go | [if {db.never} == 1]',                 // 40 DEAD choice
  '\tTestCharacter: r',                          // 41
  '- Stay',                                      // 42
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  let project = fs.readFileSync(at('project.godot'), 'utf8');
  const eol = project.includes('\r\n') ? '\r\n' : '\n';
  if (!project.includes('variables={')) { throw new Error('test-room project.godot changed: update this fixture'); }
  project = project.replace('variables={', ['variables={', ...VARIABLES].join(eol));
  fs.writeFileSync(at('project.godot'), project);
  fs.writeFileSync(at('scripts', 'db_writer.gd'), 'extends Node\n\nfunc _ready() -> void:\n\tDialogic.VAR.db.script = 3\n\tvar seen = Dialogic.VAR.db.read_by_script\n\tprint(seen)\n');
  fs.writeFileSync(at('scripts', 'tool.gd'), 'extends Node\n\nfunc poke(name: String) -> void:\n\tDialogic.VAR.set_variable(name, 1)\n');
  fs.mkdirSync(at('addons', 'test_db'), { recursive: true });
  fs.writeFileSync(at('addons', 'test_db', 'dtl_syntax.json'), JSON.stringify({ deadbranch: { ignore_writers: ['res://scripts/tool.gd'], external: ['db_ext'] } }));
  fs.mkdirSync(at('mods'), { recursive: true });
  fs.writeFileSync(at('mods', 'extra.dtl'), 'set {db.modded} = 7\n');
  fs.writeFileSync(at('timelines', 'dead.dtl'), LINES.join('\n') + '\n');
};
