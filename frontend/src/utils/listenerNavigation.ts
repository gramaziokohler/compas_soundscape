/**
 * Shift+arrow navigation between listeners in first-person mode, by their place in the model: the
 * listener reached is the nearest one in the arrow's direction, relative to where the view looks
 * (up = ahead, down = behind, left / right = sideways), on the horizontal plane (the model is Z-up).
 */

import { LISTENER_NAVIGATION } from '@/utils/constants';

export type ListenerArrow = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

export interface PlacedListener {
  id: string;
  position: readonly [number, number, number];
}

/** The horizontal direction an arrow points to, for a view of yaw `yaw` (useSpeckleFPS's convention). */
export function arrowDirection(arrow: ListenerArrow, yaw: number): [number, number] {
  const forward: [number, number] = [-Math.sin(yaw), -Math.cos(yaw)];
  const right: [number, number] = [forward[1], -forward[0]];
  switch (arrow) {
    case 'ArrowUp': return forward;
    case 'ArrowDown': return [-forward[0], -forward[1]];
    case 'ArrowRight': return right;
    case 'ArrowLeft': return [-right[0], -right[1]];
  }
}

/**
 * The listener the arrow leads to from `currentId`: among those within LISTENER_NAVIGATION.CONE_DEG of
 * the direction, the nearest along it (distance / cos of the angle off it, so a point straight ahead wins
 * over a slightly closer one off to the side). Null at the edge (nothing that way) or when `currentId`
 * is not among `listeners`.
 */
export function listenerInDirection(
  listeners: readonly PlacedListener[],
  currentId: string,
  direction: readonly [number, number],
): string | null {
  const current = listeners.find((l) => l.id === currentId);
  if (!current) return null;
  const minCos = Math.cos((LISTENER_NAVIGATION.CONE_DEG * Math.PI) / 180);
  let best: { id: string; score: number } | null = null;
  for (const l of listeners) {
    if (l.id === currentId) continue;
    const dx = l.position[0] - current.position[0];
    const dy = l.position[1] - current.position[1];
    const distance = Math.hypot(dx, dy);
    if (distance < LISTENER_NAVIGATION.MIN_STEP_M) continue;
    const cos = (dx * direction[0] + dy * direction[1]) / distance;
    if (cos < minCos) continue;
    const score = distance / cos;
    if (!best || score < best.score) best = { id: l.id, score };
  }
  return best?.id ?? null;
}
