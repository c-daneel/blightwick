"""Front and side clay renders of several body variants side by side.
usage: blender-python preview_mf.py body.npz out.png key1,key2,..."""
import sys, numpy as np, bpy, math
from mathutils import Vector
z = np.load(sys.argv[1]); out = sys.argv[2]; keys = sys.argv[3].split(','); F = z['F']
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
mat = bpy.data.materials.new('clay'); mat.use_nodes = True
bs = mat.node_tree.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value = (0.62, 0.5, 0.42, 1); bs.inputs['Roughness'].default_value = 0.6
ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = 3.5; lo = bpy.data.objects.new('sun', ld); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(50), 0, math.radians(-35))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.4, 0.48, 1)
sc.render.engine = 'CYCLES'; sc.cycles.samples = 10; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; cam.ortho_scale = 2.1; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
sc.render.resolution_x = 300; sc.render.resolution_y = 560
obs = []
for k in keys:
    V = z[k]
    me = bpy.data.meshes.new(k); me.from_pydata([(float(v[0]), float(-v[2]), float(v[1])) for v in V], [], F.tolist()); me.update()
    for pl in me.polygons: pl.use_smooth = True
    me.materials.append(mat); ob = bpy.data.objects.new(k, me); sc.collection.objects.link(ob); obs.append(ob)
from PIL import Image
ims = []
tgt = Vector((0, 0, 0.95))
for ob in obs:
    for o2 in obs: o2.hide_render = o2 is not ob
    for yaw in (0, 90):
        a = math.radians(yaw); pos = tgt + Vector((math.sin(a) * 6, -math.cos(a) * 6, 0))
        co.location = pos; d = tgt - pos; co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
        sc.render.filepath = '/tmp/pv.png'; bpy.ops.render.render(write_still=True); ims.append(Image.open('/tmp/pv.png').convert('RGB'))
W = sum(i.width for i in ims); o = Image.new('RGB', (W, ims[0].height)); x = 0
for i in ims: o.paste(i, (x, 0)); x += i.width
o.save(out)
