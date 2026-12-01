# 메뉴 칸에 올라가는 음식 모델. 지름 1 안팎, 바닥 z=0, 정면은 -y
import math

import bmesh
from mathutils import Vector, noise

from kit import (add, ball, bezier, blob, box, cyl, lathe, mix, prism, rng, srgb, star, torus, tube)

CRUST_DARK = srgb('#a8540f')
CRUST_MID = srgb('#d98a22')
CRUST_LIGHT = srgb('#f4bd4f')


def crust_color(dark=CRUST_DARK, middle=CRUST_MID, light=CRUST_LIGHT):
    def color(co, normal):
        n = noise.noise(co * 17) * 0.9 + noise.noise(co * 41) * 0.7
        return mix(middle, light, n * 1.8) if n > 0 else mix(middle, dark, -n * 1.8)
    return color


def crumbs(center, rx, ry, rz, count, colors=('#f6c25a', '#e29a2c', '#c97516'), size=0.017, rot=0.0):
    """타원체 윗면에 빵가루 알갱이를 뿌린다"""
    cos, sin = math.cos(rot), math.sin(rot)
    for _ in range(count):
        a = rng.random() * 2 * math.pi
        r = math.sqrt(rng.random()) * 0.96
        x, y = r * math.cos(a) * rx, r * math.sin(a) * ry
        z = rz * math.sqrt(max(0, 1 - r * r)) ** 0.5
        blob(size * (0.6 + rng.random() * 0.7), rng.choice(colors),
             (center[0] + x * cos - y * sin, center[1] + x * sin + y * cos, center[2] + z * 0.93),
             (rng.random() * 3, rng.random() * 3, rng.random() * 3), (1, 0.8, 0.65), sub=1, rough=0.25,
             smooth=False)


def cutlet(loc, rx, ry, rz, rot=0.0, color=None, scatter=34, irregular=0.06):
    """통째로 튀긴 넓적한 가스"""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=1)
    seed = Vector((rng.random() * 9, rng.random() * 9, 0))
    for v in bm.verts:
        x, y, z = v.co
        z = math.copysign(abs(z) ** 0.55, z)  # 위아래를 납작하게
        wobble = 1 + noise.noise(Vector((x, y, 0)) * 1.7 + seed) * irregular * 3
        bump = 1 + noise.noise(v.co * 5.5 + seed) * 0.09
        v.co = Vector((x * rx * wobble * bump, y * ry * wobble * bump, z * rz * bump))
    add(bm, color or crust_color(), 'matte', (loc[0], loc[1], loc[2] + rz), (0, 0, rot), smooth=False)
    crumbs((loc[0], loc[1], loc[2] + rz), rx, ry, rz, scatter, rot=rot)


def slice_(loc, width, depth, height, rot=(0, 0, 0), meat='#f2cfc0', core='#e9a59a', crust=None,
           filling=None, scatter=7):
    """썰어 놓은 한 조각. ±x면이 단면이다"""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=2)
    bmesh.ops.subdivide_edges(bm, edges=bm.edges[:], cuts=11, use_grid_fill=True)
    seed = Vector((rng.random() * 9, rng.random() * 9, rng.random() * 9))
    unit = {}
    for v in bm.verts:
        u = v.co.copy()
        # 길이 방향 끝과 위아래를 둥글게
        ey, ez = abs(u.y), abs(u.z)
        pinch = (ey ** 4 + ez ** 4) ** 0.25
        k = max(ey, ez) / pinch if pinch > 0 else 1
        y, z = u.y * k, u.z * k
        bump = 1 + noise.noise(u * 3.4 + seed) * 0.13
        x = u.x * (1 + noise.noise(u * 2 + seed) * 0.04)
        v.co = Vector((x * width / 2, y * depth / 2 * bump, z * height / 2 * bump))
        unit[v] = (u.x, u.y, u.z)

    crust_fn = crust or crust_color()
    meat_c, core_c = srgb(meat), srgb(core)
    batter = srgb('#f3c877')
    filling_c = srgb(filling) if filling else None
    bm.normal_update()
    layer = bm.loops.layers.float_color.new('Col')
    for face in bm.faces:
        cut = all(abs(abs(unit[v][0]) - 1) < 1e-4 for v in face.verts)
        middle = [sum(unit[v][i] for v in face.verts) / len(face.verts) for i in range(3)]
        face.smooth = False
        for loop in face.loops:
            co = loop.vert.co
            if not cut:
                c = crust_fn(co, face.normal)
            else:
                ring = max(abs(middle[1]), abs(middle[2]))
                if ring > 0.8:
                    c = crust_fn(co, face.normal)
                elif ring > 0.62:
                    c = batter
                elif filling_c and abs(middle[2]) < 0.28:
                    c = filling_c
                else:
                    t = math.hypot(middle[1] * 0.9, middle[2] * 1.2)
                    c = mix(core_c, meat_c, t * 1.7 + noise.noise(co * 30) * 0.6)
            loop[layer] = (*c, 1.0)
    matrix_loc = (loc[0], loc[1], loc[2] + height / 2)
    _add_painted(bm, matrix_loc, rot)
    if scatter:
        crumbs((matrix_loc[0], matrix_loc[1], matrix_loc[2] - height * 0.02), width * 0.42, depth * 0.4,
               height * 0.52, scatter, size=0.013, rot=rot[2])


def _add_painted(bm, loc, rot):
    """색을 이미 칠한 bmesh를 부품으로 넣는다"""
    import bpy
    from mathutils import Euler, Matrix
    import kit
    bm.transform(Matrix.LocRotScale(Vector(loc), Euler(rot), None))
    mesh = bpy.data.meshes.new('part')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(kit.material('matte'))
    obj = bpy.data.objects.new('part', mesh)
    bpy.context.scene.collection.objects.link(obj)
    kit._parts.append(obj)


def fan(count, center, width, depth, height, spread=0.9, lean=0.34, yaw=0.0, **kw):
    """조각들을 비스듬히 겹쳐 놓는다"""
    step = spread / count
    for i in range(count):
        x = (i - (count - 1) / 2) * step
        cos, sin = math.cos(yaw), math.sin(yaw)
        shrink = 1 - abs(i - (count - 1) / 2) / count * 0.35
        slice_((center[0] + x * cos, center[1] + x * sin, center[2]), width, depth * shrink, height,
               (0, lean, yaw + (rng.random() - 0.5) * 0.12), **kw)


def drizzle(center, rx, ry, z, color, surface='gloss', dome=0.035, drip=0.22):
    """물결 모양으로 끼얹은 소스. z는 가운데 높이"""
    bm = bmesh.new()
    rings, segments = 8, 48
    seed = rng.random() * 9
    grid = [[bm.verts.new((0, 0, 0))]]
    for r in range(1, rings + 1):
        t = r / rings
        ring = []
        for i in range(segments):
            a = 2 * math.pi * i / segments
            wave = 1 + noise.noise(Vector((math.cos(a) * 2.3, math.sin(a) * 2.3, seed))) * 0.34 * t
            fall = -drip * rx * max(0, t - 0.55) ** 2 * 2.6
            lip = 0.008 * math.sin(math.pi * min(1, t * 1.02)) if r < rings else -0.012
            ring.append(bm.verts.new((math.cos(a) * rx * t * wave, math.sin(a) * ry * t * wave,
                                      dome * (1 - t * t) + fall + lip)))
        grid.append(ring)
    for i in range(segments):
        bm.faces.new([grid[0][0], grid[1][i], grid[1][(i + 1) % segments]])
    for a, b in zip(grid[1:], grid[2:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new([a[i], b[i], b[j], a[j]])
    add(bm, color, surface, (center[0], center[1], z))


# ───────── 그릇 ─────────

def plate(radius=0.5, color='#fbf7ee', rim=None, sx=1.0, sy=1.0, z=0.0):
    r = radius
    lathe([(0, z), (r * 0.62, z), (r * 0.7, z + 0.012), (r * 0.97, z + 0.05), (r, z + 0.065),
           (r * 0.96, z + 0.071), (r * 0.72, z + 0.034), (r * 0.66, z + 0.03), (0, z + 0.03)],
          color, scale=(sx, sy, 1))
    if rim:
        torus(r * 0.9, 0.008, rim, (0, 0, z + 0.062), surface='gloss', scale=(sx, sy, 1), major=48, minor=6)
    return z + 0.032


def wood_board(w=0.98, d=0.74, color='#b9773c'):
    base = srgb(color)

    def grain(co, normal):
        n = noise.noise(Vector((co.x * 2, co.y * 38, co.z * 8)))
        return mix(base, srgb('#7d4a20'), n * 1.4)
    pts = [(-w / 2 + 0.07, -d / 2), (w / 2 - 0.07, -d / 2), (w / 2, -d / 2 + 0.07), (w / 2, d / 2 - 0.07),
           (w / 2 - 0.07, d / 2), (-w / 2 + 0.07, d / 2), (-w / 2, d / 2 - 0.07), (-w / 2, -d / 2 + 0.07)]
    bm = bmesh.new()
    steps = 22
    verts = [[bm.verts.new((-w / 2 + w * i / steps, -d / 2 + d * j / steps, 0.065))
              for j in range(steps + 1)] for i in range(steps + 1)]
    for i in range(steps):
        for j in range(steps):
            bm.faces.new([verts[i][j], verts[i + 1][j], verts[i + 1][j + 1], verts[i][j + 1]])
    add(bm, grain, 'matte', (0, 0, 0.0015), scale=(0.93, 0.9, 1))
    prism(pts, 0.065, color, bevel=0.016)
    return 0.068


def slate(w=0.98, d=0.72, color='#34363b'):
    box((w, d, 0.055), color, (0, 0, 0.0275), bevel=0.018, surface='gloss')
    return 0.056


# ───────── 곁들임 ─────────

def cabbage(loc, size=0.17, strands=90, color=('#d9efb0', '#c3e58f', '#eef8d2', '#a9d673')):
    blob(size * 0.7, '#cfe8a2', (loc[0], loc[1], loc[2] + size * 0.22), scale=(1, 1, 0.55), sub=2)
    for _ in range(strands):
        a = rng.random() * 2 * math.pi
        r = math.sqrt(rng.random()) * size * 0.85
        x, y = loc[0] + r * math.cos(a), loc[1] + r * math.sin(a)
        z = loc[2] + (1 - r / size) * size * 0.75 + 0.012
        b = rng.random() * 2 * math.pi
        length = size * 0.55
        dx, dy = math.cos(b) * length, math.sin(b) * length
        tube(bezier((x - dx / 2, y - dy / 2, z - 0.02), (x + dy * 0.3, y - dx * 0.3, z + 0.04),
                    (x + dx / 2, y + dy / 2, z - 0.015), 5), 0.0065, rng.choice(color), segments=4, caps=False)


def rice(loc, radius=0.14):
    blob(radius, '#fffdf4', (loc[0], loc[1], loc[2] + radius * 0.55), scale=(1, 1, 0.75), sub=4, rough=0.025, freq=7)
    for _ in range(14):
        a, b = rng.random() * 2 * math.pi, rng.random() * 1.2
        ball(0.008, '#2b2118', (loc[0] + radius * math.cos(a) * math.sin(b),
                                loc[1] + radius * math.sin(a) * math.sin(b),
                                loc[2] + radius * 0.55 + radius * 0.76 * math.cos(b)), scale=(1.4, 0.8, 0.8), sub=1)


def tomato(loc, radius=0.052):
    ball(radius, '#e5392b', (loc[0], loc[1], loc[2] + radius * 0.9), scale=(1, 1, 0.92), surface='gloss')
    star(radius * 0.55, 0.008, '#3f7d2c', (loc[0], loc[1], loc[2] + radius * 1.72), surface='matte')


def lemon(loc, rot=0.0, radius=0.1):
    """반달 레몬"""
    def half(r):
        return [(r * math.cos(a), r * math.sin(a)) for a in (math.pi * i / 16 for i in range(17))]
    tilt = (math.radians(78), 0, rot)
    prism(half(radius), 0.035, '#ffd52e', (loc[0], loc[1], loc[2] + 0.004), tilt, bevel=0.007)
    normal = Vector((math.sin(rot), -math.cos(rot), 0))
    front = Vector((loc[0], loc[1], loc[2] + 0.012)) + normal * 0.035
    prism(half(radius * 0.82), 0.004, '#fff0a0', tuple(front), tilt, bevel=0)
    for k in range(1, 5):
        a = math.pi * k / 5
        tip = front + Vector((math.cos(rot) * math.cos(a), math.sin(rot) * math.cos(a), math.sin(a))) * radius * 0.74
        tube([front + normal * 0.006, tip + normal * 0.006], 0.004, '#fffbe0', segments=4)


def parsley(loc, size=0.045):
    for _ in range(6):
        blob(size * 0.55, rng.choice(['#3f8f2f', '#57a83a', '#2f7526']),
             (loc[0] + (rng.random() - 0.5) * size * 1.5, loc[1] + (rng.random() - 0.5) * size * 1.5,
              loc[2] + size * 0.4 + rng.random() * size * 0.5), sub=2, rough=0.35, freq=3.5, smooth=False)


def flecks(center, rx, ry, z, count, colors, size=0.012, surface='matte', flat=0.35):
    for _ in range(count):
        a, r = rng.random() * 2 * math.pi, math.sqrt(rng.random())
        blob(size * (0.6 + rng.random() * 0.8), rng.choice(colors),
             (center[0] + r * math.cos(a) * rx, center[1] + r * math.sin(a) * ry, z + rng.random() * 0.012),
             (rng.random(), rng.random(), rng.random() * 3), (1, 0.75, flat), surface, sub=1, rough=0.2,
             smooth=False)


def sauce_cup(loc, color='#5b2208'):
    lathe([(0, 0), (0.065, 0), (0.095, 0.075), (0.088, 0.08), (0.062, 0.018), (0, 0.018)], '#f4efe4', loc)
    cyl(0.078, 0.01, color, (loc[0], loc[1], loc[2] + 0.052), surface='gloss', bevel=0)


# ───────── 메뉴 23종 ─────────

def classic():  # 경양식 돈가스
    z = plate(0.52, rim='#2f6fb0')
    cutlet((-0.05, -0.06, z), 0.31, 0.22, 0.045, rot=0.25)
    drizzle((-0.07, -0.05), 0.2, 0.13, z + 0.092, '#7a2a0b')
    rice((-0.13, 0.25, z), 0.11)
    cabbage((0.21, 0.19, z), 0.14, 60)
    flecks((0.29, -0.14), 0.07, 0.07, z + 0.01, 26, ['#ffd23f', '#ffc21a'], 0.022, 'gloss', 0.8)
    tomato((0.34, 0.04, z))
    parsley((0.02, 0.2, z))


def king():  # 왕돈가스: 접시를 넘치는 크기
    z = plate(0.43)
    cutlet((0, 0, z + 0.012), 0.53, 0.38, 0.062, rot=-0.18, scatter=80, irregular=0.08)
    drizzle((-0.03, 0.02), 0.34, 0.23, z + 0.142, '#8a2f0c', dome=0.03)
    flecks((-0.03, 0.02), 0.22, 0.15, z + 0.178, 22, ['#fff3d6', '#f7e2b0'], 0.011)
    parsley((0.13, 0.09, z + 0.16), 0.05)


def loin():  # 등심 돈가스
    z = plate(0.52, rim='#9a3b21')
    cabbage((0.02, 0.2, z), 0.2, 90)
    fan(5, (-0.03, -0.1, z), 0.13, 0.38, 0.13, spread=0.7)
    sauce_cup((0.32, 0.14, z))
    lemon((-0.31, 0.17, z), 0.5)


def cheese_pool(x, y, z, color='#ffe27a'):
    drizzle((x, y), 0.15, 0.12, z, color, dome=0.025, drip=0.08)


def cheese():  # 치즈돈가스
    z = plate(0.52, rim='#d6892a')
    cabbage((0.1, 0.23, z), 0.17, 60)
    fan(4, (-0.04, -0.09, z), 0.14, 0.36, 0.16, spread=0.72, lean=0.2, filling='#fff0b0', meat='#f4d4bf')
    cheese_pool(-0.07, -0.29, z + 0.018)
    for dx in (-0.2, -0.03, 0.14):
        tube(bezier((dx, -0.24, z + 0.1), (dx + 0.02, -0.3, z + 0.08), (dx + 0.01, -0.32, z + 0.025)),
             0.022, '#ffe27a', 'gloss', taper=lambda t: 1 - 0.45 * math.sin(math.pi * t))


def sweet_potato():  # 고구마치즈
    z = plate(0.52, rim='#7b3f8c')
    fan(4, (-0.08, -0.07, z), 0.15, 0.37, 0.18, spread=0.72, lean=0.24, filling='#ffb020', meat='#fff0b8',
        core='#ffdf80')
    cheese_pool(-0.1, -0.28, z + 0.016, '#ffcf4a')
    # 곁들인 고구마
    for x, y, a in ((0.22, 0.2, 0.6), (-0.07, 0.29, -0.3)):
        blob(0.075, '#8e2f4e', (x, y, z + 0.058), (0, 0, a), (1.75, 0.9, 0.82), sub=3, rough=0.06)
    ball(0.07, '#ffc53d', (0.35, 0.0, z + 0.045), scale=(1, 1, 0.62))
    parsley((0.14, 0.29, z))


def waterfall():  # 모짜렐라 폭포: 반으로 갈라 치즈가 늘어난다
    z = slate(1.0, 0.7, '#4a3327')
    for side in (-1, 1):
        slice_((side * 0.31, 0, z + 0.08), 0.26, 0.4, 0.2, (0, side * 0.42, side * 0.06),
               meat='#fff1b8', core='#fff7da', scatter=24)
    for i in range(7):
        y = -0.13 + i * 0.043
        sag = 0.1 + rng.random() * 0.12
        top = z + 0.2 + rng.random() * 0.1
        tube(bezier((-0.21, y, top), (rng.random() * 0.06 - 0.03, y, top - sag * 2), (0.21, y, top + 0.01), 16),
             0.019 + rng.random() * 0.012, '#fff0a8', 'gloss',
             taper=lambda t: 1 - 0.62 * math.sin(math.pi * t))
    drizzle((0, -0.01), 0.25, 0.2, z + 0.022, '#ffe88a', dome=0.03, drip=0.02)
    flecks((0, 0), 0.34, 0.22, z + 0.04, 10, ['#3f8f2f', '#5aab3c'], 0.015)


def fillet():  # 히레카츠: 동그란 안심 메달
    z = plate(0.52, color='#e9ddc7', rim='#6b4a2b')
    spots = [(-0.25, -0.1, 0.2), (0.02, -0.17, -0.3), (0.27, -0.07, 0.5)]
    for x, y, a in spots:
        slice_((x, y, z), 0.14, 0.23, 0.19, (0, 0.12, a + 1.57), meat='#f3d3c4', core='#e59b8e', scatter=12)
    cabbage((-0.1, 0.19, z), 0.19, 80)
    sauce_cup((0.25, 0.2, z))
    tomato((0.1, 0.3, z), 0.045)


def rosu():  # 로스카츠: 나무 도마와 식힘망
    z = wood_board()
    for i in range(7):
        x = -0.36 + i * 0.12
        tube([(x, -0.26, z + 0.035), (x, 0.2, z + 0.035)], 0.007, '#c9ced6', 'metal', segments=6)
    for y in (-0.26, 0.2):
        tube([(-0.38, y, z + 0.035), (0.38, y, z + 0.035)], 0.009, '#c9ced6', 'metal', segments=6)
    fan(6, (-0.02, -0.04, z + 0.04), 0.115, 0.4, 0.14, spread=0.7, lean=0.28, meat='#f5d6c2', core='#e8a596')
    sauce_cup((0.35, 0.24, z))
    parsley((-0.35, 0.26, z), 0.055)


def bread_wedge(loc, rot, size, thickness, color='#fff3d9', crust='#e7b268'):
    s = size
    pts = [(-s / 2, 0), (s / 2, 0), (0, s * 0.66)]
    prism(pts, thickness, color, loc, rot, bevel=0.016)
    return pts


def katsu_sando():  # 카츠산도: 단면이 보이게 세운 두 쪽
    z = wood_board(0.96, 0.68, '#caa06a')
    for x, yaw in ((-0.23, 0.22), (0.23, -0.18)):
        layers = [('#fff6e2', 0.075), ('#6e2a0c', 0.016), ('#e19a35', 0.05), ('#e8a99a', 0.095),
                  ('#e19a35', 0.05), ('#9fd05c', 0.04), ('#fff6e2', 0.075)]
        total = sum(t for _, t in layers)
        offset = -total / 2
        for color, thick in layers:
            cx = x + math.cos(yaw) * offset
            cy = -0.02 + math.sin(yaw) * offset
            inset = 0.0 if color == '#fff6e2' else 0.03
            w, hgt = 0.4 - inset, 0.36 - inset
            prism([(-w / 2, 0), (w / 2, 0), (w / 2, hgt * 0.78), (w * 0.34, hgt), (-w * 0.34, hgt),
                   (-w / 2, hgt * 0.78)], thick, color, (cx, cy, z + inset * 0.4),
                  (math.pi / 2, 0, yaw + math.pi / 2), bevel=0.008)
            if color == '#fff6e2':
                mx, my = cx + math.cos(yaw) * thick / 2, cy + math.sin(yaw) * thick / 2
                edge = [(-w / 2, 0), (-w / 2, hgt * 0.78), (-w * 0.34, hgt), (w * 0.34, hgt), (w / 2, hgt * 0.78),
                        (w / 2, 0)]
                across = Vector((-math.sin(yaw), math.cos(yaw), 0))
                tube([Vector((mx, my, z + h)) + across * u for u, h in edge], 0.017, '#c9822f')
            offset += thick
    tomato((0, 0.24, z))
    parsley((-0.37, 0.24, z))


def donburi_bowl(color='#23324f', band='#f2ead8'):
    lathe([(0, 0), (0.2, 0), (0.21, 0.04), (0.29, 0.06), (0.4, 0.17), (0.46, 0.33), (0.445, 0.34),
           (0.425, 0.33), (0.37, 0.2), (0.25, 0.11), (0, 0.1)], color)
    torus(0.425, 0.011, band, (0, 0, 0.255), surface='gloss', major=48)
    torus(0.455, 0.012, '#c9962f', (0, 0, 0.332), surface='metal', major=48)


def katsudon():  # 카츠동
    donburi_bowl()
    cyl(0.405, 0.07, '#fffbee', (0, 0, 0.22), bevel=0.02)
    drizzle((0, 0), 0.32, 0.32, 0.3, '#ffcf3d', dome=0.025, drip=0.04)
    for x, y in ((-0.2, 0.12), (0.18, 0.17), (0.2, -0.17), (-0.18, -0.18), (0.02, 0.24)):
        drizzle((x, y), 0.1, 0.085, 0.325, '#fffaf0', dome=0.018, drip=0.03)
    fan(5, (0.0, -0.01, 0.31), 0.095, 0.32, 0.105, spread=0.48, lean=0.3, scatter=5)
    flecks((0, 0), 0.26, 0.24, 0.43, 22, ['#4f9a32', '#8cc255', '#e8f4c8'], 0.015)
    # 젓가락
    for dy in (0.0, 0.055):
        tube([(-0.5, 0.2 + dy, 0.362), (0.46, 0.27 + dy * 0.7, 0.372)], 0.014, '#7a431c', 'gloss',
             taper=lambda t: 1 - 0.45 * t)


def curry():  # 카츠카레
    z = plate(0.5, sx=1.08, sy=0.86)
    rice((-0.23, 0.04, z), 0.2)
    drizzle((0.14, -0.02), 0.28, 0.25, z + 0.035, '#a85a08', dome=0.025, drip=0.03)
    for x, y, c, s in ((0.28, 0.15, '#f2791c', 0.048), (0.37, -0.04, '#f6d58a', 0.052), (0.2, -0.2, '#f2791c', 0.042),
                       (0.1, 0.18, '#f6d58a', 0.045), (0.32, -0.15, '#8a3d1c', 0.04)):
        blob(s, c, (x, y, z + 0.07), sub=2, rough=0.14, smooth=False)
    fan(4, (-0.02, -0.07, z + 0.07), 0.1, 0.33, 0.11, spread=0.42, lean=0.35, yaw=0.15)
    flecks((-0.25, 0.04), 0.07, 0.07, z + 0.26, 8, ['#d1342a'], 0.02)
    parsley((-0.14, 0.16, z + 0.2), 0.04)


def nabe():  # 카츠나베: 뚝배기
    cyl(0.5, 0.045, '#8a5a32', (0, 0, 0), top=0.49)
    lathe([(0, 0.045), (0.3, 0.045), (0.42, 0.14), (0.44, 0.29), (0.455, 0.31), (0.435, 0.33), (0.39, 0.31),
           (0.37, 0.19), (0.26, 0.13), (0, 0.13)], '#2b2422')
    for side in (-1, 1):
        box((0.1, 0.2, 0.05), '#2b2422', (side * 0.47, 0, 0.27), bevel=0.022, surface='gloss')
    cyl(0.39, 0.03, '#d98a1e', (0, 0, 0.23), surface='gloss', bevel=0)
    for x, y in ((-0.21, 0.13), (0.2, 0.15), (0.19, -0.18), (-0.2, -0.17)):
        drizzle((x, y), 0.13, 0.11, 0.264, '#ffd95a', dome=0.025, drip=0.02)
    fan(4, (0.0, 0.0, 0.255), 0.11, 0.36, 0.11, spread=0.46, lean=0.26, scatter=5)
    for x, y in ((-0.25, -0.02), (0.26, 0.01), (0.03, 0.24)):
        torus(0.042, 0.015, '#4f9a32', (x, y, 0.285), (rng.random() * 0.5, rng.random() * 0.5, 0), major=16, minor=6)
    flecks((0, 0), 0.3, 0.3, 0.37, 16, ['#4f9a32', '#e2402c'], 0.014)
    for x, h0 in ((-0.14, 0.45), (0.11, 0.5), (0.0, 0.4)):  # 김
        tube([(x + 0.045 * math.sin(i * 0.7), 0.08, h0 + i * 0.033) for i in range(10)], 0.017, '#f4f1ea',
             taper=lambda t: math.sin(math.pi * (0.08 + 0.84 * t)))


def chicken():  # 치킨까스
    z = plate(0.52, rim='#c0392b')
    cutlet((-0.08, -0.07, z), 0.27, 0.2, 0.062, rot=0.35, irregular=0.14, scatter=46,
           color=crust_color(srgb('#b4660f'), srgb('#eaa93a'), srgb('#ffd774')))
    drizzle((-0.1, -0.06), 0.15, 0.065, z + 0.126, '#fff1c9', dome=0.014, drip=0.1)
    cabbage((0.17, 0.2, z), 0.17, 70)
    lemon((0.31, -0.1, z), 1.2)
    tomato((-0.24, 0.25, z))
    parsley((-0.02, 0.27, z))


def fish():  # 생선까스
    z = plate(0.52, color='#dff0f6', rim='#2d7f9d')
    for x, y, a in ((-0.1, -0.15, 0.2), (0.0, 0.08, -0.12)):
        cutlet((x, y, z), 0.31, 0.11, 0.05, rot=a, irregular=0.03, scatter=26,
               color=crust_color(srgb('#c07a18'), srgb('#e9b24a'), srgb('#ffe096')))
    drizzle((0.23, 0.24), 0.12, 0.1, z + 0.03, '#fffbea', dome=0.05, drip=0.02)
    flecks((0.23, 0.24), 0.07, 0.06, z + 0.082, 14, ['#6aa83e', '#e8d37a', '#8bbf5a'], 0.011)
    lemon((0.34, -0.09, z), 1.1)
    lemon((-0.31, 0.22, z), -0.5, 0.09)
    parsley((-0.14, 0.27, z))


def fried_egg(x, y, z, size=0.15):
    drizzle((x, y), size, size * 0.9, z, '#fffdf5', surface='gloss', dome=0.022, drip=0.08)
    ball(size * 0.42, '#ffae0d', (x + 0.015, y - 0.01, z + 0.03), scale=(1, 1, 0.62), surface='gloss')


def hamburg_katsu():  # 함박까스
    z = plate(0.52, color='#3a3d44', rim='#c9962f')
    cutlet((-0.06, -0.05, z), 0.26, 0.23, 0.085, irregular=0.025, scatter=40,
           color=crust_color(srgb('#86400c'), srgb('#bd6f1a'), srgb('#e6a33c')))
    drizzle((-0.06, -0.05), 0.2, 0.18, z + 0.168, '#5c1c05', dome=0.03, drip=0.32)
    fried_egg(-0.06, -0.05, z + 0.212, 0.14)
    cabbage((0.22, 0.2, z), 0.13, 50)
    for x, y in ((0.31, -0.04), (0.28, -0.15), (0.37, -0.12)):
        blob(0.045, '#3f8f2f', (x, y, z + 0.05), sub=2, rough=0.22, freq=4, smooth=False)
    tomato((-0.26, 0.25, z))


def burger():  # 돈가스 버거
    bun = srgb('#e0932f')

    def bun_color(co, normal):
        return mix(bun, srgb('#b8620f'), max(0, co.z - 0.05) * 5 + noise.noise(co * 14) * 0.4)
    plate(0.52, color='#d94c3a')
    z = 0.035
    lathe([(0, 0), (0.32, 0), (0.36, 0.03), (0.35, 0.085), (0.31, 0.1), (0, 0.1)], bun_color, (0, 0, z),
          surface='matte')
    z += 0.1
    drizzle((0, 0), 0.38, 0.38, z + 0.012, '#7cc242', surface='matte', dome=0.01, drip=0.1)
    cutlet((0, 0, z + 0.012), 0.36, 0.35, 0.06, scatter=20)
    z += 0.13
    drizzle((0, 0), 0.31, 0.31, z + 0.008, '#6e2409', dome=0.012, drip=0.2)
    prism([(-0.27, -0.27), (0.27, -0.27), (0.27, 0.27), (-0.27, 0.27)], 0.022, '#ffc41f', (0, 0, z + 0.014),
          (0, 0, 0.6), bevel=0.008)
    z += 0.04
    cyl(0.29, 0.035, '#e5392b', (0, 0, z), surface='gloss')
    z += 0.038
    lathe([(0, 0), (0.34, 0), (0.355, 0.04), (0.31, 0.13), (0.22, 0.19), (0.11, 0.22), (0, 0.228)], bun_color,
          (0, 0, z), surface='gloss')
    for _ in range(40):
        a, r = rng.random() * 2 * math.pi, math.sqrt(rng.random()) * 0.26
        height = 0.228 * math.sqrt(max(0, 1 - (r / 0.355) ** 2))
        ball(0.013, '#fff0cb', (r * math.cos(a), r * math.sin(a), z + height + 0.006), (0, 0, rng.random() * 3),
             (1.5, 0.9, 0.55), sub=1)
    tube([(0, 0, z + 0.2), (0, 0, z + 0.34)], 0.008, '#d8b880')
    prism([(0, 0), (0.13, 0.04), (0, 0.085)], 0.006, '#e8651a', (0, 0.003, z + 0.26), (math.pi / 2, 0, 0), bevel=0)


def gimbap_roll(loc, rot):
    """세워 놓은 김밥 한 알"""
    def at(dx, dy):
        return (loc[0] + dx, loc[1] + dy)
    cyl(0.135, 0.12, '#16241a', loc, rot, bevel=0.015, segments=28)
    from mathutils import Euler
    matrix = Euler(rot).to_matrix()

    def local(x, y, z):
        v = matrix @ Vector((x, y, z))
        return (loc[0] + v.x, loc[1] + v.y, loc[2] + v.z)
    cyl(0.116, 0.008, '#fffbee', local(0, 0, 0.117), rot, bevel=0)
    for _ in range(26):
        a, r = rng.random() * 2 * math.pi, 0.07 + rng.random() * 0.04
        ball(0.014, '#fffdf4', local(r * math.cos(a), r * math.sin(a), 0.124), rot, (1.3, 1, 0.5), sub=1)
    box((0.085, 0.05, 0.02), '#e79c33', local(-0.012, 0.018, 0.132), rot, bevel=0.012)
    box((0.065, 0.022, 0.02), '#e9a596', local(-0.012, 0.018, 0.14), rot, bevel=0.006)
    for x, y, c in ((0.045, 0.01, '#ffd21e'), (0.015, -0.045, '#f2791c'), (-0.045, -0.03, '#4f9a32'),
                    (0.04, -0.035, '#e04a6f')):
        box((0.032, 0.032, 0.02), c, local(x, y, 0.132), rot, bevel=0.007)


def gimbap():  # 돈가스 김밥
    z = slate(1.0, 0.72, '#2f3a33')
    for i in range(3):
        gimbap_roll((-0.29 + i * 0.29, -0.14, z + 0.045), (0.42, 0, (rng.random() - 0.5) * 0.3))
    for i in range(2):
        gimbap_roll((-0.15 + i * 0.3, 0.17, z), (0.06, 0, rng.random()))
    parsley((0.36, 0.22, z))


def sandwich():  # 돈가스 샌드위치: 삼각 두 겹
    z = plate(0.52, color='#fbf7ee', rim='#3f9d6b')

    def stack(x, y, base, yaw):
        height = base
        for color, thick, size in (('#e9bd79', 0.012, 0.68), ('#fff3d9', 0.055, 0.68), ('#8fcb4e', 0.022, 0.72),
                                   ('#6e2a0c', 0.012, 0.62), ('#df9330', 0.07, 0.66), ('#ffd23f', 0.02, 0.69),
                                   ('#e5392b', 0.025, 0.6), ('#fff3d9', 0.055, 0.68), ('#d99a4a', 0.014, 0.68)):
            bread_wedge((x, y, height), (0, 0, yaw), size, thick, color)
            height += thick * 0.96
        tube([(x, y + 0.14, height - 0.05), (x, y + 0.14, height + 0.14)], 0.009, '#d8b880')
        ball(0.04, '#4f7d2a', (x, y + 0.14, height + 0.16), surface='gloss')
    stack(-0.07, -0.24, z, 0.12)
    parsley((0.3, 0.18, z), 0.06)
    tomato((-0.29, 0.22, z))
    tomato((-0.18, 0.31, z), 0.042)


def pig(loc, rot=0.0, color='#2c2a2e', s=1.0):
    from mathutils import Matrix
    turn = Matrix.Rotation(rot, 3, 'Z')

    def at(x, y, z):
        v = turn @ Vector((x * s, y * s, 0))
        return (loc[0] + v.x, loc[1] + v.y, loc[2] + z * s)
    ball(0.1 * s, color, at(0, 0.02, 0.1), (0, 0, rot), (1, 1.12, 0.9))
    ball(0.075 * s, color, at(0, -0.1, 0.17), (0, 0, rot))
    ball(0.038 * s, '#f09aa8', at(0, -0.168, 0.155), (0, 0, rot), (1.15, 0.6, 0.85))
    for side in (-1, 1):
        ball(0.011 * s, '#33161c', at(side * 0.014, -0.19, 0.158))
        ball(0.013 * s, '#fdfdfd', at(side * 0.034, -0.163, 0.2))
        ball(0.007 * s, '#111111', at(side * 0.035, -0.174, 0.201))
        cyl(0.03 * s, 0.065 * s, color, at(side * 0.045, -0.09, 0.215), (0, side * 0.4, rot), top=0.002)
        for dy in (-0.045, 0.08):
            cyl(0.025 * s, 0.05 * s, color, at(side * 0.055, dy, 0))


def herb(loc, rot=0.0, length=0.3):
    cos, sin = math.cos(rot), math.sin(rot)
    tube([(loc[0], loc[1], loc[2] + 0.012), (loc[0] + cos * length, loc[1] + sin * length, loc[2] + 0.022)],
         0.006, '#4d6b2a')
    for i in range(1, 10):
        t = i / 10
        x, y = loc[0] + cos * length * t, loc[1] + sin * length * t
        for side in (-1, 1):
            a = rot + side * 0.8
            tube([(x, y, loc[2] + 0.018), (x + math.cos(a) * 0.055, y + math.sin(a) * 0.055, loc[2] + 0.034)],
                 0.007, '#4f8a30', segments=5, taper=lambda u: 1 - 0.7 * u)


def black_pork():  # 흑돼지 돈가스
    z = slate(1.0, 0.76, '#53555c')
    fan(5, (-0.08, -0.13, z), 0.115, 0.36, 0.15, spread=0.6, lean=0.28, meat='#f2d0bd', core='#df8f84')
    pig((0.27, 0.17, z), 0.35, '#38333c', 1.15)
    cabbage((-0.24, 0.2, z), 0.13, 50)
    flecks((0.35, -0.2), 0.06, 0.05, z + 0.008, 24, ['#ffffff', '#e8e4dc'], 0.012)
    sauce_cup((0.04, 0.24, z))


def iberico():  # 이베리코 카츠: 붉은 단면
    z = slate(1.0, 0.74, '#3a2f31')
    fan(5, (-0.05, -0.08, z), 0.12, 0.38, 0.16, spread=0.64, lean=0.26, meat='#e8848a', core='#b8323f')
    herb((-0.36, 0.2, z), 0.12, 0.36)
    herb((-0.3, 0.27, z), -0.06, 0.28)
    tomato((0.24, 0.23, z))
    tomato((0.35, 0.18, z), 0.043)
    lemon((0.38, -0.12, z), 1.35, 0.085)
    flecks((0.06, 0.25), 0.07, 0.05, z + 0.008, 20, ['#fff6e8', '#f1d9c4'], 0.012)


def truffle():  # 트러플 돈가스
    z = plate(0.52, color='#f6f1e4', rim='#b8912f')
    fan(5, (-0.04, -0.1, z), 0.12, 0.37, 0.15, spread=0.64, lean=0.28)
    for i in range(9):
        x, y = -0.31 + i * 0.07, -0.1 + (rng.random() - 0.5) * 0.18
        a = rng.random() * 3
        tilt = (rng.random() * 0.4 - 0.2, 0.28, a)
        cyl(0.05, 0.007, '#2e1e16', (x, y, z + 0.172 + rng.random() * 0.025), tilt, bevel=0, segments=14)
        torus(0.033, 0.004, '#9a7c5e', (x, y, z + 0.182 + rng.random() * 0.02), tilt, major=14, minor=4)
    for x, y, r in ((0.2, 0.22, 0.095), (0.33, 0.1, 0.062)):
        blob(r, '#241712', (x, y, z + r * 0.8), sub=3, rough=0.12, freq=4.5, smooth=False)
    herb((-0.34, 0.2, z), 0.15, 0.3)
    drizzle((-0.04, 0.24), 0.07, 0.045, z + 0.012, '#d9a521', dome=0.012, drip=0.02)


def gold():  # 금가루 돈가스
    z = plate(0.52, color='#1b1b22', rim='#e8b923')
    torus(0.33, 0.007, '#e8b923', (0, 0, z + 0.004), surface='metal', major=48, minor=6)
    golden = crust_color(srgb('#c67c10'), srgb('#f0ab25'), srgb('#ffdb66'))
    fan(5, (0.0, -0.03, z), 0.125, 0.4, 0.17, spread=0.66, lean=0.26, crust=golden)
    flecks((0, -0.03), 0.34, 0.17, z + 0.19, 90, ['#ffd84a', '#ffe98a', '#f2b90f'], 0.017, 'metal', 0.22)
    flecks((0, 0), 0.42, 0.34, z + 0.012, 40, ['#ffd84a', '#f2b90f'], 0.012, 'metal', 0.2)
    for x, y, s in ((-0.33, 0.21, 0.07), (0.32, 0.23, 0.05), (0.37, -0.2, 0.038)):
        star(s, 0.016, '#ffd23f', (x, y, z + s + 0.03), (math.pi / 2, 0, 0))


def crown(loc, radius):
    cyl(radius, radius * 0.45, '#f6bd16', loc, surface='metal', top=radius * 1.06, segments=32)
    for i in range(6):
        a = 2 * math.pi * i / 6
        x, y = loc[0] + radius * 0.97 * math.cos(a), loc[1] + radius * 0.97 * math.sin(a)
        cyl(radius * 0.27, radius * 0.62, '#f6bd16', (x, y, loc[2] + radius * 0.42), surface='metal', top=0.002,
            segments=10)
        ball(radius * 0.11, '#ffe58a', (x, y, loc[2] + radius * 1.05), surface='metal', sub=2)
        ball(radius * 0.13, ['#e03150', '#2680d9', '#2fae62'][i % 3],
             (loc[0] + radius * 1.04 * math.cos(a), loc[1] + radius * 1.04 * math.sin(a), loc[2] + radius * 0.23),
             surface='gloss', sub=2)


def legend():  # 전설의 돈가스: 단상 위에 3단, 왕관
    lathe([(0, 0), (0.48, 0), (0.49, 0.05), (0.43, 0.075), (0.41, 0.13), (0.44, 0.15), (0, 0.15)], '#eab11a',
          surface='metal')
    torus(0.42, 0.016, '#a81f3d', (0, 0, 0.104), surface='gloss', major=48)
    golden = crust_color(srgb('#bd7010'), srgb('#eea526'), srgb('#ffd861'))
    z = 0.15
    for rx, a in ((0.38, 0.2), (0.31, -0.5), (0.24, 0.7)):
        cutlet((0, 0, z), rx, rx * 0.78, 0.058, rot=a, color=golden, scatter=30, irregular=0.05)
        z += 0.102
        drizzle((0, 0), rx * 0.62, rx * 0.48, z + 0.012, '#6e2007', dome=0.012, drip=0.16)
        z += 0.012
    crown((0, 0, z + 0.025), 0.145)
    for i in range(5):
        a = math.pi * (0.1 + 0.2 * i)
        star(0.05, 0.014, '#ffd84a', (0.5 * math.cos(a), 0.26 * math.sin(a) + 0.12, 0.36 + 0.22 * math.sin(a)),
             (math.pi / 2, 0, 0))


FOODS = {
    1: classic, 3: king, 4: loin, 6: cheese, 8: sweet_potato, 9: waterfall,
    11: fillet, 13: rosu, 14: katsu_sando, 16: katsudon, 18: curry, 19: nabe,
    21: chicken, 23: fish, 24: hamburg_katsu, 26: burger, 27: gimbap, 29: sandwich,
    31: black_pork, 32: iberico, 34: truffle, 37: gold, 39: legend,
}
