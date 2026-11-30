// -----------------------------------------------------------------------------
// What each key of a Dialogic glossary (.tres) means, for hover and
// suggestions - from Dialogic's Modules/Glossary (glossary_resource.gd,
// subsystem_glossary.gd, glossary_editor.gd).
// -----------------------------------------------------------------------------

/**
 * The properties of the glossary resource itself (`[resource]` section).
 *
 * @type {Record<string, {type: string, value: string, doc: string}>}
 */
const GLOSSARY_RESOURCE_KEYS = {
  'entries': { type: 'Dictionary', value: '{}', doc: 'The glossary\'s entries, by name. A value is either an entry (a dictionary of its fields) or a plain String: an alternative word pointing to the entry it shows (`"MP": "Mana"`) - Dialogic writes those itself from each entry\'s `alternatives`.' },
  'enabled': { type: 'bool', value: 'true', doc: 'Off: none of this glossary\'s entries is shown in the game.' },
  '_translation_id': { type: 'String', value: '""', doc: 'The glossary\'s translation id: its entries\' CSV keys are `Glossary/<this id>/<entry id>/<field>`. Without it, no entry of this glossary is translated. Given by Dialogic\'s Settings > Translation > Update translations.' },
  '_translation_keys': { type: 'Dictionary', value: '{}', doc: 'A lookup table Dialogic fills when it updates translations (a translated word -> its entry). Not meant to be edited by hand.' },
  'script': { type: 'Script', value: 'ExtResource("...")', doc: 'The resource\'s script: Dialogic\'s `glossary_resource.gd` (DialogicGlossary).' },
};

/**
 * The fields of one entry (a dictionary in `entries`).
 *
 * @type {Record<string, {type: string, value: string, doc: string}>}
 */
const GLOSSARY_ENTRY_KEYS = {
  'name': { type: 'String', value: '""', doc: 'The word the entry is shown for in the game\'s text (its key in `entries` is the same name).' },
  'alternatives': { type: 'Array', value: '[]', doc: 'Other words that show the same entry (`["MP", "magic points"]`). Dialogic also stores each one as a plain `"word": "Entry name"` pair in `entries`.' },
  'title': { type: 'String', value: '""', doc: 'The title of the entry\'s popup.' },
  'text': { type: 'String', value: '""', doc: 'The entry\'s main text, in its popup.' },
  'extra': { type: 'String', value: '""', doc: 'Extra information, shown under the text in the popup.' },
  'color': { type: 'Color', value: 'Color(1, 1, 1, 1)', doc: 'The colour of the word in the text and of its popup. Without it: project.godot\'s `dialogic/glossary/default_color`.' },
  'case_sensitive': { type: 'bool', value: 'true', doc: 'Whether the word must be written with the same capitals to be found. Without it: project.godot\'s `dialogic/glossary/default_case_sensitive` (true by default).' },
  'enabled': { type: 'bool', value: 'true', doc: 'Off: this entry is never shown (subsystem_glossary.gd skips it).' },
  '_translation_id': { type: 'String', value: '""', doc: 'The entry\'s translation id: its CSV keys are `Glossary/<glossary id>/<this id>/<field>`. Empty or missing: the entry is never translated (glossary_resource.gd get_property_translation_key). Given by Dialogic\'s Update translations, or DTL Reader\'s quick fix.' },
  'regex_options': { type: 'Dictionary', value: '{}', doc: 'A cache Dialogic builds by itself: the words that find this entry, per language. Not meant to be edited by hand.' },
};

Object.assign(module.exports, {
  GLOSSARY_RESOURCE_KEYS,
  GLOSSARY_ENTRY_KEYS,
});
