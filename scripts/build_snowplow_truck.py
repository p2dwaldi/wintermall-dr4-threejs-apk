#!/usr/bin/env python3
"""
Wave 7 Sculpted Winter Snowplow Utility Truck GLB (<= 1,400 tris, 100% wired glTF AO, 512px JPEG Q84, Z=0.0).
Output: /workspace/wintermall-dr4/public/models/props/prop_snowplow_truck.glb
"""
import os
import io
import math
import struct
import json
import shutil
import numpy as np
import zlib
def write_png_rgb(path, rgb_float):
    h, w, _ = rgb_float.shape
    u8 = np.clip(rgb_float * 255.0 + 0.5, 0, 255).astype(np.uint8)
    raw = b"".join(b"\x00" + u8[y].tobytes() for y in range(h))
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xffffffff)
    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b"")
    with open(path, "wb") as f:
        f.write(png)

import bpy
import bmesh
from mathutils import Vector, Matrix

OUT_PATH = "/workspace/wintermall-dr4/public/models/props/prop_snowplow_truck.glb"
TMP_TEX = "/tmp/snowplow_tex_w7"
os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
if os.path.exists(TMP_TEX):
    shutil.rmtree(TMP_TEX)
os.makedirs(TMP_TEX, exist_ok=True)

TEX_SIZE = 512

def make_noise(size, seed):
    rng = np.random.default_rng(seed)
    out = np.zeros((size, size), dtype=np.float32)
    amp = 0.55
    for freq in (8, 16, 32, 64):
        grid = rng.random((freq, freq), dtype=np.float32)
        ys = np.linspace(0, freq, size, endpoint=False)
        xs = np.linspace(0, freq, size, endpoint=False)
        y0 = np.floor(ys).astype(np.int32) % freq
        x0 = np.floor(xs).astype(np.int32) % freq
        y1 = (y0 + 1) % freq
        x1 = (x0 + 1) % freq
        fy = (ys - np.floor(ys))[:, None]
        fx = (xs - np.floor(xs))[None, :]
        fy = fy * fy * (3.0 - 2.0 * fy)
        fx = fx * fx * (3.0 - 2.0 * fx)
        v00 = grid[y0[:, None], x0[None, :]]
        v10 = grid[y0[:, None], x1[None, :]]
        v01 = grid[y1[:, None], x0[None, :]]
        v11 = grid[y1[:, None], x1[None, :]]
        out += ((v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy) * amp
        amp *= 0.5
    return (out - out.min()) / max(1e-6, out.max() - out.min())

def load_rgb_img(name, rgb, colorspace="sRGB"):
    path = os.path.join(TMP_TEX, f"{name}.png")
    write_png_rgb(path, rgb)
    img = bpy.data.images.load(path, check_existing=False)
    img.name = name
    img.colorspace_settings.name = colorspace
    img.pack()
    return img

def get_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    ng = bpy.data.node_groups.new(name, "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ng.nodes.new("NodeGroupInput")
    return ng

def make_pbr_mat(name, base_rgb, metallic, r_min, r_max, seed, emissive_rgb=None, emissive_str=0.0, stripes=False):
    n1 = make_noise(TEX_SIZE, seed)
    n2 = make_noise(TEX_SIZE, seed + 51)
    grime = 0.86 + 0.14 * n1
    albedo = np.zeros((TEX_SIZE, TEX_SIZE, 3), dtype=np.float32)
    for c in range(3):
        albedo[:, :, c] = np.clip(base_rgb[c] * grime, 0.0, 1.0)
    if stripes:
        # Yellow/black winter hazard chevron stripes
        yy, xx = np.mgrid[0:TEX_SIZE, 0:TEX_SIZE]
        band = (((xx + yy) // 42) % 2) == 0
        albedo[band, 0] *= 0.22
        albedo[band, 1] *= 0.22
        albedo[band, 2] *= 0.22

    rough = r_min + (r_max - r_min) * (0.6 * n1 + 0.4 * n2)
    rough_rgb = np.stack([rough, rough, rough], axis=-1)
    ao = np.clip(0.75 + 0.25 * n1, 0.70, 1.0)
    ao_rgb = np.stack([ao, ao, ao], axis=-1)

    gx = np.roll(n2, -1, axis=1) - np.roll(n2, 1, axis=1)
    gy = np.roll(n2, -1, axis=0) - np.roll(n2, 1, axis=0)
    nx, ny, nz = -gx * 1.6, -gy * 1.6, np.ones_like(gx)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    norm_rgb = np.stack([nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5], axis=-1)

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic

    t_base = nt.nodes.new("ShaderNodeTexImage"); t_base.image = load_rgb_img(f"{name}_albedo", albedo, "sRGB")
    t_rough = nt.nodes.new("ShaderNodeTexImage"); t_rough.image = load_rgb_img(f"{name}_rough", rough_rgb, "Non-Color")
    t_norm = nt.nodes.new("ShaderNodeTexImage"); t_norm.image = load_rgb_img(f"{name}_norm", norm_rgb, "Non-Color")
    t_ao = nt.nodes.new("ShaderNodeTexImage"); t_ao.image = load_rgb_img(f"{name}_ao", ao_rgb, "Non-Color")

    nt.links.new(t_base.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_rough.outputs["Color"], bsdf.inputs["Roughness"])

    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.45
    nt.links.new(t_norm.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    ao_node = nt.nodes.new("ShaderNodeGroup")
    ao_node.node_tree = get_ao_group()
    nt.links.new(t_ao.outputs["Color"], ao_node.inputs["Occlusion"])

    if emissive_rgb is not None and emissive_str > 0:
        bsdf.inputs["Emission Color"].default_value = (emissive_rgb[0], emissive_rgb[1], emissive_rgb[2], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emissive_str

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat

def add_box(bm, center, size, rot_euler=(0, 0, 0), mat_idx=0):
    m = Matrix.Translation(center) @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X") @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    verts = set(res["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx

def add_cyl(bm, center, radius, depth, segs=12, rot_euler=(0, 0, 0), mat_idx=0):
    m = Matrix.Translation(center) @ Matrix.Rotation(rot_euler[2], 4, "Z") @ Matrix.Rotation(rot_euler[1], 4, "Y") @ Matrix.Rotation(rot_euler[0], 4, "X")
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=depth, matrix=m)
    verts = set(res["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx

def build_snowplow():
    bpy.ops.wm.read_factory_settings(use_empty=True)

    # Materials (5 compact PBR+AO slots)
    m_cab    = make_pbr_mat("Snowplow_CabRed",     (0.76, 0.16, 0.18), 0.28, 0.36, 0.56, 101)
    m_plow   = make_pbr_mat("Snowplow_BladeYel",   (0.92, 0.70, 0.14), 0.42, 0.34, 0.54, 202)
    m_steel  = make_pbr_mat("Snowplow_DarkSteel",  (0.24, 0.27, 0.32), 0.65, 0.42, 0.64, 303)
    m_glass  = make_pbr_mat("Snowplow_GlassIce",   (0.32, 0.52, 0.70), 0.22, 0.16, 0.28, 404)
    m_hopper = make_pbr_mat("Snowplow_HazardBed",  (0.86, 0.64, 0.14), 0.32, 0.44, 0.64, 505, stripes=True)
    m_beacon = make_pbr_mat("Snowplow_AmberLight", (1.00, 0.68, 0.16), 0.10, 0.20, 0.35, 606, emissive_rgb=(1.0, 0.55, 0.08), emissive_str=3.5)

    bm = bmesh.new()

    # Orientation: Truck faces +X in Blender (length along X, width along Y, height along Z)
    # 1. Heavy Chassis Frame & Bumpers (mat 2 = dark steel)
    add_box(bm, (0.0, 0.0, 0.62), (5.0, 1.95, 0.36), mat_idx=2)
    add_box(bm, (2.52, 0.0, 0.62), (0.30, 2.25, 0.38), mat_idx=2)  # Front steel bumper
    add_box(bm, (-2.55, 0.0, 0.60), (0.24, 2.15, 0.30), mat_idx=2)  # Rear bumper

    # 2. Truck Cab & Engine Hood (mat 0 = weathered crimson)
    add_box(bm, (1.68, 0.0, 1.18), (1.42, 1.92, 0.80), mat_idx=0)  # Engine hood
    add_box(bm, (2.40, 0.0, 1.14), (0.08, 1.56, 0.56), mat_idx=2)  # Front grille
    add_box(bm, (0.42, 0.0, 1.62), (1.45, 2.04, 1.68), mat_idx=0)  # Main cab
    add_box(bm, (0.42, 0.0, 2.48), (1.40, 1.98, 0.10), mat_idx=0)  # Cab roof cap
    # Side wheel fenders
    add_box(bm, (1.45, 1.04, 0.92), (1.18, 0.22, 0.26), mat_idx=2)
    add_box(bm, (1.45, -1.04, 0.92), (1.18, 0.22, 0.26), mat_idx=2)

    # 3. Windshield & Side Windows (mat 3 = frosty glass)
    add_box(bm, (1.12, 0.0, 1.94), (0.14, 1.78, 0.68), rot_euler=(0, -0.18, 0), mat_idx=3)
    add_box(bm, (0.45, 1.02, 1.94), (0.98, 0.08, 0.62), mat_idx=3)
    add_box(bm, (0.45, -1.02, 1.94), (0.98, 0.08, 0.62), mat_idx=3)

    # 4. Flatbed + Hazard Salt Spreader Hopper (mat 2 & mat 4)
    add_box(bm, (-1.45, 0.0, 0.92), (2.25, 2.18, 0.22), mat_idx=2)  # Flatbed deck
    add_box(bm, (-1.45, 0.0, 1.48), (1.92, 1.78, 0.92), mat_idx=4)  # Salt spreader hopper
    add_box(bm, (-1.45, 0.0, 2.02), (1.65, 1.50, 0.24), mat_idx=3)  # Frosted salt/snow mound
    add_box(bm, (-2.48, 0.0, 1.08), (0.36, 0.72, 0.56), mat_idx=2)  # Rear spinner chute

    # 5. Roof Amber Warning Lightbar + Headlights (mat 5 = emissive amber/warm)
    add_box(bm, (0.55, 0.0, 2.64), (0.28, 1.05, 0.20), mat_idx=5)
    add_box(bm, (2.43, 0.72, 1.18), (0.08, 0.34, 0.22), mat_idx=5)  # Headlight L
    add_box(bm, (2.43, -0.72, 1.18), (0.08, 0.34, 0.22), mat_idx=5) # Headlight R

    # 6. Heavy Angled Yellow Steel Snowplow Blade + Hydraulic Push Arms (mat 1 & mat 2)
    plow_yaw = 0.26
    add_box(bm, (3.18, 0.0, 0.64), (0.24, 3.35, 1.02), rot_euler=(0, 0.14, plow_yaw), mat_idx=1)
    add_box(bm, (3.24, 0.0, 1.14), (0.30, 3.38, 0.16), rot_euler=(0, 0.42, plow_yaw), mat_idx=1)  # Curved snow deflector lip
    add_box(bm, (3.16, 0.0, 0.12), (0.18, 3.38, 0.14), rot_euler=(0, 0.0, plow_yaw), mat_idx=2)   # Rubber scraper edge
    # Hydraulic A-frame push arms
    add_box(bm, (2.82, 0.55, 0.54), (0.85, 0.14, 0.14), rot_euler=(0, 0, -0.18), mat_idx=2)
    add_box(bm, (2.82, -0.55, 0.54), (0.85, 0.14, 0.14), rot_euler=(0, 0, 0.18), mat_idx=2)
    add_box(bm, (2.78, 0.0, 0.96), (0.68, 0.16, 0.16), rot_euler=(0, 0.38, 0), mat_idx=1)         # Lift cylinder

    # 7. 4 Chunky Treaded Tires + Steel Wheel Hubs (strictly Z=0.0 grounded!)
    wheel_r = 0.52
    for wx, wy in [(1.45, 1.04), (1.45, -1.04), (-1.45, 1.04), (-1.45, -1.04)]:
        add_cyl(bm, (wx, wy, wheel_r), wheel_r, 0.38, segs=14, rot_euler=(math.pi / 2, 0, 0), mat_idx=2)
        add_cyl(bm, (wx, wy + (0.04 if wy > 0 else -0.04), wheel_r), 0.25, 0.36, segs=10, rot_euler=(math.pi / 2, 0, 0), mat_idx=1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)

    # Box-project UVs cleanly for PBR textures
    uv_layer = bm.loops.layers.uv.new("UVMap")
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            v = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (v.x * 0.25 + 0.5, v.y * 0.25 + 0.5)
            elif ax >= ay:
                loop[uv_layer].uv = (v.y * 0.25 + 0.5, v.z * 0.25 + 0.5)
            else:
                loop[uv_layer].uv = (v.x * 0.25 + 0.5, v.z * 0.25 + 0.5)

    # Ground strictly at Z = 0.0 and center XY
    min_z = min(v.co.z for v in bm.verts)
    for v in bm.verts:
        v.co.z -= min_z

    mesh = bpy.data.meshes.new("SnowplowTruckMesh")
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new("SnowplowTruck", mesh)
    bpy.context.collection.objects.link(obj)
    for m in (m_cab, m_plow, m_steel, m_glass, m_hopper, m_beacon):
        mesh.materials.append(m)

    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

    bpy.ops.export_scene.gltf(
        filepath=OUT_PATH,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_image_format="JPEG",
        export_image_quality=84,
        export_jpeg_quality=84,
        export_cameras=False,
        export_lights=False,
        export_normals=True,
        export_texcoords=True,
    )

    # Binary verification
    with open(OUT_PATH, "rb") as f:
        data = f.read()
    jlen = struct.unpack_from("<I", data, 12)[0]
    j = json.loads(data[20:20 + jlen].decode("utf-8"))
    tris = sum(j["accessors"][p["indices"]]["count"] // 3 for m in j["meshes"] for p in m["primitives"])
    min_y = min(j["accessors"][p["attributes"]["POSITION"]]["min"][1] for m in j["meshes"] for p in m["primitives"])
    mats = j.get("materials", [])
    ao = sum(1 for m in mats if "occlusionTexture" in m)
    print(f"[SNOWPLOW OK] {OUT_PATH}: {len(data)/1024:.1f} KB | tris={tris} | min_y={min_y:.4f} | AO={ao}/{len(mats)} | cams={len(j.get('cameras', []))} lights={len(j.get('extensions', {}).get('KHR_lights_punctual', {}).get('lights', []))}")
    assert tris <= 1400, f"Too many tris: {tris}"
    assert abs(min_y) < 0.005, f"Not grounded: {min_y}"
    assert ao == len(mats), f"Missing AO: {ao}/{len(mats)}"

if __name__ == "__main__":
    build_snowplow()
