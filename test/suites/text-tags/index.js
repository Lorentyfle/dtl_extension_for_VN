// 2.6.0 (issue #3): the project's own in-text tags aren't unclosed BBCode.
const vscode = require('vscode');
const { check, start, open, sleep, waitFor, suite } = require('../../harness');

const textOf = hovers => (hovers || []).map(h => h.contents.map(c => (typeof c === 'string' ? c : c.value)).join(' ')).join(' ');

exports.run = suite(async () => {
  const { at } = await start();
  const uri = at('timelines', 'tags_in_text.dtl');
  await open(uri);
  await waitFor(() => vscode.languages.getDiagnostics(uri).some(d => d.code === 'unclosedBBCode'));
  await sleep(800);
  const lines = () => [...new Set(vscode.languages.getDiagnostics(uri).filter(d => d.code === 'unclosedBBCode').map(d => d.range.start.line))].sort((a, b) => a - b);
  check('unclosedBBCode only for the RichTextEffect without [/ghost] and the unknown [mystery] (2, 5)', JSON.stringify(lines()) === JSON.stringify([2, 5]), vscode.languages.getDiagnostics(uri).map(d => `${d.range.start.line} ${d.code}`));

  const hover = textOf(await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(4, 19)));
  check('hover on [clue]: the addon\'s doc', hover.includes('Marks a clue'), hover);
  const effectHover = textOf(await vscode.commands.executeCommand('vscode.executeHoverProvider', uri, new vscode.Position(0, 20)));
  check('hover on [shake]: a Dialogic text effect of this project', effectHover.includes('text effect of this project'), effectHover);

  const diagnostic = vscode.languages.getDiagnostics(uri).find(d => d.code === 'unclosedBBCode' && d.range.start.line === 5);
  const actions = (await vscode.commands.executeCommand('vscode.executeCodeActionProvider', uri, diagnostic.range)) || [];
  const fix = actions.find(action => action.title.startsWith('Treat [mystery]'));
  check('quick fix: Treat [mystery] as a custom tag', !!fix, actions.map(action => action.title));
  if (fix) {
    await vscode.commands.executeCommand(fix.command.command, ...fix.command.arguments);
    await waitFor(() => !lines().includes(5), 8000);
    check('after the fix, [mystery] is no longer reported', !lines().includes(5) && lines().includes(2), lines());
    await vscode.workspace.getConfiguration('dtlReader').update('textTags', undefined, vscode.ConfigurationTarget.Workspace);
  }
});
