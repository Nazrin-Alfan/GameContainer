let audioCtx = null;
let lastHoverAt = 0;
let ambientPad = null;

function getCtx() {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return null;
    try {
      audioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function setAudioSuspended(suspended) {
  if (!audioCtx) return;
  try {
    if (suspended && audioCtx.state === 'running') {
      audioCtx.suspend().catch(() => {});
    } else if (!suspended && audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {});
    }
  } catch {
    // ignore AudioContext state transition errors
  }
}

function playFilteredTone({
  freqStart,
  freqEnd,
  duration,
  gainPeak,
  type = 'sine',
  delay = 0,
  pan = 0,
  cutoff = 2600,
}) {
  const ctx = getCtx();
  if (!ctx) return;

  try {
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(freqEnd, now + duration);
    }

    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainPeak, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(filter);
    if (typeof ctx.createStereoPanner === 'function' && pan !== 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.75, Math.min(0.75, pan)), now);
      filter.connect(panner);
      panner.connect(gain);
    } else {
      filter.connect(gain);
    }

    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.03);
  } catch {
    // AudioContext safely ignored if blocked
  }
}

/**
 * Tactile mechanical keycap transient via bandpass-filtered white noise burst (no external assets).
 */
function playNoiseTransient({
  duration = 0.009,
  freq = 2200,
  q = 2.4,
  gainPeak = 0.014,
  pan = 0,
  delay = 0,
} = {}) {
  const ctx = getCtx();
  if (!ctx || typeof ctx.createBuffer !== 'function') return;

  try {
    const now = ctx.currentTime + delay;
    const sampleRate = ctx.sampleRate || 44100;
    const sampleCount = Math.max(64, Math.floor(sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i += 1) {
      const env = 1 - i / sampleCount;
      data[i] = (Math.random() * 2 - 1) * env * env;
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq, now);
    filter.Q.setValueAtTime(q, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    if (typeof ctx.createStereoPanner === 'function' && pan !== 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.setValueAtTime(Math.max(-0.75, Math.min(0.75, pan)), now);
      filter.connect(panner);
      panner.connect(gain);
    } else {
      filter.connect(gain);
    }

    gain.connect(ctx.destination);
    src.start(now);
    src.stop(now + duration + 0.015);
  } catch {
    // ignore Web Audio noise buffer failures
  }
}

export function playHoverTick(enabled = true, pan = 0) {
  if (!enabled) return;
  const now = performance.now();
  if (now - lastHoverAt < 58) return;
  lastHoverAt = now;
  playNoiseTransient({ duration: 0.008, freq: 2450, q: 2.6, gainPeak: 0.012, pan });
  playFilteredTone({
    freqStart: 500,
    freqEnd: 720,
    duration: 0.044,
    gainPeak: 0.018,
    type: 'sine',
    pan,
    cutoff: 2300,
  });
}

export function playConfirmChime(enabled = true) {
  if (!enabled) return;
  playNoiseTransient({ duration: 0.01, freq: 1850, q: 2.1, gainPeak: 0.015 });
  playFilteredTone({
    freqStart: 440,
    freqEnd: 660,
    duration: 0.095,
    gainPeak: 0.03,
    type: 'triangle',
    cutoff: 2800,
  });
  playFilteredTone({
    freqStart: 660,
    freqEnd: 880,
    duration: 0.11,
    gainPeak: 0.02,
    type: 'sine',
    delay: 0.03,
    cutoff: 3200,
  });
}

export function playBackTick(enabled = true) {
  if (!enabled) return;
  playNoiseTransient({ duration: 0.008, freq: 1400, q: 1.8, gainPeak: 0.01 });
  playFilteredTone({
    freqStart: 410,
    freqEnd: 270,
    duration: 0.08,
    gainPeak: 0.026,
    type: 'sine',
    cutoff: 1700,
  });
}

export function playEdgeThud(enabled = true) {
  if (!enabled) return;
  playFilteredTone({
    freqStart: 135,
    freqEnd: 72,
    duration: 0.065,
    gainPeak: 0.03,
    type: 'triangle',
    cutoff: 540,
  });
}

export function playStageLock(enabled = true) {
  if (!enabled) return;
  playNoiseTransient({ duration: 0.007, freq: 2800, q: 3.0, gainPeak: 0.009 });
  playFilteredTone({
    freqStart: 520,
    freqEnd: 780,
    duration: 0.068,
    gainPeak: 0.016,
    type: 'sine',
    cutoff: 2600,
  });
}

export function playAiStepTick(enabled = true) {
  if (!enabled) return;
  playFilteredTone({
    freqStart: 980,
    freqEnd: 1320,
    duration: 0.042,
    gainPeak: 0.014,
    type: 'sine',
    cutoff: 3600,
  });
}

export function playSpoilerShieldToggle(enabled = true, active = true) {
  if (!enabled) return;
  playNoiseTransient({ duration: 0.009, freq: active ? 2600 : 1500, q: 2.5, gainPeak: 0.013 });
  playFilteredTone({
    freqStart: active ? 320 : 480,
    freqEnd: active ? 520 : 280,
    duration: 0.075,
    gainPeak: 0.022,
    type: 'triangle',
    cutoff: 2200,
  });
}

export function playPatchApplied(enabled = true) {
  if (!enabled) return;
  playNoiseTransient({ duration: 0.01, freq: 2100, q: 2.2, gainPeak: 0.015 });
  playFilteredTone({ freqStart: 293.66, freqEnd: 293.66, duration: 0.14, gainPeak: 0.026, type: 'triangle', cutoff: 2400 });
  playFilteredTone({ freqStart: 440, freqEnd: 440, duration: 0.16, gainPeak: 0.024, type: 'sine', delay: 0.045, cutoff: 3000 });
  playFilteredTone({ freqStart: 739.99, freqEnd: 739.99, duration: 0.22, gainPeak: 0.02, type: 'sine', delay: 0.09, cutoff: 3600 });
}

export function playLaunchPulse(enabled = true) {
  if (!enabled) return;
  playNoiseTransient({ duration: 0.014, freq: 1600, q: 1.9, gainPeak: 0.022 });
  playFilteredTone({
    freqStart: 196,
    freqEnd: 392,
    duration: 0.2,
    gainPeak: 0.044,
    type: 'triangle',
    cutoff: 1800,
  });
  playFilteredTone({
    freqStart: 392,
    freqEnd: 587,
    duration: 0.24,
    gainPeak: 0.035,
    type: 'sine',
    delay: 0.08,
    cutoff: 2600,
  });
  playFilteredTone({
    freqStart: 587,
    freqEnd: 880,
    duration: 0.34,
    gainPeak: 0.028,
    type: 'sine',
    delay: 0.16,
    cutoff: 3600,
  });
}

function stopAmbientPadNodes() {
  if (!ambientPad) return;
  try {
    ambientPad.osc1.stop();
    ambientPad.osc2.stop();
    ambientPad.lfo.stop();
  } catch {
    // already stopped
  }
  ambientPad = null;
}

export function syncAmbientSoundscape({ enabled = true, suspended = false, ducked = false, luminance = 0.48 } = {}) {
  const ctx = getCtx();
  if (!ctx) return;

  if (!enabled || suspended) {
    if (ambientPad) {
      try {
        const now = ctx.currentTime;
        ambientPad.masterGain.gain.cancelScheduledValues(now);
        ambientPad.masterGain.gain.setTargetAtTime(0.0001, now, 0.18);
      } catch {
        // ignore
      }
      if (suspended) {
        stopAmbientPadNodes();
      }
    }
    return;
  }

  try {
    if (!ambientPad) {
      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const lfo = ctx.createOscillator();
      const lfoGain = ctx.createGain();
      const filter = ctx.createBiquadFilter();
      const masterGain = ctx.createGain();

      // Warm console fourth/fifth drone (D2 + A2) through adaptive low-pass filter
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(73.42, ctx.currentTime);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(110.0, ctx.currentTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(280, ctx.currentTime);
      filter.Q.setValueAtTime(1.1, ctx.currentTime);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.09, ctx.currentTime);
      lfoGain.gain.setValueAtTime(75, ctx.currentTime);

      lfo.connect(lfoGain);
      lfoGain.connect(filter.frequency);

      masterGain.gain.setValueAtTime(0.0001, ctx.currentTime);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(masterGain);
      masterGain.connect(ctx.destination);

      osc1.start();
      osc2.start();
      lfo.start();

      ambientPad = { osc1, osc2, lfo, filter, masterGain };
    }

    const clampedLum = Math.max(0.1, Math.min(0.95, Number(luminance) || 0.48));
    const cutoffHz = 210 + clampedLum * 190;
    ambientPad.filter.frequency.setTargetAtTime(cutoffHz, ctx.currentTime, 0.45);

    const targetGain = ducked ? 0.0001 : 0.014;
    ambientPad.masterGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.35);
  } catch {
    // ignore Web Audio initialization issues
  }
}
