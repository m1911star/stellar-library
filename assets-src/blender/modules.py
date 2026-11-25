import math
import random
import bpy
import bmesh
from mathutils import Vector, Matrix


def _link(obj, collection):
    collection.objects.link(obj)
    return obj


def _make_box(name, size, loc, mat, col, bevel=0.012, segs=2, rot=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segs, affect="EDGES", clamp_overlap=True)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return _link(obj, col)


def _make_cyl(name, radius, depth, loc, mat, col, verts=32, bevel=0.008, rot=(0, 0, 0)):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=verts, radius1=radius, radius2=radius, depth=depth)
    if bevel > 0:
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.5]
        if edges:
            bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=2, affect="EDGES", clamp_overlap=True)
    # Orient cylinder axis along Y to match the Y-up coordinate system used across all modules.
    bmesh.ops.rotate(bm, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, "X"), verts=bm.verts)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return _link(obj, col)


def build_sci_fi_bookshelf(col, mats, origin=(0, 0, 0), include_books=True):
    """High-detail modular sci-fi bookshelf unit (2.6m W x 0.62m D x 2.95m H)
    with recessed warm LED coves, chamfered titanium ribs, brass dividers,
    electronic header nameplate, and book-slot anchor metadata."""
    ox, oy, oz = origin
    root = bpy.data.objects.new("Mod_SciFi_Bookshelf", None)
    root.location = (ox, oy, oz)
    _link(root, col)

    def add(obj):
        obj.parent = root
        return obj

    W, D, H = 2.60, 0.62, 2.95
    # Heavy plinth base with recessed cyan toe-kick indicator
    add(_make_box("Shelf_Plinth", (W, 0.16, D), (0, 0.08, 0), mats["charcoal"], col, bevel=0.015))
    add(_make_box("Shelf_BaseTrim_Cyan", (W - 0.12, 0.016, 0.014), (0, 0.03, D / 2 - 0.02), mats["led_cyan"], col, bevel=0.002))

    # Side structural ribs with chamfered silhouette & brass inlay
    for side in (-1, 1):
        sx = side * (W / 2 - 0.065)
        add(_make_box(f"Shelf_Upright_{side}", (0.13, H - 0.16, D), (sx, H / 2 + 0.08, 0), mats["titanium"], col, bevel=0.018, segs=3))
        add(_make_box(f"Shelf_BrassInlay_{side}", (0.018, H - 0.44, 0.024), (sx - side * 0.01, H / 2 + 0.06, D / 2 - 0.008), mats["brass"], col, bevel=0.004))

    # Central structural mullion (splits bay into left/right sub-bays)
    add(_make_box("Shelf_CenterMullion", (0.075, H - 0.48, D - 0.06), (0, H / 2 - 0.06, -0.02), mats["titanium"], col, bevel=0.010))

    # Acoustic / charcoal back panel with vertical architectural ribs
    add(_make_box("Shelf_BackPanel", (W - 0.22, H - 0.24, 0.045), (0, H / 2 + 0.06, -D / 2 + 0.03), mats["charcoal"], col, bevel=0.006))
    for i in range(-5, 6):
        if i == 0:
            continue
        add(_make_box(f"Shelf_BackRib_{i}", (0.022, H - 0.50, 0.025), (i * 0.21, H / 2 - 0.05, -D / 2 + 0.06), mats["titanium"], col, bevel=0.004))

    # Top canopy with electronic classification nameplate & cyan edge
    add(_make_box("Shelf_Crown", (W + 0.04, 0.22, D + 0.04), (0, H - 0.11, 0.01), mats["titanium"], col, bevel=0.018, segs=3))
    add(_make_box("Shelf_Nameplate_Bezel", (1.36, 0.11, 0.03), (0, H - 0.11, D / 2 + 0.025), mats["charcoal"], col, bevel=0.005))
    add(_make_box("Shelf_Nameplate_Holo", (1.28, 0.072, 0.01), (0, H - 0.11, D / 2 + 0.04), mats["holo_screen"], col, bevel=0.002))
    add(_make_box("Shelf_Crown_Cyan", (W - 0.16, 0.012, 0.012), (0, H - 0.215, D / 2 + 0.015), mats["led_cyan"], col, bevel=0.002))

    # 5 shelf decks + recessed warm LED strips under each upper deck + thin glass retainer rails
    deck_ys = [0.20, 0.72, 1.24, 1.76, 2.28]
    rng = random.Random(42)
    book_mats = [mats[k] for k in ("book_teal", "book_navy", "book_slate", "book_ochre", "book_rust", "book_ivory", "book_forest")]
    anchors = []

    for idx, dy in enumerate(deck_ys):
        add(_make_box(f"Shelf_Deck_{idx}", (W - 0.22, 0.042, D - 0.05), (0, dy, 0.005), mats["titanium"], col, bevel=0.008))
        add(_make_box(f"Shelf_DeckLip_{idx}", (W - 0.22, 0.018, 0.016), (0, dy + 0.008, D / 2 - 0.02), mats["brass"], col, bevel=0.003))
        # Warm LED strip tucked under upper shelves (illuminating books below)
        if idx > 0:
            add(_make_box(f"Shelf_LED_{idx}", (W - 0.34, 0.010, 0.018), (0, dy - 0.024, D / 2 - 0.09), mats["led_warm"], col, bevel=0.001))
        # Subtle glass front guard rail on upper tiers
        if idx >= 1:
            add(_make_box(f"Shelf_GlassRail_{idx}", (W - 0.28, 0.055, 0.008), (0, dy + 0.058, D / 2 - 0.035), mats["glass"], col, bevel=0.001))

        # Populate sample realistic books on lower 4 tiers (both sub-bays) when requested
        if include_books and idx < 4:
            for bay in (-1, 1):
                cursor_x = bay * 0.62 - 0.46
                end_x = bay * 0.62 + 0.46
                slot_i = 0
                while cursor_x < end_x - 0.06:
                    bw = rng.uniform(0.034, 0.058)
                    bh = rng.uniform(0.29, 0.38)
                    bd = rng.uniform(0.24, 0.29)
                    bx = cursor_x + bw * 0.5
                    by = dy + 0.022 + bh * 0.5
                    bz = rng.uniform(-0.02, 0.03)
                    bmat = rng.choice(book_mats)
                    # Book cover spine + page block
                    add(_make_box(f"Book_{idx}_{bay}_{slot_i}", (bw, bh, bd), (bx, by, bz), bmat, col, bevel=0.004))
                    add(_make_box(f"BookPages_{idx}_{bay}_{slot_i}", (bw - 0.012, bh - 0.014, bd - 0.015), (bx, by, bz - 0.008), mats["paper"], col, bevel=0.002))
                    if slot_i % 4 == 0:
                        # Subtle brass spine band
                        add(_make_box(f"BookBand_{idx}_{bay}_{slot_i}", (bw + 0.002, 0.014, 0.006), (bx, by + bh * 0.28, bz + bd * 0.5), mats["brass"], col, bevel=0.001))
                    anchors.append({"tier": idx, "bay": bay, "pos": [round(ox + bx, 3), round(oy + by, 3), round(oz + bz, 3)]})
                    cursor_x += bw + rng.uniform(0.004, 0.012)
                    slot_i += 1
                    if cursor_x > end_x - 0.14 and rng.random() < 0.35:
                        break

    return root, anchors


def build_reading_desk_set(col, mats, origin=(2.9, 0, 0.35)):
    """Ergonomic sci-fi reading desk (1.9m W x 0.95m D) with smoked walnut top,
    sculpted titanium legs, warm task lamp, floating holo slate, and swivel reading chair."""
    ox, oy, oz = origin
    root = bpy.data.objects.new("Mod_ReadingDeskSet", None)
    root.location = (ox, oy, oz)
    _link(root, col)

    def add(obj):
        obj.parent = root
        return obj

    # Desk Top: Smoked walnut inlay framed by dark titanium bevel + brass trim
    add(_make_box("Desk_Top_Walnut", (1.84, 0.048, 0.88), (0, 0.75, 0), mats["walnut"], col, bevel=0.012, segs=3))
    add(_make_box("Desk_Frame_Titanium", (1.92, 0.056, 0.94), (0, 0.735, 0), mats["titanium"], col, bevel=0.016, segs=3))
    add(_make_box("Desk_Rim_Brass", (1.86, 0.014, 0.90), (0, 0.768, 0), mats["brass"], col, bevel=0.003))

    # Sculpted A-frame / cantilevered architectural legs
    for side in (-1, 1):
        lx = side * 0.78
        add(_make_box(f"Desk_LegVert_{side}", (0.075, 0.71, 0.56), (lx, 0.365, -0.06), mats["titanium"], col, bevel=0.014))
        add(_make_box(f"Desk_Foot_{side}", (0.11, 0.035, 0.78), (lx, 0.018, 0), mats["charcoal"], col, bevel=0.008))
        add(_make_box(f"Desk_LegAccent_{side}", (0.016, 0.54, 0.025), (lx + side * 0.036, 0.38, 0.12), mats["brass"], col, bevel=0.003))
    # Cross modesty beam with warm indirect under-desk glow
    add(_make_box("Desk_Beam", (1.52, 0.14, 0.055), (0, 0.52, -0.24), mats["charcoal"], col, bevel=0.008))
    add(_make_box("Desk_UnderLED", (1.28, 0.012, 0.014), (0, 0.445, -0.24), mats["led_warm"], col, bevel=0.001))

    # Architectural Cantilevered Warm Task Lamp (left rear corner)
    add(_make_cyl("Lamp_Base", 0.095, 0.028, (-0.68, 0.785, -0.26), mats["brass"], col, bevel=0.006))
    add(_make_box("Lamp_Stem", (0.024, 0.42, 0.024), (-0.68, 0.99, -0.28), mats["titanium"], col, bevel=0.004, rot=(0.14, 0, 0)))
    add(_make_box("Lamp_Arm", (0.34, 0.024, 0.042), (-0.54, 1.19, -0.20), mats["titanium"], col, bevel=0.005, rot=(0, 0, -0.18)))
    add(_make_box("Lamp_Emitter", (0.28, 0.010, 0.030), (-0.54, 1.175, -0.20), mats["led_warm"], col, bevel=0.001, rot=(0, 0, -0.18)))

    # Angled Holographic Reading Slate (right side) + Open Archival Book (center)
    add(_make_box("Holo_Dock", (0.38, 0.026, 0.14), (0.48, 0.785, -0.18), mats["charcoal"], col, bevel=0.006))
    add(_make_box("Holo_Panel", (0.42, 0.27, 0.010), (0.48, 0.92, -0.21), mats["holo_screen"], col, bevel=0.003, rot=(-0.34, -0.18, 0)))
    add(_make_box("Desk_Book_Cover", (0.42, 0.022, 0.30), (-0.08, 0.782, 0.06), mats["book_navy"], col, bevel=0.004, rot=(0, 0.08, 0)))
    add(_make_box("Desk_Book_Pages", (0.39, 0.028, 0.27), (-0.08, 0.792, 0.06), mats["paper"], col, bevel=0.003, rot=(0, 0.08, 0)))

    # Ergonomic Swivel Reading Chair (in front of desk, slightly angled)
    cx, cz = 0.06, 0.88
    add(_make_cyl("Chair_BaseHub", 0.042, 0.32, (cx, 0.24, cz), mats["titanium"], col, bevel=0.006))
    for i in range(5):
        ang = i * (2 * math.pi / 5)
        add(_make_box(f"Chair_Leg_{i}", (0.036, 0.028, 0.32), (cx + math.sin(ang) * 0.16, 0.055, cz + math.cos(ang) * 0.16), mats["charcoal"], col, bevel=0.006, rot=(0, ang, 0)))
    add(_make_box("Chair_SeatShell", (0.54, 0.06, 0.50), (cx, 0.43, cz), mats["titanium"], col, bevel=0.016, rot=(0, -0.18, 0)))
    add(_make_box("Chair_SeatCushion", (0.49, 0.065, 0.46), (cx, 0.47, cz), mats["upholstery"], col, bevel=0.022, segs=3, rot=(0, -0.18, 0)))
    add(_make_box("Chair_BackShell", (0.50, 0.54, 0.055), (cx - 0.04, 0.78, cz + 0.23), mats["titanium"], col, bevel=0.016, rot=(0.16, -0.18, 0)))
    add(_make_box("Chair_BackCushion", (0.45, 0.46, 0.055), (cx - 0.03, 0.78, cz + 0.20), mats["upholstery"], col, bevel=0.020, segs=3, rot=(0.16, -0.18, 0)))
    for side in (-1, 1):
        add(_make_box(f"Chair_Arm_{side}", (0.045, 0.035, 0.34), (cx + side * 0.26, 0.63, cz + 0.03), mats["charcoal"], col, bevel=0.010, rot=(0, -0.18, 0)))

    return root
