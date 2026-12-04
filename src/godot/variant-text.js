// -----------------------------------------------------------------------------
// Godot's text form of values (var_to_str(), .tres property values): read with
// the position of every part, so a file can be changed in place - one value
// replaced, one entry added - leaving everything else byte for byte.
// Used by Update translations for .dch characters and glossary .tres files.
// -----------------------------------------------------------------------------

/**
 * @typedef {{kind: 'string', value: string, stringName: boolean, start: number, end: number}
 *   | {kind: 'dict', entries: {key: VariantNode, value: VariantNode}[], start: number, end: number}
 *   | {kind: 'array', items: VariantNode[], start: number, end: number}
 *   | {kind: 'call', name: string, args: VariantNode[], start: number, end: number}
 *   | {kind: 'other', start: number, end: number}} VariantNode
 */

/** An error saying where the text stops being Godot's text form (`offset`). */
const parseError = (message, offset) => Object.assign(new Error(message), { offset });

const skipSpace = (text, at) => {
  while (at < text.length && /\s/.test(text[at])) { at++; }
  return at;
};

/** A "string" at `at` (the opening quote): its value and the index after its closing quote. */
function readString(text, at) {
  let value = '';
  let index = at + 1;
  while (index < text.length && text[index] !== '"') {
    if (text[index] === '\\') {
      const next = text[index + 1];
      index += 2;
      if (next === 'n') { value += '\n'; } else if (next === 't') { value += '\t'; } else if (next === 'r') { value += '\r'; }
      else if (next === 'b') { value += '\b'; } else if (next === 'f') { value += '\f'; }
      else if (next === 'u' || next === 'U') {
        const length = next === 'u' ? 4 : 6;
        value += String.fromCodePoint(parseInt(text.substr(index, length), 16) || 0);
        index += length;
      } else { value += next === undefined ? '' : next; }
    } else {
      value += text[index];
      index++;
    }
  }
  if (index >= text.length) { throw parseError('a string is not closed', at); }
  return { value, end: index + 1 };
}

/**
 * Read one value starting at `at` (spaces before it skipped).
 *
 * @param {string} text
 * @param {number} at
 * @returns {VariantNode}
 */
function parseVariant(text, at) {
  const start = skipSpace(text, at);
  const ch = text[start];
  if (ch === '"' || ((ch === '&' || ch === '^') && text[start + 1] === '"')) {
    const string = readString(text, ch === '"' ? start : start + 1);
    if (ch === '^') { return { kind: 'other', start, end: string.end }; } // a NodePath
    return { kind: 'string', value: string.value, stringName: ch === '&', start, end: string.end };
  }
  if (ch === '{' || ch === '[') {
    const close = ch === '{' ? '}' : ']';
    const node = ch === '{' ? { kind: 'dict', entries: [], start, end: 0 } : { kind: 'array', items: [], start, end: 0 };
    let index = skipSpace(text, start + 1);
    while (text[index] !== close) {
      if (index >= text.length) { throw parseError(`a ${ch} is not closed`, start); }
      if (node.kind === 'dict') {
        const key = parseVariant(text, index);
        index = skipSpace(text, key.end);
        if (text[index] !== ':') { throw parseError('a dictionary key has no ":"', index); }
        const value = parseVariant(text, index + 1);
        node.entries.push({ key, value });
        index = skipSpace(text, value.end);
      } else {
        const item = parseVariant(text, index);
        node.items.push(item);
        index = skipSpace(text, item.end);
      }
      if (text[index] === ',') { index = skipSpace(text, index + 1); } else if (index >= text.length) { throw parseError(`a ${ch} is not closed`, start); } else if (text[index] !== close) { throw parseError(`expected "," or "${close}"`, index); }
    }
    node.end = index + 1;
    return node;
  }
  const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(start, start + 200));
  if (word) {
    let index = start + word[0].length;
    if (text[index] === '[') { // Array[String](...), Dictionary[String, int](...)
      const close = text.indexOf(']', index);
      if (close === -1) { throw parseError('a typed array is not closed', index); }
      index = close + 1;
    }
    if (text[index] === '(') {
      const node = { kind: 'call', name: word[0], args: [], start, end: 0 };
      index = skipSpace(text, index + 1);
      while (text[index] !== ')') {
        if (index >= text.length) { throw parseError('a ( is not closed', start); }
        const arg = parseVariant(text, index);
        node.args.push(arg);
        index = skipSpace(text, arg.end);
        // Object(ClassName, "property": value, ...): var_to_str()'s form of a built-in object.
        if (word[0] === 'Object' && text[index] === ':' && node.args.length > 1) {
          const value = parseVariant(text, index + 1);
          node.args.push(value);
          index = skipSpace(text, value.end);
        }
        if (text[index] === ',') { index = skipSpace(text, index + 1); } else if (index >= text.length) { throw parseError('a ( is not closed', start); } else if (text[index] !== ')') { throw parseError('expected "," or ")"', index); }
      }
      node.end = index + 1;
      return node;
    }
    return { kind: 'other', start, end: index, word: word[0] }; // true, false, null, inf...
  }
  const number = /^[-+]?(?:inf|nan|\d[\d_]*\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(text.slice(start, start + 100));
  if (number) { return { kind: 'other', start, end: start + number[0].length }; }
  throw parseError(`unexpected "${ch === undefined ? 'end of file' : ch}"`, start);
}

/** A dictionary's entry by its string key (the last one, as Godot keeps it). */
function dictEntry(dict, key) {
  if (!dict || dict.kind !== 'dict') { return null; }
  for (let index = dict.entries.length - 1; index >= 0; index--) {
    const entry = dict.entries[index];
    if (entry.key.kind === 'string' && entry.key.value === key) { return entry; }
  }
  return null;
}

/** The strings of an array value: [..], Array[String]([..]) or PackedStringArray(..). Not strings: their text. */
function stringItems(node, text) {
  if (!node) { return []; }
  const items = node.kind === 'array' ? node.items
    : node.kind === 'call' ? (node.args.length === 1 && node.args[0].kind === 'array' ? node.args[0].items : node.args)
      : null;
  if (!items) { return null; }
  return items.map(item => (item.kind === 'string' ? item.value : text.slice(item.start, item.end)));
}

/** A string as Godot writes it (String::c_escape() between quotes). */
function quote(value) {
  return `"${value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\t/g, '\\t').replace(/\r/g, '\\r')}"`;
}

/**
 * Apply edits ({start, end, text}) to a text; they must not overlap.
 *
 * @param {string} text
 * @param {{start: number, end: number, text: string}[]} edits
 */
function applyTextEdits(text, edits) {
  let result = text;
  for (const edit of [...edits].sort((a, b) => b.start - a.start || b.end - a.end)) {
    result = result.slice(0, edit.start) + edit.text + result.slice(edit.end);
  }
  return result;
}

/**
 * The edit adding entries at the end of a dictionary, written the way
 * var_to_str() writes them (one per line).
 *
 * @param {string} text
 * @param {VariantNode} dict
 * @param {string[]} entries - "key: value" texts
 */
function appendToDict(text, dict, entries) {
  if (dict.entries.length === 0) { return { start: dict.start, end: dict.end, text: `{\n${entries.join(',\n')}\n}` }; }
  const last = dict.entries[dict.entries.length - 1].value.end;
  return { start: last, end: last, text: `,\n${entries.join(',\n')}` };
}

/**
 * A dictionary written again without some of its entries (var_to_str() style),
 * the others keeping their own text.
 *
 * @param {string} text
 * @param {VariantNode} dict
 * @param {(entry: {key: VariantNode, value: VariantNode}) => boolean} keep
 */
function dictWithout(text, dict, keep) {
  const kept = dict.entries.filter(keep);
  if (kept.length === dict.entries.length) { return text.slice(dict.start, dict.end); }
  if (kept.length === 0) { return '{}'; }
  return `{\n${kept.map(entry => text.slice(entry.key.start, entry.value.end)).join(',\n')}\n}`;
}

/**
 * The `name = value` properties of a .tres file's [resource] section.
 *
 * @param {string} text
 * @returns {{section: number, properties: Map<string, {nameStart: number, value: VariantNode}>} | null} section: where [resource] starts
 */
function resourceProperties(text) {
  const header = /^\[resource\][^\n]*$/m.exec(text);
  if (!header) { return null; }
  const properties = new Map();
  const pattern = /^([A-Za-z_][A-Za-z0-9_/]*)[ \t]*=[ \t]*/gm;
  let from = header.index + header[0].length;
  pattern.lastIndex = from;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    // A line starting with "[" between: a later section (a value's own "[" lines are skipped by parseVariant).
    if (/(^|\n)\[/.test(text.slice(from, match.index))) { break; }
    const value = parseVariant(text, match.index + match[0].length);
    properties.set(match[1], { nameStart: match.index, value });
    from = value.end;
    pattern.lastIndex = value.end;
  }
  return { section: header.index, properties };
}

module.exports = { parseVariant, dictEntry, stringItems, quote, applyTextEdits, appendToDict, dictWithout, resourceProperties };
