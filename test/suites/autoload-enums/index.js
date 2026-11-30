// 2.5.0: autoloads by uid://, enums written over several lines, enum aliases.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const labelOf = item => (typeof item.label === 'string' ? item.label : item.label.label);

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'enums.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'unknownVariable'));
  await sleep(800);
  const all = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  const linesOf = code => [...new Set(all.filter(d => d.code === code).map(d => d.line))].sort((a, b) => a - b);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  const completion = async line => {
    const document = await vscode.workspace.openTextDocument(uri);
    const result = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, new vscode.Position(line, document.lineAt(line).text.length));
    return ((result || { items: [] }).items).map(labelOf);
  };

  check('unknownVariable only on a missing value, a missing alias value, a missing member (lines 2, 6, 10, 21)', same(linesOf('unknownVariable'), [2, 6, 10, 21]), all);
  check('no other problem on the valid enum lines', !all.some(d => [0, 4, 8, 12, 14, 15].includes(d.line)), all);
  const values = await completion(17);
  check('Other.TimeId. suggests its values (enum with "{" on the next line)', values.includes('NONE') && values.includes('CHAP2'), values);
  const aliasValues = await completion(18);
  check('Other.LightSource. suggests the aliased enum\'s values', aliasValues.includes('TORCH') && aliasValues.includes('LAMP'), aliasValues);
  const hover = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(0, 12));
  const hoverText = (hover || []).map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join('\n')).join('\n');
  const definition = await vscode.commands.executeCommand('vscode.executeDefinitionProvider', uri, new vscode.Position(4, 23));
  const target = (definition || [])[0];
  const targetPath = target ? (target.targetUri || target.uri).fsPath.split('\\').join('/') : '';
  check('Ctrl+Click on an aliased value (Other.LightSource.TORCH) goes to the owner script', targetPath.endsWith('scripts/deep/enum_owner.gd'), targetPath);

  // Saving the alias's owner script (not an autoload) refreshes the alias.
  const owner = at('scripts', 'deep', 'enum_owner.gd');
  const ownerDocument = await vscode.workspace.openTextDocument(owner);
  const edit = new vscode.WorkspaceEdit();
  const enumLine = ownerDocument.getText().split(/\r?\n/).findIndex(line => line.startsWith('enum LightSource'));
  edit.replace(owner, ownerDocument.lineAt(enumLine).range, 'enum LightSource { TORCH, LAMP, _SPARE, CANDLE2 }');
  await vscode.workspace.applyEdit(edit);
  await ownerDocument.save();
  await open(uri);
  await waitFor(() => !vscode.languages.getDiagnostics(uri).some(d => d.code === 'unknownVariable' && d.range.start.line === 21), 8000);
  check('after saving EnumOwner with CANDLE2, line 21 is fine', !vscode.languages.getDiagnostics(uri).some(d => d.code === 'unknownVariable' && d.range.start.line === 21), vscode.languages.getDiagnostics(uri).map(d => d.range.start.line + ' ' + d.code));

  check('hover on Other.TimeId shows the enum\'s own doc, not its first value\'s', hoverText.includes('What time zones exist'), hoverText);
});
