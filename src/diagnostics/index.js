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
  commentTagBlock: 'error',
  regionBlock: 'warning',
  commentTagPlacement: 'warning',
  commentTagArgument: 'error',
  translationTag: 'error',
  translationTagPlacement: 'warning',
  translationTagSheet: 'warning',
  translationTagMissing: 'hint',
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
  if (!state.diagnosticCollection) { return; }
  currentRound = new Map();
  try {
    vscode.workspace.textDocuments.forEach(updateDiagnostics);
  } finally {
    currentRound = null;
  }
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
  if (document.languageId === 'dch') {
    state.diagnosticCollection.set(document.uri, [...dch.findDchDiagnostics(document), ...usage.findUnusedCharacterDiagnostics(document)]);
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
  updateDiagnostics,
});
