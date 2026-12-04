'use client';

/** Hook that fetches and caches the grid listener heatmap documents of a simulation run. */

import { useEffect, useState } from 'react';
import { apiService } from '@/services/api';
import type { GridHeatmapDocument, GridHeatmapEntry } from '@/types/gridHeatmap';

// One fetch per grid of a run (a new run has a new simulation id, so an entry never goes stale)
const docCache = new Map<string, Promise<GridHeatmapDocument | null>>();

function fetchDoc(simulationId: string, gridId: string): Promise<GridHeatmapDocument | null> {
  const key = `${simulationId}:${gridId}`;
  const cached = docCache.get(key);
  if (cached) return cached;
  const request = apiService.getGridHeatmap(simulationId, gridId).catch(() => {
    docCache.delete(key);
    return null;
  });
  docCache.set(key, request);
  return request;
}

/** The heatmaps of a run's grid listeners (`grid_heatmaps` of its results JSON); undefined while loading. */
export function useGridHeatmapDocs(
  simulationId: string | null | undefined,
  entries: readonly GridHeatmapEntry[],
): GridHeatmapDocument[] | undefined {
  const [docs, setDocs] = useState<GridHeatmapDocument[] | undefined>(undefined);
  const key = entries.map((e) => e.grid_id).join('|');
  useEffect(() => {
    if (!simulationId || entries.length === 0) { setDocs([]); return; }
    let cancelled = false;
    setDocs(undefined);
    void Promise.all(entries.map((e) => fetchDoc(simulationId, e.grid_id))).then((found) => {
      if (!cancelled) setDocs(found.filter((d): d is GridHeatmapDocument => d !== null));
    });
    return () => { cancelled = true; };
    // the entries are read through their grid ids
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simulationId, key]);
  return docs;
}
