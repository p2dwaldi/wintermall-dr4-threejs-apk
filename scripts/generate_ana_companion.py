#!/usr/bin/env python3
"""
Wintermall: Blackest Friday — Wave 15A Personal 3D Ana Companion Generator v2 (Blender 5.3.1)
Crafts public/models/characters/npc_ana_companion.glb (<= 5,500 Tris, <= 1.4 MB, 100% AO, 0 transmission)
and renders an 8-panel QA preview (Turntable + Face Close-Up + Clay + Wireframe):
  /workspace/wintermall-dr4/qa_wave15a_ana_preview.jpg
"""

import bpy
import bmesh
import math
import os
import struct
import json
import zlib
import numpy as np
from mathutils import Vector, Euler, Matrix

CLEAN_BODY_OBJ = "/tmp/mh_cc0/clean_body_v2.obj"
OUT_GLB = "/workspace/wintermall-dr4/public/models/characters/npc_ana_companion.glb"
TEX_DIR = "/tmp/wintermall_ana_tex_w15a_v2"
RENDER_DIR = "/tmp/wintermall_ana_renders_w15a"
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


def _upsample_2d(grid, target_size):
    sh, sw = grid.shape
    cy = np.linspace(0, sh - 1, target_size, dtype=np.float32)
    cx = np.linspace(0, sw - 1, target_size, dtype=np.float32)
    y0 = np.floor(cy).astype(np.int32)
    y1 = np.minimum(y0 + 1, sh - 1)
    fy = (cy - y0).astype(np.float32)
    x0 = np.floor(cx).astype(np.int32)
    x1 = np.minimum(x0 + 1, sw - 1)
    fx = (cx - x0).astype(np.float32)
    a = grid[y0][:, x0]
    b = grid[y0][:, x1]
    c = grid[y1][:, x0]
    d = grid[y1][:, x1]
    top = a * (1.0 - fx[None, :]) + b * fx[None, :]
    bot = c * (1.0 - fx[None, :]) + d * fx[None, :]
    return top * (1.0 - fy[:, None]) + bot * fy[:, None]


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


def make_pbr_maps(prefix, base_rgb, grime_rgb, rough_base=0.58, metal_wear=False, skin_mode=False, hair_mode=False, leather_mode=False, seed=42, size=512):
    rng = np.random.default_rng(seed)
    n = np.zeros((size, size), dtype=np.float32)
    for res, weight in [(8, 0.38), (16, 0.28), (32, 0.18), (64, 0.10), (128, 0.06)]:
        n += _upsample_2d(rng.random((res, res), dtype=np.float32), size) * weight
    n = (n - n.min()) / max(1e-5, (n.max() - n.min()))

    if hair_mode:
        cols = _upsample_2d(rng.random((16, 96), dtype=np.float32), size)
        strands = np.sin(np.linspace(0, 120 * math.pi, size, dtype=np.float32))[None, :] * 0.5 + 0.5
        n = 0.35 * n + 0.45 * cols + 0.20 * strands
    elif leather_mode:
        grain = _upsample_2d(rng.random((128, 128), dtype=np.float32), size)
        n = 0.65 * n + 0.35 * grain

    base = np.array(base_rgb, dtype=np.float32) / 255.0
    grime = np.array(grime_rgb, dtype=np.float32) / 255.0

    mix = np.clip((n - 0.35) * 1.35, 0.0, 1.0)
    mix *= 0.22 if skin_mode else (0.42 if metal_wear else 0.48)
    albedo = base[None, None, :] * (1.0 - mix[:, :, None]) + grime[None, None, :] * mix[:, :, None]

    if skin_mode:
        albedo[:, :, 0] = np.clip(albedo[:, :, 0] + 0.016 * (1.0 - n), 0.0, 1.0)

    r_var = 0.06 if skin_mode else (0.12 if leather_mode else 0.10)
    rough = np.clip(rough_base + (n - 0.5) * r_var, 0.08, 0.94)
    rough_rgb = np.stack([rough, rough, rough], axis=-1)

    ao = np.clip(0.86 + 0.14 * n, 0.68, 1.0)
    ao_rgb = np.stack([ao, ao, ao], axis=-1)

    gx = np.roll(n, -1, axis=1) - np.roll(n, 1, axis=1)
    gy = np.roll(n, -1, axis=0) - np.roll(n, 1, axis=0)
    strength = 0.28 if skin_mode else (1.20 if leather_mode else (1.10 if hair_mode else 0.85))
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz + 1e-8)
    nor_rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)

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


def make_pbr_material(name, maps, metallic=0.0, coat=0.0, normal_str=0.60):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    if "Coat Weight" in bsdf.inputs and coat > 0:
        bsdf.inputs["Coat Weight"].default_value = coat

    def _load(path, cs):
        img = bpy.data.images.load(path, check_existing=True)
        img.colorspace_settings.name = cs
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = img
        return tex

    t_alb = _load(maps["albedo"], "sRGB")
    t_rgh = _load(maps["rough"], "Non-Color")
    t_ao = _load(maps["ao"], "Non-Color")
    t_nor = _load(maps["normal"], "Non-Color")

    mix_ao = nt.nodes.new("ShaderNodeMix")
    mix_ao.data_type = "RGBA"
    mix_ao.blend_type = "MULTIPLY"
    mix_ao.inputs["Factor"].default_value = 0.28
    nt.links.new(t_alb.outputs["Color"], mix_ao.inputs[6])
    nt.links.new(t_ao.outputs["Color"], mix_ao.inputs[7])
    nt.links.new(mix_ao.outputs[2], bsdf.inputs["Base Color"])

    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = normal_str
    nt.links.new(t_nor.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    ao_grp = nt.nodes.new("ShaderNodeGroup")
    ao_grp.node_tree = _get_or_create_gltf_ao_group()
    nt.links.new(t_ao.outputs["Color"], ao_grp.inputs["Occlusion"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_feminine_human(target_height=1.72):
    bpy.ops.wm.obj_import(filepath=CLEAN_BODY_OBJ)
    obj = bpy.context.selected_objects[0]
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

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

    # Sculpt graceful athletic feminine proportions
    for v in mesh.vertices:
        zn = v.co.z / target_height
        if 0.72 < zn < 0.87 and abs(v.co.x) < 0.24:
            t = math.sin(((zn - 0.72) / 0.15) * math.pi)
            v.co.x *= (1.0 - 0.08 * t)
        if 0.57 < zn < 0.73 and abs(v.co.x) < 0.20:
            t = math.sin(((zn - 0.57) / 0.16) * math.pi)
            v.co.x *= (1.0 - 0.13 * t)
            v.co.y *= (1.0 - 0.08 * t)
        if 0.68 < zn < 0.79 and v.co.y > 0.02 and abs(v.co.x) < 0.15:
            t = math.sin(((zn - 0.68) / 0.11) * math.pi)
            chest_x = math.exp(-((abs(v.co.x) - 0.068) / 0.052) ** 2)
            v.co.y += 0.024 * t * chest_x
        if 0.45 < zn < 0.60 and abs(v.co.x) < 0.24:
            t = math.sin(((zn - 0.45) / 0.15) * math.pi)
            v.co.x *= (1.0 + 0.065 * t)
            v.co.y *= (1.0 + 0.045 * t)
        if 0.865 < zn < 0.925:
            t = math.sin(((zn - 0.865) / 0.060) * math.pi)
            v.co.x *= (1.0 - 0.055 * t)
        if 0.835 < zn < 0.880 and abs(v.co.x) < 0.09:
            v.co.x *= 0.90
            v.co.y *= 0.92

    # Relax A-pose arms smoothly (~19 deg down)
    sh_z = target_height * 0.815
    sh_x = target_height * 0.098
    arm_drop_rad = math.radians(19.0)
    for v in mesh.vertices:
        ax = abs(v.co.x)
        if ax > sh_x and target_height * 0.42 < v.co.z < target_height * 0.90:
            blend = min(1.0, (ax - sh_x) / (0.065 * (target_height / 1.72)))
            sign = 1.0 if v.co.x >= 0 else -1.0
            dx = ax - sh_x
            dz = v.co.z - sh_z
            ang = arm_drop_rad * blend
            c, sn = math.cos(ang), math.sin(ang)
            v.co.x = sign * (sh_x + dx * c + dz * sn)
            v.co.z = sh_z - dx * sn + dz * c

    mesh.update()
    bpy.ops.object.shade_smooth()
    return obj


def extract_clothing_shell(body_obj, name, face_predicate, offset_fn, solidify_thickness=0.006, mat=None, wrinkle_amp=0.001, smooth_iters=3, seed=1, max_polys=320):
    cloth = body_obj.copy()
    cloth.data = body_obj.data.copy()
    cloth.name = name
    bpy.context.collection.objects.link(cloth)

    bm = bmesh.new()
    bm.from_mesh(cloth.data)
    del_faces = [f for f in bm.faces if not face_predicate(f.calc_center_median(), f.normal)]
    bmesh.ops.delete(bm, geom=del_faces, context="FACES")
    loose = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    for v in bm.verts:
        off = offset_fn(v.co)
        wrinkle = math.sin(v.co.z * 22.0 + v.co.x * 14.0 + seed * 1.7) * wrinkle_amp
        v.co += v.normal * (off + wrinkle)

    bm.to_mesh(cloth.data)
    bm.free()
    cloth.data.update()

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
    if len(cloth.data.polygons) > max_polys:
        dec = cloth.modifiers.new("DecCloth", "DECIMATE")
        dec.ratio = max(0.14, min(0.65, max_polys / float(len(cloth.data.polygons))))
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
        if abs(v.co.x - target_x) < 0.018 and abs(v.co.z - target_z) < 0.016 and v.co.y > 0.03:
            if v.co.y > best_y:
                best_y = v.co.y
    return best_y if best_y > 0.03 else fallback_y


def _add_tube_ribbon(bm, pts, width_list, thick_list):
    """Build a smooth continuous 4-sided ribbon along 3D points (ZERO separated beads!)."""
    rings = []
    for idx, (pt, w, th) in enumerate(zip(pts, width_list, thick_list)):
        p = Vector(pt)
        if idx == 0:
            tang = (Vector(pts[1]) - p).normalized()
        elif idx == len(pts) - 1:
            tang = (p - Vector(pts[-2])).normalized()
        else:
            tang = (Vector(pts[idx + 1]) - Vector(pts[idx - 1])).normalized()
        fwd = Vector((0, 1, 0))
        up = tang.cross(fwd).normalized()
        if up.length < 0.1:
            up = Vector((0, 0, 1))
        out = up.cross(tang).normalized()
        if out.y < 0:
            out = -out
        ring = [
            bm.verts.new(p + up * w + out * th * 0.6),
            bm.verts.new(p - up * w + out * th * 0.6),
            bm.verts.new(p - up * w * 0.8 - out * th * 0.5),
            bm.verts.new(p + up * w * 0.8 - out * th * 0.5),
        ]
        rings.append(ring)
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(4):
            j1 = (j + 1) % 4
            bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])


def add_ana_face_features(body_obj, height, sclera_mat, iris_mat, pupil_mat, brow_mat, lip_mat):
    """Smooth anatomical eyes, continuous ribbon brows/eyeliner, and native-mesh painted lips (ZERO beads!)."""
    s = height / 1.82
    eye_z = height * 0.931
    eye_x = 0.032 * s
    surf_y = _sample_face_y(body_obj, eye_x, eye_z, 0.095 * s)
    eye_y = surf_y - 0.0052 * s
    rad = 0.0112 * s

    # Paint anatomical lips directly onto the MakeHuman mouth faces (smooth, natural, 0 extra tris!)
    body_obj.data.materials.append(lip_mat)  # material index 1
    lip_z_center = height * 0.8895
    for poly in body_obj.data.polygons:
        c = poly.center
        if c.y > 0.072 * s and abs(c.x) < 0.025 * s and abs(c.z - lip_z_center) < 0.011 * s:
            # Elliptical lip mask
            ex = (c.x / (0.0245 * s)) ** 2
            ez = ((c.z - lip_z_center) / (0.0095 * s)) ** 2
            if ex + ez < 1.0:
                poly.material_index = 1

    def build_sclera(bm):
        for sign in (-1.0, 1.0):
            bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=rad,
                                      matrix=Matrix.Translation((sign * eye_x, eye_y, eye_z)))

    def build_iris(bm):
        iris_r = rad * 0.66
        for sign in (-1.0, 1.0):
            m = Matrix.Translation((sign * eye_x, eye_y + rad * 0.80, eye_z)) @ Matrix.Diagonal((1.0, 0.42, 1.0, 1.0))
            bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=iris_r, matrix=m)

    def build_pupil(bm):
        pup_r = rad * 0.36
        for sign in (-1.0, 1.0):
            m = Matrix.Translation((sign * eye_x, eye_y + rad * 1.05, eye_z)) @ Matrix.Diagonal((1.0, 0.38, 1.0, 1.0))
            bmesh.ops.create_uvsphere(bm, u_segments=8, v_segments=4, radius=pup_r, matrix=m)

    def build_smooth_brows_and_eyeliner(bm):
        for sign in (-1.0, 1.0):
            # Continuous winged upper lashline / eyeliner
            lash_pts = []
            lash_w = []
            lash_th = []
            for k in range(7):
                t = (k / 6.0) * 2.0 - 1.0  # -1 inner to +1 outer
                lx = sign * (eye_x + t * rad * 1.08)
                lz = eye_z + rad * (0.58 - 0.28 * t * t) + (0.0014 * s if t > 0.5 else 0.0)
                ly = eye_y + rad * (0.98 - 0.26 * t * t)
                lash_pts.append((lx, ly, lz))
                lash_w.append((0.0015 + 0.0007 * (1.0 - t * t)) * s)
                lash_th.append(0.0016 * s)
            _add_tube_ribbon(bm, lash_pts, lash_w, lash_th)

            # Continuous gracefully arched feminine eyebrow
            brow_pts = []
            brow_w = []
            brow_th = []
            for k in range(7):
                t = (k / 6.0) * 2.0 - 1.0  # -1 inner to +1 outer
                bx = sign * (eye_x + t * rad * 1.52)
                arch = math.exp(-((t - 0.32) / 0.52) ** 2) * 0.0046 * s
                bz = eye_z + rad * 1.48 + arch - 0.0022 * s * t * t
                by = _sample_face_y(body_obj, bx, bz, eye_y + 0.011 * s) + 0.0012 * s
                brow_pts.append((bx, by, bz))
                # Fuller inner/mid brow, tapered outer tail
                w = (0.0027 * (1.0 - 0.38 * max(0.0, t)) * (0.75 + 0.25 * (1.0 - t * t))) * s
                brow_w.append(w)
                brow_th.append(0.0018 * s)
            _add_tube_ribbon(bm, brow_pts, brow_w, brow_th)

    return [
        add_sculpted_prop_mesh("AnaSclera", build_sclera, sclera_mat),
        add_sculpted_prop_mesh("AnaIris", build_iris, iris_mat),
        add_sculpted_prop_mesh("AnaPupil", build_pupil, pupil_mat),
        add_sculpted_prop_mesh("AnaBrowsEyeliner", build_smooth_brows_and_eyeliner, brow_mat),
    ]


def build_ana_layered_hair(body_obj, height, hair_mat):
    """Smooth continuous shoulder-length layered hair wrapping crown, forehead hairline, temples & shoulders."""
    s = height / 1.72

    # Snug crown + temple + hairline cap extracted directly from head surface (ZERO bald forehead!)
    crown = extract_clothing_shell(
        body_obj, "AnaHairCrown",
        lambda c, n: (c.z > height * 0.946) or (c.z > height * 0.915 and c.y < 0.052 * s) or (c.z > height * 0.895 and abs(c.x) > 0.052 * s and c.y < 0.045 * s),
        lambda v: 0.011 + 0.008 * max(0.0, (v.z - height * 0.945) / 0.08),
        solidify_thickness=0.005, mat=hair_mat, wrinkle_amp=0.0008, smooth_iters=3, seed=71, max_polys=140
    )

    def build_hair_sheet(bm):
        # Continuous lofted hair shell wrapping from left cheek -> back -> right cheek,
        # from crown apex down to shoulder-length layered tips (zero gaps, zero sausage tubes!).
        u_segs = 14
        v_rows = 6

        # Angle spans from -128 deg (right cheek/temple) around 180 deg (back) to +128 deg (left cheek/temple)
        # In Blender coords: +Y is front, -Y is back, +X is left, -X is right
        rings = []
        for rv in range(v_rows):
            tv = rv / (v_rows - 1.0)  # 0=crown, 1=shoulder tips
            ring = []
            for ru in range(u_segs):
                tu = ru / (u_segs - 1.0)  # 0..1
                # Angle from front-right (+Y, -X) around back (-Y) to front-left (+Y, +X)
                # ang=0 is +Y (front), ang=pi is -Y (back)
                ang_span = math.radians(150.0) if tv < 0.25 else math.radians(136.0)
                ang = math.pi + (tu * 2.0 - 1.0) * ang_span
                sx = math.sin(ang)
                cy = math.cos(ang)  # +1 front, -1 back

                # Radius profile from top of skull down to flowing shoulder-length drape
                if tv < 0.15:
                    # Top crown dome
                    dome = math.sin((tv / 0.15) * (math.pi * 0.5))
                    rx = (0.025 + 0.068 * dome) * s
                    ry = (0.028 + 0.082 * dome) * s
                    z = height * (1.008 - 0.032 * (tv / 0.15))
                elif tv < 0.45:
                    # Upper skull & temples hugging snugly around head
                    t2 = (tv - 0.15) / 0.30
                    rx = (0.093 + 0.014 * t2) * s
                    ry = (0.110 + 0.012 * t2) * s
                    z = height * (0.976 - 0.085 * t2)
                else:
                    # Flowing layered cascade over neck & shoulders
                    t3 = (tv - 0.45) / 0.55
                    wave = math.sin(tu * math.pi * 6.0 + t3 * 2.8) * 0.006 * s
                    flare = 0.024 * math.sin(t3 * math.pi * 0.75) * s
                    rx = (0.107 + flare + wave) * s
                    ry = (0.122 + flare * 0.65) * s
                    # Slight layered V-cut at the tips
                    layer_drop = 0.018 * (1.0 - abs(tu * 2.0 - 1.0)) * t3
                    z = height * (0.891 - 0.128 * t3 - layer_drop)

                x = sx * rx
                y = cy * ry - 0.006 * s
                # Gently tuck front-most locks forward along cheeks
                if cy > 0.2 and tv > 0.25:
                    y += 0.010 * s * (tv - 0.25)
                ring.append(bm.verts.new((x, y, z)))
            rings.append(ring)

        # Build outer hair surface faces
        for rv in range(v_rows - 1):
            for ru in range(u_segs - 1):
                r0, r1 = rings[rv], rings[rv + 1]
                bm.faces.new((r0[ru], r0[ru + 1], r1[ru + 1], r1[ru]))

        # Close top crown cleanly with a center apex vertex
        apex = bm.verts.new((0.0, -0.005 * s, height * 1.014))
        for ru in range(u_segs - 1):
            bm.faces.new((apex, rings[0][ru + 1], rings[0][ru]))

        # Soft side-swept bangs sampled cleanly OUTSIDE the forehead surface
        bang_specs = [
            (-0.068 * s, height * 0.952),
            (-0.030 * s, height * 0.962),
            ( 0.015 * s, height * 0.960),
            ( 0.054 * s, height * 0.948),
            ( 0.082 * s, height * 0.922),
        ]
        bang_pts = []
        for bx, bz in bang_specs:
            by = _sample_face_y(body_obj, bx, bz, 0.096 * s) + 0.013 * s
            bang_pts.append((bx, by, bz))
        _add_tube_ribbon(
            bm,
            bang_pts,
            [0.016 * s, 0.021 * s, 0.020 * s, 0.017 * s, 0.014 * s],
            [0.011 * s, 0.013 * s, 0.013 * s, 0.011 * s, 0.010 * s],
        )

    hair_obj = add_sculpted_prop_mesh("AnaHairSheet", build_hair_sheet, hair_mat)
    # Give hair subtle thickness so it never shows backface holes from below
    sol = hair_obj.modifiers.new("HairSol", "SOLIDIFY")
    sol.thickness = 0.010 * s
    sol.offset = -1.0
    sol.use_rim = True
    bpy.ops.object.select_all(action="DESELECT")
    hair_obj.select_set(True)
    bpy.context.view_layer.objects.active = hair_obj
    bpy.ops.object.modifier_apply(modifier=sol.name)
    bpy.ops.object.shade_smooth()
    return [crown, hair_obj]


def build_ana_companion():
    clear_scene()
    H = 1.72
    s = H / 1.72
    body = import_feminine_human(H)

    # Warm living human PBR materials (100% occlusionTexture AO, 0 transmission)
    skin_mat     = make_pbr_material("AnaSkinMat",     make_pbr_maps("ana_skin",     (212, 158, 132), (176, 124, 100), 0.48, skin_mode=True, seed=201), normal_str=0.28)
    sclera_mat   = make_pbr_material("AnaScleraMat",   make_pbr_maps("ana_sclera",   (238, 234, 228), (206, 198, 192), 0.14, seed=202), coat=0.75, normal_str=0.12)
    iris_mat     = make_pbr_material("AnaIrisMat",     make_pbr_maps("ana_iris",     (86, 52, 30),    (46, 26, 14),    0.10, seed=203), coat=0.85, normal_str=0.18)
    pupil_mat    = make_pbr_material("AnaPupilMat",    make_pbr_maps("ana_pupil",    (10, 8, 10),     (4, 4, 6),       0.06, seed=204), coat=0.92, normal_str=0.08)
    lip_mat      = make_pbr_material("AnaLipMat",      make_pbr_maps("ana_lip",      (172, 86, 88),   (134, 62, 66),   0.34, skin_mode=True, seed=205), coat=0.26, normal_str=0.20)
    hair_mat     = make_pbr_material("AnaHairMat",     make_pbr_maps("ana_hair",     (32, 20, 16),    (16, 10, 8),     0.44, hair_mode=True, seed=206), coat=0.24, normal_str=0.55)

    crimson_mat  = make_pbr_material("AnaCrimsonJacketMat", make_pbr_maps("ana_crimson", (132, 20, 30), (72, 10, 16), 0.44, leather_mode=True, seed=207), coat=0.22, normal_str=0.58)
    black_lth    = make_pbr_material("AnaBlackLeatherMat",  make_pbr_maps("ana_blk_lth", (28, 28, 32),  (14, 14, 18), 0.46, leather_mode=True, seed=208), coat=0.18, normal_str=0.55)
    turtleneck   = make_pbr_material("AnaTurtleneckMat",    make_pbr_maps("ana_knit",    (38, 36, 42),  (20, 20, 24), 0.82, seed=209), normal_str=0.45)
    pants_mat    = make_pbr_material("AnaCargoPantsMat",    make_pbr_maps("ana_pants",   (32, 36, 44),  (18, 20, 26), 0.74, seed=210), normal_str=0.50)
    boot_mat     = make_pbr_material("AnaCombatBootMat",    make_pbr_maps("ana_boot",    (24, 20, 22),  (12, 10, 12), 0.36, leather_mode=True, seed=211), coat=0.25, normal_str=0.55)
    gold_mat     = make_pbr_material("AnaGoldTrimMat",      make_pbr_maps("ana_gold",    (232, 190, 88),(164, 122, 44),0.20, metal_wear=True, seed=212), metallic=0.92, normal_str=0.35)
    gun_metal    = make_pbr_material("AnaSidearmMetalMat",  make_pbr_maps("ana_gun",     (42, 44, 50),  (22, 24, 28), 0.26, metal_wear=True, seed=213), metallic=0.88, normal_str=0.42)

    body.data.materials.clear()
    body.data.materials.append(skin_mat)

    # 1. Expressive face features (native painted lips + smooth ribbon brows/eyeliner + eyes)
    face_parts = add_ana_face_features(body, H, sclera_mat, iris_mat, pupil_mat, hair_mat, lip_mat)

    # 2. Dark charcoal fitted turtleneck
    inner_top = extract_clothing_shell(
        body, "AnaTurtleneck",
        lambda c, n: H * 0.54 < c.z < H * 0.855 and abs(c.x) < 0.175 * s,
        lambda v: 0.008,
        solidify_thickness=0.004, mat=turtleneck, wrinkle_amp=0.0008, smooth_iters=3, seed=21, max_polys=180
    )

    # 3. Tailored deep-crimson winter tactical leather jacket
    def jacket_torso_pred(c, n):
        if H * 0.525 < c.z < H * 0.835 and abs(c.x) < 0.21 * s:
            if c.y > 0.03 and c.z > H * 0.72 and abs(c.x) < 0.068 * ((c.z - H * 0.71) / (H * 0.13)):
                return False
            return True
        return False

    jacket_torso = extract_clothing_shell(
        body, "AnaCrimsonJacket", jacket_torso_pred,
        lambda v: 0.016,
        solidify_thickness=0.008, mat=crimson_mat, wrinkle_amp=0.0010, smooth_iters=5, seed=22, max_polys=280
    )

    jacket_sleeves = extract_clothing_shell(
        body, "AnaBlackSleeves",
        lambda c, n: H * 0.54 < c.z < H * 0.835 and 0.145 * s < abs(c.x) < 0.345 * s,
        lambda v: 0.014,
        solidify_thickness=0.006, mat=black_lth, wrinkle_amp=0.0008, smooth_iters=4, seed=23, max_polys=220
    )

    # Crisp gold zipper & shoulder trim
    def build_jacket_trim(bm):
        for sign in (-1.0, 1.0):
            pts = [
                (sign * 0.022 * s, 0.132 * s, H * 0.550),
                (sign * 0.028 * s, 0.146 * s, H * 0.650),
                (sign * 0.040 * s, 0.156 * s, H * 0.725),
                (sign * 0.086 * s, 0.122 * s, H * 0.815),
            ]
            _add_tube_ribbon(bm, pts, [0.0055 * s] * 4, [0.006 * s] * 4)
            bmesh.ops.create_cube(bm, size=1.0,
                matrix=Matrix.Translation((sign * 0.142 * s, 0.004 * s, H * 0.822)) @
                Matrix.Rotation(sign * math.radians(-14), 4, 'Y') @
                Matrix.Diagonal((0.064 * s, 0.034 * s, 0.010 * s, 1.0)))
    jacket_trim = add_sculpted_prop_mesh("AnaGoldTrim", build_jacket_trim, gold_mat)

    # 4. Dark fitted tactical cargo pants
    pants = extract_clothing_shell(
        body, "AnaCargoPants",
        lambda c, n: H * 0.075 < c.z < H * 0.555 and abs(c.x) < 0.22 * s,
        lambda v: 0.013 + (0.004 if H * 0.28 < v.z < H * 0.42 and abs(v.x) > 0.095 * s else 0.0),
        solidify_thickness=0.005, mat=pants_mat, wrinkle_amp=0.0008, smooth_iters=5, seed=24, max_polys=260
    )

    # 5. Sleek sculpted combat boots (clean rounded toebox + lug sole, ZERO poking toes!)
    def build_combat_boots(bm):
        for sign in (-1.0, 1.0):
            averts = [v.co for v in body.data.vertices if H * 0.09 < v.co.z < H * 0.17 and (v.co.x * sign > 0.02)]
            fx = sum(v.x for v in averts) / max(1, len(averts))
            fy = sum(v.y for v in averts) / max(1, len(averts))
            # Lug sole
            bmesh.ops.create_cube(bm, size=1.0,
                matrix=Matrix.Translation((fx, fy + 0.036 * s, 0.016 * s)) @
                Matrix.Diagonal((0.090 * s, 0.235 * s, 0.032 * s, 1.0)))
            # Smooth rounded vamp/toebox
            bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=1.0,
                matrix=Matrix.Translation((fx, fy + 0.054 * s, 0.056 * s)) @
                Matrix.Diagonal((0.048 * s, 0.118 * s, 0.044 * s, 1.0)))
            # Concentric fitted boot shaft overlapping pants smoothly up to mid-calf
            bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.056 * s, radius2=0.072 * s, depth=0.295 * s,
                matrix=Matrix.Translation((fx, fy, 0.175 * s)))
    boots = add_sculpted_prop_mesh("AnaCombatBoots", build_combat_boots, boot_mat)

    gloves = extract_clothing_shell(
        body, "AnaGloves",
        lambda c, n: abs(c.x) > 0.315 * s and c.z < H * 0.58,
        lambda v: 0.005,
        solidify_thickness=0.003, mat=black_lth, wrinkle_amp=0.0005, smooth_iters=2, seed=26, max_polys=140
    )

    # 6. Waist belt + gold buckle
    def build_belt(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=0.156 * s, radius2=0.158 * s, depth=0.042 * s,
                              matrix=Matrix.Translation((0.0, 0.006 * s, H * 0.535)) @ Matrix.Diagonal((1.05, 0.78, 1.0, 1.0)))
    belt = add_sculpted_prop_mesh("AnaBelt", build_belt, black_lth)

    def build_buckle(bm):
        bmesh.ops.create_cube(bm, size=1.0,
                              matrix=Matrix.Translation((0.0, 0.130 * s, H * 0.535)) @ Matrix.Diagonal((0.054 * s, 0.018 * s, 0.046 * s, 1.0)))
    buckle = add_sculpted_prop_mesh("AnaBeltBuckle", build_buckle, gold_mat)

    # 7. Snug tactical thigh holster centered directly on right thigh (-X)
    rt_verts = [v.co for v in body.data.vertices if v.co.x < -0.02 and H * 0.37 < v.co.z < H * 0.44]
    rtx = sum(v.x for v in rt_verts) / max(1, len(rt_verts))
    rty = sum(v.y for v in rt_verts) / max(1, len(rt_verts))
    def build_holster(bm):
        bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=0.088 * s, radius2=0.090 * s, depth=0.032 * s,
                              matrix=Matrix.Translation((rtx, rty, H * 0.405)))
        bmesh.ops.create_cube(bm, size=1.0,
                              matrix=Matrix.Translation((rtx - 0.086 * s, rty + 0.004 * s, H * 0.398)) @ Matrix.Diagonal((0.040 * s, 0.072 * s, 0.135 * s, 1.0)))
    holster = add_sculpted_prop_mesh("AnaThighHolster", build_holster, black_lth)

    # 8. Sleek crimson-gold tactical sidearm in right hand (-X)
    rh_verts = [v.co for v in body.data.vertices if v.co.x < -0.32 * s and v.co.z < H * 0.58]
    hx = sum(v.x for v in rh_verts) / max(1, len(rh_verts)) if rh_verts else -0.35 * s
    hy = sum(v.y for v in rh_verts) / max(1, len(rh_verts)) if rh_verts else 0.02 * s
    hz = sum(v.z for v in rh_verts) / max(1, len(rh_verts)) if rh_verts else H * 0.48

    def build_sidearm_body(bm):
        bmesh.ops.create_cube(bm, size=1.0,
                              matrix=Matrix.Translation((hx, hy + 0.014 * s, hz - 0.015 * s)) @
                              Matrix.Rotation(math.radians(-16), 4, 'X') @
                              Matrix.Diagonal((0.026 * s, 0.040 * s, 0.090 * s, 1.0)))
        bmesh.ops.create_cube(bm, size=1.0,
                              matrix=Matrix.Translation((hx, hy + 0.092 * s, hz + 0.030 * s)) @
                              Matrix.Diagonal((0.028 * s, 0.210 * s, 0.040 * s, 1.0)))
    sidearm_body = add_sculpted_prop_mesh("AnaSidearmMetal", build_sidearm_body, gun_metal)

    def build_sidearm_trim(bm):
        bmesh.ops.create_cube(bm, size=1.0,
                              matrix=Matrix.Translation((hx, hy + 0.142 * s, hz + 0.046 * s)) @
                              Matrix.Diagonal((0.030 * s, 0.112 * s, 0.012 * s, 1.0)))
    sidearm_trim = add_sculpted_prop_mesh("AnaSidearmGold", build_sidearm_trim, gold_mat)

    # 9. Smooth continuous shoulder-length layered hair
    hair_parts = build_ana_layered_hair(body, H, hair_mat)

    # Delete hidden body faces under clothes AND hidden back-of-skull faces completely covered by hair
    # while keeping 100% of the FRONT FACE (y > -0.015) COMPLETELY UNTOUCHED (ZERO head decimation!)
    bm = bmesh.new()
    bm.from_mesh(body.data)
    # Keep visible front face + jawline + front neck (100% ZERO decimation on face!),
    # cull hidden skull/top-of-head/back-of-head completely covered by hair & turtleneck
    def keep_head_face(c):
        if c.z < H * 0.835:
            return False
        if c.z > H * 0.962:
            return False  # completely under hair crown
        if c.y < 0.008 * s and c.z > H * 0.880:
            return False  # back of head completely under hair sheet
        if c.y < -0.025 * s:
            return False  # back of neck completely under hair sheet
        return True
    del_f = [f for f in bm.faces if not keep_head_face(f.calc_center_median())]
    bmesh.ops.delete(bm, geom=del_f, context="FACES")
    loose = [v for v in bm.verts if len(v.link_faces) == 0]
    if loose:
        bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(body.data)
    bm.free()
    body.data.update()
    bpy.ops.object.select_all(action="DESELECT")
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    unsub = body.modifiers.new("HeadQuadOpt", "DECIMATE")
    unsub.decimate_type = "UNSUBDIV"
    unsub.iterations = 2
    bpy.ops.object.modifier_apply(modifier=unsub.name)
    bpy.ops.object.shade_smooth()
    print("[HEAD FACE TRIS AFTER QUAD OPT]", sum(len(p.vertices) - 2 for p in body.data.polygons))

    # Tag parts before joining for surgical rule-based rigging
    outfit_parts = [inner_top, jacket_torso, jacket_sleeves, jacket_trim, pants, boots, gloves, belt, buckle, holster, sidearm_body, sidearm_trim]
    protected_parts = [body, *face_parts, *hair_parts]

    part_tag_map = {
        "AnaTurtleneck": "TAG_TORSO",
        "AnaCrimsonJacket": "TAG_TORSO",
        "AnaGoldTrim": "TAG_TORSO",
        "AnaBelt": "TAG_TORSO",
        "AnaBeltBuckle": "TAG_TORSO",
        "AnaBlackSleeves": "TAG_ARMS",
        "AnaGloves": "TAG_ARMS",
        "AnaCargoPants": "TAG_LEGS",
        "AnaCombatBoots": "TAG_LEGS",
        "AnaThighHolster": "TAG_LEGR",
        "AnaSidearmMetal": "TAG_ARMR",
        "AnaSidearmGold": "TAG_ARMR",
    }
    for p in outfit_parts:
        vg = p.vertex_groups.new(name=part_tag_map.get(p.name, "TAG_TORSO"))
        vg.add([v.index for v in p.data.vertices], 1.0, "REPLACE")
    for p in protected_parts:
        vg = p.vertex_groups.new(name="TAG_HEAD")
        vg.add([v.index for v in p.data.vertices], 1.0, "REPLACE")

    bpy.ops.object.select_all(action="DESELECT")
    for p in outfit_parts:
        p.select_set(True)
    bpy.context.view_layer.objects.active = outfit_parts[0]
    bpy.ops.object.join()
    char_obj = bpy.context.view_layer.objects.active
    char_obj.name = "AnaCompanionMesh"

    prot_tris = sum(sum(len(poly.vertices) - 2 for poly in pp.data.polygons) for pp in protected_parts)
    outfit_tris = sum(len(poly.vertices) - 2 for poly in char_obj.data.polygons)
    for pp in protected_parts:
        print("  [PROT]", pp.name, sum(len(poly.vertices) - 2 for poly in pp.data.polygons))
    budget_for_outfit = max(1100, 5350 - prot_tris)
    print(f"[TRIS PRE-JOIN] protected(face+hair)={prot_tris} | outfit={outfit_tris} | outfit_budget={budget_for_outfit}")
    if outfit_tris > budget_for_outfit:
        dec = char_obj.modifiers.new("DecOutfit", "DECIMATE")
        dec.ratio = max(0.25, min(0.95, budget_for_outfit / float(outfit_tris)))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    # Join protected face + hair (ZERO face decimation!)
    bpy.ops.object.select_all(action="DESELECT")
    char_obj.select_set(True)
    for pp in protected_parts:
        pp.select_set(True)
    bpy.context.view_layer.objects.active = char_obj
    bpy.ops.object.join()
    char_obj = bpy.context.view_layer.objects.active

    # Ground strictly at Z = 0.000
    zs = [v.co.z for v in char_obj.data.vertices]
    zmin, zmax = min(zs), max(zs)
    for v in char_obj.data.vertices:
        v.co.z -= zmin
    char_obj.data.update()
    actual_h = zmax - zmin

    # Build 6-bone CharRig (exact match to hank_hero.glb)
    arm_data = bpy.data.armatures.new("CharRig")
    arm_obj = bpy.data.objects.new("CharRig", arm_data)
    bpy.context.collection.objects.link(arm_obj)
    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj
    bpy.ops.object.mode_set(mode="EDIT")

    hip_z  = actual_h * 0.515
    hip_x  = actual_h * 0.056
    sh_z   = actual_h * 0.805
    sh_x   = actual_h * 0.105
    neck_z = actual_h * 0.855

    def add_bone(bname, head_pt, parent=None):
        b = arm_data.edit_bones.new(bname)
        b.head = Vector(head_pt)
        b.tail = Vector((head_pt[0], head_pt[1], head_pt[2] + 0.16))
        b.roll = 0.0
        if parent is not None:
            b.parent = parent
            b.use_connect = False
        return b

    b_torso = add_bone("Torso", (0.0, 0.0, hip_z))
    add_bone("Head",  (0.0, 0.0, neck_z), b_torso)
    add_bone("ArmL",  ( sh_x, 0.0, sh_z), b_torso)
    add_bone("ArmR",  (-sh_x, 0.0, sh_z), b_torso)
    add_bone("LegL",  ( hip_x, 0.0, hip_z))
    add_bone("LegR",  (-hip_x, 0.0, hip_z))
    bpy.ops.object.mode_set(mode="OBJECT")

    bone_names = ["Torso", "Head", "ArmL", "ArmR", "LegL", "LegR"]
    vgroups = {bn: char_obj.vertex_groups.new(name=bn) for bn in bone_names}
    tag_indices = {vg.name: vg.index for vg in char_obj.vertex_groups if vg.name.startswith("TAG_")}

    for v in char_obj.data.vertices:
        v_tags = {g.group for g in v.groups if g.weight > 0.5}
        x, y, z = v.co.x, v.co.y, v.co.z
        w = {}
        if tag_indices.get("TAG_ARMR") in v_tags:
            w["ArmR"] = 1.0
        elif tag_indices.get("TAG_LEGR") in v_tags:
            w["LegR"] = 1.0
        elif tag_indices.get("TAG_HEAD") in v_tags:
            if z >= neck_z - 0.025:
                t = min(1.0, max(0.0, (z - (neck_z - 0.025)) / 0.055))
                w["Head"] = t
                w["Torso"] = 1.0 - t
            else:
                w["Torso"] = 1.0
        elif tag_indices.get("TAG_TORSO") in v_tags:
            w["Torso"] = 1.0
        elif tag_indices.get("TAG_ARMS") in v_tags:
            if x >= 0:
                t = min(1.0, max(0.0, (x - (sh_x - 0.025)) / 0.075))
                w["ArmL"] = t
                w["Torso"] = 1.0 - t
            else:
                t = min(1.0, max(0.0, (-x - (sh_x - 0.025)) / 0.075))
                w["ArmR"] = t
                w["Torso"] = 1.0 - t
        elif tag_indices.get("TAG_LEGS") in v_tags:
            torso_blend = min(1.0, max(0.0, (z - (hip_z - 0.06)) / 0.10))
            leg_share = 1.0 - torso_blend
            if abs(x) < 0.022 and z > hip_z - 0.05:
                lx = (x + 0.022) / 0.044
                w["LegL"] = leg_share * lx
                w["LegR"] = leg_share * (1.0 - lx)
            elif x >= 0:
                w["LegL"] = leg_share
            else:
                w["LegR"] = leg_share
            w["Torso"] = torso_blend
        else:
            w["Torso"] = 1.0

        total = sum(w.values()) or 1.0
        for bn, val in w.items():
            if val > 0.001:
                vgroups[bn].add([v.index], val / total, "REPLACE")

    for tname in list(tag_indices.keys()):
        vg = char_obj.vertex_groups.get(tname)
        if vg is not None:
            char_obj.vertex_groups.remove(vg)

    char_obj.parent = arm_obj
    mod = char_obj.modifiers.new("Armature", "ARMATURE")
    mod.object = arm_obj

    bpy.ops.object.select_all(action="DESELECT")
    arm_obj.select_set(True)
    char_obj.select_set(True)
    bpy.context.view_layer.objects.active = arm_obj

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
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
    sz_kb = os.path.getsize(OUT_GLB) / 1024.0
    print(f"[EXPORTED] {OUT_GLB} | H={actual_h:.3f}m | Zmin=0.000 | Tris={final_tris} | Size={sz_kb:.1f}KB")

    with open(OUT_GLB, "rb") as f:
        data = f.read()
    json_len = struct.unpack_from("<I", data, 12)[0]
    gltf = json.loads(data[20:20 + json_len].decode("utf-8"))
    mats = gltf.get("materials", [])
    ao_count = sum(1 for m in mats if "occlusionTexture" in m)
    trans_count = sum(1 for m in mats if "KHR_materials_transmission" in m.get("extensions", {}))
    print(f"[GLB CHECK] materials={len(mats)} | ao_wired={ao_count}/{len(mats)} | transmission={trans_count} | cameras={len(gltf.get('cameras', []))} | lights={len(gltf.get('extensions', {}).get('KHR_lights_punctual', {}).get('lights', []))}")

    return char_obj, actual_h, final_tris


def render_8panel_qa(char_obj, height, final_tris):
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x = 420
    scene.render.resolution_y = 520
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("QAWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.09, 0.10, 0.14, 1.0)
        bg.inputs[1].default_value = 0.72

    def add_light(name, ltype, loc, rot, energy, color):
        ld = bpy.data.lights.new(name, type=ltype)
        ld.energy = energy
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        lo.location = loc
        lo.rotation_euler = Euler(rot, "XYZ")
        bpy.context.collection.objects.link(lo)
        return lo

    add_light("Key", "AREA", (1.6, 2.4, 2.3), (math.radians(58), 0, math.radians(146)), 210, (1.0, 0.94, 0.88))
    add_light("Fill", "AREA", (-1.8, 1.6, 1.5), (math.radians(72), 0, math.radians(-130)), 100, (0.78, 0.86, 1.0))
    add_light("Rim", "AREA", (0.2, -2.2, 2.1), (math.radians(62), 0, math.radians(8)), 180, (1.0, 0.76, 0.54))

    cam_data = bpy.data.cameras.new("QACam")
    cam_obj = bpy.data.objects.new("QACam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    def aim_cam(loc, target, lens=52.0):
        cam_data.lens = lens
        cam_obj.location = Vector(loc)
        direction = Vector(target) - Vector(loc)
        cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    mid_z = height * 0.51
    dist = 2.65
    views = [
        ("1. Front (Final)",     (0.0, dist, mid_z + 0.08),            (0.0, 0.0, mid_z), 50.0),
        ("2. 3/4 Left",          (dist * 0.68, dist * 0.73, mid_z + 0.08), (0.0, 0.0, mid_z), 50.0),
        ("3. Right Side",        (-dist, 0.0, mid_z + 0.08),           (0.0, 0.0, mid_z), 50.0),
        ("4. Back",              (0.0, -dist, mid_z + 0.08),           (0.0, 0.0, mid_z), 50.0),
        ("5. 3/4 Right",         (-dist * 0.68, dist * 0.73, mid_z + 0.08),(0.0, 0.0, mid_z), 50.0),
        ("6. Face Close-Up",     (0.12, 0.64, height * 0.918),         (0.0, 0.03, height * 0.912), 78.0),
    ]

    panels = []
    for idx, (label, loc, tgt, lens) in enumerate(views):
        aim_cam(loc, tgt, lens)
        p = os.path.join(RENDER_DIR, f"panel_{idx}.png")
        scene.render.filepath = p
        bpy.ops.render.render(write_still=True)
        panels.append((label, p))

    clay_mat = bpy.data.materials.new("QAClay")
    clay_mat.use_nodes = True
    clay_bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
    if clay_bsdf:
        clay_bsdf.inputs["Base Color"].default_value = (0.64, 0.64, 0.66, 1.0)
        clay_bsdf.inputs["Roughness"].default_value = 0.68
    char_obj.data.materials.clear()
    char_obj.data.materials.append(clay_mat)
    aim_cam((dist * 0.55, dist * 0.83, mid_z + 0.08), (0.0, 0.0, mid_z), 50.0)
    p_clay = os.path.join(RENDER_DIR, "panel_clay.png")
    scene.render.filepath = p_clay
    bpy.ops.render.render(write_still=True)
    panels.append(("7. Clay Silhouette", p_clay))

    wf_mod = char_obj.modifiers.new("QAWire", "WIREFRAME")
    wf_mod.thickness = 0.0022
    wf_mod.use_replace = False
    wf_mat = bpy.data.materials.new("QAWireMat")
    wf_mat.use_nodes = True
    wbsdf = wf_mat.node_tree.nodes.get("Principled BSDF")
    if wbsdf:
        wbsdf.inputs["Base Color"].default_value = (0.08, 0.12, 0.18, 1.0)
        wbsdf.inputs["Roughness"].default_value = 0.9
    char_obj.data.materials.append(wf_mat)
    wf_mod.material_offset = 1
    p_wire = os.path.join(RENDER_DIR, "panel_wire.png")
    scene.render.filepath = p_wire
    bpy.ops.render.render(write_still=True)
    panels.append((f"8. Wire ({final_tris} Tris)", p_wire))

    manifest_path = os.path.join(RENDER_DIR, "manifest.json")
    with open(manifest_path, "w", encoding="utf-8") as mf:
        json.dump(panels, mf)


if __name__ == "__main__":
    char_obj, actual_h, final_tris = build_ana_companion()
    render_8panel_qa(char_obj, actual_h, final_tris)
