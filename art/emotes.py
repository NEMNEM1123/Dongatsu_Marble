# 이모티콘: 돈가스 마스코트의 표정 8가지. 게임에서는 이미지로만 쓴다(GLB에 넣지 않는다)
import math

from kit import ball, bezier, blob, prism, star, tube
from places import mascot

DARK = '#2b1b14'
MOUTH = '#4a160c'


def eyes_dot(scale=1.0, shine=True):
    for side in (-1, 1):
        ball(0.062 * scale, DARK, (side * 0.145, -0.205, 0.77), scale=(1, 0.55, 1.2), surface='gloss')
        if shine:
            ball(0.022 * scale, '#ffffff', (side * 0.145 + 0.018, -0.248, 0.8), surface='gloss')


def eyes_arc(happy=True):
    """웃는 눈(∩) 또는 감은 눈(∪)"""
    lift = 0.085 if happy else -0.075
    for side in (-1, 1):
        x = side * 0.15
        tube(bezier((x - 0.075, -0.235, 0.765), (x, -0.262, 0.765 + lift), (x + 0.075, -0.235, 0.765), 14),
             0.023, DARK, 'gloss')


def mouth_line(height, width=0.085, z=0.65, radius=0.021):
    """height가 음수면 웃는 입, 양수면 시무룩한 입"""
    tube(bezier((-width, -0.228, z), (0, -0.262, z + height), (width, -0.228, z), 14), radius, MOUTH, 'gloss')


def open_mouth(width, height, z):
    """아래가 둥근 벌린 입과 혀"""
    points = [(-width, 0)]
    points += [(width * math.cos(a), height * math.sin(a)) for a in
               (math.pi + math.pi * i / 16 for i in range(1, 16))]
    points.append((width, 0))
    prism(points, 0.05, MOUTH, (0, -0.205, z), (math.pi / 2, 0, 0), bevel=0.012)
    ball(width * 0.5, '#ff7a7a', (0, -0.252, z - height * 0.68), scale=(1.15, 0.28, 0.5))


def heart(x, y, z, size, color='#ff3d6e'):
    points = []
    for i in range(28):
        t = 2 * math.pi * i / 28
        points.append((size * 16 * math.sin(t) ** 3 / 16,
                       size * (13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)) / 16))
    prism(points, size * 0.34, color, (x, y, z), (math.pi / 2, 0, 0), 'gloss', bevel=size * 0.09)


def drop(x, y, z, size, color='#54c1ff'):
    ball(size, color, (x, y, z), scale=(1, 0.5, 1), surface='gloss')
    prism([(-size * 0.82, 0), (size * 0.82, 0), (0, size * 2.0)], size * 0.4, color,
          (x, y + size * 0.2, z + size * 0.45), (math.pi / 2, 0, 0), 'gloss', bevel=size * 0.1)


def hi():
    eyes_dot()
    open_mouth(0.1, 0.095, 0.665)
    for r in (0.17, 0.26):
        tube(bezier((0.6 + r * 0.5, -0.1, 0.88 + r * 0.55), (0.62 + r, -0.1, 0.9),
                    (0.6 + r * 0.7, -0.1, 0.86 - r * 0.3), 12), 0.022, '#ff9f1a', 'gloss')


def laugh():
    eyes_arc()
    open_mouth(0.17, 0.17, 0.675)
    for side in (-1, 1):
        drop(side * 0.4, -0.24, 0.75, 0.045)


def love():
    for side in (-1, 1):
        heart(side * 0.15, -0.215, 0.775, 0.105)
    open_mouth(0.095, 0.085, 0.65)
    for x, z, s in ((-0.58, 1.14, 0.13), (0.55, 1.28, 0.1), (-0.4, 1.4, 0.07)):
        heart(x, -0.1, z, s)


def wow():
    for side in (-1, 1):
        ball(0.098, '#ffffff', (side * 0.15, -0.2, 0.8), scale=(1, 0.45, 1.15))
        ball(0.038, DARK, (side * 0.15, -0.248, 0.8), surface='gloss')
    ball(0.085, MOUTH, (0, -0.215, 0.59), scale=(0.85, 0.42, 1.2), surface='gloss')
    for x, tilt in ((-0.56, 0.35), (0.62, -0.35)):
        tube([(x, -0.1, 1.2), (x - tilt * 0.34, -0.1, 1.46)], 0.042, '#e5392b', 'gloss',
             taper=lambda t: 0.55 + 0.45 * t)
        ball(0.046, '#e5392b', (x + tilt * 0.14, -0.1, 1.1), surface='gloss')


def cry():
    eyes_arc(happy=False)
    mouth_line(0.075, 0.095, 0.6)
    for side in (-1, 1):
        x = side * 0.17
        tube(bezier((x, -0.245, 0.72), (side * 0.27, -0.29, 0.6), (side * 0.27, -0.23, 0.37), 16), 0.043,
             '#54c1ff', 'gloss', taper=lambda t: 0.7 + 0.5 * t)
        drop(side * 0.5, -0.16, 0.42, 0.04)


def angry():
    eyes_dot(0.9, shine=False)
    for side in (-1, 1):
        tube([(side * 0.27, -0.24, 0.93), (side * 0.06, -0.262, 0.835)], 0.032, DARK, 'gloss')
    mouth_line(0.085, 0.1, 0.59, 0.027)
    # 핏대와 김
    center = (0.47, -0.16, 1.14)
    for dx, dz in ((1, 1), (-1, 1), (-1, -1), (1, -1)):
        tube(bezier((center[0] + dx * 0.15, center[1], center[2] + dz * 0.035),
                    (center[0] + dx * 0.035, center[1], center[2] + dz * 0.035),
                    (center[0] + dx * 0.035, center[1], center[2] + dz * 0.15), 10), 0.028, '#e5392b', 'gloss')
    for x, z, r in ((-0.5, 1.1, 0.085), (-0.63, 1.27, 0.065), (-0.45, 1.34, 0.05)):
        blob(r, '#f4f1ea', (x, -0.08, z), sub=2, rough=0.1)


def sweat():
    eyes_dot(0.62, shine=False)
    tube([(-0.11, -0.24, 0.62), (-0.055, -0.256, 0.645), (0, -0.262, 0.612), (0.055, -0.256, 0.645),
          (0.11, -0.24, 0.618)], 0.019, MOUTH, 'gloss')
    drop(0.4, -0.25, 0.9, 0.085)
    for i, x in enumerate((-0.31, -0.24, -0.17)):
        tube([(x, -0.2, 1.0 - i * 0.008), (x, -0.215, 0.895)], 0.011, '#4a6fd0')


def money():
    for side in (-1, 1):
        star(0.115, 0.04, '#ffd21e', (side * 0.15, -0.21, 0.775), (math.pi / 2, 0, 0), surface='gloss')
    open_mouth(0.135, 0.13, 0.65)
    for x, z, tilt in ((-0.62, 1.05, 0.25), (0.64, 1.2, -0.3), (-0.45, 1.36, -0.15), (0.57, 0.44, 0.35)):
        prism([(0.11 * math.cos(a), 0.11 * math.sin(a)) for a in (2 * math.pi * i / 24 for i in range(24))], 0.035,
              '#f6bd16', (x, -0.09, z), (math.pi / 2, 0, tilt), 'metal', bevel=0.012)
        star(0.052, 0.012, '#fff0a8', (x - math.sin(tilt) * 0.0, -0.132, z), (math.pi / 2, 0, tilt), surface='gloss')


EXPRESSIONS = {
    'hi': hi, 'laugh': laugh, 'love': love, 'wow': wow, 'cry': cry, 'angry': angry, 'sweat': sweat, 'money': money,
}


def maker(face):
    def build():
        mascot(face=face, plate=False)
    return build


EMOTE_MODELS = {f'emote_{name}': maker(face) for name, face in EXPRESSIONS.items()}
