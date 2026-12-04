# Prompt for a Claude Code session — full codebase cleanup and folder hygiene

Start a fresh Claude Code session in the repo root on the dev PC, in auto mode, and paste everything below the
line. It runs in phases with a stop for your approval before anything is deleted or moved.

---

Run a full cleanup of Sound is blue: unused code, forgotten tests and temp files, folder structure,
`.gitignore`, and the transient-vs-durable file policy. Use the `devflow:refactor` and `devflow:delegate`
skills (explorer/test-runner agents for the wide reading and the test runs; keep only their conclusions here).
Work on branch `chore/cleanup-<phase>` per phase, one PR per phase, squash-merged only when I say "publish".

## Hard limits
- Never delete or move anything under `backend/data/` content (user data: `app.db*`, `soundscapes/`,
  `directivities/`, `bug_reports/`, `logs/`, `study/`) or the CA clone's `examples/results/`. Never touch `.env*`.
- No deletion, move or rename before I approve the Phase 1 inventory. Untracking (`git rm --cached`) counts as a
  deletion for approval.
- Behaviour must not change: same gates and test counts before and after each phase (baseline first).
- Production deploys from `master`: anything that changes paths used at runtime (temp/data folders, static
  assets, scripts the supervisor or `C:\soundisblue\*.ps1` call, `deploy/`) must be listed with its production
  impact and get its own PR.

## Phase 0 — Baseline
Record: `tsc --noEmit` errors, vitest counts, pytest counts (full backend suite), ruff F,E9 count per folder,
`python scripts/gen_code_map.py --check`, repo size by top folder (`git count-objects -vH`, `du` of untracked).

## Phase 1 — Inventory (report only, no changes) → `docs/reports/<date>-cleanup-inventory.md`
For every item: path, evidence, proposed action (delete / move / untrack / keep / ask), risk, production impact.
1. **Unused frontend code**: run `pnpm dlx knip` (exports, files, dependencies, unlisted deps); confirm each hit by
   grep (dynamic imports, string-based lookups, barrels) before proposing deletion. Unused npm dependencies.
2. **Unused backend code**: `vulture backend --min-confidence 80` (exclude `pffdtd_backend/`, vendored),
   unrouted routers, services not instantiated in `main.py`, job types never enqueued, constants never read
   (grep each `config/constants.py` name), Pydantic schemas never used, unused requirements.
3. **Tests**: tests that are skipped forever, duplicated, import removed code, or live outside `backend/tests` /
   next to frontend sources inconsistently; benchmark scripts vs tests (`backend/tests/benchmarks`); tests with no
   assertion.
4. **Stray files**: root clutter (`dump.rdb`, `session.json`, `notch_debug.b64`, `nul`, `__pycache__`, PNGs),
   `mightbeusefullater/`, `ui-testing/`, `demo/`, `gemini/`, `static/`, `src/` (Grasshopper components — do they
   belong in the compas_acoustics repo?), scripts in `backend/temp/` (e.g. `reciprocity_report.py`), one-off
   scripts in `scripts/` and `backend/scripts/`, old plans in `docs/`, the BMad leftovers and the stale
   `.claude/worktrees/` folder and `.claude/skills/ui-verify` + `playwright-cli` (superseded by devflow and the
   built-in browser pane).
5. **Transient vs durable** — the temp janitor deletes `backend/temp/` content older than
   `TEMP_JANITOR_MAX_AGE_H` (24 h, `utils/file_operations.py: janitor_cleanup_temp`):
   - list every writer into `backend/temp/` (grep the constants and `Path` joins) and flag outputs a user can
     still reference after 24 h (saved soundscapes pointing at temp IRs/audio, share links, finished
     simulations, PFFDTD fields used by heatmaps) → must move to `backend/data/` or be copied on save;
   - list everything in `backend/data/` that is regenerable or a cache (`peaks/`, `tfhub_modules/`, models,
     `__pycache__`) → should be cache/temp, and static reference assets (`BBCSoundEffects.csv`, `yamnet_*`,
     `AudioSet_classes.py`, `n8n_scenarios.json`, test geometry `.obj/.3dm`) that are gitignored today because
     `backend/data/` is → propose a tracked `backend/assets/` (or LFS/download script) so a new machine gets them;
   - secrets at rest: list any credential persisted in saved project files and every route that could serve
     those files; propose not persisting credentials.
6. **Folder structure**: where the current layout breaks the AGENTS.md conventions (files outside their layer,
   >400-line files except `page.tsx`, frontend folders with mixed concerns, `frontend/src/contexts` empty), and a
   target tree with the rule for where new things go (new service, new store, new job type, new script, new
   report/plan/ADR, new test, new static asset, new temp output). Keep moves minimal: only where the gain is clear.
7. **`.gitignore`**: rewrite proposal grouped by purpose (Python, Node, OS/editor, runtime data, temp, Claude/
   Cursor local state), removing the template noise (Django, Scrapy, Sphinx, PyInstaller…) that this repo never
   uses, and checking nothing tracked becomes ignored (`git ls-files -ci --exclude-standard`).
8. **CI**: `.github/workflows/build.yml` triggers on `main` but the branch is `master`; `pr-checks.yml` expects a
   root `CHANGELOG.md`. Propose a real CI (tsc, vitest, ruff F,E9, CPU pytest with GPU tests marked/skipped,
   `gen_code_map.py --check`).
9. **Headers**: 389 source files have no header comment/docstring (see `docs/agents/MAP.md` "(no header)");
   propose adding one-sentence headers, folder by folder.

Stop here and ask me to approve the inventory item by item (group the obvious ones).

## Phase 2+ — Execute approved items, one PR per group
Order: (a) stray files + `.gitignore`; (b) dead code frontend; (c) dead code backend; (d) tests; (e) transient vs
durable moves (production-impacting, with a migration note for existing files); (f) folder moves with updated
imports, AGENTS.md "Where things live", `.cursor/rules/*.mdc` globs (+ `python scripts/sync_claude_rules.py`),
`ARCHITECTURE.md`, regenerated `docs/agents/MAP.md`; (g) CI; (h) headers.
Each PR: gates + tests equal to the baseline (report the numbers), `/code-review` medium for (c), (e), (f).

## Done when
The inventory report is approved and every approved group has a PR whose Validation block shows the baseline
counts unchanged, `gen_code_map.py --check` passes, and AGENTS.md documents where new folders/files go and the
transient-vs-durable rule.
