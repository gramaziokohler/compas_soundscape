/**
 * Sound Positioning Utilities
 *
 * Helper functions for calculating sound positions in 3D space.
 * Extracted from useSoundGeneration.ts to reduce duplication.
 */

import * as THREE from 'three';
import type { DrawnArea } from "@/types/area-drawing";
import {
  AREA_DRAWING
} from "@/utils/constants";
import {
  randomPointInPolygon2D,
  unprojectPoint2DTo3D,
  chooseProjectionAxes,
  computePolygonBounds,
} from "@/lib/three/polygon-utils";

/**
 * Geometry bounding box
 */
export interface GeometryBounds {
  min: [number, number, number];
  max: [number, number, number];
}

/**
 * Generate random 3D positions within a drawn polygon area.
 *
 * Uses rejection sampling in the 2D projected polygon, then unprojects
 * back to 3D at planeOrigin.z + hearingHeight (Z-up convention).
 *
 * @param area - Drawn polygon area with projected 2D vertices
 * @param count - Number of positions to generate
 * @param hearingHeight - Height above the polygon plane (default 1.5m)
 * @returns Array of [x, y, z] positions
 */
export function generatePositionsInArea(
  area: DrawnArea,
  count: number,
  hearingHeight: number = AREA_DRAWING.HEARING_HEIGHT
): [number, number, number][] {
  const polygon2D = area.projectedVertices;
  if (polygon2D.length < 3) return [];

  const planeOrigin = new THREE.Vector3(...area.planeOrigin);
  const planeNormal = new THREE.Vector3(...area.planeNormal);
  const axes = chooseProjectionAxes(planeNormal);
  const bounds = computePolygonBounds(polygon2D);

  const positions: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    const pt2D = randomPointInPolygon2D(polygon2D, bounds);
    const pt3D = unprojectPoint2DTo3D(pt2D, planeOrigin, planeNormal, axes);

    // Apply hearing height along Z (Z-up convention)
    positions.push([pt3D.x, pt3D.y, pt3D.z + hearingHeight]);
  }

  return positions;
}

/**
 * Distribute random positions across a bounding box footprint (Z-up).
 *
 * Sounds are placed at `hearingHeight` above the model floor (min Z), within
 * the box's X/Y extent. Used when a text-based card has no drawn area — the
 * model bounding box is the placement region.
 *
 * @param bounds - Model bounding box
 * @param count - Number of positions to generate
 * @param hearingHeight - Height above the floor (default 1.5m)
 * @returns Array of [x, y, z] positions
 */
export function generatePositionsInBounds(
  bounds: GeometryBounds,
  count: number,
  hearingHeight: number = AREA_DRAWING.HEARING_HEIGHT,
): [number, number, number][] {
  const [minX, minY, minZ] = bounds.min;
  const [maxX, maxY, maxZ] = bounds.max;
  const dx = Math.max(0, maxX - minX);
  const dy = Math.max(0, maxY - minY);
  const z = Math.min(maxZ, minZ + hearingHeight);

  const positions: [number, number, number][] = [];
  for (let i = 0; i < count; i++) {
    positions.push([minX + Math.random() * dx, minY + Math.random() * dy, z]);
  }
  return positions;
}
