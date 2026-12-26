#!/usr/bin/env python3
"""
Surgical GLB hand-vertex skin-weight patcher for DR4 Wintermall Wave 18.
Fixes the hip_z + 0.04 weight-assignment bug diagnosed by Viktoria Kane
(scripts/generate_characters.py:629 missing abs(x) check).

Operates directly on binary GLB buffers so all PBR materials, AO maps, UVs,
normals, and node hierarchies stay byte-for-byte intact.
"""
import argparse
import json
import math
import os
import struct
import sys
import numpy as np

TARGET_GLBS = [
    "public/models/zombie_staff.glb",
    "public/models/zombie_shopper.glb",
    "public/models/zombie_evo_stalker.glb",
    "public/models/boss_maniac.glb",
    "public/models/boss_chef_gino.glb",
    "public/models/boss_black_knight.glb",
    "public/models/boss_rabatt_rainer.glb",
    "public/models/boss_tueftler_tobi.glb",
    "public/models/hank_hero.glb",
]

COMP_DTYPES = {
    5120: np.int8,
    5121: np.uint8,
    5122: np.int16,
    5123: np.uint16,
    5125: np.uint32,
    5126: np.float32,
}
TYPE_COUNTS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    magic, version, length = struct.unpack_from("<4sII", data, 0)
    assert magic == b"glTF" and version == 2, f"Not GLB v2: {path}"
    offset = 12
    json_bytes = None
    bin_bytes = None
    while offset < length:
        chunk_len, chunk_type = struct.unpack_from("<I4s", data, offset)
        offset += 8
        chunk_data = data[offset : offset + chunk_len]
        offset += chunk_len
        if chunk_type == b"JSON":
            json_bytes = chunk_data
        elif chunk_type == b"BIN\x00":
            bin_bytes = bytearray(chunk_data)
    gltf = json.loads(json_bytes.decode("utf-8"))
    return gltf, json_bytes, bin_bytes


def write_glb(path, json_bytes, bin_bytes):
    # Pad chunks to 4-byte alignment
    jb = bytearray(json_bytes)
    while len(jb) % 4 != 0:
        jb.append(0x20)
    bb = bytearray(bin_bytes)
    while len(bb) % 4 != 0:
        bb.append(0x00)
    total_len = 12 + 8 + len(jb) + 8 + len(bb)
    header = struct.pack("<4sII", b"glTF", 2, total_len)
    j_hdr = struct.pack("<I4s", len(jb), b"JSON")
    b_hdr = struct.pack("<I4s", len(bb), b"BIN\x00")
    with open(path, "wb") as f:
        f.write(header)
        f.write(j_hdr)
        f.write(jb)
        f.write(b_hdr)
        f.write(bb)


def get_accessor_view(gltf, bin_bytes, acc_idx):
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    dtype = COMP_DTYPES[acc["componentType"]]
    num_comp = TYPE_COUNTS[acc["type"]]
    count = acc["count"]
    byte_offset = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride")
    elem_size = np.dtype(dtype).itemsize * num_comp
    if stride and stride != elem_size:
        # Non-tightly packed
        arr = np.zeros((count, num_comp), dtype=dtype)
        for i in range(count):
            off = byte_offset + i * stride
            arr[i] = np.frombuffer(bin_bytes, dtype=dtype, count=num_comp, offset=off)
        return arr, byte_offset, stride, dtype, num_comp
    arr = np.frombuffer(bin_bytes, dtype=dtype, count=count * num_comp, offset=byte_offset)
    if num_comp > 1:
        arr = arr.reshape((count, num_comp))
    return arr.copy(), byte_offset, elem_size, dtype, num_comp


def write_accessor_data(bin_bytes, arr, byte_offset, stride, dtype, num_comp):
    elem_size = np.dtype(dtype).itemsize * num_comp
    flat = arr.astype(dtype)
    if stride == elem_size:
        raw = flat.tobytes()
        bin_bytes[byte_offset : byte_offset + len(raw)] = raw
    else:
        for i in range(len(flat)):
            raw = flat[i].tobytes()
            off = byte_offset + i * stride
            bin_bytes[off : off + elem_size] = raw


def quat_to_mat4(q):
    x, y, z, w = q
    m = np.eye(4, dtype=np.float64)
    m[0, 0] = 1 - 2 * (y * y + z * z)
    m[0, 1] = 2 * (x * y - z * w)
    m[0, 2] = 2 * (x * z + y * w)
    m[1, 0] = 2 * (x * y + z * w)
    m[1, 1] = 1 - 2 * (x * x + z * z)
    m[1, 2] = 2 * (y * z - x * w)
    m[2, 0] = 2 * (x * z - y * w)
    m[2, 1] = 2 * (y * z + x * w)
    m[2, 2] = 1 - 2 * (x * x + y * y)
    return m


def rot_x_mat4(rad):
    c, s = math.cos(rad), math.sin(rad)
    m = np.eye(4, dtype=np.float64)
    m[1, 1] = c
    m[1, 2] = -s
    m[2, 1] = s
    m[2, 2] = c
    return m


def node_local_mat(node, extra_rot_x=0.0):
    if "matrix" in node:
        m = np.array(node["matrix"], dtype=np.float64).reshape((4, 4)).T
    else:
        t = node.get("translation", [0.0, 0.0, 0.0])
        r = node.get("rotation", [0.0, 0.0, 0.0, 1.0])
        s = node.get("scale", [1.0, 1.0, 1.0])
        T = np.eye(4, dtype=np.float64)
        T[0, 3], T[1, 3], T[2, 3] = t
        R = quat_to_mat4(r)
        S = np.diag([s[0], s[1], s[2], 1.0])
        m = T @ R @ S
    if extra_rot_x != 0.0:
        m = m @ rot_x_mat4(extra_rot_x)
    return m


def compute_world_mats(gltf, rot_x_by_name):
    nodes = gltf["nodes"]
    parents = {}
    for i, n in enumerate(nodes):
        for ch in n.get("children", []):
            parents[ch] = i
    world = [None] * len(nodes)

    def get_w(idx):
        if world[idx] is not None:
            return world[idx]
        n = nodes[idx]
        loc = node_local_mat(n, rot_x_by_name.get(n.get("name", ""), 0.0))
        if idx in parents:
            w = get_w(parents[idx]) @ loc
        else:
            w = loc
        world[idx] = w
        return w

    for i in range(len(nodes)):
        get_w(i)
    return world


def count_stretched_edges(gltf, bin_bytes, rot_x_by_name):
    skins = gltf.get("skins", [])
    if not skins:
        return 0, 0.0
    skin = skins[0]
    joints = skin["joints"]
    ibm_arr, *_ = get_accessor_view(gltf, bin_bytes, skin["inverseBindMatrices"])
    ibms = [ibm_arr[i].reshape((4, 4)).T.astype(np.float64) for i in range(len(joints))]
    world = compute_world_mats(gltf, rot_x_by_name)
    skin_mats = [world[joints[i]] @ ibms[i] for i in range(len(joints))]

    stretched = 0
    max_len = 0.0
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            if "JOINTS_0" not in attrs or "WEIGHTS_0" not in attrs or "indices" not in prim:
                continue
            pos, *_ = get_accessor_view(gltf, bin_bytes, attrs["POSITION"])
            jnts, *_ = get_accessor_view(gltf, bin_bytes, attrs["JOINTS_0"])
            wgts, *_ = get_accessor_view(gltf, bin_bytes, attrs["WEIGHTS_0"])
            if wgts.dtype != np.float32:
                wgts = wgts.astype(np.float64) / (255.0 if wgts.dtype == np.uint8 else 65535.0)
            else:
                wgts = wgts.astype(np.float64)
            idxs, *_ = get_accessor_view(gltf, bin_bytes, prim["indices"])
            tris = idxs.reshape((-1, 3))

            pos_h = np.hstack([pos.astype(np.float64), np.ones((len(pos), 1))])
            deformed = np.zeros((len(pos), 3), dtype=np.float64)
            for k in range(4):
                wk = wgts[:, k : k + 1]
                jk = jnts[:, k]
                for ji in np.unique(jk):
                    mask = (jk == ji) & (wk[:, 0] > 0)
                    if np.any(mask):
                        deformed[mask] += (pos_h[mask] @ skin_mats[ji].T)[:, :3] * wk[mask]

            e0 = np.vstack([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
            rest_lens = np.linalg.norm(pos[e0[:, 0]] - pos[e0[:, 1]], axis=1)
            def_lens = np.linalg.norm(deformed[e0[:, 0]] - deformed[e0[:, 1]], axis=1)
            bad = (def_lens > 0.15) & (def_lens > rest_lens * 2.5)
            cnt = int(np.sum(bad))
            stretched += cnt
            if cnt > 0:
                max_len = max(max_len, float(np.max(def_lens[bad])))
    return stretched, max_len


def patch_glb(path, dry_run=False):
    gltf, json_bytes, bin_bytes = read_glb(path)
    skins = gltf.get("skins", [])
    if not skins:
        return {"path": path, "skipped": True}
    skin = skins[0]
    joints = skin["joints"]
    joint_names = [gltf["nodes"][ji].get("name", "") for ji in joints]
    if "ArmL" not in joint_names or "ArmR" not in joint_names:
        return {"path": path, "skipped": True, "reason": f"No ArmL/ArmR in {joint_names}"}
    armL_idx = joint_names.index("ArmL")
    armR_idx = joint_names.index("ArmR")

    # Compute character height h = ymax - ymin across all primitives
    ymin, ymax = 1e9, -1e9
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            pos, *_ = get_accessor_view(gltf, bin_bytes, prim["attributes"]["POSITION"])
            ymin = min(ymin, float(pos[:, 1].min()))
            ymax = max(ymax, float(pos[:, 1].max()))
    h = ymax - ymin
    hip_z = h * 0.515
    y_hi = hip_z + (0.065 if 'evo_stalker' in path else 0.04)
    y_lo = y_hi - 0.22  # covers fingers/claws/gloves hanging slightly lower on tall bosses too
    x_thresh = 0.156 * h

    pose = {"ArmL": 0.88, "ArmR": 0.88}
    rest_before, _ = count_stretched_edges(gltf, bin_bytes, {})
    pose_before, max_before = count_stretched_edges(gltf, bin_bytes, pose)

    patched_total = 0
    prim_details = []
    for mi, mesh in enumerate(gltf["meshes"]):
        for pi, prim in enumerate(mesh["primitives"]):
            attrs = prim["attributes"]
            if "JOINTS_0" not in attrs or "WEIGHTS_0" not in attrs:
                continue
            pos, *_ = get_accessor_view(gltf, bin_bytes, attrs["POSITION"])
            jnts, j_off, j_str, j_dt, j_nc = get_accessor_view(gltf, bin_bytes, attrs["JOINTS_0"])
            wgts, w_off, w_str, w_dt, w_nc = get_accessor_view(gltf, bin_bytes, attrs["WEIGHTS_0"])
            is_float = (w_dt == np.float32)
            w_scale = 1.0 if is_float else (255.0 if w_dt == np.uint8 else 65535.0)
            w_f = wgts.astype(np.float64) / w_scale

            changed = 0
            for vi in range(len(pos)):
                x, y, z = float(pos[vi, 0]), float(pos[vi, 1]), float(pos[vi, 2])
                if y_lo < y < y_hi and abs(x) > x_thresh:
                    # Compute current arm weight
                    arm_w = 0.0
                    for k in range(4):
                        if jnts[vi, k] == armL_idx or jnts[vi, k] == armR_idx:
                            arm_w += w_f[vi, k]
                    if arm_w < 0.999:
                        target_joint = armL_idx if x > 0 else armR_idx
                        jnts[vi] = [target_joint, 0, 0, 0]
                        if is_float:
                            wgts[vi] = [1.0, 0.0, 0.0, 0.0]
                        else:
                            wgts[vi] = [int(w_scale), 0, 0, 0]
                        changed += 1

            if changed > 0:
                write_accessor_data(bin_bytes, jnts, j_off, j_str, j_dt, j_nc)
                write_accessor_data(bin_bytes, wgts, w_off, w_str, w_dt, w_nc)
                mat_name = gltf["materials"][prim["material"]].get("name", f"prim{pi}") if "material" in prim else f"prim{pi}"
                prim_details.append(f"{mat_name}:{changed}")
                patched_total += changed

    # Verify weight sums & NaN
    nan_count = 0
    bad_sum = 0
    for mesh in gltf["meshes"]:
        for prim in mesh["primitives"]:
            attrs = prim["attributes"]
            if "WEIGHTS_0" not in attrs:
                continue
            wgts, *_ = get_accessor_view(gltf, bin_bytes, attrs["WEIGHTS_0"])
            w_f = wgts.astype(np.float64) / (1.0 if wgts.dtype == np.float32 else (255.0 if wgts.dtype == np.uint8 else 65535.0))
            nan_count += int(np.isnan(w_f).sum())
            sums = w_f.sum(axis=1)
            bad_sum += int(np.sum(np.abs(sums - 1.0) > 0.01))

    rest_after, _ = count_stretched_edges(gltf, bin_bytes, {})
    pose_after, max_after = count_stretched_edges(gltf, bin_bytes, pose)

    if not dry_run and patched_total > 0:
        write_glb(path, json_bytes, bin_bytes)

    return {
        "path": path,
        "h": round(h, 4),
        "y_band": f"({y_lo:.3f}, {y_hi:.3f})",
        "x_thresh": round(x_thresh, 3),
        "patched_verts": patched_total,
        "prims": prim_details,
        "rest_edges": f"{rest_before}->{rest_after}",
        "pose088_edges": f"{pose_before}->{pose_after}",
        "max_edge": f"{max_before:.3f}m->{max_after:.3f}m",
        "nan": nan_count,
        "bad_sum": bad_sum,
    }


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--dry-run", action="store_true")
    args = parser.parse_args()
    for rel in TARGET_GLBS:
        if not os.path.exists(rel):
            print(f"MISSING: {rel}")
            continue
        res = patch_glb(rel, dry_run=args.dry_run)
        print(json.dumps(res, ensure_ascii=False))


if __name__ == "__main__":
    main()
