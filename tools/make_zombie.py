# Build a high-quality zombie for the RE2 browser clone and export a GLB.
# Reference: /workspace/zombies/zombie1.png — gaunt emaciated zombie, pale
# sallow skin, sunken eyes, balding with hair at the sides, torn reddish
# t-shirt, faded blue jeans, red-brown work boots.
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
TEX_DIR = "/workspace/zombies/tools/tex"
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
# (-Y is front; the model stands ~1.76 m before normalization to 1.8 m)
skin_parts, shirt_parts, pants_parts, boot_parts, eye_parts, hair_parts = [], [], [], [], [], []

# --- torso: narrow ribcage + waist, hunched ~10 deg forward
torso = sphere("torso", 1.0, (0, -0.02, 1.26), scale=(0.150, 0.100, 0.26))
tilt_x(torso, 10, (0, -0.02, 1.26))
skin_parts.append(torso)
# waist connecting ribcage to pelvis (gaunt, narrow)
skin_parts.append(taper("waist", 0.115, 0.105, 0.30, (0, -0.01, 0.92), (0, -0.06, 1)))
# pelvic mass
skin_parts.append(sphere("pelvis", 1.0, (0, 0.0, 0.90), scale=(0.130, 0.100, 0.11)))
# narrow sloped shoulders
for s in (1, -1):
    skin_parts.append(blob("shoulder.%d" % s, 0.075, (0.120 * s, -0.02, 1.43),
                           scale=(0.075, 0.065, 0.045)))

# --- neck + head thrust forward and tilted down (gaunt)
skin_parts.append(taper("neck", 0.046, 0.042, 0.18, (0, -0.02, 1.45), (0, -0.30, 1)))
head = sphere("head", 0.110, (0, -0.06, 1.63), scale=(0.88, 0.95, 1.15))
tilt_x(head, 10, (0, -0.06, 1.63))
skin_parts.append(head)
# brow ridge (shade over sunken eyes)
skin_parts.append(blob("brow", 1.0, (0, -0.145, 1.685), scale=(0.070, 0.024, 0.020)))
# nose
skin_parts.append(blob("nose", 1.0, (0, -0.160, 1.645), scale=(0.018, 0.026, 0.030)))
# gaunt jaw / chin
skin_parts.append(blob("jaw", 1.0, (0, -0.105, 1.555), scale=(0.055, 0.065, 0.048)))
# cheekbones
for s in (1, -1):
    skin_parts.append(blob("cheek.%d" % s, 1.0, (0.055 * s, -0.135, 1.615),
                           scale=(0.024, 0.024, 0.030)))
# protruding ears
for s in (1, -1):
    skin_parts.append(blob("ear.%d" % s, 1.0, (0.098 * s, -0.045, 1.635),
                           scale=(0.016, 0.038, 0.050)))

# --- arms: thin, long, hanging with a slight outward bend, claw hands
def arm(side):
    s = 1 if side > 0 else -1
    sh = (0.155 * s, -0.02, 1.415)
    up_dir = Vector((0.10 * s, -0.20, -1.0)).normalized()
    skin_parts.append(taper("uparm.%d" % side, 0.044, 0.036, 0.34, sh, up_dir))
    elbow = Vector(sh) + up_dir * 0.33
    fo_dir = Vector((0.05 * s, -0.28, -1.0)).normalized()
    skin_parts.append(taper("foarm.%d" % side, 0.036, 0.029, 0.31, elbow, fo_dir))
    wrist = elbow + fo_dir * 0.30
    # gaunt hand: long and flat
    hand_dir = fo_dir
    skin_parts.append(blob("hand.%d" % side, 1.0, wrist + hand_dir * 0.050,
                           scale=(0.034, 0.050, 0.078)))
    # long claw fingers
    for k in range(4):
        lat = (k - 1.5) / 1.5
        cd = (hand_dir + Vector((lat * 0.22, -0.15, -0.25))).normalized()
        start = wrist + hand_dir * 0.10 + Vector((lat * 0.028, 0, 0))
        skin_parts.append(taper("claw.%d.%d" % (side, k), 0.011, 0.004, 0.075, start, cd))
    # torn short sleeve shell
    shirt_parts.append(taper("sleeve.%d" % side, 0.062, 0.052, 0.22, sh, up_dir))

arm(1)
arm(-1)

# --- legs: long, thin; jeans + boots
def leg(side, bend):
    s = 1 if side > 0 else -1
    hip = (0.082 * s, 0.0, 0.89)
    th_dir = Vector((0.06 * s, -0.16 * bend, -1.0)).normalized()
    skin_parts.append(taper("thigh.%d" % side, 0.066, 0.054, 0.46, hip, th_dir))
    knee = Vector(hip) + th_dir * 0.45
    sh_dir = Vector((-0.02 * s, 0.13 * bend, -1.0)).normalized()
    skin_parts.append(taper("shin.%d" % side, 0.054, 0.044, 0.43, knee, sh_dir))
    ankle = knee + sh_dir * 0.42
    # boot foot
    boot_parts.append(sphere("foot.%d" % side, 1.0,
                             (ankle.x, ankle.y - 0.05, 0.05),
                             scale=(0.056, 0.125, 0.05)))
    # boot cuff around the ankle
    boot_parts.append(blob("boot.%d" % side, 1.0,
                           (ankle.x, ankle.y - 0.015, 0.10),
                           scale=(0.060, 0.075, 0.085)))
    # jeans: thighs full length, shins torn mid-calf (ragged cuffs)
    pants_parts.append(taper("pantA.%d" % side, 0.080, 0.070, 0.44, hip, th_dir))
    pants_parts.append(taper("pantB.%d" % side, 0.070, 0.062, 0.28,
                             knee + sh_dir * 0.02, sh_dir))
    pants_parts.append(blob("pantK.%d" % side, 0.075, (knee.x, knee.y, knee.z), seg=12, ring=8))

leg(1, 0.6)
leg(-1, 1.0)

# --- t-shirt: torso shell + narrow shoulder cap + torn hem
pants_parts.append(sphere("pantsHip", 1.0, (0, 0, 0.91), scale=(0.148, 0.115, 0.13)))
shirt = sphere("shirt", 1.0, (0, -0.02, 1.25), scale=(0.200, 0.150, 0.315))
tilt_x(shirt, 10, (0, -0.02, 1.25))
shirt_parts.append(shirt)
# baggy hem skirt down over the hips (torn, slightly flared)
shirt_parts.append(taper("shirtSkirt", 0.175, 0.155, 0.26, (0, -0.015, 0.88), (0, 0.03, 1)))
shirt_parts.append(blob("shirtShoulders", 1.0, (0, -0.015, 1.435), scale=(0.215, 0.135, 0.095)))
for k in range(7):
    a = k / 7 * 2 * math.pi
    hx, hy = 0.155 * math.cos(a), -0.02 + 0.105 * math.sin(a)
    shirt_parts.append(taper("tatter.%d" % k, 0.026, 0.005, 0.11,
                             (hx, hy, 1.02),
                             (0.15 * math.cos(a), 0.15 * math.sin(a), -1.0)))

# --- face details kept separate (too small for voxel remesh):
# sunken dark eyes + open grimacing mouth
for s in (1, -1):
    eye_parts.append(blob("eye.%d" % s, 0.017, (0.045 * s, -0.146, 1.655), seg=10, ring=8))
eye_parts.append(blob("mouth", 1.0, (0, -0.150, 1.572), scale=(0.030, 0.024, 0.022), seg=10, ring=8))

# eye anchor empties (exported into the GLB so the game can place boss eyes)
for s in (1, -1):
    e = bpy.data.objects.new("eyeL" if s > 0 else "eyeR", None)
    e.location = (0.045 * s, -0.165, 1.655)
    scene.collection.objects.link(e)

# --- balding hair: thin patches at the sides and back of the skull only
hair_parts.append(blob("hairSide.1", 1.0, (0.080, -0.015, 1.650), scale=(0.030, 0.075, 0.055)))
hair_parts.append(blob("hairSide.-1", 1.0, (-0.080, -0.015, 1.650), scale=(0.030, 0.075, 0.055)))
hair_parts.append(blob("hairBack", 1.0, (0, 0.030, 1.665), scale=(0.078, 0.045, 0.065)))
hair_parts.append(blob("hairNape", 1.0, (0, 0.040, 1.585), scale=(0.060, 0.035, 0.050)))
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

def remesh(obj, voxel):
    m = obj.modifiers.new("remesh", 'REMESH')
    m.mode = 'VOXEL'
    m.voxel_size = voxel
    apply_mods(obj)
    activate(obj)
    bpy.ops.object.shade_smooth()

# each garment group is joined + remeshed separately so it keeps its own
# material slot through the final join
body = join_group(skin_parts, "body")
shirt_grp = join_group(shirt_parts, "shirt")
pants_grp = join_group(pants_parts, "pants")
boots_grp = join_group(boot_parts, "boots")
remesh(body, 0.012)
remesh(shirt_grp, 0.012)
remesh(pants_grp, 0.012)
remesh(boots_grp, 0.012)
for o in eye_parts + hair_parts:
    activate(o)
    bpy.ops.object.shade_smooth()

print("PARTS OK: body=%d shirt=%d pants=%d boots=%d"
      % (len(body.data.polygons), len(shirt_grp.data.polygons),
         len(pants_grp.data.polygons), len(boots_grp.data.polygons)))

# ------------------------------------------------- materials (pre-bake)
def _s2l(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

def hex3(h):
    h = h.lstrip('#')
    return tuple(_s2l(int(h[i:i + 2], 16) / 255.0) for i in (0, 2, 4))

def make_mat(name, base_hex, mottle_hex, rough, noise_scale, grime=False,
             tex=None, tex_scale=6.0, tint=None):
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
    ramp.color_ramp.elements[0].color = hex3(base_hex) + (1,)
    ramp.color_ramp.elements[1].color = hex3(mottle_hex) + (1,)
    nt.links.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    color_src = ramp.outputs['Color']
    if tex:
        # generated Z-Image texture projected through object coordinates so
        # it maps consistently over the whole body; multiply a low-contrast
        # noise tint over it to break up the tiling
        tc = nt.nodes.new('ShaderNodeTexCoord'); tc.location = (-900, 200)
        mp = nt.nodes.new('ShaderNodeMapping'); mp.location = (-720, 200)
        mp.inputs['Scale'].default_value = (tex_scale, tex_scale, tex_scale)
        nt.links.new(tc.outputs['Object'], mp.inputs['Vector'])
        img = nt.nodes.new('ShaderNodeTexImage'); img.location = (-540, 200)
        img.image = bpy.data.images.load(os.path.join(TEX_DIR, tex))
        img.extension = 'REPEAT'
        nt.links.new(mp.outputs['Vector'], img.inputs['Vector'])
        var = nt.nodes.new('ShaderNodeValToRGB'); var.location = (-300, 300)
        var.color_ramp.elements[0].color = (0.72, 0.72, 0.72, 1)
        var.color_ramp.elements[1].color = (1.15, 1.15, 1.15, 1)
        nt.links.new(noise.outputs['Fac'], var.inputs['Fac'])
        mixv = nt.nodes.new('ShaderNodeMixRGB'); mixv.location = (-100, 250)
        mixv.blend_type = 'MULTIPLY'
        mixv.inputs['Fac'].default_value = 1.0
        nt.links.new(img.outputs['Color'], mixv.inputs['Color1'])
        nt.links.new(var.outputs['Color'], mixv.inputs['Color2'])
        color_src = mixv.outputs['Color']
        if tint:
            mt = nt.nodes.new('ShaderNodeMixRGB'); mt.location = (60, 200)
            mt.blend_type = 'MULTIPLY'
            mt.inputs['Fac'].default_value = 1.0
            mt.inputs['Color2'].default_value = hex3(tint) + (1,)
            nt.links.new(color_src, mt.inputs['Color1'])
            color_src = mt.outputs['Color']
    if grime:
        # sparse dark grime/blood stains
        gn = nt.nodes.new('ShaderNodeTexNoise'); gn.location = (-400, -300)
        gn.inputs['Scale'].default_value = 3.0
        gn.inputs['Detail'].default_value = 4.0
        gr = nt.nodes.new('ShaderNodeValToRGB'); gr.location = (-150, -300)
        gr.color_ramp.elements[0].position = 0.56
        gr.color_ramp.elements[0].color = (0, 0, 0, 1)
        gr.color_ramp.elements[1].position = 0.68
        gr.color_ramp.elements[1].color = (1, 1, 1, 1)
        nt.links.new(gn.outputs['Fac'], gr.inputs['Fac'])
        mix = nt.nodes.new('ShaderNodeMixRGB'); mix.location = (100, -100)
        mix.blend_type = 'MIX'
        mix.inputs['Color2'].default_value = (0.16, 0.05, 0.04, 1)  # dried blood/grime
        nt.links.new(gr.outputs['Color'], mix.inputs['Fac'])
        nt.links.new(color_src, mix.inputs['Color1'])
        color_src = mix.outputs['Color']
    nt.links.new(color_src, p.inputs['Base Color'])
    return mat

# reference palette: sallow skin, rust-red t-shirt, faded blue jeans,
# red-brown work boots, dark sockets, gray-brown thin hair.
# Z-Image-Turbo generated scans supply the surface detail; the noise ramps
# only add variation on top.
mat_skin = make_mat("Skin", '#8f8468', '#a39878', 0.75, 8.0, grime=True,
                    tex='skin.png', tex_scale=5.0, tint='#c9beac')
mat_shirt = make_mat("Shirt", '#8a5240', '#6e3f31', 0.95, 24.0, grime=True,
                     tex='shirt.png', tex_scale=4.0, tint='#9a6e56')
mat_pants = make_mat("Pants", '#566074', '#424b5e', 0.95, 24.0,
                     tex='denim.png', tex_scale=5.0)
mat_boots = make_mat("Boots", '#7e4630', '#63361f', 0.8, 18.0,
                     tex='boots.png', tex_scale=4.0)
mat_dark = make_mat("Dark", '#161210', '#221a15', 0.4, 8.0)
mat_hair = make_mat("Hair", '#332b23', '#443a2f', 0.85, 15.0)

# assign materials per part
body.data.materials.clear(); body.data.materials.append(mat_skin)
shirt_grp.data.materials.clear(); shirt_grp.data.materials.append(mat_shirt)
pants_grp.data.materials.clear(); pants_grp.data.materials.append(mat_pants)
boots_grp.data.materials.clear(); boots_grp.data.materials.append(mat_boots)
for o in eye_parts:
    o.data.materials.clear(); o.data.materials.append(mat_dark)
for o in hair_parts:
    o.data.materials.clear(); o.data.materials.append(mat_hair)

# merge into one mesh carrying every material slot
bpy.ops.object.select_all(action='DESELECT')
body.select_set(True)
for o in [shirt_grp, pants_grp, boots_grp] + eye_parts + hair_parts:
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
for mat in (mat_skin, mat_shirt, mat_pants, mat_boots, mat_dark, mat_hair):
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