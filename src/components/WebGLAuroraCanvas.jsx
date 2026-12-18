import { useEffect, useRef, useState } from 'react';

function parseRgbTriplet(str, fallback = [216, 255, 61]) {
  if (!str) return fallback.map((n) => n / 255);
  const parts = String(str)
    .split(',')
    .map((n) => Number(n.trim()));
  if (parts.length === 3 && parts.every((n) => Number.isFinite(n))) {
    return parts.map((n) => Math.max(0, Math.min(255, n)) / 255);
  }
  return fallback.map((n) => n / 255);
}

function resolveThemeMode(themePreset) {
  if (themePreset === 'cyber-deck') return 1.0;
  if (themePreset === 'frosted-glass') return 2.0;
  if (themePreset === 'obsidian-ps5') return 0.0;
  if (themePreset === 'cinema-vault') return 4.0;
  return 3.0; // 'unrendered' default
}

const VERT_SRC = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}
`;

const FRAG_SRC = `#version 300 es
precision highp float;

in vec2 vUv;
uniform float uTime;
uniform vec2 uResolution;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform float uThemeMode;
uniform float uPulse;
out vec4 fragColor;

float bayer4(vec2 fragCoord) {
  vec2 p = mod(floor(fragCoord), 4.0);
  int x = int(p.x);
  int y = int(p.y);
  int idx = x + y * 4;
  if (idx == 0) return 0.0 / 16.0;
  if (idx == 1) return 8.0 / 16.0;
  if (idx == 2) return 2.0 / 16.0;
  if (idx == 3) return 10.0 / 16.0;
  if (idx == 4) return 12.0 / 16.0;
  if (idx == 5) return 4.0 / 16.0;
  if (idx == 6) return 14.0 / 16.0;
  if (idx == 7) return 6.0 / 16.0;
  if (idx == 8) return 3.0 / 16.0;
  if (idx == 9) return 11.0 / 16.0;
  if (idx == 10) return 1.0 / 16.0;
  if (idx == 11) return 9.0 / 16.0;
  if (idx == 12) return 15.0 / 16.0;
  if (idx == 13) return 7.0 / 16.0;
  if (idx == 14) return 13.0 / 16.0;
  return 5.0 / 16.0;
}

float hash21(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash21(i);
  float b = hash21(i + vec2(1.0, 0.0));
  float c = hash21(i + vec2(0.0, 1.0));
  float d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}

float fbm(vec2 p) {
  float v = 0.0;
  float amp = 0.52;
  mat2 rot = mat2(0.80, -0.60, 0.60, 0.80);
  for (int i = 0; i < 3; i++) {
    v += amp * noise(p);
    p = rot * p * 2.05 + vec2(11.3, 7.1);
    amp *= 0.5;
  }
  return v;
}

void main() {
  vec2 uv = vUv;
  float aspect = uResolution.x / max(1.0, uResolution.y);
  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);

  float t = uTime * 0.14;
  vec2 warp = vec2(
    fbm(p * 1.45 + vec2(t, -t * 0.6)),
    fbm(p * 1.35 + vec2(-t * 0.5, t * 0.8))
  );

  // Volumetric silk ribbons (PS5 Home / XMB flow)
  float ribbon1 = sin(p.x * 2.3 + warp.x * 4.2 + t * 1.4) * 0.5 + 0.5;
  float ribbon2 = cos(p.y * 2.8 - warp.y * 3.8 - t * 1.1) * 0.5 + 0.5;
  float silk = smoothstep(0.18, 0.92, ribbon1 * ribbon2 * (0.65 + 0.55 * warp.x));

  // Secondary caustic sheen (stronger in frosted-glass mode = 2.0)
  float caustic = smoothstep(0.55, 0.98, fbm(p * 2.6 + warp * 1.8 - t * 0.9));
  float causticGain = mix(0.24, 0.45, step(1.5, uThemeMode));

  vec3 col = vec3(0.0);
  col += uColorA * (silk * 0.36);
  col += uColorB * (pow(ribbon2, 2.2) * 0.24 + caustic * causticGain);

  // Subtle corner stage aura
  float stageAura = exp(-length(p - vec2(-0.35 * aspect, -0.18)) * 1.6);
  col += mix(uColorA, uColorB, 0.4) * stageAura * 0.22;

  // Obsidian PS5 Cinema sleek sapphire/silver silk grade (uThemeMode < 0.5)
  float obsidianMask = 1.0 - step(0.5, uThemeMode);
  if (obsidianMask > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(col, vec3(lum) * vec3(0.68, 0.88, 1.24) + vec3(0.015, 0.028, 0.065), 0.72);
  }

  // Cyber Deck micro scanline + cyan/magenta energy pulse (uThemeMode == 1.0)
  float cyberMask = 1.0 - step(0.5, abs(uThemeMode - 1.0));
  if (cyberMask > 0.5) {
    float scan = 0.88 + 0.12 * sin(uv.y * uResolution.y * 1.6);
    float horizon = exp(-abs(uv.y - 0.34) * 7.5) * 0.30;
    col = mix(col, vec3(0.06, 0.72, 0.94) * (silk * 0.55) + vec3(0.82, 0.25, 0.95) * (caustic * 0.4), 0.55) * scan + vec3(0.12, 0.82, 0.98) * horizon;
  }

  // Frosted Emerald luminous bloom (uThemeMode == 2.0)
  float frostMask = 1.0 - step(0.5, abs(uThemeMode - 2.0));
  if (frostMask > 0.5) {
    col += vec3(0.08, 0.38, 0.26) * (0.28 + 0.42 * silk) + vec3(0.18, 0.14, 0.38) * (caustic * 0.35);
  }

  // UNRENDERED Ordered-Dither Phosphor Mode (2.5 <= uThemeMode < 3.5)
  float unrMask = step(2.5, uThemeMode) * (1.0 - step(3.5, uThemeMode));
  if (unrMask > 0.5) {
    float dither = bayer4(gl_FragCoord.xy);
    float mask = smoothstep(0.12, 0.75, silk + 0.16 * caustic);
    float quant = step(dither, mask);
    col = mix(col, col * (0.76 + 0.34 * quant) + vec3(0.02, 0.06, 0.01), 0.55);
  }

  // Cinema Vault Theatrical Obsidian Mode (uThemeMode >= 3.5)
  float vaultMask = step(3.5, uThemeMode);
  if (vaultMask > 0.5) {
    float lum = dot(col, vec3(0.299, 0.587, 0.114));
    col = mix(vec3(lum * 0.45), col * 0.72, 0.55) + vec3(0.018, 0.022, 0.026);
  }

  // Interactive Stage Lock Radial Ripple (uPulse: 0 -> 1 over 650ms)
  if (uPulse > 0.001 && uPulse < 0.999) {
    float dist = length(p - vec2(0.18 * aspect, -0.02));
    float ring = exp(-pow((dist - uPulse * 1.35) * 10.5, 2.0)) * (1.0 - uPulse);
    col += mix(uColorA, vec3(0.85, 1.0, 0.24), 0.5) * ring * 0.34;
  }

  // Procedural rising bokeh/ember particles
  vec2 gridUv = vec2(p.x * 5.2, p.y * 5.2 - uTime * 0.16);
  vec2 cell = floor(gridUv);
  vec2 local = fract(gridUv) - 0.5;
  float rnd = hash21(cell);
  if (rnd > 0.82) {
    vec2 jitter = vec2(hash21(cell + 3.1) - 0.5, hash21(cell + 7.7) - 0.5) * 0.55;
    float d = length(local - jitter);
    float spark = smoothstep(0.16, 0.0, d) * (0.45 + 0.55 * sin(uTime * 1.8 + rnd * 25.0));
    vec3 sparkCol = mix(uColorA, vec3(1.0), 0.45);
    col += sparkCol * spark * 0.28;
  }

  // Subtle shader grain to eliminate gradient banding
  float grain = (hash21(gl_FragCoord.xy + fract(uTime) * 100.0) - 0.5) * 0.025;
  col = max(col + grain, vec3(0.0));

  float alpha = clamp(length(col) * 1.35 + 0.06, 0.0, 0.72);
  fragColor = vec4(col, alpha);
}
`;

function compileShader(gl, type, src) {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

export function WebGLAuroraCanvas({
  primaryRgb = '216, 255, 61',
  secondaryRgb = '136, 76, 250',
  themePreset = 'unrendered',
  pulseKey = '',
  paused = false,
  className = '',
}) {
  const canvasRef = useRef(null);
  const [fallbackMode, setFallbackMode] = useState(false);
  const [shaderReady, setShaderReady] = useState(false);

  const targetColorsRef = useRef({
    a: parseRgbTriplet(primaryRgb, [216, 255, 61]),
    b: parseRgbTriplet(secondaryRgb, [136, 76, 250]),
  });
  const currentColorsRef = useRef({
    a: [...targetColorsRef.current.a],
    b: [...targetColorsRef.current.b],
  });
  const themeModeRef = useRef(resolveThemeMode(themePreset));
  const pulseStartRef = useRef(0);
  const pausedRef = useRef(paused);
  const startLoopRef = useRef(null);
  const stopLoopRef = useRef(null);

  useEffect(() => {
    targetColorsRef.current = {
      a: parseRgbTriplet(primaryRgb, [216, 255, 61]),
      b: parseRgbTriplet(secondaryRgb, [136, 76, 250]),
    };
  }, [primaryRgb, secondaryRgb]);

  useEffect(() => {
    themeModeRef.current = resolveThemeMode(themePreset);
  }, [themePreset]);

  useEffect(() => {
    if (pulseKey) {
      pulseStartRef.current = performance.now();
    }
  }, [pulseKey]);

  useEffect(() => {
    if (paused || shaderReady) return undefined;
    const t = setTimeout(() => setShaderReady(true), 450);
    return () => clearTimeout(t);
  }, [paused, shaderReady]);

  useEffect(() => {
    if (!shaderReady) return undefined;
    const canvas = canvasRef.current;
    if (!canvas) return undefined;

    const gl = canvas.getContext('webgl2', {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'default',
    });

    if (!gl) {
      setFallbackMode(true);
      return undefined;
    }

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SRC);
    if (!vs || !fs) {
      setFallbackMode(true);
      return undefined;
    }

    const program = gl.createProgram();
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      setFallbackMode(true);
      return undefined;
    }

    const quad = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const vbo = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
    gl.bufferData(gl.ARRAY_BUFFER, quad, gl.STATIC_DRAW);

    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const uTime = gl.getUniformLocation(program, 'uTime');
    const uResolution = gl.getUniformLocation(program, 'uResolution');
    const uColorA = gl.getUniformLocation(program, 'uColorA');
    const uColorB = gl.getUniformLocation(program, 'uColorB');
    const uThemeMode = gl.getUniformLocation(program, 'uThemeMode');
    const uPulse = gl.getUniformLocation(program, 'uPulse');

    const resize = () => {
      const parent = canvas.parentElement;
      const pw = parent?.clientWidth || window.innerWidth;
      const ph = parent?.clientHeight || window.innerHeight;
      const w = Math.min(640, Math.max(160, Math.round(pw * 0.35)));
      const h = Math.min(360, Math.max(90, Math.round(ph * 0.35)));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      gl.viewport(0, 0, canvas.width, canvas.height);
    };

    resize();
    window.addEventListener('resize', resize);

    let lost = false;
    const onContextLost = (e) => {
      e.preventDefault();
      lost = true;
      setFallbackMode(true);
    };
    canvas.addEventListener('webglcontextlost', onContextLost);

    gl.useProgram(program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    let rafId = 0;
    let lastDrawMs = 0;
    const startMs = performance.now();

    const frame = (now) => {
      if (lost || pausedRef.current) {
        rafId = 0;
        lastDrawMs = 0;
        return;
      }

      const cur = currentColorsRef.current;
      const tgt = targetColorsRef.current;
      const colorDelta = Math.max(
        Math.abs(tgt.a[0] - cur.a[0]),
        Math.abs(tgt.a[1] - cur.a[1]),
        Math.abs(tgt.a[2] - cur.a[2]),
        Math.abs(tgt.b[0] - cur.b[0]),
        Math.abs(tgt.b[1] - cur.b[1]),
        Math.abs(tgt.b[2] - cur.b[2])
      );
      const pulseProgress = pulseStartRef.current
        ? Math.min(1, Math.max(0, (now - pulseStartRef.current) / 650))
        : 0;
      const targetInterval = (pulseProgress > 0 && pulseProgress < 1) || colorDelta > 0.004 ? 16 : 33;

      if (lastDrawMs > 0 && now - lastDrawMs < targetInterval) {
        rafId = requestAnimationFrame(frame);
        return;
      }

      const dtMs = lastDrawMs > 0 ? now - lastDrawMs : 16.67;
      lastDrawMs = now;
      const elapsed = (now - startMs) / 1000;

      // Smooth GPU color lerping scaled by elapsed frame delta
      const lerpFactor = 1 - Math.pow(1 - 0.06, Math.min(4, dtMs / 16.67));
      for (let i = 0; i < 3; i += 1) {
        cur.a[i] += (tgt.a[i] - cur.a[i]) * lerpFactor;
        cur.b[i] += (tgt.b[i] - cur.b[i]) * lerpFactor;
      }

      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.uniform1f(uTime, elapsed);
      gl.uniform2f(uResolution, canvas.width, canvas.height);
      gl.uniform3f(uColorA, cur.a[0], cur.a[1], cur.a[2]);
      gl.uniform3f(uColorB, cur.b[0], cur.b[1], cur.b[2]);
      gl.uniform1f(uThemeMode, themeModeRef.current);
      gl.uniform1f(uPulse, pulseProgress >= 1 ? 0 : pulseProgress);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

      rafId = requestAnimationFrame(frame);
    };

    const startLoop = () => {
      if (lost || pausedRef.current || rafId) return;
      lastDrawMs = 0;
      resize();
      rafId = requestAnimationFrame(frame);
    };

    const stopLoop = () => {
      if (rafId) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
      lastDrawMs = 0;
    };

    startLoopRef.current = startLoop;
    stopLoopRef.current = stopLoop;
    if (!pausedRef.current) startLoop();

    return () => {
      stopLoop();
      startLoopRef.current = null;
      stopLoopRef.current = null;
      window.removeEventListener('resize', resize);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      gl.deleteBuffer(vbo);
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      gl.deleteProgram(program);
    };
  }, [shaderReady]);

  useEffect(() => {
    pausedRef.current = paused;
    if (paused) stopLoopRef.current?.();
    else startLoopRef.current?.();
  }, [paused]);

  if (fallbackMode || !shaderReady) {
    return (
      <div
        aria-hidden="true"
        className={`pointer-events-none ${className}`}
        style={{
          background:
            'radial-gradient(ellipse at 25% 35%, rgba(var(--ambient-rgb), 0.24) 0%, rgba(var(--ambient-secondary-rgb), 0.14) 40%, transparent 72%)',
        }}
      />
    );
  }

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`pointer-events-none w-full h-full ${className}`}
    />
  );
}
