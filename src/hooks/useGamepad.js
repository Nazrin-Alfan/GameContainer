import { useEffect, useRef, useState } from 'react';

function detectGlyphFamily(id = '') {
  return /sony|dualshock|dualsense|054c|playstation/i.test(id) ? 'playstation' : 'xbox';
}

const HAPTIC_PRESETS = {
  tick: { duration: 18, weakMagnitude: 0.14, strongMagnitude: 0.0 },
  confirm: { duration: 36, weakMagnitude: 0.32, strongMagnitude: 0.16 },
  back: { duration: 24, weakMagnitude: 0.18, strongMagnitude: 0.06 },
  edge: { duration: 42, weakMagnitude: 0.25, strongMagnitude: 0.28 },
  launch: { duration: 130, weakMagnitude: 0.55, strongMagnitude: 0.42 },
};

export function triggerHaptic(preset = 'tick', enabled = true) {
  if (!enabled || typeof navigator === 'undefined' || !navigator.getGamepads) return;
  try {
    const pads = Array.from(navigator.getGamepads() || []).filter(Boolean);
    const pad = pads[0];
    const actuator = pad?.vibrationActuator;
    if (!actuator || typeof actuator.playEffect !== 'function') return;
    const cfg = HAPTIC_PRESETS[preset] || HAPTIC_PRESETS.tick;
    actuator
      .playEffect('dual-rumble', {
        startDelay: 0,
        duration: cfg.duration,
        weakMagnitude: cfg.weakMagnitude,
        strongMagnitude: cfg.strongMagnitude,
      })
      .catch(() => {});
  } catch {
    // Ignore unsupported vibration actuators
  }
}

export function useGamepad(onAction, { onFirstConnect, suspended = false, hapticsEnabled = true } = {}) {
  const [gamepadInfo, setGamepadInfo] = useState({
    connected: false,
    name: '',
    glyphFamily: 'xbox',
  });
  const [inputMode, setInputMode] = useState('pointer');

  const actionRef = useRef(onAction);
  actionRef.current = onAction;

  const firstConnectRef = useRef(onFirstConnect);
  firstConnectRef.current = onFirstConnect;

  const hapticsRef = useRef(hapticsEnabled);
  hapticsRef.current = hapticsEnabled;

  useEffect(() => {
    let lastMouseMove = 0;
    const onPointerMove = (e) => {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) < 4) return;
      const now = performance.now();
      if (now - lastMouseMove > 120) {
        lastMouseMove = now;
        setInputMode((prev) => (prev === 'pointer' ? prev : 'pointer'));
      }
    };

    const onKeyDown = (e) => {
      if (suspended) return;
      const tag = document.activeElement?.tagName;
      const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setInputMode('keyboard');
        actionRef.current?.('search');
        return;
      }

      if (e.key === 'Escape') {
        setInputMode('keyboard');
        actionRef.current?.('back');
        return;
      }

      if (isTyping) return;

      const keyMap = {
        ArrowUp: 'up',
        ArrowDown: 'down',
        ArrowLeft: 'left',
        ArrowRight: 'right',
        Enter: 'confirm',
      };
      const act = keyMap[e.key];
      if (act) {
        e.preventDefault();
        setInputMode('keyboard');
        actionRef.current?.(act);
      }
    };

    window.addEventListener('mousemove', onPointerMove, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousemove', onPointerMove);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [suspended]);

  useEffect(() => {
    const syncConnected = (triggerConnectCallback = false) => {
      const pads = navigator.getGamepads ? Array.from(navigator.getGamepads()).filter(Boolean) : [];
      if (pads.length > 0) {
        const primary = pads[0];
        setGamepadInfo({
          connected: true,
          name: primary.id,
          glyphFamily: detectGlyphFamily(primary.id),
        });
        if (triggerConnectCallback) {
          firstConnectRef.current?.(primary);
        }
      } else {
        setGamepadInfo({ connected: false, name: '', glyphFamily: 'xbox' });
      }
    };

    syncConnected(false);

    const onConnect = () => syncConnected(true);
    const onDisconnect = () => syncConnected(false);
    window.addEventListener('gamepadconnected', onConnect);
    window.addEventListener('gamepaddisconnected', onDisconnect);

    if (suspended) {
      return () => {
        window.removeEventListener('gamepadconnected', onConnect);
        window.removeEventListener('gamepaddisconnected', onDisconnect);
      };
    }

    let rafId = 0;
    let idlePollId = 0;
    let padActive = false;
    const prevButtons = new Map();
    const repeatState = { dir: null, nextAt: 0 };
    const DEADZONE = 0.35;
    const INITIAL_DELAY = 320;
    const REPEAT_INTERVAL = 95;

    const emit = (act, hapticPreset = 'tick') => {
      setInputMode('gamepad');
      triggerHaptic(hapticPreset, hapticsRef.current);
      actionRef.current?.(act);
    };

    const stopIdlePoll = () => {
      if (idlePollId) {
        clearInterval(idlePollId);
        idlePollId = 0;
      }
    };

    const hasConnectedPad = () => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      return Boolean(pads && Array.from(pads).some(Boolean));
    };

    const startActiveLoop = () => {
      if (padActive && rafId) return;
      padActive = true;
      stopIdlePoll();
      if (!rafId) {
        rafId = requestAnimationFrame(tick);
      }
    };

    const startIdlePoll = () => {
      if (idlePollId || padActive) return;
      idlePollId = setInterval(() => {
        if (hasConnectedPad()) {
          syncConnected(false);
          startActiveLoop();
        }
      }, 1000);
    };

    const tick = (now) => {
      const pads = navigator.getGamepads ? navigator.getGamepads() : [];
      const pad = pads ? Array.from(pads).find(Boolean) : null;

      if (!pad) {
        padActive = false;
        rafId = 0;
        prevButtons.clear();
        repeatState.dir = null;
        startIdlePoll();
        return;
      }

      const pressed = (idx) => Boolean(pad.buttons[idx]?.pressed);
      const justPressed = (idx, key) => {
        const isDown = pressed(idx);
        const wasDown = Boolean(prevButtons.get(key));
        prevButtons.set(key, isDown);
        return isDown && !wasDown;
      };

      // Face & shoulder buttons
      if (justPressed(0, 'b0')) emit('confirm', 'confirm');
      if (justPressed(1, 'b1')) emit('back', 'back');
      if (justPressed(2, 'b2')) emit('quickPlay', 'confirm');
      if (justPressed(3, 'b3')) emit('secondary', 'tick');
      if (justPressed(4, 'b4')) emit('prevTab', 'tick');
      if (justPressed(5, 'b5')) emit('nextTab', 'tick');
      if (justPressed(8, 'b8')) emit('toggleBigPicture', 'confirm');
      if (justPressed(9, 'b9')) emit('openSettings', 'confirm');

      // Directional D-pad + Left Stick
      const axX = pad.axes[0] || 0;
      const axY = pad.axes[1] || 0;
      let dir = null;
      if (pressed(12) || axY < -DEADZONE) dir = 'up';
      else if (pressed(13) || axY > DEADZONE) dir = 'down';
      else if (pressed(14) || axX < -DEADZONE) dir = 'left';
      else if (pressed(15) || axX > DEADZONE) dir = 'right';

      if (dir) {
        if (repeatState.dir !== dir) {
          repeatState.dir = dir;
          repeatState.nextAt = now + INITIAL_DELAY;
          emit(dir, 'tick');
        } else if (now >= repeatState.nextAt) {
          repeatState.nextAt = now + REPEAT_INTERVAL;
          emit(dir, 'tick');
        }
      } else {
        repeatState.dir = null;
      }

      rafId = requestAnimationFrame(tick);
    };

    const onPadConnectedLoop = () => {
      startActiveLoop();
    };
    window.addEventListener('gamepadconnected', onPadConnectedLoop);

    if (hasConnectedPad()) {
      startActiveLoop();
    } else {
      startIdlePoll();
    }

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      stopIdlePoll();
      window.removeEventListener('gamepadconnected', onPadConnectedLoop);
      window.removeEventListener('gamepadconnected', onConnect);
      window.removeEventListener('gamepaddisconnected', onDisconnect);
    };
  }, [suspended]);

  return {
    ...gamepadInfo,
    inputMode,
    setInputMode,
  };
}
