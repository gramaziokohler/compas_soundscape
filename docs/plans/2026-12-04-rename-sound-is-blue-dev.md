---
title: Rename to Sound is blue: dev PC
status: active
date: 2026-12-04
---

# Rename to "Sound is blue": Plan A, dev PC

Companion: [production plan](2026-12-04-rename-sound-is-blue-production.md).

## Context

The app is shown to users as "Sound is blue" (`APP_BRAND`, page title, soundisblue.com), but the repo, code
identifiers, environments, services and docs still say `compas_soundscape`, `COMPAS` or `compas-*`. Goal: no
mention of Compas anywhere except the `compas_acoustics` package.

Survey (`git grep -IinP 'compas(?![_ -]?acoustics)'`): 534 mentions in 152 tracked files.

Decisions taken with the user:
- Spelling **Sound is blue**; identifier form **`soundisblue`**.
- Browser storage keys and the anonymous cookie are renamed **without migration**.
- Everything is renamed, including envs, services, production CLI, GitHub repo and folders.
- Production is already stopped (`compas stop`), so there is no maintenance window to protect.
- **Two plans:** Plan A runs in this session on the dev PC. Plan B is a self-contained document the user
  runs in a Claude session on the production computer. They are committed as two files:
  `docs/plans/2026-12-04-rename-sound-is-blue-dev.md` and
  `docs/plans/2026-12-04-rename-sound-is-blue-production.md` (`status: active`, listed by the devflow hook
  at session start on each machine).

## Naming map (shared by both plans)

| Today | New |
| --- | --- |
| "COMPAS Soundscape", "COMPAS app/backend", `compas_soundscape` as the project name in prose | Sound is blue |
| `compas-<key>` storage keys, `compas-color-theme` event, `compas-hint-seen:`, `compas-alive:` | `soundisblue-<key>` |
| cookie `compas_session`, ContextVar `compas_request_identity` | `soundisblue_session`, `soundisblue_request_identity` |
| `CompasGeometry` (TS type, 20 uses) | `MeshGeometry` (check for a name clash first) |
| stdout markers `COMPAS_PROGRESS/STAGE/RUN/ERROR/IR/IR_READY/GPU_ACQUIRE/GPU_RELEASE`, `--COMPAS_PREPARE` | `SOUNDISBLUE_*` |
| `compas_extra.h5`, `compas:` patch markers in vendored PFFDTD, `PFFDTD_VERSION = "aa319f6+compas"` | `soundisblue_extra.h5`, `soundisblue:`, `aa319f6+soundisblue` |
| env vars `COMPAS_BACKUP_DIR`, `COMPAS_BACKEND_URL`; `compas_pra_debug.log`; UA `compas-loadtest` | `SOUNDISBLUE_*`, `soundisblue_pra_debug.log`, `soundisblue-loadtest` |
| `compas_icon_white.png`, `compas_icon_original.png`, `compas-soundscape-cover.png`, `compas-demo-video` | `soundisblue_*`, `soundisblue-cover.png`, `soundisblue-demo-video` |
| Speckle `source_application` `compas-soundscape`, `data_origin="compas_soundscape"` | `soundisblue` |
| envs `compas-toy` (dev) and `compas-soundscape` (production) | `soundisblue` on both machines |
| envs `compas-sa3`, `compas-pffdtd`, `compas-cuda` | `soundisblue-sa3`, `soundisblue-pffdtd`, `soundisblue-cuda` |
| `C:\compas\`, CLI `compas`, `compas.ps1`, `compas-lib.ps1`, `compas-supervisor.ps1`, `compas-install.ps1` | `C:\soundisblue\`, CLI `soundisblue`, `soundisblue*.ps1` |
| services `CompasApi`, `CompasWorkerGpu/Cpu/Sa3/Pffdtd`, `CompasFrontend`, `CompasNginx`, `CompasCloudflared`; tasks `CompasSupervisor`, `CompasBackup`, `CompasBackupOffsite` | same names with the prefix `SoundIsBlue` |
| repo `gramaziokohler/compas_soundscape`, clone folders, `compas_soundscape_benchmarks` | `soundisblue`, `soundisblue_benchmarks` |

## What stays (cannot or should not change)

- Everything `compas_acoustics` / `CompasAcoustics` (package, `src/compas_acoustics_*` folders,
  `compas_acoustics_engine.py`, `docs/compas_acoustics_migration_plan.md`), including the Grasshopper tab
  `"COMPAS" > "Acoustics"` and `<Company>COMPAS</Company>` of those components.
- The COMPAS framework as a dependency of compas_acoustics: `from compas.geometry import Vector` (2 files),
  `compas_pb`.
- One compatibility value: Speckle versions already stored carry `source_application = "compas-soundscape"`
  and the healing code must still recognise them. It becomes the second entry of one constant
  (`SPECKLE_LEGACY_COPY_SOURCE_APPS`), the only remaining literal.
- Unrelated words: `compass` (OrientationIndicator), `encompasing`, one BBC CSV row, lockfile hashes.
- Git history, old loadtest result files.

## GitHub and Claude configuration (checked on remote `master`, 2026-12-04)

| Element | Finding | Action |
| --- | --- | --- |
| Repo description | "A Compas package for generating soundscapes"; no homepage | A1: `gh repo edit` → "Sound is blue: acoustic soundscape design for architectural spaces", homepage `https://soundisblue.com` |
| Repo name | `gramaziokohler/compas_soundscape`; `bouiz/compas_soundscape` is only a redirect to it | A3 (user renames; old URLs keep redirecting) |
| Branch protection on `master` | 3 required checks: "Frontend (tsc + vitest)", "Backend (ruff hard errors)", "Backend (pytest)". No Compas name; bound to the repo id, so it survives the rename | none; job names in `pr-checks.yml` must not change |
| `pr-checks.yml`, `ready-to-merge.yml` | 2 Compas mentions, both comments in `pr-checks.yml` (template note, `compas-pffdtd`) | A1 / A2 |
| `build.yml`, `docs.yml`, `release.yml` | COMPAS package-template leftovers: they trigger on branch `main` (does not exist) and `v*` tags, have never run, and `release.yml` would publish to PyPI on a tag | A1: delete the three files (removes the `compas-dev/compas-actions.*` mentions) |
| Labels, secrets, variables, environments, rulesets, webhooks, Pages, issue templates | none carry a Compas name | none |
| `.claude/settings.json`, agents routing | no Compas name | none |
| `.claude/devflow.json` | env paths of both machines, `compas` CLI in the production summary, `deployNote` | A2 (envs, CLI), A3 (clone paths) |
| `bouiz/claude-toolkit` (devflow plugin) | `guard-bash.mjs:54` deny message says `compas deps`; `ca-workflow/SKILL.md` names `compas_soundscape`, `compas-toy`, `compas-soundscape`, the clone path; `README.md:41` | toolkit PR with A2 (step A2.3), clone path line with A3 |
| Open PRs / branches | the three rename PRs touch many files | merge or rebase other open PRs before A1 to avoid conflicts |

---

# Plan A — dev PC (this session)

Each step is one branch + PR, squash-merged into `master`. CI (`pr-checks.yml`) must be green on each; local
gates come first. Start from an up-to-date `master` (local is 2 commits behind).

## A0 — commit the two plan files (`docs/rename-plans`)

Write Plan A and Plan B to `docs/plans/` and merge, so the production clone gets Plan B with a `git pull`.

## A1 — code and brand rename (`chore/rename-sound-is-blue`)

Only names whose two ends both live inside the repo.

1. **Frontend**
   - Storage keys: `frontend/src/utils/constants.ts`, `utils/color-theme.ts`, `app/layout.tsx` (inline theme
     script + icon path), `store/{uiStore,cardFlowStore,audioControlsStore,rightSidebarStore}.ts`,
     `lib/job-tracker.ts`, `hooks/useGridPointIR.ts`, `components/layout/{Sidebar,PrivacyNotice}.tsx`,
     `components/scene/SpeckleScene.tsx`. Move the three inline literals (`compas-ui-state` in Sidebar,
     `compas-view-mode` in SpeckleScene, `compas-privacy-ack`) to `constants.ts` while there.
   - `types/index.ts` and its 11 importers: `CompasGeometry` → `MeshGeometry`; "(COMPAS format)" comments.
   - `git mv` the two icon files in `frontend/public/`; `demo/package.json` name.
2. **Backend**
   - `config/constants.py`: `SESSION_COOKIE`, `BACKUP_DIR` env var, `PFFDTD_VERSION`, Speckle source app
     (+ legacy tuple); `services/speckle_service.py:593,665` use the constant instead of the literal;
     `speckle_version_service.py:46` checks the tuple.
   - `main.py:361` root message; `middleware/session.py` docstring; `utils/request_context.py`;
     `services/compas_acoustics_engine.py:223,225` `data_origin`.
   - PFFDTD protocol, both sides in the same commit: `pffdtd_backend/{pipeline,ir_server,sim_prepare}.py`,
     `examples/run_obj.py` ↔ `services/{pffdtd_job,pffdtd_ir_server,progress_lanes}.py`; `EXTRA_FILE` ↔
     `c_cuda/fdtd_data.h:733`; `compas:` markers in `c_cuda/*.h`, `python/**`, `VENDORED.md`, `REPORT.md`.
     The CUDA engine must be rebuilt (dev PC: `c_cuda/build_engine.ps1`; production: Plan B step 6).
3. **Other code**: `scripts/loadtest/{config,run}.py`; `src/compas_acoustics_gh_components/{BackendClient,
   PyroomacousticsSimulateComponent}.cs` + `.csproj` description; `src/compas_acoustics_test_ghpython/**`
   (backend wording, env var, debug log name); `pyproject.toml` (name, description, drop the dead
   `src/compas_soundscape` entries and the forum link); `.gitignore` section title; `git mv` the cover image.
4. **GitHub**: delete `.github/workflows/{build,docs,release}.yml`; fix the template comment in
   `pr-checks.yml` (job names unchanged, they are the required checks); after the merge, set the repo
   description and homepage with `gh repo edit`.
5. **Docs and agent files** (prose, keys and markers only): `README.md`, `ARCHITECTURE.md`,
   `CONTRIBUTING.md`, `AGENTS.md`, `CLAUDE.md`, `docs/**`, `.cursor/rules/*.mdc` then
   `python scripts/sync_claude_rules.py`, `.claude/{skills,output-styles}`, `.agents/skills`,
   `python scripts/gen_code_map.py`. The rules hook asks before each rules edit.

Execution: main session integrates; one `devflow:implementer` per group (frontend / backend+PFFDTD / other
code+docs), `devflow:test-runner` for the checks. Scripted replacements write UTF-8 without BOM and keep line
endings; mojibake grep afterwards.

Checks: `tsc --noEmit`; full vitest; ruff `F,E9` on changed `.py`; full backend pytest; rebuild the engine,
then `test_pffdtd_pipeline.py`, `test_pffdtd_free.py`, `test_pffdtd_voxel_preview.py`,
`test_hybrid_pipeline.py` serially (markers, IR server handshake, `soundisblue_extra.h5`); `/code-review`
before publish (Strict tier: middleware, persisted stores, PFFDTD, workers).

## A2 — environments and infrastructure names (`chore/rename-infra-names`)

1. Dev PC: clone each env under its new name (`conda create -n soundisblue --clone compas-toy`, same for
   `-sa3` and `-pffdtd`); check `from main import app`, the SA3 worker import, the PFFDTD pipeline, the
   editable installs (compas_acoustics, pyroomacoustics, stable-audio-3); run the backend suite in the new
   env; then remove the old envs.
2. Repo: `PFFDTD_ENV_NAME`, `pffdtd_backend/environment.yml` `name:`, `build_engine.ps1` default prefix,
   `.claude/devflow.json` (env paths of both machines), and every env, CLI, folder, service and task name
   from the naming map in `AGENTS.md`, `deploy/README.md`, `deploy/PRODUCTION.md`, `requirements-dev.txt`,
   `backend/scripts/backup_data.py` messages, rules, skills, test docstrings, `docs/**`.
   Also the `compas-pffdtd` comment in `pr-checks.yml`.
3. `bouiz/claude-toolkit` PR: `guard-bash.mjs` deny message (`soundisblue deps`), `ca-workflow/SKILL.md`
   (project name, env names), `README.md`; run its `tests/run-hooks.mjs`. Both machines update the plugin
   after the merge.

The production names are written here from the naming map before they exist; Plan B makes them real.

## A3 — repository and folders (`chore/rename-repo`), after the user renames the GitHub repo

1. User: rename `gramaziokohler/compas_soundscape` → `gramaziokohler/soundisblue` (GitHub redirects the old
   URL), and the bouiz fork if there is one.
2. Dev PC: close the app, rename the clone folder to `repos\soundisblue`, `git remote set-url origin`,
   rename `repos\compas_soundscape_benchmarks` → `soundisblue_benchmarks`, move
   `~\.claude\projects\C--Users-tbouizargan-repos-compas-soundscape` to the new folder's project name so
   memory and session history follow.
3. Repo: URLs and folder names in `README.md`, `ARCHITECTURE.md`, `CONTRIBUTING.md`, `pyproject.toml`,
   `auto-deploy-watcher.ps1`, `skills-lock.json`, `.claude/devflow.json`, `.agents/skills/run-app`,
   benchmark `OUTPUT_ROOT` defaults (`bras_constants.py`, `run_precision_rt.py`), `deploy/README.md`.
4. `bouiz/claude-toolkit`: the CS clone path in `ca-workflow/SKILL.md`. Check that branch protection and the
   three required checks are still attached after the rename (`gh api …/branches/master/protection`).
5. To check with the user: the compas_acoustics clone, if its docs or scripts name `compas_soundscape`.

Final check: `git grep -IinP 'compas(?![_ -]?acoustics)'` returns only the "What stays" list.

## Progress (2026-12-04)

- A0, A1, A2 done and merged (#20, #21, #22); devflow plugin 0.4.2 (bouiz/claude-toolkit#5) installed on both machines.
- Dev PC environments: `soundisblue`, `soundisblue-sa3`, `soundisblue-pffdtd`; the `compas-*` ones are removed.
- GitHub repo renamed to `gramaziokohler/soundisblue` (branch protection and the three required checks kept);
  `origin` on the dev PC points to it. A3 step 3 (URLs and folder names in the repo) is this PR.
- Left on the dev PC, done from outside the clone (the folder cannot be renamed by a session running in it):
  1. close every Claude session, editor and terminal open in `repos\compas_soundscape`;
  2. rename `repos\compas_soundscape` to `repos\soundisblue` and `repos\compas_soundscape_benchmarks` to
     `repos\soundisblue_benchmarks`;
  3. rename `~\.claude\projects\C--Users-tbouizargan-repos-compas-soundscape` to
     `C--Users-tbouizargan-repos-soundisblue` (memory and session history);
  4. in a new session in `repos\soundisblue`: `claude plugin update devflow@claude-toolkit --scope project`,
     the backend suite once, then the CS clone path in `bouiz/claude-toolkit` `ca-workflow/SKILL.md`, and set
     this plan to `status: done`.
- Production: steps 8 (delete old envs and `C:\compas\`) and 9 (clone folder) of the production plan.
