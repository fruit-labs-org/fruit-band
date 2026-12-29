# Which Lucide picture stands for which symbol name. Writes icons.h from lucide's own list of characters.
import json, sys
PAIRS = {"arrow.counterclockwise":"rotate-ccw","arrow.down.right":"arrow-down-right","arrow.up.right":"arrow-up-right","graduationcap":"graduation-cap","hand.point.up.left.fill":"pointer","infinity":"infinity","lightbulb":"lightbulb","pencil":"pencil","speaker.wave.1.fill":"volume-1","4.circle":"timer","arrow.down.to.line":"arrow-down-to-line","arrow.left.and.right":"move-horizontal","backward.end.fill":"skip-back","books.vertical.fill":"library","chevron.up.chevron.down":"chevrons-up-down","cursorarrow":"mouse-pointer-2","doc.badge.plus":"file-plus","doc.on.doc":"copy","ellipsis":"ellipsis","gearshape":"settings","keyboard":"keyboard","macwindow":"app-window","metronome.fill":"metronome","mic.fill":"mic","minus.magnifyingglass":"zoom-out","minus":"minus","music.note.list":"list-music","pianokeys":"piano","plus.magnifyingglass":"zoom-in","plus":"plus","point.topleft.down.to.point.bottomright.curvepath":"spline","questionmark.circle":"circle-question-mark","record.circle.fill":"circle-dot","rectangle.split.3x1.fill":"columns-3","repeat":"repeat","slider.vertical.3":"sliders-vertical","sparkles":"sparkles","speaker.wave.2.fill":"volume-2","square.and.arrow.up":"share","square.grid.3x3.fill":"grid-3x3","stop.fill":"square","play.fill":"play","circle.fill":"circle","terminal":"terminal","wand.and.stars":"wand-sparkles","waveform":"audio-lines","xmark":"x","checkmark":"check","magnifyingglass":"search","headphones":"headphones","speaker.slash.fill":"volume-x"}
info = json.load(open(sys.argv[1])); have = {k: v for k, v in info.items()}
alt = {"metronome":"timer","circle-question-mark":"circle-help"}
print("static const struct { const char *name, *glyph; } ICONS[] = {")
for sf, name in PAIRS.items():
    n = name if name in have else alt.get(name)
    if n not in have: sys.exit("no picture " + name)
    c = have[n]; c = c.get("encodedCode", c.get("unicode")) if isinstance(c, dict) else c
    c = int(str(c).replace("\\", "").replace("&#", "").replace(";", ""), 16 if "\\" in str(have[n]) else 10)
    print('    { "%s", "%s" },' % (sf, "".join("\\x%02x" % b for b in chr(c).encode())))
print("};\n#define ICON_DOWN %s" % sys.argv[2])
