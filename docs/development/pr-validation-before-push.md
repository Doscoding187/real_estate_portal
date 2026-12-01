# Pull request validation before push

Use this checklist before pushing source changes to a pull request. Its purpose
is to catch failures in the same gates GitHub runs before paying for another
full PR run.

## 1. Map the change to CI

Inspect the applicable workflow in `.github/workflows/` and identify its exact
commands for the changed files and behavior. Do not assume a focused unit test
also runs lint, type checking, builds, or database contract checks.

For application, server, and shared TypeScript changes, the CI `Lint &
TypeCheck` job currently runs these commands in order:

```bash
pnpm run lint:tsnocheck-baseline
pnpm run lint:check
pnpm run type-check
```

Run the same commands locally before pushing when that CI job applies. A
file-scoped ESLint command is useful for quick feedback, but it does not replace
the repository-wide `pnpm run lint:check` gate. The `pnpm run type-check`
script is the CI command; do not substitute another type-check script.

## 2. Run behavior tests for the change

Run focused tests for the changed behavior, then any additional workflow gates
required by the change. Use the repository's documented authority for database
tests and operations. A focused test result proves only that test's scope; do
not report it as a full CI pass.

Long-running suites may be impractical to repeat locally for every small
change. If one is skipped, state that explicitly and expect its GitHub gate to
remain outstanding.

## 3. Review before publishing

Before pushing, run `git diff --check`, inspect the final diff and worktree
status, and confirm the checks above passed. Report the exact commands and
results, including any skipped checks. Do not describe a change as fully
validated when only focused tests have run.

## 4. Handle GitHub reruns correctly

When a GitHub job fails, identify the failed job and whether the failure is a
code defect or a transient runner/service issue. A rerun checks the same commit
that originally triggered it. Use a failed-job rerun for a transient failure
that needs no code change. After changing code, run the relevant local gates
before pushing; a new push triggers the pull request workflow for the new
commit.
