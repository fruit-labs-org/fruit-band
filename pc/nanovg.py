# NanoVG clips to plain rectangles only. This adds one with round corners, for the cards.
import sys
d = sys.argv[1]
def rr(p, pairs):
    s = open(p).read()
    for a, b in pairs:
        assert a in s, a
        s = s.replace(a, b)
    open(p, "w").write(s)
rr(d + "/nanovg_gl.h", [
    ("\t\tint texType;\n\t\tint type;\n\t#else", "\t\tint texType;\n\t\tint type;\n\t\tfloat card[4], cardR, cardPad[3];\n\t#else"),
    ('\t\t"\t\tint texType;\\n"\n\t\t"\t\tint type;\\n"\n', '\t\t"\t\tint texType;\\n"\n\t\t"\t\tint type;\\n"\n\t\t"\t\tvec4 card;\\n"\n\t\t"\t\tfloat cardR;\\n"\n'),
    ('\t\t"\tfloat scissor = scissorMask(fpos);\\n"\n', '\t\t"\tvec2 cq = abs(fpos - card.xy) - card.zw + vec2(cardR);\\n"\n\t\t"\tfloat scissor = scissorMask(fpos) * (cardR > 0.0 ? clamp(0.5 - (min(max(cq.x, cq.y), 0.0) + length(max(cq, 0.0)) - cardR) * scissorScale.x, 0.0, 1.0) : 1.0);\\n"\n'),
    ("\tmemset(frag, 0, sizeof(*frag));\n\n", "\tmemset(frag, 0, sizeof(*frag));\n\tmemcpy(frag->card, nvg_card, 16); frag->cardR = nvg_card[4];\n\n"),
    ("#ifdef NANOVG_GL_IMPLEMENTATION\n", "#ifdef NANOVG_GL_IMPLEMENTATION\nstatic float nvg_card[5];\n"),
])
