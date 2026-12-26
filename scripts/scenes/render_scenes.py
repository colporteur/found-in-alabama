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
    y = wall_y - .3 if depth > 1.5 else front + .32  # a shadow box keeps its piece deep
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


# Settings for the framed pieces. Each has its own wall, shelf and props.
THEMES = {
    "ad": ("#51676b", "framed on a wall above a wooden shelf"),
    "garage": ("#8b8f8a", "framed on a garage wall above a workbench"),
    "bar": ("#3a2a24", "framed on a wall above a home bar"),
    "kitchen": ("#a9c5b4", "framed on a kitchen wall above a counter"),
    "study": ("#36483f", "framed on a study wall above a desk"),
    "shadow": ("#b9b2a2", "in a shadow box on a wall above a wooden shelf"),
}


def props(theme, bw, table):
    """Things to the left and right of the frame, on the shelf below it."""
    L, R = -bw / 2 - .8, bw / 2 + .2
    if theme in ("ad", "shadow"):
        amber = mat("amber", "#6b3413", .12, coat=.8); cap = mat("cap", "#d8cfbd", .5)
        # A 9 1/4 inch bottle would hide the frame; a squat jar does not.
        lathe([(0, .02), (1.35, 0), (1.5, .15), (1.52, 2.6), (1.4, 3.1), (1.05, 3.35), (1.05, 3.6), (0, 3.62)], (L, -4.6, table), amber)
        lathe([(0, 3.6), (1.15, 3.6), (1.17, 3.68), (1.17, 4.2), (1.1, 4.28), (0, 4.28)], (L, -4.6, table), cap)
        mug((R, -5, table), mat("clay", "#ece5d6", .3, coat=.35, speckle="#8d7a63"), .05)
    elif theme == "garage":
        red = mat("red", "#a3271d", .35, coat=.3); steel = mat("steel", "#b9bcbd", .28, metal=1); dark = mat("rub", "#26282a", .6)
        # Pump oiler with a long spout.
        lathe([(0, .02), (1.5, 0), (1.55, .1), (1.5, 1.5), (1.1, 2.3), (.45, 2.75), (.4, 3.1), (0, 3.12)], (L, -4.8, table), red)
        tube([(L, -4.8, table + 3.0), (L - .3, -4.8, table + 3.7), (L - 2.4, -5.0, table + 4.6)], .11, steel)
        # A coffee can of brushes stands in for a parts can; a wrench lies in front.
        lathe([(0, .02), (1.9, 0), (1.95, .08), (1.9, .2), (1.9, 3.9), (1.97, 4.0), (1.9, 4.05), (1.8, 4.0), (1.8, .4), (0, .35)], (R, -4.4, table), steel)
        tube([(R + .3, -4.4, table + .6), (R + 1.0, -4.0, table + 5.0)], .2, mat("h1", "#b88642", .5)); tube([(R - .4, -4.6, table + .6), (R - .9, -4.6, table + 4.7)], .17, red)
        box((0, -7.6, table + .14), (6.0, .55, .24), steel, .1, (0, 0, .12))
        for x in (-3.0, 3.0):
            bpy.ops.mesh.primitive_torus_add(major_radius=.55, minor_radius=.2, location=(x * math.cos(.12), -7.6 + x * math.sin(.12), table + .17))
            o = bpy.context.object; finish(o, steel, smooth=True)
    elif theme == "bar":
        green = mat("green", "#1f3a24", .08, coat=1); amber = mat("amber", "#7a3f12", .08, coat=1); cork = mat("cork", "#b08a5c", .8); brass = mat("brass", "#b98d3e", .25, metal=1)
        def bottle(x, y, m, k):
            lathe([(0, .02), (1.35 * k, 0), (1.42 * k, .15), (1.42 * k, 3.0 * k), (1.1 * k, 3.6 * k), (.48 * k, 4.1 * k), (.42 * k, 4.9 * k), (.5 * k, 5.0 * k), (.5 * k, 5.15 * k), (0, 5.16 * k)], (x, y, table), m)
            lathe([(0, 5.1 * k), (.36 * k, 5.1 * k), (.36 * k, 5.45 * k), (0, 5.46 * k)], (x, y, table), cork)
        bottle(L - .6, -4.0, amber, .95); bottle(L + 1.9, -5.4, green, .78)
        ice = mat("glass", "#d9c39a", .05, coat=1)
        lathe([(0, .02), (1.3, 0), (1.4, .1), (1.55, 3.3), (1.45, 3.3), (1.32, .5), (0, .45)], (R, -5.2, table), ice)
        lathe([(0, .02), (1.0, 0), (.4, .4), (.9, 1.9), (.95, 2.0), (.8, 1.9), (.3, .5), (0, .45)], (R + 2.8, -4.4, table), brass)
    elif theme == "kitchen":
        cream = mat("enamel", "#f0ead9", .22, coat=.7); red = mat("red", "#b03a2c", .25, coat=.6); steel = mat("steel", "#c9ccce", .2, metal=1)
        lathe([(0, .02), (1.9, 0), (2.0, .12), (2.0, 3.6), (1.95, 3.7), (0, 3.72)], (L - .4, -4.2, table), cream)
        lathe([(0, 3.7), (2.05, 3.7), (2.05, 4.1), (1.8, 4.25), (.35, 4.3), (.35, 4.6), (.45, 4.8), (0, 4.95)], (L - .4, -4.2, table), red)
        for x in (R - .9, R + .9):
            lathe([(0, .02), (.75, 0), (.8, .1), (.62, 2.0), (.62, 2.1), (0, 2.12)], (x, -5.4, table), cream if x < R else red)
            lathe([(0, 2.1), (.66, 2.1), (.66, 2.4), (.4, 2.75), (0, 2.8)], (x, -5.4, table), steel)
    else:  # study
        pages = mat("pages", "#e6dcc3", .9); brass = mat("brass", "#b98d3e", .28, metal=1)
        a, b, c = (mat("c%d" % i, h, .7, bump=(30, .1)) for i, h in enumerate(("#5a2a22", "#2c3a4d", "#6b5a33")))
        book((L + .4, -5, table + .55), (7.2, 5, 1.1), a, pages, .06); book((L + .2, -5, table + 1.55), (6.6, 4.6, .9), b, pages, -.05); book((L + .5, -5, table + 2.4), (6.0, 4.2, .8), c, pages, .1)
        sea = mat("sea", "#7f9a93", .4, coat=.4, speckle="#c5ad79"); gz = table + 2.75  # a small desk globe
        bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=1.75, location=(R + .6, -4.6, gz)); finish(bpy.context.object, sea, smooth=True)
        tube([(R + .6 + 2.0 * math.sin(t), -4.6, gz + 2.0 * math.cos(t)) for t in [i * math.pi / 8 + .3 for i in range(9)]], .09, brass)
        lathe([(0, .02), (1.2, 0), (1.25, .12), (.5, .3), (.2, .5), (.2, .85), (0, .86)], (R + .6, -4.6, table), brass)


def ad(size, shape, theme="ad"):
    id = f"{theme}-{size}-{shape}"
    if ONLY and id not in ONLY: return
    a, b = ADS[size]; ow, oh = (a, b) if shape == "tall" else (b, a)
    rail = .6 if a <= 7 else .75 if a <= 9 else .95; bw, bh = ow + 2 * rail, oh + 2 * rail
    below, above = 5.6, 2.4; seen_h = bh + below + above + 1.2; seen_w = max(bw + 9, seen_h * .8)
    if shape == "wide": seen_h = max(seen_h, seen_w * .72)
    ar = seen_w / seen_h; px = (round(1800 * ar / 2) * 2, 1800) if ar < 1 else (1900, round(1900 / ar / 2) * 2)
    start(px, THEMES[theme][0], 1.1)
    if theme in ("garage", "kitchen"):  # painted black / white frames
        walnut_x = walnut_z = mat("paint", "#26241f" if theme == "garage" else "#f2efe6", .4, coat=.2)
    else:
        tone = ("#a5773f", "#6d4a22") if theme in ("bar", "study") else ("#8a5a36", "#5a351f")
        walnut_x = mat("wx", tone[0], .4, wood=(tone[1], "x")); walnut_z = mat("wz", tone[0], .4, wood=(tone[1], "z"))
    if theme == "bar":  # tongue-and-groove paneling
        panel = mat("panel", "#4a2f20", .5, wood=("#2b1a12", "z"))
        for i in range(-9, 10): box((i * 5.0, -.12, 45), (4.86, .24, 110), panel, .06)
    if theme == "kitchen":  # tile up to the shelf
        tile = mat("tile", "#eef0ea", .15, coat=.8)
        for i in range(-12, 13):
            for j in range(3): box((i * 4.1 + (j % 2) * 2.05, -.1, 50 - oh / 2 - rail - 3.6 - 2.05 * j), (4.0, .2, 1.95), tile, .05)
    board = mat("board", "#f7f4ec", .95, bump=(40, .03)); oak = mat("oak", "#c09468", .5, wood=("#94683f", "x"))
    cz = 50; wy = -.24 if theme == "bar" else 0; y = frame(0, cz, ow, oh, rail, 1.9 if theme == "shadow" else 1.0, walnut_x, walnut_z, board, wy)
    table = cz - bh / 2 - below
    box((0, -5, table - .6), (90, 10, 1.2), mat("bench", "#8f7a5c", .7, wood=("#6b5940", "x")) if theme == "garage" else mat("top", "#5b3a26", .25, coat=.6, wood=("#38221a", "x")) if theme in ("bar", "study") else oak, .08)
    props(theme, bw, table)
    window((-60, -75, cz + 42), (0, 0, cz), (46, 56), 112000)
    mid = (cz + bh / 2 + above + table - 1.2) / 2
    camera((6, -110, cz + 2), (0, 0, mid), seen_w, px)
    save(id, px, {
        "family": theme, "shape": "long" if b > 1.6 * a else shape, "alt": THEMES[theme][1],
        "plane": {"inches": [ow, oh], "corners": project([(-ow / 2, y, cz + oh / 2), (ow / 2, y, cz + oh / 2), (ow / 2, y, cz - oh / 2), (-ow / 2, y, cz - oh / 2)], px)},
        "mount": {"kind": "mat", "overlap": .125, "bevel": .06},
        "slots": [{"anchor": "center", "at": [ow / 2, oh / 2], "max": [ow - 2, oh - 2], "opening": [ow, oh]}],
    })


# ── scene 4: cards, magazines and music standing on something ───────────────
def lean_plane(y, z, lean, half, tall):
    """A plane that leans back from the line (y, z): P(x, height) and its corners."""
    up = Vector((0, math.sin(lean), math.cos(lean)))
    P = lambda x, h: Vector((x, y, z)) + up * h
    return P, [P(-half, tall), P(half, tall), P(half, 0), P(-half, 0)]


def candle(at, tall, wax, metal, wick):
    lathe([(0, .02), (1.0, 0), (1.05, .1), (.4, .3), (.28, .8), (.45, 1.1), (.55, 1.3), (.5, 1.5), (0, 1.5)], at, metal)
    x, y, z = at; lathe([(0, 1.4), (.4, 1.4), (.4, tall), (.3, tall + .03), (0, tall)], (x, y, z), wax)
    tube([(x, y, z + tall), (x + .02, y, z + tall + .3)], .03, wick)


def garland(points, material, berry, per=120, spread=1.3, seed=3):
    """Evergreen: thousands of thin needles along a line, as one mesh."""
    import random
    rnd = random.Random(seed); vs, fs = [], []
    P = [Vector(p) for p in points]
    for a, b in zip(P, P[1:]):
        n = max(2, int((b - a).length * per)); ax = (b - a).normalized()
        for i in range(n):
            c = a.lerp(b, rnd.random()); d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))); d = (d - ax * d.dot(ax) * .4).normalized()
            twig = c + d * rnd.uniform(.1, spread)
            for _ in range(7):
                e = (d * .9 + Vector((rnd.gauss(0, .7), rnd.gauss(0, .7), rnd.gauss(0, .7)))).normalized(); L = rnd.uniform(.35, .75)
                w = e.cross(Vector((rnd.random(), rnd.random(), 1))).normalized() * .045
                k = len(vs); vs += [twig - w, twig + w, twig + e * L]; fs.append((k, k + 1, k + 2))
        for _ in range(max(1, int((b - a).length * .7))):
            c = a.lerp(b, rnd.random()) + Vector((rnd.uniform(-.7, .7), -rnd.uniform(.5, 1.0), rnd.uniform(-.5, .7)))
            for q in range(3):
                bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=.17, location=c + Vector((rnd.uniform(-.25, .25), 0, rnd.uniform(-.25, .25)))); finish(bpy.context.object, berry, smooth=True)
    me = bpy.data.meshes.new("g"); me.from_pydata(vs, [], fs); o = bpy.data.objects.new("g", me); bpy.context.collection.objects.link(o); o.data.materials.append(material)


def stand_doc(id, px, family, alt, P, half, tall, most, shadow, front):
    save(id, px, {
        "family": family, "shape": "any", "alt": alt,
        "plane": {"inches": [2 * half, tall], "corners": project([P(-half, tall), P(half, tall), P(half, 0), P(-half, 0)], px)},
        "mount": {"kind": "stand"},
        "slots": [{"anchor": "bottom", "at": [half, tall], "max": most}],
        "shadow": shadow,
    }, front=front)


def ledge(id, family, half, tall, most, seen, px, wall_color, alt, big):
    if ONLY and id not in ONLY: return
    start(px, wall_color)
    oak = mat("oak", "#b98a5c", .5, wood=("#8a5f3a", "x")); D = 5.2 if big else 4.2; z = 40
    board = box((0, -D / 2, z - .4), (70 if big else 44, D, .8), oak, .06)
    lip = box((0, -D + .2, z + .18), (70 if big else 44, .4, .75), oak, .06)
    clay = mat("clay", "#5f7f86", .3, coat=.4); twig = mat("twig", "#5b4a35", .8); leaf = mat("leaf", "#5e7450", .6)
    pages = mat("pages", "#e6dcc3", .9)
    if big:
        vase((-most[0] / 2 - 2.6, -2.4, z), clay, twig, leaf, 5.6)
        x = most[0] / 2 + 1.3
        for i, (w, h, c) in enumerate([(1.1, 8.6, "#7a3b2a"), (.9, 7.8, "#2c3a4d"), (1.3, 9.0, "#6b5a33"), (.8, 7.4, "#3c4f4a")]):  # books on end
            box((x, -2.6, z + h / 2), (w, 4.4 if D > 5 else 3.6, h), mat("b%d" % i, c, .75, bump=(30, .1)), .08); x += w + .04
        mug((x + 2.2, -2.6, z), mat("cl", "#ece5d6", .3, coat=.35, speckle="#8d7a63"), .1)
    else:
        vase((-most[0] / 2 - 1.7, -1.9, z), clay, twig, leaf, 2.7)
        wax = mat("wax", "#efe6d2", .5, coat=.2); brass = mat("brass", "#b98d3e", .28, metal=1)
        candle((most[0] / 2 + 1.3, -2.0, z), 4.6, wax, brass, mat("wick", "#2a2320", .9))
    window((-60, -70, z + 40), (0, 0, z + tall / 2), (44, 54), 96000)
    camera((5, -90 if big else -70, z + tall / 2 + (4 if big else 3)), (0, -1, z + seen * px[1] / px[0] / 2 - (3.2 if big else 2.2)), seen, px)
    gap = D - .75; lean = math.asin(min(.3, (gap - .3) / (tall + 3))) * .75
    P, _ = lean_plane(-gap, z, lean, half, tall)
    stand_doc(id, px, family, alt, P, half, tall, most, {"dx": .3, "dy": .12, "blur": .32, "opacity": .42}, [lip])


def mantel():
    id = "mantel-any"
    if ONLY and id not in ONLY: return
    px = (1800, 1400); start(px, "#a98f7c", 1.0)
    brick = [mat("br%d" % i, c, .9, bump=(6, .4)) for i, c in enumerate(("#8a4a38", "#7a4030", "#95563f", "#6f3b30"))]
    import random
    rnd = random.Random(2); z = 40
    for j in range(-1, 12):  # brick chimney breast
        for i in range(-6, 7): box((i * 4.2 + (j % 2) * 2.1, -.2, z + 1.2 + j * 1.35), (4.0, .5, 1.15), rnd.choice(brick), .05)
    white = mat("white", "#efece3", .4, coat=.25)
    D = 7.4; box((0, -D / 2, z - .7), (70, D, 1.4), white, .12); box((0, -D / 2 + .6, z - 2.0), (68, D - 1.2, 1.2), white, .2); box((0, -D / 2 + 1.2, z - 6), (66, D - 2.4, 7), white, .1)
    green = mat("fir", "#2f4a2c", .75); berry = mat("berry", "#a01c1c", .2, coat=.8); gold = mat("gold", "#c39a45", .22, metal=1); red = mat("ball", "#8e1f1f", .12, metal=.4, coat=1)
    garland([(-20, -2.4, z + 1.1), (-12, -2.6, z + 1.2), (-5.6, -2.6, z + .7)], green, berry)
    garland([(5.6, -2.6, z + .7), (12, -2.6, z + 1.2), (20, -2.4, z + 1.1)], green, berry, seed=5)
    wax = mat("wax", "#f3ead6", .5, coat=.2); wick = mat("wick", "#2a2320", .9)
    candle((-5.0, -5.0, z), 4.4, wax, gold, wick); candle((-7.0, -4.8, z), 6.2, wax, gold, wick)
    for x, y, r, m in ((5.4, -4.9, 1.05, red), (7.5, -4.7, .85, gold), (6.6, -6.0, .6, red)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=r, location=(x, y, z + r)); finish(bpy.context.object, m, smooth=True)
        lathe([(0, 2 * r - .04), (.2, 2 * r - .04), (.2, 2 * r + .18), (0, 2 * r + .19)], (x, y, z), gold)
    window((-60, -70, z + 36), (0, 0, z + 4), (40, 50), 84000, "#fff1dd")
    camera((5, -74, z + 8), (0, -2, z + 3.1), 16.4, px)
    P, _ = lean_plane(-2.6, z, math.radians(12), 4, 8)
    stand_doc(id, px, "mantel", "on a holiday mantel with greenery and candles", P, 4, 8, [7.2, 7.4], {"dx": .34, "dy": .12, "blur": .34, "opacity": .45}, [])


def piano():
    id = "piano-any"
    if ONLY and id not in ONLY: return
    px = (1700, 1750); start(px, "#c9bfae", 1.0); z = 40
    wood_x = mat("px", "#5a3320", .22, coat=.7, wood=("#331a10", "x")); wood_z = mat("pz", "#5a3320", .22, coat=.7, wood=("#331a10", "z"))
    ivory = mat("ivory", "#f1ece0", .25, coat=.5); ebony = mat("ebony", "#15110f", .25, coat=.6); felt = mat("felt", "#6e1f1f", .95)
    # Upright piano: case front, music desk leaning back, shelf, keys.
    box((0, -4, z + 3), (58, 8, 32), wood_z, .1); box((0, -4.4, z + 19.6), (61, 10, 1.2), wood_x, .15)
    lean = math.radians(12); y0 = -9.6
    P, _ = lean_plane(y0, z, lean, 7, 15)
    c = P(0, 6.6); o = box((0, 0, 0), (40, .7, 13.2), wood_x, .12); o.matrix_world = Matrix.Translation(c + Vector((0, .42, 0))) @ Matrix.Rotation(-lean, 4, "X")
    shelf = box((0, y0 - .3, z - .3), (42, 2.4, .6), wood_x, .1)
    lip = box((0, y0 - 1.25, z + .12), (42, .35, .5), wood_x, .08)
    box((0, -10, z - 2.6), (58, 5, 4.2), wood_x, .1); box((0, -12.4, z - 5.0), (56, .5, .5), felt, 0)
    kz = z - 5.6; box((0, -16, kz - 1.6), (60, 13, 1.6), wood_x, .15)
    for i in range(-26, 26): box((i * .925 + .46, -15.4, kz), (.895, 6, .9), ivory, .05)
    for i in range(-26, 26):
        if (i % 7) in (0, 1, 3, 4, 5): box((i * .925 + .925, -14.3, kz + .6), (.5, 3.8, .6), ebony, .08)
    window((-60, -80, z + 44), (0, -8, z + 4), (44, 54), 118000)
    camera((7, -88, z + 20), (0, -11, z + 4.6), 23.5, px)
    P2, _ = lean_plane(y0 - .25, z, lean, 7, 15)
    stand_doc(id, px, "piano", "on the music stand of an upright piano", P2, 7, 15, [11.6, 14.6], {"dx": .12, "dy": .06, "blur": .16, "opacity": .45}, [lip])


# ── scene 5: a photo in a frame on a dresser ────────────────────────────────
PHOTO = {"5x7": (5, 7), "7x9": (7, 9), "10x12": (10, 12)}


def dresser(size, shape):
    id = f"dresser-{size}-{shape}"
    if ONLY and id not in ONLY: return
    a, b = PHOTO[size]; ow, oh = (a, b) if shape == "tall" else (b, a)
    rail = .55 if a <= 5 else .7 if a <= 7 else .85; bw, bh = ow + 2 * rail, oh + 2 * rail
    seen_w = max(bw + 9.5, (bh + 5) * .9); seen_h = bh + 4.6
    ar = max(.86, min(1.45, seen_w / seen_h)); seen_w = max(seen_w, seen_h * ar); px = (round(1500 * ar / 2) * 2, 1500)
    start(px, "#c8b7b0")
    top = mat("top", "#8a5a3a", .3, coat=.4, wood=("#5d3823", "x"))
    box((0, -14, -1), (120, 28, 2), top, .08)
    gold = mat("gilt", "#b8924a", .35, metal=.85); gold2 = gold; board = mat("board", "#f7f4ec", .95, bump=(40, .03))
    before = set(bpy.data.objects)
    y = frame(0, bh / 2, ow, oh, rail, .7, gold, gold2, board)
    lean = math.radians(9); M = Matrix.Translation((0, -9.6, 0)) @ Matrix.Rotation(-lean, 4, "X") @ Matrix.Translation((0, .7, 0))
    bpy.context.view_layer.update()
    for o in set(bpy.data.objects) - before: o.matrix_world = M @ o.matrix_world
    strut = box((0, -9.6 + bh * .33 + .8, bh * .33), (1.6, .15, bh * .72), mat("strut", "#2a2622", .8), .02, (math.radians(16), 0, 0))
    # Dresser things: a scent bottle, a trinket box, a string of beads.
    glass = mat("glass", "#a86f7c", .06, coat=1); brass = mat("brass", "#b98d3e", .25, metal=1); pearl = mat("pearl", "#efe6da", .2, coat=.7)
    lx = -bw / 2 - 2.0
    lathe([(0, .02), (.9, 0), (1.15, .2), (1.2, .9), (.8, 1.7), (.32, 2.0), (.3, 2.3), (0, 2.31)], (lx, -10, 0), glass); lathe([(0, 2.25), (.42, 2.25), (.42, 2.5), (.3, 2.6), (.55, 3.1), (.2, 3.6), (0, 3.62)], (lx, -10, 0), brass)
    rx = bw / 2 + 2.2
    box((rx, -8.8, .75), (3.4, 2.4, 1.5), mat("bx", "#3f5a57", .4, coat=.3), .12); box((rx, -8.8, 1.62), (3.55, 2.55, .3), mat("bx2", "#3f5a57", .4, coat=.3), .1); box((rx, -10.08, 1.3), (.4, .12, .5), brass, .04)
    for i in range(26):
        t = i / 25 * 5.2; bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10, radius=.17, location=(rx - .6 + 1.3 * math.cos(t), -12.2 + .8 * math.sin(t), .17)); finish(bpy.context.object, pearl, smooth=True)
    window((-34, -42, 34), (0, -8, 4), (26, 34), 30000)
    camera((4.5, -60, 8 + bh * .5), (0, -9.4, bh / 2 + .1 - .7), seen_w, px)
    mats = [M @ Vector(v) for v in ((-ow / 2, y, bh / 2 + oh / 2), (ow / 2, y, bh / 2 + oh / 2), (ow / 2, y, bh / 2 - oh / 2), (-ow / 2, y, bh / 2 - oh / 2))]
    save(id, px, {
        "family": "dresser", "shape": shape, "alt": "in a small frame on a dresser",
        "plane": {"inches": [ow, oh], "corners": project(mats, px)},
        "mount": {"kind": "mat", "overlap": .125, "bevel": .05},
        "slots": [{"anchor": "center", "at": [ow / 2, oh / 2], "max": [ow - 1.1, oh - 1.1], "opening": [ow, oh]}],
    })


for s in ("wide", "tall"): easel(s)
for s in ("wide", "tall", "cards-wide", "cards-tall"): wall(s)
for z in ADS:
    for s in ("tall", "wide"): ad(z, s)
for t in ("garage", "bar", "kitchen", "study"):
    for z, s in (("11x14", "tall"), ("11x14", "wide"), ("12x16", "tall"), ("14x17", "tall")): ad(z, s, t)
ad("9x12", "wide", "shadow"); ad("11x14", "tall", "shadow")
ledge("card-any", "card", 4, 8, [7.2, 7.6], 14.4, (1700, 1430), "#c9d0c4", "standing on a wooden picture ledge", False)
ledge("mag-any", "mag", 9, 17, [13.2, 16.6], 27.5, (1700, 1650), "#d8cdbb", "standing on a wooden picture ledge", True)
mantel(); piano()
for z in PHOTO:
    for s in ("tall", "wide"): dresser(z, s)
