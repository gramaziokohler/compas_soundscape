# Prompt for Claude Design — visual audit and design system for Sound is blue

Paste everything below the line into Claude Design. Attach:
- `frontend/src/app/globals.css` (all colour, spacing and card tokens; light and dark)
- `frontend/src/utils/constants.ts` (UI constants, `SVG_ICON_PROPS`)
- screenshots of the screens listed in §3, in light and dark, at 1280×800 (and one at 1920×1080)
- one current report or slide and one matplotlib figure, for §5

---

You are the design lead for **Sound is blue** (repo `compas_soundscape`), a web app where architects and acoustic
designers open a 3D building model, place sound sources and listeners, generate or search sounds, simulate room
acoustics, and listen to the result spatially. Users are architects, acousticians and students; sessions are
long and the 3D viewport is the centre of attention. The UI must feel calm, precise and scientific, never gamey.

Technical constraints for anything you propose:
- Next.js + React + Tailwind 4. **All colours, shadows, radii and spacing are CSS custom properties in
  `globals.css`** (the single source of truth, exposed to Tailwind through `@theme inline`). Components may not
  contain hex/rgba literals; Three.js and canvas colours also read the tokens. Propose changes as token edits
  plus component rules, not one-off styles.
- Cards own their inset and vertical rhythm through `--card-space-*`, `--card-gap-*` and the `.card-*` classes.
- Light and dark themes (`data-theme` + `prefers-color-scheme`). Windows and macOS, mouse and trackpad;
  shortcut labels are platform-specific (Ctrl vs ⌘).
- Two UI modes: **Simple** (floating bubbles around the viewport: Soundscapes left, Acoustics and Listeners right)
  and **Expert** (left sidebar wizard of cards; right sidebar with ObjectExplorer on top and an entity info panel
  below). A read-only **share view** exists for anonymous visitors.

## 1. Audit the design system (tokens)
1. Inventory the tokens in `globals.css`: list duplicates, near-duplicates (ΔE < 3), unused-looking families,
   and tokens whose name does not say their role. Propose a reduced, role-based palette (surface, text, border,
   accent, state: info/success/warning/error, data-viz) for light and dark.
2. Check contrast (WCAG AA: 4.5:1 text, 3:1 UI and large text) for every text/background pair in both themes;
   give a table of failures with the fix.
3. Spacing and radius scale: is there one scale, used consistently? Propose the scale and where each step applies.
4. Typography: sizes, weights and line heights in use; propose a 5–6 step type scale with roles (title, card
   title, label, body, caption, numeric/monospace for measurements).
5. Data-visualisation palette for acoustics (heatmaps of SPL/C50/D50, frequency bands, absorption legend, IR
   waveforms): perceptually uniform sequential + diverging + categorical (≥8, colour-blind safe), each in both
   themes.

## 2. Audit the component kit
For each, show current vs proposed, with states (default, hover, focus-visible, active, disabled, loading,
error, empty): buttons (primary/secondary/ghost/icon), toggles, sliders and range sliders, number fields with
units, selects/dropdowns, tabs, checkbox fields, tooltips/popovers, context menu, modals and dialogs, notice
bars/toasts, progress (determinate, indeterminate, per-stage job progress with queue position), cards (header,
collapse, actions menu, nested sections), list/tree rows (ObjectExplorer), badges/chips, legends, icon set
(stroke width, size grid, one family).

## 3. Audit the screens (light + dark)
Check hierarchy, alignment, density, consistency with the kit, and what the user sees first:
1. Home: project cards, model browser, upload prompt, empty state.
2. 3D scene: viewport overlays (view-mode toolbar, render-style button, bottom bar, volume, shortcuts, FPS hint,
   orientation indicator), model load/upload progress, recovery panel, context menu.
3. Simple mode bubbles: Soundscapes / Acoustics / Listeners columns, bubble-to-panel connector, add buttons.
4. Expert mode sidebars: left wizard cards (sound generation, analysis, acoustics simulation incl. hybrid
   crossover band, grid listeners with heatmap and per-source progress), right ObjectExplorer + entity panel.
5. Acoustics panels: materials assignment and custom material dialog, absorption legend, directivity import,
   IR preview panel and IR list, sound paths view, heatmap legend.
6. Audio: DAW dock/timeline (tracks, clips, waveforms, playhead, zoom), sound editor/FX window, waveform players.
7. Share view (read-only) and collaboration panel; privacy notice; bug report button.
For each screen: top 3 problems, the proposed fix, and a mock of the fixed version.

## 4. Interaction and accessibility
Focus order and visible focus in sidebars and dialogs; keyboard paths for the main flows; hit-target sizes on
trackpads; motion (respect `prefers-reduced-motion`); how long-running jobs communicate state (queued, running
with stage, done, failed, cancelled) consistently everywhere.

## 5. Documents, reports and figures (same brand outside the app)
- A Markdown/PDF **report template** look: title block, summary box, tables, figure captions, the Validation
  appendix (commands + results, monospace), page header/footer.
- A **figure style** for matplotlib (fonts, sizes, line widths, grid, the data-viz palette from §1.5) to export
  as `docs/style/soundisblue.mplstyle` values.
- A **slide template** (title, section, two-column, figure, results table) in the same palette.
- Diagram style for architecture/data-flow diagrams (Mermaid-compatible colours and shapes).

## Deliverables
1. A design-system page: tokens (light/dark), type scale, spacing/radius scale, data-viz palettes, icon rules.
2. The component kit with all states.
3. Annotated before/after mocks for each screen in §3.
4. A prioritised change list: each item = problem, proposal, tokens/components touched, effort (S/M/L).
5. An exact `globals.css` token diff (names and values for light and dark) that a developer can apply directly,
   plus the list of component rules it implies.
