// Procedural WebAudio SFX — no asset files needed.
let ctx = null, master = null, noiseBuf = null;

export function initAudio() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(ctx.destination);
  noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = noiseBuf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  startAmbient();
}

function playNoise({ dur = 0.2, type = 'lowpass', freq = 800, q = 1, gain = 0.5, decay, sweepTo, delay = 0 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
  if (sweepTo) f.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(Math.max(0.0001, gain), t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + (decay || dur));
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t); src.stop(t + dur + 0.05);
}

function playTone({ freq = 440, dur = 0.2, type = 'sine', gain = 0.3, sweepTo, delay = 0, attack = 0.005 } = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(freq, t);
  if (sweepTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, sweepTo), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(master);
  o.start(t); o.stop(t + dur + 0.05);
}

function startAmbient() {
  // Low drone: filtered noise + sub sine, slowly modulated.
  const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 140; f.Q.value = 0.7;
  const g = ctx.createGain(); g.gain.value = 0.05;
  const lfo = ctx.createOscillator(); lfo.frequency.value = 0.07;
  const lfoG = ctx.createGain(); lfoG.gain.value = 0.025;
  lfo.connect(lfoG); lfoG.connect(g.gain);
  src.connect(f); f.connect(g); g.connect(master);
  const sub = ctx.createOscillator(); sub.type = 'sine'; sub.frequency.value = 41;
  const sg = ctx.createGain(); sg.gain.value = 0.02;
  sub.connect(sg); sg.connect(master);
  src.start(); lfo.start(); sub.start();
}

export function gunshot() {
  playNoise({ dur: 0.28, type: 'lowpass', freq: 1400, sweepTo: 180, gain: 0.9, decay: 0.24 });
  playNoise({ dur: 0.05, type: 'highpass', freq: 2400, gain: 0.35, decay: 0.045 });
  playTone({ freq: 95, sweepTo: 40, dur: 0.12, type: 'triangle', gain: 0.5 });
}

export function shotgunShot() {
  playNoise({ dur: 0.5, type: 'lowpass', freq: 900, sweepTo: 120, gain: 1.0, decay: 0.42 });
  playNoise({ dur: 0.07, type: 'highpass', freq: 1800, gain: 0.4, decay: 0.06 });
  playTone({ freq: 70, sweepTo: 32, dur: 0.2, type: 'triangle', gain: 0.6 });
}

export function dryFire() {
  playNoise({ dur: 0.04, type: 'highpass', freq: 2500, gain: 0.25, decay: 0.035 });
}

export function reloadClick(deep = false) {
  playNoise({ dur: 0.03, type: 'bandpass', freq: deep ? 900 : 2200, q: 4, gain: 0.3, decay: 0.03 });
  playNoise({ dur: 0.03, type: 'bandpass', freq: deep ? 700 : 1800, q: 4, gain: 0.28, decay: 0.03, delay: 0.12 });
}

export function knifeSwing() {
  playNoise({ dur: 0.18, type: 'bandpass', freq: 350, sweepTo: 1600, q: 2, gain: 0.35, decay: 0.16 });
}

export function criticalPing() {
  playTone({ freq: 1250, dur: 0.09, type: 'square', gain: 0.16 });
  playTone({ freq: 1870, dur: 0.07, type: 'sine', gain: 0.12, delay: 0.02 });
}

export function groan(dist = 5, crawler = false) {
  const vol = Math.max(0.05, Math.min(0.5, 1.2 / (1 + dist * 0.35)));
  const base = crawler ? 95 + Math.random() * 40 : 58 + Math.random() * 34;
  playTone({ freq: base, sweepTo: base * 0.72, dur: 0.7 + Math.random() * 0.4, type: 'sawtooth', gain: vol * 0.5, attack: 0.12 });
  playNoise({ dur: 0.5, type: 'bandpass', freq: 300, q: 3, gain: vol * 0.2, decay: 0.45, delay: 0.05 });
}

export function zombieHit() {
  playNoise({ dur: 0.12, type: 'lowpass', freq: 320, gain: 0.5, decay: 0.11 });
  playTone({ freq: 110, sweepTo: 70, dur: 0.18, type: 'sawtooth', gain: 0.2 });
}

export function zombieDie(dist = 5) {
  const vol = Math.max(0.06, Math.min(0.5, 1.2 / (1 + dist * 0.35)));
  playTone({ freq: 90, sweepTo: 38, dur: 0.9, type: 'sawtooth', gain: vol * 0.5, attack: 0.08 });
}

export function playerHurt() {
  playNoise({ dur: 0.16, type: 'lowpass', freq: 600, gain: 0.5, decay: 0.14 });
  playTone({ freq: 210, sweepTo: 75, dur: 0.25, type: 'triangle', gain: 0.3 });
}

export function heartbeat() {
  playTone({ freq: 52, dur: 0.1, type: 'sine', gain: 0.55 });
  playTone({ freq: 46, dur: 0.09, type: 'sine', gain: 0.38, delay: 0.16 });
}

export function pickup() {
  playTone({ freq: 520, sweepTo: 880, dur: 0.14, type: 'triangle', gain: 0.22 });
}

export function equip() {
  playNoise({ dur: 0.05, type: 'bandpass', freq: 1500, q: 5, gain: 0.22, decay: 0.05 });
}

export function sprayUse() {
  playNoise({ dur: 0.5, type: 'highpass', freq: 2600, gain: 0.3, decay: 0.45 });
  playTone({ freq: 660, sweepTo: 990, dur: 0.3, type: 'sine', gain: 0.12, delay: 0.1 });
}

export function typewriter() {
  for (let i = 0; i < 9; i++) {
    playNoise({ dur: 0.025, type: 'highpass', freq: 2800 + Math.random() * 1500, gain: 0.22, decay: 0.022, delay: i * 0.075 + Math.random() * 0.02 });
  }
  playTone({ freq: 2100, dur: 0.5, type: 'sine', gain: 0.08, delay: 0.75 }); // carriage ding
}

export function doorCreak() {
  playTone({ freq: 170, sweepTo: 75, dur: 0.55, type: 'sawtooth', gain: 0.07, attack: 0.1 });
  playNoise({ dur: 0.4, type: 'bandpass', freq: 500, q: 6, gain: 0.08, decay: 0.35, delay: 0.05 });
}

export function unlock() {
  playNoise({ dur: 0.04, type: 'highpass', freq: 3000, gain: 0.3, decay: 0.04 });
  playNoise({ dur: 0.05, type: 'bandpass', freq: 1200, q: 6, gain: 0.3, decay: 0.05, delay: 0.09 });
  playTone({ freq: 90, dur: 0.15, type: 'triangle', gain: 0.3, delay: 0.12 });
}

export function footstep(aiming = false) {
  playNoise({ dur: 0.05, type: 'lowpass', freq: 420 + Math.random() * 120, gain: aiming ? 0.05 : 0.09, decay: 0.05 });
}

export function clickUI() {
  playNoise({ dur: 0.03, type: 'bandpass', freq: 1600, q: 5, gain: 0.18, decay: 0.03 });
}