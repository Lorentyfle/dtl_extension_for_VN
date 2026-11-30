// Adds to the copy of test-room (2.5.0, M4): expressions that fail in the game.
// test-room's variables: chapter (int), answer (text), Mamamya (text),
// variable.test (int), variable.Ttttt (bool), variable.Floating (float);
// autoload Global: state, State, MAX_HEARTS, apply_tint(), has_achievement().

const fs = require('fs');
const path = require('path');

const LINES = [
  'TestCharacter: {1+{chapter}} coins',          // 0  ok
  'TestCharacter: {1+{variable.Ttttt}} oops',    // 1  badExpression: a bool in "+"
  'TestCharacter: {1+{2+{chapter}}} deep',       // 2  badExpression: two levels
  'if {chapter} = 1:',                           // 3  badCondition: single =
  '\tTestCharacter: a',                          // 4
  'if {chapter} == 1 {answer} == "x":',          // 5  badCondition: missing and
  '\tTestCharacter: b',                          // 6
  'if chapter == 1:',                            // 7  badCondition: a variable without braces
  '\tTestCharacter: c',                          // 8
  'if :',                                        // 9  emptyCondition
  '\tTestCharacter: d',                          // 10
  'set {answer} = Bob',                          // 11 badSet: an unquoted text
  'set {chapter} == 2',                          // 12 badSet: ==
  'set {variable.Ttttt} += 1',                   // 13 badSet: += on a bool
  'set {answer} -= 1',                           // 14 badSet: -= on a text
  'set {chapter} = {chapter} + 1',               // 15 ok
  'do Global.nope()',                            // 16 unknownDoCall
  'do Global.apply_tint()',                      // 17 ok
  '[text_input text="Name?" var="nobody"]',      // 18 textInputVariable
  'if {chapter} in range(0, 1):',                // 19 singleValueRange
  '\tTestCharacter: e',                          // 20
  '- Pick [if {chapter} = 2]',                   // 21 badCondition (a choice's [if])
  '- Other',                                     // 22 ok
  'if Global.nope == 1:',                        // 23 unknownVariable (an autoload member)
  '\tTestCharacter: f',                          // 24
  'if {1+{chapter}} == 2:',                      // 25 ok? no: braces left for Godot -> badCondition
  '\tTestCharacter: g',                          // 26
  'if {chapter} > 1 and not {variable.Ttttt}:',  // 27 ok
  '\tTestCharacter: h',                          // 28
  'set {answer} += "!"',                         // 29 ok
  'TestCharacter: {Global.MAX_HEARTS * 2} max',  // 30 ok
  // Review regressions (valid Dialogic that must not be flagged):
  'set {answer} = chapter',                      // 31 ok: a bare variable path is looked up first
  'do Global.obj.method()',                      // 32 ok: an object chain (not checked)
  'if Global.has_method("x"):',                  // 33 ok: an inherited Object method
  '\tTestCharacter: i',                          // 34
  '[text_input text="?" var="Global.state"]',    // 35 ok: an autoload property
  'set {chapter} = 5.',                          // 36 ok: "5." is a float
  'set {answer} += {Mamamya}',                   // 37 badSet: += on a text needs a "text" literal
  'set {chapter} += "5"',                        // 38 ok: "5" is a valid float for Dialogic
];

exports.prepare = root => {
  fs.writeFileSync(path.join(root, 'timelines', 'expressions_bad.dtl'), LINES.join('\n') + '\n');
};
