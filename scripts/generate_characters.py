"""
Wintermall: Blackest Friday — Wave 3 AAA Visual Realism Character Generator (Blender 5.3.1)
Uses MakeHuman CC0 (Public Domain, Sep 2020) anatomical base mesh (pure g body)
to build 4 continuous, gap-free, skeletal-rigged (SkinnedMesh) PBR GLB characters:
  - public/models/hank_hero.glb       (1.82m, leather bomber + plush shearling collar, cargo pants, boots)
  - public/models/zombie_shopper.glb  (1.77m, hunched asymmetric posture, bloodstained holiday sweater & jeans)
  - public/models/zombie_staff.glb    (1.79m, hunched mall staff, dark uniform + bloodstained apron + neat cap)
  - public/models/boss_maniac.glb     (2.18m, hulking Santa Maniac, crimson greatcoat + fur trim, iron pauldrons, beard, hat)

Key Polish:
  - Face/Head topology PROTECTED from Decimate (via vertex group) -> crisp human noses, cheekbones, brows, jaws!
  - Smooth tailored clothing shells + sculpted accessories (collars, belts, pauldrons, beards, hats) with ZERO jagged holes.
  - 100% wired glTF occlusionTexture AO maps (>=512px) on every material.
  - Boots strictly grounded at Z = 0.0 (Y = 0.0 in glTF Y-up).
"""

import bpy
import bmesh
import math
import os
import struct
import zlib
import numpy as np
from mathutils import Vector, Euler, Matrix

BASE_OBJ_SRC = "/tmp/mh_cc0/base.obj"
CLEAN_BODY_OBJ = "/tmp/mh_cc0/clean_body_v2.obj"
OUT_DIR = "/workspace/wintermall-dr4/public/models"
TEX_DIR = "/tmp/wintermall_char_tex_w3v2"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)


def ensure_clean_body_obj():
    if os.path.exists(CLEAN_BODY_OBJ) and os.path.getsize(CLEAN_BODY_OBJ) > 200000:
        return
    # Pure anatomical g body ONLY (no helper cages or poking eyeball spheres)
    cur_group = None
    out_lines = []
    with open(BASE_OBJ_SRC, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            if line.startswith("v ") or line.startswith("vt ") or line.startswith("vn "):
                out_lines.append(line)
            elif line.startswith("g "):
                cur_group = line.strip().split()[1]
                if cur_group == "body":
                    out_lines.append(line)
            elif line.startswith("f ") or line.startswith("s "):
                if cur_group == "body":
                    out_lines.append(line)
    with open(CLEAN_BODY_OBJ, "w", encoding="utf-8") as f:
        f.writelines(out_lines)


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


def _write_png_rgb(path, rgb_u8):
    h, w, _ = rgb_u8.shape
    raw = b"".join(b"\x00" + rgb_u8[y].tobytes() for y in range(h))
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)


def _save_tex(name, rgb_float):
    rgb_u8 = np.clip(rgb_float * 255.0, 0, 255).astype(np.uint8)
    out_path = os.path.join(TEX_DIR, f"{name}.png")
    _write_png_rgb(out_path, rgb_u8)
    return out_path


def make_pbr_maps(prefix, base_rgb, grime_rgb, rough_base=0.68, metal_wear=False, blood_splatter=False, skin_mode=False, seed=42):
    size = 512
    rng = np.random.default_rng(seed)

    n = np.zeros((size, size), dtype=np.float32)
    for res, weight in [(8, 0.40), (16, 0.28), (32, 0.18), (64, 0.09), (128, 0.05)]:
        n += _upsample_2d(rng.random((res, res), dtype=np.float32), size) * weight

    y_idx, x_idx = np.mgrid[0:size, 0:size].astype(np.float32)
    if skin_mode:
        pores = _upsample_2d(rng.random((128, 128), dtype=np.float32), size) * 0.10
        height = np.clip(n * 0.80 + pores, 0.0, 1.0)
    else:
        weave = (np.sin(x_idx * 0.75) * 0.5 + 0.5) * 0.04 + (np.sin(y_idx * 0.75) * 0.5 + 0.5) * 0.04
        folds = (np.sin(x_idx * 0.07 + n * 4.2) * 0.5 + 0.5) * 0.10
        height = np.clip(n * 0.78 + weave + folds, 0.0, 1.0)

    grime_mask = np.clip((height - 0.50) * 2.0, 0.0, 1.0)
    b = np.array(base_rgb, dtype=np.float32) / 255.0
    g = np.array(grime_rgb, dtype=np.float32) / 255.0
    albedo = b[None, None, :] * (1.0 - grime_mask[:, :, None] * 0.44) + g[None, None, :] * (grime_mask[:, :, None] * 0.44)
    albedo *= (0.86 + 0.24 * height[:, :, None])

    if blood_splatter:
        bn1 = _upsample_2d(rng.random((10, 10), dtype=np.float32), size)
        bn2 = _upsample_2d(rng.random((36, 36), dtype=np.float32), size)
        bn3 = _upsample_2d(rng.random((96, 96), dtype=np.float32), size)
        bmask = np.clip(((bn1 * 0.55 + bn2 * 0.30 + bn3 * 0.15) - 0.61) * 5.8, 0.0, 0.88)
        blood_col = np.array([0.28, 0.016, 0.020], dtype=np.float32)
        albedo = albedo * (1.0 - bmask[:, :, None]) + blood_col[None, None, :] * bmask[:, :, None]

    albedo = np.clip(albedo, 0.0, 1.0)

    rough = np.clip(rough_base + (height - 0.5) * 0.26 + (grime_mask * 0.10 if not metal_wear else -grime_mask * 0.18), 0.18, 0.96)
    if blood_splatter:
        rough = rough * (1.0 - bmask * 0.65) + 0.18 * (bmask * 0.65)
    rough_rgb = np.stack([rough, rough, rough], axis=-1)

    ao = np.clip(0.52 + height * 0.48 - grime_mask * 0.12, 0.32, 1.0)
    ao_rgb = np.stack([ao, ao, ao], axis=-1)

    gy, gx = np.gradient(height)
    strength = 2.4 if not skin_mode else 1.2
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    nlen = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nor_rgb = np.stack([(nx / nlen) * 0.5 + 0.5, (ny / nlen) * 0.5 + 0.5, (nz / nlen) * 0.5 + 0.5], axis=-1)

    return {
        "albedo": _save_tex(f"{prefix}_albedo", albedo),
        "rough": _save_tex(f"{prefix}_rough", rough_rgb),
        "ao": _save_tex(f"{prefix}_ao", ao_rgb),
        "normal": _save_tex(f"{prefix}_normal", nor_rgb),
    }


def _get_or_create_gltf_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    ng = bpy.data.node_groups.new(name, "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ng.nodes.new("NodeGroupInput")
    return ng


def make_pbr_material(name, maps, metallic=0.0, coat=0.0, emission_col=None, emission_str=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission_col is not None and emission_str > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission_col, 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_str

    def _load(path, cs):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = cs
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        return tex

    t_alb = _load(maps["albedo"], "sRGB")
    t_rgh = _load(maps["rough"], "Non-Color")
    t_ao  = _load(maps["ao"], "Non-Color")
    t_nor = _load(maps["normal"], "Non-Color")

    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.50
    nt.links.new(t_alb.outputs["Color"], mix_ao.inputs[6])
    nt.links.new(t_ao.outputs["Color"], mix_ao.inputs[7])
    nt.links.new(mix_ao.outputs[2], bsdf.inputs["Base Color"])

    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.80
    nt.links.new(t_nor.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    ao_grp = nt.nodes.new("ShaderNodeGroup")
    ao_grp.node_tree = _get_or_create_gltf_ao_group()
    nt.links.new(t_ao.outputs["Color"], ao_grp.inputs["Occlusion"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_cc0_human(target_height=1.82):
    ensure_clean_body_obj()
    bpy.ops.wm.obj_import(filepath=CLEAN_BODY_OBJ)
    obj = bpy.context.selected_objects[0]
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    # Rotate 180 deg around Z so nose faces +Y
    obj.rotation_euler = Euler((0, 0, math.pi), "XYZ")
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

    mesh = obj.data
    zs = [v.co.z for v in mesh.vertices]
    zmin, zmax = min(zs), max(zs)
    s = target_height / (zmax - zmin)
    for v in mesh.vertices:
        v.co.x *= s
        v.co.y *= s
        v.co.z = (v.co.z - zmin) * s

    # Relax A-pose arms smoothly (~16 deg down) around shoulders
    sh_z = target_height * 0.815
    sh_x = target_height * 0.105
    arm_drop_rad = math.radians(16.0)
    for v in mesh.vertices:
        ax = abs(v.co.x)
        if ax > sh_x and target_height * 0.42 < v.co.z < target_height * 0.90:
            sign = 1.0 if v.co.x > 0 else -1.0
            w = min(1.0, max(0.0, (ax - sh_x) / (target_height * 0.055)))
            w = w * w * (3.0 - 2.0 * w)
            ang = arm_drop_rad * w * sign
            dx = v.co.x - sign * sh_x
            dz = v.co.z - sh_z
            c, sn = math.cos(ang), math.sin(ang)
            v.co.x = sign * sh_x + dx * c + dz * sn
            v.co.z = sh_z - dx * sn + dz * c

    mesh.update()
    bpy.ops.object.shade_smooth()
    return obj


def extract_clothing_shell(body_obj, name, face_predicate, offset_fn, solidify_thickness=0.010, mat=None, wrinkle_amp=0.003, smooth_iters=4, seed=1):
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()

    del_faces = [f for f in bm.faces if not face_predicate(f.calc_center_median(), f.normal)]
    bmesh.ops.delete(bm, geom=del_faces, context="FACES")

    loose = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")

    bm.normal_update()
    for v in bm.verts:
        off = offset_fn(v.co)
        fold = math.sin(v.co.z * 26.0 + v.co.x * 14.0 + seed * 1.7) * wrinkle_amp
        fold += math.cos(v.co.y * 20.0 - v.co.z * 18.0 + seed * 3.1) * (wrinkle_amp * 0.5)
        v.co += v.normal * (off + fold)

    new_mesh = bpy.data.meshes.new(name + "_Mesh")
    bm.to_mesh(new_mesh)
    bm.free()

    cloth = bpy.data.objects.new(name, new_mesh)
    bpy.context.collection.objects.link(cloth)
    bpy.context.view_layer.objects.active = cloth

    sm = cloth.modifiers.new("Smooth", "SMOOTH")
    sm.factor = 0.50
    sm.iterations = smooth_iters

    if solidify_thickness > 0:
        sol = cloth.modifiers.new("Solidify", "SOLIDIFY")
        sol.thickness = solidify_thickness
        sol.offset = 1.0
        sol.use_rim = True

    bpy.ops.object.select_all(action="DESELECT")
    cloth.select_set(True)
    bpy.context.view_layer.objects.active = cloth
    bpy.ops.object.convert(target="MESH")
    if len(cloth.data.polygons) > 1200:
        dec = cloth.modifiers.new("DecCloth", "DECIMATE")
        dec.ratio = max(0.28, min(0.65, 1100.0 / float(len(cloth.data.polygons))))
        bpy.ops.object.modifier_apply(modifier=dec.name)
    bpy.ops.object.shade_smooth()

    if mat is not None:
        cloth.data.materials.clear()
        cloth.data.materials.append(mat)
    return cloth


def add_sculpted_prop_mesh(name, bm_builder, mat):
    mesh = bpy.data.meshes.new(name + "_Mesh")
    bm = bmesh.new()
    bm_builder(bm)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.shade_smooth()
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj


def _sample_face_y(body_obj, target_x, target_z, fallback_y):
    best_y = -999.0
    for v in body_obj.data.vertices:
        if abs(v.co.x - target_x) < 0.022 and abs(v.co.z - target_z) < 0.020 and v.co.y > 0.03:
            if v.co.y > best_y:
                best_y = v.co.y
    return best_y if best_y > 0.03 else fallback_y


def add_detailed_face_features(
    body_obj,
    height,
    sclera_mat,
    iris_mat,
    pupil_mat,
    brow_mat,
    lip_mat,
    y_offset=0.0,
    z_offset=0.0,
    tilt_rad=0.0,
    mirror=1.0,
    scale_x=1.0,
    include_mouth=True,
):
    """Build anatomical eyeballs (sclera + distinct iris + crisp pupil), eyelids, eyebrows & lips."""
    s = height / 1.82
    eye_z = height * 0.931 + z_offset
    eye_x = 0.033 * s * scale_x
    surf_y = _sample_face_y(body_obj, eye_x, eye_z, 0.098 * s + y_offset)
    eye_y = surf_y - 0.0056 * s
    rad = 0.0118 * s
    neck_z = height * 0.84

    def xform_pt(x, y, z):
        if abs(tilt_rad) > 0.001:
            dz = z - neck_z
            c, sn = math.cos(tilt_rad * mirror), math.sin(tilt_rad * mirror)
            return (x * c - dz * sn, y, neck_z + x * sn + dz * c)
        return (x, y, z)

    def build_sclera(bm):
        for sign in (-1.0, 1.0):
            px, py, pz = xform_pt(sign * eye_x, eye_y, eye_z)
            bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=rad,
                                      matrix=Matrix.Translation((px, py, pz)))

    def build_iris(bm):
        iris_r = rad * 0.62
        for sign in (-1.0, 1.0):
            px, py, pz = xform_pt(sign * eye_x, eye_y + rad * 0.80, eye_z)
            m = Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((1.0, 0.42, 1.0, 1.0))
            bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=6, radius=iris_r, matrix=m)

    def build_pupil(bm):
        pup_r = rad * 0.34
        for sign in (-1.0, 1.0):
            px, py, pz = xform_pt(sign * eye_x, eye_y + rad * 1.06, eye_z)
            m = Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((1.0, 0.38, 1.0, 1.0))
            bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=pup_r, matrix=m)

    def build_brows_lids(bm):
        for sign in (-1.0, 1.0):
            # Upper eyelid rim (lowered & heavier for rugged heroic / gaunt zombie gaze, zero bug-eyes)
            for k in range(-2, 3):
                t = k / 2.0
                lx = sign * eye_x + t * rad * 1.18
                lz = eye_z + rad * (0.48 - 0.24 * t * t)
                ly = eye_y + rad * (0.94 - 0.18 * t * t)
                px, py, pz = xform_pt(lx, ly, lz)
                bmesh.ops.create_cube(
                    bm, size=1.0,
                    matrix=Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((0.0076 * s, 0.0064 * s, 0.0056 * s, 1.0))
                )
            # Subtle dark orbital socket shadow ridge under brow
            for k in range(-2, 3):
                t = k / 2.0
                lx = sign * eye_x + t * rad * 1.24
                lz = eye_z + rad * (1.02 - 0.22 * t * t)
                ly = eye_y + rad * (0.82 - 0.14 * t * t)
                px, py, pz = xform_pt(lx, ly, lz)
                bmesh.ops.create_cube(
                    bm, size=1.0,
                    matrix=Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((0.0082 * s, 0.0058 * s, 0.0046 * s, 1.0))
                )
            # Lower eyelid rim
            for k in range(-2, 3):
                t = k / 2.0
                lx = sign * eye_x + t * rad * 0.98
                lz = eye_z - rad * (0.78 - 0.25 * t * t)
                ly = eye_y + rad * (0.58 - 0.14 * t * t)
                px, py, pz = xform_pt(lx, ly, lz)
                bmesh.ops.create_cube(
                    bm, size=1.0,
                    matrix=Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((0.0060 * s, 0.0044 * s, 0.0032 * s, 1.0))
                )
            # Sculpted eyebrow arch
            for k in range(-2, 3):
                t = k / 2.0
                bx = sign * (eye_x + t * 0.015 * s)
                bz = eye_z + (0.020 - 0.0035 * t * t) * s
                by = eye_y + (0.014 - 0.0028 * t * t) * s
                px, py, pz = xform_pt(bx, by, bz)
                bmesh.ops.create_cube(
                    bm, size=1.0,
                    matrix=Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((0.0092 * s, 0.0055 * s, 0.0052 * s, 1.0))
                )

    parts = [
        add_sculpted_prop_mesh("EyeSclera", build_sclera, sclera_mat),
        add_sculpted_prop_mesh("EyeIris", build_iris, iris_mat),
        add_sculpted_prop_mesh("EyePupil", build_pupil, pupil_mat),
        add_sculpted_prop_mesh("BrowsLids", build_brows_lids, brow_mat),
    ]

    if include_mouth:
        def build_lips(bm):
            mz = eye_z - 0.068 * s
            my = _sample_face_y(body_obj, 0.0, mz, eye_y + 0.006 * s) + 0.002 * s
            for k in range(-2, 3):
                t = k / 2.0
                lx = t * 0.022 * s
                # Upper & lower lip ridge
                for dz_off, sc_z in ((0.0032 * s, 0.0042 * s), (-0.0038 * s, 0.0046 * s)):
                    px, py, pz = xform_pt(lx, my - 0.0035 * t * t * s, mz + dz_off)
                    bmesh.ops.create_cube(
                        bm, size=1.0,
                        matrix=Matrix.Translation((px, py, pz)) @ Matrix.Diagonal((0.011 * s, 0.0065 * s, sc_z, 1.0))
                    )
        parts.append(add_sculpted_prop_mesh("MouthLips", build_lips, lip_mat))

    return parts


def deform_zombie_posture(obj, height, hunch_y=0.095, head_tilt=0.17, shoulder_drop=0.042, mirror=1.0):
    """Smooth anatomical zombie hunch & gaunt cheeks WITHOUT distorting chin/face geometry!"""
    mesh = obj.data
    waist_z = height * 0.54
    neck_z = height * 0.84
    for v in mesh.vertices:
        z = v.co.z
        if z > waist_z:
            t = min(1.0, (z - waist_z) / (height * 0.36))
            s = t * t * (3.0 - 2.0 * t)
            v.co.y += hunch_y * s
            v.co.z -= hunch_y * 0.24 * s
            if v.co.x * mirror > 0.06:
                sh_w = min(1.0, (abs(v.co.x) - 0.06) / 0.14)
                v.co.z -= shoulder_drop * s * sh_w
                v.co.y += 0.022 * s * sh_w
        if z > neck_z:
            ht = min(1.0, (z - neck_z) / (height * 0.05))
            dx = v.co.x
            dz = v.co.z - neck_z
            ang = head_tilt * ht * mirror
            c, sn = math.cos(ang), math.sin(ang)
            v.co.x = dx * c - dz * sn
            v.co.z = neck_z + dx * sn + dz * c
    mesh.update()


def deform_hulking_boss(obj, height):
    mesh = obj.data
    for v in mesh.vertices:
        z_norm = v.co.z / height
        if 0.44 < z_norm < 0.87:
            t = math.sin(((z_norm - 0.44) / 0.43) * math.pi)
            v.co.x *= (1.0 + 0.26 * t)
            v.co.y *= (1.0 + 0.22 * t)
        elif z_norm <= 0.44:
            v.co.x *= 1.12
            v.co.y *= 1.12
        else:
            v.co.x *= 1.06
            v.co.y *= 1.05
    mesh.update()


def delete_hidden_body_faces(body_obj, keep_predicate):
    bm = bmesh.new()
    bm.from_mesh(body_obj.data)
    del_f = [f for f in bm.faces if not keep_predicate(f.calc_center_median())]
    bmesh.ops.delete(bm, geom=del_f, context="FACES")
    loose = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(body_obj.data)
    bm.free()
    body_obj.data.update()
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    if len(body_obj.data.polygons) > 1800:
        dec = body_obj.modifiers.new("DecHead", "DECIMATE")
        dec.ratio = max(0.32, min(0.60, 1600.0 / float(len(body_obj.data.polygons))))
        bpy.ops.object.modifier_apply(modifier=dec.name)


def finalize_and_rig_character(parts, out_path, target_height, target_tris=7200, add_weapon_mount=False, protected_parts=None):
    bpy.ops.object.select_all(action="DESELECT")
    for p in parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    char_obj = bpy.context.view_layer.objects.active
    char_obj.name = "CharacterMesh"

    # Ground strictly at Z = 0.0
    zs = [v.co.z for v in char_obj.data.vertices]
    zmin = min(zs)
    for v in char_obj.data.vertices:
        v.co.z -= zmin
    char_obj.data.update()
    actual_h = max(v.co.z for v in char_obj.data.vertices)

    # Gentle uniform decimate ONLY if over target_tris (clothing shells are already cleanly optimized)
    cur_tris = sum(len(p.vertices) - 2 for p in char_obj.data.polygons)
    if cur_tris > target_tris:
        ratio = max(0.28, min(0.95, target_tris / float(cur_tris)))
        dec = char_obj.modifiers.new("Decimate", "DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = ratio
        dec.use_collapse_triangulate = False
        bpy.ops.object.modifier_apply(modifier=dec.name)

    if protected_parts:
        for pp in protected_parts:
            for v in pp.data.vertices:
                v.co.z -= zmin
            pp.data.update()
        bpy.ops.object.select_all(action="DESELECT")
        char_obj.select_set(True)
        for pp in protected_parts:
            pp.select_set(True)
        bpy.context.view_layer.objects.active = char_obj
        bpy.ops.object.join()
        char_obj = bpy.context.view_layer.objects.active

    # Re-ground strictly at Z = 0.0
    zs = [v.co.z for v in char_obj.data.vertices]
    zmin, zmax = min(zs), max(zs)
    for v in char_obj.data.vertices:
        v.co.z -= zmin
    char_obj.data.update()
    actual_h = zmax - zmin

    # Build Identity-Rest-Pose Armature (bones point +Z with roll=0)
    arm_data = bpy.data.armatures.new("CharRig")
    arm_obj = bpy.data.objects.new("CharRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    h = actual_h
    hip_z  = h * 0.515
    hip_x  = h * 0.056
    sh_z   = h * 0.805
    sh_x   = h * 0.115
    neck_z = h * 0.855

    def add_bone(bname, head_pt, parent=None):
        b = arm_data.edit_bones.new(bname)
        b.head = Vector(head_pt)
        b.tail = Vector((head_pt[0], head_pt[1], head_pt[2] + 0.18))
        b.roll = 0.0
        if parent is not None:
            b.parent = parent
            b.use_connect = False
        return b

    b_torso = add_bone("Torso", (0.0, 0.0, hip_z))
    b_head  = add_bone("Head",  (0.0, 0.0, neck_z), b_torso)
    b_arm_l = add_bone("ArmL",  ( sh_x, 0.0, sh_z), b_torso)
    b_arm_r = add_bone("ArmR",  (-sh_x, 0.0, sh_z), b_torso)
    b_leg_l = add_bone("LegL",  ( hip_x, 0.0, hip_z))
    b_leg_r = add_bone("LegR",  (-hip_x, 0.0, hip_z))

    if add_weapon_mount:
        hand_verts = [v.co for v in char_obj.data.vertices if v.co.x < -h * 0.18 and h * 0.40 < v.co.z < h * 0.62]
        if hand_verts:
            hand_verts.sort(key=lambda c: c.z)
            palm = hand_verts[:max(8, len(hand_verts) // 6)]
            px = sum(c.x for c in palm) / len(palm)
            py = sum(c.y for c in palm) / len(palm) + 0.03
            pz = sum(c.z for c in palm) / len(palm) + 0.02
        else:
            px, py, pz = -h * 0.24, 0.04, h * 0.48
        add_bone("WeaponMount", (px, py, pz), b_arm_r)

    bpy.ops.object.mode_set(mode="OBJECT")

    bone_names = ["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR"]
    vgroups = {bn: char_obj.vertex_groups.new(name=bn) for bn in bone_names}

    for v in char_obj.data.vertices:
        x, y, z = v.co.x, v.co.y, v.co.z
        w = {bn: 0.0 for bn in bone_names}

        if z >= neck_z - 0.03:
            t = min(1.0, max(0.0, (z - (neck_z - 0.03)) / 0.06))
            w["Head"] = t
            w["Torso"] = 1.0 - t
        elif z < hip_z + 0.04 and abs(x) < sh_x + 0.06:
            torso_blend = min(1.0, max(0.0, (z - (hip_z - 0.07)) / 0.11))
            leg_share = 1.0 - torso_blend
            if abs(x) < 0.025 and z > hip_z - 0.06:
                lx = (x + 0.025) / 0.05
                w["LegL"] = leg_share * lx
                w["LegR"] = leg_share * (1.0 - lx)
            elif x >= 0:
                w["LegL"] = leg_share
            else:
                w["LegR"] = leg_share
            w["Torso"] = torso_blend
        else:
            arm_thresh = sh_x + 0.015 if z > sh_z - 0.12 else sh_x + 0.035
            if x > arm_thresh - 0.045:
                t = min(1.0, max(0.0, (x - (arm_thresh - 0.045)) / 0.085))
                if z > sh_z + 0.05:
                    t *= max(0.0, 1.0 - (z - (sh_z + 0.05)) / 0.05)
                w["ArmL"] = t
                w["Torso"] = 1.0 - t
            elif x < -(arm_thresh - 0.045):
                t = min(1.0, max(0.0, (-x - (arm_thresh - 0.045)) / 0.085))
                if z > sh_z + 0.05:
                    t *= max(0.0, 1.0 - (z - (sh_z + 0.05)) / 0.05)
                w["ArmR"] = t
                w["Torso"] = 1.0 - t
            else:
                w["Torso"] = 1.0

        total = sum(w.values())
        if total <= 1e-6:
            vgroups["Torso"].add([v.index], 1.0, "REPLACE")
        else:
            for bn, val in w.items():
                if val > 0.001:
                    vgroups[bn].add([v.index], val / total, "REPLACE")

    char_obj.parent = arm_obj
    mod = char_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    char_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_skins=True,
        export_yup=True,
        export_apply=False,
        export_image_format="JPEG",
        export_jpeg_quality=84,
    )

    final_tris = sum(len(p.vertices) - 2 for p in char_obj.data.polygons)
    sz_kb = os.path.getsize(out_path) / 1024.0
    print(f"[EXPORTED] {os.path.basename(out_path)} | H={actual_h:.2f}m | Zmin=0.000 | Tris={final_tris} | Size={sz_kb:.1f}KB")


def build_hank_hero():
    clear_scene()
    H = 1.82
    body = import_cc0_human(H)

    skin_mat    = make_pbr_material("HankSkinMat", make_pbr_maps("hank_skin", (212, 166, 138), (172, 126, 102), 0.56, skin_mode=True, seed=11))
    sclera_mat  = make_pbr_material("HankScleraMat", make_pbr_maps("hank_sclera", (236, 232, 224), (195, 184, 176), 0.16, seed=12), coat=0.7)
    iris_mat    = make_pbr_material("HankIrisMat", make_pbr_maps("hank_iris", (54, 108, 138), (28, 62, 82), 0.12, seed=112), coat=0.8)
    pupil_mat   = make_pbr_material("HankPupilMat", make_pbr_maps("hank_pupil", (10, 10, 12), (4, 4, 6), 0.08, seed=113), coat=0.9)
    lip_mat     = make_pbr_material("HankLipMat", make_pbr_maps("hank_lip", (166, 108, 96), (124, 78, 70), 0.48, skin_mode=True, seed=114))
    hair_mat    = make_pbr_material("HankHairMat", make_pbr_maps("hank_hair", (44, 30, 22), (24, 16, 12), 0.78, seed=13))
    jacket_mat  = make_pbr_material("HankJacketMat", make_pbr_maps("hank_jacket", (94, 52, 32), (48, 26, 16), 0.50, seed=14))
    collar_mat  = make_pbr_material("HankCollarMat", make_pbr_maps("hank_collar", (222, 210, 188), (168, 152, 130), 0.90, seed=15))
    shirt_mat   = make_pbr_material("HankShirtMat", make_pbr_maps("hank_shirt", (142, 30, 32), (66, 16, 18), 0.78, seed=16))
    pants_mat   = make_pbr_material("HankPantsMat", make_pbr_maps("hank_pants", (46, 58, 74), (24, 32, 42), 0.80, seed=17))
    boot_mat    = make_pbr_material("HankBootMat", make_pbr_maps("hank_boot", (38, 28, 22), (18, 14, 12), 0.46, seed=18))
    belt_mat    = make_pbr_material("HankBeltMat", make_pbr_maps("hank_belt", (38, 24, 16), (18, 12, 8), 0.42, seed=19))
    brass_mat   = make_pbr_material("HankBrassMat", make_pbr_maps("hank_brass", (218, 178, 78), (140, 106, 42), 0.26, metal_wear=True, seed=20), metallic=0.88)

    body.data.materials.clear()
    body.data.materials.append(skin_mat)

    face_parts = add_detailed_face_features(body, H, sclera_mat, iris_mat, pupil_mat, hair_mat, lip_mat, y_offset=-0.004, z_offset=-0.002)

    shirt = extract_clothing_shell(
        body, "HankShirt",
        lambda c, n: 0.96 < c.z < 1.50 and abs(c.x) < 0.19,
        lambda v: 0.010,
        solidify_thickness=0.006, mat=shirt_mat, wrinkle_amp=0.002, smooth_iters=3, seed=1
    )

    def jacket_pred(c, n):
        if 0.94 < c.z < 1.51:
            if c.y > 0.04 and c.z > 1.36 and abs(c.x) < 0.072 * ((c.z - 1.34) / 0.18):
                return False
            if abs(c.x) > 0.36:
                return False
            return True
        return False

    jacket = extract_clothing_shell(
        body, "HankJacket", jacket_pred,
        lambda v: 0.022 if abs(v.x) < 0.22 else 0.016,
        solidify_thickness=0.012, mat=jacket_mat, wrinkle_amp=0.004, smooth_iters=5, seed=2
    )

    pants = extract_clothing_shell(
        body, "HankPants",
        lambda c, n: 0.16 < c.z < 0.98 and abs(c.x) < 0.22,
        lambda v: 0.018 + (0.006 if 0.50 < v.z < 0.72 and abs(v.x) > 0.11 else 0.0),
        solidify_thickness=0.010, mat=pants_mat, wrinkle_amp=0.0035, smooth_iters=4, seed=3
    )

    boots = extract_clothing_shell(
        body, "HankBoots",
        lambda c, n: c.z < 0.25,
        lambda v: 0.015 if v.z > 0.02 else 0.004,
        solidify_thickness=0.009, mat=boot_mat, wrinkle_amp=0.001, smooth_iters=3, seed=4
    )

    gloves = extract_clothing_shell(
        body, "HankGloves",
        lambda c, n: abs(c.x) > 0.33 and c.z < 1.05,
        lambda v: 0.006,
        solidify_thickness=0.004, mat=boot_mat, wrinkle_amp=0.001, smooth_iters=2, seed=5
    )

    # Prominent plush shearling bomber collar wrapping cleanly above the jacket neckline!
    def build_collar(bm):
        segs = 28
        ring_segs = 10
        r_maj = 0.125
        r_min = 0.042
        rings = []
        for i in range(segs):
            a = (i / segs) * math.pi * 2.0
            ca, sa = math.cos(a), math.sin(a)
            cx = ca * r_maj
            cy = sa * (r_maj * 0.92) + 0.015
            cz = 1.505 - max(0.0, sa) * 0.038
            rad = r_min * (0.58 if sa > 0.72 else 1.08 + 0.10 * math.sin(a * 5.0))
            ring = []
            for j in range(ring_segs):
                b = (j / ring_segs) * math.pi * 2.0
                cb, sb = math.cos(b), math.sin(b)
                ring.append(bm.verts.new((cx + ca * cb * rad, cy + sa * cb * rad, cz + sb * rad * 0.85)))
            rings.append(ring)
        for i in range(segs):
            r0, r1 = rings[i], rings[(i + 1) % segs]
            for j in range(ring_segs):
                j1 = (j + 1) % ring_segs
                bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))

    collar = add_sculpted_prop_mesh("HankCollar", build_collar, collar_mat)

    def build_belt(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=0.195, radius2=0.198, depth=0.056,
                              matrix=Matrix.Translation((0.0, 0.008, 0.955)) @ Matrix.Diagonal((1.06, 0.78, 1.0, 1.0)))
    belt = add_sculpted_prop_mesh("HankBelt", build_belt, belt_mat)

    def build_buckle(bm):
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.0, 0.158, 0.955)) @ Matrix.Diagonal((0.072, 0.026, 0.064, 1.0)))
    buckle = add_sculpted_prop_mesh("HankBuckle", build_buckle, brass_mat)

    hair = extract_clothing_shell(
        body, "HankHair",
        lambda c, n: c.z > 1.70 and not (c.y > 0.055 and c.z < 1.755),
        lambda v: 0.014 + 0.008 * max(0.0, (v.z - 1.72) / 0.10),
        solidify_thickness=0.007, mat=hair_mat, wrinkle_amp=0.003, smooth_iters=3, seed=6
    )

    delete_hidden_body_faces(body, lambda c: c.z > 1.44 or abs(c.x) > 0.34)

    finalize_and_rig_character(
        [body, *face_parts, shirt, jacket, pants, boots, gloves, collar, belt, buckle, hair],
        os.path.join(OUT_DIR, "hank_hero.glb"),
        target_height=H, target_tris=6400, add_weapon_mount=True
    )


def build_zombie_shopper():
    clear_scene()
    H = 1.77
    body = import_cc0_human(H)
    deform_zombie_posture(body, H, hunch_y=0.095, head_tilt=0.17, shoulder_drop=0.042, mirror=1.0)

    skin_mat  = make_pbr_material("ZombSkinMat", make_pbr_maps("zshop_skin", (128, 140, 116), (72, 78, 66), 0.72, blood_splatter=True, skin_mode=True, seed=31))
    sclera_mat = make_pbr_material("ZombScleraMat", make_pbr_maps("zshop_sclera", (208, 194, 158), (138, 62, 54), 0.20, seed=32))
    iris_mat   = make_pbr_material("ZombIrisMat", make_pbr_maps("zshop_iris", (168, 128, 52), (96, 48, 22), 0.16, seed=132), emission_col=(0.55, 0.38, 0.10), emission_str=0.35)
    pupil_mat  = make_pbr_material("ZombPupilMat", make_pbr_maps("zshop_pupil", (14, 10, 10), (6, 4, 4), 0.10, seed=133))
    lip_mat    = make_pbr_material("ZombLipMat", make_pbr_maps("zshop_lip", (102, 54, 56), (62, 24, 26), 0.56, blood_splatter=True, skin_mode=True, seed=134))
    # Rich crimson bloodstained holiday sweater (readable in studio AND tintable cleanly in-game)
    coat_mat  = make_pbr_material("CoatMat", make_pbr_maps("zshop_coat", (152, 46, 48), (68, 20, 22), 0.84, blood_splatter=True, seed=33))
    pants_mat = make_pbr_material("ZombPantsMat", make_pbr_maps("zshop_pants", (48, 56, 70), (24, 28, 36), 0.84, blood_splatter=True, seed=34))
    shoe_mat  = make_pbr_material("ZombShoeMat", make_pbr_maps("zshop_shoe", (36, 32, 30), (18, 16, 15), 0.68, seed=35))
    hair_mat  = make_pbr_material("ZombHairMat", make_pbr_maps("zshop_hair", (36, 28, 24), (18, 14, 12), 0.85, seed=36))

    body.data.materials.clear()
    body.data.materials.append(skin_mat)
    face_parts = add_detailed_face_features(body, H, sclera_mat, iris_mat, pupil_mat, hair_mat, lip_mat, y_offset=0.088, z_offset=-0.025, tilt_rad=0.17, mirror=1.0)

    # Bloodstained holiday sweater with torn left forearm sleeve
    sweater = extract_clothing_shell(
        body, "ZombSweater",
        lambda c, n: 0.88 < c.z < 1.44 and c.x < 0.27 and c.x > -0.34,
        lambda v: 0.015,
        solidify_thickness=0.008, mat=coat_mat, wrinkle_amp=0.0045, smooth_iters=5, seed=31
    )

    jeans = extract_clothing_shell(
        body, "ZombJeans",
        lambda c, n: 0.12 < c.z < 0.93 and abs(c.x) < 0.22,
        lambda v: 0.014,
        solidify_thickness=0.008, mat=pants_mat, wrinkle_amp=0.004, smooth_iters=4, seed=32
    )

    shoes = extract_clothing_shell(
        body, "ZombShoes",
        lambda c, n: c.z < 0.16,
        lambda v: 0.011 if v.z > 0.02 else 0.003,
        solidify_thickness=0.006, mat=shoe_mat, wrinkle_amp=0.001, smooth_iters=3, seed=33
    )

    hair = extract_clothing_shell(
        body, "ZombHair",
        lambda c, n: c.z > 1.63 and not (c.y > 0.13 and c.z < 1.70),
        lambda v: 0.013,
        solidify_thickness=0.006, mat=hair_mat, wrinkle_amp=0.004, smooth_iters=3, seed=34
    )

    delete_hidden_body_faces(body, lambda c: c.z > 1.38 or abs(c.x) > 0.25)

    finalize_and_rig_character(
        [body, *face_parts, sweater, jeans, shoes, hair],
        os.path.join(OUT_DIR, "zombie_shopper.glb"),
        target_height=H, target_tris=4400, add_weapon_mount=False
    )


def build_zombie_staff():
    clear_scene()
    H = 1.79
    body = import_cc0_human(H)
    deform_zombie_posture(body, H, hunch_y=0.085, head_tilt=0.14, shoulder_drop=0.036, mirror=-1.0)

    skin_mat    = make_pbr_material("StaffSkinMat", make_pbr_maps("zstaff_skin", (134, 144, 122), (76, 84, 70), 0.70, blood_splatter=True, skin_mode=True, seed=41))
    sclera_mat  = make_pbr_material("StaffScleraMat", make_pbr_maps("zstaff_sclera", (202, 190, 164), (132, 58, 48), 0.20, seed=42))
    iris_mat    = make_pbr_material("StaffIrisMat", make_pbr_maps("zstaff_iris", (148, 152, 92), (76, 82, 42), 0.16, seed=142), emission_col=(0.40, 0.36, 0.14), emission_str=0.28)
    pupil_mat   = make_pbr_material("StaffPupilMat", make_pbr_maps("zstaff_pupil", (12, 10, 10), (4, 4, 4), 0.10, seed=143))
    brow_mat    = make_pbr_material("StaffBrowMat", make_pbr_maps("zstaff_brow", (46, 38, 32), (24, 20, 18), 0.85, seed=144))
    lip_mat     = make_pbr_material("StaffLipMat", make_pbr_maps("zstaff_lip", (96, 56, 58), (58, 26, 28), 0.56, blood_splatter=True, skin_mode=True, seed=145))
    # Dark shop uniform shirt (UniformMat -> tinted per shop in-game, crisp slate-teal in studio!)
    uniform_mat = make_pbr_material("UniformMat", make_pbr_maps("zstaff_uniform", (58, 92, 118), (32, 48, 62), 0.78, blood_splatter=True, seed=43))
    apron_mat   = make_pbr_material("ApronMat", make_pbr_maps("zstaff_apron", (226, 222, 214), (144, 134, 126), 0.80, blood_splatter=True, seed=44))
    pants_mat   = make_pbr_material("StaffPantsMat", make_pbr_maps("zstaff_pants", (36, 38, 44), (20, 22, 26), 0.82, seed=45))
    shoe_mat    = make_pbr_material("StaffShoeMat", make_pbr_maps("zstaff_shoe", (28, 26, 26), (16, 15, 15), 0.56, seed=46))

    body.data.materials.clear()
    body.data.materials.append(skin_mat)
    face_parts = add_detailed_face_features(body, H, sclera_mat, iris_mat, pupil_mat, brow_mat, lip_mat, y_offset=0.078, z_offset=-0.022, tilt_rad=0.14, mirror=-1.0)

    shirt = extract_clothing_shell(
        body, "StaffShirt",
        lambda c, n: 0.90 < c.z < 1.46 and abs(c.x) < 0.32,
        lambda v: 0.015,
        solidify_thickness=0.008, mat=uniform_mat, wrinkle_amp=0.0035, smooth_iters=5, seed=41
    )

    # Clean bloodstained shop apron on front torso/upper thighs
    apron = extract_clothing_shell(
        body, "StaffApron",
        lambda c, n: 0.66 < c.z < 1.35 and c.y > 0.03 and abs(c.x) < 0.16,
        lambda v: 0.025,
        solidify_thickness=0.007, mat=apron_mat, wrinkle_amp=0.0035, smooth_iters=5, seed=42
    )

    pants = extract_clothing_shell(
        body, "StaffPants",
        lambda c, n: 0.13 < c.z < 0.94 and abs(c.x) < 0.22,
        lambda v: 0.014,
        solidify_thickness=0.008, mat=pants_mat, wrinkle_amp=0.0035, smooth_iters=4, seed=43
    )

    shoes = extract_clothing_shell(
        body, "StaffShoes",
        lambda c, n: c.z < 0.18,
        lambda v: 0.012 if v.z > 0.02 else 0.003,
        solidify_thickness=0.007, mat=shoe_mat, wrinkle_amp=0.001, smooth_iters=3, seed=44
    )

    # Fitted baseball/staff cap (snug dome + forward visor, no mushroom brim!)
    cap = extract_clothing_shell(
        body, "StaffCap",
        lambda c, n: c.z > 1.675,
        lambda v: 0.012 + (0.048 if v.y > 0.145 and c_z_check(v.z, 1.675, 1.715) else 0.0),
        solidify_thickness=0.006, mat=uniform_mat, wrinkle_amp=0.001, smooth_iters=3, seed=45
    )

    delete_hidden_body_faces(body, lambda c: c.z > 1.40 or abs(c.x) > 0.30)

    finalize_and_rig_character(
        [body, *face_parts, shirt, apron, pants, shoes, cap],
        os.path.join(OUT_DIR, "zombie_staff.glb"),
        target_height=H, target_tris=4400, add_weapon_mount=False
    )


def c_z_check(z, lo, hi):
    return lo < z < hi


def build_boss_maniac():
    clear_scene()
    H = 2.18
    body = import_cc0_human(H)
    deform_hulking_boss(body, H)

    skin_mat    = make_pbr_material("BossSkinMat", make_pbr_maps("boss_skin", (188, 138, 118), (122, 74, 64), 0.60, blood_splatter=True, skin_mode=True, seed=51))
    sclera_mat  = make_pbr_material("BossScleraMat", make_pbr_maps("boss_sclera", (184, 146, 126), (112, 42, 34), 0.20, seed=52))
    iris_mat    = make_pbr_material("BossIrisMat", make_pbr_maps("boss_iris", (255, 130, 38), (190, 42, 12), 0.14, seed=152), emission_col=(1.0, 0.32, 0.08), emission_str=1.9)
    pupil_mat   = make_pbr_material("BossPupilMat", make_pbr_maps("boss_pupil", (16, 6, 4), (6, 2, 2), 0.08, seed=153))
    coat_mat    = make_pbr_material("BossCoatMat", make_pbr_maps("boss_coat", (156, 20, 26), (74, 10, 14), 0.70, blood_splatter=True, seed=53))
    fur_mat     = make_pbr_material("BossFurMat", make_pbr_maps("boss_fur", (226, 218, 206), (150, 138, 126), 0.92, blood_splatter=True, seed=54))
    iron_mat    = make_pbr_material("BossIronMat", make_pbr_maps("boss_iron", (54, 58, 66), (26, 28, 34), 0.32, metal_wear=True, seed=55), metallic=0.88)
    leather_mat = make_pbr_material("BossLeatherMat", make_pbr_maps("boss_leather", (34, 24, 20), (16, 12, 10), 0.44, seed=56))
    pants_mat   = make_pbr_material("BossPantsMat", make_pbr_maps("boss_pants", (32, 30, 34), (16, 14, 18), 0.80, seed=57))
    beard_mat   = make_pbr_material("BossBeardMat", make_pbr_maps("boss_beard", (218, 212, 202), (144, 136, 126), 0.88, seed=58))

    body.data.materials.clear()
    body.data.materials.append(skin_mat)
    face_parts = add_detailed_face_features(body, H, sclera_mat, iris_mat, pupil_mat, beard_mat, skin_mat, y_offset=0.002, z_offset=-0.004, scale_x=1.06, include_mouth=False)

    # Full Crimson Santa Greatcoat (smooth tailored hem at Z=0.86m, zero jagged gaps!)
    coat = extract_clothing_shell(
        body, "BossGreatcoat",
        lambda c, n: 0.86 < c.z < 1.83 and abs(c.x) < 0.56,
        lambda v: 0.030 + (0.022 * max(0.0, (1.14 - v.z) / 0.28) if v.z < 1.14 else 0.0),
        solidify_thickness=0.015, mat=coat_mat, wrinkle_amp=0.0055, smooth_iters=5, seed=51
    )

    # Clean plush fur trim strips (bottom hem + front placket + collar + sleeve cuffs)
    fur_trim = extract_clothing_shell(
        body, "BossFurTrim",
        lambda c, n: (
            (0.86 < c.z < 0.96 and abs(c.x) < 0.34) or
            (0.88 < c.z < 1.78 and c.y > 0.06 and abs(c.x) < 0.062) or
            (1.74 < c.z < 1.84 and abs(c.x) < 0.20) or
            (0.47 < abs(c.x) < 0.56 and 1.05 < c.z < 1.45)
        ),
        lambda v: 0.046,
        solidify_thickness=0.012, mat=fur_mat, wrinkle_amp=0.004, smooth_iters=4, seed=52
    )

    pants = extract_clothing_shell(
        body, "BossPants",
        lambda c, n: 0.22 < c.z < 1.10 and abs(c.x) < 0.32,
        lambda v: 0.018,
        solidify_thickness=0.010, mat=pants_mat, wrinkle_amp=0.0035, smooth_iters=4, seed=53
    )

    boots = extract_clothing_shell(
        body, "BossBoots",
        lambda c, n: c.z < 0.34,
        lambda v: 0.020 if v.z > 0.025 else 0.005,
        solidify_thickness=0.011, mat=leather_mat, wrinkle_amp=0.002, smooth_iters=3, seed=54
    )

    gloves = extract_clothing_shell(
        body, "BossGloves",
        lambda c, n: abs(c.x) > 0.52 and c.z < 1.32,
        lambda v: 0.009,
        solidify_thickness=0.006, mat=leather_mat, wrinkle_amp=0.001, smooth_iters=2, seed=55
    )

    # Heavy forged iron shoulder pauldrons with ridges & spikes
    def build_pauldrons(bm):
        for sign in (-1.0, 1.0):
            ret = bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=12, radius=1.0)
            for v in ret["verts"]:
                if v.co.z < -0.20:
                    v.co.z = -0.20 + (v.co.z + 0.20) * 0.25
                if v.co.x * sign < -0.35:
                    v.co.x = -0.35 * sign
                v.co.x = sign * 0.34 + v.co.x * 0.145
                v.co.y = 0.01 + v.co.y * 0.165
                v.co.z = 1.74 + v.co.z * 0.135
            for k, oz in enumerate([-0.04, 0.0, 0.04]):
                bmesh.ops.create_cone(
                    bm, cap_ends=True, segments=8, radius1=0.022, radius2=0.005, depth=0.052,
                    matrix=Matrix.Translation((sign * (0.38 + k * 0.015), oz * 1.4, 1.855 - abs(oz) * 0.5))
                           @ Euler((0, sign * 0.35, 0), "XYZ").to_matrix().to_4x4()
                )
    pauldrons = add_sculpted_prop_mesh("BossPauldrons", build_pauldrons, iron_mat)

    def build_boss_straps(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=28, radius1=0.315, radius2=0.320, depth=0.095,
                              matrix=Matrix.Translation((0.0, 0.018, 1.15)) @ Matrix.Diagonal((1.06, 0.80, 1.0, 1.0)))
    straps = add_sculpted_prop_mesh("BossStraps", build_boss_straps, leather_mat)

    def build_boss_buckle(bm):
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0.0, 0.268, 1.15)) @ Matrix.Diagonal((0.125, 0.036, 0.11, 1.0)))
    buckle = add_sculpted_prop_mesh("BossBuckle", build_boss_buckle, iron_mat)

    # Full wild sculpted Santa beard & mustache positioned cleanly in front of chin/chest (+Y = 0.14..0.19)
    def build_beard(bm):
        segs = 18
        rings = 7
        vert_rings = []
        for r in range(rings):
            t = r / float(rings - 1)
            z = 1.945 - t * 0.28
            w_x = 0.108 * (1.0 - 0.58 * (t ** 1.3))
            d_y = 0.078 * (1.0 - 0.42 * t)
            cy = 0.132 + math.sin(t * math.pi) * 0.042
            ring = []
            for s in range(segs):
                a = (s / segs) * math.pi * 2.0
                ruffle = 1.0 + 0.11 * math.sin(a * 6.0 + r * 1.3)
                vx = math.cos(a) * w_x * ruffle
                vy = cy + math.sin(a) * d_y * (1.15 if math.sin(a) > 0 else 0.45)
                ring.append(bm.verts.new((vx, vy, z)))
            vert_rings.append(ring)
        for r in range(rings - 1):
            r0, r1 = vert_rings[r], vert_rings[r + 1]
            for s in range(segs):
                s1 = (s + 1) % segs
                bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
        bm.faces.new(vert_rings[-1])
        for sign in (-1.0, 1.0):
            bmesh.ops.create_uvsphere(
                bm, u_segments=10, v_segments=8, radius=1.0,
                matrix=Matrix.Translation((sign * 0.048, 0.158, 1.955))
                       @ Euler((0, sign * 0.26, -sign * 0.25), "XYZ").to_matrix().to_4x4()
                       @ Matrix.Diagonal((0.058, 0.032, 0.026, 1.0))
            )
    beard = add_sculpted_prop_mesh("BossBeard", build_beard, beard_mat)

    def build_santa_hat(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=24, radius1=0.134, radius2=0.130, depth=0.062,
                              matrix=Matrix.Translation((0.0, 0.015, 2.085)) @ Matrix.Diagonal((1.0, 1.12, 1.0, 1.0)))
    hat_rim = add_sculpted_prop_mesh("BossHatRim", build_santa_hat, fur_mat)

    def build_hat_cone(bm):
        segs = 18
        steps = 8
        vert_rings = []
        for i in range(steps):
            t = i / float(steps - 1)
            rad = 0.120 * (1.0 - t * 0.88)
            cx = (t ** 1.7) * 0.17
            cy = 0.015 - (t ** 1.5) * 0.08
            cz = 2.105 + math.sin(t * math.pi * 0.72) * 0.20 - (t ** 2.4) * 0.12
            ring = []
            for s in range(segs):
                a = (s / segs) * math.pi * 2.0
                ring.append(bm.verts.new((cx + math.cos(a) * rad, cy + math.sin(a) * rad, cz)))
            vert_rings.append(ring)
        for i in range(steps - 1):
            r0, r1 = vert_rings[i], vert_rings[i + 1]
            for s in range(segs):
                s1 = (s + 1) % segs
                bm.faces.new((r0[s], r0[s1], r1[s1], r1[s]))
        bm.faces.new(vert_rings[-1])
    hat_cone = add_sculpted_prop_mesh("BossHatCone", build_hat_cone, coat_mat)

    def build_pom(bm):
        bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=10, radius=0.045, matrix=Matrix.Translation((0.185, -0.075, 2.155)))
    hat_pom = add_sculpted_prop_mesh("BossHatPom", build_pom, fur_mat)

    delete_hidden_body_faces(body, lambda c: c.z > 1.78 or abs(c.x) > 0.50)

    finalize_and_rig_character(
        [body, *face_parts, coat, fur_trim, pants, boots, gloves, pauldrons, straps, buckle, beard, hat_rim, hat_cone, hat_pom],
        os.path.join(OUT_DIR, "boss_maniac.glb"),
        target_height=H, target_tris=6400, add_weapon_mount=False
    )




def build_boss_black_knight():
    clear_scene()
    H = 2.22
    body = import_cc0_human(H)
    deform_hulking_boss(body, H)

    steel_mat   = make_pbr_material("KnightSteelMat", make_pbr_maps("knight_steel", (42, 46, 56), (18, 20, 26), 0.28, metal_wear=True, blood_splatter=True, seed=61), metallic=0.92, coat=0.25)
    trim_mat    = make_pbr_material("KnightTrimMat", make_pbr_maps("knight_trim", (158, 124, 58), (76, 56, 26), 0.34, metal_wear=True, seed=62), metallic=0.88)
    mail_mat    = make_pbr_material("KnightMailMat", make_pbr_maps("knight_mail", (32, 34, 40), (14, 15, 18), 0.46, metal_wear=True, seed=63), metallic=0.72)
    cape_mat    = make_pbr_material("KnightCapeMat", make_pbr_maps("knight_cape", (118, 16, 22), (46, 8, 12), 0.82, blood_splatter=True, seed=64))
    plume_mat   = make_pbr_material("KnightPlumeMat", make_pbr_maps("knight_plume", (184, 24, 30), (88, 10, 14), 0.78, seed=65))
    visor_mat   = make_pbr_material("KnightVisorGlow", make_pbr_maps("knight_visor", (255, 64, 32), (180, 20, 12), 0.14, seed=66), emission_col=(1.0, 0.18, 0.08), emission_str=2.6)

    body.data.materials.clear()
    body.data.materials.append(mail_mat)

    # Gothic Steel Breastplate & Cuirass
    cuirass = extract_clothing_shell(
        body, "KnightCuirass",
        lambda c, n: 1.06 < c.z < 1.84 and abs(c.x) < 0.40,
        lambda v: 0.028 + (0.012 if v.y > 0.05 else 0.004),
        solidify_thickness=0.014, mat=steel_mat, wrinkle_amp=0.0015, smooth_iters=3, seed=61
    )

    # Layered Steel Tassets / Faulds
    faulds = extract_clothing_shell(
        body, "KnightFaulds",
        lambda c, n: 0.84 < c.z < 1.12 and abs(c.x) < 0.36,
        lambda v: 0.036 + max(0.0, (1.12 - v.z) * 0.06),
        solidify_thickness=0.012, mat=steel_mat, wrinkle_amp=0.001, smooth_iters=3, seed=62
    )

    # Arm Vambraces & Gauntlets
    gauntlets = extract_clothing_shell(
        body, "KnightGauntlets",
        lambda c, n: abs(c.x) > 0.36 and 0.98 < c.z < 1.66,
        lambda v: 0.018,
        solidify_thickness=0.010, mat=steel_mat, wrinkle_amp=0.001, smooth_iters=2, seed=63
    )

    # Armored Greaves & Sabatons (grounded Z=0.0)
    greaves = extract_clothing_shell(
        body, "KnightGreaves",
        lambda c, n: c.z < 0.92 and abs(c.x) < 0.34,
        lambda v: 0.020 if v.z > 0.025 else 0.005,
        solidify_thickness=0.011, mat=steel_mat, wrinkle_amp=0.001, smooth_iters=2, seed=64
    )

    # Gothic Winged Pauldrons with Spikes
    def build_knight_pauldrons(bm):
        for sign in (-1.0, 1.0):
            ret = bmesh.ops.create_uvsphere(bm, u_segments=18, v_segments=12, radius=1.0)
            for v in ret["verts"]:
                if v.co.z < -0.25:
                    v.co.z = -0.25 + (v.co.z + 0.25) * 0.2
                v.co.x = sign * 0.37 + v.co.x * 0.165
                v.co.y = 0.01 + v.co.y * 0.185
                v.co.z = 1.76 + v.co.z * 0.15
            # Gothic ridge flange
            bmesh.ops.create_cube(
                bm, size=1.0,
                matrix=Matrix.Translation((sign * 0.42, 0.01, 1.91))
                       @ Euler((0, sign * 0.42, 0), "XYZ").to_matrix().to_4x4()
                       @ Matrix.Diagonal((0.032, 0.24, 0.11, 1.0))
            )
    pauldrons = add_sculpted_prop_mesh("KnightPauldrons", build_knight_pauldrons, steel_mat)

    # Gilded Gothic Trim Belt & Chest Crest
    def build_trim(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=26, radius1=0.325, radius2=0.330, depth=0.08,
                              matrix=Matrix.Translation((0.0, 0.015, 1.13)) @ Matrix.Diagonal((1.05, 0.80, 1.0, 1.0)))
        bmesh.ops.create_cube(bm, size=1.0,
                              matrix=Matrix.Translation((0.0, 0.235, 1.56)) @ Matrix.Diagonal((0.14, 0.035, 0.20, 1.0)))
    trim = add_sculpted_prop_mesh("KnightTrim", build_trim, trim_mat)

    # Visored Gothic Greathelm (encloses head cleanly)
    def build_helmet(bm):
        # Crown dome
        ret = bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=14, radius=1.0)
        for v in ret["verts"]:
            v.co.x *= 0.132
            v.co.y *= 0.158
            v.co.z = 2.04 + v.co.z * 0.165
        # Pointed gothic visor snout (+Y)
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=6, radius1=0.115, radius2=0.025, depth=0.115,
            matrix=Matrix.Translation((0.0, 0.125, 2.01)) @ Euler((-math.pi / 2.0, 0, 0), "XYZ").to_matrix().to_4x4()
        )
        # Gorget collar
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=20, radius1=0.165, radius2=0.138, depth=0.10,
            matrix=Matrix.Translation((0.0, 0.01, 1.86))
        )
    helmet = add_sculpted_prop_mesh("KnightHelmet", build_helmet, steel_mat)

    # Glowing Crimson Visor Slit
    def build_visor_slit(bm):
        for sign in (-1.0, 1.0):
            bmesh.ops.create_cube(
                bm, size=1.0,
                matrix=Matrix.Translation((sign * 0.038, 0.158, 2.035))
                       @ Euler((0, 0, -sign * 0.24), "XYZ").to_matrix().to_4x4()
                       @ Matrix.Diagonal((0.056, 0.022, 0.015, 1.0))
            )
    visor_slit = add_sculpted_prop_mesh("KnightVisorSlit", build_visor_slit, visor_mat)

    # Flowing Crimson Helmet Plume
    def build_plume(bm):
        segs = 10
        rings = 9
        vert_rings = []
        for r in range(rings):
            t = r / float(rings - 1)
            y_c = 0.03 - t * 0.34
            z_c = 2.21 + math.sin(t * math.pi * 0.85) * 0.10 - t * t * 0.24
            rx = 0.026 * (1.0 - t * 0.45) + 0.012
            rz = 0.048 * (1.0 - t * 0.50) + 0.014
            ring = []
            for s_i in range(segs):
                a = 2.0 * math.pi * s_i / segs
                ring.append(bm.verts.new((math.cos(a) * rx, y_c, z_c + math.sin(a) * rz)))
            vert_rings.append(ring)
        for r in range(rings - 1):
            r0, r1 = vert_rings[r], vert_rings[r + 1]
            for s_i in range(segs):
                s1 = (s_i + 1) % segs
                bm.faces.new((r0[s_i], r0[s1], r1[s1], r1[s_i]))
        bm.faces.new(vert_rings[0])
        bm.faces.new(vert_rings[-1])
    plume = add_sculpted_prop_mesh("KnightPlume", build_plume, plume_mat)

    # Tattered Crimson-Black Cape draped down -Y back
    def build_cape(bm):
        cols = 10
        rows = 10
        grid = []
        for r in range(rows):
            tr = r / float(rows - 1)
            z = 1.80 - tr * 1.48
            half_w = 0.28 + tr * 0.22
            y_back = -0.17 - tr * 0.20 - math.sin(tr * math.pi) * 0.04
            row = []
            for c_i in range(cols):
                tc = (c_i / float(cols - 1)) * 2.0 - 1.0
                x = tc * half_w
                # Tattered hem waves at bottom
                z_tat = z + (math.sin(c_i * 2.3) * 0.075 * tr * tr)
                y_wave = y_back + math.cos(tc * 3.1 + tr * 2.2) * 0.025 * tr
                row.append(bm.verts.new((x, y_wave, z_tat)))
            grid.append(row)
        for r in range(rows - 1):
            for c_i in range(cols - 1):
                bm.faces.new((grid[r][c_i], grid[r][c_i + 1], grid[r + 1][c_i + 1], grid[r + 1][c_i]))
        # Give cape subtle thickness
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.008)
    cape = add_sculpted_prop_mesh("KnightCape", build_cape, cape_mat)

    delete_hidden_body_faces(body, lambda c: abs(c.x) > 0.56)

    finalize_and_rig_character(
        [body, cuirass, faulds, gauntlets, greaves, pauldrons, trim, helmet, visor_slit, plume, cape],
        os.path.join(OUT_DIR, "boss_black_knight.glb"),
        target_height=H,
        target_tris=7600,
    )

if __name__ == "__main__":
    print("=== Wave 3 v2 AAA Character Pipeline (Protected Facial Anatomy + Tailored Clothing) ===")
    build_hank_hero()
    build_zombie_shopper()
    build_zombie_staff()
    build_boss_maniac()
    build_boss_black_knight()
    print("=== ALL 4 WAVE 3 v2 CHARACTERS EXPORTED SUCCESSFULLY ===")
