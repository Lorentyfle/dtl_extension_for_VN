# DTL Reader

[![Marketplace version](https://vsmarketplacebadges.dev/version-short/lorentyfle.dtl-reader.svg)](https://marketplace.visualstudio.com/items?itemName=lorentyfle.dtl-reader)
[![Installs](https://vsmarketplacebadges.dev/installs-short/lorentyfle.dtl-reader.svg)](https://marketplace.visualstudio.com/items?itemName=lorentyfle.dtl-reader)
[![CI](https://github.com/Lorentyfle/dtl_extension_for_VN/actions/workflows/ci.yml/badge.svg)](https://github.com/Lorentyfle/dtl_extension_for_VN/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Changelog](https://img.shields.io/badge/changelog-what's%20new-informational.svg)](CHANGELOG.md)

**VS Code language support for [Dialogic 2](https://github.com/dialogic-godot/dialogic): timelines (`.dtl`) and characters (`.dch`).**

Write your Dialogic timelines outside the Godot editor with syntax highlighting, context-aware autocomplete, documentation on hover, error checking against your Godot project with quick fixes, navigation, an outline, a live preview of BBCode effects, tools to translate your story - and play any timeline in Godot, from its start or from the line you're on.

**What's new:** every version's changes are in the [changelog](CHANGELOG.md), and each one's notes and `.vsix` are on the [releases page](https://github.com/Lorentyfle/dtl_extension_for_VN/releases).

![A short screen recording scrolling through a highlighted `.dtl` file, showing the DTL Dark theme in action.](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/what_dtl_looks_like.gif)

- [Features at a glance](#features-at-a-glance)
- [With or without a Godot project](#with-or-without-a-godot-project)
- [Writing timelines](#writing-timelines)
- [Characters, moods and portraits](#characters-moods-and-portraits)
- [Variables and autoloads](#variables-and-autoloads)
- [Custom events](#custom-events)
- [Teaching DTL Reader your addon's syntax](#teaching-dtl-reader-your-addons-syntax)
- [Text effects](#text-effects)
- [BBCode](#bbcode)
- [Glossary](#glossary)
- [Writing aids](#writing-aids)
- [Navigation and outline](#navigation-and-outline)
- [Error checking](#error-checking)
- [Translation](#translation)
- [Character files (.dch)](#character-files-dch)
- [Playing a timeline](#playing-a-timeline-beta)
- [Themes](#themes)
- [Settings](#settings)
- [Commands](#commands)
- [Getting started](#getting-started)

## Features at a glance

| | |
|---|---|
| **Highlighting** | Dialogue, narration, choices, every Dialogic event, `{variables}`, BBCode, translation ids, signal dictionaries, autoload references |
| **Autocomplete** | Events (your custom ones too), characters, moods, positions, animations, `res://` paths, labels and other timelines, `{variables}`, autoloads, text effects, BBCode tags, glossary words, whole blocks (choice, condition, loop...) |
| **Hover documentation** | Events and their parameters, text effects, BBCode tags, glossary words, characters (with their translated names), moods, LayeredPortrait layers, variables, autoload members, labels |
| **Navigation** | Ctrl+Click on a `jump`, a character, a mood, a `res://` path, an autoload member or a glossary word; Go to Symbol in Workspace (Ctrl+T) for labels, timelines and characters; Find All References and Rename for labels, jump counts above labels, Outline view in three styles |
| **Error checking** | Missing labels and timelines, unknown characters, moods and variables, unclosed BBCode tags, events that never run, unused characters and portraits - each one configurable, most with a quick fix |
| **Play in Godot** | Run the timeline in your game with one click - or from the cursor's line - like Dialogic's own play buttons |
| **BBCode preview** | `[color]`, `[rainbow]`, `[fade]`, `[b][i]`... show their effect right in the editor, in any combination |
| **Translation** | Translations next to the original text, a side-by-side Translation View for one or several languages, written into Dialogic's CSV |
| **Character files** | `.dch` highlighting, autocomplete of every key and value Dialogic uses, color picker, portraits suggested from your timelines |
| **Themes** | Seven themes made for timelines, from Godot-like to hacker green, warm and high contrast |

Everything is read live from your Godot project (`project.godot`, `.dch`, `.tscn`, `.gd` and the translation CSVs), and updates as soon as those files change.

## With or without a Godot project

DTL Reader works in two ways, depending on whether it finds your Godot project's `project.godot` in the opened folder:

| | With `project.godot` | Without - each file on its own |
|---|---|---|
| Highlighting, themes, BBCode preview, outline | yes | yes |
| Events, parameters, BBCode, text effects: autocomplete and documentation | yes | yes |
| Characters, moods, `{variables}`, audio channels, `res://` paths | the project's (with their documentation) | the ones the timeline already uses |
| Labels: jumps, Ctrl+Click, references, rename | every timeline, including `jump Timeline/label` | inside the timeline |
| Ctrl+Click on characters, moods, `res://` paths | yes | - |
| Autoloads (`do Global.foo()`...) | yes | - |
| Glossary colors and hovers | yes | - |
| Error checking | everything | missing labels and unclosed BBCode (nothing to check the rest against) |
| Translation (mode, Translation View, hovers) | yes | - (it needs the project's CSV files) |
| Custom events, unused characters and portraits, Play in Godot | yes | - |
| `.dch` files | everything | keys, values and documentation of the file itself |

Open the folder containing `project.godot` (or a parent folder of it) to get everything.

## Writing timelines

Suggestions appear where they make sense, and only there - no list pops up while you write a sentence:

- **Events** at the start of a line (`join`, `jump`, `set`, `if`...) and **bracket events** after `[` (`[wait]`, `[signal]`, `[background]`...), each with a short description in the list.
- **Event parameters** inside brackets, and their **values** when they're known: animations (`Bounce In`, `Slide To Left`...), transitions, easing, `move_trans`...
- **Characters** after `join`/`update`/`leave` and at the start of a dialogue line. Names with spaces are quoted automatically (`"John Smith"`).
- **Positions and transforms**: `left`, `center`..., `pos=`, `size=`, `rot=`.
- **Audio channels** after `audio`, from your Dialogic audio settings.
- **`res://` paths**, filtered to what each command accepts: audio files for `[voice path=""]` and `audio music ""`, images and videos for `[background arg=""]`, scenes for `[background scene=""]`, images for `[img]`, fonts for `[font=]`. Godot's `.import` and `.uid` files are never suggested.
- **Labels** after `jump`, **other timelines** (`jump chapter2/`), then that timeline's labels.
- **Words already used** in the timeline while you write dialogue (can be turned off).
- **Whole blocks** on an empty line, with the events: `choice` (two choices and what follows each), `if` (if / else, or if / elif / else), `loop` (a label and a condition jumping back to it - Dialogic has no `while`), `scene` (join, a line, leave) and `text_input` (a question and a check of the answer). Their character placeholders list your characters.

![DTL autocomplete](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/demo_autocomplete.gif)

Hover any event, parameter or position to read its documentation. Indentation follows `if`/`elif`/`else` blocks and choices when you press Enter.

## Characters, moods and portraits

- **Moods**: typing `Laripo (` - as a speaker, or after `join`/`update` - suggests that character's portraits, read from their `.dch` file.
- **LayeredPortrait**: `[extra_data="set ..."]` suggests the layers of the portrait scene, one level at a time (`set Head/` lists `Head`'s children).
- **Hover a character** to see their display name in their color, nicknames and description.
- **Hover a mood** to see whether it's the default portrait, its scene or image, its layers, and the character's other moods.
- **Hover a layer** in `extra_data` to see its node type and the **Editor Description** you wrote on that node in Godot.

![Character moods](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/demo_dtl.gif)

## Variables and autoloads

- **Dialogic variables**: `{` suggests the variables of your project, folder by folder (`{chapter.` lists `chapter`'s variables). Hover one to see its default value and type.
- **Expressions** on `set`, `if` and `elif` lines follow Dialogic's syntax, with a short list where a value starts: after `if`, `elif`, `and`/`or` or a comparison, `{}`, the autoloads, `true`, `false` and `not`; after `set`, `{}` and the autoloads (`{VnManager.current_vn_time}`). Picking `{}` opens the variables inside it, folder by folder (`{_tmp_var.random_var.rdm_var1}`). `set {x} ` suggests `=`, `+=`, `-=`, `*=`, `/=`, then values fitting the variable (`true`/`false`, a random number...), and after a value come the comparisons and `and`/`or` (or `+ - * / %` in a `set`).
- **Autoloads** (scripts and scenes from Project Settings > Autoload) after `do`, `if`, `elif`, in `set` values and inside `{}`: their functions, variables, constants and enums (`VnLibrary.TimeId.CHAP2_R1`), with the `##` documentation comments of your GDScript code on hover. `do` only suggests functions, since it can only call one.
- Autoloads, enums, constants and properties each get their own color, inside `{}` too.
- Autoloads from addons (like Dialogic's own `Dialogic`) are hidden by default, as they expose hundreds of members - see `dtlReader.includeAddonAutoloads`.
- An autoload may be written as a path or as a uid (`Name="*uid://..."`). Its enums are read however they are written (`enum Name {` or `{` on the next line), and so is an alias of another script's enum (`const LightSource = LightInventory.LightSource`).

![Suggestions on set and if lines: {} opening the variables folder by folder, then an autoload's members, with their documentation on hover](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/expressions.gif)

## Custom events

The events you add to Dialogic yourself (scripts extending `DialogicEvent` in Dialogic's extensions folder, `res://addons/dialogic_additions/` by default) work like the built-in ones:

- `[` suggests them, and `[screen_shake ` suggests their parameters;
- hovering shows the event's `event_name` and `event_description`, and for each parameter the `##` comment of the property it sets, its type and its default;
- a `bool` parameter suggests `true` / `false`, the `suggestions` of `get_shortcode_parameters()` are suggested as values, and a file parameter (`"ext_file": true`, or a `ValueType.FILE` field) suggests the project's files, filtered by its `file_filter`;
- their names get their own colour (`dtlReader.customEvents.*`), so they stand out from Dialogic's events.

```gdscript
## How strong the shake is.
@export var strength: float = 1.0

func get_shortcode() -> String:
	return "screen_shake"

func get_shortcode_parameters() -> Dictionary:
	return {
		"strength": {"property": "strength", "default": 1.0},
	}
```

### A list of the ids your events use

Many custom events take an id: an item, an achievement, a background. A JSON file can list the valid ones, so a typo is caught before you play:

```json
{
  "values": { "give_item.item": ["key", "map", "lantern"], "achievement.name": ["first_night"] },
  "titles": { "give_item.item": { "key": "The rusty key" } }
}
```

- Its path is `ids_file` in project.godot's `[dialogic]` section (`res://dialogic/ids.json` when it isn't set). A tool of yours can write it.
- `[give_item item="` then suggests those ids, with their title beside them.
- An id not in the list gets a warning (`dtlReader.diagnostics.unknownId`), with quick fixes: **Change to** the closest id, or **Add** it to the file.

## Teaching DTL Reader your addon's syntax

Most custom events are plain `[shortcodes]`, and DTL Reader reads them from their script, with nothing to add. Some addons go further: an event with a line of its own, `##` notes their tools read. A small `dtl_syntax.json` next to the addon (`res://addons/<addon>/dtl_syntax.json`), or next to a Dialogic extension in any subfolder of the extensions folder (`res://addons/dialogic_additions/<extension>/dtl_syntax.json`, or wherever `dialogic/extensions_folder` points), tells the reader how to read those. Every part is optional:

| Part | What it is for |
|---|---|
| `events` | An event that reads its own line instead of a `[shortcode]`, and the role of a shortcode's parameters |
| `roles` | Kinds of values of your own, with a colour |
| `comment_tags` | `## @tag` lines your tools read, including blocks with a start and an end |
| `text_tags` | Your own tags inside dialogue that aren't BBCode (no closing tag needed) |
| `deadbranch` | What the dead-branch check should know about your game |

### Events with a line of their own

A custom event doesn't have to be a `[shortcode]`. Say your sound-effect event reads `sfx ui click [volume="0.8"]`. It describes that line in its script's documentation, and DTL Reader colours, suggests, documents and checks it like a built-in event, and never takes it for dialogue:

```gdscript
## Plays a sound effect.
## @dtl_line sfx {bus} {sound} [options]
## @dtl_role bus kind
## @dtl_role sound id
```

- The parts (`{bus}`, `{sound}`, `{name?}` when optional) are named after keys of `get_shortcode_parameters()` when it has them, so their docs, defaults and suggested values are reused. The other parameters go in `[options]`.
- A **role** colours a part like the same kind of thing in Dialogic's own events, in your theme: `command`, `kind` (like `audio`'s channel), `id`, `character`, `portrait`, `path`, `label`, `variable`, `string`, `number`, `bool`, `option`, `tag`.
- Suggestions follow the role: an `id` gets the ids file's `sfx.sound` list, a `character` the project's characters, a `label` the timeline's labels, a `variable` the variables. `## @dtl_values sound ids:sounds` picks another source.
- Checks: an unknown id, an unknown character, a missing part.

The same can be written in `dtl_syntax.json` (it wins over the script). The JSON can also give roles to an ordinary shortcode's parameters, and add roles of your own with a colour:

```json
{
  "events": {
    "sfx": { "line": "sfx {bus} {sound} [options]", "roles": { "bus": "kind", "sound": "id" },
             "docs": { "sound": "The sound's id." } },
    "give_item": { "roles": { "item": "id", "to": "character" } }
  },
  "roles": { "quest": { "color": "#E5A04B", "like": "id" } }
}
```

A role of your own uses its `color` (the `dtlReader.roles` setting can change it), else the colour of the built-in role it is `like`. A description can't take over one of Dialogic's own keywords (`audio`, `set`...).

### Your own `##` tags

Dialogic skips every line starting with `#`, so tools often keep their notes there: where a chapter starts, a part to hide from a summary, which variables a scene sets. Declare them under `comment_tags`, and DTL Reader colours them, suggests them after `## @`, documents them on hover, and checks them:

```json
"comment_tags": {
  "chapter":   { "doc": "A new chapter starts at this label.", "above": ["label"],
                 "args": [{ "name": "number", "role": "number" }, { "name": "title", "role": "string", "rest": true }] },
  "flashback": { "doc": "A memory scene.", "block": "end_flashback",
                 "show": { "fold": true, "outline": true, "faded": true } },
  "sets":      { "doc": "This scene may set the variable.", "args": [{ "name": "variable", "role": "variable" }] }
}
```

A block's end tag can be written either way: `## @end_flashback` or `## @endflashback` both close `## @flashback`, whichever one `"block"` names (unless the other spelling is a tag of its own).

```
## @chapter 2 The city
label city_gates (City gates)
## @flashback
Ada: I remember this street...
## @end_flashback
```

| Field | Meaning |
|---|---|
| `args` | Its arguments, separated by spaces: `name`, `role` (coloured and checked like that role: a `variable` must exist, a `number` must be one), `optional`, `rest` (the rest of the line), `after` (a word that comes first, like `=`), `doc` |
| `above` | What the line below it must be: `label`, `if`, `elif`, `else`, `choice`, `event`, `text` or `any`. A blank line ends a comment block. A `##` right after an `if` / `elif` / `else` line, indented, belongs to that branch |
| `inside` | It only makes sense inside an open block of that tag |
| `block` | It opens a block, closed by this end tag (`@end_flashback`). `unclosed` says what a block left open means: `error` (the default), `until_next` (it runs to the next one at its indentation, or the end of the file) or `attached` (it covers the line below: a label's section, an if or choice block) |
| `show` | How a block looks: `fold`, `outline`, `gutter` (its colour), `background`, `faded`, `style`, `bar: false` |

**Blocks** fold, show in the outline (nested as written), and get a bracket in the gutter beside their lines. Each nesting level has its own lane and line style (`dtlReader.blockBarStyle`). A block on its own has your theme's tag colour, and nested ones get one colour per tag. Its closing line says what it closes (`◂ @flashback (line 3)`). `dtlReader.commentTags` changes a tag's look, `dtlReader.blockArgumentsInBarColor` colours its arguments like its bar, and `dtlReader.blockBars` turns the bars off.

**Starting one:** **DTL Reader: Create a dtl_syntax.json** writes a starter with an example of each part, in the folder you pick (an addon's, a Dialogic extension's, or a new one). The quick fix of an undescribed `## @tag` does the same.

DTL Reader has one tag of its own: `## @not_dead`, for the dead-branch check (see [Error checking](#error-checking)).

### Your own tags inside dialogue

If your game adds its own tags inside text that have no closing tag, like `Ada: The key[clue] was here.`, list them, so they aren't reported as unclosed BBCode:

```json
"text_tags": { "clue": { "doc": "Marks a clue the player can write down." } }
```

The text effects your own Dialogic indexers register (`_get_text_effects()`, `_get_text_modifiers()`) and your `RichTextEffect` scripts are found by themselves. The `dtlReader.textTags` setting lists more.

### What the dead-branch check should know

```json
"deadbranch": { "external": ["debug"], "ignore_writers": ["res://tools/flag_editor.gd"], "saves_from_old_versions": false }
```

- `external`: folders of variables that something outside the timelines can set at any time (a debug panel): they can hold anything.
- `ignore_writers`: scripts whose writes don't count (tools, or scripts that only build names inside their own folder).
- `saves_from_old_versions`: `true` when players may load a save made with an older version of your game, which can hold values no current line writes.

## Text effects

Dialogic's own commands inside text - what happens when the reveal reaches them - are suggested after `[` and documented on hover:

| | |
|---|---|
| `[pause=x]` `[speed=x]` `[lspeed=x]` | pause, change the reveal speed or the letter speed |
| `[portrait=name]` `[mood=name]` `[extra_data=value]` | change the speaker's portrait, typing sound mood or portrait data mid-sentence - the values are suggested from the speaker |
| `[signal=arg]` | emit `Dialogic.text_signal` at that exact moment |
| `[aa]` `[ns]` `[input]` | auto-advance, no skipping, wait for input |
| `[n]` `[n+]` | start a new text box (or continue in it) |
| `[if {condition} yes/no]` | conditional text |
| `<Hey!/Hello!/Hi!>` | random selection |

An unknown `[portrait=...]` is reported like an unknown mood.

## BBCode

- **Autocomplete**: `[` inside dialogue, narration and choices suggests Dialogic's commands first, then the most used Godot BBCode tags (the others appear as you type). `[/` suggests closing the tags still open on the line.
- **Documentation** of every Godot BBCode tag on hover, with a link to Godot's documentation.
- **Preview**: the text inside the tags shows what they do:

| Tag | In the editor |
|---|---|
| `[b]` `[i]` `[u]` `[s]` | bold, italic, underline, strikethrough |
| `[color=red]` `[color=#ff00ff80]` | the real color (Godot color names or hex) |
| `[bgcolor=]` / `[fgcolor=]` | a background / hidden text ("redacted") |
| `[outline_size]` + `[outline_color]` | an outline |
| `[rainbow]` / `[fade]` | a rainbow / letters fading out, following their parameters |
| `[wave]` `[shake]` `[tornado]` `[pulse]` | a stand-in for the animation: wavy, dotted or dashed underline, dimmed |
| `[url]` / `[hint=]` / `[img]` | a link / the hint on hover / the image on hover |
| `[char=2665]` | the character itself (♥) |

Tags can be nested and combined in any way (`[b][i][rainbow][wave]...`). Hex colors get a **color picker**.

![BBCode effects shown in the editor: red text, a wavy underline, rainbow letters, bold italic, an outline, letters fading away, a hint and a heart character](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/bbcode_preview.png)

## Glossary

The words of your Dialogic glossaries (listed in Dialogic's Glossary settings) are recognized in dialogue, narration and choices, the way Dialogic finds them in the game: whole words, the entry's name and alternatives, with its case sensitivity - and their translated forms in translation mode. They get their glossary color with a dotted underline, hovering one shows its title, text and extra info - translated in translation mode - and Ctrl+click opens its entry in the glossary file. Glossary words are also suggested first while writing dialogue.

![A glossary word colored in the text, its entry shown on hover, and Ctrl+Click opening it in the glossary file](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/glossary.gif)

### Glossary files

The glossary files `project.godot` lists (`dialogic/glossary/glossary_files`) open as **Dialogic Glossary**, but only when the file really is a DialogicGlossary resource (`script_class="DialogicGlossary"`, or Dialogic's `glossary_resource.gd` as its script). Any other `.tres` is left to the Godot extension.

- **Colours:** the DTL palette, like `.dch` files.
  - Each entry's name, and the alternatives pointing to it, is shown in the entry's own colour, like in a timeline.
  - `"color": Color(...)` gets a colour swatch and the colour picker.
- **Hover:** what each field means (`name`, `alternatives`, `title`, `text`, `extra`, `color`, `case_sensitive`, `enabled`, `_translation_id`, `regex_options`) and each resource property (`entries`, `enabled`, `_translation_id`, `_translation_keys`). Hovering an entry's name shows it as the game would: its title in its colour, its text and its other words.
- **Suggestions:** inside an entry, the fields it doesn't have yet.
- **Translation id:** with translations on, an entry without a translation id gets a warning and a quick fix (see [Error checking](#error-checking)).

To keep the language another extension gives `.tres` files instead, turn off `dtlReader.glossary.ownLanguage`, then reopen the file. Its colour swatches, entry colours, hover and the translation check stay.

## Writing aids

- **Word count**, beside Ln/Col: the words the player reads in the timeline and the lines shown in the game, like a word processor's count. Only what is shown counts: dialogue, narration and choice texts, without speaker names, commands, comments, BBCode, text effects or `#id`; a `{variable}` is one word; each letter of Chinese, Japanese or Korean is one word. Select some lines for "x of y words". In translation mode, it counts the chosen language's text (and says how many lines aren't translated yet). Hover it for the details: lines and words per kind, text boxes (`[n]` starts a new one), characters, reading time (in hours and minutes), words per speaker. Click it to compare the languages of your translations (pick one for its details), to switch to the **whole game** (the timelines you choose, `dtlReader.wordCountTimelines`) or to **selected .dtl** (a few timelines ticked just for a quick check, not saved: the whole game's list stays as it is), and to choose characters whose lines count as narration (`dtlReader.narratorCharacters`).
- **Regions**, like Godot's `#region`: wrap any part of a timeline to fold it and find it in the outline. Both spellings work, and Dialogic skips both like any comment:

  ```
  ## @region Market day            #region Market day
  ...                              ...
  ## @end_region                   #endregion
  ```

  - A region folds, shows in the outline (regions inside regions are nested), and gets the bracket in the gutter.
  - `## @` suggests `region`, and inside a region `end_region Market day`, with the name already filled in (after `#`, press Ctrl+Space for `region` / `endregion`).
  - Any closing spelling works: `end_region` or `endregion`, after `## @` or `#`.
  - The name on the closing line is optional; when it's there, it must be the open region's. A region left open, or a closing line with no region open, gets a warning (`dtlReader.diagnostics.regionBlock`).
  - Watch out: Dialogic turns every `#` line into a comment event. A region line between an `if` block and its `elif` / `else` cuts them apart, and the `else` would then run even after the `if` ran. DTL Reader points it out.
  - An addon can declare its own `region` (in its `dtl_syntax.json`): its rules then apply to `## @region`, while `#region` / `#endregion` stay the built-in reading aid.
- **Comment markers**: `# TODO`, `FIXME`, `NOTE`... are coloured like in Godot's script editor (critical in red, warning in yellow, notice in green), with a mark in the scrollbar to find what's left to change.

## Navigation and outline

- **Ctrl+Click** (or F12) to open what a name refers to:
  - a `jump` target: its label - `jump OtherTimeline/label` opens the other timeline;
  - a character (speaker or `join`/`update`/`leave`): their `.dch` file;
  - a mood - `(happy)` or `[portrait=happy]`: that portrait in the character's `.dch` file;
  - a `res://` path: the file;
  - an autoload (`Global`, `Global.apply_tint`, `Global.State.IDLE`, also inside `{}`): its script, on that member's line;
  - a glossary word: its glossary entry.
  In a `.dch` file, Ctrl+Click a `res://` path, or the `default_portrait` value to go to that portrait.
- **Go to Symbol in Workspace** (Ctrl+T) finds any label of any timeline, a timeline, or a character.
- **Find All References** (Shift+F12) on a label or a jump lists every jump to it, in every timeline. **Rename** (F2) renames a label and every jump to it at once.
- Above each label, **"N jumps here"** (click to list them) - or "no jump here" for the labels nothing leads to.
- **Document a label** with `##` comment lines right above it: the documentation shows when hovering the label or a `jump` to it, and in the `jump` suggestions.
- **Outline** view, breadcrumbs and Go to Symbol (Ctrl+Shift+O), in three styles (`dtlReader.outline.style`):
  - `flow` - the flow of time: each label with its conditions, choices and jumps, each jump saying where it leads (back, ahead, another timeline);
  - `indentation` - the structure by indentation only;
  - `dialogic` - only the labels.

![Navigation and diagnostics](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/navigation_and_warnings.gif)

## Error checking

Checked against your Godot project as you type. Each check can be set to error, warning, information, hint or hidden (**DTL Reader > Diagnostics**), and the Problems view shows which setting controls each one.

| Check | Default |
|---|---|
| `jump` to a label or timeline that doesn't exist (Dialogic would skip it) | error |
| `jump` ending with a `#id:` (Dialogic would search for a label including it) | error |
| `join`/`update`/`leave` with an unknown character | error |
| `Name: text` whose speaker isn't a character (in the game, Dialogic makes a temporary character of that name, with no portrait or colour) | warning |
| A `(mood)` the character doesn't have | error |
| A `{variable}` that is neither a Dialogic variable nor an autoload member | error |
| A BBCode tag without its closing tag | warning |
| A line not translated yet (in translation mode) | hint |
| `.dch`: a default portrait or a portrait scene that doesn't exist | error |
| `.dch`: text Godot can't read (`str_to_var()` gives nothing: the character doesn't load), or a word or type it doesn't know | error |
| `.dch`: a file an export override names that doesn't exist | error |
| `.dch`: an export override that isn't text, names no `@export` variable of the portrait's scene, or whose value can't be that variable's type | warning |
| `.dch`: a `style` that isn't one of the project's, a `sound_mood` that isn't one of the character's | warning |
| Events that never run: after an `[end_timeline]`, `jump` or `return`, until the next label a jump leads to - or, inside a block, until the block ends (shown faded) | hint |
| A label nothing leads to: no `jump` to it in any timeline, no script naming it (`Dialogic.start("chapter1", "intro")`), and the timeline stops right before it | warning |
| **Text Dialogic reads as an event**, because of how the line starts (Dialogic only looks at the start, case-sensitive, with no word boundary): `settle down.` is a `set`, `done.` a `do`, `elsewhere` an `else`, `dorian: hi` a `do`, a lone `- Hello, she said.` a choice, `#1 fan` a comment that is never shown | error |
| A `#` in the middle of a command line (only a line *starting* with `#` is a comment: the rest is part of the event and breaks it) | error |
| A shortcode value without quotes, `time=1.5` (Dialogic only reads `time="1.5"` and silently ignores it) | error |
| An `if` / `elif` / `else` with nothing under it (an empty choice option is fine) | warning |
| An `elif` / `else` that isn't part of an if chain: a text or comment line before it ends the chain, so an `else` runs every time and an `elif` acts as a plain `if` - or it comes after an `else` and never runs | error |
| A line indented under a line that opens no block, or by two levels | warning |
| An indent unlike the timeline's first one (tabs and spaces mixed: Dialogic counts levels by length) | warning |
| The same label twice in a timeline (jumps reach the first only) | error |
| The same `#id:` on two lines (both get the same translation) | error |
| A bracket event Dialogic doesn't see as finished: no closing `]`, or `] #id:…` in a Dialogic that isn't patched for it (read from the project's `addons/dialogic/Resources/event.gd`) - the lines after it are glued into it | error |
| `[name key="..."]` that is no event of the project (shown as text) / a parameter a bracket event doesn't have (ignored) | warning |
| A line event missing a part (`sfx ui` without its sound) | error |
| **An expression that fails in the game** (Dialogic replaces each innermost `{...}` by its value, then Godot's Expression runs): a syntax error, a single `=`, a missing `and` / `or`, a variable written without braces, an autoload member that doesn't exist, a bool or a text in arithmetic (`{1+{a bool}}`), braces left for Godot (`{{x}} == 1`), braces nested more than one level in a text. In a text or a `do` argument (`badExpression`), an `if` / `elif` / `[if]` (`badCondition`) | error |
| A `set` that sets nothing: `==`, no value, an unquoted text (read as an expression), `+=` on a bool, `-=` on a text, `+=` on a text with anything but a "text" | error |
| An `if :` with no condition (Dialogic treats it as true) | warning |
| `range(0, 1)` and other ranges of one value | hint |
| `do Autoload.function()` that doesn't exist, or with the wrong number of arguments | error |
| `[text_input var=]` naming no variable (Dialogic refuses to set it) | error |
| A portrait animation the project's Dialogic doesn't have, a style it doesn't list, a `res://` file that doesn't exist | warning |
| With translations on, a glossary entry (or glossary) without a translation id: Dialogic never translates it | warning |
| `.dch`: a character no timeline uses | hint |
| `.dch`: a portrait no timeline uses, other than the default one (shown faded) | hint |
| A `## @tag` no addon declares (only when some addon declares comment tags) | warning |
| A `## @tag` while no `dtl_syntax.json` describes any tag (its quick fix creates a starter one) | hint |
| A block tag never closed (when it must be), or an end tag closing nothing | error |
| A comment tag above the wrong kind of line, or outside its block; a `#` line that cuts an `elif` / `else` off from its `if` | warning |
| A region left open, a closing line naming another region, or one with no region open | warning |
| A comment tag's arguments: missing, too many, not a number, an unknown variable | error |
| A line that needs a translation key (the kind of line its `above` names) has none | hint |
| **`deadBranch`**: an `if` / `elif` / `else` / choice no value can reach, counted over every write of the whole project (timelines, scripts, scenes, resources, mods, in any order). Anything the reader doesn't fully understand makes a variable "anything possible", never flagged; a script building variable names makes every variable so (list it in `deadbranch.ignore_writers` if it is a tool). Each hit lists its proof, with links. Faded like unreachable code. `## @not_dead` above the line silences it. Run **DTL Reader: Dead branch report** and judge its hits before turning it on | off |

Nothing is reported about characters, variables or timelines when your project doesn't declare them. A `jump {variable}` could lead to any label, so labels aren't reported in a timeline it may jump to.

**Quick fixes** (the lightbulb, or Ctrl+.):

| Problem | Fixes |
|---|---|
| A misspelled label, timeline, character, mood, `{variable}`, `default_portrait` or portrait scene | **Change to "..."** - the closest existing names (a swapped letter or a wrong case counts as a typo) |
| An unknown character | **Add the character to project.godot** - registered in Dialogic's character directory, with a new `Name.dch` file (its portrait is the mood the line gives them, if any), in the folder you pick - or the existing `Name.dch` if the project already has one |
| An unknown `{variable}` | **Add the variable to project.godot** - in Dialogic's variables, creating its folders (`{chapter1.met_john}`), as any of Dialogic's types: a text (`""`), a whole number (`0`), a decimal number (`0.0`) or a bool (`false`). The type fitting how the line uses it comes first |
| `jump` to a missing label | **Create "label ..."** at the end of the timeline it points to, after an `[end_timeline]` if the timeline didn't end there |
| A `(mood)` the character doesn't have | **Add the portrait** to the character's `.dch` file, then opens it on the new portrait's image path |
| A `jump` with a `#id:` | **Remove the translation id** |
| An unclosed BBCode tag | **Close [tag]** at the end of the line's text (before the `#id:` and a choice's condition) |
| Text read as an event | **Capitalize the first letter**, **Quote the speaker name** (`"dorian": hi`), or for a dialogue dash **Use "–"** / **"—"** |
| A `#` in the middle of a command | **Move the comment to its own line above** (into the block, for an `elif`, so the if / elif chain stays whole) |
| A shortcode value without quotes | **Add the quotes** |
| A glossary entry without a translation id | **Give it a translation id**, the way Dialogic does (project.godot's `dialogic/translation/id_counter` + 1, in hex) - close Godot first; Dialogic's Update translations then adds its CSV rows |

For a new character, the folders most likely to fit come first, each saying why:

1. a character folder named like the timeline's folder (`timelines/chapter2/market.dtl` suggests `characters/chapter2/`);
2. the folder of the characters this timeline already uses - a new character usually belongs with the scene's cast;
3. the project's other character folders, the most used first;
4. with no character yet, a `characters` folder beside your timelines folder, or the timeline's own folder.

Press Enter for the first one, or pick **Other folder...** for any folder of the project. The file is always named after the character, since Dialogic uses the file name as the character's identifier.

The fixes adding to project.godot save it right away - unless it's open with unsaved changes of your own, which are then left for you to save. If the Godot editor is open, reload the project there afterwards (**Project > Reload Current Project**), so Godot doesn't write its older settings over them.

![Quick fixes: a misspelled jump corrected, and an unknown character added to project.godot in the chosen folder](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/quick_fixes.gif)

## Translation

DTL Reader works with the translation CSV files Dialogic generates (**Update CSV files** in Dialogic's Translation settings), so translation needs the Godot project. After adding a new language, open Godot and click **Collect translation** so the game can use it.

- **Hover a line's `#id:`** to see it in every language. Hover a character to see their translated names, and a glossary word in translation mode to see its translated entry.
- **Translation View** - **DTL: Open Translation View**, or the globe button at the top right of a timeline, a character (`.dch`) or a glossary (`.tres`): for a timeline, the whole timeline as a translation sheet beside it, with each line's original text and an editable line for each language you pick (one or several, to translate or to compare). Type freely, then save with **Ctrl+S** to write every change into the CSV. Both editors scroll together; the view's own globe button changes its languages. From a `.dch` file it lists every character's name and nicknames, from a glossary every entry's name, alternatives, text and extra; from anywhere else, it asks what to translate - the characters, a glossary or any timeline.
- **Update translations** - **DTL Reader: Update translations** (or the word count menu) does what Dialogic's **Update translations** button does, with Dialogic's own settings: a ` #id:` after each translatable line that has none (nothing else in the timeline changes, where Dialogic rewrites the whole file), the ids of the glossaries and their entries (with Dialogic's lookup entries for translated names) and of the characters, the CSV files of timelines, glossaries and character names rebuilt the same way (rows of lines that no longer exist are dropped, like Dialogic drops them), and the id counter in `project.godot`. A preview lists every change (each new id by line, each dropped row and whether it had translations) before you confirm. Close Godot first. When the translation settings changed since the last update, Dialogic erases every translation CSV and id and rebuilds them: the reader leaves that to Dialogic's button, unless `dtlReader.translation.dialogicLike` is on (then it does the same, the old CSVs going to the recycle bin; it also empties `dialogic/translation/locales`, as Dialogic does).
- **Translation mode** - set `dtlReader.translation.language` (or run **DTL: Select Translation Language**): each translatable line shows its translation at its end, untranslated lines are marked, **DTL: Translate Line** (lightbulb or right-click) translates the current line, and **DTL: Go to Next Untranslated Line** finds the next one.

![The Translation View opened with the globe button, a translation typed and saved into the CSV with Ctrl+S](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/translation_view.gif)

## Character files (.dch)

Dialogic character files get their own support:

- **Highlighting** of keys, strings, numbers and Godot values (`Color(...)`, `Vector2(...)`).
- **Autocomplete of the keys** Dialogic uses at each level: the character (`display_name`, `nicknames`, `color`, `default_portrait`...), each portrait (`scene`, `export_overrides`, `scale`, `offset`, `mirror`, `ignore_char_scale`, `sound_mood`), `export_overrides` (the `@export` variables of the portrait scene's script), `custom_info` (`style`, typing sounds) and each typing sound mood. Keys already set are not suggested again.
- **Autocomplete of the values**: the file's portraits for `default_portrait`, scenes for `scene`, images for `image`, sound files and folders for `sound_path`, the sound moods for `sound_mood`, the three typing sound modes, `true`/`false`, and default values for everything else.
- **New portraits from your timelines**: inside `portraits`, the moods your timelines use for this character but that aren't defined yet are suggested as complete portraits. A whole new character is suggested in an empty file.
- **Color picker** on `Color(...)` values.
- **Hover** documentation for every key, and hovering a portrait shows it like in a timeline.
- **Add portraits** from image or scene files: **DTL Reader: Add portraits...** (right-click menu, or the lightbulb on `"portraits"`), or drop the files into the .dch with **Shift** held. Each file becomes a portrait exactly as Dialogic's character editor imports it (names, groups, the default portrait scene with its `image`), where the cursor or the drop is.
- **Layered portraits**: **DTL Reader: Add a layered portrait...** copies Dialogic's Layered Portrait preset next to the character and gives it to a portrait (also **Make "X" a layered portrait** on a portrait's name).
- **Portrait preview**: **DTL Reader: Preview portraits** (the person button on the editor's title bar) shows the portrait the cursor is in, beside the character, placed as Dialogic places it: the default portrait's image, a layered portrait's layers (with a menu to show or hide each node, and a box to try `extra_data` such as `set Head/Smile, hide Hat`), or any other scene's sprites (approximate). **Fit** shows the whole portrait like Dialogic's character editor; without it, the real size with the character's scale and offset. **Mirror** flips it as Dialogic does. It never changes a file.
- **From a timeline to the preview**: Ctrl+click on the value of `extra_data="..."` in a `join` / `update` line opens the preview beside the timeline (you stay in it), on that character's portrait (the line's `(mood)`, else the default one) with exactly that extra data, on the portrait as saved. A portrait name's hover (also on a text line) has a **Preview this portrait** link that does the same, with the line's extra data if any (none: the portrait as saved, your extra data box emptied). The layer hover inside `extra_data` is still there, with the same link. Don't like the underline VS Code draws under every link? Turn off `dtlReader.portraitPreview.extraDataLinks`: no underline and no Ctrl+click, the hover link stays.
- **Errors** for a default portrait or a portrait scene that doesn't exist, text Godot can't read, missing files and wrong export overrides, an unknown style or sound mood.
- **Unused**: a hint when no timeline uses the character, and portraits no timeline uses are faded.

### Your own portrait logic in the preview

A project whose portraits have their own logic, like an emotion manager that picks layers by emotion and outfit, can teach it to the preview. Write a `.js` file and pick it with the **Viewer** button at the top of the preview (or set **`dtlReader.portraitPreview.viewer`**, in the **Portrait Preview** settings, to its path: `res://...`, relative to the workspace, or absolute). The same button goes back to Dialogic's logic. It always suggests the viewers listed in **`dtlReader.portraitPreview.viewers`**, separated by `,` (`res://editor/em2_portrait_viewer.js, res://editor/my_test_viewer.js`); a file picked with the button is added there (both are saved in this workspace's settings). Portraits your viewer recognizes use its logic, with its own lists in the side panel. The others keep Dialogic's logic. Leave `dtlReader.portraitPreview.viewer` empty for Dialogic's logic everywhere.

The file runs inside the preview page only (it can't touch your files) and only in a trusted workspace. It is loaded again when you save it. It calls `registerPortraitViewer` once:

```js
registerPortraitViewer({
  name: 'My emotions',
  // Your lists for this portrait, or null when it isn't one of yours.
  controls(scene) {
    const manager = scene.nodes.find(node => (node.script || '').endsWith('/my_manager.gd'));
    if (!manager) { return null; }
    return [{ id: 'emotion', label: 'Emotion', options: ['Happy', 'Sad'], value: 'Happy' }];
  },
  // What is shown. It runs after Dialogic's set / show / hide, as a portrait's own script does in game.
  apply(nodes, values, scene) {
    const visibility = {};
    for (const node of nodes) {
      if (node.parent === 'Faces') { visibility[node.path] = node.name === values.emotion; }
    }
    return { visibility, notes: [] };
  },
});
```

- `scene` has:
  - `kind` (`layered`, `default` or `custom`), `path` (the .tscn) and `portrait`;
  - `nodes`;
  - `variables`: each Dialogic variable's default value as text, e.g. `{"laripo.inventory.wear.hat": "grandma"}`;
  - `resolvePath(fromNodePath, nodePath)`, which turns a `NodePath` written on a node into a scene path (`"Emotion/Happy"` + `"../../Hat/Angry"` = `"Hat/Angry"`).
- Each node has:
  - `path` (`''` for the root), `parent`, `name`, `type`, `script` (its `res://` path) and `visible`;
  - `props`: its saved properties as plain values. `NodePath("a")` becomes `{nodePath: "a"}`, an `ExtResource` becomes `{resource: path}`, a sub-resource becomes its own properties with its `script`, a `Vector2` becomes `[x, y]`, and a typed array becomes an array.
- An error in your viewer is shown under the preview, and Dialogic's drawing is kept. So is a viewer file that never calls `registerPortraitViewer`.
- What your viewer decides wins over the node boxes in the side panel: a box for a node it manages goes back to what the viewer says.

## Playing a timeline (beta)

The **play** button at the top right of a timeline (or **DTL: Play Timeline in Godot**, also in the right-click menu) runs it in your game, the way Dialogic's own play button does: the timeline is saved, set as the one to play in Dialogic's editor settings, and Godot starts Dialogic's test scene on it. Godot's output goes to the **DTL Reader: Godot** output panel.

**Play from this line** - **Ctrl+Shift+F6** (Cmd+Shift+F6 on macOS), Alt+click on the play button, or **DTL: Play Timeline from This Line** in the right-click menu - starts the timeline at the event of the cursor's line, like Dialogic's own "Play from here": the events above are skipped, to test a condition or a variable change without replaying the whole timeline.

It uses the Godot executable set in `dtlReader.godotPath`, else the one of the [godot-tools](https://marketplace.visualstudio.com/items?itemName=geequlim.godot-tools) extension, else `godot` from the PATH. `dtlReader.playButton` hides the button.

## Themes

Seven themes made for DTL - they also color the rest of VS Code (**Preferences: Color Theme**):

| Theme | |
|---|---|
| DTL Dark | The default look: a neutral dark background, each kind of event in its own color |
| DTL Light | The same, light |
| DTL Dracula | Based on Derek S.'s Dracula theme |
| DTL Godot-like | The colors of Godot's own script editor |
| DTL Hacker | Green on black, like an old terminal - with a few amber, violet and red accents so each kind of token stays recognizable |
| DTL Warm | Browns, ambers, corals and olives, easy on the eyes in the evening |
| DTL High Contrast | Black and white with bright, strongly separated colors and visible borders, for anyone who needs to see the differences clearly. Every color is at least 7.6:1 against the background |

## Settings

**File > Preferences > Settings > Extensions > DTL Reader**, or search `@ext:lorentyfle.dtl-reader`.

| Setting | Default | |
|---|---|---|
| `dtlReader.outline.style` | `flow` | Outline style: `flow`, `indentation` or `dialogic` |
| `dtlReader.preview.bbcodeEffects` | on | Show BBCode effects in the editor |
| `dtlReader.preview.glossary` | on | Color glossary words in the text |
| `dtlReader.codeLens.labelReferences` | on | Show "N jumps here" above labels |
| `dtlReader.includeAddonAutoloads` | off | Also suggest autoloads declared by addons |
| `dtlReader.completion.dialogueWords` | on | Suggest words already used while writing dialogue |
| `dtlReader.completion.bbcode` | `common` | BBCode tags to suggest after `[`: `common`, `all` or `off` |
| `dtlReader.diagnostics.*` | see [Error checking](#error-checking) | Severity of each check, or `off` |
| `dtlReader.glossary.ownLanguage` | on | Open the project's glossary files as **Dialogic Glossary** (DTL colours, docs, suggestions) |
| `dtlReader.roles` | `{}` | Colours of the roles addons add in their `dtl_syntax.json`, by name (`{"quest": "#FF8800"}`) |
| `dtlReader.commentTags` | `{}` | A block tag's look, by tag: `{"machine": {"background": "#7f5af018", "gutter": "#B48EFF"}, "hide": {"faded": false, "bar": false}}` |
| `dtlReader.blockBars` | on | Show the gutter bars beside block tags' blocks |
| `dtlReader.textTags` | `[]` | Your own tags used in dialogue lines that never close (`[clue]`), so they aren't reported as unclosed. The project's Dialogic text effects and an addon's `"text_tags"` are found by themselves |
| `dtlReader.blockBarStyle` | `byDepth` | The gutter bars' style: `byDepth` (each nesting depth its own), `colorsFirst` (solid until colours repeat), or `solid`, `dashed`, `dotted`, `double`, `trail` for all |
| `dtlReader.blockArgumentsInBarColor` | off | A block tag's arguments (and its closing line's note) in the colour of its bar |
| `dtlReader.commentMarkers` | Godot's | The words coloured in comments (TODO, FIXME, NOTE...) in three groups, and their colours |
| `dtlReader.wordCount` | on | The word and line count beside Ln/Col |
| `dtlReader.translation.language` | empty | Translation mode language (e.g. `fr`) |
| `dtlReader.translation.showInline` | on | In translation mode, show translations at the end of the lines |
| `dtlReader.translation.globeButton` | `dialogic` | Where the translation globe button shows: `dialogic` files, `everywhere` or `off` |
| `dtlReader.godotPath` | empty | The Godot 4 executable for **Play Timeline in Godot** (empty: godot-tools' one, else `godot` from the PATH) |
| `dtlReader.playButton` | on | Show the play button at the top right of a timeline |
| `dtlReader.portraitPreview.viewer` | empty | A `.js` file with your own portrait logic for the portrait preview (empty: Dialogic's) |
| `dtlReader.portraitPreview.viewers` | empty | The viewer files the preview's **Viewer** button always suggests, separated by `,` (a file picked with the button is added) |
| `dtlReader.portraitPreview.extraDataLinks` | on | `extra_data="..."` values in timelines are links (underlined, Ctrl+click: the preview); off: no underline and no Ctrl+click, the hover link stays |

## Commands

From the Command Palette (Ctrl+Shift+P):

| Command | |
|---|---|
| **DTL: Open Translation View** | Open the current timeline's Translation View |
| **DTL: Change Translation View Languages** | Pick other languages for the open Translation View |
| **DTL: Translate Line** | Translate the current line |
| **DTL: Go to Next Untranslated Line** | Jump to the next line to translate |
| **DTL: Select Translation Language** | Choose (or turn off) the translation mode language |
| **DTL: Play Timeline in Godot** | Run the current timeline in Godot, with Dialogic's test scene |
| **DTL: Play Timeline from This Line** | The same, starting at the cursor's line (Ctrl+Shift+F6) |
| **DTL Reader: Add portraits...** | Add portraits to the character from image or scene files |
| **DTL Reader: Add a layered portrait...** | Copy Dialogic's Layered Portrait preset and give it to a portrait |
| **DTL Reader: Preview portraits** | Show the portrait at the cursor beside the character |
| **DTL Reader: Dead branch report** | Every dead branch of the project with its proof, and what makes variables "anything possible" (to judge `deadBranch` before turning it on) |

## Getting started

Install the extension and open the folder of your Godot project (the one containing `project.godot`) - or any folder, see [With or without a Godot project](#with-or-without-a-godot-project). Open any `.dtl` file - the extension activates automatically. A minimal timeline looks like this:

```dtl
join Laripo left
Laripo: Hello there! [b]Welcome[/b] to the documentation.

- Ask about the weather | #id:choice_weather
- Leave                 | #id:choice_leave

label ending
[end_timeline]
```
![Direct conversion to dtl](https://raw.githubusercontent.com/Lorentyfle/dtl_extension_for_VN/main/assets/direct_conversion_from_readme.png)

## Requirements

- **Visual Studio Code** 1.85+
- **Godot** 4.7.2+
- **Dialogic 2** 2.0-Alpha-20+

## Contributing

Issues and pull requests are welcome at the [GitHub repository](https://github.com/Lorentyfle/dtl_extension_for_VN) - see [CONTRIBUTING.md](CONTRIBUTING.md) for how the code is organized, how to run it and how to test it. The `test-room/` folder is a small fake Godot project with a timeline touching every feature - open it as a workspace to try everything (see its `README.md`). `npm test` runs the automated tests in VS Code on a copy of it (see [`test/README.md`](test/README.md)).

## Credits

Built for [Dialogic 2](https://github.com/dialogic-godot/dialogic).

A big thank you to the Dialogic developers and contributors for creating and maintaining such a powerful extension.

The test room uses Dialogic's example portraits (Princess, Antonio; MIT License), and the tests use Dialogic's own default portrait scene, Layered Portrait preset and test character.

## License

See `LICENSE`, bundled with the extension package.
