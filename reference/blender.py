"""Check an exported level with Blender's native glTF importer."""

import json
from pathlib import Path
import sys

import bpy
from mathutils import Quaternion, Vector


def read_mesh(file):
    with file.open("rb") as source:
        source.seek(12)
        size = int.from_bytes(source.read(4), "little")
        source.seek(20)
        gltf = json.loads(source.read(size))
    accessors = gltf["accessors"]
    primitives = gltf["meshes"][0]["primitives"]
    positions = [accessors[p["attributes"]["POSITION"]] for p in primitives]
    triangles = sum(accessors[p.get("indices", p["attributes"]["POSITION"])]["count"] // 3
                    for p in primitives)
    # Pivot-local mesh files use (-z, y, x). Blender imports scene.glb as (x, -z, y).
    limits = [[op(a[side][i] for a in positions) for i in (2, 0, 1)]
              for op, side in ((min, "min"), (max, "max"))]
    return triangles, limits


def verify(root):
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    result = bpy.ops.import_scene.gltf(filepath=str(root / "scene.glb"))
    assert "FINISHED" in result
    imported = {obj["id"]: obj for obj in bpy.data.objects}
    assert len(imported) == len(bpy.data.objects) == len(manifest["actors"])
    assert set(imported) == {row["id"] for row in manifest["actors"]}
    models = {}
    triangle_count = 0
    for row in manifest["actors"]:
        obj = imported[row["id"]]
        x, y, z = row["location"]
        sx, sy, sz = row["scale"]
        qx, qy, qz, qw = row["rotation"]
        expected = Quaternion((qw, -qy, -qx, -qz))
        assert (obj.location - Vector((y, x, z)) / 100).length < 0.0001, obj.name
        assert (obj.scale - Vector((sy, sx, sz))).length < 0.0001, obj.name
        if row["type"] == "directional":
            assert obj.type == "LIGHT" and obj.data.type == "SUN", obj.name
            direction = obj.rotation_quaternion @ Vector((0, 0, -1))
            assert (direction - expected @ Vector((0, 1, 0))).length < 0.0001, obj.name
            continue
        assert obj.type == "MESH", obj.name
        assert abs(1 - abs(obj.rotation_quaternion.dot(expected))) < 1e-5, obj.name
        key = row["mesh"]
        if key not in models:
            models[key] = read_mesh(root / "meshes" / (key + ".glb"))
        triangles, bounds = models[key]
        assert len(obj.data.polygons) == triangles, obj.name
        triangle_count += triangles
        for i, op in enumerate((min, max)):
            actual = Vector([op(corner[k] for corner in obj.bound_box) for k in range(3)])
            assert (actual - Vector(bounds[i])).length < 0.0001, (obj.name, actual, bounds[i])
    print(f"Verified {len(imported)} actors, {len(models)} unique meshes and {triangle_count} triangles.")


verify(Path(sys.argv[sys.argv.index("--") + 1]).resolve())
