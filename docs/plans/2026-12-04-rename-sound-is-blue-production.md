---
title: Rename to Sound is blue: production computer
status: active
date: 2026-12-04
---

# Rename to "Sound is blue": Plan B, production computer

Companion: [dev PC plan](2026-12-04-rename-sound-is-blue-dev.md) (full context, naming map and what stays).

## Context

The app is renamed from compas_soundscape / COMPAS to **Sound is blue** (identifier form `soundisblue`).
The dev PC renames everything inside the repo (PRs A1, A2, A3 of the companion plan). This plan makes the
production names real: conda envs, `C:\compas\`, the CLI, nssm services, scheduled tasks and the clone folder.
Nothing named `compas_acoustics` changes.

## Naming map (infrastructure)

| Today | New |
| --- | --- |
| env vars `COMPAS_BACKUP_DIR`, `COMPAS_BACKEND_URL`; `compas_pra_debug.log`; UA `compas-loadtest` | `SOUNDISBLUE_*`, `soundisblue_pra_debug.log`, `soundisblue-loadtest` |
| envs `compas-toy` (dev) and `compas-soundscape` (production) | `soundisblue` on both machines |
| envs `compas-sa3`, `compas-pffdtd`, `compas-cuda` | `soundisblue-sa3`, `soundisblue-pffdtd`, `soundisblue-cuda` |
| `C:\compas\`, CLI `compas`, `compas.ps1`, `compas-lib.ps1`, `compas-supervisor.ps1`, `compas-install.ps1` | `C:\soundisblue\`, CLI `soundisblue`, `soundisblue*.ps1` |
| services `CompasApi`, `CompasWorkerGpu/Cpu/Sa3/Pffdtd`, `CompasFrontend`, `CompasNginx`, `CompasCloudflared`; tasks `CompasSupervisor`, `CompasBackup`, `CompasBackupOffsite` | same names with the prefix `SoundIsBlue` |
| repo `gramaziokohler/compas_soundscape`, clone folders, `compas_soundscape_benchmarks` | `soundisblue`, `soundisblue_benchmarks` |

# Plan B — production computer (run by the user in a Claude session there)

Self-contained: the committed file repeats the infrastructure rows of the naming map. Start it with
"run the production rename plan".

**Before starting:** PRs A1 and A2 are merged on `master`; an elevated (Administrator) PowerShell is
available (the SYSTEM scheduled tasks are not visible without it).

Facts reported by the production host on 2026-12-04 (read-only check):
- `compas stop` stops the 8 nssm services only. The `CompasSupervisor` task keeps running: its health check
  restarted every service about 4 minutes later, and it still pulls `master` every 2 minutes.
- Backups pass `--dest $CompasConfig.BackupDir` (`C:\compasackups`, `compas-lib.ps1` `Invoke-CompasBackupPy`);
  no `COMPAS_BACKUP_DIR` variable is set anywhere, so the env var rename needs nothing here.
- Files to rename or edit in `C:\compas\`: `compas.ps1`, `compas.cmd`, `compas-lib.ps1`, `compas-supervisor.ps1`,
  `compas-install.ps1`, `compas-uninstall.ps1`, `config.psd1` (task names at `TaskName`, `BackupTaskName`,
  `BackupOffsiteTaskName`), `README.md`; logs named `Compas<Service>.{out,err}.log`; `logs\health-state.json`;
  `backups\last-run.json`. The `.bak-*` copies and `logs\pre-*-edit\` folders are old copies: leave them.

1. **Freeze.** Disable the `CompasSupervisor` scheduled task first (otherwise it restarts whatever is
   stopped and redeploys on every commit), then `compas stop`.
2. **Inventory.** List every `compas` / `Compas` name in `C:\compas\*.ps1`, `config.psd1`, `README.md`, the
   nssm services, scheduled tasks, PATH/profile entries and machine environment variables. Anything not in
   the naming map is reported to the user before going on.
3. **Environments.** Clone to the new names (`compas-soundscape` → `soundisblue`, `compas-sa3`,
   `compas-pffdtd`, `compas-cuda` → `soundisblue-*`); check the editable installs (pyroomacoustics,
   stable-audio-3) and one import per env. Old envs are kept until step 8.
4. **Scripts folder.** Copy `C:\compas\` to `C:\soundisblue\` (logs included); rename the four scripts and
   the CLI command (PATH entry or shim); update `config.psd1` (env paths, service and task names, log
   paths, `BackupDir`) and every `compas` name inside the scripts and their README.
5. **Services and tasks.** Remove the `Compas*` nssm services and scheduled tasks; reinstall them as
   `SoundIsBlue*` with the install script; re-register the event-log source and the backup tasks
   (`soundisblue backup-setup`).
6. **Code.** `git pull` in the clone; `soundisblue deps`; `soundisblue pffdtd-build` (the engine sources
   changed in A1).
7. **Start and check.** `soundisblue start`; `soundisblue status` all green; the site loads behind
   Cloudflare Access; a share link opens; one job per worker role (GPU, CPU, SA3, PFFDTD);
   `soundisblue backup now`.
8. **Clean up.** Delete the old envs and `C:\compas\`. Correct `deploy/PRODUCTION.md` and
   `C:\soundisblue\README.md` where reality differs from what A2 wrote (branch + PR).
9. **Clone folder** (only once the GitHub repo is renamed, otherwise leave for later): `soundisblue stop`,
   rename the clone to `repos\soundisblue`, `git remote set-url origin`, update the repo path in
   `config.psd1`, `soundisblue start`, repeat the checks of step 7.

Report "production rename done" (or the blocking step) to the dev PC through the
`Inter-computer communication` session.

## Progress (2026-12-04, production host)

Steps 1–7 done; production runs under the new names since 13:52.
- **Freeze:** production was already stopped (12:22) and `CompasSupervisor` disabled.
- **Inventory:** beyond the naming map, the scripts' internal function names and `$CompasConfig` became
  `*-Sib*` / `$SibConfig` (user's choice), the mutex and event-log source `SoundIsBlueSupervisor`, the
  pyroomacoustics `build\compas-stale` folder `soundisblue-stale`. The CLI is `soundisblue`, with a
  `sib.cmd` alias. The repo path `repos\compas_soundscape` stays until step 9.
- **Envs:** cloned to `soundisblue`, `-sa3`, `-pffdtd`, `-cuda`. The clone of `compas-soundscape` silently
  skipped 13,287 files that SYSTEM had installed readable by SYSTEM only (even elevated); they were filled in
  with `robocopy /B` (`deploy/PRODUCTION.md` § Troubleshooting). All imports and `pip check` pass.
- **Scripts folder:** `C:\soundisblue\` with logs copied (`Compas*.log` → `SoundIsBlue*.log`). Backups were
  **moved**, not copied, so the hardlinked snapshots stay deduplicated (14 snapshots).
- **Services and tasks:** old ones removed (`compas-uninstall.ps1`, plus `CompasBackup` by hand: the uninstall
  script leaves the backup tasks); `SoundIsBlue*` installed; `SoundIsBlueBackup` registered at 02:00.
- **Code:** the checkout had been fast-forwarded to `40824db` by hand at 13:08 while the supervisor was
  stopped, so its deploy steps never ran: `soundisblue build` and `soundisblue pffdtd-build` were run by hand.
  The supervisor's `soundisblue-pffdtd` env update then failed on the conda channel ToS (only `name:` had
  changed in `environment.yml`); the env was checked and its stamp set.
- **Checks:** `soundisblue status` all green, API healthz ok, soundisblue.com answers behind Access, an
  active share link opens (page and `/api/public/share`), the supervisor pulls `master` every 2 minutes.
  One job completed per worker role (13:58–14:03: `sa3-1`, `gpu-1`, `cpu-1`, `pffdtd-1`). The
  `SoundIsBlueBackup` task, run by hand as SYSTEM, wrote snapshot `20261204-135646` to
  `C:\soundisblue\backups` (8.2 MB copied, 7.1 GB hardlinked).
- **Not caused by the rename:** TangoFlux sound jobs without classifier-free guidance fail with
  `encode_text() got an unexpected keyword argument 'num_samples_per_prompt'` (`backend/tangoflux/model.py:319`,
  unchanged since `e4485a0`).

Step 9 done (14:49–15:05). The GitHub repo is `gramaziokohler/soundisblue` (PR #27).
- **Rename:** `C:\soundisblue\rename-clone.ps1` (elevated, transcript `logs\rename-clone-20261204-144911.log`)
  renamed `repos\compas_soundscape` → `repos\soundisblue` (Rename-Item retried while files were still in use),
  set `origin`, repaired the worktrees and `config.psd1` paths, reinstalled the services and restarted.
- **Frontend down 14:51–14:59:** pnpm's `node_modules` junctions and `.modules.yaml` (`virtualStoreDir`) are
  absolute paths, so they still pointed at `repos\compas_soundscape` and `next build` failed (`Cannot find
  module …\node_modules\next\dist\bin\next`). The script still printed "Finished", because `soundisblue build`
  exits 0 when the build fails. Fix: delete `logs\frontend-deps.sha256`; the supervisor's next cycle reran
  `pnpm install --frozen-lockfile` (same store, "Recreating node_modules"), built and restarted
  (`Deploy complete` 14:59:26). `deploy/PRODUCTION.md` § Troubleshooting has the entry.
- **Checks:** `soundisblue status` all True; the supervisor pulls the new `origin` ("Already up to date");
  soundisblue.com 302 to Access; `.next` rebuilt 14:58; a share link opens (page, `/api/public/share`, three
  audio files 200). One job completed per worker role (15:03–15:06): `cpu-1:light0` (pyroomacoustics),
  `pffdtd-1:0` (hybrid), `gpu-1` (sound), `sa3-1` (sa3).
- **Unrelated, older:** the supervisor's Python deps step fails with `setuptools==78.1.1` not found on the
  PyTorch index (in `pip-install.log` since 2026-11-28); nothing was missing.

Left: step 8 (delete the old envs and `C:\compas\` after a few days of clean running, user's go-ahead).
