// "DTL Reader: Update translations" (2.7.0): what Dialogic's Update button
// does, from VS Code - the timeline ids, the CSV rows, project.godot.

const vscode = require('vscode');
const fs = require('fs');
const path = require('path');
const { check, suite, sleep, waitFor } = require('../../harness');

const core = require(path.resolve(__dirname, '../../../src/translation/update-core.js'));
const { parseCsv } = require(path.resolve(__dirname, '../../../src/translation/translations.js'));

exports.run = suite(async () => {
  const extension = vscode.extensions.all.find(candidate => candidate.id === 'lorentyfle.dtl-reader');
  await extension.activate();
  const root = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const file = (...parts) => path.join(root, ...parts);
  const read = (...parts) => fs.readFileSync(file(...parts), 'utf8');
  await waitFor(() => require(path.resolve(__dirname, '../../../src/state.js')).projectRootUri, 20000);

  // ---- the parts of each event, as Dialogic reads them
  const BS = '\\';
  check('text: the speaker and portrait removed, \\: undone', core.textEventText('Laripo (happy): One' + BS + ': two') === 'One: two');
  check('text: a quoted name', core.textEventText('"Old Man": Hi') === 'Hi');
  check('text: a \\ line end becomes a line break', core.textEventText('Hi' + BS + '\nthere') === 'Hi\nthere');
  check('text: <Empty Text Event> is empty', core.textEventText('<Empty Text Event>') === '');
  check('text: a leading \\ removed (an escaped event word)', core.textEventText(BS + 'set off now') === 'set off now');
  const choice = core.choiceTexts('- Go | [if {a} > 1] [else="disable" alt_text="Not \\"yet\\""]');
  check('choice: its text and alt_text (\\" undone)', choice.text === 'Go' && choice.disabled_text === 'Not "yet"', choice);
  check('choice: an escaped \\| stays in the text (Dialogic keeps it)', core.choiceTexts('- A ' + BS + '| B').text === 'A ' + BS + '| B');
  check('choice: [if] without a | ends the text', core.choiceTexts('- Go [if {a}]').text === 'Go');
  check('label: the display name, or empty', core.labelDisplayName('label a (The A)') === 'The A' && core.labelDisplayName('label a') === '');
  const input = core.textInputTexts('[text_input var="x" default="Bob"]');
  check('text input: Dialogic\'s default prompt when text= is left out', input.text === 'Please enter some text:' && input.default === 'Bob' && input.placeholder === '', input);

  // ---- CSV writing, as Godot's store_csv_line()
  check('a field is quoted for a comma, a quote or a line break only', core.godotCsvLine(['a,b', 'say "x"', 'two\nlines', ' spaced ']) === '"a,b","say ""x""","two\nlines", spaced \n');
  const padded = core.planCsv('keys,en,fr,pt\nText/1/text,old,un\n', [['Text/1/text', 'new'], ['Text/2/text', 'two']], 'en', parseCsv);
  check('rows padded to the old header, translations kept, the original rewritten', padded.text === 'keys,en,fr,pt\nText/1/text,new,un,\nText/2/text,two,,\n', padded.text);
  check('nothing to translate: no file', core.planCsv(null, [], 'en', parseCsv).write === false);
  const noShortcode = { isShortcode: () => false, idClosesShortcodes: true, addSeparator: false };
  const crlf = core.collectTimeline('a\r\nb\r\n', 16, noShortcode);
  check('a timeline with CRLF keeps CRLF', core.applyEdits('a\r\nb\r\n', crlf.edits) === 'a #id:11\r\nb #id:12\r\n', core.applyEdits('a\r\nb\r\n', crlf.edits));
  check('mixed line endings stay mixed', core.applyEdits('a\nb\r\nc', core.collectTimeline('a\nb\r\nc', 16, noShortcode).edits) === 'a #id:11\nb #id:12\r\nc #id:13');
  const crlfGoesOn = core.collectTimeline('A: Hello ' + BS + '\r\nworld\r\n', 16, noShortcode);
  check('CRLF: `Hello \\` + CR does not go on (Dialogic keeps the CR): two events', crlfGoesOn.rows.length === 2 && crlfGoesOn.rows[0][1] === 'Hello ' + BS, crlfGoesOn.rows);
  const bomTimeline = '﻿label start (Begin)\nHi';
  const bomPlan = core.collectTimeline(bomTimeline, 16, noShortcode);
  check('a timeline with a BOM: its first line is still a label, the BOM kept', bomPlan.rows[0][0] === 'Label/11/display_name' && core.applyEdits(bomTimeline, bomPlan.edits) === '﻿label start (Begin) #id:11\nHi #id:12', bomPlan.rows);
  const bomCsv = core.planCsv('﻿keys,en,de,fr\r\nText/1/text,"Hallo\r\nx",Hallo,Salut\r\n', [['Text/1/text', 'Hello']], 'en', parseCsv);
  check('a CSV with a BOM (Excel) keeps its locale header; CRs dropped like Godot', bomCsv.text === 'keys,en,de,fr\nText/1/text,Hello,Hallo,Salut\n' && bomCsv.dropped.length === 0, bomCsv.text);
  const shared = core.planUpdate(core.readTranslationSettings('[dialogic]\ntranslation/file_mode=1\ntranslation/save_mode=0\n'), [{ resPath: 'res://a/intro.dtl', text: 'Hi #id:1' }, { resPath: 'res://b/intro.dtl', text: 'Yo #id:2' }], new Map(), { ...noShortcode, parseCsv });
  check('two timelines of the same name in one CSV: both kept, flagged', shared.csvs.length === 1 && shared.csvs[0].sharedBy.length === 2 && shared.csvs[0].text.includes('Text/1/text') && shared.csvs[0].text.includes('Text/2/text'), shared.csvs);
  check('Godot\'s listing order: by upper case', core.godotListingOrder(['b.dtl', 'A.dtl', 'a_x', 'C']).join() === 'A.dtl,a_x,b.dtl,C');
  const separated = core.collectTimeline('Hi', 16, { isShortcode: () => false, idClosesShortcodes: true, addSeparator: true });
  check('per project with separators: an empty row after each timeline', separated.rows.length === 2 && separated.rows[1].join() === ',');
  const settings = core.readTranslationSettings('[dialogic]\ntranslation/intern/file_mode=0\n');
  check('settings left out: Dialogic\'s defaults; a changed setting is noticed', settings.fileMode === 0 && settings.saveMode === 1 && settings.folder === 'res://' && settings.idCounter === 16 && settings.changed.length === 0, settings);
  check('a changed setting is noticed', core.readTranslationSettings('[dialogic]\ntranslation/file_mode=1\ntranslation/intern/file_mode=0\n').changed.includes('file mode'));

  // ---- the command, on the room
  const plan = await vscode.commands.executeCommand('dtlReader.updateTranslations', { confirm: true });
  check('the command ran', !!plan);
  if (!plan) { return; }
  check('the first timeline is the one Dialogic reads first, the .gdignore folder is left out', plan.timelines[0].resPath === 'res://aaa_tu/tu_new.dtl' && !plan.timelines.some(timeline => timeline.resPath.includes('ignored')), plan.timelines.map(timeline => timeline.resPath));
  const timeline = read('aaa_tu', 'tu_new.dtl').split('\n');
  const expected = [
    'label tu_start (The Start) #id:29',
    'Laripo: Hello there #id:2a',
    'Laripo (happy): Kept line #id:aa',
    '- Yes | [else="disable" alt_text="Not yet"] #id:2b',
    '\tLaripo: Fine. #id:2c',
    '[text_input var="name" placeholder="Your name"]',
    'A long \\',
    'narration #id:2d',
    '',
    'Broken \\',
    '',
    '# a comment',
    'Copied line #id:aa',
    'Empty id #id:2e',
    '',
  ];
  const wrong = expected.map((line, index) => (timeline[index] === line ? null : index)).filter(index => index !== null);
  check('the timeline: an id after each translatable line, nothing else changed', wrong.length === 0 && timeline.length === expected.length, wrong.map(index => [index, timeline[index]]));
  const tuPlan = plan.timelines[0];
  check('skipped and said: the line going on to an empty line, and the text_input (this Dialogic is not patched for its #id)', tuPlan.skipped.length === 2 && tuPlan.skipped[0].line === 5 && /is_string_full_event/.test(tuPlan.skipped[0].reason) && tuPlan.skipped[1].line === 9, tuPlan.skipped);
  const patched = core.collectTimeline('[text_input var="x"]\nNext line', 16, { isShortcode: stripped => stripped.startsWith('[text_input'), idClosesShortcodes: true, addSeparator: false });
  check('with the patched Dialogic, a text_input gets its id too', patched.edits.get(0) === '[text_input var="x"] #id:11' && patched.rows.length === 4, [...patched.edits]);
  const csv = read('translations', 'dialogic_tu_new_translation.csv');
  const expectedCsv = [
    'keys,en,fr',
    'Label/29/display_name,The Start,',
    'Text/2a/text,Hello there,',
    'Text/aa/text,Kept line,Ligne gardée',
    'Choice/2b/text,Yes,',
    'Choice/2b/disabled_text,Not yet,',
    'Text/2c/text,Fine.,',
    'Text/2d/text,"A long \nnarration",',
    'Text/aa/text,Copied line,Ligne gardée',
    'Text/2e/text,Empty id,',
    '',
  ].join('\n');
  check('the CSV: Dialogic\'s rows, the French kept, the deleted line dropped', csv === expectedCsv, csv);
  const csvPlan = plan.csvs.find(item => item.resPath === 'res://translations/dialogic_tu_new_translation.csv');
  check('the plan lists the dropped row with its translation, and the copied id', csvPlan && csvPlan.dropped.length === 1 && csvPlan.dropped[0].key === 'Text/zz/text' && csvPlan.dropped[0].translated.join() === 'fr' && csvPlan.duplicates.join() === 'Text/aa/text', csvPlan);
  const preview = require(path.resolve(__dirname, '../../../src/translation/update.js')).previewText(plan, { dialogicLike: false, projectChanges: [] });
  check('the preview names the dropped row, its translations and the skipped lines', preview.includes('dropped `Text/zz/text` - had translations: fr') && preview.includes('line 10: NOT given an id') && preview.includes('line 6: NOT given an id'), preview.slice(0, 400));
  check('a custom event line ([screen_shake ...], from the project\'s addon) gets no id: the project is read first', !/\[screen_shake[^\n]*#id:/.test(read('timelines', 'test_timeline.dtl')) && read('timelines', 'test_timeline.dtl').includes('[screen_shake'));
  check('the other timelines got their own CSV',fs.existsSync(file('translations', 'dialogic_chapter2_translation.csv')));
  const projectText = read('project.godot');
  check('project.godot: the id counter raised to the last id given', new RegExp(`^translation/id_counter=${plan.counterAfter}$`, 'm').test(projectText) && plan.counterAfter >= 46, plan.counterAfter);
  check('project.godot: the intern settings noted, like Dialogic', /^translation\/intern\/file_mode=1$/m.test(projectText) && /^translation\/intern\/save_mode=0$/m.test(projectText) && /^translation\/intern\/translation_folder="res:\/\/translations"$/m.test(projectText));
  check('without dialogicLike, the locales setting is left alone', !/translation\/locales=/.test(projectText));

  // ---- again: nothing to do
  const csvsBefore = new Map(plan.csvs.filter(item => item.write).map(item => [item.resPath, read(...item.resPath.replace('res://', '').split('/'))]));
  const again = await vscode.commands.executeCommand('dtlReader.updateTranslations', { confirm: true });
  check('a second update changes nothing', !!again && again.timelines.every(item => item.edits.size === 0) && again.csvs.every(item => !item.write), again && again.csvs.filter(item => item.write).map(item => {
    const before = (csvsBefore.get(item.resPath) || '').split('\n');
    const after = item.text.split('\n');
    const at = after.findIndex((line, index) => line !== before[index]);
    return [item.resPath, at, before[at], after[at]];
  }));

  // ---- an unsaved timeline: refused
  const uri = vscode.Uri.file(file('aaa_tu', 'tu_new.dtl'));
  const document = await vscode.workspace.openTextDocument(uri);
  const edit = new vscode.WorkspaceEdit();
  edit.insert(uri, new vscode.Position(14, 0), 'Unsaved line');
  await vscode.workspace.applyEdit(edit);
  const refusedDirty = await vscode.commands.executeCommand('dtlReader.updateTranslations', { confirm: true });
  check('a timeline with unsaved changes: refused, nothing written', refusedDirty === undefined && !read('aaa_tu', 'tu_new.dtl').includes('Unsaved line'));
  await vscode.window.showTextDocument(document);
  await vscode.commands.executeCommand('workbench.action.files.revert');
  await sleep(300);
  check('(reverted)', !document.isDirty);

  // ---- the settings changed since the last update: left to Dialogic
  fs.writeFileSync(file('project.godot'), projectText.replace('translation/intern/file_mode=1', 'translation/intern/file_mode=0'));
  fs.appendFileSync(file('aaa_tu', 'tu_new.dtl'), 'One more line\n');
  const refusedChanged = await vscode.commands.executeCommand('dtlReader.updateTranslations', { confirm: true });
  check('settings changed: refused (Dialogic erases and rebuilds), nothing written', refusedChanged === undefined && !/One more line #id/.test(read('aaa_tu', 'tu_new.dtl')));

  // ---- dialogicLike: the locales setting emptied too
  fs.writeFileSync(file('project.godot'), projectText);
  await vscode.workspace.getConfiguration('dtlReader').update('translation.dialogicLike', true, vscode.ConfigurationTarget.Workspace);
  const like = await vscode.commands.executeCommand('dtlReader.updateTranslations', { confirm: true });
  const likeProject = read('project.godot');
  check('dialogicLike: translation/locales emptied, the new line got the next id', !!like && /^translation\/locales=\[\]$/m.test(likeProject) && read('aaa_tu', 'tu_new.dtl').includes(`One more line #id:${(plan.counterAfter + 1).toString(16)}`), like && like.counterAfter);
  await vscode.workspace.getConfiguration('dtlReader').update('translation.dialogicLike', undefined, vscode.ConfigurationTarget.Workspace);
});
