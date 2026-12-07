# Changelog
## [2.8.1]
- **The word count menu never loses a choice silently:** when VS Code couldn't save **Characters counted as narration...** or **Timelines counted in the whole game...** in the settings, the choice was dropped without a word. That happens when `.vscode/settings.json` has unsaved changes (open and edited, or left so by an earlier write that failed, a read-only file for example): VS Code then refuses every later write. An error message now says why, with VS Code's reason, and offers **Save settings.json and retry** (when the file is open with unsaved changes) and **Open settings.json**. Before anything is lost, the word count menu shows a warning row above its settings while the workspace settings file has unsaved changes (pick it to open the file).
- The menu also closes completely before a pick list opens (**Characters counted as narration...**, **Timelines counted in the whole game...**, **Selected .dtl...**), so a menu still closing can never close the pick list with it.
- **The portrait preview shows the picture in a narrow panel:** beside a layered or custom portrait's side menu, a narrow preview left the picture 0 px wide (the menu's long node names made it wider than its 240 px), so nothing showed. The picture now keeps at least 120 px, the menu shrinks and scrolls, and below 480 px wide the menu goes under the picture. This also made the tests fail on GitHub's Windows runner (small screen).

## [2.8.0]
- **Add portraits to a character:** **DTL Reader: Add portraits...** (also in the .dch right-click menu and the lightbulb on its `"portraits"` line) picks image or portrait scene files; files dropped into a .dch with Shift held do the same. Each file becomes a portrait exactly as Dialogic's character editor imports it: the files' common prefix is cut, the rest capitalized like Godot's `String.capitalize()`, an image uses Dialogic's default portrait scene with its `image` override, a scene becomes the portrait's `scene`. They go where the cursor (or the drop) is among the portraits, joining that portrait's group (`Group/Name`), else at the end; a name already used gets a number (`Happy 2`); the first one becomes `default_portrait` when there is none. Files outside the Godot project, or of a kind Dialogic doesn't import, are listed and skipped.
- **Layered portraits:** **DTL Reader: Add a layered portrait...** (also a lightbulb on the `"portraits"` line, and **Make "X" a layered portrait** on a portrait's name) copies Dialogic's Layered Portrait preset next to the character, as Dialogic's character editor does (default name `layered_portrait_<character>.tscn`, the scene's own uid removed, the script it uses copied beside it), then gives it to that portrait or to a new one. Unlike Dialogic, the copy points to the copied script (not to the original by its uid), and a script you already changed there is kept, not replaced.
- **Character checks:** a .dch is now checked the way Dialogic reads it (`str_to_var()`): text Godot can't read at all, or a word or type it doesn't know (`flase`, `Vecor2(...)`), is an error where it happens, since the character wouldn't load (`dchSyntax`); a file an export override names that doesn't exist (`dchMissingFile`); an export override that isn't text, names no `@export` variable of the portrait's scene, or whose value doesn't fit that variable's type (`dchExportOverride`, read from the scene's script, Dialogic's default portrait scene or project setting included); a `style` that isn't one of the project's styles (`dchStyle`); a `sound_mood` or `sound_mood_default` that isn't one of the character's sound moods (`dchSoundMood`). Each has its own level in **DTL Reader > Diagnostics**.
- **Portrait preview:** **DTL Reader: Preview portraits** (the person button on a .dch's title bar, or the right-click menu) opens a preview beside the character that follows the portrait the cursor is in (or pick one in its list: the cursor goes there). It places the pictures as Dialogic does: a default portrait's image with its bottom middle at the portrait position; a layered portrait's layers moved by `layered_portrait.gd`'s own rules (coverage rectangle, `fix_offset`, mirroring each top node); any other scene's Sprite2D / TextureRect nodes where the scene puts them, marked approximate. **Fit** shows the whole portrait as Dialogic's character editor does; unticked, its real size with the character's and portrait's scale and offset. A layered portrait gets a menu of its nodes to show or hide, and an extra data box (`set Faces/Joy, hide Hat`) that does what `extra_data` does in a timeline, saying which commands Dialogic would ignore. It follows another character brought to the front, redraws as you type and when a scene, script or picture changes, and never changes a file.
- **Your own portrait logic in the preview:** the setting `dtlReader.portraitPreview.viewer` names a `.js` file that tells the preview how your portraits work. It recognizes its portraits, adds its own lists to the side panel, and decides what is shown after Dialogic's set / show / hide, as a portrait's own script does in game. It is given every node with its script and saved properties (NodePaths, sub-resources, typed arrays as plain values) and the Dialogic variables' defaults. It runs only inside the preview page, in a trusted workspace, and is loaded again when saved. Any other portrait keeps Dialogic's logic. The **Viewer** button at the top of the preview switches between Dialogic's logic and viewer files: it suggests those listed in `dtlReader.portraitPreview.viewers` (separated by `,`), and a file picked with it joins that list (kept in the settings, under its own **Portrait Preview** settings category). The README shows how to write one.
- **From a timeline to the preview:** Ctrl+click on the value of `extra_data="..."` in a `join` / `update` line opens the portrait preview beside the timeline, focus staying there, on that character's portrait (the line's `(mood)`, else the default one) with only that line's extra data, on the portrait as saved (your node boxes and list choices for that scene are reset). A portrait name's hover, on a join / update or a text line, gets a **Preview this portrait** link (with the line's extra data; none: the portrait as saved, the same reset). The layer hover inside `extra_data` stays and gets the same link, as does any `extra_data` value. `dtlReader.portraitPreview.extraDataLinks` off: no link, so no underline and no Ctrl+click (VS Code underlines every link), the hover link stays; open timelines follow the setting at once.
- The preview also draws a Sprite2D's region, AtlasTexture or sprite sheet frame at its real size, follows `z_index`, places a TextureRect by its offsets, draws a custom scene whose root is the sprite, reads `fix_offset` saved in the scene, and falls back to the portrait's own `image` when the override's file is missing, as Dialogic does.
- The test room has Dialogic's example portraits (Princess, Antonio; MIT, from Dialogic's Example Assets) to try the portrait features on, with two demo characters: `Antonio.dch` (image portraits) and `Princess.dch` (a layered portrait made from the Princess pictures as Dialogic's own face-atlas example places them, and that example scene as a custom scene).

## [2.7.1]
- **Folding a block keeps its closing line visible:** folding `## @machine X` (or a region) hides the lines inside it and leaves `## @end_machine` / `#endregion` showing under it, instead of hiding the closing line too. A label section inside a block folds up to that block's closing line, never past it.
- **The name on a closing line is coloured** like the name on the opening line (`#endregion Stalls`, `## @end_machine Name`).
- **Wrapped lines keep their block bars:** when VS Code wraps a long line, the side bars go on down its extra rows, at half opacity, instead of stopping after the first row.
- **Block bars and folds show as soon as the project is read:** the bars and folds of an addon's block tags (`## @machine`, an addon's `## @region`) appeared only after the first edit, because they were made before the addon's `dtl_syntax.json` was read.

## [2.7.0]
- **Block closings, less strict:** an end tag closes its block in either spelling, `end_x` or `endx` (`## @endmachine` closes `## @machine` even when the addon declares `end_machine`). Regions close with `## @end_region`, `## @endregion`, `#endregion` or `#end_region`.
- **A starter `dtl_syntax.json`:** **DTL Reader: Create a dtl_syntax.json** writes one with an example of each part (a comment tag, a block tag, a text tag, the dead-branch settings), in an addon's folder, a Dialogic extension's folder or a new addon folder you pick. A `## @tag` while no `dtl_syntax.json` describes any tag gets a hint (`dtlReader.diagnostics.commentTagUndeclared`) whose quick fix does the same.
- **Update translations** (**DTL Reader: Update translations**, also in the word count menu): Dialogic's **Update translations** button, from VS Code, with Dialogic's own settings (one CSV per project or per timeline, its folder, separator rows, original locale). Each translatable line without an id gets ` #id:<hex>` from project.godot's counter (only that is added: the timeline is not rewritten); glossaries get their ids, Dialogic's `Glossary/...` lookup entries and translation keys, characters their id (each file changed in place); the CSV files of timelines, glossaries and character names are rebuilt exactly as Dialogic rebuilds them, translations kept. A preview lists each new id by line, each CSV row dropped (and whether it had translations), each copied `#id` and each line it can't give an id before anything is written; files with unsaved changes, or changed while the preview is open, are never overwritten. `dtlReader.translation.dialogicLike` (off by default) also does Dialogic's risky parts: emptying `dialogic/translation/locales`, and when the translation settings changed, erasing every translation CSV (to the recycle bin) and id before rebuilding; off, those are left to Dialogic's button.
- The file icon in light themes is now the Dialogic logo too, in black (the dark-theme one inverted), instead of a generic page.
- **Faster startup and typing:** on a project of 6,000 files with three big timelines open, the project's own tags (`[title]`...) and events are recognized about 5 s after opening instead of up to a minute, and a keystroke costs about 0.2 s of work instead of about 4 s.
  - The "N jumps here" links above labels no longer read every timeline once per label (millions of lines read at each keystroke): every timeline is read once, the closed ones from what the project read.
  - Open timelines are checked again once the typing pauses, and once when VS Code opens several at a time, instead of on every keystroke and every file; the checks of a timeline share its lines and events instead of reading them six times.
  - A timeline is checked once the project is read, so its custom tags and events are never reported as unknown while VS Code starts.
  - Bursts of file changes (Godot importing, a git checkout) re-read the project once, after the burst.
  - The word count is computed again only when the timeline changed, not each time the cursor moves.
  - The project is read about twice as fast: each file is read once per refresh and shared by every step, files are read in parallel, and the project's file list is made once and reused instead of searching the project again.
- **`dtl_syntax.json` next to each Dialogic extension:** it is also read in any subfolder of Dialogic's extensions folder (`dialogic_additions/Clothes/dtl_syntax.json`, next to its `index.gd`), including an extensions folder outside `res://addons/` (`dialogic/extensions_folder`). A change to any of them is picked up at once.

## [2.6.0]
- **Comment tags** an addon declares in its `dtl_syntax.json` (`"comment_tags"`): `## @chapter`, `## @flashback`... are coloured, suggested after `## @`, documented on hover, and checked: an unknown tag, a tag above the wrong kind of line (`above`) or outside its block (`inside`), its arguments by role (an unknown variable...). The reader's own `## @not_dead` silences `deadBranch`.
- **Block tags** (`"block"`: `## @machine` ... `## @end_machine`): they fold, show in the outline (nested), get a rounded bracket in the gutter (one lane per nesting level, unbroken from line to line, its corners on the block's first and last line; the tag colour for a block alone, one colour per tag when nested), a light background, a faded look for hidden parts, and on the closing line what it closes. A block left open is an error, ends at the next one (`until_next`) or covers the line below (`attached`), as the tag says. `dtlReader.commentTags` and `dtlReader.blockBars` change the look.
- **`deadBranch`** (off by default): an `if` / `elif` / `else` / choice that no value can reach, counted over every write of the whole project in any order. Never a guess: anything not fully understood (a computed set, a text_input, a script or resource writing it, a script building names, an `external` folder) makes a variable "anything possible". Each hit lists its proof with links. **DTL Reader: Dead branch report** lists every hit to judge before turning it on.
- **Bar styles**: `dtlReader.blockBarStyle` - `byDepth` (the default: each nesting depth its own style, solid, dashed, dotted, double, trail), `colorsFirst` (solid while the colours tell nested blocks apart; a block the same colour as one it is inside takes the next style), or one style for all. A tag can force its own (`style` in `show` or `dtlReader.commentTags`). The corners stay solid; a dash or two dots per line keep an even rhythm whatever the line height. The bars are redrawn at once when lines are added or removed (no gap under a new line).
- `dtlReader.blockArgumentsInBarColor`: a block tag's arguments and its closing line's note in the colour of its bar.
- **Regions**, built in (no `dtl_syntax.json` needed): `## @region Name` ... `## @end_region`, or Godot's `#region Name` ... `#endregion`. They fold, show in the outline (nested), get the gutter bracket; `## @` / `#` suggest them and the closing line with the open region's name. A closing name that isn't the open region's, a region left open or a closing line with none open get a warning (`regionBlock`). An addon's own `region` applies to `## @region`; `#region` / `#endregion` stay the built-in reading aid.
- A `## @tag` or `#region` line between an `if` block and its `elif` / `else` is pointed out: Dialogic turns it into a comment event, which cuts the `elif` / `else` off from its `if` (the `else` then runs even after the `if` ran).
- **Comment markers**: TODO, FIXME, NOTE... in `#` comment lines are coloured in Godot's three groups (critical, warning, notice), whole words, case-sensitive, with a mark in the scrollbar. `dtlReader.commentMarkers` changes the words and colours.
- **Word count** beside Ln/Col: the words the player reads (dialogue, narration, choices; speaker names, commands, comments, BBCode, text effects and #id left out; a `{variable}` is one word; each letter of Chinese, Japanese or Korean is one word) and the lines shown in the game. With a selection, "x of y words"; in translation mode, the chosen language's text. The tooltip: lines and words per kind, text boxes (`[n]` adds one), characters, reading time, words per speaker, untranslated lines. Click it for a menu with every language of the project's translations (words, lines, reading time, untranslated lines) - pick one to see its details - and the characters counted as narration (`dtlReader.narratorCharacters`: a narrator, an inner voice...). **Whole game** in the same menu gives the same breakdown for the timelines you choose (`dtlReader.wordCountTimelines`, all of them by default; open ones with their unsaved changes). **Selected .dtl** counts a few timelines ticked just for now, without changing that list (the ticks are kept until VS Code closes). A translation missing lines is marked `[NOT EXACT]` (in red in the status bar, with a red mark in the menu): its untranslated lines are counted in the original. The reading time is in hours and minutes. `dtlReader.wordCount` turns it off.
- **Your own in-text tags** (issue #3): a tag used in a dialogue line that isn't BBCode needing a closer is no longer an "unclosed balise" - the project's own Dialogic text effects and modifiers (`_get_text_effects()` / `_get_text_modifiers()`) are found by themselves, an addon can declare its tags in `dtl_syntax.json` (`"text_tags"`), and the `dtlReader.textTags` setting lists others (quick fix: **Treat [x] as a custom tag**). A custom RichTextEffect (`var bbcode = "ghost"`) is known, still closed with `[/ghost]`. Hover shows where each comes from.
- Bug: a variable's default text with a comma in project.godot (`"party": "Ada,Ben"`) was cut at the comma, so its type and value were wrong for the checks and suggestions.
- Folding: label sections fold from the label to the next one; blocks and label sections come before indentation folds, with the editor's tab size.
## [2.5.0]
- **Expressions are checked the way Dialogic and Godot run them** (Dialogic replaces each innermost `{...}` by its value - a text variable WITH quotes - then Godot's Expression runs the rest): a syntax error, a single `=`, a missing `and` / `or`, a name Godot doesn't know (a variable written without braces), an autoload member that doesn't exist, a bool or a text in arithmetic (`{1+{a bool}}`, `{a text} + 1`), braces left for Godot (`{{x}} == 1`), and in a text, braces nested more than one level (Dialogic only finds one).
  - `badExpression` (a text's `{...}`, a `do` argument: shown as `<NOT FOUND>` / null in the game), `badCondition` (`if` / `elif` / a choice's `[if]`: counts as false), `badSet` (`==` instead of `=`, no value, an unquoted text read as an expression, `+=` on a bool, `-=` on a text, `+=` on a text with anything but a "text"), all errors; `emptyCondition` (`if :` is true), `singleValueRange` (`range(0, 1)`, a hint), `unknownDoCall` (a function the autoload doesn't have, or the wrong number of arguments), `textInputVariable` (`[text_input var=]` naming no variable).
  - Nested braces are coloured as pairs, with numbers, strings, operators, `and` / `or` / `not`, `true` / `false` and calls inside; an unclosed `{` stops at the end of its line.
- **Dialogic features read from the project**: its portrait positions (`dialogic/portraits/position_suggestion_names`), its portrait animations (the animation scripts' `_get_named_variations()`, by join / leave / update / crossfade), its styles (`dialogic/layout/style_list`), and the audio event's parameters of its own Dialogic (a patched one may add some). New warnings: `unknownAnimation` (matched the way Dialogic matches names: lowercase, ignoring in / out / cross), `unknownStyle`, `missingPath` (a `res://` file that doesn't exist).
- Events and options the reader didn't know: `[save slot=]`, `[history action=]`, `setting "name" = value` / `setting reset`, `audio`'s options and `audio music` (no path) to stop, join / update `repeat` / `fade` (`Fade Cross`...) / `fade_length`, the `position` / `rotation` aliases, a choice's `| [else="hide|disable|default" alt_text= extra_data=]`, `len()` and `regex()`.
- **Autoloads and their enums**:
  - An autoload written as a uid in `project.godot` (`StageMusic="*uid://..."`, as Godot 4.4+ often writes it) is now an autoload. Before, its name was unknown, so `StageMusic.Layer.MAP` in an `if` was reported as a name Godot doesn't know, and nothing was suggested. Its script is found through the `.uid` file next to it, or a scene's header.
  - An enum whose `{` is on the next line (`enum TimeId` then `{`) is read: `VnLibrary.TimeId.CHAP1` was reported as a member that doesn't exist.
  - `const LightSource = LightInventory.LightSource` (an alias of another script's enum, a `class_name` or an autoload) is that enum: its values are suggested, hovered, checked, and Ctrl+Click opens the script that declares them. Saving that script updates the alias.
  - An enum's value is checked in conditions, `set` and `do` too (`Global.State.NOPE`), as it already was in `{...}`. `keys()`, `size()` and the other Dictionary methods are fine.
  - Suggestions: autoload members and enum values now also come after `set Autoload.variable = ` (no braces, as Dialogic allows), inside a `do` call's arguments, and in a choice's `[if ...]` (with or without `|`). A variable that holds an enum (`var current_vn_time: VnLibrary.TimeId`) offers its values first after `set ... = ` and after `==` / `!=`.
  - Hover: a variable that holds an enum lists its values, a value without its own `##` doc shows its enum's doc, an alias says which enum it points to; hover and Ctrl+Click also work in a choice's `[if ...]`.
  - A `##` right after the `{` (`enum Layer {##Who asks for music.`), or after a one-line enum, documents the enum itself, not its first value.
## [2.4.0]
- **Text Dialogic reads as an event** is an error (`dtlReader.diagnostics.textReadAsEvent`). Dialogic picks a line's event by how the line STARTS, case-sensitive and with no word boundary: `settle down.` is a `set`, `done.` and `dorian: hi` are `do` calls, `elsewhere` is an `else`, a lone `- Hello, she said.` is a choice, `#1 fan` is a comment that is never shown. Quick fixes: capitalize, quote the speaker, use a dialogue dash (`–`, `—`). The event index of "Play from this line" follows the same rules.
- A `#` in the middle of a command line is an error (`inlineComment`): only a line starting with `#` is a comment, so `set {a} = 1 # note` sets "1 # note". Not reported after `else` (Dialogic ignores the rest) or in a label name. Quick fix: move the comment above (into the block for an `elif`). The grammar only colours a comment at the start of a line, and a choice's text may contain `#`.
- Shortcode values without quotes are an error (`unquotedValue`): Dialogic only reads `time="1.5"`. Completion now inserts `name=""`; quick fix **Add the quotes**. The `[wait]` example is fixed.
- **Addon syntax descriptions**: a custom event can describe its own line (`## @dtl_line id_audio {channel} {id} [options]`, `## @dtl_role`, `## @dtl_values`), and any addon can ship a `dtl_syntax.json` (it wins) with line events, roles for a shortcode's parameters and roles of its own with a colour (`dtlReader.roles`). Line events get colours like the built-ins (semantic tokens mapped to the grammar's scopes), part-by-part suggestions, hover, `unknownId` / unknown character / `lineEventSyntax` checks, and are never taken for dialogue.
- Structure checks: an empty `if` / `elif` / `else` (`emptyBlock`), an `elif` / `else` with no `if` before it or after an `else` (`orphanBranch`), a line indented under nothing or by two levels (`indentJump`), mixed indentation (`mixedIndent`), a label twice (`duplicateLabel`), a `#id:` twice (`duplicateTranslationId`), lines a bracket event swallows - no `]`, or `] #id:` in a Dialogic that isn't patched for it (`shortcodeSwallowsLines`), `[name key="..."]` that is no event and a parameter an event doesn't have (`unknownShortcode`, `unknownParameter`).
- Unreachable code inside a block: a `jump` / `[end_timeline]` / `return` in an `if` or a choice now fades the rest of that block.
- With translations on, a glossary entry without a translation id gets a warning on the glossary file (`glossaryMissingTranslationId`) and a quick fix giving it one the way Dialogic does; its hover says it isn't translated.
- **Glossary files** open as **Dialogic Glossary** - only the `.tres` files `project.godot` lists as glossaries AND that are DialogicGlossary resources; any other `.tres` is left alone. They get the DTL palette (a grammar built on the `.dch` one), each entry's name in its own glossary colour, a colour swatch and picker on `Color(...)`, hover docs for every field and resource property (and an entry's name shown as in the game), and suggestions for the fields an entry doesn't have yet. `dtlReader.glossary.ownLanguage` turns the language off (keeping another extension's).
- `.dch`: the character's `prefix` and `suffix` (`custom_info`, set in Dialogic's character editor) are documented on hover and suggested, with how Dialogic adds them around each spoken text and `[n]` part.
- Speaker, character and portrait names as Dialogic reads them: anything but `(`, `:` and spaces (`Mr.X`, `2B`), double quotes only, portraits with spaces. An escaped `\:` is not a speaker's colon, and `leave --All--` is not a character. The unknown-speaker message says what Dialogic really does (a temporary character).
- Fixes: `[clear positions=]` (was `position`); `[nrs]` removed (it doesn't exist); `[save]` and `[history]` are known bracket events; the grammar's `[audio]` (not a Dialogic shortcode) is replaced by the old `[music]` / `[sound]`, which are one-line events; `*=` and `/=` are coloured.
## [2.3.0]
- The project's ids file is found through `project.godot`: `ids_file` in the `[dialogic]` section (`dialogic/ids_file`), else `res://dialogic/ids.json`. The `dtlReader.idsFile` setting is gone (one place for the path, shared with the tool that writes the file).
- Bug: the ids file REPLACED an event's own suggested values: an empty list (no CG in the catalog yet...) left `[cg id="` with no suggestion at all. The ids now join the event's values.
- An id's title (`"titles": {"cg.id": {"beach": "Beach at night"}}`) is shown beside it in the suggestions.
- An empty list in the ids file still checks its parameter: "No cg.id ids in the project's ids file yet".
- Quick fixes for an unknown id: when no id is close, the 5 nearest are offered anyway (not preferred); the "Add" fix names the file it writes.
## [2.2.1]
- Quick fixes for an unknown id (`dtlReader.diagnostics.unknownId`): **Change to "..."** with the closest ids of that parameter (a swapped pair of letters or a different case counts as one typo), and **Add "..." to the project's ids**: the id is written into the ids file's `values` (the warning goes away) and `requested`, so the tool that writes the file (e.g. a Godot editor plugin) can create the real entry.
## [2.2.0]
- Project ids: a JSON file (`dtlReader.idsFile`, `res://dialogic/ids.json` by default) can list the ids a timeline may use, `{"values": {"cg.id": ["beach"], "achievement.name": [...]}}`. Each `shortcode.param` then suggests those ids after `param="`, and an id not in the list is reported (`dtlReader.diagnostics.unknownId`, a warning by default). Works for built-in and custom events; the file is re-read when it changes.
- Custom events stand out: the names of the project's own events (`[cg ...]`, `[achievement ...]`) get their own color and style (`dtlReader.customEvents.highlight`, `.color` - `#D7A6FF` by default - and `.fontStyle` - italic by default).
## [2.1.0]
- Trailing `##` documentation comments (`var speed := 3.0 ## How fast.`) document a variable, constant or enum value, like `##` lines above it (both are GDScript documentation comments): custom event parameters and autoload members get their hover / completion docs from them.
- Custom events: a file parameter (`"ext_file": true` in `get_shortcode_parameters()`, or a `ValueType.FILE` field in `build_event_editor()`) suggests the project's `res://` paths after `param="`, limited to the extensions of the field's `file_filter` (`"*.png, *.jpg; Images"`) when it has one.
## [2.0.0]
- Three new themes: **DTL Hacker** (green on black, with a few accents to tell the tokens apart), **DTL Warm** (browns, ambers, corals and olives) and **DTL High Contrast** (black and white, bright separated colors, visible borders - every color at least 7.6:1 against the background).
- Bug: a narration line starting with a BBCode tag or a text effect (`[rainbow]Hello[/rainbow] there`, `[pause=1]...`) was taken for a bracket event like `[wait]`: its first tag wasn't highlighted as BBCode, and its tags weren't checked. Like in Dialogic, only a known event name (`[wait ...]`, `[background ...]`, a custom event) makes a line an event - anything else is text. A line starting with a `{variable}` is narration too.
- Faster while typing in a big project: re-checking the open timelines and characters reads the project's timelines once per round instead of once per document, saving a script only re-reads that script (unless it's an autoload's or a custom event's), and Go to Symbol in Workspace (Ctrl+T) no longer re-reads every timeline on each key typed.
- A custom event's hover example uses its first parameter's default value.
- For contributors: the code is split into modules by feature (`src/`), with automated tests run in VS Code on copies of `test-room/` (`npm test`, 151 checks), CI on Linux and Windows, and a [CONTRIBUTING.md](CONTRIBUTING.md) guide.
## [1.7.0]
- Bug: the `[` of `[wait]`, `[wait_input]`, `[text_input]`, `[audio]`, `[voice]`, `[clear]`, `[background]`, `[style]` and `[end_timeline]` was colored like the event's name, while its `]` had the bracket color. Both brackets now look the same, in every theme.
- Themes: `true`/`false` had nearly (DTL Godot-like) or exactly (DTL Light) the color of the parameter names beside them (`hide_text=true`). They now have the keyword color, as in Godot's own editor.
- Events that never run: after a top-level `[end_timeline]`, `jump` or `return`, the lines up to the next label a jump leads to are shown faded (`dtlReader.diagnostics.unreachableCode`, a hint by default).
- A label nothing leads to - no `jump` to it in any timeline, no script naming it (`Dialogic.start("chapter1", "intro")`), and the flow stops right before it - gets a warning (`dtlReader.diagnostics.unreachableLabel`). Not reported in a timeline a computed `jump {variable}` may lead to.
- Unused characters and portraits, in `.dch` files: a hint when no timeline uses the character (`dtlReader.diagnostics.unusedCharacter`), and portraits no timeline uses are faded (`dtlReader.diagnostics.unusedPortrait`) - except the default portrait (or the first one, when none is set) and names a script mentions. Updated live as the timelines are edited.
- Custom events: the shortcode events of Dialogic's extensions folder (`dialogic/extensions_folder`, `res://addons/dialogic_additions/` by default) are suggested after `[` like the built-in ones, with their parameters, `true`/`false` for bool parameters, the values of their `suggestions`, and hover documentation from their `event_name`, `event_description` and the `##` comments of their properties (with type and default).
- Block snippets, on an empty line with the events: `choice`, `if` (if / else, and if / elif / else), `loop` (label + condition jumping back), `scene` (join, a line, leave) and `text_input` (question + check). Character placeholders offer the project's characters. Never suggested inside dialogue.
- **DTL: Play Timeline in Godot** (play button at the top right of a timeline, right-click menu, Command Palette): saves the timeline, sets it in Dialogic's editor settings (`user://dialogic/editor_settings.cfg`, like Dialogic's own play button), and runs Dialogic's test scene with the project's Godot. Godot's output goes to the "DTL Reader: Godot" panel. New settings `dtlReader.godotPath` (else godot-tools' `godotTools.editorPath.godot4`, else `godot` from the PATH) and `dtlReader.playButton`.
- **DTL: Play Timeline from This Line** (Ctrl+Shift+F6, Cmd+Shift+F6 on macOS - Alt+click on the play button - right-click menu): starts at the event of the cursor's line, like Dialogic's "Play from here". The event index is counted the way Dialogic does: comments are events, a text ending with `\` and a `[shortcode` not closed by `]` go on over the next lines, and each if/elif/else/choice block adds an invisible "end branch" event.
- Shorter suggestions on `set`, `if` and `elif` lines, where a value starts: instead of every variable of the project at once, `{}` - which opens the variables inside it, folder by folder - with the autoloads, and `true`, `false`, `not` in conditions. After `set`, an autoload is inserted as `{Autoload.` (a set target is always a `{variable}`), and a typed name is wrapped by `{}` (`if cha` -> `{cha}`).
- Inside `{}`, picking a variable folder writes its `.` too (`{chapter.`), and its variables are suggested right away.
- Project refreshes (after project.godot, a character, a script or a timeline changed) no longer overlap when several files change at once: one asked for during another runs right after it.
## [1.6.0]
- Quick fixes (lightbulb, Ctrl+.) for the problems DTL Reader reports:
    - **Change to "..."**: the closest existing names for a misspelled label, timeline, character, mood (`(mood)` and `[portrait=]`), `{variable}` (Dialogic variables and autoload members), and in `.dch` files `default_portrait` and portrait scenes. A swapped pair of letters or a different case counts as a single typo.
    - **Add the character to project.godot** for an unknown character (`join`, `update`, `leave` or a speaker): registered in `directories/dch_directory`, with a new `Name.dch` file - its default portrait being the mood the line gives them, if any. An unregistered `Name.dch` already in the project is registered directly instead.
    - The new file's folder is picked from a list, the most likely first, each with why it's suggested: a character folder named like one of the timeline's folders (`timelines/chapter2/` -> `characters/chapter2/`), then the folders of the characters this timeline already uses, then the project's other character folders (most used first), then a `characters` folder beside the timelines folder and the timeline's own folder. "Other folder..." allows any folder of the project.
    - **Add the variable to project.godot** for an unknown `{variable}`: added to Dialogic's `variables`, creating its folders (`{chapter1.met_john}`). One fix per Dialogic variable type - a text (`""`), a whole number (`0`), a decimal number (`0.0`), a bool (`false`) - the type fitting how the line uses it first: a whole number after `= 2` or `> 1`, a decimal number after `= 1.5`, a bool after `== true`, a text otherwise. Not offered for autoload members.
    - Both save project.godot (and the new `.dch`) right away, so the project is re-read and the problem disappears.
    - **Create "label ..."** for a `jump` to a missing label, at the end of the timeline it points to (another timeline is opened on the new label). An `[end_timeline]` is added before it when the timeline didn't already end its flow, so what's written under the new label doesn't run for everyone reaching the end.
    - **Add the portrait "..."** for an unknown mood: a new image portrait in the character's `.dch` file, written the way Dialogic writes it, then opened on its image path.
    - **Remove the translation id** of a `jump` ending with `#id:`.
    - **Close [tag]** for an unclosed BBCode tag, at the end of the line's text (before its `#id:`, and before a choice's `|` condition).
- Go to Definition (Ctrl+Click / F12) on much more than jumps and glossary words:
    - a character (speaker or `join`/`update`/`leave`, quoted names included) opens their `.dch` file;
    - a mood, `(happy)` or `[portrait=happy]`, opens that portrait in the character's `.dch` file;
    - a `res://` path opens the file;
    - an autoload opens its script (or scene); a member (`Global.apply_tint`, `{Global.hearts}`) opens it on its declaration line, and an enum value (`Global.State.IDLE`) on the value itself;
    - in a `.dch` file, a `res://` path opens the file and the `default_portrait` value goes to that portrait.
    - The whole name is underlined while holding Ctrl (quotes, spaces or the full path included), not only the word under the mouse.
- Go to Symbol in Workspace (Ctrl+T): every label of every timeline (with its timeline), every timeline and every character.
## [1.5.1]
- Ctrl+click (Go to Definition) on a glossary word in a timeline opens its glossary `.tres` file at that entry.
- New setting `dtlReader.translation.globeButton` for where the translation globe button shows:
    - `dialogic` (default): only on files with something to translate - timelines, characters (`.dch`), the glossaries listed in project.godot and Dialogic's translation CSVs.
    - `everywhere`: on every file (it asks what to translate).
    - `off`: never (the command stays in the Command Palette).
- Bug: the globe button showed on every `.tres` file, not only glossaries.
- Clear behavior with and without a Godot project (see the README's "With or without a Godot project"):
    - Without `project.godot`, translation is off entirely: no globe button, no translations at the end of the lines, no quick fix, no `#id:` hover, and the translation commands say the project is needed. (Before, translation mode could mark every line "not translated yet".)
    - Without `project.godot`, a timeline is on its own and autocomplete uses what it already contains instead of suggesting nothing: its speakers and joined characters, their `(mood)` tags, its `{variables}`, its audio channels and its `res://` paths.
    - Without `project.godot`, Find All References, Rename and the "N jumps here" link stay in the current timeline instead of reading every `.dtl` file of the folder.
- Bug: choosing to translate a timeline from the "What to translate" list did nothing. The list now shows every timeline of the project (with the characters and the glossaries), and picking one opens its Translation View.
## [1.5.0]
- Removed `while`: Dialogic has no `while` (nor `for`) - its condition event only knows `if`, `elif` and `else`, and a loop is a condition jumping back to a label. `while` is no longer highlighted as a keyword, indented as a block, listed in the outline or given suggestions; a `while` line is now shown as what Dialogic makes of it, text.
- Translation View for characters and glossaries, not only timelines:
    - From a `.dch` file, the globe button (or "DTL: Open Translation View") opens the **characters** translation view: every character's name and nicknames (Dialogic keeps them in one project-wide CSV), the character being edited first.
    - From a glossary `.tres` file, it opens that **glossary**'s translation view: each entry's name, alternatives, text and extra - the properties Dialogic exports.
    - From anywhere else, it asks what to translate (the characters or a glossary).
    - Saving writes into the right CSV (`dialogic_character_translations.csv`, the glossary's CSV) with the keys Dialogic uses (`Character/<id>/name`, `Glossary/<glossary id>/<entry id>/<property>`), adding the rows that are missing.
- In translation mode, glossary words are also recognized by their translated name and alternatives, like Dialogic does in a translated game.
- Expressions, following Dialogic's syntax, on `set`, `if` and `elif` lines:
    - `{variable}` suggestions without having to type the `{` - Dialogic variables (with their type) and autoload variables (`{Global.hearts}`).
    - After `set {variable} `: the operators `=`, `+=`, `-=`, `*=`, `/=`. After `=`: values fitting the variable (`true`/`false` for a bool, a random number `range(1, 10).pick_random()` for a number, `""` for a text).
    - After a value: comparisons (`==`, `!=`, `>`, `<`, `>=`, `<=`) and `and`/`or` in conditions, arithmetic (`+`, `-`, `*`, `/`, `%`) in set values - each re-opening the suggestions for the next value.
    - `not`, `true`, `false` where a value is expected, including right after a comparison.
## [1.4.0]
- Dialogic's own text effects and modifiers, inside dialogue, narration and choices:
    - Autocomplete after `[` (with Dialogic's commands, before the BBCode tags) and documentation on hover: `[pause=x]`, `[speed=x]`, `[lspeed=x]`, `[signal=arg]`, `[portrait=name]`, `[mood=name]`, `[extra_data=value]`, `[aa]`, `[ns]`, `[nrs]`, `[input]`, `[n]`, `[n+]` and conditional text `[if {condition} yes/no]`.
    - Values from the speaker: their portraits for `[portrait=`, their typing sound moods for `[mood=`, their LayeredPortrait layers for `[extra_data=set `.
    - Their own color, and the random selection modifier `<Hey!/Hello!/Hi!>` too.
    - An unknown `[portrait=...]` is reported like an unknown mood. Text effects are never reported as unclosed BBCode.
- Labels: Find All References (Shift+F12) on a label or a jump lists every jump to it, including `jump ThisTimeline/label` from other timelines. Rename (F2) renames the label and every jump to it, in every timeline, refusing names Dialogic would misread or that already exist. "N jumps here" above each label (setting `dtlReader.codeLens.labelReferences`) - "no jump here" also shows the labels nothing leads to.
- Glossary: the entries of the glossaries listed in project.godot are recognized in dialogue, narration and choices like Dialogic does (whole words, name and alternatives, case sensitivity):
    - The words get their glossary color with a dotted underline (setting `dtlReader.preview.glossary`).
    - Hovering one shows its title, text and extra info (translated in translation mode) and where it comes from.
    - Glossary words are suggested first while writing dialogue.
- Character names: the character hover shows the translations of their name and nicknames from Dialogic's character translation CSV.
## [1.3.1]
- Better autocomplete for `.dch` character files:
    - `custom_info` keys Dialogic uses (`style`, `sound_mood_default`, `sound_moods`) and every key of a typing sound mood (`sound_path`, `mode`, `pitch_base`, `pitch_variance`, `volume_base`, `volume_variance`, `skip_characters`), with documentation. The portrait key `sound_mood` too.
    - Values: the file's sound moods for `sound_mood`/`sound_mood_default`, the three modes (`0` INTERRUPT, `1` OVERLAP, `2` AWAIT) for `mode`, sound files and folders for `sound_path`.
    - Inside `portraits`, the moods your timelines use for this character but that the file doesn't define yet are suggested as complete portraits (with where they're used), plus a "New portrait" and a "New sound mood" snippet.
    - A complete character is suggested in an empty `.dch` file.
    - `export_overrides` values follow the `@export` variable's type (`"true"`, `"0.0"`, `"\"\""`...) or its default value.
    - Bug: keys set after the cursor in the same block were suggested again.
- Color picker: on `Color(...)` values in `.dch` files, and on `#hex` colors of BBCode tags (`[color=#ff0000]`, `[bgcolor=]`, `[pulse color=]`...) in timelines.
- README rewritten to describe everything DTL Reader can do, with a table of every setting and command.
## [1.3.0]
- BBCode preview: the text inside Godot BBCode tags shows their effect right in the editor, in timelines and in the Translation View:
    - `[b]`, `[i]`, `[u]`, `[s]`: bold, italic, underline, strikethrough.
    - `[color=...]`: the real color (Godot color names like `red`, `aqua`, `light_blue`, or `#hex`). `[bgcolor=...]`: a background. `[fgcolor=...]`: "redacted" (text hidden in that color).
    - `[outline_size]` + `[outline_color]`: an outline around the letters.
    - `[rainbow]`: a rainbow across the letters (using its `freq`, `sat` and `val`). `[fade]`: the letters fade out where Godot fades them (`start`, `length`).
    - Animated effects get a static stand-in: `[wave]` wavy underline, `[shake]` dotted underline with spaced letters, `[tornado]` dashed underline, `[pulse]` dimmed.
    - `[url]`: link color and underline. `[hint=...]`: dotted underline, with the hint on hover. `[img]res://...[/img]`: the image on hover. `[char=2665]`: shows the character (♥).
    - Tags combine and nest freely (`[b][i][rainbow][wave]...`): bold/italic/underlines add up, the innermost color or background wins, opacity multiplies.
    - Can be turned off with `dtlReader.preview.bbcodeEffects`.
## [1.2.2]
- Bug: a BBCode tag with parameters lost its color: `[shake level=1]...[/shake]`, `[color=red]...[/color]`, `[wave amp=50 freq=5]...[/wave]` and every other tag taking a value were colored like a plain `[option]` instead of like `[shake]...[/shake]`. They now get the effect color, with their parameters colored inside the tag (names, `=`, strings, numbers and `true`/`false`). Dialogic's own text effects without a closer (`[pause=1.5]`, `[speed=2]`...) are unchanged.
- Bug: a BBCode tag with parameters that is never closed (`[shake level=1]` without `[/shake]`) is now reported by the unclosed BBCode check too.
## [1.2.1]
- The Translation View can show several languages at once: every translatable line gets its original text and one editable line per language, so you can translate into several languages, or check the other translations, side by side.
- The languages are picked when opening the view (a multi-select list of every language in the CSV, plus "Other language..." for a new one), not in the settings. The last choice is remembered per workspace.
- A globe button in the Translation View's title bar changes its languages: the view is replaced in place (the old tab is kept only if it has unsaved edits).
- Saving writes the changed lines of every language at once. Lines left unchanged are never rewritten, so looking at another language is safe.
- Bug: the language picker could pre-select a language the project doesn't have (e.g. `fr` from the translation mode setting set for another project). Only the project's own languages are pre-selected now: its CSV's, or the ones last picked in this workspace.
- Bug: when project.godot doesn't set `translation/original_locale` (Godot leaves it out while it's at its default), the original language wasn't known, so it could be offered as a language to translate to. It's now taken from the CSV's first language column, which is always the original in Dialogic's CSVs.
## [1.2.0]
- Translation View: "DTL: Open Translation View" (or the globe button at the top right of a timeline) opens, beside the timeline, an editor listing every translatable line of the timeline with its original text and an editable line for the translation language. Type the translations there like in any file (search, multi-cursor, copy/paste...) and save with Ctrl+S: every changed translation is written into Dialogic's CSV at once.
    - Each block shows its CSV key, the timeline line and who says it (speaker, narration, choice, label, text input).
    - The original line is only a reference: editing it changes nothing. A line break in a translation is written `\n`.
    - Moving the cursor in the timeline scrolls the view to that line's block, and the other way round.
    - The view reloads when the timeline is saved or the CSV changes (unless it has unsaved edits).
    - If the translations can't be saved (no CSV yet, or the CSV has unsaved changes in an editor), the save fails with the reason and nothing is lost.
## [1.1.0]
- New setting `dtlReader.outline.style` to choose how the Outline view, breadcrumbs and Go to Symbol show a timeline:
    - `flow` (default): the flow of time. Each label is a section with its `if`/`elif`/`else`/`while` blocks and choices nested by indentation, and every `jump`/`return`/`[end_timeline]` says where it leads: back to an earlier line (a loop), ahead, to another timeline, or a runtime `{variable}` target. A label indented inside a choice or condition now stays inside it.
    - `indentation`: the timeline's structure by indentation only. Labels, blocks and choices are nested under the block they're indented in, and labels are plain entries rather than sections. No jumps.
    - `dialogic`: only the labels, like Dialogic organizes a timeline.
- `dtlReader.outline.showFlow` is replaced by `outline.style` (turning it off still gives the `dialogic` style if no style is chosen).
## [1.0.10]
- `.dch` files now use the same Dialogic icon as `.dtl` files.
- Settings (File > Preferences > Settings > Extensions > DTL Reader), in 4 sections:
    - General: `includeAddonAutoloads`, `outline.showFlow` (already there).
    - Autocomplete: `completion.dialogueWords` (word suggestions while writing dialogue, on/off) and `completion.bbcode` (`common`, `all` or `off`).
    - Diagnostics: every check has its own severity (`error`, `warning`, `information`, `hint` or `off` to hide it): unresolved jump, jump with a translation id, unknown character, unknown speaker, unknown mood, unknown variable, unclosed BBCode, missing translation, and the two `.dch` checks. The Problems view shows each diagnostic's setting name as its code.
    - Translation: `translation.language` and `translation.showInline`.
- Translation mode, to translate the timelines in the timelines themselves. Set `dtlReader.translation.language` (e.g. `fr`), or use "DTL: Select Translation Language":
    - Each translatable line (dialogue, narration, choice, label display name, text input, with its `#id:`) shows its translation at the end of the line, or "not translated yet".
    - "DTL: Translate Line" (Command Palette, right-click menu, or the lightbulb quick fix) asks for the translation, showing the original text, and writes it into Dialogic's translation CSV (`dialogic_timeline_translations.csv` or `dialogic_<timeline>_translation.csv`). It adds the language column or the line's row if they're missing.
    - "DTL: Go to Next Untranslated Line".
    - Untranslated lines are marked with a hint (`diagnostics.missingTranslation`).
    - Hovering a line's `#id:` shows its text in every language of the CSV, even without translation mode.
## [1.0.9]
- Bug: a label's translation id (`label choice A1 #id:cc3`) was read as part of its name, so `jump` suggested and inserted `choice A1 #id:cc3`. Like Dialogic, everything from `#id:` on is now ignored in a label, and colored as a translation id.
- A `jump` with a `#id:` is now an error: a jump isn't translatable, so Dialogic doesn't cut the id off and would look for a label named `choice A1 #id:cc3`.
- Support for Dialogic character files (`.dch`), as their own "Dialogic Character" language:
    - Syntax highlighting.
    - Autocomplete of the keys that make sense where the cursor is: the character's keys (`display_name`, `nicknames`, `color`, `default_portrait`, `portraits`...), a portrait's keys (`scene`, `export_overrides`, `scale`, `offset`, `mirror`, `ignore_char_scale`), and in `export_overrides` the `image` of the default portrait plus the `@export` variables of the portrait scene's script. Keys already set are not suggested again.
    - Autocomplete of values: the file's portraits for `default_portrait`, `.tscn` scenes for `scene`, images for `image` (written as Dialogic expects, `"\"res://...\""`), `true`/`false`, and default `Color(...)`/`Vector2(...)` values.
    - Hover documentation for every key, and for a portrait name (same as hovering the mood in a timeline).
    - Errors for a `default_portrait` that isn't one of the portraits, and a portrait `scene` that doesn't exist in the project.
## [1.0.8]
- Outline for `.dtl` files (Outline view, breadcrumbs, sticky scroll, Ctrl+Shift+O): one entry per `label`, with its display name or `##` documentation next to it. Each label also lists its flow, nested like the timeline: `if`/`elif`/`else`/`while` blocks, choices, and `jump`/`return`/`[end_timeline]`. The new `dtlReader.outline.showFlow` setting turns that off to only list the labels.
- Jumps to another timeline, `jump Timeline/label` and `jump Timeline/` (its start), as Dialogic allows. Timelines come from project.godot's `directories/dtl_directory`:
    - Autocomplete: `jump ` suggests this timeline's labels and the other timelines, `jump Timeline/` suggests that timeline's labels.
    - Ctrl+click on the timeline opens it, on the label goes to it.
    - Hover shows the other timeline's labels, and the label's `##` documentation.
- A `jump` to a missing label is now an error, not a warning: Dialogic prints "Label not found" at runtime and silently skips the jump. A missing timeline or a missing label in another timeline is an error too. A `jump {variable}` is never flagged, since Dialogic resolves it at runtime.
- Bug: `jump Timeline/label` was flagged as a missing label.
- Labels follow Dialogic's syntax: the name can contain spaces, and `label Name (Display Name)` is supported (colored, shown in hovers and the outline).
## [1.0.7]
- Bug: in DTL Dracula, autoload properties (e.g. `VnLibrary.Stat_dict`) had the same color as plain text; they're now orange. In DTL Godot-like they're a more visible blue.
- Autoload references inside `{}` (e.g. `{VnManager.current_vn_time}`) are now colored like everywhere else (autoload, then property, enum or value). Only real autoloads are colored this way, so Dialogic variable folders like `{chapter.value}` are unaffected. The DTL themes turn on VS Code's semantic highlighting for this.
- When project.godot is found, errors and warnings for things that don't exist in the project:
    - `join`/`update`/`leave` with an unknown character.
    - A dialogue line whose speaker is not a known character (a warning, since Dialogic then shows the whole line as narration).
    - A `(mood)` the character doesn't have.
    - A `{variable}` that is neither a Dialogic variable of project.godot nor an autoload, or an autoload member that doesn't exist (`{Global.nope}`).
    - Nothing is reported if project.godot has no character list / no variables list, and addon autoloads that aren't loaded are never reported.
- `##` comment lines directly above a `label` are its documentation: shown when hovering the label or a `jump` to it, and in the `jump` suggestions.
- Hover documentation for moods/portraits: which character it belongs to, whether it's the default portrait, its scene or image, non-default mirror/offset/scale, its LayeredPortrait layers, and the character's other moods.
- Hover documentation for LayeredPortrait layers in `extra_data="set Head/LeftEye"`: the node's type, its "Editor Description" from Godot, and its child layers.
## [1.0.6]
- Addition of hover documentation for Dialogic variables inside `{}`: shows the variable's default value and type (from project.godot), or the content of a variable group.
- Autocomplete and hover for autoloads now also work in `set` values and `while` conditions, e.g. `set {VnLibrary.current_vn_time} = VnLibrary.TimeId.CHAP2_R1`.
- Better colors for autoload references: the autoload, a nested enum (`TimeId`), a constant or enum value (`CHAP2_R1`), a property and a function all get their own color. `[if ...]` conditions of choices use them too.
- Bug: `==` inside `[if ...]` made the word before it colored as an attribute name.
- Path suggestions only show files that fit the command: audio files for `[voice path=""]` and `audio KIND ""`, images/videos for `[background arg=""]`, scenes for `[background scene=""]`, images for `[img]...[/img]` and fonts for `[font=...]`. `audio KIND ` now directly suggests the audio files instead of an empty `""`.
- Bug: accepting a path after typing part of it (e.g. `"res://ass`) duplicated the `res://` part.
- BBCode suggestions (still only inside dialogue, narration and choices): a bare `[` now shows Dialogic's commands first, then only the most common BBCode tags. The rest appear once a letter of their name is typed.
- Suggestions for Dialogic commands and BBCode tags now show a short description on the same row, so what each one does is visible directly in the list. The full documentation is still in the details panel (Ctrl+Space).
- Dialogic commands and BBCode tags now have different icons in the suggestion list (a lightning bolt for Dialogic events, the keyword icon for BBCode), so they can be told apart at a glance after `[`.
- Signal dictionary arguments (`arg="{"type":"dice","s":false}"`) are colored like JSON: keys, strings, numbers, booleans and punctuation, whether the inner quotes are escaped or not.
## [1.0.5]
- Addition of suggestion and documentation for autoload nodes: an autoload pointing at a `.tscn` scene now uses its root node's script.
- Addition of Godot variables (`var`, including `@export`/`@onready`), enums and constants to suggestion and documentation, for both autoload nodes and autoload scripts. `Global.State.` suggests the enum's values, and `{Global.property}` is suggested inside `{}` too. Multi-line function signatures are now supported.
- For path suggestions, `.import` and `.uid` files are no longer suggested.
- Addition of documentation and suggestion for all the BBCodes available in Godot's RichTextLabel (hover on `[tag]` or `[/tag]`, with a link to the Godot documentation). BBCodes are only suggested inside dialogue, narration and choices, `[/` suggests closing the tags still open on the line, and self-closing tags like `[br]` are no longer flagged as unclosed.
- Bug: far too many suggestions for autoloads. Inside a string or a function argument (e.g. `Global.has_achievement("intro`) every character and word of the file was suggested; now nothing is. `do` only suggests functions, and autoload names only pop up right after `do`/`if`/`elif`/`and`/`or`/`not` (typing a letter still suggests them anywhere). Autoloads declared by addons (e.g. Dialogic's own `Dialogic` singleton) are hidden unless the new `dtlReader.includeAddonAutoloads` setting is on. The unused `class_name` scanning was removed, since Dialogic can only reach autoloads.
- Bug: typing `.` (or a space, or `'`) while writing dialogue no longer opens a list of every word in the file. Word suggestions only show while typing a word; `.` only suggests after a variable or an autoload.
## [1.0.4]
- If no nicknames are given, make the nickname lines absent.
- Minor correction for theme colors.
## [1.0.3]
- Addition of suggestion and documentation for autoload script (functions only) used from Godot scripts.
## [1.0.2]
- Addition of suggestions for dialogic variables inside {}.
- Addition of documentation for characters using .dch file of the dialogic character (to push people to document their characters while working on a project).
## [1.0.1]
- Remove the Design Philosophy category and implement back both of them inside the editor for a more user friendly approach.
    - ' can also be used for strings and if the character name is in between "" or '' it needs to count it as a character.
    - To let characters with spaces or strange symbols have their names counted. Make the autocomplete smart enough to do it on its own.
## [1.0.0] - 2026-09-06
- Update the README for full release with description of all new features and updates all pictures using test room for it.
## [0.1.11] - 2026-09-05
- Bug: The extra_data set does not work, there is no suggestion after writing `[extra_data="set ]`.
- Test room updated to be more global.
## [0.1.10] - 2026-09-05
- Bug: `leave --All--` had lost its color - `keyword.control.command.dtl` (matched first) always won the tie for where `leave` starts, consuming just the word `leave` and leaving the old `^\s*leave\s+(--All--)` rule's line-start anchor unable to ever fire again. Rewritten as a lookbehind so it no longer needs that anchor.
- Bug: pressing Enter after `if`/`elif`/`else`/`while`/`- choice` didn't increase indentation - `while` was missing from `indentationRules.increaseIndentPattern` (only listed in the separate `onEnterRules`), and there was no `decreaseIndentPattern` at all, so `elif`/`else` never snapped back to their matching `if`'s indent. Both are now unified into one pattern (also tolerant of a trailing `# comment` after the colon), matching how Python blocks behave.
- **Emotion/mood autocomplete**: typing `John (` (as a dialogue speaker, or after `join`/`update`) now suggests that character's moods, read from their `.dch` file's `portraits` dictionary (resolved via `project.godot`'s `directories/dch_directory`). Moods backed by a LayeredPortrait `scene` additionally power `extra_data="set ..."` autocomplete, which walks that scene's `.tscn` node tree one path segment at a time (e.g. `set Body/` suggests `Body`'s children).
## [0.1.9] - 2026-09-05
- Autocomplete for `res://` resource paths: `[voice path="..."]`, `[background arg="..." scene="..."]`, and `audio KIND "..."` now suggest real files from the Godot project, read live from the project.godot folder (same refresh mechanism as character names).
- Mood/emotion highlighting: `join John (default) left`, `update John (sad) center`, and a dialogue speaker's `John (angry): ...` all color the `(mood)` tag with a new shared "emotion" scope.
- `extra_data="set Emotion/Happy"` now colors the `Emotion/Happy` part with that same emotion scope, so it visually matches the `(mood)` tags above - the literal `"set "` stays a dim string color.
- The bundled DTL Dark theme now styles the general VS Code UI (activity bar, sidebar, status bar, tabs, panels, buttons, lists, scrollbars, git decorations) instead of only the editor's text colors.
- Three new bundled themes, all following the same DTL scope structure as DTL Dark: **DTL Light** (Atom One Light-inspired), **DTL Dracula** (palette based on the Dracula theme, credited to Derek S.), and **DTL Godot-like** (inspired by the Godot 4 script editor's default look).
## [0.1.8] - 2026-09-04
- Bug: hovering an option that sits directly against `[` (e.g. `[fade` as the first inline option of join/update/leave) now shows its documentation instead of silently doing nothing.
- Bug: position keywords (`left`, `right`, `center`, `leftmost`, `rightmost`) now show hover documentation when used as join/update's position argument.
- Autocomplete for known attribute VALUES: `animation=` (join, update, leave) and `transition=` (background) now suggest their real option names (e.g. `"Bounce In"`), not just the attribute name itself. `move_trans=`/`move_ease=` (update) got the same treatment.
- README written.
## [0.1.7] - 2026-09-04
- Autocomplete and hover documentation for the `[...]` options bracket of join, update and leave (was previously unsupported, only the bracket-style commands like `[wait]` had it).
- Autocomplete and hover documentation for join/update's transform commands (`pos`, `size`, `rot`) typed between the character/position and the `[...]` bracket.
- Bug: accented characters (e.g. `Léa`) are now recognized as valid character names, both in syntax highlighting and in the extension's own line-detection logic.
- Bug: the choice color now stops right after the `|` instead of continuing into the conditions/`#id:` that follow.
- Bug: bracket commands (`[wait]`, `[signal ...]`, `[audio ...]`, `[voice ...]`, `[clear ...]`, `[background ...]`, `[style ...]`, `[text_input ...]`, `[end_timeline]`) now get their proper color when used inside dialogue, narration, or choice text, instead of falling back to the generic bracket color.
## [0.1.6] - 2026-09-04
- audio autocomplete should be personalized as kind can be found in project.godot.
## [0.1.5] - 2026-09-04
- BBCode balises highlight.
- Add documentation and suggestion for each of the possible entries for [] dialogic entries (hoover + autocomplete).
- Bug: after a dialogic command, like label, do, set, return, if, else, elif, default autocomplete like dialogue text should be shown. Currently only character are suggested which should only be for join, update and leave.
- Bug: Choices do not have default autocomplete like dialogue text but only character are suggested.
- Make in sort tabulation level is kept when typing enter.
- jump should have suggestion based on already written labels in the file.
## [0.1.4] - 2026-09-04
- Non stated character names as dialogue text.
- Markdown balises highlight. (temporary)
## [0.1.3] - 2026-09-04
- Vscode suggestion similar to txt for dialogue text.
- ctrl+click on the jump label moves toward the position of the label.
## [0.1.2] - 2026-09-03
- Add while to the commands.
- Documentation shown for dialogic commands.
- Recognize text_input command.
- Autocomplete working for commands and characters + specific join | leave and update have personalize autocomplete.
## [0.1.1] - 2026-09-03
- Suggestion of character names.
- Most of the balises missed are now highlighted.
- Bug correction.
## [0.1.0] - 2026-09-03
- Syntax highlight for the important commands.
