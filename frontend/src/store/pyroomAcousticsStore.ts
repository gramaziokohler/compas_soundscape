/**
 * Pyroom Acoustics Store
 *
 * Replaces usePyroomAcousticsSimulation. Manages per-instance simulation state
 * keyed by simulationInstanceId, plus a shared materials cache.
 *
 * The previous hook used module-level Maps for persistence across tab changes.
 * This Zustand store provides the same without module-level hacks. It holds
 * runtime job state only, so it is not part of undo/redo.
 */

import { create } from 'zustand';
import { devtools } from 'zustand/middleware';
import { apiService } from '@/services/api';
import {
  PYROOMACOUSTICS_DEFAULT_MAX_ORDER,
  PYROOMACOUSTICS_DEFAULT_RAY_TRACING,
  PYROOMACOUSTICS_DEFAULT_AIR_ABSORPTION,
  PYROOMACOUSTICS_RAY_TRACING_N_RAYS,
  PYROOMACOUSTICS_DEFAULT_SIMULATION_MODE,
  PYROOMACOUSTICS_DEFAULT_ENABLE_GRID,
  PYROOMACOUSTICS_DEFAULT_PARALLEL,
} from '@/utils/constants';
import type { SourceReceiverIRMapping } from '@/types/audio';

// ─── Types ────────────────────────────────────────────────────────────────────

interface PyroomMaterial {
  id: string;
  name: string;
  description?: string;
  category?: string;
  absorption: number;
}

interface PyroomSimulationSettings {
  max_order: number;
  ray_tracing: boolean;
  air_absorption: boolean;
  n_rays: number;
  parallel: boolean;
  simulation_mode: string;
  enable_grid: boolean;
}

export interface PyroomInstanceState {
  materials: PyroomMaterial[];
  faceMaterialAssignments: Record<number, string>;
  simulationSettings: PyroomSimulationSettings;
  isRunning: boolean;
  progress: number;
  status: string;
  error: string | null;
  simulationResults: string | null;
  currentSimulationId: string | null;
  irImported: boolean;
  importedIRIds?: string[];
  sourceReceiverIRMapping?: SourceReceiverIRMapping;
  queuePosition?: number | null;
  queueTotal?: number | null;
  _pollInterval?: ReturnType<typeof setInterval> | null;
}

// ─── Default state factory ────────────────────────────────────────────────────

function createDefaultInstanceState(sharedMaterials: PyroomMaterial[]): PyroomInstanceState {
  return {
    materials: sharedMaterials,
    faceMaterialAssignments: {},
    simulationSettings: {
      max_order: PYROOMACOUSTICS_DEFAULT_MAX_ORDER,
      ray_tracing: PYROOMACOUSTICS_DEFAULT_RAY_TRACING,
      air_absorption: PYROOMACOUSTICS_DEFAULT_AIR_ABSORPTION,
      n_rays: PYROOMACOUSTICS_RAY_TRACING_N_RAYS,
      parallel: PYROOMACOUSTICS_DEFAULT_PARALLEL,
      simulation_mode: PYROOMACOUSTICS_DEFAULT_SIMULATION_MODE,
      enable_grid: PYROOMACOUSTICS_DEFAULT_ENABLE_GRID,
    },
    isRunning: false,
    progress: 0,
    status: 'Idle',
    error: null,
    simulationResults: null,
    currentSimulationId: null,
    irImported: false,
    _pollInterval: null,
  };
}

// ─── State interface ──────────────────────────────────────────────────────────

export interface PyroomAcousticsStoreState {
  /** Per-instance state, keyed by simulationInstanceId. */
  instances: Record<string, PyroomInstanceState>;
  /** Shared materials cache (same for all instances). */
  sharedMaterials: PyroomMaterial[];

  /** Remove an instance when a simulation card is deleted. */
  removeInstance: (instanceId: string) => void;

  /** Seed instance state from a saved soundscape restore. */
  seedInstance: (instanceId: string, partial: Partial<PyroomInstanceState>) => void;

  // Per-instance actions (instanceId is the first argument)
  loadMaterials: (instanceId: string) => Promise<void>;

  cancelSimulation: (instanceId: string) => void;

}

// ─── Store ────────────────────────────────────────────────────────────────────

function patchInstance(
  set: (
    partial: Partial<PyroomAcousticsStoreState> | ((s: PyroomAcousticsStoreState) => Partial<PyroomAcousticsStoreState>),
    replace?: false,
    action?: string,
  ) => void,
  instanceId: string,
  patch: Partial<PyroomInstanceState>,
  actionName: string,
) {
  set(
    (s) => ({
      instances: {
        ...s.instances,
        [instanceId]: { ...s.instances[instanceId], ...patch },
      },
    }),
    false,
    actionName,
  );
}

export const usePyroomAcousticsStore = create<PyroomAcousticsStoreState>()(
    devtools(
      (set, get) => ({
        instances: {},
        sharedMaterials: [],

        removeInstance: (instanceId) =>
          set(
            (s) => {
              const { [instanceId]: _removed, ...rest } = s.instances;
              return { instances: rest };
            },
            false,
            'pyroom/removeInstance',
          ),

        seedInstance: (instanceId, partial) =>
          set(
            (s) => ({
              instances: {
                ...s.instances,
                [instanceId]: {
                  ...(s.instances[instanceId] ?? createDefaultInstanceState(s.sharedMaterials)),
                  ...partial,
                },
              },
            }),
            false,
            'pyroom/seedInstance',
          ),

        loadMaterials: async (instanceId) => {
          try {
            const materials = await apiService.getPyroomacousticsMaterials();
            set(
              (s) => {
                const updatedInstances: Record<string, PyroomInstanceState> = {};
                for (const [id, inst] of Object.entries(s.instances)) {
                  updatedInstances[id] = { ...inst, materials };
                }
                return { sharedMaterials: materials, instances: updatedInstances };
              },
              false,
              'pyroom/loadMaterials',
            );
          } catch (error) {
            patchInstance(
              set,
              instanceId,
              { error: error instanceof Error ? error.message : 'Failed to load materials' },
              'pyroom/loadMaterialsError',
            );
          }
        },

        cancelSimulation: (instanceId) => {
          const instance = get().instances[instanceId];
          if (instance?._pollInterval) clearInterval(instance._pollInterval);
          if (instance?.currentSimulationId) {
            apiService.cancelPyroomacousticsSimulation(instance.currentSimulationId).catch(console.warn);
          }
          patchInstance(
            set,
            instanceId,
            {
              isRunning: false,
              status: 'Cancelled',
              _pollInterval: null,
              queuePosition: null,
              queueTotal: null,
            },
            'pyroom/cancel',
          );
        },
      }),
      { name: 'pyroomAcousticsStore' },
    ),
);
