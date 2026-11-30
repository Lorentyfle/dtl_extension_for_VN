// Adds to the copy of test-room (2.4.0): a timeline with structure problems,
// and a glossary entry with no translation id.

const fs = require('fs');
const path = require('path');

const STRUCTURE = [
  'if {chapter} == 1:',                // 0  emptyBlock
  'TestCharacter: one',                // 1
  'else:',                             // 2  orphanBranch (a text line before it)
  '\tTestCharacter: two',              // 3
  'if {chapter} == 3:',                // 4
  '\tTestCharacter: three',            // 5
  'else:',                             // 6  ok
  '\tTestCharacter: four',             // 7
  'else:',                             // 8  orphanBranch (after an else)
  '\tTestCharacter: five',             // 9
  'TestCharacter: text',               // 10
  '\t\tTestCharacter: too deep',       // 11 indentJump (under a text line)
  'if {chapter} == 4:',                // 12
  '\t\t\tTestCharacter: three levels', // 13 indentJump (more than one level)
  'label twice',                       // 14
  'label twice',                       // 15 duplicateLabel
  'TestCharacter: a #id:aa1',          // 16
  'TestCharacter: b #id:aa1',          // 17 duplicateTranslationId
  'if {chapter} == 5:',                // 18
  '\tjump twice',                      // 19
  '\tTestCharacter: dead',             // 20 unreachableCode (in a block)
  'TestCharacter: alive',              // 21
  '[wiat time="1"]',                   // 22 unknownShortcode
  '[wait tme="1"]',                    // 23 unknownParameter
  '[wait time="1"] #id:ab2',           // 24 (no patched Dialogic here) swallows 25-26
  'TestCharacter: swallowed',          // 25
  'TestCharacter: swallowed too',      // 26
  '',                                  // 27
  'if {chapter} == 6:',                // 28
  '    TestCharacter: spaces',         // 29 mixedIndent (the first indent is a tab)
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.writeFileSync(at('timelines', 'structure.dtl'), STRUCTURE.join('\n') + '\n');
  // A character with a prefix and a suffix (custom_info), for their hover docs.
  fs.writeFileSync(at('characters', 'Quoted.dch'), [
    '{',
    '&"display_name": "Quoted",',
    '&"custom_info": {',
    '"prefix": "«",',
    '"suffix": "»"',
    '},',
    '&"portraits": {}',
    '}',
  ].join('\n') + '\n');
  // A .tres project.godot lists as a glossary by mistake, but that is NOT a
  // DialogicGlossary: it must be left alone (no language, no docs).
  fs.writeFileSync(at('glossaries', 'not_a_glossary.tres'), '[gd_resource type="Resource" format=3]\n\n[resource]\nentries = {\n"Fake": {\n"text": "x"\n}\n}\n');
  const projectPath = at('project.godot');
  const projectText = fs.readFileSync(projectPath, 'utf8');
  const listed = 'glossary/glossary_files=["res://glossaries/world_glossary.tres"]';
  if (!projectText.includes(listed)) { throw new Error('test-room project.godot changed: update this fixture'); }
  fs.writeFileSync(projectPath, projectText.replace(listed, 'glossary/glossary_files=["res://glossaries/world_glossary.tres", "res://glossaries/not_a_glossary.tres"]'));
  // A glossary entry added by hand, with no _translation_id.
  const glossaryPath = at('glossaries', 'world_glossary.tres');
  const glossary = fs.readFileSync(glossaryPath, 'utf8');
  const eol = glossary.includes('\r\n') ? '\r\n' : '\n';
  const anchor = `"MP": "Mana",${eol}`;
  if (!glossary.includes(anchor)) { throw new Error('test-room glossary changed: update this fixture'); }
  fs.writeFileSync(glossaryPath, glossary.replace(anchor, `${anchor}"Rune": {${eol}"alternatives": [],${eol}"name": "Rune",${eol}"text": "A carved sign.",${eol}"title": "Rune"${eol}},${eol}`));
};
