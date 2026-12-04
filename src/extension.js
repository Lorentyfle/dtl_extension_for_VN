// -----------------------------------------------------------------------------
// DTL Reader: language support for Dialogic 2 timelines (.dtl) and
// characters (.dch). activate() registers every feature; the features
// themselves are in the other modules of src/.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('./state');
const resources = require('./godot/resources');
const syntax = require('./timeline/syntax');
const project = require('./project');
const dch = require('./dch/features');
const problems = require('./diagnostics/index');
const completion = require('./completion/index');
const quickFixes = require('./quick-fixes/index');
const addToProject = require('./quick-fixes/project-godot');
const csvTranslations = require('./translation/translations');
const translationView = require('./translation/view');
const hover = require('./features/hover');
const definition = require('./features/definition');
const workspaceSymbols = require('./features/workspace-symbols');
const outline = require('./features/outline');
const semanticTokens = require('./features/semantic-tokens');
const colors = require('./features/colors');
const bbcodePreview = require('./features/bbcode-preview');
const labelReferences = require('./features/label-references');
const glossaryFeature = require('./features/glossary');
const customEvents = require('./features/custom-events');
const play = require('./features/play');

/**
 * Called by VS Code when a .dtl or .dch file is opened: registers every
 * provider and command, watches the project's files, and reads the project.
 *
 * @param {vscode.ExtensionContext} context
 * @returns {{forTests: object}} internals for the test suites (not an API)
 */
function activate(context) {
  state.bbcodeCharDecorationType = vscode.window.createTextEditorDecorationType({});
  context.subscriptions.push(state.bbcodeCharDecorationType, { dispose: () => bbcodePreview.bbcodeDecorationTypes.forEach(type => type.dispose()) });
  context.subscriptions.push(
    vscode.window.onDidChangeVisibleTextEditors(() => bbcodePreview.scheduleBbcodePreview()),
    vscode.workspace.onDidChangeTextDocument(event => bbcodePreview.scheduleBbcodePreview(event.document)),
    vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('dtlReader.preview')) { bbcodePreview.scheduleBbcodePreview(); } })
  );
  bbcodePreview.scheduleBbcodePreview();
  context.subscriptions.push(
    vscode.languages.registerHoverProvider('dtl', { provideHover: glossaryFeature.provideGlossaryHover }),
    vscode.languages.registerHoverProvider('dtl-translation', { provideHover: glossaryFeature.provideGlossaryHover }),
    { dispose: () => glossaryFeature.glossaryDecorationTypes.forEach(type => type.dispose()) }
  );
  // Glossary files are .tres resources - a change to one listed in
  // project.godot re-reads the project (which re-reads the glossaries).
  const glossaryWatcher = vscode.workspace.createFileSystemWatcher('**/*.tres');
  const onGlossaryFile = uri => {
    const resPath = state.projectRootUri ? 'res://' + project.normalizeFsPath(uri.fsPath).slice(project.normalizeFsPath(state.projectRootUri.fsPath).length).replace(/^\/+/, '') : '';
    if (state.cachedGlossaryEntries.some(entry => entry.file.toLowerCase() === resPath)) { project.scheduleProjectRefresh(); }
  };
  glossaryWatcher.onDidChange(onGlossaryFile);
  glossaryWatcher.onDidCreate(onGlossaryFile);
  context.subscriptions.push(glossaryWatcher);
  state.translationViewMemento = context.workspaceState || null;
  // Created before the first project refresh, which already paints it.
  state.translationDecorationType = vscode.window.createTextEditorDecorationType({});
  context.subscriptions.push(state.translationDecorationType);
  // ---------------------------------------------------------------------------
  // Initial character cache
  // ---------------------------------------------------------------------------
  project.refreshProjectGodotData();
  // ---------------------------------------------------------------------------
  // Watch project.godot
  // ---------------------------------------------------------------------------
  const watcher = vscode.workspace.createFileSystemWatcher('**/project.godot');
  // 2.7.0: a burst of file events (Godot importing, a git checkout) re-reads the project once, after it.
  watcher.onDidChange(project.scheduleProjectRefresh);
  watcher.onDidCreate(project.scheduleProjectRefresh);
  watcher.onDidDelete(project.scheduleProjectRefresh);
  context.subscriptions.push(watcher);
  // Resource files only need a re-list on create/delete (a file's content
  // changing doesn't affect its res:// path), so change events are ignored
  // to avoid needless rescans while e.g. an image is being edited.
  const resourceWatcher = vscode.workspace.createFileSystemWatcher('**/*', false, true, false);
  // missingPath follows. 2.7.0: once after a burst (Godot creates and deletes many files while it runs).
  let resourcesPending = null;
  const onResourceListed = () => {
    clearTimeout(resourcesPending);
    resourcesPending = setTimeout(async () => { await project.refreshResourcePaths(); problems.scheduleRefreshAllDiagnostics(); }, 1000);
  };
  resourceWatcher.onDidCreate(onResourceListed);
  resourceWatcher.onDidDelete(onResourceListed);
  context.subscriptions.push(resourceWatcher);
  // .dch (character) and .tscn (LayeredPortrait scene) files feed the
  // (mood) and extra_data="set ..." autocomplete - a full project.godot
  // refresh is simple and cheap enough to just re-run on any of them
  // changing, rather than tracking per-character invalidation by hand.
  const moodWatcher = vscode.workspace.createFileSystemWatcher('**/*.{dch,tscn}');
  // 2.8.0: a scene changed: the portraits' export overrides are checked against it again.
  const sceneChanged = uri => { if (/\.tscn$/i.test(uri.path)) { require('./dch/checks').clearSceneExportsCache(); } project.scheduleProjectRefresh(); };
  moodWatcher.onDidChange(sceneChanged);
  moodWatcher.onDidCreate(sceneChanged);
  moodWatcher.onDidDelete(sceneChanged);
  context.subscriptions.push(moodWatcher);
  // Scripts: an autoload's (the do/if/elif Global.member autocomplete and
  // hover) or a custom event's re-reads the project; any other one only its
  // string literals (a label or character a script names isn't "unused").
  // A script created or deleted may be a new autoload: the project is re-read.
  const scriptWatcher = vscode.workspace.createFileSystemWatcher('**/*.gd');
  scriptWatcher.onDidChange(uri => {
    project.onScriptChanged(uri);
    // 2.8.0: a portrait scene's script may have changed its @export variables.
    require('./dch/checks').clearSceneExportsCache();
    vscode.workspace.textDocuments.filter(document => document.languageId === 'dch').forEach(problems.updateDiagnostics);
  });
  const scriptAddedOrRemoved = () => { require('./dch/checks').clearSceneExportsCache(); project.scheduleProjectRefresh(); };
  scriptWatcher.onDidCreate(scriptAddedOrRemoved);
  scriptWatcher.onDidDelete(scriptAddedOrRemoved);
  context.subscriptions.push(scriptWatcher);
  // Timelines feed cross-timeline `jump Timeline/label` - re-read their
  // labels when one changes on disk, then re-check every open timeline.
  context.subscriptions.push(vscode.commands.registerCommand('dtlReader.addProjectId', (key, id) => customEvents.addProjectId(key, id)));
  // The project's ids file (project.godot: dialogic/ids_file): suggestions and unknown-id checks follow it.
  const idsWatcher = vscode.workspace.createFileSystemWatcher('**/*.json');
  const onIdsChanged = uri => {
    if (customEvents.isIdsFile(uri)) { customEvents.refreshIds().then(problems.refreshAllDiagnostics); }
    // 2.4.0: an addon's syntax description changed: re-read the custom events (and the descriptions).
    if (/[\\/]dtl_syntax\.json$/i.test(uri.fsPath)) { project.scheduleProjectRefresh(); } // an addon's or an extension's (any folder)
  };
  idsWatcher.onDidChange(onIdsChanged);
  idsWatcher.onDidCreate(onIdsChanged);
  idsWatcher.onDidDelete(onIdsChanged);
  context.subscriptions.push(idsWatcher);
  const timelineWatcher = vscode.workspace.createFileSystemWatcher('**/*.dtl');
  let timelinesPending = null;
  const refreshTimelines = () => {
    clearTimeout(timelinesPending);
    timelinesPending = setTimeout(async () => { await project.refreshTimelineLabels(); problems.scheduleRefreshAllDiagnostics(); }, 300);
  };
  timelineWatcher.onDidChange(refreshTimelines);
  timelineWatcher.onDidCreate(refreshTimelines);
  timelineWatcher.onDidDelete(refreshTimelines);
  context.subscriptions.push(timelineWatcher);
  context.subscriptions.push(
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('dtlReader.includeAddonAutoloads')) { project.refreshProjectGodotData(); }
      if (event.affectsConfiguration('dtlReader.customEvents')) {
        customEvents.resetCustomEventDecoration();
        vscode.window.visibleTextEditors.forEach(customEvents.updateCustomEventDecorations);
      }
      if (event.affectsConfiguration('dtlReader.glossary.ownLanguage')) {
        vscode.workspace.textDocuments.forEach(glossaryFeature.applyGlossaryLanguage); // turned off: reopen the file to get its other language back
      }
      if (event.affectsConfiguration('dtlReader.roles')) {
        const addonSyntaxRoles = require('./features/addon-syntax');
        addonSyntaxRoles.resetRoleDecorations();
        vscode.window.visibleTextEditors.forEach(addonSyntaxRoles.updateRoleDecorations);
        semanticTokens.semanticTokensChanged.fire(); // a role with a colour leaves (or joins) the tokens
      }
      if (event.affectsConfiguration('dtlReader')) {
        problems.refreshAllDiagnostics();
        csvTranslations.updateAllTranslationDecorations();
      }
    })
  );
  // ---------------------------------------------------------------------------
  // Translations: Dialogic's CSV files, commands, inline view, quick fix
  // ---------------------------------------------------------------------------
  const csvWatcher = vscode.workspace.createFileSystemWatcher('**/dialogic_*.csv');
  const refreshCsv = async () => { await csvTranslations.refreshTranslations(); problems.refreshAllDiagnostics(); };
  csvWatcher.onDidChange(refreshCsv);
  csvWatcher.onDidCreate(refreshCsv);
  csvWatcher.onDidDelete(refreshCsv);
  context.subscriptions.push(
    csvWatcher,
    vscode.commands.registerCommand('dtlReader.translateLine', csvTranslations.translateLineCommand),
    vscode.commands.registerCommand('dtlReader.nextUntranslated', csvTranslations.nextUntranslatedCommand),
    vscode.commands.registerCommand('dtlReader.selectTranslationLanguage', csvTranslations.selectTranslationLanguage),
    vscode.commands.registerCommand('dtlReader.openTranslationView', translationView.openTranslationViewCommand),
    vscode.window.onDidChangeActiveTextEditor(translationView.updateTranslationGlobeContext),
    vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('dtlReader.translation.globeButton')) { translationView.updateTranslationGlobeContext(); } }),
    vscode.commands.registerCommand('dtlReader.changeTranslationViewLanguages', translationView.changeTranslationViewLanguagesCommand),
    vscode.workspace.registerFileSystemProvider(translationView.TRANSLATION_VIEW_SCHEME, state.translationViewFileSystem = new translationView.TranslationViewFileSystem()),
    vscode.window.onDidChangeTextEditorSelection(translationView.syncTranslationScroll),
    vscode.workspace.onDidSaveTextDocument(document => {
      if (!state.translationViewFileSystem) { return; }
      if (document.languageId === 'dtl') { state.translationViewFileSystem.refresh(document.uri); }
      else if (document.languageId === 'dch' || /\.tres$/i.test(document.uri.fsPath || '')) { state.translationViewFileSystem.refresh(); }
    }),
    vscode.languages.registerHoverProvider('dtl', { provideHover: csvTranslations.provideTranslationHover }),
    vscode.languages.registerCodeActionsProvider('dtl', { provideCodeActions: csvTranslations.provideTranslationCodeActions }, { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
    vscode.window.onDidChangeVisibleTextEditors(csvTranslations.updateAllTranslationDecorations),
    vscode.workspace.onDidChangeTextDocument(event => {
      vscode.window.visibleTextEditors.filter(editor => editor.document === event.document).forEach(csvTranslations.updateTranslationDecorations);
    })
  );
  context.subscriptions.push(vscode.languages.registerHoverProvider('dtl', { provideHover: hover.provideTimelineHover }));
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider('dch', { provideCompletionItems: dch.provideDchCompletions }, '"', ':', ' ', '/', '&'),
    vscode.languages.registerHoverProvider('dch', { provideHover: dch.provideDchHover }),
    // 2.8.0: add portraits from image / scene files (command, Shift+drop, lightbulb on "portraits").
    vscode.commands.registerCommand('dtlReader.addPortraits', options => require('./dch/add-portraits-command').addPortraitsCommand(options && typeof options === 'object' && !(options instanceof vscode.Uri) ? options : {})),
    vscode.commands.registerCommand('dtlReader.addLayeredPortrait', options => require('./dch/layered-preset').addLayeredPortraitCommand(options && typeof options === 'object' && !(options instanceof vscode.Uri) ? options : {})),
    vscode.languages.registerDocumentDropEditProvider('dch', require('./dch/add-portraits-command').dropProvider),
    // 2.8.0: the portrait preview beside a character.
    vscode.commands.registerCommand('dtlReader.previewPortraits', uri => require('./dch/preview/panel').showPortraitPreview(context, uri)),
    // 2.8.0: from a timeline: Ctrl+click on extra_data="...", or a mood's hover link, opens the preview on that portrait.
    vscode.commands.registerCommand('dtlReader.previewPortraitFromTimeline', request => require('./timeline/portrait-links').previewFromTimeline(context, request)),
    // Registered again when dtlReader.portraitPreview.extraDataLinks changes: open timelines lose / get their links at once.
    (() => {
      const provider = { provideDocumentLinks: document => require('./timeline/portrait-links').provideDocumentLinks(document) };
      let registration = vscode.languages.registerDocumentLinkProvider('dtl', provider);
      const listener = vscode.workspace.onDidChangeConfiguration(event => {
        if (!event.affectsConfiguration('dtlReader.portraitPreview.extraDataLinks')) { return; }
        registration.dispose();
        registration = vscode.languages.registerDocumentLinkProvider('dtl', provider);
      });
      return { dispose: () => { listener.dispose(); registration.dispose(); } };
    })(),
    vscode.languages.registerCodeActionsProvider('dch', { provideCodeActions: (document, range) => require('./dch/add-portraits-command').provideAddPortraitsActions(document, range) }, { providedCodeActionKinds: [vscode.CodeActionKind.RefactorRewrite] }),
    vscode.languages.registerColorProvider('dch', { provideDocumentColors: colors.provideDchColors, provideColorPresentations: colors.provideDchColorPresentations }),
    vscode.languages.registerColorProvider('dtl', { provideDocumentColors: colors.provideTimelineColors, provideColorPresentations: colors.provideTimelineColorPresentations }),
    // 2.4.0: a glossary .tres (for sure one: listed in project.godot AND a DialogicGlossary)
    // gets the Dialogic Glossary language, hover docs and suggestions.
    vscode.workspace.onDidOpenTextDocument(glossaryFeature.applyGlossaryLanguage),
    vscode.languages.registerHoverProvider({ pattern: '**/*.tres' }, { provideHover: glossaryFeature.provideGlossaryFileHover }),
    vscode.languages.registerCompletionItemProvider({ pattern: '**/*.tres' }, { provideCompletionItems: glossaryFeature.provideGlossaryFileCompletions }, '"'),
    // 2.4.0: a glossary .tres is coloured (its structure; entry names in their glossary colour by decoration).
    vscode.languages.registerDocumentSemanticTokensProvider({ pattern: '**/*.tres' }, { provideDocumentSemanticTokens: glossaryFeature.provideGlossaryFileTokens }, glossaryFeature.GLOSSARY_FILE_LEGEND),
    // 2.4.0: a glossary entry's "color": Color(...) in its .tres (whatever language the Godot extension gives .tres files).
    vscode.languages.registerColorProvider({ pattern: '**/*.tres' }, { provideDocumentColors: colors.provideGlossaryFileColors, provideColorPresentations: colors.provideDchColorPresentations })
  );
  context.subscriptions.push(
    vscode.languages.registerDocumentSymbolProvider('dtl', { provideDocumentSymbols: outline.provideTimelineOutline }, { label: 'DTL' })
  );
  context.subscriptions.push(
    vscode.languages.registerDocumentSemanticTokensProvider('dtl', { provideDocumentSemanticTokens: semanticTokens.provideAutoloadSemanticTokens, onDidChangeSemanticTokens: semanticTokens.semanticTokensChanged.event }, semanticTokens.SEMANTIC_TOKENS_LEGEND)
  );
  // ===========================================================================
  // GO TO DEFINITION, QUICK FIXES AND WORKSPACE SYMBOLS
  // ===========================================================================
  const quickFixMetadata = { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] };
  context.subscriptions.push(
    vscode.languages.registerDefinitionProvider('dtl', { provideDefinition: definition.provideTimelineDefinition }),
    vscode.languages.registerDefinitionProvider('dch', { provideDefinition: definition.provideDchDefinition }),
    vscode.languages.registerCodeActionsProvider('dtl', { provideCodeActions: quickFixes.provideDiagnosticCodeActions }, quickFixMetadata),
    vscode.languages.registerCodeActionsProvider('dch', { provideCodeActions: quickFixes.provideDiagnosticCodeActions }, quickFixMetadata),
    vscode.languages.registerCodeActionsProvider({ pattern: '**/*.tres' }, { provideCodeActions: glossaryFeature.provideGlossaryFixes }, quickFixMetadata),
    vscode.commands.registerCommand('dtlReader.saveFiles', async (...uris) => {
      for (const uri of uris) { await (await vscode.workspace.openTextDocument(uri)).save(); }
    }),
    vscode.languages.registerWorkspaceSymbolProvider({ provideWorkspaceSymbols: workspaceSymbols.provideWorkspaceSymbols }),
    vscode.commands.registerCommand('dtlReader.saveAndRefresh', addToProject.saveAndRefreshCommand),
    vscode.commands.registerCommand('dtlReader.addCharacter', addToProject.addCharacterCommand),
    vscode.commands.registerCommand('dtlReader.playTimeline', play.playTimelineCommand),
    vscode.commands.registerCommand('dtlReader.playTimelineFromLine', play.playTimelineFromLineCommand),
    { dispose: () => { if (state.godotOutputChannel) { state.godotOutputChannel.dispose(); } } }
  );
  context.subscriptions.push(
    vscode.languages.registerReferenceProvider('dtl', { provideReferences: labelReferences.provideLabelReferences }),
    vscode.languages.registerRenameProvider('dtl', labelReferences.labelRenameProvider),
    vscode.languages.registerCodeLensProvider('dtl', { provideCodeLenses: labelReferences.provideLabelCodeLenses })
  );
  // ===========================================================================
  // DIAGNOSTICS (unresolved `jump` targets, unclosed BBCode-style balises)
  // ===========================================================================
  state.diagnosticCollection = vscode.languages.createDiagnosticCollection('dtl');
  context.subscriptions.push(state.diagnosticCollection);
  vscode.workspace.textDocuments.forEach(problems.updateDiagnostics);
  context.subscriptions.push(
    // A timeline opened (or closed) changes what the others jump to and
    // use - even one not registered yet - so all of them are re-checked.
    // 2.7.0: once after VS Code opens several at a time (a restored session), not once per file.
    vscode.workspace.onDidOpenTextDocument(document => (document.languageId === 'dtl' ? problems.scheduleRefreshAllDiagnostics(100) : problems.updateDiagnostics(document)))
  );
  context.subscriptions.push(
    vscode.workspace.onDidChangeTextDocument(event => {
      // 2.7.0: once the typing pauses - checking every open timeline on each keystroke made typing lag.
      if (event.document.languageId === 'dtl') { problems.scheduleRefreshAllDiagnostics(); }
      if (event.document.languageId === 'dch') { problems.updateDiagnostics(event.document); }
    })
  );
  context.subscriptions.push(
    vscode.workspace.onDidCloseTextDocument(document => {
      if (document.languageId === 'dtl') { problems.scheduleRefreshAllDiagnostics(); } // only the open ones are re-checked: this one's problems stay gone
      state.diagnosticCollection.delete(document.uri);
    })
  );
  context.subscriptions.push(vscode.languages.registerCompletionItemProvider('dtl', { provideCompletionItems: completion.provideTimelineCompletions },
    ' ', '[', '=', '(', '/', '"', "'", '{', '.'));
  // 2.4.0: the project's line events (an addon's ## @dtl_line / dtl_syntax.json).
  const addonSyntax = require('./features/addon-syntax');
  context.subscriptions.push(
    vscode.languages.registerCompletionItemProvider('dtl', { provideCompletionItems: addonSyntax.provideLineEventCompletions }, ' ', '[', '=', '"'),
    vscode.languages.registerHoverProvider('dtl', { provideHover: addonSyntax.provideLineEventHover })
  );
  // 2.6.0: ## comment tags, block tags and regions (features/comment-tags.js).
  const commentTags = require('./features/comment-tags');
  const refreshBlocks = () => vscode.window.visibleTextEditors.forEach(commentTags.updateBlockDecorations);
  context.subscriptions.push(
    vscode.languages.registerFoldingRangeProvider('dtl', { provideFoldingRanges: commentTags.provideFoldingRanges, onDidChangeFoldingRanges: commentTags.foldingRangesChanged.event }),
    vscode.languages.registerHoverProvider('dtl', { provideHover: commentTags.provideCommentTagHover }),
    vscode.languages.registerCompletionItemProvider('dtl', { provideCompletionItems: commentTags.provideCommentTagCompletions }, '@', ' '),
    vscode.window.onDidChangeVisibleTextEditors(refreshBlocks),
    vscode.window.onDidChangeActiveColorTheme(() => { commentTags.resetBlockDecorations(); refreshBlocks(); }),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document.languageId !== 'dtl') { return; }
      // Lines added or removed: redraw at once, or a new line inside a block shows no bar for a moment.
      const linesMoved = event.contentChanges.some(change => /[\r\n]/.test(change.text) || change.range.start.line !== change.range.end.line);
      vscode.window.visibleTextEditors.filter(editor => editor.document === event.document).forEach(linesMoved ? commentTags.updateBlockDecorations : commentTags.scheduleBlockDecorations);
    }),
    vscode.workspace.onDidChangeConfiguration(event => { if (['dtlReader.commentTags', 'dtlReader.blockBars', 'dtlReader.blockBarStyle', 'dtlReader.blockArgumentsInBarColor', 'workbench.colorTheme', 'editor.tokenColorCustomizations', 'editor.semanticTokenColorCustomizations'].some(key => event.affectsConfiguration(key))) { commentTags.resetBlockDecorations(); refreshBlocks(); commentTags.foldingRangesChanged.fire(); } })
  );
  // 2.6.0: TODO / FIXME / NOTE... in comments (Godot's comment markers), and the word count.
  const commentMarkers = require('./features/comment-markers');
  const wordCount = require('./features/word-count');
  const refreshMarkers = () => vscode.window.visibleTextEditors.forEach(commentMarkers.updateMarkerDecorations);
  let markersPending = null;
  wordCount.createWordCountItem(context);
  context.subscriptions.push(
    vscode.commands.registerCommand('dtlReader.wordCountDetails', wordCount.showWordCountDetails),
    vscode.commands.registerCommand('dtlReader.pickNarrators', wordCount.pickNarrators),
    vscode.commands.registerCommand('dtlReader.createSyntaxFile', () => require('./features/syntax-starter').createSyntaxFile()),
    vscode.commands.registerCommand('dtlReader.updateTranslations', options => require('./translation/update').updateTranslations(options && typeof options === 'object' && !(options instanceof vscode.Uri) ? options : {})),
    vscode.commands.registerCommand('dtlReader.pickWordCountTimelines', wordCount.pickGameTimelines)
  );
  context.subscriptions.push(
    vscode.window.onDidChangeVisibleTextEditors(refreshMarkers),
    vscode.window.onDidChangeActiveTextEditor(() => wordCount.updateWordCount()),
    vscode.window.onDidChangeTextEditorSelection(event => { if (event.textEditor.document.languageId === 'dtl') { wordCount.scheduleWordCount(); } }),
    vscode.workspace.onDidChangeTextDocument(event => {
      if (event.document.languageId !== 'dtl') { return; }
      wordCount.scheduleWordCount();
      clearTimeout(markersPending);
      markersPending = setTimeout(() => vscode.window.visibleTextEditors.filter(editor => editor.document === event.document).forEach(commentMarkers.updateMarkerDecorations), 150);
    }),
    vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('dtlReader.commentMarkers')) { commentMarkers.resetMarkerDecorations(); refreshMarkers(); }
      if (event.affectsConfiguration('dtlReader.wordCount') || event.affectsConfiguration('dtlReader.translation') || event.affectsConfiguration('dtlReader.narratorCharacters')) { wordCount.updateWordCount(); }
    })
  );
  refreshMarkers();
  // 2.6.0: the project's own in-text tags (issue #3).
  const textTags = require('./features/text-tags');
  context.subscriptions.push(
    vscode.languages.registerHoverProvider('dtl', { provideHover: textTags.provideTextTagHover }),
    vscode.commands.registerCommand('dtlReader.addTextTag', textTags.addTextTag)
  );
  // 2.6.0 (M7): deadBranch - the writes of scripts, scenes, resources and unlisted timelines.
  const deadBranch = require('./diagnostics/dead-branch');
  const writeWatcher = vscode.workspace.createFileSystemWatcher('**/*.{gd,cs,tscn,tres,scn,json,cfg,ini,dtl}');
  writeWatcher.onDidChange(uri => deadBranch.onSourceChanged(uri, false));
  writeWatcher.onDidCreate(uri => deadBranch.onSourceChanged(uri, false));
  writeWatcher.onDidDelete(uri => deadBranch.onSourceChanged(uri, true));
  context.subscriptions.push(
    writeWatcher,
    vscode.commands.registerCommand('dtlReader.deadBranchReport', deadBranch.showDeadBranchReport),
    vscode.workspace.onDidChangeConfiguration(async event => {
      if (event.affectsConfiguration('dtlReader.diagnostics.deadBranch')) { await deadBranch.refreshDeadBranchSources(); problems.refreshAllDiagnostics(); }
    })
  );
  refreshBlocks();
  // Internals the test suite checks directly (`extension.exports`) - not an
  // API for other extensions.
  return { forTests: { rankCharacterFolders: addToProject.rankCharacterFolders, godotUserDataDir: play.godotUserDataDir, setConfigFileValues: resources.setConfigFileValues, parseCustomEventScript: customEvents.parseCustomEventScript, findGodotExecutable: play.findGodotExecutable, computeDialogicEventIndices: syntax.computeDialogicEventIndices, translationViewUri: translationView.translationViewUri, scriptStrings: () => state.cachedScriptStrings, resourcePaths: () => state.cachedResourcePaths, portraitPreview: () => require('./dch/preview/panel').lastPreviewMessage(), portraitPreviewDrawn: () => require('./dch/preview/panel').lastDrawn(), timings: () => require('./timings').lastTimings() } };
}

/** Nothing to clean up by hand: everything registered is in context.subscriptions. */
function deactivate() {}

Object.assign(module.exports, {
  activate,
  deactivate,
});
