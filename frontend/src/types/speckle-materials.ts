/**
 * Speckle-based surface materials types for acoustic simulations
 *
 * These types support material assignment to Speckle mesh objects for
 * PyroomAcoustics simulations.
 */

/**
 * Speckle mesh object extracted from world tree
 */
export interface SpeckleMeshObject {
  id: string;
  name: string;
  speckle_type: string;
}

/**
 * Layer information from Speckle world tree
 */
export interface SpeckleLayerInfo {
  id: string;
  name: string;
  meshCount: number;
  meshObjects: SpeckleMeshObject[];
}

/**
 * Color group for FilteringExtension.setUserObjectColors
 */
export interface ObjectColorGroup {
  objectIds: string[];
  color: string;
}
