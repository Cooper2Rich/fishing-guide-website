# PRD and progress

Use this format for conversion or generic execution. Repository-native runners retain their own contracts.

## Convert

Preserve the accepted scope and stable requirement/issue identifiers. Break work into stories that each produce one verifiable change in one context: a migration, an endpoint, a component, a filter. Split broad objectives before execution; retain a mapping from original requirements to the resulting stories. Do not invent product choices to make a story runnable.

Use the upstream fields below. Add `dependsOn` when there are dependencies; lower `priority` numbers run first, and file order breaks ties. Dependency readiness takes precedence over priority. New stories start with `passes: false`; retain verified status when resuming.

```json
{
  "project": "Tasks",
  "branchName": "ralph/task-filter",
  "description": "Filter existing tasks by status",
  "userStories": [
    {
      "id": "US-001",
      "title": "Filter tasks by status",
      "description": "Show all, open, or completed tasks using the existing status field.",
      "acceptanceCriteria": [
        "The filter offers All, Open, and Completed; All is initially selected.",
        "Selecting Open hides completed tasks; selecting All restores them.",
        "An empty result shows the existing empty-state component.",
        "Verify filter changes and empty results in the browser."
      ],
      "priority": 1,
      "dependsOn": [],
      "passes": false,
      "notes": ""
    }
  ]
}
```

Before saving, add the actual repository check commands and expected outcomes to the contract or a pointed-to shared check section. Include applicable tests, lint, typecheck, build, migrations, and generated-artifact checks; do not mandate tools absent from the project. Each criterion must distinguish success from a plausible wrong implementation. UI stories need observable interaction and visual checks, using the available browser tools rather than a named Claude-only skill.

Validate with an available Python 3 interpreter (the helper uses only the standard library):

```text
python <skill-directory>/scripts/prd.py <ralph-directory>/prd.json
python <skill-directory>/scripts/prd.py <ralph-directory>/prd.json --active US-001
```

Exit 0 returns `ready` and the full selected story, or `all_passed`. Exit 2 returns `invalid` or `blocked` with a reason. The helper is read-only: it validates structure and dependencies, not semantics, repository identity, or completion evidence. Inspect those yourself.

## Durable progress

Start `progress.txt` with repository identity/root, feature branch, starting commit, pre-existing changed paths, check commands, and effective runtime choices. Append one short event at dispatch and one at settlement: invocation/iteration, story, worker handle, outcome, commit or diff fingerprint, criterion evidence, check results/log paths, new learnings, and exact next action. The latest event determines the active story and remaining launch allowance. Record a worker handle immediately after launch to support interruption recovery.

Read only the run header, reusable learnings, and entries relevant to the selected story. Put raw logs in separate files. Promote a useful convention to `AGENTS.md` once, then point to it instead of duplicating it.

Before replacing a different feature's PRD, copy its existing PRD, progress, and receipts into a unique timestamped archive directory and verify the copies. Only then initialize the new pair. If a legacy queue/handoff exists, inspect its schema and evidence, preserve an archive, map its full scope/status/dependencies, and record the migration. Never infer completion from a legacy status without evidence.

For each status update, reread the current PRD, preserve unrelated fields, write UTF-8 JSON to a temporary sibling, then replace the original atomically. Keep only one active orchestrator. On resume, reconcile recorded commits and evidence before changing a flag; a changed requirement invalidates its old completion evidence.
