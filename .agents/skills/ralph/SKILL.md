---
name: ralph
description: Convert a settled PRD or issue queue into small executable stories, or run Ralph sequentially with fresh Codex workers and durable progress. Use for Ralph conversion, execution, or resumption; not ordinary single-task implementation or parallel issue sweeps.
metadata:
  short-description: Small stories, fresh Codex contexts, verified progress
---

# Ralph

One small story per iteration. Fresh Codex context each iteration. Memory lives in Git, `prd.json`, and `progress.txt`. Follow the [snarktank/ralph pattern](https://github.com/snarktank/ralph), with evidence checked before advancing.

## Choose the path

- **Convert only:** Read [PRD format](references/prd-format.md), turn the settled requirements into stories, validate, and return the file. Conversion alone does not start implementation.
- **Run or resume:** Read repository instructions and inspect existing state first. If an accepted repository controller exists, use its audit/plan and execution commands. Its queue, runtime, review, and integration contract govern; keep its state format. Apply [efficient execution](references/efficient-execution.md) without installing another controller.
- **Otherwise:** Use the generic loop below. An issue queue is an input adapter: snapshot its authorized implementation scope into the same PRD format. Exclude tracking groups; retain external prerequisites as explicit blockers. Resolve material product decisions before starting their dependent work.

## Prepare once

1. Resolve the repository, requested scope, branch, and baseline. Record pre-existing changes and preserve them. Safely switch to the requested branch, or create it from the user/repository base (otherwise the verified default branch). Use a suitable isolated checkout if changes overlap. Never reset or stash unrelated work automatically.
2. Reuse the existing Ralph directory; for a new run use `.codex/ralph/`. Read [PRD format](references/prd-format.md) to create or validate `prd.json`. Keep one authoritative task list. Archive the old run **before** replacing it for another feature. Reconcile legacy `queue.json` and handoffs once instead of maintaining both formats.
3. Select one available worker mechanism: native subagents with `fork_turns="none"`, otherwise a fresh `codex exec` process per iteration. For CLI details read [Codex execution](references/codex-execution.md). This skill delegates sequential implementation workers; workers do not delegate again. If fresh workers are unavailable, stop before implementation.
4. Honor explicit user runtime choices, then repository requirements, otherwise inherit the configured model, reasoning, and service tier. Check any mandatory capability before editing. Do not install a custom agent profile, force a token window, or enable Fast mode just to run Ralph.
5. Resolve an iteration limit from the user or repository; default to **10 worker launches per invocation**, including retries. Record the limit, launch count, active story, worker handle, baseline, runtime choices, and next action in `progress.txt`. Resuming after an interruption keeps the remaining allowance; increase it only on an explicit new run/continue request. Start no second worker while one may still be active.

Keep run artifacts out of implementation commits unless the repository tracks them by design. Git history stores implementation; `prd.json` stores story status; `progress.txt` stores concise evidence and recovery notes. No separate queue, parent handoff, or rolling next-ten list is needed.

## Run the loop

1. **Select.** Validate the PRD with `scripts/prd.ts` and choose the lowest numeric priority unfinished story whose dependencies pass; ties follow file order. Pin an unfinished active story across retries. Confirm the requested branch and previous accepted commits are present.
2. **Dispatch.** Persist the incremented launch count and active story before launching. Give exactly one fresh worker the absolute repository and state paths, selected story's complete contract, relevant source pointers, baseline/unrelated changes, required checks, and [worker instructions](references/worker.md). Pass only useful progress entries and reusable learnings, not the orchestration chat or the whole backlog.
3. **Wait.** Let that worker implement and validate the selected story. Continue within this iteration while useful; milestones do not require resets. Keep raw logs in run files. Poll at sensible intervals and report meaningful progress.
4. **Check.** Inspect the final diff and worker evidence against every criterion. Confirm required local checks ran against the current candidate, including browser verification for UI behavior. Reuse valid evidence; rerun only invalidated checks or checks the repository requires at this boundary. A success phrase or process exit code is not evidence.
5. **Accept and persist.** After local checks pass, commit only the story's reviewed changes under repository conventions (default `feat: <id> - <title>`). Then satisfy required review/CI/integration gates against that revision within existing authorization; keep `passes: false` while gates remain. A no-change finding needs criterion-by-criterion evidence against an existing commit. Record the accepted commit, criterion evidence, check results, and useful learnings in `progress.txt`; then atomically replace `prd.json` to set only that story's `passes` to `true`. The orchestrator owns commits and state in generic mode. Preserve explicit user instructions against committing and record equivalent diff-bound evidence instead; if a required gate needs a commit, report that conflict.
6. **Repeat or stop.** Release the finished worker. Select another story only after acceptance. For incomplete work, keep `passes: false`, record changed files, tested revision, failure and exact next action, and use a fresh worker on the **same** story if a concrete recovery path and launch allowance remain. Keep its partial changes. Stop on a required decision/external prerequisite, two consecutive attempts with the same failure and no new implementation or validation evidence, or the launch limit.

If commit hooks or integration change tested inputs, rerun affected gates before acceptance. On interruption, reconcile the active worker, Git, progress receipts, and PRD before relaunching. If a commit exists but its flag was not written, verify its receipt and finish the state update; do not reimplement it. If evidence is missing or stale, verify first. Persist any limit/blocker before ending the turn.

## Finish

Report **complete** only after every in-scope story passes and all required run-level gates pass at the required revision. `scripts/prd.ts` reporting `all_passed` is a status check, not proof. Emit `RALPH_COMPLETE` only then.

Otherwise report `RALPH_BLOCKED`, `RALPH_LIMIT_REACHED`, or `RALPH_CONFIGURATION_UNSUPPORTED` with the active story, exact cause, remaining work, state path, and next action. Partial progress remains resumable. Pushes, tracker mutations, deployment, and new user-facing chats require authorization from the request or repository workflow.
