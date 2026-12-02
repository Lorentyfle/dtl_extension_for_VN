// Adds to the copy of test-room (2.6.0): the built-in regions, in both
// spellings (## @region / #region), with no addon declaring a region.

const fs = require('fs');
const path = require('path');

const LINES = [
  '## @region Market day',                 // 0  region 0-8
  'TestCharacter: Fresh bread!',           // 1
  '#region Stalls',                        // 2  Godot's spelling, nested: 2-5
  'TestCharacter: Apples here.',           // 3
  'TestCharacter: Pears there.',           // 4
  '#endregion Stalls',                     // 5  ok: the right name
  'if {variable.test} == 1:',              // 6
  '\tTestCharacter: One.',                 // 7
  '## @end_region Market',                 // 8  regionBlock: names another region ("Market day" is open)
  'TestCharacter: After.',                 // 9
  '## @region Quiet',                      // 10 region 10-14
  'if {variable.test} == 2:',              // 11
  '\tTestCharacter: Two.',                 // 12
  '# a comment',                           // 13 a plain comment line: not reported here
  '#endregion',                            // 14 commentTagPlacement: cuts the else below off from its if
  'else:',                                 // 15
  '\tTestCharacter: Other.',               // 16
  '## @end_region',                        // 17 regionBlock: closes nothing
  '#region Never closed',                  // 18 regionBlock: never closed
  'TestCharacter: Last.',                  // 19
  '#',                                     // 20 completion: region, endregion Never closed
  '## @',                                  // 21 completion: end_region Never closed
];
exports.LINES = LINES;

// 2.7.0: every closing spelling closes a region.
const CLOSINGS = [
  '## @region A',            // 0  0-2
  'TestCharacter: a',        // 1
  '#end_region',             // 2
  '## @region B',            // 3  3-5
  'TestCharacter: b',        // 4
  '## @endregion B',         // 5
  '#region C',               // 6  6-8
  'TestCharacter: c',        // 7
  '## @endregion',           // 8
  '#region D',               // 9  9-11
  'TestCharacter: d',        // 10
  '#endregion D',            // 11
  '#end_region',             // 12 regionBlock: closes nothing (says "#end_region")
  '#region E',               // 13 regionBlock: never closed (underlined "#region" only)
  '#end_',                   // 14 completion: endregion E (a plain comment line until written)
  '## @chapter 2',           // 15 commentTagUndeclared (hint): no dtl_syntax.json describes any tag
];
exports.CLOSINGS = CLOSINGS;

exports.prepare = root => {
  fs.writeFileSync(path.join(root, 'timelines', 'regions.dtl'), LINES.join('\n') + '\n');
  fs.writeFileSync(path.join(root, 'timelines', 'closings.dtl'), CLOSINGS.join('\n') + '\n');
};
