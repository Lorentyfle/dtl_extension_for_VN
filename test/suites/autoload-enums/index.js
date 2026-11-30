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

  const firstLabels = async line => (await completion(line)).slice(0, 3);
  check('set Other.time = (no braces) offers Other.TimeId values first', (await firstLabels(23)).join() === 'Other.TimeId.NONE,Other.TimeId.CHAP1,Other.TimeId.CHAP2', await completion(23));
  check('if Other.time == offers Other.TimeId values', (await completion(24)).includes('Other.TimeId.CHAP1'), await completion(24));
  check('do f(Other.TimeId. suggests the values inside the arguments', (await completion(25)).includes('CHAP2'), await completion(25));
  check('a choice [if Other.Layer. suggests the values', (await completion(26)).includes('BOSS'), await completion(26));
  const hoverAt = async (line, character) => ((await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(line, character))) || [])
    .map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join(' ')).join(' ');
  const choiceHover = await hoverAt(27, 19);
  check('hover in a choice [if] on a variable holding an enum lists its values', choiceHover.includes('Holds a `Other.TimeId`') && choiceHover.includes('Other.TimeId.CHAP2'), choiceHover);
  const valueHover = await hoverAt(27, 41);
  check('a value without its own doc shows its enum\'s doc', valueHover.includes('Who asks for music'), valueHover);
  const aliasHover = await hoverAt(4, 12);
  check('hover on an alias says what it points to', aliasHover.includes('An alias of the enum `EnumOwner.LightSource`'), aliasHover);
  const options = await completion(28);
  check('after a choice\'s [if ...] its options are suggested again (else, alt_text)', options.includes('else') && options.includes('alt_text'), options);
  check('no autoload hover on a choice\'s own text', (await hoverAt(28, 6)) === '', await hoverAt(28, 6));
  check('a choice without "|" ([if Other.Layer.) suggests the values', (await completion(29)).includes('BOSS'), await completion(29));
  check('a variable holding the enum itself (var dict = TimeId) gets no value items', !(await completion(30)).some(label => label.startsWith('Other.TimeId.')), await completion(30));
  check('hover on Other.TimeId shows the enum\'s own doc, not its first value\'s', hoverText.includes('What time zones exist'), hoverText);
});
