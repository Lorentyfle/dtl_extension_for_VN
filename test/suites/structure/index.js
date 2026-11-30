// 2.4.0: structure checks (M3) and glossary entries without a translation id.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'structure.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).length > 0);
  await sleep(1000);
  const all = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, to: d.range.end.line }));
  const linesOf = code => all.filter(d => d.code === code).map(d => d.line).sort((a, b) => a - b);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  check('emptyBlock: line 0 only', same(linesOf('emptyBlock'), [0]), all);
  check('orphanBranch: lines 2 and 8 (2: a text line ends the chain, 8: after an else)', same(linesOf('orphanBranch'), [2, 8]), all);
  check('indentJump: lines 11 and 13 (and the 4 spaces at 29)', same(linesOf('indentJump').filter(l => l !== 29), [11, 13]), all);
  check('duplicateLabel: line 15', same(linesOf('duplicateLabel'), [15]), all);
  check('duplicateTranslationId: line 17', same(linesOf('duplicateTranslationId'), [17]), all);
  check('unreachableCode in a block: line 20 only', all.some(d => d.code === 'unreachableCode' && d.line === 20 && d.to === 20) && !all.some(d => d.code === 'unreachableCode' && d.line === 21), all);
  check('unknownShortcode: line 22', same(linesOf('unknownShortcode'), [22]), all);
  check('unknownParameter: line 23', same(linesOf('unknownParameter'), [23]), all);
  check('shortcodeSwallowsLines: lines 25-26', all.some(d => d.code === 'shortcodeSwallowsLines' && d.line === 25 && d.to === 26), all);
  check('mixedIndent: line 29', same(linesOf('mixedIndent'), [29]), all);
  check('no textReadAsEvent in this timeline', linesOf('textReadAsEvent').length === 0, all);

  // ---- .dch: prefix / suffix in custom_info are documented
  const dchUri = at('characters', 'Quoted.dch');
  await vscode.workspace.openTextDocument(dchUri);
  const hoverText = async (line, character) => ((await vscode.commands.executeCommand('vscode.executeHoverProvider', dchUri, new vscode.Position(line, character))) || [])
    .map(h => h.contents.map(c => c.value || c).join(' ')).join(' ');
  const prefixDoc = await hoverText(3, 3);
  const suffixDoc = await hoverText(4, 3);
  check('.dch hover: custom_info prefix documented', prefixDoc.includes('Added before everything this character says'), prefixDoc);
  check('.dch hover: custom_info suffix documented', suffixDoc.includes('Added after everything this character says'), suffixDoc);

  // ---- glossary entry without a translation id
  const glossaryUri = at('glossaries', 'world_glossary.tres');
  await vscode.workspace.openTextDocument(glossaryUri);
  const swatches = (await vscode.commands.executeCommand('vscode.executeDocumentColorProvider', glossaryUri)) || [];
  check('glossary .tres: a colour swatch on "color": Color(0.4, 0.6, 1, 1)', swatches.some(c => Math.abs(c.color.red - 0.4) < 0.01 && Math.abs(c.color.blue - 1) < 0.01), swatches.map(c => c.color));
  // The glossary gets the Dialogic Glossary language (DTL palette), hover docs, suggestions.
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(glossaryUri));
  await waitFor(() => vscode.workspace.textDocuments.some(d => d.uri.toString() === glossaryUri.toString() && d.languageId === 'dtl-glossary'));
  const tresDoc = vscode.workspace.textDocuments.find(d => d.uri.toString() === glossaryUri.toString());
  check('glossary .tres opens as Dialogic Glossary', tresDoc && tresDoc.languageId === 'dtl-glossary', tresDoc && tresDoc.languageId);
  const lines = tresDoc.getText().split(/\r?\n/);
  const glossaryHover = async (line, character) => ((await vscode.commands.executeCommand('vscode.executeHoverProvider', glossaryUri, new vscode.Position(line, character))) || [])
    .map(h => h.contents.map(c => c.value || c).join(' ')).join(' ');
  const textLine = lines.findIndex(text => text.startsWith('"text": "The magical'));
  const fieldDoc = await glossaryHover(textLine, 2);
  check('glossary hover: an entry field ("text") is documented', fieldDoc.includes('main text'), fieldDoc);
  const enabledLine = lines.findIndex(text => text.startsWith('enabled = '));
  const resourceDoc = await glossaryHover(enabledLine, 2);
  check('glossary hover: a resource property ("enabled") is documented', resourceDoc.includes('none of this glossary'), resourceDoc);
  const caseLine = lines.findIndex(text => text.startsWith('"case_sensitive"'));
  const edit = new vscode.WorkspaceEdit();
  edit.insert(glossaryUri, new vscode.Position(caseLine, 0), '"\n');
  await vscode.workspace.applyEdit(edit);
  const fields = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', glossaryUri, new vscode.Position(caseLine, 1));
  const fieldNames = fields.items.map(item => (typeof item.label === 'string' ? item.label : item.label.label));
  check('glossary completion in an entry: missing fields (enabled), not present ones (title)', fieldNames.includes('enabled') && !fieldNames.includes('title'), fieldNames);
  const removeIt = new vscode.WorkspaceEdit();
  removeIt.delete(glossaryUri, new vscode.Range(caseLine, 0, caseLine + 1, 0));
  await vscode.workspace.applyEdit(removeIt);
  await tresDoc.save();
  await sleep(1500); // the glossary is re-read from disk
  // A .tres project.godot lists but that is no DialogicGlossary: left alone.
  const fakeUri = at('glossaries', 'not_a_glossary.tres');
  const fakeDoc = await vscode.workspace.openTextDocument(fakeUri);
  await vscode.window.showTextDocument(fakeDoc);
  await sleep(1500);
  const fakeNow = vscode.workspace.textDocuments.find(d => d.uri.toString() === fakeUri.toString());
  const fakeHover = ((await vscode.commands.executeCommand('vscode.executeHoverProvider', fakeUri, new vscode.Position(4, 2))) || []).length;
  check('a listed .tres that is no DialogicGlossary: not switched, no docs', fakeNow.languageId !== 'dtl-glossary' && fakeHover === 0, [fakeNow.languageId, fakeHover]);
  await vscode.window.showTextDocument(tresDoc);
  await waitFor(() => vscode.languages.getDiagnostics(glossaryUri).some(d => d.code === 'glossaryMissingTranslationId'));
  const glossaryDiags = vscode.languages.getDiagnostics(glossaryUri).filter(d => d.code === 'glossaryMissingTranslationId');
  check('glossary: the entry without an id (Rune) is reported, a warning', glossaryDiags.length === 1 && glossaryDiags[0].severity === vscode.DiagnosticSeverity.Warning, glossaryDiags.map(d => d.message));
  const glossaryDoc = await vscode.workspace.openTextDocument(glossaryUri);
  const actions = glossaryDiags[0] ? (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', glossaryUri, glossaryDiags[0].range)) || [] : [];
  const give = actions.find(action => action.title.startsWith('Give "Rune" a translation id'));
  check('glossary quick fix offered (id 11 = counter 16 + 1)', !!give && give.title.includes('(11)'), actions.map(a => a.title));
  if (give) { await vscode.workspace.applyEdit(give.edit); }
  const fixedLine = glossaryDoc.lineAt(glossaryDiags[0].range.start.line + 1).text;
  check('glossary quick fix: "_translation_id": "11" under the entry', fixedLine.trim() === '"_translation_id": "11",', fixedLine);
  const projectDoc = await vscode.workspace.openTextDocument(at('project.godot'));
  check('glossary quick fix: project.godot id_counter = 17', /translation\/id_counter=17/.test(projectDoc.getText()), projectDoc.getText().slice(0, 300));
});
