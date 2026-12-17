# Build a high-quality zombie for the RE2 browser clone and export a GLB.
# Run headless:  /workspace/blender/blender -b -noaudio --python make_zombie.py
# Outputs:
#   /workspace/zombies/public/assets/zombie.glb   (game asset, ~1.8 m, feet at y=0)
#   /workspace/zombies/tools/zombie.blend         (source scene for tweaks)
#   /workspace/zombies/tools/preview_*.png        (render checks)
import bpy, math, random, os
from mathutils import Vector, Matrix

random.seed(11)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

OUT_GLB = "/workspace/zombies/public/assets/zombie.glb"
OUT_BLEND = "/workspace/zombies/tools/zombie.blend"
PREVIEW_DIR = "/workspace/zombies/tools"
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
os.makedirs(PREVIEW_DIR, exist_ok=True)

# ---------------------------------------------------------------- helpers
def activate(obj):
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def apply_mods(obj):
    activate(obj)
    for m in list(obj.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)

def sphere(name, r, loc, scale=(1, 1, 1), seg=20, ring=14):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=ring, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    bpy.ops.object.transform_apply(scale=True)
    return o

def taper(name, r1, r2, length, loc, direction):
    """Tapered capsule segment along `direction` starting at loc."""
    d = Vector(direction).normalized()
    bpy.ops.mesh.primitive_cone_add(vertices=14, radius1=r1, radius2=r2,
                                    depth=length, location=(0, 0, 0))
    o = bpy.context.active_object
    o.name = name
    o.rotation_euler = d.to_track_quat('Z', 'Y').to_euler()
    o.location = Vector(loc) + d * (length * 0.5)
    bpy.ops.object.transform_apply(rotation=True, location=True, scale=True)
    return o

def blob(name, r, loc, scale=(1, 1, 1), seg=14, ring=10):
    return sphere(name, r, loc, scale, seg=seg, ring=ring)

def tilt_x(obj, deg, center):
    """Rotate mesh verts around `center` (object origin is at the world origin
    because sphere()/taper() bake the location, so plain rotation_euler would
    orbit the part around the feet instead of tilting it in place)."""
    R = Matrix.Rotation(math.radians(deg), 4, 'X')
    M = Matrix.Translation(Vector(center)) @ R @ Matrix.Translation(-Vector(center))
    for v in obj.data.vertices:
        v.co = M @ v.co
    obj.data.update()

# ---------------------------------------------------------------- body parts
skin_parts, cloth_parts, eye_parts, hair_parts = [], [], [], []

# torso, hunched ~12 deg forward (-Y is front)
torso = sphere("torso", 1.0, (0, -0.02, 1.22), scale=(0.17, 0.115, 0.27))
tilt_x(torso, 12, (0, -0.02, 1.22))
skin_parts.append(torso)

# shoulder mass / hump
skin_parts.append(blob("shoulders", 0.14, (0, -0.01, 1.42), scale=(1.45, 1.0, 0.55)))

# pelvis
skin_parts.append(sphere("pelvis", 1.0, (0, 0, 0.93), scale=(0.155, 0.115, 0.13)))

# neck + head thrust forward, tilted down
skin_parts.append(taper("neck", 0.055, 0.05, 0.14, (0, 0.0, 1.47), (0, 0.25, 1)))
head = sphere("head", 0.115, (0, -0.055, 1.64), scale=(1.0, 1.08, 1.12))
tilt_x(head, 10, (0, -0.055, 1.64))
skin_parts.append(head)

# jaw (slightly open, slack)
skin_parts.append(blob("jaw", 0.075, (0, -0.10, 1.575), scale=(1.0, 1.0, 0.55)))

def arm(side):
    s = 1 if side > 0 else -1
    sh = (0.185 * s, -0.02, 1.40)
    up_dir = Vector((0.22 * s, -0.9, -0.28)).normalized()
    skin_parts.append(taper("uparm.%d" % side, 0.052, 0.043, 0.30, sh, up_dir))
    elbow = Vector(sh) + up_dir * 0.29
    fo_dir = Vector((0.10 * s, -0.92, 0.12)).normalized()
    skin_parts.append(taper("foarm.%d" % side, 0.043, 0.034, 0.28, elbow, fo_dir))
    wrist = elbow + fo_dir * 0.27
    skin_parts.append(blob("hand.%d" % side, 0.05, wrist + fo_dir * 0.02,
                           scale=(0.85, 1.15, 0.7)))
    # claw fingers
    for k in range(3):
        cd = (fo_dir + Vector((random.uniform(-0.25, 0.25), -0.35,
                               random.uniform(-0.35, 0.05)))).normalized()
        start = wrist + fo_dir * 0.055 + Vector((random.uniform(-0.02, 0.02), 0,
                                                 random.uniform(-0.02, 0.02)))
        skin_parts.append(taper("claw.%d.%d" % (side, k), 0.013, 0.004, 0.07, start, cd))
    # sleeve over upper arm (cloth shell)
    cloth_parts.append(taper("sleeve.%d" % side, 0.063, 0.052, 0.22, sh, up_dir))

arm(1)
arm(-1)

def leg(side, bend):
    s = 1 if side > 0 else -1
    hip = (0.095 * s, 0.0, 0.92)
    th_dir = Vector((0.10 * s, -0.25 * bend, -1.0)).normalized()
    skin_parts.append(taper("thigh.%d" % side, 0.078, 0.06, 0.44, hip, th_dir))
    knee = Vector(hip) + th_dir * 0.43
    sh_dir = Vector((-0.02 * s, 0.22 * bend, -1.0)).normalized()
    skin_parts.append(taper("shin.%d" % side, 0.06, 0.045, 0.42, knee, sh_dir))
    ankle = knee + sh_dir * 0.41
    skin_parts.append(sphere("foot.%d" % side, 1.0,
                             (ankle.x, ankle.y - 0.05, 0.05),
                             scale=(0.062, 0.13, 0.05)))
    # pant legs (cloth shells) + knee blob
    cloth_parts.append(taper("pantA.%d" % side, 0.089, 0.076, 0.34, hip, th_dir))
    cloth_parts.append(taper("pantB.%d" % side, 0.076, 0.063, 0.30,
                             knee + sh_dir * 0.02, sh_dir))
    cloth_parts.append(blob("pantK.%d" % side, 0.072, (knee.x, knee.y, knee.z), seg=12, ring=8))

leg(1, 0.6)
leg(-1, 1.0)

# pants hip + shirt torso shell + shirt shoulders
cloth_parts.append(sphere("pantsHip", 1.0, (0, 0, 0.93), scale=(0.165, 0.125, 0.14)))
shirt = sphere("shirt", 1.0, (0, -0.025, 1.22), scale=(0.19, 0.135, 0.26))
tilt_x(shirt, 12, (0, -0.025, 1.22))
cloth_parts.append(shirt)
cloth_parts.append(blob("shirtShoulders", 0.14, (0, -0.015, 1.425), scale=(1.42, 1.0, 0.46)))
# torn hem: jagged strips hanging from the shirt bottom
for k in range(7):
    a = k / 7 * 2 * math.pi
    hx, hy = 0.17 * math.cos(a), -0.025 + 0.115 * math.sin(a)
    cloth_parts.append(taper("tatter.%d" % k, 0.028, 0.006, 0.12,
                             (hx, hy, 1.04),
                             (0.15 * math.cos(a), 0.15 * math.sin(a), -1.0)))

# eyes + open mouth (kept separate: too small for voxel remesh)
for s in (1, -1):
    eye_parts.append(blob("eye.%d" % s, 0.022, (0.05 * s, -0.185, 1.66), seg=10, ring=8))
eye_parts.append(blob("mouth", 1.0, (0, -0.19, 1.585), scale=(0.05, 0.04, 0.035), seg=10, ring=8))

# eye anchor empties (exported into the GLB so the game can place boss eyes)
for s in (1, -1):
    e = bpy.data.objects.new("eyeL" if s > 0 else "eyeR", None)
    e.location = (0.05 * s, -0.19, 1.66)
    scene.collection.objects.link(e)

# hair cap on top/back of head
hair_parts.append(blob("hair", 1.0, (0, -0.03, 1.70), scale=(0.125, 0.135, 0.08)))
# ------------------------------------------------- join + organic voxel remesh
def join_group(parts, name):
    bpy.ops.object.select_all(action='DESELECT')
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = name
    return obj

body = join_group(skin_parts, "body_raw")
clothes = join_group(cloth_parts, "clothes_raw")
for o in eye_parts + hair_parts:
    print("DBG pre-join", o.name, [round(x, 3) for x in o.matrix_world.translation])

def remesh(obj, voxel):
    m = obj.modifiers.new("remesh", 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    apply_mods(obj)
    activate(obj)
    bpy.ops.object.shade_smooth()

remesh(body, 0.014)
remesh(clothes, 0.014)
for o in eye_parts + hair_parts:
    activate(o)
    bpy.ops.object.shade_smooth()

print("PARTS OK: body=%d faces, clothes=%d faces"
      % (len(body.data.polygons), len(clothes.data.polygons)))

# ------------------------------------------------- materials (pre-bake)
def make_mat(name, base_hex, mottle_hex, dark_hex, rough, noise_scale, blood=False):
    if isinstance(base_hex, str):
        base_hex = hex3(base_hex)
    if isinstance(mottle_hex, str):
        mottle_hex = hex3(mottle_hex)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (600, 0)
    p = nt.nodes.new('ShaderNodeBsdfPrincipled'); p.location = (300, 0)
    nt.links.new(p.outputs['BSDF'], out.inputs['Surface'])
    p.inputs['Roughness'].default_value = rough
    noise = nt.nodes.new('ShaderNodeTexNoise'); noise.location = (-400, 0)
    noise.inputs['Scale'].default_value = noise_scale
    noise.inputs['Detail'].default_value = 6.0
    ramp = nt.nodes.new('ShaderNodeValToRGB'); ramp.location = (-150, 0)
    ramp.color_ramp.elements[0].color = base_hex + (1,)
    ramp.color_ramp.elements[1].color = mottle_hex + (1,)
    nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    color_src = ramp.outputs['Color']
    if blood:
        bn = nt.nodes.new('ShaderNodeTexNoise'); bn.location = (-400, -300)
        bn.inputs['Scale'].default_value = 3.5
        bn.inputs['Detail'].default_value = 4.0
        br = nt.nodes.new('ShaderNodeValToRGB'); br.location = (-150, -300)
        br.color_ramp.elements[0].position = 0.56
        br.color_ramp.elements[0].color = (0, 0, 0, 1)
        br.color_ramp.elements[1].position = 0.68
        br.color_ramp.elements[1].color = (1, 1, 1, 1)
        nt.links.new(bn.outputs['Fac'], br.inputs['Fac'])
        mix = nt.nodes.new('ShaderNodeMixRGB'); mix.location = (100, -100)
        mix.blend_type = 'MIX'
        mix.inputs['Color2'].default_value = (0.32, 0.08, 0.06, 1)  # dried blood
        nt.links.new(br.outputs['Color'], mix.inputs['Fac'])
        nt.links.new(color_src, mix.inputs['Color1'])
        color_src = mix.outputs['Color']
    nt.links.new(color_src, p.inputs['Base Color'])
    return mat

def _s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hex3(h):
    h = h.lstrip('#')
    return tuple(_s2l(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))

mat_skin = make_mat("Skin", hex3('#667a5c'), hex3('#7f9470'), hex3('#4c5546'), 0.7, 7.0, blood=True)
mat_cloth = make_mat("Cloth", hex3('#37332c'), hex3('#454036'), hex3('#2b2823'), 0.95, 30.0)
mat_dark = make_mat("Dark", hex3('#191411'), hex3('#241c16'), hex3('#100c0a'), 0.4, 8.0)
mat_hair = make_mat("Hair", hex3('#2b211a'), hex3('#3a2d22'), hex3('#201812'), 0.8, 15.0)

# assign per part (body=skin, clothes=cloth, eyes/mouth=dark, hair=hair)
body.data.materials.clear(); body.data.materials.append(mat_skin)
clothes.data.materials.clear(); clothes.data.materials.append(mat_cloth)
for o in eye_parts:
    o.data.materials.clear(); o.data.materials.append(mat_dark)
for o in hair_parts:
    o.data.materials.clear(); o.data.materials.append(mat_hair)

# merge into one mesh carrying all three material slots
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
for o in [clothes] + eye_parts + hair_parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.join()
zombie = bpy.context.view_layer.objects.active
zombie.name = "Zombie"

# normalize: feet at z=0, centered in x/y
me = zombie.data
xs = [v.co.x for v in me.vertices]
ys = [v.co.y for v in me.vertices]
zs = [v.co.z for v in me.vertices]
minz = min(zs)
cx = (min(xs) + max(xs)) * 0.5
cy = (min(ys) + max(ys)) * 0.5
for v in me.vertices:
    v.co.x -= cx
    v.co.y -= cy
    v.co.z -= minz
me.update()

# UV unwrap everything into one layout
activate(zombie)
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
bpy.ops.object.mode_set(mode='OBJECT')
print("GEOM OK: verts=%d faces=%d" % (len(me.vertices), len(me.polygons)))

# ------------------------------------------------- bake target image
bake_img = bpy.data.images.new("zombie_tex", 2048, 2048, alpha=False)
for mat in (mat_skin, mat_cloth, mat_dark, mat_hair):
    nt = mat.node_tree
    node = nt.nodes.new('ShaderNodeTexImage')
    node.image = bake_img
    node.location = (-700, 400)
    for n in nt.nodes:
        n.select = False
    node.select = True
    nt.nodes.active = node

# ------------------------------------------------- bake (Cycles, GPU w/ CPU fallback)
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'OPTIX'
    prefs.get_devices()
    for d in prefs.devices:
        d.use = True
    scene.cycles.device = 'GPU'
    print("BAKE device: GPU/OptiX")
except Exception as e:
    scene.cycles.device = 'CPU'
    print("BAKE device fallback CPU:", e)

activate(zombie)
try:
    bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, margin=8)
except TypeError:
    bpy.ops.object.bake(type='DIFFUSE', margin=8)
print("BAKE done")

# ------------------------------------------------- single baked material for export
mat_bake = bpy.data.materials.new("ZombieBaked")
mat_bake.use_nodes = True
nt = mat_bake.node_tree
for n in list(nt.nodes):
    nt.nodes.remove(n)
out = nt.nodes.new('ShaderNodeOutputMaterial'); out.location = (600, 0)
p = nt.nodes.new('ShaderNodeBsdfPrincipled'); p.location = (300, 0)
tex = nt.nodes.new('ShaderNodeTexImage'); tex.location = (0, 0)
tex.image = bake_img
nt.links.new(tex.outputs['Color'], p.inputs['Base Color'])
nt.links.new(p.outputs['BSDF'], out.inputs['Surface'])
p.inputs['Roughness'].default_value = 0.85
for poly in zombie.data.polygons:
    poly.material_index = 0
zombie.data.materials.clear()
zombie.data.materials.append(mat_bake)

# ------------------------------------------------- export GLB
activate(zombie)
for nm in ('eyeL', 'eyeR'):
    e = bpy.data.objects.get(nm)
    if e:
        e.select_set(True)
bpy.ops.export_scene.gltf(filepath=OUT_GLB, use_selection=True,
                          export_format='GLB', export_apply=True, export_yup=True)
print("GLB exported:", OUT_GLB, os.path.getsize(OUT_GLB), "bytes")

bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
print("BLEND saved:", OUT_BLEND)

# ------------------------------------------------- preview renders
world = bpy.data.worlds.new("w")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs[0].default_value = (0.05, 0.055, 0.06, 1)

sun_d = bpy.data.lights.new("sun", 'SUN')
sun_d.energy = 3.2
sun = bpy.data.objects.new("sun", sun_d)
scene.collection.objects.link(sun)
sun.rotation_euler = (math.radians(55), math.radians(15), math.radians(40))

fill_d = bpy.data.lights.new("fill", 'AREA')
fill_d.energy = 140
fill = bpy.data.objects.new("fill", fill_d)
scene.collection.objects.link(fill)
fill.location = (1.5, -1.5, 1.6)

scene.cycles.samples = 48
if scene.cycles.device == 'GPU':
    scene.cycles.use_denoising = True

def render(name, cam_loc, target=(0, 0, 0.95), res=560):
    cam_data = bpy.data.cameras.new(name)
    cam = bpy.data.objects.new(name, cam_data)
    scene.collection.objects.link(cam)
    cam.location = cam_loc
    d = Vector(target) - Vector(cam_loc)
    cam.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    scene.camera = cam
    scene.render.resolution_x = res
    scene.render.resolution_y = res
    scene.render.filepath = os.path.join(PREVIEW_DIR, name + ".png")
    bpy.ops.render.render(write_still=True)
    print("PREVIEW:", scene.render.filepath)

render("preview_front", (0.0, -2.6, 1.05))
render("preview_three_quarter", (1.9, -1.9, 1.5))
render("preview_side", (2.6, 0.3, 1.05))
render("preview_head", (0.3, -0.8, 1.66), target=(0, -0.06, 1.63), res=420)
print("ALL DONE")
