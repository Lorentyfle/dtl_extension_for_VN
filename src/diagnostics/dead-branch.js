// -----------------------------------------------------------------------------
// deadBranch (2.6.0, M7): an `if` / `elif` / `else` / choice that can never
// run because of the values its variables can have - counted over EVERY
// write of the whole project, in any order (a value carried over from another
// timeline, or written later and brought back by a jump or a load, is a write
// somewhere). Never a guess:
//   - a variable is "anything possible" (never flagged) as soon as one write
//     isn't fully understood: a computed set (+=, an expression, {other}), a
//     text_input, an event or a `do` naming it, a script / scene / resource /
//     json mentioning it (or building its name), an "external" folder;
//   - a condition the reader can't evaluate completely leaves its branch alone;
//   - each hit lists its proof (the default and every write, with links);
//   - `## @not_dead` above an if / elif / choice silences it.
// Off by default (dtlReader.diagnostics.deadBranch = "off"): run the report
// (DTL Reader: Dead branch report) and judge its hits before turning it on.
// Dialogic: an `if` whose expression fails counts as false
// (Modules/Condition/event_condition.gd, subsystem_expression.gd execute_condition).
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const syntax = require('../timeline/syntax');
const { tokenize } = require('../timeline/expression');

/** How many value combinations a condition chain is evaluated on, at most. */
const MAX_COMBINATIONS = 4096;

// =============================================================================
// VALUES
// =============================================================================

/**
 * A Godot literal as a value, or undefined when it isn't a plain literal.
 *
 * @param {string} raw
 * @returns {{type: string, v: any} | undefined}
 */
function literalValue(raw) {
  const text = String(raw).trim();
  if (/^-?\d+$/.test(text)) { return { type: 'int', v: Number(text) }; }
  if (/^-?(?:\d+\.\d*|\.\d+)(?:e-?\d+)?$/i.test(text)) { return { type: 'float', v: Number(text) }; }
  if (text === 'true' || text === 'false') { return { type: 'bool', v: text === 'true' }; }
  const quoted = /^&?"((?:[^"\\]|\\.)*)"$/.exec(text) || /^'((?:[^'\\]|\\.)*)'$/.exec(text);
  // A text holding {braces}: Dialogic replaces them first, so it isn't a plain value.
  if (quoted && !quoted[1].includes('{')) { return { type: 'String', v: quoted[1].replace(/\\(.)/g, '$1') }; }
  return undefined;
}

/** @param {{type: string, v: any}} value @returns {string} */
const valueKey = value => `${value.type}:${value.v}`;
/** @param {{type: string, v: any}} value @returns {string} */
const showValue = value => (value.type === 'String' ? `"${value.v}"` : String(value.v));

// =============================================================================
// WHO WRITES WHAT (the whole project)
// =============================================================================

/**
 * What the project's other files say about the variables: per file, the
 * dotted names it writes (or may write), and whether it writes names it
 * builds (then every variable is "anything possible", unless that file is in
 * the addons' "deadbranch.ignore_writers").
 *
 * @type {Map<string, {writes: Set<string>, aliases: Set<string>, dynamic: string | null}>}
 */
const fileIndex = new Map();
/** Timelines not registered in project.godot (mods...): res path -> lines. @type {Map<string, string[]>} */
const extraTimelines = new Map();
let indexReady = false;

/** Whether the check is on (the index is only built then). */
const isEnabled = () => vscode.workspace.getConfiguration('dtlReader').get('diagnostics.deadBranch', 'off') !== 'off';

/** Methods of Dialogic's variable storage (a Dictionary): `VAR.db.set("x", v)` names the folder `db`. */
const STORAGE_METHODS = new Set(['set', 'get', 'erase', 'merge', 'clear', 'has', 'keys', 'values', 'set_variable', 'get_variable', 'set_dialogic_variable', 'Set', 'Get']);

/**
 * Every name a piece of code may refer to a variable or folder by: each
 * dotted name with all its suffixes down to its last part ("Dialogic.VAR.a.b"
 * gives "VAR.a.b", "a.b", "b"), the folder of a name being built ("a.b." + x),
 * the texts in quotes ("db", "a.b"), and a storage method's receiver
 * ("VAR.db.set(" gives "db").
 *
 * @param {string} code
 * @returns {Set<string>}
 */
function codeNames(code) {
  const out = new Set();
  const addChain = chain => {
    const parts = chain.split('.').filter(Boolean);
    if (parts.length > 1 && STORAGE_METHODS.has(parts[parts.length - 1])) { addChain(parts.slice(0, -1).join('.')); }
    for (let start = 0; start < parts.length; start++) { out.add(parts.slice(start).join('.')); }
  };
  for (const match of code.matchAll(/[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*\.?/g)) { addChain(match[0].replace(/\.$/, '')); }
  for (const match of code.matchAll(/["']([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\.?["']/g)) { addChain(match[1]); }
  return out;
}

/** A line without its comment (a "#" inside quotes isn't one). */
function stripComment(line) {
  let quote = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quote) {
      if (ch === '\\') { i++; } else if (ch === quote) { quote = null; }
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '#' || (ch === '/' && line[i + 1] === '/')) {
      return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Read what one non-timeline file writes. A .gd line naming a variable is a
 * write when it assigns it, calls a setter on it, or aliases its folder
 * (`var f = Dialogic.VAR.db`); a setter or an index whose name isn't a
 * literal, or a script loading timelines from user://, writes names it builds.
 * Other files (scenes, resources, json, C#...): any mention counts.
 *
 * @param {string} resPath
 * @param {string} text
 */
function indexFile(resPath, text) {
  fileIndex.set(resPath, readFileWrites(resPath, text));
  fileIndexVersion++;
}

/**
 * What one file writes (see indexFile).
 *
 * @param {string} resPath
 * @param {string} text
 * @returns {{writes: Set<string>, aliases: Set<string>, dynamic: string | null}}
 */
function readFileWrites(resPath, text) {
  // storage: names on a line touching Dialogic's variable storage (VAR, a setter),
  // the only place a lone folder name ("laripo") can mean the whole folder.
  const entry = { writes: new Set(), aliases: new Set(), storage: new Set(), dynamic: null };
  if (!/\.gd$/i.test(resPath)) {
    for (const name of codeNames(text)) { entry.writes.add(name); }
    return entry;
  }
  // Timelines loaded at runtime from outside the project (mods in user://): any write possible.
  if (/user:\/\//.test(text) && /\.dtl\b|load_timeline|DialogicTimeline|timeline_from/i.test(text)) { entry.dynamic = `${resPath} (mentions user:// and timelines: it may run timelines from outside the project)`; }
  text.split(/\r?\n/).forEach((line, index) => {
    const code = stripComment(line);
    if (!code.trim()) { return; }
    const where = `${resPath}:${index + 1}`;
    // A setter whose name isn't one whole literal ("a." + x, a variable): anything possible, for every variable.
    for (const call of code.matchAll(/\b(?:set_variable|set_dialogic_variable)\s*\(\s*|\bVAR\b[A-Za-z0-9_.]*\.set\s*\(\s*/g)) {
      const rest = code.slice(call.index + call[0].length);
      if (!/^(?:"[^"]*"|'[^']*')\s*[,)]/.test(rest) && !entry.dynamic) { entry.dynamic = where; }
    }
    const assignment = /(?:\+=|-=|\*=|\/=|%=|(?<![=!<>:])=(?!=))/.exec(code);
    // VAR[...] = with a name that isn't a literal: anything possible too.
    if (assignment && /\b(?:VAR|var_storage)\b[^=]*\[\s*(?!["'])/.test(code.slice(0, assignment.index)) && !entry.dynamic) { entry.dynamic = where; }
    // The whole storage kept in a variable (writable with any key through it), replaced,
    // merged into, or a folder fetched by a built name: anything possible too.
    if (!entry.dynamic && (
      (assignment && /^\s*(?:Dialogic\.)?VAR(?:\.var_storage)?\s*$|^\s*[A-Za-z_][A-Za-z0-9_.]*\.var_storage\s*$/.test(code.slice(assignment.index + 1).replace(/^=/, '')))
      || (assignment && /\b(?:VAR|var_storage)\s*$/.test(code.slice(0, assignment.index).trim()))
      || /\b(?:VAR|var_storage)\b[A-Za-z0-9_.]*\.merge\s*\(/.test(code)
      || /\bVAR\b[A-Za-z0-9_.]*\.get\s*\(\s*(?!["'])/.test(code))) { entry.dynamic = where; }
    const names = codeNames(code);
    if (names.size === 0) { return; }
    if (/\bVAR\b|\bvar_storage\b|\b(?:set_variable|set_dialogic_variable|get_variable)\s*\(/.test(code)) {
      for (const name of names) { entry.storage.add(name); }
      for (const match of code.matchAll(/["']([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)+)["']/g)) { for (const name of codeNames(`"${match[1]}"`)) { entry.writes.add(name); } }
    }
    if (/\b(?:set_variable|set_dialogic_variable)\s*\(|\.(?:set|erase|merge|clear|Set)\s*\(/.test(code)) {
      for (const name of names) { entry.writes.add(name); }
      return;
    }
    if (!assignment) { return; }
    for (const name of codeNames(code.slice(0, assignment.index))) { entry.writes.add(name); }
    // The right side: a folder copied into a variable is an alias that can be written through.
    for (const name of codeNames(code.slice(assignment.index + 1))) { entry.aliases.add(name); }
  });
  return entry;
}

/**
 * Re-read the project's files for the writes (only while the check is on):
 * scripts, scenes, resources, json files, and the timelines Dialogic doesn't list.
 */
async function refreshDeadBranchSources(force = false) {
  // While a forced build (the report) runs, a refresh with the check off leaves it alone.
  if (!force && (reportRunning || forcedBuilds > 0)) { return; }
  if (!state.projectRootUri || (!isEnabled() && !force)) { fileIndex.clear(); extraTimelines.clear(); indexReady = false; return; }
  const generation = ++refreshGeneration;
  if (force) { forcedBuilds++; }
  try {
    await buildDeadBranchSources(generation);
  } finally {
    if (force) { forcedBuilds--; }
  }
}

/** How many forced builds are running. */
let forcedBuilds = 0;

/**
 * Read the files and swap the index in, unless a newer build started meanwhile.
 *
 * @param {number} generation
 */
async function buildDeadBranchSources(generation) {
  indexReady = false;
  const newIndex = new Map();
  const newTimelines = new Map();
  const project = require('../project');
  const registered = new Set([...state.cachedTimelinePaths.values()].map(path => path.toLowerCase()));
  // Its own list of the files (the shared one can be reset by a project refresh meanwhile).
  let uris = [];
  try { uris = await vscode.workspace.findFiles('**/*.{gd,cs,tscn,tres,scn,json,cfg,ini,dtl}', '**/{.git,.godot,node_modules}/**'); } catch (error) { uris = []; }
  let candidates = 0;
  let failures = 0;
  for (const uri of uris) {
    const resPath = project.toResPath(uri);
    if (!resPath) { continue; }
    const lower = resPath.toLowerCase();
    if (lower.startsWith('res://addons/dialogic/')) { continue; } // Dialogic itself (its editor and subsystems)
    const isTimeline = lower.endsWith('.dtl');
    if (!isTimeline && !SOURCE_FILES.test(lower)) { continue; }
    if (isTimeline && registered.has(lower)) { continue; }
    candidates++;
    try {
      const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
      if (isTimeline) { newTimelines.set(resPath, text.split(/\r?\n/)); } else { newIndex.set(resPath, readFileWrites(resPath, text)); }
    } catch (error) { failures++; }
  }
  if (generation !== refreshGeneration) { return; } // a newer refresh started: it wins
  // Fail closed: files exist but none (or few) could be read - judging now could call a live branch dead.
  if (candidates > 0 && failures * 10 > candidates) { indexReady = false; return; }
  fileIndex.clear();
  for (const [key, value] of newIndex) { fileIndex.set(key, value); }
  extraTimelines.clear();
  for (const [key, value] of newTimelines) { extraTimelines.set(key, value); }
  fileIndexVersion++;
  indexReady = true;
  // Files saved while it read the project: their newer contents win.
  const changed = [...changedDuringBuild];
  changedDuringBuild.clear();
  for (const [uri, deleted] of changed) { await onSourceChanged(uri, deleted); }
}

/** The kinds of files whose writes count (besides timelines). */
const SOURCE_FILES = /\.(?:gd|cs|tscn|tres|scn|json|cfg|ini)$/;
/** Files saved while a build reads the project. @type {Map<vscode.Uri, boolean>} */
const changedDuringBuild = new Map();
/** Bumped whenever the index changes (the file-writes summary is recomputed then). */
let fileIndexVersion = 0;

/** The refresh in progress (an older one finishing late doesn't overwrite a newer one). */
let refreshGeneration = 0;
/** The report is reading the project (a refresh doesn't clear its index meanwhile). */
let reportRunning = false;

/**
 * A file was saved or created: re-read its writes (or drop them when deleted).
 *
 * @param {vscode.Uri} uri
 * @param {boolean} deleted
 */
async function onSourceChanged(uri, deleted) {
  if (/[\\/]\.(?:godot|git)[\\/]/.test(uri.fsPath)) { return; } // Godot's cache, git: never sources
  if (refreshGeneration > 0 && !indexReady) { changedDuringBuild.set(uri, deleted); return; }
  if (!indexReady || (!isEnabled() && !reportRunning)) { return; }
  const project = require('../project');
  const resPath = project.toResPath(uri);
  if (!resPath || resPath.toLowerCase().startsWith('res://addons/dialogic/')) { return; }
  if (!/\.dtl$/i.test(resPath) && !SOURCE_FILES.test(resPath.toLowerCase())) { return; }
  const isTimeline = /\.dtl$/i.test(resPath);
  if (isTimeline && [...state.cachedTimelinePaths.values()].some(path => path.toLowerCase() === resPath.toLowerCase())) { return; }
  if (deleted) { fileIndex.delete(resPath); extraTimelines.delete(resPath); fileIndexVersion++; } else {
    try {
      const text = Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8');
      if (isTimeline) { extraTimelines.set(resPath, text.split(/\r?\n/)); } else { indexFile(resPath, text); }
    } catch (error) { return; }
  }
  require('./index').refreshAllDiagnostics();
}

/** The addons' "deadbranch" settings (dtl_syntax.json): external folders, writers to ignore. */
function addonSettings() {
  const out = { external: [], ignoreWriters: [], oldSaves: false };
  for (const file of require('../features/addon-syntax').deadBranchSettings) {
    out.external.push(...file.external);
    out.ignoreWriters.push(...file.ignoreWriters);
    if (file.oldSaves) { out.oldSaves = true; }
  }
  return out;
}

/** The file-writes summary, kept until the index or the settings change. */
let summaryCache = { key: '', value: null };

/**
 * What the other files write, summarized: variable or folder -> the reason
 * it can hold anything, and the scripts writing names they build.
 */
function fileWritesSummary(settings, globMatches, under, variables) {
  const key = `${fileIndexVersion}|${JSON.stringify(settings)}|${variables.size}|${[...variables.keys()].length}`;
  if (summaryCache.key === key && summaryCache.value) { return summaryCache.value; }
  const reasons = new Map();
  const builders = [];
  for (const [resPath, entry] of fileIndex) {
    if (settings.ignoreWriters.some(glob => globMatches(glob, resPath))) { continue; }
    if (entry.dynamic) { builders.push(entry.dynamic); }
    // A lone name (no dot) is a top-level variable, or a whole folder only where the
    // line touches the variable storage: "laripo" in a res://laripo/ path writes nothing.
    const keyOf = name => (under.get(name) || []).some(path => path !== name && entry.writes.has(path.slice(name.length + 1).split('.')[0]));
    const counts = name => under.has(name) && (name.includes('.') || variables.has(name) || entry.storage.has(name) || keyOf(name));
    for (const name of entry.writes) { if (counts(name) && !reasons.has(name)) { reasons.set(name, `${resPath} writes it`); } }
    // A folder (not a single variable) copied into a script variable can be written through it.
    for (const name of entry.aliases) { if (counts(name) && !variables.has(name) && entry.storage.has(name) && !reasons.has(name)) { reasons.set(name, `${resPath} keeps its folder in a variable`); } }
  }
  // Saves from an older version can hold values no current write makes (dtl_syntax.json deadbranch.saves_from_old_versions).
  if (settings.oldSaves) { builders.unshift('saves from older versions may hold any value (dtl_syntax.json deadbranch.saves_from_old_versions)'); }
  const value = { reasons, builders, dynamic: builders[0] || null };
  summaryCache = { key, value };
  return value;
}

/**
 * What each variable can hold, over the whole project: its default and every
 * write; "anything possible" with the reason as soon as one isn't understood.
 *
 * @returns {{variables: Map<string, {any: string | null, values: Map<string, {value: object, sources: {where: string, uri: vscode.Uri | null, line: number}[]}>}>, dynamic: string | null}}
 */
function variableModel() {
  const problems = require('./index');
  return problems.oncePerRound('deadBranchModel', () => {
    const project = require('../project');
    const settings = addonSettings();
    const globMatches = require('../features/comment-tags').globMatches;
    const variables = new Map();
    // ---- the declared variables and their defaults
    const walk = (level, prefix) => {
      for (const [name, node] of level) {
        const path = prefix ? `${prefix}.${name}` : name;
        if (node.children) { walk(node.children, path); continue; }
        const value = literalValue(node.value);
        // mixed: some write of unknown type; arith: changed by += -= *= /= with a number.
        const info = { any: value ? null : `its default (${node.value}) isn't a plain value`, values: new Map(), mixed: !value, arith: false };
        if (value) { info.values.set(valueKey(value), { value, sources: [{ where: 'its default in project.godot', uri: null, line: -1 }] }); }
        if (settings.external.some(folder => path === folder || path.startsWith(`${folder}.`))) { info.any = 'its folder is marked "external" (dtl_syntax.json deadbranch)'; info.mixed = true; }
        variables.set(path, info);
      }
    };
    walk(state.cachedVariablesTree, '');
    // Each variable under every folder of its path ("a" and "a.b" hold "a.b.c").
    const under = new Map();
    for (const path of variables.keys()) {
      const parts = path.split('.');
      for (let length = 1; length <= parts.length; length++) {
        const prefix = parts.slice(0, length).join('.');
        if (!under.has(prefix)) { under.set(prefix, []); }
        under.get(prefix).push(path);
      }
    }
    const anyOf = (path, reason) => {
      for (const name of under.get(path) || []) {
        const info = variables.get(name);
        if (!info.any) { info.any = reason; }
        info.mixed = true;
      }
    };
    // ---- the other files' writes (summarized once per index change)
    const summary = fileWritesSummary(settings, globMatches, under, variables);
    for (const [path, reason] of summary.reasons) { anyOf(path, reason); }
    const dynamic = summary.dynamic;
    // ---- the timelines' writes
    const timelines = new Map();
    for (const [identifier, lines] of project.currentTimelineLines()) {
      const resPath = state.cachedTimelinePaths.get(identifier);
      timelines.set(identifier, { lines, uri: resPath ? project.resolveResourcePath(resPath) : (identifier.startsWith('file:') ? vscode.Uri.parse(identifier) : null) });
    }
    for (const [resPath, lines] of extraTimelines) { timelines.set(resPath, { lines, uri: project.resolveResourcePath(resPath) }); }
    for (const [identifier, { lines, uri }] of timelines) {
      const name = identifier.startsWith('file:') ? decodeURIComponent(identifier.split('/').pop()) : identifier.split('/').pop();
      lines.forEach((text, line) => {
        const stripped = text.trim();
        if (stripped === '' || stripped.startsWith('#')) { return; }
        const where = `${name}:${line + 1}`;
        const set = /^set\s*(?:\{([^}]*)\}|([A-Za-z_][A-Za-z0-9_.]*))\s*(=|\+=|-=|\*=|\/=)\s*(.*?)\s*(?:#id:\S+)?$/.exec(stripped);
        if (!set && /^set/.test(stripped)) {
          // Dialogic reads any line starting with "set" as a set event: what it names may be written.
          for (const path of codeNames(stripped.replace(/[{}]/g, ' '))) { if (path.includes('.') || variables.has(path)) { anyOf(path, `${where} may set it (a set line the reader can't read)`); } }
          return;
        }
        if (set) {
          const path = (set[1] !== undefined ? set[1] : set[2]).trim();
          const value = set[3] === '=' ? literalValue(set[4]) : undefined;
          if (!variables.has(path)) { anyOf(path, `${where} sets it as a whole folder`); return; }
          const info = variables.get(path);
          if (!value) {
            info.any = info.any || `${where} computes it (${set[3]} ${set[4]})`;
            // += 1 on a number keeps a number; anything else may be any type.
            const step = literalValue(set[4]);
            if (set[3] !== '=' && step && (step.type === 'int' || step.type === 'float')) { info.arith = true; } else { info.mixed = true; }
            return;
          }
          const key = valueKey(value);
          if (!info.values.has(key)) { info.values.set(key, { value, sources: [] }); }
          info.values.get(key).sources.push({ where, uri, line });
          return;
        }
        // Read-only places: a condition, a text's {braces}. Anything else naming a variable writes it as far as the reader knows.
        if (/^(?:if|elif)\s/.test(stripped) || stripped === 'else:' || stripped.startsWith('else')) { return; }
        const named = [...stripped.matchAll(/"\{?([A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*)*)\}?"/g)].map(match => match[1]);
        if (/^\[text_input\b/.test(stripped)) {
          const target = (/\bvar\s*=\s*"\{?([^"{}]+)\}?"/.exec(stripped) || [])[1];
          if (target) { anyOf(target.trim(), `${where} asks the player for it (text_input)`); }
          return;
        }
        // A do call: every name it mentions (VAR.db.set("x", 1) names db). An event: its quoted names.
        if (/^do\s/.test(stripped)) {
          const storage = /\bVAR\b|\b(?:set_variable|set_dialogic_variable)\s*\(/.test(stripped);
          for (const path of codeNames(stripped.slice(2))) {
            if (path.includes('.') || variables.has(path) || storage) { anyOf(path, `${where} passes it to a do call`); }
          }
        } else if (/^\[/.test(stripped)) {
          for (const path of named) { for (const name of codeNames(`"${path}"`)) { if (name.includes('.') || variables.has(name)) { anyOf(name, `${where} passes it to an event`); } } }
        }
      });
    }
    return { variables, dynamic, builders: summary.builders };
  });
}

// =============================================================================
// EVALUATING A CONDITION
// =============================================================================

/**
 * Parse a condition into a small tree: literals, {variables}, and / or / not,
 * comparisons, arithmetic. Anything else (a call, a name, a member) is an
 * "unknown" node: the condition then isn't judged.
 *
 * @param {string} source
 * @returns {object | null}
 */
function parseCondition(source) {
  const { tokens, error } = tokenize(source);
  if (error) { return null; }
  let index = 0;
  const peek = () => tokens[index];
  const next = () => tokens[index++];
  const isOp = (...texts) => peek().kind === 'op' && texts.includes(peek().text);
  const isWord = (...texts) => peek().kind === 'name' && texts.includes(peek().text);
  const binary = (sub, operators) => () => {
    let left = sub();
    while ((peek().kind === 'op' || peek().kind === 'name') && operators.includes(peek().text)) {
      const operator = next().text;
      left = { kind: 'binary', operator: { '&&': 'and', '||': 'or' }[operator] || operator, left, right: sub() };
    }
    return left;
  };
  const primary = () => {
    const token = next();
    // A number written another way (1e3, 0x10, 1_000), a text holding {braces}: not judged.
    if (token.kind === 'number' || token.kind === 'string') {
      const value = literalValue(token.text);
      if (!value) { throw new Error('unknown'); }
      return { kind: 'literal', value };
    }
    if (token.kind === 'var') { return /^[A-Za-z_][A-Za-z0-9_.]*$/.test(token.text.trim()) ? { kind: 'var', path: token.text.trim() } : { kind: 'unknown' }; }
    if (token.kind === 'name' && (token.text === 'true' || token.text === 'false')) { return { kind: 'literal', value: { type: 'bool', v: token.text === 'true' } }; }
    if (token.kind === 'op' && token.text === '(') {
      const inner = orExpression();
      if (!isOp(')')) { throw new Error('unclosed'); }
      next();
      return inner;
    }
    throw new Error('unknown');
  };
  const postfix = () => {
    const value = primary();
    if (isOp('.', '(', '[')) { throw new Error('unknown'); } // a member, a call, an index: not judged
    return value;
  };
  const unary = () => {
    if (isOp('-')) { next(); return { kind: 'negate', operand: unary() }; }
    if (isWord('not') || isOp('!')) {
      next();
      const operand = unary();
      // `not {a} == 1`: how tightly Godot binds `not` there isn't sure - not judged.
      if (peek().kind === 'op' && ['==', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '%'].includes(peek().text)) { throw new Error('unknown'); }
      return { kind: 'not', operand };
    }
    return postfix();
  };
  const multiply = binary(unary, ['*', '/', '%']);
  const add = binary(multiply, ['+', '-']);
  const compare = binary(add, ['==', '!=', '<', '>', '<=', '>=']);
  const andExpression = binary(compare, ['and', '&&']);
  const orExpression = binary(andExpression, ['or', '||']);
  try {
    const tree = orExpression();
    return peek().kind === 'end' ? tree : null;
  } catch (error) {
    return null;
  }
}

/** The variables a tree reads. */
function variablesOf(tree, out = new Set()) {
  if (!tree) { return out; }
  if (tree.kind === 'var') { out.add(tree.path); }
  for (const child of [tree.left, tree.right, tree.operand]) { if (child) { variablesOf(child, out); } }
  return out;
}

/**
 * Evaluate a tree as Godot's Expression would, on values. A type Godot
 * refuses (a number compared to a text...) is an error: Dialogic then counts
 * the condition as false.
 *
 * @returns {{type: string, v: any}} type "error" on an error
 */
function evaluate(tree, values) {
  const error = { type: 'error' };
  const unknown = { type: 'unknown' };
  const numeric = value => value.type === 'int' || value.type === 'float';
  switch (tree.kind) {
    case 'literal': return tree.value;
    case 'var': return values.get(tree.path) || unknown;
    case 'negate': {
      const operand = evaluate(tree.operand, values);
      if (operand.type === 'error' || operand.type === 'unknown') { return operand; }
      return numeric(operand) ? { type: operand.type, v: -operand.v } : unknown;
    }
    case 'not': {
      const operand = evaluate(tree.operand, values);
      if (operand.type === 'error' || operand.type === 'unknown') { return operand; }
      return operand.type === 'bool' ? { type: 'bool', v: !operand.v } : unknown;
    }
    case 'binary': {
      // Godot's Expression evaluates both sides (no short-circuit): an error on either fails it.
      const left = evaluate(tree.left, values);
      const right = evaluate(tree.right, values);
      if (left.type === 'error' || right.type === 'error') { return error; }
      if (left.type === 'unknown' || right.type === 'unknown') { return unknown; }
      if (tree.operator === 'and' || tree.operator === 'or') {
        if (left.type !== 'bool' || right.type !== 'bool') { return unknown; }
        return { type: 'bool', v: tree.operator === 'and' ? left.v && right.v : left.v || right.v };
      }
      if (['==', '!='].includes(tree.operator)) {
        // Different types (a text and a number, a bool and an int): not sure what Godot says - not judged.
        if (!(numeric(left) && numeric(right)) && left.type !== right.type) { return unknown; }
        const same = left.v === right.v;
        return { type: 'bool', v: tree.operator === '==' ? same : !same };
      }
      if (['<', '>', '<=', '>='].includes(tree.operator)) {
        if (!(numeric(left) && numeric(right)) && !(left.type === 'String' && right.type === 'String')) { return unknown; }
        return { type: 'bool', v: { '<': left.v < right.v, '>': left.v > right.v, '<=': left.v <= right.v, '>=': left.v >= right.v }[tree.operator] };
      }
      if (tree.operator === '+' && left.type === 'String' && right.type === 'String') { return { type: 'String', v: left.v + right.v }; }
      if (!(numeric(left) && numeric(right))) { return unknown; }
      const type = left.type === 'float' || right.type === 'float' ? 'float' : 'int';
      if ((tree.operator === '/' || tree.operator === '%') && (right.v === 0 || type === 'float')) { return unknown; } // inf, float modulo: not judged
      let v = { '+': left.v + right.v, '-': left.v - right.v, '*': left.v * right.v, '/': left.v / right.v, '%': left.v % right.v }[tree.operator];
      if (type === 'int' && (tree.operator === '/' || tree.operator === '%')) { v = Math.trunc(v); }
      return { type, v };
    }
    default: return unknown;
  }
}

/** Godot's truthiness of a condition's result. */
function truthy(value) {
  if (value.type === 'bool') { return value.v; }
  if (value.type === 'int' || value.type === 'float') { return value.v !== 0; }
  if (value.type === 'String') { return value.v !== ''; }
  return false;
}

/**
 * For a variable that can hold anything: the values worth trying when it is
 * only compared with literals (a comparison's result only changes at those
 * literals). Null when it is used any other way (then nothing is judged).
 *
 * @param {object[]} trees
 * @param {string} path
 * @param {boolean} type - true: it only ever holds numbers (only numbers are tried)
 * @returns {{type: string, v: any}[] | null}
 */
function criticalValues(trees, path, type) {
  const literals = [];
  let ok = true;
  const visit = (tree, parent) => {
    if (!tree || !ok) { return; }
    if (tree.kind === 'var' && tree.path === path) {
      const comparison = parent && parent.kind === 'binary' && ['==', '!=', '<', '>', '<=', '>='].includes(parent.operator);
      const other = comparison ? (parent.left === tree ? parent.right : parent.left) : null;
      // Allowed: compared with a literal, or used as a condition itself (its truthiness).
      const asCondition = !parent || parent.kind === 'not' || (parent.kind === 'binary' && ['and', 'or'].includes(parent.operator));
      if (comparison && other.kind === 'literal' && other.value.type !== 'unknown') { literals.push(other.value); } else if (!asCondition) { ok = false; }
    }
    for (const child of [tree.left, tree.right, tree.operand]) { visit(child, tree); }
  };
  for (const tree of trees) { visit(tree, null); }
  if (!ok) { return null; }
  // It may hold any type (a script or a resource writes it): every kind of
  // value its comparisons could meet - bools, numbers around each literal, texts.
  const numbers = literals.filter(value => value.type === 'int' || value.type === 'float').map(value => value.v);
  const texts = literals.filter(value => value.type === 'String').map(value => value.v);
  const out = type === true ? [] : [{ type: 'bool', v: true }, { type: 'bool', v: false }];
  const points = new Set([-1e9, 0, 1e9]);
  for (const n of numbers) { [n - 1, n - 0.5, n, n + 0.5, n + 1].forEach(point => points.add(point)); }
  for (const v of points) { out.push({ type: Number.isInteger(v) ? 'int' : 'float', v }); if (Number.isInteger(v)) { out.push({ type: 'float', v }); } }
  if (type !== true) { for (const v of new Set([...texts, '', '\u0000another text'])) { out.push({ type: 'String', v }); } }
  return out;
}

// =============================================================================
// THE CHECK
// =============================================================================

/**
 * The if / elif / else chains and the choices with [if] of a timeline.
 *
 * @param {string[]} lines
 * @returns {{branches: {line: number, kind: string, condition: string | null, end: number}[]}[]}
 */
function collectChains(lines) {
  const indentOf = text => text.match(/^\s*/)[0].replace(/\t/g, '    ').length;
  const blockEnd = line => {
    const indent = indentOf(lines[line]);
    let last = line;
    for (let next = line + 1; next < lines.length; next++) {
      if (lines[next].trim() === '') { continue; }
      if (indentOf(lines[next]) <= indent) { break; }
      last = next;
    }
    return last;
  };
  const chains = [];
  const open = new Map(); // indent -> the chain still open at that indent
  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    const stripped = text.trim();
    if (stripped === '') { continue; }
    const indent = indentOf(text);
    if (stripped.startsWith('#')) {
      // Dialogic makes a comment line an event: an elif / else after it stands alone.
      for (const key of [...open.keys()]) { if (key >= indent) { open.delete(key); } }
      continue;
    }
    for (const key of [...open.keys()]) { if (key > indent) { open.delete(key); } }
    const ifMatch = /^(if|elif)\s+(.*?):?\s*$/.exec(stripped.replace(/\s+#id:\S+$/, ''));
    if (ifMatch && ifMatch[1] === 'if') {
      const chain = { branches: [{ line, kind: 'if', condition: ifMatch[2], end: blockEnd(line) }] };
      chains.push(chain);
      open.set(indent, chain);
      continue;
    }
    if ((ifMatch && ifMatch[1] === 'elif') || /^else\b/.test(stripped)) {
      const chain = open.get(indent);
      if (chain) { chain.branches.push({ line, kind: ifMatch ? 'elif' : 'else', condition: ifMatch ? ifMatch[2] : null, end: blockEnd(line) }); }
      if (!ifMatch) { open.delete(indent); }
      continue;
    }
    open.delete(indent);
    const choice = /^-\s.*?\[if\s+([^\]]*?)\s*(?:\s(?:else|alt_text|extra_data)\s*=.*)?\]/.exec(stripped);
    if (choice) { chains.push({ branches: [{ line, kind: 'choice', condition: choice[1], end: blockEnd(line) }], choice: true }); }
  }
  return chains;
}

/** Whether `## @not_dead` is in the comment block just above a line. */
function silenced(lines, line) {
  for (let above = line - 1; above >= 0 && lines[above].trim().startsWith('#'); above--) {
    if (/^\s*##\s*@not_dead\b/.test(lines[above])) { return true; }
  }
  return false;
}

/**
 * Judge a timeline's chains. Returns the dead branches with their proof.
 *
 * @param {string[]} lines
 * @param {{ignoreDynamic?: boolean}} [options] - ignoreDynamic: judge even when a script builds names (the report's preview)
 * @returns {{line: number, end: number, kind: string, message: string, proof: {where: string, uri: vscode.Uri | null, line: number}[]}[]}
 */
function findDeadBranches(lines, options = {}) {
  const model = variableModel();
  if (model.dynamic && !options.ignoreDynamic) { return []; } // a script writes names it builds: anything possible everywhere
  const hits = [];
  for (const chain of collectChains(lines)) {
    if (chain.branches.some(branch => silenced(lines, branch.line))) { continue; }
    const trees = chain.branches.map(branch => (branch.condition === null ? null : parseCondition(branch.condition)));
    // Judge the branches up to the first condition that can't be read.
    const known = trees.findIndex((tree, index) => chain.branches[index].condition !== null && tree === null);
    const usable = known === -1 ? trees.length : known;
    if (usable === 0) { continue; }
    const judged = trees.slice(0, usable).filter(Boolean);
    const paths = new Set();
    judged.forEach(tree => variablesOf(tree, paths));
    // The values each variable can take.
    const domains = new Map();
    let ok = true;
    const reasons = new Map();
    for (const path of paths) {
      const info = model.variables.get(path);
      if (!info) { ok = false; break; } // not a declared variable (an autoload's...): not judged
      if (info.any) {
        // Only numbers when every write is a number or arithmetic on a number.
        const numericOnly = info.arith && !info.mixed && [...info.values.values()].every(entry => entry.value.type === 'int' || entry.value.type === 'float');
        const points = criticalValues(judged, path, numericOnly);
        if (!points) { ok = false; break; }
        domains.set(path, points);
        reasons.set(path, { any: info.any });
      } else {
        domains.set(path, [...info.values.values()].map(entry => entry.value));
        reasons.set(path, { values: info.values });
      }
    }
    if (!ok) { continue; }
    let combinations = 1;
    for (const domain of domains.values()) { combinations *= Math.max(1, domain.length); }
    if (combinations > MAX_COMBINATIONS) { continue; }
    // Which branch runs, for each combination.
    const runs = new Array(chain.branches.length).fill(false);
    const entries = [...domains.entries()];
    const visit = (index, values) => {
      if (index < entries.length) {
        for (const value of entries[index][1]) { values.set(entries[index][0], value); visit(index + 1, values); }
        return;
      }
      for (let branch = 0; branch < chain.branches.length; branch++) {
        if (branch >= usable) { for (let rest = branch; rest < runs.length; rest++) { runs[rest] = true; } return; } // past an unreadable condition: anything
        if (chain.branches[branch].condition === null) { runs[branch] = true; return; } // else
        const result = evaluate(trees[branch], values);
        if (result.type === 'unknown') { runs[branch] = true; continue; } // may run, or may not: the next ones too
        if (result.type !== 'error' && truthy(result)) { runs[branch] = true; return; }
      }
    };
    visit(0, new Map());
    runs.forEach((ran, index) => {
      if (ran || index >= usable) { return; }
      const branch = chain.branches[index];
      const proof = [];
      const parts = [];
      for (const [path, reason] of reasons) {
        if (reason.values) {
          const shown = [...reason.values.values()];
          parts.push(`{${path}} is only ever ${shown.map(entry => showValue(entry.value)).join(' / ')}`);
          for (const entry of shown) { for (const source of entry.sources) { proof.push({ ...source, value: showValue(entry.value), path }); } }
        } else {
          parts.push(`{${path}} can be anything (${reason.any}), but not a value that makes this true`);
        }
      }
      const why = parts.length > 0 ? parts.join('; ') : 'the condition never changes';
      const message = branch.kind === 'else'
        ? `This else never runs: a condition above is always true (${why}).`
        : branch.kind === 'choice'
          ? `This choice is never shown as available: its [if] is never true (${why}).`
          : `This ${branch.kind} never runs: ${index > 0 ? 'it is never true when the ones above are false' : 'its condition is never true'} (${why}).`;
      hits.push({ line: branch.line, end: branch.end, kind: branch.kind, message, proof });
    });
  }
  return hits;
}

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findDeadBranchDiagnostics(document) {
  const diagnostics = [];
  if (!state.projectRootUri || !isEnabled() || !indexReady || !state.declaredProjectData.variables) { return diagnostics; }
  const problems = require('./index');
  const lines = syntax.documentLines(document);
  for (const hit of findDeadBranches(lines)) {
    const end = Math.max(hit.line, hit.end);
    const diagnostic = problems.pushDiagnostic(diagnostics, 'deadBranch', new vscode.Range(hit.line, 0, end, lines[end].length), hit.message);
    if (!diagnostic) { continue; }
    diagnostic.tags = [vscode.DiagnosticTag.Unnecessary];
    diagnostic.relatedInformation = hit.proof.slice(0, 20).map(source => new vscode.DiagnosticRelatedInformation(
      source.uri ? new vscode.Location(source.uri, new vscode.Position(Math.max(0, source.line), 0)) : new vscode.Location(require('../project').resolveResourcePath('res://project.godot'), new vscode.Position(0, 0)),
      `{${source.path}} = ${source.value}: ${source.where}`));
  }
  return diagnostics;
}

/**
 * The report to judge the check before turning it on: every hit of every
 * timeline with its proof, and what made variables "anything possible".
 */
async function showDeadBranchReport() {
  const channel = deadBranchChannel();
  channel.clear();
  channel.show(true);
  channel.appendLine('Reading the project...');
  reportRunning = true;
  try {
    await refreshDeadBranchSources(true);
    const model = variableModel();
    if (model.dynamic) {
      const builders = model.builders;
      channel.appendLine(`Nothing is flagged: ${builders.length} script line(s) write variables whose names they build, so any variable may hold anything:`);
      for (const where of builders) { channel.appendLine(`    ${where}`); }
      channel.appendLine('If they are tools (a debug panel, a flags editor) or only write their own folder, list them in an addon\'s dtl_syntax.json: "deadbranch": {"ignore_writers": ["res://path/to/it.gd"]}.');
      channel.appendLine('What would be flagged if they were ignored:');
      channel.appendLine('');
    }
    const project = require('../project');
    let count = 0;
    const timelines = new Map(project.currentTimelineLines());
    for (const [resPath, lines] of extraTimelines) { timelines.set(resPath, lines); }
    for (const [identifier, lines] of timelines) {
      for (const hit of findDeadBranches(lines, { ignoreDynamic: true })) {
        count++;
        channel.appendLine(`${identifier}:${hit.line + 1}  ${hit.message}`);
        for (const source of hit.proof.slice(0, 12)) { channel.appendLine(`    {${source.path}} = ${source.value}  (${source.where})`); }
      }
    }
    const anyReasons = new Map();
    for (const info of model.variables.values()) { if (info.any) { const key = info.any.replace(/:\d+ /, ' '); anyReasons.set(key, (anyReasons.get(key) || 0) + 1); } }
    channel.appendLine('');
    channel.appendLine(`${count} dead branch(es). ${[...model.variables.values()].filter(info => info.any).length} of ${model.variables.size} variables can hold anything; the most common reasons:`);
    for (const [reason, n] of [...anyReasons].sort((a, b) => b[1] - a[1]).slice(0, 15)) { channel.appendLine(`    ${n} x ${reason}`); }
  } finally {
    reportRunning = false;
    if (!isEnabled()) { fileIndex.clear(); extraTimelines.clear(); indexReady = false; } // the check is off: nothing kept
  }
}

/** @type {vscode.OutputChannel | null} */
let channelInstance = null;
const deadBranchChannel = () => (channelInstance = channelInstance || vscode.window.createOutputChannel('DTL Reader: dead branches'));

/** For tests: the index's state. */
const indexStats = () => ({ files: fileIndex.size, timelines: extraTimelines.size, ready: indexReady, version: fileIndexVersion, generation: refreshGeneration });

Object.assign(module.exports, {
  indexStats,
  literalValue,
  parseCondition,
  evaluate,
  collectChains,
  findDeadBranches,
  findDeadBranchDiagnostics,
  refreshDeadBranchSources,
  onSourceChanged,
  showDeadBranchReport,
  variableModel,
  indexFile,
  isEnabled,
});
