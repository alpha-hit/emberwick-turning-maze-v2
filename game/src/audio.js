// Emberwick — Bellbound Maze: synthesized WebAudio, no audio files.
// Every sound is a few oscillators; the bell is the star (inharmonic
// partials), keys chime, the Warden gets a low heartbeat as it nears.
'use strict';

const Sound = (() => {
  let ctx = null;
  let muted = false;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) ctx = new AC();
    }
    if (ctx && ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur, type, gain, slideTo, delay) {
    if (muted || !ensure()) return;
    const t0 = ctx.currentTime + (delay || 0);
    const osc = ctx.createOscillator();
    const amp = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    amp.gain.setValueAtTime(gain || 0.12, t0);
    amp.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(amp).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  return {
    unlock() { ensure(); },
    toggleMute() { muted = !muted; return muted; },
    get muted() { return muted; },
    step() { tone(180 + Math.random() * 40, 0.05, 'triangle', 0.015); },
    shard() { tone(1180, 0.12, 'sine', 0.07, 1560); },
    key() { tone(880, 0.16, 'sine', 0.12); tone(1318, 0.28, 'sine', 0.12, null, 0.09); },
    doorOpen() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.3, 'triangle', 0.11, null, i * 0.09)); },
    bellWarn() { tone(1568, 0.18, 'sine', 0.05); },
    bell() {
      // Inharmonic partials = a cast bell, not a beep.
      [392, 587, 784, 1175, 1568].forEach((f, i) =>
        tone(f, 1.6 - i * 0.22, 'sine', 0.16 / (i + 1)));
      tone(196, 0.5, 'triangle', 0.10, 130);
    },
    gateGrind() { tone(90, 0.35, 'sawtooth', 0.05, 55); },
    dash() { tone(420, 0.18, 'sine', 0.08, 980); },
    caught() { tone(220, 0.5, 'sawtooth', 0.13, 55); tone(110, 0.6, 'square', 0.07, 49, 0.05); },
    heartbeat(intensity) {
      const g = 0.03 + intensity * 0.10;
      tone(58, 0.13, 'sine', g, 40);
      tone(52, 0.11, 'sine', g * 0.8, 38, 0.16);
    },
    win() { [659, 784, 988, 1318, 1568].forEach((f, i) => tone(f, 0.45, 'triangle', 0.12, null, i * 0.11)); },
    lose() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.4, 'triangle', 0.11, null, i * 0.14)); },
    click() { tone(740, 0.07, 'triangle', 0.06); },
  };
})();
