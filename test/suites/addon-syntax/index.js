// 2.4.0: addon syntax descriptions (line events, roles).
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const labelOf = item => (typeof item.label === 'string' ? item.label : item.label.label);
const completionAt = async (uri, line, character) => {
  const list = await vscode.commands.executeCommand('vscode.executeCompletionItemProvider', uri, new vscode.Position(line, character));
  return list.items.map(labelOf);
};

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'line_events.dtl');
  const document = await open(uri);
  // The custom events (and the descriptions) are read last.
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'lineEventSyntax'), 20000);
  await sleep(500);
  const diagnostics = vscode.languages.getDiagnostics(uri).map(d => ({ code: d.code, line: d.range.start.line, from: d.range.start.character, to: d.range.end.character }));

  // ---- checks
  check('unknownId on cognitoo (line 1)', diagnostics.some(d => d.code === 'unknownId' && d.line === 1 && d.from === 15 && d.to === 23), diagnostics);
  check('lineEventSyntax on line 2 (no id)', diagnostics.some(d => d.code === 'lineEventSyntax' && d.line === 2), diagnostics);
  check('lines 0, 3, 4: no problem at all (not text, "-" allowed)', !diagnostics.some(d => [0, 3, 4].includes(d.line)), diagnostics);
  check('line events are not text: no speaker / translation / textReadAsEvent', !diagnostics.some(d => ['unknownSpeaker', 'missingTranslation', 'textReadAsEvent'].includes(d.code) && d.line <= 4), diagnostics);

  check('a "[" in a line event without options: no hang, no problem (line 10)', !diagnostics.some(d => d.line === 10), diagnostics);
  check('character part: TestCharacter ok, Nobody unknown', !diagnostics.some(d => d.line === 11) && diagnostics.some(d => d.code === 'unknownCharacter' && d.line === 12), diagnostics);
  check('a description cannot take over audio (line 13)', !diagnostics.some(d => d.line === 13), diagnostics);
  check('"musical chairs" is text, not the mus event (line 14)', !diagnostics.some(d => d.line === 14), diagnostics);

  // ---- quick fix on the unknown id
  const unknown = vscode.languages.getDiagnostics(uri).find(d => d.code === 'unknownId' && d.range.start.line === 1);
  const actions = unknown ? (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', uri, unknown.range)) || [] : [];
  check('quick fix: Change to "cognito"', actions.some(a => a.title === 'Change to "cognito"'), actions.map(a => a.title));

  // ---- completion
  const channels = await completionAt(uri, 6, 9);
  check('completion after id_audio: the audio channels', channels.includes('music') && channels.includes('sound'), channels);
  const ids = await completionAt(uri, 7, 15);
  check('completion of the id: ids file + extra "-"', ids.includes('cognito') && ids.includes('lost_in_jazz') && ids.includes('-'), ids);
  const options = await completionAt(uri, 8, 24);
  check('completion in [options]: fade and volume, not the parts', options.includes('fade') && options.includes('volume') && !options.includes('id'), options);
  const keyword = await completionAt(uri, 9, 5);
  check('completion of the keyword at line start', keyword.includes('id_audio'), keyword);

  // ---- hover
  const keywordHover = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(0, 3));
  const keywordText = (keywordHover || []).map(h => h.contents.map(c => c.value || c).join(' ')).join(' ');
  check('hover on the keyword: its syntax and description', keywordText.includes('id_audio {channel} {id} [options]') && keywordText.includes('Plays an OST'), keywordText);
  const idHover = await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(0, 17));
  const idText = (idHover || []).map(h => h.contents.map(c => c.value || c).join(' ')).join(' ');
  check('hover on the id: the JSON doc and the id title', idText.includes('from the dtl_syntax.json') && idText.includes('Cognito'), idText);

  // ---- colours (semantic tokens)
  const legend = await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokensLegend', uri);
  const tokens = await vscode.commands.executeCommand('vscode.provideDocumentSemanticTokens', uri);
  const decoded = [];
  if (legend && tokens) {
    let line = 0;
    let character = 0;
    for (let i = 0; i < tokens.data.length; i += 5) {
      line += tokens.data[i];
      character = tokens.data[i] === 0 ? character + tokens.data[i + 1] : tokens.data[i + 1];
      decoded.push({ line, character, length: tokens.data[i + 2], type: legend.tokenTypes[tokens.data[i + 3]] });
    }
  }
  const tokenAt = (line, character) => (decoded.find(t => t.line === line && t.character === character) || {}).type;
  check('token: id_audio is a command', tokenAt(0, 0) === 'dtlCommand', decoded.filter(t => t.line === 0));
  check('token: music is a kind', tokenAt(0, 9) === 'dtlKind', decoded.filter(t => t.line === 0));
  check('token: cognito is an id', tokenAt(0, 15) === 'dtlId', decoded.filter(t => t.line === 0));
  check('token: fade is an option name', tokenAt(3, 18) === 'dtlOption', decoded.filter(t => t.line === 3));
  check('token: screen_shake label="start" is a label', tokenAt(5, 33) === 'dtlLabel', decoded.filter(t => t.line === 5));
  check('token: mode="wild" (an addon role with a colour) is not a token', !tokenAt(5, 20), decoded.filter(t => t.line === 5));
  // ---- 2.7.0: dtl_syntax.json in Dialogic's extensions folder, at any depth
  const syntaxModules = Object.keys(require.cache).filter(key => key.toLowerCase().replace(/\\/g, '/').endsWith('/src/features/addon-syntax.js')).map(key => require.cache[key].exports);
  const live = syntaxModules.find(module => module.syntaxFiles().length > 0) || syntaxModules[0];
  check('an extension\'s own dtl_syntax.json (dialogic_additions/IdAudio/) is read, next to the addon\'s',
    !!live && live.syntaxFiles().includes('res://addons/dialogic_additions/IdAudio/dtl_syntax.json') && live.syntaxFiles().includes('res://addons/my_addon/dtl_syntax.json') && live.textTags.has('from_extension'),
    live && live.syntaxFiles());
  const isSyntax = (live || {}).isSyntaxFile || (() => false);
  check('which files are read: an addon\'s folder, anywhere in the extensions folder (also outside addons/), nowhere else',
    isSyntax('res://addons/a/dtl_syntax.json', 'res://addons/dialogic_additions/') && isSyntax('res://game/extensions/Clothes/dtl_syntax.json', 'res://game/extensions/')
    && isSyntax('res://addons/dialogic_additions/A/B/dtl_syntax.json', 'res://addons/dialogic_additions/')
    && !isSyntax('res://addons/a/b/dtl_syntax.json', 'res://addons/dialogic_additions/') && !isSyntax('res://other/dtl_syntax.json', 'res://addons/dialogic_additions/')
    && !isSyntax('res://addons/dialogic_additions/A/not_dtl_syntax.json', 'res://addons/dialogic_additions/')
    && !isSyntax('res://addons/Dialogic_Additions/A/dtl_syntax.json', 'res://addons/dialogic_additions/'));
  void document;
});
