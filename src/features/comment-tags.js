// -----------------------------------------------------------------------------
// Comment tags (2.6.0): `## @tag args` lines an addon declares in its
// dtl_syntax.json ("comment_tags"), block tags (`## @flashback` ...
// `## @end_flashback`), and the built-in regions (`## @region` / Godot's
// `#region`). Dialogic reads all of them as comments: they cost nothing in
// the game; the addon (or the reader) reads them.
//
//   "comment_tags": {
//     "machine": {"block": "end_machine", "unclosed": "error",
//                 "args": [{"name": "name", "role": "string", "rest": true}],
//                 "above": ["any"], "doc": "...",
//                 "show": {"fold": true, "outline": true, "gutter": "#B48EFF", "background": "#7f5af012"}},
//     "writes":  {"args": [{"name": "variable", "role": "variable"},
//                          {"name": "values", "role": "string", "after": "=", "rest": true}]},
//     "output":  {"inside": "machine", "args": [{"name": "variable", "role": "variable"}]},
//     "hide":    {"block": "end_hide", "unclosed": "attached", "show": {"fold": true, "faded": true}},
//     "region":  {"block": "end_region", "unclosed": "until_next", "above": ["label"]}
//   },
//
// unclosed: what a block left open means - "error" (the default), "until_next"
// (it ends at the next tag of its kind at its indentation, or the end of the
// file), "attached" (it covers the line below it: a label's section, an
// if / choice's block, else that line).
// above: what the line below the tag must be ("label", "if", "choice",
// "event", "text", "any"); the tag's comment block ends at a blank line.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const syntax = require('../timeline/syntax');

/** Tags the reader itself knows, whatever the addons declare. */
const BUILT_IN_TAGS = {
  // A reading aid, like Godot's #region / #endregion (both spellings are read,
  // and every closing spelling: end_region / endregion, with # or ## @):
  // folds, shows in the outline and gets the gutter bracket. An addon's own
  // "region" (in its dtl_syntax.json) replaces it.
  region: { doc: 'A region of the timeline, to fold and find it in the outline (like Godot\'s `#region`). Close it with `## @end_region` or `#endregion` (`endregion` / `end_region` both work); the name there is optional, and checked when written.', block: 'end_region', unclosed: 'error', check: 'regionBlock',
    args: [{ name: 'name', role: 'string', rest: true, optional: true, doc: 'Its name, shown in the outline and on its closing line.' }], show: { fold: true, outline: true } },
  not_dead: { doc: 'DTL Reader: the `if` / `elif` / choice below (and its chain) is never reported as dead (`deadBranch`), for a value the reader can\'t see being written.', above: ['if', 'elif', 'else', 'choice'], args: [{ name: 'reason', role: 'string', rest: true, optional: true }] },
};

/** The names Godot's #region / #endregion take when an addon declares its own "region". */
const GODOT_REGION = 'region (#region)';
const GODOT_END_REGION = 'end_region (#endregion)';

/** How a block is written, for the outline and its closing line: "#region" or "@tag". */
const blockLabel = block => (block.godot ? '#region' : `@${block.name}`);

// =============================================================================
// DEFINITIONS
// =============================================================================

/** @returns {Map<string, object>} the comment tags: the addons', then the built-in ones */
function tagDefinitions() {
  const addonSyntax = require('./addon-syntax');
  const out = new Map(Object.entries(BUILT_IN_TAGS));
  for (const [name, definition] of addonSyntax.commentTags) { out.set(name, definition); }
  return out;
}

/** Whether any addon declares comment tags (else an unknown tag is no one's business). */
const anyAddonTags = () => require('./addon-syntax').commentTags.size > 0;

/**
 * The other spelling of an end tag: `end_x` <-> `endx` (2.7.0: both close
 * the block, whichever one the addon declares). Null when it has none.
 *
 * @param {string} end
 * @returns {string | null}
 */
function otherEndSpelling(end) {
  if (/^end_[A-Za-z0-9]/.test(end)) { return `end${end.slice(4)}`; }
  if (/^end[A-Za-z0-9]/.test(end)) { return `end_${end.slice(3)}`; }
  return null;
}

/** The end tags of the block tags: end name (both spellings) -> opening tag name. @returns {Map<string, string>} */
function endTags() {
  const definitions = tagDefinitions();
  const out = new Map();
  for (const [name, definition] of definitions) {
    if (typeof definition.block === 'string') { out.set(definition.block, name); }
  }
  // The other spelling, unless it is a tag (or an end tag) of its own.
  for (const [end, name] of [...out]) {
    const other = otherEndSpelling(end);
    if (other && end !== name && !definitions.has(other) && !out.has(other)) { out.set(other, name); }
  }
  return out;
}

/** @param {any} value @returns {string[]} */
const asList = value => (Array.isArray(value) ? value.map(String) : typeof value === 'string' ? [value] : []);

// =============================================================================
// READING A TIMELINE
// =============================================================================

/**
 * A `## @tag args` line: its tag and where the name and its arguments are.
 *
 * @param {string} text
 * @returns {{name: string, nameStart: number, argsText: string, argsStart: number, indent: number} | null}
 */
function parseTagLine(text) {
  // Godot's spelling of a region: #region Name / #endregion (or #end_region).
  const godot = /^(\s*)#(region|endregion|end_region)(?=\s|$)(.*)$/.exec(text);
  if (godot) {
    const nameStart = godot[1].length + 1;
    const rest = godot[3].replace(/\s#.*$/, ''); // a comment after it, as Godot allows
    const argsStart = nameStart + godot[2].length + (rest.length - rest.trimStart().length);
    return { name: godot[2] === 'region' ? 'region' : 'end_region', nameStart, tokenLength: godot[2].length + 1, argsText: rest.trim(), argsStart, indent: godot[1].replace(/\t/g, '    ').length, godot: true, written: `#${godot[2]}` };
  }
  const match = /^(\s*)##\s*@([A-Za-z_][A-Za-z0-9_]*)(.*)$/.exec(text);
  if (!match || /^\s*###/.test(text)) { return null; }
  const nameStart = text.indexOf('@', match[1].length) + 1;
  const rest = match[3];
  const argsStart = nameStart + match[2].length + (rest.length - rest.trimStart().length);
  return { name: match[2], nameStart, tokenLength: match[2].length + 1, argsText: rest.trim(), argsStart, indent: match[1].replace(/\t/g, '    ').length };
}

/**
 * Split a tag's arguments as its definition says: whitespace-separated, a
 * `rest` argument takes everything left, an `after` literal must come first.
 *
 * @param {object} definition
 * @param {string} argsText
 * @param {number} argsStart - column of argsText in the line
 * @returns {{args: {name: string, role: string, text: string, start: number}[], problems: {message: string, start: number, end: number}[]}}
 */
function parseArguments(definition, argsText, argsStart) {
  const args = [];
  const problems = [];
  const specs = Array.isArray(definition.args) ? definition.args : [];
  let offset = 0;
  const skipSpaces = () => { while (offset < argsText.length && /\s/.test(argsText[offset])) { offset++; } };
  for (const spec of specs) {
    skipSpaces();
    if (typeof spec.after === 'string' && spec.after !== '') {
      if (argsText.startsWith(spec.after, offset)) { offset += spec.after.length; skipSpaces(); } else if (offset < argsText.length || !spec.optional) {
        problems.push({ message: `"${spec.after}" is missing before ${spec.name}`, start: argsStart + offset, end: argsStart + Math.max(offset + 1, argsText.length) });
        return { args, problems };
      }
    }
    if (offset >= argsText.length) {
      if (!spec.optional) { problems.push({ message: `${spec.name} is missing`, start: Math.max(0, argsStart - 1), end: argsStart + argsText.length }); }
      break;
    }
    let end;
    if (spec.rest) {
      end = argsText.length;
    } else {
      end = offset;
      while (end < argsText.length && !/\s/.test(argsText[end])) { end++; }
    }
    const text = argsText.slice(offset, end).trimEnd();
    args.push({ name: String(spec.name || ''), role: String(spec.role || 'string'), text, start: argsStart + offset });
    if (spec.role === 'number' && !/^-?\d+(?:\.\d+)?$/.test(text)) { problems.push({ message: `${spec.name} must be a number (found "${text}")`, start: argsStart + offset, end: argsStart + end }); }
    offset = end;
  }
  skipSpaces();
  if (offset < argsText.length && specs.length > 0 && !specs[specs.length - 1].rest) {
    problems.push({ message: `"${argsText.slice(offset)}" is more than @${definition.name || 'this tag'} takes`, start: argsStart + offset, end: argsStart + argsText.length });
  }
  return { args, problems };
}

/**
 * What a line is, for a tag's `above` rule.
 *
 * @param {string} text
 * @returns {'label' | 'if' | 'elif' | 'else' | 'choice' | 'event' | 'text'}
 */
function lineKind(text) {
  const stripped = text.trim();
  if (/^label\s/.test(stripped)) { return 'label'; }
  if (/^if\s/.test(stripped)) { return 'if'; }
  if (/^elif\s/.test(stripped)) { return 'elif'; }
  if (/^else\b/.test(stripped)) { return 'else'; }
  if (/^-\s/.test(stripped)) { return 'choice'; }
  if (syntax.isPlayerFacingTextLine && syntax.isPlayerFacingTextLine(text)) { return 'text'; }
  return 'event';
}

/** @param {string} text @returns {number} the indentation width (a tab = 4) */
const indentOf = text => (text.match(/^\s*/)[0]).replace(/\t/g, '    ').length;

/**
 * The line a comment tag is attached to: the first line below its comment
 * block that isn't a comment, or -1 when a blank line (or the end) comes first.
 *
 * @param {string[]} lines
 * @param {number} line
 * @returns {number}
 */
function attachedLine(lines, line) {
  // Right after an if / elif / else header, indented deeper, before any other
  // line of its block: it documents that branch (dtl_parser.gd inner_doc).
  for (let above = line - 1; above >= 0; above--) {
    const text = lines[above].trim();
    if (text === '') { break; }
    if (text.startsWith('#')) { continue; }
    if (/^(?:if|elif)\s|^else\b/.test(text) && indentOf(lines[line]) > indentOf(lines[above])) { return above; }
    break;
  }
  for (let next = line + 1; next < lines.length; next++) {
    const text = lines[next].trim();
    if (text === '') { return -1; }
    if (text.startsWith('#')) { continue; }
    return next;
  }
  return -1;
}

/**
 * The last line of what a line covers: a label's section (to the next label
 * at its indentation or less), an if / choice's indented block, else itself.
 *
 * @param {string[]} lines
 * @param {number} line
 * @returns {number}
 */
function scopeEnd(lines, line) {
  const kind = lineKind(lines[line]);
  const indent = indentOf(lines[line]);
  let last = line;
  for (let next = line + 1; next < lines.length; next++) {
    const text = lines[next];
    if (text.trim() === '') { continue; }
    if (kind === 'label') {
      if (/^\s*label\s/.test(text) && indentOf(text) <= indent) { break; }
    } else if (kind === 'if' || kind === 'elif' || kind === 'else' || kind === 'choice') {
      if (indentOf(text) <= indent && !text.trim().startsWith('#')) { break; }
    } else {
      break;
    }
    last = next;
  }
  return last;
}

/**
 * Every comment tag and block of a timeline, and their
 * problems.
 *
 * @param {string[]} lines
 * @returns {{tags: object[], blocks: object[], problems: {line: number, start: number, end: number, check: string, message: string}[]}}
 */
function scanTimeline(lines) {
  const definitions = tagDefinitions();
  const ends = endTags();
  // An addon's own "region" replaces the built-in one for ## @region; Godot's
  // #region / #endregion stay the built-in reading aid, under names of their own.
  const addonRegion = definitions.get('region') !== BUILT_IN_TAGS.region;
  if (addonRegion) {
    definitions.set(GODOT_REGION, { ...BUILT_IN_TAGS.region, block: GODOT_END_REGION });
    ends.set(GODOT_END_REGION, GODOT_REGION);
  }
  const tags = [];
  const blocks = [];
  const problems = [];
  const open = []; // the open blocks, innermost last
  const problem = (line, start, end, check, message) => problems.push({ line, start, end: Math.max(end, start + 1), check, message });
  // Dialogic makes every # line an event: one right before an elif / else (at its
  // indentation) cuts it off from its if, so that elif / else stands alone.
  const checkChainBreak = (line, tag) => {
    let next = line + 1;
    while (next < lines.length && (lines[next].trim() === '' || lines[next].trim().startsWith('#'))) { next++; }
    if (next >= lines.length || !/^\s*(?:elif\s|else\b)/.test(lines[next]) || indentOf(lines[next]) !== tag.indent) { return; }
    problem(line, tag.nameStart - 1, tag.nameStart - 1 + (tag.tokenLength || tag.name.length + 1), 'commentTagPlacement',
      (/^\s*else\b/.test(lines[next])
        ? `Dialogic reads this line as a comment event, which cuts the else below (line ${next + 1}) off from its if: the else's block then runs even after the if's block ran (Modules/Core/event_end_branch.gd find_next_index). Move this line inside the block above, or before the if.`
        : `Dialogic reads this line as a comment event, which cuts the elif below (line ${next + 1}) off from its if: the elif is then checked even after the if's block ran (Modules/Core/event_end_branch.gd find_next_index). Move this line inside the block above, or before the if.`));
  };

  for (let line = 0; line < lines.length; line++) {
    const text = lines[line];
    const tag = parseTagLine(text);
    if (!tag) { continue; }
    if (tag.godot && addonRegion) { tag.name = tag.name === 'region' ? GODOT_REGION : GODOT_END_REGION; }
    const nameEnd = tag.nameStart - 1 + tag.tokenLength; // the tag as written (#endregion, @end_x...)

    // ---- an end tag
    if (ends.has(tag.name) && (!definitions.has(tag.name) || open.some(block => block.name === ends.get(tag.name)))) {
      const opener = ends.get(tag.name);
      const index = open.map(block => block.name).lastIndexOf(opener);
      const openerCheck = (definitions.get(opener) || {}).check || 'commentTagBlock';
      // A closing line's name (#endregion Name, ## @end_machine Name) is coloured like the
      // opening line's first argument (a region's name: a string).
      const firstArg = ((definitions.get(opener) || {}).args || [])[0];
      const closingArgs = tag.argsText ? [{ name: firstArg ? firstArg.name : 'name', role: (firstArg && firstArg.role) || 'string', text: tag.argsText, start: tag.argsStart }] : [];
      tags.push({ line, name: tag.name, nameStart: tag.nameStart, tokenLength: tag.tokenLength, args: closingArgs, definition: null, isEnd: true });
      checkChainBreak(line, tag);
      if (index === -1) {
        problem(line, tag.nameStart - 1, nameEnd, openerCheck, `${tag.godot ? tag.written : `@${tag.name}`} closes nothing: no ${tag.godot ? 'region' : `@${opener}`} is open here.`);
        continue;
      }
      // Blocks opened inside it and never closed end here too.
      for (const inner of open.splice(index + 1)) { closeUnclosed(inner, line - 1, lines, problem); }
      const block = open.pop();
      block.endLine = line;
      block.closeLine = line;
      // A name on the closing line (like Godot's #endregion Name): it must be the open block's.
      const openName = block.args.map(arg => arg.text).join(' ').trim();
      const builtInRegion = block.definition === BUILT_IN_TAGS.region || block.name === GODOT_REGION;
      if (builtInRegion && tag.argsText && openName && tag.argsText !== openName) {
        problem(line, tag.argsStart, tag.argsStart + tag.argsText.length, openerCheck, `This closes "${openName}" (line ${block.line + 1}), not "${tag.argsText}": blocks close innermost first.`);
      }
      continue;
    }

    const definition = definitions.get(tag.name);
    if (!definition) {
      if (anyAddonTags()) {
        problem(line, tag.nameStart - 1, nameEnd, 'commentTagUnknown', `@${tag.name} is not a tag any addon of this project declares (dtl_syntax.json "comment_tags"): no tool reads it.`);
      } else {
        // 2.7.0: no dtl_syntax.json describes any tag yet: a hint, whose quick fix creates a starter.
        problem(line, tag.nameStart - 1, nameEnd, 'commentTagUndeclared', `@${tag.name} is not described by any dtl_syntax.json, so DTL Reader can't colour, explain or check it. The quick fix creates a starter dtl_syntax.json.`);
      }
      continue;
    }
    const { args, problems: argProblems } = parseArguments({ ...definition, name: tag.name }, tag.argsText, tag.argsStart);
    for (const found of argProblems) { problem(line, found.start, found.end, 'commentTagArgument', `@${tag.name}: ${found.message}.`); }
    const entry = { line, name: tag.name, nameStart: tag.nameStart, tokenLength: tag.tokenLength, args, definition, isEnd: false };
    tags.push(entry);
    checkChainBreak(line, tag);

    // ---- where it may be
    const above = asList(definition.above);
    const target = attachedLine(lines, line);
    entry.target = target;
    if (above.length > 0 && !above.includes('any')) {
      const kind = target === -1 ? null : lineKind(lines[target]);
      if (kind === null) {
        problem(line, tag.nameStart - 1, nameEnd, 'commentTagPlacement', `@${tag.name} must be just above a ${above.join(' / ')} line (a blank line ends its comment block).`);
      } else if (!above.includes(kind)) {
        problem(line, tag.nameStart - 1, nameEnd, 'commentTagPlacement', `@${tag.name} only works above a ${above.join(' / ')} line, not a ${kind} line.`);
      }
    }
    if (typeof definition.inside === 'string' && !open.some(block => block.name === definition.inside)) {
      problem(line, tag.nameStart - 1, nameEnd, 'commentTagPlacement', `@${tag.name} only works inside a @${definition.inside} block.`);
    }

    // ---- a block opens
    if (typeof definition.block === 'string') {
      const unclosed = definition.unclosed || 'error';
      if (unclosed === 'until_next') {
        // The previous one of its kind at this indentation (or deeper) ends just
        // above, with everything opened inside it.
        const index = open.findIndex(block => block.name === tag.name && block.indent >= tag.indent);
        if (index !== -1) {
          for (const inner of open.splice(index)) { if (inner.name === tag.name && inner.indent >= tag.indent) { inner.endLine = line - 1; } else { closeUnclosed(inner, line - 1, lines, problem); } }
        }
      }
      const block = { name: tag.name, definition, line, indent: tag.indent, nameStart: tag.nameStart, tokenLength: tag.tokenLength, args, endLine: -1, closeLine: -1, target, godot: !!tag.godot };
      blocks.push(block);
      open.push(block);
    }
  }
  for (const block of open) { closeUnclosed(block, lines.length - 1, lines, problem); }
  blocks.sort((a, b) => a.line - b.line);
  return { tags, blocks, problems };
}

/**
 * A block nothing closed: its end by its `unclosed` rule, or an error.
 *
 * @param {object} block
 * @param {number} lastLine - the last line it may cover
 * @param {string[]} lines
 * @param {Function} problem
 */
function closeUnclosed(block, lastLine, lines, problem) {
  if (block.endLine !== -1) { return; }
  const unclosed = block.definition.unclosed || 'error';
  if (unclosed === 'until_next') {
    block.endLine = lastLine;
  } else if (unclosed === 'attached' && block.target !== -1) {
    block.endLine = Math.min(scopeEnd(lines, block.target), Math.max(lastLine, block.target));
  } else {
    block.endLine = lastLine;
    block.unclosedError = true;
    problem(block.line, block.nameStart - 1, block.nameStart - 1 + (block.tokenLength || block.name.length + 1), block.definition.check || 'commentTagBlock',
      block.godot ? '#region is never closed: add #endregion (or ## @end_region) after its last line.' : unclosed === 'attached' ? `@${block.name} is attached to nothing (no line just below it) and no @${block.definition.block} closes it.` : `@${block.name} is never closed: add @${block.definition.block} after its last line.`);
  }
}

// =============================================================================
// DIAGNOSTICS
// =============================================================================

/**
 * @param {vscode.TextDocument} document
 * @returns {vscode.Diagnostic[]}
 */
function findCommentTagDiagnostics(document) {
  const problems = require('../diagnostics/index');
  const diagnostics = [];
  const lines = syntax.documentLines(document);
  const scan = scanTimeline(lines);
  for (const found of scan.problems) {
    problems.pushDiagnostic(diagnostics, found.check, new vscode.Range(found.line, found.start, found.line, found.end), found.message);
  }
  // A variable argument: the unknown-variable check of {variables}.
  for (const tag of scan.tags) {
    if (tag.isEnd) { continue; } // a closing line's name only repeats the opening line's (checked there)
    for (const arg of tag.args) {
      if (arg.role !== 'variable' || !state.declaredProjectData.variables) { continue; }
      const path = arg.text.replace(/^\{|\}$/g, '');
      if (!/^[A-Za-z_][A-Za-z0-9_.]*$/.test(path)) { continue; }
      const segments = path.split('.');
      let ok = false;
      if (state.cachedVariablesTree.has(segments[0])) {
        let level = state.cachedVariablesTree;
        ok = true;
        for (const segment of segments) { const node = level && level.get(segment); if (!node) { ok = false; break; } level = node.children; }
      } else if (state.cachedAutoloadNames.has(segments[0])) {
        // An autoload's member (one not read, e.g. an addon's, can't be checked).
        const symbols = state.cachedAutoloadSymbols.get(segments[0]);
        ok = !symbols || segments.length < 2 || !!require('../timeline/autoloads').findAutoloadMember(symbols, segments[1]);
      }
      if (ok) { continue; }
      problems.pushDiagnostic(diagnostics, 'commentTagArgument', new vscode.Range(tag.line, arg.start, tag.line, arg.start + arg.text.length), `@${tag.name}: "${path}" is not a Dialogic variable of this project.`);
    }
  }
  return diagnostics;
}

/**
 * Whether a res:// path matches a glob: `*` is any text but "/", `**` any text.
 *
 * @param {string} glob
 * @param {string} resPath
 * @returns {boolean}
 */
function globMatches(glob, resPath) {
  const pattern = String(glob).replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*/g, '\u0000').replace(/\*/g, '[^/]*').replace(/\u0000/g, '.*').replace(/\?/g, '[^/]');
  return new RegExp(`^${pattern}$`, 'i').test(resPath);
}

// =============================================================================
// COLOURS, FOLDING, DECORATIONS, OUTLINE
// =============================================================================

/**
 * The role ranges of the comment tags (for addon-syntax's role colouring):
 * the tag name as `tag`, each argument by its role.
 *
 * @param {string[]} lines
 * @returns {{line: number, start: number, length: number, role: string}[]}
 */
function commentTagRoleRanges(lines) {
  const out = [];
  if (!lines.some(text => /^\s*(?:##|#(?:region|endregion|end_region)(?:\s|$))/.test(text))) { return out; } // no tag line: nothing to colour
  const scan = scanTimeline(lines);
  for (const tag of scan.tags) {
    if (!tag.definition && !tag.isEnd) { continue; }
    out.push({ line: tag.line, start: tag.nameStart - 1, length: tag.tokenLength || tag.name.length + 1, role: 'tag' });
    for (const arg of tag.args) { if (arg.text) { out.push({ line: tag.line, start: arg.start, length: arg.text.length, role: arg.role }); } }
  }
  return out;
}

/** Fired when the block tags change (the addons' syntax read): VS Code asks for the folds again. */
const foldingRangesChanged = new vscode.EventEmitter();

/**
 * Folding: the indentation folds VS Code would make (a folding provider
 * replaces them), plus each block tag's block.
 *
 * @param {vscode.TextDocument} document
 * @returns {vscode.FoldingRange[]}
 */
function provideFoldingRanges(document) {
  const lines = syntax.documentLines(document);
  const tabSize = Number(vscode.workspace.getConfiguration('editor', document.uri).get('tabSize', 4)) || 4;
  const width = text => (text.match(/^\s*/)[0]).replace(/\t/g, ' '.repeat(tabSize)).length;
  // VS Code keeps one range per start line: the blocks first, then the label
  // sections, then the indentation folds VS Code would make itself.
  const byStart = new Map();
  const add = (start, end, kind) => { if (end > start && !byStart.has(start)) { byStart.set(start, new vscode.FoldingRange(start, end, kind)); } };
  // A closed block folds up to the line before its closing tag: the closing
  // line (#endregion, ## @endmachine...) stays visible under the folded opener.
  const blocks = scanTimeline(lines).blocks;
  const foldEnd = block => (block.closeLine !== -1 ? block.closeLine - 1 : block.endLine);
  for (const block of blocks) {
    if ((block.definition.show || {}).fold === false) { continue; }
    add(block.line, foldEnd(block), vscode.FoldingRangeKind.Region);
  }
  for (let line = 0; line < lines.length; line++) {
    if (!/^\s*label\s/.test(lines[line])) { continue; }
    // A label section inside a block stops before that block's closing line.
    const limit = Math.min(lines.length - 1, ...blocks.filter(block => block.line < line && line <= foldEnd(block)).map(foldEnd));
    let last = line;
    for (let next = line + 1; next <= limit && !/^\s*label\s/.test(lines[next]); next++) { if (lines[next].trim() !== '') { last = next; } }
    add(line, last, vscode.FoldingRangeKind.Region);
  }
  for (let line = 0; line < lines.length; line++) {
    if (lines[line].trim() === '') { continue; }
    const indent = width(lines[line]);
    let last = line;
    for (let next = line + 1; next < lines.length; next++) {
      if (lines[next].trim() === '') { continue; }
      if (width(lines[next]) <= indent) { break; }
      last = next;
    }
    add(line, last);
  }
  return [...byStart.values()].sort((a, b) => a.start - b.start);
}

/** Decoration types by look (background / side bars / faded / end labels). @type {Map<string, vscode.TextEditorDecorationType>} */
const decorationTypes = new Map();

/** Side bar colours of the tags that don't set one (picked by the tag's name). */
const BAR_PALETTE = ['#B48EFF', '#3A86FF', '#2EC4B6', '#FF9F1C', '#F15BB5', '#8AC926'];
/** How many nested bars the gutter shows (the innermost ones). */
const MAX_BARS = 4;

/**
 * A tag's own colour, for its bar when blocks are nested: one colour per tag,
 * given in the order the tags are declared (so two tags don't share one).
 *
 * @param {string} name
 * @returns {string}
 */
function paletteColor(name) {
  const settings = vscode.workspace.getConfiguration('dtlReader').get('commentTags', {}) || {};
  const blockTags = [...tagDefinitions()].filter(([, definition]) => typeof definition.block === 'string');
  // The colours tags set for themselves aren't given to the others.
  const own = tag => String(((settings[tag[0]] || {}).gutter) || ((tag[1].show || {}).gutter) || '').toLowerCase();
  const taken = new Set(blockTags.map(own).filter(Boolean));
  const free = BAR_PALETTE.filter(color => !taken.has(color.toLowerCase()));
  const palette = free.length > 0 ? free : BAR_PALETTE;
  const withoutColor = blockTags.filter(tag => !own(tag)).map(([tag]) => tag);
  const index = withoutColor.indexOf(name);
  return palette[(index === -1 ? withoutColor.length : index) % palette.length];
}

/** The tag colour of the active theme, cached until the theme or the colour settings change. @type {string | null} */
let cachedTagColor = null;

/**
 * The colour tags (`## @machine`, the dtlTag token) have in the active
 * theme: the user's token colour customization for it, else the DTL theme's,
 * else a default for the theme's kind - a bar alone shows in it.
 *
 * @returns {string}
 */
function tagColor() {
  if (cachedTagColor) { return cachedTagColor; }
  const scope = 'keyword.control.choice.dtl';
  const matches = (rule, length) => {
    const scopes = Array.isArray(rule.scope) ? rule.scope : String(rule.scope || '').split(',');
    return scopes.map(item => item.trim()).filter(item => item && scope.startsWith(item) && item.length > length).sort((a, b) => b.length - a.length)[0] || null;
  };
  const best = rules => {
    let found = null; let length = -1;
    for (const rule of Array.isArray(rules) ? rules : []) {
      const hit = matches(rule, length);
      if (hit && rule.settings && rule.settings.foreground) { found = rule.settings.foreground; length = hit.length; }
    }
    return found;
  };
  const themeName = vscode.workspace.getConfiguration('workbench').get('colorTheme', '');
  const editorConfig = vscode.workspace.getConfiguration('editor');
  const semantic = editorConfig.get('semanticTokenColorCustomizations', {}) || {};
  const textMate = editorConfig.get('tokenColorCustomizations', {}) || {};
  const pick = value => (typeof value === 'string' ? value : value && typeof value.foreground === 'string' ? value.foreground : null);
  let color = pick(((semantic[`[${themeName}]`] || {}).rules || {}).dtlTag) || pick((semantic.rules || {}).dtlTag)
    || best((textMate[`[${themeName}]`] || {}).textMateRules) || best(textMate.textMateRules);
  if (!color) {
    try {
      const path = require('path');
      const root = path.join(__dirname, '..', '..');
      const manifest = JSON.parse(require('fs').readFileSync(path.join(root, 'package.json'), 'utf8'));
      const theme = ((manifest.contributes || {}).themes || []).find(candidate => candidate.label === themeName || candidate.id === themeName);
      if (theme) {
        const json = JSON.parse(require('fs').readFileSync(path.join(root, theme.path), 'utf8').replace(/^\s*\/\/.*$/gm, ''));
        color = best(json.tokenColors);
      }
    } catch (error) { color = null; }
  }
  if (!color) {
    const kind = vscode.window.activeColorTheme ? vscode.window.activeColorTheme.kind : vscode.ColorThemeKind.Dark;
    color = kind === vscode.ColorThemeKind.Light || kind === vscode.ColorThemeKind.HighContrastLight ? '#AF00DB' : '#C586C0';
  }
  cachedTagColor = /^#[0-9a-fA-F]{3,8}$/.test(color) ? color : '#C586C0';
  return cachedTagColor;
}

/**
 * A block's look: its tag's "show", overridden by `dtlReader.commentTags.<tag>`.
 * The side bar is on unless "bar": false; its colour is "gutter", else the palette's.
 *
 * @param {object} block
 * @returns {{background: string, bar: string, faded: boolean}}
 */
function lookOf(block, cache = null) {
  if (cache && cache.has(block.name)) { return cache.get(block.name); }
  const config = vscode.workspace.getConfiguration('dtlReader');
  const settings = (config.get('commentTags', {}) || {})[block.name] || {};
  const show = { ...(block.definition.show || {}), ...settings };
  const color = value => (typeof value === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : '');
  const barsOn = config.get('blockBars', true) !== false;
  const style = BAR_STYLES.includes(show.style) ? show.style : '';
  const look = { background: color(show.background), bar: barsOn && show.bar !== false ? color(show.gutter) || paletteColor(block.name) : '', faded: show.faded === true, style };
  if (cache) { cache.set(block.name, look); }
  return look;
}

/**
 * The side bars of each line: one per open block, outermost first, each
 * marked as the block's first line, last line, both or a middle one.
 *
 * @param {object[]} blocks - scanTimeline's blocks
 * @param {number} lineCount
 * @returns {{color: string, at: 'start' | 'middle' | 'end' | 'single', lane: number}[][]}
 */
function blockBarsByLine(blocks, lineCount) {
  const out = Array.from({ length: lineCount }, () => []);
  const ordered = [...blocks].sort((a, b) => a.line - b.line || b.endLine - a.endLine);
  const looks = new Map();
  const shown = ordered.filter(block => lookOf(block, looks).bar);
  // A block inside another, or holding one, shows its tag's own colour (one per
  // tag, to tell them apart); a block alone shows the theme's tag colour.
  // Each block keeps one lane (its nesting depth) for its whole length, so a
  // bar never jumps sideways where an inner block starts or ends.
  const nested = new Set();
  const lanes = new Map();
  const outersOf = new Map();
  const active = [];
  for (const block of shown) {
    while (active.length > 0 && active[active.length - 1].endLine < block.line) { active.pop(); }
    if (active.length > 0) { nested.add(block); active.forEach(outer => nested.add(outer)); }
    lanes.set(block, active.length);
    outersOf.set(block, [...active]);
    active.push(block);
  }
  const alone = tagColor();
  const colors = new Map();
  const styles = new Map();
  for (const block of shown) {
    const look = lookOf(block, looks);
    colors.set(block, nested.has(block) ? look.bar : alone);
    // Outer blocks first (shown is sorted by start line): an inner block's style can look at its outers'.
    const outers = outersOf.get(block).map(outer => ({ color: colors.get(outer), style: styles.get(outer) }));
    styles.set(block, barStyle(look.style, lanes.get(block), colors.get(block), outers));
  }
  for (const block of shown) {
    const end = Math.max(block.line, Math.min(block.endLine, lineCount - 1));
    for (let line = block.line; line <= end; line++) {
      const at = block.line === end ? 'single' : line === block.line ? 'start' : line === end ? 'end' : 'middle';
      out[line].push({ color: colors.get(block), at, lane: lanes.get(block), style: styles.get(block), blockLine: block.line });
    }
  }
  return out;
}

/** The bar styles, and the order "byDepth" gives them (outermost first). */
const BAR_STYLES = ['solid', 'dashed', 'dotted', 'double', 'trail'];

/**
 * A bar's style: its tag's own ("style" in dtl_syntax.json show, or
 * dtlReader.commentTags), else dtlReader.blockBarStyle:
 *   - "byDepth" (the default): each nesting depth the next style (solid,
 *     dashed, dotted, double, trail), so nested blocks are told apart even in one colour;
 *   - "colorsFirst": solid while the colours tell the nested blocks apart;
 *     a block with the same colour as a block it is inside (a region in a
 *     region, more nested tags than colours) takes the first style none of
 *     them uses;
 *   - one style for every bar.
 *
 * @param {string} own - the tag's style, '' for none
 * @param {number} lane - the block's nesting depth
 * @param {string} [color] - its bar's colour (for colorsFirst)
 * @param {{color: string, style: string}[]} [outers] - the blocks it is inside, outermost first (for colorsFirst)
 * @returns {string}
 */
function barStyle(own, lane, color = '', outers = []) {
  if (own) { return own; }
  const chosen = vscode.workspace.getConfiguration('dtlReader').get('blockBarStyle', 'byDepth');
  if (BAR_STYLES.includes(chosen)) { return chosen; }
  if (chosen === 'colorsFirst') {
    const taken = new Set(outers.filter(outer => outer.color === color).map(outer => outer.style));
    if (taken.size === 0) { return 'solid'; }
    return BAR_STYLES.find(style => !taken.has(style)) || BAR_STYLES[(lane || 0) % BAR_STYLES.length];
  }
  return BAR_STYLES[(lane || 0) % BAR_STYLES.length];
}

/** The bars' picture is this many times taller than wide (see barsIcon). */
const BAR_ICON_HEIGHT = 64;

/**
 * The gutter icon of a line's bars: one rounded bracket per block, in its
 * lane - a bar through the middle lines, a corner turning toward the code on
 * the block's first and last line.
 *
 * Shown with gutterIconSize "cover": VS Code fills the line's whole gutter
 * box with it. The picture is drawn 4 times taller than wide (16 x 64), the
 * bars running its full height and the corners around its middle, so "cover"
 * always scales it by the gutter's width: every lane stays visible, the
 * overflowing height is cropped evenly, and a bar meets the next line's with
 * no gap (with a square picture, "contain" left a gap on every line).
 *
 * @param {{color: string, at: string, lane: number}[]} bars
 * @returns {vscode.Uri}
 */
function barsIcon(bars) {
  const step = 3.5;
  const radius = 2.5; // lane 3 (x 12.5) still turns before the stub
  const stub = 15.5; // the corner reaches the code side of the gutter
  const middle = BAR_ICON_HEIGHT / 2;
  const top = middle - 3;    // a block's first line: the corner, then down
  const bottom = middle + 3; // its last line: down, then the corner
  const full = BAR_ICON_HEIGHT + 1;
  const stroke = (d, color, width = 1.8, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  // The vertical part of a bar, from y1 to y2, in its style. Dashes and dots are
  // placed around the line's middle (one dash, two dots per line), so they stay
  // evenly spaced whatever the gutter's shape.
  const vertical = (x, y1, y2, color, style) => {
    if (y2 <= y1) { return ''; }
    switch (style) {
      case 'dashed': {
        const a = Math.max(y1, middle - 6);
        const b = Math.min(y2, middle + 6);
        return b > a ? stroke(`M${x} ${a} V${b}`, color) : '';
      }
      case 'dotted':
        return [middle - 4, middle + 4].filter(y => y >= y1 && y <= y2).map(y => `<circle cx="${x}" cy="${y}" r="1.15" fill="${color}"/>`).join('');
      case 'double':
        return stroke(`M${x - 0.9} ${y1} V${y2}`, color, 0.8) + stroke(`M${x + 0.9} ${y1} V${y2}`, color, 0.8);
      case 'trail':
        return stroke(`M${x} ${y1} V${y2}`, color, 3.2, ' stroke-opacity="0.28"') + stroke(`M${x} ${y1} V${y2}`, color, 1);
      default:
        return stroke(`M${x} ${y1} V${y2}`, color);
    }
  };
  const parts = bars.map(bar => {
    const x = 2 + Math.min(bar.lane || 0, MAX_BARS - 1) * step;
    const style = bar.style || 'solid';
    // The corners are always solid: they show where a block starts and ends.
    if (bar.at === 'start') { return stroke(`M${stub} ${top} H${x + radius} Q${x} ${top} ${x} ${top + radius}`, bar.color) + vertical(x, top + radius, full, bar.color, style); }
    if (bar.at === 'end') { return vertical(x, -1, bottom - radius, bar.color, style) + stroke(`M${x} ${bottom - radius} Q${x} ${bottom} ${x + radius} ${bottom} H${stub}`, bar.color); }
    if (bar.at === 'single') { return stroke(`M${stub} ${top} H${x + radius} Q${x} ${top} ${x} ${top + radius} V${bottom - radius} Q${x} ${bottom} ${x + radius} ${bottom} H${stub}`, bar.color); }
    return vertical(x, -1, full, bar.color, style);
  });
  return vscode.Uri.parse(`data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="${BAR_ICON_HEIGHT}" viewBox="0 0 16 ${BAR_ICON_HEIGHT}">${parts.join('')}</svg>`)}`);
}

/**
 * The bars on the rows of a line that VS Code wraps: each bar still running
 * through the line goes on, at half opacity (a block's last line ends at its
 * corner, so it has none). Empty when no bar runs on.
 *
 * VS Code shows a whole-line gutter icon on every row of the line, the first
 * row too. On one row it draws a single gutter picture: the decoration type
 * created first wins (its CSS rule ends up last). updateBlockDecorations
 * creates the line's own picture (barsIcon) first, so this one only shows on
 * the wrapped rows, where each bar runs the row's full height.
 *
 * @param {{color: string, at: string, lane: number, style: string}[]} bars
 * @returns {vscode.Uri | null}
 */
function wrappedBarsIcon(bars) {
  const running = bars.filter(bar => bar.at === 'start' || bar.at === 'middle');
  if (running.length === 0) { return null; }
  const middle = BAR_ICON_HEIGHT / 2;
  const step = 3.5;
  const full = BAR_ICON_HEIGHT + 1;
  const stroke = (d, color, width = 1.8, extra = '') => `<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"${extra}/>`;
  const parts = running.map(bar => {
    const x = 2 + Math.min(bar.lane || 0, MAX_BARS - 1) * step;
    const y1 = -1;
    switch (bar.style || 'solid') {
      case 'dashed':
        return stroke(`M${x} ${middle - 6} V${middle + 6}`, bar.color);
      case 'dotted':
        return [middle - 4, middle + 4].map(y => `<circle cx="${x}" cy="${y}" r="1.15" fill="${bar.color}"/>`).join('');
      case 'double':
        return stroke(`M${x - 0.9} ${y1} V${full}`, bar.color, 0.8) + stroke(`M${x + 0.9} ${y1} V${full}`, bar.color, 0.8);
      case 'trail':
        return stroke(`M${x} ${y1} V${full}`, bar.color, 3.2, ' stroke-opacity="0.28"') + stroke(`M${x} ${y1} V${full}`, bar.color, 1);
      default:
        return stroke(`M${x} ${y1} V${full}`, bar.color);
    }
  });
  return vscode.Uri.parse(`data:image/svg+xml;utf8,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="16" height="${BAR_ICON_HEIGHT}" viewBox="0 0 16 ${BAR_ICON_HEIGHT}"><g opacity="0.5">${parts.join('')}</g></svg>`)}`);
}

/**
 * Show the blocks in an editor: nested side bars in the gutter, a light
 * background, a hidden part faded, and on a closing tag's line what it closes.
 *
 * @param {vscode.TextEditor} editor
 */
function updateBlockDecorations(editor) {
  if (!editor || editor.document.languageId !== 'dtl') { return; }
  const lines = syntax.documentLines(editor.document);
  const blocks = scanTimeline(lines).blocks;
  const byKey = new Map();
  const add = (key, options, item) => {
    if (!byKey.has(key)) { byKey.set(key, { options, items: [] }); }
    byKey.get(key).items.push(item);
  };
  const looks = new Map();
  const barsByLine = blockBarsByLine(blocks, lines.length);
  // dtlReader.blockArgumentsInBarColor: a block's arguments (and its closing
  // line's note) in its bar's colour, so a block reads as one piece.
  const argumentsInBarColor = vscode.workspace.getConfiguration('dtlReader').get('blockArgumentsInBarColor', false) === true;
  const barColorOf = block => { const bar = (barsByLine[block.line] || []).find(candidate => candidate.blockLine === block.line); return bar ? bar.color : ''; };
  for (const block of blocks) {
    const look = lookOf(block, looks);
    const range = new vscode.Range(block.line, 0, Math.max(block.line, block.endLine), Number.MAX_SAFE_INTEGER);
    const barColor = argumentsInBarColor ? barColorOf(block) : '';
    if (barColor) {
      for (const arg of block.args) {
        if (arg.text) { add(`arg:${barColor}`, { color: barColor }, new vscode.Range(block.line, arg.start, block.line, arg.start + arg.text.length)); }
      }
    }
    if (look.background) { add(`bg:${look.background}`, { backgroundColor: look.background, isWholeLine: true }, range); }
    if (look.faded && block.endLine > block.line) { add('faded', { opacity: '0.55' }, new vscode.Range(block.line + 1, 0, block.endLine, Number.MAX_SAFE_INTEGER)); }
    if (block.closeLine !== -1) {
      const name = `${blockLabel(block)}${block.args.length > 0 ? ' ' + block.args.map(arg => arg.text).join(' ') : ''}`;
      add('endLabel', { after: { color: new vscode.ThemeColor('editorCodeLens.foreground'), fontStyle: 'italic', margin: '0 0 0 2em' } },
        { range: new vscode.Range(block.closeLine, lines[block.closeLine].length, block.closeLine, lines[block.closeLine].length), renderOptions: { after: barColor ? { contentText: `◂ ${name} (line ${block.line + 1})`, color: barColor } : { contentText: `◂ ${name} (line ${block.line + 1})` } } });
    }
  }
  // One decoration type per distinct bar picture (a line holds one gutter icon).
  barsByLine.forEach((bars, line) => {
    if (bars.length === 0) { return; }
    const signature = bars.map(bar => `${bar.color}${bar.at[0]}${bar.lane}${bar.style}`).join('|');
    add(`bars:${signature}`, { gutterIconPath: barsIcon(bars), gutterIconSize: 'cover' }, new vscode.Range(line, 0, line, 0));
    // The wrapped rows (whole line: every row of it). Added after the line's own picture, so its
    // type is created after it and loses on the first row (see wrappedBarsIcon).
    const wrapped = wrappedBarsIcon(bars);
    if (wrapped) { add(`wrapped:${signature}`, { gutterIconPath: wrapped, gutterIconSize: 'cover', isWholeLine: true }, new vscode.Range(line, 0, line, 0)); }
  });
  for (const [key, type] of decorationTypes) { if (!byKey.has(key)) { editor.setDecorations(type, []); } }
  for (const [key, { options, items }] of byKey) {
    if (!decorationTypes.has(key)) { decorationTypes.set(key, vscode.window.createTextEditorDecorationType(options)); }
    editor.setDecorations(decorationTypes.get(key), items);
  }
}

/** Pending redraws while typing, by editor. @type {Map<vscode.TextEditor, NodeJS.Timeout>} */
const pendingRedraws = new Map();

/**
 * Redraw an editor's blocks a moment after the typing stops.
 *
 * @param {vscode.TextEditor} editor
 */
function scheduleBlockDecorations(editor) {
  clearTimeout(pendingRedraws.get(editor));
  pendingRedraws.set(editor, setTimeout(() => { pendingRedraws.delete(editor); updateBlockDecorations(editor); }, 150));
}

/** Forget the decoration types (the settings changed). */
function resetBlockDecorations() {
  for (const type of decorationTypes.values()) { type.dispose(); }
  decorationTypes.clear();
  cachedTagColor = null;
}

/**
 * The blocks to show in the outline (their tag's show.outline), nested.
 *
 * @param {vscode.TextDocument} document
 * @returns {vscode.DocumentSymbol[]}
 */
function outlineBlocks(document) {
  const lines = syntax.documentLines(document);
  const roots = [];
  const stack = [];
  for (const block of scanTimeline(lines).blocks) {
    if (!(block.definition.show || {}).outline) { continue; }
    const name = `${blockLabel(block)}${block.args.length > 0 ? ' ' + block.args.map(arg => arg.text).join(' ') : ''}`;
    const end = Math.max(block.line, block.endLine);
    const symbol = new vscode.DocumentSymbol(name, block.definition.doc ? String(block.definition.doc).split('.')[0] : '', vscode.SymbolKind.Namespace,
      new vscode.Range(block.line, 0, end, (lines[end] || '').length), new vscode.Range(block.line, 0, block.line, lines[block.line].length));
    while (stack.length > 0 && stack[stack.length - 1].endLine < block.line) { stack.pop(); }
    (stack.length > 0 ? stack[stack.length - 1].symbol.children : roots).push(symbol);
    stack.push({ symbol, endLine: end });
  }
  return roots;
}

// =============================================================================
// HOVER AND COMPLETION
// =============================================================================

/**
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.Hover | undefined}
 */
function provideCommentTagHover(document, position) {
  const text = document.lineAt(position.line).text;
  if (!/^\s*#/.test(text)) { return undefined; } // a ## tag, or Godot's #region / #endregion
  const tag = parseTagLine(text);
  if (!tag) { return undefined; }
  const definitions = tagDefinitions();
  const ends = endTags();
  const name = tag.godot ? 'region' : definitions.has(tag.name) ? tag.name : ends.get(tag.name);
  // Godot's #region / #endregion are always the built-in region, as scanTimeline reads them.
  const definition = tag.godot ? BUILT_IN_TAGS.region : name && definitions.get(name);
  if (!definition) { return undefined; }
  const markdown = new vscode.MarkdownString();
  const specs = Array.isArray(definition.args) ? definition.args : [];
  const written = tag.godot ? '#region' : `## @${name}`;
  markdown.appendCodeblock(`${written}${specs.map(spec => ` ${spec.after ? spec.after + ' ' : ''}${spec.optional ? '[' : '<'}${spec.name}${spec.optional ? ']' : '>'}`).join('')}`, 'dtl');
  if (tag.name !== name) { markdown.appendMarkdown(`Closes the \`${tag.godot ? '#region' : '@' + name}\` block.\n\n`); }
  if (definition.doc) { markdown.appendMarkdown(`${definition.doc}\n\n`); }
  for (const spec of specs) { if (spec.doc) { markdown.appendMarkdown(`- \`${spec.name}\`: ${spec.doc}\n`); } }
  if (typeof definition.block === 'string') {
    const unclosed = { error: `must be closed by \`@${definition.block}\``, until_next: `ends at \`@${definition.block}\`, the next \`@${name}\` at its indentation, or the end of the file`, attached: `without \`@${definition.block}\`, covers the line below it (a label's section, an if / choice's block)` }[definition.unclosed || 'error'];
    markdown.appendMarkdown(`\n\nA block: ${unclosed}.`);
    const block = scanTimeline(syntax.documentLines(document)).blocks.find(candidate => candidate.line === position.line);
    if (block) {
      const inner = scanTimeline(syntax.documentLines(document)).tags.filter(candidate => candidate.line > block.line && candidate.line <= block.endLine && candidate.definition && candidate.definition.inside === name);
      if (inner.length > 0) { markdown.appendMarkdown(`\n\n**Inside:** ${inner.map(candidate => `\`@${candidate.name}${candidate.args.length ? ' ' + candidate.args.map(arg => arg.text).join(' ') : ''}\``).join(', ')}`); }
      markdown.appendMarkdown(`\n\nLines ${block.line + 1}-${block.endLine + 1}.`);
    }
  }
  if (definition.source) { markdown.appendMarkdown(`\n\n_Declared by \`${definition.source}\`._`); }
  const end = tag.godot ? tag.nameStart - 1 + tag.tokenLength : tag.nameStart + tag.name.length;
  return new vscode.Hover(markdown, new vscode.Range(position.line, tag.nameStart - 1, position.line, end));
}

/**
 * After `## @`: the tags (and the end tag of the innermost open block);
 * a variable argument: the variables.
 *
 * @param {vscode.TextDocument} document
 * @param {vscode.Position} position
 * @returns {vscode.CompletionItem[] | undefined}
 */
function provideCommentTagCompletions(document, position) {
  const before = document.lineAt(position.line).text.slice(0, position.character);
  const nameMatch = /^\s*##\s*@([A-Za-z0-9_]*)$/.exec(before);
  if (nameMatch) {
    const lines = syntax.documentLines(document).slice(0, position.line);
    const open = scanTimeline(lines).blocks.filter(block => block.endLine >= position.line - 1 && block.closeLine === -1 && (block.definition.unclosed || 'error') !== 'attached');
    const items = [];
    for (const [name, definition] of tagDefinitions()) {
      if (typeof definition.inside === 'string' && !open.some(block => block.name === definition.inside)) { continue; }
      const item = new vscode.CompletionItem(name, vscode.CompletionItemKind.Keyword);
      item.detail = definition.source ? `comment tag (${definition.source})` : 'comment tag (DTL Reader)';
      if (definition.doc) { item.documentation = new vscode.MarkdownString(String(definition.doc)); }
      if (Array.isArray(definition.args) && definition.args.length > 0) { item.insertText = `${name} `; item.command = { command: 'editor.action.triggerSuggest', title: 'Suggest' }; }
      item.sortText = `1_${name}`;
      items.push(item);
    }
    const innermost = open[open.length - 1];
    if (innermost) {
      const name = innermost.args.map(arg => arg.text).join(' ').trim();
      const item = new vscode.CompletionItem(name ? `${innermost.definition.block} ${name}` : innermost.definition.block, vscode.CompletionItemKind.Keyword);
      item.detail = `closes the @${innermost.name} of line ${innermost.line + 1}`;
      item.sortText = '0_end';
      items.push(item);
    }
    return items;
  }
  // Godot's spelling: #region / #endregion (with the open region's name).
  const godotMatch = /^\s*#([a-z_]*)$/.exec(before);
  const godotTyped = godotMatch ? godotMatch[1] : '';
  if (godotMatch && ['region', 'endregion', 'end_region'].some(word => word.startsWith(godotTyped)) && tagDefinitions().has('region')) {
    const lines = syntax.documentLines(document).slice(0, position.line);
    const open = scanTimeline(lines).blocks.filter(block => block.name === 'region' && block.closeLine === -1 && block.endLine >= position.line - 1);
    const items = [];
    const region = new vscode.CompletionItem('region', vscode.CompletionItemKind.Keyword);
    region.insertText = 'region ';
    region.detail = 'a region (like Godot\'s): folds, shows in the outline';
    items.push(region);
    const innermost = open[open.length - 1];
    if (innermost) {
      const name = innermost.args.map(arg => arg.text).join(' ').trim();
      const end = new vscode.CompletionItem(name ? `endregion ${name}` : 'endregion', vscode.CompletionItemKind.Keyword);
      end.detail = `closes the region of line ${innermost.line + 1}`;
      end.sortText = '0_end';
      if (godotTyped.includes('_')) { end.filterText = 'end_region'; } // "#end_" typed: still offered (it inserts Godot's endregion)
      items.push(end);
    }
    return items;
  }
  const tag = parseTagLine(document.lineAt(position.line).text);
  const definition = tag && tagDefinitions().get(tag.name);
  if (!definition || position.character < tag.argsStart) { return undefined; }
  const { args } = parseArguments({ ...definition, name: tag.name }, before.slice(tag.argsStart).trim() === '' ? '' : document.lineAt(position.line).text.slice(tag.argsStart, position.character), tag.argsStart);
  const specs = Array.isArray(definition.args) ? definition.args : [];
  const typingNew = /\s$/.test(before) || before.length === tag.argsStart;
  const spec = specs[typingNew ? args.length : Math.max(0, args.length - 1)];
  if (!spec) { return undefined; }
  if (spec.role === 'variable') {
    const out = [];
    const walk = (level, prefix) => { for (const [name, node] of level) { const path = prefix ? `${prefix}.${name}` : name; if (node.children) { walk(node.children, path); } else { out.push(new vscode.CompletionItem(path, vscode.CompletionItemKind.Variable)); } } };
    walk(state.cachedVariablesTree, '');
    return out;
  }
  if (spec.role === 'label') {
    return [...new Set(syntax.documentLines(document).map(text => (/^\s*label\s+([^\s(]+)/.exec(text) || [])[1]).filter(Boolean))].map(label => new vscode.CompletionItem(label, vscode.CompletionItemKind.Reference));
  }
  if (Array.isArray(spec.values)) { return spec.values.map(value => new vscode.CompletionItem(String(value), vscode.CompletionItemKind.EnumMember)); }
  return undefined;
}

Object.assign(module.exports, {
  BUILT_IN_TAGS,
  parseTagLine,
  scanTimeline,
  commentTagRoleRanges,
  findCommentTagDiagnostics,
  provideFoldingRanges,
  foldingRangesChanged,
  updateBlockDecorations,
  scheduleBlockDecorations,
  resetBlockDecorations,
  blockBarsByLine,
  wrappedBarsIcon,
  barStyle,
  BAR_STYLES,
  tagColor,
  outlineBlocks,
  provideCommentTagHover,
  provideCommentTagCompletions,
  globMatches,
});
