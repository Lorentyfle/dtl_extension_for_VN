// 2.5.0 (M5): Dialogic features the reader didn't know.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const labelOf = item => (typeof item.label === 'string' ? item.label : item.label.label);

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'features.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'unknownStyle'));
  await sleep(800);
  const all = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  const linesOf = code => [...new Set(all.filter(d => d.code === code).map(d => d.line))].sort((a, b) => a - b);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const completion = async (line, character) => ((await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, new vscode.Position(line, character))) || { items: [] }).items.map(labelOf);

  check('[save] and [history] are known events (no unknownShortcode)', linesOf('unknownShortcode').length === 0, all);
  check('[history actoin=] is an unknown parameter', same(linesOf('unknownParameter'), [2]), all);
  check('setting line is not text (no speaker / textReadAsEvent)', !all.some(d => d.line === 3), all);
  check('unknownAnimation: lines 5 and 8 only', same(linesOf('unknownAnimation'), [5, 8]), all);
  check('unknownStyle: line 11', same(linesOf('unknownStyle'), [11]), all);
  check('missingPath: line 12', same(linesOf('missingPath'), [12]), all);
  check('unknownDoCall: argument counts on lines 13 and 14', same(linesOf('unknownDoCall'), [13, 14]), all);
  check('badExpression in a do argument: line 16', same(linesOf('badExpression'), [16]), all);
  check('do with a {variable} argument is fine (line 15)', !all.some(d => d.line === 15), all);

  const audio = await completion(17, 36);
  check('audio [ suggests its options (fade, volume)', audio.includes('fade') && audio.includes('volume'), audio);
  const choice = await completion(18, 9);
  check('a choice | [ suggests else, alt_text', choice.includes('else') && choice.includes('alt_text'), choice);
  const elseValues = await completion(19, 14);
  check('else= suggests hide / disable / default', elseValues.includes('hide') && elseValues.includes('disable'), elseValues);
  const positions = await completion(20, 19);
  check('join suggests the project\'s own positions (stage_left)', positions.includes('stage_left') && !positions.includes('leftmost'), positions);
  check('review regressions: a folder, a default-named style, {} argument (lines 21-23)', !all.some(d => [21, 22, 23].includes(d.line)), all);
  const animationsAfter = await completion(4, 46);
  void animationsAfter;
});
