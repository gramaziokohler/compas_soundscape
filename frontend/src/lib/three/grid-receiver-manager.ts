/** Manager that draws grid listener points in the 3D scene as a single InstancedMesh. */

import * as THREE from 'three';
import { SpeckleStandardMaterial } from '@speckle/viewer';
import { RECEIVER_CONFIG, OCCLUSION_GHOST } from '@/utils/constants';
import { attachOcclusionGhost } from '@/lib/three/occlusion-ghost';
import { GridPointSelection } from '@/lib/three/grid-point-selection';
import { GridMismatchOverlay } from '@/lib/three/grid-mismatch-overlay';
import type { ListenerViewOrientation } from '@/types/receiver';
import { getCssColorHex } from '@/utils/utils';
import {
  loadHeadphonesGeometry,
  invalidateHeadphonesCache,
  type HeadphonesGeometryResult,
} from '@/lib/three/headphones-loader';

const MAX_GRID_INSTANCES = 5000;

/**
 * GridReceiverManager
 *
 * Renders grid listener points using a single InstancedMesh (one geometry + one material).
 * Slider changes only update instance matrices — no material or geometry recreation.
 */
export class GridReceiverManager {
  private scene: THREE.Scene;
  private parentGroup: THREE.Group | null;
  private scaleForSounds: number;
  private instancedMesh: THREE.InstancedMesh | null = null;
  private positions: [number, number, number][] = [];
  private pointIds: string[] = [];
  private readonly dummy = new THREE.Object3D();
  private gridListenerId: string | null = null;
  private headphonesGeomResult: HeadphonesGeometryResult | null = null;
  private headphonesLoadInitiated = false;
  // Instance indices hidden while viewing through them in FPS mode (zero-scale).
  private hiddenIndices: Set<number> = new Set();
  // ── Mismatch overlay ──────────────────────────────────────────────────────
  // A separate InstancedMesh rendered ON TOP of grid points that have drifted
  // from their simulation-time position (red). A sibling mesh (not tinting the
  // shared base material) so it renders reliably through the Speckle pipeline.
  private pointIdToIndex: Map<string, number> = new Map();
  private mismatchedPointIds: Set<string> = new Set();
  private readonly mismatchOverlay: GridMismatchOverlay;
  // The selected point drawn in blue (lib/three/grid-point-selection.ts)
  private readonly overlays: GridPointSelection;
  private selectedPointId: string | null = null;

  constructor(scene: THREE.Scene, scaleForSounds: number, parentGroup?: THREE.Group) {
    this.scene = scene;
    this.scaleForSounds = scaleForSounds;
    this.parentGroup = parentGroup || null;
    this.overlays = new GridPointSelection(this.parentGroup || this.scene);
    this.mismatchOverlay = new GridMismatchOverlay(this.parentGroup || this.scene);
    this.ensureHeadphonesGeometry();
  }

  /** Last screen-space scale per instance (updateScreenSpaceScale), reused by matrix rewrites. */
  private instanceScales: number[] = [];

  /** Saved first-person view per point id (`${gridListenerId}-${index}`): turns the point's mesh. */
  private pointViews: ReadonlyMap<string, ListenerViewOrientation> = new Map();

  public setPointViews(views: ReadonlyMap<string, ListenerViewOrientation>): void {
    this.pointViews = views;
    if (!this.instancedMesh) return;
    for (let i = 0; i < this.instancedMesh.count; i++) this.applyInstanceMatrix(i);
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    this.updateMismatchOverlay();
    this.syncOverlays();
  }

  /** Draw a shown point (`${gridListenerId}-${index}`) in blue; null clears it. */
  public setSelectedPointId(pointId: string | null): void {
    this.selectedPointId = pointId;
    this.syncOverlays();
  }

  private syncOverlays(): void {
    const index = this.selectedPointId === null ? undefined : this.pointIdToIndex.get(this.selectedPointId);
    this.overlays.setSelectedIndex(index ?? null);
    this.overlays.sync(this.instancedMesh, this.pointsVisible);
  }

  private ensureHeadphonesGeometry(): void {
    if (this.headphonesGeomResult || this.headphonesLoadInitiated) return;
    this.headphonesLoadInitiated = true;
    loadHeadphonesGeometry(this.scaleForSounds)
      .then((result) => {
        this.headphonesGeomResult = result;
        // If the InstancedMesh was already created with a cube fallback,
        // dispose it so the next updatePoints rebuilds with the OBJ geometry.
        if (this.instancedMesh) {
          const target = this.parentGroup || this.scene;
          target.remove(this.instancedMesh);
          this.instancedMesh.geometry.dispose();
          (this.instancedMesh.material as THREE.Material).dispose();
          this.instancedMesh = null;
        }
      })
      .catch((err) => {
        console.warn('[GridReceiverManager] Headphones.obj load failed, using cube fallback:', err);
      });
  }

  private ensureInstancedMesh(): THREE.InstancedMesh {
    if (this.instancedMesh) return this.instancedMesh;

    const baseHalfSize = RECEIVER_CONFIG.CUBE_SIZE_MULTIPLIER * this.scaleForSounds;
    let geom: THREE.BufferGeometry;

    if (this.headphonesGeomResult) {
      geom = this.headphonesGeomResult.geometry;
    } else {
      geom = new THREE.BoxGeometry(baseHalfSize * 2, baseHalfSize * 2, baseHalfSize * 2);
    }

    const mat = new SpeckleStandardMaterial({
      color: getCssColorHex('--color-receiver'),
      emissive: getCssColorHex('--color-receiver'),
      emissiveIntensity: RECEIVER_CONFIG.EMISSIVE_INTENSITY,
      roughness: RECEIVER_CONFIG.ROUGHNESS,
      metalness: RECEIVER_CONFIG.METALNESS,
      transparent: false,
      depthWrite: true,
      depthTest: true,
      side: THREE.FrontSide,
    });
    this.applyFaint(mat);

    const origOnBeforeRender = mat.onBeforeRender.bind(mat);
    mat.onBeforeRender = (renderer: any, _scene: any, camera: any, geometry: any, object: any) => {
      const rt = renderer.getRenderTarget();
      if (rt?.texture && Array.isArray(rt.texture)) return;
      if (origOnBeforeRender) origOnBeforeRender(renderer, _scene, camera, geometry, object);
    };

    const mesh = new THREE.InstancedMesh(geom, mat, MAX_GRID_INSTANCES);
    mesh.count = 0;
    mesh.userData.isGridListener = true;
    mesh.userData.customObjectType = 'grid-receiver';
    mesh.layers.disableAll();
    mesh.layers.enable(0);
    mesh.layers.enable(4);
    mesh.visible = this.pointsVisible;
    // Fainter silhouette where the model hides a grid point (two transparency levels).
    attachOcclusionGhost(mesh, OCCLUSION_GHOST.LISTENER_OPACITY_RATIO);

    const target = this.parentGroup || this.scene;
    target.add(mesh);
    this.instancedMesh = mesh;
    return mesh;
  }

  /** Remembered so a mesh (re)created while hidden stays hidden. */
  private pointsVisible = true;
  /** The shown grid is hidden for simulation: its points are drawn faint. */
  private faint = false;

  private applyFaint(mat: THREE.Material): void {
    const opacity = this.faint ? RECEIVER_CONFIG.HIDDEN_FOR_SIMULATION_OPACITY : 1;
    if (mat.opacity === opacity && mat.transparent === this.faint) return;
    mat.transparent = this.faint;
    mat.opacity = opacity;
    mat.depthWrite = !this.faint;
    mat.needsUpdate = true;
  }

  /** Draw the grid points faint (the shown grid listener is hidden for simulation). */
  public setFaint(faint: boolean): void {
    this.faint = faint;
    if (this.instancedMesh) this.applyFaint(this.instancedMesh.material as THREE.Material);
    this.syncOverlays();
  }
  public setGridListenerId(id: string | null): void { this.gridListenerId = id; }
  public getGridListenerId(): string | null { return this.gridListenerId; }
  public setVisible(visible: boolean): void {
    this.pointsVisible = visible;
    if (this.instancedMesh) this.instancedMesh.visible = visible;
    this.syncOverlays();
  }
  public getPositions(): [number, number, number][] { return this.positions; }
  /** Returns the point ID for a given instance index, or null if out of range. */
  public getPointId(instanceId: number): string | null {
    return this.pointIds[instanceId] ?? null;
  }

  /**
   * Hide or show a single grid listener instance (by instance index). Hidden
   * instances are rendered with zero scale, so they disappear while the rest
   * of the grid stays visible.
   */
  public setInstanceVisible(instanceIndex: number, visible: boolean): void {
    if (visible) {
      this.hiddenIndices.delete(instanceIndex);
    } else {
      this.hiddenIndices.add(instanceIndex);
    }
    if (this.instancedMesh && instanceIndex < this.instancedMesh.count) {
      this.applyInstanceMatrix(instanceIndex);
      this.instancedMesh.instanceMatrix.needsUpdate = true;
    }
    this.syncOverlays();
  }

  /** The point id viewed through in FPS mode (hidden), kept across point updates. */
  private hiddenPointId: string | null = null;

  /**
   * Hide the point viewed through in FPS mode by its id (`${gridListenerId}-${index}`), or with null show
   * it again. Unlike `setInstanceVisible`, it holds when the points are drawn after the FPS entry.
   */
  public setHiddenPointId(pointId: string | null): void {
    const previous = this.hiddenPointId === null ? undefined : this.pointIdToIndex.get(this.hiddenPointId);
    this.hiddenPointId = pointId;
    if (previous !== undefined) this.setInstanceVisible(previous, true);
    const index = pointId === null ? undefined : this.pointIdToIndex.get(pointId);
    if (index !== undefined) this.setInstanceVisible(index, false);
  }

  /** Find the instance index whose position matches the given position (within epsilon). */
  public findInstanceAtPosition(position: THREE.Vector3): number | null {
    const EPS = 1e-3;
    for (let i = 0; i < this.positions.length; i++) {
      const p = this.positions[i];
      if (
        Math.abs(p[0] - position.x) < EPS &&
        Math.abs(p[1] - position.y) < EPS &&
        Math.abs(p[2] - position.z) < EPS
      ) {
        return i;
      }
    }
    return null;
  }

  /** Write the matrix for one instance, honouring the hidden (zero-scale) state. */
  private applyInstanceMatrix(index: number, scale?: number): void {
    const pos = this.positions[index];
    if (!pos) return;
    this.dummy.position.fromArray(pos);
    // Without a new scale keep the last screen-space one: rewriting a matrix at 1 (a saved view, a hidden
    // point) made every point pop to full size for a frame before the next updateScreenSpaceScale
    const sc = scale ?? this.instanceScales[index] ?? 1;
    this.instanceScales[index] = sc;
    const s = this.hiddenIndices.has(index) ? 0 : sc;
    this.dummy.scale.setScalar(s);
    // a point's saved first-person view turns it like a single listener's (receiver-manager.ts);
    // yaw=0 → OBJ Y-axis faces -Y (forward)
    const view = this.pointViews.get(this.pointIds[index] ?? '');
    this.dummy.rotation.set(view?.pitch ?? 0, view?.roll ?? 0, Math.PI - (view?.yaw ?? 0));
    this.dummy.updateMatrix();
    this.instancedMesh!.setMatrixAt(index, this.dummy.matrix);
  }

  public updatePoints(points: [number, number, number][], pointIds?: string[]): void {
    this.positions = points;
    this.pointIds = pointIds ?? [];
    this.pointIdToIndex = new Map();
    this.pointIds.forEach((id, i) => { if (id) this.pointIdToIndex.set(id, i); });
    const hidden = this.hiddenPointId === null ? undefined : this.pointIdToIndex.get(this.hiddenPointId);
    if (hidden !== undefined) this.hiddenIndices.add(hidden);

    if (points.length === 0) {
      if (this.instancedMesh) this.instancedMesh.count = 0;
      this.updateMismatchOverlay();
      this.syncOverlays();
      return;
    }

    const mesh = this.ensureInstancedMesh();
    const count = Math.min(points.length, MAX_GRID_INSTANCES);

    for (let i = 0; i < count; i++) {
      this.applyInstanceMatrix(i); // keeps the last screen-space scale (no one-frame pop on a re-push)
    }
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    this.updateMismatchOverlay();
    this.syncOverlays();
  }

  public updateScreenSpaceScale(camera: THREE.PerspectiveCamera): void {
    if (!this.instancedMesh || this.positions.length === 0) return;

    const baseHalfSize = this.headphonesGeomResult
      ? this.headphonesGeomResult.baseHalfSize
      : RECEIVER_CONFIG.CUBE_SIZE_MULTIPLIER * this.scaleForSounds;
    const count = this.instancedMesh.count;

    for (let i = 0; i < count; i++) {
      const pos = this.positions[i];
      if (!pos) continue;
      const dx = camera.position.x - pos[0];
      const dy = camera.position.y - pos[1];
      const dz = camera.position.z - pos[2];
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (dist < 0.01) continue;
      const raw = (dist * RECEIVER_CONFIG.SCREEN_SPACE_SIZE) / baseHalfSize;
      const scale = Math.max(RECEIVER_CONFIG.MIN_SCALE, Math.min(RECEIVER_CONFIG.MAX_SCALE, raw));
      this.applyInstanceMatrix(i, scale);
    }
    this.instancedMesh.instanceMatrix.needsUpdate = true;
    this.updateMismatchOverlay();
    this.syncOverlays();
  }

  // ── Mismatch overlay (lib/three/grid-mismatch-overlay.ts) ───────────────
  private updateMismatchOverlay(): void {
    const indices: number[] = [];
    for (const id of this.mismatchedPointIds) {
      const index = this.pointIdToIndex.get(id);
      if (index !== undefined) indices.push(index);
    }
    this.mismatchOverlay.update(this.instancedMesh, indices);
  }

  /** Mark specific grid point ids (e.g. `${gridListenerId}-${index}`) as out of position. */
  public setMismatchedPointIds(ids: Set<string>): void {
    this.mismatchedPointIds = new Set(ids);
    this.updateMismatchOverlay();
  }

  /** Clear any mismatch marking (no active simulation or everything back in place). */
  public clearMismatchedPoints(): void {
    this.setMismatchedPointIds(new Set());
  }

  public updateScale(scaleForSounds: number): void {
    this.scaleForSounds = scaleForSounds;
    this.headphonesGeomResult = null;
    this.headphonesLoadInitiated = false;
    invalidateHeadphonesCache();
    this.ensureHeadphonesGeometry();
    if (this.instancedMesh) {
      const target = this.parentGroup || this.scene;
      target.remove(this.instancedMesh);
      this.instancedMesh.geometry.dispose();
      (this.instancedMesh.material as THREE.Material).dispose();
      this.instancedMesh = null;
      this.hiddenIndices.clear();
      this.instanceScales = [];
      const pts = this.positions;
      const ids = this.pointIds;
      this.positions = [];
      this.pointIds = [];
      this.disposeMismatchOverlay();
      this.updatePoints(pts, ids);
    }
  }

  private disposeMismatchOverlay(): void {
    this.mismatchOverlay.dispose();
  }

  public dispose(): void {
    if (this.instancedMesh) {
      const target = this.parentGroup || this.scene;
      target.remove(this.instancedMesh);
      this.instancedMesh.geometry.dispose();
      (this.instancedMesh.material as THREE.Material).dispose();
      this.instancedMesh = null;
    }
    this.disposeMismatchOverlay();
    this.overlays.dispose();
    this.positions = [];
    this.pointIds = [];
    this.pointIdToIndex = new Map();
    this.mismatchedPointIds = new Set();
    this.hiddenIndices.clear();
    this.instanceScales = [];
  }
}
