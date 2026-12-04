// -----------------------------------------------------------------------------
// 2.8.0: add portraits to a .dch from image / scene files, named and filled
// exactly as Dialogic's character editor imports them
// (Editor/CharacterEditor/character_editor.gd import_portraits_from_file_list).
// The pure part: names, entries, and the text edits of the .dch.
// -----------------------------------------------------------------------------

const variantText = require('../godot/variant-text');

/** The files Dialogic's import keeps (Godot's get_extension(): case-sensitive). */
const IMAGE_EXTENSIONS = ['png', 'webp', 'jpg', 'jpeg', 'svg'];
const SCENE_EXTENSIONS = ['tscn', 'scn'];

// Godot's is_unicode_upper_case / is_unicode_lower_case: Unicode's Uppercase / Lowercase properties
// (DerivedCoreProperties, wider than the Lu / Ll categories: Roman numerals, circled letters...).
const isUpper = ch => /\p{Uppercase}/u.test(ch);
const isLower = ch => /\p{Lowercase}/u.test(ch);
const isDigit = ch => ch >= '0' && ch <= '9';
// Godot's is_whitespace (core/string/char_utils.h).
const isWhitespace = ch => { const c = ch.codePointAt(0); return (c >= 0x09 && c <= 0x0D) || c === 0x20 || c === 0x85 || c === 0xA0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200B) || c === 0x2028 || c === 0x2029 || c === 0x202F || c === 0x205F || c === 0x3000; };
const isHyphen = ch => ch === '-' || ch.codePointAt(0) === 0x2010 || ch.codePointAt(0) === 0x2011;
// Godot maps one character to one character (_find_lower / _find_upper); a mapping to several keeps it.
// (Godot lowers U+0130, I with a dot, to a plain i, where JS gives two characters.)
const oneCase = (ch, mapped) => ([...mapped].length === 1 ? mapped : ch.codePointAt(0) === 0x130 && mapped.startsWith('i') ? 'i' : ch);

/**
 * Godot's String._separate_compound_words() (core/string/ustring.cpp): spaces
 * at aA, AAa, 2Aa, 2aa, A2 and a2, whitespace / _ / - turned into spaces, all lower case.
 *
 * @param {string} text
 * @returns {string}
 */
function separateCompoundWords(text) {
  const chars = [...text];
  if (chars.length === 0) { return text; }
  let out = '';
  let startIndex = 0;
  let prevUpper = isUpper(chars[0]);
  let prevLower = isLower(chars[0]);
  let prevDigit = isDigit(chars[0]);
  for (let i = 1; i < chars.length; i++) {
    const currUpper = isUpper(chars[i]);
    const currLower = isLower(chars[i]);
    const currDigit = isDigit(chars[i]);
    const nextLower = i + 1 < chars.length && isLower(chars[i + 1]);
    const condA = prevLower && currUpper; // aA
    const condB = (prevUpper || prevDigit) && currUpper && nextLower; // AAa, 2Aa
    const condC = prevDigit && currLower && nextLower; // 2aa
    const condD = (prevUpper || prevLower) && currDigit; // A2, a2
    if (condA || condB || condC || condD) {
      out += chars.slice(startIndex, i).join('') + ' ';
      startIndex = i;
    }
    prevUpper = currUpper;
    prevLower = currLower;
    prevDigit = currDigit;
  }
  out += chars.slice(startIndex).join('');
  return [...out].map(ch => (isWhitespace(ch) || ch === '_' || isHyphen(ch) ? ' ' : oneCase(ch, ch.toLowerCase()))).join('');
}

/**
 * Godot's String.capitalize(): "happy_face" -> "Happy Face", "heroAngry2" -> "Hero Angry 2".
 *
 * @param {string} text
 * @returns {string}
 */
function godotCapitalize(text) {
  // strip_edges(): characters up to the space, at both ends.
  const words = separateCompoundWords(text).replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
  return words.split(' ').filter(word => word.length > 0).map(word => {
    const [first, ...rest] = [...word];
    return oneCase(first, first.toUpperCase()) + rest.join('');
  }).join(' ');
}

/** Godot's get_extension(): after the last "." of the file name, "" without one. */
function godotExtension(path) {
  const dot = path.lastIndexOf('.');
  const slash = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'));
  return dot === -1 || dot < slash ? '' : path.slice(dot + 1);
}

/** Godot's get_base_dir(): "res://a/b.png" -> "res://a", "res://b.png" -> "res://". */
function godotBaseDir(path) {
  const scheme = path.indexOf('://');
  const base = scheme === -1 ? '' : path.slice(0, scheme + 3);
  const rest = scheme === -1 ? path : path.slice(scheme + 3);
  const sep = Math.max(rest.lastIndexOf('/'), rest.lastIndexOf('\\'));
  if (sep === -1) { return base; }
  return base + rest.slice(0, sep);
}

/**
 * Dialogic's import of a list of res:// paths: the common prefix (cut letter by
 * letter; a lone file: its folder), each name the rest without its extension,
 * capitalized; images use Dialogic's default portrait scene with an `image`
 * override, scenes become the portrait's scene.
 *
 * @param {string[]} files - res:// paths, in the order given
 * @returns {{portraits: {file: string, name: string, scene: string, image: string}[], skipped: string[]}}
 */
function dialogicImport(files) {
  if (files.length === 0) { return { portraits: [], skipped: [] }; }
  // Whole characters, as Godot's strings are (never half of an emoji).
  let prefix = files[0];
  for (const file of files) {
    while (!file.startsWith(prefix) && prefix.length > 0) { prefix = [...prefix].slice(0, -1).join(''); }
  }
  if (files.length === 1) { prefix = godotBaseDir(prefix) + '/'; }
  const portraits = [];
  const skipped = [];
  for (const file of files) {
    const extension = godotExtension(file);
    const isImage = IMAGE_EXTENSIONS.includes(extension);
    if (!isImage && !SCENE_EXTENSIONS.includes(extension)) { skipped.push(file); continue; }
    let rest = file.startsWith(prefix) ? file.slice(prefix.length) : file;
    if (rest.endsWith('.' + extension)) { rest = rest.slice(0, rest.length - extension.length - 1); }
    portraits.push({ file, name: godotCapitalize(rest), scene: isImage ? '' : file, image: isImage ? file : '' });
  }
  return { portraits, skipped };
}

/**
 * A portrait's entry, written like the .dch's own entries.
 *
 * @param {string} name
 * @param {{scene: string, image: string}} portrait
 * @param {string} keyPrefix - "&" (StringName keys, as Dialogic saves them) or ""
 */
function portraitEntryText(name, portrait, keyPrefix) {
  const k = key => `${keyPrefix}"${key}"`;
  const overrides = portrait.image
    ? `{\n${k('image')}: ${variantText.quote(variantText.quote(portrait.image))}\n}`
    : '{}';
  return `${keyPrefix}${variantText.quote(name)}: {\n${k('export_overrides')}: ${overrides},\n${k('mirror')}: false,\n${k('offset')}: Vector2(0, 0),\n${k('scale')}: 1.0,\n${k('scene')}: ${variantText.quote(portrait.scene)}\n}`;
}

/** The first name not taken: the name itself, else "Name 2", "Name 3"... */
function freeName(name, taken) {
  if (!taken.has(name)) { return name; }
  let number = 2;
  while (taken.has(`${name} ${number}`)) { number++; }
  return `${name} ${number}`;
}

/**
 * The edits adding imported portraits to a .dch's text.
 *
 * Where: inside `portraits`, after the portrait the cursor is in (or before the
 * first one when the cursor is before it); else at its end. Next to a group's
 * portrait ("Group/Name"), the new ones join that group, as when a group is
 * selected in Dialogic's portrait tree. A name already used gets " 2", " 3"...
 * The first portrait added becomes `default_portrait` when there is none.
 *
 * @param {string} text - the .dch
 * @param {number | null} offset - the cursor / drop position, null for the end
 * @param {{file: string, name: string, scene: string, image: string}[]} portraits
 * @param {{group?: boolean}} [options] - group: false keeps the names as given (no group prefix from the portraits around)
 * @returns {{edits: {start: number, end: number, text: string}[], added: {file: string, name: string, wanted: string}[], defaultPortrait: string}}
 *   wanted: the name before a number was added; defaultPortrait: "" when unchanged
 * @throws {Error} when the .dch can't be read (the message says where)
 */
function planAddPortraits(text, offset, portraits, options = {}) {
  const result = { edits: [], added: [], defaultPortrait: '' };
  if (portraits.length === 0) { return result; }
  const empty = text.trim() === '';
  let root = null;
  if (!empty) {
    try { root = variantText.parseVariant(text, 0); } catch (error) { throw new Error(`the .dch can't be read (${error.message})`); }
    if (root.kind !== 'dict') { throw new Error('the .dch is not a dictionary'); }
  }
  const portraitsEntry = root ? variantText.dictEntry(root, 'portraits') : null;
  const dict = portraitsEntry && portraitsEntry.value.kind === 'dict' ? portraitsEntry.value : null;
  if (portraitsEntry && !dict) { throw new Error('"portraits" is not a dictionary'); }
  // The key style (&"key" StringNames or plain "key") of the existing portraits, else of the character.
  const portraitKey = dict && dict.entries.find(entry => entry.key.kind === 'string');
  const firstKey = portraitKey || (root && root.entries.find(entry => entry.key.kind === 'string'));
  const keyPrefix = !firstKey || firstKey.key.stringName ? '&' : '';

  // Where the cursor is among the portraits: the entry it is in or after, else before the first one.
  let after = null;
  let before = null;
  if (dict && offset !== null && offset > dict.start && offset < dict.end && dict.entries.length > 0) {
    for (const entry of dict.entries) { if (entry.key.start < offset) { after = entry; } }
    if (!after) { before = dict.entries[0]; }
  }
  const near = after || before;
  const nearName = near && near.key.kind === 'string' ? near.key.value : '';
  const group = options.group !== false && nearName.includes('/') ? nearName.slice(0, nearName.lastIndexOf('/') + 1) : '';

  const taken = new Set(dict ? dict.entries.filter(entry => entry.key.kind === 'string').map(entry => entry.key.value) : []);
  const texts = [];
  for (const portrait of portraits) {
    const wanted = group + portrait.name;
    const name = freeName(wanted, taken);
    taken.add(name);
    result.added.push({ file: portrait.file, name, wanted });
    texts.push(portraitEntryText(name, portrait, keyPrefix));
  }

  const defaultEntry = root ? variantText.dictEntry(root, 'default_portrait') : null;
  // The first added portrait that has a name (Dialogic can give an empty one).
  const named = result.added.find(item => item.name !== '' && !item.name.endsWith('/'));
  const needsDefault = !!named && (!defaultEntry || (defaultEntry.value.kind === 'string' && defaultEntry.value.value === ''));
  if (needsDefault) { result.defaultPortrait = named.name; }
  const defaultText = `${keyPrefix}"default_portrait": ${variantText.quote(result.defaultPortrait)}`;

  if (empty) {
    result.edits.push({ start: 0, end: text.length, text: `{\n${defaultText},\n${keyPrefix}"portraits": {\n${texts.join(',\n')}\n}\n}\n` });
    return result;
  }
  const rootAdditions = [];
  if (needsDefault && defaultEntry) {
    result.edits.push({ start: defaultEntry.value.start, end: defaultEntry.value.end, text: variantText.quote(result.defaultPortrait) });
  } else if (needsDefault) {
    rootAdditions.push(defaultText);
  }
  if (!dict) {
    rootAdditions.push(`${keyPrefix}"portraits": {\n${texts.join(',\n')}\n}`);
  } else if (after) {
    result.edits.push({ start: after.value.end, end: after.value.end, text: `,\n${texts.join(',\n')}` });
  } else if (before) {
    result.edits.push({ start: before.key.start, end: before.key.start, text: `${texts.join(',\n')},\n` });
  } else {
    result.edits.push(variantText.appendToDict(text, dict, texts));
  }
  if (rootAdditions.length > 0) { result.edits.push(variantText.appendToDict(text, root, rootAdditions)); }
  return result;
}

module.exports = { godotCapitalize, separateCompoundWords, godotExtension, godotBaseDir, dialogicImport, portraitEntryText, planAddPortraits, IMAGE_EXTENSIONS, SCENE_EXTENSIONS };
