/** Makes a Three.js material draw only in the main render pass, skipping Speckle's multi-target passes. */

import type * as THREE from 'three';

/**
 * Draw with a material only in the main pass: Speckle's multi-target passes (normals for AO, …) would break
 * it. Typed loosely on purpose: three's and SpeckleStandardMaterial's `onBeforeRender` signatures differ.
 */
export function mainPassOnly(mat: THREE.Material): void {
  const original = mat.onBeforeRender.bind(mat) as (...args: unknown[]) => void;
  (mat as unknown as { onBeforeRender: (...args: unknown[]) => void }).onBeforeRender = (...args: unknown[]) => {
    const rt = (args[0] as THREE.WebGLRenderer).getRenderTarget() as { texture?: unknown } | null;
    if (rt?.texture && Array.isArray(rt.texture)) return;
    original(...args);
  };
}
