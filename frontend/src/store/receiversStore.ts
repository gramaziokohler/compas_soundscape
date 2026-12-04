/**
 * Receivers Store
 *
 * Replaces useReceivers. Manages acoustic receiver sphere positions,
 * selection state, and naming. Participates in global undo/redo via zundo
 * (receivers array is the undo target — adding/removing/moving receivers).
 */

import { create } from 'zustand';
import { temporal } from 'zundo';
import { devtools } from 'zustand/middleware';
import { RECEIVER } from '@/utils/constants';
import type { ReceiverData } from '@/types';
import { UNDO_HISTORY_LIMIT, undoEquality, type RegisterTemporalStoreOptions } from './undoRedoRegistry';

// ─── Partialize ───────────────────────────────────────────────────────────────

// Selection is NOT undoable (it is navigation, not an edit) — only the receivers.
export const receiversPartialize = (state: ReceiversStoreState) => ({
  receivers: state.receivers,
});

export const receiversUndo: RegisterTemporalStoreOptions<
  ReceiversStoreState,
  ReturnType<typeof receiversPartialize>
> = {
  partialize: receiversPartialize,
  apply: (snapshot) => {
    const { selectedReceiverId } = useReceiversStore.getState();
    const stillExists = selectedReceiverId !== null && snapshot.receivers.some((r) => r.id === selectedReceiverId);
    useReceiversStore.setState({
      receivers: snapshot.receivers,
      ...(stillExists ? {} : { selectedReceiverId: null }),
    });
  },
};

// ─── State ────────────────────────────────────────────────────────────────────

export interface ReceiversStoreState {
  receivers: ReceiverData[];
  selectedReceiverId: string | null;

  addReceiver: (type?: string, position?: [number, number, number], yaw?: number) => void;
  removeReceiver: (id: string) => void;
  reorderReceivers: (from: number, to: number) => void;
  /** Ctrl+drag duplicate — deep-clones the receiver at `from` and inserts at `toInsertion`. */
  duplicateReceiverAt: (from: number, toInsertion: number) => void;
  updateReceiverPosition: (id: string, position: [number, number, number]) => void;
  /** Save a listener's view; `focalLength` (FPS zoom, mm) is kept when omitted. */
  updateReceiverOrientation: (id: string, yaw: number, pitch: number, roll: number, focalLength?: number) => void;
  updateReceiverName: (id: string, name: string) => void;
  toggleReceiverHiddenForSimulation: (id: string) => void;
  /** Show the `shownIds` receivers for simulation and hide every other one (ids of other kinds are ignored). */
  showOnlyReceiversForSimulation: (shownIds: ReadonlySet<string>) => void;
  selectReceiver: (id: string | null) => void;
  clearReceivers: () => void;
  restoreReceivers: (savedReceivers: ReceiverData[], savedSelectedId?: string | null) => void;
}

// ─── Store ────────────────────────────────────────────────────────────────────

function calculateDefaultPosition(index: number): [number, number, number] {
  const offsetX = (index % 3) * 2;
  const offsetZ = Math.floor(index / 3) * 2;
  return [
    RECEIVER.DEFAULT_POSITION[0] + offsetX,
    RECEIVER.DEFAULT_POSITION[1],
    RECEIVER.DEFAULT_POSITION[2] + offsetZ,
  ];
}

export const useReceiversStore = create<ReceiversStoreState>()(
  temporal(
    devtools(
      (set, get) => ({
        receivers: [],
        selectedReceiverId: null,

        addReceiver: (_type = 'single', position, yaw) => {
          const { receivers } = get();
          const newPosition: [number, number, number] =
            position ?? calculateDefaultPosition(receivers.length);
          const newReceiver: ReceiverData = {
            id: `receiver-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            name: `Listener ${receivers.length + 1}`,
            position: newPosition,
            yaw: yaw ?? 0,
          };
          set(
            { receivers: [...receivers, newReceiver] },
            false,
            'receivers/addReceiver',
          );
        },

        removeReceiver: (id) =>
          set(
            (s) => ({ receivers: s.receivers.filter((r) => r.id !== id) }),
            false,
            'receivers/removeReceiver',
          ),

        reorderReceivers: (from, to) => {
          const { receivers } = get();
          const next = [...receivers];
          const [removed] = next.splice(from, 1);
          next.splice(to, 0, removed);
          set({ receivers: next }, false, 'receivers/reorderReceivers');
        },

        duplicateReceiverAt: (from, toInsertion) => {
          const { receivers } = get();
          const receiver = receivers[from];
          if (!receiver) return;

          const cloned: ReceiverData = {
            ...structuredClone(receiver),
            id: `receiver-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`,
            name: `${receiver.name} (copy)`,
          };

          const next = [...receivers];
          const insertAt = toInsertion > from ? toInsertion - 1 : toInsertion;
          next.splice(insertAt, 0, cloned);

          set(
            { receivers: next },
            false,
            'receivers/duplicateReceiverAt',
          );
        },

        updateReceiverPosition: (id, position) =>
          set(
            (s) => ({
              receivers: s.receivers.map((r) =>
                r.id === id ? { ...r, position } : r,
              ),
            }),
            false,
            'receivers/updateReceiverPosition',
          ),

        updateReceiverOrientation: (id, yaw, pitch, roll, focalLength) =>
          set(
            (s) => ({
              receivers: s.receivers.map((r) =>
                r.id === id
                  ? { ...r, yaw, pitch, roll, focalLength: focalLength ?? r.focalLength, orientationSaved: yaw !== 0 || pitch !== 0 || roll !== 0 }
                  : r,
              ),
            }),
            false,
            'receivers/updateReceiverOrientation',
          ),

        updateReceiverName: (id, name) =>
          set(
            (s) => ({
              receivers: s.receivers.map((r) =>
                r.id === id ? { ...r, name } : r,
              ),
            }),
            false,
            'receivers/updateReceiverName',
          ),

        toggleReceiverHiddenForSimulation: (id) =>
          set(
            (s) => ({
              receivers: s.receivers.map((r) =>
                r.id === id ? { ...r, hiddenForSimulation: !r.hiddenForSimulation } : r,
              ),
            }),
            false,
            'receivers/toggleReceiverHiddenForSimulation',
          ),

        showOnlyReceiversForSimulation: (shownIds) => {
          const { receivers } = get();
          // Replace only the receivers whose flag changes, and skip a no-op write.
          if (receivers.every((r) => !!r.hiddenForSimulation === !shownIds.has(r.id))) return;
          set(
            {
              receivers: receivers.map((r) =>
                !!r.hiddenForSimulation === !shownIds.has(r.id) ? r : { ...r, hiddenForSimulation: !shownIds.has(r.id) },
              ),
            },
            false,
            'receivers/showOnlyForSimulation',
          );
        },

        selectReceiver: (id) =>
          set({ selectedReceiverId: id }, false, 'receivers/selectReceiver'),

        clearReceivers: () =>
          set({ receivers: [], selectedReceiverId: null }, false, 'receivers/clearReceivers'),

        restoreReceivers: (savedReceivers, savedSelectedId) =>
          set(
            {
              receivers: savedReceivers,
              ...(savedSelectedId != null ? { selectedReceiverId: savedSelectedId } : {}),
            },
            false,
            'receivers/restoreReceivers',
          ),
      }),
      { name: 'receiversStore' },
    ),
    { partialize: receiversPartialize, equality: undoEquality, limit: UNDO_HISTORY_LIMIT },
  ),
);
