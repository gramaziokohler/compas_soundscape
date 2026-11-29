/**
 * GridMismatchOverlay — the red copy drawn ON TOP of grid listener points that have drifted from their
 * simulation-time position (lib/three/grid-receiver-manager.ts). A sibling InstancedMesh (not a tint of the
 * shared base material) so it renders reliably through the Speckle pipeline; it shares the base mesh's
 * geometry and mirrors the matrices of the marked instances.
 */

import * as THREE from 'three';
import { SpeckleStandardMaterial } from '@speckle/viewer';
import { OCCLUSION_GHOST, RECEIVER_CONFIG } from '@/utils/constants';
import { attachOcclusionGhost } from '@/lib/three/occlusion-ghost';
import { mainPassOnly } from '@/lib/three/main-pass-only';
import { getCssColorHex } from '@/utils/utils';

const MISMATCH_OPACITY = 0.85;
const MISMATCH_RENDER_ORDER = 990;

export class GridMismatchOverlay {
  private readonly target: THREE.Object3D;
  private overlay: THREE.InstancedMesh | null = null;
  private readonly mat4 = new THREE.Matrix4();

  constructor(target: THREE.Object3D) {
    this.target = target;
  }

  /** Draw the base instances at `indices` (those within its count) in red; none hides the overlay. */
  update(base: THREE.InstancedMesh | null, indices: Iterable<number>): void {
    const wanted = base ? Array.from(indices).filter((i) => i < base.count) : [];
    if (!base || wanted.length === 0) {
      if (this.overlay) this.overlay.count = 0;
      return;
    }
    const overlay = this.ensure(base);
    wanted.forEach((index, n) => {
      // Mirror the base instance's matrix (position + screen-space scale) so the
      // red overlay sits exactly on top of the corresponding grid point.
      base.getMatrixAt(index, this.mat4);
      overlay.setMatrixAt(n, this.mat4);
    });
    overlay.count = wanted.length;
    overlay.instanceMatrix.needsUpdate = true;
  }

  private ensure(base: THREE.InstancedMesh): THREE.InstancedMesh {
    if (this.overlay && this.overlay.geometry === base.geometry) return this.overlay;
    this.dispose();
    const mat = new SpeckleStandardMaterial({
      color: getCssColorHex('--color-error'),
      emissive: getCssColorHex('--color-error'),
      emissiveIntensity: RECEIVER_CONFIG.EMISSIVE_INTENSITY,
      roughness: RECEIVER_CONFIG.ROUGHNESS,
      metalness: RECEIVER_CONFIG.METALNESS,
      transparent: true,
      opacity: MISMATCH_OPACITY,
      depthWrite: false,
      depthTest: true,
      side: THREE.FrontSide,
    });
    mainPassOnly(mat);

    const overlay = new THREE.InstancedMesh(base.geometry, mat, base.instanceMatrix.count);
    overlay.count = 0;
    overlay.renderOrder = MISMATCH_RENDER_ORDER;
    overlay.userData.isGridMismatchOverlay = true;
    overlay.layers.disableAll();
    overlay.layers.enable(0);
    overlay.layers.enable(4);
    // Mismatched points stay red (faint) behind obstacles too.
    attachOcclusionGhost(overlay, OCCLUSION_GHOST.LISTENER_OPACITY_RATIO);
    this.target.add(overlay);
    this.overlay = overlay;
    return overlay;
  }

  /** The geometry is the base mesh's (shared): only the material is disposed. */
  dispose(): void {
    if (!this.overlay) return;
    this.target.remove(this.overlay);
    (this.overlay.material as THREE.Material).dispose();
    this.overlay = null;
  }
}
