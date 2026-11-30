// 2.4.0: lines Dialogic reads differently from how they look.
const vscode = require('vscode');
const { check, start, open, sleep, suite } = require('../../harness');

const diagsOf = (uri, code) => vscode.languages.getDiagnostics(uri).filter(d => d.code === code).map(d => ({ line: d.range.start.line, from: d.range.start.character, to: d.range.end.character, severity: d.severity, message: d.message }));
const actionsAt = async (uri, range) => (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', uri, range)) || [];

exports.run = suite(async () => {
  const { at } = await start();

  // ---- textReadAsEvent
  const eventsUri = at('timelines', 'read_as_event.dtl');
  const eventsDoc = await open(eventsUri);
  await sleep(1000);
  const read = diagsOf(eventsUri, 'textReadAsEvent');
  const lines = read.map(d => d.line).sort((a, b) => a - b);
  check('textReadAsEvent: exactly lines 0 1 2 4 6 7 15', JSON.stringify(lines) === JSON.stringify([0, 1, 2, 4, 6, 7, 15]), read);
  check('textReadAsEvent: an error by default', read.every(d => d.severity === vscode.DiagnosticSeverity.Error), read);
  check('textReadAsEvent: settle names the set event', read.some(d => d.line === 0 && d.message.includes('`set` event')), read);
  check('textReadAsEvent: the speaker message suggests quoting', read.some(d => d.line === 15 && d.message.includes('"dorian"')), read);

  const settle = vscode.languages.getDiagnostics(eventsUri).find(d => d.code === 'textReadAsEvent' && d.range.start.line === 0);
  const capitalize = (await actionsAt(eventsUri, settle.range)).find(a => a.title === 'Capitalize the first letter');
  check('quick fix: capitalize offered', !!capitalize, null);
  if (capitalize) { await vscode.workspace.applyEdit(capitalize.edit); }
  check('quick fix: capitalize applied', eventsDoc.lineAt(0).text === 'Settle down, she said.', eventsDoc.lineAt(0).text);

  const dash = vscode.languages.getDiagnostics(eventsUri).find(d => d.code === 'textReadAsEvent' && d.range.start.line === 4);
  const enDash = dash ? (await actionsAt(eventsUri, dash.range)).find(a => a.title.startsWith('Use "–"')) : null;
  if (enDash) { await vscode.workspace.applyEdit(enDash.edit); }
  check('quick fix: dialogue dash becomes –', eventsDoc.lineAt(4).text === '– Hello, she whispered.', eventsDoc.lineAt(4).text);

  const dorian = vscode.languages.getDiagnostics(eventsUri).find(d => d.code === 'textReadAsEvent' && d.range.start.line === 15);
  const quote = dorian ? (await actionsAt(eventsUri, dorian.range)).find(a => a.title.startsWith('Quote the speaker name')) : null;
  if (quote) { await vscode.workspace.applyEdit(quote.edit); }
  check('quick fix: speaker quoted', eventsDoc.lineAt(15).text === '"dorian": hi', eventsDoc.lineAt(15).text);
  await sleep(800);
  const after = diagsOf(eventsUri, 'textReadAsEvent').map(d => d.line).sort((a, b) => a - b);
  check('after the fixes: lines 1 2 6 7 remain', JSON.stringify(after) === JSON.stringify([1, 2, 6, 7]), after);

  // ---- inlineComment
  const inlineUri = at('timelines', 'inline_comment.dtl');
  const inlineDoc = await open(inlineUri);
  await sleep(1000);
  const inline = diagsOf(inlineUri, 'inlineComment');
  check('inlineComment: lines 0, 3 and 6 only (not else, not a label name)', JSON.stringify(inline.map(d => d.line).sort()) === JSON.stringify([0, 3, 6]), inline);
  const elifDiag = vscode.languages.getDiagnostics(inlineUri).find(d => d.code === 'inlineComment' && d.range.start.line === 6);
  const intoBlock = elifDiag ? (await actionsAt(inlineUri, elifDiag.range)).find(a => a.title === 'Move the comment into the elif block') : null;
  if (intoBlock) { await vscode.workspace.applyEdit(intoBlock.edit); }
  check('quick fix on elif: the comment goes inside its block, the chain stays whole',
    inlineDoc.lineAt(6).text === 'elif {chapter} == 2:' && inlineDoc.lineAt(7).text === '\t# second' && inlineDoc.lineAt(8).text === '\tTestCharacter: two',
    [inlineDoc.lineAt(6).text, inlineDoc.lineAt(7).text, inlineDoc.lineAt(8).text]);
  await sleep(800);
  check('inlineComment: range starts at "#"', inline.some(d => d.line === 0 && d.from === 18), inline);
  const first = vscode.languages.getDiagnostics(inlineUri).find(d => d.code === 'inlineComment' && d.range.start.line === 0);
  const move = first ? (await actionsAt(inlineUri, first.range)).find(a => a.title.startsWith('Move the comment')) : null;
  if (move) { await vscode.workspace.applyEdit(move.edit); }
  check('quick fix: comment moved above', inlineDoc.lineAt(0).text === '# first chapter' && inlineDoc.lineAt(1).text === 'set {chapter} = 1', [inlineDoc.lineAt(0).text, inlineDoc.lineAt(1).text]);

  // ---- unquotedValue
  const unquotedUri = at('timelines', 'unquoted.dtl');
  const unquotedDoc = await open(unquotedUri);
  await sleep(1000);
  const unquoted = diagsOf(unquotedUri, 'unquotedValue');
  check('unquotedValue: lines 0 2 4 7 only (not BBCode in choice text)', JSON.stringify(unquoted.map(d => d.line).sort()) === JSON.stringify([0, 2, 4, 7]), unquoted);
  const wait = vscode.languages.getDiagnostics(unquotedUri).find(d => d.code === 'unquotedValue' && d.range.start.line === 0);
  const quoteIt = wait ? (await actionsAt(unquotedUri, wait.range)).find(a => a.title === 'Add the quotes') : null;
  if (quoteIt) { await vscode.workspace.applyEdit(quoteIt.edit); }
  check('quick fix: quotes added', unquotedDoc.lineAt(0).text === '[wait time="1.5"]', unquotedDoc.lineAt(0).text);

  // ---- completion inserts quoted values
  const edit = new vscode.WorkspaceEdit();
  edit.insert(unquotedUri, new vscode.Position(unquotedDoc.lineCount, 0), '[wait ti\n');
  await vscode.workspace.applyEdit(edit);
  const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', unquotedUri, new vscode.Position(unquotedDoc.lineCount - 2, 8));
  const time = list.items.find(item => (typeof item.label === 'string' ? item.label : item.label.label) === 'time');
  const insert = time && (time.insertText.value || time.insertText);
  check('completion: time inserts time="…"', insert === 'time="$0"', insert);
});
