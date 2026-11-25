import bpy


def _new_mat(name: str):
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (600, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (250, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, nt, bsdf, out


def _add_noise_detail(nt, bsdf, base_rough: float, rough_var: float, scale: float, bump_strength: float, detail: float = 8.0):
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    tex_coord.location = (-750, 0)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.location = (-500, -100)
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    noise.inputs["Roughness"].default_value = 0.62
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.location = (-200, -40)
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = max(0.02, base_rough - rough_var)
    mr.inputs["To Max"].default_value = min(0.98, base_rough + rough_var)
    nt.links.new(noise.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.location = (-40, -240)
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.008
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    return tex_coord, noise


def create_material_library():
    mats = {}

    # 1. Architectural Micro-Concrete (dark cool graphite with mineral grain)
    mat, nt, bsdf, _ = _new_mat("Mat_MicroConcrete")
    bsdf.inputs["Metallic"].default_value = 0.05
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.35
    _, noise = _add_noise_detail(nt, bsdf, 0.68, 0.14, 3.5, 0.06, 10.0)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.location = (-200, 160)
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[0].color = (0.036, 0.045, 0.056, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.062, 0.074, 0.090, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    mats["concrete"] = mat

    # 2. Dark Slate-Blue Anodized Titanium
    mat, nt, bsdf, _ = _new_mat("Mat_DarkTitanium")
    bsdf.inputs["Base Color"].default_value = (0.055, 0.082, 0.112, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.86
    _add_noise_detail(nt, bsdf, 0.32, 0.08, 18.0, 0.02, 6.0)
    mats["titanium"] = mat

    # 3. Satin Charcoal Steel
    mat, nt, bsdf, _ = _new_mat("Mat_CharcoalSteel")
    bsdf.inputs["Base Color"].default_value = (0.025, 0.035, 0.048, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.72
    _add_noise_detail(nt, bsdf, 0.46, 0.07, 22.0, 0.025, 5.0)
    mats["charcoal"] = mat

    # 4. Brushed Champagne Brass
    mat, nt, bsdf, _ = _new_mat("Mat_ChampagneBrass")
    bsdf.inputs["Base Color"].default_value = (0.64, 0.49, 0.28, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.94
    _add_noise_detail(nt, bsdf, 0.26, 0.06, 35.0, 0.015, 6.0)
    mats["brass"] = mat

    # 5. Dark Smoked Walnut
    mat, nt, bsdf, _ = _new_mat("Mat_SmokedWalnut")
    bsdf.inputs["Metallic"].default_value = 0.0
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (1.5, 9.0, 1.5)
    nt.links.new(tex_coord.outputs["Object"], mapping.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6.0
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Distortion"].default_value = 1.2
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.32
    ramp.color_ramp.elements[0].color = (0.048, 0.032, 0.022, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.105, 0.072, 0.048, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.38
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.25
        bsdf.inputs["Coat Roughness"].default_value = 0.18
    mats["walnut"] = mat

    # 6. Matte Upholstery
    mat, nt, bsdf, _ = _new_mat("Mat_Upholstery")
    bsdf.inputs["Base Color"].default_value = (0.04, 0.052, 0.068, 1.0)
    _add_noise_detail(nt, bsdf, 0.62, 0.08, 65.0, 0.04, 10.0)
    mats["upholstery"] = mat

    # 7. Tinted Glass
    mat, nt, bsdf, _ = _new_mat("Mat_TintedGlass")
    bsdf.inputs["Base Color"].default_value = (0.65, 0.88, 0.92, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["IOR"].default_value = 1.48
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = 0.88
    bsdf.inputs["Alpha"].default_value = 0.42
    mats["glass"] = mat

    # 8. Holographic Cyan Screen
    mat, nt, bsdf, _ = _new_mat("Mat_HoloScreen")
    bsdf.inputs["Base Color"].default_value = (0.12, 0.65, 0.72, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.12
    bsdf.inputs["Alpha"].default_value = 0.55
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.28, 0.86, 0.88, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 2.4
    mats["holo_screen"] = mat

    # 9. Emissive Warm Reading LED (3200K)
    mat, nt, bsdf, _ = _new_mat("Mat_LED_Warm")
    bsdf.inputs["Base Color"].default_value = (1.0, 0.84, 0.62, 1.0)
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.78, 0.50, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 13.0
    mats["led_warm"] = mat

    # 10. Emissive Cyan Sci-Fi Trim
    mat, nt, bsdf, _ = _new_mat("Mat_LED_Cyan")
    bsdf.inputs["Base Color"].default_value = (0.35, 0.92, 0.90, 1.0)
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.25, 0.88, 0.86, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 7.5
    mats["led_cyan"] = mat

    # 11. Book Paper & Covers
    mat, nt, bsdf, _ = _new_mat("Mat_BookPaper")
    bsdf.inputs["Base Color"].default_value = (0.76, 0.72, 0.63, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.82
    mats["paper"] = mat

    for key, rgba in [
        ("book_teal", (0.09, 0.22, 0.26, 1.0)),
        ("book_navy", (0.07, 0.12, 0.22, 1.0)),
        ("book_slate", (0.14, 0.18, 0.21, 1.0)),
        ("book_ochre", (0.36, 0.25, 0.13, 1.0)),
        ("book_rust", (0.28, 0.11, 0.09, 1.0)),
        ("book_ivory", (0.58, 0.54, 0.45, 1.0)),
        ("book_forest", (0.08, 0.19, 0.15, 1.0)),
    ]:
        mat, nt, bsdf, _ = _new_mat(f"Mat_{key}")
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = 0.04
        _add_noise_detail(nt, bsdf, 0.66, 0.06, 80.0, 0.03, 6.0)
        mats[key] = mat

    return mats
