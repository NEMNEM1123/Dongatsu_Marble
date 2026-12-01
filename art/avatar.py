# 갈아입히는 말(아바타)의 부품. 부품마다 모델 하나이고 게임과 옷장에서 겹쳐 조립한다.
# 색을 고르는 부분은 재질로 나눈다: skin(피부) hair(머리색) cloth(옷 색) tint(플레이어 색)
# 좌표: 발판 윗면 0.075, 머리 중심 (0, 0, 0.49) 반지름 0.15, 정면은 -y
import math

import bmesh
from mathutils import Vector

from kit import add, ball, bezier, blob, box, cyl, lathe, prism, rng, srgb, star, torus, tube
from food import crumbs, crust_color, crown

WHITE = '#ffffff'
HEAD = Vector((0, 0, 0.49))


def base():
    """발판. 플레이어 색이라 누구의 말인지 알 수 있다"""
    lathe([(0, 0), (0.24, 0), (0.255, 0.03), (0.24, 0.075), (0, 0.075)], WHITE, surface='tint', segments=32)
    torus(0.235, 0.012, '#f6bd16', (0, 0, 0.077), surface='metal', major=32, minor=6)


def head():
    ball(0.15, WHITE, HEAD, surface='skin')
    for side in (-1, 1):
        ball(0.036, WHITE, (side * 0.146, 0.005, 0.478), scale=(0.6, 0.85, 1), surface='skin')
        ball(0.023, '#2b1b14', (side * 0.052, -0.14, 0.502), scale=(1, 0.7, 1.25), surface='gloss')
        ball(0.008, WHITE, (side * 0.052 + 0.008, -0.158, 0.512), surface='gloss', sub=2)
        ball(0.025, '#ff9c8a', (side * 0.095, -0.115, 0.455), scale=(1, 0.5, 0.62))
    tube(bezier((-0.032, -0.147, 0.447), (0, -0.162, 0.42), (0.032, -0.147, 0.447), 8), 0.008, '#8a3d2c')


# ───────── 옷 ─────────

TORSO = [(0, 0.07), (0.17, 0.07), (0.185, 0.15), (0.145, 0.3), (0.095, 0.37), (0, 0.38)]


def torso(color=WHITE, surface='cloth', profile=TORSO):
    lathe(profile, color, surface=surface, segments=32)


def hands(sleeve='cloth', color=WHITE):
    for side in (-1, 1):
        tube(bezier((side * 0.115, -0.01, 0.325), (side * 0.19, -0.015, 0.31), (side * 0.19, -0.02, 0.25), 8),
             0.045, color, sleeve, segments=12)
        ball(0.045, WHITE, (side * 0.19, -0.022, 0.222), surface='skin')


def collar(color=WHITE, surface='tint'):
    torus(0.1, 0.015, color, (0, 0, 0.368), surface=surface, major=24, minor=6)


def buttons(color, zs, surface='gloss'):
    for z in zs:
        radius = 0.185 - (z - 0.15) * 0.27 if z > 0.15 else 0.183
        ball(0.014, color, (0, -radius - 0.002, z), surface=surface, sub=2)


def outfit_chef():
    torso()
    hands()
    collar()
    box((0.14, 0.03, 0.15), '#f1e7d4', (0, -0.168, 0.185), (-0.16, 0, 0), bevel=0.012)
    box((0.07, 0.034, 0.04), '#e3d5ba', (0, -0.182, 0.17), (-0.16, 0, 0), bevel=0.008)
    buttons('#c8862e', (0.285, 0.32))


def outfit_tshirt():
    torso()
    lathe([(0, 0.07), (0.174, 0.07), (0.187, 0.13), (0.184, 0.145), (0, 0.145)], '#3b4a68', surface='matte')
    hands()
    collar('#ffffff', 'matte')
    star(0.052, 0.016, '#ffd43b', (0, -0.168, 0.235), (math.radians(74), 0, 0), surface='gloss')


def outfit_hoodie():
    torso()
    hands()
    torus(0.098, 0.042, WHITE, (0, 0.03, 0.37), (-0.25, 0, 0), surface='cloth', major=28, minor=10)
    blob(0.085, WHITE, (0, 0.135, 0.33), scale=(1.15, 0.7, 0.95), surface='cloth', rough=0.02)
    # 앞주머니
    tube([(-0.095, -0.166, 0.12), (-0.06, -0.176, 0.19), (0, -0.179, 0.196), (0.06, -0.176, 0.19),
          (0.095, -0.166, 0.12)], 0.009, '#f4ede0', segments=6)
    for side in (-1, 1):
        tube([(side * 0.038, -0.13, 0.35), (side * 0.045, -0.172, 0.27)], 0.008, '#f4ede0', segments=6)
        ball(0.015, '#f4ede0', (side * 0.045, -0.173, 0.262), sub=2)


def outfit_suit():
    torso()
    hands()
    prism([(-0.062, 0.09), (0.062, 0.09), (0, -0.07)], 0.024, '#fdfbf4', (0, -0.136, 0.275),
          (math.radians(74), 0, 0), bevel=0.004)
    prism([(-0.016, 0.075), (0.016, 0.075), (0.03, -0.035), (0, -0.07), (-0.03, -0.035)], 0.016, '#d62f3a',
          (0, -0.162, 0.268), (math.radians(74), 0, 0), 'gloss', bevel=0.004)
    for side in (-1, 1):
        tube([(side * 0.072, -0.117, 0.352), (side * 0.045, -0.17, 0.25), (side * 0.004, -0.184, 0.19)], 0.011,
             '#1d2029')
    buttons('#f6bd16', (0.155, 0.12), 'metal')
    collar('#fdfbf4', 'matte')


def outfit_dress():
    lathe([(0, 0.07), (0.232, 0.07), (0.225, 0.105), (0.165, 0.19), (0.118, 0.265), (0.13, 0.31),
           (0.095, 0.37), (0, 0.38)], WHITE, surface='cloth', segments=32)
    torus(0.228, 0.014, '#fff8ee', (0, 0, 0.083), major=40, minor=6)
    torus(0.121, 0.016, '#fff8ee', (0, 0, 0.262), major=32, minor=6)
    for side in (-1, 1):
        ball(0.032, '#fff8ee', (side * 0.032, -0.128, 0.262), (0, side * 0.35, 0), (1.25, 0.55, 0.8))
        ball(0.052, WHITE, (side * 0.13, -0.005, 0.322), surface='cloth')
        ball(0.04, WHITE, (side * 0.18, -0.025, 0.235), surface='skin')
        tube([(side * 0.14, -0.01, 0.31), (side * 0.18, -0.025, 0.245)], 0.024, WHITE, 'skin', segments=10)
    ball(0.016, '#fff8ee', (0, -0.138, 0.262), sub=2)
    collar('#fff8ee', 'matte')


def outfit_overall():
    torso('#f6efe0', 'matte')
    hands('matte', '#f6efe0')
    lathe([(0, 0.07), (0.177, 0.07), (0.192, 0.15), (0.172, 0.225), (0, 0.225)], WHITE, surface='cloth',
          segments=32)
    box((0.15, 0.04, 0.105), WHITE, (0, -0.16, 0.25), (-0.24, 0, 0), 'cloth', bevel=0.016)
    for side in (-1, 1):
        tube(bezier((side * 0.062, -0.17, 0.29), (side * 0.085, -0.12, 0.385), (side * 0.07, 0.06, 0.355), 12),
             0.016, WHITE, 'cloth')
        ball(0.018, '#f6bd16', (side * 0.058, -0.181, 0.285), surface='metal', sub=2)
    box((0.07, 0.03, 0.045), '#f6bd16', (0, -0.186, 0.235), (-0.2, 0, 0), 'metal', bevel=0.01)


def outfit_hanbok():
    # 치마는 고른 색, 저고리는 미색
    lathe([(0, 0.07), (0.245, 0.07), (0.232, 0.12), (0.175, 0.22), (0.135, 0.278), (0, 0.285)], WHITE,
          surface='cloth', segments=32)
    torus(0.238, 0.011, '#f6bd16', (0, 0, 0.09), surface='metal', major=40, minor=5)
    lathe([(0, 0.262), (0.152, 0.262), (0.138, 0.31), (0.095, 0.372), (0, 0.38)], '#fff1d6', surface='matte',
          segments=32)
    hands('matte', '#fff1d6')
    for side in (-1, 1):
        tube([(side * 0.075, -0.1, 0.36), (-side * 0.012, -0.158, 0.285)], 0.014, '#c92a3f')
    ball(0.027, '#c92a3f', (-0.025, -0.162, 0.285), scale=(1.3, 0.6, 0.9), surface='gloss')
    for x, end in ((-0.045, -0.075), (-0.01, -0.005)):
        tube(bezier((-0.025, -0.164, 0.28), (x, -0.205, 0.23), (end, -0.212, 0.16), 10), 0.015, '#c92a3f', 'gloss')


def outfit_cutlet():
    """돈가스 인형옷"""
    golden = crust_color(srgb('#a8540f'), srgb('#dc8f26'), srgb('#f8c257'))
    blob(0.19, golden, (0, 0.005, 0.228), scale=(1.16, 0.92, 0.9), sub=4, rough=0.045, freq=4, smooth=False)
    crumbs((0, 0.005, 0.232), 0.215, 0.17, 0.165, 70, size=0.016)
    # 지그재그로 뿌린 소스
    tube([(-0.14, -0.155, 0.25), (-0.09, -0.19, 0.29), (-0.045, -0.208, 0.235), (0, -0.214, 0.29),
          (0.045, -0.208, 0.235), (0.09, -0.19, 0.29), (0.14, -0.155, 0.25)], 0.015, '#6e2409', 'gloss')
    ball(0.03, '#4f9a32', (0.075, -0.192, 0.16), scale=(1.1, 0.6, 0.8))
    for side in (-1, 1):
        ball(0.05, WHITE, (side * 0.228, -0.025, 0.22), surface='skin')
    torus(0.096, 0.02, '#fff3d6', (0, 0, 0.372), major=24, minor=8)


# ───────── 머리카락 ─────────

def scalp(radius=0.162, low=0.40, front=0.572, center=(0, 0.008, 0.495), squash=1.0):
    """머리를 덮는 껍질. 얼굴 쪽은 front 높이까지만, 옆과 뒤는 low까지 내려온다"""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=radius)
    cx, cy, cz = center

    def hidden(co):
        x, y, z = co.x + cx, co.y + cy, co.z * squash + cz
        face = y < -0.045
        limit = front - 0.03 * min(1, abs(x) / 0.13) ** 2 if face else low
        # 얼굴과 옆머리 사이를 부드럽게 잇는다
        if -0.095 < y - 0.02 < -0.0 and not face:
            limit = max(limit, low + (front - low) * (-(y - 0.02)) / 0.095 * 0.6)
        return z < limit

    bmesh.ops.delete(bm, geom=[f for f in bm.faces if hidden(f.calc_center_median())], context='FACES')
    add(bm, WHITE, 'hair', center, scale=(1, 1, squash))


def bangs(count=5, z=0.592, droop=0.028):
    for i in range(count):
        t = i / (count - 1) - 0.5
        x = t * 0.19
        ball(0.04, WHITE, (x, -0.118 + t * t * 0.07, z - droop * (1 - abs(t) * 1.4) * 0.4), (0.5, t * 0.9, t * -0.5),
             (1.05, 0.62, 0.78), 'hair', sub=2)


def hair_short():
    scalp(low=0.47)
    bangs()


def hair_bob():
    scalp(radius=0.17, low=0.405)
    bangs(6)
    for angle in range(-20, 201, 22):
        a = math.radians(angle)
        ball(0.048, WHITE, (0.14 * math.cos(a), 0.005 + 0.132 * math.sin(a), 0.42), scale=(1, 1, 0.85),
             surface='hair', sub=2)


def hair_long():
    scalp(radius=0.17, low=0.42)
    bangs(6)
    blob(0.145, WHITE, (0, 0.095, 0.37), scale=(1.18, 0.62, 1.3), surface='hair', rough=0.025)
    for side in (-1, 1):
        tube(bezier((side * 0.15, -0.012, 0.53), (side * 0.19, -0.02, 0.4), (side * 0.152, -0.055, 0.29), 14),
             0.04, WHITE, 'hair', segments=10, taper=lambda t: 1 - 0.6 * t * t)


def hair_ponytail():
    scalp(low=0.465)
    bangs()
    path = bezier((0, 0.15, 0.57), (0, 0.33, 0.56), (0.015, 0.23, 0.31), 18)
    tube(path, 0.062, WHITE, 'hair', segments=12, taper=lambda t: 0.55 + 0.75 * math.sin(math.pi * min(1, t * 0.9)) - 0.35 * t)
    torus(0.043, 0.019, WHITE, (0, 0.166, 0.57), (math.radians(80), 0, 0), surface='tint', major=18, minor=6)


def hair_twin():
    scalp(low=0.465)
    bangs()
    for side in (-1, 1):
        path = bezier((side * 0.15, 0.03, 0.55), (side * 0.31, 0.045, 0.52), (side * 0.255, 0.03, 0.3), 16)
        tube(path, 0.056, WHITE, 'hair', segments=12, taper=lambda t: 0.55 + 0.7 * math.sin(math.pi * min(1, t * 0.85)) - 0.3 * t)
        ball(0.03, WHITE, (side * 0.172, 0.032, 0.552), surface='tint', sub=2)


def hair_curly():
    scalp(low=0.455)
    golden = 150
    for i in range(130):
        z = 1 - (i + 0.5) / 130 * 2
        r = math.sqrt(1 - z * z)
        a = i * math.radians(golden * 0.917)
        p = Vector((r * math.cos(a), r * math.sin(a), z)) * 0.17 + Vector((0, 0.012, 0.5))
        if (p.y < -0.05 and p.z < 0.59) or p.z < 0.43:
            continue
        ball(0.042 + rng.random() * 0.012, WHITE, p, surface='hair', sub=2)


def hair_spiky():
    scalp(low=0.475)
    bangs(5, 0.595)
    for x, y, tx, ty in ((0, -0.04, -0.45, 0), (0.085, 0.0, -0.1, 0.72), (-0.085, 0.0, -0.1, -0.72),
                         (0, 0.075, -0.75, 0), (0.07, 0.09, -0.6, 0.5), (-0.07, 0.09, -0.6, -0.5),
                         (0.13, 0.04, -0.2, 1.15), (-0.13, 0.04, -0.2, -1.15), (0, 0.02, -0.1, 0.1)):
        z = 0.495 + math.sqrt(max(0.004, 0.152 ** 2 - x * x - y * y * 0.8)) - 0.025
        cyl(0.052, 0.115, WHITE, (x, y, z), (tx, ty, 0), 'hair', top=0.003, segments=12, bevel=0)


# ───────── 모자 ─────────

def hat_chef():
    cyl(0.122, 0.095, '#fffdf8', (0, 0.008, 0.6), segments=28)
    for x, y, z, r in ((0, 0, 0.755, 0.12), (-0.09, 0, 0.722, 0.088), (0.09, 0, 0.722, 0.088),
                       (0, -0.072, 0.715, 0.08), (0, 0.08, 0.722, 0.084)):
        ball(r, '#fffdf8', (x, y + 0.008, z))
    torus(0.124, 0.014, WHITE, (0, 0.008, 0.612), surface='tint', major=28, minor=6)


def dome(radius, z, surface, color=WHITE, squash=0.72):
    lathe([(radius, 0), (radius * 0.97, radius * 0.34), (radius * 0.78, radius * 0.7), (radius * 0.45, radius * 0.94),
           (0, radius)], color, (0, 0.008, z), scale=(1, 1, squash), surface=surface, segments=32)
    torus(radius, 0.012, color, (0, 0.008, z), surface=surface, major=32, minor=6)


def hat_cap():
    dome(0.175, 0.575, 'tint', squash=0.74)
    brim = [(0.14 * math.cos(a), 0.16 * math.sin(a)) for a in (math.pi + math.pi * i / 16 for i in range(17))]
    prism(brim, 0.022, WHITE, (0, -0.12, 0.578), (-0.12, 0, 0), 'tint', bevel=0.007)
    ball(0.024, '#fffdf8', (0, 0.008, 0.705), sub=2)
    ball(0.038, '#fffdf8', (0, -0.158, 0.633), scale=(1, 0.35, 0.85))


def hat_beanie():
    dome(0.176, 0.568, 'cloth', squash=0.9)
    torus(0.171, 0.028, '#f4ede0', (0, 0.008, 0.58), major=36, minor=8)
    blob(0.055, '#f4ede0', (0, 0.01, 0.76), sub=3, rough=0.09, freq=6)


def hat_crown():
    crown((0, 0.012, 0.628), 0.105)


def hat_ribbon():
    for side in (-1, 1):
        blob(0.082, WHITE, (0.055 + side * 0.082, -0.015, 0.665 + side * 0.012), (0, side * 0.38, 0),
             (1.15, 0.5, 0.82), 'tint', rough=0.02)
        tube(bezier((0.055, -0.03, 0.655), (0.055 + side * 0.03, -0.075, 0.625),
                    (0.055 + side * 0.075, -0.1, 0.595), 8), 0.02, WHITE, 'tint')
    ball(0.042, WHITE, (0.055, -0.025, 0.668), surface='tint')


def hat_headphones():
    band = [(0.188 * math.cos(a), 0.008, 0.495 + 0.188 * math.sin(a))
            for a in (math.pi * i / 24 for i in range(25))]
    tube(band, 0.022, '#2b2f38', 'gloss')
    for side in (-1, 1):
        cyl(0.068, 0.058, WHITE, (side * 0.15, 0.008, 0.488),
            (0, side * math.pi / 2, 0), 'tint', segments=24, bevel=0.018)
        torus(0.05, 0.014, '#2b2f38', (side * 0.152, 0.008, 0.488), (0, math.pi / 2, 0), major=24, minor=6)


def hat_straw():
    straw = '#e9c46a'
    lathe([(0, 0), (0.27, 0), (0.275, 0.012), (0.17, 0.026), (0, 0.03)], straw, (0, 0.015, 0.592),
          surface='matte', segments=40)
    dome(0.145, 0.605, 'matte', straw, 0.82)
    torus(0.147, 0.021, '#c0392b', (0, 0.008, 0.632), major=36, minor=8)
    for radius in (0.2, 0.235):
        torus(radius, 0.005, '#cfa447', (0, 0.015, 0.616), major=40, minor=4)


# ───────── 얼굴 장식 ─────────

def face_glasses():
    for side in (-1, 1):
        torus(0.043, 0.0085, '#5a3320', (side * 0.056, -0.164, 0.503), (math.pi / 2, 0, 0), 'gloss', major=24, minor=6)
        tube(bezier((side * 0.098, -0.158, 0.51), (side * 0.15, -0.1, 0.515), (side * 0.154, 0.0, 0.49), 10), 0.007,
             '#5a3320', 'gloss', segments=6)
    tube([(-0.014, -0.17, 0.512), (0.014, -0.17, 0.512)], 0.007, '#5a3320', 'gloss', segments=6)


def face_sunglasses():
    for side in (-1, 1):
        ball(0.048, '#14161d', (side * 0.058, -0.158, 0.504), (0, 0, side * 0.28), (1.15, 0.34, 0.82), 'gloss')
        tube([(side * 0.045, -0.176, 0.52), (side * 0.072, -0.174, 0.51)], 0.005, '#cfe8ff', 'gloss', segments=6)
        tube(bezier((side * 0.1, -0.152, 0.512), (side * 0.152, -0.095, 0.515), (side * 0.155, 0.0, 0.49), 10), 0.008,
             '#14161d', 'gloss', segments=6)
    tube([(-0.016, -0.172, 0.516), (0.016, -0.172, 0.516)], 0.008, '#14161d', 'gloss', segments=6)


def face_mustache():
    for side in (-1, 1):
        tube(bezier((side * 0.004, -0.156, 0.462), (side * 0.05, -0.17, 0.43), (side * 0.092, -0.132, 0.47), 12),
             0.017, '#3d2314', 'matte', segments=8, taper=lambda t: 1 - 0.78 * t)


PARTS = {
    'base': base, 'head': head,
    'outfit_chef': outfit_chef, 'outfit_tshirt': outfit_tshirt, 'outfit_hoodie': outfit_hoodie,
    'outfit_suit': outfit_suit, 'outfit_dress': outfit_dress, 'outfit_overall': outfit_overall,
    'outfit_hanbok': outfit_hanbok, 'outfit_cutlet': outfit_cutlet,
    'hair_short': hair_short, 'hair_bob': hair_bob, 'hair_long': hair_long, 'hair_ponytail': hair_ponytail,
    'hair_twin': hair_twin, 'hair_curly': hair_curly, 'hair_spiky': hair_spiky,
    'hat_chef': hat_chef, 'hat_cap': hat_cap, 'hat_beanie': hat_beanie, 'hat_crown': hat_crown,
    'hat_ribbon': hat_ribbon, 'hat_headphones': hat_headphones, 'hat_straw': hat_straw,
    'face_glasses': face_glasses, 'face_sunglasses': face_sunglasses, 'face_mustache': face_mustache,
}
