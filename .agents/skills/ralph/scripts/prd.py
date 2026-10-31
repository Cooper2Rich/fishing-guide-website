#!/usr/bin/env python3
"""Read-only PRD validation and deterministic next-story selection. Python 3.9+."""

import argparse
from collections import deque
import json
from pathlib import Path
import sys


def require(condition, message):
    if not condition:
        raise ValueError(message)


def nonempty(value):
    return isinstance(value, str) and bool(value.strip())


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, f"Duplicate JSON key: {key}")
        result[key] = value
    return result


def reject_constant(value):
    raise ValueError(f"Invalid JSON constant: {value}")


def validate(prd):
    require(isinstance(prd, dict), "PRD must be an object")
    for key in ("project", "branchName", "description"):
        require(nonempty(prd.get(key)), f"{key} must be a nonempty string")
    stories = prd.get("userStories")
    require(isinstance(stories, list) and stories, "userStories must be a nonempty array")
    by_id = {}
    for story in stories:
        require(isinstance(story, dict), "Each story must be an object")
        for key in ("id", "title", "description"):
            require(nonempty(story.get(key)), f"Story {key} must be a nonempty string")
        sid = story["id"]
        require(sid not in by_id, f"Duplicate story id: {sid}")
        by_id[sid] = story
        criteria = story.get("acceptanceCriteria")
        require(isinstance(criteria, list) and criteria and all(map(nonempty, criteria)),
                f"{sid}: acceptanceCriteria must contain nonempty strings")
        require(type(story.get("priority")) is int and story["priority"] > 0,
                f"{sid}: priority must be a positive integer")
        require(type(story.get("passes")) is bool, f"{sid}: passes must be a boolean")
        require(isinstance(story.get("notes", ""), str), f"{sid}: notes must be a string")
        deps = story.get("dependsOn", [])
        require(isinstance(deps, list) and all(map(nonempty, deps)),
                f"{sid}: dependsOn must be an array of identifiers")
        require(len(deps) == len(set(deps)), f"{sid}: duplicate dependency")

    # Kahn's algorithm avoids recursion limits and checks completed nodes too.
    pending = {}
    children = {sid: [] for sid in by_id}
    for sid, story in by_id.items():
        deps = story.get("dependsOn", [])
        pending[sid] = len(deps)
        for dep in deps:
            require(dep in by_id, f"{sid}: unknown dependency {dep}")
            require(dep != sid, f"{sid}: depends on itself")
            require(not story["passes"] or by_id[dep]["passes"],
                    f"{sid}: passed story has unfinished dependency {dep}")
            children[dep].append(sid)
    ready = deque(sid for sid, count in pending.items() if count == 0)
    visited = 0
    while ready:
        visited += 1
        for sid in children[ready.popleft()]:
            pending[sid] -= 1
            if pending[sid] == 0:
                ready.append(sid)
    require(visited == len(stories), "Dependency cycle: " + ", ".join(
        sid for sid, count in pending.items() if count))
    return by_id


def select(prd, active=None):
    by_id = validate(prd)
    if active is not None:
        require(active in by_id, f"Unknown active story: {active}")
        story = by_id[active]
        if story["passes"]:
            return {"state": "blocked", "reason": f"Active story {active} already passes; reconcile progress first"}
        deps = [dep for dep in story.get("dependsOn", []) if not by_id[dep]["passes"]]
        if deps:
            return {"state": "blocked", "reason": f"Active story {active} awaits: {', '.join(deps)}"}
        return {"state": "ready", "story": story}
    unfinished = [story for story in by_id.values() if not story["passes"]]
    if not unfinished:
        return {"state": "all_passed", "count": len(by_id)}
    ready = [story for story in unfinished
             if all(by_id[dep]["passes"] for dep in story.get("dependsOn", []))]
    # A valid, nonempty DAG always has a runnable unfinished node.
    return {"state": "ready", "story": min(ready, key=lambda story: story["priority"])}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--active", help="Pin an unfinished story across retries")
    args = parser.parse_args(argv)
    try:
        prd = json.loads(args.path.read_text(encoding="utf-8-sig"),
                         object_pairs_hook=unique_object, parse_constant=reject_constant)
        result = select(prd, args.active)
    except (OSError, ValueError) as exc:
        result = {"state": "invalid", "reason": str(exc)}
    print(json.dumps(result, ensure_ascii=True))
    return 0 if result["state"] in ("ready", "all_passed") else 2


if __name__ == "__main__":
    sys.exit(main())
