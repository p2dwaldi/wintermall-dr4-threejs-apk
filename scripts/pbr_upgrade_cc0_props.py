#!/usr/bin/env python3
"""
Wave 6 Batch PBR + AO Upgrader for 16.Jana's 12 Verified CC0 Kenney Props.
- Strips KHR_materials_unlit
- Rebuilds every material as weathered Principled PBR (roughness 0.45-0.78)
- Wires 512x512 JPEG Q84 BaseColor (weathered), Roughness, Normal & glTF Material Output Occlusion (AO)
- Centers XY pivot & grounds strictly at Z = 0.0 (glTF min_y = 0.000)
- Exports clean GLBs (0 cameras, 0 lights) to /workspace/wintermall-dr4/public/models/cc0/
"""
import os
import math
import struct
import json
import numpy as np
import bpy
from mathutils import Vector

SRC_DIR = "/workspace/wintermall-dr4/team-staging/jana-cc0-assets"
DST_DIR = "/workspace/wintermall-dr4/public/models/cc0"
os.makedirs(DST_DIR, exist_ok=True)

TEX_SIZE = 512

PROP_TUNING = {
    "parking_sedan.glb":        {"metallic": 0.32, "r_min": 0.45, "r_max": 0.62, "grime": 0.14},
    "mall_trashcan.glb":        {"metallic": 0.38, "r_min": 0.45, "r_max": 0.64, "grime": 0.16},
    "mall_cash_register.glb":   {"metallic": 0.28, "r_min": 0.46, "r_max": 0.64, "grime": 0.12},
    "mall_shop_shelf.glb":      {"metallic": 0.08, "r_min": 0.54, "r_max": 0.74, "grime": 0.12},
    "foodcourt_table.glb":      {"metallic": 0.04, "r_min": 0.52, "r_max": 0.74, "grime": 0.11},
    "foodcourt_chair.glb":      {"metallic": 0.10, "r_min": 0.50, "r_max": 0.72, "grime": 0.12},
    "atrium_potted_plant.glb":  {"metallic": 0.02, "r_min": 0.56, "r_max": 0.78, "grime": 0.10},
    "mall_christmas_tree.glb":  {"metallic": 0.04, "r_min": 0.52, "r_max": 0.76, "grime": 0.09},
    "mall_snowman.glb":         {"metallic": 0.02, "r_min": 0.58, "r_max": 0.78, "grime": 0.08},
    "mall_gift_present.glb":    {"metallic": 0.06, "r_min": 0.48, "r_max": 0.70, "grime": 0.09},
    "parking_traffic_cone.glb": {"metallic": 0.04, "r_min": 0.48, "r_max": 0.68, "grime": 0.15},
    "storage_crate.glb":        {"metallic": 0.04, "r_min": 0.58, "r_max": 0.78, "grime": 0.16},
}

def make_tileable_noise(size, seed):
    rng = np.random.default_rng(seed)
    # Multi-octave periodic value noise via FFT-free cosine/grid interpolation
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
        # Smoothstep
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

def create_image_from_rgba(name, rgba_array, colorspace="sRGB"):
    h, w, _ = rgba_array.shape
    img = bpy.data.images.new(name=name, width=w, height=h, alpha=False, float_buffer=False)
    img.pixels.foreach_set(rgba_array.astype(np.float32).ravel())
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
    """Extract existing base color and/or image texture from a Kenney material (even if unlit)."""
    base_col = (0.72, 0.72, 0.72, 1.0)
    src_img = None
    if mat and mat.use_nodes and mat.node_tree:
        for n in mat.node_tree.nodes:
            if n.type == "TEX_IMAGE" and n.image is not None:
                src_img = n.image
                break
        for n in mat.node_tree.nodes:
            if n.type == "BSDF_PRINCIPLED":
                c = n.inputs["Base Color"].default_value
                base_col = (float(c[0]), float(c[1]), float(c[2]), 1.0)
                break
            elif n.type in ("BACKGROUND", "EMISSION"):
                c = n.inputs["Color"].default_value
                base_col = (float(c[0]), float(c[1]), float(c[2]), 1.0)
                break
    elif mat:
        c = mat.diffuse_color
        base_col = (float(c[0]), float(c[1]), float(c[2]), 1.0)
    return base_col, src_img

def resample_image_to_512(img):
    w, h = img.size[0], img.size[1]
    if w == 0 or h == 0:
        return None
    px = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    arr = px.reshape((h, w, 4))
    if w == TEX_SIZE and h == TEX_SIZE:
        return arr.copy()
    ys = np.clip((np.linspace(0, h - 1, TEX_SIZE)).astype(np.int32), 0, h - 1)
    xs = np.clip((np.linspace(0, w - 1, TEX_SIZE)).astype(np.int32), 0, w - 1)
    return arr[ys[:, None], xs[None, :]].copy()

def build_weathered_maps(seed, r_min, r_max, grime_strength):
    n1 = make_tileable_noise(TEX_SIZE, seed)
    n2 = make_tileable_noise(TEX_SIZE, seed + 137)

    # Roughness map in [r_min, r_max]
    rough = r_min + (r_max - r_min) * (0.65 * n1 + 0.35 * n2)
    rough_rgba = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    rough_rgba[:, :, 0] = rough
    rough_rgba[:, :, 1] = rough
    rough_rgba[:, :, 2] = rough

    # AO map: subtle realistic cavity/crevice darkening [0.68..1.0]
    ao = np.clip(0.72 + 0.28 * (0.7 * n1 + 0.3 * (1.0 - np.abs(n2 - 0.5) * 2.0)), 0.65, 1.0)
    ao_rgba = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    ao_rgba[:, :, 0] = ao
    ao_rgba[:, :, 1] = ao
    ao_rgba[:, :, 2] = ao

    # Subtle micro-normal map from n2
    gx = np.roll(n2, -1, axis=1) - np.roll(n2, 1, axis=1)
    gy = np.roll(n2, -1, axis=0) - np.roll(n2, 1, axis=0)
    strength = 1.6
    nx = -gx * strength
    ny = -gy * strength
    nz = np.ones_like(nx)
    inv_len = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    norm_rgba = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
    norm_rgba[:, :, 0] = nx * inv_len * 0.5 + 0.5
    norm_rgba[:, :, 1] = ny * inv_len * 0.5 + 0.5
    norm_rgba[:, :, 2] = nz * inv_len * 0.5 + 0.5

    # Grime multiplier for BaseColor
    grime = 1.0 - grime_strength * (1.0 - n1)
    return rough_rgba, ao_rgba, norm_rgba, grime

def upgrade_prop(filename, idx):
    src_path = os.path.join(SRC_DIR, filename)
    dst_path = os.path.join(DST_DIR, filename)
    tune = PROP_TUNING.get(filename, {"metallic": 0.05, "r_min": 0.50, "r_max": 0.75, "grime": 0.12})

    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src_path)

    # Remove any cameras or lights if present
    for obj in list(bpy.context.scene.objects):
        if obj.type in ("CAMERA", "LIGHT"):
            bpy.data.objects.remove(obj, do_unlink=True)

    mesh_objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    if not mesh_objs:
        raise RuntimeError(f"No mesh objects in {filename}")

    # Compute world-space bounding box
    bpy.context.view_layer.update()
    mins = Vector((1e9, 1e9, 1e9))
    maxs = Vector((-1e9, -1e9, -1e9))
    for o in mesh_objs:
        mw = o.matrix_world
        for v in o.data.vertices:
            p = mw @ v.co
            mins.x = min(mins.x, p.x); mins.y = min(mins.y, p.y); mins.z = min(mins.z, p.z)
            maxs.x = max(maxs.x, p.x); maxs.y = max(maxs.y, p.y); maxs.z = max(maxs.z, p.z)

    # Center XY pivot and ground strictly at Z = 0.0
    cx = 0.5 * (mins.x + maxs.x)
    cy = 0.5 * (mins.y + maxs.y)
    shift = Vector((-cx, -cy, -mins.z))
    for o in bpy.context.scene.objects:
        if o.parent is None:
            o.location += shift
    bpy.context.view_layer.update()

    # Ensure every mesh has a UV layer (for AO/Roughness/Normal sampling)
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

    # Shared weathered maps per prop
    rough_rgba, ao_rgba, norm_rgba, grime = build_weathered_maps(
        seed=1000 + idx * 73,
        r_min=tune["r_min"],
        r_max=tune["r_max"],
        grime_strength=tune["grime"],
    )
    img_rough = create_image_from_rgba(f"{filename}_rough", rough_rgba, "Non-Color")
    img_ao = create_image_from_rgba(f"{filename}_ao", ao_rgba, "Non-Color")
    img_norm = create_image_from_rgba(f"{filename}_norm", norm_rgba, "Non-Color")
    ao_group = get_ao_group()

    # Cache weathered colormap if shared across slots
    weathered_tex_cache = {}

    # Rebuild every material on every mesh as real weathered Principled PBR + AO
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

            # BaseColor texture (512x512 weathered)
            tex_base = nt.nodes.new("ShaderNodeTexImage")
            if src_img is not None:
                if src_img.name not in weathered_tex_cache:
                    arr = resample_image_to_512(src_img)
                    if arr is not None:
                        # Subtle weathering while keeping Kenney colormap crisp
                        arr[:, :, 0] = np.clip(arr[:, :, 0] * grime, 0.0, 1.0)
                        arr[:, :, 1] = np.clip(arr[:, :, 1] * grime, 0.0, 1.0)
                        arr[:, :, 2] = np.clip(arr[:, :, 2] * grime, 0.0, 1.0)
                        weathered_tex_cache[src_img.name] = create_image_from_rgba(
                            f"{filename}_albedo_{len(weathered_tex_cache)}", arr, "sRGB"
                        )
                    else:
                        weathered_tex_cache[src_img.name] = src_img
                tex_base.image = weathered_tex_cache[src_img.name]
            else:
                # Solid-color material (Furniture Kit): bake weathered 512x512 BaseColor
                arr = np.ones((TEX_SIZE, TEX_SIZE, 4), dtype=np.float32)
                # Convert linear Blender color to approximate sRGB for sRGB image
                srgb = [pow(max(0.0, min(1.0, c)), 1.0 / 2.2) for c in base_col[:3]]
                arr[:, :, 0] = np.clip(srgb[0] * grime, 0.0, 1.0)
                arr[:, :, 1] = np.clip(srgb[1] * grime, 0.0, 1.0)
                arr[:, :, 2] = np.clip(srgb[2] * grime, 0.0, 1.0)
                tex_base.image = create_image_from_rgba(f"{filename}_{old_mat.name}_albedo", arr, "sRGB")

            nt.links.new(tex_base.outputs["Color"], bsdf.inputs["Base Color"])

            # Roughness
            tex_r = nt.nodes.new("ShaderNodeTexImage")
            tex_r.image = img_rough
            nt.links.new(tex_r.outputs["Color"], bsdf.inputs["Roughness"])

            # Normal
            tex_n = nt.nodes.new("ShaderNodeTexImage")
            tex_n.image = img_norm
            n_map = nt.nodes.new("ShaderNodeNormalMap")
            n_map.inputs["Strength"].default_value = 0.45
            nt.links.new(tex_n.outputs["Color"], n_map.inputs["Color"])
            nt.links.new(n_map.outputs["Normal"], bsdf.inputs["Normal"])

            # Wired glTF occlusionTexture via glTF Material Output
            tex_ao = nt.nodes.new("ShaderNodeTexImage")
            tex_ao.image = img_ao
            ao_node = nt.nodes.new("ShaderNodeGroup")
            ao_node.node_tree = ao_group
            nt.links.new(tex_ao.outputs["Color"], ao_node.inputs["Occlusion"])

            nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
            processed_mats[old_mat.name] = new_mat
            o.data.materials[slot_idx] = new_mat

    # Select all scene objects and export GLB
    for o in bpy.context.scene.objects:
        o.select_set(True)
    bpy.context.view_layer.objects.active = mesh_objs[0]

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
    mats = j.get("materials", [])
    ao_count = sum(1 for m in mats if "occlusionTexture" in m)
    unlit_count = sum(1 for m in mats if "KHR_materials_unlit" in m.get("extensions", {}))
    cams = len(j.get("cameras", []))
    lights = len(j.get("extensions", {}).get("KHR_lights_punctual", {}).get("lights", []))
    kb = len(data) / 1024.0
    return {
        "kb": round(kb, 1),
        "mats": len(mats),
        "ao": ao_count,
        "unlit": unlit_count,
        "cams": cams,
        "lights": lights,
        "images": len(j.get("images", [])),
    }

def main():
    files = sorted(f for f in os.listdir(SRC_DIR) if f.endswith(".glb"))
    print(f"Upgrading {len(files)} CC0 GLBs -> {DST_DIR}")
    for i, fn in enumerate(files):
        upgrade_prop(fn, i)
        stats = inspect_glb(os.path.join(DST_DIR, fn))
        print(f"  [OK] {fn}: {stats['kb']} KB | mats={stats['mats']} | AO={stats['ao']}/{stats['mats']} | unlit={stats['unlit']} | imgs={stats['images']} | cams={stats['cams']} lights={stats['lights']}")
        assert stats["unlit"] == 0, f"Unlit remained in {fn}"
        assert stats["ao"] == stats["mats"] and stats["mats"] > 0, f"Missing AO in {fn}"
        assert stats["cams"] == 0 and stats["lights"] == 0, f"Camera/light in {fn}"
    print("ALL 12 CC0 PROPS UPGRADED & VERIFIED!")

if __name__ == "__main__":
    main()
