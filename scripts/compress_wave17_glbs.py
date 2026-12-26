#!/usr/bin/env python3
"""Mobile-optimize Wave 17 Living-Mall AAA GLBs (<= 0.75 MB each, <= 5 prims, 100% occlusionTexture AO, 0 transmission, 512px PBR)."""
import io, json, os, struct
from PIL import Image

JOBS = [
    ("team-staging/mila-wave17-living-mall/prop_breakable_supply_crate.glb", "public/models/props/prop_breakable_supply_crate.glb", 80),
    ("team-staging/mila-wave17-living-mall/prop_mall_info_kiosk.glb", "public/models/props/prop_mall_info_kiosk.glb", 80),
    ("team-staging/mila-wave17-living-mall/prop_holiday_vending_deluxe.glb", "public/models/props/prop_holiday_vending_deluxe.glb", 80),
    ("team-staging/finja-wave17-world/prop_zombie_barricade_gate.glb", "public/models/props/prop_zombie_barricade_gate.glb", 78),
]

def pad4(b: bytes, fill: bytes = b"\x00") -> bytes:
    rem = len(b) % 4
    return b if rem == 0 else b + fill * (4 - rem)

def compress_glb(src_path: str, dst_path: str, max_size: int = 512, jpeg_q: int = 80):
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
    ao_mats = 0
    total_mats = len(gltf.get("materials", []))
    prim_count = sum(len(m.get("primitives", [])) for m in gltf.get("meshes", []))
    trans_count = 0
    for mat in gltf.get("materials", []):
        if "occlusionTexture" in mat:
            ao_mats += 1
        if mat.get("alphaMode") in ("BLEND", "MASK"):
            pbr = mat.get("pbrMetallicRoughness", {})
            bct = pbr.get("baseColorTexture")
            if bct is not None:
                tex = textures[bct["index"]]
                if "source" in tex:
                    alpha_images.add(tex["source"])
        exts = mat.get("extensions")
        if exts and "KHR_materials_transmission" in exts:
            trans_count += 1
            del exts["KHR_materials_transmission"]
            mat["alphaMode"] = "BLEND"
            if not exts:
                del exts
    if "extensionsUsed" in gltf and "KHR_materials_transmission" in gltf["extensionsUsed"]:
        gltf["extensionsUsed"].remove("KHR_materials_transmission")
        if not gltf["extensionsUsed"]:
            del gltf["extensionsUsed"]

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

        padded = pad4(raw, b"\x00")
        bv["byteOffset"] = cur_offset
        bv["byteLength"] = len(raw)
        new_chunks.append(padded)
        cur_offset += len(padded)

    new_bin = b"".join(new_chunks)
    if gltf.get("buffers"):
        gltf["buffers"][0]["byteLength"] = len(new_bin)

    new_json = pad4(json.dumps(gltf, separators=(",", ":")).encode("utf-8"), b" ")
    total_size = 12 + 8 + len(new_json) + 8 + len(new_bin)
    out = bytearray()
    out += struct.pack("<III", 0x46546C67, 2, total_size)
    out += struct.pack("<II", len(new_json), 0x4E4F534A)
    out += new_json
    out += struct.pack("<II", len(new_bin), 0x004E4942)
    out += new_bin

    os.makedirs(os.path.dirname(dst_path), exist_ok=True)
    with open(dst_path, "wb") as f:
        f.write(out)

    mb_in = len(data) / (1024 * 1024)
    mb_out = len(out) / (1024 * 1024)
    assert mb_out <= 0.75, f"{dst_path} exceeded 0.75 MB: {mb_out:.2f} MB"
    assert prim_count <= 5, f"{dst_path} exceeded 5 prims: {prim_count}"
    assert ao_mats == total_mats, f"{dst_path} missing AO: {ao_mats}/{total_mats}"
    print(f"OK {dst_path}: {mb_in:.2f} MB -> {mb_out:.2f} MB | prims: {prim_count} | AO: {ao_mats}/{total_mats} | trans_removed: {trans_count} | imgs: {len(images)}")

if __name__ == "__main__":
    for s, d, q in JOBS:
        compress_glb(s, d, max_size=512, jpeg_q=q)
