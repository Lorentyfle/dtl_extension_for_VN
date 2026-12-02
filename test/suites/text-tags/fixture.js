// Adds to the copy of test-room (2.6.0, issue #3): the project's own in-text
// tags - a Dialogic text effect and modifier of its indexer, a RichTextEffect,
// an addon's text_tags - and one the reader can't know.

const fs = require('fs');
const path = require('path');

const LINES = [
  'TestCharacter: Hi [shake] there.',              // 0 ok: the project's text effect
  'TestCharacter: A [wave=2] line.',               // 1 ok: its text modifier
  'TestCharacter: It [ghost]floats.',              // 2 unclosedBBCode: a RichTextEffect needs [/ghost]
  'TestCharacter: It [ghost]floats[/ghost].',      // 3 ok
  'TestCharacter: A [clue] here.',                 // 4 ok: an addon's text_tags
  'TestCharacter: A [mystery] tag.',               // 5 unclosedBBCode, quick fix: treat it as a custom tag
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.mkdirSync(at('addons', 'dialogic_additions', 'Effects'), { recursive: true });
  fs.writeFileSync(at('addons', 'dialogic_additions', 'Effects', 'index.gd'), [
    '@tool',
    'extends DialogicIndexer',
    '',
    'func _get_text_effects() -> Array[Dictionary]:',
    "\treturn [{'command':'shake', 'subsystem':'Effects', 'method':'effect_shake', 'arg':true}]",
    '',
    'func _get_text_modifiers() -> Array[Dictionary]:',
    "\treturn [{'subsystem':'Effects', 'method':'modifier_wave', 'command':'wave', 'mode':-1}]",
  ].join('\n') + '\n');
  fs.writeFileSync(at('scripts', 'ghost_effect.gd'), "@tool\nextends RichTextEffect\nclass_name GhostEffect\n\nvar bbcode := 'ghost'\n");
  fs.mkdirSync(at('addons', 'clues'), { recursive: true });
  fs.writeFileSync(at('addons', 'clues', 'dtl_syntax.json'), JSON.stringify({ text_tags: { clue: { doc: 'Marks a clue the player can note.' } } }));
  fs.writeFileSync(at('timelines', 'tags_in_text.dtl'), LINES.join('\n') + '\n');
};
