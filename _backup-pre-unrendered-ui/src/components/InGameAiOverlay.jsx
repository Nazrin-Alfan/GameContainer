import { useEffect, useState } from 'react';
import { AiCompanionDrawer } from './AiCompanionDrawer.jsx';
import { CameraIcon, SparklesIcon } from './Icons.jsx';

export function InGameAiOverlay() {
  const [overlayState, setOverlayState] = useState({
    expanded: false,
    game: null,
    capture: null,
  });
  const [settings, setSettings] = useState({});
  const [games, setGames] = useState([]);
  const [consumedCapture, setConsumedCapture] = useState(null);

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
      }
      if (loadedSettings) setSettings(loadedSettings);
      if (Array.isArray(loadedGames)) setGames(loadedGames);
    });

    const unsubOverlay = window.api.onOverlayStateChanged((st) => {
      if (!st) return;
      setOverlayState(st);
      if (st.capture?.base64) setConsumedCapture(st.capture);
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

  if (!overlayState.expanded) {
    return (
      <div className="w-screen h-screen flex items-center justify-end p-1 select-none">
        <div className="h-9 flex items-center gap-1.5 pl-3 pr-1.5 rounded-full bg-[#0C101A]/82 backdrop-blur-xl border border-white/18 shadow-[0_8px_24px_rgba(0,0,0,0.65)]">
          <button
            type="button"
            onClick={() => window.api.overlaySetExpanded({ expanded: true, captureScreen: false })}
            className="flex items-center gap-1.5 text-[11px] font-bold text-[#F3F5F9] hover:text-[#93C5FD] transition"
            title="Buka AI Companion (Ctrl+Shift+A)"
          >
            <span className="w-2 h-2 rounded-full bg-[#34D399] animate-pulse" />
            <SparklesIcon className="w-3.5 h-3.5 text-[#93C5FD]" />
            <span>AI Companion</span>
          </button>
          <button
            type="button"
            onClick={() => window.api.overlaySetExpanded({ expanded: true, captureScreen: true })}
            className="p-1.5 rounded-full bg-white/10 hover:bg-[#2563EB] text-[#93C5FD] hover:text-white transition"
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
      <div className="w-full h-full rounded-2xl overflow-hidden border border-white/18 shadow-[0_24px_60px_rgba(0,0,0,0.85)]">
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
