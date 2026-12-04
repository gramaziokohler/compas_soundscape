'use client';

/** Hook that manages entering, leaving and driving the first-person listener view in the viewer. */

import { useState, useEffect, useRef, useCallback } from 'react';
import * as THREE from 'three';
import { useSpeckleEngineStore } from '@/store/speckleEngineStore';
import { savedListenerView } from '@/utils/listenerViews';
import type { ReceiverData } from '@/types';

interface FPSProps {
  isViewerReady: boolean;
  containerRef: React.RefObject<HTMLDivElement | null>;
  exitFPSTrigger?: number;
  goToReceiverId?: string | null;
  goToPosition?: [number, number, number] | null;
  goToPositionReceiverId?: string | null;
  listenerOrientation: { x: number; y: number; z: number };
  receivers: ReceiverData[];
  selectedReceiverId: string | null;
  onReceiverModeChange?: (isActive: boolean, receiverId: string | null) => void;
  onFPSExited?: () => void;
  onReceiverDoubleClicked?: (receiverId: string) => void;
}

interface FPSResult {
  isFirstPersonMode: boolean;
  setIsFirstPersonMode: React.Dispatch<React.SetStateAction<boolean>>;
  /** Leave first-person view (same as Escape): orbit camera restored, onFPSExited called. No-op outside FPS. */
  exitFirstPerson: () => void;
}

export function useSpeckleFPS({
  isViewerReady,
  containerRef,
  exitFPSTrigger,
  goToReceiverId,
  goToPosition,
  goToPositionReceiverId,
  listenerOrientation,
  receivers,
  selectedReceiverId,
  onReceiverModeChange,
  onFPSExited,
  onReceiverDoubleClicked,
}: FPSProps): FPSResult {
  const [isFirstPersonMode, setIsFirstPersonMode] = useState(false);
  const isFirstPersonModeRef = useRef(false);
  const prevReceiverModeRef = useRef<{ isActive: boolean; receiverId: string | null }>({
    isActive: false,
    receiverId: null,
  });

  // Mirror into the engine store too — non-React / outside-this-tree consumers
  // (useGlobalShortcuts, the DAW track head's "can't zoom in FPS" hint) read
  // this flag from there instead of threading it down as a prop.
  useEffect(() => {
    useSpeckleEngineStore.getState().setIsFirstPersonMode(isFirstPersonMode);
  }, [isFirstPersonMode]);

  // Keep ref in sync
  useEffect(() => {
    isFirstPersonModeRef.current = isFirstPersonMode;
  }, [isFirstPersonMode]);

  // Mouse joystick drag state (rate-based rotation): right-drag looks
  // (yaw/pitch), middle-drag rolls. Left is left to selection.
  const lookDragRef = useRef(false);
  const rollDragRef = useRef(false);
  const lookOriginRef = useRef({ x: 0, y: 0 });
  const rollOriginXRef = useRef(0);
  const lookVecRef = useRef({ x: 0, y: 0 });
  const rollValRef = useRef(0);
  const animFrameRef = useRef<number | null>(null);
  const lastTimeRef = useRef(0);

  // Roll return-to-initial (roll-only debouncer): after releasing the middle
  // button the roll eases back to the value captured when the drag started.
  const rollInitialRef = useRef(0);
  const rollReturningRef = useRef(false);

  // Stable refs so the keyboard handler (empty deps) always calls the latest callbacks
  const onFPSExitedRef = useRef(onFPSExited);
  useEffect(() => { onFPSExitedRef.current = onFPSExited; });

  // Latest receivers, read by the go-to-receiver effect without re-running it:
  // the listener card autosaves orientation while in FPS, and re-entering FPS on
  // every save would snap the camera back.
  const receiversRef = useRef(receivers);
  useEffect(() => { receiversRef.current = receivers; });
  const goToReceiverPosition = receivers.find(r => r.id === goToReceiverId)?.position;
  const goToReceiverPositionKey = goToReceiverPosition ? goToReceiverPosition.join(',') : null;

  // ============================================================================
  // Effect - Keyboard Controls (arrow keys for look, Escape to exit)
  // Mirrors the backup's [] deps pattern: registered once, reads coordinator from
  // store at event time via getState() (same as coordinatorRef.current in backup).
  // isFirstPersonModeRef.current acts as the source-of-truth guard so that even if
  // the coordinator's internal flag diverges from React state, Escape still works.
  // ============================================================================
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      // Use React state ref as primary guard — reliable even if coordinator flag diverges
      if (!isFirstPersonModeRef.current) return;

      const { coordinator } = useSpeckleEngineStore.getState();
      if (!coordinator) return;

      const rotationSpeed = 0.05;

      switch (event.key) {
        case 'ArrowRight':
          coordinator.rotateFirstPersonView(rotationSpeed, 0);
          event.preventDefault();
          break;
        case 'ArrowLeft':
          coordinator.rotateFirstPersonView(-rotationSpeed, 0);
          event.preventDefault();
          break;
        case 'ArrowDown':
          coordinator.rotateFirstPersonView(0, -rotationSpeed);
          event.preventDefault();
          break;
        case 'ArrowUp':
          coordinator.rotateFirstPersonView(0, rotationSpeed);
          event.preventDefault();
          break;
        case 'Escape':
          coordinator.disableFirstPersonMode();
          setIsFirstPersonMode(false);
          onFPSExitedRef.current?.();
          event.preventDefault();
          break;
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // ============================================================================
  // Effect - Mouse Joystick (right-drag yaw/pitch, middle-drag roll)
  // Rate-based joystick: deflection from the press origin (clamped to MAX_THROW
  // px) drives a constant angular speed, scaled by frame delta. A RAF loop runs
  // while FPS mode is active and is cancelled on exit. Left-click is not used
  // here: it only selects (sounds, listeners, model objects). The context menu
  // is suppressed so right-drag can look around. Registered only while
  // isFirstPersonMode so the orbit camera is unaffected.
  //
  // Uses Pointer Events (not Mouse Events): the Speckle viewer calls
  // preventDefault() on pointerdown, which suppresses the compatibility
  // mousedown/mouseup events entirely — a mouse-event joystick would never fire.
  // ============================================================================
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Only run the joystick while first-person mode is active. Without this gate
    // the RAF loop and pointer handlers stay registered outside FPS mode, and a
    // normal orbit drag would call rotateFirstPersonView (warning + no-op).
    if (!isFirstPersonMode) return;

    const MAX_THROW = 70;        // px deflection for full turn rate
    const MAX_ANG_SPEED = 0.9;   // rad/s at full throw (yaw/pitch)
    const ROLL_MAX_ANG_SPEED = 0.3; // rad/s at full throw (roll) — slower, tilt is visually aggressive
    const ROLL_RETURN_RATE = 10;     // exponential easing rate (1/s) for roll return
    const ROLL_RETURN_SNAP_RAD = 0.01; // snap roll once within ~0.6° of the initial value
    const MAX_FRAME_DT = 0.1;    // cap dt to avoid rotation jumps after frame hitches

    // Reset any stale drag state from a previous FPS session
    lookDragRef.current = false;
    rollDragRef.current = false;
    rollReturningRef.current = false;
    lookVecRef.current = { x: 0, y: 0 };
    rollValRef.current = 0;
    lastTimeRef.current = 0;

    const handlePointerDown = (event: PointerEvent) => {
      if (event.button === 2) {
        lookDragRef.current = true;
        lookOriginRef.current = { x: event.clientX, y: event.clientY };
        lookVecRef.current = { x: 0, y: 0 };
      } else if (event.button === 1) {
        // No middle-click autoscroll while rolling.
        event.preventDefault();
        // Cancel any in-progress roll return and capture the roll to return to.
        rollReturningRef.current = false;
        rollDragRef.current = true;
        rollOriginXRef.current = event.clientX;
        rollValRef.current = 0;
        const { coordinator } = useSpeckleEngineStore.getState();
        const cam = coordinator?.getCameraController();
        rollInitialRef.current = cam?.isFirstPersonMode() ? cam.getListenerOrientation().roll : 0;
      }
    };

    const handlePointerMove = (event: PointerEvent) => {
      if (lookDragRef.current) {
        lookVecRef.current = {
          x: THREE.MathUtils.clamp(event.clientX - lookOriginRef.current.x, -MAX_THROW, MAX_THROW),
          y: THREE.MathUtils.clamp(event.clientY - lookOriginRef.current.y, -MAX_THROW, MAX_THROW),
        };
      }
      if (rollDragRef.current) {
        rollValRef.current = THREE.MathUtils.clamp(
          event.clientX - rollOriginXRef.current,
          -MAX_THROW,
          MAX_THROW
        );
      }
    };

    const handlePointerUp = (event: PointerEvent) => {
      if (event.button === 2) {
        lookDragRef.current = false;
        lookVecRef.current = { x: 0, y: 0 };
      } else if (event.button === 1) {
        rollDragRef.current = false;
        rollValRef.current = 0;
        // Ease the roll back to where it was when this drag started.
        rollReturningRef.current = true;
      }
    };

    const handleContextMenu = (event: MouseEvent) => {
      event.preventDefault();
    };

    // Wheel = focal-length (zoom) control while in FPS mode. preventDefault
    // stops the page from scrolling under the canvas. Attached non-passive so
    // the default can be cancelled.
    const handleWheel = (event: WheelEvent) => {
      event.preventDefault();
      const { coordinator } = useSpeckleEngineStore.getState();
      coordinator?.adjustFirstPersonFocal(event.deltaY);
    };

    const tick = (time: number) => {
      if (lastTimeRef.current === 0) {
        lastTimeRef.current = time;
      }
      const dt = Math.min((time - lastTimeRef.current) / 1000, MAX_FRAME_DT);
      lastTimeRef.current = time;

      if (dt > 0) {
        const { coordinator } = useSpeckleEngineStore.getState();
        if (coordinator) {
          // Yaw/pitch — right-drag joystick (rate-based).
          if (lookDragRef.current) {
            // Drag right → look right (+yaw, matches ArrowRight); drag down →
            // look down (-pitch, matches ArrowDown).
            const yaw = (lookVecRef.current.x / MAX_THROW) * MAX_ANG_SPEED * dt;
            const pitch = -(lookVecRef.current.y / MAX_THROW) * MAX_ANG_SPEED * dt;
            coordinator.rotateFirstPersonView(yaw, pitch, 0);
          }
          // Roll — middle-drag joystick, or eased return to the initial roll.
          if (rollDragRef.current) {
            const roll = -(rollValRef.current / MAX_THROW) * ROLL_MAX_ANG_SPEED * dt;
            coordinator.rotateFirstPersonView(0, 0, roll);
          } else if (rollReturningRef.current) {
            const cam = coordinator.getCameraController();
            if (cam?.isFirstPersonMode()) {
              const currentRoll = cam.getListenerOrientation().roll;
              const diff = rollInitialRef.current - currentRoll;
              const step = diff * (1 - Math.exp(-ROLL_RETURN_RATE * dt));
              coordinator.rotateFirstPersonView(0, 0, step);
              if (Math.abs(diff) < ROLL_RETURN_SNAP_RAD) {
                coordinator.rotateFirstPersonView(0, 0, diff);
                rollReturningRef.current = false;
              }
            } else {
              rollReturningRef.current = false;
            }
          }
        }
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    container.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    container.addEventListener('contextmenu', handleContextMenu);
    container.addEventListener('wheel', handleWheel, { passive: false });
    animFrameRef.current = requestAnimationFrame(tick);

    return () => {
      if (animFrameRef.current !== null) {
        cancelAnimationFrame(animFrameRef.current);
        animFrameRef.current = null;
      }
      container.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      container.removeEventListener('contextmenu', handleContextMenu);
      container.removeEventListener('wheel', handleWheel);
      rollReturningRef.current = false;
      lastTimeRef.current = 0;
    };
  }, [isFirstPersonMode, containerRef]);

  // ============================================================================
  // Effect - Programmatic FPS exit (via exitFPSTrigger prop increment)
  // ============================================================================
  useEffect(() => {
    if (exitFPSTrigger == null || exitFPSTrigger === 0) return;
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator) return;
    coordinator.disableFirstPersonMode();
    setIsFirstPersonMode(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exitFPSTrigger]);

  // ============================================================================
  // Effect - Capture-phase dblclick listener: exit FPS on double-click
  // ============================================================================
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const handleDblClickCapture = (e: MouseEvent) => {
      if (!isFirstPersonMode) return;
      const { coordinator } = useSpeckleEngineStore.getState();
      if (coordinator?.hasCustomObjectAt(e.clientX, e.clientY)) return;
      coordinator?.disableFirstPersonMode();
      setIsFirstPersonMode(false);
      onFPSExited?.();
      e.stopPropagation();
    };

    container.addEventListener('dblclick', handleDblClickCapture, true);
    return () => container.removeEventListener('dblclick', handleDblClickCapture, true);
  }, [isFirstPersonMode, onFPSExited, containerRef]);

  // ============================================================================
  // Effect - Register receiver double-click callback (once coordinator is ready)
  // ============================================================================
  useEffect(() => {
    if (!isViewerReady) return;
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator) return;

    if (onReceiverDoubleClicked) {
      coordinator.setOnReceiverDoubleClicked(onReceiverDoubleClicked);
      coordinator.setOnGridListenerDoubleClicked((pointId: string) => {
        setIsFirstPersonMode(true);
        onReceiverDoubleClicked(pointId);
      });
    }
  }, [isViewerReady, onReceiverDoubleClicked]);

  // ============================================================================
  // Effect - Go To Receiver (First-Person Mode)
  // ============================================================================
  useEffect(() => {
    if (!goToReceiverId) return;
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator) return;

    const receiverManager = coordinator.getReceiverManager();
    if (!receiverManager) {
      console.warn('[useSpeckleFPS] Go to receiver: ReceiverManager not initialized');
      return;
    }

    const receiverMeshes = receiverManager.getReceiverMeshes();
    const receiverMesh = receiverMeshes.find(mesh => mesh.userData.receiverId === goToReceiverId);

    if (!receiverMesh) {
      console.warn('[useSpeckleFPS] Go to receiver: Receiver mesh not found:', goToReceiverId);
      return;
    }

    const receiverPosition = receiverMesh.position.clone();

    // Check for per-receiver saved orientation
    const receiverData = receiversRef.current.find(r => r.id === goToReceiverId);
    const savedYaw = receiverData?.yaw ?? 0;
    const savedPitch = receiverData?.pitch ?? 0;
    const savedRoll = receiverData?.roll ?? 0;
    const hasSavedOrientation = savedYaw !== 0 || savedPitch !== 0;

    let initialTarget: THREE.Vector3;
    if (hasSavedOrientation) {
      const dx = -Math.sin(savedYaw) * Math.cos(savedPitch);
      const dy = -Math.cos(savedYaw) * Math.cos(savedPitch);
      const dz = Math.sin(savedPitch);
      initialTarget = new THREE.Vector3(
        receiverPosition.x + dx,
        receiverPosition.y + dy,
        receiverPosition.z + dz
      );
    } else {
      initialTarget = new THREE.Vector3(
        receiverPosition.x + listenerOrientation.x,
        receiverPosition.y + listenerOrientation.y,
        receiverPosition.z + listenerOrientation.z
      );
    }

    coordinator.enableFirstPersonMode(receiverPosition, initialTarget, goToReceiverId);
    // The look-at target only carries yaw/pitch — apply the saved roll on top.
    if (savedRoll !== 0) coordinator.rotateFirstPersonView(0, 0, savedRoll);
    // Saved zoom of this listener's view (else the viewer's own FPS zoom preference).
    if (receiverData?.focalLength !== undefined) coordinator.setFirstPersonFocalLength(receiverData.focalLength);
    setIsFirstPersonMode(true);
    coordinator.updateActiveReceiver(goToReceiverId);

    console.log('[useSpeckleFPS] Activated first-person mode for receiver:', {
      receiverId: goToReceiverId,
      position: receiverPosition.toArray(),
      target: initialTarget.toArray(),
    });
    // NOTE: `receivers` is intentionally NOT in the deps (read via ref) — only
    // this receiver's position re-centers the view. Orientation saves and sound
    // edits must not call enableFirstPersonMode again, which resets the FPS view.
  }, [goToReceiverId, goToReceiverPositionKey, listenerOrientation]);

  // ============================================================================
  // Effect - Go To Position (grid listener points with no individual mesh)
  // ============================================================================
  useEffect(() => {
    if (!goToPosition) return;
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator) return;

    const receiverPosition = new THREE.Vector3(...goToPosition);
    // the grid point's own saved view (utils/listenerViews.ts), as a single listener's
    const saved = goToPositionReceiverId ? savedListenerView(goToPositionReceiverId) : null;
    const savedYaw = saved?.yaw ?? 0;
    const savedPitch = saved?.pitch ?? 0;
    const initialTarget = savedYaw !== 0 || savedPitch !== 0
      ? new THREE.Vector3(
        receiverPosition.x - Math.sin(savedYaw) * Math.cos(savedPitch),
        receiverPosition.y - Math.cos(savedYaw) * Math.cos(savedPitch),
        receiverPosition.z + Math.sin(savedPitch),
      )
      : new THREE.Vector3(
        receiverPosition.x + listenerOrientation.x,
        receiverPosition.y + listenerOrientation.y,
        receiverPosition.z + listenerOrientation.z
      );

    coordinator.enableFirstPersonMode(receiverPosition, initialTarget, goToPositionReceiverId);
    if (saved?.roll) coordinator.rotateFirstPersonView(0, 0, saved.roll);
    if (saved?.focalLength !== undefined) coordinator.setFirstPersonFocalLength(saved.focalLength);
    setIsFirstPersonMode(true);

    if (goToPositionReceiverId) {
      coordinator.updateActiveReceiver(goToPositionReceiverId);
    }
  }, [goToPosition, goToPositionReceiverId, listenerOrientation]);

  // ============================================================================
  // Effect - Notify Parent of Receiver Mode Changes (Change Detection)
  // ============================================================================
  useEffect(() => {
    if (!onReceiverModeChange) return;

    const receiverId = isFirstPersonMode
      ? (selectedReceiverId || (receivers.length > 0 ? receivers[0].id : null))
      : null;

    const prev = prevReceiverModeRef.current;
    if (prev.isActive !== isFirstPersonMode || prev.receiverId !== receiverId) {
      console.log('[useSpeckleFPS] Receiver mode changed:', { isFirstPersonMode, receiverId });
      onReceiverModeChange(isFirstPersonMode, receiverId);
      prevReceiverModeRef.current = { isActive: isFirstPersonMode, receiverId };
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isFirstPersonMode, selectedReceiverId, receivers[0]?.id]);

  const exitFirstPerson = useCallback(() => {
    const { coordinator } = useSpeckleEngineStore.getState();
    if (!coordinator?.isFirstPersonMode()) return;
    coordinator.disableFirstPersonMode();
    setIsFirstPersonMode(false);
    onFPSExitedRef.current?.();
  }, []);

  return { isFirstPersonMode, setIsFirstPersonMode, exitFirstPerson };
}
