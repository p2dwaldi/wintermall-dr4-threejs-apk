"""
Wintermall: Blackest Friday — Wave 4 Final + Close-Up Portraits + Clay + Wireframe Renderer (Blender 5.3.1)
"""
import bpy
import math
import os
from mathutils import Vector

MODELS_DIR = "/workspace/wintermall-dr4/public/models"
TMP_DIR = "/tmp/wintermall_qa_w4"
os.makedirs(TMP_DIR, exist_ok=True)

LINEUP = [
    ("flammenschwert.glb",    -3.05, 0.0, False, "Flammenschwert"),
    ("boss_black_knight.glb", -2.00, 0.0, True,  "Black Knight"),
    ("boss_maniac.glb",       -0.80, 0.0, True,  "Santa Maniac"),
    ("zombie_staff.glb",       0.40, 0.0, True,  "Mall Staff"),
    ("zombie_shopper.glb",     1.50, 0.0, True,  "Zombie Shopper"),
    ("hank_hero.glb",          2.65, 0.0, True,  "Hank Hero"),
]


def setup_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.samples = 22
    sc.cycles.use_denoising = True
    sc.render.image_settings.file_format = "PNG"

    world = bpy.data.worlds.new("StudioWorld")
    sc.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs[0].default_value = (0.045, 0.058, 0.082, 1.0)
        bg.inputs[1].default_value = 0.78

    bpy.ops.mesh.primitive_plane_add(size=22.0, location=(0.0, 0.0, 0.0))
    floor = bpy.context.active_object
    fmat = bpy.data.materials.new("StudioFloor")
    fmat.use_nodes = True
    bsdf = fmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.075, 0.082, 0.095, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.42
    floor.data.materials.append(fmat)

    def add_area(name, loc, rot_deg, energy, size, color):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.size = size
        ld.color = color
        lo = bpy.data.objects.new(name, ld)
        bpy.context.collection.objects.link(lo)
        lo.location = loc
        lo.rotation_euler = tuple(math.radians(a) for a in rot_deg)
        return lo

    add_area("KeyLight",  (3.2,  4.8, 3.8), (55, 0, 145), 1050, 3.2, (1.0, 0.94, 0.86))
    add_area("FillLight", (-4.2, 3.6, 2.5), (65, 0, -135), 480, 4.2, (0.76, 0.86, 1.0))
    add_area("RimLight",  (0.0, -4.0, 3.5), (58, 0, 0),    760, 6.0, (0.88, 0.94, 1.0))

    cam_d = bpy.data.cameras.new("Cam")
    cam_d.lens = 42.0
    cam_o = bpy.data.objects.new("Cam", cam_d)
    bpy.context.collection.objects.link(cam_o)
    sc.camera = cam_o
    return sc, cam_o, floor


def look_at(cam, pos, target):
    cam.location = Vector(pos)
    direction = Vector(target) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()


def import_lineup():
    imported_roots = {}
    for fname, x_pos, y_pos, is_char, label in LINEUP:
        path = os.path.join(MODELS_DIR, fname)
        before = set(bpy.context.scene.objects)
        bpy.ops.import_scene.gltf(filepath=path)
        after = set(bpy.context.scene.objects)
        new_objs = list(after - before)
        roots = [o for o in new_objs if o.parent not in new_objs]
        for r in roots:
            r.location.x += x_pos
            r.location.y += y_pos
            if not is_char:
                r.location.z += 0.92
                r.rotation_euler.x = math.radians(90)
        imported_roots[fname] = (new_objs, x_pos)
    return imported_roots


def render_pass(sc, out_path, w, h, samples=22):
    sc.render.resolution_x = w
    sc.render.resolution_y = h
    sc.cycles.samples = samples
    sc.render.filepath = out_path
    bpy.ops.render.render(write_still=True)


def main():
    sc, cam, floor = setup_scene()
    imported = import_lineup()

    look_at(cam, (-0.1, 9.2, 1.32), (-0.1, 0.0, 1.12))
    render_pass(sc, os.path.join(TMP_DIR, "final.png"), 1600, 520, samples=22)

    portrait_specs = [
        ("hank_hero.glb",          2.65, 1.62, 1.28),
        ("zombie_shopper.glb",     1.50, 1.54, 1.28),
        ("zombie_staff.glb",       0.40, 1.56, 1.28),
        ("boss_maniac.glb",       -0.80, 1.96, 1.65),
        ("boss_black_knight.glb", -2.00, 1.98, 1.72),
    ]
    cam.data.lens = 78.0
    for idx, (fname, xpos, z_tgt, dist_y) in enumerate(portrait_specs):
        look_at(cam, (xpos + 0.12, dist_y, z_tgt + 0.02), (xpos, 0.05, z_tgt))
        render_pass(sc, os.path.join(TMP_DIR, f"portrait_{idx}.png"), 320, 380, samples=18)

    cam.data.lens = 42.0

    clay_mat = bpy.data.materials.new("MatteClay")
    clay_mat.use_nodes = True
    bsdf = clay_mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.68, 0.66, 0.63, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.78

    for fname, (objs, _) in imported.items():
        for o in objs:
            if o.type == "MESH":
                o.data.materials.clear()
                o.data.materials.append(clay_mat)

    look_at(cam, (-0.1, 9.2, 1.32), (-0.1, 0.0, 1.12))
    render_pass(sc, os.path.join(TMP_DIR, "clay.png"), 1600, 520, samples=14)

    wire_mat = bpy.data.materials.new("WireMat")
    wire_mat.use_nodes = True
    nt = wire_mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    mix = nt.nodes.new("ShaderNodeMixShader")
    wf = nt.nodes.new("ShaderNodeWireframe")
    wf.inputs["Size"].default_value = 0.0045
    base_sh = nt.nodes.new("ShaderNodeBsdfDiffuse")
    base_sh.inputs["Color"].default_value = (0.09, 0.12, 0.16, 1.0)
    line_sh = nt.nodes.new("ShaderNodeEmission")
    line_sh.inputs["Color"].default_value = (0.65, 0.92, 1.0, 1.0)
    line_sh.inputs["Strength"].default_value = 1.6
    nt.links.new(wf.outputs["Fac"], mix.inputs["Fac"])
    nt.links.new(base_sh.outputs["BSDF"], mix.inputs[1])
    nt.links.new(line_sh.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])

    for fname, (objs, _) in imported.items():
        for o in objs:
            if o.type == "MESH":
                o.data.materials.clear()
                o.data.materials.append(wire_mat)

    render_pass(sc, os.path.join(TMP_DIR, "wire.png"), 1600, 520, samples=12)
    print("[BLENDER WAVE 4 PASSES COMPLETE]")


if __name__ == "__main__":
    main()
