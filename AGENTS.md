# Repository instructions

## Verification

From the repository root, run `node production/scripts/check.ts` to rerun the
steps and tests affected by your changes. Add `--all` to run everything.
Select steps by name, as in `node production/scripts/check.ts typecheck lint`.
The names are `browser`, `typecheck`, `lint`, `test`, `worker`, and `public-review`.
To run one test file, use `node --test production/test/<name>.test.ts`.
Tests that read generated browser assets need `node production/scripts/build-assets.ts` first.

The Worker and its npm commands live in `production/`. The check builds
`dist/worker-assets/` inside that directory from `browser/`, `styles/`, and
`public/`. Search the long PRDs in `docs/` for the behavior you are changing.

## Agent skills

### Issue tracker

Specs and tickets live in GitHub Issues for `Cooper2Rich/fishing-guide-website`. Read [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) before fetching or publishing work.

### Triage labels

Use the five canonical triage labels. Read [docs/agents/triage-labels.md](docs/agents/triage-labels.md) before classifying issues.

### Domain docs

Single-context layout: root `GLOSSARY.md` and `docs/adr/`, created when needed. Read [docs/agents/domain.md](docs/agents/domain.md) before exploring domain behavior or recording decisions.
