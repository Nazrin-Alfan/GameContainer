import { useEffect, useState } from 'react';
import { getDeterministicGradient } from '../utils/format.js';

export function GameCover({ game, variant = 'cover', className = '' }) {
  const [imgFailed, setImgFailed] = useState(false);
  const src = variant === 'hero' ? game.hero || game.cover : game.cover || game.hero;

  useEffect(() => {
    setImgFailed(false);
  }, [src]);

  const showImage = Boolean(src) && !imgFailed;

  if (showImage) {
    return (
      <img
        src={src}
        alt={game.name}
        loading="lazy"
        decoding="async"
        onError={() => setImgFailed(true)}
        className={`w-full h-full object-cover ${className}`}
      />
    );
  }

  return (
    <div
      style={{ background: getDeterministicGradient(game.name) }}
      className={`w-full h-full flex flex-col items-center justify-center p-4 text-center border border-white/8 ${className}`}
    >
      {game.icon ? (
        <img
          src={game.icon}
          alt=""
          className="w-14 h-14 object-contain mb-3 drop-shadow-[0_6px_16px_rgba(0,0,0,0.6)]"
        />
      ) : (
        <div className="w-12 h-12 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-lg font-bold text-[#F3F5F9] mb-3">
          {(game.name || '?').slice(0, 2).toUpperCase()}
        </div>
      )}
      <span className="text-sm font-semibold text-[#F3F5F9] line-clamp-2 leading-snug">
        {game.name}
      </span>
    </div>
  );
}
