/**
 * Three.js Mesh Cleanup Utilities
 *
 * Helper functions for properly disposing of Three.js objects.
 * Prevents memory leaks by cleaning up geometries, materials, and textures.
 */

import * as THREE from "three";

/**
 * Dispose of a mesh and all its resources.
 *
 * Properly cleans up geometry, materials, and removes from scene.
 * Prevents memory leaks by disposing of GPU resources.
 *
 * @param mesh - The mesh to dispose
 * @param scene - Optional scene to remove the mesh from
 */
export function disposeMesh(mesh: THREE.Mesh, scene?: THREE.Scene): void {
  // Dispose geometry
  if (mesh.geometry) {
    mesh.geometry.dispose();
  }

  // Dispose material(s)
  if (mesh.material) {
    if (Array.isArray(mesh.material)) {
      mesh.material.forEach(material => material.dispose());
    } else {
      mesh.material.dispose();
    }
  }

  // Remove from scene if provided
  if (scene) {
    scene.remove(mesh);
  }
}
