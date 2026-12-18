import { useEffect, useRef, useState } from 'react';

const WAKE_RESUME_DELAY_MS = 350;

export function usePowerSuspend(anyGameRunning = false) {
  const [vis, setVis] = useState({
    visible: typeof document !== 'undefined' ? !document.hidden : true,
    focused: typeof document !== 'undefined' ? document.hasFocus() : true,
  });
  const [resumeReady, setResumeReady] = useState(() => vis.visible && !anyGameRunning);
  const timerRef = useRef(null);

  useEffect(() => {
    const updateVis = (nextVisible, nextFocused) =>
      setVis((prev) =>
        prev.visible === nextVisible && prev.focused === nextFocused
          ? prev
          : { visible: nextVisible, focused: nextFocused }
      );

    const onVisibility = () => {
      setVis((prev) => {
        const nextVisible = !document.hidden;
        return prev.visible === nextVisible ? prev : { ...prev, visible: nextVisible };
      });
    };
    const onFocus = () => updateVis(!document.hidden, true);
    const onBlur = () =>
      setVis((prev) => (!prev.focused ? prev : { ...prev, focused: false }));

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    const unsubIpc = window.api?.onWindowVisibilityChanged?.((payload) => {
      if (!payload) return;
      updateVis(payload.visible !== false && !document.hidden, Boolean(payload.focused));
    });

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unsubIpc?.();
    };
  }, []);

  useEffect(() => {
    clearTimeout(timerRef.current);
    if (!vis.visible || anyGameRunning) {
      setResumeReady(false);
      return undefined;
    }
    timerRef.current = setTimeout(() => {
      setResumeReady(true);
    }, WAKE_RESUME_DELAY_MS);
    return () => clearTimeout(timerRef.current);
  }, [vis.visible, anyGameRunning]);

  return {
    isVisible: vis.visible,
    isFocused: vis.focused,
    isSuspended: !vis.visible || Boolean(anyGameRunning) || !resumeReady,
  };
}
