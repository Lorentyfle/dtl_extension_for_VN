// 2.5.0 (M4): expressions that fail in the game.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'expressions_bad.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'badSet'));
  await sleep(800);
  const all = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  const linesOf = code => [...new Set(all.filter(d => d.code === code).map(d => d.line))].sort((a, b) => a - b);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  check('badExpression: lines 1 (bool in +) and 2 (two levels)', same(linesOf('badExpression'), [1, 2]), all);
  check('badExpression on line 1 says why (a bool)', all.some(d => d.line === 1 && /bool/.test(d.message)), all);
  check('badCondition: lines 3, 5, 7, 21, 25', same(linesOf('badCondition'), [3, 5, 7, 21, 25]), all);
  check('badCondition line 7 points to the missing braces', all.some(d => d.line === 7 && d.message.includes('{chapter}')), all);
  check('emptyCondition: line 9', same(linesOf('emptyCondition'), [9]), all);
  check('badSet: lines 11, 12, 13, 14, 37', same(linesOf('badSet'), [11, 12, 13, 14, 37]), all);
  check('review regressions: lines 31-36 and 38 have no problem', !all.some(d => [31, 32, 33, 35, 36, 38].includes(d.line)), all);
  check('badSet line 11 suggests quotes', all.some(d => d.line === 11 && d.message.includes('"Bob"')), all);
  check('unknownDoCall: line 16', same(linesOf('unknownDoCall'), [16]), all);
  check('textInputVariable: line 18', same(linesOf('textInputVariable'), [18]), all);
  check('singleValueRange: line 19', same(linesOf('singleValueRange'), [19]), all);
  check('unknownVariable on an autoload member in a condition: line 23', all.some(d => d.code === 'unknownVariable' && d.line === 23), all);
  check('valid lines have no expression problem (0, 15, 17, 22, 27, 29, 30)',
    !all.some(d => [0, 15, 17, 22, 27, 29, 30].includes(d.line) && ['badExpression', 'badCondition', 'badSet', 'unknownDoCall', 'unknownVariable'].includes(d.code)), all);
});
