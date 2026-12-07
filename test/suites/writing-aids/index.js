// 2.6.0: the word count, the comment markers, the bar styles.
const vscode = require('vscode');
const path = require('path');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'writing.dtl');
  await open(uri);
  await sleep(1500);
  const src = name => require(path.resolve(__dirname, '../../../src', name));
  const lines = (await vscode.workspace.openTextDocument(uri)).getText().split(/\r?\n/);

  // ---- word count
  const wordCount = src('features/word-count.js');
  const total = wordCount.countLines(lines, null);
  check('words: dialogue 6 + 5 (CJK) + 6 (a line continued with \\) + 2 ([img] path left out), narration 8, choice 4, question 4 = 35', total.words === 35, { words: total.words, byKind: total.byKind });
  check('lines shown: 5 text lines, 6 text boxes ([n] adds one), 1 choice, 1 question; commands and comments not counted',
    total.textLines === 5 && total.boxes === 6 && total.choices === 1 && total.byKind.prompt.lines === 1, { textLines: total.textLines, boxes: total.boxes, choices: total.choices, prompt: total.byKind.prompt });
  check('words by speaker: TestCharacter 19', total.bySpeaker.get('TestCharacter') === 19, [...total.bySpeaker]);
  const french = wordCount.countLines(lines, 'fr');
  // fr: "Bonjour ! Bienvenue dans la salle de test." = 7, "Demander la météo" = 3; the untranslated ones stay in the original.
  check('translation mode (fr): the translated lines\' words, the untranslated ones counted in the original', french.words === 7 + 8 + 3 + 5 + 6 + 2 + 4 && french.untranslated === 5 && french.byKind.choice.words === 3, { words: french.words, untranslated: french.untranslated, byKind: french.byKind });

  check('reading time in minutes, then hours and minutes', wordCount.readingTime(0) === 'nothing to read' && wordCount.readingTime(50) === 'under a minute' && wordCount.readingTime(5000) === 'about 25 min' && wordCount.readingTime(17000) === 'about 1 h 25 min' && wordCount.readingTime(24000) === 'about 2 h',
    [wordCount.readingTime(50), wordCount.readingTime(5000), wordCount.readingTime(17000), wordCount.readingTime(24000)]);
  await vscode.workspace.getConfiguration('dtlReader').update('narratorCharacters', ['TestCharacter'], vscode.ConfigurationTarget.Workspace);
  const narrated = wordCount.countLines(lines, null);
  check('a character in dtlReader.narratorCharacters counts as narration (still listed by speaker)',
    narrated.byKind.dialogue.lines === 0 && narrated.byKind.narration.words === total.byKind.narration.words + total.byKind.dialogue.words && narrated.bySpeaker.get('TestCharacter') === 19,
    { byKind: narrated.byKind, speaker: narrated.bySpeaker.get('TestCharacter') });
  await vscode.workspace.getConfiguration('dtlReader').update('narratorCharacters', undefined, vscode.ConfigurationTarget.Workspace);
  // ---- whole game
  const allDtl = wordCount.gameTimelinePaths();
  check('whole game: every .dtl of the project by default', allDtl.some(p => p.endsWith('/writing.dtl')) && allDtl.some(p => p.endsWith('/test_timeline.dtl')), allDtl);
  await vscode.workspace.getConfiguration('dtlReader').update('wordCountTimelines', ['res://timelines/writing.dtl'], vscode.ConfigurationTarget.Workspace);
  const onlyOne = await wordCount.readGameTimelines();
  const gameTotal = wordCount.countFiles(onlyOne, null);
  check('whole game: only the chosen timelines, the same counts as one timeline when one is chosen', onlyOne.size === 1 && gameTotal.words === total.words && gameTotal.textLines === total.textLines, { size: onlyOne.size, words: gameTotal.words });
  await vscode.workspace.getConfiguration('dtlReader').update('wordCountTimelines', undefined, vscode.ConfigurationTarget.Workspace);
  const everything = wordCount.countFiles(await wordCount.readGameTimelines(), null);
  check('whole game: all timelines add up to more than one', everything.words > total.words, everything.words);
  const picked = await wordCount.readTimelines(['res://timelines/writing.dtl', 'res://timelines/test_timeline.dtl']);
  const pickedTotal = wordCount.countFiles(picked, null);
  const settingAfter = vscode.workspace.getConfiguration('dtlReader').inspect('wordCountTimelines');
  check('selected .dtl: the two picked timelines counted, more than one alone; the whole game\'s setting untouched',
    picked.size === 2 && pickedTotal.words > total.words && pickedTotal.words <= everything.words && settingAfter.workspaceValue === undefined,
    { size: picked.size, words: pickedTotal.words, setting: settingAfter.workspaceValue });
  const commands = await vscode.commands.getCommands(true);
  check('the menu commands exist (click on the count, narrators picker)', commands.includes('dtlReader.wordCountDetails') && commands.includes('dtlReader.pickNarrators') && commands.includes('dtlReader.pickWordCountTimelines'));

  // ---- comment markers
  const markers = src('features/comment-markers.js');
  const found = markers.findMarkers(lines, markers.markerGroups());
  const words = group => (found.get(group) || []).map(range => lines[range.line].slice(range.start, range.end));
  check('markers: TODO and FIXME (warning), NOTE (notice); not TODOS or todo', JSON.stringify(words('warning')) === '["TODO","FIXME"]' && JSON.stringify(words('notice')) === '["NOTE"]' && words('critical').length === 0, { warning: words('warning'), notice: words('notice') });

  // ---- 2.8.1: the menu's pick lists stay open (the closing menu once closed them too: choices lost, seen on Linux)
  const hooks = src('features/word-count.js').testHooks;
  const throughMenu = async (labelStart, list) => {
    hooks.menu = null;
    hooks.lastPick = null;
    vscode.commands.executeCommand('dtlReader.wordCountDetails');
    await waitFor(() => hooks.menu && hooks.menu.items.some(item => item.label.startsWith(labelStart)), 10000);
    const menu = hooks.menu;
    menu.activeItems = [menu.items.find(item => item.label.startsWith(labelStart))];
    await sleep(300);
    await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem'); // Enter on the menu row
    await sleep(1500); // the pick list is open now, unless the closing menu closed it
    await vscode.commands.executeCommand('workbench.action.acceptSelectedQuickOpenItem'); // Enter on the pick list
    await waitFor(() => hooks.lastPick && hooks.lastPick.list === list, 5000);
    const outcome = hooks.lastPick ? hooks.lastPick.result : 'no pick list';
    await vscode.commands.executeCommand('workbench.action.closeQuickOpen'); // the menu shown again after "Selected .dtl"
    await sleep(300);
    return outcome;
  };
  for (const [labelStart, list] of [['$(person) Characters counted', 'narrators'], ['$(checklist) Timelines counted', 'timelines'], ['$(circle-outline) Selected .dtl', 'selected']]) {
    for (let round = 1; round <= 3; round++) {
      const outcome = await throughMenu(labelStart, list);
      check(`word count menu > ${list} (try ${round}): the pick list stays open and its choice is taken`, outcome === 'picked', outcome);
    }
  }
  // The round trip: what is saved is ticked again, and accepting it as it is keeps it (in the settings file too).
  const characterNames = [...(src('state.js').cachedCharacterNames || [])];
  check('the test room has characters to pick as narrators', characterNames.length > 0, characterNames);
  const config = () => vscode.workspace.getConfiguration('dtlReader');
  await config().update('narratorCharacters', [characterNames[0]], vscode.ConfigurationTarget.Workspace);
  await config().update('wordCountTimelines', ['res://timelines/writing.dtl'], vscode.ConfigurationTarget.Workspace);
  await sleep(500);
  const narratorsOutcome = await throughMenu('$(person) Characters counted', 'narrators');
  const timelinesOutcome = await throughMenu('$(checklist) Timelines counted', 'timelines');
  await sleep(500);
  const settingsFile = vscode.Uri.joinPath(vscode.workspace.workspaceFolders[0].uri, '.vscode', 'settings.json');
  let onDisk = '';
  try { onDisk = Buffer.from(await vscode.workspace.fs.readFile(settingsFile)).toString('utf8'); } catch (error) { onDisk = `unreadable: ${error.message}`; }
  check('round trip: the saved narrator is ticked again and kept when accepted', narratorsOutcome === 'picked' && JSON.stringify(config().get('narratorCharacters')) === JSON.stringify([characterNames[0]]), { narratorsOutcome, now: config().get('narratorCharacters') });
  check('round trip: the saved whole-game timeline is ticked again and kept when accepted', timelinesOutcome === 'picked' && JSON.stringify(config().get('wordCountTimelines')) === JSON.stringify(['res://timelines/writing.dtl']), { timelinesOutcome, now: config().get('wordCountTimelines') });
  check('round trip: both are in the workspace settings file', onDisk.includes('"dtlReader.narratorCharacters"') && onDisk.includes(characterNames[0]) && onDisk.includes('res://timelines/writing.dtl'), onDisk.slice(0, 400));
  await config().update('narratorCharacters', undefined, vscode.ConfigurationTarget.Workspace);
  await config().update('wordCountTimelines', undefined, vscode.ConfigurationTarget.Workspace);
  // An edited, unsaved settings file: the menu warns before any choice is lost, and a save says it failed.
  const wordCountModule = src('features/word-count.js');
  const settingsDocument = await vscode.workspace.openTextDocument(settingsFile);
  const settingsEditor = await vscode.window.showTextDocument(settingsDocument, vscode.ViewColumn.Two);
  await settingsEditor.edit(builder => builder.insert(new vscode.Position(0, 0), ' '));
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), vscode.ViewColumn.One); // the menu opens over a timeline
  await sleep(300);
  hooks.menu = null;
  vscode.commands.executeCommand('dtlReader.wordCountDetails');
  await waitFor(() => hooks.menu && hooks.menu.items.length > 0, 10000);
  const warningRow = hooks.menu && hooks.menu.items.find(item => item.label.includes('unsaved changes'));
  check('settings.json edited, not saved: the menu shows a warning row above the settings', !!warningRow && !!wordCountModule.unsavedSettingsDocument(), hooks.menu && hooks.menu.items.map(item => item.label));
  await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
  const refused = await wordCountModule.saveSetting('narratorCharacters', [characterNames[0]]);
  check('...and a choice made then is refused with an error message, not lost silently', refused === false, refused);
  await settingsEditor.edit(builder => builder.delete(new vscode.Range(0, 0, 0, 1)));
  if (settingsDocument.isDirty) { await settingsDocument.save(); }
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), vscode.ViewColumn.One);
  await sleep(300);
  hooks.menu = null;
  vscode.commands.executeCommand('dtlReader.wordCountDetails');
  await waitFor(() => hooks.menu && hooks.menu.items.length > 0, 10000);
  check('saved again: no warning row', hooks.menu && !hooks.menu.items.some(item => item.label.includes('unsaved changes')), hooks.menu && hooks.menu.items.map(item => item.label));
  await vscode.commands.executeCommand('workbench.action.closeQuickOpen');
  await open(uri);
  if (process.platform !== 'win32') {
    // A settings file VS Code can't write (read-only, in a read-only folder): the choice isn't lost silently.
    const fs = require('fs');
    const settingsDir = path.dirname(settingsFile.fsPath);
    fs.chmodSync(settingsFile.fsPath, 0o444);
    fs.chmodSync(settingsDir, 0o555);
    let saved = null;
    try { saved = await src('features/word-count.js').saveSetting('narratorCharacters', [characterNames[0]]); } finally {
      fs.chmodSync(settingsDir, 0o755);
      fs.chmodSync(settingsFile.fsPath, 0o644);
    }
    check('a settings file VS Code cannot write: saving says it failed (an error message), not silently lost', saved === false, { saved, now: config().get('narratorCharacters') });
    // VS Code then keeps the settings file as "unsaved changes", and refuses every later write (2.8.0 lost them all silently).
    const again = await src('features/word-count.js').saveSetting('narratorCharacters', []);
    check('...and the next choice too says it failed (VS Code: the settings file has unsaved changes), not silently lost', again === false, again);
    const dirty = vscode.workspace.textDocuments.find(document => document.uri.fsPath === settingsFile.fsPath);
    if (dirty && dirty.isDirty) { await dirty.save(); } // writable again: saved, then cleaned below
    await config().update('narratorCharacters', undefined, vscode.ConfigurationTarget.Workspace);
  }

  // ---- bar styles
  const tags = src('features/comment-tags.js');
  const bars = tags.blockBarsByLine(tags.scanTimeline(lines).blocks, lines.length);
  check('bar styles: by depth (the machine solid), a tag\'s own style wins (the region inside it: trail)',
    bars[2][0].style === 'solid' && bars[8].find(bar => bar.lane === 1).style === 'trail', bars.slice(1, 11).map(line => line.map(bar => `${bar.lane}:${bar.style}`)));
  const regionBar = bars[8].find(bar => bar.lane === 1);
  check('each bar knows its block (for blockArgumentsInBarColor): the region\'s bar on line 9 belongs to line 9, the machine\'s to line 2',
    regionBar.blockLine === 8 && bars[8].find(bar => bar.lane === 0).blockLine === 1, bars[8]);
  const wrappedSvg = uri => decodeURIComponent(uri.toString(true).replace(/^data:image\/svg\+xml;utf8,/, ''));
  const runningOn = tags.wrappedBarsIcon([{ color: '#B48EFF', at: 'middle', lane: 0, style: 'solid' }, { color: '#3A86FF', at: 'end', lane: 1, style: 'solid' }]);
  check('wrapped rows: the bars running on go on at half opacity; a block ending on the line does not; a line with only ends has none',
    !!runningOn && /opacity="0\.5"/.test(wrappedSvg(runningOn)) && wrappedSvg(runningOn).includes('#B48EFF') && !wrappedSvg(runningOn).includes('#3A86FF')
    && tags.wrappedBarsIcon([{ color: '#B48EFF', at: 'end', lane: 0, style: 'solid' }, { color: '#3A86FF', at: 'single', lane: 1, style: 'dashed' }]) === null,
    runningOn && wrappedSvg(runningOn));
  check('byDepth order: solid, dashed, dotted, double, trail', ['solid', 'dashed', 'dotted', 'double', 'trail'].every((style, lane) => tags.barStyle('', lane) === style));
  await vscode.workspace.getConfiguration('dtlReader').update('blockBarStyle', 'colorsFirst', vscode.ConfigurationTarget.Workspace);
  const red = '#ff0000';
  const blue = '#0000ff';
  check('colorsFirst: solid while the colours differ; the same colour as an outer block takes the next style',
    tags.barStyle('', 1, blue, [{ color: red, style: 'solid' }]) === 'solid'
    && tags.barStyle('', 1, red, [{ color: red, style: 'solid' }]) === 'dashed'
    && tags.barStyle('', 2, red, [{ color: red, style: 'solid' }, { color: red, style: 'dashed' }]) === 'dotted',
    [tags.barStyle('', 1, blue, [{ color: red, style: 'solid' }]), tags.barStyle('', 1, red, [{ color: red, style: 'solid' }])]);
  await vscode.workspace.getConfiguration('dtlReader').update('blockBarStyle', undefined, vscode.ConfigurationTarget.Workspace);
});
