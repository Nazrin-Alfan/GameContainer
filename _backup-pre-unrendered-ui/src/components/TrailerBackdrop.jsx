import { useEffect, useRef, useState } from 'react';
import Hls from 'hls.js';
import { GameCover } from './GameCover.jsx';

function getYouTubeId(url = '') {
  if (!url || typeof url !== 'string') return '';
  const match = url.match(
    /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:[^#&\s]*&)*v=|embed\/|shorts\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})(?:[?&#/\s]|$)/i
  );
  return match ? match[1] : '';
}

function pick1080pLevelIndex(levels = []) {
  if (!Array.isArray(levels) || levels.length === 0) return -1;

  let bestIdx = -1;
  let bestScore = -1;

  levels.forEach((lvl, idx) => {
    const h = lvl.height || 0;
    const br = lvl.bitrate || 0;
    let score = 0;
    if (h === 1080) score = 1_000_000_000 + br;
    else if (h > 0 && h < 1080) score = h * 100_000 + br;
    else if (h > 1080) score = 500_000_000 - h * 1000 + br;
    else score = br;

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });

  return bestIdx;
}

export function TrailerBackdrop({
  game,
  trailerUrl = '',
  enabled = true,
  muted = true,
  paused = false,
  kenBurns = true,
  prefer1080p = true,
  startDelayMs = 1100,
  videoOpacityClass = 'opacity-90',
  onVideoStateChange,
  className = '',
}) {
  const videoRef = useRef(null);
  const iframeRef = useRef(null);
  const ytRevealTimerRef = useRef(null);
  const [shouldAttach, setShouldAttach] = useState(false);
  const [videoPlaying, setVideoPlaying] = useState(false);

  const youtubeId = getYouTubeId(trailerUrl);

  // Double-buffered artwork state for seamless 450ms cross-dissolve between games
  const [currGame, setCurrGame] = useState(game);
  const [prevGame, setPrevGame] = useState(null);

  const stateCbRef = useRef(onVideoStateChange);
  stateCbRef.current = onVideoStateChange;

  useEffect(() => {
    if (!game?.id) return undefined;
    if (currGame?.id && currGame.id !== game.id) {
      setPrevGame(currGame);
      setCurrGame(game);
      const clearPrev = setTimeout(() => setPrevGame(null), 480);
      return () => clearTimeout(clearPrev);
    }
    setCurrGame(game);
    return undefined;
  }, [game]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setVideoPlaying(false);
    setShouldAttach(false);
    stateCbRef.current?.({ ready: false, playing: false, height: 0 });

    if (!enabled || !trailerUrl || paused) return undefined;

    const timer = setTimeout(() => {
      setShouldAttach(true);
    }, startDelayMs);

    return () => clearTimeout(timer);
  }, [game?.id, trailerUrl, enabled, paused, startDelayMs]);

  useEffect(() => {
    const video = videoRef.current;
    if (!shouldAttach || !video || !trailerUrl || paused || youtubeId) return undefined;

    let hls = null;
    const isHls = trailerUrl.includes('.m3u8');

    const reportState = (playing, customHeight = 0) => {
      const h = customHeight || video.videoHeight || (hls?.levels?.[hls.currentLevel]?.height ?? 0);
      stateCbRef.current?.({ ready: true, playing, height: h });
    };

    const handlePlaying = () => {
      setVideoPlaying(true);
      reportState(true);
    };

    const handleError = () => {
      setVideoPlaying(false);
      stateCbRef.current?.({ ready: false, playing: false, height: 0 });
    };

    video.addEventListener('playing', handlePlaying);
    video.addEventListener('error', handleError);

    if (isHls && Hls.isSupported()) {
      hls = new Hls({
        enableWorker: true,
        startLevel: -1,
        capLevelToPlayerSize: false,
        abrEwmaDefaultEstimate: 8000000,
        maxBufferLength: 10,
        maxMaxBufferLength: 18,
      });
      hls.loadSource(trailerUrl);
      hls.attachMedia(video);
      hls.on(Hls.Events.MANIFEST_PARSED, (_evt, data) => {
        if (prefer1080p && data?.levels?.length > 0) {
          const idx1080 = pick1080pLevelIndex(data.levels);
          if (idx1080 >= 0) {
            hls.currentLevel = idx1080;
            hls.loadLevel = idx1080;
            hls.nextLevel = idx1080;
          }
        }
        video.play().catch(() => {});
      });
      hls.on(Hls.Events.LEVEL_SWITCHED, (_evt, data) => {
        const h = hls?.levels?.[data.level]?.height || video.videoHeight || 0;
        if (!video.paused) {
          reportState(true, h);
        }
      });
      hls.on(Hls.Events.ERROR, (_evt, data) => {
        if (data?.fatal) handleError();
      });
    } else {
      video.src = trailerUrl;
      video.play().catch(() => {});
    }

    return () => {
      video.removeEventListener('playing', handlePlaying);
      video.removeEventListener('error', handleError);
      if (hls) {
        hls.destroy();
      } else {
        video.removeAttribute('src');
        video.load();
      }
    };
  }, [shouldAttach, trailerUrl, paused, prefer1080p, youtubeId]);

  useEffect(() => {
    if (ytRevealTimerRef.current) {
      clearTimeout(ytRevealTimerRef.current);
      ytRevealTimerRef.current = null;
    }
    return () => {
      if (ytRevealTimerRef.current) {
        clearTimeout(ytRevealTimerRef.current);
        ytRevealTimerRef.current = null;
      }
    };
  }, [youtubeId, shouldAttach, paused]);

  useEffect(() => {
    if (youtubeId && iframeRef.current?.contentWindow) {
      iframeRef.current.contentWindow.postMessage(
        JSON.stringify({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] }),
        '*'
      );
      return;
    }
    if (videoRef.current) {
      videoRef.current.muted = muted;
    }
  }, [muted, youtubeId]);

  return (
    <div className={`relative w-full h-full overflow-hidden ${className}`}>
      {prevGame && (
        <GameCover
          key={`prev-${prevGame.id}`}
          game={prevGame}
          variant="hero"
          className="absolute inset-0 w-full h-full object-cover opacity-0 transition-opacity duration-500"
        />
      )}

      {currGame && (
        <GameCover
          key={`curr-${currGame.id}`}
          game={currGame}
          variant="hero"
          className={`w-full h-full object-cover transition-opacity duration-500 ${
            kenBurns && !videoPlaying && !paused ? 'animate-ken-burns' : ''
          } ${videoPlaying ? 'opacity-15' : 'opacity-80'}`}
        />
      )}

      {shouldAttach && !paused && trailerUrl && (
        youtubeId ? (
          <div
            className={`pointer-events-none absolute inset-0 overflow-hidden transition-opacity duration-700 ${
              videoPlaying ? videoOpacityClass : 'opacity-0'
            }`}
          >
            <iframe
              key={youtubeId}
              ref={iframeRef}
              title="Game Trailer"
              src={`https://www.youtube-nocookie.com/embed/${youtubeId}?autoplay=1&mute=1&controls=0&loop=1&playlist=${youtubeId}&enablejsapi=1&modestbranding=1&rel=0&playsinline=1&iv_load_policy=3&disablekb=1&fs=0`}
              allow="autoplay; encrypted-media"
              referrerPolicy="strict-origin-when-cross-origin"
              onLoad={() => {
                if (iframeRef.current?.contentWindow) {
                  iframeRef.current.contentWindow.postMessage(
                    JSON.stringify({ event: 'command', func: muted ? 'mute' : 'unMute', args: [] }),
                    '*'
                  );
                }
                if (ytRevealTimerRef.current) clearTimeout(ytRevealTimerRef.current);
                ytRevealTimerRef.current = setTimeout(() => {
                  setVideoPlaying(true);
                  stateCbRef.current?.({ ready: true, playing: true, height: 1080 });
                }, 650);
              }}
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                width: 'max(100%, 177.78vh)',
                height: 'max(100%, 56.25vw)',
                transform: 'translate(-50%, -50%) scale(1.12)',
                border: 0,
              }}
            />
          </div>
        ) : (
          <video
            ref={videoRef}
            muted={muted}
            loop
            playsInline
            autoPlay
            className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-700 ${
              videoPlaying ? videoOpacityClass : 'opacity-0'
            }`}
          />
        )
      )}
    </div>
  );
}
