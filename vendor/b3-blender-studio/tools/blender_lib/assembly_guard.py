"""Geometry hygiene, bmesh strut builder, and scene audit exporter for post_blender_audit.py."""
from __future__ import annotations
import json
from itertools import combinations
from pathlib import Path
import bmesh
import bpy
from mathutils import Vector


def world_aabb(obj: bpy.types.Object) -> tuple[Vector, Vector]:
    corners = [obj.matrix_world @ Vector(c) for c in obj.bound_box]
    min_v = Vector((min(c.x for c in corners), min(c.y for c in corners), min(c.z for c in corners)))
    max_v = Vector((max(c.x for c in corners), max(c.y for c in corners), max(c.z for c in corners)))
    return min_v, max_v


def create_strut_bmesh(
    name: str,
    start: tuple[float, float, float],
    end: tuple[float, float, float],
    radius: float = 0.025,
    segments: int = 12,
) -> bpy.types.Object:
    """Connect two 3D points directly via bmesh without fragile Euler angle math."""
    p0, p1 = Vector(start), Vector(end)
    vec = p1 - p0
    length = vec.length
    if length < 1e-5:
        raise ValueError("Strut start and end points are identical.")

    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segments,
        radius1=radius, radius2=radius, depth=length,
    )
    rot_mat = vec.normalized().to_track_quat("Z", "Y").to_matrix().to_4x4()
    bmesh.ops.transform(bm, matrix=rot_mat, verts=bm.verts)
    bmesh.ops.translate(bm, vec=(p0 + p1) * 0.5, verts=bm.verts)

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()

    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def verify_overlap(obj_a: bpy.types.Object, obj_b: bpy.types.Object, tolerance: float = 0.005) -> bool:
    min_a, max_a = world_aabb(obj_a)
    min_b, max_b = world_aabb(obj_b)
    return (
        min_a.x < max_b.x - tolerance and max_a.x > min_b.x + tolerance
        and min_a.y < max_b.y - tolerance and max_a.y > min_b.y + tolerance
        and min_a.z < max_b.z - tolerance and max_a.z > min_b.z + tolerance
    )


def _are_related(obj_a: bpy.types.Object, obj_b: bpy.types.Object) -> bool:
    if obj_a.parent == obj_b or obj_b.parent == obj_a:
        return True
    if obj_a.parent is not None and obj_a.parent == obj_b.parent:
        return True
    return False


def find_unexpected_overlaps(
    objects: list[bpy.types.Object],
    tolerance: float = 0.005,
    allowed_pairs: set[tuple[str, str]] | None = None,
) -> list[dict]:
    allowed = {tuple(sorted(p)) for p in (allowed_pairs or set())}
    overlaps: list[dict] = []

    for obj_a, obj_b in combinations(objects, 2):
        if _are_related(obj_a, obj_b):
            continue
        if obj_a.get("b3_allow_overlap") or obj_b.get("b3_allow_overlap"):
            continue
        if tuple(sorted((obj_a.name, obj_b.name))) in allowed:
            continue
        if verify_overlap(obj_a, obj_b, tolerance=tolerance):
            overlaps.append({"a": obj_a.name, "b": obj_b.name})

    return overlaps


def audit_rig_weights(mesh_obj: bpy.types.Object) -> dict:
    max_w = 0
    cloth_on_limbs = 0
    vgroups = {vg.index: vg.name.lower() for vg in mesh_obj.vertex_groups}
    limb_keys = ("arm", "hand", "leg", "foot", "thigh", "shin")
    cloth_keys = ("cape", "cloak", "cloth", "skirt")

    for v in mesh_obj.data.vertices:
        nonzero = [g for g in v.groups if g.weight > 1e-4]
        max_w = max(max_w, len(nonzero))
        names = [vgroups.get(g.group, "") for g in nonzero]
        if any(k in n for n in names for k in cloth_keys) and any(k in n for n in names for k in limb_keys):
            cloth_on_limbs += 1

    return {
        "name": mesh_obj.name,
        "max_weights_per_vertex": max_w,
        "cloth_weights_on_limbs": cloth_on_limbs,
    }


def audit_all(
    out_json: Path,
    floor_z: float = 0.0,
    float_threshold: float = 0.03,
    check_ground_prefix: str = "PROP_",
    overlap_prefixes: tuple[str, ...] = ("PROP_",),
    overlap_tolerance: float = 0.005,
    allowed_overlap_pairs: set[tuple[str, str]] | None = None,
) -> dict:
    bpy.context.view_layer.update()
    scene = bpy.context.scene
    floating = []
    rig_audits = []
    overlap_candidates = []
    total_tris = 0

    for obj in scene.objects:
        if obj.type != "MESH":
            continue
        total_tris += sum(max(len(p.vertices) - 2, 1) for p in obj.data.polygons)
        if obj.name.startswith(check_ground_prefix):
            min_v, _ = world_aabb(obj)
            if min_v.z > floor_z + float_threshold:
                floating.append({"name": obj.name, "min_z": round(min_v.z, 4)})
        if any(obj.name.startswith(prefix) for prefix in overlap_prefixes):
            overlap_candidates.append(obj)
        if obj.vertex_groups:
            rig_audits.append(audit_rig_weights(obj))

    unexpected_overlaps = find_unexpected_overlaps(
        overlap_candidates,
        tolerance=overlap_tolerance,
        allowed_pairs=allowed_overlap_pairs,
    )

    report = {
        "render": {
            "width": scene.render.resolution_x,
            "height": scene.render.resolution_y,
            "fps": scene.render.fps,
        },
        "metrics": {
            "mesh_objects": sum(1 for o in scene.objects if o.type == "MESH"),
            "total_triangles": total_tris,
            "frame_start": scene.frame_start,
            "frame_end": scene.frame_end,
        },
        "floating_objects": floating,
        "unexpected_overlaps": unexpected_overlaps,
        "rig_audits": rig_audits,
    }
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    return report
