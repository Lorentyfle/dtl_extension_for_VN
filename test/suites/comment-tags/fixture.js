// Adds to the copy of test-room (2.6.0, M6): an addon declaring comment tags,
// block tags and a translation tag kind (like a story map), its sheet, and a
// timeline using them right and wrong.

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
    region: { doc: 'A box on the story map.', block: 'end_region', unclosed: 'until_next', above: ['label'],
      args: [{ name: 'id', role: 'id' }, { name: 'title', role: 'string', rest: true, optional: true }], show: { fold: true, outline: true } },
  },
  translation_tags: {
    story_map: {
      doc: 'The label\'s name, description and hints on the story map.',
      word: '^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$',
      above: ['label'],
      new: 'TL_{TIMELINE}_{DISPLAY}',
      new_without_display: 'TL_{TIMELINE}_{RANDOM}',
      subtags: { hint: { key: 'h_{tag}_{id}', key_without_id: 'h_{tag}' } },
      keys: [{ key: '{tag}', doc: 'name', fill: 'display' }, { key: 'd_{tag}', doc: 'description' }],
      sheet: { path: 'res://translations/story_default.csv', tres: 'res://story_map_config.tres', property: 'timeline_translation_sheet' },
      exclude_files: ['res://timelines/npc_*.dtl'],
    },
  },
};

const LINES = [
  '## @region forest The forest',                 // 0  ok (region until the next one / end)
  '## TL_TAGS_START @hint @hint(LOCKED) free text', // 1  ok tag; keys missing from the sheet: h_..._LOCKED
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
  '## TL_TAGS_SECRET',                             // 17
  '## @hide not found yet',                        // 18 hide attached: the label's section (19-21)
  'label secret (Secret)',                         // 19
  'TestCharacter: secret',                         // 20
  'TestCharacter: more secret',                    // 21
  'label final (The Final)',                       // 22 translationTagMissing
  'TestCharacter: end',                            // 23
  '## TL_TAGS_START',                              // 24 translationTag (twice in the project)
  'label again',                                   // 25
  '## @writes Global.hearts 1',                    // 26 commentTagArgument ("=" missing)
  'TestCharacter: x',                              // 27
  '## @machine Never closed',                      // 28 commentTagBlock (never closed)
  'TestCharacter: y',                              // 29
  '## @',                                          // 30 completion
];

exports.LINES = LINES;

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.mkdirSync(at('addons', 'story_map'), { recursive: true });
  fs.writeFileSync(at('addons', 'story_map', 'dtl_syntax.json'), JSON.stringify(SYNTAX, null, 2));
  fs.writeFileSync(at('story_map_config.tres'), '[gd_resource type="Resource" format=3]\n\n[resource]\ntimeline_translation_sheet = "res://translations/story_timelines.csv"\n');
  fs.mkdirSync(at('translations'), { recursive: true });
  fs.writeFileSync(at('translations', 'story_timelines.csv'), 'keys,en,fr\nTL_TAGS_START,The Start,Le début\nd_TL_TAGS_START,,\nh_TL_TAGS_START,Go east,\nTL_TAGS_SECRET,Secret,\nd_TL_TAGS_SECRET,,\n');
  fs.writeFileSync(at('timelines', 'tags.dtl'), LINES.join('\n') + '\n');
  fs.writeFileSync(at('timelines', 'npc_guard.dtl'), 'label talk\nTestCharacter: halt\n'); // excluded: no translationTagMissing
};
