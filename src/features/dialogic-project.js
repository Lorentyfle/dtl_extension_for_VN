// -----------------------------------------------------------------------------
// What the project's own Dialogic offers: its portrait positions, portrait
// animations, styles, and the audio event's parameters - read from
// project.godot and the project's addons/dialogic, instead of fixed lists.
// -----------------------------------------------------------------------------
const vscode = require('vscode');
const state = require('../state');
const events = require('../docs/events');
const resources = require('../godot/resources');
const project = require('../project');

/** The default positions' descriptions (Dialogic's default position_suggestion_names). */
const DEFAULT_POSITION_DOCS = new Map(events.DTL_POSITIONS.map(position => [position.name, position.description]));
/** The built-in animation lists, put back when the project has no Dialogic to read. */
const DEFAULT_ANIMATIONS = {
  join: [...events.DTL_ANIMATION_JOIN],
  leave: [...events.DTL_ANIMATION_LEAVE],
  update: [...events.DTL_ANIMATION_UPDATE],
  crossfade: [...events.DTL_ANIMATION_CROSSFADE],
};
/** The audio event's documented parameters, before a project's own are added. */
const DEFAULT_AUDIO_VARIABLES = { ...(events.DTL_ENTRIES.find(entry => entry.name === 'audio') || {}).variables };

/**
 * The project's animations, by type, as Dialogic registers them (lowercase
 * names), or null when they couldn't be read (then nothing is checked).
 *
 * @type {{in: Set<string>, out: Set<string>, action: Set<string>, crossfade: Set<string>, all: Set<string>, paths: Set<string>} | null}
 */
let projectAnimations = null;
/** The project's style names (dialogic/layout/style_list), or null when unknown. @type {Set<string> | null} */
let projectStyles = null;
/** Dialogic's own scene for portraits without a scene. */
const DIALOGIC_DEFAULT_PORTRAIT_SCENE = 'res://addons/dialogic/Modules/Character/default_portrait.tscn';
/** The scene of portraits without their own: project.godot dialogic/portraits/default_portrait, else Dialogic's. */
let defaultPortraitScenePath = DIALOGIC_DEFAULT_PORTRAIT_SCENE;

/** A name as Dialogic shows it: DialogicUtil.pretty_name() ("fade cross" -> "Fade Cross"). */
const prettyName = name => name.replace(/_/g, ' ').replace(/\b\w/g, letter => letter.toUpperCase());

/**
 * Re-read the project's positions, animations, styles and audio parameters.
 *
 * @param {string} dialogicSection - project.godot's [dialogic] section
 */
async function refreshDialogicProjectData(dialogicSection) {
  // ---- positions (DialogicUtil.get_portrait_position_suggestions)
  const positionsMatch = dialogicSection.match(/(?:^|\n)portraits\/position_suggestion_names\s*=\s*"([^"]*)"/);
  const names = (positionsMatch ? positionsMatch[1] : 'leftmost, left, center, right, rightmost').split(',').map(name => name.trim()).filter(Boolean);
  events.DTL_POSITIONS.length = 0;
  for (const name of names) {
    events.DTL_POSITIONS.push({ name, description: DEFAULT_POSITION_DOCS.get(name) || `A portrait position of this project (project.godot dialogic/portraits/position_suggestion_names).` });
  }

  // ---- animations: the scripts' _get_named_variations() (Core/index_class.gd list_animations)
  projectAnimations = null;
  const folderMatch = dialogicSection.match(/(?:^|\n)extensions_folder\s*=\s*"([^"]*)"/);
  const extensions = (folderMatch ? folderMatch[1] : 'res://addons/dialogic_additions/').replace(/\/?$/, '/');
  // Any script of the project may be an animation an indexer registers: all .gd
  // files defining _get_named_variations() are read (a .gdc can't be: then nothing is checked).
  const animationScripts = state.projectRootUri ? state.cachedResourcePaths.filter(resPath => resPath.endsWith('.gd')) : [];
  let unreadable = state.projectRootUri ? state.cachedResourcePaths.some(resPath => resPath.endsWith('.gdc') && resPath.startsWith('res://addons/')) : false;
  void extensions;
  const found = { in: new Set(), out: new Set(), action: new Set(), crossfade: new Set(), all: new Set(), paths: new Set() };
  const animationTexts = await project.readProjectTexts(animationScripts); // shared with the other steps (2.7.0)
  for (const [resPath, text] of animationTexts) {
    const header = text.match(/func\s+_get_named_variations\s*\([^)]*\)[^:\n]*:/);
    if (!header) { continue; }
    // Only a dictionary the function returns as written (`return {...}`); one built in code can't be read.
    const nextFunction = text.indexOf('\nfunc ', header.index + header[0].length);
    const functionText = text.slice(header.index + header[0].length, nextFunction === -1 ? text.length : nextFunction);
    const returned = functionText.match(/\breturn\s*\{/);
    const body = returned ? resources.extractBalancedBraces(text, header.index + header[0].length + returned.index + returned[0].length - 1) : null;
    if (body === null || resources.extractTopLevelDictEntries(body).length === 0) { unreadable = true; continue; }
    found.paths.add(resPath);
    for (const entry of resources.extractTopLevelDictEntries(body)) {
      const name = entry.key.toLowerCase();
      const type = ((entry.body || '').match(/AnimationType\.([A-Z]+)/) || [])[1] || '';
      found.all.add(name);
      if (type === 'IN') { found.in.add(name); } else if (type === 'OUT') { found.out.add(name); } else if (type === 'ACTION') { found.action.add(name); } else if (type === 'CROSSFADE') { found.crossfade.add(name); }
    }
  }
  const replace = (list, names) => { list.length = 0; list.push(...names); };
  if (found.all.size > 0) {
    projectAnimations = unreadable ? null : found; // an animation that can't be read: suggestions only, nothing checked
    replace(events.DTL_ANIMATION_JOIN, [...found.in].map(prettyName).sort());
    replace(events.DTL_ANIMATION_LEAVE, [...found.out].map(prettyName).sort());
    replace(events.DTL_ANIMATION_UPDATE, [...found.action].map(prettyName).sort());
    replace(events.DTL_ANIMATION_CROSSFADE, [...found.crossfade].map(prettyName).sort());
  } else {
    replace(events.DTL_ANIMATION_JOIN, DEFAULT_ANIMATIONS.join);
    replace(events.DTL_ANIMATION_LEAVE, DEFAULT_ANIMATIONS.leave);
    replace(events.DTL_ANIMATION_UPDATE, DEFAULT_ANIMATIONS.update);
    replace(events.DTL_ANIMATION_CROSSFADE, DEFAULT_ANIMATIONS.crossfade);
  }

  // ---- the scene of portraits without their own (Settings > Portraits, character_editor.gd def_portrait_path)
  const defaultScene = dialogicSection.match(/(?:^|\n)portraits\/default_portrait\s*=\s*"([^"]*)"/);
  defaultPortraitScenePath = defaultScene && defaultScene[1] ? defaultScene[1] : DIALOGIC_DEFAULT_PORTRAIT_SCENE;

  // ---- styles (Modules/Style/DialogicStylesUtil.gd: each style resource's name)
  projectStyles = null;
  // Dialogic looks styles up in project.godot's dialogic/layout/style_directory
  // ({name: path}, subsystem_styles.gd); without it, the style_list's names.
  const directoryMatch = dialogicSection.match(/(?:^|\n)layout\/style_directory\s*=\s*\{/);
  const directoryBody = directoryMatch ? resources.extractBalancedBraces(dialogicSection, directoryMatch.index + directoryMatch[0].length - 1) : null;
  const styleListMatch = dialogicSection.match(/(?:^|\n)layout\/style_list\s*=\s*(\[[^\]]*\])/);
  if (directoryBody !== null) {
    projectStyles = new Set(resources.scanDictEntries(directoryBody).map(entry => entry.key));
    events.DTL_ATTRIBUTE_VALUE_SUGGESTIONS.style = { name: [...projectStyles] };
  } else if (styleListMatch && state.projectRootUri) {
    const styles = new Set();
    for (const stylePath of resources.gdArrayToStrings(styleListMatch[1])) {
      try {
        const text = Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath(stylePath))).toString('utf8');
        // Godot doesn't save a default value: a style left named "Style" has no name line.
        const name = (text.slice(Math.max(0, text.indexOf('[resource]'))).match(/(?:^|\n)name\s*=\s*"([^"]*)"/) || [])[1];
        styles.add(name || 'Style');
      } catch (error) { /* a missing style file: Dialogic skips it too */ }
    }
    projectStyles = styles;
    events.DTL_ATTRIBUTE_VALUE_SUGGESTIONS.style = { name: [...styles] };
  } else {
    delete events.DTL_ATTRIBUTE_VALUE_SUGGESTIONS.style;
  }

  // ---- the audio event's parameters, from the project's own Dialogic (a patched one may add some)
  const audio = events.DTL_ENTRIES.find(entry => entry.name === 'audio');
  if (audio) {
    audio.variables = { ...DEFAULT_AUDIO_VARIABLES };
    if (state.projectRootUri) {
      try {
        const text = Buffer.from(await vscode.workspace.fs.readFile(project.resolveResourcePath('res://addons/dialogic/Modules/Audio/event_audio.gd'))).toString('utf8');
        const header = text.match(/func\s+get_shortcode_parameters\s*\([^)]*\)[^:\n]*:/);
        const open = header ? text.indexOf('{', header.index + header[0].length) : -1;
        const body = open === -1 ? null : resources.extractBalancedBraces(text, open);
        for (const entry of body ? resources.extractTopLevelDictEntries(body) : []) {
          if (/custom_stored/.test(entry.body || '') || audio.variables[entry.key]) { continue; } // path and channel are written outside the [...]
          const comment = ((text.split('\n').find(line => line.includes(`"${entry.key}"`)) || '').match(/#\s*(.*)$/) || [])[1] || '';
          audio.variables[entry.key] = `A parameter of this project's Dialogic audio event${comment ? ` (${comment.trim()})` : ''}.`;
        }
      } catch (error) { /* no Dialogic in the project: the documented ones */ }
    }
    events.DTL_ATTRIBUTE_VALUE_SUGGESTIONS.audio = { sync: require('../completion/sources').completionAudioChannels(), loop: ['true', 'false'] };
  }
}

/**
 * Whether Dialogic finds an animation by this name for this use, the way
 * DialogicResourceUtil.guess_special_resource does: a res:// path of an
 * animation script, the name in lowercase, the name without the words
 * in / out / cross, or (last) any animation of that name. Null when the
 * project's animations aren't known (nothing to check against).
 *
 * @param {string} name
 * @param {'in' | 'out' | 'action' | 'crossfade'} type
 * @returns {boolean | null}
 */
function animationExists(name, type) {
  if (!projectAnimations || name.trim() === '' || name.includes('{')) { return null; }
  if (name.startsWith('res://')) { return projectAnimations.paths.has(name); }
  const lower = name.toLowerCase();
  const filtered = projectAnimations[type];
  if (filtered.has(lower) || projectAnimations.all.has(lower)) { return true; }
  const ignores = { in: ['in'], out: ['out'], action: [], crossfade: ['cross'] }[type];
  if (ignores.length > 0) {
    const strip = text => text.replace(new RegExp(` ?\\b(?:${ignores.join('|')})\\b`, 'g'), '');
    if ([...filtered].some(candidate => strip(candidate) === strip(lower))) { return true; }
  }
  return false;
}

/**
 * Whether a style exists (null when the project's styles aren't known).
 *
 * @param {string} name
 * @returns {boolean | null}
 */
function styleExists(name) {
  if (!projectStyles || name === '' || name.includes('{')) { return null; }
  return projectStyles.has(name);
}

Object.assign(module.exports, {
  refreshDialogicProjectData,
  animationExists,
  styleExists,
  prettyName,
  defaultPortraitScene: () => defaultPortraitScenePath,
  DIALOGIC_DEFAULT_PORTRAIT_SCENE,
});
