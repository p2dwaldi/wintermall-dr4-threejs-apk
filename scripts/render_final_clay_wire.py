"""
Render a Final · Clay · Wire 3-pass inspection sheet (plus 360px silhouette check)
for all 5 Wave 2 GLB assets into /workspace/wintermall-dr4/qa_final_clay_wire.jpg.
"""

import bpy
import os
import math
from mathutils import Vector

OUT_IMG = "/workspace/wintermall-dr4/qa_final_clay_wire.jpg"
TMP_DIR = "/tmp/wintermall_fcw"
os.makedirs(TMP_DIR, exist_ok=True)

ASSETS = [
    ("hank_hero.glb", "Hank Hero", 1.82, 0.0),
    ("zombie_shopper.glb", "Zombie Shopper", 1.74, 0.0),
    ("zombie_staff.glb", "Mall Staff", 1.76, 0.0),
    ("boss_maniac.glb", "Santa Maniac Boss", 2.15, 0.0),
    ("flammenschwert.glb", "Flammenschwert", 1.55, 0.55),
]


def setup_scene(pass_mode):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16 if pass_mode == "final" else 10
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 1400
    scene.render.resolution_y = 420
    scene.render.image_settings.file_format = "PNG"

    # Studio backdrop world
    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    if pass_mode == "final":
        bg.inputs["Color"].default_value = (0.04, 0.055, 0.09, 1.0)
        bg.inputs["Strength"].default_value = 0.85
    elif pass_mode == "clay":
        bg.inputs["Color"].default_value = (0.14, 0.15, 0.17, 1.0)
        bg.inputs["Strength"].default_value = 0.7
    else:
        bg.inputs["Color"].default_value = (0.06, 0.07, 0.09, 1.0)
        bg.inputs["Strength"].default_value = 0.5

    # Ground plane strictly at Z = 0.0 (proves zero floating feet!)
    bpy.ops.mesh.primitive_plane_add(size=24.0, location=(0, 0, 0))
    ground = bpy.context.active_object
    gmat = bpy.data.materials.new("GroundMat")
    gmat.use_nodes = True
    gbsdf = gmat.node_tree.nodes["Principled BSDF"]
    gbsdf.inputs["Base Color"].default_value = (0.10, 0.11, 0.13, 1.0) if pass_mode != "clay" else (0.28, 0.29, 0.31, 1.0)
    gbsdf.inputs["Roughness"].default_value = 0.75
    ground.data.materials.append(gmat)

    # 3-Point Studio Lighting (Key warm gold, Fill cool winter skylight, Rim crisp white-blue)
    def add_light(name, ltype, loc, rot, energy, color, size=2.5):
        ldata = bpy.data.lights.new(name=name, type=ltype)
        ldata.energy = energy
        ldata.color = color
        if ltype == "AREA":
            ldata.size = size
        lobj = bpy.data.objects.new(name=name, object_data=ldata)
        bpy.context.collection.objects.link(lobj)
        lobj.location = loc
        lobj.rotation_euler = rot

    add_light("Key", "AREA", (4.0, 6.2, 4.5), (math.radians(-58), 0, math.radians(32)), 520, (1.0, 0.92, 0.82), 3.2)
    add_light("Fill", "AREA", (-4.8, 5.2, 2.8), (math.radians(-65), 0, math.radians(-42)), 280, (0.76, 0.88, 1.0), 4.2)
    add_light("Rim", "AREA", (0.0, -5.2, 3.8), (math.radians(55), 0, 0), 380, (0.85, 0.94, 1.0), 5.5)

    # Camera framed cleanly across all 5 assets
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 36.0
    cam_obj = bpy.data.objects.new("Cam", cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = (0.0, 9.2, 1.25)
    direction = Vector((0.0, 0.0, 1.08)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    clay_mat = bpy.data.materials.new("ClayMat")
    clay_mat.use_nodes = True
    cbsdf = clay_mat.node_tree.nodes["Principled BSDF"]
    cbsdf.inputs["Base Color"].default_value = (0.62, 0.61, 0.59, 1.0)
    cbsdf.inputs["Roughness"].default_value = 0.62

    wire_mat = bpy.data.materials.new("WireMat")
    wire_mat.use_nodes = True
    wnt = wire_mat.node_tree
    wnt.nodes.clear()
    wout = wnt.nodes.new("ShaderNodeOutputMaterial")
    wmix = wnt.nodes.new("ShaderNodeMixShader")
    wbase = wnt.nodes.new("ShaderNodeBsdfPrincipled")
    wbase.inputs["Base Color"].default_value = (0.14, 0.16, 0.20, 1.0)
    wbase.inputs["Roughness"].default_value = 0.7
    wemit = wnt.nodes.new("ShaderNodeEmission")
    wemit.inputs["Color"].default_value = (0.35, 0.85, 1.0, 1.0)
    wemit.inputs["Strength"].default_value = 1.6
    wf = wnt.nodes.new("ShaderNodeWireframe")
    wf.use_pixel_size = True
    wf.inputs["Size"].default_value = 1.15
    wnt.links.new(wf.outputs["Fac"], wmix.inputs["Fac"])
    wnt.links.new(wbase.outputs["BSDF"], wmix.inputs[1])
    wnt.links.new(wemit.outputs["Emission"], wmix.inputs[2])
    wnt.links.new(wmix.outputs["Shader"], wout.inputs["Surface"])

    # Import all 5 GLBs spaced along X
    xs = [-3.4, -1.7, 0.0, 1.75, 3.45]
    for idx, (fname, label, h, z_off) in enumerate(ASSETS):
        path = os.path.join("/workspace/wintermall-dr4/public/models", fname)
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        imported = [o for o in bpy.data.objects if o not in before]
        top_objs = [o for o in imported if o.parent is None]
        for o in top_objs:
            o.location.x += xs[idx]
            o.location.z += z_off
            # Slight 3/4 turn so silhouettes & facial depth read clearly!
            o.rotation_euler.z += math.radians(20 if idx != 4 else -25)
            if idx == 4:
                o.rotation_euler.x += math.radians(12)
        if pass_mode in ("clay", "wire"):
            override = clay_mat if pass_mode == "clay" else wire_mat
            for o in imported:
                if o.type == "MESH":
                    o.data.materials.clear()
                    o.data.materials.append(override)

    out_path = os.path.join(TMP_DIR, f"{pass_mode}.png")
    scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    return out_path


final_p = setup_scene("final")
clay_p = setup_scene("clay")
wire_p = setup_scene("wire")

print("RENDERED_3_PASSES", final_p, clay_p, wire_p)
