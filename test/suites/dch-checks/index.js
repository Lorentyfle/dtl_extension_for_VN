// 2.8.0 M3: the checks of a character (.dch).
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

exports.run = suite(async () => {
  const { at } = await start();
  const byLine = (uri, code) => vscode.languages.getDiagnostics(uri).filter(d => d.code === code).map(d => d.range.start.line).sort((a, b) => a - b);
  const all = uri => vscode.languages.getDiagnostics(uri).map(d => `${d.range.start.line} ${d.code}: ${d.message}`);
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // ---- what Godot can't read
  const brokenWord = at('characters', 'BrokenWord.dch');
  await open(brokenWord);
  await waitFor(() => byLine(brokenWord, 'dchSyntax').length > 0);
  const word = vscode.languages.getDiagnostics(brokenWord).find(d => d.code === 'dchSyntax');
  check('dchSyntax: an unknown word ("flase"), underlined whole', !!word && word.range.start.line === 2 && word.range.end.character - word.range.start.character === 5 && /flase/.test(word.message), all(brokenWord));
  const brokenType = at('characters', 'BrokenType.dch');
  await open(brokenType);
  await waitFor(() => byLine(brokenType, 'dchSyntax').length > 0);
  check('dchSyntax: an unknown type ("Vecor2")', same(byLine(brokenType, 'dchSyntax'), [1]) && /Vecor2/.test(vscode.languages.getDiagnostics(brokenType)[0].message), all(brokenType));
  const unclosed = at('characters', 'Unclosed.dch');
  await open(unclosed);
  await waitFor(() => byLine(unclosed, 'dchSyntax').length > 0);
  check('dchSyntax: a dictionary never closed ("portraits"), at its opening brace, and nothing else checked', same(byLine(unclosed, 'dchSyntax'), [2]) && /not closed/.test(vscode.languages.getDiagnostics(unclosed)[0].message) && vscode.languages.getDiagnostics(unclosed).filter(d => d.code !== 'dchSyntax' && /^dch/.test(String(d.code))).length === 0, all(unclosed));

  // ---- the rest
  const checks = at('characters', 'Checks.dch');
  await open(checks);
  // The scenes' @export variables are read in the background, then the character is checked again.
  await waitFor(() => byLine(checks, 'dchExportOverride').length >= 4, 15000);
  await sleep(500);
  check('dchMissingFile: the image of "Missing" (11) and the raw image text of "Raw" (12); the existing joy.png (10) is fine', same(byLine(checks, 'dchMissingFile'), [11, 12]), all(checks));
  check('dchSoundMood: sound_mood_default "calm" (2) and "Missing"\'s sound_mood "angry" (11); "happy" is declared', same(byLine(checks, 'dchSoundMood'), [2, 11]), all(checks));
  check('dchStyle: "NoSuchStyle" (6) is not one of the project\'s styles', same(byLine(checks, 'dchStyle'), [6]), all(checks));
  const overrides = vscode.languages.getDiagnostics(checks).filter(d => d.code === 'dchExportOverride');
  const onLine = (line, pattern) => overrides.some(d => d.range.start.line === line && pattern.test(d.message));
  check('dchExportOverride: "imag" is not an @export of Dialogic\'s default portrait scene (13), 5 is not text (14)', onLine(13, /"imag" is not an @export variable/) && onLine(14, /keeps an export override as text/), overrides.map(d => `${d.range.start.line}: ${d.message}`));
  check('dchExportOverride: "yes" can\'t be read for the bool "blink", "fast" is not a float for "speed" (15); the Color and the int are fine',
    onLine(15, /"yes".*blink/) && onLine(15, /"speed" is a float/) && overrides.filter(d => d.range.start.line === 15).length === 2, overrides.map(d => `${d.range.start.line}: ${d.message}`));

  const quiet = vscode.languages.getDiagnostics(checks).filter(d => d.range.start.line >= 16 && d.range.start.line <= 17);
  check('no problem for an inherited @export, an _name one, a multi-line annotation, a folder, values Godot converts, Object(...) and nil (16, 17)', quiet.length === 0, quiet.map(d => `${d.range.start.line} ${d.code}: ${d.message}`));

  // A fix is seen at once (the scene's exports are cached).
  const document = await vscode.workspace.openTextDocument(checks);
  const line13 = document.lineAt(13);
  const edit = new vscode.WorkspaceEdit();
  edit.replace(checks, line13.range, line13.text.replace('"imag"', '"image"'));
  await vscode.workspace.applyEdit(edit);
  await waitFor(() => !byLine(checks, 'dchExportOverride').includes(13));
  check('once "imag" is fixed to "image", its problem is gone', !byLine(checks, 'dchExportOverride').includes(13), all(checks));
  await vscode.commands.executeCommand('workbench.action.files.revert');
});
