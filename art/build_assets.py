# 3D 모델(GLB)과 렌더 이미지(WebP)를 만든다. 결과물은 저장소에 커밋한다.
#   blender -b --factory-startup -P art/build_assets.py               전부
#   blender -b --factory-startup -P art/build_assets.py -- tile1 pawn 일부 이미지만 (GLB는 건너뜀)
import math
import os
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import kit  # noqa: E402
from avatar import PARTS as AVATAR_PARTS  # noqa: E402
from emotes import EMOTE_MODELS  # noqa: E402
from food import FOODS  # noqa: E402
from landmarks import LANDMARKS  # noqa: E402
from places import EXTRAS, PLACES  # noqa: E402

OUT = os.path.join(HERE, '..', 'public', 'assets')
THUMBS = os.path.join(OUT, 'img')


def clean():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def build(name, maker, seed):
    kit.rng.seed(seed)
    maker()
    obj = kit.finish(name)
    # 말 부품(옷장)과 이모티콘은 따로 쓰이므로 칸·가게·장식 모델에만 굽는다
    if not name.startswith('av_') and name not in EMOTE_MODELS:
        kit.bake_ao(obj)
    return obj


def bounds(objects):
    points = [obj.matrix_world @ Vector(corner) for obj in objects for corner in obj.bound_box]
    low = Vector(tuple(min(p[i] for p in points) for i in range(3)))
    high = Vector(tuple(max(p[i] for p in points) for i in range(3)))
    return low, high


# ───────── 렌더 설정 ─────────

def setup_render():
    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE'
    scene.eevee.taa_render_samples = 64
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = 'WEBP'
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.image_settings.quality = 88
    scene.view_settings.view_transform = 'Standard'

    world = bpy.data.worlds.new('w')
    world.use_nodes = True
    background = world.node_tree.nodes['Background']
    background.inputs['Color'].default_value = (0.78, 0.8, 0.86, 1)
    background.inputs['Strength'].default_value = 0.48
    scene.world = world

    for name, energy, color, angle in (('key', 2.45, (1.0, 0.94, 0.84), (48, 0, -32)),
                                       ('fill', 0.6, (0.82, 0.9, 1.0), (62, 0, 58)),
                                       ('rim', 1.3, (1.0, 0.97, 0.9), (-50, 0, 14))):
        light = bpy.data.lights.new(name, 'SUN')
        light.energy = energy
        light.color = color
        light.angle = math.radians(12)
        obj = bpy.data.objects.new(name, light)
        obj.rotation_euler = tuple(math.radians(a) for a in angle)
        scene.collection.objects.link(obj)

    camera = bpy.data.cameras.new('cam')
    camera.lens = 85
    cam = bpy.data.objects.new('cam', camera)
    scene.collection.objects.link(cam)
    scene.camera = cam
    return scene, cam


def frame(cam, objects, width, height, elevation=30.0, azimuth=0.0, margin=1.06):
    """물체가 화면에 꽉 차도록 카메라를 놓는다"""
    scene = bpy.context.scene
    scene.render.resolution_x, scene.render.resolution_y = width, height
    low, high = bounds(objects)
    center = (low + high) / 2
    e, a = math.radians(elevation), math.radians(azimuth)
    back = Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e)))
    forward = -back
    right = forward.cross(Vector((0, 0, 1))).normalized()
    up = right.cross(forward)
    points = []
    for obj in objects:
        points += [obj.matrix_world @ v.co for v in obj.data.vertices]
    tan_x = 18 / cam.data.lens * min(1, width / height)
    tan_y = 18 / cam.data.lens * min(1, height / width)
    # 화면 위에서의 범위가 가운데 오도록 중심을 두 번 보정한다
    distance = 5.0
    for _ in range(4):
        eye = center + back * distance
        xs, ys = [], []
        for p in points:
            d = p - eye
            depth = d.dot(forward)
            xs.append(d.dot(right) / depth / tan_x)
            ys.append(d.dot(up) / depth / tan_y)
        center += right * ((max(xs) + min(xs)) / 2 * tan_x * distance)
        center += up * ((max(ys) + min(ys)) / 2 * tan_y * distance)
        distance *= max(max(xs) - min(xs), max(ys) - min(ys)) / 2 * margin
    cam.location = center + back * distance
    cam.rotation_euler = forward.to_track_quat('-Z', 'Y').to_euler()


def shot(path):
    bpy.context.scene.render.filepath = path
    bpy.ops.render.render(write_still=True)


def tint(color, surface='tint'):
    mat = bpy.data.materials.get(f'dm_{surface}')
    if not mat:
        return
    bsdf = mat.node_tree.nodes['Principled BSDF']
    for link in list(bsdf.inputs['Base Color'].links):
        mat.node_tree.links.remove(link)
    bsdf.inputs['Base Color'].default_value = (*kit.srgb(color), 1)


def untint(surface='tint'):
    mat = bpy.data.materials.get(f'dm_{surface}')
    if not mat:
        return
    nodes = mat.node_tree.nodes
    attr = next(n for n in nodes if n.type == 'VERTEX_COLOR')
    mat.node_tree.links.new(attr.outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])


def models():
    table = {f'tile{i}': fn for i, fn in {**FOODS, **PLACES}.items()}
    table.update(EXTRAS)
    table.update(EMOTE_MODELS)  # 이미지만 쓰고 GLB에서는 뺀다. 기존 모델의 시드가 안 바뀌게 맨 뒤에 둔다
    table.update(LANDMARKS)  # 새 모델은 뒤에 붙여야 앞의 시드(모양)가 그대로다
    table.update({f'av_{name}': fn for name, fn in AVATAR_PARTS.items()})
    return table


def export(filename, objects, names):
    bpy.ops.object.select_all(action='DESELECT')
    for name, obj in objects.items():
        obj.select_set(name in names)
    bpy.ops.export_scene.gltf(
        use_selection=True, filepath=os.path.join(OUT, filename), export_format='GLB', export_apply=True,
        export_yup=True, export_texcoords=False, export_materials='EXPORT', export_vertex_color='MATERIAL',
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
        export_draco_position_quantization=13, export_draco_normal_quantization=10,
        export_draco_color_quantization=10, export_animations=False, export_cameras=False, export_lights=False)


def main():
    only = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    clean()
    os.makedirs(THUMBS, exist_ok=True)
    table = models()
    names = [n for n in table if not only or n in only]
    objects = {}
    for index, name in enumerate(table):
        if name in names or (not only):
            objects[name] = build(name, table[name], 100 + index)
    total = sum(len(o.data.vertices) for o in objects.values())
    print(f'models={len(objects)} verts={total}')

    if not only:
        avatar = {name for name in objects if name.startswith('av_')}
        # 옷장은 로비에서도 열리므로 말 부품은 작은 파일로 따로 낸다
        export('models.glb', objects, set(objects) - set(EMOTE_MODELS) - avatar - {'pawn'})
        export('avatar.glb', objects, avatar)

    scene, cam = setup_render()
    for obj in objects.values():
        obj.hide_render = True
    for name in names:
        if name.startswith('av_'):
            continue  # 부품은 아래에서 말에 입힌 모습으로 렌더한다
        obj = objects[name]
        obj.hide_render = False
        tinted = name.startswith(('store', 'landmark')) or name == 'pawn'
        if tinted:
            tint('#e8651a')
        if name in EMOTE_MODELS:
            frame(cam, [obj], 256, 256, 8, 0, 1.03)
        else:
            frame(cam, [obj], 360, 360, 20 if name in ('mascot', 'pawn') else 31, -14)
        shot(os.path.join(THUMBS, f'{name}.webp'))
        if tinted:
            untint()
        obj.hide_render = True

    wardrobe(cam, objects, only)

    if not only:
        hero(cam, objects)
    print('done')


# 옷장 목록에 쓰는 그림: 부품 하나를 기본 말에 입혀서 찍는다
SAMPLE_COLORS = {'skin': '#ffd9b3', 'hair': '#6b3f22', 'cloth': '#d93640', 'tint': '#e8651a'}


def wardrobe(cam, objects, only):
    for surface, color in SAMPLE_COLORS.items():
        tint(color, surface)
    for name in [n for n in objects if n.startswith(('av_outfit_', 'av_hair_', 'av_hat_', 'av_face_'))]:
        slot = name.split('_')[1]
        if only and name not in only:
            continue
        worn = ['av_base', 'av_head', name]
        if slot != 'outfit':
            worn.append('av_outfit_tshirt')
        if slot in ('hat', 'face', 'outfit'):
            worn.append('av_hair_short')
        shown = [objects[n] for n in worn]
        for obj in shown:
            obj.hide_render = False
        tint('#fbf7ee' if name == 'av_outfit_chef' else '#d93640', 'cloth')
        # 옷은 온몸을, 머리와 장식은 머리를 크게
        frame(cam, shown if slot == 'outfit' else [objects['av_head'], objects[name]], 200, 200, 12,
              -68 if name == 'av_hair_ponytail' else -18,
              1.06 if slot == 'outfit' else 1.14)
        shot(os.path.join(THUMBS, f'{name}.webp'))
        for obj in shown:
            obj.hide_render = True
    for surface in SAMPLE_COLORS:
        untint(surface)


def hero(cam, objects):
    """로비에 쓰는 대표 이미지: 마스코트와 대표 메뉴들"""
    tint('#e8651a')
    layout = {
        'mascot': ((0, 0.34, 0), 1.0, 0),
        'tile39': ((-1.0, 0.18, 0), 0.82, 0.12),
        'tile16': ((1.0, 0.16, 0), 0.86, -0.12),
        'tile9': ((-0.6, -0.55, 0), 0.8, 0.2),
        'tile26': ((0.12, -0.7, 0), 0.62, -0.1),
        'tile18': ((0.82, -0.52, 0), 0.74, -0.22),
        'card': ((-1.45, -0.34, 0), 0.62, 0),
        'tile30': ((1.52, -0.3, 0), 0.7, -0.35),
    }
    shown = []
    for name, (loc, scale, yaw) in layout.items():
        obj = objects[name]
        obj.location = loc
        obj.scale = (scale,) * 3
        obj.rotation_euler = (0, 0, yaw)
        obj.hide_render = False
        shown.append(obj)
    bpy.context.view_layer.update()
    frame(cam, shown, 1100, 620, 24, 0, 1.03)
    shot(os.path.join(OUT, 'hero.webp'))
    untint()


main()
