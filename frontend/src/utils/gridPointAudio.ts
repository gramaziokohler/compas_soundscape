/**
 * Whether hearing a grid point should keep the current IRs until its own arrive: the active simulation
 * card renders that grid's IRs on demand and holds none for the point yet (lib/acoustics/grid-heatmap.ts
 * `isPendingGridPoint`, read against the live stores). Shared by first-person entry (page.tsx) and the
 * grid point click (useSpeckleCoordinatorCallbacks), which both switch the heard listener.
 */

import { useAcousticsSimulationStore } from '@/store';
import { useUIStore } from '@/store/uiStore';
import { isPendingGridPoint } from '@/lib/acoustics/grid-heatmap';
import type { SourceReceiverIRMapping } from '@/types/audio';

export function isPendingActiveGridPoint(pointId: string): boolean {
  const sims = useAcousticsSimulationStore.getState();
  const active = sims.activeSimulationIndex !== null ? sims.simulationConfigs[sims.activeSimulationIndex] : null;
  const mapping = (active as { sourceReceiverIRMapping?: SourceReceiverIRMapping } | null | undefined)?.sourceReceiverIRMapping;
  return isPendingGridPoint(pointId, useUIStore.getState().onDemandGrids, mapping);
}
