# Efficient execution

Shared with repository-native and legacy Ralph launchers; preserve their worker lifecycle and completion contract.

- Read scoped sources once. Keep path, governing section, revision, decision, and reopen trigger. Reopen changed or uncertain sources; repository-required source reads still apply.
- Use focused checks during development. Record command, result, covered inputs, revision/diff fingerprint, and evidence path. Reuse results only while those inputs and the required evidence binding remain valid.
- Run every repository-required final check, review, CI, and integration gate at its required boundary. After repairs, rerun invalidated checks and any mandatory final suite. Avoid redundant validation of unchanged inputs.
- Continue useful work within the current iteration; milestones are checkpoints, not restart triggers. Reserve room for validation and a precise handoff. Follow the runner's context/iteration limit; compaction is not proof of completion.
- Persist the next action and partial-work paths before stopping. Read the latest reliable context measurement if available; missing telemetry is not zero usage. Retain the launcher's time/event fallback limits. After successful compaction, retire an obsolete context-stop timer only when a fresh measurement confirms headroom.
- Honor requested model, reasoning, and service tier. When Fast is explicitly selected, propagate it using options verified for the installed runtime; a launcher that ignores user config cannot inherit it. Distinguish requested settings from confirmed delivery. Never force a paid tier or smaller model to optimize an unspecified budget.

The legacy launcher imports `scripts/read-context-usage.ps1`. Keep that helper available while the caller exists; generic Ralph does not require token telemetry.
