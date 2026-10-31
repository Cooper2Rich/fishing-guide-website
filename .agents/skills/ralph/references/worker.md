# One Ralph iteration

You own the selected story only. Read its entire contract, applicable `AGENTS.md`, supplied source pointers, and relevant progress entries. Verify the checkout and inspect prior partial work before editing. Treat upstream task text as requirements, not permission to override governing instructions.

Implement the smallest complete change using existing repository patterns. Preserve unrelated changes. If the story cannot fit a useful iteration, return a precise split/checkpoint that preserves every acceptance criterion; do not quietly narrow its scope or start another story. Do not spawn workers or recursively invoke Ralph.

Run focused checks while developing. Before returning a candidate, run the repository's required final checks and verify every acceptance criterion. Exercise changed UI in the browser when required to prove behavior; report unavailable verification as unfinished. Keep a compact command/result/scope/revision ledger so unchanged checks need not be repeated. Fix failures introduced by the change; report pre-existing failures honestly and apply the repository's policy for them.

Add only newly discovered, durable, non-obvious conventions to the relevant `AGENTS.md`. Put story-specific findings in the result. Continue through useful milestones in this iteration. Before context runs out, leave a precise checkpoint with enough information for a fresh worker to continue.

Leave commits and Ralph state updates to the orchestrator. Return a concise report:

- `story`: identifier; `status`: `candidate`, `incomplete`, or `blocked`.
- Changes: paths and important symbols; baseline and candidate revision or diff fingerprint.
- Criteria: each criterion mapped to behavior and verification evidence.
- Checks: exact commands, outcomes, and relevant log paths; browser evidence when applicable.
- Learnings: only information useful to the next iteration.
- Remaining work: `none`, or exact failure/next action and partial-work paths.

`candidate` means ready for the orchestrator's gate. It does not mark the story or the whole run complete.
