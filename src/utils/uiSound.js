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

export function playHoverTick(enabled = true, pan = 0) {
  if (!enabled) return;
  const now = performance.now();
  if (now - lastHoverAt < 58) return;
  lastHoverAt = now;
  playFilteredTone({
    freqStart: 480,
    freqEnd: 680,
    duration: 0.048,
    gainPeak: 0.02,
    type: 'sine',
    pan,
    cutoff: 2200,
  });
}

export function playConfirmChime(enabled = true) {
  if (!enabled) return;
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

export function playLaunchPulse(enabled = true) {
  if (!enabled) return;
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

export function syncAmbientSoundscape({ enabled = true, suspended = false, ducked = false } = {}) {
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

      // Warm console fourth/fifth drone (D2 + A2) through gentle moving low-pass filter
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(73.42, ctx.currentTime);
      osc2.type = 'triangle';
      osc2.frequency.setValueAtTime(110.0, ctx.currentTime);

      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(280, ctx.currentTime);
      filter.Q.setValueAtTime(1.1, ctx.currentTime);

      lfo.type = 'sine';
      lfo.frequency.setValueAtTime(0.09, ctx.currentTime);
      lfoGain.gain.setValueAtTime(95, ctx.currentTime);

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

      ambientPad = { osc1, osc2, lfo, masterGain };
    }

    const targetGain = ducked ? 0.0001 : 0.014;
    ambientPad.masterGain.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.35);
  } catch {
    // ignore Web Audio initialization issues
  }
}
