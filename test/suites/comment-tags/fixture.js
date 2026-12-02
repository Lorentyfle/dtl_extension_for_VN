// Adds to the copy of test-room (2.6.0, M6): an addon declaring comment tags
// and block tags, and a timeline using them right and wrong.

const fs = require('fs');
const path = require('path');

const SYNTAX = {
  comment_tags: {
    hint: { doc: 'A hint shown on the story map while this is locked.', above: ['label', 'choice', 'if'], args: [{ name: 'text', role: 'string', rest: true }] },
    minor: { doc: 'A minor label section: drawn in the full view only.', above: ['label'] },
    machine: { doc: 'A group of variables used together as one mechanism.', block: 'end_machine', unclosed: 'error',
      args: [{ name: 'name', role: 'string', rest: true }], show: { fold: true, outline: true, gutter: '#B48EFF', background: '#7f5af012' } },
    output: { doc: 'The machine\'s result.', inside: 'machine', args: [{ name: 'variable', role: 'variable' }] },
    writes: { doc: 'A game action may set the variable to these values.', args: [{ name: 'variable', role: 'variable' }, { name: 'values', role: 'string', after: '=', rest: true }] },
    hide: { doc: 'Kept out of the main story.', block: 'end_hide', unclosed: 'attached', args: [{ name: 'reason', role: 'string', rest: true, optional: true }], show: { fold: true, faded: true } },
    toggle: { doc: 'Opens and closes itself.', block: 'toggle' },
    region: { doc: 'A box on the story map.', block: 'end_region', unclosed: 'until_next', above: ['label'],
      args: [{ name: 'id', role: 'id' }, { name: 'title', role: 'string', rest: true, optional: true }], show: { fold: true, outline: true } },
  },
};

const LINES = [
  '## @region forest The forest',                 // 0  ok (region until the next one / end)
  '## a plain doc comment',                       // 1  not a tag
  'label start (The Start)',                       // 2
  'TestCharacter: hi',                             // 3
  '## @minor',                                     // 4  commentTagPlacement (above a text line)
  'TestCharacter: there',                          // 5
  '## @machine Who appears',                       // 6  block 6-9
  '## @output Global.hearts',                      // 7  ok inside
  'set {Global.hearts} = 1',                       // 8
  '## @end_machine',                               // 9
  '## @output Global.hearts',                      // 10 commentTagPlacement (outside a machine)
  '## @writes Global.hearts = 0, 1',               // 11 ok
  'set {Global.hearts} = 2',                       // 12
  '## @writes Global.nope = 1',                    // 13 commentTagArgument (unknown variable)
  '## @end_region',                                // 14 ok, closes the region
  '## @end_region',                                // 15 commentTagBlock (closes nothing)
  '## @frobnicate',                                // 16 commentTagUnknown
  '## another plain comment',                      // 17
  '## @hide not found yet',                        // 18 hide attached: the label's section (19-21)
  'label secret (Secret)',                         // 19
  'TestCharacter: secret',                         // 20
  'TestCharacter: more secret',                    // 21
  'label final (The Final)',                       // 22
  'TestCharacter: end',                            // 23
  '## a third plain comment',                      // 24
  'label again',                                   // 25
  '## @writes Global.hearts 1',                    // 26 commentTagArgument ("=" missing)
  'TestCharacter: x',                              // 27
  '## @machine Never closed',                      // 28 commentTagBlock (never closed)
  'TestCharacter: y',                              // 29
  '## @',                                          // 30 completion
];

exports.LINES = LINES;

// The review's cases (2.6.0 M6 review).
const LINES2 = [
  '## @region a',                    // 0  region a: 0-4 (ends at the region c of its own indentation)
  'label a (A)',                     // 1
  '    ## @region b',                // 2  region b: 2-4, inside a
  '    label b (B)',                 // 3
  '    TestCharacter: y',            // 4
  '## @region c',                    // 5  region c: 5-end, a sibling of a
  'label c (C)',                     // 6
  'if {variable.test} == 1:',        // 7
  '    ## @hint Go east',            // 8  ok: documents the if branch (dtl_parser.gd inner_doc)
  '    TestCharacter: z',            // 9
  '## @hint Not here',               // 10 commentTagPlacement: above an elif (the story map ignores it)
  'elif {variable.test} == 2:',      // 11
  '    TestCharacter: w',            // 12
  '##  @minor',                      // 13 two spaces: still a tag (placement: above a text line)
  'TestCharacter: v',                // 14
  '## @toggle',                      // 15 toggle: 15-17
  'TestCharacter: u',                // 16
  '## @toggle',                      // 17
  'label folded',                    // 18 its section folds (18-20) though its first line is indented
  '    # a comment',                 // 19
  'TestCharacter: t',                // 20
  '#region Plain',                   // 21 Godot's spelling keeps the built-in region (the addon's needs an id): no problem
  'TestCharacter: s',                // 22
  '#endregion',                      // 23
  '## @region ch9 The End',          // 24 the addon's region (id + title)
  'label ch9 (End)',                 // 25
  '## @end_region ch9',              // 26 an addon end tag repeating its id: no name check
];
exports.LINES2 = LINES2;

// 2.7.0: an addon block tag closed with the other spelling (endmachine for end_machine).
const LINES3 = [
  '## @machine Lenient',     // 0  0-3
  '## @output Global.hearts', // 1 inside the machine
  'set {Global.hearts} = 1', // 2
  '## @endmachine',          // 3  closes it
  '## @hide',                // 4  4-6
  'TestCharacter: h',        // 5
  '## @endhide',             // 6
];
exports.LINES3 = LINES3;

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.mkdirSync(at('addons', 'story_map'), { recursive: true });
  fs.writeFileSync(at('addons', 'story_map', 'dtl_syntax.json'), JSON.stringify(SYNTAX, null, 2));
  fs.writeFileSync(at('timelines', 'tags.dtl'), LINES.join('\n') + '\n');
  fs.writeFileSync(at('timelines', 'review.dtl'), LINES2.join('\n') + '\n');
  fs.writeFileSync(at('timelines', 'lenient.dtl'), LINES3.join('\n') + '\n');
};
