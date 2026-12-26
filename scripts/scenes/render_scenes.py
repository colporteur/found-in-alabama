"""Render the empty scenes for lib/scenes (Blender, run once per scene change).

    pip install bpy          (Python 3.13; or run inside Blender 5)
    python scripts/scenes/render_scenes.py lib/scenes/plates [scene-id ...] [--draft]

Everything is modelled in INCHES (1 Blender unit = 1 inch), so true size is
exact: the script knows where the placement plane sits, projects its corners
through the camera and writes them beside the picture.

For each scene it writes
    <id>.jpg        the empty scene
    <id>.front.png  anything that stands in front of the piece (easel lip)
    <id>.json       size, planes and slots (the format in lib/scenes/types.ts)
"""
import json, math, os, sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

args = [a for a in sys.argv[1:] if not a.startswith("--")]
DRAFT = "--draft" in sys.argv
OUT = os.path.abspath(args[0]) if args else os.path.abspath("lib/scenes/plates")
ONLY = set(args[1:])
os.makedirs(OUT, exist_ok=True)


# ── materials ───────────────────────────────────────────────────────────────
def srgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= .04045 else ((x + .055) / 1.055) ** 2.4 for x in c] + [1]


def mat(name, color, rough=.6, metal=0, coat=0, bump=None, wood=None, speckle=None):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt, L = m.node_tree, m.node_tree.links
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = srgb(color)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    tc = nt.nodes.new("ShaderNodeTexCoord")
    height = None
    if wood:  # long grain along `axis`, stretched noise, two tones
        dark, axis = wood
        mp = nt.nodes.new("ShaderNodeMapping")
        s = [1.6, 1.6, 1.6]; s["xyz".index(axis)] = .07
        mp.inputs["Scale"].default_value = s
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = 2.2; n.inputs["Detail"].default_value = 9
        n.inputs["Roughness"].default_value = .62; n.inputs["Distortion"].default_value = .5
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position = .32; r.color_ramp.elements[1].position = .7
        r.color_ramp.elements[0].color = srgb(dark); r.color_ramp.elements[1].color = srgb(color)
        L.new(tc.outputs["Object"], mp.inputs["Vector"]); L.new(mp.outputs["Vector"], n.inputs["Vector"])
        L.new(n.outputs["Fac"], r.inputs["Fac"]); L.new(r.outputs["Color"], b.inputs["Base Color"])
        height = (n.outputs["Fac"], .06)
    if speckle:
        n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = 9; n.inputs["Detail"].default_value = 2
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].position = .27; r.color_ramp.elements[1].position = .33
        r.color_ramp.elements[0].color = srgb(speckle); r.color_ramp.elements[1].color = srgb(color)
        L.new(tc.outputs["Object"], n.inputs["Vector"]); L.new(n.outputs["Fac"], r.inputs["Fac"])
        L.new(r.outputs["Color"], b.inputs["Base Color"])
    if bump:
        scale, strength = bump
        n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = 6
        L.new(tc.outputs["Object"], n.inputs["Vector"]); height = (n.outputs["Fac"], strength)
    if height:
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = height[1]
        bp.inputs["Distance"].default_value = .1
        L.new(height[0], bp.inputs["Height"]); L.new(bp.outputs["Normal"], b.inputs["Normal"])
    return m


# ── shapes ──────────────────────────────────────────────────────────────────
def finish(o, material, bevel=0, smooth=False):
    o.data.materials.append(material)
    if bevel:
        md = o.modifiers.new("b", "BEVEL"); md.width = bevel; md.segments = 3
    if smooth:
        for p in o.data.polygons: p.use_smooth = True
    return o


def box(center, size, material, bevel=.03, rot=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=center, rotation=rot or (0, 0, 0))
    o = bpy.context.object; o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, material, bevel)


def lathe(profile, at, material):
    """Turned object from (radius, height) points."""
    me = bpy.data.meshes.new("l"); n = 72; vs, fs = [], []
    for r, z in profile:
        vs += [(r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), z) for i in range(n)]
    for k in range(len(profile) - 1):
        fs += [(k * n + i, k * n + (i + 1) % n, (k + 1) * n + (i + 1) % n, (k + 1) * n + i) for i in range(n)]
    me.from_pydata(vs, [], fs); o = bpy.data.objects.new("l", me); o.location = at
    bpy.context.collection.objects.link(o)
    md = o.modifiers.new("s", "SUBSURF"); md.levels = md.render_levels = 2
    return finish(o, material, smooth=True)


def tube(points, radius, material):
    cu = bpy.data.curves.new("t", "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = radius; cu.bevel_resolution = 6; cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(len(points) - 1)
    for p, q in zip(sp.bezier_points, points):
        p.co = q; p.handle_left_type = p.handle_right_type = "AUTO"
    o = bpy.data.objects.new("t", cu); bpy.context.collection.objects.link(o); cu.materials.append(material); return o


def mug(at, material, turn=0):
    """A 3 3/4 inch mug: the size cue most people know."""
    x, y, z = at
    lathe([(0, .02), (1.25, 0), (1.42, .12), (1.5, .6), (1.55, 2.2), (1.55, 3.6), (1.52, 3.74), (1.42, 3.7), (1.38, 3.4), (1.36, .5), (1.2, .32), (0, .3)], at, material)
    c, s = math.cos(turn), math.sin(turn)
    tube([(x + c * r, y + s * r, z + h) for r, h in [(1.45, 3.0), (2.15, 3.02), (2.5, 2.2), (2.2, 1.2), (1.45, .85)]], .2, material)


def book(center, size, cover, pages, turn=0):
    w, d, h = size; x, y, z = center
    R = Matrix.Rotation(turn, 4, "Z")
    def part(off, s, m, b):
        v = R @ Vector(off); return box((x + v.x, y + v.y, z + v.z), s, m, b, (0, 0, turn))
    part((0, 0, -h / 2 + .06), (w, d, .12), cover, .03)
    part((0, 0, h / 2 - .06), (w, d, .12), cover, .03)
    part((0, -d / 2 + .08, 0), (w, .16, h), cover, .05)      # spine toward the camera
    part((0, .05, 0), (w - .3, d - .3, h - .2), pages, .01)


def vase(at, material, twig, leaf, tall=5.2):
    k = tall / 5.2
    lathe([(0, .02), (1.0, 0), (1.35, .3), (1.75, 1.5), (1.6, 2.8 * k), (.8, 4.0 * k), (.62, 4.7 * k), (.8, 5.2 * k), (.68, 5.16 * k), (.5, 4.6 * k), (.5, 3.5 * k)], at, material)
    import random
    rnd = random.Random(7); x, y, z = at
    for i in range(6):
        a = rnd.uniform(0, 6.28); lean = rnd.uniform(.8, 2.2); H = tall + rnd.uniform(1.0, 1.9)
        pts = [(x + math.cos(a) * lean * t ** 1.6, y + math.sin(a) * lean * t ** 1.6, z + tall * .7 + (H - tall * .7) * t) for t in (0, .35, .7, 1)]
        tube(pts, .045, twig)
        for t in [j / 9 for j in range(3, 10)]:
            px, py, pz = (x + math.cos(a) * lean * t ** 1.6, y + math.sin(a) * lean * t ** 1.6, z + tall * .7 + (H - tall * .7) * t)
            for side in (-1, 1):
                bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, location=(px + side * .3 * math.cos(a + 1.5), py + side * .3 * math.sin(a + 1.5), pz + .12),
                                                     rotation=(rnd.uniform(-.7, .7), side * .9, a + rnd.uniform(-.5, .5)))
                o = bpy.context.object; o.scale = (.34, .19, .035); finish(o, leaf, smooth=True)


def frame(cx, cz, ow, oh, rail, depth, wood_h, wood_v, board, wall_y=0):
    """Frame on the wall: opening ow x oh at (cx, cz). Returns the mat's y."""
    front = wall_y - depth
    a, b, A, B = ow / 2, oh / 2, ow / 2 + rail, oh / 2 + rail
    rails = [([(-A, B), (A, B), (a, b), (-a, b)], wood_h), ([(A, B), (A, -B), (a, -b), (a, b)], wood_v),
             ([(A, -B), (-A, -B), (-a, -b), (a, -b)], wood_h), ([(-A, -B), (-A, B), (-a, b), (-a, -b)], wood_v)]
    for pts, m in rails:  # four rails, mitred at the corners
        me = bpy.data.meshes.new("rail")
        me.from_pydata([(cx + x, yy, cz + z) for yy in (front, wall_y) for x, z in pts], [],
                       [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)])
        me.validate(); o = bpy.data.objects.new("rail", me); bpy.context.collection.objects.link(o)
        bpy.context.view_layer.objects.active = o
        import bmesh
        bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
        finish(o, m, .035)
    y = front + .32
    box((cx, y + .05, cz), (ow + .1, .1, oh + .1), board, 0)
    return y


# ── camera, light, output ───────────────────────────────────────────────────
def start(px, wall_color, strength=1.0):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"
    sc.cycles.samples = 20 if DRAFT else 26; sc.cycles.use_denoising = True
    sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = .03
    sc.cycles.max_bounces = 6; sc.cycles.caustics_reflective = sc.cycles.caustics_refractive = False
    sc.render.resolution_x, sc.render.resolution_y = px
    sc.render.resolution_percentage = 50 if DRAFT else 100
    sc.view_settings.view_transform = "Standard"; sc.view_settings.look = "None"
    w = bpy.data.worlds.new("w"); sc.world = w; w.use_nodes = True
    w.node_tree.nodes["Background"].inputs["Color"].default_value = srgb("#f1f3f6")
    w.node_tree.nodes["Background"].inputs["Strength"].default_value = .36 * strength
    wall = mat("wall", wall_color, .92, bump=(2.4, .1))
    box((0, .5, 0), (300, 1, 300), wall, 0)
    return sc


def window(at, target, size, watts, color="#fffaf2"):
    l = bpy.data.lights.new("win", "AREA"); l.shape = "RECTANGLE"; l.size, l.size_y = size; l.energy = watts; l.color = srgb(color)[:3]
    o = bpy.data.objects.new("win", l); o.location = at
    o.rotation_euler = (Vector(target) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.collection.objects.link(o)


def camera(at, target, width_in, px):
    """Aim at target so that `width_in` inches span the picture there."""
    c = bpy.data.cameras.new("c"); o = bpy.data.objects.new("c", c); o.location = at
    d = Vector(target) - Vector(at); o.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()
    c.sensor_fit = "HORIZONTAL"; c.sensor_width = 36; c.lens = 36 * d.length / width_in
    c.clip_end = 2000; bpy.context.collection.objects.link(o); bpy.context.scene.camera = o
    bpy.context.view_layer.update(); return o


def project(points, px):
    sc = bpy.context.scene; out = []
    for p in points:
        v = world_to_camera_view(sc, sc.camera, Vector(p)); out.append([round(v.x * px[0], 2), round((1 - v.y) * px[1], 2)])
    return out


def save(id, px, meta, front=()):
    sc = bpy.context.scene; s = sc.render.image_settings
    s.file_format = "JPEG"; s.quality = 93; s.color_mode = "RGB"
    sc.render.filepath = f"{OUT}/{id}.jpg"; bpy.ops.render.render(write_still=True)
    if front:  # same light, everything else cut out
        for o in bpy.data.objects:
            if o.type in ("MESH", "CURVE"): o.is_holdout = o not in front
        sc.render.film_transparent = True; sc.cycles.samples = 12
        s.file_format = "PNG"; s.color_mode = "RGBA"
        sc.render.filepath = f"{OUT}/{id}.front.png"; bpy.ops.render.render(write_still=True)
    doc = {"id": id, "origin": "rendered", "image": f"{id}.jpg", **({"front": f"{id}.front.png"} if front else {}), "size": list(px), **meta}
    with open(f"{OUT}/{id}.json", "w") as f: json.dump(doc, f, indent=1); f.write("\n")
    print("wrote", id, flush=True)


# ── scene 1: a postcard on an easel ─────────────────────────────────────────
def easel(shape):
    id = f"easel-{shape}"
    if ONLY and id not in ONLY: return
    tall = shape == "tall"
    px = (1500, 1750) if tall else (1800, 1350)
    start(px, "#8fa39a")
    oak = mat("oak", "#b98a5c", .5, wood=("#8a5f3a", "x")); walnut = mat("walnut", "#5a3a26", .42, wood=("#38221a", "z"))
    walnut_x = mat("walnutx", "#5a3a26", .42, wood=("#38221a", "x"))
    clay = mat("clay", "#e9e2d3", .35, coat=.3, speckle="#8d7a63"); pages = mat("pages", "#e6dcc3", .9)
    box((0, -14, -1), (120, 28, 2), oak, .08)
    # The easel. Its card plane leans back 13 degrees from the ledge.
    lean = math.radians(13); ledge_z, ledge_y = 1.15, -9.0; H = 7.9 if tall else 5.0; half = 2.5 if tall else 2.9
    up = Vector((0, math.sin(lean), math.cos(lean))); back = Vector((0, math.cos(lean), -math.sin(lean)))
    o0 = Vector((0, ledge_y, ledge_z)); P = lambda x, h, b=0: o0 + Vector((x, 0, 0)) + up * h + back * b
    def stick(a, b, w, t, m):
        d = b - a; o = box((0, 0, 0), (w, t, d.length), m, .05)
        z = d.normalized(); y = back; x = y.cross(z).normalized(); y = z.cross(x)
        o.matrix_world = Matrix.Translation((a + b) / 2) @ Matrix((x, y, z)).transposed().to_4x4(); return o
    foot = -ledge_z / math.cos(lean)
    for s in (-1, 1): stick(P(s * half, foot, .22), P(s * .3, H, .22), .42, .3, walnut)
    stick(P(-half * .8, H * .55, .2), P(half * .8, H * .55, .2), .34, .2, walnut_x)
    prop_top = P(0, H - .3, .4); stick(prop_top, Vector((0, ledge_y + 4.6, .15)), .38, .28, walnut)
    shelf = box((0, ledge_y - .12, ledge_z - .14), (2 * half + .9, .75, .28), walnut_x, .05)
    lip = box((0, ledge_y - .42, ledge_z + .06), (2 * half + .9, .16, .3), walnut_x, .05)
    # Things people know the size of.
    if tall:
        mug((4.0, -3.2, 0), clay, -1.0)
        green = mat("cloth", "#3c4f4a", .85, bump=(30, .1)); rust = mat("cloth2", "#a4512f", .85, bump=(30, .1))
        book((-6.4, -4.0, .55), (8.2, 5.6, 1.1), green, pages, .12); book((-6.1, -4.1, 1.5), (7.4, 5.0, .8), rust, pages, -.06)
    else:
        mug((5.35, -4.0, 0), clay, -1.0)
        green = mat("cloth", "#3c4f4a", .85, bump=(30, .1)); rust = mat("cloth2", "#a4512f", .85, bump=(30, .1))
        book((-7.6, -4.2, .55), (8.2, 5.6, 1.1), green, pages, .12); book((-7.3, -4.3, 1.5), (7.4, 5.0, .8), rust, pages, -.06)
    window((-34, -40, 34), (0, -8, 3), (26, 34), 27000)
    zc = 4.15 if tall else 2.95
    camera((5.5, -52, 9.5), (0, ledge_y, zc), 10.9 if tall else 13.6, px)
    # Card plane: 7 x 7 inches standing on the ledge, just behind the lip.
    gap = -.02
    corners = project([P(-3.5, 7, gap), P(3.5, 7, gap), P(3.5, 0, gap), P(-3.5, 0, gap)], px)
    floor = project([(-5, 0, 0), (5, 0, 0), (5, -12, 0), (-5, -12, 0)], px)
    save(id, px, {
        "family": "easel", "shape": shape, "alt": "on a small wooden easel beside a coffee mug",
        "plane": {"inches": [7, 7], "corners": corners},
        "mount": {"kind": "stand"},
        "slots": [{"anchor": "bottom", "at": [3.5, 7], "max": [4.6, 6.4] if tall else [6.4, 4.6]}],
        "shadow": {"dx": .07, "dy": .05, "blur": .13, "opacity": .5},
        "cast": {"inches": [10, 12], "corners": floor, "x": 5, "from": 8.4, "to": 9.9, "shift": .9, "blur": .8, "opacity": .3},
    }, front=[lip])


# ── scene 2: a wall of six ──────────────────────────────────────────────────
def wall(shape):
    id = f"wall6-{shape}"
    if ONLY and id not in ONLY: return
    # wide / tall: square frames, for cards lying both ways.
    # cards-wide / cards-tall: frames shaped like the cards, when all six match.
    cols, rows, fw, fh = {"wide": (3, 2, 7.0, 7.0), "tall": (2, 3, 7.0, 7.0), "cards-wide": (3, 2, 7.7, 5.7), "cards-tall": (3, 2, 5.7, 7.7)}[shape]
    px = {"wide": (2000, 1500), "tall": (1500, 2100), "cards-wide": (2100, 1450), "cards-tall": (1900, 1700)}[shape]
    start(px, "#d9d3c6")
    black = mat("black", "#231f1d", .38, coat=.15); board = mat("board", "#f7f4ec", .95, bump=(40, .03))
    oak = mat("oak", "#a97c50", .45, wood=("#7d5534", "x")); clay = mat("clay", "#5f7f86", .3, coat=.4)
    pages = mat("pages", "#e6dcc3", .9); rust = mat("c", "#a4512f", .85, bump=(30, .1)); navy = mat("c2", "#2c3a4d", .85, bump=(30, .1))
    rail, gap = .55, 1.3; pw, ph = fw + 2 * rail + gap, fh + 2 * rail + gap; top = 40
    W = cols * pw - gap; Hh = rows * ph - gap; cz = top; y = 0; slots = []
    for r in range(rows):
        for c in range(cols):
            x = (c - (cols - 1) / 2) * pw; z = cz + ((rows - 1) / 2 - r) * ph
            y = frame(x, z, fw, fh, rail, .95, black, black, board)
            slots.append((x, z))
    table = cz - Hh / 2 - 5.4
    box((0, -7, table - .75), (90, 14, 1.5), oak, .1)
    vx = -W / 2 + 1.4
    vase((vx, -5.5, table), clay, mat("twig", "#5b4a35", .8), mat("leaf", "#5e7450", .6), 2.7)
    book((W / 2 - 4.4, -6, table + .5), (8.4, 5.8, 1.0), navy, pages, .08); book((W / 2 - 4.2, -6, table + 1.4), (7.4, 5, .8), rust, pages, -.07)
    window((-70, -80, cz + 40), (0, 0, cz), (50, 60), 124000)
    lo, hi = table - 1.5, cz + Hh / 2 + 2.0; mid = (lo + hi) / 2
    camera((7, -120, cz + 3), (0, 0, mid), (hi - lo) * px[0] / px[1], px)
    x0, x1, z0, z1 = -W / 2, W / 2, cz - Hh / 2, cz + Hh / 2
    save(id, px, {
        "family": "wall6", "shape": shape, "alt": "six cards framed together on a wall above a console table",
        "plane": {"inches": [round(W, 3), round(Hh, 3)], "corners": project([(x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0)], px)},
        "mount": {"kind": "mat", "overlap": .0625, "bevel": .055},
        "slots": [{"anchor": "center", "at": [round(x - x0, 3), round(z1 - z, 3)], "max": {"cards-wide": [6.3, 4.5], "cards-tall": [4.5, 6.3]}.get(shape, [6.1, 6.1]), "opening": [fw, fh]} for x, z in slots],
    })


# ── scene 3: a framed ad ────────────────────────────────────────────────────
# Openings, chosen so nearly any piece gets a mat of about an inch and a half.
ADS = {"5x7": (5, 7), "7x9": (7, 9), "8x10": (8, 10), "9x12": (9, 12), "11x14": (11, 14), "12x16": (12, 16), "14x17": (14, 17), "16x20": (16, 20),
       "5x12": (5, 12), "5x16": (5, 16), "9x16": (9, 16)}


def ad(size, shape):
    id = f"ad-{size}-{shape}"
    if ONLY and id not in ONLY: return
    a, b = ADS[size]; ow, oh = (a, b) if shape == "tall" else (b, a)
    rail = .6 if a <= 7 else .75 if a <= 9 else .95; bw, bh = ow + 2 * rail, oh + 2 * rail
    below, above = 5.6, 2.4; seen_h = bh + below + above + 1.2; seen_w = max(bw + 9, seen_h * .8)
    if shape == "wide": seen_h = max(seen_h, seen_w * .72)
    ar = seen_w / seen_h; px = (round(1800 * ar / 2) * 2, 1800) if ar < 1 else (1900, round(1900 / ar / 2) * 2)
    start(px, "#51676b", 1.1)
    walnut_x = mat("wx", "#8a5a36", .4, wood=("#5a351f", "x")); walnut_z = mat("wz", "#8a5a36", .4, wood=("#5a351f", "z"))
    board = mat("board", "#f7f4ec", .95, bump=(40, .03)); oak = mat("oak", "#c09468", .5, wood=("#94683f", "x"))
    cz = 50; y = frame(0, cz, ow, oh, rail, 1.0, walnut_x, walnut_z, board)
    table = cz - bh / 2 - below
    box((0, -5, table - .6), (90, 10, 1.2), oak, .08)
    cream = mat("clay", "#ece5d6", .3, coat=.35, speckle="#8d7a63"); mug((bw / 2 + .2, -5, table), cream, .05)
    amber = mat("amber", "#6b3413", .12, coat=.8); cap = mat("cap", "#d8cfbd", .5)
    bx = -bw / 2 - .8  # a 9 1/4 inch stoneware bottle would hide the frame; a squat jar does not
    lathe([(0, .02), (1.35, 0), (1.5, .15), (1.52, 2.6), (1.4, 3.1), (1.05, 3.35), (1.05, 3.6), (0, 3.62)], (bx, -4.6, table), amber)
    lathe([(0, 3.6), (1.15, 3.6), (1.17, 3.68), (1.17, 4.2), (1.1, 4.28), (0, 4.28)], (bx, -4.6, table), cap)
    window((-60, -75, cz + 42), (0, 0, cz), (46, 56), 112000)
    mid = (cz + bh / 2 + above + table - 1.2) / 2
    camera((6, -110, cz + 2), (0, 0, mid), seen_w, px)
    save(id, px, {
        "family": "ad", "shape": "long" if b > 1.6 * a else shape, "alt": "framed on a wall above a wooden shelf",
        "plane": {"inches": [ow, oh], "corners": project([(-ow / 2, y, cz + oh / 2), (ow / 2, y, cz + oh / 2), (ow / 2, y, cz - oh / 2), (-ow / 2, y, cz - oh / 2)], px)},
        "mount": {"kind": "mat", "overlap": .125, "bevel": .06},
        "slots": [{"anchor": "center", "at": [ow / 2, oh / 2], "max": [ow - 2, oh - 2], "opening": [ow, oh]}],
    })


for s in ("wide", "tall"): easel(s)
for s in ("wide", "tall", "cards-wide", "cards-tall"): wall(s)
for z in ADS:
    for s in ("tall", "wide"): ad(z, s)
