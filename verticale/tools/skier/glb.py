"""Minimal binary glTF writer (KHR_mesh_quantization for the small attributes)."""
import json, struct
import numpy as np

TYPES = {np.dtype('float32'): 5126, np.dtype('uint16'): 5123, np.dtype('uint32'): 5125, np.dtype('uint8'): 5121, np.dtype('int8'): 5120, np.dtype('int16'): 5122}


class Glb:
    def __init__(self): self.b = bytearray(); self.j = dict(asset=dict(version='2.0', generator='Verticale tools/skier'), scene=0, scenes=[dict(nodes=[])], nodes=[], meshes=[], materials=[], accessors=[], bufferViews=[], extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'])
    def acc(self, a, kind, norm=False, target=None, bounds=False):
        a = np.ascontiguousarray(a)
        while len(self.b) % 4: self.b.append(0)
        v = dict(buffer=0, byteOffset=len(self.b), byteLength=a.nbytes)
        if target: v['target'] = target
        self.b += a.tobytes(); self.j['bufferViews'].append(v); d = dict(bufferView=len(self.j['bufferViews']) - 1, componentType=TYPES[a.dtype], count=len(a), type=kind)
        if norm: d['normalized'] = True
        if bounds: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
        self.j['accessors'].append(d); return len(self.j['accessors']) - 1
    def material(self, name, color=(.8, .8, .8), rough=.6, metal=0):
        for i, m in enumerate(self.j['materials']):
            if m['name'] == name: return i
        self.j['materials'].append(dict(name=name, pbrMetallicRoughness=dict(baseColorFactor=[*color, 1], roughnessFactor=rough, metallicFactor=metal))); return len(self.j['materials']) - 1
    def target(self, dv, dn):
        """Morph target: displacements of position (m, 16 bits) and normal (8 bits). Zeros take no room in the file."""
        if not np.any(dv): i = len(self.j['accessors']); self.j['accessors'] += [dict(componentType=5122, normalized=True, count=len(dv), type='VEC3', min=[0, 0, 0], max=[0, 0, 0]), dict(componentType=5120, normalized=True, count=len(dv), type='VEC3')]; return dict(POSITION=i, NORMAL=i + 1)
        p = np.zeros((len(dv), 4), np.int16); p[:, :3] = np.round(np.clip(dv, -1, 1) * 32767); n = np.zeros((len(dn), 4), np.int8); n[:, :3] = np.round(np.clip(dn, -1, 1) * 127); i = self.acc4(p, 'VEC3', 8); self.j['accessors'][i] |= dict(min=(p[:, :3].min(0) / 32767).tolist(), max=(p[:, :3].max(0) / 32767).tolist()); return dict(POSITION=i, NORMAL=self.acc4(n, 'VEC3', 4))
    def primitive(self, v, t, n, uv, material, joints=None, weights=None, uv2=None, color=None, fold=None):
        n8 = np.zeros((len(v), 4), np.int8); n8[:, :3] = np.round(np.clip(n, -1, 1) * 127); at = dict(POSITION=self.acc(v.astype(np.float32), 'VEC3', target=34962, bounds=True), NORMAL=self.acc4(n8, 'VEC3', 4), TEXCOORD_0=self.acc(np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16), 'VEC2', True, 34962))
        if uv2 is not None: at['TEXCOORD_1'] = self.acc(uv2.astype(np.float32), 'VEC2', target=34962)   # not clamped: runs past the picture
        if color is not None: at['COLOR_0'] = self.acc(np.round(np.clip(color, 0, 1) * 255).astype(np.uint8), 'VEC4', True, 34962)
        if joints is not None: at['JOINTS_0'] = self.acc(joints.astype(np.uint8), 'VEC4', target=34962); at['WEIGHTS_0'] = self.acc(weights.astype(np.uint8), 'VEC4', True, 34962)
        i = t.ravel(); q = dict(attributes=at, indices=self.acc(i.astype(np.uint16 if len(v) < 65536 else np.uint32), 'SCALAR', target=34963), material=material); return q | (dict(targets=[self.target(*fold)]) if fold is not None else {})
    def acc4(self, a, kind, stride):   # three component attribute stored with 4 byte stride
        i = self.acc(a.view(np.uint8) if False else a, 'VEC4', True, 34962); self.j['accessors'][i]['type'] = 'VEC3'; self.j['bufferViews'][-1]['byteStride'] = stride; return i
    def mesh(self, name, prims): self.j['meshes'].append(dict(name=name, primitives=prims, **(dict(weights=[0.], extras=dict(targetNames=['fold'])) if 'targets' in prims[0] else {}))); return len(self.j['meshes']) - 1
    def node(self, name, parent=None, **k):
        self.j['nodes'].append(dict(name=name, **k)); i = len(self.j['nodes']) - 1
        if parent is None: self.j['scenes'][0]['nodes'].append(i)
        else: self.j['nodes'][parent].setdefault('children', []).append(i)
        return i
    def skin(self, joints, ibm):   # ibm: (n,4,4) row-major matrices
        self.j.setdefault('skins', []).append(dict(joints=joints, inverseBindMatrices=self.acc(np.transpose(ibm, (0, 2, 1)).reshape(-1, 16).astype(np.float32), 'MAT4'), skeleton=joints[0])); return len(self.j['skins']) - 1
    def save(self, path):
        while len(self.b) % 4: self.b.append(0)
        self.j['buffers'] = [dict(byteLength=len(self.b))]; s = json.dumps(self.j, separators=(',', ':')).encode(); s += b' ' * (-len(s) % 4)
        open(path, 'wb').write(struct.pack('<4sIIII', b'glTF', 2, 12 + 8 + len(s) + 8 + len(self.b), len(s), 0x4E4F534A) + s + struct.pack('<II', len(self.b), 0x004E4942) + bytes(self.b))


def top4(w):
    """(n, joints) weights -> uint8 joints and weights that sum to 255."""
    j = np.argsort(-w, 1)[:, :4]; k = np.take_along_axis(w, j, 1); k = k / k.sum(1, keepdims=True); q = np.floor(k * 255); r = 255 - q.sum(1); o = np.argsort(-(k * 255 - q), 1)
    for i in range(4): m = r > i; q[np.nonzero(m)[0], o[m, i]] += 1
    return np.where(q > 0, j, 0), q


def weld(v_idx, uv, *extra):
    """Unique (vertex, uv) corners. Returns index buffer, source vertex, uv."""
    c = v_idx.ravel(); u = np.round(uv.reshape(-1, 2) * 65535).astype(np.int64); k = np.stack([c, u[:, 0], u[:, 1]], 1); q, i, inv = np.unique(k, axis=0, return_index=True, return_inverse=True); return inv.reshape(-1, 3), c[i], uv.reshape(-1, 2)[i]
