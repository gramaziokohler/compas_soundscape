/**
 * Which dry-stem file each timeline clip belongs to.
 *
 * A track is one file, unless its clips play from different object positions:
 * playback moves the source per clip (`Transport.dispatchClip`), so those
 * positions are separate stems. Clips within 1 mm share a stem. A global bed
 * stays one file — live playback ignores its position.
 */

import type { IterationLink } from '@/types/audio';

/** Positions that quantize to the same millimetre are one stem. */
export const STEM_POSITION_STEP_M = 0.001;

export interface StemEntityRef {
  bounds?: { center?: ArrayLike<number> | null } | null;
  position?: ArrayLike<number> | null;
}

export interface DryStemGroup {
  /** Indices into the track's `scheduledIterations`, in timeline order. */
  clipIndices: number[];
  /**
   * Where this stem plays, in model metres. The track's own position for the
   * default stem. Null for a global bed, and when the track has no position.
   */
  position: [number, number, number] | null;
  /** Unlinked clips, and clips that resolve onto the track's own position. */
  isDefault: boolean;
}

export function stemPositionKey(position: readonly [number, number, number]): string {
  const q = (v: number) => Math.round(v / STEM_POSITION_STEP_M) * STEM_POSITION_STEP_M;
  return [0, 1, 2].map((i) => q(position[i]).toFixed(3)).join(',');
}

function tupleOf(value: ArrayLike<number> | null | undefined): [number, number, number] | null {
  if (!value || value.length < 3) return null;
  const tuple: [number, number, number] = [Number(value[0]), Number(value[1]), Number(value[2])];
  return tuple.every(Number.isFinite) ? tuple : null;
}

/**
 * The position a clip plays from. Same rule as `build-score.ts`: the linked
 * entity's current bounds, then its current position, then the position stored
 * on the link. No link means the track's own position (returned here as null).
 */
export function resolveClipEntityPosition(
  link: IterationLink | undefined,
  entities: readonly StemEntityRef[] | undefined,
): [number, number, number] | null {
  if (!link) return null;
  if (link.entityIndex !== undefined && entities) {
    const entity = entities[link.entityIndex];
    const live = tupleOf(entity?.bounds?.center) ?? tupleOf(entity?.position);
    if (live) return live;
  }
  return tupleOf(link.entityPosition);
}

/**
 * Group a track's clips into dry stems.
 *
 * `clipPosition(i)` is the resolved entity position for clip i, or null when
 * the clip uses the track default. `defaultPosition` is that track position.
 */
export function groupDryStems(
  clipCount: number,
  clipPosition: (index: number) => [number, number, number] | null,
  defaultPosition: [number, number, number] | null,
  global: boolean,
): DryStemGroup[] {
  if (clipCount <= 0) return [];
  if (global) {
    return [{
      clipIndices: Array.from({ length: clipCount }, (_, i) => i),
      position: null,
      isDefault: true,
    }];
  }

  const defaultKey = defaultPosition ? stemPositionKey(defaultPosition) : null;
  const groups = new Map<string, DryStemGroup>();
  const order: string[] = [];

  for (let i = 0; i < clipCount; i++) {
    const pos = clipPosition(i);
    const key = pos ? stemPositionKey(pos) : (defaultKey ?? 'default');
    const isDefault = defaultKey === null ? pos === null : pos === null || key === defaultKey;
    const groupKey = isDefault ? (defaultKey ?? 'default') : key;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        clipIndices: [],
        position: isDefault ? defaultPosition : pos,
        isDefault,
      };
      groups.set(groupKey, group);
      order.push(groupKey);
    }
    group.clipIndices.push(i);
  }

  const defaults = order.filter((key) => groups.get(key)!.isDefault);
  const rest = order.filter((key) => !groups.get(key)!.isDefault);
  return [...defaults, ...rest].map((key) => groups.get(key)!);
}
