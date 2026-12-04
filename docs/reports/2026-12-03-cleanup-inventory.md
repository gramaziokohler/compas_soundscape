---
status: approved (executed by docs/plans/2026-12-04-deep-clean.md)
date: 2026-12-03
prompt: removed (recover from tag pre-cleanup-2026-12)
---

# Codebase cleanup — Phase 0 baseline and Phase 1 inventory

Report only: nothing was deleted, moved, renamed or untracked. Every item has an ID; approve or reject by ID
(e.g. "approve A1–A9, B1, F1–F8; reject L3; ask about B12"). Paths are repo-relative.

Each item says how it was found. **verified** means the main session re-checked it with `rg`/`git`. **agent**
means an explorer agent found it with `file:line` evidence that was not re-checked.

## Phase 0 — Baseline

| Check | Command (folder) | Result |
| --- | --- | --- |
| TypeScript | `node node_modules/typescript/bin/tsc --noEmit` (`frontend/`) | **0 errors** |
| Vitest | `./node_modules/.bin/vitest run` (`frontend/`) | **58 files, 382 passed**, 0 failed, 0 skipped |
| Pytest (full) | `"$PY" -m pytest tests -q` (`backend/`) | **456 passed, 1 failed, 3 skipped** (460 collected, on `master` d28aed0, 6 min 50 s). The earlier 475 was from before `78dcea8` removed the heatmap listener and v1 Hybrid tests. |
| Ruff F,E9, backend | `"$PY" -m ruff check --select F,E9 .` (`backend/`) | **1365**: `tasks.py` 1135 (NUL bytes, see B1), `pffdtd_backend` 117 (vendored), `services` 52, `tangoflux` 26, other root `.py` 11, `utils` 11, `routers` 9, `tests` 2, `config` 1, `workers` 1, `models`/`middleware`/`scripts` 0 |
| Ruff F,E9, `scripts/` | same (repo root) | **0** |
| Code map | `"$PY" scripts/gen_code_map.py --check` | **exit 1, MAP.md stale** (regenerate in the first PR) |
| Git size | `git count-objects -vH` | 168.8 MiB packed + 53.8 MiB loose (5,272 loose objects, 211 prune-packable) |
| Disk (ignored) | `du` | `backend/data` 8.6 G (`models/` 6.8 G, `soundscapes/` 1.9 G), `backend/temp` 320 M, `frontend/.next` 286 M, `demo/` 200 M (132 M `node_modules`) |

The known pytest failure is `tests/benchmarks/bras/test_bras_units.py::test_closed_room_blocks_the_floor_reflection_through_an_object`.
pyroomacoustics raises "The source must be added inside the room". It also fails when run alone, serially. It is
not the `hybrid_mono` race, and it is part of the baseline.
**knip** (run by the user, output in `frontend/knip.txt`, UTF-16): 16 unused files, 1 unused dependency (`dotenv`),
1 unused devDependency (`@playwright/cli`), 1 unlisted dependency (`earcut`), 107 unused exports, 66 unused exported
types, 10 duplicate exports. False positives: the 3 `public/assets/worklets/*.js`, which are loaded by URL.

---

## S — Security (outside the cleanup scope; act first)

| ID | Finding | Evidence | Proposed action | Prod impact |
| --- | --- | --- | --- | --- |
| S1 | The root `.env` is tracked in a PUBLIC repo. **User (2026-12-03): it is an empty template; the real config is `.env.local` (untracked, ignored).** One loose end: the agent reported that a `git grep` for the Speckle token value matched the tracked `.env`. That may be an older commit; if so, rotating that token is enough. | verified: `git ls-files .env`; `gh repo view` → `PUBLIC`; commits `7728fce`, `7ee17ad`, `3577bd0`, … | **Its own production-impacting PR, not part of A/G.** (1) **You** rotate every key in `.env` (Speckle, Gemini, Freesound, ElevenLabs, HF, …). (2) **On the production host**, before the commit reaches `master`: back up `C:\Users\soundisblue\repos\compas_soundscape\.env`, or run `git rm --cached .env` there by hand. (3) One commit: `git rm --cached .env` + `.env` / `.env.*` / `!.env.example` in `.gitignore` + a key-name-only `.env.example`. History rewrite: ask (rotation makes the old values useless anyway). | **HIGH.** The prod API reads the repo-root `.env`. When the supervisor pulls a commit that deletes a tracked file, git deletes it from the prod working tree, which would wipe prod config on the next deploy unless step (2) is done first. |
| S2 | `compas-soundscape-api-keys.png` is in history (added `cacb9d1`, removed `4cc570c`). | agent; not opened | Rotate whatever it shows. | none |
| S3 | Every saved `soundscape.json` stores the Speckle `auth_token`: 52 of 66 files have the key, 41 hold a value. | agent: `models/schemas.py:970`, set at `frontend/src/app/page.tsx:2732-2734`, saved raw at `backend/routers/soundscape.py:604-608` | Stop persisting it (strip before `model_dump`; the editor already gets the token from `/api/speckle`), and add a one-off scrub of existing files. Strict tier: plan + failing test first. | Backups and the offsite Drive mirror contain it (`deploy/PRODUCTION.md:155-161`). |
| S4 | `/soundscapes` serves `data/soundscapes` raw, so `soundscape.json` (with S3's token) can be downloaded. The session middleware skips identity for `/soundscapes`. Only Cloudflare Access protects it. | agent: `backend/main.py:283-287`, `middleware/session.py:52,83` | Serve media extensions only from that mount (deny `*.json`), or route through a workspace check. | Changes a runtime URL contract: frontend loads only media from it (verify before the PR). |
| S5 | `share_service.filter_soundscape` is a deny-list (`out = dict(data)`), so a new owner field would leak to `/share`. | agent: `services/share_service.py:125` | Switch to an allow-list. | Share view: Strict tier. |
| S6 | `frontend/.claude/settings.local.json` is tracked (the `.claude/*` rule is anchored at the root). | verified | Untrack it; make the rule unanchored (`**/.claude/settings.local.json`). | none |

---

## A — Stray files (Phase 2a)

All verified with `git ls-files` / `ls`. Prod impact: none, unless noted.

| ID | Path | Tracked | What it is | Action |
| --- | --- | --- | --- | --- |
| A1 | `dump.rdb`, `notch_debug.b64`, `session.json` (root) | no (removed in `4cc570c`) | Redis snapshot (18 K), base64 PNG, 1.8 MB UTF-16 PowerShell dump | delete from disk |
| A2 | `nul`, `backend/nul`, `frontend/nul` | no (ignored) | redirect leftovers (Windows device name) | delete via `\\?\` path |
| A3 | `__pycache__/` (root, empty), `static/` (root, empty), `.pytest_cache/`, `.ruff_cache/` | no | empty or caches | delete from disk |
| A4 | `.playwright-cli/`, `frontend/.playwright-cli/`, `frontend/test-results/`, `ui-testing/` (root: `verify_isolation.py` + 1 screenshot) | no | Playwright and ui-verify leftovers | delete from disk |
| A5 | `frontend/.b` (nginx 404 HTML), `frontend/let` (0 bytes) | **yes** | accidental files | delete |
| A6 | `backend/tasks.py` | **yes** | 1,134 NUL bytes since `a8ae176`; nothing imports it; causes 1,135 of the ruff issues | delete |
| A7 | `gemini` (root, no extension) | yes | sample LLM JSON for a "public toilet" scene | move to `backend/tests/fixtures/` or delete — **ask** |
| A8 | `mightbeusefullater/` | no (ignored) | old CHANGELOGs + `test_full_workflow.py` (536 K) | delete (or take the CHANGELOG for C2) |
| A9 | `.agents/` (`skills/run-app`, `skills/ui-verify`, `recordings/recorded_actions.py`) + `skills-lock.json` | yes | superseded by `.claude/skills/run-app` and devflow; referenced only by themselves | delete — `opencode.json` points at `backend/.agents/skills` (wrong path anyway): fix it to `.claude/skills` |
| A10 | `frontend/.claude/skills/playwright-cli/` (9 files) + the `@playwright/cli` devDependency | yes | superseded by the built-in browser pane; cited only by `.cursor/rules/chrome-devtools.mdc:15` | delete + drop that line from the rule (rule edit asks you) |
| A11 | `frontend/ui-testing/` (3 specs incl. one-off `hide-item1-debug.spec.ts`) + `playwright.config.ts` + `@playwright/test` | specs untracked, config tracked | manual Playwright, no npm script | **ask**: delete all three, or keep `scaling.spec.ts` and track it |
| A12 | `auto-deploy-watcher.ps1` | yes | old watcher restarting nssm `soundisblue-*`; `deploy/PRODUCTION.md:4,15` says `C:\compas\compas-supervisor.ps1` does auto-deploy now | **Resolved: delete.** Checked on the production host (2026-12-03): no nssm service (`Compas*`), scheduled task or process runs it, and `C:\compas\*.ps1` does not reference it. Auto-deploy runs in `compas-supervisor.ps1` (`Invoke-CompasDeploy`). |
| A13 | `demo/` | yes (13 files) | self-contained video demo; 200 M on disk, of which 200 M is ignored build output | keep; optionally delete its ignored `node_modules/`, `record/out/`, `video/` from disk |
| A14 | `src/compas_acoustics_gh_components/`, `src/compas_acoustics_test_ghpython/` | yes | Grasshopper plugin that calls *this* backend (BackendClient, Pyroomacoustics components); no equivalent in the CA clone (CA has its own `compas_acoustics_ghcsharp`) | **keep here**: it is a CS client, not CA code. Optional move to `clients/grasshopper/` in L-phase |
| A15 | backend root scratch scripts: `FOA_to_virtual_speakers.py`, `audio-flamingo-3.py`, `debug_mesh_compare.py`, `local_qwen_inference.py` (hard-coded devtunnel URL), `pyroom_mapper.py`, `pyroom_testing.py`, `pyroomacoustics_test_ach.py`, `qwen-audio2.py`, `randomized_image_method.py`, `test_speckle_traversal.py` | yes | experiments, none imported | delete |
| A16 | backend root, maybe useful: `gemini-tts.py`, `stable_audio_3_test.py`, `test_denoising.py`, `test_analyze_3dmodel_e2e.py` (547 lines, calls the dead sync LLM methods of B4) | yes | manual smoke harnesses | **ask**: move to `backend/scripts/manual/` or delete |
| A17 | backend root reference files: `elipsoid_split.stl`, `pyroomacoustics_doc.md`, `pachyderm_api_reference.txt` | yes | sample asset and third-party doc dumps | delete (or move the docs to `docs/reference/`) — **ask** |
| A18 | `backend/temp/reciprocity_report.py` | no (in temp) | re-runs `tests/test_pyroomacoustics_reciprocity.py` and plots | move to `backend/tests/benchmarks/` or delete — **ask** |
| A19 | `scripts/load_test.py` | no (ignored) | superseded by the documented `scripts/loadtest/` | delete |
| A20 | `frontend/public/{window,vercel,next,file,globe}.svg`, `frontend/public/compas_icon_original.png` | yes | Next template leftovers; 0 refs in code | delete |
| A21 | `frontend/package-lock.json` | yes | stale duplicate lockfile (pnpm is the manager; pins elevenlabs 2.68 vs ^2.80) | delete |
| A22 | `frontend/src/Documentation/` (7 vendored Speckle viewer `.md`) | yes | reference docs inside `src/`; `SpeckleRenderer.md` cited by `lib/three/*.ts` comments | move to `docs/reference/speckle/` and update the comment paths |
| A23 | old docs: `docs/compas_acoustics_migration_plan.md` (likely done), `docs/acoustic_job_scheduler_plan.md`, `docs/diffraction_findings/` (400 lines + 15 PNGs) | yes (tracked though `docs/*` is ignored) | plans/findings with no status | **ask** each: move to `docs/plans/` with `status: done`, `docs/reports/`, or delete |
| A24 | BMad leftovers | — | no BMad files exist; stale text only in `ARCHITECTURE.md:303-314` and `.gitignore` (`bmad-core/`, `web-bundles/`) | drop the text and rules |
| A25 | `.claude/worktrees/`, `.claude/skills/ui-verify` | — | do not exist | nothing to do |

**Were lost to `scripts/*` in `.gitignore` (now fixed).** These exist only on this disk:

| ID | Path | Used by | Action |
| --- | --- | --- | --- |
| A26 | `scripts/list_client_diagnostics.py` | `AGENTS.md`, `ARCHITECTURE.md` | **DONE** (un-ignored in `.gitignore`; read in full before adding: no secrets) |
| A27 | `scripts/fix_mojibake.py` | `global.mdc`, `devflow.json` | **DONE** (un-ignored in `.gitignore`; read in full before adding: no secrets) |
| A28 | `scripts/ambisonic_bridge/` | `ARCHITECTURE.md:958`, `docs/dante-ambisonic-send.md:108-116` | **DONE** (un-ignored in `.gitignore`; read in full before adding: no secrets) |
| A29 | `frontend/public/vendor/libflac/` | `flac-encode.ts` | already committed with the FLAC work on `feat/flac-export` (per the session that owns it); nothing to do |

## G — `.gitignore` (Phase 2a, same PR as A)

| ID | Proposal |
| --- | --- |
| G1 | Rewrite into groups: Python · Node/Next · OS/editor · secrets (`.env`, `.env.*`, `!.env.example`) · runtime data (`backend/data/`, with explicit `!` for the tracked assets of D7) · temp (`backend/temp/`, caches) · tool local state (`**/.claude/settings.local.json`, `.claude/worktrees/`, `.cursor/debug-*.log`, `.playwright-cli/`) · demo build output · Grasshopper `bin/obj`. |
| G2 | Remove template noise that matches nothing: Django, Flask, Scrapy, Sphinx, PyInstaller, PyBuilder, Jupyter, pyenv, Celery, SageMath, Spyder, Rope, mkdocs, mypy, tox/coverage, `*.so/*.mo/*.pot`, compas-template rules (`generated/`, `*.3dmbak`, `*.rhl`, `libs/**`, `src/.build/**`, `vs/`, `dist/docs`, `docs/api/generated/`), `bmad-core/`, `web-bundles/`, `playwright-mcp/`, the duplicate `.env.local`. |
| G3 | Make the scripts rule a whitelist that covers A26–A28 (or drop `scripts/*` and ignore only `scripts/loadtest/results/`, `__pycache__`). |
| G4 | Fix rules that ignore tracked files. **40** tracked files match a rule today (verified `git ls-files -ci --exclude-standard`): `.editorconfig`, `.gitignore`, `frontend/.gitignore`, 5 under `backend/data`, 13 under `demo/` (`record/`, `video/`), 19 under `docs/` (A23). After the rewrite that command must list nothing, or only intended exceptions. |

## F — Frontend dead code (Phase 2b)

Each file was found by the orphan scan and verified: 0 importers in `frontend/src`, `frontend/*.ts` or `backend`.
Only `ARCHITECTURE.md` and `MAP.md` still mention them, and those mentions get updated.

| ID | Path | Action |
| --- | --- | --- |
| F1 | `src/utils/state-utils.ts` | delete |
| F2 | `src/hooks/useHorizontalScroll.ts` | delete |
| F3 | `src/components/controls/OrientationIndicator.tsx` | delete |
| F4 | `src/components/ui/ButtonGroup.tsx`, `src/components/ui/VerticalTabButton.tsx` | delete |
| F5 | `src/components/layout/PrivacyNotice.tsx` | delete |
| F6 | `src/components/audio/daw/DAWTransportBtn.tsx` (header says DAWTimeline / DAWMiniTransport use it; neither exists) | delete |
| F7 | `src/components/layout/sidebar/ReceiversSection.tsx` | delete |
| F8 | `src/lib/utils/captureSceneScreenshots.ts` (0 frontend importers; `backend/services/speckle_screenshot_service.py` mirrors its shot order, and that module is itself dead, see B3) | delete both |
| F9 | `dotenv` dependency (0 imports) | remove |
| F10 | `earcut` imported at `src/lib/three/polygon-utils.ts:13` but not in `package.json` (resolves transitively) | add it as a direct dependency |
| F11 | Modal analysis frontend chain: `api.ts:1469,1498` + `modalImpactStore.analyzeAndSynthesize`, which has no caller; its backend router is unmounted (B2) | delete with B2 — **ask** (feature parked or dropped?) |
| — | **Keep** `lodash-es`: the `#lodash` alias in `next.config.ts` serves `@speckle/shared`'s `imports` map (verified). Keep the `types/*.d.ts` shims and the `public/assets/worklets`, `Headphones.obj` and `samples/` files, which are loaded by URL. | — |
| F12 | `src/components/layout/sidebar/EntityInfoPanel.tsx` (knip; only comments mention it), unused barrels `components/layout/sidebar/acoustics/index.ts`, `components/layout/sidebar/analysis/index.ts`, `lib/audio/fx/index.ts` (verified: nobody imports the folder path) | delete |
| F13 | knip: 107 unused exports, 66 unused exported types, 10 duplicate exports (`frontend/knip.txt`). Un-export or delete them in one pass with `tsc` + vitest. Keep the exports tests use. | delete / un-export |

## B — Backend dead code (Phase 2c; `/code-review` medium)

Found by the agent with vulture (80 % and 60 %) plus `rg` for string, `getattr`, decorator and dispatch-table
references. The main session verified B2, B3 and some B5 names (0 refs).

| ID | Item | Action / risk |
| --- | --- | --- |
| B1 | `backend/tasks.py` (= A6) | delete |
| B2 | Modal analysis: `routers/modal_analysis.py` (not mounted, `main.py:340` commented; `main.py:56` import still live), `services/modal_analysis_service.py`, 13 `MODAL_ANALYSIS_*` constants, `ModalAnalysisRequest`/`Response` schemas | delete with F11 — **ask** |
| B3 | Services with zero importers: `freesound_service.py` (+ 8 `FREESOUND_*` constants; library search uses BBC only), `speckle_demo.py`, `speckle_screenshot_service.py`, `pachyderm-test.py` (+ `pythonnet` requirement, used only there) | delete — low |
| B4 | Dead functions: `bbc_service._clean_filename`, `compas_acoustics_engine.resolved_tail`, `directivity_service.record_for_snapshot` / `preset_marker_clear`, `io_jobs.iter_with_keepalive`, `presence.active_members`, `sed_service.get_model_info`, `simulation_preflight_service.issue_codes`, `speckle_service.get_object_materials` / `_create_soundscape_data_object` / `send_soundscape_data` / `get_soundscape_data`, `audio_processing._get_channel_noise_profile`, `utils/helpers.rotate_y_up_to_z_up`, `sed_processing.format_duration_range`, `file_operations.handle_upload_file` / `cleanup_temp_directory` / `get_safe_file_path`, `llm_service.Error` + sync `foley_artist` / `analyze_3dmodel` / `scenarist_agent`, `utils/llm_result_normalization.normalize_analysis_objects`, `pyroomacoustics_service.weld_mesh`, `routers/pyroomacoustics.RunSimulationRequest` / `SimulationResult` / `init_pyroomacoustics_router` (a no-op) | delete — low; the sync LLM methods depend on A16's decision |
| B5 | 84 constants unreachable from production code (list in the agent output; includes `CORS_ORIGIN_*`, `*_TASK_CLEANUP_DELAY_SECONDS`, `AMBISONIC_*`, `TTS_OUTPUT_*`, `STABLE_AUDIO_*` env leftovers) | delete — low. Keep the names `deploy/README.md` documents (`STABLE_AUDIO_PYTHON`, `GPU_WORKER_SLOTS`), or fix that doc in the same PR |
| B6 | Schemas unreachable: `PreflightSummary`, `PromptRequest`, `Pyroomacoustics{Material,MaterialsResponse,Settings,SimulationRequest,SimulationResponse}`, `AcousticParameters` (a TS mirror exists; the Python one is unused) | delete — low |
| B7 | ~29 unused imports and variables (vulture 80 %), e.g. `main.py:56`, `services/llm_service.py:14`, `services/audio_service.py:16` | delete — low |
| B8 | `requirements.txt`: `importlib` (a PyPI backport, unneeded) and `pythonnet` (B3) | remove. Also move `httpx` to dev (tests only)? — **ask** |
| B9 | Layer violations: `utils/file_operations.py:17` imports `fastapi.UploadFile`, `utils/request_parsing.py:9` imports `HTTPException` | the first goes away with B4; move `request_parsing` to `routers/_helpers.py` — low |
| — | **Keep**: job types are all consistent (every handled type is enqueued and vice versa); all other routers are mounted; test-only helpers (`band_energies`, `run_pffdtd_simulation_from_geometry`, `cuda_bytes_on`) stay. | — |

## T — Tests (Phase 2d)

| ID | Finding | Action |
| --- | --- | --- |
| T1 | The baseline failure `test_closed_room_blocks_the_floor_reflection_through_an_object` (deterministic) | separate bugfix, not cleanup — **ask** |
| T2 | No-assert tests: `tests/test_warm_pool.py:23`, `benchmarks/bras/test_bras_scenes.py:66,72` (GPU smoke) | add assertions (warm pool), keep the BRAS smoke tests as smoke |
| T3 | No GPU marker: GPU tests skip through `skipif(pffdtd_available() …)` in 7 files | register a `gpu` marker so CI can run `-m "not gpu"` (needed for C3) |
| T4 | `pyFDN`, `spharpy`, `resampy` are imported by tests (`importorskip`) but not pinned | add to `requirements-dev.txt` or leave them skipped — **ask** |
| T5 | Test files outside `tests/` | covered by A16 |
| — | Healthy: 475 collected, 0 collection errors, 0 unconditional skips, 0 duplicate names; frontend has 58 colocated `*.test.ts`, 0 `.skip/.only`, and every test asserts. | — |

## D — Transient vs durable (Phase 2e: production-impacting, own PR, migration note)

The janitor (`utils/file_operations.py:289-340`, hourly from `main.py:209-216`) deletes everything under
`backend/temp` with an mtime older than 24 h. It recurses, has no exclusions, and runs only in the API process.
Save copies audio, IRs, analysis, grid data and directivities into `data/soundscapes`. Two gaps:

| ID | Finding | Evidence | Action | Prod |
| --- | --- | --- | --- | --- |
| D1 | **PFFDTD results are never persisted.** `_copy_results_json` copies only `simulation_<id>_results.json`, and PFFDTD writes `pffdtd_<id>_results.json`. In the saved scenes, 8 of 34 `current_simulation_id`s have no results file, all PFFDTD. | verified `routers/soundscape.py:450-459`; agent `services/pffdtd_job.py:445` | **DONE** on `fix/persist-pffdtd-results`: `_copy_results_json` copies every engine prefix (`SIMULATION_RESULTS_FILE_PREFIXES`), and the model stats count both. Test: `tests/test_results_json_persistence.py`. Existing saves get fixed on the next autosave only while the run is still in temp; older runs are already gone. | Shared PFFDTD results (`share_service.py:312`) break after 24 h today |
| D2 | Per-run results routes read temp only (`routers/pyroomacoustics.py:191-192`, `routers/pffdtd.py:182-183,303`); load does not restore results JSON | agent | Fall back to the model folder (like `share_service.py:312`) | API behaviour change, low |
| D3 | Restores use `copy2`, which keeps the old mtime, so the janitor can delete a restored IR or analysis file within the hour. The grid code already avoids this (`grid_heatmap_store.py:89-90`). | agent: `routers/soundscape.py:689-704`, `500-522` | Use `copyfile` (+ touch) on restore | low |
| D4 | 22 of 459 saved audio references are gone (8 models). Possible cause: TTS names stored percent-encoded but copied decoded (`routers/soundscape.py:226,230` vs `281-300`). | agent, code-level only | Investigate as a bug (devflow:bugfix) — **ask** | user-visible missing sounds |
| D5 | Speckle (non-grid) heatmap files in `HEATMAP_DIR` are never copied | agent | Moot: the heatmap listener was removed (`78dcea8`). Delete the leftover writer/route instead (joins B) | none |
| D6 | `backend/data` caches: `models/` (6.8 G, regenerable, already excluded from backup), `peaks/` (one tracked `.reapeaks`), `tfhub_modules/` (empty), `__pycache__` | agent | Move `peaks/` and `tfhub_modules/` to `backend/cache/` (new ignored root, not swept by the janitor); leave `models/` where it is (paths in prod config and the huge copy) — **ask** | prod config/env paths for models: none moved |
| D7 | Static reference assets hidden under the ignored `backend/data`: tracked `AudioSet_classes.py`, `BBCSoundEffects.csv`, `MeasurmentRoom_medium.obj`, `test_file.3dm`; untracked `yamnet_model.tflite`, `yamnet_class_map.csv`, `n8n_scenarios.json`. Agent found **no reader** for any of them (YAMNet loads from TF Hub). `SAMPLE_IFC_FILE_PATH` points to a missing file. | agent | Verify each reader once more. Delete the unread ones; if any is used, move it to a tracked `backend/assets/`. — **ask** | none if unread |
| D8 | `FREESOUND_DOWNLOAD_DIR = "freesound_downloads"` is relative to the cwd | agent | goes with B3 | none |
| D9 | `/static/temp` mount (`main.py:276-280`) is probably shadowed by `/static`, and the frontend never requests it | agent, not runtime-verified | remove the mount after a request check | low |
| D10 | Rule for AGENTS.md: "Anything a saved soundscape or share link references must be copied into `data/soundscapes/<ws>/<model>/` on save. Restores into temp use `copyfile` so the janitor does not treat them as old. Caches go under `backend/cache/`." | — | document in the D PR | — |

## L — Folder structure (Phase 2f; keep moves minimal)

Files over 400 lines: 29 backend (top: `services/llm_service.py` 3,687, `speckle_service.py` 2,261,
`modal_analysis_service.py` 1,287 (dead, B2), `routers/soundscape.py` 1,145) and ~75 frontend (top:
`store/soundscapeStore.ts` 4,509, `utils/constants.ts` 3,962, `services/api.ts` 3,131,
`AcousticsSection.tsx` 2,847). Splitting these is not cleanup: each is a separate refactor with its own tests.
**Proposed: no splits in this effort.** Track them as a list in the plan instead.

| ID | Proposal | Gain |
| --- | --- | --- |
| L1 | `routers/soundscape.py`: move its 18 private copy/restore helpers into `services/soundscape_persistence.py` (Strict tier) | fixes "routers only dispatch"; D1–D3 land there |
| L2 | 183 deep `@/store/<file>` imports in 120 files bypass the barrel (e.g. `services/api.ts:9`, `page.tsx:13,58,60,61`) | mechanical codemod → barrel; no behaviour change |
| L3 | ~10 raw `fetch` calls to the backend outside `apiService` (`store/soundscapeStore.ts:2137,3305,3732`, `page.tsx:1772,3904`, `hooks/useCatalogBrowse.ts:77,103,152`, `AnalyzeModelContent.tsx:249,287`) | move into `apiService` (Standard tier, small tests) |
| L4 | `frontend/src/hooks/` (98 flat files) and `store/` (54 flat): leave flat. A regroup would churn ~200 imports for little gain. | — (recommend reject) |
| L5 | Target tree + "where new things go" table in AGENTS.md: new service → `backend/services/<name>_service.py`; job type → `JOB_TYPE_*` constant + runner in `workers/`; store → `store/<name>Store.ts` + barrel; script → `scripts/` (repo tooling) or `backend/scripts/` (ops on app data); manual harness → `backend/scripts/manual/`; report/plan/ADR → `docs/reports|plans|decisions/`; test → `backend/tests/test_<area>.py` or colocated `*.test.ts`; static asset → `frontend/public/assets/` (share-safe) or `backend/assets/`; temp output → `backend/temp/<kind>/<workspace>/`; cache → `backend/cache/`. | the "Done when" doc requirement |

## C — CI (Phase 2g)

A parallel session is already preparing a CI PR on branch `ci/pr-checks`. It lints with `backend/tasks.py`
excluded. C1–C4 below should be checked against that PR rather than done twice. A6 removes the need for the
exclusion.

| ID | Finding | Action |
| --- | --- | --- |
| C1 | `build.yml`, `docs.yml` and `release.yml` are compas-template workflows. They trigger on `main` (the repo uses `master`), call `invoke` tasks that do not exist, and `release.yml` would publish a nonexistent `compas_soundscape` package to PyPI. | delete all three |
| C2 | `pr-checks.yml` (the only one that runs) requires a root `CHANGELOG.md`, which does not exist, so the check fails on every PR | delete it, or add a CHANGELOG — recommend delete (squash titles + PR bodies are the log) |
| C3 | New `ci.yml` on PRs to `master`: frontend `pnpm install --frozen-lockfile` → `tsc --noEmit` → `vitest run`; backend `ruff check --select F,E9` on changed files (whole-tree baseline is 230 without `tasks.py`/vendored) → CPU `pytest -m "not gpu"` (needs T3; CA is installed from the pinned SHA) → `gen_code_map.py --check` | add. The CPU pytest job needs a test-only install (pyroomacoustics, compas_acoustics). Expect a first iteration to tune. |
| C4 | `pyproject.toml` is template residue: `package-dir src`, `compas_soundscape.__version__`, bumpversion targets, placeholder URLs, `testpaths = ["tests", "src/compas_soundscape"]` | trim to `[tool.pytest]`, `[tool.ruff]` (documented as not applied), project name and description |

## H — Headers (Phase 2h)

389 of 895 MAP.md entries are "(no header)". Backend 28: `services` 14, `routers` 7, `utils` 6, `models` 1.
Frontend: `hooks` 72/98, `components/ui` 66/74, `components/scene/hooks` 30/30, `components/scene` 29/32,
`daw` 16/20, `types` 32/32 (`.d.ts` excluded), `store` 6/46, `lib/three` 10/52.
**H1:** add one-sentence headers folder by folder, delegated to implementer agents with one folder each. That is
one PR, or two (backend, frontend). Then regenerate MAP.md.

---

## Proposed PR order

1. **Now, outside cleanup:** S1/S2 key rotation (you). Then `chore/untrack-env`, its own PR (S1 steps 2–3, plus S6), merged only after the production `.env` is backed up.
2. `chore/cleanup-stray` — A + G (+ the MAP.md regen).
3. `chore/cleanup-frontend-dead` — F.
4. `chore/cleanup-backend-dead` — B (`/code-review` medium).
5. `chore/cleanup-tests` — T2–T4.
6. `fix/persist-pffdtd-results` — D1–D3 (Strict tier, plus D4 investigation separately); `fix/soundscape-token-at-rest` — S3–S5 (Strict tier).
7. `chore/cleanup-layout` — L1–L3, L5 docs.
8. `chore/ci` — C.
9. `docs/headers` — H.

Each PR's Validation block will show tsc 0, vitest 382, pytest 456 passed + the 1 known failure, ruff F,E9 ≤ baseline, and
`gen_code_map.py --check` passing.
