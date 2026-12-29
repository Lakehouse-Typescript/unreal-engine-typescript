"""Offline contract double. Run the generated bundle twice, then change one actor."""

from collections import namedtuple
from contextlib import nullcontext
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock
import json
import runpy
import sys


root = Path(sys.argv[1])
level = object()
imported = {}
actors = []
Vector = namedtuple("Vector", "x y z")


class Quat(namedtuple("QuatBase", "x y z w")):
    def rotator(self):
        return SimpleNamespace(roll=self.x, pitch=self.y, yaw=self.z, quaternion=lambda: self)


Color = namedtuple("Color", "r g b")


class Object:
    def get_editor_property(self, key):
        return getattr(self, key)

    def set_editor_property(self, key, value):
        setattr(self, key, value)

    def modify(self):
        pass


class Mesh(Object):
    def __init__(self, path):
        self.path = path

    def get_path_name(self):
        return self.path + "/Mesh.Mesh"

    def get_bounding_box(self):
        return SimpleNamespace(min=Vector(-50, -50, -50), max=Vector(50, 50, 50))


class Component(Object):
    static_mesh = None
    intensity = 1.0
    light_color = Color(1, 1, 1)

    def set_static_mesh(self, mesh):
        self.static_mesh = mesh
        return True


class Actor(Object):
    def __init__(self, location, rotation):
        self.label = ""
        self.tags = []
        self.location, self.rotation = location, rotation
        self.scale = Vector(1, 1, 1)
        self.component = Component()
        actors.append(self)

    def get_level(self):
        return level

    def get_actor_location(self):
        return self.location

    def get_actor_rotation(self):
        return self.rotation

    def get_actor_scale3d(self):
        return self.scale

    def get_actor_label(self):
        return self.label

    def set_actor_label(self, name):
        self.label = name

    def set_actor_scale3d(self, scale):
        self.scale = scale

    def set_actor_location_and_rotation(self, location, rotation, sweep, teleport):
        assert teleport and not sweep
        self.location, self.rotation = location, rotation


class StaticMeshActor(Actor):
    @property
    def static_mesh_component(self):
        return self.component


class DirectionalLight(Actor):
    def get_component_by_class(self, kind):
        assert kind is Component
        return self.component


def import_asset(folder, source, params):
    assert Path(source).read_bytes()[:4] == b"glTF"
    assert params.is_automated and not params.replace_existing
    assert folder not in imported
    imported[folder] = Mesh(folder)
    return [imported[folder]]


sys.modules["unreal"] = SimpleNamespace(
    get_editor_subsystem=lambda subsystem: subsystem,
    StaticMeshActor=StaticMeshActor, DirectionalLight=DirectionalLight,
    DirectionalLightComponent=Component, StaticMesh=Mesh,
    EditorActorSubsystem=SimpleNamespace(
        get_all_level_actors=lambda: actors,
        spawn_actor_from_class=lambda kind, pos, rot: kind(pos, rot)),
    EditorAssetSubsystem=SimpleNamespace(
        does_directory_exist=lambda folder: folder in imported,
        list_assets=lambda folder, **kwargs: [folder],
        save_loaded_assets=lambda items: True,
        load_asset=imported.__getitem__),
    LevelEditorSubsystem=SimpleNamespace(get_current_level=lambda: level, is_in_play_in_editor=lambda: False),
    InterchangeManager=SimpleNamespace(
        get_interchange_manager_scripted=lambda: SimpleNamespace(import_asset=import_asset),
        create_source_data=str),
    ImportAssetParameters=SimpleNamespace,
    Name=str, Vector=Vector, ScopedEditorTransaction=nullcontext, log=Mock(),
    Quat=Quat,
    LinearColor=lambda r, g, b, a: SimpleNamespace(to_color=lambda srgb: Color(r, g, b)),
)


def run():
    runpy.run_path(str(root / "import_level.py"))


run()
run()
assert len(actors) == 3 and len(imported) == 1
one, two, sun = actors
assert one.component.static_mesh is two.component.static_mesh
runpy.run_path(str(root / "verify_level.py"))
one.label = "Edited by hand"
one.tags.append("other")
one.location = Vector(88, 99, 77)
two.component.static_mesh = Mesh("/Game/ManualOverride")
sun.component.intensity = 12.0

manifest = root / "manifest.json"
data = json.loads(manifest.read_text())
first, second, light = data["actors"]
first.update(name="New from source", location=[0, 1, 2], scale=[2, 3, 4])
second.update(name="Generated", location=[30, 20, 10])
light.update(intensity=5.0, color=[0.4, 0.5, 0.6])
manifest.write_text(json.dumps(data))
run()
run()
assert len(actors) == 3
assert one.location == (88, 99, 77) and one.label == "Edited by hand"
assert "other" in one.tags and len(one.tags) == 2
assert one.scale == (2, 3, 4)
assert two.location == (30, 20, 10) and two.label == "Generated"
assert two.component.static_mesh.path == "/Game/ManualOverride"
assert sun.component.intensity == 12.0 and sun.component.light_color == (0.4, 0.5, 0.6)

try:
    runpy.run_path(str(root / "verify_level.py"))
except RuntimeError as error:
    assert "label" in str(error) and "intensity" in str(error) and "mesh" in str(error)
else:
    raise AssertionError("local edits should differ from a fresh import")

two.tags = one.tags.copy()
try:
    run()
except RuntimeError as error:
    assert "Multiple actors" in str(error)
else:
    raise AssertionError("duplicate ID was accepted")
