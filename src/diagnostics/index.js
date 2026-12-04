// -----------------------------------------------------------------------------
// The problems DTL Reader reports: severity settings, and re-checking the
// open documents.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const dch = require('../dch/features');
const timelineChecks = require('./timeline');
const flow = require('./flow');
const usage = require('./usage');
const lineChecks = require('./lines');
const structure = require('./structure');
const expressionChecks = require('./expressions');
const valueChecks = require('./values');
const csvTranslations = require('../translation/translations');

// =============================================================================
// BALISE HELPERS
// =============================================================================

/**
 * Default severity of every diagnostic check, by its setting name
 * (`dtlReader.diagnostics.<check>`). Each can be changed to "error",
 * "warning", "information", "hint", or "off" to hide it.
 *
 * @type {Record<string, string>}
 */
const DIAGNOSTIC_DEFAULT_LEVELS = {
  unresolvedJump: 'error',
  jumpTranslationId: 'error',
  unclosedBBCode: 'warning',
  unknownCharacter: 'error',
  unknownSpeaker: 'warning',
  unknownMood: 'error',
  unknownVariable: 'error',
  missingTranslation: 'hint',
  dchDefaultPortrait: 'error',
  dchMissingScene: 'error',
  dchSyntax: 'error',
  dchMissingFile: 'error',
  dchExportOverride: 'warning',
  dchStyle: 'warning',
  dchSoundMood: 'warning',
  unreachableCode: 'hint',
  unreachableLabel: 'warning',
  unusedCharacter: 'hint',
  unusedPortrait: 'hint',
  unknownId: 'warning',
  missingPath: 'warning',
  unknownStyle: 'warning',
  unknownAnimation: 'warning',
  textInputVariable: 'error',
  unknownDoCall: 'error',
  singleValueRange: 'hint',
  emptyCondition: 'warning',
  badSet: 'error',
  badCondition: 'error',
  badExpression: 'error',
  glossaryMissingTranslationId: 'warning',
  unknownParameter: 'warning',
  unknownShortcode: 'warning',
  shortcodeSwallowsLines: 'error',
  duplicateTranslationId: 'error',
  duplicateLabel: 'error',
  mixedIndent: 'warning',
  indentJump: 'warning',
  orphanBranch: 'error',
  emptyBlock: 'warning',
  lineEventSyntax: 'error',
  unquotedValue: 'error',
  inlineComment: 'error',
  textReadAsEvent: 'error',
  commentTagUnknown: 'warning',
  commentTagUndeclared: 'hint',
  commentTagBlock: 'error',
  regionBlock: 'warning',
  commentTagPlacement: 'warning',
  commentTagArgument: 'error',
  deadBranch: 'off',
};

/** @type {Record<string, vscode.DiagnosticSeverity>} */
const DIAGNOSTIC_SEVERITY_BY_LEVEL = {
  error: vscode.DiagnosticSeverity.Error,
  warning: vscode.DiagnosticSeverity.Warning,
  information: vscode.DiagnosticSeverity.Information,
  hint: vscode.DiagnosticSeverity.Hint,
};

/**
 * Add a diagnostic for `check` with the severity the person configured
 * for it (`dtlReader.diagnostics.<check>`), or nothing if it's "off". The
 * check name is set as the diagnostic's code, so the Problems view shows
 * which setting controls it.
 *
 * @param {vscode.Diagnostic[]} diagnostics
 * @param {string} check - a key of DIAGNOSTIC_DEFAULT_LEVELS
 * @param {vscode.Range} range
 * @param {string} message
 * @returns {vscode.Diagnostic | undefined} the diagnostic added, if the check isn't "off"
 */
function pushDiagnostic(diagnostics, check, range, message) {
  const level = vscode.workspace.getConfiguration('dtlReader').get(`diagnostics.${check}`, DIAGNOSTIC_DEFAULT_LEVELS[check]);
  const severity = DIAGNOSTIC_SEVERITY_BY_LEVEL[level];
  if (severity === undefined) { return undefined; } // "off"
  const diagnostic = new vscode.Diagnostic(range, message, severity);
  diagnostic.source = 'DTL Reader';
  diagnostic.code = check;
  diagnostics.push(diagnostic);
  return diagnostic;
}

/**
 * Re-run diagnostics for every open `.dtl` document - after project.godot
 * (or a character/script) changed, since that changes what's "unknown".
 */
function refreshAllDiagnostics() {
  clearTimeout(scheduledRefresh);
  scheduledRefresh = null;
  if (!state.diagnosticCollection) { return; }
  currentRound = new Map();
  try {
    vscode.workspace.textDocuments.forEach(updateDiagnostics);
  } finally {
    currentRound = null;
  }
}

/** @type {NodeJS.Timeout | null} */
let scheduledRefresh = null;

/**
 * refreshAllDiagnostics() a moment after the last call (2.7.0): typing, or VS Code
 * opening several timelines at once, re-checks every open timeline once, not on
 * each keystroke or file (a big timeline takes a few hundred ms to check).
 *
 * @param {number} [delay] - ms
 */
function scheduleRefreshAllDiagnostics(delay = 250) {
  clearTimeout(scheduledRefresh);
  scheduledRefresh = setTimeout(refreshAllDiagnostics, delay);
}

/**
 * A document's lines, made once per round of checks (every check of a
 * document reads them).
 *
 * @param {vscode.TextDocument} document
 * @returns {string[]}
 */
function documentTexts(document) {
  return oncePerRound(`texts:${document.uri.toString()}:${document.version}`, () => require('../timeline/syntax').documentLines(document));
}

/**
 * Every event of a document, as Dialogic reads them (forEachEventStart),
 * found once per round of checks for all the checks that need them.
 *
 * @param {vscode.TextDocument} document
 * @returns {object[]} the events forEachEventStart visits, in order
 */
function documentEvents(document) {
  return oncePerRound(`events:${document.uri.toString()}:${document.version}`, () => {
    const syntax = require('../timeline/syntax');
    const events = [];
    require('../timeline/dialogic-lines').forEachEventStart(documentTexts(document), event => { events.push(event); }, { isShortcode: stripped => !!syntax.bracketEventName(stripped), idClosesShortcodes: structure.dialogicClosesIds() });
    return events;
  });
}

/**
 * What refreshAllDiagnostics computed so far in its round of checks, by
 * key (see oncePerRound). Null outside a round.
 *
 * @type {Map<string, any> | null}
 */
let currentRound = null;

/**
 * `compute()`, computed only once during a round of checks - every open
 * document of the round needs the same project-wide data (the timelines'
 * lines, the characters they use), and re-checking them all happens on
 * each keystroke in a timeline. Outside a round, computed each time.
 *
 * @template T
 * @param {string} key
 * @param {() => T} compute
 * @returns {T}
 */
function oncePerRound(key, compute) {
  if (!currentRound) { return compute(); }
  if (!currentRound.has(key)) { currentRound.set(key, compute()); }
  return currentRound.get(key);
}

/**
 * Re-scan a `.dtl` document for every diagnostic this extension knows how
 * to produce (unresolved jumps, unclosed balises, unknown characters,
 * moods and variables) and publish the merged result.
 *
 * @param {vscode.TextDocument} document
 */
function updateDiagnostics(document) {
  if (currentRound) { checkDocument(document); return; }
  // Alone: a round of its own, so its checks share the document's lines and events.
  currentRound = new Map();
  try { checkDocument(document); } finally { currentRound = null; }
}

/** @param {vscode.TextDocument} document */
function checkDocument(document) {
  // 2.7.0: a timeline is checked once the project has been read (its tags, events, characters
  // known): before that, `[title]` or a custom event would be reported as unknown for nothing.
  if (document.languageId === 'dtl' && !state.projectReadOnce) { return; }
  if (document.languageId === 'dch') {
    state.diagnosticCollection.set(document.uri, [...dch.findDchDiagnostics(document), ...require('../dch/checks').findDchChecks(document), ...usage.findUnusedCharacterDiagnostics(document)]);
    return;
  }
  if (document.languageId !== 'dtl') {
    return;
  }

  const diagnostics = [
    ...timelineChecks.findUnresolvedJumpDiagnostics(document),
    ...timelineChecks.findUnclosedBaliseDiagnostics(document),
    ...timelineChecks.findUnknownCharacterDiagnostics(document),
    ...timelineChecks.findUnknownVariableDiagnostics(document),
    ...csvTranslations.findMissingTranslationDiagnostics(document),
    ...flow.findUnreachableDiagnostics(document),
    ...lineChecks.findTextReadAsEventDiagnostics(document),
    ...lineChecks.findInlineCommentDiagnostics(document),
    ...lineChecks.findUnquotedValueDiagnostics(document),
    ...structure.findStructureDiagnostics(document),
    ...expressionChecks.findExpressionDiagnostics(document),
    ...valueChecks.findValueDiagnostics(document),
    ...require('../features/custom-events').findUnknownIdDiagnostics(document),
    ...require('../features/addon-syntax').findLineEventDiagnostics(document),
    ...require('../features/comment-tags').findCommentTagDiagnostics(document),
    ...require('./dead-branch').findDeadBranchDiagnostics(document),
  ];

  state.diagnosticCollection.set(document.uri, diagnostics);
}

Object.assign(module.exports, {
  oncePerRound,
  pushDiagnostic,
  refreshAllDiagnostics,
  scheduleRefreshAllDiagnostics,
  documentTexts,
  documentEvents,
  updateDiagnostics,
});
