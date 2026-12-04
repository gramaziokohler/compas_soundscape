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

**Before starting:** services are stopped; PRs A1 and A2 are merged on `master`; an elevated
(Administrator) PowerShell is available.

1. **Freeze.** Disable the `CompasSupervisor` scheduled task so nothing pulls or restarts during the work.
2. **Inventory.** List every `compas` / `Compas` name in `C:\compas\*.ps1`, `config.psd1`, `README.md`, the
   nssm services, scheduled tasks, PATH/profile entries and machine environment variables. Anything not in
   the naming map is reported to the user before going on.
3. **Environments.** Clone to the new names (`compas-soundscape` → `soundisblue`, `compas-sa3`,
   `compas-pffdtd`, `compas-cuda` → `soundisblue-*`); check the editable installs (pyroomacoustics,
   stable-audio-3) and one import per env. Old envs are kept until step 8.
4. **Scripts folder.** Copy `C:\compas\` to `C:\soundisblue\` (logs included); rename the four scripts and
   the CLI command (PATH entry or shim); update `config.psd1` (env paths, service and task names, log
   paths, `SOUNDISBLUE_BACKUP_DIR`) and every `compas` name inside the scripts and their README.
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
