// -----------------------------------------------------------------------------
// UPDATE TRANSLATIONS (2.7.0, M6b): glossaries, character names, and the
// erase Dialogic does first when the translation settings changed. Pure, like
// update-core.js. Each file is changed in place (an id added, an entry added),
// where Dialogic re-saves it whole (ResourceSaver.save()).
//
// Mirrors settings_translation.gd _handle_glossary_translation(),
// _handle_character_names(), erase_translations() and csv_file.gd
// collect_lines_from_glossary(), add_translation_keys_to_glossary(),
// collect_lines_from_characters().
// -----------------------------------------------------------------------------

const variant = require('../godot/variant-text');
const dialogicLines = require('../timeline/dialogic-lines');

const strip = text => text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
const pathJoin = (base, name) => (base.endsWith('/') ? base + name : `${base}/${name}`);
const baseDir = resPath => {
  const at = resPath.lastIndexOf('/');
  const dir = resPath.slice(0, at);
  return dir.endsWith(':/') ? `${dir}/` : dir; // res://x.tres -> res://
};

const GLOSSARY_CSV_NAME = 'dialogic_glossary_translations.csv';
const CHARACTER_CSV_NAME = 'dialogic_character_translations.csv';

/** The CSV of a glossary (the per-project one takes the first glossary's folder). */
function glossaryCsvPathOf(glossaryResPath, settings, firstGlossaryResPath) {
  const perProject = settings.fileMode !== 1;
  const name = perProject ? GLOSSARY_CSV_NAME : `dialogic_${glossaryResPath.replace(/\.tres$/, '').split('/').pop()}_translation.csv`;
  const dir = settings.saveMode === 0 ? settings.folder : baseDir(perProject ? firstGlossaryResPath : glossaryResPath);
  return pathJoin(dir, name);
}

/** The character CSV: always in the translation folder. */
const characterCsvPath = settings => pathJoin(settings.folder, CHARACTER_CSV_NAME);

/** A value that is an Array ([..] or Array[String]([..])): its strings; null for anything else (Dialogic's `is Array`: a PackedStringArray is not). */
function arrayStrings(node, text) {
  if (!node) { return null; }
  if (node.kind === 'array' || (node.kind === 'call' && node.name === 'Array')) { return variant.stringItems(node, text); }
  return null;
}

const hexId = counter => counter.toString(16);

// =============================================================================
// CHARACTERS (.dch: var_to_str(inst_to_dict(character)))
// =============================================================================

/** @param {string} text */
function readCharacter(text) {
  const root = variant.parseVariant(text, text.startsWith('﻿') ? 1 : 0);
  if (root.kind !== 'dict') { throw new Error('not a character dictionary'); }
  const idEntry = variant.dictEntry(root, '_translation_id');
  const nameEntry = variant.dictEntry(root, 'display_name');
  const nicknamesEntry = variant.dictEntry(root, 'nicknames');
  return {
    root,
    idEntry,
    id: idEntry && idEntry.value.kind === 'string' ? idEntry.value.value : '',
    displayName: nameEntry && nameEntry.value.kind === 'string' ? nameEntry.value.value : '',
    // nicknames is a typed Array property: a PackedStringArray in the file becomes one on load.
    nicknames: (nicknamesEntry && (arrayStrings(nicknamesEntry.value, text)
      || (nicknamesEntry.value.kind === 'call' && nicknamesEntry.value.name === 'PackedStringArray' ? variant.stringItems(nicknamesEntry.value, text) : null))) || [],
  };
}

/** The character file with its _translation_id set (replaced, or added after its names). */
function withCharacterId(text, character, id) {
  if (character.idEntry) { return variant.applyTextEdits(text, [{ start: character.idEntry.value.start, end: character.idEntry.value.end, text: variant.quote(id) }]); }
  const root = character.root;
  if (root.entries.length === 0) { return variant.applyTextEdits(text, [{ start: root.start, end: root.end, text: `{\n&"_translation_id": ${variant.quote(id)}\n}` }]); }
  const anchor = variant.dictEntry(root, 'nicknames') || variant.dictEntry(root, 'display_name') || root.entries[root.entries.length - 1];
  const prefix = anchor.key.kind === 'string' && anchor.key.stringName ? '&' : '';
  return variant.applyTextEdits(text, [{ start: anchor.value.end, end: anchor.value.end, text: `,\n${prefix}"_translation_id": ${variant.quote(id)}` }]);
}

/**
 * Every character's id (new ones from the counter, in Dialogic's order) and
 * the rows of the character CSV (collect_lines_from_characters()).
 *
 * @param {{resPath: string, text: string}[]} characters - in Dialogic's order
 * @param {number} counter
 * @param {boolean} addSeparator
 */
function collectCharacters(characters, counter, addSeparator) {
  const byId = new Map(); // all_characters: a second character with the same id takes the first one's place
  const plans = [];
  const skipped = [];
  for (const file of characters) {
    let character;
    try { character = readCharacter(file.text); } catch (error) { skipped.push({ resPath: file.resPath, reason: error.message }); continue; }
    let id = character.id;
    let newText = null;
    if (!id) {
      counter++;
      id = hexId(counter);
      newText = withCharacterId(file.text, character, id);
    }
    byId.set(id, { ...character, resPath: file.resPath });
    plans.push({ resPath: file.resPath, id, newId: newText !== null, text: newText });
  }
  const rows = [];
  for (const [id, character] of byId) {
    rows.push([`Character/${id}/name`, character.displayName]);
    if (character.nicknames.length > 0) { rows.push([`Character/${id}/nicknames`, character.nicknames.join(',')]); }
    if (addSeparator) { rows.push(['', '']); }
  }
  const duplicates = plans.filter(plan => plans.filter(other => other.id === plan.id).length > 1).map(plan => plan.resPath);
  return { plans, rows, counter, skipped, duplicates };
}

// =============================================================================
// GLOSSARIES (.tres: entries, _translation_id, _translation_keys)
// =============================================================================

/** glossary_resource.gd's order of an entry's rows (_sort_glossary_entry_property_keys, a stable sort for so few keys). */
const ENTRY_ORDER = { name: 0, alternatives: 1, text: 2, extra: 3 };

/**
 * A glossary's new ids and rows (collect_lines_from_glossary()), and the
 * edits giving it its ids and the `Glossary/...` alias entries.
 *
 * @param {string} text - the .tres
 * @param {number} counter
 * @param {boolean} addSeparator
 */
function collectGlossary(text, counter, addSeparator) {
  const resource = variant.resourceProperties(text);
  if (!resource) { throw new Error('no [resource] section'); }
  const entriesProperty = resource.properties.get('entries');
  const entries = entriesProperty && entriesProperty.value.kind === 'dict' ? entriesProperty.value : null;
  const idProperty = resource.properties.get('_translation_id');
  let glossaryId = idProperty && idProperty.value.kind === 'string' ? idProperty.value.value : '';
  const hadGlossaryId = !!glossaryId;
  const rows = [];
  const edits = [];
  const newIds = [];
  const skipped = [];
  const aliases = new Map(); // csv key -> entry name, in the order Dialogic sets them
  const givenIds = new Map(); // entry dictionary start -> the id given to it in this update
  const isPlainString = node => node && node.kind === 'string' && !node.stringName; // `is String` (a StringName is not)
  for (const entry of entries ? entries.entries : []) {
    if (entry.value.kind !== 'dict') { continue; } // an alias ("MP": "Mana")
    const nameEntry = variant.dictEntry(entry.value, 'name');
    if (!nameEntry || nameEntry.value.kind !== 'string') {
      // glossary_entry["name"] fails in Dialogic: its update stops there.
      throw new Error(`its entry ${entry.key.kind === 'string' ? `"${entry.key.value}"` : ''} has no "name" (Dialogic's own update stops on it)`);
    }
    const name = nameEntry.value.value;
    if (!glossaryId) {
      counter++;
      glossaryId = hexId(counter);
      newIds.push({ what: 'the glossary', id: glossaryId });
    }
    // get_set_glossary_entry_translation_id(name) works on get_entry(name): the entry the NAME
    // leads to (through an alias), which is not always this one; none: a throwaway {}.
    const byName = variant.dictEntry(entries, name);
    const target = !byName ? null
      : byName.value.kind === 'dict' ? byName.value
        : byName.value.kind === 'string' ? ((variant.dictEntry(entries, byName.value.value) || {}).value || null)
          : null;
    const targetDict = target && target.kind === 'dict' ? target : null;
    const idEntry = targetDict ? variant.dictEntry(targetDict, '_translation_id') : null;
    let entryId = targetDict && givenIds.has(targetDict.start) ? givenIds.get(targetDict.start)
      : idEntry && idEntry.value.kind === 'string' ? idEntry.value.value : '';
    if (!entryId) {
      counter++;
      entryId = hexId(counter);
      newIds.push({ what: `"${name}"${targetDict ? '' : ' (its name leads to no entry: Dialogic gives it a new id at every update)'}`, id: entryId });
      if (targetDict) {
        givenIds.set(targetDict.start, entryId);
        edits.push(idEntry ? { start: idEntry.value.start, end: idEntry.value.end, text: variant.quote(entryId) } : variant.appendToDict(text, targetDict, [`"_translation_id": ${variant.quote(entryId)}`]));
      }
    }
    const keys = entry.value.entries.filter(item => item.key.kind === 'string')
      .map((item, index) => ({ item, index, order: Object.prototype.hasOwnProperty.call(ENTRY_ORDER, item.key.value) ? ENTRY_ORDER[item.key.value] : 100 }))
      .sort((a, b) => a.order - b.order || a.index - b.index);
    for (const { item } of keys) {
      const key = item.key.value;
      if (key.startsWith('_')) { continue; }
      const list = arrayStrings(item.value, text);
      let value;
      if (list !== null) { value = list.join(' ,'); } // Dialogic's own " ," separator
      else if (isPlainString(item.value) && item.value.value !== '') { value = item.value.value; }
      else { continue; }
      const csvKey = `Glossary/${glossaryId}/${entryId}/${key}`;
      if (key === 'name' || key === 'alternatives') { aliases.set(csvKey, name); }
      rows.push([csvKey, value]);
    }
    if (addSeparator) { rows.push(['', '']); }
  }
  // The alias entries: replaced when there, else added at the end.
  const toAdd = [];
  for (const [key, name] of aliases) {
    const existing = variant.dictEntry(entries, key);
    if (existing) {
      if (!(existing.value.kind === 'string' && existing.value.value === name)) { edits.push({ start: existing.value.start, end: existing.value.end, text: variant.quote(name) }); }
    } else {
      toAdd.push(`${variant.quote(key)}: ${variant.quote(name)}`);
    }
  }
  if (toAdd.length > 0) { edits.push(variant.appendToDict(text, entries, toAdd)); }
  return { resource, glossaryId, hadGlossaryId, rows, edits, newIds, skipped, aliasesAdded: toAdd.length, counter };
}

/**
 * _translation_keys (add_translation_keys_to_glossary()): each name and
 * alternative, original and translated, -> its CSV key; from the rows
 * collected, then the CSV's old rows.
 *
 * @param {string} glossaryId
 * @param {string[][]} lines - the rows collected in this CSV so far
 * @param {Iterable<string[]>} oldRows - the CSV's old rows (old_lines.values())
 * @returns {Map<string, string>}
 */
function glossaryTranslationKeys(glossaryId, lines, oldRows) {
  const prefix = pathJoin('Glossary', glossaryId);
  const keys = new Map();
  const add = rows => {
    for (const row of rows) {
      if (!row || row.length === 0) { continue; }
      const key = row[0];
      if (!key.startsWith(prefix)) { continue; }
      const type = key.endsWith('name') ? 'string' : key.endsWith('alternatives') ? 'array' : null;
      if (!type) { continue; }
      let values = [];
      for (let column = 1; column < row.length; column++) {
        if (!row[column]) { continue; }
        if (type === 'string') { values = [row[column]]; } else { values.push(...row[column].split(',')); }
      }
      for (const value of values) { keys.set(strip(value), key); }
    }
  };
  add(lines);
  add(oldRows);
  return keys;
}

/** The .tres with a property set (replaced, or added at the end of [resource]). */
function propertyEdit(text, resource, name, valueText) {
  const property = resource.properties.get(name);
  if (property) { return { start: property.value.start, end: property.value.end, text: valueText }; }
  const end = text.length;
  const newline = text.endsWith('\n') ? '' : '\n';
  return { start: end, end, text: `${newline}${name} = ${valueText}\n` };
}

/** A string -> string dictionary as Godot writes it in a .tres. */
const dictText = map => (map.size === 0 ? '{}' : `{\n${[...map].map(([key, value]) => `${variant.quote(key)}: ${variant.quote(value)}`).join(',\n')}\n}`);

/**
 * The glossary's new text: its ids, alias entries and _translation_keys.
 *
 * @param {string} text
 * @param {ReturnType<typeof collectGlossary>} collected
 * @param {Map<string, string>} translationKeys
 */
function glossaryText(text, collected, translationKeys) {
  const edits = [...collected.edits];
  const appends = [];
  if (!collected.hadGlossaryId && collected.glossaryId) { appends.push(propertyEdit(text, collected.resource, '_translation_id', variant.quote(collected.glossaryId))); }
  const keysProperty = collected.resource.properties.get('_translation_keys');
  const keysText = dictText(translationKeys);
  if (!keysProperty || text.slice(keysProperty.value.start, keysProperty.value.end) !== keysText) { appends.push(propertyEdit(text, collected.resource, '_translation_keys', keysText)); }
  // Two properties added at the end: one edit, in Dialogic's property order.
  const atEnd = appends.filter(edit => edit.start === text.length);
  const inPlace = appends.filter(edit => edit.start !== text.length);
  if (atEnd.length > 0) { inPlace.push({ start: text.length, end: text.length, text: atEnd.map((edit, index) => (index === 0 ? edit.text : edit.text.replace(/^\n/, ''))).join('') }); }
  return variant.applyTextEdits(text, [...edits, ...inPlace]);
}

// =============================================================================
// ERASE (erase_translations(), when the settings changed and dialogicLike is on)
// =============================================================================

/**
 * A timeline without its translatable events' ids (remove_translation_id()).
 *
 * @param {string} text
 * @param {{isShortcode: (stripped: string) => boolean, idClosesShortcodes: boolean}} options
 * @returns {{text: string, removed: number}}
 */
function eraseTimelineIds(text, options) {
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const lines = text.slice(bom.length).split('\n');
  let removed = 0;
  dialogicLines.forEachEventStart(lines, event => {
    const bracket = event.isShortcode ? (/^\[([A-Za-z_][A-Za-z0-9_]*)/.exec(event.stripped) || [])[1] : null;
    const translatable = event.claim ? ['choice', 'label'].includes(event.claim.event) : bracket ? bracket === 'text_input' : true;
    if (!translatable) { return; }
    for (let line = event.line; line <= event.endLine; line++) {
      if (lines[line].includes('#id:')) {
        const cr = lines[line].endsWith('\r') ? '\r' : '';
        lines[line] = lines[line].slice(0, lines[line].length - cr.length).replace(/[ \t]*#id:.*$/, '') + cr;
        removed++;
        break;
      }
    }
  }, { isShortcode: options.isShortcode, idClosesShortcodes: options.idClosesShortcodes });
  return { text: bom + lines.join('\n'), removed };
}

/** A glossary without ids, alias `Glossary/...` entries or translation keys. */
function eraseGlossary(text) {
  const resource = variant.resourceProperties(text);
  if (!resource) { throw new Error('no [resource] section'); }
  const edits = [];
  const entriesProperty = resource.properties.get('entries');
  const entries = entriesProperty && entriesProperty.value.kind === 'dict' ? entriesProperty.value : null;
  if (entries) {
    const remove = entries.entries.map(entry => entry.key.kind === 'string' && entry.key.value.startsWith('Glossary/'));
    if (remove.length > 0 && remove.every(Boolean)) {
      edits.push({ start: entries.start, end: entries.end, text: '{}' });
    } else {
      const firstKept = remove.indexOf(false);
      entries.entries.forEach((entry, index) => {
        if (remove[index]) {
          edits.push(index < firstKept
            ? { start: entry.key.start, end: entries.entries[index + 1].key.start, text: '' }
            : { start: entries.entries[index - 1].value.end, end: entry.value.end, text: '' });
          return;
        }
        if (entry.value.kind !== 'dict') { return; }
        const idEntry = variant.dictEntry(entry.value, '_translation_id');
        if (idEntry && !(idEntry.value.kind === 'string' && idEntry.value.value === '')) { edits.push({ start: idEntry.value.start, end: idEntry.value.end, text: '""' }); }
      });
    }
  }
  const idProperty = resource.properties.get('_translation_id');
  if (idProperty) { edits.push({ start: idProperty.value.start, end: idProperty.value.end, text: '""' }); }
  const keysProperty = resource.properties.get('_translation_keys');
  if (keysProperty) { edits.push({ start: keysProperty.value.start, end: keysProperty.value.end, text: '{}' }); }
  return variant.applyTextEdits(text, edits);
}

/** A character without its id. */
function eraseCharacter(text) {
  const character = readCharacter(text);
  if (!character.idEntry || character.id === '') { return text; }
  return variant.applyTextEdits(text, [{ start: character.idEntry.value.start, end: character.idEntry.value.end, text: '""' }]);
}

/**
 * The files erase_translations() deletes: every CSV whose name starts with
 * "dialogic_", and each .translation file whose name starts with a deleted
 * CSV's name (delete_translations_files()).
 *
 * @param {string[]} csvFiles - every .csv of the project (res://)
 * @param {string[]} translationFiles - every .translation of the project
 */
function erasedFiles(csvFiles, translationFiles) {
  const csvs = csvFiles.filter(resPath => resPath.split('/').pop().replace(/\.csv$/, '').startsWith('dialogic_'));
  const names = csvs.map(resPath => resPath.split('/').pop().replace(/\.csv$/, ''));
  const translations = translationFiles.filter(resPath => {
    const base = resPath.split('/').pop().replace(/\.[^.]*$/, ''); // get_basename(): the last extension removed
    return names.some(name => base.startsWith(name));
  });
  return { csvs, translations };
}

module.exports = {
  glossaryCsvPathOf,
  characterCsvPath,
  readCharacter,
  withCharacterId,
  collectCharacters,
  collectGlossary,
  glossaryTranslationKeys,
  glossaryText,
  eraseTimelineIds,
  eraseGlossary,
  eraseCharacter,
  erasedFiles,
};
