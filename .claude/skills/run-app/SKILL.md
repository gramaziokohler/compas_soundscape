---
name: run-app
description: >-
  Start, check or stop the local Sound is blue app on the DEV PC (FastAPI :8000, Next.js :3000, Redis, optional
  workers) and look at it in the built-in browser pane, optionally on the test model. Use only when the user
  asks to run/open/verify the app, or when debugging a live bug that cannot be diagnosed from code, logs or
  tests. Never as a routine post-edit check. On the production host never start anything by hand: use the
  `soundisblue` CLI (deploy/PRODUCTION.md).
---

# Run the app (dev PC)

Interpreter and tool paths come from `.claude/devflow.json` → `machines.<this machine>.paths`. Never use bare
`python`, `mamba run`, `ruff` or `pnpm` from an unknown PATH: on the dev PC bare `python` is a system 3.9.
Below, `$PY` = `paths.python-backend`, `$PY_SA3` = `paths.python-sa3`, repo = the project root.

## 0. Already running? Reuse it.
```bash
curl -s -o /dev/null -m 5 -w "backend %{http_code}\n" http://localhost:8000/api/speckle/models
curl -s -o /dev/null -m 30 -w "frontend %{http_code}\n" http://localhost:3000
```
200/200 → skip to step 3. Never restart servers the user started just to "verify".

## 1. Redis
`"C:/Program Files/Memurai/memurai-cli.exe" ping` → `PONG` (`redis-cli` is not on PATH here).

## 2. Start (Bash tool, each with `run_in_background: true`, absolute paths, no `cd` chains)
```bash
cd <repo>/backend  && "$PY" -m uvicorn main:app --port 8000 --log-config log_config.json
cd <repo>/frontend && ./node_modules/.bin/next dev --turbopack --port 3000
```
Workers only when the task needs jobs (generation, simulation):
```bash
cd <repo>/backend && "$PY" -m workers.worker_main --role cpu --slots 4 --worker-id cpu-1
cd <repo>/backend && "$PY" -m workers.worker_main --role gpu --slots 1 --worker-id gpu-1
cd <repo>/backend && "$PY" -m workers.worker_main --role pffdtd --slots 1 --worker-id pffdtd-1
cd <repo>/backend && "$PY_SA3" -m workers.worker_main --role sa3 --slots 1 --worker-id sa3-1
```
Readiness: backend answers in ~10 s; the first frontend page compiles in ~15–20 s (curl with `-m 60`).
Killing a worker prints `OSError: handle is closed` from multiprocessing: harmless.

## 3. Look at it
- Built-in browser pane (`mcp__Claude_Browser__*`): navigate, then prefer `get_page_text` / `read_page` over
  screenshots; screenshots at `scale: 0.5` unless a pixel detail matters. Viewport for comparisons 1280×800.
- **Test model** (only when a check needs a real scene — not by default): `http://localhost:3000/?model_id=d6aae1de14`
  (Speckle project `b1dcc731a1`, saved soundscape with simulations, grid heatmaps and IRs under
  `backend/data/soundscapes/<workspace>/d6aae1de14/`). It needs the dev workspace cookie of this machine.
- Judge UI against `.cursor/rules/ui-conventions.mdc` (and `daw-timeline.mdc` for the timeline); report
  PASS/FAIL per point with what was seen. For "clicked X, nothing changed" bugs use `debug-ui-visual-bug`.
- Production (`https://soundisblue.com`) sits behind Cloudflare Access: an agent cannot open it without the user
  signing in in the browser pane. Prefer local reproduction; read prod logs on the prod host only.

## 4. Stop what you started (only that)
Stop the background shells you launched (TaskStop / their task ids). If a port stays busy:
```powershell
Get-WmiObject Win32_Process -Filter "Name = 'python.exe' AND CommandLine LIKE '%spawn_main%'" | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
$p = (Get-NetTCPConnection -LocalPort 3000 -State Listen -ErrorAction SilentlyContinue).OwningProcess | Select-Object -First 1; if ($p) { Stop-Process -Id $p -Force }
```
