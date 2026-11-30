import math
import os
import sys
import bpy
import bmesh

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

from materials import create_material_library
from modules import (
    build_sci_fi_bookshelf,
    build_reading_desk_set,
    build_holographic_kiosk as build_kiosk_v2,
    build_elevator_cabin as build_elevator_v2,
    build_quiet_reading_pod,
    build_atrium_holo_core,
    _make_box,
    _make_cyl,
    _link,
)
OUT_DIR = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", "public", "assets", "models"))
os.makedirs(OUT_DIR, exist_ok=True)


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    col = bpy.data.collections.new("ExportCol")
    scene.collection.children.link(col)
    return scene, col


def export_glb(filepath: str):
    # All module geometry is authored directly in glTF Y-up coordinates (+Y height, +Z front),
    # so export_yup=False preserves exact upright orientation without a -90 deg X flip.
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=False,
        export_apply=True,
        export_normals=True,
        export_materials="EXPORT",
        export_texcoords=True,
    )
    print(f"[blender] exported {filepath} ({os.path.getsize(filepath)} bytes)")


def build_holographic_kiosk(col, mats):
    """Architectural holographic search kiosk with brass rim, angled glass console, and floating holo bezel."""
    root = bpy.data.objects.new("Mod_HoloKiosk", None)
    _link(root, col)

    def add(obj):
        obj.parent = root
        return obj

    add(_make_box("Kiosk_Base", (1.28, 0.10, 0.82), (0, 0.05, 0), mats["charcoal"], col, bevel=0.016))
    add(_make_box("Kiosk_BaseLED", (1.14, 0.014, 0.014), (0, 0.02, 0.405), mats["led_cyan"], col, bevel=0.002))
    add(_make_box("Kiosk_Pedestal", (0.72, 0.92, 0.44), (0, 0.56, -0.04), mats["titanium"], col, bevel=0.020, segs=3))
    add(_make_box("Kiosk_BrassRibL", (0.022, 0.84, 0.032), (-0.36, 0.56, 0.17), mats["brass"], col, bevel=0.004))
    add(_make_box("Kiosk_BrassRibR", (0.022, 0.84, 0.032), (0.36, 0.56, 0.17), mats["brass"], col, bevel=0.004))

    # Slanted desk top
    add(_make_box("Kiosk_Deck", (1.16, 0.075, 0.68), (0, 1.06, 0.02), mats["titanium"], col, bevel=0.014, rot=(0.24, 0, 0)))
    add(_make_box("Kiosk_DeckBrass", (1.10, 0.016, 0.62), (0, 1.095, 0.02), mats["brass"], col, bevel=0.003, rot=(0.24, 0, 0)))
    add(_make_box("Kiosk_TouchSurface", (0.92, 0.012, 0.44), (0, 1.108, 0.02), mats["holo_screen"], col, bevel=0.002, rot=(0.24, 0, 0)))

    # Upright floating holographic projection pane
    add(_make_box("Kiosk_FrameBottom", (1.04, 0.04, 0.04), (0, 1.24, -0.22), mats["charcoal"], col, bevel=0.006))
    add(_make_box("Kiosk_HoloPane", (1.02, 0.56, 0.014), (0, 1.56, -0.22), mats["holo_screen"], col, bevel=0.002))
    add(_make_box("Kiosk_TopTrim", (1.04, 0.018, 0.022), (0, 1.85, -0.22), mats["led_cyan"], col, bevel=0.002))
    return root


def build_elevator_cabin(col, mats):
    """Panoramic glass elevator cabin (3.0m W x 2.8m D x 3.1m H) with brushed titanium frame and brass handrails."""
    root = bpy.data.objects.new("Mod_ElevatorCabin", None)
    _link(root, col)

    def add(obj):
        obj.parent = root
        return obj

    W, D, H = 3.0, 2.8, 3.1
    # Floor platform & ceiling canopy
    add(_make_box("Elev_Floor", (W, 0.18, D), (0, -0.09, 0), mats["concrete"], col, bevel=0.016))
    add(_make_box("Elev_FloorRim", (W + 0.06, 0.04, D + 0.06), (0, -0.01, 0), mats["brass"], col, bevel=0.004))
    add(_make_box("Elev_Ceiling", (W + 0.06, 0.16, D + 0.06), (0, H, 0), mats["titanium"], col, bevel=0.018))
    add(_make_box("Elev_CeilingLED", (W - 0.50, 0.018, D - 0.50), (0, H - 0.088, 0), mats["led_warm"], col, bevel=0.002))

    # 4 corner titanium posts
    for sx in (-1, 1):
        for sz in (-1, 1):
            add(_make_box(f"Elev_Post_{sx}_{sz}", (0.12, H, 0.12), (sx * (W / 2 - 0.06), H / 2, sz * (D / 2 - 0.06)), mats["titanium"], col, bevel=0.014))

    # Panoramic glass panels on Left, Right, and Back (-Z); Front (+Z) is open entry facing the atrium
    add(_make_box("Elev_GlassBack", (W - 0.24, H - 0.34, 0.024), (0, H / 2, -D / 2 + 0.06), mats["glass"], col, bevel=0.002))
    add(_make_box("Elev_GlassLeft", (0.024, H - 0.34, D - 0.24), (-W / 2 + 0.06, H / 2, 0), mats["glass"], col, bevel=0.002))
    add(_make_box("Elev_GlassRight", (0.024, H - 0.34, D - 0.24), (W / 2 - 0.06, H / 2, 0), mats["glass"], col, bevel=0.002))

    # Interior brass handrails
    add(_make_box("Elev_RailBack", (W - 0.44, 0.036, 0.036), (0, 1.02, -D / 2 + 0.16), mats["brass"], col, bevel=0.006))
    add(_make_box("Elev_RailLeft", (0.036, 0.036, D - 0.56), (-W / 2 + 0.16, 1.02, 0), mats["brass"], col, bevel=0.006))
    add(_make_box("Elev_RailRight", (0.036, 0.036, D - 0.56), (W / 2 - 0.16, 1.02, 0), mats["brass"], col, bevel=0.006))

    # Side control panel column
    add(_make_box("Elev_ControlPanel", (0.06, 0.62, 0.24), (W / 2 - 0.12, 1.24, D / 2 - 0.36), mats["charcoal"], col, bevel=0.006))
    for i, by in enumerate((1.10, 1.24, 1.38)):
        add(_make_box(f"Elev_Btn_{i}", (0.02, 0.055, 0.085), (W / 2 - 0.155, by, D / 2 - 0.36), mats["led_cyan"], col, bevel=0.003))
    return root


def build_feature_pedestal(col, mats):
    """Sculpted architectural display pedestal for featured books."""
    root = bpy.data.objects.new("Mod_FeaturePedestal", None)
    _link(root, col)

    def add(obj):
        obj.parent = root
        return obj

    add(_make_cyl("Ped_Foot", 0.78, 0.12, (0, 0.06, 0), mats["slate"], col, verts=32, bevel=0.012))
    add(_make_cyl("Ped_Stem", 0.36, 0.84, (0, 0.54, 0), mats["ceramic"], col, verts=16, bevel=0.014))
    add(_make_cyl("Ped_BrassCollar", 0.56, 0.06, (0, 0.99, 0), mats["brass"], col, verts=32, bevel=0.008))
    add(_make_box("Ped_Lectern", (0.72, 0.04, 0.52), (0, 1.08, 0), mats["wood"], col, bevel=0.008, rot=(0.28, 0, 0)))
    add(_make_box("Ped_LED", (0.58, 0.012, 0.012), (0, 1.04, 0.24), mats["led_warm"], col, bevel=0.002))
    return root


def main():
    # 1. Modular Sci-Fi Bookshelf shell (runtime populates interactive real books on tiers)
    _, col = reset_scene()
    mats = create_material_library()
    build_sci_fi_bookshelf(col, mats, origin=(0, 0, 0), include_books=False)
    export_glb(os.path.join(OUT_DIR, "sci-fi-bookshelf.glb"))

    # 2. Ergonomic Reading Desk & Swivel Chair Suite (exported at origin)
    _, col = reset_scene()
    mats = create_material_library()
    build_reading_desk_set(col, mats, origin=(0, 0, 0))
    export_glb(os.path.join(OUT_DIR, "sci-fi-desk.glb"))

    # 3. Holographic Star-Map Search Kiosk (V2)
    _, col = reset_scene()
    mats = create_material_library()
    build_kiosk_v2(col, mats, origin=(0, 0, 0))
    export_glb(os.path.join(OUT_DIR, "holo-kiosk.glb"))

    # 4. Panoramic Glass & Ceramic Elevator Cabin (V2)
    _, col = reset_scene()
    mats = create_material_library()
    build_elevator_v2(col, mats, origin=(0, 0, 0))
    export_glb(os.path.join(OUT_DIR, "elevator-cabin.glb"))

    # 5. Architectural Display Pedestal
    _, col = reset_scene()
    mats = create_material_library()
    build_feature_pedestal(col, mats)
    export_glb(os.path.join(OUT_DIR, "feature-pedestal.glb"))

    # 6. 3F Quiet Acoustic Reading Pod (V2)
    _, col = reset_scene()
    mats = create_material_library()
    build_quiet_reading_pod(col, mats, origin=(0, 0, 0))
    export_glb(os.path.join(OUT_DIR, "quiet-pod.glb"))

    # 7. Central Atrium Holographic Astrolabe Core (V2)
    _, col = reset_scene()
    mats = create_material_library()
    build_atrium_holo_core(col, mats, origin=(0, 0, 0))
    export_glb(os.path.join(OUT_DIR, "atrium-core.glb"))

if __name__ == "__main__":
    main()
