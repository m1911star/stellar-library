import json
import math
import os
import sys
import bpy
from mathutils import Vector, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from materials import create_material_library
from modules import _make_box, _make_cyl, _make_torus, build_sci_fi_bookshelf, build_reading_desk_set, build_holographic_kiosk

OUT_DIR = os.path.join(SCRIPT_DIR, "out")
os.makedirs(OUT_DIR, exist_ok=True)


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
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 8
    scene.cycles.diffuse_bounces = 4
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 6

    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Base Contrast"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
        scene.view_settings.look = "Base Contrast"
    scene.view_settings.exposure = 0.45

    # Luminous Deep-Space Nebula + Crisp Starfield world shader
    world = bpy.data.worlds.new("DeepSpaceWorld")
    scene.world = world
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 1.15

    tc = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 130.0
    nt.links.new(tc.outputs["Generated"], vor.inputs["Vector"])
    star_ramp = nt.nodes.new("ShaderNodeValToRGB")
    star_ramp.color_ramp.elements[0].position = 0.0
    star_ramp.color_ramp.elements[0].color = (2.8, 3.0, 3.2, 1.0)
    star_ramp.color_ramp.elements[1].position = 0.055
    star_ramp.color_ramp.elements[1].color = (0.0, 0.0, 0.0, 1.0)
    nt.links.new(vor.outputs["Distance"], star_ramp.inputs["Fac"])

    neb = nt.nodes.new("ShaderNodeTexNoise")
    neb.inputs["Scale"].default_value = 2.8
    neb.inputs["Detail"].default_value = 7.0
    neb.inputs["Distortion"].default_value = 0.8
    nt.links.new(tc.outputs["Generated"], neb.inputs["Vector"])
    neb_ramp = nt.nodes.new("ShaderNodeValToRGB")
    neb_ramp.color_ramp.elements[0].position = 0.35
    neb_ramp.color_ramp.elements[0].color = (0.008, 0.018, 0.038, 1.0)
    neb_ramp.color_ramp.elements[1].position = 0.82
    neb_ramp.color_ramp.elements[1].color = (0.06, 0.22, 0.34, 1.0)
    nt.links.new(neb.outputs["Fac"], neb_ramp.inputs["Fac"])

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "ADD"
    mix.inputs["Factor"].default_value = 0.90
    nt.links.new(neb_ramp.outputs["Color"], mix.inputs[6])
    nt.links.new(star_ramp.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def build_architectural_alcove(col, mats):
    """Bright-Tech Sci-Fi Reading Bay: light stone floor with recessed cyan pathfinding nodes,
    chamfered ceramic architectural ribs, luminous sky-panel ceiling, wall holo telemetry screen,
    2 modular sci-fi bookshelves, 1 interactive holographic star-map kiosk, and 1 ergonomic desk set."""
    yup_root = bpy.data.objects.new("SampleBay_YUp", None)
    yup_root.rotation_euler = (math.pi / 2, 0, 0)
    col.objects.link(yup_root)

    def attach(obj):
        obj.parent = yup_root
        return obj

    # Bright cool-stone floor + recessed champagne-brass inlays + illuminated pathfinding nodes
    attach(_make_box("Arch_Floor", (9.6, 0.24, 8.2), (0.5, -0.12, 0.8), mats["concrete"], col, bevel=0.02))
    for x_line in (-2.95, 3.90):
        attach(_make_box(f"Floor_BrassStrip_{x_line}", (0.032, 0.008, 7.2), (x_line, 0.003, 0.8), mats["brass"], col, bevel=0.002))
    # Subtle pathfinding cyan dashes leading from kiosk toward shelves & desk
    for i in range(6):
        attach(_make_box(f"Floor_PathDash_{i}", (0.48, 0.006, 0.022), (-2.1 + i * 0.72, 0.003, 0.15), mats["led_cyan"], col, bevel=0.001))

    # Rear matte ceramic wall + chamfered architectural ribs with soft vertical wash channels
    attach(_make_box("Arch_RearWall", (9.6, 4.4, 0.28), (0.5, 2.20, -2.65), mats["ceramic"], col, bevel=0.02))
    for px in (-3.95, -0.96, 1.96, 4.80):
        attach(_make_box(f"Arch_Rib_{px}", (0.32, 4.4, 0.42), (px, 2.20, -2.48), mats["ceramic"], col, bevel=0.035, segs=3))
        attach(_make_box(f"Arch_RibGroove_{px}", (0.055, 4.1, 0.06), (px, 2.15, -2.28), mats["slate"], col, bevel=0.005))
        attach(_make_box(f"Arch_RibLight_{px}", (0.014, 3.6, 0.014), (px, 2.15, -2.255), mats["led_warm"], col, bevel=0.001))

    # Wall-mounted translucent holographic telemetry & floor-directory screen (between shelf B and window)
    attach(_make_box("Wall_HoloFrame", (1.65, 1.15, 0.045), (3.32, 1.95, -2.48), mats["slate"], col, bevel=0.012))
    attach(_make_box("Wall_HoloGlass", (1.54, 1.02, 0.010), (3.32, 1.95, -2.44), mats["holo_ui"], col, bevel=0.002))
    attach(_make_box("Wall_HoloHeaderLED", (1.46, 0.014, 0.014), (3.32, 2.48, -2.44), mats["led_cyan"], col, bevel=0.001))

    # Panoramic angled deep-space viewport (brighter ceramic bulkhead + sleek angled mullions)
    attach(_make_box("Arch_WindowBulkhead_Low", (0.38, 0.72, 8.2), (4.85, 0.36, 0.8), mats["ceramic"], col, bevel=0.03))
    attach(_make_box("Arch_WindowBulkhead_High", (0.48, 0.82, 8.2), (4.80, 3.95, 0.8), mats["ceramic"], col, bevel=0.03))
    attach(_make_box("Arch_WindowSill_Brass", (0.20, 0.024, 7.6), (4.70, 0.73, 0.8), mats["brass"], col, bevel=0.005))
    attach(_make_box("Arch_WindowGlowLip", (0.018, 0.014, 7.4), (4.65, 0.71, 0.8), mats["led_cyan"], col, bevel=0.002))
    attach(_make_box("Arch_ViewportGlass", (0.020, 2.86, 7.6), (4.88, 2.15, 0.8), mats["glass"], col, bevel=0.002))
    for wz in (-1.8, 0.8, 3.4):
        attach(_make_box(f"Arch_WindowMullion_{wz}", (0.18, 2.95, 0.14), (4.80, 2.15, wz), mats["slate"], col, bevel=0.018, rot=(0, 0, 0.10)))

    # Coffered architectural ceiling with large luminous sky-panels (fixes darkness!)
    attach(_make_box("Arch_Ceiling", (9.8, 0.28, 8.4), (0.5, 4.42, 0.8), mats["ceramic"], col, bevel=0.02))
    for bz in (-1.6, 0.4, 2.4):
        attach(_make_box(f"Arch_CeilingRib_{bz}", (9.2, 0.22, 0.26), (0.5, 4.20, bz), mats["ceramic"], col, bevel=0.024))
        attach(_make_box(f"Arch_CeilingCoveLED_{bz}", (8.4, 0.014, 0.030), (0.5, 4.08, bz + 0.13), mats["led_warm"], col, bevel=0.002))
    for pz in (-0.6, 1.4):
        attach(_make_box(f"Arch_SkyPanel_{pz}", (5.8, 0.03, 1.35), (0.9, 4.26, pz), mats["sky_panel"], col, bevel=0.005))

    # Modular assets: 2 sci-fi ceramic bookshelves + 1 interactive holographic kiosk + 1 ergonomic desk set
    shelf_a, slots_a = build_sci_fi_bookshelf(col, mats, origin=(-2.45, 0.0, -2.10))
    shelf_b, slots_b = build_sci_fi_bookshelf(col, mats, origin=(0.50, 0.0, -2.10))
    attach(shelf_a)
    attach(shelf_b)

    kiosk = build_holographic_kiosk(col, mats, origin=(-0.65, 0.0, 1.45))
    kiosk.rotation_euler = (0, 0.35, 0)
    attach(kiosk)

    desk = build_reading_desk_set(col, mats, origin=(2.55, 0.0, 0.55))
    desk.rotation_euler = (0, -0.32, 0)
    attach(desk)

    # Exterior sleek orbital ring structure outside viewport (clean sci-fi silhouette, no ugly striped ball)
    ring_arc = _make_torus("Ext_OrbitalStationArc", 34.0, 0.42, (28.0, -14.0, -4.0), mats["ceramic"], col, rot=(0.15, 0.22, 0.48), major_seg=128, minor_seg=16)
    attach(ring_arc)
    ring_glow = _make_torus("Ext_OrbitalRingGlow", 33.4, 0.09, (28.0, -14.0, -4.0), mats["led_cyan"], col, rot=(0.15, 0.22, 0.48), major_seg=128, minor_seg=10)
    attach(ring_glow)
    for rz in (-2.5, 1.8):
        attach(_make_box(f"Ext_StationStrut_{rz}", (0.16, 9.5, 0.22), (8.6, 2.2, rz), mats["slate"], col, bevel=0.02, rot=(0, 0, -0.16)))
        attach(_make_box(f"Ext_StrutBeacon_{rz}", (0.04, 0.32, 0.04), (8.45, 3.2, rz), mats["led_cyan"], col, bevel=0.004))

    return yup_root, {"bookshelf_slots_sample_count": len(slots_a) + len(slots_b), "sample_slots": slots_a[:6]}


def add_lighting(col, parent):
    """Bright, airy architectural lighting: soft overhead skylight wash + warm reading pool + cyan holo accent."""
    def make_area(name, loc, rot, size_x, size_y, color, energy):
        ldata = bpy.data.lights.new(name=name, type="AREA")
        ldata.shape = "RECTANGLE"
        ldata.size = size_x
        ldata.size_y = size_y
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

    # Bright soft architectural skylight wash
    make_area("Light_CeilingSkylight", (0.5, 4.02, 0.6), (-math.pi / 2, 0, 0), 6.4, 4.2, (0.95, 0.96, 1.0), 280.0)
    # Warm reading desk pool
    make_area("Light_DeskTask", (2.25, 1.16, 0.45), (-math.pi / 2 + 0.15, 0, -0.32), 0.55, 0.35, (1.0, 0.78, 0.50), 34.0)
    # Cool starlight fill from panoramic viewport
    make_area("Light_SpaceRim", (6.2, 2.6, 0.8), (0, math.pi / 2 - 0.25, 0), 6.4, 2.8, (0.55, 0.82, 1.0), 210.0)
    # Soft front-left architectural bounce so shelves and kiosk stay crisp and well-lit
    make_area("Light_FrontBounce", (-2.6, 2.3, 4.2), (-0.22, -0.52, 0), 4.4, 2.6, (0.86, 0.92, 1.0), 120.0)
    # Subtle cyan point glow inside the holographic star-map kiosk
    pt_data = bpy.data.lights.new(name="Light_HoloGlow", type="POINT")
    pt_data.color = (0.20, 0.90, 1.0)
    pt_data.energy = 18.0
    pt_data.shadow_soft_size = 0.25
    pt_obj = bpy.data.objects.new("Light_HoloGlow", pt_data)
    pt_obj.location = (-0.65, 1.48, 1.45)
    pt_obj.parent = parent
    col.objects.link(pt_obj)


def render_camera(scene, col, parent, name, eye_yup, target_yup, lens_mm, out_path, res=(1600, 960)):
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens_mm
    cam_data.clip_start = 0.05
    cam_data.clip_end = 250.0
    cam_obj = bpy.data.objects.new(name, cam_data)
    cam_obj.parent = parent
    col.objects.link(cam_obj)

    eye = Vector(eye_yup)
    target = Vector(target_yup)
    forward = (target - eye).normalized()
    right = forward.cross(Vector((0.0, 1.0, 0.0))).normalized()
    true_up = right.cross(forward).normalized()
    rot_mat = Matrix((
        (right.x, true_up.x, -forward.x),
        (right.y, true_up.y, -forward.y),
        (right.z, true_up.z, -forward.z),
    ))
    cam_obj.location = eye
    cam_obj.rotation_euler = rot_mat.to_euler()

    scene.camera = cam_obj
    scene.render.resolution_x = res[0]
    scene.render.resolution_y = res[1]
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def export_sample_glb_and_anchors(anchors_meta):
    glb_path = os.path.join(OUT_DIR, "sample_reading_bay_v2.glb")
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format="GLB",
        export_yup=True,
        export_apply=True,
        export_lights=False,
        export_cameras=False,
    )
    json_path = os.path.join(OUT_DIR, "sample_anchors_v2.json")
    with open(json_path, "w", encoding="utf-8") as f:
        json.dump(anchors_meta, f, ensure_ascii=False, indent=2)
    return glb_path, json_path


def main():
    scene = reset_scene()
    setup_world_and_cycles(scene)
    col = scene.collection
    mats = create_material_library()
    parent, anchors_meta = build_architectural_alcove(col, mats)
    add_lighting(col, parent)

    render_camera(
        scene, col, parent,
        name="Cam_FPS_Wide_V2",
        eye_yup=(-2.05, 1.66, 4.10),
        target_yup=(1.05, 1.48, -0.95),
        lens_mm=24.0,
        out_path=os.path.join(OUT_DIR, "preview_v2_wide_fps.png"),
    )
    render_camera(
        scene, col, parent,
        name="Cam_Holo_Detail_V2",
        eye_yup=(-2.10, 1.50, 2.75),
        target_yup=(0.95, 1.25, 0.35),
        lens_mm=32.0,
        out_path=os.path.join(OUT_DIR, "preview_v2_holo_detail.png"),
    )

    glb_path, json_path = export_sample_glb_and_anchors(anchors_meta)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, "sample_reading_bay_v2.blend"))
    print("DONE:", glb_path, json_path)


if __name__ == "__main__":
    main()
