# 모델을 만드는 기본 도구. 색은 정점 색으로 넣고, 재질은 질감(무광·윤기·금속·틴트)만 구분한다.
# 그래서 모델 하나가 메시 하나, 드로 콜 최대 4번이 된다.
import math
import random

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

# 질감: (거칠기, 금속성)
SURFACES = {
    'matte': (0.78, 0.0),
    'gloss': (0.22, 0.0),
    'metal': (0.32, 0.85),
    'tint': (0.45, 0.0),  # 게임에서 플레이어 색으로 칠하는 부분
    # 옷장에서 색을 고르는 부분 (정점 색은 흰색)
    'skin': (0.7, 0.0),
    'hair': (0.5, 0.0),
    'cloth': (0.66, 0.0),
}

_parts = []
rng = random.Random(7)


def srgb(hex_color):
    """'#rrggbb' → 선형 RGB"""
    def lin(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(hex_color[i:i + 2], 16) / 255) for i in (1, 3, 5))


def mix(a, b, t):
    t = max(0.0, min(1.0, t))
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def material(surface):
    name = f'dm_{surface}'
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes['Principled BSDF']
    attr = nodes.new('ShaderNodeVertexColor')
    attr.layer_name = 'Col'
    mat.node_tree.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    roughness, metallic = SURFACES[surface]
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    return mat


def add(bm, color, surface='matte', loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=True):
    """bmesh를 부품 하나로 만든다. color는 hex 또는 (좌표, 법선) → 선형 RGB 함수"""
    bm.normal_update()
    layer = bm.loops.layers.float_color.new('Col')
    flat = srgb(color) if isinstance(color, str) else None
    for face in bm.faces:
        face.smooth = smooth
        for loop in face.loops:
            c = flat or color(loop.vert.co, face.normal)
            loop[layer] = (c[0], c[1], c[2], 1.0)
    matrix = Matrix.LocRotScale(Vector(loc), Euler(rot), Vector(scale))
    bm.transform(matrix)
    if matrix.determinant() < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new('part')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material(surface))
    obj = bpy.data.objects.new('part', mesh)
    bpy.context.scene.collection.objects.link(obj)
    _parts.append(obj)
    return obj


def finish(name):
    """지금까지 만든 부품을 name이라는 메시 하나로 합친다"""
    bpy.ops.object.select_all(action='DESELECT')
    for obj in _parts:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = _parts[0]
    if len(_parts) > 1:
        bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    obj.data.name = name
    obj.data.color_attributes.active_color_index = 0
    obj.data.color_attributes.render_color_index = 0
    _parts.clear()
    return obj


# ───────── 기본 도형 ─────────

def box(size, color, loc=(0, 0, 0), rot=(0, 0, 0), surface='matte', bevel=0.012, segments=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    width = min(bevel, min(size) * 0.45)
    if width > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=width, segments=segments, affect='EDGES', profile=0.5)
    return add(bm, color, surface, loc, rot, smooth=False)


def cyl(radius, height, color, loc=(0, 0, 0), rot=(0, 0, 0), surface='matte', top=None, segments=28, bevel=0.008):
    """바닥이 loc에 놓이는 원기둥/원뿔대"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=radius,
                          radius2=radius if top is None else top, depth=height)
    bmesh.ops.translate(bm, vec=(0, 0, height / 2), verts=bm.verts)
    if bevel > 0 and (top is None or top > 0.01):
        rims = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6
                and any(len(f.verts) > 4 for f in e.link_faces)]
        bmesh.ops.bevel(bm, geom=rims, offset=min(bevel, height * 0.3), segments=2, affect='EDGES', profile=0.5)
    obj = add(bm, color, surface, loc, rot, smooth=True)
    obj.data.set_sharp_from_angle(angle=math.radians(38))
    return obj


def ball(radius, color, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), surface='matte', sub=3):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=radius)
    return add(bm, color, surface, loc, rot, scale)


def blob(radius, color, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), surface='matte', sub=3, rough=0.12,
         freq=2.5, smooth=True):
    """울퉁불퉁한 덩어리"""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=radius)
    offset = Vector((rng.random() * 9, rng.random() * 9, rng.random() * 9))
    for v in bm.verts:
        v.co *= 1 + noise.noise(v.co / radius * freq + offset) * rough * 2
    return add(bm, color, surface, loc, rot, scale, smooth)


def lathe(profile, color, loc=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), surface='gloss', segments=48):
    """(반지름, 높이) 점들을 z축으로 돌린다. 접시·그릇·병"""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r <= 1e-5:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z))
                          for a in (2 * math.pi * i / segments for i in range(segments))])
    for a, b in zip(rings, rings[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            quad = [a[i % len(a)], a[j % len(a)], b[j % len(b)], b[i % len(b)]]
            unique = list(dict.fromkeys(quad))
            if len(unique) >= 3:
                bm.faces.new(unique)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    obj = add(bm, color, surface, loc, rot, scale)
    obj.data.set_sharp_from_angle(angle=math.radians(50))
    return obj


def prism(points, height, color, loc=(0, 0, 0), rot=(0, 0, 0), surface='matte', bevel=0.012):
    """다각형을 위로 밀어낸 기둥"""
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, 0)) for x, y in points]
    face = bm.faces.new(verts)
    top = bmesh.ops.extrude_face_region(bm, geom=[face])
    bmesh.ops.translate(bm, vec=(0, 0, height), verts=[v for v in top['geom'] if isinstance(v, bmesh.types.BMVert)])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=2, affect='EDGES', profile=0.5)
    return add(bm, color, surface, loc, rot, smooth=False)


def tube(points, radius, color, surface='matte', segments=8, taper=None, caps=True):
    """점들을 따라가는 관. taper(t)는 위치별 굵기 배수"""
    pts = [Vector(p) for p in points]
    bm = bmesh.new()
    rings = []
    side = None
    for i, p in enumerate(pts):
        tangent = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        if side is None:
            side = tangent.orthogonal().normalized()
        side = (side - tangent * side.dot(tangent)).normalized()
        up = tangent.cross(side)
        r = radius * (taper(i / (len(pts) - 1)) if taper else 1)
        rings.append([bm.verts.new(p + (side * math.cos(a) + up * math.sin(a)) * r)
                      for a in (2 * math.pi * k / segments for k in range(segments))])
    for a, b in zip(rings, rings[1:]):
        for k in range(segments):
            j = (k + 1) % segments
            bm.faces.new([a[k], a[j], b[j], b[k]])
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(bm, color, surface)


def bezier(p0, p1, p2, steps=12):
    a, b, c = Vector(p0), Vector(p1), Vector(p2)
    return [a * (1 - t) ** 2 + b * 2 * t * (1 - t) + c * t ** 2 for t in (i / steps for i in range(steps + 1))]


def torus(radius, thickness, color, loc=(0, 0, 0), rot=(0, 0, 0), surface='matte', scale=(1, 1, 1),
          major=32, minor=8):
    bm = bmesh.new()
    rings = []
    for i in range(major):
        a = 2 * math.pi * i / major
        rings.append([bm.verts.new(((radius + thickness * math.cos(b)) * math.cos(a),
                                    (radius + thickness * math.cos(b)) * math.sin(a),
                                    thickness * math.sin(b)))
                      for b in (2 * math.pi * k / minor for k in range(minor))])
    for i in range(major):
        a, b = rings[i], rings[(i + 1) % major]
        for k in range(minor):
            j = (k + 1) % minor
            bm.faces.new([a[k], b[k], b[j], a[j]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return add(bm, color, surface, loc, rot, scale)


def star(radius, thickness, color, loc=(0, 0, 0), rot=(0, 0, 0), surface='metal', spikes=5):
    pts = []
    for i in range(spikes * 2):
        a = math.pi * i / spikes + math.pi / 2
        r = radius if i % 2 == 0 else radius * 0.46
        pts.append((r * math.cos(a), r * math.sin(a)))
    return prism(pts, thickness, color, loc, rot, surface, bevel=thickness * 0.25)


def bake_ao(obj, samples=20, strength=0.62, reach=0.2):
    """정점 색에 주변광 차폐를 구워 넣는다. 모서리와 맞닿은 곳이 어두워져 입체감이 살고, 게임에서는 공짜다.
    reach는 모델 크기에 대한 가림을 따지는 거리 비율"""
    mesh = obj.data
    bm = bmesh.new()
    bm.from_mesh(mesh)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    size = max(obj.dimensions)
    if size <= 0:
        return
    distance = size * reach
    # 반구에 고르게 퍼진 방향 (코사인 가중). 법선이 +z인 좌표계 기준
    dirs = []
    golden = math.pi * (3 - math.sqrt(5))
    for i in range(samples):
        r = math.sqrt((i + 0.5) / samples)
        a = i * golden
        dirs.append((r * math.cos(a), r * math.sin(a), math.sqrt(max(0.0, 1 - r * r))))
    shade = []
    for v in mesh.vertices:
        n = v.normal
        if n.length < 1e-6:
            shade.append(1.0)
            continue
        t = n.orthogonal().normalized()
        b = n.cross(t)
        origin = v.co + n * (size * 0.004)
        hit = 0.0
        for x, y, z in dirs:
            d = t * x + b * y + n * z
            loc, _, _, dist = tree.ray_cast(origin, d, distance)
            if loc is not None:
                hit += 1 - dist / distance * 0.5  # 가까운 가림일수록 더 어둡게
        shade.append(1 - strength * hit / samples)
    attr = mesh.color_attributes['Col']
    for loop in mesh.loops:
        c = attr.data[loop.index].color
        k = shade[loop.vertex_index]
        attr.data[loop.index].color = (c[0] * k, c[1] * k, c[2] * k, c[3])
