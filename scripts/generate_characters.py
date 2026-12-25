"""
Wintermall: Blackest Friday — Wave 2 AAA Sculpted Character & Hero Weapon Generator (Blender 5.3.1)
Generates 4 articulated PBR GLB characters + 1 sculpted Hero Flammenschwert GLB:
  - public/models/hank_hero.glb
  - public/models/zombie_shopper.glb
  - public/models/zombie_staff.glb (with tintable UniformMat)
  - public/models/boss_maniac.glb
  - public/models/flammenschwert.glb

Every material uses >=512px PBR textures (BaseColor, Normal, Roughness, AO) with
wired glTF occlusionTexture via the standard glTF Material Output node group.
Every character has feet planted strictly at Z = 0.0 (Y = 0.0 in glTF Y-up).
"""

import bpy
import bmesh
import math
import os
import random
import struct
import json
import numpy as np
from mathutils import Vector, Euler

OUT_DIR = "/workspace/wintermall-dr4/public/models"
TEX_DIR = "/tmp/wintermall_char_tex_w2"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)


def _upsample_2d(grid, target_size):
    src_n = grid.shape[0]
    coords = np.linspace(0, src_n - 1, target_size, dtype=np.float32)
    i0 = np.floor(coords).astype(np.int32)
    i1 = np.minimum(i0 + 1, src_n - 1)
    f = (coords - i0).astype(np.float32)
    a = grid[i0][:, i0]
    b = grid[i0][:, i1]
    c = grid[i1][:, i0]
    d = grid[i1][:, i1]
    top = a * (1.0 - f[None, :]) + b * f[None, :]
    bot = c * (1.0 - f[None, :]) + d * f[None, :]
    return top * (1.0 - f[:, None]) + bot * f[:, None]



import zlib

def _write_png_rgb(path, rgb_u8):
    h, w, _ = rgb_u8.shape
    raw = b"".join(b"\x00" + rgb_u8[y].tobytes() for y in range(h))
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)

def _to_bpy_image(name, rgba_float, colorspace):
    rgb_u8 = np.clip(rgba_float[:, :, :3] * 255.0, 0, 255).astype(np.uint8)
    out_path = os.path.join(TEX_DIR, f"{name}.png")
    _write_png_rgb(out_path, rgb_u8)
    return out_path



def make_pbr_maps(prefix, base_rgb, grime_rgb, rough_base=0.68, metal_wear=False, blood_splatter=False, seed=42):
    """Generate 512x512 realistic weathered PBR maps: albedo, roughness, AO, normal."""
    size = 512
    rng = np.random.default_rng(seed)

    # Multi-octave fBm noise + fabric/leather micro-grain
    n = np.zeros((size, size), dtype=np.float32)
    for res, weight in [(8, 0.42), (16, 0.28), (32, 0.18), (64, 0.08), (128, 0.04)]:
        n += _upsample_2d(rng.random((res, res), dtype=np.float32), size) * weight

    y_idx, x_idx = np.mgrid[0:size, 0:size].astype(np.float32)
    weave = (np.sin(x_idx * 0.65) * 0.5 + 0.5) * 0.05 + (np.sin(y_idx * 0.65) * 0.5 + 0.5) * 0.05
    # Subtle vertical folds / crease shading
    folds = (np.sin(x_idx * 0.08 + n * 4.2) * 0.5 + 0.5) * 0.09
    height = np.clip(n * 0.80 + weave + folds, 0.0, 1.0)

    grime_mask = np.clip((height - 0.50) * 2.2, 0.0, 1.0)
    b = np.array(base_rgb, dtype=np.float32) / 255.0
    g = np.array(grime_rgb, dtype=np.float32) / 255.0
    albedo_rgb = b[None, None, :] * (1.0 - grime_mask[:, :, None] * 0.45) + g[None, None, :] * (grime_mask[:, :, None] * 0.45)
    # Darken crevices slightly for rich micro-contrast
    albedo_rgb *= (0.86 + 0.22 * height[:, :, None])

    if blood_splatter:
        b_noise = _upsample_2d(rng.random((12, 12), dtype=np.float32), size)
        b_detail = _upsample_2d(rng.random((48, 48), dtype=np.float32), size)
        blood_mask = np.clip(((b_noise * 0.65 + b_detail * 0.35) - 0.64) * 5.2, 0.0, 0.85)
        blood_col = np.array([0.28, 0.025, 0.03], dtype=np.float32)
        albedo_rgb = albedo_rgb * (1.0 - blood_mask[:, :, None]) + blood_col[None, None, :] * blood_mask[:, :, None]

    albedo_rgb = np.clip(albedo_rgb, 0.0, 1.0)

    rough = np.clip(rough_base + (height - 0.5) * 0.26 - (0.18 if metal_wear else 0.0) * grime_mask, 0.16, 0.96)
    if blood_splatter:
        rough = np.clip(rough * (1.0 - blood_mask * 0.65) + 0.18 * blood_mask, 0.14, 0.96)

    ao = np.clip(0.58 + height * 0.42, 0.42, 1.0)

    gx = np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)
    gy = np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)
    strength = 4.2 if metal_wear else 3.0
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(height)
    norm_len = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    normal_rgb = np.stack([(nx / norm_len) * 0.5 + 0.5, (ny / norm_len) * 0.5 + 0.5, (nz / norm_len) * 0.5 + 0.5], axis=-1)

    ones = np.ones((size, size, 1), dtype=np.float32)
    alb_rgba = np.concatenate([albedo_rgb, ones], axis=-1)
    rgh_rgba = np.concatenate([rough[:, :, None], rough[:, :, None], rough[:, :, None], ones], axis=-1)
    ao_rgba = np.concatenate([ao[:, :, None], ao[:, :, None], ao[:, :, None], ones], axis=-1)
    nor_rgba = np.concatenate([normal_rgb, ones], axis=-1)

    return {
        "albedo": _to_bpy_image(f"{prefix}_alb", alb_rgba, "sRGB"),
        "rough": _to_bpy_image(f"{prefix}_rgh", rgh_rgba, "Non-Color"),
        "ao": _to_bpy_image(f"{prefix}_ao", ao_rgba, "Non-Color"),
        "normal": _to_bpy_image(f"{prefix}_nor", nor_rgba, "Non-Color"),
    }


def ensure_gltf_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    ng = bpy.data.node_groups.new(name, "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ng.nodes.new("NodeGroupInput")
    return ng


def create_pbr_material(name, tex_paths, metallic=0.05, roughness_scale=1.0, emissive_rgb=None, emissive_strength=1.4):
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    # Albedo
    alb_node = nt.nodes.new("ShaderNodeTexImage")
    alb_node.image = bpy.data.images.load(tex_paths["albedo"], check_existing=True)
    alb_node.image.colorspace_settings.name = "sRGB"
    nt.links.new(alb_node.outputs["Color"], bsdf.inputs["Base Color"])

    # Roughness
    rgh_node = nt.nodes.new("ShaderNodeTexImage")
    rgh_node.image = bpy.data.images.load(tex_paths["rough"], check_existing=True)
    rgh_node.image.colorspace_settings.name = "Non-Color"
    if abs(roughness_scale - 1.0) > 0.01:
        mult = nt.nodes.new("ShaderNodeMath")
        mult.operation = "MULTIPLY"
        mult.inputs[1].default_value = roughness_scale
        nt.links.new(rgh_node.outputs["Color"], mult.inputs[0])
        nt.links.new(mult.outputs["Value"], bsdf.inputs["Roughness"])
    else:
        nt.links.new(rgh_node.outputs["Color"], bsdf.inputs["Roughness"])

    # Normal
    nor_node = nt.nodes.new("ShaderNodeTexImage")
    nor_node.image = bpy.data.images.load(tex_paths["normal"], check_existing=True)
    nor_node.image.colorspace_settings.name = "Non-Color"
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.85
    nt.links.new(nor_node.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    # Wired glTF Occlusion (exports occlusionTexture into GLB!)
    ao_node = nt.nodes.new("ShaderNodeTexImage")
    ao_node.image = bpy.data.images.load(tex_paths["ao"], check_existing=True)
    ao_node.image.colorspace_settings.name = "Non-Color"
    gltf_ao = nt.nodes.new("ShaderNodeGroup")
    gltf_ao.node_tree = ensure_gltf_ao_group()
    nt.links.new(ao_node.outputs["Color"], gltf_ao.inputs["Occlusion"])

    if emissive_rgb is not None:
        bsdf.inputs["Emission Color"].default_value = (*emissive_rgb, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_strength

    return mat


def make_lathe_mesh(name, rings, segments=14, offset=(0, 0, 0), mat=None, subsurf=1, organic_seed=0, organic_amp=0.0):
    """Build an organic sculpted mesh from (z, rx, ry, y_shift) rings with clean cylindrical UVs."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    rng = random.Random(organic_seed)

    ring_verts = []
    ox, oy, oz = offset
    for ri, (z, rx, ry, y_shift) in enumerate(rings):
        row = []
        for si in range(segments):
            ang = (si / segments) * math.tau
            jitter = 1.0 + (rng.uniform(-organic_amp, organic_amp) if organic_amp > 0 else 0.0)
            x = ox + math.cos(ang) * rx * jitter
            y = oy + math.sin(ang) * ry * jitter + y_shift
            v = bm.verts.new((x, y, oz + z))
            row.append(v)
        ring_verts.append(row)

    n_rings = len(ring_verts)
    for ri in range(n_rings - 1):
        r0 = ring_verts[ri]
        r1 = ring_verts[ri + 1]
        v0_uv = ri / max(1, n_rings - 1)
        v1_uv = (ri + 1) / max(1, n_rings - 1)
        for si in range(segments):
            s_next = (si + 1) % segments
            u0 = si / segments
            u1 = (si + 1) / segments
            f = bm.faces.new((r0[si], r0[s_next], r1[s_next], r1[si]))
            f.smooth = True
            f.loops[0][uv_layer].uv = (u0, v0_uv)
            f.loops[1][uv_layer].uv = (u1, v0_uv)
            f.loops[2][uv_layer].uv = (u1, v1_uv)
            f.loops[3][uv_layer].uv = (u0, v1_uv)

    # Cap bottom & top
    fb = bm.faces.new(list(reversed(ring_verts[0])))
    fb.smooth = True
    for l in fb.loops:
        l[uv_layer].uv = (0.5, 0.0)
    ft = bm.faces.new(ring_verts[-1])
    ft.smooth = True
    for l in ft.loops:
        l[uv_layer].uv = (0.5, 1.0)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    if subsurf > 0:
        mod = obj.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier="Subsurf")
    return obj


def make_beveled_box(name, size, location, rotation=(0, 0, 0), mat=None, bevel_width=0.008, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    rot_m = Euler(rotation, "XYZ").to_matrix()
    loc_v = Vector(location)
    for v in bm.verts:
        v.co.x *= size[0]
        v.co.y *= size[1]
        v.co.z *= size[2]
    if bevel_width > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel_width, segments=segments, affect="EDGES")
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        f.smooth = True
        n = f.normal
        for l in f.loops:
            co = l.vert.co
            if abs(n.z) > 0.7:
                l[uv_layer].uv = (co.x * 2.5 + 0.5, co.y * 2.5 + 0.5)
            elif abs(n.x) > 0.7:
                l[uv_layer].uv = (co.y * 2.5 + 0.5, co.z * 2.5 + 0.5)
            else:
                l[uv_layer].uv = (co.x * 2.5 + 0.5, co.z * 2.5 + 0.5)
    for v in bm.verts:
        v.co = (rot_m @ v.co) + loc_v

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    return obj


def join_objects(objs, final_name, origin_world=(0, 0, 0)):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = final_name

    ox, oy, oz = origin_world
    for v in joined.data.vertices:
        v.co.x -= ox
        v.co.y -= oy
        v.co.z -= oz
    joined.location = (ox, oy, oz)
    joined.data.update()
    return joined


def build_sculpted_head(skin_mat, hair_mat, accent_mat, trim_mat=None, scale=1.0, hunch_y=0.0, role="hero", seed=10):
    """Build an unmistakable human/zombie/Santa-Maniac head with jaw, brow, nose, ears, hair/hat/beard."""
    parts = []
    S = scale

    # Anatomically sculpted cranium + cheekbones + jawline
    head_rings = [
        (0.00*S, 0.056*S, 0.058*S, 0.000*S),   # neck base
        (0.05*S, 0.058*S, 0.062*S, 0.004*S),   # upper neck
        (0.09*S, 0.062*S, 0.078*S, 0.022*S),   # chin / lower jaw
        (0.13*S, 0.080*S, 0.096*S, 0.018*S),   # jaw angle / mouth
        (0.18*S, 0.090*S, 0.104*S, 0.012*S),   # cheekbones
        (0.22*S, 0.092*S, 0.108*S, 0.010*S),   # brow ridge
        (0.27*S, 0.094*S, 0.110*S, 0.002*S),   # forehead / temples
        (0.32*S, 0.074*S, 0.088*S, -0.004*S),  # upper skull
        (0.35*S, 0.026*S, 0.032*S, -0.004*S),  # crown
    ]
    parts.append(make_lathe_mesh("Skull", head_rings, segments=14, offset=(0, hunch_y, 0), mat=skin_mat, subsurf=1, organic_seed=seed, organic_amp=0.025))

    # Prominent Nose bridge + tip
    parts.append(make_beveled_box(
        "Nose", (0.028*S, 0.038*S, 0.056*S),
        (0, hunch_y + 0.105*S, 0.182*S),
        rotation=(0.22, 0, 0), mat=skin_mat, bevel_width=0.009*S, segments=2
    ))

    # Brow ridge for strong facial silhouette
    parts.append(make_beveled_box(
        "Brow", (0.128*S, 0.034*S, 0.026*S),
        (0, hunch_y + 0.095*S, 0.222*S),
        mat=skin_mat, bevel_width=0.007*S, segments=2
    ))

    # Ears
    for side in (-1, 1):
        parts.append(make_beveled_box(
            f"Ear_{side}", (0.022*S, 0.034*S, 0.054*S),
            (side * 0.092*S, hunch_y - 0.005*S, 0.185*S),
            rotation=(0, side * 0.15, 0), mat=skin_mat, bevel_width=0.007*S, segments=1
        ))

    if role == "boss":
        # Full wild sculpted Santa-Maniac beard + mustache!
        beard_rings = [
            (-0.04*S, 0.025*S, 0.028*S, 0.075*S),
            (0.02*S, 0.068*S, 0.058*S, 0.078*S),
            (0.08*S, 0.094*S, 0.070*S, 0.068*S),
            (0.14*S, 0.098*S, 0.062*S, 0.054*S),
            (0.17*S, 0.072*S, 0.036*S, 0.052*S),
        ]
        parts.append(make_lathe_mesh("SantaBeard", beard_rings, segments=12, offset=(0, hunch_y, 0), mat=trim_mat or hair_mat, subsurf=1, organic_seed=seed+3, organic_amp=0.07))

        # Fur-trimmed crimson Santa-Maniac hat with drooping tail & pom-pom!
        brim = make_lathe_mesh("SantaHatBrim", [
            (0.24*S, 0.116*S, 0.126*S, 0.0),
            (0.285*S, 0.122*S, 0.132*S, 0.0),
            (0.315*S, 0.106*S, 0.116*S, 0.0),
        ], segments=14, offset=(0, hunch_y, 0), mat=trim_mat or hair_mat, subsurf=1)
        parts.append(brim)

        hat_cone = make_lathe_mesh("SantaHatCone", [
            (0.30*S, 0.102*S, 0.110*S, 0.0),
            (0.39*S, 0.082*S, 0.088*S, -0.028*S),
            (0.47*S, 0.048*S, 0.052*S, -0.078*S),
            (0.51*S, 0.018*S, 0.020*S, -0.135*S),
        ], segments=12, offset=(0, hunch_y, 0), mat=accent_mat, subsurf=1)
        parts.append(hat_cone)

        pom = make_lathe_mesh("SantaPom", [
            (0.465*S, 0.015*S, 0.015*S, -0.145*S),
            (0.500*S, 0.044*S, 0.044*S, -0.145*S),
            (0.535*S, 0.015*S, 0.015*S, -0.145*S),
        ], segments=10, offset=(0, hunch_y, 0), mat=trim_mat or hair_mat, subsurf=1)
        parts.append(pom)
    elif role == "staff":
        # Structured Mall Staff Cap + Visor
        cap_rings = [
            (0.24*S, 0.098*S, 0.114*S, 0.0),
            (0.30*S, 0.102*S, 0.116*S, -0.004*S),
            (0.36*S, 0.080*S, 0.092*S, -0.006*S),
            (0.38*S, 0.032*S, 0.036*S, -0.006*S),
        ]
        parts.append(make_lathe_mesh("StaffCap", cap_rings, segments=14, offset=(0, hunch_y, 0), mat=accent_mat, subsurf=1))
        parts.append(make_beveled_box(
            "StaffVisor", (0.155*S, 0.105*S, 0.018*S),
            (0, hunch_y + 0.125*S, 0.252*S),
            rotation=(0.14, 0, 0), mat=accent_mat, bevel_width=0.005*S, segments=1
        ))
    else:
        # Swept Hair Volume (rugged action hero cut for Hank, disheveled for Shopper)
        hair_rings = [
            (0.21*S, 0.096*S, 0.112*S, -0.014*S),
            (0.27*S, 0.104*S, 0.118*S, -0.008*S),
            (0.33*S, 0.096*S, 0.110*S, 0.004*S),
            (0.375*S, 0.056*S, 0.068*S, 0.010*S),
        ]
        parts.append(make_lathe_mesh("HairCap", hair_rings, segments=14, offset=(0, hunch_y, 0), mat=hair_mat, subsurf=1, organic_seed=seed+5, organic_amp=0.06))
        if role == "hero":
            # Swept front hair tuft + masculine jawline stubble accent
            parts.append(make_beveled_box(
                "HairFront", (0.135*S, 0.075*S, 0.042*S),
                (0, hunch_y + 0.068*S, 0.312*S),
                rotation=(-0.18, 0, 0), mat=hair_mat, bevel_width=0.014*S, segments=2
            ))
    return parts


def build_character(cfg):
    bpy.ops.wm.read_factory_settings(use_empty=True)

    H = cfg["height"]
    S = H / 1.82
    hunch = cfg.get("hunch", 0.0) * S
    role = cfg["role"]
    is_boss = (role == "boss")
    is_zombie = (role in ("shopper", "staff"))
    seed = cfg["seed"]

    # 512px PBR Materials with wired glTF occlusionTexture AO
    coat_mat = create_pbr_material(
        cfg.get("coat_mat_name", "CoatMat"),
        make_pbr_maps(f"{cfg['id']}_coat", cfg["coat_rgb"], (24, 18, 16), rough_base=cfg.get("coat_rough", 0.62), metal_wear=is_boss, blood_splatter=is_zombie, seed=seed),
        metallic=0.14 if is_boss else 0.08,
    )
    shirt_mat = create_pbr_material(
        "ShirtMat",
        make_pbr_maps(f"{cfg['id']}_shirt", cfg.get("shirt_rgb", (42, 44, 50)), (20, 18, 18), rough_base=0.84, blood_splatter=is_zombie, seed=seed+7),
        metallic=0.02,
    )
    pants_mat = create_pbr_material(
        "PantsMat",
        make_pbr_maps(f"{cfg['id']}_pants", cfg["pants_rgb"], (20, 18, 16), rough_base=0.80, blood_splatter=is_zombie, seed=seed+1),
        metallic=0.04,
    )
    boot_mat = create_pbr_material(
        "BootMat",
        make_pbr_maps(f"{cfg['id']}_boot", (32, 24, 20), (14, 12, 10), rough_base=0.46, metal_wear=True, seed=seed+2),
        metallic=0.22,
    )
    skin_mat = create_pbr_material(
        "SkinMat",
        make_pbr_maps(f"{cfg['id']}_skin", cfg["skin_rgb"], (62, 48, 44), rough_base=0.58, blood_splatter=is_zombie, seed=seed+3),
        metallic=0.02,
    )
    hair_mat = create_pbr_material(
        "HairMat",
        make_pbr_maps(f"{cfg['id']}_hair", cfg["hair_rgb"], (16, 14, 12), rough_base=0.82, seed=seed+4),
        metallic=0.02,
    )
    accent_mat = create_pbr_material(
        "AccentMat",
        make_pbr_maps(f"{cfg['id']}_accent", cfg["accent_rgb"], (28, 12, 12), rough_base=0.56 if is_boss else 0.76, metal_wear=False, seed=seed+5),
        metallic=0.08,
    )
    trim_mat = create_pbr_material(
        "TrimMat",
        make_pbr_maps(f"{cfg['id']}_trim", cfg.get("trim_rgb", (222, 214, 202)), (110, 102, 94), rough_base=0.88, seed=seed+6),
        metallic=0.04,
    )
    metal_mat = create_pbr_material(
        "MetalMat",
        make_pbr_maps(f"{cfg['id']}_metal", (175, 142, 72) if role == "hero" else (72, 76, 84), (32, 28, 26), rough_base=0.34, metal_wear=True, seed=seed+8),
        metallic=0.82,
    )

    root = bpy.data.objects.new(cfg["id"] + "_Root", None)
    bpy.context.collection.objects.link(root)

    # --- TORSO: Broad athletic V-taper for Hero/Boss, gaunt hunched for Zombies ---
    torso_parts = []
    w_mult = 1.24 if is_boss else (1.10 if role == "hero" else 0.94)
    torso_rings = [
        (0.82*S, 0.178*S*w_mult, 0.125*S*w_mult, 0.0),               # jacket hem
        (0.95*S, 0.158*S*w_mult, 0.114*S*w_mult, 0.006*S),           # athletic waist taper
        (1.12*S, 0.184*S*w_mult, 0.130*S*w_mult, 0.014*S + hunch*0.3),
        (1.30*S, 0.228*S*w_mult, 0.146*S*w_mult, 0.018*S + hunch*0.7), # broad chest / lats
        (1.44*S, 0.218*S*w_mult, 0.130*S*w_mult, 0.012*S + hunch),     # shoulder yoke
        (1.50*S, 0.112*S,        0.096*S,        0.006*S + hunch),     # neck collar
    ]
    torso_parts.append(make_lathe_mesh("TorsoCore", torso_rings, segments=16, mat=coat_mat, subsurf=1, organic_seed=seed+10, organic_amp=0.025))

    # Open jacket front shirt inset + leather lapels (instant human readability!)
    if role in ("hero", "shopper"):
        torso_parts.append(make_beveled_box(
            "ShirtInset", (0.11*S*w_mult, 0.045*S, 0.48*S),
            (0, 0.126*S*w_mult + hunch*0.5, 1.18*S),
            mat=shirt_mat, bevel_width=0.008*S, segments=1
        ))
        for side in (-1, 1):
            torso_parts.append(make_beveled_box(
                f"Lapel_{side}", (0.068*S, 0.044*S, 0.34*S),
                (side * 0.088*S*w_mult, 0.132*S*w_mult + hunch*0.55, 1.24*S),
                rotation=(0.06, 0, side * -0.18), mat=coat_mat, bevel_width=0.008*S, segments=1
            ))
            # Chest jacket pockets
            torso_parts.append(make_beveled_box(
                f"ChestPocket_{side}", (0.085*S, 0.032*S, 0.095*S),
                (side * 0.115*S*w_mult, 0.128*S*w_mult + hunch*0.55, 1.24*S),
                mat=coat_mat, bevel_width=0.006*S, segments=1
            ))

    if role == "hero":
        # Shearling fur bomber collar + hanging crimson holiday scarf!
        collar = make_lathe_mesh("FurCollar", [
            (1.42*S, 0.175*S, 0.145*S, 0.008*S),
            (1.49*S, 0.168*S, 0.138*S, 0.006*S),
            (1.54*S, 0.130*S, 0.112*S, 0.004*S),
        ], segments=14, mat=trim_mat, subsurf=1, organic_seed=seed+12, organic_amp=0.05)
        torso_parts.append(collar)
        # Hanging crimson scarf tail
        torso_parts.append(make_beveled_box(
            "ScarfTail", (0.072*S, 0.032*S, 0.30*S),
            (0.052*S, 0.146*S, 1.26*S),
            rotation=(-0.08, 0.08, 0.06), mat=accent_mat, bevel_width=0.009*S, segments=2
        ))
        # Tactical shoulder strap + side belt pouches
        torso_parts.append(make_beveled_box(
            "BeltHolster", (0.068*S, 0.105*S, 0.125*S),
            (-0.195*S, 0.025*S, 0.90*S),
            mat=boot_mat, bevel_width=0.008*S, segments=1
        ))
        torso_parts.append(make_beveled_box(
            "AmmoPouch", (0.055*S, 0.088*S, 0.095*S),
            (0.192*S, 0.040*S, 0.92*S),
            mat=boot_mat, bevel_width=0.008*S, segments=1
        ))

    if role == "staff":
        # Distinct Mall-Staff utility apron + name badge + walkie-talkie!
        torso_parts.append(make_beveled_box(
            "StaffApron", (0.28*S, 0.032*S, 0.44*S),
            (0, 0.134*S + hunch*0.3, 1.00*S),
            mat=accent_mat, bevel_width=0.006*S, segments=1
        ))
        torso_parts.append(make_beveled_box(
            "NameBadge", (0.075*S, 0.018*S, 0.042*S),
            (-0.088*S, 0.148*S + hunch*0.6, 1.28*S),
            mat=trim_mat, bevel_width=0.004*S, segments=1
        ))
        torso_parts.append(make_beveled_box(
            "WalkieTalkie", (0.048*S, 0.058*S, 0.115*S),
            (0.175*S, 0.02*S, 0.96*S),
            mat=boot_mat, bevel_width=0.006*S, segments=1
        ))

    if is_boss:
        # White Santa fur coat trim (hem, front placket, collar) + spiked steel pauldrons!
        fur_hem = make_lathe_mesh("SantaFurHem", [
            (0.79*S, 0.232*S, 0.168*S, 0.0),
            (0.87*S, 0.228*S, 0.164*S, 0.0),
        ], segments=16, mat=trim_mat, subsurf=1, organic_seed=seed+15, organic_amp=0.04)
        torso_parts.append(fur_hem)
        torso_parts.append(make_beveled_box(
            "SantaPlacket", (0.092*S, 0.048*S, 0.62*S),
            (0, 0.176*S, 1.14*S),
            mat=trim_mat, bevel_width=0.012*S, segments=2
        ))
        for side in (-1, 1):
            pauldron = make_lathe_mesh(f"Pauldron_{side}", [
                (1.34*S, 0.125*S, 0.135*S, hunch),
                (1.46*S, 0.145*S, 0.148*S, hunch),
                (1.56*S, 0.088*S, 0.092*S, hunch),
                (1.66*S, 0.016*S, 0.016*S, hunch),
            ], segments=12, offset=(side * 0.295 * S, 0, 0), mat=metal_mat, subsurf=1)
            torso_parts.append(pauldron)

    # Heavy Leather Belt + Brass/Steel Buckle
    belt = make_lathe_mesh("Belt", [
        (0.92*S, 0.175*S*w_mult, 0.128*S*w_mult, 0.006*S),
        (0.99*S, 0.178*S*w_mult, 0.130*S*w_mult, 0.006*S),
    ], segments=16, mat=boot_mat, subsurf=0)
    torso_parts.append(belt)
    torso_parts.append(make_beveled_box(
        "BeltBuckle", (0.082*S*(1.25 if is_boss else 1.0), 0.036*S, 0.072*S*(1.25 if is_boss else 1.0)),
        (0, 0.134*S*w_mult + 0.008*S, 0.955*S),
        mat=metal_mat, bevel_width=0.006*S, segments=1
    ))

    torso_obj = join_objects(torso_parts, "Torso", origin_world=(0, 0, 0.96*S))
    torso_obj.parent = root

    # --- HEAD ---
    head_parts = build_sculpted_head(skin_mat, hair_mat, accent_mat, trim_mat=trim_mat, scale=S, hunch_y=hunch, role=role, seed=seed+20)
    for hp in head_parts:
        for v in hp.data.vertices:
            v.co.z += 1.48 * S
        hp.data.update()
    head_obj = join_objects(head_parts, "Head", origin_world=(0, hunch, 1.48*S))
    head_obj.parent = root

    # --- ARTICULATED ARMS (sculpted deltoid, bicep, elbow, forearm, cuff & hand) ---
    shoulder_z = 1.40 * S
    shoulder_x = (0.305 if is_boss else (0.260 if role == "hero" else 0.228)) * S
    arm_thick = 1.22 if is_boss else (1.06 if role == "hero" else 0.90)
    for side, name in [(-1, "ArmL"), (1, "ArmR")]:
        sx = side * shoulder_x
        sy = hunch * 0.85
        arm_parts = []
        sleeve = make_lathe_mesh(f"{name}_Sleeve", [
            (shoulder_z - 0.50*S, 0.048*S*arm_thick, 0.048*S*arm_thick, sy + 0.024*S),
            (shoulder_z - 0.30*S, 0.060*S*arm_thick, 0.062*S*arm_thick, sy + 0.008*S),
            (shoulder_z - 0.14*S, 0.072*S*arm_thick, 0.074*S*arm_thick, sy),
            (shoulder_z + 0.03*S, 0.080*S*arm_thick, 0.080*S*arm_thick, sy),
        ], segments=12, offset=(sx, 0, 0), mat=coat_mat, subsurf=1, organic_seed=seed+30+side, organic_amp=0.025)
        arm_parts.append(sleeve)

        if is_boss:
            # White fur cuff
            arm_parts.append(make_lathe_mesh(f"{name}_Cuff", [
                (shoulder_z - 0.51*S, 0.066*S, 0.066*S, sy + 0.024*S),
                (shoulder_z - 0.44*S, 0.068*S, 0.068*S, sy + 0.020*S),
            ], segments=10, offset=(sx, 0, 0), mat=trim_mat, subsurf=1))

        hand_mat = boot_mat if cfg.get("gloved") else skin_mat
        hand = make_lathe_mesh(f"{name}_Hand", [
            (shoulder_z - 0.63*S, 0.030*S*arm_thick, 0.046*S*arm_thick, sy + 0.036*S),
            (shoulder_z - 0.56*S, 0.040*S*arm_thick, 0.052*S*arm_thick, sy + 0.030*S),
            (shoulder_z - 0.50*S, 0.042*S*arm_thick, 0.044*S*arm_thick, sy + 0.024*S),
        ], segments=10, offset=(sx, 0, 0), mat=hand_mat, subsurf=1)
        arm_parts.append(hand)

        arm_obj = join_objects(arm_parts, name, origin_world=(sx, sy, shoulder_z))
        arm_obj.parent = root

        if name == "ArmR" and cfg.get("weapon_mount"):
            wm = bpy.data.objects.new("WeaponMount", None)
            bpy.context.collection.objects.link(wm)
            wm.parent = arm_obj
            wm.location = (0.0, 0.045*S, -0.57*S)

    # --- ARTICULATED LEGS + CARGO POCKETS + HEAVY COMBAT BOOTS (sole at Z = 0.0!) ---
    hip_z = 0.88 * S
    hip_x = (0.128 if is_boss else 0.112) * S
    leg_thick = 1.20 if is_boss else (1.08 if role == "hero" else 0.94)
    for side, name in [(-1, "LegL"), (1, "LegR")]:
        lx = side * hip_x
        leg_parts = []
        pants = make_lathe_mesh(f"{name}_Pants", [
            (0.22*S, 0.064*S*leg_thick, 0.066*S*leg_thick, 0.0),
            (0.47*S, 0.074*S*leg_thick, 0.078*S*leg_thick, 0.014*S),
            (0.68*S, 0.090*S*leg_thick, 0.094*S*leg_thick, 0.006*S),
            (hip_z + 0.02*S, 0.098*S*leg_thick, 0.098*S*leg_thick, 0.0),
        ], segments=12, offset=(lx, 0, 0), mat=pants_mat, subsurf=1, organic_seed=seed+40+side, organic_amp=0.025)
        leg_parts.append(pants)

        if role == "hero":
            # Side cargo pocket + knee pad
            leg_parts.append(make_beveled_box(
                f"{name}_Cargo", (0.036*S, 0.096*S, 0.135*S),
                (lx + side * 0.088*S, 0.004*S, 0.62*S),
                mat=pants_mat, bevel_width=0.006*S, segments=1
            ))
            leg_parts.append(make_beveled_box(
                f"{name}_KneePad", (0.088*S, 0.038*S, 0.098*S),
                (lx, 0.086*S, 0.47*S),
                mat=boot_mat, bevel_width=0.008*S, segments=1
            ))

        # Heavy treaded combat boot (sole strictly flat at Z = 0.0)
        boot = make_lathe_mesh(f"{name}_Boot", [
            (0.000*S, 0.064*S*leg_thick, 0.132*S*leg_thick, 0.044*S),
            (0.048*S, 0.066*S*leg_thick, 0.136*S*leg_thick, 0.046*S),
            (0.115*S, 0.064*S*leg_thick, 0.086*S*leg_thick, 0.012*S),
            (0.245*S, 0.072*S*leg_thick, 0.076*S*leg_thick, 0.000*S),
        ], segments=12, offset=(lx, 0, 0), mat=boot_mat, subsurf=1)
        leg_parts.append(boot)

        leg_obj = join_objects(leg_parts, name, origin_world=(lx, 0, hip_z))
        leg_obj.parent = root

    # Strict grounding: global min Z == 0.0000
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
    verify_glb(out_path, total_tris, min_z)


def build_flammenschwert():
    """Build the iconic sculpted DR4 Hero Flammenschwert combo weapon GLB (grip at origin, blade along +Z -> +Y in glTF)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)

    steel_mat = create_pbr_material(
        "BladeSteelMat",
        make_pbr_maps("flamme_steel", (158, 166, 178), (58, 46, 38), rough_base=0.30, metal_wear=True, seed=501),
        metallic=0.90,
    )
    heated_edge_mat = create_pbr_material(
        "HeatedEdgeMat",
        make_pbr_maps("flamme_edge", (255, 132, 34), (168, 42, 16), rough_base=0.28, metal_wear=True, seed=502),
        metallic=0.65,
        emissive_rgb=(1.0, 0.36, 0.06),
        emissive_strength=2.2,
    )
    grip_mat = create_pbr_material(
        "GripLeatherMat",
        make_pbr_maps("flamme_grip", (46, 32, 24), (18, 14, 12), rough_base=0.72, seed=503),
        metallic=0.06,
    )
    propane_mat = create_pbr_material(
        "PropaneTankMat",
        make_pbr_maps("flamme_propane", (192, 36, 32), (62, 18, 16), rough_base=0.40, metal_wear=True, seed=504),
        metallic=0.38,
    )
    copper_mat = create_pbr_material(
        "CopperPipeMat",
        make_pbr_maps("flamme_copper", (194, 118, 66), (72, 42, 28), rough_base=0.34, metal_wear=True, seed=505),
        metallic=0.86,
    )

    root = bpy.data.objects.new("Flammenschwert_Root", None)
    bpy.context.collection.objects.link(root)

    parts = []
    # Spiked steel pommel
    parts.append(make_lathe_mesh("Pommel", [
        (-0.24, 0.006, 0.006, 0),
        (-0.20, 0.036, 0.036, 0),
        (-0.16, 0.022, 0.022, 0),
    ], segments=10, mat=steel_mat, subsurf=1))

    # Ribbed leather-wrapped grip (origin at hand grip z=0)
    parts.append(make_lathe_mesh("Grip", [
        (-0.16, 0.020, 0.024, 0),
        (-0.08, 0.023, 0.027, 0),
        (0.00,  0.022, 0.026, 0),
        (0.09,  0.024, 0.028, 0),
    ], segments=12, mat=grip_mat, subsurf=1))

    # Heavy winged medieval-industrial crossguard
    parts.append(make_beveled_box("CrossguardCore", (0.30, 0.048, 0.046), (0, 0, 0.115), mat=steel_mat, bevel_width=0.008, segments=2))
    for side in (-1, 1):
        parts.append(make_beveled_box(
            f"GuardWing_{side}", (0.09, 0.038, 0.068),
            (side * 0.165, 0, 0.145),
            rotation=(0, side * -0.45, 0), mat=steel_mat, bevel_width=0.007, segments=2
        ))

    # Broad tapered double-edged steel blade (z=0.14 to z=1.32)
    blade_rings = [
        (0.14, 0.056, 0.016, 0),
        (0.42, 0.052, 0.015, 0),
        (0.78, 0.046, 0.013, 0),
        (1.08, 0.036, 0.011, 0),
        (1.26, 0.016, 0.006, 0),
        (1.33, 0.003, 0.002, 0),
    ]
    parts.append(make_lathe_mesh("BladeCore", blade_rings, segments=8, mat=steel_mat, subsurf=0))

    # Heated serrated ember edge strips along both flanks
    for side in (-1, 1):
        parts.append(make_beveled_box(
            f"HeatedEdge_{side}", (0.014, 0.010, 1.04),
            (side * 0.048, 0, 0.68),
            rotation=(0, side * 0.022, 0), mat=heated_edge_mat, bevel_width=0.003, segments=1
        ))

    # DR4 Combo Signature: Red Propane Fuel Canister strapped near crossguard + Copper Igniter Pipe!
    parts.append(make_lathe_mesh("PropaneTank", [
        (0.15, 0.018, 0.018, 0.058),
        (0.17, 0.042, 0.042, 0.058),
        (0.37, 0.042, 0.042, 0.058),
        (0.41, 0.020, 0.020, 0.058),
        (0.44, 0.012, 0.012, 0.058),
    ], segments=14, mat=propane_mat, subsurf=1))

    # Steel mounting clamps holding propane tank
    for cz in (0.21, 0.33):
        parts.append(make_beveled_box(f"TankClamp_{cz}", (0.098, 0.096, 0.018), (0, 0.034, cz), mat=steel_mat, bevel_width=0.003, segments=1))

    # Copper igniter fuel pipe + 4 flame nozzles along blade spine
    parts.append(make_lathe_mesh("CopperPipe", [
        (0.42, 0.010, 0.010, 0.038),
        (0.50, 0.009, 0.009, 0.024),
        (1.12, 0.008, 0.008, 0.020),
    ], segments=10, mat=copper_mat, subsurf=0))
    for nz in (0.56, 0.74, 0.92, 1.08):
        parts.append(make_beveled_box(f"Nozzle_{nz}", (0.026, 0.022, 0.022), (0, 0.024, nz), mat=heated_edge_mat, bevel_width=0.004, segments=1))

    sword_obj = join_objects(parts, "Flammenschwert", origin_world=(0, 0, 0))
    sword_obj.parent = root

    bpy.context.view_layer.update()
    sword_obj.data.calc_loop_triangles()
    total_tris = len(sword_obj.data.loop_triangles)

    out_path = os.path.join(OUT_DIR, "flammenschwert.glb")
    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        export_yup=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=84,
    )
    verify_glb(out_path, total_tris, 0.0)


def verify_glb(out_path, total_tris, min_z):
    size_kb = os.path.getsize(out_path) / 1024.0
    with open(out_path, "rb") as f:
        _ = f.read(12)
        chunk_len, _ = struct.unpack("<II", f.read(8))
        gltf_json = json.loads(f.read(chunk_len).decode("utf-8"))
    mat_count = len(gltf_json.get("materials", []))
    ao_count = sum(1 for m in gltf_json.get("materials", []) if "occlusionTexture" in m)
    node_names = [n.get("name") for n in gltf_json.get("nodes", [])]
    print(f"EXPORTED {os.path.basename(out_path)}: {size_kb:.1f} KB | {total_tris} tris | minZ_corr={min_z:.4f} | mats={mat_count} (AO={ao_count}) | nodes={node_names}")


CHARACTERS = [
    {
        "id": "hank_hero",
        "file": "hank_hero.glb",
        "role": "hero",
        "height": 1.82,
        "coat_rgb": (96, 64, 44),        # distressed DR4 leather bomber jacket
        "shirt_rgb": (36, 40, 48),       # dark Henley undershirt
        "pants_rgb": (54, 66, 82),       # dark tactical cargo pants
        "skin_rgb": (214, 166, 136),
        "hair_rgb": (38, 28, 22),
        "accent_rgb": (196, 36, 46),     # festive crimson scarf
        "trim_rgb": (214, 198, 174),     # shearling fur collar
        "coat_rough": 0.56,
        "gloved": True,
        "weapon_mount": True,
        "seed": 111,
    },
    {
        "id": "zombie_shopper",
        "file": "zombie_shopper.glb",
        "role": "shopper",
        "height": 1.74,
        "hunch": 0.055,
        "coat_rgb": (152, 54, 58),       # torn bloodstained winter jacket
        "shirt_rgb": (146, 138, 124),    # tattered undershirt
        "pants_rgb": (42, 46, 54),
        "skin_rgb": (144, 166, 128),     # undead olive-grey skin
        "hair_rgb": (36, 32, 28),
        "accent_rgb": (148, 132, 108),
        "gloved": False,
        "weapon_mount": False,
        "seed": 212,
    },
    {
        "id": "zombie_staff",
        "file": "zombie_staff.glb",
        "role": "staff",
        "height": 1.76,
        "hunch": 0.04,
        "coat_mat_name": "UniformMat",   # tinted dynamically per shop in zombieSystem.ts!
        "coat_rgb": (208, 208, 212),     # neutral bright base for clean shop tinting
        "pants_rgb": (34, 38, 44),
        "skin_rgb": (124, 142, 112),
        "hair_rgb": (32, 28, 26),
        "accent_rgb": (176, 178, 184),   # cap & apron
        "trim_rgb": (235, 232, 224),     # name badge
        "gloved": False,
        "weapon_mount": False,
        "seed": 313,
    },
    {
        "id": "boss_maniac",
        "file": "boss_maniac.glb",
        "role": "boss",
        "height": 2.15,
        "hunch": 0.02,
        "coat_rgb": (166, 26, 34),       # hulking Santa-Maniac crimson greatcoat
        "pants_rgb": (28, 26, 32),
        "skin_rgb": (168, 144, 134),
        "hair_rgb": (222, 218, 212),
        "accent_rgb": (166, 26, 34),     # Santa hat cone
        "trim_rgb": (228, 224, 218),     # Santa white fur trim & beard
        "coat_rough": 0.48,
        "gloved": True,
        "weapon_mount": True,
        "seed": 414,
    },
]

for c in CHARACTERS:
    build_character(c)
build_flammenschwert()
print("ALL_5_WAVE2_GLBS_DONE")
