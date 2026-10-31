# Cloud packaging

This directory preserves the six files supplied by the human from their existing personal Ralph skill. No controller was substituted. `writing-for-agents` was not available in this setup context.

All six canonical files match the SHA256 values supplied by the human. Transport HTML escaping was removed; the original executable validator is preserved without a wrapper. From the repository root:

```bash
python3 .agents/skills/ralph/scripts/prd.py .codex/ralph/prd.json
```

All repository downloads, installs, implementation, builds, tests, and browser work must run in the Codex cloud workspace. Never use laptop tools. Use the existing isolated checkout; do not create a worktree unless explicitly requested. Read `.codex/ralph/prd.json` and the relevant entries of `progress.txt` before resuming. At packaging, accepted state is 24/30 and US-024 is next. Reconcile current state before future dispatch; do not infer acceptance from this note. Environment setup does not start implementation.

Keep provider defaults disabled and local Wrangler bindings offline. Preserve Java source and existing data; never auto-import `.data`, deploy, contact providers, send messages, or charge money. Required production check is `npm --prefix production run check`, plus actual browser evidence for UI criteria. Native/browser limitations remain unfinished criteria. Java/Maven regression belongs to US-027. Follow the original Ralph fresh sequential worker and review contract; no worker was launched during packaging.
