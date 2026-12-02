// 2.6.0 (M6): comment tags, block tags and translation tags declared by an addon.
const vscode = require('vscode');
const fs = require('fs');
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
  check('translationTag: TL_TAGS_START used twice (1, 24)', same(linesOf('translationTag'), [1, 24]), all);
  check('translationTagSheet: the @hint(LOCKED) key is missing (1)', same(linesOf('translationTagSheet'), [1]) && all.some(d => d.code === 'translationTagSheet' && d.message.includes('h_TL_TAGS_START_LOCKED')), all);
  check('translationTagMissing: the untagged label (22)', same(linesOf('translationTagMissing'), [22]), all);

  const npc = at('timelines', 'npc_guard.dtl');
  await open(npc);
  await sleep(1500);
  check('exclude_files: an untagged label in an excluded file gets no hint', !vscode.languages.getDiagnostics(npc).some(d => d.code === 'translationTagMissing'), vscode.languages.getDiagnostics(npc).map(d => d.code));
  await open(uri);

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
  check('colours: @machine is a tag, the translation tag word an id, @hint(LOCKED) a tag',
    decoded.some(t => t.line === 6 && t.character === 3 && t.type === 'dtlTag') && decoded.some(t => t.line === 1 && t.character === 3 && t.type === 'dtlId') && decoded.some(t => t.line === 1 && t.type === 'dtlTag' && t.length === '@hint(LOCKED)'.length),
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
  check('folding: the machine (6-9), the region (0-14), the hidden label section (18-21)', hasFold(6, 9) && hasFold(0, 14) && hasFold(18, 21), folds.map(fold => `${fold.start}-${fold.end}`));

  const symbols = (await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', uri)) || [];
  const region = symbols.find(symbol => symbol.name.startsWith('@region forest'));
  check('outline: the region, with the machine inside it', !!region && region.children.some(child => child.name === '@machine Who appears'), symbols.map(symbol => symbol.name));

  const machineHover = textOf(await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(6, 5)));
  check('hover on @machine: its doc and the tags inside it', machineHover.includes('one mechanism') && machineHover.includes('@output Global.hearts'), machineHover);
  const tagHover = textOf(await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(1, 6)));
  check('hover on a translation tag: its keys and their texts in the sheet', tagHover.includes('TL_TAGS_START') && tagHover.includes('Le début') && tagHover.includes('h_TL_TAGS_START_LOCKED'), tagHover);

  const document = await vscode.workspace.openTextDocument(uri);
  const names = ((await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, new vscode.Position(30, 4), '@')) || { items: [] }).items.map(labelOf);
  check('## @ suggests the tags and the open machine\'s end tag with its name (and @output: the machine of line 28 is open)', names.includes('region') && names.includes('hide') && names.includes('end_machine Never closed') && names.includes('output'), names);
  void document;

  // Quick fix: tag the untagged label, and its keys go into the sheet.
  const diagnostic = vscode.languages.getDiagnostics(uri).find(d => d.code === 'translationTagMissing');
  const actions = (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', uri, diagnostic.range)) || [];
  const fix = actions.find(action => action.title.startsWith('Add the story_map translation tag'));
  check('quick fix offered: Add the story_map translation tag TL_TAGS_FINAL', !!fix && fix.title.includes('TL_TAGS_FINAL'), actions.map(action => action.title));
  if (fix) {
    await vscode.workspace.applyEdit(fix.edit);
    await vscode.commands.executeCommand(fix.command.command, ...fix.command.arguments);
    await sleep(500);
    const text = (await vscode.workspace.openTextDocument(uri)).lineAt(22).text;
    check('the tag line is added above the label, named from the label\'s name like the story map\'s tool', text === '## TL_TAGS_FINAL', text);
    const sheet = fs.readFileSync(at('translations', 'story_timelines.csv').fsPath, 'utf8');
    check('the keys are added to the sheet, the name filled from the display name', sheet.includes('TL_TAGS_FINAL,The Final,') && sheet.includes('d_TL_TAGS_FINAL,,') && sheet.includes('TL_TAGS_START,The Start,Le début'), sheet);
  }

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
  check('a label section folds even when its first line is indented (18-24, to the next label)', reviewFolds.some(fold => fold.start === 18 && fold.end === 24), reviewFolds.map(fold => `${fold.start}-${fold.end}`));
  const tail = reviewDiagnostics.filter(d => d.line >= 21 && d.code !== 'translationTagMissing'); // the new label has no translation tag: a correct hint
  check('with an addon region: #region / #endregion keep the built-in one, and an addon end tag may repeat its id (no problem on lines 21-26)', tail.length === 0, tail);
  check('capitalize splits digits like Godot (chapter3 -> Chapter 3)', commentTags.capitalize('chapter3_road') === 'Chapter 3 Road', commentTags.capitalize('chapter3_road'));
});
