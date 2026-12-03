// -----------------------------------------------------------------------------
// UPDATE TRANSLATIONS (2.7.0), the planning part: what Dialogic's "Update
// translations" button (Settings > Translation) would do to the timelines and
// their CSV files, computed without writing anything. No VS Code here: the
// command (update.js) reads the files, shows this plan, and writes it.
//
// Mirrors addons/dialogic/Editor/Settings/CoreSettingsPages/:
//   settings_translation.gd  update_csv_files(): the settings, which CSV a
//                            timeline goes to, the order of the timelines;
//   csv_file.gd              collect_lines_from_timeline() and
//                            update_csv_file_on_disk(): the rows written.
// One difference on purpose: Dialogic re-saves every timeline (each event
// rewritten in its own words); here a line only gets ` #id:<hex>` appended.
// -----------------------------------------------------------------------------

const dialogicLines = require('../timeline/dialogic-lines');

/** Godot's strip_edges(): characters up to the space. */
const strip = text => text.replace(/^[\x00-\x20]+|[\x00-\x20]+$/g, '');
/** Godot's strip_edges(true, false). */
const stripLeft = text => text.replace(/^[\x00-\x20]+/, '');

// =============================================================================
// SETTINGS (project.godot)
// =============================================================================

/** settings_translation.gd: enum TranslationModes / SaveLocationModes. */
const FILE_MODE = { PER_PROJECT: 0, PER_TIMELINE: 1 };
const SAVE_MODE = { INSIDE_TRANSLATION_FOLDER: 0, NEXT_TO_TIMELINE: 1 };

/**
 * The `key=value` lines of a project.godot, by "section/key" (raw values).
 * A value spread over several lines (a dictionary) keeps only its first line.
 *
 * @param {string} text
 * @returns {Map<string, string>}
 */
function readProjectValues(text) {
  const values = new Map();
  let section = '';
  for (const line of text.split(/\r?\n/)) {
    const header = /^\[([^\]]+)\]\s*$/.exec(line);
    if (header) { section = header[1]; continue; }
    const pair = /^([A-Za-z0-9_./-]+)=(.*)$/.exec(line);
    if (pair) { values.set(`${section}/${pair[1]}`, pair[2]); }
  }
  return values;
}

/** A project.godot value: a "string" unescaped, true/false, a number, else the raw text. */
function parseValue(raw) {
  if (raw === undefined) { return undefined; }
  const value = raw.trim();
  if (/^".*"$/.test(value)) { return value.slice(1, -1).replace(/\\(.)/g, (all, ch) => ({ n: '\n', t: '\t' }[ch] || ch)); }
  if (value === 'true' || value === 'false') { return value === 'true'; }
  if (/^-?\d+$/.test(value)) { return parseInt(value, 10); }
  return value;
}

/**
 * Dialogic's translation settings, with Dialogic's defaults for those
 * project.godot leaves out (settings_translation.gd update_csv_files()).
 *
 * @param {string} projectText - project.godot
 */
function readTranslationSettings(projectText) {
  const values = readProjectValues(projectText);
  const get = key => parseValue(values.get(key));
  const or = (value, fallback) => (value === undefined ? fallback : value);
  const fileMode = or(get('dialogic/translation/file_mode'), FILE_MODE.PER_PROJECT);
  const saveMode = or(get('dialogic/translation/save_mode'), SAVE_MODE.NEXT_TO_TIMELINE);
  const folder = String(or(get('dialogic/translation/translation_folder'), 'res://'));
  const intern = {
    fileMode: get('dialogic/translation/intern/file_mode'),
    saveMode: get('dialogic/translation/intern/save_mode'),
    folder: get('dialogic/translation/intern/translation_folder'),
  };
  // _on_update_translations_pressed(): a missing intern setting counts as unchanged.
  const changed = [];
  if (intern.fileMode !== undefined && intern.fileMode !== fileMode) { changed.push('file mode'); }
  if (intern.saveMode !== undefined && intern.saveMode !== saveMode) { changed.push('save location'); }
  if (intern.folder !== undefined && intern.folder !== folder) { changed.push('translation folder'); }
  const counter = get('dialogic/translation/id_counter');
  return {
    fileMode,
    saveMode,
    folder,
    addSeparator: or(get('dialogic/translation/add_separator'), false) === true,
    originalLocale: strip(String(or(get('dialogic/translation/original_locale'), ''))) || String(or(get('internationalization/locale/fallback'), 'en')),
    idCounter: Number.isInteger(counter) ? counter : 16, // DialogicUtil.get_next_translation_id()
    intern,
    changed,
  };
}

/** Godot's String.path_join(). */
const pathJoin = (base, name) => (base.endsWith('/') ? base + name : `${base}/${name}`);

/** settings_translation.gd: the per-project timeline CSV. */
const TIMELINE_CSV_NAME = 'dialogic_timeline_translations.csv';

/**
 * The CSV a timeline's rows go to.
 *
 * @param {string} timelineResPath
 * @param {ReturnType<typeof readTranslationSettings>} settings
 * @returns {string} res:// path
 */
function csvPathOf(timelineResPath, settings) {
  if (settings.fileMode !== FILE_MODE.PER_TIMELINE) { return pathJoin(settings.folder, TIMELINE_CSV_NAME); }
  let base = timelineResPath.endsWith('.dtl') ? timelineResPath.slice(0, -4) : timelineResPath;
  const name = base.split('/').pop();
  if (settings.saveMode === SAVE_MODE.INSIDE_TRANSLATION_FOLDER) { base = pathJoin(settings.folder, `dialogic_${name}`); }
  return `${base}_translation.csv`;
}

/**
 * Sort the entries of one folder the way Godot lists them on Windows (NTFS:
 * by upper case), which is the order Dialogic goes through the timelines in
 * (DialogicResourceUtil.scan_folder()) - so the per-project CSV keeps its order.
 *
 * @param {string[]} names
 * @returns {string[]}
 */
function godotListingOrder(names) {
  return [...names].sort((a, b) => {
    const upperA = a.toUpperCase();
    const upperB = b.toUpperCase();
    return upperA < upperB ? -1 : upperA > upperB ? 1 : 0;
  });
}

// =============================================================================
// THE TEXT OF EACH TRANSLATABLE EVENT (the CSV's original-locale column)
// =============================================================================

/** ASCII whitespace: PCRE's \s, which Godot's RegEx uses (JS \s also takes Unicode spaces). */
const WS = '[ \\t\\n\\r\\f\\v]';

/**
 * The text event's text (event_text.gd from_text()): the speaker and portrait
 * removed, `\` line ends and `\:` undone, `<Empty Text Event>` is empty.
 *
 * @param {string} content - the event's lines (indent removed), joined by "\n", before ` #id:`
 */
function textEventText(content) {
  const source = content.startsWith('\\') ? content.slice(1) : content;
  // event_text.gd:40 - JS has no (?(2)...) conditional: the quoted name first, then the bare one, like PCRE backtracks.
  const speaker = new RegExp(`^${WS}*(?:"[^"\\n]*"|[^(: \\n]*)(?:[^A-Za-z0-9_]*\\(.*\\))?${WS}*(?<!\\\\):`).exec(source);
  let text = speaker ? source.slice(speaker[0].length) : source;
  text = strip(text.split('\\\n').join('\n').split('\\:').join(':'));
  if (text.startsWith('\\')) { text = text.slice(1); }
  return text === '<Empty Text Event>' ? '' : text;
}

/**
 * A shortcode's parameters (event.gd parse_shortcode_parameters()), values
 * with `\"` undone (load_from_shortcode_parameters()). A repeated one: the last.
 *
 * @param {string} shortcode
 * @returns {Map<string, string>}
 */
function shortcodeParameters(shortcode) {
  const parameters = new Map();
  const pattern = /([^\s=]*)\s*=\s*"(\{[^}]*\}|\[[^\]]*\]|(?:[^"]|\\")*|)(?<!\\)"/g;
  for (const match of shortcode.matchAll(pattern)) { parameters.set(match[1], match[2].split('\\"').join('"')); }
  return parameters;
}

/**
 * A choice's text and disabled text (event_choice.gd from_text(), its regex
 * at line 30 walked by hand: JS has no conditional groups).
 *
 * @param {string} content - before ` #id:`
 * @returns {{text: string, disabled_text: string}}
 */
function choiceTexts(content) {
  const line = strip(content);
  const at = line.indexOf('- ');
  if (at === -1) { return { text: '', disabled_text: '' }; } // no match: from_text() keeps the defaults
  let end = at + 2;
  while (end < line.length) {
    if (line[end] === '\\' && line[end + 1] === '|') { end += 2; continue; }
    if (line[end] === '|') { break; }
    const rest = line.slice(end);
    if (/^[^\n]*\|/.test(rest)) { end++; continue; } // a | further on: anything but |
    if (rest.startsWith('[if')) { break; }
    end++;
  }
  const tail = /^\|?\s*(?:\[if(?:[^\][]|\[[^\]]*\])+\])?\s*(?:\[([^\]]*)\])?/.exec(line.slice(end));
  const shortcode = tail && tail[1] ? shortcodeParameters(tail[1]) : new Map();
  return { text: strip(line.slice(at + 2, end)), disabled_text: shortcode.get('alt_text') || '' };
}

/** A label's display name (event_label.gd from_text()). @param {string} content - before ` #id:` */
function labelDisplayName(content) {
  const match = /label +([^(]+)(\((.+)\))?/.exec(strip(content));
  return match && match[3] ? strip(match[3]) : '';
}

/** A text input's texts (event_text_input.gd: its defaults when a parameter is left out). @param {string} content */
function textInputTexts(content) {
  const parameters = shortcodeParameters(content);
  const value = (name, fallback) => (parameters.has(name) ? parameters.get(name) : fallback);
  return { text: value('text', 'Please enter some text:'), placeholder: value('placeholder', ''), default: value('default', '') };
}

/** The translatable events: their event_name and _get_translatable_properties(), in order. */
const TRANSLATABLE = {
  Text: ['text'],
  Choice: ['text', 'disabled_text'],
  Label: ['display_name'],
  'Text Input': ['text', 'placeholder', 'default'],
};

// =============================================================================
// ONE TIMELINE
// =============================================================================

/**
 * What Update does to one timeline: the rows it gives its CSV
 * (collect_lines_from_timeline()), the lines that get a new id, and the
 * events left alone because they aren't closed (a `\` or a `[shortcode` going
 * on to an empty line: Dialogic would rewrite them, the reader won't guess).
 *
 * @param {string} text - the timeline
 * @param {number} counter - id_counter before this timeline
 * @param {{isShortcode: (stripped: string) => boolean, idClosesShortcodes: boolean, addSeparator: boolean}} options
 * @returns {{rows: string[][], edits: Map<number, string>, added: {line: number, key: string}[], skipped: {line: number, reason: string}[], counter: number}}
 */
function collectTimeline(text, counter, options) {
  // Like Dialogic (get_as_text(), then split on "\n"): a CRLF line keeps its "\r", so `Hello \` + CR
  // doesn't go on to the next line. A BOM is not part of the first line (Godot drops it).
  const lines = (text.startsWith('﻿') ? text.slice(1) : text).split('\n');
  const rows = [];
  const edits = new Map();
  const added = [];
  const skipped = [];
  dialogicLines.forEachEventStart(lines, event => {
    const bracket = event.isShortcode ? (/^\[([A-Za-z_][A-Za-z0-9_]*)/.exec(event.stripped) || [])[1] : null;
    const kind = event.claim ? ({ choice: 'Choice', label: 'Label' }[event.claim.event] || null)
      : bracket ? (bracket === 'text_input' ? 'Text Input' : null)
        : 'Text';
    if (!kind) { return; }
    // The event's text, the way DialogicTimeline.process() glues it.
    const parts = [event.stripped];
    let lastLine = event.line;
    for (let line = event.line + 1; line <= event.endLine; line++) {
      const next = stripLeft(lines[line]);
      if (next === '') { break; }
      parts.push(next);
      lastLine = line;
    }
    const content = parts.join('\n');
    const hasIdMark = content.includes('#id:');
    let id = hasIdMark ? strip(content.split('#id:')[1]) : '';
    const before = hasIdMark ? content.split('#id:')[0] : content;
    if (!id) {
      // Choices and labels are one line; a text and a [text_input] may go on to an empty line.
      const closed = kind === 'Text' ? !content.endsWith('\\')
        : kind === 'Text Input' ? (options.idClosesShortcodes ? content.split('#id:')[0] : content).trim().endsWith(']')
          : true;
      if (!closed) {
        skipped.push({ line: event.line, reason: kind === 'Text' ? 'its last line ends with \\ (the text goes on to an empty line)' : 'its [ isn\'t closed by ]' });
        return;
      }
      if (kind === 'Text Input' && !options.idClosesShortcodes) {
        // This Dialogic's is_string_full_event() wants a shortcode line to end with "]": after
        // ` #id:` it glues the next lines into the text input, and its next save flattens them.
        skipped.push({ line: event.line, reason: 'this Dialogic reads the lines after `[text_input ...] #id:` as part of it (they would be lost at its next save): patch is_string_full_event() in addons/dialogic/Resources/event.gd to cut ` #id:` first, then update again' });
        return;
      }
      counter++;
      id = counter.toString(16);
      // The id goes after the event's last line (an empty `#id:` is replaced).
      const idLine = hasIdMark ? event.line + parts.findIndex(part => part.includes('#id:')) : lastLine;
      const current = edits.has(idLine) ? edits.get(idLine) : lines[idLine];
      const cr = current.endsWith('\r') ? '\r' : ''; // the line's own ending stays as it was
      const body = cr ? current.slice(0, -1) : current;
      edits.set(idLine, `${hasIdMark ? body.replace(/[ \t]*#id:.*$/, ` #id:${id}`) : `${body.replace(/[ \t]+$/, '')} #id:${id}`}${cr}`);
      added.push({ line: idLine, key: `${kind}/${id}` });
    }
    const values = kind === 'Text' ? { text: textEventText(before) }
      : kind === 'Choice' ? choiceTexts(before)
        : kind === 'Label' ? { display_name: labelDisplayName(before) }
          : textInputTexts(before);
    for (const property of TRANSLATABLE[kind]) { rows.push([`${kind}/${id}/${property}`, values[property]]); }
  }, { isShortcode: options.isShortcode, idClosesShortcodes: options.idClosesShortcodes });
  if (options.addSeparator) { rows.push(['', '']); }
  return { rows, edits, added, skipped, counter };
}

// =============================================================================
// ONE CSV FILE
// =============================================================================

/**
 * Godot's FileAccess.store_csv_line(): a field is quoted when it has a quote,
 * a comma or a line break; each line ends with "\n".
 *
 * @param {string[]} row
 */
function godotCsvLine(row) {
  return `${row.map(field => (/["\n,]/.test(field) ? `"${field.replace(/"/g, '""')}"` : field)).join(',')}\n`;
}

/**
 * The CSV file Update writes (update_csv_file_on_disk()): the header and the
 * collected rows, each followed by the translations it had (the original
 * column is rewritten), padded to the old header's width. Rows of keys no
 * longer collected are dropped, like Dialogic drops them.
 *
 * @param {string | null} oldText - the file, null when there is none
 * @param {string[][]} collected - [key, original] rows, separators included
 * @param {string} originalLocale
 * @param {(text: string) => string[][]} parseCsv
 * @returns {{write: boolean, text: string, created: boolean, newRows: number, keptRows: number, dropped: {key: string, translated: string[]}[], duplicates: string[], localeColumn: string | null}}
 */
function planCsv(oldText, collected, originalLocale, parseCsv) {
  const lines = [['keys', originalLocale], ...collected];
  const result = { write: false, text: '', created: oldText === null, newRows: 0, keptRows: 0, dropped: [], duplicates: [], localeColumn: null };
  if (lines.length < 2) { return result; } // the locale row only: Dialogic skips the file
  const old = new Map();
  let columnCount = 2;
  let header = [];
  if (oldText !== null) {
    // Godot reads it without its BOM and drops every "\r" (FileAccess.get_line()), even inside quotes.
    const source = oldText.replace(/^﻿/, '').replace(/\r/g, '');
    const rows = parseCsv(source);
    header = rows.length ? rows[0] : [''];
    columnCount = header.length;
    for (const row of rows.length ? rows : [['']]) { old.set(row[0], row); }
    if (source.endsWith('\n')) { old.set('', ['']); } // get_csv_line() at the end of the file
    if (header[0] === 'keys' && header[1] && header[1] !== originalLocale) { result.localeColumn = header[1]; }
  }
  const written = [];
  const seen = new Set();
  for (const line of lines) {
    const key = line[0];
    const row = old.has(key) ? line.concat(old.get(key).slice(2)) : line.slice();
    while (row.length < columnCount) { row.push(''); }
    written.push(row);
    if (key === '' || key === 'keys') { continue; }
    if (seen.has(key) && !result.duplicates.includes(key)) { result.duplicates.push(key); }
    seen.add(key);
    if (old.has(key)) { result.keptRows++; } else { result.newRows++; }
  }
  for (const [key, row] of old) {
    if (key === '' || key === 'keys' || seen.has(key)) { continue; }
    result.dropped.push({ key, translated: row.slice(2).map((value, index) => (value ? header[index + 2] || `column ${index + 3}` : null)).filter(Boolean) });
  }
  result.text = written.map(godotCsvLine).join('');
  result.write = result.text !== oldText;
  result.oldRows = old;
  return result;
}

/** A CSV's old rows by key, as csv_file.gd _init() reads them (old_lines). */
function oldCsvRows(oldText, parseCsv) {
  return oldText === null ? new Map() : planCsv(oldText, [['', '']], '', parseCsv).oldRows;
}

// =============================================================================
// THE WHOLE PROJECT
// =============================================================================

/**
 * Everything Update would write: the timelines' new lines, the CSV files,
 * the new id counter.
 *
 * @param {ReturnType<typeof readTranslationSettings>} settings
 * @param {{resPath: string, text: string}[]} timelines - in Dialogic's order
 * @param {Map<string, string | null>} csvTexts - res:// path -> the CSV now (null: none)
 * @param {{isShortcode: (stripped: string) => boolean, idClosesShortcodes: boolean, parseCsv: (text: string) => string[][]}} options
 */
function planUpdate(settings, timelines, csvTexts, options, resources = {}) {
  let counter = settings.idCounter;
  const perProject = settings.fileMode !== FILE_MODE.PER_TIMELINE;
  const collectedByCsv = new Map();
  const timelinePlans = [];
  for (const timeline of timelines) {
    const csvPath = csvPathOf(timeline.resPath, settings);
    // Per timeline, Dialogic passes `false` for the separator (settings_translation.gd:310).
    const collected = collectTimeline(timeline.text, counter, { isShortcode: options.isShortcode, idClosesShortcodes: options.idClosesShortcodes, addSeparator: perProject && settings.addSeparator });
    counter = collected.counter;
    if (!collectedByCsv.has(csvPath)) { collectedByCsv.set(csvPath, []); }
    collectedByCsv.get(csvPath).push(...collected.rows);
    timelinePlans.push({ resPath: timeline.resPath, csvPath, edits: collected.edits, added: collected.added, skipped: collected.skipped });
  }
  // Then the glossaries (in project.godot's list order), then the characters: the id counter goes on.
  const extra = require('./update-resources');
  const csvText = resPath => (csvTexts.has(resPath) ? csvTexts.get(resPath) : null);
  const collect = (csvPath, rows) => {
    if (!collectedByCsv.has(csvPath)) { collectedByCsv.set(csvPath, []); }
    collectedByCsv.get(csvPath).push(...rows);
  };
  const errors = [];
  const glossaryPlans = [];
  const glossaries = resources.glossaries || [];
  const latestGlossary = new Map(); // a glossary listed twice: Dialogic's second pass sees the ids of the first
  for (const glossary of glossaries) {
    const csvPath = extra.glossaryCsvPathOf(glossary.resPath, settings, glossaries[0].resPath);
    const input = latestGlossary.has(glossary.resPath) ? latestGlossary.get(glossary.resPath) : glossary.text;
    let collected;
    try { collected = extra.collectGlossary(input, counter, settings.addSeparator); } catch (error) {
      errors.push(`${glossary.resPath} could not be read (${error.message})`);
      continue;
    }
    counter = collected.counter;
    // Per timeline, Dialogic writes the glossary's CSV again on the second pass: only that pass's rows.
    if (!perProject && latestGlossary.has(glossary.resPath)) { collectedByCsv.set(csvPath, []); }
    collect(csvPath, collected.rows);
    const keys = extra.glossaryTranslationKeys(collected.glossaryId, collectedByCsv.get(csvPath), oldCsvRows(csvText(csvPath), options.parseCsv).values());
    const text = extra.glossaryText(input, collected, keys);
    latestGlossary.set(glossary.resPath, text);
    glossaryPlans.push({ resPath: glossary.resPath, csvPath, newIds: collected.newIds, skipped: collected.skipped, aliasesAdded: collected.aliasesAdded, text, write: text !== glossary.text });
  }
  let characterPlans = [];
  let characterDuplicates = [];
  if (resources.characters) {
    const collected = extra.collectCharacters(resources.characters, counter, settings.addSeparator);
    counter = collected.counter;
    collected.skipped.forEach(item => errors.push(`${item.resPath} could not be read (${item.reason})`));
    collect(extra.characterCsvPath(settings), collected.rows);
    characterPlans = collected.plans;
    characterDuplicates = collected.duplicates;
  }
  const csvPlans = [];
  for (const [resPath, rows] of collectedByCsv) {
    const text = csvTexts.has(resPath) ? csvTexts.get(resPath) : null;
    // Per timeline, two timelines of the same name share one CSV: Dialogic writes it twice (the
    // second keeps only its own rows); here both timelines' rows are kept, and the preview says so.
    const sharedBy = timelinePlans.filter(timeline => timeline.csvPath === resPath).map(timeline => timeline.resPath);
    csvPlans.push({ resPath, sharedBy: !perProject && sharedBy.length > 1 ? sharedBy : [], ...planCsv(text, rows, settings.originalLocale, options.parseCsv) });
  }
  return { settings, timelines: timelinePlans, glossaries: glossaryPlans, characters: characterPlans, characterDuplicates, csvs: csvPlans, errors, counterBefore: settings.idCounter, counterAfter: counter };
}

/**
 * A timeline's text with its edits applied, its line endings (and BOM) kept.
 *
 * @param {string} text
 * @param {Map<number, string>} edits
 */
function applyEdits(text, edits) {
  // Lines split on "\n" as collectTimeline() does: each keeps its own "\r" (mixed endings stay mixed).
  const bom = text.startsWith('﻿') ? '﻿' : '';
  const lines = text.slice(bom.length).split('\n');
  for (const [line, newText] of edits) { lines[line] = newText; }
  return bom + lines.join('\n');
}

/**
 * project.godot with [dialogic] settings set (raw values), the rest untouched.
 * A setting not there yet goes right under the section's header.
 *
 * @param {string} text
 * @param {Map<string, string>} settings - key inside [dialogic] -> raw value
 * @returns {string | null} null when there is no [dialogic] section
 */
function setDialogicSettings(text, settings) {
  return setSectionSettings(text, 'dialogic', settings);
}

/**
 * project.godot with settings of one section set (raw values); see setDialogicSettings.
 *
 * @param {string} text
 * @param {string} sectionName - e.g. "internationalization"
 * @param {Map<string, string>} settings
 * @returns {string | null} null when there is no such section
 */
function setSectionSettings(text, sectionName, settings) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = text.split(/\r?\n/);
  const section = lines.findIndex(line => line.trim() === `[${sectionName}]`);
  if (section === -1) { return null; }
  let end = lines.findIndex((line, index) => index > section && /^\[[^\]]+\]\s*$/.test(line));
  if (end === -1) { end = lines.length; }
  const toInsert = [];
  for (const [key, value] of settings) {
    const at = lines.findIndex((line, index) => index > section && index < end && line.startsWith(`${key}=`));
    if (at === -1) { toInsert.push(`${key}=${value}`); } else { lines[at] = `${key}=${value}`; }
  }
  lines.splice(section + 1, 0, ...toInsert);
  return lines.join(eol);
}

module.exports = {
  FILE_MODE,
  SAVE_MODE,
  readTranslationSettings,
  csvPathOf,
  godotListingOrder,
  textEventText,
  choiceTexts,
  labelDisplayName,
  textInputTexts,
  collectTimeline,
  godotCsvLine,
  planCsv,
  planUpdate,
  applyEdits,
  setDialogicSettings,
  setSectionSettings,
  oldCsvRows,
  readProjectValues,
};
