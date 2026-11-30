// Adds to the copy of test-room: timelines whose lines Dialogic reads
// differently from how they look (2.4.0): text read as an event, a "#" in the
// middle of a command, shortcode values without quotes.

const fs = require('fs');
const path = require('path');

/** Each line's expected diagnostic is in the index.js table, by line number. */
const READ_AS_EVENT = [
  'settle down, she said.',          // 0  set
  'done.',                           // 1  do
  'elsewhere, nothing moved.',       // 2  else
  'TestCharacter: what was that?',   // 3  ok (speaker)
  '- Hello, she whispered.',         // 4  lone dash: a choice
  'TestCharacter: ok',               // 5  ok
  '#1 fan of the show',              // 6  comment
  'if only I knew',                  // 7  if without ":"
  'Settle down.',                    // 8  ok (capital)
  'set {chapter} = 2',               // 9  ok
  'do Global.apply_tint()',          // 10 ok
  'Question?',                       // 11 ok
  '- Yes',                           // 12 ok (a real choice: two options)
  '\tTestCharacter: yes',            // 13 ok
  '- No',                            // 14 ok
  'dorian: hi',                      // 15 a speaker read as `do`
];

const INLINE_COMMENT = [
  'set {chapter} = 1 # first chapter',   // 0 inlineComment
  'TestCharacter: I am #1 here',         // 1 ok: text shows the #
  'label start #id:3f',                  // 2 ok: translation id
  'join TestCharacter center # enters',  // 3 inlineComment
  'if {chapter} == 1:',                  // 4
  '\tTestCharacter: one',                // 5
  'elif {chapter} == 2: # second',       // 6 inlineComment: the fix moves it INTO the block
  '\tTestCharacter: two',                // 7
  'else: # otherwise',                   // 8 ok: Dialogic ignores the rest of an else line
  '\tTestCharacter: other',              // 9
  'label Chapter #1',                    // 10 ok: "#1" is part of the label name
];

const UNQUOTED = [
  '[wait time=1.5]',                         // 0 unquotedValue
  '[wait time="1.5"]',                       // 1 ok
  'join TestCharacter center [animation=Bounce]', // 2 unquotedValue
  '- Pick me [if {chapter} == 1]',           // 3 ok: a condition
  '- Or me | [else=hide]',                   // 4 unquotedValue (after |)
  'TestCharacter: wait[pause=1] here',       // 5 ok: a text effect, not a shortcode
  '- [color=red]Attack[/color]',             // 6 ok: BBCode in a choice's text
  '- Go | [else=disable]',                   // 7 unquotedValue
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.writeFileSync(at('timelines', 'read_as_event.dtl'), READ_AS_EVENT.join('\n') + '\n');
  fs.writeFileSync(at('timelines', 'inline_comment.dtl'), INLINE_COMMENT.join('\n') + '\n');
  fs.writeFileSync(at('timelines', 'unquoted.dtl'), UNQUOTED.join('\n') + '\n');
};
