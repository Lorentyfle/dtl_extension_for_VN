// Adds to the copy of test-room (2.6.0): a timeline for the word count, the
// comment markers and the bar styles.

const fs = require('fs');
const path = require('path');

const LINES = [
  '# TODO rewrite this scene, FIXME the jump; NOTE: keep the joke',  // 0  markers: TODO, FIXME (warning), NOTE (notice)
  '## @machine A',                                                  // 1
  'join TestCharacter center',                                      // 2  command: not counted
  'TestCharacter: Hello! [b]Welcome[/b] to the [i]test[/i] room. #id:greeting', // 3  dialogue: 6 words (fr: 7)
  'The wind blows {variable.test} times.[n]Then it stops.',         // 4  narration: 7 words ({variable} = 1), 2 boxes
  '- Ask about the weather | [if {variable.test} == 1] #id:choice_weather', // 5  choice: 4 words (fr: 3)
  '\tTestCharacter: 天気がいい',                                     // 6  dialogue: 5 CJK letters = 5 words
  'set {variable.test} = 2',                                        // 7  command
  '## @region r',                                                   // 8
  '## @end_region',                                                 // 9
  '## @end_machine',                                                // 10
  '# a TODOS word is not a marker, nor todo',                       // 11 no marker (whole words, case)
  'TestCharacter: first part \\',                                   // 12 continued on the next line (Dialogic): 6 words
  'jump over the fence',                                            // 13
  'TestCharacter: a [img]res://icon.png[/img] b',                   // 14 2 words (the path isn't read)
  '[text_input text="What is your name?" var="variable.test"]',     // 15 a question: 4 words
];
exports.LINES = LINES;

exports.prepare = root => {
  fs.mkdirSync(path.join(root, 'addons', 'blocks'), { recursive: true });
  fs.writeFileSync(path.join(root, 'addons', 'blocks', 'dtl_syntax.json'), JSON.stringify({ comment_tags: {
    machine: { block: 'end_machine' },
    region: { block: 'end_region', show: { style: 'trail' } },
  } }));
  fs.writeFileSync(path.join(root, 'timelines', 'writing.dtl'), LINES.join('\n') + '\n');
};
