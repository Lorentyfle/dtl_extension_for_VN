// 2.6.0 (M6): comment tags and block tags declared by an addon.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const labelOf = item => (typeof item.label === 'string' ? item.label : item.label.label);
const textOf = hovers => (hovers || []).map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join(' ')).join(' ');

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'tags.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'commentTagUnknown'));
  await sleep(800);
  const all = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  const linesOf = code => [...new Set(all.filter(d => d.code === code).map(d => d.line))].sort((a, b) => a - b);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  check('commentTagPlacement: @minor above a text line, @output outside a machine (4, 10)', same(linesOf('commentTagPlacement'), [4, 10]), all);
  check('commentTagArgument: an unknown variable, a missing "=" (13, 26)', same(linesOf('commentTagArgument'), [13, 26]), all);
  check('commentTagBlock: an end closing nothing, a machine never closed (15, 28)', same(linesOf('commentTagBlock'), [15, 28]), all);
  check('commentTagUnknown: @frobnicate (16)', same(linesOf('commentTagUnknown'), [16]), all);
  check('a plain ## comment is not a tag: nothing on lines 1, 17, 24', !all.some(d => [1, 17, 24].includes(d.line)), all);

  const legend = await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokensLegend', uri);
  const tokens = await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokens', uri);
  const decoded = [];
  if (legend && tokens) {
    let line = 0; let character = 0;
    for (let i = 0; i < tokens.data.length; i += 5) {
      line += tokens.data[i]; character = tokens.data[i] === 0 ? character + tokens.data[i + 1] : tokens.data[i + 1];
      decoded.push({ line, character, length: tokens.data[i + 2], type: legend.tokenTypes[tokens.data[i + 3]] });
    }
  }
  check('colours: @machine is a tag, a plain ## comment gets no tag colour',
    decoded.some(t => t.line === 6 && t.character === 3 && t.type === 'dtlTag') && !decoded.some(t => t.line === 1 && t.type === 'dtlTag'),
    decoded.filter(t => t.line === 1 || t.line === 6));

  // Side bars: nested blocks in their tag's own colour, a block alone in the theme's tag colour.
  const commentTags = require(require('path').resolve(__dirname, '../../../src/features/comment-tags.js'));
  const lines = (await vscode.workspace.openTextDocument(uri)).getText().split(/\r?\n/);
  const bars = commentTags.blockBarsByLine(commentTags.scanTimeline(lines).blocks, lines.length);
  const tag = commentTags.tagColor();
  check('bars: the machine inside the region shows two bars (outer region, inner machine #B48EFF), with start / end ticks',
    bars[6].length === 2 && bars[6][1].color === '#B48EFF' && bars[6][1].at === 'start' && bars[9][1].at === 'end' && bars[0][0].at === 'start' && bars[0][0].color !== tag && bars[0][0].color !== '#B48EFF', bars.slice(0, 10));
  check('bars: a block alone (the hidden section, the unclosed machine) shows the theme\'s tag colour', bars[19].length === 1 && bars[19][0].color === tag && bars[29][0].color === tag, { tag, b19: bars[19], b29: bars[29] });

  const folds = (await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', uri)) || [];
  const hasFold = (from, to) => folds.some(fold => fold.start === from && fold.end === to);
  check('folding: the machine (6-8) and the region (0-13) stop before their closing line; the hidden label section (18-21)', hasFold(6, 8) && hasFold(0, 13) && hasFold(18, 21) && !hasFold(6, 9) && !hasFold(0, 14), folds.map(fold => `${fold.start}-${fold.end}`));
  check("folding: a label section inside a region stops before its region's closing line (2-13)", hasFold(2, 13), folds.map(fold => `${fold.start}-${fold.end}`));

  const symbols = (await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri)) || [];
  const region = symbols.find(symbol => symbol.name.startsWith('@region forest'));
  check('outline: the region, with the machine inside it', !!region && region.children.some(child => child.name === '@machine Who appears'), symbols.map(symbol => symbol.name));

  const machineHover = textOf(await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(6, 5)));
  check('hover on @machine: its doc and the tags inside it', machineHover.includes('one mechanism') && machineHover.includes('@output Global.hearts'), machineHover);

  const document = await vscode.workspace.openTextDocument(uri);
  const names = ((await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, new vscode.Position(30, 4), '@')) || { items: [] }).items.map(labelOf);
  check('## @ suggests the tags and the open machine\'s end tag with its name (and @output: the machine of line 28 is open)', names.includes('region') && names.includes('hide') && names.includes('end_machine Never closed') && names.includes('output'), names);
  void document;

  // ---- the review's cases
  const review = at('timelines', 'review.dtl');
  await open(review);
  await waitFor(() => vscode.languages.getDiagnostics(review).some(d => d.code === 'commentTagPlacement'));
  await sleep(500);
  const reviewDiagnostics = vscode.languages.getDiagnostics(review).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  const placement = [...new Set(reviewDiagnostics.filter(d => d.code === 'commentTagPlacement').map(d => d.line))].sort((a, b) => a - b);
  check('placement: a hint right after an if header is fine; above an elif it is not; "##  @minor" is read (10, 13)', JSON.stringify(placement) === JSON.stringify([10, 13]), reviewDiagnostics);
  check('a tag that is its own end toggles: no "never closed"', !reviewDiagnostics.some(d => d.code === 'commentTagBlock'), reviewDiagnostics);
  const reviewLines = (await vscode.workspace.openTextDocument(review)).getText().split(/\r?\n/);
  const reviewBlocks = commentTags.scanTimeline(reviewLines).blocks.map(block => `${block.name}@${block.line}-${block.endLine}`);
  check('sibling regions: a 0-4, b 2-4 inside it, c 5-end; the toggle 15-17', reviewBlocks.includes('region@0-4') && reviewBlocks.includes('region@2-4') && reviewBlocks.some(block => block.startsWith('region@5-')) && reviewBlocks.includes('toggle@15-17'), reviewBlocks);
  const reviewFolds = (await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', review)) || [];
  check('a label section folds even when its first line is indented (18-23: to the next label, inside region c, which ends at line 23)', reviewFolds.some(fold => fold.start === 18 && fold.end === 23), reviewFolds.map(fold => `${fold.start}-${fold.end}`));
  const tail = reviewDiagnostics.filter(d => d.line >= 21);
  check('with an addon region: #region / #endregion keep the built-in one, and an addon end tag may repeat its id (no problem on lines 21-26)', tail.length === 0, tail);

  // ---- 2.7.1: the bars are redrawn once the addons' syntax is read (they were first drawn before it)
  const redrawn = [];
  let foldsAsked = 0;
  const foldListener = commentTags.foldingRangesChanged.event(() => { foldsAsked++; });
  const realUpdate = commentTags.updateBlockDecorations;
  commentTags.updateBlockDecorations = editor => { redrawn.push(editor.document.uri.fsPath); return realUpdate(editor); };
  try { await require(require('path').resolve(__dirname, '../../../src/features/addon-syntax.js')).refreshAddonSyntax(); } finally { commentTags.updateBlockDecorations = realUpdate; foldListener.dispose(); }
  check("reading the addons' syntax redraws the bars of the open timelines and has VS Code ask for the folds again", redrawn.includes(review.fsPath) && foldsAsked === 1, { redrawn, foldsAsked });

  // ---- 2.7.0: the other end spelling closes an addon block too
  const lenient = at('timelines', 'lenient.dtl');
  const lenientLines = (await vscode.workspace.openTextDocument(lenient)).getText().split(/\r?\n/);
  const lenientBlocks = commentTags.scanTimeline(lenientLines).blocks.map(block => `${block.name}@${block.line}-${block.closeLine}`);
  check('## @endmachine closes @machine (declared end_machine), ## @endhide closes @hide', lenientBlocks.includes('machine@0-3') && lenientBlocks.includes('hide@4-6'), lenientBlocks);
  await open(lenient);
  await sleep(1500);
  const lenientProblems = vscode.languages.getDiagnostics(lenient).map(d => ({ code: d.code, line: d.range.start.line, message: d.message }));
  check('no problem in the leniently closed file (not unknown, not unclosed, @output inside)', lenientProblems.length === 0, lenientProblems);
  const lenientFolds = ((await vscode.commands.executeCommand('vscode.executeFoldingRangeProvider', lenient)) || []).map(fold => `${fold.start}-${fold.end}`);
  check('folding: @machine closed by ## @endmachine folds 0-2, @hide closed by ## @endhide 4-5 (the closing lines stay visible)', lenientFolds.includes('0-2') && lenientFolds.includes('4-5'), lenientFolds);
});
