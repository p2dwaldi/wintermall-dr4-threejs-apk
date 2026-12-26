#!/usr/bin/env python3
"""Compress Wave 12 GLBs to mobile-friendly <= 2.5 MB while keeping 100% occlusionTexture AO & alpha PNGs."""
import io
import json
import os
import struct
from PIL import Image

JOBS = [
    # Mila Wave 13 Props
    ("team-staging/mila-wave13/ug_warehouse_rack_loaded.glb", "public/models/props/ug_warehouse_rack_loaded.glb"),
    ("team-staging/mila-wave13/backhouse_swing_door_frame.glb", "public/models/props/backhouse_swing_door_frame.glb"),
    ("team-staging/mila-wave13/ug_generator_unit.glb", "public/models/props/ug_generator_unit.glb"),
    ("team-staging/mila-wave13/mall_minigolf_christmas_hole.glb", "public/models/props/mall_minigolf_christmas_hole.glb"),
    # Lena Wave 13 Props
    ("team-staging/lena-wave13-props/prop_roulette_wheel_mall.glb", "public/models/props/prop_roulette_wheel_mall.glb"),
    ("team-staging/lena-wave13-props/prop_lawnmower_chaos.glb", "public/models/props/prop_lawnmower_chaos.glb"),
    ("team-staging/lena-wave13-props/prop_loading_dock_pallet_jack.glb", "public/models/props/prop_loading_dock_pallet_jack.glb"),
    # Finja Wave 13 Zombies
    ("team-staging/finja-wave13/zombie_warehouse_boss.glb", "public/models/characters/zombie_warehouse_boss.glb"),
    ("team-staging/finja-wave13/zombie_vault_guard.glb", "public/models/characters/zombie_vault_guard.glb"),
    # Jana CC0 Pack #3 & #4
    ("team-staging/jana-cc0-wave3/parking_winter_suv.glb", "public/models/cc0/parking_winter_suv.glb"),
    ("team-staging/jana-cc0-wave3/parking_streetlamp.glb", "public/models/cc0/parking_streetlamp.glb"),
    ("team-staging/jana-cc0-wave3/parking_dumpster.glb", "public/models/cc0/parking_dumpster.glb"),
    ("team-staging/jana-cc0-wave3/parking_shopping_cart.glb", "public/models/cc0/parking_shopping_cart.glb"),
    ("team-staging/jana-cc0-wave4/garage_delivery_van.glb", "public/models/cc0/garage_delivery_van.glb"),
    ("team-staging/jana-cc0-wave4/garage_compact_car.glb", "public/models/cc0/garage_compact_car.glb"),
    ("team-staging/jana-cc0-wave4/garage_concrete_barrier.glb", "public/models/cc0/garage_concrete_barrier.glb"),
    ("team-staging/jana-cc0-wave4/delivery_handtruck_or_forklift.glb", "public/models/cc0/delivery_handtruck_or_forklift.glb"),
    ("team-staging/jana-cc0-wave4/storage_oil_barrel.glb", "public/models/cc0/storage_oil_barrel.glb"),
    ("team-staging/jana-cc0-wave4/storage_wood_crate_pallet.glb", "public/models/cc0/storage_wood_crate_pallet.glb"),
    ("team-staging/jana-cc0-wave4/basement_workbench.glb", "public/models/cc0/basement_workbench.glb"),
    ("team-staging/jana-cc0-wave4/basement_control_cabinet.glb", "public/models/cc0/basement_control_cabinet.glb"),
]

def pad4(b: bytes, fill: bytes = b"\x00") -> bytes:
    rem = len(b) % 4
    return b if rem == 0 else b + fill * (4 - rem)

def compress_glb(src_path: str, dst_path: str, max_size: int = 512, jpeg_q: int = 84):
    with open(src_path, "rb") as f:
        data = f.read()
    magic, version, total_len = struct.unpack_from("<III", data, 0)
    assert magic == 0x46546C67, f"Not GLB: {src_path}"
    json_len, json_type = struct.unpack_from("<II", data, 12)
    assert json_type == 0x4E4F534A
    gltf = json.loads(data[20 : 20 + json_len].decode("utf-8"))
    bin_off = 20 + json_len
    bin_len, bin_type = struct.unpack_from("<II", data, bin_off)
    assert bin_type == 0x004E4942
    bin_data = data[bin_off + 8 : bin_off + 8 + bin_len]

    # Find images used by alphaMode BLEND/MASK baseColorTexture
    textures = gltf.get("textures", [])
    alpha_images = set()
    for mat in gltf.get("materials", []):
        if mat.get("alphaMode") in ("BLEND", "MASK"):
            pbr = mat.get("pbrMetallicRoughness", {})
            bct = pbr.get("baseColorTexture")
            if bct is not None:
                tex = textures[bct["index"]]
                if "source" in tex:
                    alpha_images.add(tex["source"])

    # Identify image bufferViews
    images = gltf.get("images", [])
    img_bv_indices = {}
    for idx, img in enumerate(images):
        if "bufferView" in img:
            img_bv_indices[img["bufferView"]] = idx

    # Rebuild binary buffer: keep non-image bufferViews untouched, replace image bufferViews
    new_chunks = []
    cur_offset = 0
    for bv_idx, bv in enumerate(gltf.get("bufferViews", [])):
        off = bv.get("byteOffset", 0)
        length = bv["byteLength"]
        raw = bin_data[off : off + length]

        if bv_idx in img_bv_indices:
            img_idx = img_bv_indices[bv_idx]
            im = Image.open(io.BytesIO(raw))
            has_real_alpha = False
            if im.mode in ("RGBA", "LA") or (im.mode == "P" and "transparency" in im.info):
                rgba = im.convert("RGBA")
                extrema = rgba.getextrema()[3]
                if extrema[0] < 250:
                    has_real_alpha = True
            keep_png = (img_idx in alpha_images) or has_real_alpha

            # Resize if larger than max_size
            w, h = im.size
            if max(w, h) > max_size:
                scale = max_size / float(max(w, h))
                im = im.resize((max(1, int(round(w * scale))), max(1, int(round(h * scale)))), Image.LANCZOS)

            buf = io.BytesIO()
            if keep_png:
                im.convert("RGBA").save(buf, format="PNG", optimize=True)
                images[img_idx]["mimeType"] = "image/png"
            else:
                im.convert("RGB").save(buf, format="JPEG", quality=jpeg_q, optimize=True)
                images[img_idx]["mimeType"] = "image/jpeg"
            raw = buf.getvalue()

        # Align to 4 bytes
        pad_len = (4 - (cur_offset % 4)) % 4
        if pad_len:
            new_chunks.append(b"\x00" * pad_len)
            cur_offset += pad_len

        bv["byteOffset"] = cur_offset
        bv["byteLength"] = len(raw)
        new_chunks.append(raw)
        cur_offset += len(raw)

    new_bin = pad4(b"".join(new_chunks), b"\x00")
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)

    # Verify occlusionTexture & 0 transmission
    mats = gltf.get("materials", [])
    ao_count = sum(1 for m in mats if "occlusionTexture" in m)
    trans_count = sum(1 for m in mats if "KHR_materials_transmission" in (m.get("extensions") or {}))

    new_json = pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    total = 12 + 8 + len(new_json) + 8 + len(new_bin)
    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    with open(dst_path, "wb") as f:
        f.write(struct.pack("<III", 0x46546C67, 2, total))
        f.write(struct.pack("<II", len(new_json), 0x4E4F534A))
        f.write(new_json)
        f.write(struct.pack("<II", len(new_bin), 0x004E4942))
        f.write(new_bin)

    return len(data), total, len(mats), ao_count, trans_count

for src, dst in JOBS:
    old_b, new_b, mats, ao, trans = compress_glb(src, dst, max_size=512, jpeg_q=84)
    # Ensure every Wave 13 GLB is <= 1.8 MB
    if new_b > 1_800_000:
        old_b, new_b, mats, ao, trans = compress_glb(src, dst, max_size=384, jpeg_q=78)
    if new_b > 1_800_000:
        old_b, new_b, mats, ao, trans = compress_glb(src, dst, max_size=256, jpeg_q=74)
    print(f"{os.path.basename(dst):34s} {old_b/1e6:5.2f}MB -> {new_b/1e6:4.2f}MB | mats={mats:2d} AO={ao:2d}/{mats:2d} trans={trans}")

