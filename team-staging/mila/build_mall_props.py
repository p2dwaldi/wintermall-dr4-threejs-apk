# Wave-5 Mall-Props fuer "Wintermall: Blackest Friday" (Mila, 25.12.2026)
# Aufruf: /home/box/.local/bin/blender --background --python build_mall_props.py
# Erzeugt 4 GLBs + props_qa.jpg ausschliesslich in diesem Ordner.
import bpy, bmesh, math, os, json, struct, random
import numpy as np
from mathutils import Vector, Matrix, Euler

OUT = "/workspace/wintermall-dr4/team-staging/mila"
TEX = "/tmp/mila_wave5/tex"
os.makedirs(OUT, exist_ok=True)
os.makedirs(TEX, exist_ok=True)
S = 512
rng_np = np.random.default_rng(20261225)

# ---------------------------------------------------------------- Texturen
def noise(scale, seed):
    r = np.random.default_rng(seed)
    g = r.random((scale, scale)).astype(np.float32)
    ys = np.linspace(0, scale, S, endpoint=False)
    xs = np.linspace(0, scale, S, endpoint=False)
    y0 = np.floor(ys).astype(int); x0 = np.floor(xs).astype(int)
    fy = (ys - y0)[:, None]; fx = (xs - x0)[None, :]
    fy = fy * fy * (3 - 2 * fy); fx = fx * fx * (3 - 2 * fx)
    y1 = (y0 + 1) % scale; x1 = (x0 + 1) % scale
    a = g[np.ix_(y0, x0)]; b = g[np.ix_(y0, x1)]; c = g[np.ix_(y1, x0)]; d = g[np.ix_(y1, x1)]
    return (a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy

def fbm(seed, octaves=((4, .5), (8, .25), (16, .15), (64, .1))):
    out = np.zeros((S, S), np.float32); tot = 0
    for i, (s, w) in enumerate(octaves):
        out += w * noise(s, seed * 31 + i); tot += w
    return out / tot

YY, XX = np.mgrid[0:S, 0:S].astype(np.float32)
U = XX / S; V = YY / S

def scratches(seed, n, length=90, bright=True):
    r = np.random.default_rng(seed)
    img = np.zeros((S, S), np.float32)
    for _ in range(n):
        x = r.integers(0, S); y = r.integers(0, S)
        ang = r.normal(0, 0.35) if r.random() < .7 else r.uniform(0, math.pi)
        L = r.integers(length // 3, length)
        for t in range(L):
            xi = int(x + math.cos(ang) * t) % S; yi = int(y + math.sin(ang) * t) % S
            img[yi, xi] = max(img[yi, xi], r.uniform(.4, 1.0))
    return img

def streaks(seed, horizontal=True):
    r = np.random.default_rng(seed)
    line = r.random(S).astype(np.float32)
    line = np.convolve(np.r_[line[-3:], line, line[:3]], np.ones(3) / 3, 'same')[3:-3]
    if horizontal:
        return np.repeat(line[:, None], S, 1) * 0.6 + 0.4 * noise(128, seed)
    return np.repeat(line[None, :], S, 0) * 0.6 + 0.4 * noise(128, seed)

def norm_from_height(h, strength=2.0):
    gx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    gy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    nz = np.ones_like(h)
    l = np.sqrt(gx * gx + gy * gy + 1) 
    # OpenGL normal map: +Y up -> image rows go down, so invert gy
    n = np.stack([-gx / l, gy / l, nz / l], -1)
    return n * .5 + .5

def save_img(name, arr):
    arr = np.clip(arr, 0, 1).astype(np.float32)
    if arr.ndim == 2:
        arr = np.repeat(arr[..., None], 3, -1)
    rgba = np.concatenate([arr, np.ones((S, S, 1), np.float32)], -1)
    rgba = rgba[::-1]  # blender pixels bottom-up
    img = bpy.data.images.new(name, S, S, alpha=False)
    img.pixels.foreach_set(rgba.ravel())
    p = os.path.join(TEX, name + ".jpg")
    img.filepath_raw = p
    img.file_format = 'JPEG'
    sc = bpy.context.scene
    sc.render.image_settings.file_format = 'JPEG'
    sc.render.image_settings.quality = 90
    img.save()
    bpy.data.images.remove(img)
    return p

def col(c):
    return np.array(c, np.float32)[None, None, :]

def mix(a, b, t):
    if np.isscalar(t):
        t = np.full((S, S), t, np.float32)
    return a * (1 - t[..., None]) + b * t[..., None]

FONT = {
 'A':["01110","10001","10001","11111","10001","10001","10001"],
 'B':["11110","10001","10001","11110","10001","10001","11110"],
 'C':["01111","10000","10000","10000","10000","10000","01111"],
 'D':["11110","10001","10001","10001","10001","10001","11110"],
 'E':["11111","10000","10000","11110","10000","10000","11111"],
 'F':["11111","10000","10000","11110","10000","10000","10000"],
 'G':["01111","10000","10000","10011","10001","10001","01111"],
 'H':["10001","10001","10001","11111","10001","10001","10001"],
 'I':["11111","00100","00100","00100","00100","00100","11111"],
 'K':["10001","10010","10100","11000","10100","10010","10001"],
 'L':["10000","10000","10000","10000","10000","10000","11111"],
 'M':["10001","11011","10101","10101","10001","10001","10001"],
 'N':["10001","11001","10101","10011","10001","10001","10001"],
 'O':["01110","10001","10001","10001","10001","10001","01110"],
 'P':["11110","10001","10001","11110","10000","10000","10000"],
 'R':["11110","10001","10001","11110","10100","10010","10001"],
 'S':["01111","10000","10000","01110","00001","00001","11110"],
 'T':["11111","00100","00100","00100","00100","00100","00100"],
 'U':["10001","10001","10001","10001","10001","10001","01110"],
 'W':["10001","10001","10001","10101","10101","11011","10001"],
 'Y':["10001","10001","01010","00100","00100","00100","00100"],
 'Z':["11111","00001","00010","00100","01000","10000","11111"],
 '0':["01110","10001","10011","10101","11001","10001","01110"],
 '1':["00100","01100","00100","00100","00100","00100","01110"],
 '2':["01110","10001","00001","00010","00100","01000","11111"],
 '3':["11110","00001","00001","01110","00001","00001","11110"],
 '4':["00010","00110","01010","10010","11111","00010","00010"],
 '5':["11111","10000","11110","00001","00001","10001","01110"],
 '6':["01110","10000","10000","11110","10001","10001","01110"],
 '7':["11111","00001","00010","00100","01000","01000","01000"],
 '8':["01110","10001","10001","01110","10001","10001","01110"],
 '9':["01110","10001","10001","01111","00001","00001","01110"],
 '.':["00000","00000","00000","00000","00000","01100","01100"],
 '-':["00000","00000","00000","11111","00000","00000","00000"],
 '%':["11001","11010","00010","00100","01000","01011","10011"],
 ' ':["00000"]*7,
}

def draw_text(mask, text, cx, cy, px, ):
    """mask: float array, draws text centered at (cx,cy) pixels, px = pixel size per font pixel"""
    w = len(text) * 6 * px
    x0 = int(cx - w / 2); y0 = int(cy - 3.5 * px)
    for i, ch in enumerate(text):
        g = FONT.get(ch, FONT[' '])
        for r, row in enumerate(g):
            for c, v in enumerate(row):
                if v == '1':
                    xa = x0 + (i * 6 + c) * px; ya = y0 + r * px
                    mask[max(0, ya):ya + px, max(0, xa):xa + px] = 1.0

def text_mask(text, cx, cy, px):
    m = np.zeros((S, S), np.float32)
    draw_text(m, text, cx, cy, px)
    return m

# ---- Material-Generatoren: geben dict(base, orm, normal, ao, height)
def finish(base, rough, metal, height, ao, nstr=2.0):
    orm = np.stack([ao, np.clip(rough, .03, 1), np.clip(metal, 0, 1)], -1)
    return dict(base=base, orm=orm, normal=norm_from_height(height, nstr), ao=np.repeat(ao[..., None], 3, -1))

def ao_from_height(h, k=0.55):
    blur = (h + np.roll(h, 3, 0) + np.roll(h, -3, 0) + np.roll(h, 3, 1) + np.roll(h, -3, 1)) / 5
    cav = np.clip(blur - h, 0, 1)
    return np.clip(1.0 - k * 3.0 * cav - 0.12 * (1 - blur), 0.35, 1.0)

def mat_chrome(seed=1):
    st = streaks(seed, horizontal=False)
    sc = scratches(seed + 5, 140, 70)
    dirt = fbm(seed + 9)
    base = col((.74, .75, .77)) * (0.86 + 0.2 * st[..., None])
    base = mix(base, col((.95, .96, .97)), sc * .8)
    base = mix(base, col((.38, .34, .30)), np.clip(dirt - .62, 0, 1) * 1.6)  # Schmutz/Rost-Anflug
    rough = 0.22 + 0.18 * st + 0.25 * np.clip(dirt - .55, 0, 1)
    rough = rough - 0.08 * sc
    metal = np.full((S, S), 1.0, np.float32) - 0.3 * np.clip(dirt - .62, 0, 1)
    h = 0.5 + 0.08 * st + 0.25 * sc
    return finish(base, rough, metal, h, ao_from_height(h, .4), 1.5)

def mat_red_plastic(seed=2):
    n = fbm(seed)
    sc = scratches(seed + 3, 60, 50)
    base = col((.62, .06, .05)) * (0.85 + .25 * n[..., None])
    base = mix(base, col((.85, .45, .40)), sc * .7)  # abgewetzte Stellen
    wear = np.clip(fbm(seed + 4) - .5, 0, 1)
    base = mix(base, col((.35, .05, .04)), wear)
    rough = 0.38 + .2 * n + .2 * sc
    h = .5 + .05 * n + .1 * sc
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .3), 1.2)

def mat_rubber(seed=3):
    n = fbm(seed, ((8, .4), (32, .3), (128, .3)))
    base = col((.07, .07, .075)) * (0.8 + .5 * n[..., None])
    base = mix(base, col((.25, .24, .22)), np.clip(n - .6, 0, 1))  # Staub
    rough = 0.75 + .15 * n
    h = n
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .5), 2.0)

def mat_dark_plastic(seed=4):
    n = fbm(seed)
    sc = scratches(seed + 1, 50, 60)
    base = col((.16, .17, .19)) * (0.85 + .3 * n[..., None])
    base = mix(base, col((.45, .45, .46)), sc * .6)
    rough = .45 + .2 * n
    h = .5 + .04 * n
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .3), 1.0)

def wood_grain(seed, boards=4, vertical=True, plank_tint=None):
    r = np.random.default_rng(seed)
    a = V if vertical else U
    b = U if vertical else V
    warp = fbm(seed + 2, ((3, .6), (6, .3), (12, .1)))
    rings = np.sin((b * 38 + warp * 9 + fbm(seed + 3, ((16, .5), (64, .5))) * 1.5) * math.pi)
    rings = np.sign(rings) * np.abs(rings) ** .6
    fine = np.sin((b * 160 + warp * 20) * math.pi) * .5
    g = 0.5 + 0.35 * rings + 0.12 * fine
    # Bretterfugen
    idx = np.floor(a * boards).astype(int)
    frac = a * boards - idx
    seam = ((frac < .025) | (frac > .975)).astype(np.float32)
    tint = r.uniform(.82, 1.15, boards + 1)[np.clip(idx, 0, boards)]
    return g, seam, tint

def mat_wood(seed=5, base_col=(.46, .29, .15), boards=4, vertical=True, festive=False):
    g, seam, tint = wood_grain(seed, boards, vertical)
    n = fbm(seed + 7)
    base = col(base_col) * (0.65 + .6 * g[..., None]) * tint[..., None]
    base = mix(base, col((.12, .07, .04)), seam)
    base = mix(base, base * 0.8, np.clip(n - .55, 0, 1))
    sc = scratches(seed + 8, 40, 80)
    base = mix(base, col((.7, .55, .35)), sc * .5)
    rough = .55 + .2 * (1 - g) + .1 * seam
    h = g * .6 - seam * .8
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .6), 2.2)

def mat_oak(seed=6):
    return mat_wood(seed, (.40, .25, .12), boards=3, vertical=True)

def mat_fir(seed=7):
    r = np.random.default_rng(seed)
    base = np.broadcast_to(col((.07, .20, .08)), (S, S, 3)).copy()
    h = np.full((S, S), .3, np.float32)
    # Nadeln als kurze Striche in Reihen
    for row in range(0, S, 14):
        off = r.integers(0, 12)
        for x in range(-10, S + 10, 9):
            xx = x + off + r.integers(-2, 3)
            ln = r.integers(12, 24)
            ang = math.radians(r.uniform(55, 125))
            shade = r.uniform(.6, 1.35)
            snow = r.random() < .06
            for t in range(ln):
                xi = int(xx + math.cos(ang) * t) % S
                yi = int(row + math.sin(ang) * t + r.uniform(-1, 1)) % S
                if snow:
                    c = np.array((.85, .88, .92)) * r.uniform(.9, 1)
                else:
                    c = np.array((.10, .30, .11)) * shade + np.array((.02, .05, .0))
                base[yi, xi] = c
                base[(yi + 1) % S, xi] = c * .8
                h[yi, xi] = .8 if not snow else .95
    n = fbm(seed)
    base *= (0.85 + .3 * n[..., None])
    rough = .7 + .15 * n
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .7), 2.5)

def mat_festive_cloth(seed=8):
    # roter Stoff mit Goldstreifen
    weave = ((np.sin(U * S * math.pi / 2) * np.sin(V * S * math.pi / 2)) * .5 + .5)
    n = fbm(seed)
    base = col((.55, .05, .06)) * (0.8 + .3 * weave[..., None]) * (0.85 + .3 * n[..., None])
    stripe = ((V * 6) % 1.0 < .12).astype(np.float32)
    base = mix(base, col((.78, .60, .22)), stripe)
    rough = .8 - .3 * stripe
    metal = .6 * stripe
    h = weave * .3 + stripe * .2
    return finish(base, rough, metal, h, ao_from_height(h, .4), 1.5)

def mat_sign(seed=9, lines=("GLUEHWEIN", "3.50", "BLACK FRIDAY"), bg=(.10, .16, .10), fg=(.93, .90, .80), accent=(.85, .25, .18)):
    n = fbm(seed)
    base = col(bg) * (0.85 + .3 * n[..., None])
    # Holzrahmen
    frame = ((U < .06) | (U > .94) | (V < .06) | (V > .94)).astype(np.float32)
    g, seam, tint = wood_grain(seed + 1, 2, False)
    base = mix(base, col((.42, .26, .12)) * (0.7 + .5 * g[..., None]), frame)
    masks = []
    ys = np.linspace(.24, .78, len(lines))
    for i, (ln, yy) in enumerate(zip(lines, ys)):
        px = 7 if len(ln) <= 9 else 5
        if len(ln) > 12: px = 4
        masks.append((text_mask(ln, S / 2, yy * S, px), accent if i == len(lines) - 1 and len(lines) > 1 else fg))
    for m, c in masks:
        base = mix(base, col(c), m)
    # Kreide-Abnutzung
    chalk = np.clip(fbm(seed + 3, ((32, .5), (128, .5))) - .45, 0, 1)
    base = mix(base, col(bg), chalk * .5 * (1 - frame))
    rough = .6 + .1 * n - .1 * frame
    h = .5 + frame * .4 + sum(m for m, _ in masks) * .05
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .4), 1.5)

def mat_gifts(seed=10):
    # Geschenkpapier-Quadranten + Becher-Keramik
    r = np.random.default_rng(seed)
    base = np.zeros((S, S, 3), np.float32)
    metal = np.zeros((S, S), np.float32)
    rough = np.full((S, S), .5, np.float32)
    h = np.full((S, S), .5, np.float32)
    pats = [(.65, .08, .08), (.10, .30, .18), (.80, .65, .25), (.92, .90, .86)]
    for q in range(4):
        x0 = (q % 2) * S // 2; y0 = (q // 2) * S // 2
        sl = (slice(y0, y0 + S // 2), slice(x0, x0 + S // 2))
        c = np.array(pats[q])
        base[sl] = c
        uu = U[sl]; vv = V[sl]
        if q == 0:  # Punkte
            dots = (((uu * 8) % 1 - .5) ** 2 + ((vv * 8) % 1 - .5) ** 2) < .03
            base[sl][dots] = (.95, .9, .8)
        elif q == 1:  # Karo
            chk = (((uu * 6).astype(int) + (vv * 6).astype(int)) % 2 == 0)
            base[sl][chk] = (.75, .12, .10)
        elif q == 2:  # Goldfolie
            metal[sl] = .9; rough[sl] = .3
            base[sl] *= (0.85 + .3 * np.sin(uu * 60)[..., None] * .3 + .15)
        else:  # Keramik Becher mit rotem Band
            band = (vv > .42) & (vv < .58)
            base[sl][band] = (.6, .08, .07)
            rough[sl] = .25
    n = fbm(seed)
    base *= (0.88 + .22 * n[..., None])
    # Knitterfalten
    cr = scratches(seed + 2, 70, 60)
    h = h + .15 * cr
    base = mix(base, base * 1.2, cr * .5)
    return finish(base, rough + .1 * n, metal, h, ao_from_height(h, .4), 1.6)

def mat_steel_forged(seed=11):
    n = fbm(seed, ((4, .4), (16, .3), (64, .2), (128, .1)))
    hammer = noise(48, seed + 1)
    sc = scratches(seed + 2, 220, 80)
    base = col((.52, .53, .56)) * (0.78 + .35 * n[..., None]) * (0.9 + .2 * hammer[..., None])
    base = mix(base, col((.80, .81, .84)), sc * .8)
    rust = np.clip(fbm(seed + 3, ((6, .6), (24, .4))) - .58, 0, 1) * 2.2
    base = mix(base, col((.36, .18, .08)), np.clip(rust, 0, 1) * .8)
    rough = .32 + .25 * n + .3 * np.clip(rust, 0, 1) - .1 * sc
    metal = 1.0 - .6 * np.clip(rust, 0, 1)
    h = .5 + .15 * hammer + .2 * sc - .05 * n
    return finish(base, rough, metal, h, ao_from_height(h, .5), 2.0)

def mat_leather(seed=12):
    n = fbm(seed, ((16, .3), (48, .4), (128, .3)))
    base = col((.25, .14, .07)) * (0.75 + .5 * n[..., None])
    rough = .6 + .2 * n
    return finish(base, rough, np.zeros((S, S)), n, ao_from_height(n, .6), 2.0)

def mat_shield(seed=13):
    # rot/gold geviertelt mit Beschlagrand-Nieten-Andeutung
    base = np.zeros((S, S, 3), np.float32)
    q = ((U > .5).astype(int) + (V > .5).astype(int)) % 2
    base[...] = col((.55, .07, .06))
    base[q == 1] = (.80, .64, .22)
    # Kreuz-Trennung
    cross = ((np.abs(U - .5) < .015) | (np.abs(V - .5) < .015)).astype(np.float32)
    base = mix(base, col((.15, .12, .10)), cross)
    n = fbm(seed)
    sc = scratches(seed + 1, 120, 70)
    base *= (0.8 + .35 * n[..., None])
    base = mix(base, col((.6, .55, .45)), sc * .5)
    metal = np.where(q == 1, .7, .1).astype(np.float32)
    rough = .45 + .2 * n
    h = .5 - cross * .3 + .1 * sc
    return finish(base, rough, metal, h, ao_from_height(h, .4), 1.5)

def mat_brushed_steel(seed=14):
    st = streaks(seed, horizontal=True)
    sc = scratches(seed + 1, 160, 90)
    fp = np.clip(fbm(seed + 2, ((8, .5), (32, .5))) - .58, 0, 1) * 2  # Fett/Fingerabdruecke
    base = col((.70, .71, .73)) * (0.85 + .22 * st[..., None])
    base = mix(base, col((.92, .93, .94)), sc * .6)
    base = mix(base, col((.45, .40, .32)), np.clip(fp, 0, 1) * .6)
    rough = .28 + .15 * st + .25 * np.clip(fp, 0, 1)
    metal = np.full((S, S), 1.0, np.float32)
    h = .5 + .05 * st + .15 * sc
    return finish(base, rough, metal, h, ao_from_height(h, .35), 1.2)

def mat_dark_steel(seed=15):
    n = fbm(seed)
    grime = np.clip(fbm(seed + 1, ((4, .6), (16, .4))) - .4, 0, 1)
    base = col((.20, .20, .21)) * (0.8 + .4 * n[..., None])
    base = mix(base, col((.30, .20, .10)), grime * .7)  # Bratenfett
    rough = .5 + .25 * grime
    metal = .85 - .4 * grime
    h = .5 + .1 * n
    return finish(base, rough, metal, h, ao_from_height(h, .4), 1.5)

def mat_tray(seed=16):
    n = fbm(seed)
    base = col((.55, .12, .08)) * (0.85 + .3 * n[..., None])
    # Streifen
    stripe = ((U * 10) % 1 < .08).astype(np.float32)
    base = mix(base, col((.85, .75, .55)), stripe * .6)
    sc = scratches(seed + 2, 80, 60)
    base = mix(base, col((.8, .7, .6)), sc * .4)
    rough = .4 + .15 * n
    h = .5 + .05 * n
    return finish(base, rough, np.zeros((S, S)), h, ao_from_height(h, .3), 1.0)

def mat_menu(seed=17):
    return mat_sign(seed, ("BURGER 6.90", "POMMES 3.20", "MENU 9.50"), bg=(.06, .06, .07), fg=(.95, .85, .35), accent=(.95, .30, .20))

MATS = {}
def make_material(name, gen, emission=None):
    maps = gen()
    paths = {k: save_img(f"{name}_{k}", maps[k]) for k in ("base", "orm", "normal", "ao")}
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    def load(p, cs):
        img = bpy.data.images.load(p, check_existing=True)
        img.colorspace_settings.name = cs
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        return t
    tb = load(paths["base"], "sRGB")
    to = load(paths["orm"], "Non-Color")
    tn = load(paths["normal"], "Non-Color")
    ta = load(paths["ao"], "Non-Color")
    nt.links.new(tb.outputs["Color"], bsdf.inputs["Base Color"])
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(to.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    grp = get_ao_group()
    g = nt.nodes.new("ShaderNodeGroup")
    g.node_tree = grp
    nt.links.new(ta.outputs["Color"], g.inputs["Occlusion"])
    if emission:
        bsdf.inputs["Emission Color"].default_value = (*emission[0], 1)
        bsdf.inputs["Emission Strength"].default_value = emission[1]
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat

def get_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    ng = bpy.data.node_groups.new(name, "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ng.nodes.new("NodeGroupInput")
    return ng

# ---------------------------------------------------------------- Geometrie
class MB:
    def __init__(self):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.slot = self.bm.faces.layers.int.new("slot")
        self.smooth = self.bm.faces.layers.int.new("smooth")

    def face(self, vs, uvs, slot, smooth=False):
        try:
            f = self.bm.faces.new(vs)
        except ValueError:
            return None
        f[self.slot] = slot
        f[self.smooth] = 1 if smooth else 0
        for l, uv in zip(f.loops, uvs):
            l[self.uv].uv = uv
        return f

    def box(self, center, size, slot, rot=None, taper_top=None, uvscale=1.0, uvfit=False):
        cx, cy, cz = center; sx, sy, sz = size
        hx, hy, hz = sx / 2, sy / 2, sz / 2
        tx, ty = (taper_top if taper_top else (1, 1))
        pts = [(-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
               (-hx * tx, -hy * ty, hz), (hx * tx, -hy * ty, hz), (hx * tx, hy * ty, hz), (-hx * tx, hy * ty, hz)]
        R = rot if rot is not None else Matrix.Identity(3)
        vs = [self.bm.verts.new(Vector(center) + R @ Vector(p)) for p in pts]
        quads = [((0, 3, 2, 1), (sy, sx)), ((4, 5, 6, 7), (sx, sy)), ((0, 1, 5, 4), (sx, sz)),
                 ((1, 2, 6, 5), (sy, sz)), ((2, 3, 7, 6), (sx, sz)), ((3, 0, 4, 7), (sy, sz))]
        for q, (a, b) in quads:
            if uvfit:
                uvs = [(0.01, 0.01), (0.99, 0.01), (0.99, 0.99), (0.01, 0.99)]
            else:
                uvs = [(0, 0), (a * uvscale, 0), (a * uvscale, b * uvscale), (0, b * uvscale)]
            self.face([vs[i] for i in q], uvs, slot)

    def tube(self, p0, p1, r, slot, sides=6, r1=None, caps=True, smooth=True, twist=0.0):
        p0 = Vector(p0); p1 = Vector(p1)
        d = p1 - p0
        L = d.length
        if L < 1e-6:
            return
        dn = d / L
        up = Vector((0, 0, 1)) if abs(dn.z) < 0.9 else Vector((0, 1, 0))
        xa = dn.cross(up).normalized(); ya = dn.cross(xa).normalized()
        r1 = r if r1 is None else r1
        A = []; B = []
        for i in range(sides):
            a = 2 * math.pi * i / sides + twist
            off = xa * math.cos(a) + ya * math.sin(a)
            A.append(self.bm.verts.new(p0 + off * r))
            B.append(self.bm.verts.new(p1 + off * r1))
        circ = 2 * math.pi * r
        for i in range(sides):
            j = (i + 1) % sides
            u0 = circ * i / sides; u1 = circ * (i + 1) / sides
            self.face([A[i], A[j], B[j], B[i]], [(u0, 0), (u1, 0), (u1, L), (u0, L)], slot, smooth)
        if caps:
            self.face(list(reversed(A)), [(0.5 + .5 * math.cos(2 * math.pi * i / sides), 0.5 + .5 * math.sin(2 * math.pi * i / sides)) for i in reversed(range(sides))], slot)
            self.face(B, [(0.5 + .5 * math.cos(2 * math.pi * i / sides), 0.5 + .5 * math.sin(2 * math.pi * i / sides)) for i in range(sides)], slot)

    def lathe(self, profile, slot, sides=8, center=(0, 0, 0), scale=(1, 1, 1), rot=None, cap_bottom=True, cap_top=True, smooth=True, phase=0.0):
        """profile: list of (radius, z) bottom->top"""
        R = rot if rot is not None else Matrix.Identity(3)
        c = Vector(center)
        rings = []
        for (r, z) in profile:
            ring = []
            for i in range(sides):
                a = 2 * math.pi * i / sides + phase
                p = Vector((r * math.cos(a) * scale[0], r * math.sin(a) * scale[1], z * scale[2]))
                ring.append(self.bm.verts.new(c + R @ p))
            rings.append(ring)
        v_acc = 0
        for k in range(len(profile) - 1):
            r0, z0 = profile[k]; r1, z1 = profile[k + 1]
            seg = math.hypot(r1 - r0, z1 - z0)
            for i in range(sides):
                j = (i + 1) % sides
                self.face([rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]],
                          [(i / sides, v_acc), ((i + 1) / sides, v_acc), ((i + 1) / sides, v_acc + seg), (i / sides, v_acc + seg)], slot, smooth)
            v_acc += seg
        if cap_bottom and profile[0][0] > 1e-5:
            self.face(list(reversed(rings[0])), [(0.5, 0.5)] * sides, slot)
        if cap_top and profile[-1][0] > 1e-5:
            self.face(rings[-1], [(0.5, 0.5)] * sides, slot)

    def torus(self, center, R, r, slot, maj=12, mnr=4, rot=None, scale=(1, 1, 1), smooth=True):
        Rm = rot if rot is not None else Matrix.Identity(3)
        c = Vector(center)
        grid = []
        for i in range(maj):
            a = 2 * math.pi * i / maj
            row = []
            for j in range(mnr):
                b = 2 * math.pi * j / mnr
                rr = R + r * math.cos(b)
                p = Vector((rr * math.cos(a) * scale[0], rr * math.sin(a) * scale[1], r * math.sin(b) * scale[2]))
                row.append(self.bm.verts.new(c + Rm @ p))
            grid.append(row)
        for i in range(maj):
            for j in range(mnr):
                i2 = (i + 1) % maj; j2 = (j + 1) % mnr
                self.face([grid[i][j], grid[i2][j], grid[i2][j2], grid[i][j2]],
                          [(i / maj, j / mnr), ((i + 1) / maj, j / mnr), ((i + 1) / maj, (j + 1) / mnr), (i / maj, (j + 1) / mnr)], slot, smooth)

    def prism(self, poly2d, y0, y1, slot):
        """Polygon in XZ, extrudiert entlang Y"""
        A = [self.bm.verts.new((x, y0, z)) for x, z in poly2d]
        B = [self.bm.verts.new((x, y1, z)) for x, z in poly2d]
        n = len(poly2d)
        self.face(list(reversed(A)), [(poly2d[i][0], poly2d[i][1]) for i in reversed(range(n))], slot)
        self.face(B, [(x, z) for x, z in poly2d], slot)
        for i in range(n):
            j = (i + 1) % n
            self.face([A[i], A[j], B[j], B[i]], [(0, 0), (1, 0), (1, 1), (0, 1)], slot)

    def wedge(self, center, size, slot, rot=None):
        sx, sy, sz = size
        pts = [(-sx/2, -sy/2, -sz/2), (-sx/2, sy/2, -sz/2), (-sx/2, 0, sz/2),
               (sx/2, -sy/2, -sz/2), (sx/2, sy/2, -sz/2), (sx/2, 0, sz/2)]
        R = rot if rot is not None else Matrix.Identity(3)
        vs = [self.bm.verts.new(Vector(center) + R @ Vector(p)) for p in pts]
        self.face([vs[0], vs[2], vs[1]], [(0, 0), (0.5, 1), (1, 0)], slot)
        self.face([vs[3], vs[4], vs[5]], [(0, 0), (1, 0), (0.5, 1)], slot)
        for a, b in ((0, 1), (1, 2), (2, 0)):
            self.face([vs[a], vs[b], vs[b + 3], vs[a + 3]], [(0, 0), (1, 0), (1, 0.4), (0, 0.4)], slot)

    def build(self, name, materials):
        me = bpy.data.meshes.new(name)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        self.bm.to_mesh(me)
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        for m in materials:
            me.materials.append(m)
        for p, f in zip(me.polygons, self.bm.faces):
            p.material_index = f[self.slot]
            p.use_smooth = bool(f[self.smooth])
        self.bm.free()
        return ob

def rot_xyz(rx=0, ry=0, rz=0):
    return Euler((math.radians(rx), math.radians(ry), math.radians(rz)), 'XYZ').to_matrix()

def finalize(ob):
    me = ob.data
    # triangulieren + minZ auf 0, XY zentrieren
    bm = bmesh.new(); bm.from_mesh(me)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    xs = [v.co.x for v in me.vertices]; ys = [v.co.y for v in me.vertices]; zs = [v.co.z for v in me.vertices]
    cx = (min(xs) + max(xs)) / 2; cy = (min(ys) + max(ys)) / 2; mz = min(zs)
    for v in me.vertices:
        v.co.x -= cx; v.co.y -= cy; v.co.z -= mz
    ob.location = (0, 0, 0); ob.rotation_euler = (0, 0, 0); ob.scale = (1, 1, 1)
    me.update()
    return sum(len(p.vertices) - 2 for p in me.polygons)

def export_glb(ob, path):
    for o in bpy.context.scene.objects:
        o.select_set(False)
    ob.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True,
                              export_apply=True, export_image_format='JPEG', export_image_quality=85,
                              export_jpeg_quality=85, export_cameras=False, export_lights=False,
                              export_normals=True, export_texcoords=True)

# ---------------------------------------------------------------- Props
def build_cart(M):
    mb = MB()
    CH, RD, RB, PL = 0, 1, 2, 3
    # Korb: hinten y=+0.40, vorne y=-0.45; unten schmaler
    zb, zt = 0.36, 0.92
    def corners(z):
        t = (z - zb) / (zt - zb)
        hw_b = 0.22 + 0.05 * t; hw_f = 0.19 + 0.05 * t
        yb = 0.40 - 0.02 * t; yf = -0.45 - 0.05 * t
        return hw_b, hw_f, yb, yf
    # Rahmenrohre
    for z, r in ((zb, 0.012), (zt, 0.014)):
        hb, hf, yb, yf = corners(z)
        mb.tube((-hb, yb, z), (hb, yb, z), r, CH, 4)
        mb.tube((-hf, yf, z), (hf, yf, z), r, CH, 4)
        mb.tube((-hb, yb, z), (-hf, yf, z), r, CH, 4)
        mb.tube((hb, yb, z), (hf, yf, z), r, CH, 4)
    hb, hf, yb, yf = corners(zb)
    Hb, Hf, Yb, Yf = corners(zt)
    for (x0, y0, x1, y1) in ((-hb, yb, -Hb, Yb), (hb, yb, Hb, Yb), (-hf, yf, -Hf, Yf), (hf, yf, Hf, Yf)):
        mb.tube((x0, y0, zb), (x1, y1, zt), 0.011, CH, 4)
    # Draehte Boden (laengs + quer)
    for i in range(5):
        f = -1 + 2 * i / 4
        mb.tube((f * hb * .92, yb - .01, zb), (f * hf * .92, yf + .01, zb), 0.004, CH, 3, caps=False)
    for i in range(5):
        t = i / 4
        y = yb + (yf - yb) * t
        hw = hb + (hf - hb) * t
        mb.tube((-hw, y, zb + .006), (hw, y, zb + .006), 0.004, CH, 3, caps=False)
    # Seitenwaende: vertikale Draehte + horizontale Baender
    for side in (-1, 1):
        for i in range(1, 6):
            t = i / 6
            y0 = yb + (yf - yb) * t; x0 = side * (hb + (hf - hb) * t) * .99
            y1 = Yb + (Yf - Yb) * t; x1 = side * (Hb + (Hf - Hb) * t) * .99
            mb.tube((x0, y0, zb), (x1, y1, zt), 0.0035, CH, 3, caps=False)
        for k, zz in enumerate((0.54, 0.74)):
            a, b, ybb, yff = corners(zz)
            dent = 0.0
            mb.tube((side * a, ybb, zz), (side * b, yff, zz), 0.004, CH, 3, caps=False)
    # Vorderwand + Rueckwand vertikal
    for i in range(1, 5):
        f = -1 + 2 * i / 5
        mb.tube((f * hf * .95, yf, zb), (f * Hf * .95, Yf, zt), 0.0035, CH, 3, caps=False)
        mb.tube((f * hb * .95, yb, zb), (f * Hb * .95, Yb, zt - .0), 0.0035, CH, 3, caps=False)
    for zz in (0.55, 0.74):
        a, b, ybb, yff = corners(zz)
        mb.tube((-b, yff, zz), (b, yff, zz), 0.004, CH, 3, caps=False)
        mb.tube((-a, ybb, zz), (a, ybb, zz), 0.004, CH, 3, caps=False)
    # Kindersitzklappe (hinten innen, leicht offen gekippt)
    mb.box((0.0, 0.30, 0.66), (0.40, 0.012, 0.26), PL, rot=rot_xyz(-14, 0, 0))
    mb.tube((-0.20, 0.385, 0.80), (0.20, 0.385, 0.80), 0.008, CH, 4)  # Scharnier
    mb.box((0.0, 0.355, 0.47), (0.40, 0.10, 0.012), PL, rot=rot_xyz(6, 0, 0))  # Sitzflaeche
    # Beine / Gestell
    for sx in (-1, 1):
        mb.tube((sx * 0.20, 0.34, 0.12), (sx * 0.215, 0.30, zb), 0.013, CH, 4)
        mb.tube((sx * 0.19, -0.30, 0.12), (sx * 0.19, -0.36, zb), 0.013, CH, 4)
        mb.tube((sx * 0.20, 0.36, 0.13), (sx * 0.19, -0.32, 0.13), 0.011, CH, 4)
    mb.tube((-0.20, 0.30, 0.13), (0.20, 0.30, 0.13), 0.011, CH, 4)
    mb.tube((-0.19, -0.30, 0.13), (0.19, -0.30, 0.13), 0.011, CH, 4)
    # unterer Ablagekorb
    for i in range(3):
        x = -0.14 + 0.14 * i
        mb.tube((x, 0.30, 0.145), (x * 0.9, -0.30, 0.145), 0.0035, CH, 3, caps=False)
    for y in (0.05, -0.22):
        mb.tube((-0.17, y, 0.15), (0.17, y, 0.15), 0.0035, CH, 3, caps=False)
    # Griffstangen + roter Griff
    for sx in (-1, 1):
        mb.tube((sx * Hb, Yb, zt - .02), (sx * 0.27, 0.52, 1.02), 0.013, CH, 4)
    mb.tube((-0.30, 0.525, 1.02), (0.30, 0.525, 1.02), 0.021, RD, 7)
    mb.tube((-0.275, 0.52, 1.02), (0.275, 0.52, 1.02), 0.014, CH, 5, caps=False)
    # Rollen mit asymmetrischer Lenkstellung
    wheels = [(-0.20, 0.36, 12), (0.20, 0.36, -27), (-0.19, -0.32, 41), (0.19, -0.32, -6)]
    for (x, y, yaw) in wheels:
        Rz = rot_xyz(0, 0, yaw)
        # Gabel
        mb.box((x, y, 0.105), (0.05, 0.035, 0.035), CH, rot=Rz)
        for s in (-1, 1):
            off = Rz @ Vector((s * 0.024, 0, 0))
            mb.box((x + off.x, y + off.y, 0.075), (0.006, 0.03, 0.05), CH, rot=Rz)
        # Rad: Zylinderachse entlang lokaler X
        axis = Rz @ Vector((1, 0, 0))
        c = Vector((x, y, 0.058))
        mb.tube(c - axis * 0.017, c + axis * 0.017, 0.058, RB, 6)
        mb.tube(c - axis * 0.019, c + axis * 0.019, 0.02, PL, 6)
    ob = mb.build("prop_shopping_cart", M)
    # Delle: linke Seitenwand in der Mitte nach innen druecken
    for v in ob.data.vertices:
        if v.co.x < -0.15 and 0.45 < v.co.z < 0.85 and -0.25 < v.co.y < 0.2:
            w = math.exp(-((v.co.y + 0.02) ** 2) / 0.03 - ((v.co.z - 0.66) ** 2) / 0.025)
            v.co.x += 0.045 * w
        if v.co.x > 0.15 and 0.6 < v.co.z < 0.9 and 0.1 < v.co.y < 0.38:
            w = math.exp(-((v.co.y - 0.24) ** 2) / 0.02 - ((v.co.z - 0.76) ** 2) / 0.02)
            v.co.x -= 0.02 * w
    return ob

def build_kiosk(M):
    mb = MB()
    WD, DK, FIR, CL, SG, GF = 0, 1, 2, 3, 4, 5
    # Sockel + Korpus
    mb.box((0, 0, 0.06), (2.30, 1.70, 0.12), DK)
    mb.box((0, 0.05, 0.62), (2.10, 1.45, 1.00), WD)
    # Bretter-Akzente vorne (vertikale Leisten)
    for x in (-0.95, -0.5, 0.0, 0.48, 0.95):
        mb.box((x, -0.685, 0.62), (0.05, 0.02, 0.98), DK)
    # Theke vorne, leicht ueberstehend
    mb.box((0, -0.80, 1.15), (2.40, 0.42, 0.06), DK)
    mb.box((0, -0.66, 1.05), (2.20, 0.05, 0.14), CL)  # Girlandenband unter Theke
    # Eckpfosten
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.box((sx * 1.02, 0.05 + sy * 0.70, 1.66), (0.10, 0.10, 2.00 - 1.12 + 0.0 + 0.0), WD) if False else None
    for sx in (-1, 1):
        mb.box((sx * 1.02, -0.65, 1.72), (0.10, 0.10, 1.12), WD)
        mb.box((sx * 1.02, 0.75, 1.72), (0.10, 0.10, 1.12), WD)
    # Rueckwand oben offen? Rueckwand bis Dach
    mb.box((0, 0.75, 1.70), (2.04, 0.05, 1.08), WD)
    # Seiten halbhoch
    for sx in (-1, 1):
        mb.box((sx * 1.04, 0.05, 1.36), (0.04, 1.40, 0.42), WD)
    # Dach: Satteldach aus Tannen-Platten, First entlang X
    # zwei Dachflaechen
    ang = math.degrees(math.atan2(0.62, 1.05))
    mb.box((0, -0.50, 2.56), (2.70, 1.22, 0.07), FIR, rot=rot_xyz(-ang, 0, 0))
    mb.box((0, 0.60, 2.56), (2.70, 1.22, 0.07), FIR, rot=rot_xyz(ang, 0, 0))
    # Tannenzweige als ueberlappende Reihen (asymmetrisch)
    rr = random.Random(7)
    for row in range(3):
        t = row / 2
        for side in (-1, 1):
            yy = side * (0.08 + t * 1.02)
            zz = 2.90 - t * 0.64 + 0.05
            n = 3
            for i in range(n):
                x = -1.25 + i * (2.5 / (n - 1)) + rr.uniform(-0.04, 0.04)
                L = 0.30 + rr.uniform(-0.05, 0.08)
                tilt = rr.uniform(-6, 6)
                mb.wedge((x, yy + side * 0.05, zz), (0.62 + rr.uniform(-.04, .06), L * 1.3, 0.07), FIR,
                       rot=rot_xyz(side * (ang + 8), tilt, rr.uniform(-8, 8)))
    # Firstbalken + kleiner Tannenwipfel
    mb.tube((-1.36, 0.05, 2.92), (1.36, 0.05, 2.92), 0.045, DK, 5)
    mb.lathe([(0.16, 0), (0.11, 0.16), (0.13, 0.17), (0.07, 0.32), (0.085, 0.33), (0.0, 0.50)], FIR, 6, center=(0.15, 0.05, 2.94))
    # Giebel-Dreiecke
    mb.prism([(-1.02, 2.27), (1.02, 2.27), (0.0, 2.88)], -0.0, 0.0, WD) if False else None
    for sx, yy in ((-1, -0.66), (1, 0.76)):
        pass
    # Girlande vorne unter Dachkante, durchhaengend
    pts = []
    for i in range(9):
        t = i / 8
        x = -1.25 + 2.5 * t
        sag = 0.10 * math.sin(math.pi * ((t * 2) % 1.0))
        pts.append((x, -1.02, 2.22 - sag))
    for a, b in zip(pts[:-1], pts[1:]):
        mb.tube(a, b, 0.035, CL, 4)
    # Schleifen
    for x in (-0.62, 0.64):
        mb.box((x, -1.04, 2.10), (0.10, 0.04, 0.12), CL, rot=rot_xyz(0, 18, 0))
    # Kranz an der Front, leicht aussermittig
    Rt = rot_xyz(90, 0, 0)
    mb.torus((-0.55, -0.70, 0.66), 0.17, 0.045, FIR, 10, 4, rot=Rt)
    mb.box((-0.55, -0.745, 0.50), (0.07, 0.02, 0.10), CL, rot=rot_xyz(0, 20, 0))
    # Schild / Preistafel rechts an Front, leicht schief
    mb.box((0.52, -0.70, 0.64), (0.62, 0.025, 0.46), SG, rot=rot_xyz(0, -4, 0), uvfit=True)
    # Haengeschild seitlich
    mb.box((1.12, -0.30, 1.62), (0.03, 0.40, 0.30), SG, rot=rot_xyz(0, 0, 3))
    # Theken-Requisiten asymmetrisch: Geschenke links, Becher rechts, ein umgekippter Becher
    mb.box((-0.85, -0.80, 1.27), (0.26, 0.24, 0.18), GF, rot=rot_xyz(0, 0, 12))
    mb.box((-0.80, -0.79, 1.42), (0.18, 0.17, 0.13), GF, rot=rot_xyz(0, 0, -17))
    mb.box((-0.50, -0.84, 1.25), (0.20, 0.20, 0.14), GF, rot=rot_xyz(0, 0, 5))
    mb.box((-0.22, -0.76, 1.23), (0.14, 0.14, 0.10), GF, rot=rot_xyz(0, 0, 28))
    for (x, y) in ((0.35, -0.82), (0.50, -0.76), (0.62, -0.86)):
        mb.lathe([(0.035, 0), (0.042, 0.10)], GF, 7, center=(x, y, 1.18))
        mb.box((x + 0.048, y, 1.23), (0.012, 0.012, 0.045), GF)
    # umgekippter Becher
    mb.lathe([(0.035, 0), (0.042, 0.10)], GF, 7, center=(0.86, -0.80, 1.215), rot=rot_xyz(0, 90, 25))
    # Topf / Kanne
    mb.lathe([(0.09, 0), (0.11, 0.20), (0.08, 0.22)], DK, 8, center=(0.05, -0.80, 1.18))
    ob = mb.build("prop_holiday_kiosk", M)
    return ob

def build_armor(M):
    mb = MB()
    OK, ST, LE, SH = 0, 1, 2, 3
    # Sockel
    mb.lathe([(0.42, 0), (0.44, 0.04), (0.40, 0.10), (0.36, 0.12)], OK, 8, phase=math.pi / 8)
    mb.box((0, 0, 0.15), (0.62, 0.50, 0.06), OK)
    # Pfosten
    mb.box((0, 0.06, 0.92), (0.10, 0.10, 1.50), OK)
    # Kreuzstange Schultern, leicht schief
    mb.box((0, 0.06, 1.50), (0.78, 0.07, 0.07), OK, rot=rot_xyz(0, 3, 0))
    # Halsstab
    mb.tube((0, 0.06, 1.55), (0, 0.06, 1.78), 0.035, OK, 6)
    # Kuerass: Brustpanzer als Lathe mit ovalem Querschnitt
    prof = [(0.17, 0.0), (0.21, 0.10), (0.235, 0.26), (0.22, 0.40), (0.17, 0.50), (0.13, 0.55)]
    mb.lathe(prof, ST, 8, center=(0, -0.02, 0.92), scale=(1.0, 0.72, 1.0), phase=math.pi / 8)
    # Bauchreifen / Mittelgrat
    mb.lathe([(0.238, 0.0), (0.245, 0.035)], ST, 8, center=(0, -0.02, 1.16), scale=(1.0, 0.72, 1.0), phase=math.pi / 8, cap_bottom=False, cap_top=False)
    # Guertel Leder
    mb.lathe([(0.215, 0), (0.218, 0.05)], LE, 8, center=(0, -0.02, 0.93), scale=(1.0, 0.74, 1.0), phase=math.pi / 8, cap_bottom=False, cap_top=False)
    # Schulterplatten, eine leicht verdreht/haengend
    mb.lathe([(0.15, 0.0), (0.14, 0.05), (0.10, 0.12), (0.05, 0.16)], ST, 7, center=(-0.30, -0.02, 1.40), scale=(1.1, 0.9, 1), rot=rot_xyz(0, -28, 0))
    mb.lathe([(0.15, 0.0), (0.14, 0.05), (0.10, 0.12), (0.05, 0.16)], ST, 7, center=(0.31, -0.02, 1.37), scale=(1.1, 0.9, 1), rot=rot_xyz(8, 40, 12))
    # Armschienen haengend
    mb.lathe([(0.055, 0), (0.065, 0.22), (0.06, 0.30)], ST, 6, center=(-0.36, -0.02, 1.06), rot=rot_xyz(0, 4, 0))
    mb.lathe([(0.055, 0), (0.065, 0.22), (0.06, 0.30)], ST, 6, center=(0.37, -0.03, 1.02), rot=rot_xyz(0, -9, 0))
    # Helm oben, leicht gedreht und geneigt
    hp = [(0.13, 0.0), (0.145, 0.06), (0.14, 0.16), (0.11, 0.24), (0.05, 0.29), (0.0, 0.31)]
    mb.lathe(hp, ST, 8, center=(0.0, 0.05, 1.76), rot=rot_xyz(-4, 0, 22), phase=math.pi / 8)
    # Visier-Schlitz als dunkles Band
    mb.lathe([(0.146, 0), (0.147, 0.035)], LE, 8, center=(0.0, 0.05, 1.83), rot=rot_xyz(-4, 0, 22), phase=math.pi / 8, cap_bottom=False, cap_top=False)
    # Helmbusch-Halter
    mb.box((0.0, 0.05, 2.08), (0.025, 0.20, 0.05), LE, rot=rot_xyz(0, 0, 22))
    # Schild angelehnt, leicht gedreht
    shield_poly = [(-0.24, 0.62), (0.24, 0.62), (0.26, 0.30), (0.18, 0.10), (0.0, 0.0), (-0.18, 0.10), (-0.26, 0.30)]
    # Schild als Prisma, dann drehen/kippen -> direkt transformieren
    tmp_start = len(mb.bm.verts)
    mb.prism(shield_poly, 0.0, 0.035, SH)
    mb.bm.verts.ensure_lookup_table()
    Rs = rot_xyz(-12, 0, 24)
    for v in mb.bm.verts[tmp_start:]:
        p = Vector((v.co.x, v.co.y, v.co.z))
        v.co = Vector((0.50, -0.30, 0.12)) + Rs @ p
    # Schildbuckel
    mb.lathe([(0.07, 0), (0.05, 0.04), (0.0, 0.06)], ST, 7, center=Vector((0.50, -0.30, 0.12)) + Rs @ Vector((0, -0.0, 0.34)), rot=Rs @ rot_xyz(-90, 0, 0))
    # Schwert am Sockel angelehnt
    mb.box((-0.40, -0.22, 0.55), (0.05, 0.015, 0.86), ST, rot=rot_xyz(-10, 14, 0))
    mb.box((-0.50, -0.30, 0.20), (0.20, 0.03, 0.03), LE, rot=rot_xyz(-10, 14, 0))
    ob = mb.build("prop_armor_rack", M)
    return ob

def build_food(M):
    mb = MB()
    SS, DS, TR, MN, RD = 0, 1, 2, 3, 4
    # Korpus
    mb.box((0, 0.05, 0.06), (2.40, 0.95, 0.12), DS)  # Sockel
    mb.box((0, 0.05, 0.51), (2.36, 0.90, 0.80), SS)
    mb.box((0, 0.05, 0.93), (2.46, 1.00, 0.05), SS)  # Arbeitsplatte
    # Frontblende Fugen
    for x in (-0.78, 0.0, 0.78):
        mb.box((x, -0.405, 0.51), (0.015, 0.01, 0.76), DS)
    mb.box((0, -0.41, 0.80), (2.30, 0.012, 0.03), DS)
    # Menueleiste vorne oben
    mb.box((0, -0.42, 0.86), (2.36, 0.02, 0.12), MN, uvfit=True)
    # Fritteuse rechts: Becken eingelassen + Koerbe
    mb.box((0.62, 0.08, 0.965), (0.86, 0.62, 0.03), DS)
    for x in (0.42, 0.82):
        mb.box((x, 0.08, 0.975), (0.34, 0.52, 0.02), DS)
    # Frittierkoerbe, einer schraeg eingehaengt
    def basket(cx, cy, cz, rz, tilt):
        R = rot_xyz(tilt, 0, rz)
        mb.box((cx, cy, cz), (0.28, 0.40, 0.012), SS, rot=R)
        for s in (-1, 1):
            off = R @ Vector((s * 0.14, 0, 0.07))
            mb.box((cx + off.x, cy + off.y, cz + off.z), (0.012, 0.40, 0.14), SS, rot=R)
            off = R @ Vector((0, s * 0.20, 0.07))
            mb.box((cx + off.x, cy + off.y, cz + off.z), (0.28, 0.012, 0.14), SS, rot=R)
        h = R @ Vector((0, 0.30, 0.16))
        mb.tube((cx + h.x, cy + h.y, cz + h.z - 0.0), (cx + h.x, cy + h.y + 0.0, cz + h.z), 0.012, RD, 4) if False else None
        a = Vector((cx, cy, cz)) + R @ Vector((0, 0.20, 0.10))
        b = Vector((cx, cy, cz)) + R @ Vector((0, 0.46, 0.20))
        mb.tube(a, b, 0.014, RD, 5)
    basket(0.42, 0.06, 0.99, 0, 0)
    basket(0.83, 0.10, 1.02, 9, -16)
    # Grillplatte links mit Rillen
    mb.box((-0.62, 0.08, 0.965), (0.90, 0.64, 0.03), DS)
    for i in range(6):
        mb.box((-0.62, -0.18 + i * 0.10, 0.985), (0.84, 0.025, 0.012), SS)
    # Burger / Bratlinge asymmetrisch
    for (x, y, r) in ((-0.85, -0.05, 0.07), (-0.62, 0.12, 0.065), (-0.45, -0.10, 0.07), (-0.72, 0.25, 0.06)):
        mb.tube((x, y, 0.99), (x, y, 1.015), r, TR, 7)
    # Warmhalte-Aufsatz hinten links mit Lampe
    mb.box((-0.62, 0.40, 1.12), (0.92, 0.16, 0.34), SS)
    mb.box((-0.62, 0.31, 1.12), (0.86, 0.02, 0.26), MN, uvfit=True)
    # Dunstabzugshaube abgeschraegt, getragen von zwei hinteren Pfosten
    for sx in (-1, 1):
        mb.box((sx * 1.12, 0.46, 1.55), (0.07, 0.07, 1.20), SS)
    # Haube: Trapez, vorne hoeher offen -> abgeschraegt
    # Unterkante z=1.95, Oberkante z=2.35; vorne tiefer Rand
    start = len(mb.bm.verts)
    mb.box((0, 0.02, 2.16), (2.46, 1.02, 0.40), SS, taper_top=(0.80, 0.78))
    # Schraege Front: vordere untere Vertices nach oben? Einfacher: Haube als Ganzes kippen
    mb.bm.verts.ensure_lookup_table()
    Rk = rot_xyz(-7, 0, 0)
    for v in mb.bm.verts[start:]:
        v.co = Vector((0, 0.02, 2.16)) + Rk @ (v.co - Vector((0, 0.02, 2.16)))
    # Haubenrand unten
    mb.box((0, -0.46, 1.93), (2.48, 0.05, 0.08), DS, rot=Rk)
    # Abluftrohr
    mb.tube((0.0, 0.05, 2.36), (0.0, 0.05, 2.62), 0.16, SS, 8)
    # Tabletts versetzt auf der Theke vorne
    mb.box((-0.95, -0.30, 0.965), (0.36, 0.26, 0.015), TR, rot=rot_xyz(0, 0, 7))
    mb.box((-0.90, -0.28, 0.982), (0.36, 0.26, 0.015), TR, rot=rot_xyz(0, 0, -5))
    mb.box((0.05, -0.32, 0.965), (0.34, 0.25, 0.015), TR, rot=rot_xyz(0, 0, 14))
    # Pommes-Tueten
    mb.box((0.02, -0.32, 1.03), (0.09, 0.05, 0.10), RD, rot=rot_xyz(0, 0, 14))
    mb.box((-0.92, -0.28, 1.04), (0.09, 0.05, 0.10), RD, rot=rot_xyz(6, 0, -20))
    # Getraenkebecher
    mb.lathe([(0.035, 0), (0.045, 0.14)], TR, 7, center=(0.30, -0.30, 0.955))
    mb.lathe([(0.035, 0), (0.045, 0.14)], TR, 7, center=(-0.30, -0.34, 0.955), rot=rot_xyz(90, 0, 30))
    ob = mb.build("prop_food_counter", M)
    return ob

# ---------------------------------------------------------------- GLB-Check
def read_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, ver, length = struct.unpack('<III', data[:12])
    assert magic == 0x46546C67
    off = 12; js = None; bin_ = b''
    while off < length:
        clen, ctype = struct.unpack('<II', data[off:off + 8])
        chunk = data[off + 8:off + 8 + clen]
        if ctype == 0x4E4F534A:
            js = json.loads(chunk)
        elif ctype == 0x004E4942:
            bin_ = chunk
        off += 8 + clen
    return js, bin_

def jpeg_size(b):
    i = 2
    while i < len(b):
        if b[i] != 0xFF:
            i += 1; continue
        m = b[i + 1]
        if m in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack('>HH', b[i + 5:i + 9])
            return w, h
        L = struct.unpack('>H', b[i + 2:i + 4])[0]
        i += 2 + L
    return None

def check_glb(path):
    js, bin_ = read_glb(path)
    tris = 0; prims = 0
    miny = 1e9
    for mesh in js.get('meshes', []):
        for p in mesh['primitives']:
            prims += 1
            if 'indices' in p:
                tris += js['accessors'][p['indices']]['count'] // 3
            else:
                tris += js['accessors'][p['attributes']['POSITION']]['count'] // 3
    # Welt-minY ueber Node-Transforms (nur Translation/Scale erwartet)
    for n in js.get('nodes', []):
        if 'mesh' in n:
            t = n.get('translation', [0, 0, 0]); s = n.get('scale', [1, 1, 1])
            for p in js['meshes'][n['mesh']]['primitives']:
                a = js['accessors'][p['attributes']['POSITION']]
                miny = min(miny, a['min'][1] * s[1] + t[1])
    mats = js.get('materials', [])
    occ = [m.get('occlusionTexture') is not None for m in mats]
    imgs = []
    bvs = js.get('bufferViews', [])
    for im in js.get('images', []):
        bv = bvs[im['bufferView']]
        b = bin_[bv.get('byteOffset', 0):bv.get('byteOffset', 0) + bv['byteLength']]
        imgs.append((im.get('mimeType'), jpeg_size(b) if b[:2] == b'\xff\xd8' else None))
    nodes = js.get('nodes', [])
    return dict(file=os.path.basename(path), bytes=os.path.getsize(path), tris=tris, prims=prims,
                minY=round(miny, 6), cameras=len(js.get('cameras', [])), lights=len(js.get('extensions', {}).get('KHR_lights_punctual', {}).get('lights', [])),
                materials=len(mats), occlusion=f"{sum(occ)}/{len(mats)}", images=len(imgs),
                image_types=sorted(set(str(i) for i in imgs)),
                node_transforms=[(n.get('translation'), n.get('rotation'), n.get('scale')) for n in nodes],
                has_mr=[('metallicRoughnessTexture' in m.get('pbrMetallicRoughness', {})) for m in mats],
                has_base=[('baseColorTexture' in m.get('pbrMetallicRoughness', {})) for m in mats],
                has_normal=[('normalTexture' in m) for m in mats])

# ---------------------------------------------------------------- Render QA
def setup_render():
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = 1920
    sc.render.resolution_y = 470
    sc.render.image_settings.file_format = 'PNG'
    sc.view_settings.view_transform = 'AgX' if 'AgX' in [v.identifier for v in sc.view_settings.bl_rna.properties['view_transform'].enum_items] else 'Standard'
    try:
        sc.eevee.taa_render_samples = 64
    except Exception:
        pass
    try:
        sc.eevee.use_raytracing = True
    except Exception:
        pass

def add_stage(clay=False):
    # Boden
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, 0))
    fl = bpy.context.object
    m = bpy.data.materials.new("floor")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (.62, .60, .57, 1) if not clay else (.55, .55, .55, 1)
    b.inputs["Roughness"].default_value = .35 if not clay else .8
    fl.data.materials.append(m)
    # Rueckwand
    bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 6, 0), rotation=(math.radians(90), 0, 0))
    bw = bpy.context.object
    m2 = bpy.data.materials.new("wall")
    m2.use_nodes = True
    b2 = m2.node_tree.nodes["Principled BSDF"]
    b2.inputs["Base Color"].default_value = (.30, .27, .25, 1) if not clay else (.42, .42, .42, 1)
    b2.inputs["Roughness"].default_value = .9
    bw.data.materials.append(m2)
    world = bpy.data.worlds.new("w")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (1.0, .86, .70, 1) if not clay else (.8, .8, .8, 1)
    bg.inputs[1].default_value = 0.35 if not clay else 0.6
    def area(name, loc, rot, size, power, color):
        ld = bpy.data.lights.new(name, 'AREA')
        ld.energy = power; ld.size = size; ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc; lo.rotation_euler = rot
        bpy.context.scene.collection.objects.link(lo)
    if not clay:
        area("key", (-4, -6, 7), (math.radians(40), math.radians(-20), 0), 6, 2500, (1.0, .88, .72))
        area("fill", (6, -5, 4), (math.radians(60), math.radians(30), 0), 5, 900, (.85, .90, 1.0))
        area("rim", (0, 5, 6), (math.radians(-40), 0, 0), 6, 1500, (1.0, .8, .6))
    else:
        area("key", (-4, -6, 7), (math.radians(40), math.radians(-20), 0), 5, 2200, (1, 1, 1))
        area("fill", (6, -5, 4), (math.radians(60), math.radians(30), 0), 5, 800, (1, 1, 1))
    cd = bpy.data.cameras.new("cam")
    cd.type = 'ORTHO'
    cd.ortho_scale = 9.2
    cam = bpy.data.objects.new("cam", cd)
    bpy.context.scene.collection.objects.link(cam)
    cam.location = (0, -12, 5.2)
    direction = Vector((0, 0, 1.15)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.camera = cam

def render_rows(props, tri_counts):
    rows = {}
    for mode in ("final", "clay"):
        bpy.ops.wm.read_factory_settings(use_empty=True)
        setup_render()
        add_stage(clay=(mode == "clay"))
        xs = [-3.35, -1.15, 1.10, 3.35]
        clay_mat = bpy.data.materials.new("clay")
        clay_mat.use_nodes = True
        cb = clay_mat.node_tree.nodes["Principled BSDF"]
        cb.inputs["Base Color"].default_value = (.78, .76, .72, 1)
        cb.inputs["Roughness"].default_value = .85
        wire_mat = bpy.data.materials.new("wire")
        wire_mat.use_nodes = True
        wb = wire_mat.node_tree.nodes["Principled BSDF"]
        wb.inputs["Base Color"].default_value = (.05, .05, .06, 1)
        wb.inputs["Roughness"].default_value = .9
        for (name, x) in zip(props, xs):
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, name + ".glb"))
            new = [o for o in bpy.data.objects if o not in before]
            for o in new:
                if o.type in ('CAMERA', 'LIGHT'):
                    bpy.data.objects.remove(o)
            meshes = [o for o in new if o.type == 'MESH']
            roots = [o for o in new if o.parent is None]
            for r in roots:
                r.location.x += x
                r.rotation_euler.z += math.radians(-18)
            bpy.context.view_layer.update()
            if mode == "clay":
                for o in meshes:
                    o.data.materials.clear()
                    o.data.materials.append(clay_mat)
                    for p in o.data.polygons:
                        p.material_index = 0
                    w = o.copy(); w.data = o.data.copy()
                    bpy.context.scene.collection.objects.link(w)
                    w.data.materials.clear(); w.data.materials.append(wire_mat)
                    mod = w.modifiers.new("wf", 'WIREFRAME')
                    mod.thickness = 0.006
                    mod.use_replace = True
        p = f"/tmp/mila_wave5/row_{mode}.png"
        bpy.context.scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        rows[mode] = p
    return rows

def compose(rows, props, tri_counts, checks):
    from PIL import Image, ImageDraw, ImageFont
    W, H = 1920, 1080
    canvas = Image.new("RGB", (W, H), (28, 26, 24))
    top = Image.open(rows["final"]).convert("RGB")
    bot = Image.open(rows["clay"]).convert("RGB")
    canvas.paste(top, (0, 70))
    canvas.paste(bot, (0, 540 + 40))
    d = ImageDraw.Draw(canvas)
    try:
        fb = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
        fr = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
        f_title = ImageFont.truetype(fb, 34)
        f_lab = ImageFont.truetype(fb, 24)
        f_small = ImageFont.truetype(fr, 20)
    except Exception:
        f_title = f_lab = f_small = ImageFont.load_default()
    d.text((30, 18), "Wintermall: Blackest Friday  |  Wave-5 Mall-Props  |  oben: Final PBR   unten: Clay + Wireframe", font=f_title, fill=(240, 225, 200))
    tag = "NEU 25.12.2026"
    tw = d.textlength(tag, font=f_title)
    d.rectangle((W - tw - 60, 12, W - 20, 58), fill=(180, 40, 30))
    d.text((W - tw - 40, 18), tag, font=f_title, fill=(255, 245, 230))
    centers = [int(1920 * (0.5 + x / 9.2)) for x in (-3.35, -1.15, 1.10, 3.35)]
    for i, name in enumerate(props):
        c = checks[name]
        lab = f"{name}   {c['tris']} Tris   {c['materials']} Mat.   AO {c['occlusion']}"
        for yy in (505, 1046):
            tw = d.textlength(lab, font=f_lab)
            x = centers[i] - tw / 2
            d.rectangle((x - 10, yy, x + tw + 10, yy + 32), fill=(20, 18, 16))
            d.text((x, yy + 3), lab, font=f_lab, fill=(235, 225, 205))
    canvas.save(os.path.join(OUT, "props_qa.jpg"), quality=88)

# ---------------------------------------------------------------- Main
def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    M_cart = [make_material("cart_chrome", mat_chrome), make_material("cart_grip_red", mat_red_plastic),
              make_material("cart_rubber", mat_rubber), make_material("cart_seat_plastic", mat_dark_plastic)]
    M_kiosk = [make_material("kiosk_wood", lambda: mat_wood(5, (.48, .30, .15), 5, True)),
               make_material("kiosk_darkwood", lambda: mat_wood(15, (.28, .16, .08), 3, False)),
               make_material("kiosk_fir", mat_fir), make_material("kiosk_garland", mat_festive_cloth),
               make_material("kiosk_sign", mat_sign), make_material("kiosk_gifts", mat_gifts)]
    M_armor = [make_material("armor_oak", mat_oak), make_material("armor_steel", mat_steel_forged),
               make_material("armor_leather", mat_leather), make_material("armor_shield", mat_shield)]
    M_food = [make_material("food_stainless", mat_brushed_steel), make_material("food_darksteel", mat_dark_steel),
              make_material("food_tray", mat_tray), make_material("food_menu", mat_menu),
              make_material("food_red", lambda: mat_red_plastic(22))]
    builders = [("prop_shopping_cart", build_cart, M_cart), ("prop_holiday_kiosk", build_kiosk, M_kiosk),
                ("prop_armor_rack", build_armor, M_armor), ("prop_food_counter", build_food, M_food)]
    tri_counts = {}
    for name, fn, mats in builders:
        ob = fn(mats)
        tri_counts[name] = finalize(ob)
        export_glb(ob, os.path.join(OUT, name + ".glb"))
        bpy.data.objects.remove(ob)
    checks = {}
    for name, _, _ in builders:
        checks[name] = check_glb(os.path.join(OUT, name + ".glb"))
        checks[name]["blender_tris"] = tri_counts[name]
        print("CHECK", json.dumps(checks[name]))
    props = [b[0] for b in builders]
    render_cells(props)
    with open("/tmp/mila_wave5/checks.json", "w") as f:
        json.dump(checks, f, indent=1)


def render_cells(props):
    for mode in ("final", "clay"):
        for name in props:
            bpy.ops.wm.read_factory_settings(use_empty=True)
            setup_render()
            sc = bpy.context.scene
            sc.render.resolution_x = 480
            sc.render.resolution_y = 470
            add_stage(clay=(mode == "clay"))
            clay_mat = bpy.data.materials.new("clay")
            clay_mat.use_nodes = True
            cb = clay_mat.node_tree.nodes["Principled BSDF"]
            cb.inputs["Base Color"].default_value = (.78, .76, .72, 1)
            cb.inputs["Roughness"].default_value = .85
            wire_mat = bpy.data.materials.new("wire")
            wire_mat.use_nodes = True
            wb = wire_mat.node_tree.nodes["Principled BSDF"]
            wb.inputs["Base Color"].default_value = (.06, .06, .07, 1)
            before = set(bpy.data.objects)
            bpy.ops.import_scene.gltf(filepath=os.path.join(OUT, name + ".glb"))
            new = [o for o in bpy.data.objects if o not in before]
            for o in new:
                if o.type in ('CAMERA', 'LIGHT'):
                    bpy.data.objects.remove(o)
            meshes = [o for o in new if o.type == 'MESH']
            roots = [o for o in new if o.parent is None]
            for r in roots:
                r.rotation_euler.z += math.radians(-25)
            bpy.context.view_layer.update()
            # Groesse bestimmen
            pts = []
            for o in meshes:
                for c in o.bound_box:
                    pts.append(o.matrix_world @ Vector(c))
            zs = [p.z for p in pts]
            height = max(zs) - min(zs)
            cam = sc.camera
            cam.data.ortho_scale = max(height * 1.25, 1.0)
            # Breite pruefen
            xs = [p.x for p in pts]; ys = [p.y for p in pts]
            width = max(max(xs) - min(xs), max(ys) - min(ys))
            cam.data.ortho_scale = max(cam.data.ortho_scale, width * 1.18 * (470 / 480) * 1.0, width * 1.15)
            target = Vector((0, 0, (max(zs) + min(zs)) / 2))
            cam.location = target + Vector((0, -12, 4.6))
            cam.rotation_euler = (target - cam.location).to_track_quat('-Z', 'Y').to_euler()
            if mode == "clay":
                for o in meshes:
                    o.data.materials.clear()
                    o.data.materials.append(clay_mat)
                    for p in o.data.polygons:
                        p.material_index = 0
                    w = o.copy(); w.data = o.data.copy()
                    bpy.context.scene.collection.objects.link(w)
                    w.data.materials.clear(); w.data.materials.append(wire_mat)
                    mod = w.modifiers.new("wf", 'WIREFRAME')
                    mod.thickness = max(0.004, height * 0.0035)
                    mod.use_replace = True
            sc.render.filepath = f"/tmp/mila_wave5/cell_{mode}_{name}.png"
            bpy.ops.render.render(write_still=True)

main()
