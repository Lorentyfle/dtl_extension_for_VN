// 2.8.0: characters to add portraits to.
const fs = require('fs');
const path = require('path');

// A character with portraits, one of them in a group.
const GROUPED = [
  '{',
  '&"display_name": "Grouped",',
  '&"default_portrait": "Default",',
  '&"portraits": {',
  '&"Default": {',
  '&"mirror": false,',
  '&"offset": Vector2(0, 0),',
  '&"scale": 1.0',
  '},',
  '&"Faces/Happy": {',
  '&"mirror": false,',
  '&"offset": Vector2(0, 0),',
  '&"scale": 1.0',
  '}',
  '}',
  '}',
  '',
].join('\n');

// A character without portraits nor default_portrait.
const BARE = ['{', '&"display_name": "Bare"', '}', ''].join('\n');

exports.GROUPED = GROUPED;
exports.BARE = BARE;

exports.prepare = root => {
  fs.writeFileSync(path.join(root, 'characters', 'Grouped.dch'), GROUPED);
  fs.writeFileSync(path.join(root, 'characters', 'Bare.dch'), BARE);
  // Dialogic's own test character (Tests/Resources/unit_test_character.dch): no portraits, plain "keys".
  fs.copyFileSync(path.join(__dirname, 'unit_test_character.dch'), path.join(root, 'characters', 'unit_test_character.dch'));
  // Dialogic's Layered Portrait preset, where Dialogic keeps it.
  const preset = path.join(root, 'addons', 'dialogic', 'Modules', 'LayeredPortrait');
  fs.mkdirSync(preset, { recursive: true });
  for (const file of ['layered_portrait.tscn', 'custom_layered_portrait.gd', 'layered_portrait.gd']) {
    fs.copyFileSync(path.join(__dirname, 'dialogic_preset', file), path.join(preset, file));
  }
};
