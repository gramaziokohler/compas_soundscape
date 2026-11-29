/**
 * GridPointSelection — the selected grid listener point drawn again in blue over its own instance
 * (lib/three/grid-receiver-manager.ts): a copy of the point a hair larger (GRID_POINT_DISPLAY), in the
 * occludable pass like the points, so walls hide it as they hide the point.
 *
 * It mirrors the selected instance's matrix (position, screen-space scale, saved view, FPS-hidden zero scale);
 * the owner calls `sync` after every matrix change. It takes no part in picking.
 */

import * as THREE from 'three';
import { SpeckleStandardMaterial } from '@speckle/viewer';
import { GRID_POINT_DISPLAY, OCCLUSION_GHOST, RECEIVER_CONFIG } from '@/utils/constants';
import { getCssColorHex } from '@/utils/utils';
import { mainPassOnly } from '@/lib/three/main-pass-only';

export class GridPointSelection {
  private readonly target: THREE.Object3D;
  private selectedIndex: number | null = null;
  private mesh: THREE.Mesh | null = null;
  private readonly mat4 = new THREE.Matrix4();
  private readonly enlarge = new THREE.Matrix4().makeScale(
    GRID_POINT_DISPLAY.SELECTION_SCALE, GRID_POINT_DISPLAY.SELECTION_SCALE, GRID_POINT_DISPLAY.SELECTION_SCALE,
  );

  constructor(target: THREE.Object3D) {
    this.target = target;
  }

  /** Draw the point at this instance index in blue (null: none). */
  setSelectedIndex(index: number | null): void {
    this.selectedIndex = index;
  }

  /** Mirror the selected instance of `base` after a change. */
  sync(base: THREE.InstancedMesh | null, visible: boolean): void {
    const index = this.selectedIndex;
    if (!base || index === null || index >= base.count) {
      if (this.mesh) this.mesh.visible = false;
      return;
    }
    const mesh = this.ensure(base);
    base.getMatrixAt(index, this.mat4);
    // a hidden point (FPS view through it) has zero scale: the selection vanishes with it
    mesh.matrix.multiplyMatrices(this.mat4, this.enlarge);
    mesh.visible = visible;
  }

  private ensure(base: THREE.InstancedMesh): THREE.Mesh {
    if (this.mesh && this.mesh.geometry === base.geometry) return this.mesh;
    this.dispose();
    const color = getCssColorHex(GRID_POINT_DISPLAY.SELECTION_COLOR_VAR);
    const mat = new SpeckleStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: RECEIVER_CONFIG.EMISSIVE_INTENSITY,
      roughness: RECEIVER_CONFIG.ROUGHNESS,
      metalness: RECEIVER_CONFIG.METALNESS,
      // transparent (fully opaque): drawn after the points, in render order
      transparent: true,
      opacity: 1,
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
    });
    mainPassOnly(mat);
    const mesh = new THREE.Mesh(base.geometry, mat);
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = GRID_POINT_DISPLAY.SELECTION_RENDER_ORDER;
    mesh.raycast = () => {};
    mesh.layers.disableAll();
    mesh.layers.enable(0);
    mesh.layers.enable(OCCLUSION_GHOST.LAYER);
    this.target.add(mesh);
    this.mesh = mesh;
    return mesh;
  }

  /** The geometry is the base mesh's (shared): only the material is disposed. */
  dispose(): void {
    if (!this.mesh) return;
    this.target.remove(this.mesh);
    (this.mesh.material as THREE.Material).dispose();
    this.mesh = null;
  }
}
