// Embedded so the Node entry point and the offline editor emit the same bundle.
export const readme: string = `Unreal Editor | Level import

1. Extract the whole archive. Enable Python Editor Script Plugin and
   Interchange, restart the editor and open your destination level.
2. Load the full area you want to sync. Choose Tools > Execute Python
   Script and run import_level.py. Imported meshes live in /Game/UnrealTS.
3. Run verify_level.py in the same menu to compare a fresh import with
   the bundle. Review the actors and save the level in the editor. The
   import uses an undoable transaction for actor edits and saves assets.

Keep the same exported level name and actor IDs to update existing actors.
Local edits to position, rotation, scale, label, mesh and light settings
take precedence field by field. Actors omitted in a later export stay in
the level for review. Keep each uets tag on just one actor per level.

scene.glb is a separate, ready-to-view glTF 2.0 snapshot. The script
reads manifest.json plus meshes/ to build independently editable actors.
The snapshot captures geometry, material factors, vertex colors and sun
lighting. Play the original TypeScript level for the interactive version.
`

const header = String.raw`"""Work with a trusted level bundle in the current Unreal Editor level."""

import hashlib
import json
from pathlib import Path
import re
import unreal


def stamp(value):
    data = json.dumps(value, ensure_ascii=False, allow_nan=False).encode()
    return hashlib.blake2s(data, digest_size=10).hexdigest()


`

export const importScript: string =
  header +
  String.raw`def mesh_asset(key, root, assets):
    if not re.fullmatch("SM_[0-9a-f]{16}", key):
        raise ValueError("Invalid mesh key")
    folder = "/Game/UnrealTS/" + key
    if assets.does_directory_exist(folder):
        paths = assets.list_assets(folder, recursive=True, include_folder=False)
        objects = [assets.load_asset(path) for path in paths]
    else:
        objects = []
    if not objects:
        manager = unreal.InterchangeManager.get_interchange_manager_scripted()
        source = unreal.InterchangeManager.create_source_data(str(root / "meshes" / (key + ".glb")))
        params = unreal.ImportAssetParameters(is_automated=True, replace_existing=False)
        objects = manager.import_asset(folder, source, params) or []
        if objects and not assets.save_loaded_assets(objects):
            raise RuntimeError("Could not save imported assets in " + folder)
    matches = [obj for obj in objects if isinstance(obj, unreal.StaticMesh)]
    if len(matches) != 1:
        raise RuntimeError("Expected a single static mesh in " + folder)
    return matches[0]


def coordinates(value):
    return [round(c, 4) + 0.0 for c in (value.x, value.y, value.z)]


def state(actor):
    rotation = actor.get_actor_rotation()
    values = [
        actor.get_actor_label(),
        coordinates(actor.get_actor_location()),
        [round(a, 4) + 0.0 for a in (rotation.roll, rotation.pitch, rotation.yaw)],
        coordinates(actor.get_actor_scale3d()),
    ]
    if isinstance(actor, unreal.StaticMeshActor):
        mesh = actor.static_mesh_component.get_editor_property("static_mesh")
        values.append(mesh.get_path_name() if mesh else None)
    else:
        light = actor.get_component_by_class(unreal.DirectionalLightComponent)
        color = light.get_editor_property("light_color")
        values.extend([light.get_editor_property("intensity"), (color.r, color.g, color.b)])
    return [stamp(value) for value in values]


def sync(actor, row, tag, editor, meshes):
    location = unreal.Vector(*row["location"])
    rotation = unreal.Quat(*row["rotation"]).rotator()
    kind = unreal.StaticMeshActor if row["type"] == "static" else unreal.DirectionalLight
    fresh = actor is None
    if fresh:
        actor = editor.spawn_actor_from_class(kind, location, rotation)
        if actor is None:
            raise RuntimeError("Could not spawn " + row["name"])
    elif not isinstance(actor, kind):
        raise RuntimeError("Actor type changed for " + row["id"] + ". Assign a new ID.")
    tags = list(actor.get_editor_property("tags"))
    previous = next((str(t).lower().split(".")[1:] for t in tags
                     if str(t).lower().startswith(tag + ".")), [])
    before = state(actor)
    if not fresh and len(previous) != len(before):
        raise RuntimeError("Incomplete sync tag for " + row["id"])
    update = [fresh or old == now for old, now in zip(previous or before, before)]
    actor.modify()
    if update[0]:
        actor.set_actor_label(row["name"])
    if update[1] or update[2]:
        actor.set_actor_location_and_rotation(
            location if update[1] else actor.get_actor_location(),
            rotation if update[2] else actor.get_actor_rotation(), False, True)
    if update[3]:
        actor.set_actor_scale3d(unreal.Vector(*row["scale"]))
    if kind is unreal.StaticMeshActor:
        component = actor.static_mesh_component
        target = meshes[row["mesh"]]
        if update[4] and component.get_editor_property("static_mesh") != target:
            component.modify()
            if not component.set_static_mesh(target):
                raise RuntimeError("Could not assign mesh for " + row["id"])
    else:
        light = actor.get_component_by_class(unreal.DirectionalLightComponent)
        light.modify()
        if update[4]:
            light.set_editor_property("intensity", row["intensity"])
        if update[5]:
            color = unreal.LinearColor(*row["color"], 1.0).to_color(True)
            light.set_editor_property("light_color", color)
    # Retain the original baseline for hand-edited fields across later exports.
    current = state(actor)
    baseline = [value if update[i] else previous[i] for i, value in enumerate(current)]
    tags = [t for t in tags if not str(t).lower().startswith(tag + ".")]
    tags.append(unreal.Name(tag + "." + ".".join(baseline)))
    actor.set_editor_property("tags", tags)
    return update.count(False)


def import_level(root):
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    if manifest.get("version") != 1:
        raise ValueError("Expected version 1 of the level manifest")
    prefix = "uets_" + stamp(manifest["name"]) + "_"
    rows = {}
    for row in manifest["actors"]:
        tag = prefix + stamp(row["id"])
        if tag in rows or row["type"] not in ("static", "directional"):
            raise ValueError("Check actor IDs and types")
        rows[tag] = row
    editor = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    levels = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem)
    assets = unreal.get_editor_subsystem(unreal.EditorAssetSubsystem)
    level = levels.get_current_level()
    if not level or levels.is_in_play_in_editor():
        raise RuntimeError("Open the destination level in edit mode")
    existing = {}
    for actor in editor.get_all_level_actors():
        if actor.get_level() != level:
            continue
        for item in actor.get_editor_property("tags"):
            tag = str(item).lower().split(".")[0]
            if tag in rows:
                if tag in existing:
                    raise RuntimeError("Multiple actors share " + tag + ". Keep the tag on one actor.")
                existing[tag] = actor
    keys = {r["mesh"] for r in rows.values() if r["type"] == "static"}
    meshes = {key: mesh_asset(key, root, assets) for key in sorted(keys)}
    with unreal.ScopedEditorTransaction("Import TypeScript level"):
        edits = sum(sync(existing.get(tag), row, tag, editor, meshes) for tag, row in rows.items())
    unreal.log(f"Synced {len(rows)} actors, preserved {edits} local edits. Review and save your level.")


import_level(Path(__file__).resolve().parent)
`

export const verifyScript: string =
  header +
  String.raw`def close(actual, expected, tolerance):
    xyz = (actual.x, actual.y, actual.z)
    return all(abs(a - b) <= tolerance for a, b in zip(xyz, expected))


def bounds(root, key):
    if not re.fullmatch("SM_[0-9a-f]{16}", key):
        raise ValueError("Invalid mesh key")
    with (root / "meshes" / (key + ".glb")).open("rb") as stream:
        stream.seek(12)
        size = int.from_bytes(stream.read(4), "little")
        stream.seek(20)
        gltf = json.loads(stream.read(size))
    positions = [gltf["accessors"][p["attributes"]["POSITION"]]
                 for p in gltf["meshes"][0]["primitives"]]
    return [[op(p[side][i] for p in positions) * 100 for i in (0, 2, 1)]
            for op, side in ((min, "min"), (max, "max"))]


def verify(root):
    manifest = json.loads((root / "manifest.json").read_text(encoding="utf-8"))
    prefix = "uets_" + stamp(manifest["name"]) + "_"
    actors = unreal.get_editor_subsystem(unreal.EditorActorSubsystem)
    level = unreal.get_editor_subsystem(unreal.LevelEditorSubsystem).get_current_level()
    tagged = {}
    for actor in actors.get_all_level_actors():
        if actor.get_level() == level:
            for tag in actor.get_editor_property("tags"):
                tagged.setdefault(str(tag).lower().split(".")[0], []).append(actor)
    errors = []
    for row in manifest["actors"]:
        name = row["name"]
        items = tagged.get(prefix + stamp(row["id"]), [])
        if len(items) != 1:
            errors.append(f"{name}: found {len(items)} actors")
            continue
        actor = items[0]
        if actor.get_actor_label() != name:
            errors.append(f"{name}: label")
        if not close(actor.get_actor_location(), row["location"], 0.05):
            errors.append(f"{name}: position")
        q = actor.get_actor_rotation().quaternion()
        dot = sum(a*b for a, b in zip((q.x, q.y, q.z, q.w), row["rotation"]))
        if abs(1 - abs(dot)) > 1e-6:
            errors.append(f"{name}: rotation")
        if not close(actor.get_actor_scale3d(), row["scale"], 1e-5):
            errors.append(f"{name}: scale")
        if row["type"] == "static" and isinstance(actor, unreal.StaticMeshActor):
            mesh = actor.static_mesh_component.get_editor_property("static_mesh")
            if not mesh or not mesh.get_path_name().startswith("/Game/UnrealTS/" + row["mesh"] + "/"):
                errors.append(f"{name}: mesh")
                continue
            box = mesh.get_bounding_box()
            lo, hi = bounds(root, row["mesh"])
            if not close(box.min, lo, 0.1) or not close(box.max, hi, 0.1):
                errors.append(f"{name}: mesh bounds, check Interchange scale and axes")
        elif row["type"] == "directional" and isinstance(actor, unreal.DirectionalLight):
            light = actor.get_component_by_class(unreal.DirectionalLightComponent)
            if abs(light.get_editor_property("intensity") - row["intensity"]) > 1e-4:
                errors.append(f"{name}: intensity")
        else:
            errors.append(f"{name}: actor class")
    if errors:
        raise RuntimeError("Level differs from export:\n" + "\n".join(errors))
    unreal.log(f"Verified {len(manifest['actors'])} actors against the level bundle.")


verify(Path(__file__).resolve().parent)
`
