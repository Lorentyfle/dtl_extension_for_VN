// 2.6.0 (M7): deadBranch.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'dead.dtl');
  await open(uri);
  await sleep(1500);
  check('off by default: no deadBranch', !vscode.languages.getDiagnostics(uri).some(d => d.code === 'deadBranch'), vscode.languages.getDiagnostics(uri).map(d => d.code));

  await vscode.workspace.getConfiguration('dtlReader').update('diagnostics.deadBranch', 'hint', vscode.ConfigurationTarget.Workspace);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'deadBranch'), 20000);
  await sleep(800);
  const dead = vscode.languages.getDiagnostics(uri).filter(d => d.code === 'deadBranch');
  const lines = [...new Set(dead.map(d => d.range.start.line))].sort((a, b) => a - b);
  check('dead: never written (5), impossible value (7), contradiction (15), only read by a script (21), constant (28), else after true (32), choice (40)',
    JSON.stringify(lines) === JSON.stringify([5, 7, 15, 21, 28, 32, 40]), dead.map(d => `${d.range.start.line}: ${d.message}`));
  check('the review\'s cases are never dead (not with a comparison, a comment before else, script writes of a top-level var and through .set(), braces in a set text, set without spaces, 1e3)',
    !dead.some(d => d.range.start.line >= 43), dead.filter(d => d.range.start.line >= 43).map(d => `${d.range.start.line}: ${d.message}`));
  const choiceHit = dead.find(d => d.range.start.line === 7);
  check('the proof lists the writes with links (db.choice = 1 at dead.dtl:1, = 2 at :2, default 0)',
    !!choiceHit && choiceHit.message.includes('0 / 1 / 2') && (choiceHit.relatedInformation || []).some(info => info.message.includes('= 1') && info.location.range.start.line === 0),
    choiceHit && { message: choiceHit.message, related: (choiceHit.relatedInformation || []).map(info => `${info.message} @${info.location.range.start.line}`) });
  check('faded like unreachable code (Unnecessary), covering the block', dead.every(d => (d.tags || []).includes(vscode.DiagnosticTag.Unnecessary)) && dead.some(d => d.range.start.line === 5 && d.range.end.line === 6), dead.map(d => `${d.range.start.line}-${d.range.end.line}`));

  // A script starting to write a variable: its hit goes away.
  const writer = at('scripts', 'db_writer.gd');
  await vscode.workspace.fs.writeFile(writer, Buffer.from('extends Node\n\nfunc _ready() -> void:\n\tDialogic.VAR.db.script = 3\n\tDialogic.VAR.db.read_by_script = 1\n'));
  await waitFor(() => !vscode.languages.getDiagnostics(uri).some(d => d.code === 'deadBranch' && d.range.start.line === 21), 10000);
  check('a script that now writes db.read_by_script: line 21 is alive again', !vscode.languages.getDiagnostics(uri).some(d => d.code === 'deadBranch' && d.range.start.line === 21));

  await vscode.workspace.getConfiguration('dtlReader').update('diagnostics.deadBranch', undefined, vscode.ConfigurationTarget.Workspace);
});
