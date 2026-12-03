// Adds to the copy of test-room (2.4.0): a custom LINE event described by its
// script's ## @dtl_ tags (id_audio), an addon dtl_syntax.json (it completes
// id_audio and gives roles to [screen_shake]'s parameters), the project's ids
// file, and a timeline using them.

const fs = require('fs');
const path = require('path');

const EVENT = [
  '@tool',
  'extends DialogicEvent',
  '',
  '## A fake line event: plays an OST by its id (there is no Dialogic here).',
  '## @dtl_line id_audio {channel} {id} [options]',
  '## @dtl_role channel kind',
  '## @dtl_role id id',
  '',
  '## The audio channel.',
  '@export var channel_name := "music"',
  '## The OST\'s id.',
  '@export var music_id := ""',
  '## Fade-in length, in seconds.',
  '@export var fade_length: float = 0.0',
  '## Volume in dB.',
  '@export var volume: float = 0.0',
  '',
  'func _init() -> void:',
  '\tevent_name = "Audio by id"',
  '\tevent_description = "Plays an OST of the IDs tab by its id."',
  '',
  'func get_shortcode_parameters() -> Dictionary:',
  '\treturn {',
  '\t\t"channel": {"property": "channel_name", "default": "music"},',
  '\t\t"id": {"property": "music_id", "default": ""},',
  '\t\t"fade": {"property": "fade_length", "default": 0.0},',
  '\t\t"volume": {"property": "volume", "default": 0.0},',
  '\t}',
];

const SYNTAX = {
  events: {
    id_audio: {
      line: 'id_audio {channel} {id} [options]',
      values: { id: { ids: 'id_audio.id', extra: ['-'] } },
      docs: { id: 'The OST id (from the dtl_syntax.json).' },
    },
    screen_shake: { roles: { mode: 'machine', label: 'label' } },
    mus: { line: 'mus {a} {b?}' },                                   // no [options]: a "[" must not hang the reader
    greet: { line: 'greet {who}', roles: { who: 'character' } },     // a character part
    audio: { line: 'audio {a}' },                                    // a built-in keyword: ignored
  },
  roles: { machine: { color: '#B48EFF', like: 'tag' } },
  comment_tags: { machine: { block: 'end_machine', doc: 'A machine.' } },
};

const TIMELINE = [
  'id_audio music cognito',                              // 0 ok
  'id_audio music cognitoo',                             // 1 unknownId
  'id_audio music',                                      // 2 lineEventSyntax
  'id_audio music - [fade="2"]',                         // 3 ok (stop)
  'id_audio music lost_in_jazz [fade="1" volume="-3"]',  // 4 ok
  '[screen_shake mode="wild" label="start"]',            // 5 roles
  'id_audio ',                                           // 6 completion: channels
  'id_audio music ',                                     // 7 completion: ids
  'id_audio music cognito [',                            // 8 completion: options
  'id_au',                                               // 9 completion: the keyword
  'mus a [x]',                                           // 10 no hang, no problem
  'greet TestCharacter',                                 // 11 ok
  'greet Nobody',                                        // 12 unknownCharacter
  'audio music "res://assets/bg.png"',                   // 13 still Dialogic's audio
  'musical chairs, everyone.',                           // 14 text, not the mus event
];

exports.prepare = root => {
  const at = (...parts) => path.join(root, ...parts);
  fs.mkdirSync(at('addons', 'dialogic_additions', 'IdAudio'), { recursive: true });
  fs.writeFileSync(at('addons', 'dialogic_additions', 'IdAudio', 'event_id_audio.gd'), EVENT.join('\n') + '\n');
  // 2.7.0: an extension's own dtl_syntax.json, next to its script (in Dialogic's extensions folder).
  fs.writeFileSync(at('addons', 'dialogic_additions', 'IdAudio', 'dtl_syntax.json'), JSON.stringify({ text_tags: { from_extension: { doc: 'Declared by the extension\'s own dtl_syntax.json.' } } }));
  fs.mkdirSync(at('addons', 'my_addon'), { recursive: true });
  fs.writeFileSync(at('addons', 'my_addon', 'dtl_syntax.json'), JSON.stringify(SYNTAX, null, '\t'));
  fs.mkdirSync(at('dialogic'), { recursive: true });
  fs.writeFileSync(at('dialogic', 'ids.json'), JSON.stringify({
    values: { 'id_audio.id': ['cognito', 'lost_in_jazz'] },
    titles: { 'id_audio.id': { cognito: 'Cognito' } },
  }));
  fs.writeFileSync(at('timelines', 'line_events.dtl'), TIMELINE.join('\n') + '\n');
};
