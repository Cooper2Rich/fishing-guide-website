# Codex CLI fallback

Use when native fresh subagents are unavailable or the repository requires CLI workers. Check the installed `codex exec --help` once. Use a **new `codex exec` invocation for each iteration**; `resume`, `fork`, and inherited chat history defeat the fresh-context boundary.

Write the scoped story contract and worker instructions into a UTF-8 prompt file. Run from the target repository, with a unique result path for this iteration:

```powershell
$workerPrompt = Get-Content -LiteralPath $promptPath -Raw
$workerPrompt | codex exec -C $repoPath -s workspace-write -o $resultPath -
$workerExit = $LASTEXITCODE
```

`$promptPath`, `$repoPath`, and `$resultPath` must be resolved absolute paths. Use argument arrays for explicit model/config overrides, never a shell command assembled from task text. On other shells, send the prompt file through stdin with normal shell quoting.

Inherit configured authentication, model, reasoning, and service tier unless an explicit user/repository requirement calls for an override. The example grants repository writes within the workspace sandbox; use it only within the current authorization and adapt to a stricter policy when required. A CLI process may have different defaults from the app: verify required choices at launch instead of assuming the app toggle propagates. Use only flags supported by this installation. Do not add approval/sandbox bypass flags for convenience. A permissions or authentication failure is a configuration blocker.

Persist the process/session handle when the execution tool returns it. Wait for that process to finish before reading its final report or launching another. Read the exit code and the unique final-message file; retain stderr/logs for failures. A zero exit code proves only that the process ended successfully, not that the story passed. A nonzero exit can leave useful changes: reconcile them and apply the main skill's retry/stop rule.

When resuming orchestration, inspect the saved process handle first. Do not launch a duplicate writer if its state is unknown. Stop/settle an old worker before retrying. Keep the existing Codex chat as orchestrator; fresh workers do not require creating user-facing chats.

References: [non-interactive mode](https://developers.openai.com/codex/noninteractive/) and [CLI reference](https://developers.openai.com/codex/cli/reference/). Installed help is the source for supported flags.
