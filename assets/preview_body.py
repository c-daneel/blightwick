"""render V,F from an npz with Cycles (CPU): front, 3/4 and side views side by side.  usage: preview_body.py in.npz out.png [zoom_head]"""
import sys, numpy as np, bpy, math
from mathutils import Vector
z = np.load(sys.argv[1]); V, F = z['V'], z['F']; out = sys.argv[2]; head = len(sys.argv) > 3
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
me = bpy.data.meshes.new('m'); me.from_pydata([(float(v[0]), float(-v[2]), float(v[1])) for v in V], [], F.tolist()); me.update()
for pl in me.polygons: pl.use_smooth = True
mat = bpy.data.materials.new('clay'); mat.use_nodes = True
bs = mat.node_tree.nodes['Principled BSDF']; bs.inputs['Base Color'].default_value = (0.62, 0.5, 0.42, 1); bs.inputs['Roughness'].default_value = 0.6
me.materials.append(mat)
ob = bpy.data.objects.new('m', me); sc.collection.objects.link(ob)
ld = bpy.data.lights.new('sun', 'SUN'); ld.energy = 3.5; lo = bpy.data.objects.new('sun', ld); sc.collection.objects.link(lo); lo.rotation_euler = (math.radians(50), 0, math.radians(-35))
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (0.35, 0.4, 0.48, 1); w.node_tree.nodes['Background'].inputs[1].default_value = 0.6
sc.render.engine = 'CYCLES'; sc.cycles.samples = 12; sc.cycles.use_denoising = False; sc.cycles.device = 'CPU'
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co
if head: cam.ortho_scale = 0.32; tgt = Vector((0, 0, 1.72)); dist = 2
else: cam.ortho_scale = 2.0; tgt = Vector((0, 0, 0.93)); dist = 4
sc.render.resolution_x = 360; sc.render.resolution_y = 420 if head else 560
from PIL import Image
ims = []
for k, yaw in enumerate((0, 35, 90, 180)):
    a = math.radians(yaw); pos = tgt + Vector((math.sin(a) * dist, -math.cos(a) * dist, 0.15 if head else 0.3))
    co.location = pos; d = tgt - pos; co.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    sc.render.filepath = f'/tmp/pv_{k}.png'; bpy.ops.render.render(write_still=True); ims.append(Image.open(sc.render.filepath).convert('RGB'))
W = sum(i.width for i in ims); o = Image.new('RGB', (W, ims[0].height)); x = 0
for i in ims: o.paste(i, (x, 0)); x += i.width
o.save(out)
