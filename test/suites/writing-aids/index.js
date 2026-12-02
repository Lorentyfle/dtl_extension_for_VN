// 2.6.0: the word count, the comment markers, the bar styles.
const vscode = require('vscode');
const path = require('path');
const { check, start, open, sleep, suite } = require('../../harness');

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
  check('words: dialogue 6 + 5 (CJK), narration 8 ({variable} = 1), choice 4 = 23', total.words === 23, { words: total.words, byKind: total.byKind });
  check('lines shown: 3 text lines, 4 text boxes ([n] adds one), 1 choice; commands and comments not counted',
    total.textLines === 3 && total.boxes === 4 && total.choices === 1, { textLines: total.textLines, boxes: total.boxes, choices: total.choices });
  check('words by speaker: TestCharacter 11', total.bySpeaker.get('TestCharacter') === 11, [...total.bySpeaker]);
  const french = wordCount.countLines(lines, 'fr');
  // fr: "Bonjour ! Bienvenue dans la salle de test." = 7, "Demander la météo" = 3; the untranslated ones stay in the original.
  check('translation mode (fr): the translated lines\' words, the untranslated ones counted in the original', french.words === 7 + 8 + 3 + 5 && french.untranslated === 2 && french.byKind.choice.words === 3, { words: french.words, untranslated: french.untranslated, byKind: french.byKind });

  // ---- comment markers
  const markers = src('features/comment-markers.js');
  const found = markers.findMarkers(lines, markers.markerGroups());
  const words = group => (found.get(group) || []).map(range => lines[range.line].slice(range.start, range.end));
  check('markers: TODO and FIXME (warning), NOTE (notice); not TODOS or todo', JSON.stringify(words('warning')) === '["TODO","FIXME"]' && JSON.stringify(words('notice')) === '["NOTE"]' && words('critical').length === 0, { warning: words('warning'), notice: words('notice') });

  // ---- bar styles
  const tags = src('features/comment-tags.js');
  const bars = tags.blockBarsByLine(tags.scanTimeline(lines).blocks, lines.length);
  check('bar styles: by depth (the machine solid), a tag\'s own style wins (the region inside it: trail)',
    bars[2][0].style === 'solid' && bars[8].find(bar => bar.lane === 1).style === 'trail', bars.slice(1, 11).map(line => line.map(bar => `${bar.lane}:${bar.style}`)));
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
