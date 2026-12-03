// -----------------------------------------------------------------------------
// Addon syntax descriptions: an addon tells DTL Reader how its own lines read
// (line events like `id_audio music cognito`, the role of a shortcode's
// parameters), and the reader colours, suggests, documents and checks them.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const events = require('../docs/events');
const project = require('../project');
const syntax = require('../timeline/syntax');
const dialogicLines = require('../timeline/dialogic-lines');

// =============================================================================
// WHERE A DESCRIPTION COMES FROM
// =============================================================================
// 1. The event script's own documentation (custom-events.js reads it):
//      ## @dtl_line id_audio {channel} {id} [options]
//      ## @dtl_role id id
//      ## @dtl_values channel dialogic.audio_channels
//    The parts are named after keys of get_shortcode_parameters() when there
//    are some, so their docs, defaults and "value" suggestions are reused.
// 2. A `dtl_syntax.json` in any addon folder (res://addons/<addon>/dtl_syntax.json),
//    or anywhere in Dialogic's extensions folder (2.7.0: next to an extension's
//    index.gd, e.g. dialogic_additions/Clothes/dtl_syntax.json, also when
//    dialogic/extensions_folder is outside res://addons/):
//      { "events": { "id_audio": { "line": "id_audio {channel} {id} [options]",
//                                  "roles": {"channel": "kind", "id": "id"},
//                                  "values": {"channel": {"from": "dialogic.audio_channels"},
//                                             "id": {"ids": "id_audio.id", "extra": ["-"]}},
//                                  "docs": {"id": "The OST's id (IDs tab)."} },
//                    "clothes": { "roles": {"character": "character"} } },
//        "roles": { "machine": {"color": "#B48EFF", "like": "tag"} },
//        "comment_tags": { ... } }   (features/comment-tags.js)
// When both describe the same thing, the JSON wins.

/**
 * The built-in roles and the semantic token type each is shown with. Each
 * token type is mapped in package.json (semanticTokenScopes) to the TextMate
 * scope the grammar gives the same thing in Dialogic's own events, so an
 * addon's syntax looks like the built-ins in every theme.
 *
 * @type {Record<string, string>}
 */
const ROLE_TOKEN_TYPES = {
  command: 'dtlCommand',     // like join / audio
  kind: 'dtlKind',           // like audio's channel
  id: 'dtlId',               // an id of the project's ids file
  character: 'dtlCharacter', // like a speaker
  portrait: 'dtlPortrait',   // like (mood)
  path: 'dtlPath',           // like a res:// path
  label: 'dtlLabel',         // like a jump target
  variable: 'dtlVariable',   // like {variable}
  string: 'dtlString',
  number: 'dtlNumber',
  bool: 'dtlBool',
  option: 'dtlOption',       // a shortcode parameter's name
  tag: 'dtlTag',             // a ## @tag (2.6.0)
};

/** Dialogic's own line keywords (read before any addon adds its own): never taken over by a description. */
const BUILT_IN_KEYWORDS = new Set(syntax.RESERVED_LINE_KEYWORDS);

/** @param {any} value @returns {boolean} */
const isPlainObject = value => !!value && typeof value === 'object' && !Array.isArray(value);

/**
 * A JSON value source with only the expected types ({from: string, ids:
 * string, extra / list: string arrays}).
 *
 * @param {object} source
 * @returns {{from?: string, ids?: string, extra?: string[], list?: string[]}}
 */
function cleanValueSource(source) {
  const out = {};
  if (typeof source.from === 'string') { out.from = source.from; }
  if (typeof source.ids === 'string') { out.ids = source.ids; }
  if (Array.isArray(source.extra)) { out.extra = source.extra.map(String); }
  if (Array.isArray(source.list)) { out.list = source.list.map(String); }
  return out;
}

/** Line events by keyword. @type {Map<string, LineEvent>} */
const lineEvents = new Map();
/** Shortcode parameter roles: shortcode -> parameter -> role. @type {Map<string, Record<string, string>>} */
const shortcodeRoles = new Map();
/** Shortcode parameter value sources: shortcode -> parameter -> source. @type {Map<string, Record<string, object>>} */
const shortcodeValues = new Map();
/** Roles added by addons: name -> {color, like}. @type {Map<string, {color: string, like: string}>} */
const addonRoles = new Map();
/** Comment tags declared by addons (features/comment-tags.js): name -> description. @type {Map<string, object>} */
const commentTags = new Map();
/** In-text tags declared by addons (features/text-tags.js): name -> {closes, doc, source}. @type {Map<string, {closes: boolean, doc: string, source: string}>} */
const textTags = new Map();
/** The addons' "deadbranch" settings (diagnostics/dead-branch.js). @type {{external: string[], ignoreWriters: string[], source: string}[]} */
const deadBranchSettings = [];
/** The dtl_syntax.json files read, for the docs. @type {string[]} */
let syntaxFiles = [];

/**
 * @typedef {object} LinePart
 * @property {string} name
 * @property {boolean} optional
 * @property {string} role
 * @property {string} doc
 * @property {{from?: string, ids?: string, extra?: string[], list?: string[]}} values
 *
 * @typedef {object} LineEvent
 * @property {string} keyword
 * @property {string} syntax
 * @property {LinePart[]} parts
 * @property {boolean} hasOptions
 * @property {Record<string, string>} options - option name -> doc
 * @property {Record<string, string[]>} optionValues
 * @property {Record<string, string>} optionRoles
 * @property {string} description
 * @property {string} source
 */

// =============================================================================
// READING THE DESCRIPTIONS
// =============================================================================

/**
 * Parse a line syntax: `keyword {part} {part?} [options]`.
 *
 * @param {string} line
 * @returns {{keyword: string, parts: {name: string, optional: boolean}[], hasOptions: boolean} | null}
 */
function parseLineSyntax(line) {
  const keyword = (String(line).match(/^\s*([A-Za-z_][A-Za-z0-9_]*)/) || [])[1];
  if (!keyword) { return null; }
  const parts = [...String(line).matchAll(/\{([A-Za-z_][A-Za-z0-9_]*)(\?)?\}/g)].map(match => ({ name: match[1], optional: !!match[2] }));
  return { keyword, parts, hasOptions: /\[[^\]]*\]\s*$/.test(String(line)) };
}

/**
 * Re-read every description: the custom events with `## @dtl_line` /
 * `## @dtl_role` (already in DTL_ENTRIES, from custom-events.js), then the
 * addons' dtl_syntax.json files, which win. Updates the line-start claims
 * (dialogic-lines.js) and the reserved keywords (a line event isn't text).
 */
/**
 * Whether a project file is a dtl_syntax.json the reader reads: directly in
 * an addon's folder, or anywhere in Dialogic's extensions folder.
 *
 * @param {string} resPath
 * @param {string} extensionsFolder - ending with "/"
 */
function isSyntaxFile(resPath, extensionsFolder) {
  if (!/\/dtl_syntax\.json$/i.test(resPath)) { return false; }
  if (/^res:\/\/addons\/[^/]+\/dtl_syntax\.json$/i.test(resPath)) { return true; }
  return !!extensionsFolder && resPath.startsWith(extensionsFolder); // case-sensitive, like the extensions' scripts (custom-events.js)
}

async function refreshAddonSyntax() {
  for (const keyword of lineEvents.keys()) { syntax.RESERVED_LINE_KEYWORDS.delete(keyword); }
  for (const keyword of lineEvents.keys()) {
    const index = events.DTL_ENTRIES.findIndex(entry => entry.fromAddonSyntax && entry.name === keyword);
    if (index !== -1) { events.DTL_ENTRIES.splice(index, 1); }
  }
  lineEvents.clear();
  shortcodeRoles.clear();
  shortcodeValues.clear();
  addonRoles.clear();
  commentTags.clear();
  deadBranchSettings.length = 0;
  textTags.clear();
  dialogicLines.customLineClaims.length = 0;
  syntaxFiles = [];

  // 1. Event scripts' documentation.
  for (const entry of events.DTL_ENTRIES) {
    if (!entry.custom) { continue; }
    if (entry.line) {
      addLineEvent(entry.name, entry.line.syntax, entry.line.roles, valueSourcesFromTags(entry.line.valueSources), {}, entry, entry.line.source);
    } else if (entry.roles && Object.keys(entry.roles).length > 0) {
      shortcodeRoles.set(entry.name, { ...entry.roles });
    }
  }

  // 2. dtl_syntax.json files of the addons and of Dialogic's extensions (they win).
  if (state.projectRootUri) {
    const extensionsFolder = require('./custom-events').dialogicExtensionsFolder();
    // Sorted: when two files declare the same name, the same one always wins (the later path).
    const files = state.cachedResourcePaths.filter(resPath => isSyntaxFile(resPath, extensionsFolder)).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
    for (const resPath of files) {
      let parsed;
      try { parsed = JSON.parse(Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(resPath))).toString('utf8')); } catch (error) { continue; }
      if (!parsed || typeof parsed !== 'object') { continue; }
      syntaxFiles.push(resPath);
      for (const [name, description] of Object.entries(isPlainObject(parsed.events) ? parsed.events : {})) {
        if (!isPlainObject(description)) { continue; }
        if (typeof description.line === 'string') {
          const entry = events.DTL_ENTRIES.find(candidate => candidate.name === name) || null;
          addLineEvent(name, description.line, description.roles, description.values, description.docs, entry, resPath, typeof description.description === 'string' ? description.description : '');
        } else {
          const roles = isPlainObject(description.roles) ? Object.fromEntries(Object.entries(description.roles).filter(([, role]) => typeof role === 'string')) : {};
          shortcodeRoles.set(name, { ...(shortcodeRoles.get(name) || {}), ...roles });
          if (isPlainObject(description.values)) {
            const values = Object.fromEntries(Object.entries(description.values).filter(([, source]) => isPlainObject(source)).map(([key, source]) => [key, cleanValueSource(source)]));
            shortcodeValues.set(name, { ...(shortcodeValues.get(name) || {}), ...values });
          }
        }
      }
      for (const [name, role] of Object.entries(isPlainObject(parsed.roles) ? parsed.roles : {})) {
        if (isPlainObject(role) && !ROLE_TOKEN_TYPES[name]) { addonRoles.set(name, { color: typeof role.color === 'string' ? role.color : '', like: typeof role.like === 'string' && ROLE_TOKEN_TYPES[role.like] ? role.like : 'string' }); }
      }
      for (const [name, tag] of Object.entries(isPlainObject(parsed.comment_tags) ? parsed.comment_tags : {})) {
        if (isPlainObject(tag) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { commentTags.set(name, { ...tag, source: resPath }); }
      }
      for (const [name, tag] of Object.entries(isPlainObject(parsed.text_tags) ? parsed.text_tags : {})) {
        if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) { textTags.set(name, { closes: isPlainObject(tag) && tag.closes === true, doc: isPlainObject(tag) && typeof tag.doc === 'string' ? tag.doc : `A tag of ${resPath}.`, source: resPath }); }
      }
      if (isPlainObject(parsed.deadbranch)) {
        const strings = value => (Array.isArray(value) ? value.filter(item => typeof item === 'string') : []);
        deadBranchSettings.push({ external: strings(parsed.deadbranch.external), ignoreWriters: strings(parsed.deadbranch.ignore_writers), oldSaves: parsed.deadbranch.saves_from_old_versions === true, source: resPath });
      }
    }
  }

  for (const definition of lineEvents.values()) {
    syntax.RESERVED_LINE_KEYWORDS.add(definition.keyword);
    // Dialogic asks the extensions folder's events after its own; a custom
    // event normally recognizes its line by how it starts.
    // The keyword as a whole word: an addon's event is expected to check that
    // in its is_valid_event() ("mus" must not take "musical chairs").
    const claimPattern = new RegExp(`^[\\x00-\\x20]*${definition.keyword}(?=[\\x00-\\x20]|$)`);
    dialogicLines.customLineClaims.push({ event: definition.keyword, keyword: definition.keyword, source: definition.source, test: text => claimPattern.test(text) });
    if (!events.DTL_ENTRIES.some(entry => entry.name === definition.keyword && entry.type === 'command')) {
      events.DTL_ENTRIES.push({
        name: definition.keyword,
        type: 'command',
        syntax: definition.syntax,
        description: `${definition.description || 'A line event of the project.'}\n\n_From \`${definition.source}\`._`,
        example: definition.syntax.replace(/\s*\[options\]\s*$/, ''),
        variables: definition.options,
        custom: true,
        fromAddonSyntax: true,
      });
    }
  }
  require('./semantic-tokens').semanticTokensChanged.fire();
  vscode.window.visibleTextEditors.forEach(updateRoleDecorations);
  // The block tags are known now: their bars and folds were first made before the project was read.
  const commentTagsFeature = require('./comment-tags');
  for (const editor of vscode.window.visibleTextEditors) {
    try { commentTagsFeature.updateBlockDecorations(editor); } catch (error) { console.error('DTL Reader: block bars', error); }
  }
  commentTagsFeature.foldingRangesChanged.fire();
}

/**
 * `## @dtl_values part source` -> the JSON form ({from} or {ids}).
 *
 * @param {Record<string, string>} tags
 * @returns {Record<string, object>}
 */
function valueSourcesFromTags(tags) {
  const out = {};
  for (const [part, source] of Object.entries(tags || {})) {
    out[part] = source.startsWith('ids:') ? { ids: source.slice(4) } : { from: source };
  }
  return out;
}

/**
 * Add (or replace: the JSON comes after the scripts) a line event.
 *
 * @param {string} name
 * @param {string} line - its syntax
 * @param {Record<string, string>} roles
 * @param {Record<string, object>} values
 * @param {Record<string, string>} docs
 * @param {object | null} entry - its DTL_ENTRIES entry (the script's parameters), if any
 * @param {string} source
 * @param {string} [description]
 */
function addLineEvent(name, line, roles, values, docs, entry, source, description) {
  const parsed = parseLineSyntax(line);
  // A description can't take over one of Dialogic's own line keywords (audio, set...).
  if (!parsed || BUILT_IN_KEYWORDS.has(parsed.keyword)) { return; }
  // Nor a keyword one of Dialogic's own events would take first (they only
  // check how the line starts: "door" is a `do`, "audio_fx" an `audio`).
  if (dialogicLines.LINE_CLAIMS.some(claim => claim.test(`${parsed.keyword} x`))) {
    console.warn(`DTL Reader: the line event "${parsed.keyword}" (${source}) starts like a Dialogic event, which Dialogic would run instead: ignored.`);
    return;
  }
  roles = isPlainObject(roles) ? roles : {};
  values = isPlainObject(values) ? Object.fromEntries(Object.entries(values).filter(([, source]) => isPlainObject(source)).map(([key, source]) => [key, cleanValueSource(source)])) : {};
  docs = isPlainObject(docs) ? docs : {};
  const previous = lineEvents.get(parsed.keyword);
  const partNames = new Set(parsed.parts.map(part => part.name));
  const variables = (entry && entry.variables) || {};
  const options = {};
  for (const [key, doc] of Object.entries(variables)) { if (!partNames.has(key)) { options[key] = doc; } }
  const optionValues = {};
  const entryValues = events.DTL_ATTRIBUTE_VALUE_SUGGESTIONS[parsed.keyword] || {};
  for (const key of Object.keys(options)) { if (entryValues[key]) { optionValues[key] = entryValues[key]; } }
  lineEvents.set(parsed.keyword, {
    keyword: parsed.keyword,
    syntax: line,
    parts: parsed.parts.map(part => {
      const before = previous && previous.parts.find(candidate => candidate.name === part.name);
      const role = roles[part.name] || (before && before.role) || 'string';
      const fromScript = entryValues[part.name] ? { list: entryValues[part.name] } : {};
      const declared = values[part.name] || (before && before.values) || {};
      return {
        name: part.name,
        optional: part.optional,
        role,
        doc: docs[part.name] || variables[part.name] || (before && before.doc) || '',
        values: { ...fromScript, ...defaultValueSource(parsed.keyword, part.name, role), ...declared },
      };
    }),
    hasOptions: parsed.hasOptions,
    options: Object.keys(options).length > 0 ? options : ((previous && previous.options) || {}),
    optionValues: Object.keys(optionValues).length > 0 ? optionValues : ((previous && previous.optionValues) || {}),
    optionRoles: { ...((previous && previous.optionRoles) || {}), ...Object.fromEntries(Object.entries(roles).filter(([key]) => !partNames.has(key))) },
    description: description || (entry && entry.description ? entry.description.split('\n\n_')[0] : '') || (previous && previous.description) || '',
    source,
  });
  void name;
}

/**
 * Where a part's suggestions come from when nothing says: an `id` part takes
 * the ids file's "<keyword>.<part>" key, a character / label / variable /
 * bool part the project's characters, the timeline's labels, the variables,
 * true / false.
 *
 * @param {string} keyword
 * @param {string} part
 * @param {string} role
 * @returns {object}
 */
function defaultValueSource(keyword, part, role) {
  switch (role) {
    case 'id': return { ids: `${keyword}.${part}` };
    case 'character': return { from: 'characters' };
    case 'label': return { from: 'labels' };
    case 'variable': return { from: 'variables' };
    case 'bool': return { list: ['true', 'false'] };
    case 'kind': return { from: 'dialogic.audio_channels' };
    default: return {};
  }
}

// =============================================================================
// READING A LINE
// =============================================================================

/**
 * @typedef {object} ParsedLineEvent
 * @property {LineEvent} definition
 * @property {number} keywordStart
 * @property {number} keywordEnd
 * @property {{part: LinePart, value: string, start: number, end: number}[]} parts - the parts written, in order
 * @property {{start: number, end: number, params: {key: string, keyStart: number, value: string, valueStart: number, valueEnd: number}[]} | null} options
 * @property {LinePart[]} missing - required parts not written
 */

/**
 * Read a line as one of the project's line events, or null.
 *
 * @param {string} text - a whole line
 * @returns {ParsedLineEvent | null}
 */
function parseLineEvent(text) {
  const indent = text.length - dialogicLines.stripLeft(text).length;
  const keyword = (text.slice(indent).match(/^([A-Za-z_][A-Za-z0-9_]*)(?=\s|$)/) || [])[1];
  const definition = keyword && lineEvents.get(keyword);
  if (!definition) { return null; }
  const result = { definition, keywordStart: indent, keywordEnd: indent + keyword.length, parts: [], options: null, missing: [] };
  let index = result.keywordEnd;
  const end = (() => { const id = text.slice(index).search(/\s#id:/); return id === -1 ? text.length : index + id; })();
  let partIndex = 0;
  while (index < end) {
    while (index < end && /\s/.test(text[index])) { index++; }
    if (index >= end) { break; }
    if (text[index] === '[') {
      // The closing "]", outside quotes.
      let close = -1;
      let quoted = false;
      for (let at = index + 1; at < end; at++) {
        if (text[at] === '"') { quoted = !quoted; } else if (text[at] === ']' && !quoted) { close = at; break; }
      }
      const optionsEnd = close === -1 ? end : close;
      if (definition.hasOptions) {
        result.options = { start: index, end: optionsEnd, params: [] };
        const paramPattern = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*("([^"]*)"?|[^\s\]]*)/g;
        const inner = text.slice(index + 1, optionsEnd);
        let param;
        while ((param = paramPattern.exec(inner)) !== null) {
          // The value comes after the "=" (not inside the key: [vol=v]).
          const valueOffset = param[0].indexOf('=') + param[0].slice(param[0].indexOf('=') + 1).indexOf(param[2]) + 1 + (param[2].startsWith('"') ? 1 : 0);
          const value = param[3] !== undefined ? param[3] : param[2];
          result.options.params.push({ key: param[1], keyStart: index + 1 + param.index, value, valueStart: index + 1 + param.index + valueOffset, valueEnd: index + 1 + param.index + valueOffset + value.length });
        }
      }
      index = close === -1 ? end : close + 1; // always moves on (no options declared: the bracket is skipped)
      continue;
    }
    let tokenEnd = index;
    if (text[index] === '"') {
      const close = text.indexOf('"', index + 1);
      tokenEnd = close === -1 ? end : close + 1;
    } else {
      while (tokenEnd < end && !/\s/.test(text[tokenEnd]) && text[tokenEnd] !== '[') { tokenEnd++; }
    }
    const part = definition.parts[partIndex];
    if (part) {
      const raw = text.slice(index, tokenEnd);
      const quoted = raw.startsWith('"');
      result.parts.push({ part, value: quoted ? raw.replace(/^"|"$/g, '') : raw, start: index + (quoted ? 1 : 0), end: tokenEnd - (quoted && raw.endsWith('"') && raw.length > 1 ? 1 : 0) });
    }
    partIndex++;
    index = tokenEnd;
  }
  result.missing = definition.parts.slice(result.parts.length).filter(part => !part.optional);
  return result;
}

// =============================================================================
// VALUES OF A PART
// =============================================================================

/**
 * The values to suggest for a part (or an option), from its source.
 *
 * @param {{from?: string, ids?: string, extra?: string[], list?: string[]}} source
 * @param {vscode.TextDocument} [document]
 * @returns {string[]}
 */
function valuesOf(source, document) {
  const out = new Set(source.list || []);
  if (source.ids) {
    const customEvents = require('./custom-events');
    for (const id of customEvents.cachedIds.get(source.ids) || []) { out.add(id); }
  }
  switch (source.from) {
    case 'dialogic.audio_channels': for (const channel of require('../completion/sources').completionAudioChannels()) { out.add(channel); } break;
    case 'characters': for (const name of state.cachedCharacterNames || []) { out.add(syntax.formatCharacterName(name)); } break;
    case 'labels': if (document) { for (const name of syntax.collectDocumentLabels(document).keys()) { out.add(name); } } break;
    case 'variables': for (const name of require('../timeline/variables').collectVariableReferencePaths()) { out.add(`{${name}}`); } break;
    default: break;
  }
  for (const extra of source.extra || []) { out.add(String(extra)); }
  return [...out];
}

// =============================================================================
// COLOURS
// =============================================================================

/**
 * The coloured ranges of a document's addon syntax: {line, start, length, role}.
 *
 * @param {vscode.TextDocument} document
 * @returns {{line: number, start: number, length: number, role: string}[]}
 */
function collectRoleRanges(document) {
  // The ## comment tags first: features/comment-tags.js.
  const out = require('./comment-tags').commentTagRoleRanges(syntax.documentLines(document));
  if (lineEvents.size === 0 && shortcodeRoles.size === 0) { return out; }
  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text;
    const parsed = parseLineEvent(text);
    if (parsed) {
      out.push({ line, start: parsed.keywordStart, length: parsed.keywordEnd - parsed.keywordStart, role: 'command' });
      for (const written of parsed.parts) {
        // A {variable} part keeps the reader's own colours (no overlapping tokens).
        if (written.end > written.start && !written.value.includes('{')) { out.push({ line, start: written.start, length: written.end - written.start, role: written.part.role }); }
      }
      for (const param of (parsed.options && parsed.options.params) || []) {
        out.push({ line, start: param.keyStart, length: param.key.length, role: 'option' });
        const role = parsed.definition.optionRoles[param.key];
        if (role && param.valueEnd > param.valueStart) { out.push({ line, start: param.valueStart, length: param.valueEnd - param.valueStart, role }); }
      }
      continue;
    }
    const name = syntax.bracketEventName(text);
    const roles = name && shortcodeRoles.get(name);
    if (!roles) { continue; }
    const paramPattern = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"([^"]*)"/g;
    let param;
    while ((param = paramPattern.exec(text)) !== null) {
      const role = roles[param[1]];
      if (!role || param[2] === '') { continue; }
      out.push({ line, start: param.index + param[0].indexOf('"') + 1, length: param[2].length, role });
    }
  }
  return out;
}

/** Decoration types of the addons' own roles (by colour), recreated when the colours change. @type {Map<string, vscode.TextEditorDecorationType>} */
const roleDecorations = new Map();

/**
 * The colour of an addon role: the user's `dtlReader.roles.<name>` setting,
 * else the addon's.
 *
 * @param {string} name
 * @returns {string}
 */
function roleColor(name) {
  const setting = vscode.workspace.getConfiguration('dtlReader').get('roles', {}) || {};
  return String(setting[name] || (addonRoles.get(name) || {}).color || '');
}

/**
 * Colour the addons' own roles (those with a hex colour) in an editor.
 * Built-in roles are semantic tokens (see pushRoleTokens).
 *
 * @param {vscode.TextEditor} editor
 */
function updateRoleDecorations(editor) {
  if (!editor || editor.document.languageId !== 'dtl') { return; }
  const byRole = new Map();
  for (const range of collectRoleRanges(editor.document)) {
    if (ROLE_TOKEN_TYPES[range.role] || !roleColor(range.role)) { continue; }
    if (!byRole.has(range.role)) { byRole.set(range.role, []); }
    byRole.get(range.role).push(new vscode.Range(range.line, range.start, range.line, range.start + range.length));
  }
  for (const [role, decoration] of roleDecorations) {
    if (!byRole.has(role)) { editor.setDecorations(decoration, []); }
  }
  for (const [role, ranges] of byRole) {
    const key = `${role}:${roleColor(role)}`;
    let decoration = roleDecorations.get(key);
    if (!decoration) {
      decoration = vscode.window.createTextEditorDecorationType({ color: roleColor(role) });
      roleDecorations.set(key, decoration);
    }
    editor.setDecorations(decoration, ranges);
  }
}

/** Forget the decoration types (after the roles' colours changed). */
function resetRoleDecorations() {
  for (const decoration of roleDecorations.values()) { decoration.dispose(); }
  roleDecorations.clear();
}

/**
 * Push the built-in roles' semantic tokens of a document. An addon role
 * without a colour falls back to the built-in role it is `like`.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.SemanticTokensBuilder} builder
 * @param {string[]} tokenTypes - the legend's token types
 */
function pushRoleTokens(document, builder, tokenTypes) {
  for (const range of collectRoleRanges(document)) {
    let role = range.role;
    if (!ROLE_TOKEN_TYPES[role]) {
      if (roleColor(role)) { continue; } // a decoration colours it
      role = (addonRoles.get(role) || {}).like || 'string';
    }
    const index = tokenTypes.indexOf(ROLE_TOKEN_TYPES[role] || ROLE_TOKEN_TYPES.string);
    if (index !== -1) { builder.push(range.line, range.start, range.length, index); }
  }
}

// =============================================================================
// COMPLETION
// =============================================================================

/**
 * Suggestions on a line event: the next part's values, then the options and
 * their values.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.CompletionItem[] | undefined}
 */
function provideLineEventCompletions(document, position) {
  const before = document.lineAt(position.line).text.slice(0, position.character);
  const parsed = parseLineEvent(before);
  if (!parsed || position.character <= parsed.keywordEnd) { return undefined; }
  const definition = parsed.definition;
  const items = [];
  // Inside [options].
  const openBracket = before.lastIndexOf('[');
  if (definition.hasOptions && openBracket > parsed.keywordEnd && !before.slice(openBracket).includes(']')) {
    const inner = before.slice(openBracket + 1);
    const valueMatch = /([A-Za-z_][A-Za-z0-9_]*)\s*=\s*"?([^"\s]*)$/.exec(inner);
    if (valueMatch && /=\s*"?[^"\s]*$/.test(inner)) {
      const alreadyQuoted = /="[^"]*$/.test(inner);
      const role = definition.optionRoles[valueMatch[1]];
      const values = definition.optionValues[valueMatch[1]] || (role ? valuesOf(defaultValueSource(definition.keyword, valueMatch[1], role), document) : []);
      for (const value of values) {
        const item = new vscode.CompletionItem(value, vscode.CompletionItemKind.EnumMember);
        item.insertText = alreadyQuoted ? value : `"${value}"`;
        items.push(item);
      }
      return items;
    }
    const used = new Set((inner.match(/[A-Za-z_][A-Za-z0-9_]*(?=\s*=)/g) || []));
    for (const [name, doc] of Object.entries(definition.options)) {
      if (used.has(name)) { continue; }
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Property);
      item.documentation = new vscode.MarkdownString(doc);
      item.insertText = new vscode.SnippetString(`${name}="$0"`); // Dialogic only reads quoted values
      item.command = { command: 'editor.action.triggerSuggest', title: 'Suggest values' };
      items.push(item);
    }
    return items;
  }
  // The part being typed: the number of parts already finished.
  const typingNew = /\s$/.test(before);
  const index = typingNew ? parsed.parts.length : parsed.parts.length - 1;
  const part = definition.parts[index];
  if (!part) {
    if (definition.hasOptions && typingNew) {
      const item = new vscode.CompletionItem('[options]', vscode.CompletionItemKind.Snippet);
      item.insertText = new vscode.SnippetString('[$0]');
      item.command = { command: 'editor.action.triggerSuggest', title: 'Suggest options' };
      items.push(item);
    }
    return items;
  }
  for (const value of valuesOf(part.values, document)) {
    const item = new vscode.CompletionItem(value, part.role === 'id' ? vscode.CompletionItemKind.Value : vscode.CompletionItemKind.EnumMember);
    item.detail = `${definition.keyword} ${part.name}${part.role === 'id' && part.values.ids ? ` (${part.values.ids})` : ''}`;
    const title = part.values.ids ? require('./custom-events').idTitle(...part.values.ids.split('.'), value) : '';
    if (title) { item.detail += ` - ${title}`; }
    if (part.doc) { item.documentation = new vscode.MarkdownString(part.doc); }
    items.push(item);
  }
  return items;
}

// =============================================================================
// HOVER
// =============================================================================

/**
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.Hover | undefined}
 */
function provideLineEventHover(document, position) {
  const parsed = parseLineEvent(document.lineAt(position.line).text);
  if (!parsed) { return undefined; }
  const at = position.character;
  const definition = parsed.definition;
  const range = (start, end) => new vscode.Range(position.line, start, position.line, end);
  if (at >= parsed.keywordStart && at <= parsed.keywordEnd) {
    return new vscode.Hover(new vscode.MarkdownString(`**${definition.keyword}** \`${definition.syntax}\`\n\n${definition.description}\n\n_From \`${definition.source}\`._`), range(parsed.keywordStart, parsed.keywordEnd));
  }
  for (const written of parsed.parts) {
    if (at >= written.start && at <= written.end) {
      const title = written.part.values.ids ? require('./custom-events').idTitle(...written.part.values.ids.split('.'), written.value) : '';
      return new vscode.Hover(new vscode.MarkdownString(`**${written.part.name}** (${written.part.role})${title ? `: ${title}` : ''}\n\n${written.part.doc}`), range(written.start, written.end));
    }
  }
  for (const param of (parsed.options && parsed.options.params) || []) {
    if (at >= param.keyStart && at <= param.keyStart + param.key.length && definition.options[param.key]) {
      return new vscode.Hover(new vscode.MarkdownString(`**${param.key}**\n\n${definition.options[param.key]}`), range(param.keyStart, param.keyStart + param.key.length));
    }
  }
  return undefined;
}

// =============================================================================
// CHECKS
// =============================================================================

/**
 * A line event missing a required part (lineEventSyntax), an id part not in
 * the ids file (unknownId), a character part naming no character
 * (unknownCharacter).
 *
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findLineEventDiagnostics(document) {
  const diagnostics = [];
  if (lineEvents.size === 0) { return diagnostics; }
  const problems = require('../diagnostics/index');
  const customEvents = require('./custom-events');
  for (let line = 0; line < document.lineCount; line++) {
    const text = document.lineAt(line).text;
    const parsed = parseLineEvent(text);
    if (!parsed) { continue; }
    if (parsed.missing.length > 0) {
      problems.pushDiagnostic(diagnostics, 'lineEventSyntax', new vscode.Range(line, parsed.keywordStart, line, text.length),
        `\`${parsed.definition.keyword}\` needs ${parsed.missing.map(part => `{${part.name}}`).join(' ')}: \`${parsed.definition.syntax}\`.`);
    }
    for (const written of parsed.parts) {
      const values = written.part.values;
      if (written.part.role === 'id' && values.ids && customEvents.cachedIds.has(values.ids)) {
        const known = customEvents.cachedIds.get(values.ids);
        if (written.value !== '' && !written.value.startsWith('{') && !known.has(written.value) && !(values.extra || []).map(String).includes(written.value)) {
          problems.pushDiagnostic(diagnostics, 'unknownId', new vscode.Range(line, written.start, line, written.end),
            `Unknown ${parsed.definition.keyword} ${written.part.name} "${written.value}": not in the project's ids (${customEvents.idsFile()}, ${values.ids}).`);
        }
      }
      if (written.part.role === 'character' && state.projectRootUri && state.declaredProjectData.characters && !written.value.startsWith('{')
        && !(state.cachedCharacterNames || []).includes(syntax.stripCharacterNameQuotes(written.value))) {
        problems.pushDiagnostic(diagnostics, 'unknownCharacter', new vscode.Range(line, written.start, line, written.end),
          `"${written.value}" is not a character of the project.`);
      }
    }
  }
  return diagnostics;
}

/**
 * The ids key and the typed id of an unknownId diagnostic on a line event,
 * read again from its line (null if it isn't one).
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Diagnostic} diagnostic
 * @returns {{key: string, id: string} | null}
 */
function findLineEventIdAt(document, diagnostic) {
  const parsed = parseLineEvent(document.lineAt(diagnostic.range.start.line).text);
  if (!parsed) { return null; }
  const written = parsed.parts.find(candidate => candidate.start === diagnostic.range.start.character && candidate.part.values.ids);
  return written ? { key: written.part.values.ids, id: written.value } : null;
}

Object.assign(module.exports, {
  ROLE_TOKEN_TYPES,
  lineEvents,
  shortcodeRoles,
  shortcodeValues,
  addonRoles,
  commentTags,
  deadBranchSettings,
  textTags,
  syntaxFiles: () => syntaxFiles,
  parseLineSyntax,
  parseLineEvent,
  refreshAddonSyntax,
  isSyntaxFile,
  collectRoleRanges,
  pushRoleTokens,
  updateRoleDecorations,
  resetRoleDecorations,
  provideLineEventCompletions,
  provideLineEventHover,
  findLineEventDiagnostics,
  findLineEventIdAt,
  valuesOf,
});
