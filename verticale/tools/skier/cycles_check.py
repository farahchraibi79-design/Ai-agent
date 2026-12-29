"""Loads the exported skier.glb with Blender's own importer, poses the bones and renders with Cycles: an independent check of the skin.
python cycles_check.py out_folder"""
import math, sys
import bpy
import preview as P

GLB = __file__.replace('tools/skier/cycles_check.py', 'www/assets/skier/skier.glb'); OUT = sys.argv[1]
POSES = {   # degrees, x y z in the game's axes, mirrored on the left
    'tuck': dict(pelvis=(-44, 0, 0), spine1=(-10, 0, 0), spine2=(-10, 0, 0), chest=(-8, 0, 0), neck=(16, 0, 0), head=(46, 0, 0), clavicle=(0, 16, 0), upperarm=(126, 0, 14), forearm=(86, 0, -30), thigh=(112, 0, 6), shin=(-92, 0, 0), foot=(24, 0, -6)),
    'arms': dict(pelvis=(-14, 0, 0), spine1=(-2, 0, 0), chest=(4, 0, 0), head=(10, 0, 0), clavicle=(0, 0, 22), upperarm=(160, 0, 26), forearm=(18, 0, 0), thigh=(34, 0, 5), shin=(-40, 0, 0), foot=(20, 0, -5))}
P.reset(); bpy.ops.import_scene.gltf(filepath=GLB); arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); P.light(32, 40)
hide = ('racesuit', 'backpack')
for o in bpy.data.objects:
    if o.name in hide: o.hide_render = True
import numpy as np
from mathutils import Matrix
import body
B = body.Body(); BIND = B.bind(); C = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]]); order = [n for n in body.NAMES if n in arm.pose.bones]
rest = {b.name: np.array(b.bone.matrix_local.to_3x3()) for b in arm.pose.bones}; K = {n: (C @ BIND[n][0] @ C.T).T @ rest[n] for n in order}   # Blender's own bone axes
for name, pose in POSES.items():
    loc = {}
    for n in body.NAMES: side = -1 if n.endswith('_L') else 1; a = pose.get(n) or pose.get(n[:-2]) or (0, 0, 0); loc[n] = body.rx(math.radians(a[0])) @ body.ry(math.radians(a[1]) * side) @ body.rz(math.radians(a[2]) * side)
    M = B.fk(loc); low = min(M[f'foot_{s}'][1][1] for s in 'LR') - .12; mid = (M['foot_L'][1] + M['foot_R'][1]) / 2
    for n in order:
        m = np.eye(4); m[:3, :3] = C @ M[n][0] @ C.T @ K[n]; m[:3, 3] = C @ (M[n][1] - [0, low, mid[2]]); arm.pose.bones[n].matrix = Matrix(m); bpy.context.view_layer.update()
    P.shot(f'{OUT}/cycles_{name}.png', (-2.6, 1.3, -2.6), (0, .85, -.1), 30, 520, 520, 32)
P.sheet([f'{OUT}/cycles_{n}.png' for n in POSES], f'{OUT}/cycles.png')
