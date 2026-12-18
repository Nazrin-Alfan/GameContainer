import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { GameCover } from './GameCover.jsx';
import { formatPlaytime, sourceDisplayName } from '../utils/format.js';

const MAX_TEXTURE_CACHE = 24;

function getThemeColors(themePreset) {
  if (themePreset === 'cinema-vault') {
    return { bg: '#080A0C', panel: '#111418', accent: '#D8FF3D', muted: '#A3AEBD' };
  }
  if (themePreset === 'obsidian-ps5') {
    return { bg: '#080C16', panel: '#111827', accent: '#C7DDFF', muted: '#9DB1CE' };
  }
  if (themePreset === 'cyber-deck') {
    return { bg: '#040D18', panel: '#091B2E', accent: '#22D3EE', muted: '#9AD4DF' };
  }
  if (themePreset === 'frosted-glass') {
    return { bg: '#0B1D19', panel: '#122E27', accent: '#34D399', muted: '#B5DFD2' };
  }
  return { bg: '#071801', panel: '#0D2405', accent: '#D8FF3D', muted: '#A9C2A0' };
}

function buildFallbackFrontTexture(game, themePreset) {
  const colors = getThemeColors(themePreset);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 768;
  const ctx = c.getContext('2d');
  const grad = ctx.createLinearGradient(0, 0, 512, 768);
  grad.addColorStop(0, colors.panel);
  grad.addColorStop(1, colors.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 768);

  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, 464, 720);

  ctx.fillStyle = colors.accent;
  ctx.font = '700 22px monospace';
  ctx.fillText(sourceDisplayName(game?.source || 'local').toUpperCase(), 44, 76);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px sans-serif';
  const words = String(game?.name || 'GAME').split(/\s+/);
  let line = '';
  let y = 320;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 410 && line) {
      ctx.fillText(line, 44, y);
      line = w;
      y += 46;
      if (y > 540) break;
    } else {
      line = test;
    }
  }
  if (line && y <= 540) ctx.fillText(line, 44, y);

  ctx.fillStyle = '#884CFA';
  ctx.fillRect(44, 676, 120, 10);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function loadFrontTexture(game, themePreset) {
  const url = game?.cover || game?.hero || '';
  if (!url) return Promise.resolve(buildFallbackFrontTexture(game, themePreset));

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const c = document.createElement('canvas');
        c.width = 512;
        c.height = 768;
        const ctx = c.getContext('2d');
        const imgAspect = img.naturalWidth / Math.max(1, img.naturalHeight);
        const targetAspect = 512 / 768;
        let sx = 0;
        let sy = 0;
        let sw = img.naturalWidth;
        let sh = img.naturalHeight;
        if (imgAspect > targetAspect) {
          sw = img.naturalHeight * targetAspect;
          sx = (img.naturalWidth - sw) / 2;
        } else if (imgAspect < targetAspect) {
          sh = img.naturalWidth / targetAspect;
          sy = (img.naturalHeight - sh) / 2;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, 512, 768);
        const tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 4;
        resolve(tex);
      } catch {
        resolve(buildFallbackFrontTexture(game, themePreset));
      }
    };
    img.onerror = () => resolve(buildFallbackFrontTexture(game, themePreset));
    img.src = url;
  });
}

function paintSpineTexture(game, themePreset) {
  const colors = getThemeColors(themePreset);
  const c = document.createElement('canvas');
  c.width = 144;
  c.height = 1024;
  const ctx = c.getContext('2d');
  ctx.fillStyle = colors.panel;
  ctx.fillRect(0, 0, 144, 1024);

  ctx.fillStyle = colors.accent;
  ctx.fillRect(16, 34, 112, 42);
  ctx.fillStyle = '#071801';
  ctx.font = '700 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(sourceDisplayName(game?.source || 'local').toUpperCase().slice(0, 10), 72, 55);

  ctx.save();
  ctx.translate(72, 512);
  ctx.rotate(-Math.PI / 2);
  ctx.fillStyle = '#F2F9ED';
  ctx.font = '700 36px sans-serif';
  const rawName = String(game?.name || 'UNRENDERED');
  const title = rawName.length > 24 ? `${rawName.slice(0, 23)}…` : rawName;
  ctx.fillText(title.toUpperCase(), 0, 0);
  ctx.restore();

  ctx.fillStyle = '#884CFA';
  ctx.fillRect(22, 910, 100, 8);
  ctx.fillStyle = colors.accent;
  ctx.font = '700 15px monospace';
  ctx.fillText('UNRENDERED', 72, 954);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function paintBackTexture(game, themePreset) {
  const colors = getThemeColors(themePreset);
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 768;
  const ctx = c.getContext('2d');
  ctx.fillStyle = colors.bg;
  ctx.fillRect(0, 0, 512, 768);
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 4;
  ctx.strokeRect(22, 22, 468, 724);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 26px sans-serif';
  ctx.fillText(String(game?.name || 'GAME').toUpperCase(), 42, 74, 428);

  const genres = Array.isArray(game?.metadata?.genres) ? game.metadata.genres.slice(0, 3).join(' / ') : '';
  ctx.fillStyle = colors.muted;
  ctx.font = '600 18px sans-serif';
  ctx.fillText(
    `${sourceDisplayName(game?.source || 'local')}${genres ? ` · ${genres}` : ''}`,
    42,
    114,
    428
  );

  ctx.fillStyle = '#F2F9ED';
  ctx.font = '400 20px sans-serif';
  const desc = String(game?.metadata?.description || 'Koleksi PC & Konsol UNRENDERED LAUNCHER.');
  const words = desc.split(/\s+/);
  let line = '';
  let y = 186;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > 420 && line) {
      ctx.fillText(line, 42, y);
      line = w;
      y += 30;
      if (y > 470) break;
    } else {
      line = test;
    }
  }
  if (line && y <= 470) ctx.fillText(line, 42, y);

  ctx.fillStyle = colors.accent;
  ctx.font = '700 26px monospace';
  const playtime = formatPlaytime(game?.playtimeMinutes || 0);
  const rating = game?.metadata?.rating ? `  ★ ${game.metadata.rating}` : '';
  ctx.fillText(`${playtime}${rating}`, 42, 560, 428);

  ctx.fillStyle = '#884CFA';
  ctx.fillRect(42, 650, 428, 3);
  ctx.fillStyle = colors.muted;
  ctx.font = '600 14px monospace';
  ctx.fillText('EDITION // KINETIC ARCADE 3D CASE', 42, 690);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function CollectorCase3D({
  game,
  themePreset = 'unrendered',
  direction = 1,
  paused = false,
  compact = false,
  navZone = '',
  className = '',
}) {
  const mountRef = useRef(null);
  const textureCacheRef = useRef(new Map());
  const stateRef = useRef({
    renderer: null,
    scene: null,
    camera: null,
    group: null,
    mesh: null,
    envTarget: null,
    rotY: 0.44,
    rotX: 0.05,
    targetRotY: 0.44,
    targetRotX: 0.05,
    velY: 0,
    dragging: false,
    lastPx: 0,
    lastPy: 0,
    hoverX: 0,
    hoverY: 0,
    rafId: 0,
    lastFrameMs: 0,
    wakeLoop: null,
    paused: false,
    reducedMotion: false,
  });

  const [preset, setPreset] = useState('front'); // 'front' | 'spine' | 'back'
  const [webglReady, setWebglReady] = useState(true);

  const width = compact ? 256 : 316;
  const height = compact ? 286 : 332;

  const renderOnce = () => {
    const st = stateRef.current;
    if (!st.renderer || !st.scene || !st.camera) return;
    if (st.group) st.group.rotation.set(st.rotX, st.rotY, 0);
    st.renderer.render(st.scene, st.camera);
  };

  // Initialize Three.js WebGL scene once
  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return undefined;

    const testCanvas = document.createElement('canvas');
    let hasWebgl = false;
    try {
      hasWebgl = Boolean(testCanvas.getContext('webgl2') || testCanvas.getContext('webgl'));
    } catch {
      hasWebgl = false;
    }
    if (!hasWebgl) {
      setWebglReady(false);
      return undefined;
    }

    let disposed = false;
    const st = stateRef.current;
    const mq = typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-reduced-motion: reduce)')
      : null;
    st.reducedMotion = Boolean(mq?.matches);

    const renderer = new THREE.WebGLRenderer({
      alpha: true,
      antialias: true,
      powerPreference: 'default',
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.16;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setSize(width, height, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    mount.innerHTML = '';
    mount.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envScene = new THREE.Scene();
    envScene.background = new THREE.Color(0x091605);
    const p1 = new THREE.Mesh(
      new THREE.PlaneGeometry(7, 2.5),
      new THREE.MeshBasicMaterial({ color: 0xf4ffe0 })
    );
    p1.position.set(0, 4.5, 2.5);
    p1.lookAt(0, 0, 0);
    envScene.add(p1);
    const p2 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 7),
      new THREE.MeshBasicMaterial({ color: 0xd8ff3d })
    );
    p2.position.set(-5, 0.3, 2.8);
    p2.lookAt(0, 0, 0);
    envScene.add(p2);
    const p3 = new THREE.Mesh(
      new THREE.PlaneGeometry(1.5, 7),
      new THREE.MeshBasicMaterial({ color: 0x9966ff })
    );
    p3.position.set(5, 0.3, 2.4);
    p3.lookAt(0, 0, 0);
    envScene.add(p3);
    const envTarget = pmrem.fromScene(envScene, 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();
    p1.geometry.dispose();
    p1.material.dispose();
    p2.geometry.dispose();
    p2.material.dispose();
    p3.geometry.dispose();
    p3.material.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / Math.max(1, height), 0.1, 40);
    camera.position.set(0, 0.06, compact ? 4.35 : 4.15);

    const hemi = new THREE.HemisphereLight(0xf3f5f2, 0x071801, 0.92);
    const key = new THREE.DirectionalLight(0xffffff, 1.85);
    key.position.set(3.2, 4.2, 5.2);
    scene.add(hemi, key);

    const geo = new THREE.BoxGeometry(1.48, 2.12, 0.2);
    const metal = new THREE.MeshStandardMaterial({ color: 0x102b09, metalness: 0.78, roughness: 0.25 });
    const spineMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.85 });
    const frontMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      roughness: 0.2,
      metalness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.07,
      iridescence: 0.45,
      iridescenceIOR: 1.35,
      reflectivity: 0.9,
    });
    const backMat = new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.3, clearcoat: 0.7 });
    const mesh = new THREE.Mesh(geo, [metal, spineMat, metal, metal, frontMat, backMat]);

    const latchGeo = new THREE.BoxGeometry(0.012, 1.98, 0.06);
    const latchMat = new THREE.MeshStandardMaterial({
      color: 0xd8ff3d,
      emissive: 0xd8ff3d,
      emissiveIntensity: 0.6,
    });
    const latch = new THREE.Mesh(latchGeo, latchMat);
    latch.position.set(0.742, 0, 0);

    const group = new THREE.Group();
    group.add(mesh, latch);
    scene.add(group);

    st.renderer = renderer;
    st.scene = scene;
    st.camera = camera;
    st.group = group;
    st.mesh = mesh;
    st.envTarget = envTarget;

    const tick = (now) => {
      if (disposed || st.paused || st.reducedMotion) {
        st.rafId = 0;
        st.lastFrameMs = 0;
        return;
      }
      const dt = st.lastFrameMs ? Math.min(0.05, (now - st.lastFrameMs) / 1000) : 1 / 60;
      st.lastFrameMs = now;
      const frameScale = dt * 60;
      const alpha = 1 - Math.pow(1 - 0.08, frameScale);
      const damp = Math.pow(0.85, frameScale);

      if (!st.dragging) {
        const goalY = st.targetRotY + st.hoverX * 0.24;
        const goalX = st.targetRotX - st.hoverY * 0.14;
        st.rotY += (goalY - st.rotY) * alpha + st.velY * Math.min(2, frameScale);
        st.rotX += (goalX - st.rotX) * alpha;
        st.velY *= damp;

        if (
          Math.abs(goalY - st.rotY) < 0.0008 &&
          Math.abs(goalX - st.rotX) < 0.0008 &&
          Math.abs(st.velY) < 0.0005
        ) {
          st.rotY = goalY;
          st.rotX = goalX;
          st.velY = 0;
          group.rotation.set(st.rotX, st.rotY, 0);
          renderer.render(scene, camera);
          st.rafId = 0;
          st.lastFrameMs = 0;
          return;
        }
      }
      group.rotation.set(st.rotX, st.rotY, 0);
      renderer.render(scene, camera);
      st.rafId = requestAnimationFrame(tick);
    };

    const wakeLoop = () => {
      if (disposed || st.paused) return;
      if (st.reducedMotion) {
        renderOnce();
        return;
      }
      if (!st.rafId && st.renderer) {
        st.lastFrameMs = 0;
        st.rafId = requestAnimationFrame(tick);
      }
    };
    st.wakeLoop = wakeLoop;

    const startLoopIfActive = () => {
      if (!disposed && !st.paused && !st.reducedMotion) {
        wakeLoop();
      } else {
        renderOnce();
      }
    };

    const onMqChange = (e) => {
      st.reducedMotion = Boolean(e.matches);
      if (st.reducedMotion && st.rafId) {
        cancelAnimationFrame(st.rafId);
        st.rafId = 0;
        st.lastFrameMs = 0;
        renderOnce();
      } else {
        startLoopIfActive();
      }
    };
    mq?.addEventListener?.('change', onMqChange);
    startLoopIfActive();

    const cache = textureCacheRef.current;
    return () => {
      disposed = true;
      mq?.removeEventListener?.('change', onMqChange);
      if (st.rafId) cancelAnimationFrame(st.rafId);
      st.rafId = 0;
      st.lastFrameMs = 0;
      st.wakeLoop = null;
      for (const entry of cache.values()) {
        entry.front?.dispose?.();
        entry.spine?.dispose?.();
        entry.back?.dispose?.();
      }
      cache.clear();
      geo.dispose();
      latchGeo.dispose();
      metal.dispose();
      spineMat.dispose();
      frontMat.dispose();
      backMat.dispose();
      latchMat.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === mount) {
        mount.removeChild(renderer.domElement);
      }
      st.renderer = null;
      st.scene = null;
      st.camera = null;
      st.group = null;
      st.mesh = null;
    };
  }, [width, height, compact]);

  // Pause / resume demand-driven rAF cleanly
  useEffect(() => {
    const st = stateRef.current;
    st.paused = Boolean(paused);
    if (st.paused && st.rafId) {
      cancelAnimationFrame(st.rafId);
      st.rafId = 0;
      st.lastFrameMs = 0;
    } else if (!st.paused) {
      st.wakeLoop?.();
    }
  }, [paused]);

  // Load/swap textures & fire Kinetic Arcade spin impulse when game or theme changes
  useEffect(() => {
    const st = stateRef.current;
    if (!game?.id || !st.mesh) return undefined;

    let cancelled = false;
    setPreset('front');
    st.targetRotY = 0.44;
    st.targetRotX = 0.05;
    if (!st.reducedMotion) {
      st.velY = direction >= 0 ? -0.32 : 0.32;
      st.wakeLoop?.();
    } else {
      st.rotY = 0.44;
      st.rotX = 0.05;
    }

    const cacheKey = `${game.id}::${themePreset}::${game.cover || ''}`;
    const cache = textureCacheRef.current;

    const applyTextures = (entry) => {
      if (cancelled || !st.mesh) return;
      const mats = st.mesh.material;
      mats[4].map = entry.front;
      mats[4].needsUpdate = true;
      mats[1].map = entry.spine;
      mats[1].needsUpdate = true;
      mats[5].map = entry.back;
      mats[5].needsUpdate = true;
      renderOnce();
      st.wakeLoop?.();
    };

    if (cache.has(cacheKey)) {
      const existing = cache.get(cacheKey);
      cache.delete(cacheKey);
      cache.set(cacheKey, existing);
      applyTextures(existing);
      return () => {
        cancelled = true;
      };
    }

    loadFrontTexture(game, themePreset).then((front) => {
      if (cancelled) {
        front?.dispose?.();
        return;
      }
      const entry = {
        front,
        spine: paintSpineTexture(game, themePreset),
        back: paintBackTexture(game, themePreset),
      };
      cache.set(cacheKey, entry);
      if (cache.size > MAX_TEXTURE_CACHE) {
        const oldestKey = cache.keys().next().value;
        const oldest = cache.get(oldestKey);
        if (oldest) {
          oldest.front?.dispose?.();
          oldest.spine?.dispose?.();
          oldest.back?.dispose?.();
        }
        cache.delete(oldestKey);
      }
      applyTextures(entry);
    });

    return () => {
      cancelled = true;
    };
  }, [game?.id, game?.cover, game?.hero, game?.name, game?.playtimeMinutes, themePreset, direction]);

  const handleSelectPreset = (mode) => {
    const st = stateRef.current;
    setPreset(mode);
    if (mode === 'front') {
      st.targetRotY = 0.42;
      st.targetRotX = 0.05;
    } else if (mode === 'spine') {
      st.targetRotY = Math.PI / 2;
      st.targetRotX = 0.03;
    } else {
      st.targetRotY = Math.PI - 0.16;
      st.targetRotX = 0.04;
    }
    if (st.reducedMotion) {
      st.rotY = st.targetRotY;
      st.rotX = st.targetRotX;
      renderOnce();
    } else {
      st.wakeLoop?.();
    }
  };

  if (!webglReady) {
    return (
      <div className={`flex flex-col items-center gap-2 ${className}`}>
        <div
          style={{ width: compact ? 168 : 204 }}
          className="aspect-[2/3] rounded-xl overflow-hidden border-2 border-[#D8FF3D] shadow-[4px_4px_0_#D8FF3D,0_20px_48px_rgba(0,0,0,0.72)] bg-[#0D2405]"
        >
          {game && <GameCover game={game} variant="cover" />}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col items-center select-none ${className}`}>
      <div
        ref={mountRef}
        style={{ width, height }}
        title="Seret untuk putar Collector Case 360°"
        onPointerDown={(e) => {
          const st = stateRef.current;
          st.dragging = true;
          st.lastPx = e.clientX;
          st.lastPy = e.clientY;
          e.currentTarget.setPointerCapture?.(e.pointerId);
          st.wakeLoop?.();
        }}
        onPointerMove={(e) => {
          const st = stateRef.current;
          const rect = e.currentTarget.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            st.hoverX = ((e.clientX - rect.left) / rect.width) * 2 - 1;
            st.hoverY = ((e.clientY - rect.top) / rect.height) * 2 - 1;
          }
          if (st.dragging) {
            const dx = e.clientX - st.lastPx;
            const dy = e.clientY - st.lastPy;
            st.rotY += dx * 0.011;
            st.rotX = Math.max(-0.45, Math.min(0.45, st.rotX + dy * 0.008));
            st.targetRotY = st.rotY;
            st.targetRotX = st.rotX;
            st.lastPx = e.clientX;
            st.lastPy = e.clientY;
            if (st.reducedMotion) renderOnce();
          }
          st.wakeLoop?.();
        }}
        onPointerUp={() => {
          stateRef.current.dragging = false;
          stateRef.current.wakeLoop?.();
        }}
        onPointerCancel={() => {
          stateRef.current.dragging = false;
          stateRef.current.wakeLoop?.();
        }}
        onPointerLeave={() => {
          stateRef.current.dragging = false;
          stateRef.current.hoverX = 0;
          stateRef.current.hoverY = 0;
          stateRef.current.wakeLoop?.();
        }}
        className="cursor-grab active:cursor-grabbing"
      />

      <div className="-mt-3 inline-flex items-center gap-1 p-1 rounded-full glass-pill">
        {[
          { id: 'front', label: 'Depan' },
          { id: 'spine', label: 'Spine' },
          { id: 'back', label: 'Belakang' },
        ].map((item) => {
          const active = preset === item.id;
          return (
            <button
              key={item.id}
              type="button"
              data-nav-item="true"
              data-bp-zone={navZone || undefined}
              onClick={() => handleSelectPreset(item.id)}
              className={`px-3 py-1 rounded-full text-[11px] font-bold transition ${
                active
                  ? 'bg-[#D8FF3D] text-[#071801]'
                  : 'text-[#DCEBD2]/75 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
