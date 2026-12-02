'use strict';
/*
 * Procedural audio for "Roxfort védelmében".
 * Every sound effect, the night ambience and the (original) music are synthesised with the
 * Web Audio API at run time; there are no audio files.
 */
const AUDIO = (() => {
  const KEY = 'roxfort-vedelem-audio';
  const settings = { music:0.55, sfx:0.8, muted:false };
  try { Object.assign(settings, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { /* storage unavailable */ }

  let ac = null, master, musicBus, sfxBus, revSend, noiseBuf;
  let droneGain = null, cricketsOn = false, nextCricket = 0, nextOwl = 0;
  const lastPlayed = {};

  function save() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

  // The audio context may only start after a user gesture.
  function ensure() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ac = new AC();
    const comp = ac.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    comp.connect(ac.destination);
    master = ac.createGain(); master.connect(comp);
    musicBus = ac.createGain(); musicBus.connect(master);
    sfxBus = ac.createGain(); sfxBus.connect(master);
    const reverb = ac.createConvolver(); reverb.buffer = impulse(2.8, 2.4);
    revSend = ac.createGain(); revSend.gain.value = 0.4; revSend.connect(reverb); reverb.connect(master);
    noiseBuf = makeNoise();
    makeDrone();
    applyVolumes();
    setInterval(tick, 40);
    return true;
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, ensure, { passive:true }));

  function applyVolumes() {
    if (!ac) return;
    const t = ac.currentTime;
    master.gain.setTargetAtTime(settings.muted ? 0 : 1, t, 0.05);
    musicBus.gain.setTargetAtTime(settings.music * 0.8, t, 0.1);
    sfxBus.gain.setTargetAtTime(settings.sfx * 0.9, t, 0.05);
  }
  function impulse(sec, decay) {
    const len = Math.floor(ac.sampleRate * sec), b = ac.createBuffer(2, len, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay); }
    return b;
  }
  function makeNoise() {
    const len = ac.sampleRate * 2, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  /* ---------- Synthesis helpers ---------- */
  const NOTE = { C:0, 'C#':1, Db:1, D:2, 'D#':3, Eb:3, E:4, F:5, 'F#':6, Gb:6, G:7, 'G#':8, Ab:8, A:9, 'A#':10, Bb:10, B:11 };
  function midi(name) { const m = /^([A-G][#b]?)(-?\d)$/.exec(name); return 12 * (+m[2] + 1) + NOTE[m[1]]; }
  const hz = n => 440 * Math.pow(2, ((typeof n === 'string' ? midi(n) : n) - 69) / 12);

  // Output chain: gain -> optional stereo pan -> bus, plus a reverb send.
  function out(bus, pan, wet) {
    const g = ac.createGain();
    let tail = g;
    if (pan) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); tail = p; }
    tail.connect(bus);
    if (wet) { const s = ac.createGain(); s.gain.value = wet; tail.connect(s); s.connect(revSend); }
    return g;
  }
  function env(g, t0, a, peak, dur) {
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(a + 0.01, dur));
  }
  function osc(type, f, t0, dur, vol, dest, o) {
    o = o || {};
    const v = ac.createOscillator(); v.type = type;
    v.frequency.setValueAtTime(f, t0);
    if (o.f2) v.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2), t0 + (o.glide || dur));
    if (o.detune) v.detune.value = o.detune;
    const g = ac.createGain(); env(g, t0, o.a || 0.005, vol, dur);
    if (o.filter) {
      const f2 = ac.createBiquadFilter(); f2.type = o.filter; f2.frequency.setValueAtTime(o.ff || 1000, t0); f2.Q.value = o.q || 1;
      if (o.ff2) f2.frequency.exponentialRampToValueAtTime(o.ff2, t0 + (o.fglide || dur));
      v.connect(f2); f2.connect(g);
    } else v.connect(g);
    if (o.vib) {
      const l = ac.createOscillator(), lg = ac.createGain();
      l.frequency.value = o.vib; lg.gain.value = o.vibDepth || f * 0.02;
      l.connect(lg); lg.connect(v.frequency); l.start(t0); l.stop(t0 + dur + 0.1);
    }
    g.connect(dest); v.start(t0); v.stop(t0 + dur + 0.1);
  }
  function noise(t0, dur, vol, dest, o) {
    o = o || {};
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = o.filter || 'lowpass';
    f.frequency.setValueAtTime(o.f || 1000, t0);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2, t0 + (o.glide || dur));
    f.Q.value = o.q || 0.7;
    const g = ac.createGain(); env(g, t0, o.a || 0.004, vol, dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.1);
  }
  function bell(freqs, t, dur, vol, d) { freqs.forEach((f, i) => osc('sine', f, t, dur * (1 - i * 0.12), vol / (1 + i * 0.6), d)); }

  /* ---------- Sound effects ---------- */
  const SFX = {
    click:   (t, d) => osc('triangle', 1500, t, 0.05, 0.12, d, { f2:900 }),
    select:  (t, d) => { osc('sine', 880, t, 0.08, 0.1, d); osc('sine', 1320, t + 0.04, 0.1, 0.08, d); },
    // Spells and weapons
    stupor:  (t, d) => { osc('sawtooth', 1300, t, 0.2, 0.11, d, { f2:240, filter:'lowpass', ff:3200 }); noise(t, 0.06, 0.07, d, { filter:'highpass', f:3500 }); },
    charm:   (t, d) => { osc('sine', 1760 + Math.random() * 200, t, 0.09, 0.07, d); osc('sine', 2637, t + 0.035, 0.1, 0.05, d); },
    crossbow:(t, d) => { noise(t, 0.03, 0.25, d, { filter:'highpass', f:2200 }); osc('triangle', 200, t, 0.28, 0.2, d, { f2:140 }); osc('sine', 95, t, 0.12, 0.16, d); },
    launch:  (t, d) => noise(t, 0.5, 0.12, d, { filter:'bandpass', f:600, f2:4200, q:2.5, a:0.06 }),
    dragon:  (t, d) => {
      noise(t, 0.8, 0.12, d, { filter:'bandpass', f:500, f2:3000, q:2, a:0.08 });
      osc('sawtooth', 120, t, 0.9, 0.12, d, { f2:70, filter:'lowpass', ff:900, vib:14, vibDepth:18, a:0.1 });
    },
    hitStupor: (t, d) => { noise(t, 0.12, 0.13, d, { filter:'bandpass', f:1800, q:3 }); osc('square', 220, t, 0.08, 0.04, d, { f2:110 }); },
    hitCharm:  (t, d) => osc('sine', 3200, t, 0.12, 0.04, d, { f2:1600 }),
    hitBolt:   (t, d) => { noise(t, 0.08, 0.22, d, { filter:'lowpass', f:900 }); osc('sine', 160, t, 0.1, 0.18, d, { f2:70 }); },
    bang: (t, d) => {
      noise(t, 0.6, 0.45, d, { filter:'lowpass', f:2600, f2:180 });
      osc('sine', 95, t, 0.4, 0.35, d, { f2:40 });
      for (let i = 0; i < 14; i++) noise(t + 0.12 + Math.random() * 0.5, 0.02, 0.05 + Math.random() * 0.1, d, { filter:'highpass', f:4000 });
    },
    bigBang: (t, d) => {
      noise(t, 1.1, 0.7, d, { filter:'lowpass', f:3000, f2:120 });
      osc('sine', 70, t, 0.9, 0.55, d, { f2:28 });
      for (let i = 0; i < 30; i++) noise(t + 0.15 + Math.random() * 0.9, 0.025, 0.05 + Math.random() * 0.12, d, { filter:'highpass', f:3500 });
    },
    patronus: (t, d) => {
      [1047, 1319, 1568, 2093, 2637].forEach((f, i) => osc('sine', f, t + i * 0.035, 1.3, 0.05, d, { a:0.02 }));
      noise(t, 0.7, 0.06, d, { filter:'highpass', f:5000, a:0.12 });
    },
    mandrake: (t, d) => {
      osc('sawtooth', 900, t, 0.6, 0.2, d, { f2:1350, glide:0.2, vib:27, vibDepth:110, filter:'bandpass', ff:2400, q:2 });
      osc('square', 1400, t + 0.02, 0.5, 0.04, d, { vib:31, vibDepth:140 });
    },
    clank: (t, d) => { bell([523, 1290, 2211, 3170], t, 0.35, 0.09, d); noise(t, 0.04, 0.12, d, { filter:'highpass', f:3000 }); },
    clang: (t, d) => { bell([880, 2160, 3410], t, 0.22, 0.07, d); noise(t, 0.03, 0.1, d, { filter:'highpass', f:4000 }); },
    place: (t, d) => { osc('sine', 150, t, 0.28, 0.4, d, { f2:45 }); noise(t, 0.3, 0.18, d, { filter:'lowpass', f:700, f2:200 }); },
    upgrade: (t, d) => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => osc('triangle', f, t + i * 0.07, 0.6, 0.1, d));
      noise(t + 0.2, 0.6, 0.04, d, { filter:'highpass', f:6000, a:0.1 });
    },
    sell: (t, d) => [1568, 1319, 1175, 988].forEach((f, i) => { osc('sine', f, t + i * 0.06, 0.18, 0.08, d); osc('sine', f * 2.7, t + i * 0.06, 0.08, 0.02, d); }),
    coin: (t, d) => { const f = 1900 + Math.random() * 400; osc('sine', f, t, 0.12, 0.045, d); osc('sine', f * 1.5, t + 0.03, 0.1, 0.03, d); },
    crit: (t, d) => { osc('sine', 2349, t, 0.25, 0.06, d); osc('sine', 3136, t + 0.05, 0.3, 0.05, d); },
    hit:  (t, d) => osc('sine', 170, t, 0.07, 0.1, d, { f2:85 }),
    slash:   (t, d) => { noise(t, 0.16, 0.2, d, { filter:'bandpass', f:1200, f2:4000, q:1.5 }); bell([1180, 2650], t + 0.08, 0.25, 0.05, d); },
    deepZap: (t, d) => { osc('sawtooth', 520, t, 0.35, 0.12, d, { f2:120, filter:'lowpass', ff:2200 }); osc('sine', 80, t, 0.3, 0.2, d, { f2:45 }); noise(t, 0.08, 0.08, d, { filter:'highpass', f:3000 }); },
    mollyZap:(t, d) => { osc('sawtooth', 900, t, 0.22, 0.1, d, { f2:300, filter:'lowpass', ff:2600 }); osc('square', 440, t, 0.1, 0.04, d, { f2:220 }); },
    screech: (t, d) => { osc('sawtooth', 1600, t, 0.45, 0.09, d, { f2:900, filter:'bandpass', ff:2200, q:2, vib:22, vibDepth:80 }); noise(t, 0.4, 0.08, d, { filter:'bandpass', f:600, f2:1800, q:1.2, a:0.05 }); },
    bow:     (t, d) => { osc('triangle', 330, t, 0.16, 0.12, d, { f2:250 }); noise(t, 0.05, 0.1, d, { filter:'highpass', f:2500 }); },
    knife:   (t, d) => noise(t, 0.09, 0.07, d, { filter:'bandpass', f:2500, f2:5000, q:3 }),
    chain:   (t, d) => { for (let i = 0; i < 6; i++) noise(t + i * 0.025, 0.03, 0.1, d, { filter:'highpass', f:2500 + i * 300 }); osc('square', 180, t, 0.15, 0.05, d, { f2:600 }); },
    hareChime:(t, d) => { osc('sine', 1568, t, 0.5, 0.035, d); osc('sine', 2349, t + 0.06, 0.5, 0.025, d); },
    // Impacts and status effects (damage types, v0.8)
    bonk:    (t, d) => { osc('triangle', 520, t, 0.2, 0.22, d, { f2:250 }); osc('sine', 1046, t, 0.14, 0.08, d, { f2:690 }); noise(t, 0.04, 0.14, d, { filter:'bandpass', f:1500, q:2 }); },
    disarm:  (t, d) => { noise(t, 0.32, 0.09, d, { filter:'bandpass', f:900, f2:3200, q:3 }); osc('sine', 2093, t + 0.05, 0.25, 0.05, d); osc('sine', 3136, t + 0.13, 0.3, 0.035, d); },
    zapHit:  (t, d) => { for (let i = 0; i < 5; i++) noise(t + i * 0.03, 0.025, 0.11, d, { filter:'highpass', f:2000 + i * 500 }); osc('sawtooth', 220, t, 0.18, 0.06, d, { f2:60, filter:'lowpass', ff:1800 }); },
    mollyBurst:(t, d) => { noise(t, 0.22, 0.16, d, { filter:'lowpass', f:2400, f2:400 }); osc('sine', 180, t, 0.18, 0.14, d, { f2:70 }); },
    claw:    (t, d) => { for (let i = 0; i < 3; i++) noise(t + i * 0.045, 0.06, 0.14, d, { filter:'bandpass', f:2600 - i * 300, f2:900, q:2 }); },
    thunk:   (t, d) => { osc('sine', 260, t, 0.07, 0.12, d, { f2:120 }); noise(t, 0.03, 0.09, d, { filter:'bandpass', f:1800, q:2 }); },
    resist:  (t, d) => { osc('triangle', 300, t, 0.1, 0.06, d, { f2:230 }); noise(t, 0.05, 0.05, d, { filter:'lowpass', f:600 }); },
    poison:  (t, d) => { for (let i = 0; i < 4; i++) osc('sine', 400 + Math.random() * 500, t + i * 0.05, 0.06, 0.035, d, { f2:900 + Math.random() * 400 }); },
    sizzle:  (t, d) => noise(t, 0.35, 0.05, d, { filter:'highpass', f:4500, a:0.03 }),
    swordRing:(t, d) => { bell([1568, 3520, 5274], t, 0.35, 0.05, d); },
    // Enemies
    whoosh: (t, d) => noise(t, 0.6, 0.12, d, { filter:'bandpass', f:300, f2:1400, q:1.5, a:0.15 }),
    rise:   (t, d) => { osc('sawtooth', 85, t, 0.8, 0.07, d, { f2:70, filter:'lowpass', ff:320, vib:6, vibDepth:6, a:0.2 }); noise(t, 0.5, 0.06, d, { filter:'lowpass', f:400 }); },
    poof:   (t, d) => { noise(t, 0.5, 0.22, d, { filter:'lowpass', f:1400, f2:200, a:0.02 }); osc('sine', 220, t, 0.3, 0.08, d, { f2:60 }); },
    growl:  (t, d) => osc('sawtooth', 190, t, 0.38, 0.12, d, { f2:85, filter:'lowpass', ff:800, vib:13, vibDepth:25 }),
    squish: (t, d) => { noise(t, 0.16, 0.16, d, { filter:'bandpass', f:700, q:2 }); osc('square', 140, t, 0.08, 0.04, d, { f2:60 }); },
    groan:  (t, d) => { osc('sawtooth', 130, t, 0.6, 0.09, d, { f2:55, filter:'lowpass', ff:450, vib:5, vibDepth:8 }); noise(t, 0.3, 0.06, d, { filter:'lowpass', f:500 }); },
    thud:   (t, d) => { osc('sine', 85, t, 0.7, 0.45, d, { f2:32 }); noise(t, 0.45, 0.2, d, { filter:'lowpass', f:350 }); osc('sawtooth', 110, t, 0.5, 0.06, d, { f2:50, filter:'lowpass', ff:400 }); },
    icy:    (t, d) => { [2637, 2093, 1568, 1175].forEach((f, i) => osc('sine', f, t + i * 0.06, 0.5, 0.045, d)); noise(t, 0.7, 0.08, d, { filter:'highpass', f:3000, f2:8000, a:0.05 }); },
    stomp:  (t, d) => { osc('sine', 60, t, 0.4, 0.5, d, { f2:28 }); noise(t, 0.22, 0.18, d, { filter:'lowpass', f:220 }); },
    stompSmall: (t, d) => { osc('sine', 75, t, 0.25, 0.22, d, { f2:35 }); noise(t, 0.15, 0.08, d, { filter:'lowpass', f:250 }); },
    apparate: (t, d) => { noise(t, 0.05, 0.6, d, { filter:'highpass', f:1500 }); osc('square', 100, t, 0.07, 0.18, d, { f2:40 }); noise(t + 0.03, 0.35, 0.1, d, { filter:'bandpass', f:900, f2:300, q:1.5 }); },
    // Bellatrix's laugh: six short formant "ha" syllables, falling in pitch
    cackle: (t, d) => {
      for (let i = 0; i < 6; i++) {
        const ti = t + i * 0.14;
        noise(ti, 0.05, 0.1, d, { filter:'bandpass', f:2600, q:1 });
        const f0 = 540 - i * 26 + Math.random() * 30;
        const v = ac.createOscillator(); v.type = 'sawtooth';
        v.frequency.setValueAtTime(f0, ti + 0.03); v.frequency.linearRampToValueAtTime(f0 * 0.84, ti + 0.13);
        const g = ac.createGain(); env(g, ti + 0.03, 0.02, 0.55, 0.12);
        [[950, 6], [1450, 7], [2600, 8]].forEach(([fq, q]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; v.connect(b); b.connect(g); });
        g.connect(d); v.start(ti + 0.03); v.stop(ti + 0.2);
      }
    },
    // Castle and battle flow
    castle: (t, d) => { osc('sine', 72, t, 0.8, 0.6, d, { f2:30 }); noise(t, 0.5, 0.3, d, { filter:'lowpass', f:600, f2:150 }); bell([880, 1320, 1980], t, 1.3, 0.05, d); },
    domeHit: (t, d) => { osc('sine', 110, t, 0.5, 0.07, d, { f2:48 }); noise(t, 0.4, 0.05, d, { filter:'lowpass', f:500 }); bell([660, 990], t, 0.9, 0.015, d); },
    horn:  (t, d) => { brass(hz('D4'), t, 0.45, 0.13, d); brass(hz('A4'), t + 0.42, 0.9, 0.13, d); brass(hz('D3'), t + 0.42, 0.9, 0.1, d); },
    bossHorn: (t, d) => {
      brass(hz('D3'), t, 1.4, 0.15, d); brass(hz('Ab3'), t + 0.1, 1.3, 0.12, d); brass(hz('D2'), t, 1.6, 0.14, d);
      timpani(hz('D2'), t, 0.5, d); timpani(hz('D2'), t + 0.5, 0.5, d); timpani(hz('D2'), t + 0.75, 0.6, d);
    },
    win:   (t, d) => { ['D4', 'F#4', 'A4'].forEach((n, i) => brass(hz(n), t + i * 0.13, 0.3, 0.11, d)); brass(hz('D5'), t + 0.39, 0.9, 0.12, d); timpani(hz('D2'), t + 0.39, 0.4, d); },
    turner: (t, d) => {
      for (let i = 0; i < 10; i++) osc('square', i % 2 ? 2400 : 1800, t + i * 0.11, 0.015, 0.05, d, { filter:'bandpass', ff:2000, q:4 });
      noise(t, 1.0, 0.1, d, { filter:'bandpass', f:3000, f2:300, q:2, a:0.7 });
    },
    transform: (t, d) => { osc('sine', 380, t, 0.35, 0.08, d, { f2:1200 }); osc('sine', 2093, t + 0.25, 0.3, 0.04, d); },
    owl: (t, d) => { osc('sine', 395, t, 0.35, 0.08, d, { f2:360, a:0.06, vib:5, vibDepth:4 }); osc('sine', 395, t + 0.5, 0.6, 0.08, d, { f2:330, a:0.08, vib:5, vibDepth:4 }); },
    cricket: (t, d) => { for (let i = 0; i < 3; i++) osc('sine', 4300 + Math.random() * 300, t + i * 0.045, 0.03, 0.012, d); },
    // Act bosses (three-act runs)
    // Fenrir Greyback's howl: a breathy rise, a long wavering sustain, then a falling tail through vowel formants
    howl: (t, d) => {
      const f0 = 290 + Math.random() * 40, end = t + 2.3;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.5, t + 0.35);
      g.gain.setValueAtTime(0.45, t + 1.5); g.gain.exponentialRampToValueAtTime(0.0001, end);
      [['triangle', 1, 0], ['sawtooth', 1, 7], ['sine', 2, -4]].forEach(([type, mul, det]) => {
        const v = ac.createOscillator(); v.type = type; v.detune.value = det;
        const f = v.frequency, b = f0 * mul;
        f.setValueAtTime(b * 0.68, t); f.linearRampToValueAtTime(b * 1.22, t + 0.4); f.linearRampToValueAtTime(b * 1.26, t + 1.15);
        f.linearRampToValueAtTime(b * 1.12, t + 1.55); f.exponentialRampToValueAtTime(b * 0.58, end);
        const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5.2; lg.gain.value = b * 0.018;
        l.connect(lg); lg.connect(f);
        const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(650, t); bp.frequency.linearRampToValueAtTime(1000, t + 0.5); bp.frequency.linearRampToValueAtTime(600, end); bp.Q.value = 2.5;
        const vg = ac.createGain(); vg.gain.value = type === 'sawtooth' ? 0.35 : type === 'sine' ? 0.25 : 1;
        v.connect(bp); bp.connect(vg); vg.connect(g);
        v.start(t); l.start(t); v.stop(end + 0.1); l.stop(end + 0.1);
      });
      g.connect(d);
      noise(t, 2.1, 0.035, d, { filter:'bandpass', f:1100, q:1.4, a:0.3 });
    },
    // Avada Kedavra: a rushing roar with a green crackle and a deep thump
    avada: (t, d) => {
      noise(t, 0.75, 0.32, d, { filter:'bandpass', f:220, f2:2600, q:1.6, a:0.12, glide:0.55 });
      osc('sawtooth', 110, t, 0.8, 0.09, d, { f2:440, filter:'lowpass', ff:600, ff2:2800, vib:18, vibDepth:30, a:0.08 });
      osc('sawtooth', 112, t, 0.8, 0.07, d, { f2:452, filter:'lowpass', ff:600, ff2:2800, a:0.08 });
      osc('sine', 95, t + 0.5, 0.7, 0.45, d, { f2:34 });
      noise(t + 0.5, 0.5, 0.22, d, { filter:'lowpass', f:1800, f2:160 });
      for (let i = 0; i < 18; i++) noise(t + 0.08 + Math.random() * 0.8, 0.015 + Math.random() * 0.02, 0.06 + Math.random() * 0.1, d, { filter:'highpass', f:3000 + Math.random() * 3000 });
    },
    // Aberforth's goat Patronus: a short bleat (fast vibrato through two vowel formants)
    goat: (t, d) => {
      for (let k = 0; k < 2; k++) {
        const t0 = t + k * 0.16, v = ac.createOscillator(); v.type = 'sawtooth';
        v.frequency.setValueAtTime(560 - k * 40, t0); v.frequency.linearRampToValueAtTime(500 - k * 40, t0 + 0.14);
        const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 22; lg.gain.value = 45; l.connect(lg); lg.connect(v.frequency);
        const g = ac.createGain(); env(g, t0, 0.015, 0.22, 0.15);
        [[800, 5], [1700, 6]].forEach(([fq, q]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; v.connect(b); b.connect(g); });
        g.connect(d); v.start(t0); l.start(t0); v.stop(t0 + 0.2); l.stop(t0 + 0.2);
      }
    },
    // The player's spells
    protego: (t, d) => {
      [784, 988, 1175, 1568, 1976].forEach((f, i) => osc('sine', f, t + i * 0.02, 1.1, 0.045, d, { a:0.03, vib:7, vibDepth:f * 0.006 }));
      osc('triangle', 392, t, 0.9, 0.05, d, { a:0.05 });
      noise(t, 0.8, 0.05, d, { filter:'highpass', f:5000, a:0.1 });
    },
    bombarda: (t, d) => {
      noise(t, 1.2, 0.75, d, { filter:'lowpass', f:3200, f2:110 });
      osc('sine', 80, t, 1, 0.6, d, { f2:26 });
      osc('square', 140, t, 0.12, 0.12, d, { f2:50 });
      for (let i = 0; i < 24; i++) noise(t + 0.12 + Math.random() * 0.9, 0.025, 0.05 + Math.random() * 0.12, d, { filter:'highpass', f:3200 });
    },
    // Nagini: a long sibilant hiss with a slight tremble
    hiss: (t, d) => {
      noise(t, 0.95, 0.13, d, { filter:'highpass', f:4200, a:0.09 });
      noise(t + 0.05, 0.8, 0.07, d, { filter:'bandpass', f:6500, f2:5200, q:2, a:0.1 });
    },

    /* ----- Level 4 ("mester") and its abilities ----- */
    masterUp: (t, d) => { // a rising arpeggio with a brass hit and a shimmer
      ['D4', 'F#4', 'A4', 'D5', 'F#5'].forEach((n, i) => { osc('triangle', hz(n), t + i * 0.07, 0.5, 0.07, d); osc('sine', hz(n) * 2, t + i * 0.07, 0.3, 0.025, d); });
      brass(hz('D4'), t + 0.36, 0.7, 0.1, d); brass(hz('A4'), t + 0.36, 0.7, 0.08, d);
      noise(t + 0.3, 0.8, 0.04, d, { filter:'highpass', f:6000, a:0.1 });
    },
    abBuy: (t, d) => { ['A5', 'E6', 'A6'].forEach((n, i) => osc('sine', hz(n), t + i * 0.05, 0.4, 0.05, d)); osc('triangle', hz('A3'), t, 0.35, 0.08, d, { f2:hz('A4') }); },
    abCast: (t, d) => { osc('sine', 660, t, 0.35, 0.06, d, { f2:1320 }); osc('triangle', 990, t + 0.05, 0.3, 0.04, d); },
    abBurst: (t, d) => { for (let i = 0; i < 5; i++) osc('sawtooth', 1300 - i * 60, t + i * 0.06, 0.12, 0.05, d, { f2:260, filter:'lowpass', ff:3000 }); },
    abReducto: (t, d) => { osc('sawtooth', 300, t, 0.3, 0.1, d, { f2:1400, filter:'lowpass', ff:2600 }); noise(t, 0.12, 0.08, d, { filter:'highpass', f:3000 }); },
    abReductoHit: (t, d) => { noise(t, 0.6, 0.4, d, { filter:'lowpass', f:2400, f2:120 }); osc('sine', 90, t, 0.5, 0.35, d, { f2:35 }); for (let i = 0; i < 8; i++) noise(t + 0.08 + Math.random() * 0.4, 0.03, 0.06, d, { filter:'highpass', f:2500 }); },
    abStag: (t, d) => { // galloping hooves under a silver chord
      for (let i = 0; i < 8; i++) noise(t + i * 0.09 + (i % 2) * 0.03, 0.04, 0.12, d, { filter:'bandpass', f:500, q:3 });
      bell([1175, 1568, 2349], t, 0.9, 0.04, d);
    },
    abGuard: (t, d) => { [784, 1175, 1568].forEach((f, i) => osc('sine', f, t + i * 0.04, 1.2, 0.035, d, { a:0.1, vib:5, vibDepth:f * 0.005 })); },
    abTriple: (t, d) => { [0, 0.12, 0.24].forEach((dt, i) => bell([1568 + i * 200, 2349 + i * 300], t + dt, 0.6, 0.04, d)); osc('sine', 392, t, 0.8, 0.06, d, { a:0.05 }); },
    abFan: (t, d) => { for (let i = 0; i < 7; i++) osc('sine', 1760 + i * 180 + Math.random() * 100, t + i * 0.035, 0.08, 0.04, d); },
    abDance: (t, d) => { ['E5', 'G#5', 'B5', 'E6', 'B5', 'G#5'].forEach((n, i) => osc('triangle', hz(n), t + i * 0.08, 0.12, 0.05, d)); },
    abBirds: (t, d) => { for (let i = 0; i < 6; i++) osc('sine', 2800 + Math.random() * 1200, t + i * 0.07, 0.07, 0.035, d, { f2:3600 + Math.random() * 1500 }); },
    abPeck: (t, d) => osc('sine', 3400, t, 0.05, 0.03, d, { f2:2600 }),
    abScream: (t, d) => { // a mature mandrake's cry: shrill, wobbling, very loud
      osc('sawtooth', 900, t, 0.9, 0.12, d, { f2:1500, filter:'bandpass', ff:1800, q:2, vib:16, vibDepth:180, a:0.04 });
      osc('square', 1300, t + 0.05, 0.8, 0.05, d, { f2:900, filter:'bandpass', ff:2400, q:3, vib:11, vibDepth:120 });
      noise(t, 0.8, 0.08, d, { filter:'bandpass', f:2600, q:1.5, a:0.05 });
    },
    abSnare: (t, d) => { for (let i = 0; i < 4; i++) osc('sawtooth', 80 + Math.random() * 40, t + i * 0.12, 0.3, 0.05, d, { f2:50, filter:'lowpass', ff:400 }); noise(t, 0.6, 0.06, d, { filter:'bandpass', f:600, f2:300, q:2 }); },
    abWillow: (t, d) => { noise(t, 0.25, 0.14, d, { filter:'bandpass', f:400, f2:1600, q:1.5 }); osc('sine', 120, t + 0.18, 0.2, 0.25, d, { f2:50 }); noise(t + 0.18, 0.1, 0.18, d, { filter:'lowpass', f:900 }); },
    abDragon: (t, d) => { osc('sawtooth', 240, t, 0.9, 0.12, d, { f2:110, filter:'lowpass', ff:900, vib:9, vibDepth:20 }); noise(t, 0.9, 0.14, d, { filter:'bandpass', f:800, f2:3000, q:1, a:0.1 }); for (let i = 0; i < 10; i++) noise(t + 0.3 + Math.random() * 0.6, 0.02, 0.06, d, { filter:'highpass', f:4000 }); },
    abSwamp: (t, d) => { for (let i = 0; i < 6; i++) osc('sine', 120 + Math.random() * 80, t + i * 0.09, 0.12, 0.08, d, { f2:260 + Math.random() * 120 }); noise(t, 0.5, 0.05, d, { filter:'lowpass', f:500 }); },
    abFinale: (t, d) => { for (let i = 0; i < 5; i++) noise(t + i * 0.07, 0.35, 0.07, d, { filter:'bandpass', f:600, f2:4200, q:2.5, a:0.04 }); },
    abPig: (t, d) => { osc('sawtooth', 520, t, 0.18, 0.08, d, { f2:380, filter:'bandpass', ff:1100, q:4, vib:30, vibDepth:40 }); },
    abPigHit: (t, d) => { // "oink"
      osc('sawtooth', 420, t, 0.22, 0.12, d, { f2:300, filter:'bandpass', ff:900, q:5, vib:28, vibDepth:35 });
      osc('sawtooth', 380, t + 0.25, 0.16, 0.09, d, { f2:280, filter:'bandpass', ff:850, q:5, vib:28, vibDepth:35 });
    },
    abBark: (t, d) => { for (let k = 0; k < 2; k++) { osc('sawtooth', 330, t + k * 0.22, 0.12, 0.14, d, { f2:180, filter:'bandpass', ff:900, q:2 }); noise(t + k * 0.22, 0.08, 0.1, d, { filter:'bandpass', f:1200, q:2 }); } },
    abBite: (t, d) => { noise(t, 0.06, 0.12, d, { filter:'bandpass', f:1500, q:2 }); osc('square', 200, t, 0.06, 0.05, d, { f2:120 }); },
    abMotor: (t, d) => { // the flying motorbike: an engine rev and a roar of fire
      osc('sawtooth', 70, t, 1.1, 0.14, d, { f2:190, filter:'lowpass', ff:700, ff2:1600, vib:30, vibDepth:12, glide:0.6 });
      osc('square', 72, t, 1.1, 0.05, d, { f2:195, filter:'lowpass', ff:500, glide:0.6 });
      noise(t + 0.3, 0.8, 0.12, d, { filter:'bandpass', f:700, f2:2600, q:1, a:0.08 });
    },
    abMarch: (t, d) => { for (let i = 0; i < 6; i++) { bell([523 + (i % 2) * 40, 1290, 2211], t + i * 0.14, 0.18, 0.04, d); osc('sine', 90, t + i * 0.14, 0.08, 0.12, d, { f2:50 }); } },
    abTeacup: (t, d) => { noise(t, 0.3, 0.14, d, { filter:'lowpass', f:1400, f2:300 }); bell([2637, 3951, 5274], t + 0.15, 0.7, 0.05, d); },
    abBoulder: (t, d) => { noise(t, 0.3, 0.1, d, { filter:'bandpass', f:300, f2:900, q:1.2 }); osc('sine', 140, t, 0.25, 0.1, d, { f2:90 }); },
    abBoulderHit: (t, d) => { osc('sine', 70, t, 0.6, 0.5, d, { f2:30 }); noise(t, 0.5, 0.3, d, { filter:'lowpass', f:700, f2:120 }); for (let i = 0; i < 6; i++) noise(t + 0.05 + Math.random() * 0.3, 0.03, 0.08, d, { filter:'bandpass', f:1800, q:2 }); },
    abTree: (t, d) => { noise(t, 0.5, 0.2, d, { filter:'bandpass', f:250, f2:1400, q:1.2, a:0.1 }); osc('sine', 60, t + 0.35, 0.4, 0.4, d, { f2:28 }); noise(t + 0.35, 0.3, 0.2, d, { filter:'lowpass', f:600 }); },
    abGoats: (t, d) => { for (let i = 0; i < 12; i++) noise(t + i * 0.07 + Math.random() * 0.03, 0.04, 0.1, d, { filter:'bandpass', f:450 + Math.random() * 200, q:3 }); bell([1047, 1568], t, 0.8, 0.035, d); },
    abBigPatronus: (t, d) => { choir(['D5', 'F#5', 'A5'], t, 1.2, 0.035, d); bell([1175, 1760, 2349, 3136], t, 1.4, 0.05, d); noise(t, 1, 0.05, d, { filter:'highpass', f:5000, a:0.2 }); },
    abRally: (t, d) => { brass(hz('G4'), t, 0.25, 0.09, d); brass(hz('C5'), t + 0.2, 0.5, 0.1, d); snare(t, 0.08, d); snare(t + 0.2, 0.08, d); },
    abSnakeSlay: (t, d) => { noise(t, 0.2, 0.2, d, { filter:'bandpass', f:1000, f2:5000, q:1.4 }); bell([1568, 2637, 3520, 5274], t + 0.12, 0.9, 0.07, d); osc('sine', 110, t + 0.12, 0.4, 0.3, d, { f2:45 }); },
    abHares: (t, d) => { for (let i = 0; i < 5; i++) osc('sine', 1568 + i * 220, t + i * 0.06, 0.4, 0.03, d); },
    abRoar: (t, d) => { // the lion hat roars
      osc('sawtooth', 110, t, 1, 0.16, d, { f2:70, filter:'lowpass', ff:700, ff2:300, vib:22, vibDepth:14, a:0.05 });
      noise(t, 1, 0.16, d, { filter:'bandpass', f:500, f2:220, q:1.2, a:0.05 });
    },
    abLynx: (t, d) => { osc('sine', 1760, t, 0.4, 0.04, d, { f2:2637 }); noise(t, 0.15, 0.05, d, { filter:'highpass', f:4000 }); },
    abStorm: (t, d) => { osc('sine', 55, t, 1.2, 0.3, d, { f2:30 }); noise(t, 1.2, 0.18, d, { filter:'lowpass', f:900, f2:150, a:0.02 }); },
    abThunder: (t, d) => { noise(t, 0.05, 0.3, d, { filter:'highpass', f:2000 }); noise(t + 0.02, 0.5, 0.2, d, { filter:'lowpass', f:1200, f2:160 }); osc('sine', 80, t, 0.4, 0.25, d, { f2:35 }); },
    abDuel: (t, d) => { for (let i = 0; i < 4; i++) osc('sawtooth', 900 - i * 50, t + i * 0.09, 0.14, 0.08, d, { f2:300, filter:'lowpass', ff:2600 }); },
    abSoap: (t, d) => { for (let i = 0; i < 8; i++) osc('sine', 900 + Math.random() * 1400, t + Math.random() * 0.5, 0.05, 0.03, d, { f2:2200 + Math.random() * 1500 }); noise(t, 0.6, 0.05, d, { filter:'highpass', f:3000, a:0.05 }); },
    abGust: (t, d) => { noise(t, 0.7, 0.2, d, { filter:'bandpass', f:300, f2:1200, q:1, a:0.15 }); noise(t + 0.15, 0.5, 0.1, d, { filter:'bandpass', f:900, f2:300, q:1.2 }); },
    abFury: (t, d) => { osc('sawtooth', 1900, t, 0.6, 0.1, d, { f2:1000, filter:'bandpass', ff:2400, q:2, vib:24, vibDepth:120 }); },
    abStars: (t, d) => { for (let i = 0; i < 3; i++) osc('sine', 2400 - i * 200, t + i * 0.12, 0.6, 0.04, d, { f2:600 }); },
    abStarHit: (t, d) => { noise(t, 0.4, 0.22, d, { filter:'lowpass', f:2000, f2:200 }); osc('sine', 120, t, 0.3, 0.2, d, { f2:45 }); bell([2093, 3136], t, 0.5, 0.03, d); },
    abArrows: (t, d) => { for (let i = 0; i < 12; i++) noise(t + i * 0.07 + Math.random() * 0.04, 0.05, 0.05, d, { filter:'bandpass', f:2500 + Math.random() * 1500, q:3 }); },
    abElves: (t, d) => { for (let i = 0; i < 5; i++) { noise(t + i * 0.05, 0.03, 0.12, d, { filter:'highpass', f:1800 }); osc('square', 600 + i * 90, t + i * 0.05, 0.05, 0.03, d, { f2:300 }); } },
    abElfPop: (t, d) => { noise(t, 0.04, 0.3, d, { filter:'highpass', f:1800 }); osc('square', 160, t, 0.05, 0.1, d, { f2:60 }); },
    // The movable hero ("Roxfort védelmezője"), Dumbledore's Army, the wave-call skull
    heroBolt: (t, d) => { osc('sine', 1320, t, 0.14, 0.06, d, { f2:660 }); osc('triangle', 990, t, 0.1, 0.05, d, { f2:1980 }); noise(t, 0.05, 0.05, d, { filter:'highpass', f:4000 }); },
    heroHit: (t, d) => { noise(t, 0.08, 0.14, d, { filter:'bandpass', f:2200, q:2 }); bell([1760, 2637], t, 0.18, 0.03, d); },
    heroMove: (t, d) => { osc('triangle', hz('E5'), t, 0.09, 0.06, d); osc('triangle', hz('B5'), t + 0.07, 0.12, 0.06, d); },
    heroSelect: (t, d) => { osc('sine', hz('G5'), t, 0.12, 0.06, d); osc('sine', hz('D6'), t + 0.05, 0.16, 0.05, d); },
    heroLevel: (t, d) => { ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => { brass(hz(n), t + i * 0.09, 0.28, 0.07, d); }); bell([2093, 3136, 4186], t + 0.36, 1, 0.05, d); },
    heroDie: (t, d) => { ['A4', 'F4', 'D4'].forEach((n, i) => osc('triangle', hz(n), t + i * 0.16, 0.4, 0.07, d)); noise(t, 0.6, 0.06, d, { filter:'lowpass', f:900, f2:200 }); },
    heroRespawn: (t, d) => { ['D5', 'F#5', 'A5', 'D6'].forEach((n, i) => osc('sine', hz(n), t + i * 0.07, 0.6, 0.045, d)); noise(t, 0.6, 0.04, d, { filter:'highpass', f:5000, a:0.2 }); },
    confringo: (t, d) => { osc('sawtooth', 700, t, 0.12, 0.08, d, { f2:200, filter:'lowpass', ff:2400 }); noise(t + 0.1, 0.7, 0.42, d, { filter:'lowpass', f:2600, f2:140 }); osc('sine', 75, t + 0.1, 0.6, 0.45, d, { f2:30 }); },
    arresto: (t, d) => { [1568, 1175, 880, 659].forEach((f, i) => osc('sine', f, t + i * 0.09, 0.7, 0.045, d, { vib:4, vibDepth:f * 0.01 })); osc('sine', 220, t, 1.1, 0.06, d, { f2:110, a:0.1 }); },
    incarcerous: (t, d) => { for (let i = 0; i < 5; i++) noise(t + i * 0.06, 0.08, 0.1, d, { filter:'bandpass', f:900 + i * 150, f2:400, q:3 }); osc('triangle', 180, t + 0.3, 0.2, 0.08, d, { f2:120 }); },
    daCall: (t, d) => { bell([1568, 2349, 3136], t, 0.6, 0.05, d); ['G4', 'C5', 'E5'].forEach((n, i) => brass(hz(n), t + 0.08 + i * 0.06, 0.35, 0.06, d)); noise(t, 0.4, 0.07, d, { filter:'bandpass', f:600, f2:2400, q:1.5, a:0.05 }); },
    skull: (t, d) => { osc('sawtooth', 110, t, 0.35, 0.08, d, { f2:70, filter:'lowpass', ff:600 }); bell([440, 660], t, 0.4, 0.04, d); },
    word: (t, d) => { osc('square', 520 + Math.random() * 120, t, 0.06, 0.035, d, { f2:900, filter:'lowpass', ff:2400 }); },
    pause: (t, d) => { osc('sine', 660, t, 0.1, 0.05, d); osc('sine', 440, t + 0.06, 0.12, 0.05, d); },
    bossIntro: (t, d) => { // a deep boom and a dissonant swell
      osc('sine', 48, t, 1.6, 0.5, d, { f2:30 }); noise(t, 1.2, 0.2, d, { filter:'lowpass', f:400, f2:80 });
      ['D3', 'Eb3', 'A3'].forEach(n => osc('sawtooth', hz(n), t + 0.1, 1.4, 0.04, d, { filter:'lowpass', ff:600, ff2:1400, a:0.3 }));
    },
    eliteIntro: (t, d) => { osc('sine', 60, t, 0.9, 0.35, d, { f2:34 }); osc('sawtooth', hz('D3'), t, 0.8, 0.04, d, { filter:'lowpass', ff:700, a:0.2 }); },
    // v1.4 (SPEC-v14.md): telegraphs, parry, boss phases, early wave call, group synergies, new enemy card
    telegraph: (t, d) => { // a short rising warning: a filtered saw sweep under two quick ticks
      osc('sawtooth', 330, t, 0.42, 0.07, d, { f2:990, filter:'bandpass', ff:900, ff2:2600, q:3, a:0.04 });
      osc('sine', hz('A5'), t + 0.02, 0.07, 0.05, d); osc('sine', hz('E6'), t + 0.2, 0.09, 0.05, d);
    },
    parry: (t, d) => { // Protego blocks a curse: a bright shield chime over a dull deflected thud
      noise(t, 0.05, 0.16, d, { filter:'highpass', f:2600 });
      bell([1319, 1976, 2637, 3951], t, 0.7, 0.07, d);
      osc('sine', 180, t, 0.18, 0.12, d, { f2:90 });
      osc('triangle', 2093, t + 0.04, 0.35, 0.03, d, { f2:2793 });
    },
    phase: (t, d) => { // boss phase change: a heavy boom, a dissonant brass stab and a low rising swell
      osc('sine', 52, t, 1.3, 0.5, d, { f2:28 }); noise(t, 0.9, 0.22, d, { filter:'lowpass', f:600, f2:90 });
      brass(hz('D3'), t + 0.04, 0.5, 0.09, d); brass(hz('Ab3'), t + 0.04, 0.5, 0.07, d);
      osc('sawtooth', hz('D2'), t + 0.2, 1.1, 0.06, d, { f2:hz('A2'), filter:'lowpass', ff:400, ff2:1500, a:0.4 });
      timpani(hz('D2'), t + 0.55, 0.3, d);
    },
    earlyCall: (t, d) => { // wave called early: a quick bugle pair and a coin glint
      brass(hz('G4'), t, 0.14, 0.08, d); brass(hz('D5'), t + 0.12, 0.3, 0.09, d);
      osc('sine', 2093, t + 0.14, 0.18, 0.04, d); osc('sine', 3136, t + 0.18, 0.2, 0.03, d);
    },
    synergy: (t, d) => { // a group becomes active: a warm rising triad and a shimmer
      ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => celesta(hz(n), t + i * 0.07, 0.6, 0.04, d));
      osc('triangle', hz('C4'), t, 0.6, 0.05, d, { a:0.05 });
      noise(t + 0.2, 0.5, 0.03, d, { filter:'highpass', f:5000, a:0.1 });
    },
    newEnemy: (t, d) => { // soft chime
      osc('sine', hz('E5'), t, 0.5, 0.045, d); osc('sine', hz('B5'), t + 0.09, 0.6, 0.04, d);
      osc('sine', hz('E6'), t + 0.09, 0.3, 0.012, d);
    },
  };
  // Minimum gap between two plays of the same sound (prevents a wall of noise with many towers)
  const LIMIT = { knife:0.05, bow:0.08, hareChime:0.6, slash:0.06, coin:0.05, hit:0.03, charm:0.05, stupor:0.04, clang:0.25, stomp:0.15, stompSmall:0.2, whoosh:0.15, rise:0.3, domeHit:0.3, crit:0.1, growl:0.08, squish:0.06, poof:0.06,
    bonk:0.1, disarm:0.15, zapHit:0.06, mollyBurst:0.06, claw:0.2, thunk:0.05, resist:0.25, poison:0.4, sizzle:0.3, swordRing:0.12,
    howl:1.5, avada:0.3, hiss:1.2, goat:0.5, protego:0.3, bombarda:0.15,
    // level-4 abilities: each cast sound at most every 0.25-0.6 s, impacts more often
    masterUp:0.3, abBuy:0.1, abCast:0.25, abBurst:0.3, abReducto:0.3, abReductoHit:0.2, abStag:0.6, abGuard:0.5, abTriple:0.4, abFan:0.3, abDance:0.5,
    abBirds:0.4, abPeck:0.06, abScream:0.6, abSnare:0.4, abWillow:0.2, abDragon:0.6, abSwamp:0.5, abFinale:0.4, abPig:0.3, abPigHit:0.3, abBark:0.5, abBite:0.2,
    abMotor:0.8, abMarch:0.6, abTeacup:0.3, abBoulder:0.3, abBoulderHit:0.2, abTree:0.4, abGoats:0.6, abBigPatronus:0.6, abRally:0.5, abSnakeSlay:0.3,
    abHares:0.4, abRoar:0.6, abLynx:0.3, abStorm:0.6, abThunder:0.08, abDuel:0.3, abSoap:0.5, abGust:0.4, abFury:0.4, abStars:0.4, abStarHit:0.12,
    abArrows:0.5, abElves:0.5, abElfPop:0.15, bossIntro:1, eliteIntro:1,
    heroBolt:0.15, heroHit:0.12, heroMove:0.15, heroSelect:0.15, heroLevel:0.5, heroDie:1, heroRespawn:1, confringo:0.3, arresto:0.5, incarcerous:0.5, daCall:0.5, skull:0.3, word:0.2, pause:0.1,
    telegraph:0.25, parry:0.2, phase:1, earlyCall:0.4, synergy:0.5, newEnemy:0.6 };
  const WET = { patronus:0.6, upgrade:0.4, castle:0.5, domeHit:0.7, owl:0.8, horn:0.45, bossHorn:0.5, win:0.4, cackle:0.35, bigBang:0.4, bang:0.25, icy:0.5, mandrake:0.3, clank:0.3,
    howl:0.75, avada:0.5, hiss:0.2, goat:0.5, protego:0.6, bombarda:0.4,
    masterUp:0.5, abBuy:0.4, abStag:0.5, abGuard:0.6, abTriple:0.6, abBigPatronus:0.7, abHares:0.5, abScream:0.4, abRoar:0.4, abStorm:0.5, abThunder:0.4,
    abSnakeSlay:0.4, abTeacup:0.4, bossIntro:0.6, eliteIntro:0.5, abRally:0.4, heroLevel:0.5, heroRespawn:0.6, confringo:0.4, arresto:0.6, daCall:0.45,
    parry:0.5, phase:0.6, synergy:0.5, newEnemy:0.5, earlyCall:0.3 };

  function sfx(name, o) {
    o = o || {};
    if (!ac || settings.muted || !SFX[name]) return;
    const now = ac.currentTime, gap = LIMIT[name] == null ? 0.03 : LIMIT[name];
    if (lastPlayed[name] && now - lastPlayed[name] < gap) return;
    lastPlayed[name] = now;
    const pan = o.x != null ? Math.max(-0.75, Math.min(0.75, ((o.x / 960) * 2 - 1) * 0.75)) : 0;
    const d = out(sfxBus, pan, WET[name] == null ? 0.15 : WET[name]);
    d.gain.value = o.vol == null ? 1 : o.vol;
    SFX[name](now + 0.005, d, o);
  }

  /* ---------- Instruments ---------- */
  function brass(f, t, dur, vol, d) {
    [-6, 6].forEach(det => {
      const v = ac.createOscillator(); v.type = 'sawtooth'; v.frequency.value = f; v.detune.value = det;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.2;
      lp.frequency.setValueAtTime(350, t); lp.frequency.linearRampToValueAtTime(2400, t + 0.07); lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.06);
      g.gain.setValueAtTime(vol * 0.85, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
      v.connect(lp); lp.connect(g); g.connect(d); v.start(t); v.stop(t + dur + 0.2);
    });
  }
  function timpani(f, t, vol, d) {
    osc('sine', f * 1.1, t, 0.9, vol, d, { f2:f * 0.92, glide:0.15 });
    noise(t, 0.12, vol * 0.4, d, { filter:'lowpass', f:500 });
  }
  function snare(t, vol, d) { noise(t, 0.16, vol, d, { filter:'bandpass', f:1900, q:0.8 }); osc('triangle', 190, t, 0.06, vol * 0.6, d, { f2:140 }); }
  function celesta(f, t, dur, vol, d) {
    osc('sine', f, t, Math.max(1.2, dur), vol, d, { a:0.003 });
    osc('sine', f * 4, t, 0.25, vol * 0.35, d, { a:0.002 });
    osc('triangle', f * 2, t, 0.6, vol * 0.18, d, { a:0.002 });
  }
  function harp(f, t, vol, d) { osc('triangle', f, t, 1.1, vol, d, { a:0.002 }); osc('sine', f * 2, t, 0.5, vol * 0.3, d, { a:0.002 }); }
  function flute(f, t, dur, vol, d) { osc('sine', f, t, dur, vol, d, { a:0.08, vib:5, vibDepth:f * 0.006 }); noise(t, Math.min(0.15, dur), vol * 0.15, d, { filter:'bandpass', f:f * 2, q:3 }); }
  function pad(notes, t, dur, vol, d) {
    notes.forEach(n => [-8, 8].forEach(det => {
      const v = ac.createOscillator(); v.type = 'sawtooth'; v.frequency.value = hz(n); v.detune.value = det;
      const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 900;
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + Math.min(0.7, dur * 0.4));
      g.gain.setValueAtTime(vol, t + dur * 0.75); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.6);
      v.connect(lp); lp.connect(g); g.connect(d); v.start(t); v.stop(t + dur + 0.7);
    }));
  }
  function choir(notes, t, dur, vol, d) {
    notes.forEach(n => {
      const v = ac.createOscillator(); v.type = 'sawtooth'; v.frequency.value = hz(n);
      const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5; lg.gain.value = hz(n) * 0.008; l.connect(lg); lg.connect(v.frequency);
      const g = ac.createGain();
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.5);
      g.gain.setValueAtTime(vol, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.5);
      [[700, 5], [1150, 6]].forEach(([fq, q]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; v.connect(b); b.connect(g); });
      g.connect(d); v.start(t); l.start(t); v.stop(t + dur + 0.6); l.stop(t + dur + 0.6);
    });
  }
  function strum(root, third, t, vol, d) { // short string stab used by the battle ostinato
    osc('sawtooth', hz(root), t, 0.2, vol, d, { filter:'lowpass', ff:1300, a:0.01 });
    osc('sawtooth', hz(root) * 1.004, t, 0.2, vol * 0.6, d, { filter:'lowpass', ff:1300, a:0.01 });
  }

  /* ---------- Music (original compositions) ---------- */
  // Title waltz in A minor, 3/4. Each bar: melody [note, beats] and chord.
  const TITLE_MEL = [
    [['A4', 2], ['C5', 1]], [['E5', 2], ['D5', 1]], [['C5', 1], ['B4', 1], ['A4', 1]], [['G#4', 3]],
    [['A4', 2], ['C5', 1]], [['F5', 2], ['E5', 1]], [['D5', 1], ['C5', 1], ['B4', 1]], [['E5', 3]],
    [['F5', 2], ['E5', 1]], [['D5', 2], ['C5', 1]], [['B4', 1], ['C5', 1], ['D5', 1]], [['E5', 2], ['A4', 1]],
    [['C5', 1], ['B4', 1], ['A4', 1]], [['G#4', 1], ['A4', 1], ['B4', 1]], [['A4', 3]], [],
  ];
  const TITLE_CH = [
    ['A2', 'A3', 'C4', 'E4'], ['A2', 'A3', 'C4', 'E4'], ['F2', 'F3', 'A3', 'C4'], ['E2', 'E3', 'G#3', 'B3'],
    ['A2', 'A3', 'C4', 'E4'], ['D2', 'D3', 'F3', 'A3'], ['G2', 'G3', 'B3', 'D4'], ['E2', 'E3', 'G#3', 'B3'],
    ['F2', 'F3', 'A3', 'C4'], ['D2', 'D3', 'F3', 'A3'], ['E2', 'E3', 'G#3', 'B3'], ['A2', 'A3', 'C4', 'E4'],
    ['F2', 'F3', 'A3', 'C4'], ['E2', 'E3', 'G#3', 'B3'], ['A2', 'A3', 'C4', 'E4'], ['A2', 'A3', 'C4', 'E4'],
  ];
  // Battle: D minor, 4/4, i - VI - VII - V with a driving string ostinato.
  const BATTLE_CH = [['D3', 3, ['D4', 'F4', 'A4']], ['Bb2', 4, ['D4', 'F4', 'Bb4']], ['C3', 4, ['C4', 'E4', 'G4']], ['A2', 4, ['C#4', 'E4', 'A4']]];
  const BATTLE_MEL = [
    [['D5', 2], ['F5', 1], ['E5', 1]], [['D5', 2], ['C5', 1], ['Bb4', 1]], [['C5', 1], ['D5', 1], ['E5', 1], ['G5', 1]], [['A5', 3], [null, 1]],
    [['F5', 2], ['E5', 1], ['D5', 1]], [['F5', 1], ['G5', 1], ['F5', 1], ['D5', 1]], [['E5', 2], ['C5', 2]], [['C#5', 2], ['E5', 2]],
  ];
  // Boss: D phrygian colour (Eb), faster, with choir.
  const BOSS_CH = [['D3', 3, ['D4', 'F4', 'A4']], ['Eb3', 4, ['Eb4', 'G4', 'Bb4']], ['D3', 3, ['D4', 'F4', 'A4']], ['A2', 4, ['C#4', 'E4', 'A4']]];
  const BOSS_MEL = [[['D4', 1], ['A4', 1], ['Ab4', 2]], [['G4', 2], ['F4', 1], ['Eb4', 1]], [['D4', 1], ['F4', 1], ['A4', 1], ['D5', 1]], [['C#5', 4]]];

  // Finale (Voldemort): C minor, slow and heavy; i - VI - #iv dim - V. Low brass, choir, heartbeat timpani, a tolling bell.
  const FIN_CH = [['C2', 'C3', ['C4', 'Eb4', 'G4']], ['Ab1', 'Ab2', ['C4', 'Eb4', 'Ab4']], ['F#2', 'F#2', ['F#3', 'A3', 'C4']], ['G1', 'G2', ['B3', 'D4', 'F4']]];
  const FIN_BRASS = [[['C3', 2], ['Eb3', 1], ['D3', 1]], [['C3', 2], ['G2', 2]], [['F#2', 2], ['A2', 1], ['C3', 1]], [['B2', 3], [null, 1]],
    [['C3', 1], ['D3', 1], ['Eb3', 2]], [['F3', 2], ['Eb3', 1], ['C3', 1]], [['A2', 2], ['C3', 1], ['Eb3', 1]], [['D3', 2], ['B2', 2]]];
  const FIN_CHOIR = [[['G4', 4]], [['Ab4', 4]], [['A4', 2], ['C5', 2]], [['B4', 4]], [['C5', 2], ['Eb5', 2]], [['D5', 2], ['C5', 2]], [['Eb5', 4]], [['D5', 2], ['B4', 2]]];

  const TRACKS = {
    title: { bpm:84, beats:3, bar(i, t, spb, d) {
      const k = i % 16, ch = TITLE_CH[k], round = Math.floor(i / 16) % 2;
      harp(hz(ch[0]), t, 0.14, d);
      harp(hz(ch[2]), t + spb, 0.07, d); harp(hz(ch[3]), t + spb, 0.06, d);
      harp(hz(ch[2]), t + spb * 2, 0.06, d); harp(hz(ch[3]), t + spb * 2, 0.05, d);
      if (k % 2 === 0) pad(ch.slice(1), t, spb * 6, 0.016, d);
      let bt = 0;
      for (const [n, b] of TITLE_MEL[k]) {
        if (round === 0) celesta(hz(n), t + bt * spb, b * spb, 0.09, d);
        else flute(hz(n) / 2, t + bt * spb, b * spb * 0.95, 0.07, d);
        bt += b;
      }
    } },
    map: { bpm:72, beats:3, bar(i, t, spb, d) {
      const k = i % 16, ch = TITLE_CH[k];
      harp(hz(ch[0]), t, 0.12, d);
      [1, 2, 3, 2, 3, 1].forEach((ci, j) => harp(hz(ch[ci]) * 2, t + j * spb / 2, 0.035, d));
      if (k % 4 === 0) pad(ch.slice(1), t, spb * 12, 0.013, d);
      if (Math.floor(i / 16) % 2 === 1) { let bt = 0; for (const [n, b] of TITLE_MEL[k]) { celesta(hz(n), t + bt * spb, b * spb, 0.05, d); bt += b; } }
    } },
    battle: { bpm:112, beats:4, bar(i, t, spb, d, inten) {
      const [root, third, chord] = BATTLE_CH[i % 4], r = midi(root);
      const pat = [0, 0, 7, 0, third, 0, 7, 12];
      const ov = inten === 0 ? 0.035 : 0.05;
      pat.forEach((off, j) => strum(r + off, third, t + j * spb / 2, ov * (j % 2 ? 0.7 : 1), d));
      pad(chord, t, spb * 4, inten === 0 ? 0.012 : 0.017, d);
      timpani(hz(r - 12), t, inten === 0 ? 0.18 : 0.3, d);
      if (inten >= 1) {
        timpani(hz(r - 12), t + spb * 2, 0.22, d);
        snare(t + spb, 0.05, d); snare(t + spb * 3, 0.05, d);
        if (i % 4 === 3) { snare(t + spb * 3.5, 0.06, d); snare(t + spb * 3.75, 0.07, d); }
      }
      if (inten >= 2) {
        for (let j = 0; j < 16; j++) osc('sawtooth', hz(chord[2]) * 2, t + j * spb / 4, 0.09, 0.012, d, { filter:'lowpass', ff:3000 });
        choir(chord, t, spb * 4, 0.04, d);
      }
      const cyc = Math.floor(i / 8) % 2;
      if (inten >= 1 && (cyc === 1 || inten >= 2)) {
        let bt = 0; for (const [n, b] of BATTLE_MEL[i % 8]) { if (n) brass(hz(n), t + bt * spb, b * spb * 0.9, 0.07, d); bt += b; }
      }
    } },
    boss: { bpm:124, beats:4, bar(i, t, spb, d, inten) {
      const [root, third, chord] = BOSS_CH[i % 4], r = midi(root);
      for (let j = 0; j < 8; j++) strum(r + [0, 12, 0, 7, 0, 12, 0, 8][j], third, t + j * spb / 2, 0.05, d);
      choir(chord, t, spb * 4, 0.05, d);
      pad([chord[0]], t, spb * 4, 0.02, d);
      timpani(hz(r - 12), t, 0.35, d); timpani(hz(r - 12), t + spb * 2, 0.3, d);
      snare(t + spb, 0.06, d); snare(t + spb * 3, 0.06, d);
      if (i % 4 === 3) for (let j = 0; j < 4; j++) timpani(hz(r - 12), t + spb * (2 + j * 0.5), 0.25, d);
      if (i % 8 >= 4 || inten >= 2) { let bt = 0; for (const [n, b] of BOSS_MEL[i % 4]) { brass(hz(n), t + bt * spb, b * spb * 0.9, 0.08, d); bt += b; } }
    } },
    finale: { bpm:72, beats:4, bar(i, t, spb, d, inten) {
      const k = i % 4, [bass, tim, chord] = FIN_CH[k];
      brass(hz(bass), t, spb * 3.8, 0.06, d); brass(hz(bass) * 2, t, spb * 3.8, 0.045, d);
      choir(chord, t, spb * 4, 0.04, d);
      pad([chord[0]], t, spb * 4, 0.014, d);
      // Heartbeat: lub-dub on beats 1 and 3
      const tf = hz(tim);
      timpani(tf, t, 0.34, d); timpani(tf, t + spb * 0.38, 0.22, d);
      timpani(tf, t + spb * 2, 0.3, d); timpani(tf, t + spb * 2.38, 0.2, d);
      if (k === 0) bell([hz('C3'), hz('C3') * 2.76, hz('C3') * 5.4], t, 3, 0.05, d); // a distant tolling bell
      if (i >= 4 || inten >= 1) { let bt = 0; for (const [n, b] of FIN_BRASS[i % 8]) { if (n) { brass(hz(n), t + bt * spb, b * spb * 0.92, 0.085, d); brass(hz(n) / 2, t + bt * spb, b * spb * 0.92, 0.05, d); } bt += b; } }
      if (inten >= 1) for (let j = 0; j < 16; j++) osc('sawtooth', hz(chord[1]) * (j % 2 ? 1 : 1.0595), t + j * spb / 4, 0.1, 0.01, d, { filter:'lowpass', ff:1800 });
      if (inten >= 2 || i % 16 >= 8) { let bt = 0; for (const [n, b] of FIN_CHOIR[i % 8]) { choir([n], t + bt * spb, b * spb * 0.95, 0.05, d); bt += b; } }
      if (inten >= 2 && k === 3) { snare(t + spb * 3, 0.06, d); snare(t + spb * 3.5, 0.07, d); timpani(tf, t + spb * 3.75, 0.3, d); }
    } },
    victory: { bpm:96, beats:4, once:true, bar(i, t, spb, d) {
      if (i === 0) {
        ['D4', 'F#4', 'A4'].forEach((n, j) => brass(hz(n), t + j * spb * 0.5, spb * 0.45, 0.1, d));
        brass(hz('D5'), t + spb * 1.5, spb * 2.5, 0.11, d); brass(hz('A4'), t + spb * 1.5, spb * 2.5, 0.08, d); brass(hz('F#4'), t + spb * 1.5, spb * 2.5, 0.07, d);
        timpani(hz('D2'), t + spb * 1.5, 0.4, d);
        [1175, 1480, 1760, 2349].forEach((f, j) => celesta(f, t + spb * (2 + j * 0.25), 1, 0.05, d));
      } else if (i === 1) {
        pad(['D4', 'F#4', 'A4'], t, spb * 4, 0.02, d);
        ['A4', 'B4', 'C#5', 'D5'].forEach((n, j) => celesta(hz(n), t + j * spb, spb, 0.07, d));
      }
    } },
    defeat: { bpm:60, beats:4, once:true, bar(i, t, spb, d) {
      if (i === 0) { pad(['D3', 'F3', 'A3'], t, spb * 4, 0.02, d); [['A4', 1], ['F4', 1], ['D4', 1], ['C#4', 1]].forEach(([n], j) => celesta(hz(n), t + j * spb, spb, 0.07, d)); }
      else if (i === 1) { pad(['Bb2', 'D3', 'F3'], t, spb * 2, 0.018, d); pad(['A2', 'C#3', 'E3'], t + spb * 2, spb * 2, 0.018, d); celesta(hz('D4'), t + spb * 2, spb * 2, 0.07, d); }
    } },
  };

  let track = null, trackName = null, trackGain = null, barIdx = 0, nextBar = 0, intensity = 0;
  function music(name) {
    if (name === trackName) return;
    trackName = name;
    if (!ac) return; // started on the first user gesture
    startTrack();
  }
  function startTrack() {
    if (trackGain) { const old = trackGain; old.gain.setTargetAtTime(0.0001, ac.currentTime, 0.4); setTimeout(() => old.disconnect(), 2500); }
    track = trackName ? TRACKS[trackName] : null;
    trackGain = ac.createGain(); trackGain.gain.value = 1; trackGain.connect(musicBus);
    const s = ac.createGain(); s.gain.value = 0.5; trackGain.connect(s); s.connect(revSend);
    barIdx = 0; nextBar = ac.currentTime + 0.15;
    if (trackName === 'victory') setTimeout(() => { if (trackName === 'victory') { trackName = null; music('title'); } }, 6500);
  }
  function setIntensity(v) { intensity = v; }

  /* ---------- Ambience: crickets, owls and the dementor chill ---------- */
  function makeDrone() {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 3;
    const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 0.3; lg.gain.value = 220; l.connect(lg); lg.connect(f.frequency);
    const lo = ac.createOscillator(); lo.type = 'sine'; lo.frequency.value = 55;
    const lgain = ac.createGain(); lgain.gain.value = 0.25;
    droneGain = ac.createGain(); droneGain.gain.value = 0;
    s.connect(f); f.connect(droneGain); lo.connect(lgain); lgain.connect(droneGain);
    droneGain.connect(sfxBus);
    const send = ac.createGain(); send.gain.value = 0.6; droneGain.connect(send); send.connect(revSend);
    s.start(); l.start(); lo.start();
  }
  function setDementors(n) { if (droneGain) droneGain.gain.setTargetAtTime(Math.min(1, n * 0.35) * 0.16, ac.currentTime, 0.6); }
  function setAmbience(on) { cricketsOn = on; if (!on) setDementors(0); }

  function tick() {
    if (!ac) return;
    const now = ac.currentTime;
    if (track && trackName && !track.done) {
      while (nextBar < now + 0.25) {
        const spb = 60 / track.bpm;
        track.bar(barIdx, nextBar, spb, trackGain, intensity);
        nextBar += spb * track.beats; barIdx++;
        if (track.once && barIdx >= 2) { track = null; break; }
      }
    }
    if (cricketsOn && !settings.muted) {
      if (now > nextCricket) { nextCricket = now + 0.3 + Math.random() * 0.9; sfx('cricket', { x:Math.random() * 960, vol:0.7 }); }
      if (now > nextOwl) { if (nextOwl) sfx('owl', { x:Math.random() < 0.5 ? 60 : 900 }); nextOwl = now + 14 + Math.random() * 18; }
    }
  }

  /* ---------- Settings API ---------- */
  function setVolume(kind, v) { settings[kind] = Math.max(0, Math.min(1, v)); save(); applyVolumes(); }
  function toggleMute() { settings.muted = !settings.muted; save(); applyVolumes(); return settings.muted; }

  // Start the requested music as soon as the context exists.
  window.addEventListener('pointerdown', () => { if (ac && trackName && !trackGain) startTrack(); });
  window.addEventListener('keydown', () => { if (ac && trackName && !trackGain) startTrack(); });

  return { sfx, music, setIntensity, setDementors, setAmbience, setVolume, toggleMute, settings };
})();
