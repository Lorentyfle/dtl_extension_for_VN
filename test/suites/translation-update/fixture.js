// "DTL Reader: Update translations" (2.7.0): the copy of test-room switched to
// one CSV per timeline, inside the translation folder, with a timeline that
// Dialogic's Update goes through first (aaa_tu/ sorts before every other folder).

const fs = require('fs');
const path = require('path');

const LINES = [
  'label tu_start (The Start)',                              // 0  Label -> 29
  'Laripo: Hello there',                                     // 1  Text -> 2a
  'Laripo (happy): Kept line #id:aa',                        // 2  already has an id
  '- Yes | [else="disable" alt_text="Not yet"]',             // 3  Choice -> 2b
  '\tLaripo: Fine.',                                         // 4  Text -> 2c
  '[text_input var="name" placeholder="Your name"]',         // 5  Text Input -> 2d
  'A long \\',                                               // 6  Text over two lines
  'narration',                                               // 7  -> 2e here
  '',                                                        // 8
  'Broken \\',                                               // 9  goes on to an empty line: skipped
  '',                                                        // 10
  '# a comment',                                             // 11 not translatable
  'Copied line #id:aa',                                      // 12 a copied id
  'Empty id #id:',                                           // 13 an empty id: replaced -> 2f
  '',                                                        // 14
];

const CSV = [
  'keys,en,fr',
  'Text/aa/text,Old original,Ligne gardée',
  'Text/zz/text,Deleted line,Ligne supprimée',
  '',
].join('\n');

exports.LINES = LINES;
exports.prepare = root => {
  // This suite's characters are the test room's own: the portrait preview's demo characters (2.8.0) left out.
  for (const demo of ['Antonio.dch', 'Princess.dch']) { fs.rmSync(path.join(root, 'assets', 'dialogic_examples', demo), { force: true }); }
  const projectFile = path.join(root, 'project.godot');
  const text = fs.readFileSync(projectFile, 'utf8');
  fs.writeFileSync(projectFile, text.replace('translation/file_mode=0', 'translation/file_mode=1\ntranslation/save_mode=0\ntranslation/id_counter=40'));
  fs.mkdirSync(path.join(root, 'aaa_tu'), { recursive: true });
  fs.writeFileSync(path.join(root, 'aaa_tu', 'tu_new.dtl'), LINES.join('\n'));
  fs.writeFileSync(path.join(root, 'translations', 'dialogic_tu_new_translation.csv'), CSV);
  // A folder Dialogic never reads.
  fs.mkdirSync(path.join(root, 'ignored'), { recursive: true });
  fs.writeFileSync(path.join(root, 'ignored', '.gdignore'), '');
  fs.writeFileSync(path.join(root, 'ignored', 'hidden.dtl'), 'Laripo: never read\n');
};
