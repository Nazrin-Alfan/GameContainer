import { useEffect, useState } from 'react';
import { AiCompanionDrawer } from './AiCompanionDrawer.jsx';
import { CameraIcon } from './Icons.jsx';
import logoSubHead from '../assets/unrendered/logo/logo-sub-head.png';

export function InGameAiOverlay() {
  const [overlayState, setOverlayState] = useState({
    expanded: false,
    game: null,
    capture: null,
  });
  const [settings, setSettings] = useState({});
  const [games, setGames] = useState([]);
  const [consumedCapture, setConsumedCapture] = useState(null);
  const [stealthIdle, setStealthIdle] = useState(false);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      window.api.overlayGetState(),
      window.api.loadSettings(),
      window.api.loadGames(),
    ]).then(([st, loadedSettings, loadedGames]) => {
      if (!mounted) return;
      if (st) {
        setOverlayState(st);
        if (st.capture?.base64) setConsumedCapture(st.capture);
        if (st.settings) setSettings(st.settings);
      }
      if (loadedSettings) setSettings(loadedSettings);
      if (Array.isArray(loadedGames)) setGames(loadedGames);
    });

    const unsubOverlay = window.api.onOverlayStateChanged((st) => {
      if (!st) return;
      setOverlayState(st);
      if (st.capture?.base64) setConsumedCapture(st.capture);
      if (st.settings) setSettings(st.settings);
      setStealthIdle(false);
    });
    const unsubLib = window.api.onLibraryUpdated((payload) => {
      if (Array.isArray(payload?.games)) setGames(payload.games);
    });

    const onKey = (e) => {
      if (e.key === 'Escape') {
        window.api.overlaySetExpanded({ expanded: false });
      }
    };
    window.addEventListener('keydown', onKey);

    return () => {
      mounted = false;
      unsubOverlay?.();
      unsubLib?.();
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // 6-second Stealth Auto-Fade for collapsed capsule when mode !== 'always'
  useEffect(() => {
    if (overlayState.expanded || settings.inGameCapsuleMode === 'always') {
      setStealthIdle(false);
      return undefined;
    }
    const timer = setTimeout(() => {
      setStealthIdle(true);
    }, 6000);
    return () => clearTimeout(timer);
  }, [overlayState.expanded, settings.inGameCapsuleMode, stealthIdle]);

  if (!settings.aiEnabled || (!overlayState.expanded && settings.inGameCapsuleMode === 'hidden')) {
    return null;
  }

  if (!overlayState.expanded) {
    const isAutoFade = settings.inGameCapsuleMode !== 'always';
    return (
      <div className="w-screen h-screen flex items-center justify-end p-1 select-none">
        <div
          onMouseEnter={() => setStealthIdle(false)}
          className={`h-9 flex items-center gap-2 pl-3 pr-1.5 rounded-full bg-[#071801]/88 backdrop-blur-xl border-[1.5px] border-[#884CFA]/75 shadow-[0_8px_24px_rgba(0,0,0,0.65),0_0_16px_rgba(136,76,250,0.22)] transition-opacity duration-500 ${
            isAutoFade && stealthIdle ? 'opacity-30 hover:opacity-100' : 'opacity-100'
          }`}
        >
          <button
            type="button"
            onClick={() => window.api.overlaySetExpanded({ expanded: true, captureScreen: false })}
            className="flex items-center gap-1.5 text-[11.5px] font-bold text-white hover:text-[#D8FF3D] transition"
            title="Buka AI Companion (Ctrl+Shift+A)"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-[#D8FF3D] shadow-[0_0_8px_#D8FF3D] animate-pulse" />
            <img src={logoSubHead} alt="" className="w-4 h-4 object-contain" />
            <span>AI Companion</span>
          </button>
          <button
            type="button"
            onClick={() => window.api.overlaySetExpanded({ expanded: true, captureScreen: true })}
            className="w-6 h-6 rounded-full bg-[#884CFA]/30 hover:bg-[#D8FF3D] border border-[#D8FF3D]/45 text-[#D8FF3D] hover:text-[#071801] flex items-center justify-center transition"
            title="Lihat Layar & Tanya AI (Ctrl+Shift+A)"
            aria-label="Lihat Layar AI"
          >
            <CameraIcon className="w-3 h-3" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="w-screen h-screen p-1.5 overflow-hidden">
      <div className="w-full h-full rounded-xl overflow-hidden border border-[#884CFA]/65 shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
        <AiCompanionDrawer
          open
          embedded
          activeGame={overlayState.game}
          games={games}
          settings={settings}
          initialCapture={consumedCapture}
          onConsumeInitial={() => setConsumedCapture(null)}
          onClose={() => window.api.overlaySetExpanded({ expanded: false })}
          onOpenSettingsAi={() => window.api.overlayOpenSettings()}
          onGamesUpdated={(updated) => setGames(updated)}
          onSettingsUpdated={(updated) => setSettings(updated)}
        />
      </div>
    </div>
  );
}
