"""Disney 12 Principles keyframe helpers and motivated camera choreography."""
from __future__ import annotations
import bpy
from mathutils import Vector


def animate_push_in(cam_obj: bpy.types.Object, start_frame: int, end_frame: int, distance_m: float = 0.35) -> None:
    forward = cam_obj.matrix_world.to_quaternion() @ Vector((0.0, 0.0, -1.0))
    start_loc = cam_obj.location.copy()
    end_loc = start_loc + forward * distance_m

    cam_obj.location = start_loc
    cam_obj.keyframe_insert(data_path="location", frame=start_frame)
    cam_obj.location = end_loc
    cam_obj.keyframe_insert(data_path="location", frame=end_frame)
    _apply_interpolation(cam_obj, "BEZIER", "AUTO_CLAMPED")


def animate_anticipation_move(
    obj: bpy.types.Object,
    start_frame: int,
    end_frame: int,
    delta: tuple[float, float, float],
    anticipation_ratio: float = 0.12,
    overshoot_ratio: float = 0.08,
) -> None:
    base = obj.location.copy()
    d = Vector(delta)
    span = max(end_frame - start_frame, 6)

    f_ant = start_frame + max(2, int(span * 0.2))
    f_over = start_frame + max(4, int(span * 0.8))

    for frame, loc in [
        (start_frame, base),
        (f_ant, base - d * anticipation_ratio),
        (f_over, base + d * (1.0 + overshoot_ratio)),
        (end_frame, base + d),
    ]:
        obj.location = loc
        obj.keyframe_insert(data_path="location", frame=frame)
    _apply_interpolation(obj, "BEZIER", "AUTO_CLAMPED")


def _apply_interpolation(obj: bpy.types.Object, interp: str, handle_type: str) -> None:
    action = obj.animation_data.action if obj.animation_data else None
    if not action:
        return
    fcurves = getattr(action, "fcurves", None)
    if fcurves is None and hasattr(action, "layers"):
        fcurves = [
            fc
            for layer in action.layers
            for strip in layer.strips
            for bag in getattr(strip, "channelbags", [])
            for fc in bag.fcurves
        ]
    for fc in fcurves or []:
        for kp in fc.keyframe_points:
            kp.interpolation = interp
            kp.handle_left_type = handle_type
            kp.handle_right_type = handle_type
