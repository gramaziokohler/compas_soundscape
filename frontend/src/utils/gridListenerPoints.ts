/** Parses grid listener point ids of the form gridId-index and tells grid points apart from single receivers. */

import { GRID_LISTENER_CONFIG } from '@/utils/constants';

/**
 * Grid listener point ids have the form `${gridListenerId}-${pointIndex}`.
 * Splits on the LAST dash, since grid ids themselves contain dashes.
 *
 * Returns null when the id has no numeric point suffix (e.g. a single
 * receiver id, or a grid id on its own).
 */
export function parseGridPointId(pointId: string): { gridId: string; index: number } | null {
  const lastDash = pointId.lastIndexOf('-');
  if (lastDash <= 0) return null;
  const index = parseInt(pointId.substring(lastDash + 1), 10);
  if (isNaN(index)) return null;
  return { gridId: pointId.substring(0, lastDash), index };
}

/** The grid point a receiver id names (`${gridListenerId}-${index}`), or null for any other receiver. */
export function gridPointOf(receiverId: string): { gridId: string; index: number } | null {
  if (!receiverId.startsWith(GRID_LISTENER_CONFIG.ID_PREFIX)) return null;
  return parseGridPointId(receiverId);
}
