import { useEffect, useState } from 'react';

export function usePowerSuspend(anyGameRunning = false) {
  const [vis, setVis] = useState({
    visible: typeof document !== 'undefined' ? !document.hidden : true,
    focused: typeof document !== 'undefined' ? document.hasFocus() : true,
  });

  useEffect(() => {
    const onVisibility = () => {
      setVis((prev) => ({
        ...prev,
        visible: !document.hidden,
      }));
    };
    const onFocus = () => setVis((prev) => ({ ...prev, focused: true, visible: !document.hidden }));
    const onBlur = () => setVis((prev) => ({ ...prev, focused: false }));

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', onFocus);
    window.addEventListener('blur', onBlur);

    const unsubIpc = window.api?.onWindowVisibilityChanged?.((payload) => {
      if (!payload) return;
      setVis({
        visible: payload.visible !== false && !document.hidden,
        focused: Boolean(payload.focused),
      });
    });

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('blur', onBlur);
      unsubIpc?.();
    };
  }, []);

  return {
    isVisible: vis.visible,
    isFocused: vis.focused,
    isSuspended: !vis.visible || Boolean(anyGameRunning),
  };
}
