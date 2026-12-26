#!/usr/bin/env python3
"""Mobile-optimize all 8 Wave 14 GLBs (<= 1.6 MB each, 100% occlusionTexture AO, 0 transmission)."""
import io, json, os, struct
from PIL import Image

JOBS = [
    # Mila's 3 Shop Hero Displays
    ("team-staging/mila-wave14-shops/shop_area51_ufo_display.glb", "public/models/props/shop_area51_ufo_display.glb"),
    ("team-staging/mila-wave14-shops/shop_crystal_cave_showcase.glb", "public/models/props/shop_crystal_cave_showcase.glb"),
    ("team-staging/mila-wave14-shops/shop_terracotta_warrior_stand.glb", "public/models/props/shop_terracotta_warrior_stand.glb"),
    # Finja's 2 Event Mini-Bosses
    ("team-staging/finja-wave14-bosses/boss_bio_bauer.glb", "public/models/characters/boss_bio_bauer.glb"),
    ("team-staging/finja-wave14-bosses/boss_goldzahn_grigor.glb", "public/models/characters/boss_goldzahn_grigor.glb"),
    # Lena's 3 Shop Signature Weapons
    ("team-staging/lena-wave14-weapons/grav_baton_area51.glb", "public/models/weapons/grav_baton_area51.glb"),
    ("team-staging/lena-wave14-weapons/quartz_saber.glb", "public/models/weapons/quartz_saber.glb"),
    ("team-staging/lena-wave14-weapons/goldbar_hammer.glb", "public/models/weapons/goldbar_hammer.glb"),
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
        # Strip any transmission extension defensively
        exts = mat.get("extensions")
        if exts and "KHR_materials_transmission" in exts:
            del exts["KHR_materials_transmission"]
            mat["alphaMode"] = "BLEND"

    images = gltf.get("images", [])
    img_bv_indices = {}
    for idx, img in enumerate(images):
        if "bufferView" in img:
            img_bv_indices[img["bufferView"]] = idx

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

all_ok = True
for src, dst in JOBS:
    old_b, new_b, mats, ao, trans = compress_glb(src, dst, max_size=512, jpeg_q=84)
    if new_b > 1_600_000:
        old_b, new_b, mats, ao, trans = compress_glb(src, dst, max_size=384, jpeg_q=78)
    if new_b > 1_600_000:
        old_b, new_b, mats, ao, trans = compress_glb(src, dst, max_size=256, jpeg_q=74)
    ok = (new_b <= 1_600_000) and (ao == mats) and (trans == 0)
    if not ok:
        all_ok = False
    print(f"{'OK' if ok else 'FAIL'} {os.path.basename(dst):34s} {old_b/1e6:5.2f}MB -> {new_b/1e6:4.2f}MB | mats={mats:2d} AO={ao:2d}/{mats:2d} trans={trans}")

if not all_ok:
    raise SystemExit(1)
