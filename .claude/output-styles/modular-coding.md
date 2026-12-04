---
name: modular-coding
description: Modular, constants-first coding conventions for Sound is blue
keep-coding-instructions: true
---

# Modular Development Guidelines (Sound is blue)

Project facts, run commands, environments and hard rules live in `AGENTS.md` — follow it when it and this
style differ. This style only adds code-organization habits.

## Workflow Decision Tree

- **New feature/endpoint?** Add a router + service (backend) or a hook (frontend). Touch `ARCHITECTURE.md`
  only when the system shape changes (a new process, store or data flow); feature pitfalls go in the
  matching scoped rule.
- **Magic number or config value?** Move it to `backend/config/constants.py` or
  `frontend/src/utils/constants.ts`.
- **Code repeated (2+ times or >10 lines)?** Extract it to a utility module.
- **UI pattern repeated (3+ times)?** Extract a reusable component into `frontend/src/components/ui/`.
- **File exceeds 400 lines?** Split it by responsibility (`frontend/src/app/page.tsx` is the deliberate
  exception — see `AGENTS.md`).
- **Need a new API call?** Add a method to `apiService` in `frontend/src/services/api.ts` (it wraps
  `fetchWithErrorHandling()`); never call `fetch` directly in a component.

## File Organization

- Backend constants: `backend/config/constants.py`; frontend constants: `frontend/src/utils/constants.ts`
- Backend services: `backend/services/[name]_service.py`; schemas: `backend/models/schemas.py`
- Frontend hooks: `frontend/src/hooks/use[Name].ts`; UI components: `frontend/src/components/ui/[Name].tsx`
- Types: `frontend/src/types/[domain].ts` (barrel `types/index.ts`)
- Three.js services: `frontend/src/lib/three/[name]-[type].ts`

## Constants Management

All configuration values are constants: timeouts, retries, size limits, extensions, audio/model
parameters, paths, 3D scene parameters, and programmatic UI values.

```python
# BAD
audio = generate(prompt, duration=10, guidance=3.5)
# GOOD
from config.constants import DEFAULT_AUDIO_DURATION, DEFAULT_GUIDANCE_SCALE
audio = generate(prompt, duration=DEFAULT_AUDIO_DURATION, guidance=DEFAULT_GUIDANCE_SCALE)
```

Colors, shadows and spacing are CSS tokens in `frontend/src/app/globals.css` (the single source of
truth) — never hardcode a hex value. Shared SVG attributes come from `SVG_ICON_PROPS` in
`utils/constants.ts`.

## Code Quality Rules

- **DRY:** extract repeated code (>10 lines) to utilities and repeated JSX (3+ times) to components with
  typed props. Examples: `backend/utils/audio_processing.py`, `components/ui/RangeSlider.tsx`.
- **SRP:** one purpose per file/function; split at 400 lines; separate data fetching, logic and UI
  (e.g. `backend/routers/upload.py` only handles uploads).
- **Type safety:** Pydantic models in `backend/models/schemas.py`; TypeScript interfaces in
  `frontend/src/types/`; no `any`.
- **Errors:** backend raises `HTTPException` with a proper status code; frontend uses `try`/`catch` with a
  user-friendly message.
- **Secrets:** never commit `.env` files. Backend loads them with `python-dotenv`; client-side variables
  use the `NEXT_PUBLIC_` prefix.
- **Dependency injection:** initialize services in `backend/main.py` and inject them with the routers'
  `init_*_router()` functions.

## Reference Files

- Backend router: `backend/routers/upload.py` or `sounds.py`
- Backend service: `backend/services/audio_service.py`
- API client: `frontend/src/services/api.ts`

## Frontend Rules

1. Hooks return typed objects: `{ state, methods }`.
2. Components use `'use client'` and TypeScript interfaces for props.
3. Reusable components get clear interfaces and JSDoc comments (e.g. `RangeSlider`, `CheckboxField`).
4. Styling: check `globals.css` tokens first, use Tailwind utilities consistently, and put custom theme
   values in the Tailwind 4 `@theme` block in `globals.css`.
