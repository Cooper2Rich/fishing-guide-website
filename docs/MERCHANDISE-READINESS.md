# Merchandise specification readiness

Planning revision: November 9, 2026. Historical verification below was observed November 8, 2026 and was not rerun for this revision. Scope: documentation and read-only local verification only.

## Result

**Product decisions confirmed; Ralph execution readiness Blocked.** The [PRD](MERCHANDISE-PRD.md) contains 22 requirements, REQ-201–REQ-222, with acceptance criteria, dependencies, planned commands, pass conditions, and evidence. The [breakdown](MERCHANDISE-TASKS.md) contains 14 proposed entries, M-00–M-13, including research and release checkpoints. No implementation, issue publication, provider operation, deployment, commit, or push was performed.

The legacy root PRD remains intact apart from a supplement link; unchanged requirement IDs were preserved. ADR-0001 records the completed owner confirmation rather than leaving it pending.

## Existing verification baseline

Environment observed: Node v24.19.0; npm 11.17.0.

Command executed from the repository root:

`node --test production/test/merchandise.test.ts production/test/stripe.test.ts production/test/customer-access.test.ts production/test/capabilities.test.ts production/test/mail.test.ts`

Result: exit 0, 50 tests passed, zero failed/cancelled/skipped. These establish existing Square, trip Stripe, private access, capability, and mail seams only. They do not verify a Stripe/Printful merchandise integration. Full `npm --prefix production run check`, local-D1 suites, and browser suites were not run for this documentation task.

## Future acceptance-command baseline

All nine focused completion command groups were attempted once. None establishes the proposed behavior:

| Group | Observed result | Meaning |
| --- | --- | --- |
| Catalog/cart | Exit 1, missing new test file | No behavior-reaching red evidence |
| Quote/Checkout/payment | Exit 1, missing new test file | No behavior-reaching red evidence |
| Order lifecycle | Exit 1, missing new test file | No behavior-reaching red evidence |
| Printful | Exit 1, missing new test file | No behavior-reaching red evidence |
| Guest access/claims | Exit 1, missing new test file | No behavior-reaching red evidence |
| Mail plus merchandise D1 | Exit 1, missing new test files | No behavior-reaching red evidence |
| Merchandise D1 | Exit 1, missing new test file | No behavior-reaching red evidence |
| Browser | Exit 1, missing new test file | No behavior-reaching red evidence |
| Merchandise gates plus existing capabilities | Exit 0; only 5 existing capability tests ran | Incomplete coverage, not a pass for REQ-222 |

The observed existing-only success is why the completion contract now mandates file-presence preflight plus named requirement-case coverage. Do not claim a red/green cycle from missing-file failure or unrelated existing tests.

## Structural audit limitation

The prescribed Python audit was attempted:

`python C:/Users/CooperRich/.codex/skills/prd/scripts/prd_tools.py audit docs/MERCHANDISE-PRD.md --json-out docs/MERCHANDISE-PRD.audit.json`

It could not run: the Windows `python` alias reported "Python was not found" and exited 9009. No Python installation was made. The accompanying JSON report explicitly distinguishes a local Node structural cross-check from the unavailable prescribed Python auditor; it must not be presented as a successful run of `prd_tools.py`.

## Semantic review

- **Singular/bounded:** One merchandise replacement objective, split into draft dependent tasks, with explicit no-provider/no-deployment limits and independent trip behavior.
- **Necessary/atomic:** Each requirement states one observable boundary; acceptance cases cover its happy path, failure paths, and negative authorization. Cross-cutting D1/browser/readiness requirements prove different boundaries rather than stand in for feature tests.
- **Traceable/falsifiable:** REQ-201–REQ-222 each name a future verification command and evidence; the completion contract covers every ID. Tests must execute the named behaviors, not merely exist.
- **Agent-runnable:** Intended checks use repository-root Node/npm commands, synthetic provider transports, actual isolated local D1, and a future disposable browser runner. No undisclosed credentials or owner judgment belongs in offline test assertions.
- **Implementation prerequisites:** The user confirmed the proposed seams and breakdown on November 9, 2026. Future tests are intentionally added one behavior at a time; their current absence prevents completion claims rather than starting an otherwise unblocked slice. Exact numeric engineering bounds and four provider/dispatch facts remain M-00 prerequisites; the spec does not pretend these were settled by a product-policy answer.
- **Not release proof:** Owner-approved real products, prices, tax obligations, funding, supplier/notification behavior, and account-wide capacity require separate evidence and authorization.

## Unblocking sequence

1. Obtain a separate request to execute M-00 research/contract verification; establish provider-enforceable cost limits, destination/expiry handling, webhook trust, and cancellation/submission recovery without weakening confirmed policy.
2. Define finite technical constants and acceptance fixtures; return any material promise/spending-policy changes to Tyson. Recheck provider terms/API versions.
3. Use the user-approved vertical slices and confirmed test seams. Under a separately authorized implementation/test task, start an unblocked behavior with one meaningful failing assertion, implement only enough to pass, and repeat. Add persistence, browser/D1 cases, notification intents and recovery with the behavior that needs them. Do not create every acceptance file upfront.
4. Make the prescribed Python auditor available, run it, review every finding, and rerun the semantic/readiness audit. Do not mark Ralph-ready just because a structural check passes.
5. Publish tracker tickets or start implementation only when separately requested. After implementation, complete all offline commands before seeking narrowly scoped provider testing and eventual launch approval.

## TDD planning revision

The former whole-shop persistence task is replaced by behavior slices in the task breakdown. The user approved the seams and breakdown on November 9, 2026; implementation and publication still require a separate request. Full nine-file presence, named REQ coverage, D1/browser matrices and regression checks apply when claiming offline completion. They are not startup prerequisites. Provider evidence, finite engineering contracts and the unavailable prescribed auditor remain unresolved; no new provider facts or test results are claimed. The November 8 audit JSON is historical evidence, not an audit of this revised plan.
