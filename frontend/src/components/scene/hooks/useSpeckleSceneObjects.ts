/** Hook that syncs receivers, grid listener points and sound objects from the stores into the scene coordinator. */

import { useEffect } from 'react';
import { useSpeckleEngineStore } from '@/store/speckleEngineStore';
import { useGridListenersStore, useShareViewStore } from '@/store';
import { useShareLinkedIds } from '@/hooks/useShareLinkedIds';
import type { ReceiverData, SoundEvent } from '@/types';

interface SceneObjectsProps {
  isViewerReady: boolean;
  receivers: ReceiverData[];
  soundscapeData: SoundEvent[] | null;
  isFirstPersonMode: boolean;
  gridListenerPoints: [number, number, number][];
  gridListenerPointIds: string[];
  expandedGridListenerId?: string | null;
}

export function useSpeckleSceneObjects({
  isViewerReady,
  receivers,
  soundscapeData,
  isFirstPersonMode,
  gridListenerPoints,
  gridListenerPointIds,
  expandedGridListenerId,
}: SceneObjectsProps) {
  // Update receivers
  useEffect(() => {
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator || !isViewerReady) return;

    coordinator.updateReceivers(receivers);

    // If we're in FPS mode and the active receiver's position changed (e.g. the user
    // edited an x/y/z coordinate in the Listeners card), teleport the camera to the
    // new position while keeping the current look direction.
    if (isFirstPersonMode) {
      const activeId = coordinator.getActiveReceiverId();
      if (activeId) {
        const rm = coordinator.getReceiverManager();
        const mesh = rm?.getReceiverMeshes().find((m) => m.userData.receiverId === activeId);
        if (mesh) {
          coordinator.teleportFirstPerson(mesh.position.clone());
        }
      }
    }
  }, [isViewerReady, receivers, soundscapeData]);

  // Share view: while a scene is on, only its linked listeners are drawn (null = all).
  const shownListenerIds = useShareLinkedIds('listener');
  useEffect(() => {
    const { coordinator, viewer } = useSpeckleEngineStore.getState();
    if (!coordinator || !isViewerReady) return;
    coordinator.getReceiverManager()?.setShownReceiverIds(shownListenerIds);
    viewer?.requestRender();
  }, [isViewerReady, shownListenerIds]);

  // The shown (powered) grid is hidden for simulation → its points are drawn faint
  // (never in the share view, which does not edit simulations).
  const isShareView = useShareViewStore((s) => s.isShareView);
  const isShownGridHidden = useGridListenersStore((s) =>
    s.gridListeners.some((g) => g.id === expandedGridListenerId && g.hiddenForSimulation),
  ) && !isShareView;

  // Update grid listener points
  useEffect(() => {
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator || !isViewerReady) return;
    coordinator.updateGridListeners(gridListenerPoints, expandedGridListenerId, gridListenerPointIds, isShownGridHidden);
  }, [isViewerReady, gridListenerPoints, expandedGridListenerId, gridListenerPointIds, isShownGridHidden]);

  // The shown grid's saved first-person views turn its points' meshes (as a single listener's)
  const shownGridViews = useGridListenersStore((s) =>
    s.gridListeners.find((g) => g.id === expandedGridListenerId)?.pointOrientations,
  );
  useEffect(() => {
    const { coordinator, viewer } = useSpeckleEngineStore.getState();
    if (!coordinator || !isViewerReady) return;
    const views = new Map(
      Object.entries(shownGridViews ?? {}).map(([index, view]) => [`${expandedGridListenerId}-${index}`, view]),
    );
    coordinator.getGridReceiverManager()?.setPointViews(views);
    viewer?.requestRender();
  }, [isViewerReady, expandedGridListenerId, shownGridViews, gridListenerPoints]);
}
