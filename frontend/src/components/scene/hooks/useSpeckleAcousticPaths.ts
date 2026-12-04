/** Hook that draws stored sound paths (direct, reflected, diffracted) of the hovered, selected or listener IR in the scene. */

import { useEffect, useMemo, useRef } from 'react';
import { shownPathsFocus, useAcousticPathsStore, useAcousticsSimulationStore } from '@/store';
import { useSpeckleEngineStore } from '@/store/speckleEngineStore';
import { AcousticPathsOverlay } from '@/lib/three/acoustic-paths-overlay';
import { listenerPaths, pairPaths } from '@/lib/acoustics/acoustic-paths';

/**
 * Scene bridge of the sound-path view (acousticPathsStore): draws the stored paths (direct sound,
 * image-source reflections, optional diffracted paths) of the IR hovered in a simulation card's
 * IR list, else of the selected one, else (with "Show image-source paths" on) every source's paths to the
 * listener selected in the 3D view, from the active simulation card.
 */
export function useSpeckleAcousticPaths({ isViewerReady }: { isViewerReady: boolean }) {
  const focus = useAcousticPathsStore(shownPathsFocus);
  const payload = useAcousticPathsStore((s) => {
    const shown = shownPathsFocus(s);
    return shown ? s.payloads[shown.configId] ?? null : null;
  });
  const listenerId = useAcousticPathsStore((s) => (s.showListenerPaths ? s.selectedListenerId : null));
  const activeCardId = useAcousticsSimulationStore((s) =>
    s.activeSimulationIndex !== null ? s.simulationConfigs[s.activeSimulationIndex]?.id ?? null : null,
  );
  const activePayload = useAcousticPathsStore((s) => (activeCardId ? s.payloads[activeCardId] ?? null : null));
  const paths = useMemo(() => {
    if (focus) return payload ? pairPaths(payload, focus.sourceId, focus.receiverId) : null;
    return listenerId && activePayload ? listenerPaths(activePayload, listenerId) : null;
  }, [focus, payload, listenerId, activePayload]);

  const overlayRef = useRef<AcousticPathsOverlay | null>(null);

  // Own the overlay for the lifetime of the viewer.
  useEffect(() => {
    const { viewer } = useSpeckleEngineStore.getState();
    if (!isViewerReady || !viewer) return;
    const overlay = new AcousticPathsOverlay(viewer.getRenderer().scene);
    overlayRef.current = overlay;
    return () => {
      overlay.dispose();
      overlayRef.current = null;
      useSpeckleEngineStore.getState().viewer?.requestRender();
    };
  }, [isViewerReady]);

  // (Re)draw for the shown pair.
  useEffect(() => {
    const overlay = overlayRef.current;
    const { viewer } = useSpeckleEngineStore.getState();
    if (!overlay || !viewer) return;
    overlay.render(paths);
    viewer.requestRender();
  }, [isViewerReady, paths]);
}
