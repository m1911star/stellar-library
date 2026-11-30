import json
import math
import os
import sys
import bpy
import bmesh
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from materials import create_material_library
from modules import (
    _make_box,
    _make_cyl,
    _make_torus,
    build_sci_fi_bookshelf,
    build_reading_desk_set,
    build_holographic_kiosk,
    build_elevator_cabin,
    build_secret_vault_door,
    build_atrium_holo_core,
    build_quiet_reading_pod,
)

OUT_DIR = os.path.join(SCRIPT_DIR, "out")
FULL_DIR = os.path.join(OUT_DIR, "full_library")
os.makedirs(FULL_DIR, exist_ok=True)

# Floor elevations (Y-up meters)
Y_1F = 0.0
Y_2F = 4.5
Y_3F = 9.0
Y_DOME_BASE = 12.6
Y_DOME_PEAK = 18.0


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    return bpy.context.scene


def setup_world_and_cycles(scene):
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    for d in prefs.devices:
        d.use = (d.type == "METAL")
    scene.cycles.device = "GPU"
    scene.cycles.samples = 64
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4

    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Base Contrast"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
        scene.view_settings.look = "Base Contrast"
    scene.view_settings.exposure = 0.55

    world = bpy.data.worlds.new("DeepSpaceWorld")
    scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.25

    tc = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 140.0
    nt.links.new(tc.outputs["Generated"], vor.inputs["Vector"])
    star_ramp = nt.nodes.new("ShaderNodeValToRGB")
    star_ramp.color_ramp.elements[0].position = 0.0
    star_ramp.color_ramp.elements[0].color = (2.8, 3.0, 3.2, 1.0)
    star_ramp.color_ramp.elements[1].position = 0.055
    star_ramp.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor.outputs["Distance"], star_ramp.inputs["Fac"])

    neb = nt.nodes.new("ShaderNodeTexNoise")
    neb.inputs["Scale"].default_value = 2.5
    neb.inputs["Detail"].default_value = 7.0
    nt.links.new(tc.outputs["Generated"], neb.inputs["Vector"])
    neb_ramp = nt.nodes.new("ShaderNodeValToRGB")
    neb_ramp.color_ramp.elements[0].position = 0.35
    neb_ramp.color_ramp.elements[0].color = (0.010, 0.024, 0.048, 1.0)
    neb_ramp.color_ramp.elements[1].position = 0.82
    neb_ramp.color_ramp.elements[1].color = (0.07, 0.24, 0.36, 1.0)
    nt.links.new(neb.outputs["Fac"], neb_ramp.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "ADD"
    mix.inputs["Factor"].default_value = 0.90
    nt.links.new(neb_ramp.outputs["Color"], mix.inputs[6])
    nt.links.new(star_ramp.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def make_annulus_slab(name, inner_r, outer_r, thickness, y_top, start_ang, end_ang, mat, col, segs=64):
    """Creates a Y-up annular floor slab from angle start_ang to end_ang (0=+Z, clockwise around Y)."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    verts_top_in = []
    verts_top_out = []
    verts_bot_in = []
    verts_bot_out = []
    for i in range(segs + 1):
        a = start_ang + (end_ang - start_ang) * (i / segs)
        sx, sz = math.sin(a), math.cos(a)
        verts_top_in.append(bm.verts.new((sx * inner_r, y_top, sz * inner_r)))
        verts_top_out.append(bm.verts.new((sx * outer_r, y_top, sz * outer_r)))
        verts_bot_in.append(bm.verts.new((sx * inner_r, y_top - thickness, sz * inner_r)))
        verts_bot_out.append(bm.verts.new((sx * outer_r, y_top - thickness, sz * outer_r)))
    for i in range(segs):
        bm.faces.new((verts_top_in[i], verts_top_out[i], verts_top_out[i + 1], verts_top_in[i + 1]))
        bm.faces.new((verts_bot_out[i], verts_bot_in[i], verts_bot_in[i + 1], verts_bot_out[i + 1]))
        bm.faces.new((verts_top_in[i], verts_top_in[i + 1], verts_bot_in[i + 1], verts_bot_in[i]))
        bm.faces.new((verts_top_out[i + 1], verts_top_out[i], verts_bot_out[i], verts_bot_out[i + 1]))
    if abs((end_ang - start_ang) - 2 * math.pi) > 1e-3:
        bm.faces.new((verts_top_in[0], verts_bot_in[0], verts_bot_out[0], verts_top_out[0]))
        bm.faces.new((verts_top_out[-1], verts_bot_out[-1], verts_bot_in[-1], verts_top_in[-1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    col.objects.link(obj)
    return obj


def build_switchback_stair(name, x_center, z_start, y_bot, y_top, width, col, col_coll, mats, attach, attach_coll):
    """Builds a real walkable two-flight switchback staircase connecting y_bot -> y_top (4.5m rise).
    Includes anti-slip treads, glass/brass balustrades, and an exact sloped ramp in collision mesh."""
    mid_y = (y_bot + y_top) * 0.5
    steps_per_flight = 12
    run_len = 3.8
    step_rise = (mid_y - y_bot) / steps_per_flight
    step_run = run_len / steps_per_flight
    flight_offset = width * 0.5 + 0.18

    # Flight 1 (+Z direction, left side: x_center - flight_offset)
    x1 = x_center - flight_offset
    for s in range(steps_per_flight):
        sy = y_bot + (s + 0.5) * step_rise
        sz = z_start + (s + 0.5) * step_run
        attach(_make_box(f"{name}_F1_Step_{s}", (width, step_rise, step_run + 0.04), (x1, sy, sz), mats["ceramic"], col, bevel=0.008))
        attach(_make_box(f"{name}_F1_Tread_{s}", (width - 0.06, 0.014, step_run - 0.02), (x1, sy + step_rise * 0.5 + 0.005, sz), mats["stair_tread"], col, bevel=0.002))

    # Collision smooth ramp for Flight 1
    ramp_len = math.hypot(run_len, mid_y - y_bot)
    ramp_pitch = math.atan2(mid_y - y_bot, run_len)
    attach_coll(_make_box(f"Coll_{name}_F1", (width, 0.16, ramp_len), (x1, (y_bot + mid_y) * 0.5 - 0.04, z_start + run_len * 0.5), mats["concrete"], col_coll, bevel=0.0, rot=(-ramp_pitch, 0, 0)))

    # Mid landing slab
    land_z = z_start + run_len + 0.85
    attach(_make_box(f"{name}_Landing", (width * 2 + 0.55, 0.24, 1.70), (x_center, mid_y - 0.12, land_z), mats["ceramic"], col, bevel=0.015))
    attach(_make_box(f"{name}_LandingEdgeGlow", (width * 2 + 0.4, 0.014, 0.02), (x_center, mid_y + 0.004, land_z + 0.82), mats["led_cyan"], col, bevel=0.002))
    attach_coll(_make_box(f"Coll_{name}_Landing", (width * 2 + 0.55, 0.24, 1.70), (x_center, mid_y - 0.12, land_z), mats["concrete"], col_coll, bevel=0.0))

    # Flight 2 (-Z direction, right side: x_center + flight_offset)
    x2 = x_center + flight_offset
    for s in range(steps_per_flight):
        sy = mid_y + (s + 0.5) * step_rise
        sz = z_start + run_len - (s + 0.5) * step_run
        attach(_make_box(f"{name}_F2_Step_{s}", (width, step_rise, step_run + 0.04), (x2, sy, sz), mats["ceramic"], col, bevel=0.008))
        attach(_make_box(f"{name}_F2_Tread_{s}", (width - 0.06, 0.014, step_run - 0.02), (x2, sy + step_rise * 0.5 + 0.005, sz), mats["stair_tread"], col, bevel=0.002))

    attach_coll(_make_box(f"Coll_{name}_F2", (width, 0.16, ramp_len), (x2, (mid_y + y_top) * 0.5 - 0.04, z_start + run_len * 0.5), mats["concrete"], col_coll, bevel=0.0, rot=(ramp_pitch, 0, 0)))

    # Sloped glass & brass handrails along outer edges
    for side_x, pitch in ((x1 - width * 0.5 - 0.03, -ramp_pitch), (x2 + width * 0.5 + 0.03, ramp_pitch)):
        cy = (y_bot + mid_y) * 0.5 if pitch < 0 else (mid_y + y_top) * 0.5
        attach(_make_box(f"{name}_GlassRail_{side_x:.1f}", (0.024, 0.95, ramp_len), (side_x, cy + 0.50, z_start + run_len * 0.5), mats["glass"], col, bevel=0.002, rot=(pitch, 0, 0)))
        attach(_make_box(f"{name}_BrassRail_{side_x:.1f}", (0.055, 0.04, ramp_len), (side_x, cy + 0.98, z_start + run_len * 0.5), mats["brass"], col, bevel=0.006, rot=(pitch, 0, 0)))


def build_full_library():
    scene = reset_scene()
    setup_world_and_cycles(scene)
    mats = create_material_library()

    col_arch = bpy.data.collections.new("01_Architecture")
    col_coll = bpy.data.collections.new("02_Collision")
    col_props = bpy.data.collections.new("03_Props_Preview")
    scene.collection.children.link(col_arch)
    scene.collection.children.link(col_coll)
    col_coll.hide_render = True
    scene.collection.children.link(col_props)

    yup_arch = bpy.data.objects.new("StellarLibrary_Architecture", None)
    yup_arch.rotation_euler = (math.pi / 2, 0, 0)
    col_arch.objects.link(yup_arch)

    yup_coll = bpy.data.objects.new("StellarLibrary_Collision", None)
    yup_coll.rotation_euler = (math.pi / 2, 0, 0)
    col_coll.objects.link(yup_coll)

    yup_props = bpy.data.objects.new("StellarLibrary_Props", None)
    yup_props.rotation_euler = (math.pi / 2, 0, 0)
    col_props.objects.link(yup_props)

    def attach(obj):
        obj.parent = yup_arch
        return obj

    def attach_coll(obj):
        obj.parent = yup_coll
        return obj

    def attach_prop(obj):
        obj.parent = yup_props
        return obj

    anchors = {
        "schemaVersion": 1,
        "coordinateSystem": "Three.js Y-up meters (1 unit = 1m)",
        "spawn": {"position": [0.0, 0.0, 15.6], "lookAt": [0.0, 2.2, 0.0]},
        "floors": [
            {"id": "1F", "label": "1F · 迎宾中庭与阅览厅", "y": Y_1F},
            {"id": "2F", "label": "2F · 环形主书廊", "y": Y_2F},
            {"id": "3F", "label": "3F · 穹顶观星静读区", "y": Y_3F},
        ],
        "elevator": {
            "shaftCenter": [0.0, 0.0, -10.8],
            "cabinEntryFacing": [0.0, 0.0, 1.0],
            "stops": [
                {"floor": "1F", "y": Y_1F},
                {"floor": "2F", "y": Y_2F},
                {"floor": "3F", "y": Y_3F},
            ],
        },
        "secretRoom": {
            "doorCenter": [0.0, Y_3F, -15.6],
            "roomCenter": [0.0, Y_3F, -20.5],
            "doorLeaves": ["Door_Leaf_Left", "Door_Leaf_Right"],
        },
        "bookshelves": [],
        "readingDesks": [],
        "quietPods": [],
        "kiosks": [],
    }

    # =========================================================================
    # 1F: ENTRY CORRIDOR (compression) + CENTRAL ATRIUM + READING HALL (R=17.5m)
    # =========================================================================
    # Main 1F floor disc (radius 18m)
    attach(_make_cyl("Arch_1F_Floor", 18.0, 0.36, (0, -0.18, 0), mats["concrete"], col_arch, verts=96, bevel=0.02))
    attach_coll(_make_cyl("Coll_1F_Floor", 18.0, 0.36, (0, -0.18, 0), mats["concrete"], col_coll, verts=48, bevel=0.0))

    # Entry decompression vestibule (+Z = 15..22m, low 3.1m ceiling opening into 18m tall atrium!)
    attach(_make_box("Arch_Vestibule_Floor", (6.2, 0.36, 7.0), (0, -0.18, 19.5), mats["concrete"], col_arch, bevel=0.02))
    attach_coll(_make_box("Coll_Vestibule_Floor", (6.2, 0.36, 7.0), (0, -0.18, 19.5), mats["concrete"], col_coll, bevel=0.0))
    attach(_make_box("Arch_Vestibule_Roof", (6.6, 0.30, 7.2), (0, 3.35, 19.5), mats["ceramic"], col_arch, bevel=0.02))
    attach(_make_box("Arch_Vestibule_SkyPanel", (3.6, 0.04, 4.8), (0, 3.19, 19.5), mats["sky_panel"], col_arch, bevel=0.004))
    for side in (-1, 1):
        attach(_make_box(f"Arch_Vestibule_Wall_{side}", (0.35, 3.4, 7.0), (side * 3.1, 1.7, 19.5), mats["ceramic"], col_arch, bevel=0.02))
        attach_coll(_make_box(f"Coll_Vestibule_Wall_{side}", (0.35, 3.4, 7.0), (side * 3.1, 1.7, 19.5), mats["concrete"], col_coll, bevel=0.0))
        attach(_make_box(f"Arch_Vestibule_Glow_{side}", (0.025, 0.02, 6.6), (side * 2.1, 0.01, 19.5), mats["led_cyan"], col_arch, bevel=0.002))
    attach(_make_box("Arch_Vestibule_BackWall", (6.6, 3.5, 0.35), (0, 1.75, 23.0), mats["ceramic"], col_arch, bevel=0.02))
    attach_coll(_make_box("Coll_Vestibule_BackWall", (6.6, 3.5, 0.35), (0, 1.75, 23.0), mats["concrete"], col_coll, bevel=0.0))

    # 1F floor concentric brass & cyan wayfinding rings around central astrolabe
    attach(_make_torus("Floor_1F_RingOuter", 10.2, 0.022, (0, 0.01, 0), mats["brass"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=96))
    attach(_make_torus("Floor_1F_RingInner", 5.8, 0.018, (0, 0.01, 0), mats["led_cyan"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=96))

    # 1F Perimeter structural columns & panoramic deep-space windows (12 bays around R=17.6m)
    for i in range(12):
        ang = i * (2 * math.pi / 12)
        # Skip entry vestibule opening at +Z (ang ~ 0)
        if abs(math.sin(ang)) < 0.25 and math.cos(ang) > 0.8:
            continue
        px, pz = math.sin(ang) * 17.5, math.cos(ang) * 17.5
        attach(_make_box(f"Arch_PerimeterPillar_{i}", (0.68, 12.8, 0.85), (px, 6.4, pz), mats["ceramic"], col_arch, bevel=0.035, rot=(0, ang, 0)))
        attach(_make_box(f"Arch_PerimeterPillarGlow_{i}", (0.04, 11.4, 0.04), (math.sin(ang) * 17.05, 6.3, math.cos(ang) * 17.05), mats["led_warm"], col_arch, bevel=0.004, rot=(0, ang, 0)))
        attach_coll(_make_box(f"Coll_Pillar_{i}", (0.72, 12.8, 0.90), (px, 6.4, pz), mats["concrete"], col_coll, bevel=0.0, rot=(0, ang, 0)))

    # Outer cylindrical glass curtain wall (1F -> 3F base; skip vestibule +Z and 3F secret room -Z)
    for i in range(12):
        ang = (i + 0.5) * (2 * math.pi / 12)
        if abs(math.sin(ang)) < 0.35 and math.cos(ang) > 0.75:
            continue
        gx, gz = math.sin(ang) * 17.7, math.cos(ang) * 17.7
        is_secret_back = abs(math.sin(ang)) < 0.35 and math.cos(ang) < -0.75
        h_glass = 8.8 if is_secret_back else 12.4
        y_glass = 4.4 if is_secret_back else 6.2
        attach(_make_box(f"Arch_CurtainGlass_{i}", (8.8, h_glass, 0.04), (gx, y_glass, gz), mats["glass"], col_arch, bevel=0.002, rot=(0, ang, 0)))
        attach_coll(_make_box(f"Coll_CurtainWall_{i}", (9.2, h_glass + 0.4, 0.25), (gx, y_glass + 0.2, gz), mats["concrete"], col_coll, bevel=0.0, rot=(0, ang, 0)))

    # =========================================================================
    # 2F: RING GALLERY (R_in=8.2m .. R_out=17.4m) + CROSS-ATRIUM BRIDGE
    # =========================================================================
    # Carve clean stairwell slot on West (-X, ang ~ -pi/2) by splitting annulus around [-1.85, -1.25]
    attach(make_annulus_slab("Arch_2F_SlabA", 8.2, 17.4, 0.34, Y_2F, -1.25, 2 * math.pi - 1.85, mats["concrete"], col_arch, segs=64))
    attach_coll(make_annulus_slab("Coll_2F_SlabA", 8.2, 17.4, 0.34, Y_2F, -1.25, 2 * math.pi - 1.85, mats["concrete"], col_coll, segs=40))
    # Inner walkway rim past the West stairwell
    attach(make_annulus_slab("Arch_2F_StairBypass", 8.2, 10.6, 0.34, Y_2F, -1.86, -1.24, mats["concrete"], col_arch, segs=12))
    attach_coll(make_annulus_slab("Coll_2F_StairBypass", 8.2, 10.6, 0.34, Y_2F, -1.86, -1.24, mats["concrete"], col_coll, segs=8))

    # 2F inner glass balustrade + cyan under-edge (leave openings at elevator -Z and West/East bridge)
    attach(_make_torus("Arch_2F_EdgeGlow", 8.25, 0.032, (0, Y_2F - 0.16, 0), mats["led_cyan"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=96))
    attach(_make_torus("Arch_2F_Handrail", 8.28, 0.035, (0, Y_2F + 1.05, 0), mats["brass"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=96))
    for i in range(40):
        ang = i * (2 * math.pi / 40)
        if abs(math.sin(ang)) < 0.22 and math.cos(ang) < -0.8:
            continue
        if abs(math.cos(ang)) < 0.20:  # bridge landings at +X / -X
            continue
        bx, bz = math.sin(ang) * 8.28, math.cos(ang) * 8.28
        attach(_make_box(f"Arch_2F_Baluster_{i}", (0.04, 1.05, 0.04), (bx, Y_2F + 0.52, bz), mats["titanium"], col_arch, bevel=0.004, rot=(0, ang, 0)))

    # 2F East-West Scenic Glass Bridge spanning across atrium
    attach(_make_box("Arch_2F_BridgeDeck", (16.8, 0.26, 2.8), (0, Y_2F - 0.13, 0), mats["ceramic"], col_arch, bevel=0.015))
    attach(_make_box("Arch_2F_BridgeGlow", (16.2, 0.02, 0.03), (0, Y_2F + 0.005, 0), mats["led_cyan"], col_arch, bevel=0.002))
    attach_coll(_make_box("Coll_2F_BridgeDeck", (16.8, 0.26, 2.8), (0, Y_2F - 0.13, 0), mats["concrete"], col_coll, bevel=0.0))
    for side in (-1, 1):
        attach(_make_box(f"Arch_2F_BridgeGlass_{side}", (12.4, 1.05, 0.025), (0, Y_2F + 0.52, side * 1.35), mats["glass"], col_arch, bevel=0.002))
        attach(_make_box(f"Arch_2F_BridgeRail_{side}", (12.4, 0.04, 0.055), (0, Y_2F + 1.06, side * 1.35), mats["brass"], col_arch, bevel=0.005))

    # =========================================================================
    # 3F: DOME OBSERVATION & QUIET LOUNGE (R_in=9.6m .. R_out=17.4m) + SECRET ROOM
    # =========================================================================
    # Carve stairwell slot on East (+X, ang ~ +pi/2) by splitting annulus around [1.25, 1.85]
    attach(make_annulus_slab("Arch_3F_SlabA", 9.6, 17.4, 0.34, Y_3F, 1.85, 2 * math.pi + 1.25, mats["concrete"], col_arch, segs=64))
    attach_coll(make_annulus_slab("Coll_3F_SlabA", 9.6, 17.4, 0.34, Y_3F, 1.85, 2 * math.pi + 1.25, mats["concrete"], col_coll, segs=40))
    attach(make_annulus_slab("Arch_3F_StairBypass", 9.6, 11.2, 0.34, Y_3F, 1.24, 1.86, mats["concrete"], col_arch, segs=12))
    attach_coll(make_annulus_slab("Coll_3F_StairBypass", 9.6, 11.2, 0.34, Y_3F, 1.24, 1.86, mats["concrete"], col_coll, segs=8))

    attach(_make_torus("Arch_3F_EdgeGlow", 9.65, 0.032, (0, Y_3F - 0.16, 0), mats["led_warm"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=96))
    attach(_make_torus("Arch_3F_Handrail", 9.68, 0.035, (0, Y_3F + 1.05, 0), mats["brass"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=96))
    for i in range(44):
        ang = i * (2 * math.pi / 44)
        if abs(math.sin(ang)) < 0.20 and math.cos(ang) < -0.8:
            continue
        bx, bz = math.sin(ang) * 9.68, math.cos(ang) * 9.68
        attach(_make_box(f"Arch_3F_Baluster_{i}", (0.04, 1.05, 0.04), (bx, Y_3F + 0.52, bz), mats["titanium"], col_arch, bevel=0.004, rot=(0, ang, 0)))

    # Panoramic Geodesic / Ribbed Star-Dome Roof (quaternion-aligned along curve tangent!)
    for i in range(12):
        ang = i * (2 * math.pi / 12)
        for seg in range(4):
            t0, t1 = seg / 4.0, (seg + 1) / 4.0
            r0 = 17.5 * math.cos(t0 * 1.15)
            y0 = Y_DOME_BASE + 5.8 * math.sin(t0 * 1.15)
            r1 = 17.5 * math.cos(t1 * 1.15)
            y1 = Y_DOME_BASE + 5.8 * math.sin(t1 * 1.15)
            p0 = Vector((math.sin(ang) * r0, y0, math.cos(ang) * r0))
            p1 = Vector((math.sin(ang) * r1, y1, math.cos(ang) * r1))
            mid = (p0 + p1) * 0.5
            seg_len = (p1 - p0).length + 0.24
            rib = _make_box(f"Dome_Rib_{i}_{seg}", (0.28, seg_len, 0.36), tuple(mid), mats["dome_rib"], col_arch, bevel=0.02)
            rib.rotation_mode = "QUATERNION"
            rib.rotation_quaternion = (p1 - p0).to_track_quat("Y", "Z")
            attach(rib)
    for t in (0.35, 0.70):
        rr = 17.5 * math.cos(t * 1.15)
        yy = Y_DOME_BASE + 5.8 * math.sin(t * 1.15)
        attach(_make_torus(f"Dome_Purlin_{t}", rr, 0.12, (0, yy, 0), mats["ceramic"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=64))
    attach(_make_torus("Dome_OculusRing", 7.2, 0.24, (0, Y_DOME_PEAK, 0), mats["ceramic"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=64))
    attach(_make_torus("Dome_OculusGlow", 7.0, 0.04, (0, Y_DOME_PEAK - 0.15, 0), mats["led_cyan"], col_arch, rot=(math.pi / 2, 0, 0), major_seg=64))
    # =========================================================================
    # STAIRCASES (1F -> 2F on West Wing, 2F -> 3F on East Wing)
    # =========================================================================
    # 1F -> 2F Staircase centered near X=-12.2, Z=1.5
    build_switchback_stair("Stair_1F_2F", -12.2, -1.8, Y_1F, Y_2F, 1.55, col_arch, col_coll, mats, attach, attach_coll)
    # 2F -> 3F Staircase centered near X=+12.2, Z=1.5
    build_switchback_stair("Stair_2F_3F", 12.2, -1.8, Y_2F, Y_3F, 1.55, col_arch, col_coll, mats, attach, attach_coll)

    # =========================================================================
    # PANORAMIC ELEVATOR SHAFT & CABIN (at Z = -10.8m, facing +Z toward atrium)
    # =========================================================================
    ex, ez = 0.0, -10.8
    for sx in (-1.38, 1.38):
        attach(_make_box(f"Shaft_GuideRail_{sx}", (0.14, 13.6, 0.16), (ex + sx, 6.8, ez - 1.25), mats["slate"], col_arch, bevel=0.012))
        attach(_make_box(f"Shaft_GuideGlow_{sx}", (0.024, 13.0, 0.024), (ex + sx, 6.8, ez - 1.16), mats["led_cyan"], col_arch, bevel=0.002))
    # Landing call-button pedestals on 1F, 2F, 3F
    for f_idx, fy in enumerate((Y_1F, Y_2F, Y_3F)):
        attach(_make_box(f"Elev_CallPost_{f_idx}", (0.18, 1.15, 0.18), (ex + 1.65, fy + 0.58, ez + 1.45), mats["slate"], col_arch, bevel=0.01))
        attach(_make_box(f"Elev_CallUI_{f_idx}", (0.14, 0.22, 0.012), (ex + 1.65, fy + 1.02, ez + 1.55), mats["holo_ui"], col_arch, bevel=0.002))

    # Place elevator cabin at 1F for preview (runtime moves Mod_ElevatorCabin along Y)
    elev_cabin = build_elevator_cabin(col_props, mats, origin=(ex, Y_1F + 0.02, ez))
    attach_prop(elev_cabin)

    # =========================================================================
    # 3F HIDDEN SECRET ARCHIVE ROOM (North-West / Rear at Z = -16.0m .. -24.5m)
    # =========================================================================
    # Contrasting warm walnut & amber heritage vault behind Mod_SecretVaultDoor
    vault_door = build_secret_vault_door(col_props, mats, origin=(0.0, Y_3F, -15.6))
    attach_prop(vault_door)

    sx, sy, sz = 0.0, Y_3F, -20.2
    attach(_make_box("Secret_Floor", (8.4, 0.34, 8.6), (sx, sy - 0.17, sz), mats["secret_carpet"], col_arch, bevel=0.02))
    attach_coll(_make_box("Coll_Secret_Floor", (8.4, 0.34, 8.6), (sx, sy - 0.17, sz), mats["concrete"], col_coll, bevel=0.0))
    attach(_make_box("Secret_Ceiling", (8.8, 0.30, 9.0), (sx, sy + 3.45, sz), mats["secret_wood"], col_arch, bevel=0.02))
    attach(_make_box("Secret_CeilingLamp", (3.2, 0.04, 3.2), (sx, sy + 3.28, sz), mats["led_warm"], col_arch, bevel=0.004))
    for side in (-1, 1):
        attach(_make_box(f"Secret_WallSide_{side}", (0.32, 3.4, 8.8), (sx + side * 4.2, sy + 1.7, sz), mats["secret_wood"], col_arch, bevel=0.02))
        attach_coll(_make_box(f"Coll_Secret_WallSide_{side}", (0.32, 3.4, 8.8), (sx + side * 4.2, sy + 1.7, sz), mats["concrete"], col_coll, bevel=0.0))
    attach(_make_box("Secret_WallBack", (8.8, 3.4, 0.32), (sx, sy + 1.7, sz - 4.3), mats["secret_wood"], col_arch, bevel=0.02))
    attach_coll(_make_box("Coll_Secret_WallBack", (8.8, 3.4, 0.32), (sx, sy + 1.7, sz - 4.3), mats["concrete"], col_coll, bevel=0.0))
    # Pedestal in center of secret room
    attach(_make_cyl("Secret_CenterPedestal", 0.65, 1.05, (sx, sy + 0.52, sz), mats["brass"], col_arch, bevel=0.015))
    attach(_make_box("Secret_RareBook", (0.52, 0.08, 0.38), (sx, sy + 1.09, sz), mats["book_rust"], col_arch, bevel=0.006))

    # =========================================================================
    # POPULATE MODULAR ASSETS & RECORD EXACT ANCHORS.JSON
    # =========================================================================
    # Central Atrium Holographic Astrolabe
    core = build_atrium_holo_core(col_props, mats, origin=(0, Y_1F, 0))
    attach_prop(core)

    # 1F: 2 Holographic Kiosks + 4 Reading Desk Sets
    for idx, (kx, kz, krot) in enumerate([(-4.2, 7.6, -0.42), (4.2, 7.6, 0.42)]):
        k = build_holographic_kiosk(col_props, mats, origin=(kx, Y_1F, kz))
        k.rotation_euler = (0, krot, 0)
        attach_prop(k)
        anchors["kiosks"].append({"id": f"kiosk_1f_{idx}", "floor": "1F", "position": [kx, Y_1F, kz], "rotationY": krot})

    for idx, ang_deg in enumerate((-62, -32, 32, 62)):
        ang = math.radians(ang_deg)
        dx, dz = math.sin(ang) * 12.8, math.cos(ang) * 12.8
        d = build_reading_desk_set(col_props, mats, origin=(dx, Y_1F, dz))
        d.rotation_euler = (0, ang + math.pi, 0)
        attach_prop(d)
        anchors["readingDesks"].append({
            "id": f"desk_1f_{idx}",
            "floor": "1F",
            "position": [round(dx, 3), Y_1F, round(dz, 3)],
            "rotationY": round(ang + math.pi, 4),
            "seatWorldPos": [round(dx - math.sin(ang) * 0.85, 3), Y_1F + 1.15, round(dz - math.cos(ang) * 0.85, 3)],
        })

    # 2F: 10 Modular Sci-Fi Bookshelves arranged radially along outer gallery ring (R=15.6m)
    shelf_angles_deg = [-145, -118, -90, -62, -35, 35, 62, 90, 118, 145]
    for s_idx, ang_deg in enumerate(shelf_angles_deg):
        ang = math.radians(ang_deg)
        sx_pos, sz_pos = math.sin(ang) * 15.6, math.cos(ang) * 15.6
        shelf, slot_list = build_sci_fi_bookshelf(col_props, mats, origin=(sx_pos, Y_2F, sz_pos))
        # Face inward toward atrium center
        yaw = ang + math.pi
        shelf.rotation_euler = (0, yaw, 0)
        attach_prop(shelf)
        anchors["bookshelves"].append({
            "id": f"shelf_2f_{s_idx:02d}",
            "floor": "2F",
            "categorySlot": s_idx,
            "position": [round(sx_pos, 3), Y_2F, round(sz_pos, 3)],
            "rotationY": round(yaw, 4),
            "slotCount": len(slot_list),
        })

    # 2F Bridge Holographic Kiosk
    bk = build_holographic_kiosk(col_props, mats, origin=(0.0, Y_2F, 0.0))
    attach_prop(bk)
    anchors["kiosks"].append({"id": "kiosk_2f_bridge", "floor": "2F", "position": [0.0, Y_2F, 0.0], "rotationY": 0.0})

    # 3F: 4 Quiet Reading Pods overlooking the star dome
    for p_idx, ang_deg in enumerate((-125, -55, 55, 125)):
        ang = math.radians(ang_deg)
        px_pos, pz_pos = math.sin(ang) * 13.8, math.cos(ang) * 13.8
        pod = build_quiet_reading_pod(col_props, mats, origin=(px_pos, Y_3F, pz_pos))
        yaw = ang + math.pi
        pod.rotation_euler = (0, yaw, 0)
        attach_prop(pod)
        anchors["quietPods"].append({
            "id": f"pod_3f_{p_idx}",
            "floor": "3F",
            "position": [round(px_pos, 3), Y_3F, round(pz_pos, 3)],
            "rotationY": round(yaw, 4),
        })

    return scene, col_arch, col_coll, col_props, yup_arch, yup_coll, yup_props, anchors


def add_full_lighting(scene, parent):
    col = scene.collection
    def make_area(name, loc, rot, sx, sy, color, energy):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.shape = "RECTANGLE"
        ldata.size = sx
        ldata.size_y = sy
        ldata.color = color
        ldata.energy = energy
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        lobj.rotation_euler = rot
        lobj.visible_camera = False
        lobj.visible_glossy = False
        lobj.visible_transmission = False
        lobj.parent = parent
        col.objects.link(lobj)
        return lobj

    make_area("Light_OculusSky", (0, 17.4, 0), (-math.pi / 2, 0, 0), 12.0, 12.0, (0.90, 0.96, 1.0), 2400.0)
    make_area("Light_1F_Hall", (0, 4.1, 8.5), (-math.pi / 2, 0, 0), 12.0, 7.0, (1.0, 0.94, 0.86), 750.0)
    make_area("Light_Vestibule", (0, 3.05, 19.5), (-math.pi / 2, 0, 0), 3.4, 4.4, (0.95, 0.97, 1.0), 220.0)
    for ang_deg in (-150, -90, -30, 30, 90, 150):
        ang = math.radians(ang_deg)
        make_area(f"Light_2F_{ang_deg}", (math.sin(ang) * 13.5, Y_2F + 4.0, math.cos(ang) * 13.5), (-math.pi / 2, 0, 0), 5.5, 5.5, (1.0, 0.93, 0.84), 480.0)
        make_area(f"Light_3F_{ang_deg}", (math.sin(ang) * 13.5, Y_3F + 3.4, math.cos(ang) * 13.5), (-math.pi / 2, 0, 0), 5.5, 5.5, (0.92, 0.96, 1.0), 360.0)
    make_area("Light_SecretRoom", (0, Y_3F + 3.1, -20.2), (-math.pi / 2, 0, 0), 3.6, 3.6, (1.0, 0.80, 0.52), 260.0)


def render_cam(scene, parent, name, eye, target, lens_mm, out_path, res=(1600, 960)):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens_mm
    cam_data.clip_start = 0.05
    cam_data.clip_end = 250.0
    cam_obj = bpy.data.objects.new(name, cam_data)
    cam_obj.parent = parent
    scene.collection.objects.link(cam_obj)

    eye_v, tgt_v = Vector(eye), Vector(target)
    fwd = (tgt_v - eye_v).normalized()
    right = fwd.cross(Vector((0, 1, 0))).normalized()
    up = right.cross(fwd).normalized()
    rot = Matrix((
        (right.x, up.x, -fwd.x),
        (right.y, up.y, -fwd.y),
        (right.z, up.z, -fwd.z),
    ))
    cam_obj.location = eye_v
    cam_obj.rotation_euler = rot.to_euler()
    scene.camera = cam_obj
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def export_collection_glb(col_to_export, filepath, draco=True):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in col_to_export.all_objects:
        obj.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_cameras=False,
        export_draco_mesh_compression_enable=draco,
    )


def main():
    scene, col_arch, col_coll, col_props, yup_arch, yup_coll, yup_props, anchors = build_full_library()
    add_full_lighting(scene, yup_arch)

    # Render 4 multi-floor Cycles previews
    render_cam(scene, yup_arch, "Cam_1F_Atrium", (0.0, 1.75, 16.5), (0.0, 4.8, -2.0), 21.0, os.path.join(FULL_DIR, "preview_1f_atrium.png"))
    render_cam(scene, yup_arch, "Cam_2F_Gallery", (-11.2, Y_2F + 1.75, 8.6), (4.0, Y_2F + 1.5, -10.0), 24.0, os.path.join(FULL_DIR, "preview_2f_gallery.png"))
    render_cam(scene, yup_arch, "Cam_3F_Dome", (9.8, Y_3F + 1.75, 9.8), (-4.5, Y_3F + 2.8, -8.5), 21.0, os.path.join(FULL_DIR, "preview_3f_dome.png"))
    render_cam(scene, yup_arch, "Cam_3F_Secret", (-2.6, Y_3F + 1.55, -17.0), (0.2, Y_3F + 1.05, -20.5), 22.0, os.path.join(FULL_DIR, "preview_secret_room.png"))

    # Export Draco-compressed GLBs
    export_collection_glb(col_arch, os.path.join(FULL_DIR, "library_architecture.glb"), draco=True)
    export_collection_glb(col_coll, os.path.join(FULL_DIR, "library_collision.glb"), draco=True)
    export_collection_glb(col_props, os.path.join(FULL_DIR, "library_props_full.glb"), draco=True)

    with open(os.path.join(FULL_DIR, "anchors.json"), "w", encoding="utf-8") as f:
        json.dump(anchors, f, ensure_ascii=False, indent=2)

    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(FULL_DIR, "stellar_library_full.blend"))
    print("FULL LIBRARY DONE:", FULL_DIR)


if __name__ == "__main__":
    main()
