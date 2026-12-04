# Deep clean of December 2026: what was removed and how to get it back

- Date: 2026-12-04
- Status: accepted (user's decisions of 2026-12-04)
- Recovery tag: `pre-cleanup-2026-12` (commit `277762f`), the last `master` before any removal
- Plan: `docs/plans/2026-12-04-deep-clean.md`; evidence: `docs/reports/2026-12-03-cleanup-inventory.md`

## Decision

Dormant code is deleted, not parked. A file or symbol stays only if it is reachable from an entry point or
listed in an allowlist with a reason. Anything removed here can be read or restored from the tag:

```
git show pre-cleanup-2026-12:<path>
git checkout pre-cleanup-2026-12 -- <path>
```

Alternatives rejected: moving dead code to an `archive/` folder (agents still read it and it rots), and
feature flags for unused features (the always-false `useSpeckleViewer` flag was itself dead code).

## What was removed

| Area | Removed | PR |
| --- | --- | --- |
| Stray files | backend-root scratch scripts, `backend/tasks.py`, third-party doc dumps, unread files in `backend/data/`, Next template SVGs, `CONTRIBUTING.md`, `docs/prompts/`, `pyproject.toml` (replaced by `backend/pytest.ini` and `backend/ruff.toml`) | #31 |
| Grasshopper plugin | `src/` and its rule `gh-csharp-components.mdc` | #31, #34 |
| Opencode support | `opencode.json`, `.agents/`, `backend/.opencode/` | #31 |
| Impact sound | frontend modal synthesis, store and types; backend `modal_analysis` router and service | #33, #32 |
| AudioLDM2 | `audioldm2_service.py` and its branch in `audio_service.py`. Display names stay in the frontend for saved data; an unknown model name is generated and recorded as TangoFlux | #32, #38 |
| Freesound | `freesound_service.py` (its token is still in git history) | #32 |
| TangoFlux training code | `train.py`, `train_dpo.py`, `utils.py`, `cli.py`, `demo.py` | #32 |
| Speckle leftovers | screenshot service, demo script, `speckle_soundscape_builder.py` | #32 |
| Unreachable endpoints | hybrid `status` and `crossover-estimate`, `library/health`, `pffdtd/materials`, `sed-model-info`, speckle `model-entities` and `model-preview`, soundscape workspace delete, the shadowed second `GET /api/workspaces` | #32 |
| Frontend dead code | 14 unused files, unused `apiService` methods, about 50 constants, 23 store actions, about 600 unused exports | #33 |
| Backend dead code | dead functions, 60 constants, 10 schemas; packages `importlib`, `numpy-stl`, `pythonnet`, `aiofiles` | #32 |
| Colour tokens | unused CSS tokens; one dark value for `--color-reduced-border` | #35 |
| Agent docs | `ARCHITECTURE.md` cut from 117 KB to 7 KB (feature pitfalls moved to scoped rules); `acoustic-sim.mdc` split in four; `run-app-when-debugging.mdc` folded into `global.mdc` | #34, #36 |

Kept on purpose: `backend/tests/benchmarks/` (fenced with the `benchmark` marker), `run-simulation-geometry`
(used by `scripts/loadtest/scenarios.py`), `requirements*.txt` at the repo root (the production supervisor reads
them there).

## How the repo stays clean

| Layer | Check | Allowlist |
| --- | --- | --- |
| Frontend files, exports, dependencies | `knip` (`frontend/knip.json`) | `ignore*` entries in `knip.json` |
| Frontend locals and parameters | `tsc` with `noUnusedLocals`, `noUnusedParameters` | `_`-prefixed names |
| Backend functions and modules | `vulture --min-confidence 80` | `backend/vulture_allowlist.py` |
| HTTP routes | `scripts/check_api_surface.py` | `EXTERNAL_CALLERS` in the script |
| CSS tokens | `scripts/check_css_tokens.py` | inline `/* keep: reason */` |
| Paths and symbols in agent docs | `scripts/check_doc_paths.py` | none |

## Consequences

- A feature that comes back is restored from the tag and must pass today's gates; it is not expected to work
  unchanged.
- New unused code fails a gate instead of accumulating. The cost is one allowlist line, with a reason, for code
  that is used in a way the tools cannot see.

## Left open

- Rotate the Freesound token (owner's choice not to, 2026-12-04).
- Three endpoints with no caller found: `/api/sample-audio`, `/api/speckle/models/{id}/latest`, `POST /api/upload`.
- Moving `requirements*.txt` to `backend/` needs a change on the production host first.
- Security items S1 to S5, persistence bugs D2 to D4 and layout refactors L1 to L3 of the inventory.
