'use client';

/** Hook returning whether a ray-traced run would map grid listeners, which changes the simulation card's options. */

import { useGridListenersStore } from '@/store';

/**
 * Whether a ray-traced run would map grid listeners (GRID_HEATMAP): ray tracing is on and a grid
 * listener with points is shown for simulation. The card then offers MONO / FOA, the SH-moments
 * tail and no diffraction.
 */
export function useGridRunActive(rayTracing: boolean): boolean {
  const active = useGridListenersStore((s) => s.gridListeners.some((g) => !g.hiddenForSimulation && g.points.length > 0));
  return rayTracing && active;
}
