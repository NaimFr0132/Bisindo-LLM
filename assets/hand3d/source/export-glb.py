"""
Ekspor Rig.L/Rig.R + Skin + Nail dari Tangan 2.blend ke
assets/hand3d/models/hand.glb.

Jalankan dari root repo:
  blender --background "assets/hand3d/source/Tangan 2.blend" \
          --python assets/hand3d/source/export-glb.py
"""
import os
import bpy

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
HAND3D_DIR = os.path.dirname(SCRIPT_DIR)  # assets/hand3d
OUT_PATH = os.path.join(HAND3D_DIR, "models", "hand.glb")

KEEP_PREFIXES = ("Rig.", "Skin.", "Nail ")

bpy.ops.object.select_all(action="DESELECT")
selected = []
for obj in bpy.data.objects:
    if obj.name.startswith(KEEP_PREFIXES):
        obj.select_set(True)
        selected.append(obj.name)

if not selected:
    raise RuntimeError("Tidak ada objek Rig/Skin/Nail ditemukan di file .blend")

# Pastikan pose istirahat (rest pose) sebelum ekspor, tanpa action tes.
for obj in bpy.data.objects:
    if obj.type == "ARMATURE":
        if obj.animation_data:
            obj.animation_data.action = None
        for pb in obj.pose.bones:
            pb.rotation_mode = "QUATERNION"
            pb.rotation_quaternion = (1.0, 0.0, 0.0, 0.0)
            pb.location = (0.0, 0.0, 0.0)
            pb.scale = (1.0, 1.0, 1.0)

bpy.context.view_layer.update()

bpy.ops.export_scene.gltf(
    filepath=OUT_PATH,
    export_format="GLB",
    use_selection=True,
    export_animations=False,
    export_skins=True,
    export_apply=False,
    export_materials="EXPORT",
    export_normals=True,
    export_texcoords=False,
    export_yup=True,
)

size_mb = os.path.getsize(OUT_PATH) / (1024 * 1024)
print(f"EXPORT_OK: {OUT_PATH} ({size_mb:.2f} MB, {len(selected)} objek)")
