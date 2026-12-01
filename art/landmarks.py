# 특수 지역 4곳의 랜드마크. 지름 1 안팎, 높이 1.5 안팎. 지붕과 깃발은 주인 색(tint)
import math

from kit import ball, bezier, blob, box, cyl, lathe, prism, rng, srgb, star, torus, tube
from food import crown, crumbs, crust_color, cutlet, drizzle, flecks
from places import lantern, window

GOLD = '#f6bd16'


def flag(x, y, z, height=0.24, width=0.17):
    tube([(x, y, z), (x, y, z + height)], 0.012, GOLD, 'metal')
    ball(0.024, GOLD, (x, y, z + height + 0.012), surface='metal', sub=2)
    prism([(0, 0), (width, -width * 0.28), (0, -width * 0.56)], 0.014, '#ffffff',
          (x + 0.01, y + 0.007, z + height - 0.01), (math.pi / 2, 0, 0), 'tint', bevel=0.003)


def roof(z, radius, height, sides=4, x=0.0, y=0.0):
    """처마가 있는 뿔 지붕"""
    turn = math.pi / sides
    cyl(radius, 0.035, GOLD, (x, y, z), (0, 0, turn), surface='metal', segments=sides, bevel=0)
    cyl(radius * 0.94, height, '#ffffff', (x, y, z + 0.03), (0, 0, turn), surface='tint', top=radius * 0.2,
        segments=sides)
    for i in range(sides):
        a = turn + 2 * math.pi * i / sides
        ball(0.026, GOLD, (x + radius * 0.97 * math.cos(a), y + radius * 0.97 * math.sin(a), z + 0.035),
             surface='metal', sub=2)


def steps(radii, colors, height=0.06):
    z = 0.0
    for radius, color in zip(radii, colors):
        cyl(radius, height, color, (0, 0, z), segments=40, surface='gloss', bevel=0.014)
        torus(radius - 0.012, 0.009, GOLD, (0, 0, z + height), surface='metal', major=48, minor=5)
        z += height
    return z


def cheese_falls():  # 9 모짜렐라 폭포: 치즈가 흘러내리는 튀김 산과 정자
    z = steps([0.5], ['#7a4a2a'])
    golden = crust_color(srgb('#b4660f'), srgb('#e9a12a'), srgb('#ffd466'))
    for x, y, radius, lift, squash in ((0, 0.03, 0.34, 0.2, 0.75), (-0.2, -0.02, 0.22, 0.11, 0.7),
                                       (0.22, 0.05, 0.2, 0.1, 0.72), (0.02, 0.05, 0.24, 0.45, 0.8)):
        blob(radius, golden, (x, y, z + lift), scale=(1, 0.9, squash), sub=4, rough=0.07, freq=3.5, smooth=False)
    crumbs((0.02, 0.05, z + 0.5), 0.22, 0.2, 0.17, 30)
    top = z + 0.63
    cyl(0.17, 0.035, '#ffe27a', (0.02, 0.04, top - 0.02), surface='gloss', bevel=0.012)
    # 앞으로 쏟아지는 치즈 폭포
    for offset, thick in ((-0.075, 0.035), (-0.025, 0.05), (0.03, 0.045), (0.08, 0.03)):
        path = bezier((0.02 + offset, -0.08, top), (0.02 + offset * 1.2, -0.37, top - 0.02),
                      (0.02 + offset * 1.7, -0.33, z + 0.28), 12)
        path += bezier(path[-1], (0.02 + offset * 2.1, -0.4, z + 0.12), (0.02 + offset * 2.4, -0.37, z + 0.025), 8)[1:]
        tube(path, thick, '#ffe066', 'gloss', taper=lambda t: 0.85 + 0.45 * t + 0.14 * math.sin(t * 17))
    drizzle((0.03, -0.31), 0.25, 0.14, z + 0.012, '#ffd94a', dome=0.035, drip=0.02)
    for x, s in ((-0.36, 0.06), (0.4, 0.045)):
        blob(s, '#ffe066', (x, -0.17, z + s * 0.7), sub=2, rough=0.1)
    # 정자
    for sx in (-0.095, 0.095):
        for sy in (-0.075, 0.075):
            tube([(0.02 + sx, 0.05 + sy, top), (0.02 + sx, 0.05 + sy, top + 0.21)], 0.019, '#c0392b', 'gloss')
    box((0.26, 0.22, 0.03), '#fff3dd', (0.02, 0.05, top + 0.02))
    roof(top + 0.21, 0.23, 0.17, x=0.02, y=0.05)
    flag(0.02, 0.05, top + 0.39, 0.21)


def nabe_pavilion():  # 19 카츠나베: 거대한 뚝배기 위의 3층 누각
    z = steps([0.5], ['#8a5a32'])
    lathe([(0, 0), (0.3, 0), (0.43, 0.09), (0.455, 0.25), (0.47, 0.27), (0.44, 0.29), (0.395, 0.27), (0, 0.25)],
          '#2b2422', (0, 0, z))
    torus(0.46, 0.015, GOLD, (0, 0, z + 0.255), surface='metal', major=48)
    for side in (-1, 1):
        box((0.09, 0.2, 0.05), '#2b2422', (side * 0.48, 0, z + 0.22), bevel=0.022, surface='gloss')
    cyl(0.39, 0.03, '#e29a1e', (0, 0, z + 0.25), surface='gloss', bevel=0)
    for x, y in ((-0.25, -0.17), (0.26, -0.15), (-0.27, 0.15)):
        drizzle((x, y), 0.11, 0.1, z + 0.285, '#ffd95a', dome=0.025, drip=0.02)
    flecks((0, 0), 0.34, 0.34, z + 0.31, 24, ['#4f9a32', '#e2402c', '#8cc255'], 0.017)
    base = z + 0.28
    for width, radius in ((0.34, 0.33), (0.26, 0.26), (0.19, 0.2)):
        box((width, width * 0.86, 0.17), '#fff1d6', (0, 0, base + 0.085), bevel=0.012)
        for sx in (-1, 1):
            tube([(sx * width / 2, -width * 0.43, base), (sx * width / 2, -width * 0.43, base + 0.17)], 0.017,
                 '#b0302a', 'gloss')
        window(0, -width * 0.43 - 0.004, base + 0.085, width * 0.42, 0.085, '#ffe27a')
        roof(base + 0.17, radius, 0.095)
        base += 0.255
    flag(0, 0, base - 0.02, 0.19)
    for side in (-1, 1):
        lantern(side * 0.27, -0.24, z + 0.53)
    for x, y in ((-0.35, 0.06), (0.37, 0.02)):  # 김
        tube([(x + 0.035 * math.sin(i * 0.8), y, z + 0.34 + i * 0.05) for i in range(9)], 0.022, '#f4f1ea',
             taper=lambda t: math.sin(math.pi * (0.08 + 0.84 * t)))


def sandwich_tower():  # 29 돈가스 샌드위치: 층층이 쌓은 샌드위치 타워
    z = steps([0.5, 0.42], ['#3f9d6b', '#fbf7ee'], 0.055)
    golden = crust_color()
    width = 0.56
    for floor in range(3):
        depth = width * 0.76
        for color, thick, grow in (('#d99a4a', 0.018, 1.0), ('#fff3d9', 0.075, 0.99), ('#8fcb4e', 0.032, 1.08),
                                   (None, 0.085, 1.02), ('#e5392b', 0.028, 0.97), ('#ffd23f', 0.022, 1.04)):
            box((width * grow, depth * grow, thick), color or golden, (0, 0, z + thick / 2),
                (0, 0, (rng.random() - 0.5) * 0.05), bevel=min(0.016, thick * 0.4))
            if color == '#fff3d9':
                for x in (-width * 0.27, 0, width * 0.27):
                    window(x, -depth * 0.5 * grow - 0.002, z + thick / 2, width * 0.13, 0.05, '#9fd8ff')
            if color is None:
                crumbs((0, -depth * 0.47, z + thick * 0.35), width * 0.48, 0.035, thick * 0.6, 16)
            z += thick
        width -= 0.085
    box((width + 0.09, (width + 0.09) * 0.76, 0.06), '#e9a94f', (0, 0, z + 0.03), bevel=0.028, surface='gloss')
    z += 0.06
    roof(z, 0.24, 0.19)
    tube([(0, 0, z + 0.18), (0, 0, z + 0.42)], 0.016, '#d8b880')
    ball(0.062, '#4f7d2a', (0, 0, z + 0.32), surface='gloss')
    flag(0, 0, z + 0.41, 0.17)
    for side in (-1, 1):
        flag(side * 0.36, -0.1, 0.11, 0.35, 0.13)


def legend_palace():  # 39 전설의 돈가스: 황금 궁전
    z = steps([0.52, 0.45, 0.38], ['#8a1f3d', '#fff3dd', '#8a1f3d'], 0.06)
    box((0.48, 0.34, 0.28), '#fff0cd', (0, 0.02, z + 0.14), bevel=0.018)
    for i in range(5):
        x = -0.22 + i * 0.11
        cyl(0.026, 0.28, GOLD, (x, -0.175, z), surface='metal', segments=16)
        cyl(0.037, 0.025, '#fff6dd', (x, -0.175, z + 0.265), segments=16)
    box((0.1, 0.024, 0.16), '#7a1830', (0, -0.158, z + 0.08), bevel=0.008, surface='gloss')
    box((0.56, 0.44, 0.045), GOLD, (0, 0, z + 0.3), surface='metal')
    z += 0.32
    # 양옆 첨탑
    for side in (-1, 1):
        x = side * 0.34
        cyl(0.082, 0.52, '#fff0cd', (x, 0.06, 0.18), segments=24)
        for h in (0.4, 0.56):
            window(x, -0.025, h, 0.05, 0.062, '#ffe27a')
        torus(0.088, 0.015, GOLD, (x, 0.06, 0.7), surface='metal', major=24)
        cyl(0.125, 0.24, '#ffffff', (x, 0.06, 0.7), surface='tint', top=0.004, segments=24)
        ball(0.03, GOLD, (x, 0.06, 0.955), surface='metal', sub=2)
    # 가운데 2층과 거대한 황금 돈가스
    box((0.31, 0.25, 0.19), '#fff0cd', (0, 0.02, z + 0.095), bevel=0.016)
    for x in (-0.085, 0.085):
        window(x, -0.11, z + 0.1, 0.075, 0.095, '#ffe27a')
    roof(z + 0.19, 0.29, 0.13, y=0.02)
    golden = crust_color(srgb('#c67c10'), srgb('#f0ab25'), srgb('#ffdb66'))
    z += 0.34
    cutlet((0, 0.02, z), 0.23, 0.16, 0.09, rot=0.15, color=golden, scatter=36, irregular=0.05)
    drizzle((0, 0.02), 0.13, 0.09, z + 0.18, '#6e2007', dome=0.014, drip=0.3)
    crown((0, 0.02, z + 0.2), 0.13)
    flecks((0, 0.02), 0.2, 0.13, z + 0.15, 26, ['#ffd84a', '#ffe98a'], 0.014, 'metal', 0.25)
    for x, h, s in ((-0.46, 1.17, 0.062), (-0.25, 1.38, 0.045), (0.27, 1.42, 0.055), (0.47, 1.13, 0.048)):
        star(s, 0.016, '#ffd84a', (x, 0.02, h), (math.pi / 2, 0, 0))


LANDMARKS = {
    'landmark9': cheese_falls, 'landmark19': nabe_pavilion, 'landmark29': sandwich_tower,
    'landmark39': legend_palace,
}
