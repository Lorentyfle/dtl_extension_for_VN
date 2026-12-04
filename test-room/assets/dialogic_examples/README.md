# Dialogic's example portraits

Copied unchanged from Dialogic's `addons/dialogic/Example Assets/portraits` (https://github.com/dialogic-godot/dialogic, MIT License, Copyright (c) 2020 - present Emilio Coppola), so the portrait features of DTL Reader can be tried and tested on real images:

- `Princess/`: a blank base (`princess_blank.png`) and faces, the parts of a layered portrait.
- `Antonio/`: whole portraits whose file names have spaces (`pl5 blink.png`), as Dialogic's import names them.

To try the portrait preview (**DTL Reader: Preview portraits**, the person button on a .dch's title bar), open:

- `Antonio.dch`: image portraits on Dialogic's default portrait scene (one scaled and moved, one mirrored).
- `Princess.dch`: `princess_layered.tscn`, a layered portrait made from the Princess pictures (placed as in Dialogic's own `CustomPortrait_FaceAtlas.tscn`), plain and mirrored; and `princess_face_atlas.tscn`, that scene of Dialogic's (its pictures moved here, its script and the `Portrait1.png` sprite left out), shown approximately as any other custom scene. Try `set Faces/Joy` in the preview's extra data box.
