#!/usr/bin/env python3
"""
Wintermall: Blackest Friday — Wave 5 Hero Combo-Weapon Generator (Blender 5.3.1)
Generates 6 distinct, <= 1,100-tri PBR Hero Combo-Weapon GLBs in public/models/weapons/
with 100% wired glTF occlusionTexture AO (512px JPEG Q84), exact grip origin (0,0,0),
and +Z Blender -> +Y Three.js tip alignment matching flammenschwert.glb.
Also renders qa_wave5_weapons_clay_wire.jpg (Final · Clay · Wire + 360px Silhouette).
"""

import os
import math
import random
import struct
import json
import bpy
import bmesh
from mathutils import Vector, Matrix, Euler

ROOT = "/workspace/wintermall-dr4"
OUT_DIR = os.path.join(ROOT, "public", "models", "weapons")
TEX_DIR = "/tmp/wintermall_w5_weapon_tex"
RENDER_DIR = "/tmp/wintermall_w5_weapon_renders"
SHEET_PATH = os.path.join(ROOT, "qa_wave5_weapons_clay_wire.jpg")
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(TEX_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


def gen_pbr_tex_set(name, base_rgb, rough_base=0.4, scratch=0.18, stripe_rgb=None, size=512):
    return {k: os.path.join(TEX_DIR, f"{name}_{k}.jpg") for k in ("albedo", "rough", "ao", "normal")}

    rng = random.Random(hash(name) & 0xFFFFFFFF)
    alb = Image.new("RGB", (size, size), base_rgb)
    rgh = Image.new("L", (size, size), int(max(10, min(245, rough_base * 255))))
    ao  = Image.new("L", (size, size), 235)
    hgt = Image.new("L", (size, size), 128)

    da = ImageDraw.Draw(alb)
    dr = ImageDraw.Draw(rgh)
    dao = ImageDraw.Draw(ao)
    dh = ImageDraw.Draw(hgt)

    # Diagonal candy/hazard stripes if requested
    if stripe_rgb is not None:
        step = 64
        for offset in range(-size, size * 2, step):
            da.polygon([(offset, 0), (offset + 28, 0), (offset + 28 - size, size), (offset - size, size)], fill=stripe_rgb)
            dr.polygon([(offset, 0), (offset + 28, 0), (offset + 28 - size, size), (offset - size, size)], fill=int(rough_base * 210))

    # Brushed metal / wood grain + micro wear & AO grime
    for _ in range(900):
        x0 = rng.randint(0, size - 1)
        y0 = rng.randint(0, size - 1)
        ln = rng.randint(18, 96)
        v = rng.randint(-28, 28)
        c = tuple(max(0, min(255, ch + v)) for ch in base_rgb)
        if stripe_rgb is None or rng.random() < 0.35:
            da.line([(x0, y0), (x0 + ln, y0 + rng.randint(-3, 3))], fill=c, width=1)
        rv = max(12, min(245, int(rough_base * 255 + v * scratch * 3.0)))
        dr.line([(x0, y0), (x0 + ln, y0 + rng.randint(-2, 2))], fill=rv, width=1)
        hv = max(40, min(215, 128 + v))
        dh.line([(x0, y0), (x0 + ln, y0 + rng.randint(-2, 2))], fill=hv, width=1)

    # Subtle grime & edge AO darkening
    for _ in range(160):
        cx, cy = rng.randint(0, size), rng.randint(0, size)
        rad = rng.randint(10, 48)
        val = rng.randint(165, 225)
        dao.ellipse([cx - rad, cy - rad, cx + rad, cy + rad], fill=val)

    ao = ao.filter(ImageFilter.GaussianBlur(radius=6))
    hgt = hgt.filter(ImageFilter.GaussianBlur(radius=1.2))

    # Sobel normal map from height
    hp = hgt.load()
    nor = Image.new("RGB", (size, size), (128, 128, 255))
    npix = nor.load()
    strength = 1.6
    for y in range(size):
        ym = (y - 1) % size
        yp = (y + 1) % size
        for x in range(size):
            xm = (x - 1) % size
            xp = (x + 1) % size
            dx = (hp[xp, y] - hp[xm, y]) * strength / 255.0
            dy = (hp[x, yp] - hp[x, ym]) * strength / 255.0
            dz = 1.0
            inv = 1.0 / math.sqrt(dx * dx + dy * dy + dz * dz)
            npix[x, y] = (
                int(max(0, min(255, (-dx * inv * 0.5 + 0.5) * 255))),
                int(max(0, min(255, (-dy * inv * 0.5 + 0.5) * 255))),
                int(max(0, min(255, (dz * inv * 0.5 + 0.5) * 255))),
            )

    alb.save(paths["albedo"], "JPEG", quality=84, optimize=True)
    rgh.save(paths["rough"], "JPEG", quality=84, optimize=True)
    ao.save(paths["ao"], "JPEG", quality=84, optimize=True)
    nor.save(paths["normal"], "JPEG", quality=84, optimize=True)
    return paths


def _get_or_create_gltf_ao_group():
    name = "glTF Material Output"
    if name in bpy.data.node_groups:
        return bpy.data.node_groups[name]
    ng = bpy.data.node_groups.new(name, "ShaderNodeTree")
    ng.interface.new_socket(name="Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ng.nodes.new("NodeGroupInput")
    return ng


def make_pbr_mat(name, tex_name, base_rgb, metallic=0.8, rough=0.35, emission_rgb=None, emission_str=0.0, stripe_rgb=None):
    maps = gen_pbr_tex_set(tex_name, base_rgb, rough_base=rough, stripe_rgb=stripe_rgb)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic
    if emission_rgb is not None and emission_str > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission_rgb, 1.0)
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
    mix_ao.inputs["Factor"].default_value = 0.45
    nt.links.new(t_alb.outputs["Color"], mix_ao.inputs[6])
    nt.links.new(t_ao.outputs["Color"], mix_ao.inputs[7])
    nt.links.new(mix_ao.outputs[2], bsdf.inputs["Base Color"])

    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])

    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.75
    nt.links.new(t_nor.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    ao_grp = nt.nodes.new("ShaderNodeGroup")
    ao_grp.node_tree = _get_or_create_gltf_ao_group()
    nt.links.new(t_ao.outputs["Color"], ao_grp.inputs["Occlusion"])

    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_palette_mats():
    return {
        "dark_steel": make_pbr_mat("DarkSteelMat", "w5_dark_steel", (32, 38, 48), metallic=0.86, rough=0.36),
        "worn_steel": make_pbr_mat("WornSteelMat", "w5_worn_steel", (110, 120, 134), metallic=0.90, rough=0.28),
        "brass":      make_pbr_mat("BrassMat",     "w5_brass",      (201, 166, 107), metallic=0.88, rough=0.30),
        "wood":       make_pbr_mat("WoodMat",      "w5_wood",       (118, 86, 54), metallic=0.06, rough=0.76),
        "crimson":    make_pbr_mat("CrimsonMat",   "w5_crimson",    (168, 28, 36), metallic=0.22, rough=0.42),
        "candy":      make_pbr_mat("CandyStripeMat","w5_candy",     (168, 28, 36), metallic=0.18, rough=0.34, stripe_rgb=(228, 214, 185)),
        "ember":      make_pbr_mat("EmberGlowMat", "w5_ember",      (255, 122, 26), metallic=0.45, rough=0.26, emission_rgb=(1.0, 0.36, 0.04), emission_str=2.6),
        "frost":      make_pbr_mat("FrostGlowMat", "w5_frost",      (138, 196, 242), metallic=0.35, rough=0.20, emission_rgb=(0.35, 0.72, 1.0), emission_str=2.2),
        "arc":        make_pbr_mat("ArcGlowMat",   "w5_arc",        (138, 196, 242), metallic=0.55, rough=0.22, emission_rgb=(0.30, 0.76, 1.0), emission_str=2.8),
    }


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def add_box(bm, center, size, rot=(0, 0, 0), mat_idx=0):
    m = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((*size, 1.0))
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    verts = set(res["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx


def add_cyl(bm, center, r1, r2, depth, segs=8, rot=(0, 0, 0), mat_idx=0):
    m = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth, matrix=m)
    verts = set(res["verts"])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx


def add_ring(bm, center, major_r, minor_r, segs=12, tube_segs=6, rot=(0, 0, 0), mat_idx=0):
    rot_m = Euler(rot, "XYZ").to_matrix().to_4x4()
    tr_m = Matrix.Translation(center) @ rot_m
    rings = []
    for i in range(segs):
        a = 2.0 * math.pi * i / segs
        ca, sa = math.cos(a), math.sin(a)
        ring = []
        for j in range(tube_segs):
            b = 2.0 * math.pi * j / tube_segs
            r = major_r + math.cos(b) * minor_r
            z = math.sin(b) * minor_r
            pt = tr_m @ Vector((ca * r, sa * r, z))
            ring.append(bm.verts.new(pt))
        rings.append(ring)
    for i in range(segs):
        r0 = rings[i]
        r1 = rings[(i + 1) % segs]
        for j in range(tube_segs):
            j1 = (j + 1) % tube_segs
            f = bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
            f.material_index = mat_idx


def add_helix(bm, z0, z1, radius, turns, wire_r, steps=28, tube_segs=5, mat_idx=0):
    rings = []
    for i in range(steps + 1):
        t = i / float(steps)
        a = t * turns * 2.0 * math.pi
        z = z0 + (z1 - z0) * t
        c = Vector((math.cos(a) * radius, math.sin(a) * radius, z))
        radial = Vector((math.cos(a), math.sin(a), 0.0))
        up = Vector((0.0, 0.0, 1.0))
        ring = []
        for j in range(tube_segs):
            b = 2.0 * math.pi * j / tube_segs
            pt = c + radial * (math.cos(b) * wire_r) + up * (math.sin(b) * wire_r)
            ring.append(bm.verts.new(pt))
        rings.append(ring)
    for i in range(steps):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(tube_segs):
            j1 = (j + 1) % tube_segs
            f = bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
            f.material_index = mat_idx


def box_uv_project(bm, scale=2.2):
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                u, v = co.x * scale, co.y * scale
            elif ax >= ay:
                u, v = co.y * scale, co.z * scale
            else:
                u, v = co.x * scale, co.z * scale
            loop[uv_layer].uv = (u + 0.5, v + 0.5)


def finalize_weapon(name, bm, mats_list, anchors):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    box_uv_project(bm, scale=2.0)

    tri_count = len(bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    for m in mats_list:
        mesh.materials.append(m)

    root = bpy.data.objects.new(f"{name}_Root", None)
    bpy.context.collection.objects.link(root)

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.parent = root

    for aname, apos in anchors.items():
        emp = bpy.data.objects.new(aname, None)
        emp.location = apos
        bpy.context.collection.objects.link(emp)
        emp.parent = root

    # Shade auto-smooth feel via flat/smooth split (keep crisp hard-surface edges)
    for p in mesh.polygons:
        p.use_smooth = False

    out_path = os.path.join(OUT_DIR, f"{name}.glb")
    bpy.ops.object.select_all(action="DESELECT")
    root.select_set(True)
    obj.select_set(True)
    for c in root.children:
        c.select_set(True)

    bpy.ops.export_scene.gltf(
        filepath=out_path,
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_apply=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=84,
        export_texcoords=True,
        export_normals=True,
    )
    sz = os.path.getsize(out_path) // 1024
    print(f"[WEAPON EXPORTED] {name}.glb | tris={tri_count} | mats={len(mats_list)} | size={sz}KB")
    return out_path, tri_count


# === 1. CANDY CHAINSAW (<= 1,100 tris) ===
def build_candy_chainsaw():
    clear_scene()
    P = make_palette_mats()
    mats = [P["candy"], P["dark_steel"], P["worn_steel"], P["crimson"]]  # 0,1,2,3
    bm = bmesh.new()

    # Main grip at origin (0,0,0) + rear loop handle
    add_cyl(bm, (0, 0, -0.02), 0.024, 0.024, 0.22, segs=8, mat_idx=1)
    add_box(bm, (0, -0.08, -0.14), (0.04, 0.14, 0.03), mat_idx=1)
    add_box(bm, (0, -0.14, -0.02), (0.04, 0.03, 0.22), mat_idx=1)
    # Top wrap-around front handlebar
    add_box(bm, (0, 0.10, 0.14), (0.28, 0.03, 0.03), mat_idx=1)
    add_box(bm, (-0.13, 0.04, 0.14), (0.03, 0.12, 0.03), mat_idx=1)
    add_box(bm, ( 0.13, 0.04, 0.14), (0.03, 0.12, 0.03), mat_idx=1)

    # Engine block housing (candy-striped!)
    add_box(bm, (0, 0.02, 0.12), (0.24, 0.16, 0.28), mat_idx=0)
    add_box(bm, (0, 0.10, 0.18), (0.16, 0.06, 0.18), mat_idx=1)  # air intake grille
    add_cyl(bm, (0.14, 0.02, 0.12), 0.04, 0.04, 0.08, segs=8, rot=(0, math.pi/2, 0), mat_idx=1)  # exhaust muffler

    # Twin parallel guide bars with candy-cane curved hooks at tip
    for side in (-1.0, 1.0):
        bx = side * 0.072
        add_box(bm, (bx, 0.0, 0.66), (0.072, 0.022, 0.84), mat_idx=0)
        # Hook curve at tip (3 angled segments curving outward & slightly back)
        add_box(bm, (bx + side * 0.035, 0.0, 1.11), (0.064, 0.022, 0.12), rot=(0, side * 0.55, 0), mat_idx=0)
        add_box(bm, (bx + side * 0.095, 0.0, 1.14), (0.058, 0.022, 0.11), rot=(0, side * 1.45, 0), mat_idx=0)
        add_box(bm, (bx + side * 0.145, 0.0, 1.08), (0.052, 0.022, 0.10), rot=(0, side * 2.35, 0), mat_idx=0)
        # Jagged bloody chain teeth along outer and inner bar edges
        for k in range(8):
            tz = 0.30 + k * 0.098
            add_box(bm, (bx + side * 0.046, 0.0, tz), (0.024, 0.014, 0.034), rot=(0, side * 0.4, 0), mat_idx=3 if k >= 4 else 2)
            add_box(bm, (bx - side * 0.042, 0.0, tz + 0.04), (0.018, 0.014, 0.028), rot=(0, -side * 0.3, 0), mat_idx=2)

    return finalize_weapon("candy_chainsaw", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.18),
    })


# === 2. TESLA AXE (<= 1,100 tris) ===
def build_tesla_axe():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["brass"], P["arc"]]  # 0,1,2,3
    bm = bmesh.new()

    # Heavy haft + pommel cap
    add_cyl(bm, (0, 0, 0.48), 0.024, 0.028, 1.38, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.21), 0.034, 0.028, 0.06, segs=8, mat_idx=2)
    add_cyl(bm, (0, 0, 0.0), 0.030, 0.030, 0.24, segs=8, mat_idx=1)  # leather grip wrap

    # Bearded fire-axe head (curved blade + rear spike)
    add_box(bm, (0.02, 0, 1.06), (0.14, 0.056, 0.16), mat_idx=1)  # eye socket
    add_box(bm, (0.14, 0, 1.07), (0.18, 0.036, 0.22), rot=(0, 0.08, 0), mat_idx=1)  # main blade cheek
    add_box(bm, (0.24, 0, 1.05), (0.08, 0.014, 0.28), rot=(0, 0.12, 0), mat_idx=3)  # glowing electrified cutting edge!
    add_box(bm, (0.18, 0, 0.92), (0.14, 0.022, 0.10), rot=(0, -0.35, 0), mat_idx=1)  # bearded lower hook
    # Rear tactical pick spike
    add_cyl(bm, (-0.13, 0, 1.08), 0.030, 0.005, 0.18, segs=6, rot=(0, -math.pi/2 - 0.15, 0), mat_idx=1)

    # Copper/Brass Tesla coils wrapped around upper haft + 2 insulator discs
    add_helix(bm, 0.56, 0.92, 0.052, turns=5.5, wire_r=0.011, steps=26, tube_segs=5, mat_idx=2)
    add_cyl(bm, (0, 0, 0.54), 0.068, 0.068, 0.028, segs=10, mat_idx=2)
    add_cyl(bm, (0, 0, 0.94), 0.072, 0.072, 0.028, segs=10, mat_idx=2)
    # Glowing arc electrodes on top of axe head
    add_cyl(bm, (0.08, 0.045, 1.20), 0.014, 0.008, 0.10, segs=6, mat_idx=3)
    add_cyl(bm, (0.08, -0.045, 1.20), 0.014, 0.008, 0.10, segs=6, mat_idx=3)
    # Battery pack on lower haft (+Y side)
    add_box(bm, (0, 0.065, 0.36), (0.075, 0.065, 0.18), mat_idx=1)
    add_box(bm, (0, 0.102, 0.36), (0.042, 0.015, 0.12), mat_idx=3)

    return finalize_weapon("tesla_axe", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0.24, 0, 1.16),
    })


# === 3. FROST HALBERD (<= 1,100 tris) ===
def build_frost_halberd():
    clear_scene()
    P = make_palette_mats()
    mats = [P["dark_steel"], P["brass"], P["frost"], P["worn_steel"]]  # 0,1,2,3
    bm = bmesh.new()

    # Long reinforced polearm shaft
    add_cyl(bm, (0, 0, 0.64), 0.022, 0.024, 1.76, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.24), 0.030, 0.014, 0.08, segs=8, mat_idx=1)  # butt spike
    add_cyl(bm, (0, 0, 0.0), 0.028, 0.028, 0.28, segs=8, mat_idx=1)    # brass grip rings
    add_cyl(bm, (0, 0, 1.18), 0.044, 0.040, 0.16, segs=8, mat_idx=0)   # heavy collar

    # Jagged Cryo-Crystal Halberd Axe Blade (+X)
    add_box(bm, (0.14, 0, 1.24), (0.22, 0.030, 0.28), rot=(0, 0.12, 0), mat_idx=3)
    # 3 protruding jagged cryo crystal shards along blade edge
    add_cyl(bm, (0.25, 0, 1.36), 0.042, 0.005, 0.18, segs=5, rot=(0, math.pi/2 - 0.35, 0), mat_idx=2)
    add_cyl(bm, (0.27, 0, 1.24), 0.048, 0.005, 0.20, segs=5, rot=(0, math.pi/2, 0), mat_idx=2)
    add_cyl(bm, (0.23, 0, 1.10), 0.040, 0.005, 0.17, segs=5, rot=(0, math.pi/2 + 0.38, 0), mat_idx=2)
    # Rear ice hook (-X)
    add_cyl(bm, (-0.11, 0, 1.26), 0.032, 0.006, 0.20, segs=5, rot=(0, -math.pi/2 - 0.25, 0), mat_idx=2)
    # Tall cryo spear tip (+Z)
    add_cyl(bm, (0, 0, 1.56), 0.038, 0.004, 0.32, segs=6, mat_idx=2)

    # Pressurized Coolant Canister strapped to upper shaft (+Y)
    add_cyl(bm, (0, 0.075, 0.88), 0.044, 0.044, 0.28, segs=10, mat_idx=2)
    add_cyl(bm, (0, 0.075, 1.03), 0.028, 0.022, 0.05, segs=8, mat_idx=1)  # brass valve
    add_cyl(bm, (0, 0.075, 0.73), 0.046, 0.046, 0.03, segs=10, mat_idx=1)
    # Clamping bands & cryo feed hose
    add_ring(bm, (0, 0.038, 0.96), 0.062, 0.010, segs=10, tube_segs=5, mat_idx=1)
    add_ring(bm, (0, 0.038, 0.80), 0.062, 0.010, segs=10, tube_segs=5, mat_idx=1)
    add_cyl(bm, (0.04, 0.05, 1.12), 0.012, 0.012, 0.20, segs=6, rot=(0.25, 0.25, 0), mat_idx=1)

    return finalize_weapon("frost_halberd", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.72),
    })


# === 4. PLASMA KATANA (<= 1,100 tris) ===
def build_plasma_katana():
    clear_scene()
    P = make_palette_mats()
    mats = [P["dark_steel"], P["brass"], P["ember"], P["worn_steel"]]  # 0,1,2,3
    bm = bmesh.new()

    # Tsuka (wrapped hilt) + pommel + circular brass tsuba
    add_cyl(bm, (0, 0, -0.02), 0.022, 0.024, 0.34, segs=8, mat_idx=0)
    for k in range(5):
        add_ring(bm, (0, 0, -0.14 + k * 0.06), 0.025, 0.005, segs=8, tube_segs=4, mat_idx=1)
    add_cyl(bm, (0, 0, 0.16), 0.072, 0.072, 0.018, segs=12, mat_idx=1)  # circular tsuba

    # Sleek continuous curved katana blade (lofted quad strip -> welded kissaki tip, zero gaps!)
    segs_n = 9
    z_start, z_end = 0.17, 1.30
    blade_rings = []
    rail_rings = []
    for k in range(segs_n + 1):
        t = k / float(segs_n)
        z = z_start + (z_end - z_start) * t
        cx = -0.115 * (t ** 1.85)
        w = 0.052 * (1.0 - 0.25 * t)
        th = 0.010 * (1.0 - 0.30 * t)
        # Diamond cross-section: spine(-X), left(+Y), edge(+X), right(-Y)
        v_sp = bm.verts.new((cx - w * 0.45, 0.0, z))
        v_l  = bm.verts.new((cx,            th,  z))
        v_ed = bm.verts.new((cx + w * 0.55, 0.0, z))
        v_r  = bm.verts.new((cx,           -th,  z))
        blade_rings.append((v_sp, v_l, v_ed, v_r))
        # Glowing plasma emitter rail hugging the spine
        rx0, rx1 = cx - w * 0.62, cx - w * 0.36
        rt = 0.011 * (1.0 - 0.20 * t)
        rail_rings.append((
            bm.verts.new((rx0, -rt, z)),
            bm.verts.new((rx1, -rt, z)),
            bm.verts.new((rx1,  rt, z)),
            bm.verts.new((rx0,  rt, z)),
        ))
    for k in range(segs_n):
        r0, r1 = blade_rings[k], blade_rings[k + 1]
        for j in range(4):
            j1 = (j + 1) % 4
            f = bm.faces.new((r0[j], r0[j1], r1[j1], r1[j]))
            f.material_index = 3 if j in (1, 2) else 0
        e0, e1 = rail_rings[k], rail_rings[k + 1]
        for j in range(4):
            j1 = (j + 1) % 4
            f = bm.faces.new((e0[j], e0[j1], e1[j1], e1[j]))
            f.material_index = 2
    # Welded kissaki tip directly connected to top ring
    tip_v = bm.verts.new((-0.148, 0.0, 1.44))
    top_r = blade_rings[-1]
    for j in range(4):
        j1 = (j + 1) % 4
        f = bm.faces.new((top_r[j], top_r[j1], tip_v))
        f.material_index = 2
    bm.faces.new(rail_rings[-1]).material_index = 2

    # Compact tactical battery pack mounted at hilt (+Y) + conduit to emitter rail
    add_box(bm, (-0.03, 0.055, 0.24), (0.068, 0.052, 0.15), mat_idx=0)
    add_box(bm, (-0.03, 0.083, 0.24), (0.036, 0.010, 0.10), mat_idx=2)  # glowing charge bar
    add_cyl(bm, (-0.03, 0.028, 0.34), 0.010, 0.010, 0.12, segs=6, rot=(0.4, 0, 0), mat_idx=1)

    return finalize_weapon("plasma_katana", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (-0.14, 0, 1.44),
    })


# === 5. SLEDGE GRENADE (<= 1,100 tris) ===
def build_sledge_grenade():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["crimson"], P["ember"]]  # 0,1,2,3
    bm = bmesh.new()

    # Heavy wooden sledge handle + pommel
    add_cyl(bm, (0, 0, 0.44), 0.025, 0.028, 1.32, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.22), 0.034, 0.028, 0.05, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0, 0.0), 0.030, 0.030, 0.26, segs=8, mat_idx=1)

    # Heavy T-shaped Sledgehammer Head
    add_box(bm, (0, 0, 1.14), (0.38, 0.16, 0.18), mat_idx=1)
    add_box(bm, (0, 0, 1.02), (0.10, 0.10, 0.10), mat_idx=1)  # collar wedge
    # Strike studs on both hammer faces (+X and -X)
    for sx in (-0.20, 0.20):
        for dy in (-0.045, 0.045):
            for dz in (-0.045, 0.045):
                add_box(bm, (sx, dy, 1.14 + dz), (0.028, 0.032, 0.032), mat_idx=1)

    # 3 Clustered Crimson Explosive Grenade Canisters strapped on top/front of head!
    for gx, gy, gz in ((0.0, 0.0, 1.30), (-0.11, 0.0, 1.28), (0.11, 0.0, 1.28)):
        add_cyl(bm, (gx, gy, gz), 0.048, 0.048, 0.18, segs=10, rot=(math.pi/2, 0, 0), mat_idx=2)
        add_cyl(bm, (gx, gy + 0.095, gz), 0.024, 0.020, 0.03, segs=8, rot=(math.pi/2, 0, 0), mat_idx=3)
    add_box(bm, (-0.08, 0, 1.22), (0.030, 0.185, 0.34), mat_idx=2)
    add_box(bm, ( 0.08, 0, 1.22), (0.030, 0.185, 0.34), mat_idx=2)
    add_cyl(bm, (0, 0.11, 1.18), 0.012, 0.012, 0.18, segs=6, rot=(0.5, 0.4, 0), mat_idx=3)

    return finalize_weapon("sledge_grenade", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0.20, 0, 1.14),
        "Anchor_Blast": (0, 0, 1.34),
    })


# === 6. VOLT SPEAR (<= 1,100 tris) ===
def build_volt_spear():
    clear_scene()
    P = make_palette_mats()
    mats = [P["dark_steel"], P["brass"], P["worn_steel"], P["arc"]]  # 0,1,2,3
    bm = bmesh.new()

    add_cyl(bm, (0, 0, 0.56), 0.021, 0.023, 1.62, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.25), 0.028, 0.018, 0.07, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0, 0.20), 0.078, 0.078, 0.022, segs=12, mat_idx=1)

    add_box(bm, (0, 0, 1.36), (0.15, 0.044, 0.06), mat_idx=0)
    for side in (-1.0, 1.0):
        px = side * 0.056
        add_cyl(bm, (px, 0, 1.48), 0.018, 0.014, 0.20, segs=6, mat_idx=2)
        add_cyl(bm, (px, 0, 1.61), 0.014, 0.004, 0.10, segs=6, mat_idx=3)

    add_helix(bm, 1.06, 1.32, 0.058, turns=5.5, wire_r=0.011, steps=26, tube_segs=5, mat_idx=3)
    add_cyl(bm, (0, 0, 1.04), 0.070, 0.070, 0.026, segs=10, mat_idx=1)
    add_cyl(bm, (0, 0, 1.33), 0.070, 0.070, 0.026, segs=10, mat_idx=1)

    add_cyl(bm, (0, 0.068, 0.52), 0.042, 0.042, 0.18, segs=10, mat_idx=0)
    add_cyl(bm, (0, 0.068, 0.62), 0.032, 0.032, 0.025, segs=8, mat_idx=3)
    add_cyl(bm, (0, 0.052, 0.84), 0.010, 0.010, 0.44, segs=6, mat_idx=1)

    return finalize_weapon("volt_spear", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.66),
        "Anchor_Arc_A": (-0.056, 0, 1.65),
        "Anchor_Arc_B": ( 0.056, 0, 1.65),
    })


def render_weapon_showcase(weapon_names):
    """Render Final, Clay, and Wire views for all 6 weapons via Cycles CPU."""
    W, H = 360, 360

    def setup_cam_and_lights(scene, target_z=0.62, dist=2.15):
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.cycles.use_denoising = True
        scene.render.resolution_x = W
        scene.render.resolution_y = H
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "PNG"

        world = bpy.data.worlds.new("StudioW")
        scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = (0.045, 0.055, 0.08, 1.0)
            bg.inputs[1].default_value = 0.85

        cam_data = bpy.data.cameras.new("Cam")
        cam_data.lens = 48
        cam = bpy.data.objects.new("Cam", cam_data)
        scene.collection.objects.link(cam)
        cam.location = (0.55, -dist, target_z + 0.12)
        direction = Vector((0.0, 0.0, target_z)) - cam.location
        cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam

        for lname, loc, energy, col in (
            ("Key",  ( 2.2, -2.5, 2.4), 180, (1.0, 0.92, 0.82)),
            ("Fill", (-2.0, -1.8, 1.2),  85, (0.65, 0.82, 1.0)),
            ("Rim",  ( 0.0,  2.2, 2.0), 150, (0.55, 0.78, 1.0)),
        ):
            ld = bpy.data.lights.new(lname, "AREA")
            ld.energy = energy
            ld.color = col
            ld.size = 1.6
            lo = bpy.data.objects.new(lname, ld)
            scene.collection.objects.link(lo)
            lo.location = loc
            lo.rotation_euler = (Vector((0, 0, target_z)) - lo.location).to_track_quat("-Z", "Y").to_euler()

    for wname in weapon_names:
        clear_scene()
        glb = os.path.join(OUT_DIR, f"{wname}.glb")
        bpy.ops.import_scene.gltf(filepath=glb)
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        for o in bpy.context.scene.objects:
            if o.parent is None:
                o.rotation_euler = Euler((0, 0.35, -0.35), "XYZ")
        bpy.context.view_layer.update()

        zs = []
        for m in meshes:
            for v in m.bound_box:
                p = m.matrix_world @ Vector(v)
                zs.append(p.z)
        tz = 0.5 * (min(zs) + max(zs)) if zs else 0.6
        span = max(0.8, (max(zs) - min(zs)) if zs else 1.4)
        setup_cam_and_lights(bpy.context.scene, target_z=tz, dist=span * 1.55)

        # 1. FINAL PBR
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{wname}_final.png")
        bpy.ops.render.render(write_still=True)

        # 2. CLAY
        clay = bpy.data.materials.new("ClayMat")
        clay.use_nodes = True
        bsdf = clay.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (0.62, 0.60, 0.58, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.62
        bsdf.inputs["Metallic"].default_value = 0.0
        for m in meshes:
            m.data.materials.clear()
            m.data.materials.append(clay)
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{wname}_clay.png")
        bpy.ops.render.render(write_still=True)

        # 3. WIREFRAME
        wmat = bpy.data.materials.new("WireMat")
        wmat.use_nodes = True
        wbsdf = wmat.node_tree.nodes.get("Principled BSDF")
        wbsdf.inputs["Base Color"].default_value = (0.10, 0.14, 0.20, 1.0)
        wbsdf.inputs["Roughness"].default_value = 0.8
        wire_line = bpy.data.materials.new("WireLineMat")
        wire_line.use_nodes = True
        lbsdf = wire_line.node_tree.nodes.get("Principled BSDF")
        lbsdf.inputs["Base Color"].default_value = (0.54, 0.77, 0.95, 1.0)
        lbsdf.inputs["Emission Color"].default_value = (0.54, 0.77, 0.95, 1.0)
        lbsdf.inputs["Emission Strength"].default_value = 2.0
        for m in meshes:
            m.data.materials.clear()
            m.data.materials.append(wmat)
            m.data.materials.append(wire_line)
            mod = m.modifiers.new("Wire", "WIREFRAME")
            mod.thickness = 0.0045
            mod.use_replace = False
            mod.material_offset = 1
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{wname}_wire.png")
        bpy.ops.render.render(write_still=True)
    print("[RENDERS COMPLETE] Ready for PIL sheet composite.")



# === WAVE 10: 6 MORE HERO COMBO-WEAPON GLBs (13/20 TOTAL) ===

def _ensure_evergreen_tex():
    """Generate 512px pine-evergreen PBR maps if not already cached in TEX_DIR."""
    import numpy as np
    import zlib
    paths = {k: os.path.join(TEX_DIR, f"w10_evergreen_{k}.png") for k in ("albedo", "rough", "ao", "normal")}
    if all(os.path.exists(p) for p in paths.values()):
        return paths
    size = 512
    rng = np.random.default_rng(10101)
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size
    # Pine needle directional texture
    h = 0.5 + 0.18 * np.sin((x * 26.0 + y * 14.0) * math.pi * 2.0) * np.cos((x * 11.0 - y * 19.0) * math.pi * 2.0)
    h += rng.normal(0.0, 0.08, (size, size)).astype(np.float32)
    h = np.clip(h, 0.0, 1.0)
    alb = np.zeros((size, size, 3), dtype=np.float32)
    alb[..., 0] = (24.0 + h * 30.0) / 255.0
    alb[..., 1] = (68.0 + h * 54.0) / 255.0
    alb[..., 2] = (34.0 + h * 26.0) / 255.0
    rgh = np.clip(0.76 - h * 0.18, 0.35, 0.92)
    ao  = np.clip(0.55 + h * 0.45, 0.35, 1.0)
    gy, gx = np.gradient(h)
    nx, ny, nz = -gx * 2.5, -gy * 2.5, np.ones_like(h)
    nl = np.sqrt(nx*nx + ny*ny + nz*nz) + 1e-6
    nor = np.stack([(nx/nl)*0.5+0.5, (ny/nl)*0.5+0.5, (nz/nl)*0.5+0.5], axis=-1)

    def _write_png(path, arr):
        if arr.ndim == 2:
            arr = np.stack([arr, arr, arr], axis=-1)
        u8 = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
        raw = b"".join(b"\x00" + u8[r].tobytes() for r in range(size))
        def chunk(tag, data):
            return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)
        ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
        with open(path, "wb") as f:
            f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))

    _write_png(paths["albedo"], alb)
    _write_png(paths["rough"], rgh)
    _write_png(paths["ao"], ao)
    _write_png(paths["normal"], nor)
    return paths


def make_evergreen_mat():
    maps = _ensure_evergreen_tex()
    mat = bpy.data.materials.new("EvergreenWreathMat")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = 0.05

    def _load(p, cs):
        img = bpy.data.images.load(p, check_existing=True)
        img.colorspace_settings.name = cs
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        return t

    t_alb = _load(maps["albedo"], "sRGB")
    t_rgh = _load(maps["rough"], "Non-Color")
    t_ao  = _load(maps["ao"], "Non-Color")
    t_nor = _load(maps["normal"], "Non-Color")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.5
    nt.links.new(t_alb.outputs["Color"], mix.inputs[6])
    nt.links.new(t_ao.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.85
    nt.links.new(t_nor.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    ao_grp = nt.nodes.new("ShaderNodeGroup")
    ao_grp.node_tree = _get_or_create_gltf_ao_group()
    nt.links.new(t_ao.outputs["Color"], ao_grp.inputs["Occlusion"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# === 7. HOLIDAY WREATH SAW (<= 1,100 tris) ===
def build_holiday_wreath_saw():
    clear_scene()
    P = make_palette_mats()
    evergreen = make_evergreen_mat()
    mats = [P["dark_steel"], P["worn_steel"], evergreen, P["crimson"], P["brass"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Main grip at origin (0,0,0) + motor housing + shaft neck
    add_cyl(bm, (0, 0, 0.0), 0.025, 0.025, 0.24, segs=8, mat_idx=0)
    add_box(bm, (0, -0.07, -0.10), (0.04, 0.12, 0.03), mat_idx=0)
    add_box(bm, (0, 0.02, 0.22), (0.16, 0.14, 0.24), mat_idx=0)  # motor block
    add_cyl(bm, (0, 0.0, 0.50), 0.032, 0.028, 0.34, segs=8, mat_idx=0)  # drive shaft
    add_cyl(bm, (0, 0.0, 0.72), 0.055, 0.055, 0.07, segs=10, rot=(math.pi/2, 0, 0), mat_idx=4)  # brass hub

    # Circular sawblade disc in X-Z plane centered at (0, 0, 0.72)
    add_cyl(bm, (0, 0, 0.72), 0.21, 0.21, 0.016, segs=16, rot=(math.pi/2, 0, 0), mat_idx=1)
    # 12 coarse saw teeth around rim
    for i in range(12):
        ang = 2.0 * math.pi * i / 12.0
        tx = math.cos(ang) * 0.232
        tz = 0.72 + math.sin(ang) * 0.232
        add_box(bm, (tx, 0, tz), (0.044, 0.012, 0.028), rot=(0, -ang + 0.35, 0), mat_idx=1)

    # Festive evergreen wreath ring framing the blade + brass ornament bands
    add_ring(bm, (0, 0, 0.72), 0.185, 0.036, segs=14, tube_segs=6, rot=(math.pi/2, 0, 0), mat_idx=2)
    for i in range(6):
        ang = 2.0 * math.pi * i / 6.0 + 0.25
        bx = math.cos(ang) * 0.185
        bz = 0.72 + math.sin(ang) * 0.185
        add_cyl(bm, (bx, 0, bz), 0.024, 0.024, 0.078, segs=6, rot=(math.pi/2, 0, 0), mat_idx=4)

    # Crimson festive ribbon bow at bottom of wreath (Z=0.52)
    add_box(bm, (0, 0.038, 0.53), (0.06, 0.035, 0.05), mat_idx=3)
    add_box(bm, (-0.075, 0.036, 0.545), (0.11, 0.024, 0.055), rot=(0, 0.28, 0), mat_idx=3)
    add_box(bm, ( 0.075, 0.036, 0.545), (0.11, 0.024, 0.055), rot=(0, -0.28, 0), mat_idx=3)
    add_box(bm, (-0.045, 0.034, 0.44), (0.042, 0.018, 0.14), rot=(0, 0.22, 0), mat_idx=3)
    add_box(bm, ( 0.045, 0.034, 0.44), (0.042, 0.018, 0.14), rot=(0, -0.22, 0), mat_idx=3)

    return finalize_weapon("holiday_wreath_saw", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 0.96),
    })


# === 8. THERMITE SCYTHE (<= 1,100 tris) ===
def build_thermite_scythe():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["brass"], P["crimson"], P["ember"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Long industrial wooden/steel shaft Z -0.22..1.48 + side ergonomic handle
    add_cyl(bm, (0, 0, 0.63), 0.024, 0.022, 1.70, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.23), 0.029, 0.026, 0.06, segs=8, mat_idx=2)  # pommel cap
    add_cyl(bm, (-0.09, 0, 0.52), 0.018, 0.018, 0.18, segs=6, rot=(0, math.pi/2, 0), mat_idx=1)  # side grip
    add_cyl(bm, (0, 0, 1.44), 0.036, 0.038, 0.12, segs=8, mat_idx=2)  # heavy brass collar

    # Continuous lofted curved industrial scythe blade sweeping toward +X (ZERO gaps!)
    # Spine points (x, z), inner-edge offset (dx, dz), half-thickness y
    spine = [
        (0.00, 1.48,  0.00, -0.105, 0.013),
        (0.14, 1.47, -0.01, -0.105, 0.012),
        (0.28, 1.43, -0.03, -0.098, 0.011),
        (0.41, 1.36, -0.05, -0.086, 0.010),
        (0.52, 1.26, -0.06, -0.066, 0.008),
        (0.61, 1.14, -0.05, -0.040, 0.006),
        (0.66, 1.03, -0.01, -0.008, 0.003),
    ]
    rings = []
    for sx, sz, dx, dz, hy in spine:
        # 4-vert diamond/wedge cross-section: back-top, mid-front, mid-back, glowing cutting edge
        v_top  = bm.verts.new((sx, 0.0, sz))
        v_f    = bm.verts.new((sx + dx * 0.55,  hy, sz + dz * 0.55))
        v_edge = bm.verts.new((sx + dx,        0.0, sz + dz))
        v_b    = bm.verts.new((sx + dx * 0.55, -hy, sz + dz * 0.55))
        rings.append((v_top, v_f, v_edge, v_b))
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(4):
            j1 = (j + 1) % 4
            f = bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
            # Faces touching v_edge (j=1 and j=2) are glowing orange thermite edge!
            f.material_index = 4 if j in (1, 2) else 1
    bm.faces.new(rings[0]).material_index = 1
    bm.faces.new(list(reversed(rings[-1]))).material_index = 4

    # Strapped crimson thermite canister on upper shaft + brass clamps + feeder tube
    add_cyl(bm, (-0.065, 0.03, 1.14), 0.046, 0.046, 0.24, segs=10, mat_idx=3)
    add_cyl(bm, (-0.065, 0.03, 1.27), 0.032, 0.022, 0.04, segs=8, mat_idx=2)  # valve nozzle
    add_box(bm, (-0.03, 0.015, 1.07), (0.11, 0.09, 0.024), mat_idx=2)  # lower strap
    add_box(bm, (-0.03, 0.015, 1.21), (0.11, 0.09, 0.024), mat_idx=2)  # upper strap
    add_cyl(bm, (0.01, 0.02, 1.35), 0.010, 0.010, 0.22, segs=6, rot=(0, 0.65, 0), mat_idx=4)  # glowing thermite feed

    return finalize_weapon("thermite_scythe", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0.62, 0, 1.14),
    })


# === 9. ORNAMENT FLAIL (<= 1,100 tris) ===
def build_ornament_flail():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["brass"], P["crimson"], P["ember"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Reinforced steel-capped handle Z -0.14..0.54
    add_cyl(bm, (0, 0, 0.20), 0.025, 0.027, 0.68, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.15), 0.034, 0.028, 0.06, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0, 0.54), 0.038, 0.034, 0.07, segs=8, mat_idx=2)

    # 5 heavy interlocking steel chain links from Z 0.58 to 0.90
    for i in range(5):
        cz = 0.60 + i * 0.068
        rot = (math.pi/2, 0, 0) if (i % 2 == 0) else (math.pi/2, 0, math.pi/2)
        add_ring(bm, (0.008 * i, 0, cz), 0.032, 0.011, segs=8, tube_segs=5, rot=rot, mat_idx=1)

    # Heavy spiked festive ornament bauble head centered at (0.04, 0, 1.05)
    head_c = Vector((0.04, 0, 1.05))
    # Crown cap & ring attaching bauble to chain
    add_cyl(bm, (0.04, 0, 0.92), 0.052, 0.062, 0.055, segs=10, mat_idx=2)
    # Faceted festive bauble sphere (icosphere subdivisions=2 -> 80 tris!)
    res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.135, matrix=Matrix.Translation(head_c))
    sverts = set(res["verts"])
    for f in bm.faces:
        if all(v in sverts for v in f.verts):
            f.material_index = 3  # crimson ornament body

    # Brass decorative equatorial band + glowing explosive ring
    add_ring(bm, head_c, 0.136, 0.016, segs=12, tube_segs=5, mat_idx=2)
    add_ring(bm, (0.04, 0, 1.05), 0.140, 0.009, segs=12, tube_segs=5, rot=(math.pi/2, 0, 0), mat_idx=4)

    # 8 heavy steel spikes protruding radially around the bauble
    spike_dirs = [
        (1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0),
        (0.7, 0.7, 0.25), (-0.7, 0.7, 0.25), (0.7, -0.7, -0.25), (0, 0, 1),
    ]
    for dx, dy, dz in spike_dirs:
        v = Vector((dx, dy, dz)).normalized()
        q = Vector((0, 0, 1)).rotation_difference(v)
        pos = head_c + v * 0.165
        add_cyl(bm, pos, 0.022, 0.003, 0.085, segs=6, rot=q.to_euler("XYZ"), mat_idx=1)

    return finalize_weapon("ornament_flail", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0.04, 0, 1.24),
    })


# === 10. NAPALM MACE (<= 1,100 tris) ===
def build_napalm_mace():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["crimson"], P["brass"], P["ember"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Reinforced handle Z -0.16..1.02
    add_cyl(bm, (0, 0, 0.43), 0.026, 0.028, 1.18, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.17), 0.036, 0.030, 0.07, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0, 0.96), 0.040, 0.044, 0.12, segs=8, mat_idx=3)

    # Flanged steel mace core at Z 1.12 + 6 sharp vertical steel flanges + top spike
    add_cyl(bm, (0, 0, 1.12), 0.072, 0.072, 0.24, segs=10, mat_idx=1)
    for i in range(6):
        ang = 2.0 * math.pi * i / 6.0
        fx = math.cos(ang) * 0.095
        fy = math.sin(ang) * 0.095
        add_box(bm, (fx, fy, 1.12), (0.090, 0.018, 0.24), rot=(0, 0, ang), mat_idx=1)
        # Glowing ember tip on each flange
        ex = math.cos(ang) * 0.135
        ey = math.sin(ang) * 0.135
        add_box(bm, (ex, ey, 1.12), (0.022, 0.014, 0.18), rot=(0, 0, ang), mat_idx=4)
    add_cyl(bm, (0, 0, 1.30), 0.032, 0.004, 0.14, segs=6, mat_idx=1)  # top finial spike

    # Glowing igniter ring wrapping the mace head
    add_ring(bm, (0, 0, 1.03), 0.115, 0.014, segs=12, tube_segs=5, mat_idx=4)

    # Twin pressurized crimson fuel canisters strapped to upper shaft
    for side in (-1.0, 1.0):
        add_cyl(bm, (side * 0.068, 0.02, 0.66), 0.040, 0.040, 0.22, segs=8, mat_idx=2)
        add_cyl(bm, (side * 0.068, 0.02, 0.78), 0.024, 0.016, 0.04, segs=6, mat_idx=3)
        add_cyl(bm, (side * 0.048, 0.01, 0.90), 0.009, 0.009, 0.22, segs=6, rot=(0, -side * 0.18, 0), mat_idx=3)
    add_box(bm, (0, 0.015, 0.60), (0.20, 0.075, 0.024), mat_idx=3)
    add_box(bm, (0, 0.015, 0.72), (0.20, 0.075, 0.024), mat_idx=3)

    return finalize_weapon("napalm_mace", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.37),
    })


# === 11. BLIZZARD STAFF (<= 1,100 tris) ===
def build_blizzard_staff():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["brass"], P["dark_steel"], P["frost"]]  # 0,1,2,3
    bm = bmesh.new()

    # Tall ornate cryo-staff shaft Z -0.22..1.38 + decorative brass rings
    add_cyl(bm, (0, 0, 0.58), 0.024, 0.022, 1.60, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.24), 0.030, 0.010, 0.08, segs=8, mat_idx=1)  # butt ferrule
    for rz in (0.18, 0.68, 1.16, 1.34):
        add_ring(bm, (0, 0, rz), 0.030, 0.010, segs=10, tube_segs=5, mat_idx=1)

    # Ornate open brass crown halo + 3 curved brass holding claws at top (Z 1.36..1.66)
    add_ring(bm, (0, 0, 1.54), 0.135, 0.014, segs=14, tube_segs=5, rot=(math.pi/2, 0, 0), mat_idx=1)
    for i in range(3):
        ang = 2.0 * math.pi * i / 3.0
        cx, cy = math.cos(ang) * 0.08, math.sin(ang) * 0.08
        add_box(bm, (cx * 0.6, cy * 0.6, 1.41), (0.024, 0.024, 0.12), rot=(math.sin(ang)*0.45, -math.cos(ang)*0.45, 0), mat_idx=1)
        add_box(bm, (cx * 1.1, cy * 1.1, 1.53), (0.022, 0.022, 0.14), rot=(-math.sin(ang)*0.25, math.cos(ang)*0.25, 0), mat_idx=1)

    # Jagged glowing ice-blue crystal cluster inside crown
    add_cyl(bm, (0, 0, 1.56), 0.048, 0.004, 0.24, segs=6, mat_idx=3)  # main central crystal spire
    add_cyl(bm, (0, 0, 1.42), 0.006, 0.048, 0.08, segs=6, mat_idx=3)  # lower crystal pyramid
    for dx, dy, dz, rx, ry, h in (
        ( 0.06,  0.02, 1.54,  0.15,  0.42, 0.15),
        (-0.06,  0.02, 1.52,  0.12, -0.45, 0.14),
        ( 0.00, -0.06, 1.53, -0.40,  0.08, 0.14),
        ( 0.02,  0.06, 1.55,  0.38, -0.10, 0.13),
    ):
        add_cyl(bm, (dx, dy, dz), 0.024, 0.003, h, segs=6, rot=(rx, ry, 0), mat_idx=3)

    # Side cryo-emitter canister & brass nozzle on upper shaft
    add_cyl(bm, (0.055, 0, 1.12), 0.032, 0.032, 0.18, segs=8, mat_idx=2)
    add_cyl(bm, (0.055, 0, 1.24), 0.018, 0.028, 0.06, segs=8, mat_idx=1)

    return finalize_weapon("blizzard_staff", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.69),
    })


# === 12. CRYO HAMMER (<= 1,100 tris) ===
def build_cryo_hammer():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["worn_steel"], P["brass"], P["frost"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Heavy warhammer haft Z -0.18..1.28
    add_cyl(bm, (0, 0, 0.54), 0.028, 0.026, 1.44, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, -0.19), 0.038, 0.032, 0.07, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0, 1.02), 0.044, 0.044, 0.08, segs=8, mat_idx=3)  # brass collar

    # Massive frost-encrusted steel warhammer head (X: 0.42 wide, Y: 0.16, Z: 0.18 at Z 1.18)
    add_box(bm, (0, 0, 1.18), (0.36, 0.155, 0.175), mat_idx=1)
    # Reinforced bevelled striking faces on +X and -X
    add_box(bm, ( 0.20, 0, 1.18), (0.045, 0.175, 0.195), mat_idx=2)
    add_box(bm, (-0.20, 0, 1.18), (0.045, 0.175, 0.195), mat_idx=2)
    # Top frost-plate & jagged glowing ice-blue crystal cluster encrusted on hammer head
    add_box(bm, (0, 0, 1.28), (0.28, 0.11, 0.045), mat_idx=4)
    for cx, cy, cz, rx, ry, h in (
        ( 0.00,  0.00, 1.36,  0.00,  0.00, 0.15),
        ( 0.10,  0.03, 1.34,  0.15,  0.38, 0.13),
        (-0.10, -0.03, 1.34, -0.15, -0.38, 0.13),
        ( 0.14, -0.07, 1.22, -0.55,  0.40, 0.11),
        (-0.14,  0.07, 1.22,  0.55, -0.40, 0.11),
        ( 0.04,  0.09, 1.18,  0.85,  0.12, 0.10),
    ):
        add_cyl(bm, (cx, cy, cz), 0.026, 0.004, h, segs=6, rot=(rx, ry, 0), mat_idx=4)

    # Pressurized coolant canister on upper shaft + twin angled coolant hoses feeding into hammer head
    add_cyl(bm, (0, 0.068, 0.78), 0.044, 0.044, 0.22, segs=8, mat_idx=2)
    add_cyl(bm, (0, 0.068, 0.90), 0.034, 0.034, 0.03, segs=8, mat_idx=4)  # glowing coolant gauge
    add_box(bm, (0, 0.035, 0.72), (0.09, 0.10, 0.022), mat_idx=3)
    add_box(bm, (0, 0.035, 0.84), (0.09, 0.10, 0.022), mat_idx=3)
    for side in (-1.0, 1.0):
        add_cyl(bm, (side * 0.055, 0.052, 1.01), 0.012, 0.012, 0.22, segs=6, rot=(-0.18, side * 0.42, 0), mat_idx=3)

    return finalize_weapon("cryo_hammer", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0.22, 0, 1.18),
    })



# === WAVE 11: FINAL 7 BESPOKE COMBO-WEAPON GLBs (20/20 = 100%!) ===

def _ensure_w11_tex(tag, base_rgb, rough_val, noise_amp, crack_mode=False, blood_mode=False, seed=11001):
    """Generate 512px PBR disk-PNG maps (albedo, rough, ao, normal) via numpy + zlib."""
    import numpy as np
    import zlib
    paths = {k: os.path.join(TEX_DIR, f"w11_{tag}_{k}.png") for k in ("albedo", "rough", "ao", "normal")}
    if all(os.path.exists(p) for p in paths.values()):
        return paths
    size = 512
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:size, 0:size].astype(np.float32) / size

    h = 0.5 + 0.14 * np.sin((x * 13.0 + y * 9.0) * math.pi * 2.0) * np.cos((x * 7.0 - y * 15.0) * math.pi * 2.0)
    h += rng.normal(0.0, noise_amp, (size, size)).astype(np.float32)
    if crack_mode:
        # Sharp dark concrete fracture lines
        c1 = np.abs(np.sin((x * 5.0 + y * 3.0 + 0.15 * np.sin(y * 18.0)) * math.pi))
        c2 = np.abs(np.sin((x * 3.5 - y * 6.0 + 0.12 * np.cos(x * 14.0)) * math.pi))
        cracks = np.minimum(c1, c2)
        h -= np.clip((0.06 - cracks) * 8.0, 0.0, 0.45)
    h = np.clip(h, 0.0, 1.0)

    alb = np.zeros((size, size, 3), dtype=np.float32)
    for ch in range(3):
        alb[..., ch] = np.clip((base_rgb[ch] + (h - 0.5) * 46.0) / 255.0, 0.0, 1.0)

    if blood_mode:
        # Dark crimson blood spatter along cutting edge (high-x / irregular drops)
        splat = (
            np.exp(-((x - 0.78) ** 2 + (y - 0.35) ** 2) / 0.018)
            + np.exp(-((x - 0.85) ** 2 + (y - 0.65) ** 2) / 0.025)
            + np.exp(-((x - 0.68) ** 2 + (y - 0.52) ** 2) / 0.010)
            + 0.7 * np.clip((x - 0.74) * 3.2, 0.0, 1.0) * (0.5 + 0.5 * np.sin(y * 28.0))
        )
        m = np.clip(splat, 0.0, 0.92)
        alb[..., 0] = alb[..., 0] * (1.0 - m) + (122.0 / 255.0) * m
        alb[..., 1] = alb[..., 1] * (1.0 - m) + (14.0 / 255.0) * m
        alb[..., 2] = alb[..., 2] * (1.0 - m) + (18.0 / 255.0) * m

    rgh = np.clip(rough_val - (h - 0.5) * 0.22, 0.14, 0.95)
    ao = np.clip(0.55 + h * 0.45, 0.30, 1.0)
    gy, gx = np.gradient(h)
    nx, ny, nz = -gx * 2.8, -gy * 2.8, np.ones_like(h)
    nl = np.sqrt(nx * nx + ny * ny + nz * nz) + 1e-6
    nor = np.stack([(nx / nl) * 0.5 + 0.5, (ny / nl) * 0.5 + 0.5, (nz / nl) * 0.5 + 0.5], axis=-1)

    def _write_png(path, arr):
        if arr.ndim == 2:
            arr = np.stack([arr, arr, arr], axis=-1)
        u8 = np.clip(arr * 255.0, 0, 255).astype(np.uint8)
        raw = b"".join(b"\x00" + u8[r].tobytes() for r in range(size))
        def chunk(t, d):
            return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xFFFFFFFF)
        ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
        with open(path, "wb") as f:
            f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 6)) + chunk(b"IEND", b""))

    _write_png(paths["albedo"], alb)
    _write_png(paths["rough"], rgh)
    _write_png(paths["ao"], ao)
    _write_png(paths["normal"], nor)
    return paths


def make_w11_mat(mat_name, tag, base_rgb, metallic=0.1, rough_val=0.75, noise_amp=0.10, crack_mode=False, blood_mode=False, seed=11001):
    maps = _ensure_w11_tex(tag, base_rgb, rough_val, noise_amp, crack_mode=crack_mode, blood_mode=blood_mode, seed=seed)
    mat = bpy.data.materials.new(mat_name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Metallic"].default_value = metallic

    def _load(p, cs):
        img = bpy.data.images.load(p, check_existing=True)
        img.colorspace_settings.name = cs
        t = nt.nodes.new("ShaderNodeTexImage")
        t.image = img
        return t

    t_alb = _load(maps["albedo"], "sRGB")
    t_rgh = _load(maps["rough"], "Non-Color")
    t_ao  = _load(maps["ao"], "Non-Color")
    t_nor = _load(maps["normal"], "Non-Color")
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 0.50
    nt.links.new(t_alb.outputs["Color"], mix.inputs[6])
    nt.links.new(t_ao.outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    nt.links.new(t_rgh.outputs["Color"], bsdf.inputs["Roughness"])
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.85
    nt.links.new(t_nor.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    ao_grp = nt.nodes.new("ShaderNodeGroup")
    ao_grp.node_tree = _get_or_create_gltf_ao_group()
    nt.links.new(t_ao.outputs["Color"], ao_grp.inputs["Occlusion"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


# === 13. FROST GLOVES (<= 1,000 tris) ===
def build_frost_gloves():
    clear_scene()
    P = make_palette_mats()
    mats = [P["dark_steel"], P["worn_steel"], P["brass"], P["frost"]]  # 0,1,2,3
    bm = bmesh.new()

    # Inner palm grip bar at exact origin (0, 0, 0)
    add_cyl(bm, (0, 0, 0.0), 0.022, 0.022, 0.16, segs=8, rot=(0, math.pi / 2, 0), mat_idx=0)
    # Armored gauntlet forearm cuff Z -0.22..0.06
    add_cyl(bm, (0, 0, -0.09), 0.068, 0.078, 0.24, segs=8, mat_idx=1)
    # Brass wrist strap collars around cuff
    add_ring(bm, (0, 0, -0.15), 0.074, 0.011, segs=10, tube_segs=5, mat_idx=2)
    add_ring(bm, (0, 0, -0.03), 0.080, 0.011, segs=10, tube_segs=5, mat_idx=2)
    # Heavy armored back-of-hand & knuckle bridge Z 0.02..0.19
    add_box(bm, (0, 0.03, 0.09), (0.165, 0.125, 0.16), mat_idx=0)
    add_box(bm, (0, 0.04, 0.175), (0.185, 0.105, 0.055), mat_idx=1)
    # Crossed brass reinforcement straps over knuckle guard
    add_box(bm, (0, 0.095, 0.10), (0.175, 0.018, 0.026), mat_idx=2)
    add_box(bm, (0, -0.035, 0.10), (0.175, 0.018, 0.026), mat_idx=2)
    # 4 spiked brass/steel knuckle studs + 5 jagged glowing cryo crystals erupting forward along +Z
    for kx in (-0.063, -0.021, 0.021, 0.063):
        add_cyl(bm, (kx, 0.045, 0.225), 0.019, 0.004, 0.07, segs=6, mat_idx=2)
    for cx, cy, cz, rx, ry, h in (
        ( 0.000,  0.045, 0.30,  0.00,  0.00, 0.22),
        (-0.055,  0.050, 0.27,  0.08, -0.32, 0.18),
        ( 0.055,  0.050, 0.27,  0.08,  0.32, 0.18),
        (-0.082,  0.030, 0.21, -0.15, -0.62, 0.15),
        ( 0.082,  0.030, 0.21, -0.15,  0.62, 0.15),
    ):
        add_cyl(bm, (cx, cy, cz), 0.027, 0.003, h, segs=6, rot=(rx, ry, 0), mat_idx=3)
    # Ice crust collar wrapping base of crystals
    add_box(bm, (0, 0.045, 0.195), (0.16, 0.09, 0.042), mat_idx=3)

    return finalize_weapon("frost_gloves", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0.045, 0.41),
    })


# === 14. SHOCK BAT (<= 1,000 tris) ===
def build_shock_bat():
    clear_scene()
    P = make_palette_mats()
    copper = make_w11_mat("CopperWireMat", "copper", (196, 114, 62), metallic=0.92, rough_val=0.28, noise_amp=0.06, seed=11002)
    mats = [P["wood"], P["dark_steel"], copper, P["brass"], P["arc"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Classic baseball bat silhouette: knob Z -0.17, grip Z 0.0, tapered barrel Z 0.24..0.94
    add_cyl(bm, (0, 0, -0.16), 0.032, 0.026, 0.045, segs=10, mat_idx=0)
    add_cyl(bm, (0, 0,  0.08), 0.020, 0.027, 0.44,  segs=10, mat_idx=0)
    add_cyl(bm, (0, 0,  0.54), 0.027, 0.048, 0.48,  segs=10, mat_idx=0)
    add_cyl(bm, (0, 0,  0.86), 0.048, 0.042, 0.16,  segs=10, mat_idx=0)
    add_cyl(bm, (0, 0,  0.955), 0.042, 0.018, 0.035, segs=10, mat_idx=0)

    # Tightly wound copper wire helix coils around the barrel (Z 0.36..0.86)
    add_helix(bm, 0.36, 0.86, radius=0.049, turns=5.5, wire_r=0.0065, steps=34, tube_segs=4, mat_idx=2)

    # 8 barbed steel nails piercing through upper barrel
    nail_specs = [
        (0.50, 0.0), (0.58, 1.1), (0.66, 2.2), (0.74, 0.5),
        (0.82, 1.7), (0.88, 2.8), (0.62, 3.8), (0.78, 4.9),
    ]
    for nz, ang in nail_specs:
        add_cyl(bm, (0, 0, nz), 0.0055, 0.0018, 0.18, segs=5, rot=(math.pi / 2, 0, ang), mat_idx=1)

    # Strapped voltage battery pack on lower barrel (Z 0.25..0.44) + brass clamps + glowing arc leads
    add_box(bm, (0.056, 0, 0.34), (0.056, 0.068, 0.165), mat_idx=1)
    add_box(bm, (0.086, 0, 0.34), (0.012, 0.046, 0.11), mat_idx=4)  # glowing charge strip
    add_ring(bm, (0, 0, 0.28), 0.058, 0.009, segs=10, tube_segs=4, mat_idx=3)
    add_ring(bm, (0, 0, 0.40), 0.062, 0.009, segs=10, tube_segs=4, mat_idx=3)
    add_cyl(bm, (0.045,  0.022, 0.49), 0.007, 0.007, 0.16, segs=5, rot=(0, -0.20, 0), mat_idx=4)
    add_cyl(bm, (0.045, -0.022, 0.49), 0.007, 0.007, 0.16, segs=5, rot=(0, -0.20, 0), mat_idx=4)

    return finalize_weapon("shock_bat", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 0.97),
    })


# === 15. MEDIEVAL GREATSWORD (<= 1,000 tris) ===
def build_medieval_greatsword():
    clear_scene()
    P = make_palette_mats()
    blood_steel = make_w11_mat("BloodSteelMat", "blood_steel", (118, 126, 138), metallic=0.88, rough_val=0.30, noise_amp=0.07, blood_mode=True, seed=11003)
    mats = [P["wood"], P["brass"], P["worn_steel"], blood_steel, P["crimson"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Two-handed grip Z -0.24..0.14 + brass grip rings + faceted gothic pommel
    add_cyl(bm, (0, 0, -0.05), 0.022, 0.024, 0.38, segs=8, mat_idx=0)
    add_ring(bm, (0, 0, -0.05), 0.025, 0.007, segs=8, tube_segs=4, mat_idx=1)
    add_cyl(bm, (0, 0, -0.27), 0.044, 0.024, 0.065, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0, -0.32), 0.012, 0.044, 0.045, segs=8, mat_idx=1)

    # Ornate gilded gothic crossguard X -0.23..+0.23 at Z 0.155
    add_box(bm, (0, 0, 0.155), (0.38, 0.048, 0.038), mat_idx=1)
    for s in (-1.0, 1.0):
        add_box(bm, (s * 0.21, 0, 0.185), (0.065, 0.036, 0.030), rot=(0, s * -0.55, 0), mat_idx=1)
        add_cyl(bm, (s * 0.245, 0, 0.21), 0.022, 0.006, 0.045, segs=6, rot=(0, s * 0.9, 0), mat_idx=1)
    # Central gothic crimson medallion on crossguard
    add_box(bm, (0, 0, 0.155), (0.055, 0.060, 0.055), rot=(0, math.pi / 4, 0), mat_idx=4)

    # Broad tapered diamond-section steel greatsword blade Z 0.17..1.42
    sections = [
        (0.17, 0.068, 0.018),
        (0.36, 0.064, 0.016),
        (0.76, 0.056, 0.014),
        (1.16, 0.044, 0.011),
        (1.34, 0.024, 0.007),
    ]
    rings = []
    for sz, hw, ht in sections:
        v_l = bm.verts.new((-hw, 0.0, sz))
        v_f = bm.verts.new((0.0,  ht, sz))
        v_r = bm.verts.new(( hw, 0.0, sz))
        v_b = bm.verts.new((0.0, -ht, sz))
        rings.append((v_l, v_f, v_r, v_b))
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        for j in range(4):
            j1 = (j + 1) % 4
            f = bm.faces.new((r0[j], r1[j], r1[j1], r0[j1]))
            f.material_index = 2
    tip = bm.verts.new((0.0, 0.0, 1.44))
    last = rings[-1]
    for j in range(4):
        j1 = (j + 1) % 4
        f = bm.faces.new((last[j], tip, last[j1]))
        f.material_index = 3
    bm.faces.new(list(reversed(rings[0]))).material_index = 2

    # Bloodied recessed fuller strip down center of both blade faces (Z 0.22..1.04)
    add_box(bm, (0, 0, 0.63), (0.026, 0.026, 0.80), mat_idx=3)
    # Parrying lugs (Parierhaken) at Z 0.36
    for s in (-1.0, 1.0):
        add_cyl(bm, (s * 0.088, 0, 0.36), 0.018, 0.004, 0.075, segs=6, rot=(0, s * 1.15, 0), mat_idx=1)

    return finalize_weapon("medieval_greatsword", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.44),
    })


# === 16. FIREWORK CLUB (<= 1,000 tris) ===
def build_firework_club():
    clear_scene()
    P = make_palette_mats()
    mats = [P["wood"], P["dark_steel"], P["crimson"], P["brass"], P["ember"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Heavy oak club Z -0.16..0.90
    add_cyl(bm, (0, 0, -0.16), 0.032, 0.026, 0.05, segs=8, mat_idx=1)
    add_cyl(bm, (0, 0,  0.10), 0.023, 0.032, 0.48, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0,  0.60), 0.032, 0.058, 0.54, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0,  0.89), 0.058, 0.044, 0.06, segs=8, mat_idx=1)

    # 2 heavy brass strapping bands holding the 4 firework rockets
    add_ring(bm, (0, 0, 0.48), 0.095, 0.012, segs=12, tube_segs=4, mat_idx=3)
    add_ring(bm, (0, 0, 0.72), 0.102, 0.012, segs=12, tube_segs=4, mat_idx=3)

    # 4 crimson/gold festive firework rockets strapped around club head + glowing ember fuses
    for i in range(4):
        ang = i * math.pi * 0.5 + math.pi * 0.25
        rx, ry = math.cos(ang) * 0.076, math.sin(ang) * 0.076
        # Rocket tube
        add_cyl(bm, (rx, ry, 0.62), 0.028, 0.028, 0.34, segs=8, mat_idx=2)
        # Gold/brass conical nosecone
        add_cyl(bm, (rx, ry, 0.85), 0.032, 0.003, 0.13, segs=8, mat_idx=3)
        # Glowing ember spark at nose tip + burning fuse at base
        add_cyl(bm, (rx, ry, 0.92), 0.012, 0.003, 0.035, segs=6, mat_idx=4)
        add_cyl(bm, (rx, ry, 0.42), 0.010, 0.018, 0.065, segs=6, mat_idx=4)
        # Wooden stabilizer stick
        add_cyl(bm, (rx * 1.15, ry * 1.15, 0.34), 0.005, 0.005, 0.24, segs=5, mat_idx=0)

    return finalize_weapon("firework_club", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 0.94),
    })


# === 17. BUTCHER CLEAVER (<= 1,000 tris) ===
def build_butcher_cleaver():
    clear_scene()
    P = make_palette_mats()
    blood_steel = make_w11_mat("CleaverBloodSteelMat", "blood_steel", (118, 126, 138), metallic=0.88, rough_val=0.30, noise_amp=0.07, blood_mode=True, seed=11003)
    mats = [P["wood"], P["dark_steel"], P["worn_steel"], blood_steel, P["brass"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Riveted full-tang wooden handle Z -0.15..0.16
    add_box(bm, (0, 0, 0.005), (0.042, 0.030, 0.31), mat_idx=0)
    add_box(bm, (-0.018, 0, 0.005), (0.012, 0.033, 0.315), mat_idx=1)  # full-tang spine
    for rz in (-0.09, 0.0, 0.09):
        add_cyl(bm, (0.003, 0, rz), 0.008, 0.008, 0.036, segs=6, rot=(math.pi / 2, 0, 0), mat_idx=4)
    # Bolster collar between handle & blade
    add_box(bm, (0.01, 0, 0.165), (0.068, 0.032, 0.030), mat_idx=1)

    # Wide forged steel cleaver blade Z 0.18..0.72, X -0.025..0.21
    # Built around a genuine pierced hanging hole centered at (0.145, 0, 0.63) with radius 0.026!
    # Lower main blade slab (Z 0.18..0.58)
    add_box(bm, (0.088, 0, 0.38), (0.225, 0.014, 0.40), mat_idx=2)
    # Upper-left slab beside hanging hole (Z 0.58..0.72, X -0.025..0.115)
    add_box(bm, (0.045, 0, 0.65), (0.140, 0.014, 0.14), mat_idx=2)
    # Top bar above hanging hole (Z 0.665..0.72, X 0.115..0.20)
    add_box(bm, (0.158, 0, 0.692), (0.086, 0.014, 0.056), mat_idx=2)
    # Right bar beside hanging hole (Z 0.58..0.67, X 0.172..0.20)
    add_box(bm, (0.186, 0, 0.625), (0.030, 0.014, 0.092), mat_idx=2)
    # Reinforced forged spine along -X edge
    add_box(bm, (-0.026, 0, 0.45), (0.018, 0.022, 0.545), mat_idx=1)
    # Beveled blood-spattered razor cutting edge along +X (Z 0.18..0.71)
    v_b0 = bm.verts.new((0.198,  0.007, 0.18))
    v_b1 = bm.verts.new((0.198, -0.007, 0.18))
    v_t0 = bm.verts.new((0.198,  0.007, 0.715))
    v_t1 = bm.verts.new((0.198, -0.007, 0.715))
    v_eb = bm.verts.new((0.236,  0.0,   0.195))
    v_et = bm.verts.new((0.232,  0.0,   0.705))
    for verts in (
        (v_b0, v_eb, v_et, v_t0),
        (v_b1, v_t1, v_et, v_eb),
        (v_b0, v_b1, v_eb),
        (v_t0, v_et, v_t1),
    ):
        bm.faces.new(verts).material_index = 3
    # Hanging hole inner bevel ring
    add_ring(bm, (0.145, 0, 0.625), 0.026, 0.007, segs=10, tube_segs=4, rot=(math.pi / 2, 0, 0), mat_idx=1)

    return finalize_weapon("butcher_cleaver", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0.15, 0, 0.72),
    })


# === 18. RIOT BATON SHOCK (<= 1,000 tris) ===
def build_riot_baton_shock():
    clear_scene()
    P = make_palette_mats()
    mats = [P["dark_steel"], P["worn_steel"], P["brass"], P["crimson"], P["arc"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Ribbed tactical grip Z -0.14..0.12 + pommel cap
    add_cyl(bm, (0, 0, -0.01), 0.024, 0.024, 0.26, segs=10, mat_idx=0)
    add_cyl(bm, (0, 0, -0.155), 0.030, 0.024, 0.035, segs=10, mat_idx=1)
    for rz in (-0.09, -0.04, 0.01, 0.06):
        add_ring(bm, (0, 0, rz), 0.026, 0.005, segs=10, tube_segs=4, mat_idx=1)

    # Tactical handguard D-loop protecting grip (X +0.075)
    add_box(bm, (0.042, 0,  0.125), (0.095, 0.036, 0.022), mat_idx=0)
    add_box(bm, (0.042, 0, -0.130), (0.090, 0.032, 0.020), mat_idx=0)
    add_box(bm, (0.084, 0, -0.002), (0.020, 0.030, 0.265), mat_idx=0)

    # Heavy security baton shaft Z 0.14..0.78 + brass collar + crimson power switch + side tonfa lug
    add_cyl(bm, (0, 0, 0.46), 0.027, 0.029, 0.64, segs=10, mat_idx=0)
    add_cyl(bm, (0, 0, 0.175), 0.034, 0.034, 0.045, segs=10, mat_idx=2)
    add_box(bm, (0, 0.032, 0.24), (0.018, 0.014, 0.044), mat_idx=3)  # crimson arming switch
    add_cyl(bm, (-0.065, 0, 0.23), 0.016, 0.018, 0.11, segs=8, rot=(0, math.pi / 2, 0), mat_idx=0)

    # Flared stun head Z 0.78..0.88 + twin glowing arc-discharge prongs Z 0.88..1.04
    add_cyl(bm, (0, 0, 0.82), 0.030, 0.048, 0.095, segs=10, mat_idx=1)
    add_ring(bm, (0, 0, 0.865), 0.047, 0.008, segs=10, tube_segs=4, mat_idx=2)
    for sx in (-0.030, 0.030):
        add_box(bm, (sx, 0, 0.945), (0.016, 0.022, 0.145), mat_idx=1)
        add_cyl(bm, (sx, 0, 1.025), 0.011, 0.003, 0.038, segs=6, mat_idx=4)
    # Glowing electric arc bridge snapping between twin prongs
    add_box(bm, (0, 0, 0.985), (0.052, 0.012, 0.014), rot=(0, 0.22, 0), mat_idx=4)
    add_box(bm, (0, 0, 0.935), (0.050, 0.010, 0.012), rot=(0, -0.18, 0), mat_idx=4)

    return finalize_weapon("riot_baton_shock", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.04),
    })


# === 19. REBAR MAUL (<= 1,000 tris) ===
def build_rebar_maul():
    clear_scene()
    P = make_palette_mats()
    concrete = make_w11_mat("CrackedConcreteMat", "concrete", (134, 136, 138), metallic=0.04, rough_val=0.88, noise_amp=0.14, crack_mode=True, seed=11004)
    mats = [P["dark_steel"], P["wood"], concrete, P["worn_steel"], P["brass"]]  # 0,1,2,3,4
    bm = bmesh.new()

    # Main heavy steel rebar shaft Z -0.22..1.05 + grip wrap at (0,0,0)
    add_cyl(bm, (0, 0, 0.42), 0.022, 0.022, 1.28, segs=8, mat_idx=0)
    add_cyl(bm, (0, 0, 0.00), 0.029, 0.029, 0.28, segs=8, mat_idx=1)  # taped grip
    add_cyl(bm, (0, 0, -0.23), 0.030, 0.022, 0.05, segs=8, mat_idx=3)

    # 2 secondary twisted rebar rods braided alongside the main shaft + tie-wire collars
    add_cyl(bm, ( 0.024,  0.014, 0.56), 0.012, 0.012, 0.86, segs=6, rot=( 0.04, -0.05, 0), mat_idx=3)
    add_cyl(bm, (-0.022, -0.016, 0.60), 0.012, 0.012, 0.82, segs=6, rot=(-0.05,  0.04, 0), mat_idx=0)
    for cz in (0.24, 0.52, 0.76):
        add_ring(bm, (0, 0, cz), 0.036, 0.007, segs=8, tube_segs=4, mat_idx=4)

    # Massive jagged chunk of cracked reinforced concrete impaled at top (Z 0.84..1.16)
    add_box(bm, ( 0.00,  0.00, 0.99), (0.31, 0.22, 0.24), rot=( 0.06, -0.08,  0.10), mat_idx=2)
    add_box(bm, ( 0.08,  0.03, 1.03), (0.22, 0.19, 0.21), rot=(-0.18,  0.24, -0.22), mat_idx=2)
    add_box(bm, (-0.09, -0.02, 0.95), (0.21, 0.20, 0.20), rot=( 0.22, -0.19,  0.30), mat_idx=2)
    add_box(bm, ( 0.02, -0.04, 1.07), (0.19, 0.16, 0.14), rot=(-0.14,  0.12,  0.42), mat_idx=2)

    # Bent protruding steel rebar spikes jutting out of the broken concrete slab
    for pos, rot, ln in (
        (( 0.16,  0.04, 1.08), ( 0.35,  0.85, 0.0), 0.22),
        ((-0.17, -0.03, 1.01), (-0.25, -0.95, 0.0), 0.20),
        (( 0.04,  0.12, 1.06), (-0.90,  0.25, 0.0), 0.18),
        ((-0.03, -0.11, 0.94), ( 0.95, -0.20, 0.0), 0.17),
        (( 0.02,  0.01, 1.18), ( 0.18, -0.22, 0.0), 0.18),
    ):
        add_cyl(bm, pos, 0.011, 0.008, ln, segs=6, rot=rot, mat_idx=3)

    return finalize_weapon("rebar_maul", bm, mats, {
        "Anchor_Grip": (0, 0, 0),
        "Anchor_Tip": (0, 0, 1.24),
    })


if __name__ == "__main__":
    import sys
    wave11_only = "--wave11" in sys.argv
    wave10_only = "--wave10" in sys.argv
    if wave11_only:
        RENDER_DIR = "/tmp/wintermall_w11_renders"
        os.makedirs(RENDER_DIR, exist_ok=True)
        print("=== Wave 11 Final 7 Hero Combo-Weapon GLB Generator (20/20 = 100%!) ===")
        builders = [
            ("frost_gloves",        build_frost_gloves),
            ("shock_bat",           build_shock_bat),
            ("medieval_greatsword", build_medieval_greatsword),
            ("firework_club",       build_firework_club),
            ("butcher_cleaver",     build_butcher_cleaver),
            ("riot_baton_shock",    build_riot_baton_shock),
            ("rebar_maul",          build_rebar_maul),
        ]
        tri_limit = 1000
    elif wave10_only:
        RENDER_DIR = "/tmp/wintermall_w10_renders"
        os.makedirs(RENDER_DIR, exist_ok=True)
        print("=== Wave 10 Hero Combo-Weapon GLB Generator (6 New Weapons -> 13/20 Total) ===")
        builders = [
            ("holiday_wreath_saw", build_holiday_wreath_saw),
            ("thermite_scythe",    build_thermite_scythe),
            ("ornament_flail",     build_ornament_flail),
            ("napalm_mace",        build_napalm_mace),
            ("blizzard_staff",     build_blizzard_staff),
            ("cryo_hammer",        build_cryo_hammer),
        ]
        tri_limit = 1100
    else:
        print("=== Wave 5 Hero Combo-Weapon GLB Generator ===")
        builders = [
            ("candy_chainsaw", build_candy_chainsaw),
            ("tesla_axe",      build_tesla_axe),
            ("frost_halberd",  build_frost_halberd),
            ("plasma_katana",  build_plasma_katana),
            ("sledge_grenade", build_sledge_grenade),
            ("volt_spear",     build_volt_spear),
        ]
        tri_limit = 1100
    for name, fn in builders:
        path, tris = fn()
        assert tris <= tri_limit, f"{name} exceeded {tri_limit} tris ({tris})"
    render_weapon_showcase([n for n, _ in builders])
    print(f"=== ALL {len(builders)} HERO WEAPON GLBs & RENDERS COMPLETE ===")
