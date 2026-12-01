# 공장·설비·모서리·카드 칸과 가게, 말, 중앙 장식
import math

from mathutils import Vector, noise

from kit import (ball, bezier, blob, box, cyl, lathe, mix, prism, rng, srgb, star, torus, tube)
from food import cabbage, crown, crumbs, crust_color, cutlet, drizzle, flecks, pig, tomato


def ground(color='#cdb892', radius=0.5):
    pts = [(radius * math.cos(a), radius * 0.86 * math.sin(a)) for a in (2 * math.pi * i / 36 for i in range(36))]
    prism(pts, 0.035, color, bevel=0.012)
    return 0.035


def window(x, y, z, w=0.09, h=0.09, color='#9fd8ff', rot=0.0):
    """정면(-y)을 보는 창"""
    box((w + 0.022, 0.016, h + 0.022), '#fff8ea', (x, y, z), (0, 0, rot), bevel=0.004)
    box((w, 0.022, h), color, (x, y, z), (0, 0, rot), surface='gloss', bevel=0.003)
    box((0.008, 0.028, h), '#fff8ea', (x, y, z), (0, 0, rot), bevel=0)


def gable(w, d, h, color, loc, surface='matte', overhang=0.04):
    """x축 방향 용마루 지붕"""
    half = d / 2 + overhang
    prism([(-half, 0), (half, 0), (0, h)], w + overhang * 2, color,
          (loc[0] - w / 2 - overhang, loc[1], loc[2]), (math.pi / 2, 0, math.pi / 2), surface, bevel=0.012)


def chimney(x, y, z, height=0.22, color='#b5523b', puffs=3):
    cyl(0.055, height, color, (x, y, z), top=0.045, segments=16)
    torus(0.047, 0.012, '#7d3524', (x, y, z + height), major=16)
    for i in range(puffs):
        blob(0.048 + i * 0.018, '#f5f2ec', (x + i * 0.045, y, z + height + 0.075 + i * 0.1), sub=2, rough=0.1)


def sawtooth(x0, width, depth, z, count, color):
    step = width / count
    for i in range(count):
        prism([(0, 0), (step, 0), (0, 0.12)], depth, color, (x0 + i * step, depth / 2, z),
              (math.pi / 2, 0, 0), bevel=0.008)
        box((0.012, depth * 0.82, 0.07), '#9fd8ff', (x0 + i * step + 0.004, 0, z + 0.05), surface='gloss',
            bevel=0.002)


def factory_body(wall, roof, z):
    box((0.62, 0.4, 0.26), wall, (-0.07, 0.03, z + 0.13))
    sawtooth(-0.38, 0.62, 0.4, z + 0.26, 3, roof)
    box((0.13, 0.024, 0.17), '#6b4226', (-0.07, -0.172, z + 0.085), bevel=0.006)
    for x in (-0.28, 0.14):
        window(x, -0.17, z + 0.14)


def breadcrumb_factory():  # 5 빵가루 공장
    z = ground('#d8c29a')
    factory_body('#f2d7a6', '#c8862e', z)
    chimney(0.14, 0.15, z + 0.26, 0.2)
    # 지붕 앞 대형 식빵
    for dx, c, s in ((0, '#b9732a', 1.0), (0, '#ffe9bd', 0.82)):
        w, h = 0.24 * s, 0.2 * s
        pts = [(-w / 2, 0), (w / 2, 0), (w / 2, h * 0.68)]
        pts += [(w / 2 * math.cos(a), h * 0.68 + h * 0.32 * math.sin(a)) for a in
                (math.pi * i / 12 for i in range(1, 12))]
        pts.append((-w / 2, h * 0.68))
        prism(pts, 0.07 if s == 1.0 else 0.082, c,
              (0.33, -0.08 + (0.035 if s == 1.0 else 0.041), z + (0.12 if s == 1.0 else 0.138)),
              (math.pi / 2, 0, 0), bevel=0.012)
    box((0.05, 0.05, 0.13), '#7a6a58', (0.33, -0.08, z + 0.06))
    blob(0.11, crust_color(), (0.31, -0.26, z + 0.02), scale=(1.1, 0.9, 0.62), sub=3, rough=0.1, smooth=False)
    crumbs((0.31, -0.26, z + 0.02), 0.14, 0.11, 0.07, 30)


def sauce_bottle(loc, s=1.0, body='#6b2408', cap='#d62f1f'):
    lathe([(0, 0), (0.1 * s, 0), (0.115 * s, 0.03 * s), (0.115 * s, 0.21 * s), (0.092 * s, 0.26 * s),
           (0.045 * s, 0.31 * s), (0.042 * s, 0.345 * s), (0, 0.345 * s)], body, loc)
    cyl(0.052 * s, 0.065 * s, cap, (loc[0], loc[1], loc[2] + 0.34 * s), surface='gloss')
    cyl(0.1175 * s, 0.1 * s, '#fff1d0', (loc[0], loc[1], loc[2] + 0.075 * s), bevel=0)
    ball(0.034 * s, '#e8851a', (loc[0], loc[1] - 0.115 * s, loc[2] + 0.125 * s), scale=(1.4, 0.3, 1))


def sauce_factory():  # 15 소스 공장
    z = ground('#cbb59a')
    factory_body('#c96f4a', '#7a3018', z)
    chimney(-0.28, 0.16, z + 0.26, 0.19, '#8a4a34')
    sauce_bottle((0.33, -0.06, z), 1.25)
    for x in (-0.3, -0.1):
        lathe([(0, 0), (0.06, 0), (0.075, 0.05), (0.06, 0.1), (0, 0.1)], '#8a5528', (x, -0.29, z), surface='matte')
        torus(0.073, 0.007, '#4a4038', (x, -0.29, z + 0.05), major=20, minor=5)


def cabbage_farm():  # 25 양배추 농장
    z = ground('#7a5130')
    for row in range(3):
        y = -0.25 + row * 0.155
        box((0.66, 0.09, 0.03), '#5f3d22', (-0.08, y, z + 0.012), bevel=0.014)
        for i in range(4):
            x = -0.33 + i * 0.165
            ball(0.052, '#a8d968', (x, y, z + 0.065), sub=3)
            for k in range(5):
                a = 2 * math.pi * k / 5 + i
                blob(0.044, '#69a83c', (x + 0.045 * math.cos(a), y + 0.045 * math.sin(a), z + 0.047),
                     (0, 0, a), (0.65, 1.1, 0.7), sub=2, rough=0.16)
    # 헛간과 사일로
    box((0.3, 0.2, 0.19), '#c0392b', (-0.14, 0.25, z + 0.095))
    gable(0.3, 0.2, 0.12, '#f4ead8', (-0.14, 0.25, z + 0.19))
    box((0.09, 0.02, 0.12), '#fff1d6', (-0.14, 0.145, z + 0.06), bevel=0.004)
    cyl(0.085, 0.34, '#d9dde3', (0.18, 0.24, z), surface='metal')
    ball(0.086, '#c0392b', (0.18, 0.24, z + 0.34), scale=(1, 1, 0.75))
    # 울타리
    for i in range(6):
        y = -0.3 + i * 0.1
        box((0.025, 0.025, 0.11), '#e8d3ad', (0.4, y, z + 0.055), bevel=0.006)
    box((0.016, 0.52, 0.022), '#e8d3ad', (0.4, -0.05, z + 0.075), bevel=0.004)


def franchise_hq():  # 35 프랜차이즈 본사
    z = ground('#b9bfc7')
    box((0.34, 0.3, 0.66), '#3d5a80', (0.02, 0.04, z + 0.33), bevel=0.02)
    for floor in range(5):
        for col in range(3):
            window(-0.08 + col * 0.1, -0.11, z + 0.17 + floor * 0.105, 0.062, 0.058,
                   '#ffe27a' if (floor + col) % 3 == 0 else '#a8dcff')
    box((0.37, 0.33, 0.04), '#f1e6cf', (0.02, 0.04, z + 0.68))
    for x in (-0.28, 0.32):
        box((0.22, 0.26, 0.3), '#98a8bd', (x, 0.05, z + 0.15), bevel=0.016)
        for floor in range(2):
            window(x, -0.08, z + 0.1 + floor * 0.12, 0.13, 0.065)
    box((0.14, 0.05, 0.1), '#2b2f38', (0.02, -0.13, z + 0.05), bevel=0.006)
    box((0.22, 0.09, 0.022), '#e8651a', (0.02, -0.15, z + 0.115), bevel=0.008)
    cutlet((0.02, 0.04, z + 0.7), 0.14, 0.105, 0.055, rot=0.2, scatter=20)
    crown((0.02, 0.04, z + 0.8), 0.065)


def oil_factory():  # 12 식용유 공장
    z = ground('#b7b2a4')
    for x, y, r, h in ((-0.22, 0.08, 0.17, 0.4), (0.13, 0.17, 0.13, 0.32)):
        cyl(r, h, '#e9edf2', (x, y, z), surface='metal', segments=32)
        ball(r, '#e9edf2', (x, y, z + h), scale=(1, 1, 0.42), surface='metal')
        for band in (0.3, 0.72):
            torus(r + 0.004, 0.012, '#f2b30f', (x, y, z + h * band), major=32, minor=6)
    tube([(-0.22, 0.08, z + 0.47), (-0.22, 0.08, z + 0.55), (0.13, 0.17, z + 0.55), (0.13, 0.17, z + 0.38)],
         0.024, '#8d949e', 'metal')
    # 기름통과 방울
    box((0.19, 0.14, 0.25), '#ffbf12', (0.24, -0.2, z + 0.125), bevel=0.035, surface='gloss')
    cyl(0.034, 0.05, '#d62f1f', (0.19, -0.2, z + 0.25), surface='gloss')
    torus(0.05, 0.016, '#ffbf12', (0.28, -0.2, z + 0.26), (math.pi / 2, 0, 0), surface='gloss', major=20)
    box((0.12, 0.012, 0.1), '#fff3cf', (0.24, -0.273, z + 0.115), bevel=0.004)
    lathe([(0, 0), (0.055, 0.018), (0.075, 0.065), (0.058, 0.115), (0.022, 0.175), (0, 0.215)], '#ffae0d',
          (-0.17, -0.23, z))


def kitchen_factory():  # 28 주방 설비 공장
    z = ground('#b2bac4')
    factory_body('#7f93a8', '#46586e', z)
    chimney(0.12, 0.15, z + 0.26, 0.2, '#5b6676')
    # 큰 냄비와 뒤집개
    lathe([(0, 0), (0.13, 0), (0.15, 0.02), (0.15, 0.17), (0.163, 0.18), (0, 0.18)], '#cfd5de', (0.31, -0.14, z),
          surface='metal')
    lathe([(0, 0.18), (0.155, 0.18), (0.11, 0.215), (0, 0.228)], '#e8ecf2', (0.31, -0.14, z), surface='metal')
    ball(0.028, '#c0392b', (0.31, -0.14, z + 0.245), surface='gloss')
    for side in (-1, 1):
        torus(0.035, 0.012, '#30343c', (0.31 + side * 0.165, -0.14, z + 0.13), major=16, minor=6)
    # 톱니바퀴
    center = Vector((-0.27, -0.25, z + 0.13))
    torus(0.075, 0.026, '#f2b30f', center, (math.pi / 2, 0, 0), surface='metal', major=32)
    for i in range(9):
        a = 2 * math.pi * i / 9
        box((0.04, 0.045, 0.045), '#f2b30f',
            (center.x + 0.108 * math.cos(a), center.y, center.z + 0.108 * math.sin(a)), (0, -a, 0),
            surface='metal', bevel=0.008)
    cyl(0.03, 0.06, '#5b6676', (center.x, center.y + 0.03, center.z), (math.pi / 2, 0, 0), surface='metal')


def start_gate():  # 0 출발
    z = ground('#9ad16b')
    box((0.84, 0.3, 0.012), '#d9c7a2', (0, -0.04, z + 0.004), bevel=0)
    for i in range(10):
        for j in range(2):
            box((0.052, 0.052, 0.01), '#1d1d22' if (i + j) % 2 else '#fdfdfd',
                (-0.234 + i * 0.052, -0.19 + j * 0.052, z + 0.014), bevel=0)
    for side in (-1, 1):
        cyl(0.045, 0.52, '#e8651a', (side * 0.37, 0.05, z), surface='gloss')
        ball(0.062, '#ffd23f', (side * 0.37, 0.05, z + 0.56), surface='metal')
    arch = bezier((-0.37, 0.05, z + 0.48), (0, 0.05, z + 0.86), (0.37, 0.05, z + 0.48), 24)
    tube(arch, 0.045, '#e8651a', 'gloss')
    for i in range(2, 23, 3):
        p = arch[i]
        prism([(-0.038, 0), (0.038, 0), (0, -0.085)], 0.008,
              ['#e03131', '#ffd23f', '#2f9e44', '#1c7ed6'][(i // 3) % 4], (p.x, p.y - 0.045, p.z - 0.025),
              (math.pi / 2, 0, 0), bevel=0)
    # 월급 동전
    for x, y, n in ((0.27, -0.26, 5), (0.38, -0.2, 3)):
        for k in range(n):
            cyl(0.062, 0.022, '#f6bd16', (x + (k % 2) * 0.007, y, z + k * 0.024), surface='metal')
    star(0.09, 0.03, '#ffd23f', (0, 0.02, z + 0.78), (math.pi / 2, 0, 0))


def fryer():  # 10 튀김기 수리중
    z = ground('#9aa0aa')
    box((0.5, 0.38, 0.32), '#c8ced8', (-0.1, 0.07, z + 0.16), surface='metal', bevel=0.03)
    box((0.42, 0.3, 0.03), '#d9951c', (-0.1, 0.07, z + 0.322), surface='gloss', bevel=0.008)
    for x in (-0.33, 0.13):
        box((0.04, 0.38, 0.07), '#c8ced8', (x, 0.07, z + 0.34), surface='metal')
    for y in (-0.1, 0.24):
        box((0.5, 0.04, 0.07), '#c8ced8', (-0.1, y, z + 0.34), surface='metal')
    for i, x in enumerate((-0.25, -0.1, 0.05)):
        cyl(0.03, 0.03, ['#e03131', '#2b2f38', '#2b2f38'][i], (x, -0.12, z + 0.18), (math.pi / 2, 0, 0),
            surface='gloss')
    for x, y in ((-0.2, 0.05), (-0.04, 0.13), (0.03, 0.0)):
        torus(0.025, 0.009, '#ffe08a', (x, y, z + 0.342), major=14, minor=5)
    for i in range(3):
        blob(0.07 + i * 0.025, '#7d818a', (-0.16 + i * 0.07, 0.12, z + 0.47 + i * 0.13), sub=2, rough=0.12)
    # 고장 표지판과 스패너
    prism([(-0.17, 0), (0.17, 0), (0, 0.29)], 0.035, '#ffcd1a', (0.29, -0.17, z + 0.005),
          (math.pi / 2, 0, -0.25), bevel=0.014)
    box((0.036, 0.014, 0.12), '#23232a', (0.279, -0.212, z + 0.15), (0, 0, -0.25), bevel=0.006)
    ball(0.023, '#23232a', (0.279, -0.214, z + 0.056))
    tube([(-0.38, -0.27, z + 0.02), (-0.1, -0.24, z + 0.02)], 0.022, '#aab2bd', 'metal')
    torus(0.048, 0.019, '#aab2bd', (-0.42, -0.274, z + 0.022), surface='metal', major=20)


def lantern(x, y, z, color='#e5392b'):
    ball(0.047, color, (x, y, z), scale=(1, 1, 1.12), surface='gloss')
    for dz in (-0.054, 0.054):
        cyl(0.021, 0.014, '#f6bd16', (x, y, z + dz - 0.007), surface='metal', segments=12)


def festival():  # 20 돈가스 축제
    z = ground('#e6c98f')
    cyl(0.26, 0.22, '#fff3dd', (-0.06, 0.1, z), segments=32)
    for i in range(12):
        a0, a1 = 2 * math.pi * i / 12, 2 * math.pi * (i + 1) / 12
        import bmesh
        from kit import add
        bm = bmesh.new()
        tip = bm.verts.new((0, 0, 0.27))
        arc = [bm.verts.new((0.34 * math.cos(a0 + (a1 - a0) * k / 4), 0.34 * math.sin(a0 + (a1 - a0) * k / 4), 0))
               for k in range(5)]
        for a, b in zip(arc, arc[1:]):
            bm.faces.new([a, b, tip])
        add(bm, '#e5392b' if i % 2 else '#fff8ea', 'matte', (-0.06, 0.1, z + 0.21), smooth=False)
        am = (a0 + a1) / 2
        ball(0.03, '#ffd23f', (-0.06 + 0.33 * math.cos(am), 0.1 + 0.33 * math.sin(am), z + 0.205))
    prism([(-0.085, -0.0), (0.085, 0.0), (0.085, 0.16), (-0.085, 0.16)], 0.02, '#7a3b18', (-0.06, -0.15, z),
          (math.pi / 2, 0, 0), bevel=0.006)
    tube([(-0.06, 0.1, z + 0.46), (-0.06, 0.1, z + 0.62)], 0.011, '#8a5a32')
    prism([(0, 0), (0.16, 0.045), (0, 0.095)], 0.01, '#ffd23f', (-0.055, 0.105, z + 0.52), (math.pi / 2, 0, 0),
          bevel=0)
    for side in (-1, 1):
        tube([(side * 0.44, -0.2, z), (side * 0.44, -0.2, z + 0.4)], 0.016, '#8a5a32')
    wire = bezier((-0.44, -0.2, z + 0.4), (0, -0.2, z + 0.22), (0.44, -0.2, z + 0.4), 20)
    tube(wire, 0.005, '#4a3524')
    for i in range(2, 19, 4):
        lantern(wire[i].x, wire[i].y, wire[i].z - 0.065, '#e5392b' if i % 8 == 2 else '#ff9f1a')
    for _ in range(46):
        box((0.022, 0.022, 0.006), rng.choice(['#e03131', '#1c7ed6', '#2f9e44', '#ffd23f', '#e64980']),
            (rng.random() * 0.76 - 0.38, rng.random() * 0.2 - 0.34, z + 0.006), (0, 0, rng.random() * 3), bevel=0)


def scooter():  # 30 배달 오토바이
    z = ground('#8f97a3')
    for x in (-0.38, 0.0, 0.38):
        box((0.17, 0.032, 0.006), '#f4f1e8', (x, -0.3, z + 0.003), bevel=0)
    r = 0.13
    for x in (-0.25, 0.27):
        torus(r - 0.04, 0.046, '#24242a', (x, 0, z + r), (math.pi / 2, 0, 0), major=28, minor=10)
        cyl(0.055, 0.075, '#d9dde3', (x, 0.0375, z + r), (math.pi / 2, 0, 0), surface='metal')
    red = '#e5392b'
    box((0.36, 0.15, 0.05), '#33343c', (0.0, 0, z + 0.14), bevel=0.02)
    box((0.27, 0.19, 0.16), red, (-0.19, 0, z + 0.25), bevel=0.065, segments=4, surface='gloss')
    box((0.23, 0.15, 0.055), '#2a2024', (-0.13, 0, z + 0.352), bevel=0.025)
    tube(bezier((0.1, 0, z + 0.15), (0.24, 0, z + 0.2), (0.23, 0, z + 0.45)), 0.058, red, 'gloss', segments=12)
    box((0.09, 0.2, 0.15), red, (0.225, 0, z + 0.38), (0, -0.22, 0), bevel=0.04, surface='gloss')
    tube([(0.27, 0, z + r), (0.22, 0, z + 0.46)], 0.022, '#cfd5de', 'metal')
    box((0.17, 0.12, 0.035), red, (0.28, 0, z + 0.278), (0, 0.2, 0), bevel=0.016, surface='gloss')
    tube([(0.2, -0.16, z + 0.5), (0.2, 0.16, z + 0.5)], 0.018, '#2b2f38')
    ball(0.045, '#fff2a8', (0.285, 0, z + 0.42), scale=(0.7, 1, 1), surface='gloss')
    # 배달통
    box((0.27, 0.27, 0.25), '#ffb01f', (-0.36, 0, z + 0.49), bevel=0.035, surface='gloss')
    box((0.285, 0.285, 0.035), '#fff3dd', (-0.36, 0, z + 0.59), bevel=0.012)
    cutlet((-0.36, -0.137, z + 0.455), 0.075, 0.012, 0.045, scatter=0, irregular=0.04)
    box((0.1, 0.03, 0.018), '#2b2f38', (-0.34, 0, z + 0.362), bevel=0.004)
    for i, zz in enumerate((0.22, 0.31, 0.4)):
        tube([(-0.62 - i * 0.025, 0.02, z + zz), (-0.52, 0.02, z + zz)], 0.012, '#f4f1e8',
             taper=lambda t: 0.25 + 0.75 * t)


def gold_jar():  # 황금 소스 카드
    z = 0.0
    cyl(0.4, 0.045, '#8a1f33', (0, 0, z), surface='gloss', segments=40)
    torus(0.39, 0.014, '#f6bd16', (0, 0, z + 0.045), surface='metal', major=48)
    lathe([(0, 0), (0.19, 0), (0.27, 0.07), (0.28, 0.2), (0.23, 0.3), (0.13, 0.36), (0.125, 0.41), (0.165, 0.43),
           (0.165, 0.455), (0, 0.455)], '#f5b50c', (0, 0, 0.045), surface='metal')
    lathe([(0, 0), (0.14, 0), (0.12, 0.035), (0.045, 0.065), (0, 0.07)], '#ffd84a', (0, 0, 0.5), surface='metal')
    ball(0.045, '#c9303f', (0, 0, 0.6), surface='gloss')
    drizzle((0.02, -0.02), 0.17, 0.17, 0.495, '#c9760a', dome=0.03, drip=0.5)
    star(0.1, 0.025, '#fff0a8', (0, -0.268, 0.22), (math.pi / 2, 0, 0))
    for x, y, h, s in ((-0.38, -0.05, 0.4, 0.075), (0.38, 0.02, 0.52, 0.058), (0.27, -0.14, 0.17, 0.045),
                       (-0.25, 0.1, 0.64, 0.042)):
        star(s, 0.014, '#ffd84a', (x, y, h), (math.pi / 2, 0, 0), spikes=4)


def inspection():  # 38 위생 점검 벌금
    z = ground('#c4cbd3')
    tilt = -0.2
    box((0.44, 0.05, 0.58), '#9a6232', (-0.08, 0.1, z + 0.29), (tilt, 0, 0), bevel=0.016)
    box((0.37, 0.016, 0.49), '#fffdf6', (-0.08, 0.063, z + 0.282), (tilt, 0, 0), bevel=0.004)
    box((0.16, 0.05, 0.07), '#9aa4b0', (-0.08, 0.155, z + 0.575), (tilt, 0, 0), surface='metal', bevel=0.015)
    for i in range(4):
        zz = z + 0.43 - i * 0.092
        yy = 0.052 + (zz - z - 0.282) * 0.2
        box((0.19, 0.008, 0.022), '#8b93a0', (-0.04, yy, zz), (tilt, 0, 0), bevel=0.002)
        if i < 3:
            tube([(-0.22, yy - 0.012, zz), (-0.195, yy - 0.012, zz - 0.025), (-0.145, yy - 0.012, zz + 0.035)],
                 0.012, '#2f9e44')
        else:
            for s in (-1, 1):
                tube([(-0.215, yy - 0.012, zz - 0.03 * s), (-0.15, yy - 0.012, zz + 0.03 * s)], 0.013, '#e03131')
    # 돋보기
    torus(0.125, 0.026, '#30343c', (0.21, -0.16, z + 0.25), (math.pi / 2, 0, 0), surface='metal', major=36)
    cyl(0.112, 0.012, '#bfe6ff', (0.21, -0.154, z + 0.25), (math.pi / 2, 0, 0), surface='gloss', bevel=0)
    tube([(0.298, -0.16, z + 0.162), (0.4, -0.16, z + 0.04)], 0.03, '#b5523b', 'gloss')
    cyl(0.07, 0.07, '#d62f1f', (-0.31, -0.2, z), surface='gloss')
    cyl(0.025, 0.09, '#6b4226', (-0.31, -0.2, z + 0.07))
    ball(0.045, '#6b4226', (-0.31, -0.2, z + 0.175))


# ───────── 가게 3단계 (tint = 주인 색) ─────────

def awning(w, y, z, depth=0.17, stripes=7, x=0.0):
    step = w / stripes
    for i in range(stripes):
        cx = x - w / 2 + step * (i + 0.5)
        color, surface = ('#ffffff', 'tint') if i % 2 == 0 else ('#fff8ea', 'matte')
        box((step * 1.02, depth, 0.028), color, (cx, y - depth / 2, z), (0.42, 0, 0), surface, bevel=0.006)
        cyl(step / 2, 0.022, color, (cx, y - depth * 0.93, z - depth * 0.205), (math.pi / 2, 0, 0), surface,
            segments=14, bevel=0)


def store1():  # 1호점: 포장마차
    box((0.62, 0.32, 0.25), '#c98d4f', (0, 0.03, 0.16), bevel=0.02)
    box((0.68, 0.37, 0.04), '#8a5528', (0, 0.02, 0.3))
    for side in (-1, 1):
        tube([(side * 0.29, 0.15, 0.29), (side * 0.29, 0.15, 0.72)], 0.018, '#7a4a22')
        tube([(side * 0.29, -0.13, 0.29), (side * 0.29, -0.13, 0.66)], 0.018, '#7a4a22')
        torus(0.07, 0.026, '#3a2c22', (side * 0.22, -0.16, 0.085), (math.pi / 2, 0, 0), major=24)
    gable(0.66, 0.34, 0.15, '#ffffff', (0, 0.03, 0.69), 'tint', 0.04)
    awning(0.74, -0.15, 0.695, 0.09)
    cutlet((-0.12, 0.0, 0.32), 0.1, 0.07, 0.03, scatter=10)
    cutlet((0.14, 0.03, 0.32), 0.09, 0.065, 0.03, rot=0.7, scatter=8)
    lantern(0.38, -0.16, 0.54)


def store2():  # 분점
    box((0.68, 0.46, 0.46), '#fff0d4', (0, 0.04, 0.23), bevel=0.022)
    box((0.72, 0.5, 0.055), '#8a5528', (0, 0.04, 0.03))
    gable(0.68, 0.46, 0.29, '#ffffff', (0, 0.04, 0.455), 'tint', 0.065)
    box((0.15, 0.03, 0.25), '#7a3b18', (0.16, -0.19, 0.125), bevel=0.008)
    ball(0.014, '#f6bd16', (0.205, -0.215, 0.13), surface='metal')
    window(-0.15, -0.19, 0.18, 0.2, 0.16, '#ffe9a0')
    awning(0.72, -0.19, 0.385, 0.17, 9)
    chimney(0.21, 0.12, 0.62, 0.16, puffs=2)


def store3():  # 본점
    box((0.74, 0.5, 0.42), '#f6e1b8', (0, 0.04, 0.21), bevel=0.022)
    box((0.8, 0.56, 0.05), '#6b3d1c', (0, 0.04, 0.027))
    box((0.8, 0.56, 0.045), '#f6bd16', (0, 0.04, 0.43), surface='metal')
    box((0.62, 0.42, 0.34), '#fff4dc', (0, 0.05, 0.62), bevel=0.02)
    gable(0.62, 0.42, 0.27, '#ffffff', (0, 0.05, 0.785), 'tint', 0.09)
    box((0.2, 0.03, 0.27), '#7a3b18', (0, -0.215, 0.135), bevel=0.008)
    for side in (-1, 1):
        window(side * 0.23, -0.21, 0.2, 0.17, 0.17, '#ffe9a0')
        window(side * 0.17, -0.165, 0.63, 0.12, 0.14, '#ffe9a0')
        lantern(side * 0.43, -0.23, 0.31)
    window(0, -0.165, 0.63, 0.12, 0.14, '#ffe9a0')
    awning(0.8, -0.21, 0.425, 0.17, 9)
    cutlet((0, -0.17, 0.82), 0.17, 0.05, 0.08, scatter=0)
    star(0.1, 0.03, '#ffd23f', (0, 0.05, 1.17), (math.pi / 2, 0, 0))
    tube([(0, 0.05, 1.03), (0, 0.05, 1.13)], 0.014, '#f6bd16', 'metal')


# ───────── 말과 장식 ─────────

def pawn():
    """플레이어 말: 주인 색 몸통의 꼬마 요리사"""
    lathe([(0, 0), (0.24, 0), (0.255, 0.03), (0.24, 0.075), (0, 0.075)], '#ffffff', surface='tint', segments=32)
    torus(0.235, 0.012, '#f6bd16', (0, 0, 0.077), surface='metal', major=32, minor=6)
    lathe([(0, 0.07), (0.17, 0.07), (0.185, 0.15), (0.145, 0.3), (0.095, 0.37), (0, 0.38)], '#ffffff',
          surface='tint', segments=32)
    ball(0.15, '#ffd9b3', (0, 0, 0.49))
    for side in (-1, 1):
        ball(0.023, '#2b1b14', (side * 0.052, -0.14, 0.505), scale=(1, 0.7, 1.25), surface='gloss')
        ball(0.025, '#ff9c8a', (side * 0.095, -0.115, 0.455), scale=(1, 0.5, 0.62))
        ball(0.048, '#ffd9b3', (side * 0.185, -0.02, 0.24))
    tube(bezier((-0.032, -0.147, 0.452), (0, -0.16, 0.425), (0.032, -0.147, 0.452), 8), 0.008, '#8a3d2c')
    # 앞치마와 모자
    box((0.14, 0.03, 0.15), '#fffaf0', (0, -0.163, 0.19), (-0.16, 0, 0), bevel=0.012)
    cyl(0.112, 0.095, '#fffdf8', (0, 0, 0.59), segments=28)
    for x, y, zz, r in ((0, 0, 0.74, 0.11), (-0.085, 0, 0.71, 0.082), (0.085, 0, 0.71, 0.082),
                        (0, -0.07, 0.705, 0.075), (0, 0.075, 0.71, 0.078)):
        ball(r, '#fffdf8', (x, y, zz))
    torus(0.1, 0.014, '#ffffff', (0, 0, 0.385), surface='tint', major=24, minor=6)


def mascot_face():
    for side in (-1, 1):
        ball(0.062, '#2b1b14', (side * 0.145, -0.2, 0.77), scale=(1, 0.55, 1.2), surface='gloss')
        ball(0.021, '#ffffff', (side * 0.145 + 0.018, -0.237, 0.8), surface='gloss')
    tube(bezier((-0.085, -0.212, 0.665), (0, -0.245, 0.55), (0.085, -0.212, 0.665), 14), 0.019, '#4a160c', 'gloss')


def mascot(face=mascot_face, plate=True):
    """보드 가운데에 서 있는 돈가스 캐릭터. 이모티콘은 표정만 바꿔 쓴다"""
    if plate:
        lathe([(0, 0), (0.62, 0), (0.64, 0.05), (0.55, 0.1), (0, 0.1)], '#fbf7ee')
        torus(0.58, 0.014, '#e8651a', (0, 0, 0.082), surface='gloss', major=48)
    for side in (-1, 1):
        tube([(side * 0.17, 0, 0.34), (side * 0.19, -0.01, 0.13)], 0.055, '#b8620f')
        ball(0.095, '#7a3b18', (side * 0.19, -0.05, 0.14), scale=(1, 1.3, 0.62), surface='gloss')
    from food import crust_color as cc
    import bmesh
    from kit import add
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=5, radius=1)
    for v in bm.verts:
        x, y, z = v.co
        y = math.copysign(abs(y) ** 0.7, y)
        bump = 1 + noise.noise(v.co * 5) * 0.055
        v.co = Vector((x * 0.47 * bump, y * 0.2 * bump, z * 0.42 * bump))
    add(bm, cc(), 'matte', (0, 0, 0.72), smooth=False)
    for _ in range(150):
        u, w = rng.random() * 2 * math.pi, rng.random() * 2 - 1
        r = math.sqrt(1 - w * w)
        x, z = 0.47 * r * math.cos(u), 0.42 * w
        y = 0.2 * abs(r * math.sin(u)) ** 0.7
        front = rng.random() < 0.5
        if front and (x / 0.31) ** 2 + ((z - 0.0) / 0.24) ** 2 < 1:
            continue  # 얼굴 자리는 비운다
        blob(0.022, rng.choice(['#f6c25a', '#e29a2c', '#c97516']), (x, -y if front else y, 0.72 + z),
             (rng.random(), rng.random(), rng.random()), sub=1, rough=0.25, smooth=False)
    for side in (-1, 1):
        ball(0.058, '#ff7f6b', (side * 0.26, -0.185, 0.665), scale=(1.2, 0.35, 0.7))
        arm = bezier((side * 0.42, 0, 0.66), (side * 0.62, -0.04, 0.62),
                     (side * 0.6, -0.08, 0.88 if side > 0 else 0.5))
        tube(arm, 0.042, '#b8620f')
        ball(0.072, '#fffaf0', tuple(arm[-1]))
    face()
    cyl(0.17, 0.13, '#fffdf8', (0, 0, 1.08), segments=32)
    for x, y, zz, r in ((0, 0, 1.31, 0.17), (-0.14, 0, 1.26, 0.12), (0.14, 0, 1.26, 0.12),
                        (0, -0.1, 1.25, 0.11), (0, 0.11, 1.26, 0.115)):
        ball(r, '#fffdf8', (x, y, zz))


def tree():
    cyl(0.07, 0.26, '#7a4a22', (0, 0, 0), top=0.055, segments=12)
    for x, y, z, r, c in ((0, 0, 0.5, 0.26, '#5aa83a'), (-0.16, 0.03, 0.38, 0.17, '#4c9632'),
                          (0.17, -0.02, 0.4, 0.18, '#6cba46'), (0.02, 0.02, 0.72, 0.17, '#6cba46')):
        blob(r, c, (x, y, z), sub=3, rough=0.09, freq=3, smooth=False)


def street_lamp():
    cyl(0.07, 0.05, '#3a3f4a', (0, 0, 0))
    tube([(0, 0, 0.04), (0, 0, 0.62)], 0.022, '#3a3f4a')
    ball(0.082, '#ffe27a', (0, 0, 0.69), surface='gloss')
    cyl(0.095, 0.06, '#3a3f4a', (0, 0, 0.745), top=0.015)


PLACES = {
    0: start_gate, 5: breadcrumb_factory, 10: fryer, 12: oil_factory, 15: sauce_factory, 20: festival,
    25: cabbage_farm, 28: kitchen_factory, 30: scooter, 35: franchise_hq, 38: inspection,
}

EXTRAS = {
    'card': gold_jar, 'store1': store1, 'store2': store2, 'store3': store3, 'pawn': pawn, 'mascot': mascot,
    'tree': tree, 'lamp': street_lamp,
}
