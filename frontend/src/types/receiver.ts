/**
 * Receiver Types
 *
 * Type definitions for acoustic receiver spheres in the 3D scene.
 * Receivers represent listening positions that can be placed in the scene.
 */

import type * as THREE from 'three';
import type { DrawnArea } from './area-drawing';

/**
 * ReceiverData
 *
 * Represents a receiver sphere in the scene.
 * - id: Unique identifier for the receiver
 * - name: User-defined name for the receiver
 * - position: [x, y, z] coordinates in 3D space
 * - mesh: Reference to the Three.js mesh object (populated at runtime)
 * - hiddenForSimulation: When true, this receiver is excluded from acoustic simulations
 */
export interface ReceiverData {
  id: string;
  name: string;
  position: [number, number, number];
  mesh?: THREE.Mesh; // Populated by ThreeScene, not serializable
  hiddenForSimulation?: boolean;
  /** Listener yaw orientation in radians. OBJ Y-axis maps to front/back direction. */
  yaw?: number;
  /** Listener pitch orientation in radians (up/down tilt). */
  pitch?: number;
  /** Listener roll orientation in radians (head tilt). */
  roll?: number;
  /** Whether the user has explicitly saved a per-listener orientation. */
  orientationSaved?: boolean;
  /** Saved first-person zoom (camera focal length, mm); unset → the viewer's own FPS zoom preference. */
  focalLength?: number;
}

/**
 * How a grid listener's boundary is defined:
 * - 'objects': bounding box of the Speckle surfaces picked in the viewer
 * - 'area': polygon drawn on the model (listeners are kept inside it)
 */
export type GridPlacementMode = 'objects' | 'area';

/**
 * GridListenerData
 *
 * Represents a grid of listeners distributed evenly on selected surface(s).
 * Grid listeners are a special type that don't appear as individual Listener cards
 * but are detected by acoustic simulations.
 */
export interface GridListenerData {
  id: string;
  name: string;
  xSpacing: number;       // Spacing along X axis (m), default 2
  ySpacing: number;       // Spacing along Z axis (m), default 2
  zOffset: number;        // Vertical offset above mid-plane (m), default 1.5
  showListeners: boolean; // Whether to render listener dots when expanded
  hiddenForSimulation: boolean; // Whether to exclude from acoustic simulations
  selectedObjectIds: string[];  // Speckle object IDs used for bounding box
  boundingBox: { min: [number, number, number]; max: [number, number, number] } | null;
  points: [number, number, number][]; // Computed grid points
  /** Boundary source — absent on grids saved before area drawing existed ('objects'). */
  placementMode?: GridPlacementMode;
  /** Drawn polygon boundary (placementMode 'area'); boundingBox is its 3D extent. */
  drawnArea?: DrawnArea | null;
  /**
   * First-person view saved per point (key: point index), as a single listener saves its own. Dropped when
   * the points are laid out again (spacing, offset or boundary change), since the indices move then.
   */
  pointOrientations?: Record<string, ListenerViewOrientation>;
}

/** A first-person view saved at a listener: yaw / pitch / roll in radians, zoom as a focal length. */
export interface ListenerViewOrientation {
  yaw: number;
  pitch: number;
  roll: number;
  focalLength?: number;
}

/**
 * ListenerExpandRequest
 *
 * Ask the listeners section to expand a listener / grid card from outside
 * (viewer click, double-click, FPS listener switching). `seq` increments on
 * every request so the same id re-expands a card the user collapsed meanwhile.
 */
export interface ListenerExpandRequest {
  id: string;
  seq: number;
}

/**
 * ReceiverOverlay
 *
 * UI overlay data for displaying receiver information in 2D.
 * Used for projecting 3D receiver positions to screen space.
 */
export interface ReceiverOverlay {
  id: string;
  x: number;
  y: number;
  visible: boolean;
  receiver: ReceiverData;
}
