import bpy
import bmesh
import math
import os
import json
import struct
import random
from mathutils import Vector, Matrix
import numpy as np

OUT_DIR = "/workspace/wintermall-dr4/public/models"
TEX_TMP = "/tmp/wm_char_tex"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_TMP, exist_ok=True)


def _upsample_2d(grid, target_size):
    """Fast pure-numpy bilinear upsampling."""
    h, w = grid.shape
    y = np.linspace(0, h - 1, target_size, dtype=np.float32)
    x = np.linspace(0, w - 1, target_size, dtype=np.float32)
    y0 = np.floor(y).astype(np.int32)
    x0 = np.floor(x).astype(np.int32)
    y1 = np.minimum(y0 + 1, h - 1)
    x1 = np.minimum(x0 + 1, w - 1)
    wy = (y - y0)[:, None]
    wx = (x - x0)[None, :]
    top = grid[y0[:, None], x0[None, :]] * (1.0 - wx) + grid[y0[:, None], x1[None, :]] * wx
    bot = grid[y1[:, None], x0[None, :]] * (1.0 - wx) + grid[y1[:, None], x1[None, :]] * wx
    return top * (1.0 - wy) + bot * wy


def _to_bpy_image(name, rgba_float, colorspace):
    h, w, _ = rgba_float.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=True, float_buffer=False)
    img.pixels.foreach_set(rgba_float.ravel())
    img.filepath_raw = os.path.join(TEX_TMP, f"{name}.png")
    img.file_format = "PNG"
    img.save()
    img.colorspace_settings.name = colorspace
    img.pack()
    return img


def make_pbr_maps(prefix, base_rgb, grime_rgb, rough_base=0.68, metal_wear=False, seed=42):
    """Generate 512x512 BaseColor, Normal, Roughness, and AO directly in Blender images (pure numpy)."""
    rng = np.random.default_rng(seed)
    S = 512
    n1 = rng.uniform(0.0, 1.0, (32, 32)).astype(np.float32)
    n2 = rng.uniform(0.0, 1.0, (128, 128)).astype(np.float32)
    img_n1 = _upsample_2d(n1, S)
    img_n2 = _upsample_2d(n2, S)

    yy, xx = np.mgrid[0:S, 0:S].astype(np.float32)
    weave = 0.5 + 0.5 * np.sin(xx * 0.45) * np.sin(yy * 0.45)
    folds = 0.5 + 0.5 * np.sin(yy * 0.055 + img_n1 * 3.2)
    height = 0.45 * img_n1 + 0.25 * img_n2 + 0.15 * weave + 0.15 * folds

    grime_mask = np.clip((1.0 - yy / S) * 0.52 + img_n1 * 0.42 - 0.22, 0.0, 1.0)
    br = np.array(base_rgb, dtype=np.float32) / 255.0
    gr = np.array(grime_rgb, dtype=np.float32) / 255.0

    ones = np.ones((S, S, 1), dtype=np.float32)
    albedo = np.zeros((S, S, 3), dtype=np.float32)
    for c in range(3):
        albedo[:, :, c] = br[c] * (0.86 + 0.24 * height) * (1.0 - grime_mask * 0.42) + gr[c] * (grime_mask * 0.42)
    albedo_rgba = np.concatenate([np.clip(albedo, 0.0, 1.0), ones], axis=-1)

    gx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    gy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    strength = 2.6 if metal_wear else 2.0
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(height)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    normal_rgba = np.stack([
        np.clip(nx * inv_len * 0.5 + 0.5, 0.0, 1.0),
        np.clip(ny * inv_len * 0.5 + 0.5, 0.0, 1.0),
        np.clip(nz * inv_len * 0.5 + 0.5, 0.0, 1.0),
        np.ones_like(height),
    ], axis=-1).astype(np.float32)

    rough = np.clip(rough_base + (img_n1 - 0.5) * 0.26 + grime_mask * 0.14 - (0.12 if metal_wear else 0.0) * weave, 0.15, 0.96)
    rough_rgba = np.stack([rough, rough, rough, np.ones_like(rough)], axis=-1).astype(np.float32)

    ao = np.clip(0.62 + 0.38 * height - grime_mask * 0.16, 0.28, 1.0)
    ao_rgba = np.stack([ao, ao, ao, np.ones_like(ao)], axis=-1).astype(np.float32)

    return {
        "base": _to_bpy_image(f"{prefix}_base", albedo_rgba, "sRGB"),
        "normal": _to_bpy_image(f"{prefix}_normal", normal_rgba, "Non-Color"),
        "rough": _to_bpy_image(f"{prefix}_rough", rough_rgba, "Non-Color"),
        "ao": _to_bpy_image(f"{prefix}_ao", ao_rgba, "Non-Color"),
    }


def ensure_gltf_ao_group():
    """Ensure the official glTF Material Output node group exists for wiring occlusionTexture."""
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    ng = bpy.data.node_groups.new(name, "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    return ng


def create_pbr_material(name, tex_paths, metallic=0.05, roughness_scale=1.0, emissive_rgb=None):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (500, 0)

    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (180, 0)
    bsdf.inputs["Metallic"].default_value = metallic
    if emissive_rgb is not None:
        bsdf.inputs["Emission Color"].default_value = (*emissive_rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = 1.4
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # BaseColor
    t_base = nt.nodes.new("ShaderNodeTexImage")
    t_base.image = tex_paths["base"]
    t_base.location = (-360, 240)
    nt.links.new(t_base.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness
    t_rough = nt.nodes.new("ShaderNodeTexImage")
    t_rough.image = tex_paths["rough"]
    t_rough.location = (-360, -20)
    nt.links.new(t_rough.outputs["Color"], bsdf.inputs["Roughness"])

    # Normal
    t_norm = nt.nodes.new("ShaderNodeTexImage")
    t_norm.image = tex_paths["normal"]
    t_norm.location = (-360, -300)
    n_map = nt.nodes.new("ShaderNodeNormalMap")
    n_map.inputs["Strength"].default_value = 0.85
    n_map.location = (-80, -300)
    nt.links.new(t_norm.outputs["Color"], n_map.inputs["Color"])
    nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

    # Wired glTF occlusionTexture AO map!
    t_ao = nt.nodes.new("ShaderNodeTexImage")
    t_ao.image = tex_paths["ao"]
    t_ao.location = (-360, 500)
    gltf_ao = nt.nodes.new("ShaderNodeGroup")
    gltf_ao.node_tree = ensure_gltf_ao_group()
    gltf_ao.location = (180, 320)
    nt.links.new(t_ao.outputs["Color"], gltf_ao.inputs["Occlusion"])

    return mat


def make_lathe_mesh(name, rings, segments=12, offset=(0, 0, 0), mat=None, subsurf=1, organic_seed=0, organic_amp=0.0):
    """
    Create a smooth sculpted organic mesh from cross-section rings:
    rings = [(z, rx, ry, y_shift), ...] in local coordinates (Blender Z-up).
    """
    bm = bmesh.new()
    ring_verts = []
    rng = random.Random(organic_seed)

    for r_idx, (z, rx, ry, y_shift) in enumerate(rings):
        verts = []
        for s in range(segments):
            ang = (s / segments) * math.pi * 2.0
            ca = math.cos(ang)
            sa = math.sin(ang)
            wobble = 1.0 + (rng.uniform(-organic_amp, organic_amp) if organic_amp > 0 else 0.0)
            x = ca * rx * wobble + offset[0]
            y = sa * ry * wobble + y_shift + offset[1]
            v = bm.verts.new((x, y, z + offset[2]))
            verts.append(v)
        ring_verts.append(verts)

    for r in range(len(ring_verts) - 1):
        a = ring_verts[r]
        b = ring_verts[r + 1]
        for s in range(segments):
            sn = (s + 1) % segments
            bm.faces.new((a[s], a[sn], b[sn], b[s]))

    # Cap bottom & top cleanly
    bm.faces.new(list(reversed(ring_verts[0])))
    bm.faces.new(ring_verts[-1])

    # UV unwrap cylindrical
    uv_layer = bm.loops.layers.uv.new("UVMap")
    z_min = min(r[0] for r in rings) + offset[2]
    z_max = max(r[0] for r in rings) + offset[2]
    z_span = max(0.01, z_max - z_min)
    for f in bm.faces:
        for loop in f.loops:
            co = loop.vert.co
            u = (math.atan2(co.y - offset[1], co.x - offset[0]) / (2.0 * math.pi)) + 0.5
            v = (co.z - z_min) / z_span
            loop[uv_layer].uv = (u, v)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)

    for p in obj.data.polygons:
        p.use_smooth = True

    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)

    return obj


def join_objects(objs, final_name, origin_world=(0, 0, 0)):
    """Join a list of mesh objects into one named mesh with origin at origin_world (keeps pivots clean for animation!)."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = final_name
    # Shift vertices so object origin sits at origin_world
    ox, oy, oz = origin_world
    for v in obj.data.vertices:
        v.co.x -= ox
        v.co.y -= oy
        v.co.z -= oz
    obj.location = (ox, oy, oz)
    obj.data.update()
    return obj


def build_sculpted_head(skin_mat, hair_mat, hat_mat=None, scale=1.0, hunch_y=0.0, is_boss=False, seed=10):
    """Build an anatomically sculpted human head with jaw, brow, nose bridge, neck, and hair/helm."""
    parts = []
    # Neck
    neck = make_lathe_mesh("Neck", [
        (0.0, 0.068*scale, 0.066*scale, 0),
        (0.06*scale, 0.058*scale, 0.056*scale, 0.005*scale),
        (0.11*scale, 0.062*scale, 0.062*scale, 0.008*scale),
    ], segments=10, mat=skin_mat, subsurf=1)
    parts.append(neck)

    # Sculpted cranium + jaw + cheekbones
    head = make_lathe_mesh("Cranium", [
        (0.09*scale, 0.045*scale, 0.058*scale, 0.025*scale),   # chin
        (0.13*scale, 0.078*scale, 0.092*scale, 0.018*scale),   # jaw
        (0.18*scale, 0.088*scale, 0.104*scale, 0.012*scale),   # cheekbones
        (0.23*scale, 0.090*scale, 0.108*scale, 0.006*scale),   # brow
        (0.28*scale, 0.082*scale, 0.098*scale, -0.004*scale),  # forehead
        (0.32*scale, 0.052*scale, 0.062*scale, -0.008*scale),  # crown
    ], segments=12, mat=skin_mat, subsurf=1, organic_seed=seed, organic_amp=0.025)
    parts.append(head)

    # Nose ridge (forward = +Y in Blender, exported as +Z/-Z properly)
    nose = make_lathe_mesh("Nose", [
        (0.165*scale, 0.015*scale, 0.018*scale, 0.102*scale),
        (0.195*scale, 0.014*scale, 0.022*scale, 0.112*scale),
        (0.222*scale, 0.010*scale, 0.012*scale, 0.102*scale),
    ], segments=6, mat=skin_mat, subsurf=1)
    parts.append(nose)

    # Hair cap or Armored Helm
    if is_boss and hat_mat is not None:
        helm = make_lathe_mesh("BossHelm", [
            (0.14*scale, 0.098*scale, 0.116*scale, 0.014*scale),
            (0.22*scale, 0.106*scale, 0.122*scale, 0.006*scale),
            (0.30*scale, 0.096*scale, 0.112*scale, -0.004*scale),
            (0.35*scale, 0.055*scale, 0.065*scale, -0.008*scale),
            (0.41*scale, 0.012*scale, 0.012*scale, -0.010*scale),
        ], segments=12, mat=hat_mat, subsurf=1)
        parts.append(helm)
    else:
        hair = make_lathe_mesh("Hair", [
            (0.21*scale, 0.094*scale, 0.106*scale, -0.012*scale),
            (0.26*scale, 0.096*scale, 0.110*scale, -0.010*scale),
            (0.31*scale, 0.084*scale, 0.096*scale, -0.008*scale),
            (0.34*scale, 0.045*scale, 0.052*scale, -0.008*scale),
        ], segments=12, mat=hair_mat, subsurf=1, organic_seed=seed+3, organic_amp=0.04)
        parts.append(hair)

        if hat_mat is not None:
            cap = make_lathe_mesh("StaffCap", [
                (0.26*scale, 0.098*scale, 0.118*scale, 0.014*scale),
                (0.31*scale, 0.094*scale, 0.108*scale, -0.004*scale),
                (0.355*scale, 0.062*scale, 0.072*scale, -0.006*scale),
            ], segments=12, mat=hat_mat, subsurf=1)
            parts.append(cap)

    for p in parts:
        p.location.y += hunch_y
        bpy.context.view_layer.objects.active = p
        bpy.ops.object.transform_apply(location=True)

    return parts


def build_character(cfg):
    """Build one complete sculpted character with separate animatable limb nodes and feet strictly at Z=0."""
    bpy.ops.wm.read_factory_settings(use_empty=True)

    H = cfg["height"]
    S = H / 1.82  # normalized human scale
    hunch = cfg.get("hunch", 0.0) * S
    is_boss = cfg.get("is_boss", False)
    seed = cfg["seed"]

    # Materials with 512px PBR + wired glTF occlusionTexture AO
    coat_mat = create_pbr_material(
        cfg.get("coat_mat_name", "CoatMat"),
        make_pbr_maps(f"{cfg['id']}_coat", cfg["coat_rgb"], (28, 22, 18), rough_base=cfg.get("coat_rough", 0.66), metal_wear=is_boss, seed=seed),
        metallic=0.35 if is_boss else 0.06,
    )
    pants_mat = create_pbr_material(
        "PantsMat",
        make_pbr_maps(f"{cfg['id']}_pants", cfg["pants_rgb"], (22, 20, 18), rough_base=0.82, seed=seed+1),
        metallic=0.04,
    )
    boot_mat = create_pbr_material(
        "BootMat",
        make_pbr_maps(f"{cfg['id']}_boot", (36, 28, 24), (16, 14, 12), rough_base=0.52, metal_wear=True, seed=seed+2),
        metallic=0.18,
    )
    skin_mat = create_pbr_material(
        "SkinMat",
        make_pbr_maps(f"{cfg['id']}_skin", cfg["skin_rgb"], (65, 52, 48), rough_base=0.62, seed=seed+3),
        metallic=0.02,
    )
    hair_mat = create_pbr_material(
        "HairMat",
        make_pbr_maps(f"{cfg['id']}_hair", cfg["hair_rgb"], (18, 15, 14), rough_base=0.82, seed=seed+4),
        metallic=0.02,
    )
    accent_mat = create_pbr_material(
        "AccentMat",
        make_pbr_maps(f"{cfg['id']}_accent", cfg["accent_rgb"], (30, 14, 14), rough_base=0.55 if is_boss else 0.78, metal_wear=is_boss, seed=seed+5),
        metallic=0.65 if is_boss else 0.05,
        emissive_rgb=(0.85, 0.16, 0.12) if is_boss else None,
    )

    root = bpy.data.objects.new(cfg["id"] + "_Root", None)
    bpy.context.collection.objects.link(root)

    # --- TORSO (hip z=0.88*S to shoulder z=1.48*S) ---
    torso_parts = []
    torso_rings = [
        (0.84*S, 0.175*S, 0.125*S, 0.0),              # coat hem / hips
        (0.96*S, 0.162*S, 0.118*S, 0.006*S),          # waist taper
        (1.12*S, 0.178*S, 0.126*S, 0.012*S + hunch*0.3),  # ribcage
        (1.30*S, 0.215*S, 0.140*S, 0.014*S + hunch*0.7),  # chest/pectorals
        (1.43*S, 0.205*S, 0.128*S, 0.010*S + hunch),      # upper shoulders
        (1.49*S, 0.115*S, 0.095*S, 0.006*S + hunch),      # collar base
    ]
    torso_parts.append(make_lathe_mesh("TorsoCore", torso_rings, segments=14, mat=coat_mat, subsurf=1, organic_seed=seed+10, organic_amp=0.03))

    # Belt / waist detail
    belt = make_lathe_mesh("Belt", [
        (0.93*S, 0.172*S, 0.126*S, 0.006*S),
        (0.985*S, 0.174*S, 0.128*S, 0.006*S),
    ], segments=14, mat=boot_mat, subsurf=0)
    torso_parts.append(belt)

    # Collar / Scarf / Fur trim
    collar = make_lathe_mesh("Collar", [
        (1.44*S, 0.145*S, 0.122*S, 0.012*S + hunch),
        (1.52*S, 0.132*S, 0.114*S, 0.012*S + hunch),
        (1.56*S, 0.105*S, 0.096*S, 0.010*S + hunch),
    ], segments=12, mat=accent_mat, subsurf=1, organic_seed=seed+12, organic_amp=0.04)
    torso_parts.append(collar)

    # Boss spiked shoulder pauldrons
    if is_boss:
        for side in (-1, 1):
            pauldron = make_lathe_mesh(f"Pauldron_{side}", [
                (1.36*S, 0.105*S, 0.115*S, hunch),
                (1.46*S, 0.122*S, 0.125*S, hunch),
                (1.54*S, 0.075*S, 0.078*S, hunch),
                (1.62*S, 0.015*S, 0.015*S, hunch),
            ], segments=10, offset=(side * 0.255 * S, 0, 0), mat=accent_mat, subsurf=1)
            torso_parts.append(pauldron)

    torso_obj = join_objects(torso_parts, "Torso", origin_world=(0, 0, 0.96*S))
    torso_obj.parent = root

    # --- HEAD (pivot at neck base z=1.48*S) ---
    hat_m = accent_mat if (is_boss or cfg.get("has_cap")) else None
    head_parts = build_sculpted_head(skin_mat, hair_mat, hat_mat=hat_m, scale=S, hunch_y=hunch, is_boss=is_boss, seed=seed+20)
    for hp in head_parts:
        hp.location.z += 1.48 * S
        bpy.context.view_layer.objects.active = hp
        bpy.ops.object.transform_apply(location=True)
    head_obj = join_objects(head_parts, "Head", origin_world=(0, hunch, 1.48*S))
    head_obj.parent = root

    # --- SEPARATE ARTICULATED ARMS (clean shoulder cap separation so arms swing without stretching coat!) ---
    shoulder_z = 1.40 * S
    shoulder_x = (0.255 if is_boss else 0.232) * S
    for side, name in [(-1, "ArmL"), (1, "ArmR")]:
        sx = side * shoulder_x
        sy = hunch * 0.85
        arm_parts = []
        # Sleeve + upper arm + elbow + forearm
        sleeve = make_lathe_mesh(f"{name}_Sleeve", [
            (shoulder_z - 0.50*S, 0.044*S, 0.044*S, sy + 0.02*S),   # wrist cuff
            (shoulder_z - 0.30*S, 0.056*S, 0.056*S, sy + 0.01*S),   # elbow
            (shoulder_z - 0.12*S, 0.068*S, 0.068*S, sy),            # bicep
            (shoulder_z + 0.02*S, 0.072*S, 0.072*S, sy),            # shoulder cap
        ], segments=10, offset=(sx, 0, 0), mat=coat_mat, subsurf=1, organic_seed=seed+30+side, organic_amp=0.025)
        arm_parts.append(sleeve)

        # Gloved / zombie hand
        hand_mat = boot_mat if cfg.get("gloved") else skin_mat
        hand = make_lathe_mesh(f"{name}_Hand", [
            (shoulder_z - 0.62*S, 0.028*S, 0.042*S, sy + 0.03*S),   # fingertips
            (shoulder_z - 0.56*S, 0.036*S, 0.048*S, sy + 0.026*S),  # palm
            (shoulder_z - 0.50*S, 0.038*S, 0.040*S, sy + 0.02*S),   # wrist
        ], segments=8, offset=(sx, 0, 0), mat=hand_mat, subsurf=1)
        arm_parts.append(hand)

        arm_obj = join_objects(arm_parts, name, origin_world=(sx, sy, shoulder_z))
        arm_obj.parent = root

        # WeaponMount empty on right hand
        if name == "ArmR" and cfg.get("weapon_mount"):
            wm = bpy.data.objects.new("WeaponMount", None)
            bpy.context.collection.objects.link(wm)
            wm.parent = arm_obj
            wm.location = (0.0, 0.04*S, -0.57*S)

    # --- SEPARATE ARTICULATED LEGS + COMBAT BOOTS (feet strictly at Z = 0.0!) ---
    hip_z = 0.88 * S
    hip_x = 0.105 * S
    for side, name in [(-1, "LegL"), (1, "LegR")]:
        lx = side * hip_x
        leg_parts = []
        # Thigh + knee + shin (cargo pants)
        pants = make_lathe_mesh(f"{name}_Pants", [
            (0.22*S, 0.060*S, 0.062*S, 0.0),          # ankle/boot top
            (0.46*S, 0.068*S, 0.072*S, 0.010*S),      # knee
            (0.68*S, 0.084*S, 0.086*S, 0.005*S),      # mid thigh
            (hip_z + 0.02*S, 0.092*S, 0.092*S, 0.0),  # hip joint
        ], segments=10, offset=(lx, 0, 0), mat=pants_mat, subsurf=1, organic_seed=seed+40+side, organic_amp=0.025)
        leg_parts.append(pants)

        # Lace-up Combat Boot (sole starts at EXACTLY Z=0.0)
        boot = make_lathe_mesh(f"{name}_Boot", [
            (0.0, 0.056*S, 0.115*S, 0.040*S),         # sole flat at Z=0.0
            (0.045*S, 0.058*S, 0.118*S, 0.042*S),     # toebox/welt
            (0.11*S, 0.058*S, 0.076*S, 0.010*S),      # ankle
            (0.24*S, 0.065*S, 0.068*S, 0.0),          # boot cuff
        ], segments=10, offset=(lx, 0, 0), mat=boot_mat, subsurf=1)
        leg_parts.append(boot)

        leg_obj = join_objects(leg_parts, name, origin_world=(lx, 0, hip_z))
        leg_obj.parent = root

    # Enforce strict grounding: shift root Z so global min Z of all mesh vertices == 0.0000
    bpy.context.view_layer.update()
    min_z = 999.0
    total_tris = 0
    for o in bpy.data.objects:
        if o.type == "MESH":
            mw = o.matrix_world
            for v in o.data.vertices:
                wz = (mw @ v.co).z
                if wz < min_z:
                    min_z = wz
            o.data.calc_loop_triangles()
            total_tris += len(o.data.loop_triangles)

    if abs(min_z) > 1e-5:
        root.location.z -= min_z
        bpy.context.view_layer.update()

    # Export GLB
    out_path = os.path.join(OUT_DIR, cfg["file"])
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=82,
    )
    size_kb = os.path.getsize(out_path) / 1024.0

    # Inspect exported GLB JSON chunk for occlusionTexture verification
    with open(out_path, "rb") as f:
        header = f.read(12)
        chunk_len, chunk_type = struct.unpack("<II", f.read(8))
        gltf_json = json.loads(f.read(chunk_len).decode("utf-8"))
    mat_count = len(gltf_json.get("materials", []))
    ao_count = sum(1 for m in gltf_json.get("materials", []) if "occlusionTexture" in m)
    node_names = [n.get("name") for n in gltf_json.get("nodes", [])]

    print(f"EXPORTED {cfg['file']}: {size_kb:.1f} KB | {total_tris} tris | minZ_corr={min_z:.4f} | mats={mat_count} (AO={ao_count}) | nodes={node_names}")


CHARACTERS = [
    {
        "id": "hank_hero",
        "file": "hank_hero.glb",
        "height": 1.82,
        "coat_rgb": (122, 90, 66),       # weathered rugged winter parka
        "pants_rgb": (78, 92, 114),      # dark tactical cargo pants
        "skin_rgb": (218, 172, 142),
        "hair_rgb": (42, 32, 26),
        "accent_rgb": (218, 46, 60),    # festive crimson scarf + fur collar
        "gloved": True,
        "weapon_mount": True,
        "seed": 101,
    },
    {
        "id": "zombie_shopper",
        "file": "zombie_shopper.glb",
        "height": 1.74,
        "hunch": 0.055,
        "coat_rgb": (168, 62, 68),      # torn holiday winter jacket
        "pants_rgb": (46, 48, 54),
        "skin_rgb": (152, 174, 138),    # undead pale olive-grey
        "hair_rgb": (38, 34, 30),
        "accent_rgb": (165, 148, 118),  # tattered scarf
        "gloved": False,
        "weapon_mount": False,
        "seed": 202,
    },
    {
        "id": "zombie_staff",
        "file": "zombie_staff.glb",
        "height": 1.76,
        "hunch": 0.04,
        "coat_mat_name": "UniformMat",  # tinted dynamically per shop in zombieSystem.ts!
        "coat_rgb": (205, 205, 208),    # neutral bright base for clean shop tinting
        "pants_rgb": (38, 42, 48),
        "skin_rgb": (122, 138, 110),
        "hair_rgb": (34, 30, 28),
        "accent_rgb": (190, 190, 195),  # cap / apron trim
        "has_cap": True,
        "gloved": False,
        "weapon_mount": False,
        "seed": 303,
    },
    {
        "id": "boss_maniac",
        "file": "boss_maniac.glb",
        "height": 2.15,
        "hunch": 0.02,
        "coat_rgb": (152, 36, 44),       # heavy armored winter greatcoat
        "pants_rgb": (30, 28, 34),
        "skin_rgb": (132, 126, 118),
        "hair_rgb": (26, 24, 24),
        "accent_rgb": (64, 68, 76),     # dark steel spiked pauldrons & helm
        "coat_rough": 0.45,
        "is_boss": True,
        "gloved": True,
        "weapon_mount": True,
        "seed": 404,
    },
]

for c in CHARACTERS:
    build_character(c)
print("ALL_4_GLBS_DONE")
