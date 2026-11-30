"""
export-glb-v2.py - ekspor Rig.L/Rig.R + Skin + Nail dari Tangan 2.blend ke GLB.

Pengganti yang lebih aman untuk scripts/export-glb.py. Bedanya:
  1. Memaksa frame 1 SEBELUM apa pun. Tanpa ini, transform objek Rig.L/Rig.R
     mengikuti frame saat .blend disimpan (mis. rotasi 90 derajat dari animasi
     tepuk) dan ikut terekspor ke GLB.
  2. Pre-flight: gagal keras jika bone/bobot tidak sesuai kontrak app
     (21 bone bernama tetap per sisi, maksimal 4 influence per vertex, jumlah
     bobot 1).
  3. Output default ke models/hand.next.glb, TIDAK menimpa hand.glb yang
     sedang dipakai app.

Jalankan dari root repo:
  blender --background "assets/hand3d/source/Tangan 2.blend" \
          --python assets/hand3d/source/export-glb-v2.py -- --out assets/hand3d/models/hand.next.glb

Opsi (setelah tanda --):
  --out PATH           file keluaran (default assets/hand3d/models/hand.next.glb)
  --apply-modifiers    terapkan modifier non-armature (mis. Solidify pada kuku).
                       Default mati, sama seperti export-glb.py lama.

Script ini TIDAK menyimpan .blend.
"""
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def opt(name, default=None):
    if name in argv:
        i = argv.index(name)
        if i + 1 < len(argv):
            return argv[i + 1]
    return default


SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
MODELS_DIR = os.path.dirname(SCRIPT_DIR)  # assets/hand3d
OUT_PATH = os.path.abspath(opt("--out", os.path.join(MODELS_DIR, "models", "hand.next.glb")))
APPLY_MODIFIERS = "--apply-modifiers" in argv
KEEP_PREFIXES = ("Rig.", "Skin.", "Nail ")

# Kontrak dengan src/glb-hand.js (BLENDER_BONE_NAMES). JANGAN ganti nama bone.
BONES = [
    "Wrist", "Thumb.Carpal", "Thumb.Metacarpal", "Thumb.Proximal", "Thumb.Distal",
    "Index.Metacarpal", "Index.Proximal", "Index.Middle", "Index.Distal",
    "Middle.Metacarpal", "Middle.Proximal", "Middle.Middle", "Middle.Distal",
    "Ring.Metacarpal", "Ring.Proximal", "Ring.Middle", "Ring.Distal",
    "Pinky.Metacarpal", "Pinky.Proximal", "Pinky.Middle", "Pinky.Distal",
]

scene = bpy.context.scene

# 1) Frame 1 dulu: nilai transform objek & pose dievaluasi dari keyframe frame 1 (rest).
scene.frame_set(scene.frame_start)
bpy.context.view_layer.update()

# 2) Pre-flight
errors = []
for side in ("L", "R"):
    rig = bpy.data.objects.get(f"Rig.{side}")
    skin = bpy.data.objects.get(f"Skin.{side}")
    if rig is None or rig.type != "ARMATURE":
        errors.append(f"Rig.{side} tidak ada / bukan armature")
        continue
    names = {b.name for b in rig.data.bones}
    missing = {f"{b}.{side}" for b in BONES} - names
    if missing:
        errors.append(f"Rig.{side}: bone hilang/berganti nama: {sorted(missing)}")
    if len(names) != len(BONES):
        errors.append(f"Rig.{side}: jumlah bone {len(names)} (harus {len(BONES)})")
    if skin is None:
        errors.append(f"Skin.{side} tidak ada")
        continue
    bone_groups = {g.index for g in skin.vertex_groups if g.name in names}
    over = bad_sum = 0
    for v in skin.data.vertices:
        ws = [g.weight for g in v.groups if g.group in bone_groups and g.weight > 1e-6]
        if len(ws) > 4:
            over += 1
        if abs(sum(ws) - 1.0) > 1e-3:
            bad_sum += 1
    if over:
        errors.append(f"Skin.{side}: {over} vertex punya >4 influence (glTF hanya 4)")
    if bad_sum:
        errors.append(f"Skin.{side}: {bad_sum} vertex jumlah bobotnya bukan 1")
if errors:
    raise RuntimeError("PREFLIGHT_GAGAL:\n  " + "\n  ".join(errors))

# 3) Pose istirahat, tanpa action. Rotasi & skala objek armature dipaksa ke rest.
for obj in bpy.data.objects:
    if obj.type == "ARMATURE":
        if obj.animation_data:
            obj.animation_data.action = None
        for pb in obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)
        obj.rotation_mode = "XYZ"
        obj.rotation_euler = (0.0, 0.0, 0.0)
        obj.scale = (1.0, 1.0, 1.0)
bpy.context.view_layer.update()

# 4) Pilih objek yang diekspor
bpy.ops.object.select_all(action="DESELECT")
selected = []
for obj in bpy.data.objects:
    if obj.name.startswith(KEEP_PREFIXES):
        obj.select_set(True)
        selected.append(obj.name)
if not selected:
    raise RuntimeError("Tidak ada objek Rig/Skin/Nail ditemukan di file .blend")
bpy.context.view_layer.objects.active = bpy.data.objects["Rig.L"]

os.makedirs(os.path.dirname(OUT_PATH), exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    use_selection=True,
    export_animations=False,
    export_skins=True,
    export_all_influences=False,
    export_influence_nb=4,
    export_apply=APPLY_MODIFIERS,
    export_materials="EXPORT",
    export_normals=True,
    export_texcoords=False,
    export_yup=True,
)

size_mb = os.path.getsize(OUT_PATH) / (1024 * 1024)
loc = {s: [round(v, 4) for v in bpy.data.objects[f"Rig.{s}"].location] for s in ("L", "R")}
print(f"EXPORT_OK: {OUT_PATH} ({size_mb:.2f} MB, {len(selected)} objek, apply_modifiers={APPLY_MODIFIERS}, lokasi_rig={loc})")
