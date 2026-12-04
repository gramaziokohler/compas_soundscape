---
status: done (PR 8 not started; record: docs/decisions/2026-12-deep-clean.md)
date: 2026-12-04
baseline: tsc 0 errors, vitest 58 files / 370 tests, pytest 478 passed / 3 skipped, ruff F,E9 1362 (102 without vendored and scratch files)
recovery-tag: pre-cleanup-2026-12
---

# Deep clean of soundisblue + leaner agent context

## Context

The repo carries dead features (impact sound, AudioLDM2, Freesound), scratch files, template residue, stale docs
and oversized agent instructions. Agents pay for all of it in context and wrong turns. Three read-only surveys
(backend, frontend, auxiliary files) plus the existing inventory `docs/reports/2026-12-03-cleanup-inventory.md`
(IDs A/B/F/G/T/C/H, still `awaiting-approval`) give an evidence-backed list. This plan executes that inventory,
adds what it lacks, and installs a guard so the repo stays clean.

**Decisions already made by the user (2026-12-04):**
- Dormant code: **delete, tag first** (`pre-cleanup-2026-12` on `master`) + one ADR listing what was removed.
- Delivery: **several PRs by area**, each with its own gates (each merge deploys).
- Remove: impact sound chain, AudioLDM2, TangoFlux training code, third-party doc dumps + unread data,
  Grasshopper plugin (`src/`, its endpoint and its rule), Opencode support.
- `backend/tests/benchmarks/`: keep, fence off (pytest marker + rule note).
- Keyword index: `docs/agents/GLOSSARY.md`, always loaded, CI-checked, and agents **ask to add** new terms.
- Also: shrink/split `ARCHITECTURE.md`, rewrite agent docs, permanent dead-code guard in CI, critical look at
  file locations (root clutter). No splitting of oversized source files in this effort.

**Out of scope (tracked in the inventory, need their own work):** security items S1–S5, persistence bugs D2–D4,
the failing BRAS test T1, layout refactors L1–L3.

## How "used" is defined (the differentiation method)

A symbol or file is **used** if it is reachable from an entry point, or listed in an allowlist with a reason.
Everything else is dead and fails CI.

| Layer | Entry points | Tool | Allowlist |
| --- | --- | --- | --- |
| Frontend files/exports/deps | `src/app/**/{page,layout,route}.tsx`, tests, `next.config.ts`, URL-loaded `public/assets/worklets/*` | **knip** (`frontend/knip.json`) | `ignore` entries in `knip.json`, each with a comment |
| Frontend locals/imports | — | `tsc` with `noUnusedLocals` + `noUnusedParameters` in `tsconfig.json` | `_`-prefixed names |
| Backend functions/modules | `main.py`, `workers/worker_main.py`, `scripts/`, tests | **vulture** (`--min-confidence 80`, excl. `pffdtd_backend`, `temp`, `data`) | `backend/vulture_allowlist.py` (Pydantic fields, FastAPI handlers, test-only harnesses) |
| HTTP surface | routes registered in `main.py` | new `scripts/check_api_surface.py`: every route path must appear in `frontend/src` | `EXTERNAL_CALLERS` dict in the script (`/api/healthz` → supervisor, `/api/queue/status` → loadtest, …) |
| Constants/schemas | — | covered by vulture (backend) and knip (frontend) | same files |
| CSS tokens | `globals.css` custom properties | new `scripts/check_css_tokens.py`: each `--token` must be referenced by `var(--token)` or its mapped Tailwind class; reports hex/rgb literals in `.ts/.tsx` | inline `/* keep: reason */` |
| Agent docs | paths/symbols named in `GLOSSARY.md`, `.mdc` rules, `ARCHITECTURE.md` | new `scripts/check_doc_paths.py`: every backticked repo path must exist | — |

What tools cannot see (subscribed-but-unread stores, always-true flags, store fields nobody reads) is removed by
hand in PR 2 from the survey lists.

## PRs, in order

Step 0 (no PR): `git tag pre-cleanup-2026-12 master && git push origin pre-cleanup-2026-12`; re-run the baseline
(tsc, vitest, full pytest, ruff F,E9) and record it. Commit the inventory report and this plan as
`docs/plans/2026-12-04-deep-clean.md` (`status: active`).

### PR 1 — `chore/cleanup-stray` (inventory A + G, root layout)
- Delete tracked strays: `frontend/.b`, `frontend/let`, `backend/tasks.py`, `gemini`, `auto-deploy-watcher.ps1`,
  `skills-lock.json`, `.agents/`, `opencode.json`, `backend/.agents/`, `backend/.opencode/`,
  `frontend/.claude/skills/playwright-cli/` (+ `@playwright/cli`, `@playwright/test`, `playwright.config.ts`),
  `frontend/package-lock.json`, Next template SVGs in `frontend/public/`, backend-root scratch scripts (A15, A16),
  `backend/pachyderm_api_reference.txt`, `pyroomacoustics_doc.md`, `elipsoid_split.stl`, unread files under
  `backend/data/` (`BBCSoundEffects.csv`, `test_file.3dm`, `MeasurmentRoom_medium.obj`, `AudioSet_classes.py`,
  `peaks/*.reapeaks`) after one more reader grep each, `CONTRIBUTING.md`, `demo/video/CLAUDE.md` (duplicate),
  `src/` (Grasshopper), `docs/prompts/`, done plans.
- Untrack `frontend/.claude/settings.local.json`; delete on-disk leftovers (`nul` ×3, `mightbeusefullater/`,
  `ui-testing/`, `.playwright-cli/`, `static/`, root `__pycache__/`, `scripts/load_test.py`).
- Move: `frontend/src/Documentation/` → `docs/reference/speckle/` (fix comment paths in `lib/three/*.ts`);
  `soundisblue-cover.png` → `docs/assets/` (fix README); `docs/acoustic_job_scheduler_plan.md` → ADR in
  `docs/decisions/` (create folder); `docs/compas_acoustics_migration_plan.md` → delete (stale);
  `docs/diffraction_findings/` → `docs/reports/diffraction/`.
- `pyproject.toml`: replace with `backend/pytest.ini` + `backend/ruff.toml` (only what is used); delete the file.
- `.gitignore`: rewrite into groups, drop template noise (G1–G4).
- Root afterwards: `README.md`, `LICENSE`, `AGENTS.md`, `CLAUDE.md` (both must stay at root: the tools read them
  there), `ARCHITECTURE.md`, `.editorconfig`, `.env.example`, `.gitignore`, `requirements*.txt`.
- `requirements*.txt` stay at root in this PR: the production supervisor and CI hash/read them by path. Moving
  them to `backend/` is PR 8 (optional, coordinated with the production host).

### PR 2 — `chore/cleanup-frontend-dead` (inventory F + survey)
- Impact sound: delete `lib/audio/modal-impact-synthesis.ts`, `store/modalImpactStore.ts`, `types/modal.ts`,
  `apiService.analyzeModal/getModalMaterials`, `IMPACT_SOUND`/`IMPACT_MATERIALS`, the `modeVisualization*`
  props in `types/three-scene.ts`, the barrel lines in `store/index.ts`, `useModalImpactStore()` in `page.tsx`.
- 13 unused files (EntityInfoPanel, ReceiversSection, OrientationIndicator, captureSceneScreenshots,
  PrivacyNotice, state-utils, DAWTransportBtn, ButtonGroup, VerticalTabButton, useHorizontalScroll, 3 barrels).
- Unused `apiService` methods (`setDisplayName`, `listTtsCustomVoices`, `runPyroomacousticsSimulation`,
  `loadSpeckleModel`); 47 unused constants + second-order ones; dead types; unused exports (delete or un-export);
  AudioLDM2 leftovers (`SoundGenerationSection.tsx:796`, `constants.ts:927,935`, `api.ts:391`).
- Dead store fields/actions (survey list for uiStore, pyroomAcousticsStore, fileUploadStore, speckleStore, …):
  each re-verified by grep before removal; persisted stores keep tolerant deserialisation of old saved keys.
- ~95 unused locals/imports; the always-false `useSpeckleViewer` branch + flag; spiral-placement dead code.
- Remove `dotenv`. Add `knip` devDependency + `knip.json`; enable `noUnusedLocals`/`noUnusedParameters`.

### PR 3 — `ui/color-tokens` (the globals.css question)
- Dark palette is written twice (`@media` block and `html[data-theme="dark"]`) and has drifted
  (`--color-reduced-border`): keep one definition, apply it from both selectors. Fixes a real bug.
- Remove unused tokens (`--card-space-lg/xl`, `--color-sidebar-bg` mapping, `--color-pending`,
  `--animate-generate-spin`); merge duplicate-value tokens only where the meaning is the same.
- Replace colour literals in TS with tokens read at runtime (existing pattern in `ui-conventions.mdc` for
  Three.js/Canvas): `HOVER_OUTLINE.COLOR`, `'#002aff'` in `uiStore.ts`/`user-preferences-sync.ts`, mismatched
  fallbacks (`waveform-utils.ts`, `EqEditor.tsx`, `MiniIRWaveform.tsx`, `absorption-histogram-utils.ts`),
  `DAWClip.tsx`/`DAWDock.tsx` rgba, inline `boxShadow`, `'white'` style props. Gumball axis colours stay
  (documented exception). Add `scripts/check_css_tokens.py`.

### PR 4 — `chore/cleanup-backend-dead` (inventory B + survey; Strict-tier parts planned, `/code-review` medium)
- Impact sound: `routers/modal_analysis.py`, `services/modal_analysis_service.py`, `MODAL_ANALYSIS_*`, schemas,
  commented lines in `main.py`.
- AudioLDM2: `services/audioldm2_service.py`, branch in `audio_service.py:110-200`, `/api/versions` key.
- Freesound, `pachyderm-test.py` (+ `pythonnet`), `speckle_screenshot_service.py`, `speckle_demo.py`,
  `utils/transform_hrtf_json.py`, `llm_result_normalization.py`, `helpers.py`; TangoFlux `train.py`,
  `train_dpo.py`, `utils.py`, `cli.py`, `demo.py`.
- Dead functions (B4 list + `speckle_service.py:1604-2264` soundscape-data methods, sync LLM methods, OpenAI/
  Anthropic client leftovers); ~75 constants; dead schemas; unused imports.
- Endpoints with no caller: hybrid `status`/`crossover-estimate`, `library/health`, `pffdtd/materials`,
  `sed-model-info`, `speckle/model-entities`/`model-preview`, soundscape workspace delete,
  `pyroomacoustics/run-simulation-geometry` (Grasshopper gone; move loadtest to the Speckle variant or drop that
  scenario). Fix the shadowed duplicate `GET /api/workspaces` (remove the dead one in `workspaces.py`).
- `requirements.txt`: drop `importlib`, `pythonnet`, `numpy-stl`, `aiofiles`, `matplotlib` (after grep);
  `httpx` → `requirements-test.txt`.
- Tests: delete tests of removed code only; register `gpu` and `benchmark` markers; default run excludes
  `benchmark`. Add `vulture` to `requirements-dev.txt` + `backend/vulture_allowlist.py` +
  `scripts/check_api_surface.py`.

### PR 5 — `docs/architecture-overview` (changed 2026-12-04 on the owner's request: a short overview only, no
`docs/architecture/` folder; feature sections triaged into scoped rules or deleted. The text below is the original plan.)
- `ARCHITECTURE.md` (117 KB, ~35 dead paths, hand-written file trees) → root overview of ≤ 8 KB (system
  diagram, data flows, index) + `docs/architecture/<domain>.md` (audio-generation, acoustics-simulation,
  spatial-audio, speckle, jobs-and-workers, persistence, share-view, auth-workspaces, deploy). Delete all file
  trees (MAP.md is the generated one) and the BMad section. Written by `devflow:docs-writer`, one domain each.
- Add one-sentence headers to the 389 unheaded files (inventory H1, `devflow:implementer` per folder), then
  `python scripts/gen_code_map.py`.

### PR 6 — `docs/agent-context` (rules edits: the devflow hook asks you per file)
- New `docs/agents/GLOSSARY.md`: ~25 rows `term | also called | file | symbol` (orchestrator →
  `backend/services/llm_service.py` `LLMService.async_orchestrate_agent`; audio orchestrator →
  `lib/audio/AudioOrchestrator.ts`; card flow, autosave, job recovery, hybrid/crossover, auralization, grid
  pair/heatmap, share view, re-materialize, …). Imported from `CLAUDE.md` (`@docs/agents/GLOSSARY.md`) and
  added to Cursor's `global.mdc`.
- Auto-add rule (in `AGENTS.md`, mirrored in `global.mdc`): "When the user names a product term that is not in
  the glossary and it took a search to resolve, end the turn by asking whether to add it (term → file + symbol)."
  The edit goes through the existing rules-edit approval hook. Proposal to the toolkit repo: add the glossary as
  a routing target in `devflow:rules-upkeep` (separate toolkit PR, not this repo).
- `AGENTS.md` diet (20.9 KB → ~12 KB): drop the Scoped Rules table (frontmatter is the source; the glossary
  replaces its navigation role), compress the CA section to a pointer + the 3 never-rules, drop text duplicated
  in `global.mdc`/`persistence.mdc`/`run-app`; add "where new things go" table (inventory L5) and the
  "benchmarks: do not read unless asked" note.
- Rules: narrow `chrome-devtools.mdc` globs (today: every `.ts/.tsx`); split `acoustic-sim.mdc` (65 KB) into
  engine-specific rules with tighter globs (compas_acoustics / pyroomacoustics / PFFDTD+hybrid); delete
  `gh-csharp-components.mdc`; fix dead paths in `daw-timeline.mdc`, `ui-conventions.mdc`; remove Opencode
  mentions. Then `python scripts/sync_claude_rules.py`.

### PR 7 — `chore/ci-guards`
- `pr-checks.yml`: add knip (frontend job), vulture + `check_api_surface.py` (backend job), and a docs job running
  `gen_code_map.py --check`, `sync_claude_rules.py --check`, `check_doc_paths.py`, `check_css_tokens.py`.
  Align CI ruff selection with the local gate (`F,E9`). Add the new commands to AGENTS.md § Gates.

### PR 8 (optional, production-coordinated) — move `requirements*.txt` to `backend/`
- Needs the supervisor's path changed on the production host first (ask via the `Inter-computer communication`
  session), then CI paths, `deploy/*.md`, `rebuild_ca_integration.py`. Skip if the gain is not worth a
  production change.

## Execution

Main session plans and integrates; `devflow:implementer` executes one list per brief; `devflow:test-runner` runs
gates; `devflow:docs-writer` for PR 5. PRs 1–4 are independent of each other except shared edits to
`constants.ts`/`api.ts` (PR 2 before PR 3). Each PR: draft, assigned to `bouiz`, Auto-fix on; the user merges.
Close with ADR `docs/decisions/2026-12-deep-clean.md` (what was removed, tag to recover it) and mark the
inventory report `done`.

## Verification

Per PR, from the folders in AGENTS.md § Gates:
- `node node_modules/typescript/bin/tsc --noEmit` → 0 errors; `./node_modules/.bin/vitest run` → all pass.
- `"$PY" -m ruff check --select F,E9 .` (backend) ≤ baseline, 0 after PR 4 outside vendored code;
  `"$PY" -m pytest tests -q` → baseline passes (minus deleted tests), the one known BRAS failure unchanged.
- PR 2/4: `knip` and `vulture` report nothing outside the allowlists; `check_api_surface.py` exits 0.
- PR 1/2 (deps, config): `pnpm build` once.
- PR 4: import smoke of `main.py` and each worker role (`python -c "import main"`,
  `python -m workers.worker_main --help`) in `soundisblue`; SA3/PFFDTD envs untouched.
- PR 5–7: `gen_code_map.py --check`, `sync_claude_rules.py --check`, `check_doc_paths.py` exit 0; always-loaded
  context measured again (target: ≤ 5k tokens from 7.6k; `ARCHITECTURE.md` ≤ 8 KB).
- No live-app check by the agent; the user tests the running app after PR 2, 3 and 4 before merging the next.
