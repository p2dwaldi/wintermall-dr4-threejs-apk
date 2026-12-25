#!/usr/bin/env python3
"""
Wave 7 Vivid CC0 Albedo/PBR + AO Restoration for 16.Jana's 12 Verified CC0 Kenney Props.
Fixes Wave 6's Blender 5.3.1 in-memory pack() black-texture bug by writing 512x512 PNGs via PIL
and loading them cleanly via bpy.data.images.load() before GLB JPEG Q84 export.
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
from mathutils import Vector

SRC_DIRS = [
    "/workspace/wintermall-dr4/team-staging/jana-cc0-assets",
    "/workspace/wintermall-dr4/team-staging/jana-cc0-wave2",
]
DST_DIR = "/workspace/wintermall-dr4/public/models/cc0"
TMP_TEX = "/tmp/cc0_pbr_tex_w7"
os.makedirs(DST_DIR, exist_ok=True)
if os.path.exists(TMP_TEX):
    shutil.rmtree(TMP_TEX)
os.makedirs(TMP_TEX, exist_ok=True)

TEX_SIZE = 512

PROP_TUNING = {
    "parking_sedan.glb":        {"metallic": 0.24, "r_min": 0.36, "r_max": 0.56, "grime": 0.10, "car_neutralize": True},
    "mall_trashcan.glb":        {"metallic": 0.35, "r_min": 0.38, "r_max": 0.58, "grime": 0.14},
    "mall_cash_register.glb":   {"metallic": 0.26, "r_min": 0.38, "r_max": 0.58, "grime": 0.10},
    "mall_shop_shelf.glb":      {"metallic": 0.08, "r_min": 0.45, "r_max": 0.65, "grime": 0.10},
    "foodcourt_table.glb":      {"metallic": 0.05, "r_min": 0.42, "r_max": 0.62, "grime": 0.08, "wood_grain": True},
    "foodcourt_chair.glb":      {"metallic": 0.08, "r_min": 0.40, "r_max": 0.62, "grime": 0.09, "wood_grain": True},
    "atrium_potted_plant.glb":  {"metallic": 0.04, "r_min": 0.48, "r_max": 0.68, "grime": 0.08},
    "mall_christmas_tree.glb":  {"metallic": 0.04, "r_min": 0.46, "r_max": 0.68, "grime": 0.07},
    "mall_snowman.glb":         {"metallic": 0.02, "r_min": 0.52, "r_max": 0.72, "grime": 0.06},
    "mall_gift_present.glb":    {"metallic": 0.08, "r_min": 0.38, "r_max": 0.60, "grime": 0.07},
    "parking_traffic_cone.glb": {"metallic": 0.04, "r_min": 0.42, "r_max": 0.62, "grime": 0.12},
    "storage_crate.glb":        {"metallic": 0.05, "r_min": 0.50, "r_max": 0.70, "grime": 0.12, "wood_grain": True},
    # Wave 8 — CC0 Pack #2 (8 Interior Mall Props)
    "mall_bench.glb":             {"metallic": 0.06, "r_min": 0.44, "r_max": 0.66, "grime": 0.10, "wood_grain": True},
    "mall_vending_machine.glb":   {"metallic": 0.28, "r_min": 0.34, "r_max": 0.54, "grime": 0.09},
    "shop_clothing_rack.glb":     {"metallic": 0.16, "r_min": 0.45, "r_max": 0.68, "grime": 0.08},
    "atrium_lantern.glb":         {"metallic": 0.36, "r_min": 0.36, "r_max": 0.58, "grime": 0.10},
    "mall_barrier_sawhorse.glb":  {"metallic": 0.18, "r_min": 0.44, "r_max": 0.66, "grime": 0.14},
    "mall_fire_extinguisher.glb": {"metallic": 0.32, "r_min": 0.30, "r_max": 0.50, "grime": 0.11},
    "shop_shopping_basket.glb":   {"metallic": 0.10, "r_min": 0.38, "r_max": 0.58, "grime": 0.10},
    "arcade_machine.glb":         {"metallic": 0.18, "r_min": 0.34, "r_max": 0.54, "grime": 0.08},
}

# Rich grounded sRGB overrides for solid-color Furniture Kit slots
SOLID_OVERRIDES = {
    ("foodcourt_table.glb", "wood"):   (0.76, 0.54, 0.32),  # Warm oak wood
    ("foodcourt_table.glb", "carpet"): (0.68, 0.18, 0.21),  # Festive crimson runner
    ("foodcourt_chair.glb", "wood"):   (0.72, 0.46, 0.26),  # Warm oak/mahogany chair
    ("mall_trashcan.glb", "metal"):    (0.56, 0.60, 0.66),  # Brushed steel
}

def make_tileable_noise(size, seed):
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
        interp = (v00 * (1 - fx) + v10 * fx) * (1 - fy) + (v01 * (1 - fx) + v11 * fx) * fy
        out += interp * amp
        amp *= 0.5
    out = (out - out.min()) / max(1e-6, (out.max() - out.min()))
    return out

def save_and_load_image(name, rgb_float, colorspace="sRGB"):
    """Save RGB float [0..1] array to PNG via PIL and load cleanly into Blender."""
    safe = name.replace("/", "_").replace(" ", "_")
    path = os.path.join(TMP_TEX, f"{safe}.png")
    write_png_rgb(path, rgb_float)
    img = bpy.data.images.load(path, check_existing=False)
    img.name = safe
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

def extract_source_color_and_image(mat):
    base_col = (0.72, 0.72, 0.72)
    src_img = None
    if mat and mat.use_nodes and mat.node_tree:
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image is not None:
                src_img = n.image
                break
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                c = n.inputs["Base Color"].default_value
                base_col = (float(c[0]), float(c[1]), float(c[2]))
                break
            elif n.type in ("BACKGROUND", "EMISSION"):
                c = n.inputs["Color"].default_value
                base_col = (float(c[0]), float(c[1]), float(c[2]))
                break
    elif mat:
        c = mat.diffuse_color
        base_col = (float(c[0]), float(c[1]), float(c[2]))
    return base_col, src_img

def resample_blender_image_rgb(img):
    w, h = img.size[0], img.size[1]
    if w == 0 or h == 0:
        return None
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    # Blender stores pixels bottom-to-top; flip to top-to-bottom for PIL!
    arr = px.reshape((h, w, 4))[::-1, :, :3]
    if w == TEX_SIZE and h == TEX_SIZE:
        return arr.copy()
    ys = np.clip((np.linspace(0, h - 1, TEX_SIZE)).astype(np.int32), 0, h - 1)
    xs = np.clip((np.linspace(0, w - 1, TEX_SIZE)).astype(np.int32), 0, w - 1)
    return arr[ys[:, None], xs[None, :]].copy()

def build_weathered_maps(seed, r_min, r_max, grime_strength, wood_grain=False):
    n1 = make_tileable_noise(TEX_SIZE, seed)
    n2 = make_tileable_noise(TEX_SIZE, seed + 137)
    if wood_grain:
        ys = np.linspace(0, 18.0 * math.pi, TEX_SIZE)[:, None]
        grain = 0.5 + 0.5 * np.sin(ys + n1 * 4.5)
        n1 = 0.55 * n1 + 0.45 * grain

    rough = r_min + (r_max - r_min) * (0.65 * n1 + 0.35 * n2)
    rough_rgb = np.stack([rough, rough, rough], axis=-1)

    ao = np.clip(0.76 + 0.24 * (0.7 * n1 + 0.3 * (1.0 - np.abs(n2 - 0.5) * 2.0)), 0.70, 1.0)
    ao_rgb = np.stack([ao, ao, ao], axis=-1)

    gx = np.roll(n2, -1, axis=1) - np.roll(n2, 1, axis=1)
    gy = np.roll(n2, -1, axis=0) - np.roll(n2, 1, axis=0)
    strength = 1.8
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    norm_rgb = np.stack([nx * inv_len * 0.5 + 0.5, ny * inv_len * 0.5 + 0.5, nz * inv_len * 0.5 + 0.5], axis=-1)

    grime = 1.0 - grime_strength * (1.0 - n1)
    return rough_rgb, ao_rgb, norm_rgb, grime

def upgrade_prop(src_dir, filename, idx):
    src_path = os.path.join(src_dir, filename)
    dst_path = os.path.join(DST_DIR, filename)
    tune = PROP_TUNING.get(filename, {"metallic": 0.05, "r_min": 0.45, "r_max": 0.68, "grime": 0.10})

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_path)

    for obj in list(bpy.context.scene.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh objects in {filename}")

    bpy.context.view_layer.update()
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for o in mesh_objs:
        mw = o.matrix_world
        for v in o.data.vertices:
            p = mw @ v.co
            mins.x = min(mins.x, p.x); mins.y = min(mins.y, p.y); mins.z = min(mins.z, p.z)
            maxs.x = max(maxs.x, p.x); maxs.y = max(maxs.y, p.y); maxs.z = max(maxs.z, p.z)

    cx = 0.5 * (mins.x + maxs.x)
    cy = 0.5 * (mins.y + maxs.y)
    shift = Vector((-cx, -cy, -mins.z))
    for o in bpy.context.scene.objects:
        if o.parent is None:
            o.location += shift
    bpy.context.view_layer.update()

    for o in mesh_objs:
        if not o.data.uv_layers:
            uv_layer = o.data.uv_layers.new(name="UVMap")
            for poly in o.data.polygons:
                n = poly.normal
                ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
                for li in poly.loop_indices:
                    v = o.data.vertices[o.data.loops[li].vertex_index].co
                    if az >= ax and az >= ay:
                        uv_layer.data[li].uv = (v.x * 0.8 + 0.5, v.y * 0.8 + 0.5)
                    elif ax >= ay:
                        uv_layer.data[li].uv = (v.y * 0.8 + 0.5, v.z * 0.8 + 0.5)
                    else:
                        uv_layer.data[li].uv = (v.x * 0.8 + 0.5, v.z * 0.8 + 0.5)

    rough_rgb, ao_rgb, norm_rgb, grime = build_weathered_maps(
        seed=2000 + idx * 73,
        r_min=tune["r_min"],
        r_max=tune["r_max"],
        grime_strength=tune["grime"],
        wood_grain=tune.get("wood_grain", False),
    )
    stem = os.path.splitext(filename)[0]
    img_rough = save_and_load_image(f"{stem}_rough", rough_rgb, "Non-Color")
    img_ao = save_and_load_image(f"{stem}_ao", ao_rgb, "Non-Color")
    img_norm = save_and_load_image(f"{stem}_norm", norm_rgb, "Non-Color")
    ao_group = get_ao_group()

    weathered_tex_cache = {}
    processed_mats = {}

    for o in mesh_objs:
        if len(o.data.materials) == 0:
            m_default = bpy.data.materials.new(name=f"{o.name}_PBR")
            o.data.materials.append(m_default)
        for slot_idx, old_mat in enumerate(o.data.materials):
            if old_mat is None:
                continue
            if old_mat.name in processed_mats:
                o.data.materials[slot_idx] = processed_mats[old_mat.name]
                continue

            base_col, src_img = extract_source_color_and_image(old_mat)
            new_mat = bpy.data.materials.new(name=f"{old_mat.name}_PBR")
            new_mat.use_nodes = True
            nt = new_mat.node_tree
            nt.nodes.clear()

            out = nt.nodes.new("ShaderNodeOutputMaterial")
            bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
            bsdf.inputs["Metallic"].default_value = tune["metallic"]

            tex_base = nt.nodes.new("ShaderNodeTexImage")
            if src_img is not None:
                if src_img.name not in weathered_tex_cache:
                    arr = resample_blender_image_rgb(src_img)
                    if arr is not None:
                        if tune.get("car_neutralize"):
                            # Brighten & neutralize saturated body paint regions so Three.js instanceColor
                            # tints cleanly into 5 realistic vivid car colors while keeping tires/trim dark!
                            luma = 0.299 * arr[:, :, 0] + 0.587 * arr[:, :, 1] + 0.114 * arr[:, :, 2]
                            sat = arr.max(axis=2) - arr.min(axis=2)
                            is_body = (sat > 0.14) & (luma > 0.14)
                            bright_neutral = np.clip(0.84 + 0.12 * luma, 0.0, 0.98)
                            for c in range(3):
                                arr[:, :, c] = np.where(is_body, bright_neutral, np.clip(arr[:, :, c] * 1.18 + 0.04, 0.0, 1.0))
                        else:
                            # Preserve crisp Kenney colors with slight lift so nothing crushes under night lighting
                            arr = np.clip(arr * 1.08 + 0.03, 0.0, 1.0)
                        for c in range(3):
                            arr[:, :, c] = np.clip(arr[:, :, c] * grime, 0.0, 1.0)
                        weathered_tex_cache[src_img.name] = save_and_load_image(
                            f"{stem}_albedo_{len(weathered_tex_cache)}", arr, "sRGB"
                        )
                    else:
                        weathered_tex_cache[src_img.name] = src_img
                tex_base.image = weathered_tex_cache[src_img.name]
            else:
                override = SOLID_OVERRIDES.get((filename, old_mat.name.lower()))
                if override is not None:
                    srgb = override
                else:
                    srgb = [pow(max(0.0, min(1.0, c)), 1.0 / 2.2) for c in base_col[:3]]
                    # Ensure solid furniture colors are never crushed dark
                    if max(srgb) < 0.25:
                        srgb = [min(1.0, c * 1.6 + 0.15) for c in srgb]
                arr = np.ones((TEX_SIZE, TEX_SIZE, 3), dtype=np.float32)
                for c in range(3):
                    arr[:, :, c] = np.clip(srgb[c] * grime, 0.0, 1.0)
                tex_base.image = save_and_load_image(f"{stem}_{old_mat.name}_albedo", arr, "sRGB")

            nt.links.new(tex_base.outputs["Color"], bsdf.inputs["Base Color"])

            tex_r = nt.nodes.new("ShaderNodeTexImage")
            tex_r.image = img_rough
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

            tex_n = nt.nodes.new("ShaderNodeTexImage")
            tex_n.image = img_norm
            n_map = nt.nodes.new("ShaderNodeNormalMap")
            n_map.inputs["Strength"].default_value = 0.45
            nt.links.new(tex_n.outputs["Color"], n_map.inputs["Color"])
            nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

            tex_ao = nt.nodes.new("ShaderNodeTexImage")
            tex_ao.image = img_ao
            ao_node = nt.nodes.new("ShaderNodeGroup")
            ao_node.node_tree = ao_group
            nt.links.new(tex_ao.outputs["Color"], ao_node.inputs["Occlusion"])

            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
            processed_mats[old_mat.name] = new_mat
            o.data.materials[slot_idx] = new_mat

    for o in bpy.context.scene.objects:
        o.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=dst_path,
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

def inspect_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2
    chunk_len, chunk_type = struct.unpack_from("<I4s", data, 12)
    j = json.loads(data[20:20 + chunk_len].decode("utf-8"))
    boff = 20 + chunk_len + 8
    mats = j.get("materials", [])
    ao_count = sum(1 for m in mats if "occlusionTexture" in m)
    unlit_count = sum(1 for m in mats if "KHR_materials_unlit" in m.get("extensions", {}))
    cams = len(j.get("cameras", []))
    lights = len(j.get("extensions", {}).get("KHR_lights_punctual", {}).get("lights", []))
    img_sizes = [j["bufferViews"][img["bufferView"]]["byteLength"] for img in j.get("images", [])]
    return {
        "kb": round(len(data) / 1024.0, 1),
        "mats": len(mats),
        "ao": ao_count,
        "unlit": unlit_count,
        "cams": cams,
        "lights": lights,
        "min_img_bytes": min(img_sizes) if img_sizes else 0,
    }

def main():
    import sys
    pack2_only = "--pack2-only" in sys.argv
    dirs = [SRC_DIRS[1]] if pack2_only else SRC_DIRS
    entries = []
    for d in dirs:
        if os.path.isdir(d):
            for fn in sorted(f for f in os.listdir(d) if f.endswith(".glb")):
                entries.append((d, fn))
    print(f"Wave 8 Upgrading {len(entries)} CC0 GLBs -> {DST_DIR}")
    for i, (src_dir, fn) in enumerate(entries):
        upgrade_prop(src_dir, fn, i + (12 if pack2_only else 0))
        stats = inspect_glb(os.path.join(DST_DIR, fn))
        print(f"  [OK] {fn}: {stats['kb']} KB | mats={stats['mats']} | AO={stats['ao']}/{stats['mats']} | minImgBytes={stats['min_img_bytes']}")
        assert stats["unlit"] == 0, f"Unlit remained in {fn}"
        assert stats["ao"] == stats["mats"] and stats["mats"] > 0, f"Missing AO in {fn}"
        assert stats["cams"] == 0 and stats["lights"] == 0, f"Camera/light in {fn}"
        assert stats["min_img_bytes"] > 1200, f"Blank/black texture suspected in {fn}: minImgBytes={stats['min_img_bytes']}"
    print(f"ALL {len(entries)} CC0 PROPS UPGRADED WITH VIVID PBR+AO!")

if __name__ == "__main__":
    main()
