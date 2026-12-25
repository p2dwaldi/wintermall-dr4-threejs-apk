#!/usr/bin/env python3
"""
Wintermall: Blackest Friday — Wave 10 Dedicated Event Mini-Boss Generator (Blender 5.3.1)
Uses the verified MakeHuman CC0 ProtectedHead single-manifold SkinnedMesh pipeline:
  1. public/models/boss_rabatt_rainer.glb — Filialleiter «Rabatt-Rainer» (Blackest-Friday-Stampede)
  2. public/models/boss_tueftler_tobi.glb — Ober-Elf «Spielzeug-Tüftler Tobi» (Toy-Emporium-Hinterhalt)
Zero head decimation artifacts, recessed eyes with irises/pupils, 100% wired glTF occlusionTexture AO,
512px JPEG Q84, boots strictly at Z = 0.0, <= 6,000 tris, CharRig (LegL/LegR/Torso/ArmL/ArmR/Head).
Also renders Final, Clay, Wire, and Face Close-Up PNGs into /tmp/wintermall_w10_renders/.
"""

import os
import sys
import math
import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import generate_characters as gc

ROOT = "/workspace/wintermall-dr4"
OUT_DIR = os.path.join(ROOT, "public", "models")
RENDER_DIR = "/tmp/wintermall_w10_renders"
os.makedirs(OUT_DIR, exist_ok=True)
os.makedirs(RENDER_DIR, exist_ok=True)


def _new_prim_obj(name, bm, mat):
    mesh = bpy.data.meshes.new(name + "Mesh")
    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat)
    # Box-project UVs so PBR + AO maps sample cleanly
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.cube_project(cube_size=0.45)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj


def _split_protected_head(body_obj, head_z_thresh):
    """Split head vertices into a dedicated ProtectedHead object untouched by body decimation."""
    bpy.ops.object.select_all(action="DESELECT")
    body_obj.select_set(True)
    bpy.context.view_layer.objects.active = body_obj
    bpy.ops.object.duplicate()
    head_obj = bpy.context.active_object
    head_obj.name = "ProtectedHead"

    # Keep ONLY head+neck in head_obj
    bm_h = bmesh.new()
    bm_h.from_mesh(head_obj.data)
    del_h = [f for f in bm_h.faces if f.calc_center_median().z < head_z_thresh]
    bmesh.ops.delete(bm_h, geom=del_h, context="FACES")
    loose_h = [v for v in bm_h.verts if len(v.link_faces) == 0]
    if loose_h:
        bmesh.ops.delete(bm_h, geom=loose_h, context="VERTS")
    bm_h.to_mesh(head_obj.data)
    bm_h.free()
    head_obj.data.update()

    # Remove head faces from body_obj so there is zero overlap
    bm_b = bmesh.new()
    bm_b.from_mesh(body_obj.data)
    del_b = [f for f in bm_b.faces if f.calc_center_median().z >= head_z_thresh]
    bmesh.ops.delete(bm_b, geom=del_b, context="FACES")
    loose_b = [v for v in bm_b.verts if len(v.link_faces) == 0]
    if loose_b:
        bmesh.ops.delete(bm_b, geom=loose_b, context="VERTS")
    bm_b.to_mesh(body_obj.data)
    bm_b.free()
    body_obj.data.update()

    # Gentle decimation ONLY if ProtectedHead itself is huge (> 1500 polys); keep face crisp!
    if len(head_obj.data.polygons) > 950:
        bpy.ops.object.select_all(action="DESELECT")
        head_obj.select_set(True)
        bpy.context.view_layer.objects.active = head_obj
        dec = head_obj.modifiers.new("HeadOpt", "DECIMATE")
        dec.ratio = 900.0 / float(len(head_obj.data.polygons))
        bpy.ops.object.modifier_apply(modifier=dec.name)

    return head_obj


def build_boss_rabatt_rainer():
    """Filialleiter «Rabatt-Rainer» — torn charcoal manager suit, crimson power tie, brass name badge, bloodstained cuffs, frantic glare."""
    gc.clear_scene()
    H = 2.02
    body = gc.import_cc0_human(H)
    gc.deform_hulking_boss(body, H)
    gc.deform_zombie_posture(body, H, hunch_y=0.065, head_tilt=0.10, shoulder_drop=0.025, mirror=1.0)

    skin_mat   = gc.make_pbr_material("RainerSkinMat",   gc.make_pbr_maps("w10_rainer_skin",   (146, 152, 134), (82, 86, 76),  0.66, blood_splatter=True, skin_mode=True, seed=201))
    sclera_mat = gc.make_pbr_material("RainerScleraMat", gc.make_pbr_maps("w10_rainer_sclera", (222, 204, 176), (154, 58, 52), 0.16, seed=202), coat=0.6)
    iris_mat   = gc.make_pbr_material("RainerIrisMat",   gc.make_pbr_maps("w10_rainer_iris",   (208, 92, 36),   (120, 36, 18), 0.14, seed=203), emission_col=(0.85, 0.35, 0.08), emission_str=0.45)
    pupil_mat  = gc.make_pbr_material("RainerPupilMat",  gc.make_pbr_maps("w10_rainer_pupil",  (10, 8, 8),      (4, 4, 4),     0.08, seed=204))
    lip_mat    = gc.make_pbr_material("RainerLipMat",    gc.make_pbr_maps("w10_rainer_lip",    (112, 52, 54),   (64, 22, 24),  0.52, blood_splatter=True, skin_mode=True, seed=205))
    hair_mat   = gc.make_pbr_material("RainerHairMat",   gc.make_pbr_maps("w10_rainer_hair",   (52, 48, 46),    (26, 24, 24),  0.80, seed=206))
    suit_mat   = gc.make_pbr_material("RainerSuitMat",   gc.make_pbr_maps("w10_rainer_suit",   (42, 46, 56),    (20, 22, 28),  0.76, blood_splatter=True, seed=207))
    shirt_mat  = gc.make_pbr_material("RainerShirtMat",  gc.make_pbr_maps("w10_rainer_shirt",  (214, 208, 198), (146, 134, 124), 0.80, blood_splatter=True, seed=208))
    tie_mat    = gc.make_pbr_material("RainerTieMat",    gc.make_pbr_maps("w10_rainer_tie",    (176, 26, 34),   (92, 14, 18),  0.54, blood_splatter=True, seed=209))
    brass_mat  = gc.make_pbr_material("RainerBrassMat",  gc.make_pbr_maps("w10_rainer_brass",  (214, 174, 96),  (138, 104, 48), 0.24, metal_wear=True, seed=210), metallic=0.90)
    shoe_mat   = gc.make_pbr_material("RainerShoeMat",   gc.make_pbr_maps("w10_rainer_shoe",   (26, 24, 24),    (12, 10, 10),  0.42, seed=211))

    body.data.materials.clear()
    body.data.materials.append(skin_mat)

    face_parts = gc.add_detailed_face_features(
        body, H, sclera_mat, iris_mat, pupil_mat, hair_mat, lip_mat,
        y_offset=0.068, z_offset=-0.018, tilt_rad=0.10, mirror=1.0
    )

    # Bloodstained white dress shirt (chest + cuffs)
    shirt = gc.extract_clothing_shell(
        body, "RainerShirt",
        lambda c, n: (1.02 < c.z < 1.66 and abs(c.x) < 0.24) or (0.98 < c.z < 1.48 and abs(c.x) > 0.36 and abs(c.x) < 0.56),
        lambda v: 0.013,
        solidify_thickness=0.007, mat=shirt_mat, wrinkle_amp=0.003, smooth_iters=4, seed=201
    )

    # Torn charcoal holiday manager suit jacket (open V-front showing shirt & tie, torn right forearm)
    jacket = gc.extract_clothing_shell(
        body, "RainerJacket",
        lambda c, n: 0.90 < c.z < 1.65 and not (c.y > 0.08 and abs(c.x) < 0.095 and c.z > 1.24) and not (c.x < -0.44 and c.z < 1.38),
        lambda v: 0.022 if v.z > 1.05 else 0.028,
        solidify_thickness=0.010, mat=suit_mat, wrinkle_amp=0.005, smooth_iters=5, seed=202
    )

    # Tailored suit trousers
    pants = gc.extract_clothing_shell(
        body, "RainerPants",
        lambda c, n: 0.14 < c.z < 0.98 and abs(c.x) < 0.28,
        lambda v: 0.016,
        solidify_thickness=0.008, mat=suit_mat, wrinkle_amp=0.004, smooth_iters=4, seed=203
    )

    # Dress shoes
    shoes = gc.extract_clothing_shell(
        body, "RainerShoes",
        lambda c, n: c.z < 0.17,
        lambda v: 0.012 if v.z > 0.02 else 0.003,
        solidify_thickness=0.006, mat=shoe_mat, wrinkle_amp=0.001, smooth_iters=3, seed=204
    )

    # Swept-back receding manager hair
    hair = gc.extract_clothing_shell(
        body, "RainerHair",
        lambda c, n: c.z > 1.84 and not (c.y > 0.14 and c.z < 1.94),
        lambda v: 0.015,
        solidify_thickness=0.007, mat=hair_mat, wrinkle_amp=0.004, smooth_iters=3, seed=205
    )

    # Crimson power tie (knot + tapered blade hanging down chest)
    bm_tie = bmesh.new()
    bmesh.ops.create_cube(bm_tie, size=1.0, matrix=Matrix.Translation((0.0, 0.225, 1.565)) @ Matrix.Diagonal((0.048, 0.030, 0.045, 1.0)))
    bmesh.ops.create_cube(bm_tie, size=1.0, matrix=Matrix.Translation((0.0, 0.238, 1.36)) @ Euler((0.06, 0, 0), "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((0.068, 0.018, 0.38, 1.0)))
    bmesh.ops.create_cone(bm_tie, cap_ends=True, cap_tris=False, segments=4, radius1=0.048, radius2=0.005, depth=0.075, matrix=Matrix.Translation((0.0, 0.248, 1.135)) @ Euler((math.pi, 0, math.pi/4), "XYZ").to_matrix().to_4x4())
    tie_obj = _new_prim_obj("RainerTie", bm_tie, tie_mat)

    # Brass manager name badge on left lapel + brass belt buckle
    bm_badge = bmesh.new()
    bmesh.ops.create_cube(bm_badge, size=1.0, matrix=Matrix.Translation((0.125, 0.228, 1.49)) @ Euler((0.0, 0.0, -0.22), "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((0.095, 0.016, 0.042, 1.0)))
    bmesh.ops.create_cube(bm_badge, size=1.0, matrix=Matrix.Translation((0.0, 0.225, 1.00)) @ Matrix.Diagonal((0.072, 0.025, 0.052, 1.0)))
    badge_obj = _new_prim_obj("RainerBrassAcc", bm_badge, brass_mat)

    for cloth_o, r_val in ((jacket, 0.36), (shirt, 0.36), (pants, 0.45)):
        bpy.ops.object.select_all(action="DESELECT")
        cloth_o.select_set(True)
        bpy.context.view_layer.objects.active = cloth_o
        d = cloth_o.modifiers.new("PreDec", "DECIMATE")
        d.ratio = r_val
        bpy.ops.object.modifier_apply(modifier=d.name)

    # Keep head + exposed hands only on body, then split ProtectedHead!
    gc.delete_hidden_body_faces(body, lambda c: c.z > 1.56 or abs(c.x) > 0.42)
    head_obj = _split_protected_head(body, head_z_thresh=1.58)

    gc.finalize_and_rig_character(
        [body, shirt, jacket, pants, shoes, hair, tie_obj, badge_obj],
        os.path.join(OUT_DIR, "boss_rabatt_rainer.glb"),
        target_height=H,
        target_tris=1850,
        add_weapon_mount=False,
        protected_parts=[head_obj, *face_parts],
    )


def build_boss_tueftler_tobi():
    """Ober-Elf «Spielzeug-Tüftler Tobi» — tattered pine-green & crimson elf tunic, pointed jingle-hat with gold bell, explosive toy-pouch belt."""
    gc.clear_scene()
    H = 1.92
    body = gc.import_cc0_human(H)
    gc.deform_hulking_boss(body, H)
    gc.deform_zombie_posture(body, H, hunch_y=0.078, head_tilt=-0.12, shoulder_drop=0.030, mirror=-1.0)

    skin_mat    = gc.make_pbr_material("TobiSkinMat",    gc.make_pbr_maps("w10_tobi_skin",    (138, 150, 128), (78, 86, 70),  0.68, blood_splatter=True, skin_mode=True, seed=301))
    sclera_mat  = gc.make_pbr_material("TobiScleraMat",  gc.make_pbr_maps("w10_tobi_sclera",  (220, 206, 174), (146, 62, 54), 0.16, seed=302), coat=0.6)
    iris_mat    = gc.make_pbr_material("TobiIrisMat",    gc.make_pbr_maps("w10_tobi_iris",    (96, 184, 224),  (42, 92, 130), 0.14, seed=303), emission_col=(0.25, 0.72, 1.0), emission_str=0.55)
    pupil_mat   = gc.make_pbr_material("TobiPupilMat",   gc.make_pbr_maps("w10_tobi_pupil",   (10, 8, 8),      (4, 4, 4),     0.08, seed=304))
    lip_mat     = gc.make_pbr_material("TobiLipMat",     gc.make_pbr_maps("w10_tobi_lip",     (108, 48, 52),   (60, 20, 24),  0.54, blood_splatter=True, skin_mode=True, seed=305))
    hair_mat    = gc.make_pbr_material("TobiHairMat",    gc.make_pbr_maps("w10_tobi_hair",    (96, 52, 28),    (46, 24, 14),  0.82, seed=306))
    green_mat   = gc.make_pbr_material("TobiGreenMat",   gc.make_pbr_maps("w10_tobi_green",   (36, 98, 52),    (18, 48, 26),  0.82, blood_splatter=True, seed=307))
    crimson_mat = gc.make_pbr_material("TobiCrimsonMat", gc.make_pbr_maps("w10_tobi_crimson", (174, 30, 38),   (88, 16, 20),  0.76, blood_splatter=True, seed=308))
    leather_mat = gc.make_pbr_material("TobiLeatherMat", gc.make_pbr_maps("w10_tobi_leather", (58, 36, 24),    (28, 18, 12),  0.52, seed=309))
    gold_mat    = gc.make_pbr_material("TobiGoldMat",    gc.make_pbr_maps("w10_tobi_gold",    (222, 180, 92),  (142, 108, 46), 0.22, metal_wear=True, seed=310), metallic=0.90)

    body.data.materials.clear()
    body.data.materials.append(skin_mat)

    face_parts = gc.add_detailed_face_features(
        body, H, sclera_mat, iris_mat, pupil_mat, hair_mat, lip_mat,
        y_offset=0.075, z_offset=-0.020, tilt_rad=-0.12, mirror=-1.0
    )

    # Tattered pine-green elf tunic
    tunic = gc.extract_clothing_shell(
        body, "TobiTunic",
        lambda c, n: 0.78 < c.z < 1.56 and abs(c.x) < 0.44,
        lambda v: 0.020 if v.z > 0.96 else 0.032,
        solidify_thickness=0.010, mat=green_mat, wrinkle_amp=0.006, smooth_iters=5, seed=301
    )

    # Crimson striped elf tights / pants
    pants = gc.extract_clothing_shell(
        body, "TobiPants",
        lambda c, n: 0.16 < c.z < 0.88 and abs(c.x) < 0.28,
        lambda v: 0.015,
        solidify_thickness=0.008, mat=crimson_mat, wrinkle_amp=0.004, smooth_iters=4, seed=302
    )

    # Leather workshop boots
    boots = gc.extract_clothing_shell(
        body, "TobiBoots",
        lambda c, n: c.z < 0.22,
        lambda v: 0.014 if v.z > 0.02 else 0.003,
        solidify_thickness=0.008, mat=leather_mat, wrinkle_amp=0.002, smooth_iters=3, seed=303
    )

    # Jagged crimson elf collar + pointed jingle-hat (3-segment drooping cone)
    bm_hat = bmesh.new()
    # Wide crimson collar ring around shoulders
    bmesh.ops.create_cone(bm_hat, cap_ends=True, cap_tris=False, segments=12, radius1=0.25, radius2=0.14, depth=0.08, matrix=Matrix.Translation((0.0, 0.075, 1.54)))
    # Pointed elf hat base + drooping mid + tip on top of head (head top ~ Z 1.90, Y ~ 0.075)
    bmesh.ops.create_cone(bm_hat, cap_ends=True, cap_tris=False, segments=12, radius1=0.135, radius2=0.085, depth=0.22, matrix=Matrix.Translation((0.01, 0.068, 1.93)) @ Euler((-0.18, 0.14, 0), "XYZ").to_matrix().to_4x4())
    bmesh.ops.create_cone(bm_hat, cap_ends=True, cap_tris=False, segments=10, radius1=0.082, radius2=0.032, depth=0.22, matrix=Matrix.Translation((0.06, 0.015, 2.09)) @ Euler((-0.58, 0.36, 0), "XYZ").to_matrix().to_4x4())
    bmesh.ops.create_cone(bm_hat, cap_ends=True, cap_tris=False, segments=8, radius1=0.030, radius2=0.008, depth=0.14, matrix=Matrix.Translation((0.12, -0.065, 2.15)) @ Euler((-1.15, 0.55, 0), "XYZ").to_matrix().to_4x4())
    hat_obj = _new_prim_obj("TobiElfHat", bm_hat, crimson_mat)

    # Gold hat rim band + jingle bell at drooping tip + belt buckle + pouch rivets
    bm_gold = bmesh.new()
    bmesh.ops.create_cone(bm_gold, cap_ends=True, cap_tris=False, segments=12, radius1=0.142, radius2=0.138, depth=0.045, matrix=Matrix.Translation((0.0, 0.078, 1.83)) @ Euler((-0.14, 0.10, 0), "XYZ").to_matrix().to_4x4())
    bmesh.ops.create_icosphere(bm_gold, subdivisions=2, radius=0.038, matrix=Matrix.Translation((0.16, -0.125, 2.14)))  # gold jingle bell!
    bmesh.ops.create_cube(bm_gold, size=1.0, matrix=Matrix.Translation((0.0, 0.235, 0.98)) @ Matrix.Diagonal((0.085, 0.035, 0.065, 1.0)))
    gold_obj = _new_prim_obj("TobiGoldBell", bm_gold, gold_mat)

    # Explosive toy-pouch utility belt (leather belt + 4 pouches + twin red dynamite/bomb cylinders)
    bm_belt = bmesh.new()
    bmesh.ops.create_cone(bm_belt, cap_ends=True, cap_tris=False, segments=14, radius1=0.225, radius2=0.220, depth=0.075, matrix=Matrix.Translation((0.0, 0.045, 0.98)))
    for ang in (-0.85, -0.40, 0.40, 0.85, 2.5, -2.5):
        px = math.sin(ang) * 0.235
        py = 0.045 + math.cos(ang) * 0.205
        bmesh.ops.create_cube(bm_belt, size=1.0, matrix=Matrix.Translation((px, py, 0.96)) @ Euler((0, 0, -ang), "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((0.082, 0.065, 0.105, 1.0)))
    belt_obj = _new_prim_obj("TobiToolBelt", bm_belt, leather_mat)

    # Explosive red toy-bombs tucked into belt pouches
    bm_bombs = bmesh.new()
    for sx in (-0.17, 0.17):
        bmesh.ops.create_cone(bm_bombs, cap_ends=True, cap_tris=False, segments=8, radius1=0.032, radius2=0.032, depth=0.13, matrix=Matrix.Translation((sx, 0.205, 1.01)) @ Euler((0.2, sx * 1.4, 0), "XYZ").to_matrix().to_4x4())
    bombs_obj = _new_prim_obj("TobiToyBombs", bm_bombs, crimson_mat)

    gc.delete_hidden_body_faces(body, lambda c: c.z > 1.48 or abs(c.x) > 0.39)
    head_obj = _split_protected_head(body, head_z_thresh=1.50)

    gc.finalize_and_rig_character(
        [body, tunic, pants, boots, hat_obj, gold_obj, belt_obj, bombs_obj],
        os.path.join(OUT_DIR, "boss_tueftler_tobi.glb"),
        target_height=H,
        target_tris=1950,
        add_weapon_mount=False,
        protected_parts=[head_obj, *face_parts],
    )


def render_boss_qa(boss_names):
    """Render Final, Clay, Wire, and Face Close-Up for both new Event Mini-Bosses."""
    W, H = 480, 480

    def setup_studio(scene, target, cam_loc, lens=55):
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = 16
        scene.cycles.use_denoising = True
        scene.render.resolution_x = W
        scene.render.resolution_y = H
        scene.render.resolution_percentage = 100
        scene.render.image_settings.file_format = "PNG"

        world = bpy.data.worlds.new("BossStudio")
        scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        if bg:
            bg.inputs[0].default_value = (0.045, 0.055, 0.08, 1.0)
            bg.inputs[1].default_value = 0.85

        cam_data = bpy.data.cameras.new("Cam")
        cam_data.lens = lens
        cam = bpy.data.objects.new("Cam", cam_data)
        scene.collection.objects.link(cam)
        cam.location = cam_loc
        cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
        scene.camera = cam

        for lname, loc, energy, col in (
            ("Key",  (-2.4,  2.8, 2.8), 260, (1.0, 0.92, 0.82)),
            ("Fill", ( 2.2,  2.0, 1.6), 110, (0.65, 0.82, 1.0)),
            ("Rim",  ( 0.0, -2.4, 2.4), 190, (0.55, 0.78, 1.0)),
        ):
            ld = bpy.data.lights.new(lname, "AREA")
            ld.energy = energy
            ld.color = col
            ld.size = 1.8
            lo = bpy.data.objects.new(lname, ld)
            scene.collection.objects.link(lo)
            lo.location = loc
            lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()

    for bname in boss_names:
        gc.clear_scene()
        glb = os.path.join(OUT_DIR, f"{bname}.glb")
        bpy.ops.import_scene.gltf(filepath=glb)
        meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
        # Rotate slightly for 3/4 hero view (glTF faces +Y in Blender after import, so rotate ~PI to face -Y camera)
        for o in bpy.context.scene.objects:
            if o.parent is None:
                o.rotation_euler = Euler((0, 0, -0.26), "XYZ")
        bpy.context.view_layer.update()

        zs = [ (m.matrix_world @ Vector(v)).z for m in meshes for v in m.bound_box ]
        hmax = max(zs) if zs else 2.0

        # 1. FINAL Full Body
        setup_studio(bpy.context.scene, (0, 0, hmax * 0.50), (-0.55, 3.45, hmax * 0.55), lens=50)
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{bname}_final.png")
        bpy.ops.render.render(write_still=True)

        # 2. FACE CLOSE-UP (Final PBR)
        head_z = 1.78 if "rainer" in bname else 1.72
        cam = bpy.context.scene.camera
        cam.data.lens = 80
        cam.location = (-0.18, 1.05, head_z + 0.04)
        cam.rotation_euler = (Vector((0, 0, head_z)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{bname}_face.png")
        bpy.ops.render.render(write_still=True)

        # 3. CLAY Full Body
        cam.data.lens = 50
        cam.location = (-0.55, 3.45, hmax * 0.55)
        cam.rotation_euler = (Vector((0, 0, hmax * 0.50)) - cam.location).to_track_quat("-Z", "Y").to_euler()
        clay = bpy.data.materials.new("ClayMat")
        clay.use_nodes = True
        bsdf = clay.node_tree.nodes.get("Principled BSDF")
        bsdf.inputs["Base Color"].default_value = (0.62, 0.60, 0.58, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.62
        bsdf.inputs["Metallic"].default_value = 0.0
        for m in meshes:
            m.data.materials.clear()
            m.data.materials.append(clay)
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{bname}_clay.png")
        bpy.ops.render.render(write_still=True)

        # 4. WIREFRAME Full Body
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
            mod.thickness = 0.0035
            mod.use_replace = False
            mod.material_offset = 1
        bpy.context.scene.render.filepath = os.path.join(RENDER_DIR, f"{bname}_wire.png")
        bpy.ops.render.render(write_still=True)

    print("[BOSS RENDERS COMPLETE]")


if __name__ == "__main__":
    print("=== Wave 10 Event Mini-Boss Generator ===")
    build_boss_rabatt_rainer()
    build_boss_tueftler_tobi()
    render_boss_qa(["boss_rabatt_rainer", "boss_tueftler_tobi"])
    print("=== ALL EVENT MINI-BOSSES COMPLETE ===")
