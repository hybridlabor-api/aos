"""Standardized Blender 4.5+/5.2+ scene, lighting, and camera presets."""
from __future__ import annotations
import bpy
from mathutils import Vector


def configure_render(
    width: int = 1080,
    height: int = 1920,
    fps: int = 30,
    samples: int = 48,
    engine: str = "EEVEE",
) -> None:
    scene = bpy.context.scene
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.fps = fps
    scene.render.image_settings.file_format = "PNG"

    if engine.upper() == "CYCLES":
        scene.render.engine = "CYCLES"
        scene.cycles.samples = samples
        scene.cycles.use_denoising = True
    else:
        available = {item.identifier for item in scene.render.bl_rna.properties["engine"].enum_items}
        scene.render.engine = "BLENDER_EEVEE_NEXT" if "BLENDER_EEVEE_NEXT" in available else "BLENDER_EEVEE"
        scene.eevee.taa_render_samples = samples

    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        scene.view_settings.look = "None"


def setup_motivated_lighting(
    key_location=(4.0, -3.5, 4.5),
    key_energy: float = 600.0,
    practical_locations=None,
) -> list:
    lights = []

    key_data = bpy.data.lights.new("KeyLight_Motivated", type="AREA")
    key_data.energy = key_energy
    key_data.size = 2.2
    key_data.color = (1.0, 0.96, 0.90)
    key_obj = bpy.data.objects.new("KeyLight_Motivated", key_data)
    bpy.context.collection.objects.link(key_obj)
    key_obj.location = Vector(key_location)
    direction = Vector((0.0, 0.0, 1.2)) - key_obj.location
    key_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    lights.append(key_obj)

    for idx, loc in enumerate(practical_locations or [(-1.8, 1.2, 1.4)]):
        p_data = bpy.data.lights.new(f"WarmPractical_{idx}", type="POINT")
        p_data.energy = 85.0
        p_data.shadow_soft_size = 0.25
        p_data.color = (1.0, 0.62, 0.28)
        p_obj = bpy.data.objects.new(f"WarmPractical_{idx}", p_data)
        bpy.context.collection.objects.link(p_obj)
        p_obj.location = Vector(loc)
        lights.append(p_obj)

    return lights


def create_motivated_camera(
    name: str,
    start_loc: tuple[float, float, float],
    target_loc: tuple[float, float, float],
    lens_mm: float = 50.0,
    fstop: float = 2.8,
) -> bpy.types.Object:
    cam_data = bpy.data.cameras.new(name)
    cam_data.lens = lens_mm
    cam_data.dof.use_dof = True
    cam_data.dof.aperture_fstop = fstop
    cam_data.dof.focus_distance = (Vector(target_loc) - Vector(start_loc)).length

    cam_obj = bpy.data.objects.new(name, cam_data)
    bpy.context.collection.objects.link(cam_obj)
    cam_obj.location = Vector(start_loc)
    cam_obj.rotation_euler = (Vector(target_loc) - Vector(start_loc)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam_obj
    return cam_obj
