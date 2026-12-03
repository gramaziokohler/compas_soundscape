---
name: debug-ui-visual-bug
description: Systematic methodology for debugging "I clicked X but nothing visibly changed" frontend bugs — separating state-layer verification from rendering-layer verification using console logs, ground-truth queries, object highlighting, and precise screenshot diffing. Also covers fully headless/no-image verification (live React Fiber object handles, canvas pixel readback, world-to-screen projection) for when visual/screenshot inspection isn't available. Use only when debugging a live visual bug (a control appears to have no effect, or it is unclear whether the bug is in app state, the library, or camera/occlusion). Do not use after routine UI edits. Includes @speckle/viewer FilteringExtension internals learned by reverse-engineering the bundle.
---

Start the app (`run-app`) only if this debugging session needs a live instance and
ports 8000/3000 are not already serving. Do not start the app as a post-edit habit.

## Step 0 — Script it, don't hand-click it

If you'll need more than 2-3 interactions or any looping/comparison, write a real Playwright test
immediately rather than driving the MCP browser tool by hand. Manual clicking breaks on Fast
Refresh (resets state, invalidates refs), stray dev-overlay popups, and stale element refs.

- For one-off exploration use the built-in browser pane (`mcp__Claude_Browser__*`: `read_page`,
  `javascript_tool`, `read_console_messages`); open it on the app the `run-app` skill started.
- For anything you'll run more than once, write a `.spec.ts` using `@playwright/test` and run via
  `pnpm exec playwright test` (see repo-specific gotchas below).
- Capture console output natively: `page.on('console', msg => logs.push(msg.text()))`. Don't
  reach for CDP log interception unless you're stuck driving a manual MCP browser session with no
  Playwright test around it (see "Manual-session console capture" below).

## Step 1 — Verify ground truth, not your own bookkeeping

Before touching rendering/screenshots, check the *actual underlying system state*, not a local
mirror of it (a Zustand-tracked count, a React ref, a UI badge). These can silently diverge from
reality. Query the real thing directly, e.g.:

```ts
await page.evaluate(() => /* access the real extension/instance state, not app state */);
```

or via CDP `Runtime.evaluate` with `returnByValue: true` in a manual session. If ground truth is
already correct after your fix, the bug is NOT in your state-update logic — stop patching state
code and move to Step 3 (rendering/visibility), not more state changes.

## Step 2 — Headless verification (no screenshots / image input needed)

Everything below is **numeric, not pictorial** — prefer it even when screenshots are available,
since it's more precise, and it's the *only* option when visual/image inspection isn't possible.
All snippets are `Runtime.evaluate` (CDP) or `page.evaluate` (Playwright) expressions with
`returnByValue: true`.

**Get a live handle to real app objects (viewer/store/instance), no source edits needed.**
React always tags DOM nodes with a `__reactFiber$xxxxx` property in dev builds — this works even
without the React DevTools extension, and even when `window.__REACT_DEVTOOLS_GLOBAL_HOOK__` exists
but has no renderers registered (checked: true in this repo, but useless — `getFiberRoots()`
returns nothing). Walk the tree from `<html>`, find your component by name, then walk its hooks
linked list (`fiber.memoizedState.next...`) for a `useRef` whose `.current` matches a known shape:

```js
const htmlEl = document.querySelector('html');
const fiberKey = Object.keys(htmlEl).find(k => k.startsWith('__reactFiber$'));
let target = null;
(function walk(fiber) {
  if (!fiber || target) return;
  const name = fiber.type && (fiber.type.displayName || fiber.type.name);
  if (name === 'SpeckleScene') { target = fiber; return; }   // match your component
  if (fiber.child) walk(fiber.child);
  if (fiber.sibling) walk(fiber.sibling);
})(htmlEl[fiberKey]);

let hook = target.memoizedState;
while (hook) {
  const cur = hook.memoizedState?.current;
  if (cur && typeof cur.getExtension === 'function') { window.__dbgViewer = cur; break; } // recognize by shape
  hook = hook.next;
}
```

Once stashed on `window`, requery it freely for the rest of the session (survives until next full
page navigation). For this repo specifically: `viewer.extensions` is a plain object keyed by
minified class names, not an array/Map — use `Object.values(viewer.extensions)` and find the one
with `typeof e.hideObjects === 'function'`. Then `ext.filteringState.isolatedObjects.length` etc.
is ground truth, live, with no console.log round-trip.

**Read exact pixel colors from a WebGL canvas — no image ever produced.** Works on any canvas
(2D or WebGL) via the `drawImage` trick, no `preserveDrawingBuffer` needed:

```js
const canvas = document.querySelector('canvas');
const off = document.createElement('canvas');
off.width = canvas.width; off.height = canvas.height;
off.getContext('2d').drawImage(canvas, 0, 0);
const [r, g, b, a] = off.getContext('2d').getImageData(x, y, 1, 1).data;
```

Returns a plain JSON array — diff two of these before/after an action for an unambiguous numeric
answer. Extend to a coarse grid of sample points (or a full-canvas checksum) for a whole-frame
"did anything change" check that's still 100% text, no image transmitted.

**Project world coordinates → screen pixel coordinates instead of guessing crop regions.** This is
what should have been done first last time a "thin edge-on sliver" mesh was mistaken for invisible
via a manually-eyeballed screenshot crop. Given any `THREE.Vector3`-like object (e.g. an object's
world position, reachable off the live viewer/scene handle above):

```js
const ndc = worldPos.clone().project(camera);        // → x,y,z each in [-1,1]
const px = (ndc.x + 1) / 2 * canvas.width;
const py = (1 - ndc.y) / 2 * canvas.height;           // Y is flipped vs. NDC
```

Project all 8 corners of an object's bounding box and take the resulting 2D bbox area in pixels —
if it's a handful of px², you know *upfront* a screenshot diff will be unreliable, instead of
discovering it after several rounds of manual visual inspection.

**Raycast for true (occlusion-aware) visibility**, when pixel color alone is ambiguous (e.g. two
objects share a color): cast a ray from the camera through the object's projected screen point,
intersect the scene, and check whether the *first* hit is the target object — that's the actual
definition of "visible to the eye" (unhidden AND unoccluded AND in-frustum), stronger than
`object.visible` or a hidden/isolated id-set membership check alone.

**Dead ends (validated, don't retry these):**
- `window.__THREE__` — just the revision string (e.g. `"140"`), not a namespace/instance reference.
- `Runtime.queryObjects` (CDP) — real and powerful (finds all live instances of a constructor on
  the heap) but requires a constructor's remote objectId first; the Fiber-walk above gets you to a
  live instance more directly, making this redundant here.
- `renderer.info.render.{calls,triangles}` — too coarse when the renderer batches geometry
  (confirmed: `renderer.batcher` exists in this app's Speckle renderer) since hiding one mesh
  inside a shared batch buffer may not change draw-call/triangle counts at all.

## Step 3 — Screenshot diffing, done correctly

- If the above still does not work, Screenshot only the region that should change. For a 3D viewer, that means **closing any
  overlapping side panel** first — `canvas.screenshot()` alone still includes overlapping DOM
  panels because it's a pixel-crop of the page, not an isolated canvas render.
- Diff with actual pixel comparison, not eyeballing thumbnails:

```python
from PIL import Image, ImageChops
import numpy as np
diff = ImageChops.difference(Image.open(before).convert('RGB'), Image.open(after).convert('RGB'))
arr = np.array(diff)
mask = arr.sum(axis=2) > 15
print('diff px:', mask.sum(), 'bbox:', diff.getbbox())
```

- Always crop and view the actual diff bbox before concluding "it changed" — a nonzero diff can
  still be pure UI chrome (focus ring, list-item highlight color) rather than the model.

## Step 4 — Reverse-engineer the bundle when docs don't cover behavior

When a third-party lib's `.d.ts` only gives signatures, not semantics (e.g. "are these two calls
mutually exclusive? is this state additive or reset on each call?"), grep the actual shipped bundle
instead of guessing:

```python
with open(r'node_modules/<pkg>/dist/index.js', encoding='utf-8') as f:
    content = f.read()
i = content.find('methodName')
print(content[max(0,i-150):i+500])
```

Minified bundles are usually one giant line per module — ripgrep/Grep can silently skip huge
lines, so use Python string search instead. This is how the `@speckle/viewer` internals below were
found.

## Repo-specific environment gotchas (compas_soundscape)

- **Shell sandbox**: Windows sandbox policy fails plain commands ("Sandbox policy
  'workspace_readwrite' is not supported... Windows sandbox helper only provides network proxy").
  Pass `required_permissions: ["all"]` on `Shell` calls once you hit this.
- **Playwright + pnpm**: `playwright.config.ts` and all `*.spec.ts` files must live inside
  `frontend/` (or wherever `@playwright/test` is actually installed). pnpm's strict, symlinked
  `node_modules` means Node's module resolution walking up from the repo root won't find
  `@playwright/test` if the config sits at the repo root.
- **Chromium version mismatch**: if `npx playwright install` grabs a different browser build than
  the workspace's pinned `@playwright/test` version expects, run `pnpm exec playwright install
  chromium` from `frontend/` instead of a bare `npx playwright install`.
- **Next.js dev hydration overlay from automation tooling**: browser automation extensions can
  inject attributes (e.g. `data-cursor-ref`) that trigger a false-positive Next.js hydration-error
  overlay unrelated to your change. Dismiss it via
  `document.querySelectorAll('nextjs-portal').forEach(el => el.remove())` and move on — don't debug
  it as a real bug.
- **Fast Refresh resets manual sessions**: editing a file the manual MCP browser session depends on
  triggers Fast Refresh, which can flip view mode back to default and close panels. Re-verify page
  state with a fresh `browser_snapshot` after any edit, don't assume prior refs/state still hold.
- **Card spacing is token-driven, not class-driven**: vertical gaps inside cards come from
  `--card-space-*`/`--card-gap-*` in `frontend/src/app/globals.css` consumed by the rhythm classes
  (`.card-shell`, `.card-stack*`, `.card-field*`, `.card-label`, `.card-collapse-body`). To verify a
  spacing report, read computed style rather than eyeballing: `getComputedStyle(el).gap` on the
  `.card-stack*` ancestor, or `getPropertyValue('--card-gap-control')` on `:root`. A component only
  reflects the tokens its own classes reference (e.g. a single-child `.card-stack` shows no gap).
  If a `globals.css` token edit is not reflected on screen, the compiled CSS chunk is stale
  (Turbopack on Windows sometimes does not re-emit): restart `pnpm dev`, delete `frontend/.next`,
  hard-refresh — do not "fix" it with a code change.
