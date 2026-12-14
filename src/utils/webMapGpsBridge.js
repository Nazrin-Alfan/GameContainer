export function isLiveWebMapSupported(rawUrl = '') {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    return parsed.protocol === 'https:' && parsed.hostname.toLowerCase() === 'objmap.zeldamods.org';
  } catch {
    return false;
  }
}

export function applyWebMapGpsToWindow(win, payload) {
  try {
    if (!win || !win.document) return false;
    let st = win.__gcLiveGps;
    if (st && typeof st.update === 'function') {
      st.update(payload);
      return true;
    }

    if (!st) {
      st = {
        payload: null,
        userPausedUntil: 0,
        lastFollowKey: '',
        hooked: false,
        retryCount: 0,
        retryTimer: 0,
        wheelTimer: 0,
        rafId: 0,
        els: {},
        update: null,
      };
      win.__gcLiveGps = st;
    }
    st.payload = payload;
    st.retryCount = 0;

    const scheduleRetry = () => {
      if (st.retryTimer || st.retryCount >= 40) return;
      st.retryCount += 1;
      st.retryTimer = win.setTimeout(() => {
        st.retryTimer = 0;
        render();
      }, 350);
    };

    const scheduleRender = () => {
      if (st.rafId) return;
      st.rafId = win.requestAnimationFrame(() => {
        st.rafId = 0;
        render();
      });
    };

    const findProjector = () => {
      const c = win.document.querySelector('.leaflet-container');
      const mapPane = win.document.querySelector('.leaflet-map-pane');
      if (!c || !mapPane) return null;
      const mRect = mapPane.getBoundingClientRect();

      const baseImg = win.document.querySelector('img[src*="maptex/base.png"]');
      if (baseImg) {
        const bRect = baseImg.getBoundingClientRect();
        if (bRect.width >= 32 && bRect.height >= 32) {
          return {
            container: c,
            mapPane,
            curZoomFromTile: null,
            project: (wx, wz) => ({
              px: bRect.left - mRect.left + ((wx + 6000) / 12000) * bRect.width,
              py: bRect.top - mRect.top + ((wz + 5000) / 10000) * bRect.height,
            }),
            baseImg,
          };
        }
      }

      let bestTile = null;
      let bestZ = -1;
      let bestX = 0;
      let bestY = 0;
      const imgs = win.document.querySelectorAll('img.leaflet-tile');
      for (let i = 0; i < imgs.length; i += 1) {
        const img = imgs[i];
        const src = img.getAttribute('src') || '';
        const m = src.match(/\/maptex\/(\d+)\/(\d+)\/(\d+)\.png/i);
        if (!m) continue;
        const r = img.getBoundingClientRect();
        if (r.width < 16 || r.height < 16) continue;
        const tz = parseInt(m[1], 10);
        if (tz >= bestZ) {
          bestZ = tz;
          bestX = parseInt(m[2], 10);
          bestY = parseInt(m[3], 10);
          bestTile = img;
        }
      }
      if (!bestTile) return null;

      const tRect = bestTile.getBoundingClientRect();
      const unitsPerTile = 16384 / Math.pow(2, bestZ);
      const worldX0 = -6000 + bestX * unitsPerTile;
      const worldZ0 = -5000 + bestY * unitsPerTile;
      return {
        container: c,
        mapPane,
        curZoomFromTile: bestZ,
        project: (wx, wz) => ({
          px: tRect.left - mRect.left + ((wx - worldX0) / unitsPerTile) * tRect.width,
          py: tRect.top - mRect.top + ((wz - worldZ0) / unitsPerTile) * tRect.height,
        }),
        baseImg: null,
      };
    };

    const ensureOverlayDom = (mapPane) => {
      const els = st.els || (st.els = {});
      const svgNs = 'http://www.w3.org/2000/svg';
      if (!els.layer || els.layer.parentNode !== mapPane) {
        if (els.layer) els.layer.remove();
        const layer = win.document.createElement('div');
        layer.id = 'gc-live-gps-layer';
        layer.className = 'leaflet-pane';
        layer.style.position = 'absolute';
        layer.style.left = '0';
        layer.style.top = '0';
        layer.style.width = '0';
        layer.style.height = '0';
        layer.style.overflow = 'visible';
        layer.style.pointerEvents = 'none';
        layer.style.zIndex = '1200';
        mapPane.appendChild(layer);
        els.layer = layer;
        els.svgTrail = null;
        els.trailLine = null;
        els.marker = null;
        els.ring = null;
        els.arrowSvg = null;
        els.arrowPoly = null;
      }

      if (!els.svgTrail || els.svgTrail.parentNode !== els.layer) {
        const svgTrail = win.document.createElementNS(svgNs, 'svg');
        svgTrail.id = 'gc-live-gps-trail';
        svgTrail.style.position = 'absolute';
        svgTrail.style.left = '0';
        svgTrail.style.top = '0';
        svgTrail.style.width = '1px';
        svgTrail.style.height = '1px';
        svgTrail.style.overflow = 'visible';
        svgTrail.style.pointerEvents = 'none';
        const trailLine = win.document.createElementNS(svgNs, 'polyline');
        trailLine.setAttribute('fill', 'none');
        trailLine.setAttribute('stroke-width', '1.8');
        trailLine.setAttribute('stroke-dasharray', '4 3');
        trailLine.setAttribute('stroke-linecap', 'round');
        trailLine.setAttribute('stroke-linejoin', 'round');
        trailLine.setAttribute('opacity', '0.75');
        svgTrail.appendChild(trailLine);
        els.layer.appendChild(svgTrail);
        els.svgTrail = svgTrail;
        els.trailLine = trailLine;
      }

      if (!els.marker || els.marker.parentNode !== els.layer) {
        const marker = win.document.createElement('div');
        marker.id = 'gc-live-gps-marker';
        marker.style.position = 'absolute';
        marker.style.pointerEvents = 'none';
        marker.style.transform = 'translate(-50%, -50%)';

        const wrap = win.document.createElement('div');
        wrap.style.position = 'relative';
        wrap.style.width = '100%';
        wrap.style.height = '100%';
        wrap.style.display = 'flex';
        wrap.style.alignItems = 'center';
        wrap.style.justifyContent = 'center';

        const ring = win.document.createElement('span');
        ring.style.position = 'absolute';
        ring.style.inset = '-4px';
        ring.style.borderRadius = '9999px';
        ring.style.borderStyle = 'solid';
        ring.style.borderWidth = '1.5px';
        ring.style.opacity = '0.8';

        const arrowSvg = win.document.createElementNS(svgNs, 'svg');
        arrowSvg.setAttribute('viewBox', '0 0 24 24');
        arrowSvg.style.width = '100%';
        arrowSvg.style.height = '100%';

        const arrowPoly = win.document.createElementNS(svgNs, 'polygon');
        arrowPoly.setAttribute('points', '12,2 20,21 12,16.5 4,21');
        arrowPoly.setAttribute('stroke', '#071801');
        arrowPoly.setAttribute('stroke-width', '2.4');
        arrowPoly.setAttribute('stroke-linejoin', 'round');

        arrowSvg.appendChild(arrowPoly);
        wrap.appendChild(ring);
        wrap.appendChild(arrowSvg);
        marker.appendChild(wrap);
        els.layer.appendChild(marker);

        els.marker = marker;
        els.ring = ring;
        els.arrowSvg = arrowSvg;
        els.arrowPoly = arrowPoly;
      }

      return els;
    };

    const render = () => {
      const d = st.payload;
      if (!d || !Number.isFinite(Number(d.x)) || !Number.isFinite(Number(d.z))) return;
      const proj = findProjector();
      if (!proj) {
        scheduleRetry();
        return;
      }

      const { container, mapPane } = proj;
      if (!st.hooked) {
        st.hooked = true;
        const pauseFollow = () => {
          if (win.__gcLiveGps) win.__gcLiveGps.userPausedUntil = Date.now() + 4500;
        };
        container.addEventListener('pointerdown', pauseFollow, { passive: true });
        container.addEventListener(
          'wheel',
          () => {
            pauseFollow();
            if (st.wheelTimer) win.clearTimeout(st.wheelTimer);
            st.wheelTimer = win.setTimeout(() => {
              st.wheelTimer = 0;
              scheduleRender();
            }, 250);
          },
          { passive: true }
        );
        container.addEventListener('transitionend', scheduleRender, { passive: true });
        const obs = new win.MutationObserver(scheduleRender);
        if (proj.baseImg) {
          obs.observe(proj.baseImg, { attributes: true, attributeFilter: ['style'] });
        }
        const basePane = win.document.querySelector('.leaflet-base-pane');
        if (basePane) {
          obs.observe(basePane, { attributes: true, attributeFilter: ['style'] });
        }
        win.addEventListener('resize', scheduleRender, { passive: true });
        win.addEventListener('hashchange', scheduleRender, { passive: true });
      }

      const els = ensureOverlayDom(mapPane);
      const pt = proj.project(Number(d.x), Number(d.z));
      const hashMatch = win.location.hash.match(/\/map\/z([0-9]+),([^,?]+),([^,?]+)/);
      const curZoom = hashMatch ? parseInt(hashMatch[1], 10) : proj.curZoomFromTile || 3;
      const sizePx = Math.max(15, Math.min(22, Math.round((24 - curZoom * 1.1) * 10) / 10));
      const live = d.source === 'live-ram' || d.source === 'telemetry';
      const fillCol = live ? '#D8FF3D' : '#2FA8FF';
      const heading = Number.isFinite(Number(d.headingDeg)) ? Number(d.headingDeg) : 0;

      const trail = Array.isArray(d.trail) ? d.trail : [];
      if (trail.length >= 2) {
        const pts = [];
        for (let i = 0; i < trail.length; i += 1) {
          const t = trail[i];
          const twx = Number.isFinite(Number(t.x))
            ? Number(t.x)
            : -6000 + (Number(t.mapX) / 100) * 12288;
          const twz = Number.isFinite(Number(t.z))
            ? Number(t.z)
            : -5000 + (Number(t.mapY) / 100) * 10240;
          const tp = proj.project(twx, twz);
          pts.push(`${tp.px.toFixed(1)},${tp.py.toFixed(1)}`);
        }
        els.trailLine.setAttribute('stroke', fillCol);
        els.trailLine.setAttribute('points', pts.join(' '));
      } else {
        els.trailLine.setAttribute('points', '');
      }

      els.marker.style.left = `${pt.px.toFixed(1)}px`;
      els.marker.style.top = `${pt.py.toFixed(1)}px`;
      els.marker.style.width = `${sizePx}px`;
      els.marker.style.height = `${sizePx}px`;
      els.ring.style.borderColor = fillCol;
      els.arrowSvg.style.transform = `rotate(${heading}deg)`;
      els.arrowPoly.setAttribute('fill', fillCol);

      if (d.autoFollow && Date.now() > st.userPausedUntil) {
        const rx = Math.round(Number(d.x));
        const rz = Math.round(Number(d.z));
        const curCx = hashMatch ? parseFloat(hashMatch[2]) : NaN;
        const curCz = hashMatch ? parseFloat(hashMatch[3]) : NaN;
        const movedEnough =
          !Number.isFinite(curCx) ||
          !Number.isFinite(curCz) ||
          Math.hypot(rx - curCx, rz - curCz) >= 24;
        const followKey = `${curZoom},${rx},${rz}`;
        if (movedEnough && st.lastFollowKey !== followKey) {
          st.lastFollowKey = followKey;
          const qIdx = win.location.hash.indexOf('?');
          const qSuffix = qIdx >= 0 ? win.location.hash.slice(qIdx) : '';
          win.location.hash = `#/map/z${curZoom},${rx},${rz}${qSuffix}`;
        }
      }
    };

    st.update = (nextPayload) => {
      st.payload = nextPayload;
      st.retryCount = 0;
      scheduleRender();
    };

    render();
    return true;
  } catch {
    return false;
  }
}

export function buildWebMapGpsUpdateScript(payload) {
  const serialized = JSON.stringify(payload || {});
  return `(() => { const st = window.__gcLiveGps; if (!st || typeof st.update !== 'function') return false; st.update(${serialized}); return true; })()`;
}

export function buildWebMapGpsScript(payload) {
  const serialized = JSON.stringify(payload || {});
  return `(${applyWebMapGpsToWindow.toString()})(window, ${serialized});`;
}
