// 2.6.0: built-in regions (## @region / #region), with no addon declaring one.
const vscode = require('vscode');
const path = require('path');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const labelOf = item => (typeof item.label === 'string' ? item.label : item.label.label);

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'regions.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'regionBlock'));
  await sleep(800);
  const all = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  const linesOf = code => [...new Set(all.filter(d => d.code === code).map(d => d.line))].sort((a, b) => a - b);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  check('regionBlock: a closing line naming another region (8), closing nothing (17), never closed (18)', same(linesOf('regionBlock'), [8, 17, 18]), all);
  check('a region line between an if and its else is pointed out (14), a plain comment line is not', same(linesOf('commentTagPlacement'), [14]) && all.some(d => d.line === 14 && /else below/.test(d.message)), all);
  check('no "unknown tag" for the built-in region', linesOf('commentTagUnknown').length === 0, all);

  const tags = require(path.resolve(__dirname, '../../../src/features/comment-tags.js'));
  const lines = (await vscode.workspace.openTextDocument(uri)).getText().split(/\r?\n/);
  const blocks = tags.scanTimeline(lines).blocks.map(block => `${block.name}@${block.line}-${block.endLine}`);
  check('blocks: Market day 0-8, Stalls 2-5 (Godot\'s spelling), Quiet 10-14, Never closed 18-end', ['region@0-8', 'region@2-5', 'region@10-14'].every(b => blocks.includes(b)) && blocks.some(b => b.startsWith('region@18-')), blocks);

  const folds = (await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', uri)) || [];
  check('regions fold up to the line before their closing line (0-7, 2-4, 10-13)', [[0, 7], [2, 4], [10, 13]].every(([a, b]) => folds.some(f => f.start === a && f.end === b)) && !folds.some(f => f.start === 0 && f.end === 8), folds.map(f => `${f.start}-${f.end}`));

  const symbols = (await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri)) || [];
  const market = symbols.find(symbol => symbol.name === '@region Market day');
  check('outline: Market day, with Stalls (written #region) inside it', !!market && market.children.some(child => child.name === '#region Stalls'), symbols.map(symbol => symbol.name));

  const ranges = tags.commentTagRoleRanges(lines);
  check('colours: "#endregion" coloured whole (10 characters)', ranges.some(r => r.line === 5 && r.start === 0 && r.length === 10 && r.role === 'tag'), ranges.filter(r => r.line === 5));
  check('colours: the name after #endregion coloured like the opening name (a string)', ranges.some(r => r.line === 5 && r.start === 11 && r.length === 'Stalls'.length && r.role === 'string'), ranges.filter(r => r.line === 5));
  const endNames = tags.commentTagRoleRanges(['## @region Market', 'TestCharacter: x', '## @end_region Market', '#region', 'TestCharacter: y', '#endregion']);
  check('colours: a ## @end_region name coloured too; a closing line without a name gets no name colour', endNames.some(r => r.line === 2 && r.role === 'string' && r.length === 6) && !endNames.some(r => r.line === 5 && r.role === 'string'), endNames);

  const completion = async (line, character, trigger) => ((await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, new vscode.Position(line, character), trigger)) || { items: [] }).items.map(labelOf);
  check('#region-x is not a region; a comment after #endregion is ignored', !tags.parseTagLine('#region-x') && tags.parseTagLine('#endregion # done').argsText === '');
  const hovers = (await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(5, 3))) || [];
  const hoverText = hovers.map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join(' ')).join(' ');
  check('hover on a Godot #endregion line: written #region, its range exactly "#endregion"', hovers.length > 0 && /^\s*```dtl\s+#region /.test(hoverText) && hovers[0].range.end.character - hovers[0].range.start.character === 10, { hoverText, range: hovers[0] && hovers[0].range });
  // 2.7.0: end_region / endregion, with # or ## @, all close a region.
  const closingsUri = at('timelines', 'closings.dtl');
  const closingLines = (await vscode.workspace.openTextDocument(closingsUri)).getText().split(/\r?\n/);
  const closed = tags.scanTimeline(closingLines).blocks.map(block => `${block.line}-${block.closeLine}`);
  check('every closing spelling closes its region (0-2 #end_region, 3-5 ## @endregion, 6-8, 9-11)', ['0-2', '3-5', '6-8', '9-11'].every(b => closed.includes(b)), closed);
  await open(closingsUri);
  await waitFor(() => vscode.languages.getDiagnostics(closingsUri).some(d => d.code === 'regionBlock'));
  const closingProblems = vscode.languages.getDiagnostics(closingsUri).filter(d => d.code === 'regionBlock').map(d => ({ code: d.code, line: d.range.start.line, message: d.message, end: d.range.end.character }));
  const at12 = closingProblems.find(p => p.line === 12);
  const at13 = closingProblems.find(p => p.line === 13);
  check('the extra #end_region (12) closes nothing, named as written and underlined whole; #region E (13) never closed, underlined "#region"',
    closingProblems.length === 2 && !!at12 && at12.message.startsWith('#end_region closes nothing') && at12.end === 11 && !!at13 && at13.end === 7, closingProblems);
  const endTyped = await (async () => ((await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', closingsUri, new vscode.Position(14, 5))) || { items: [] }).items.map(labelOf))();
  check('"#end_" suggests endregion E', endTyped.includes('endregion E'), endTyped);
  const hashOnly = tags.commentTagRoleRanges(['#region Only hashes', 'TestCharacter: x', '#end_region']);
  check('a file with only # region lines is coloured (#region 7, #end_region 11)', hashOnly.some(r => r.line === 0 && r.length === 7) && hashOnly.some(r => r.line === 2 && r.length === 11), hashOnly);
  await open(uri);
  const godot = await completion(20, 1);
  check('# suggests region and "endregion Never closed"', godot.includes('region') && godot.includes('endregion Never closed'), godot);
  const tagged = await completion(21, 4, '@');
  check('## @ suggests region and "end_region Never closed"', tagged.includes('region') && tagged.includes('end_region Never closed'), tagged);

  // ---- 2.7.0: the starter dtl_syntax.json (at the end: it adds an addon to this room)
  const undeclared = vscode.languages.getDiagnostics(closingsUri).filter(d => d.code === 'commentTagUndeclared');
  check('commentTagUndeclared: a hint on @chapter (15), none on the built-in regions', undeclared.length === 1 && undeclared[0].range.start.line === 15 && undeclared[0].severity === vscode.DiagnosticSeverity.Hint, undeclared.map(d => ({ line: d.range.start.line, severity: d.severity })));
  const starterFixes = undeclared.length ? ((await vscode.commands.executeCommand('vscode.executeCodeActionProvider', closingsUri, undeclared[0].range)) || []) : [];
  const starterFix = starterFixes.find(action => action.title.startsWith('Create a dtl_syntax.json'));
  check('its quick fix runs the "Create a dtl_syntax.json" command', !!starterFix && !!starterFix.command && starterFix.command.command === 'dtlReader.createSyntaxFile', starterFixes.map(action => action.title));
  const starter = require(path.resolve(__dirname, '../../../src/features/syntax-starter.js'));
  const written = await starter.writeStarter('res://addons/my_tags/');
  check('writeStarter says it created the file', written.created === true);
  const parsed = JSON.parse(require('fs').readFileSync(written.fsPath, 'utf8'));
  check('the starter: valid JSON with an example of each part', !!parsed.comment_tags.example_tag && parsed.comment_tags.example_block.block === 'end_example_block' && !!parsed.text_tags.example_text_tag && Array.isArray(parsed.deadbranch.ignore_writers), Object.keys(parsed));
  await waitFor(() => vscode.languages.getDiagnostics(closingsUri).some(d => d.code === 'commentTagUnknown'), 15000);
  const afterCodes = vscode.languages.getDiagnostics(closingsUri).filter(d => d.range.start.line === 15).map(d => d.code);
  check('once it exists: the hint is gone, @chapter is now an unknown tag (the examples declare tags)', afterCodes.includes('commentTagUnknown') && !afterCodes.includes('commentTagUndeclared'), afterCodes);
  const before = require('fs').readFileSync(written.fsPath, 'utf8');
  require('fs').writeFileSync(written.fsPath, before.replace('example_tag', 'chapter'));
  const again = await starter.writeStarter('res://addons/my_tags/');
  check('a folder that already has one keeps it (not overwritten, not "created")', again.created === false && require('fs').readFileSync(written.fsPath, 'utf8').includes('"chapter"'));
});
