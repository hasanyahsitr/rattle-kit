"""Freeze the four actual Bazel actions and only their immutable inputs."""
import json
from pathlib import Path
from shlex import join
import shutil
import sys

data = json.loads(Path(sys.argv[1]).read_text())
destination = Path(sys.argv[2])
fragments = {item["id"]: item for item in data["pathFragments"]}
sets = {item["id"]: item for item in data["depSetOfFiles"]}


def path(fragment):
    part = fragments[fragment]
    label = part["label"]
    if "parentId" in part:
        return path(part["parentId"]) / label
    return Path(label)


def inputs(index):
    group = sets[index]
    yield from group.get("directArtifactIds", [])
    for child in group.get("transitiveDepSetIds", []):
        yield from inputs(child)


files = {a["id"]: path(a["pathFragmentId"]) for a in data["artifacts"]}
actions = {}
needed = set()
for action in data["actions"]:
    args = action.get("arguments", [])
    if len(args) < 2:
        continue
    step = args[1]
    if step not in {"contracts", "theorem", "typing", "object"}:
        continue
    if step == "object" and "--baseline" not in args:
        continue
    assert step not in actions
    args[args.index("--threads") + 1] = "2"
    output = Path(args[args.index("--output") + 1])
    assert output.parent.name == "kit"
    prefix = str(output.parent) + "/"
    for index in action["inputDepSetIds"]:
        for artifact in inputs(index):
            name = files[artifact]
            if name.parts[0] != "kit" and not str(name).startswith(prefix) and str(name) != args[0]:
                needed.add(name)

    def relocate(arg):
        if arg.startswith(prefix):
            return "/tmp/" + arg[len(prefix):]
        if arg.startswith("bazel-out/"):
            return "/opt/rattle/" + arg
        key, sep, value = arg.partition("=")
        if sep and not value.startswith("kit/"):
            return key + "=/opt/rattle/" + value
        return arg

    actions[step] = join(["rattle", *map(relocate, args[1:])])

assert set(actions) == {"contracts", "theorem", "typing", "object"}
print(f"{len(needed)} inputs: {', '.join(actions)}")
destination.mkdir(parents=True, exist_ok=True)
for step, line in actions.items():
    (destination / (step + ".sh")).write_text("exec " + line + "\n")
for source in sorted(needed):
    assert not source.is_absolute() and ".." not in source.parts
    target = destination / source
    if len(sys.argv) > 3 and sys.argv[3] == "--plan":
        if source.parts[0] == "bazel-out":
            print(source)
        continue
    target.parent.mkdir(parents=True, exist_ok=True)
    if source.is_dir():
        shutil.copytree(source, target, dirs_exist_ok=True)
    else:
        shutil.copyfile(source, target)
