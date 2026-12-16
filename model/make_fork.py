import bpy, bmesh, math, json, base64, struct, sys
from mathutils import Vector

L = 0.95
HEAD_HW = 0.065          # half width of the head
SLOT = 0.012
NT = 4
TINE_W = (2*HEAD_HW - (NT-1)*SLOT) / NT
TINE_LEN = 0.21
NECK_HW, HANDLE_HW = 0.016, 0.03

def hw(x):
    """half width of head + handle at x (x=0 tine tips, x=L handle end)"""
    if x < 0.30: return HEAD_HW
    if x < 0.41:
        t = (x - 0.30) / 0.11; t = t*t*(3-2*t)
        return HEAD_HW + (NECK_HW - HEAD_HW) * t
    t = min(1, (x - 0.41) / (L - 0.47))
    return NECK_HW + (HANDLE_HW - NECK_HW) * math.sin(t * math.pi / 2)

# ---- outline (top view) built from simple shapes, then filleted ----
from shapely.geometry import Polygon
from shapely.ops import unary_union
xs = [0.19 + i*0.01 for i in range(int((L - 0.06 - 0.19)/0.01) + 1)]
end = [(L - 0.06 + 0.06*math.cos(a), hw(L-0.06)*math.sin(a)) for a in [math.pi/2 - k*math.pi/16 for k in range(17)]]
body = Polygon([(x, hw(x)) for x in xs] + end + [(x, -hw(x)) for x in reversed(xs)])
tines = []
for i in range(NT):
    y_hi = HEAD_HW - i*(TINE_W + SLOT); yc = y_hi - TINE_W/2
    top_e, bot_e = [], []
    for k in range(21):
        x = 0.012 + (TINE_LEN + 0.01 - 0.012) * k / 20
        taper = 1 - 0.38 * (1 - min(1, x / TINE_LEN)) ** 1.4
        top_e.append((x, yc + TINE_W/2*taper)); bot_e.append((x, yc - TINE_W/2*taper))
    tip = [(0.012 - 0.012*math.sin(a), yc + TINE_W/2*0.62*math.cos(a)) for a in [k*math.pi/10 for k in range(11)]]
    tines.append(Polygon(top_e[::-1] + tip + bot_e))
shape = unary_union([body] + tines)
shape = shape.buffer(0.0045, join_style=1).buffer(-0.0045, join_style=1)   # fillet slot bottoms / neck
shape = shape.buffer(-0.0025, join_style=1).buffer(0.0025, join_style=1)   # soften corners
shape = shape.simplify(0.00025)
assert shape.geom_type == 'Polygon' and shape.is_valid, shape.geom_type
outline = list(shape.exterior.coords)[:-1]
# ---- scene ----
bpy.ops.wm.read_factory_settings(use_empty=True)
cu = bpy.data.curves.new('fork_outline', 'CURVE')
cu.dimensions = '2D'; cu.fill_mode = 'BOTH'
cu.extrude = 0.0045; cu.bevel_depth = 0.0028; cu.bevel_resolution = 3
sp = cu.splines.new('POLY'); sp.points.add(len(outline)-1)
for p, (x, y) in zip(sp.points, outline): p.co = (x, y, 0, 1)
sp.use_cyclic_u = True
ob = bpy.data.objects.new('Fork', cu); bpy.context.collection.objects.link(ob)
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.convert(target='MESH')

rm = ob.modifiers.new('remesh', 'REMESH'); rm.mode = 'VOXEL'; rm.voxel_size = 0.0028; rm.use_smooth_shade = True
bpy.ops.object.modifier_apply(modifier='remesh')

# ---- shape: side profile, scooped head, arched handle ----
def sstep(a, b, x):
    t = max(0, min(1, (x - a) / (b - a))); return t*t*(3-2*t)
me = ob.data
for v in me.vertices:
    x, y, z = v.co
    w = max(1e-4, hw(min(max(x, 0.0), L)))
    s = y / (HEAD_HW if x < 0.30 else w)                    # -1..1 across width
    lift = 0.0
    lift += 0.018 * (max(0, 1 - x / 0.20)) ** 2              # tine tips curl up
    lift -= 0.040 * sstep(0.27, 0.44, x)                     # neck drops to the handle
    lift += 0.022 * sstep(0.72, L, x) ** 1.6                 # handle end lifts
    head = 1 - sstep(0.28, 0.40, x)
    lift += head * 0.012 * s * s                             # scooped head (edges up)
    lift -= (1 - head) * 0.004 * s * s                       # arched handle
    v.co.z = z + lift

dc = ob.modifiers.new('dec', 'DECIMATE'); dc.ratio = 0.11
bpy.ops.object.modifier_apply(modifier='dec')
bm = bmesh.new(); bm.from_mesh(me); bmesh.ops.triangulate(bm, faces=bm.faces); bm.to_mesh(me); bm.free()
for p in me.polygons: p.use_smooth = True

mat = bpy.data.materials.new('white_plastic'); mat.use_nodes = True
bsdf = mat.node_tree.nodes.get('Principled BSDF')
bsdf.inputs['Base Color'].default_value = (0.93, 0.93, 0.91, 1); bsdf.inputs['Roughness'].default_value = 0.28
me.materials.append(mat)

out = sys.argv[-1]
bpy.ops.wm.save_as_mainfile(filepath=f'{out}/fork.blend')
bpy.ops.export_scene.gltf(filepath=f'{out}/fork.glb', export_format='GLB')

# ---- raw arrays for the web page (Blender z-up -> three y-up: (x, z, -y)) ----
verts = [(v.co.x, v.co.z, -v.co.y) for v in me.vertices]
idx = [i for p in me.polygons for i in p.vertices]
pb = struct.pack(f'<{len(verts)*3}f', *[c for v in verts for c in v])
ib = struct.pack(f'<{len(idx)}H', *idx)
json.dump({'p': base64.b64encode(pb).decode(), 'i': base64.b64encode(ib).decode(), 'nv': len(verts), 'nt': len(idx)//3}, open(f'{out}/fork.json', 'w'))
print('verts', len(verts), 'tris', len(idx)//3)
