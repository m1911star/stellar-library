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
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    noise.inputs["Roughness"].default_value = 0.6
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])

    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["From Min"].default_value = 0.25
    mr.inputs["From Max"].default_value = 0.75
    mr.inputs["To Min"].default_value = max(0.02, base_rough - rough_var)
    mr.inputs["To Max"].default_value = min(0.98, base_rough + rough_var)
    nt.links.new(noise.outputs["Fac"], mr.inputs["Value"])
    nt.links.new(mr.outputs["Result"], bsdf.inputs["Roughness"])

    if bump_strength > 0.0:
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.006
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return tex_coord, noise


def create_material_library():
    """Refined Bright-Tech Sci-Fi Palette (Balanced A+C):
    Light cool architectural stone/ceramic composites, satin slate accents (low metalness),
    warm natural oak, restrained brushed titanium & brass trim, bright soft sky panels,
    and crisp holographic cyan/teal tech elements."""
    mats = {}

    # 1. Architectural Light-Cool Terrazzo / Micro-Stone Floor (brighter, airy)
    mat, nt, bsdf, _ = _new_mat("Mat_MicroConcrete")
    bsdf.inputs["Metallic"].default_value = 0.02
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.42
    _, noise = _add_noise_detail(nt, bsdf, 0.44, 0.10, 4.2, 0.035, 9.0)
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[0].color = (0.16, 0.19, 0.23, 1.0)
    ramp.color_ramp.elements[1].position = 0.74
    ramp.color_ramp.elements[1].color = (0.24, 0.28, 0.33, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    mats["concrete"] = mat

    # 2. Matte Aero-Ceramic Composite (primary architectural panels & bookshelf body - non-metallic!)
    mat, nt, bsdf, _ = _new_mat("Mat_AeroCeramic")
    bsdf.inputs["Base Color"].default_value = (0.34, 0.39, 0.45, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.06
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.18
        bsdf.inputs["Coat Roughness"].default_value = 0.28
    _add_noise_detail(nt, bsdf, 0.42, 0.05, 14.0, 0.015, 5.0)
    mats["ceramic"] = mat

    # 3. Deep Slate-Blue Matte Polymer/Composite (structural contrast, low metalness)
    mat, nt, bsdf, _ = _new_mat("Mat_SlateComposite")
    bsdf.inputs["Base Color"].default_value = (0.11, 0.15, 0.21, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.22
    _add_noise_detail(nt, bsdf, 0.45, 0.06, 18.0, 0.018, 6.0)
    mats["slate"] = mat

    # 4. Satin Silver-Titanium (restrained accent hardware only)
    mat, nt, bsdf, _ = _new_mat("Mat_SatinTitanium")
    bsdf.inputs["Base Color"].default_value = (0.48, 0.54, 0.60, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.78
    _add_noise_detail(nt, bsdf, 0.28, 0.05, 28.0, 0.01, 5.0)
    mats["titanium"] = mat

    # 5. Soft Champagne Brass (fine architectural inlay)
    mat, nt, bsdf, _ = _new_mat("Mat_ChampagneBrass")
    bsdf.inputs["Base Color"].default_value = (0.74, 0.60, 0.38, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.85
    _add_noise_detail(nt, bsdf, 0.26, 0.05, 32.0, 0.01, 5.0)
    mats["brass"] = mat

    # 6. Warm Nordic Ash / Light Oak (bright warm contrast on reading desks)
    mat, nt, bsdf, _ = _new_mat("Mat_WarmOak")
    bsdf.inputs["Metallic"].default_value = 0.0
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (1.6, 10.0, 1.6)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 5.5
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Distortion"].default_value = 1.1
    nt.links.new(mp.outputs["Vector"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[0].color = (0.28, 0.20, 0.14, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.46, 0.35, 0.24, 1.0)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.42
    mats["wood"] = mat

    # 7. Cool Grey Fabric Upholstery (brighter, tactile)
    mat, nt, bsdf, _ = _new_mat("Mat_Upholstery")
    bsdf.inputs["Base Color"].default_value = (0.19, 0.23, 0.28, 1.0)
    _add_noise_detail(nt, bsdf, 0.72, 0.06, 75.0, 0.035, 8.0)
    mats["upholstery"] = mat

    # 8. Clear Architectural Glass (true Transparent + Fresnel Glossy, zero milky haze)
    mat, nt, bsdf, out = _new_mat("Mat_ClearGlass")
    nt.nodes.remove(bsdf)
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp.inputs["Color"].default_value = (0.94, 0.98, 1.0, 1.0)
    glossy = nt.nodes.new("ShaderNodeBsdfGlossy")
    glossy.inputs["Color"].default_value = (0.72, 0.92, 1.0, 1.0)
    glossy.inputs["Roughness"].default_value = 0.03
    fresnel = nt.nodes.new("ShaderNodeLayerWeight")
    fresnel.inputs["Blend"].default_value = 0.08
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(fresnel.outputs["Facing"], mix.inputs["Fac"])
    nt.links.new(transp.outputs["BSDF"], mix.inputs[1])
    nt.links.new(glossy.outputs["BSDF"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])
    mats["glass"] = mat

    # 9. Translucent Holographic UI Panel (rich electric cyan/teal data grid, crisp under AgX)
    mat, nt, bsdf, out = _new_mat("Mat_HoloUI")
    nt.nodes.remove(bsdf)
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp.inputs["Color"].default_value = (0.28, 0.72, 0.85, 1.0)
    emis = nt.nodes.new("ShaderNodeEmission")
    emis.inputs["Strength"].default_value = 1.65
    tc = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Scale"].default_value = 16.0
    brick.inputs["Mortar Size"].default_value = 0.06
    brick.inputs["Color1"].default_value = (0.02, 0.24, 0.36, 1.0)
    brick.inputs["Color2"].default_value = (0.04, 0.36, 0.50, 1.0)
    brick.inputs["Mortar"].default_value = (0.06, 0.85, 1.0, 1.0)
    nt.links.new(tc.outputs["Generated"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], emis.inputs["Color"])
    add_sh = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(transp.outputs["BSDF"], add_sh.inputs[0])
    nt.links.new(emis.outputs["Emission"], add_sh.inputs[1])
    nt.links.new(add_sh.outputs["Shader"], out.inputs["Surface"])
    mats["holo_ui"] = mat

    # 10. Volumetric / Wireframe Hologram Projection (vivid cyan-teal, never blown out to white)
    mat, nt, bsdf, out = _new_mat("Mat_HoloBeam")
    nt.nodes.remove(bsdf)
    transp = nt.nodes.new("ShaderNodeBsdfTransparent")
    transp.inputs["Color"].default_value = (0.3, 0.85, 1.0, 1.0)
    emis = nt.nodes.new("ShaderNodeEmission")
    emis.inputs["Color"].default_value = (0.04, 0.78, 1.0, 1.0)
    emis.inputs["Strength"].default_value = 2.8
    add_sh = nt.nodes.new("ShaderNodeAddShader")
    nt.links.new(transp.outputs["BSDF"], add_sh.inputs[0])
    nt.links.new(emis.outputs["Emission"], add_sh.inputs[1])
    nt.links.new(add_sh.outputs["Shader"], out.inputs["Surface"])
    mats["holo_beam"] = mat

    # 11. Luminous Diffused Ceiling Sky Panel (soft daylight-balanced architectural light)
    mat, nt, bsdf, _ = _new_mat("Mat_SkyPanel")
    bsdf.inputs["Base Color"].default_value = (0.94, 0.96, 1.0, 1.0)
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.92, 0.95, 1.0, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 2.8
    mats["sky_panel"] = mat

    # 12. Warm Reading LED (3200K warm amber-white)
    mat, nt, bsdf, _ = _new_mat("Mat_LED_Warm")
    bsdf.inputs["Base Color"].default_value = (1.0, 0.80, 0.52, 1.0)
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (1.0, 0.72, 0.36, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 5.5
    mats["led_warm"] = mat

    # 13. Crisp Tech Cyan LED (rich cyan, not blown out to white)
    mat, nt, bsdf, _ = _new_mat("Mat_LED_Cyan")
    bsdf.inputs["Base Color"].default_value = (0.05, 0.82, 1.0, 1.0)
    if "Emission Color" in bsdf.inputs:
        bsdf.inputs["Emission Color"].default_value = (0.03, 0.76, 1.0, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 3.2
    mats["led_cyan"] = mat

    # 14. Book Paper & Curated Covers
    mat, nt, bsdf, _ = _new_mat("Mat_BookPaper")
    bsdf.inputs["Base Color"].default_value = (0.84, 0.80, 0.72, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.80
    mats["paper"] = mat

    for key, rgba in [
        ("book_teal", (0.14, 0.36, 0.42, 1.0)),
        ("book_navy", (0.12, 0.21, 0.36, 1.0)),
        ("book_slate", (0.26, 0.32, 0.38, 1.0)),
        ("book_ochre", (0.52, 0.38, 0.20, 1.0)),
        ("book_rust", (0.44, 0.19, 0.16, 1.0)),
        ("book_ivory", (0.72, 0.68, 0.59, 1.0)),
        ("book_forest", (0.14, 0.32, 0.26, 1.0)),
    ]:
        mat, nt, bsdf, _ = _new_mat(f"Mat_{key}")
        bsdf.inputs["Base Color"].default_value = rgba
        bsdf.inputs["Metallic"].default_value = 0.02
        _add_noise_detail(nt, bsdf, 0.64, 0.06, 80.0, 0.025, 5.0)
        mats[key] = mat

    # 15. Secret Archive Room Warm Walnut Paneling (contrasting heritage sanctuary on 3F)
    mat, nt, bsdf, _ = _new_mat("Mat_SecretWood")
    bsdf.inputs["Base Color"].default_value = (0.14, 0.085, 0.052, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    _add_noise_detail(nt, bsdf, 0.44, 0.08, 12.0, 0.03, 7.0)
    mats["secret_wood"] = mat

    # 16. Secret Archive Warm Amber Carpet / Acoustic Floor
    mat, nt, bsdf, _ = _new_mat("Mat_SecretCarpet")
    bsdf.inputs["Base Color"].default_value = (0.10, 0.13, 0.17, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.0
    _add_noise_detail(nt, bsdf, 0.88, 0.05, 90.0, 0.05, 8.0)
    mats["secret_carpet"] = mat

    # 17. Stair Tread Anti-Slip Slate
    mat, nt, bsdf, _ = _new_mat("Mat_StairTread")
    bsdf.inputs["Base Color"].default_value = (0.13, 0.17, 0.22, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.12
    _add_noise_detail(nt, bsdf, 0.56, 0.05, 45.0, 0.04, 6.0)
    mats["stair_tread"] = mat

    # 18. Deep-Space Dome Exterior Frame (dark matte slate)
    mat, nt, bsdf, _ = _new_mat("Mat_DomeRib")
    bsdf.inputs["Base Color"].default_value = (0.18, 0.23, 0.29, 1.0)
    bsdf.inputs["Metallic"].default_value = 0.28
    _add_noise_detail(nt, bsdf, 0.38, 0.05, 16.0, 0.015, 5.0)
    mats["dome_rib"] = mat

    return mats
