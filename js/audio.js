'use strict';
/*
 * Procedural audio for "Roxfort védelmében".
 * Every sound effect, the ambience and the music are synthesised with the Web Audio API at run time: no audio files,
 * no samples, no libraries. All melodies are original compositions written for this game.
 *
 * Graph:  sound/track gains -> sfxIn / duck -> sfxBus (+ bus compressor) / musicBus -> master (mute)
 *         -> glue compressor -> brick-wall limiter -> destination.
 *         One shared convolution reverb (generated impulse) fed by a music send and the per-sound SFX sends.
 * Mixing: per-name minimum gap, per-name voice cap, a global voice cap with priority stealing, light random pitch
 *         and gain variation, stereo pan by x and music ducking under the big hits.
 * Music:  bar-by-bar scheduling ahead on the AudioContext clock (40 ms timer, 0.3 s look-ahead). Battle tracks are
 *         themed per chapter / map and adaptive: layers are added with the wave progress and the danger level, and a
 *         boss layer takes over while a boss is on the field.
 */
const AUDIO = (() => {
  const KEY = 'roxfort-vedelem-audio';
  // window.AUDIO_STORE lets a test page keep the settings in memory (no localStorage writes)
  const store = (() => { try { return window.AUDIO_STORE || window.localStorage; } catch (e) { return null; } })();
  const settings = { music:0.55, sfx:0.8, muted:false };
  try { Object.assign(settings, JSON.parse((store && store.getItem(KEY)) || '{}')); } catch (e) { /* storage unavailable */ }
  function save() { try { if (store) store.setItem(KEY, JSON.stringify(settings)); } catch (e) { /* ignore */ } }

  let ac = null, N = null, noiseBuf = null, offline = false;
  let droneGain = null, ambOn = false, ambKind = 'out', nextCricket = 0, nextOwl = 0, nextDrip = 0;
  let lastPlayed = Object.create(null);
  let PV = 1; // pitch factor of the sound being built (random variation); always 1 for music
  const NOOPT = Object.freeze({});
  const stats = { played:0, dropped:0, stolen:0, gapped:0 };

  /* ---------- Context and the master chain ---------- */
  function ensure() {
    if (ac) { if (ac.state !== 'running' && ac.state !== 'closed' && !document.hidden) ac.resume().catch(() => { /* ignore */ }); return true; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    // 'playback' buffers more (about 40-80 ms instead of 10): a busy frame no longer starves the audio thread (dropouts,
    // jammed sounds). 48 kHz: on a 96 kHz device the synthesis would otherwise cost twice as much; the browser resamples.
    const tryAC = o => { try { return new AC(o); } catch (e) { return null; } };
    const ao = window.AUDIO_OPTS; // test override (tools/audio-soak.html): { latencyHint, sampleRate }
    ac = (ao && tryAC(ao)) || tryAC({ latencyHint:'playback', sampleRate:48000 }) || tryAC({ latencyHint:'playback' }) || new AC();
    build(ac);
    // iOS/Safari unlock: start one silent buffer inside the user gesture
    try { const s = ac.createBufferSource(); s.buffer = ac.createBuffer(1, 1, ac.sampleRate); s.connect(ac.destination); s.start(0); } catch (e) { /* ignore */ }
    makeDrone();
    applyVolumes();
    try { ac.addEventListener('statechange', () => setTimeout(heal, 50)); } catch (e) { /* old browsers: tick() heals */ }
    setInterval(tick, 40);
    if (trackName) startTrack();
    return true;
  }
  ['pointerdown', 'keydown', 'touchstart'].forEach(ev => window.addEventListener(ev, ensure, { passive:true }));
  // A hidden tab: suspend the clock (the scheduled music simply continues after the resume, no gap and no burst)
  document.addEventListener('visibilitychange', () => {
    if (!ac) return;
    try { (document.hidden ? ac.suspend() : ac.resume()).catch(() => { /* heal() retries */ }); } catch (e) { /* ignore */ }
  });
  // Self-healing: a quick hide/show (window switch, a phone notification) can let the suspend() land after the
  // resume(), and the OS can interrupt the output; both used to leave the game silent until the next click.
  // Any non-running state while the page is visible is resumed (a page that was clicked once may resume without a gesture).
  let lastHeal = 0;
  function heal() {
    if (!ac || offline || document.hidden || ac.state === 'running' || ac.state === 'closed') return;
    const w = performance.now();
    if (w - lastHeal < 400) return;
    lastHeal = w; stats.healed = (stats.healed || 0) + 1;
    try { ac.resume().catch(() => { /* needs a gesture: ensure() on the next input */ }); } catch (e) { /* ignore */ }
  }

  function comp(thr, knee, ratio, att, rel) {
    const c = ac.createDynamicsCompressor();
    c.threshold.value = thr; c.knee.value = knee; c.ratio.value = ratio; c.attack.value = att; c.release.value = rel;
    return c;
  }
  // Builds the bus graph on a context (the live one, or an OfflineAudioContext for the level tests)
  function build(ctx) {
    ac = ctx;
    noiseBuf = makeNoise();
    const n = {};
    n.limiter = comp(-1.5, 0, 20, 0.001, 0.09);       // brick wall: nothing above about -1 dBFS reaches the output
    n.limiter.connect(ac.destination);
    n.glue = comp(-12, 8, 2.5, 0.008, 0.25);           // gentle glue for music + sfx together
    n.glue.connect(n.limiter);
    n.master = ac.createGain(); n.master.connect(n.glue);
    n.musicBus = ac.createGain(); n.musicBus.connect(n.master);
    n.duck = ac.createGain(); n.duck.connect(n.musicBus);
    n.sfxComp = comp(-20, 10, 4, 0.003, 0.16);         // tames a pile of simultaneous hits before the mix
    n.sfxComp.connect(n.master);
    n.sfxBus = ac.createGain(); n.sfxBus.connect(n.sfxComp);
    n.sfxIn = n.sfxBus;
    n.reverb = ac.createConvolver(); n.reverb.buffer = impulse(2.3, 2.6);
    n.revOut = ac.createGain(); n.revOut.gain.value = 0.55; n.reverb.connect(n.revOut); n.revOut.connect(n.master);
    n.musicSend = ac.createGain(); n.musicSend.gain.value = 0.35; n.musicBus.connect(n.musicSend); n.musicSend.connect(n.reverb);
    n.sfxVerb = ac.createGain(); n.sfxVerb.connect(n.reverb);   // the per-sound sends; its gain follows the sfx volume
    N = n;
  }
  function applyVolumes() {
    if (!ac || !N) return;
    const t = ac.currentTime;
    N.master.gain.setTargetAtTime(settings.muted ? 0 : 1, t, 0.05);
    N.musicBus.gain.setTargetAtTime(settings.music * 0.8, t, 0.1);
    N.sfxBus.gain.setTargetAtTime(settings.sfx * 0.9, t, 0.05);
    N.sfxVerb.gain.setTargetAtTime(settings.sfx * 0.9, t, 0.05);
  }
  // A generated room: stereo noise with an exponential decay, a few early reflections and a tail that darkens
  function impulse(sec, decay) {
    const sr = ac.sampleRate, len = Math.floor(sr * sec), b = ac.createBuffer(2, len, sr);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const x = i / len, k = 0.9 - 0.75 * x;          // one-pole low-pass, closing over the tail
        lp += k * ((Math.random() * 2 - 1) - lp);
        d[i] = lp * Math.pow(1 - x, decay);
      }
      for (let r = 0; r < 6; r++) { const at = Math.floor(sr * (0.011 + r * 0.0137 + c * 0.0041)); if (at < len) d[at] += (r % 2 ? -1 : 1) * (0.5 - r * 0.06); }
    }
    return b;
  }
  function makeNoise() {
    const len = ac.sampleRate * 2, b = ac.createBuffer(1, len, ac.sampleRate), d = b.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }
  function hold(p, t) { // freeze an AudioParam at its current value before new automation
    if (p.cancelAndHoldAtTime) { try { p.cancelAndHoldAtTime(t); return; } catch (e) { /* fall through */ } }
    const v = p.value; p.cancelScheduledValues(t); p.setValueAtTime(v, t);
  }
  function duck(amount, t) {
    if (!N) return;
    const p = N.duck.gain;
    hold(p, t);
    p.setTargetAtTime(1 - amount, t, 0.012);
    p.setTargetAtTime(1, t + 0.3, 0.45);
  }

  /* ---------- Notes ---------- */
  const NOTE = { C:0, 'C#':1, Db:1, D:2, 'D#':3, Eb:3, E:4, F:5, 'F#':6, Gb:6, G:7, 'G#':8, Ab:8, A:9, 'A#':10, Bb:10, B:11 };
  function midi(name) { const m = /^([A-G][#b]?)(-?\d)$/.exec(name); if (!m) throw new Error('bad note ' + name); return 12 * (+m[2] + 1) + NOTE[m[1]]; }
  const mf = m => 440 * Math.pow(2, (m - 69) / 12);
  const hz = n => mf(typeof n === 'string' ? midi(n) : n);

  /* ---------- SFX synthesis helpers (frequencies scaled by PV) ---------- */
  function out(pan, wet) {
    const g = ac.createGain();
    let tail = g;
    if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = pan; g.connect(p); tail = p; }
    tail.connect(N.sfxIn);
    if (wet) { const s = ac.createGain(); s.gain.value = wet; tail.connect(s); s.connect(N.sfxVerb); }
    return g;
  }
  // Every enveloped gain starts at 0: before its first event a gain is 1.0, and a source starting at a sub-sample
  // time would leak one full-scale sample (a click) through it.
  function env(g, t0, a, peak, dur) {
    g.gain.value = 0;
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.linearRampToValueAtTime(peak, t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + Math.max(a + 0.01, dur));
  }
  function osc(type, f, t0, dur, vol, dest, o) {
    o = o || NOOPT;
    const v = ac.createOscillator(); v.type = type;
    v.frequency.setValueAtTime(f * PV, t0);
    if (o.f2) v.frequency.exponentialRampToValueAtTime(Math.max(20, o.f2 * PV), t0 + (o.glide || dur));
    if (o.detune) v.detune.value = o.detune;
    const g = ac.createGain(); env(g, t0, o.a || 0.005, vol, dur);
    if (o.filter) {
      const f2 = ac.createBiquadFilter(); f2.type = o.filter; f2.frequency.setValueAtTime((o.ff || 1000) * PV, t0); f2.Q.value = o.q || 1;
      if (o.ff2) f2.frequency.exponentialRampToValueAtTime(o.ff2 * PV, t0 + (o.fglide || dur));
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
    o = o || NOOPT;
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = o.filter || 'lowpass';
    f.frequency.setValueAtTime((o.f || 1000) * PV, t0);
    if (o.f2) f.frequency.exponentialRampToValueAtTime(o.f2 * PV, t0 + (o.glide || dur));
    f.Q.value = o.q || 0.7;
    const g = ac.createGain(); env(g, t0, o.a || 0.004, vol, dur);
    s.connect(f); f.connect(g); g.connect(dest);
    s.start(t0, Math.random() * 1.5); s.stop(t0 + dur + 0.1);
  }
  function bell(freqs, t, dur, vol, d) { for (let i = 0; i < freqs.length; i++) osc('sine', freqs[i], t, dur * (1 - i * 0.12), vol / (1 + i * 0.6), d); }
  function brass(f, t, dur, vol, d) {
    const lp = ac.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 1.2;
    lp.frequency.setValueAtTime(350, t); lp.frequency.linearRampToValueAtTime(2400, t + 0.07); lp.frequency.exponentialRampToValueAtTime(1100, t + dur);
    const g = ac.createGain(); g.gain.value = 0;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.06);
    g.gain.setValueAtTime(vol * 0.85, t + dur * 0.7); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.15);
    lp.connect(g); g.connect(d);
    for (let k = -1; k <= 1; k += 2) { const v = ac.createOscillator(); v.type = 'sawtooth'; v.frequency.value = f * PV; v.detune.value = k * 6; v.connect(lp); v.start(t); v.stop(t + dur + 0.2); }
  }
  function timpani(f, t, vol, d) {
    osc('sine', f * 1.1, t, 0.9, vol, d, { f2:f * 0.92, glide:0.15 });
    noise(t, 0.12, vol * 0.4, d, { filter:'lowpass', f:500 });
  }
  function snare(t, vol, d) { noise(t, 0.16, vol, d, { filter:'bandpass', f:1900, q:0.8 }); osc('triangle', 190, t, 0.06, vol * 0.6, d, { f2:140 }); }
  function celesta(f, t, dur, vol, d) {
    osc('sine', f, t, Math.max(1.2, dur), vol, d, { a:0.003 });
    osc('sine', f * 4, t, 0.25, vol * 0.35, d, { a:0.002 });
  }
  function choir(notes, t, dur, vol, d) {
    const g = ac.createGain(); g.gain.value = 0;
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.4);
    g.gain.setValueAtTime(vol, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.5);
    const mix = ac.createGain();
    [[700, 5], [1150, 6]].forEach(([fq, q]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; mix.connect(b); b.connect(g); });
    const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 5; lg.gain.value = 9; l.connect(lg);
    notes.forEach(n => { const v = ac.createOscillator(); v.type = 'sawtooth'; v.frequency.value = hz(n) * PV; lg.connect(v.detune); v.connect(mix); v.start(t); v.stop(t + dur + 0.6); });
    g.connect(d); l.start(t); l.stop(t + dur + 0.6);
  }
  function thump(t, f0, f1, dur, vol, d) { osc('sine', f0, t, dur, vol, d, { f2:f1, glide:dur * 0.45, a:0.002 }); }
  function crack(t, vol, d, f) { noise(t, 0.012, vol, d, { filter:'highpass', f:f || 1800, a:0.0006 }); }
  // The enemy that just spawned (boss entrances pick their voice from it); guarded global read
  function lastEnemyKey() {
    try { if (typeof B !== 'undefined' && B && B.enemies && B.enemies.length) return B.enemies[B.enemies.length - 1].k; } catch (e) { /* not in a battle */ }
    return null;
  }

  /* ---------- Sound effects ---------- */
  const SFX = {
    /* ----- UI ----- */
    click:   (t, d) => { noise(t, 0.018, 0.11, d, { filter:'bandpass', f:3400, q:2, a:0.001 }); osc('triangle', 1250, t, 0.04, 0.075, d, { f2:880, a:0.001 }); },
    select:  (t, d) => { osc('sine', 1046, t, 0.09, 0.075, d, { a:0.002 }); osc('sine', 1568, t + 0.035, 0.13, 0.065, d, { a:0.002 }); osc('sine', 3136, t + 0.035, 0.05, 0.012, d); },
    pause:   (t, d) => { osc('sine', 784, t, 0.1, 0.055, d, { a:0.003 }); osc('sine', 523, t + 0.07, 0.16, 0.055, d, { a:0.003 }); },
    word:    (t, d) => { osc('square', 520 + Math.random() * 120, t, 0.06, 0.03, d, { f2:900, filter:'lowpass', ff:2400 }); },

    /* ----- The player's spells (dedicated spell* names) and the shared spell sounds ----- */
    // Stupor (the hero and the Diák / Hermione / Charlie bolts): a crack, a red zap falling in pitch, a small thump
    stupor:  (t, d) => {
      crack(t, 0.18, d, 3000);
      osc('sawtooth', 1700, t, 0.16, 0.09, d, { f2:260, glide:0.14, filter:'lowpass', ff:4200, ff2:900, a:0.002 });
      osc('sine', 190, t, 0.1, 0.14, d, { f2:70, a:0.002 });
    },
    spellStupor: (t, d) => { // the player's Stupor: a short charge-up whoosh, then the bolt with a heavier body
      noise(t, 0.12, 0.08, d, { filter:'bandpass', f:900, f2:4000, q:2, a:0.04 });
      SFX.stupor(t + 0.06, d);
      osc('square', 880, t + 0.06, 0.12, 0.028, d, { f2:220, filter:'lowpass', ff:2400 });
      thump(t + 0.06, 130, 45, 0.25, 0.24, d);
    },
    charm:   (t, d) => { osc('sine', 1760 + Math.random() * 200, t, 0.09, 0.065, d, { a:0.002 }); osc('sine', 2637, t + 0.035, 0.1, 0.045, d); osc('triangle', 3520, t + 0.035, 0.04, 0.01, d); },
    protego: (t, d) => { // a glassy shield blooms: a low whomp, a shimmering bright chord and an airy sparkle
      thump(t, 160, 80, 0.35, 0.2, d);
      [784, 1175, 1568, 2349].forEach((f, i) => {
        osc('sine', f, t + 0.01 + i * 0.025, 1.1, 0.036, d, { a:0.02, vib:9, vibDepth:f * 0.008 });
        osc('sine', f * 1.005, t + 0.01 + i * 0.025, 0.95, 0.02, d, { a:0.03 });
      });
      osc('triangle', 392, t, 0.9, 0.045, d, { a:0.04 });
      noise(t, 0.9, 0.045, d, { filter:'highpass', f:6000, a:0.15 });
    },
    spellProtegoMax: (t, d) => { // Protego Maxima: the shield bloom over a deep organ-like swell and a dome ring
      SFX.protego(t, d);
      ['G2', 'D3', 'G3', 'B3'].forEach((n, i) => osc('triangle', hz(n), t + 0.05, 1.4, 0.05 - i * 0.008, d, { a:0.25 }));
      bell([523, 1046, 1568], t + 0.3, 1.4, 0.03, d);
    },
    patronus: (t, d) => { // silver light (the Patronus ally and parts of other spells)
      noise(t, 0.5, 0.06, d, { filter:'bandpass', f:1200, f2:5000, q:1.2, a:0.08 });
      [1319, 1661, 1976, 2637].forEach((f, i) => osc('sine', f, t + 0.03 + i * 0.04, 1.1, 0.036, d, { a:0.03, vib:6, vibDepth:f * 0.004 }));
      osc('triangle', 659, t, 0.8, 0.035, d, { a:0.06 });
    },
    spellPatronum: (t, d) => { // Expecto Patronum: a choir chord, rising silver bells, a wind of light and the stag's gallop
      choir(['E4', 'B4', 'E5', 'G#5'], t, 1.4, 0.026, d);
      [1319, 1661, 1976, 2637, 3322].forEach((f, i) => osc('sine', f, t + 0.05 + i * 0.06, 1.6, 0.034, d, { a:0.04, vib:5, vibDepth:f * 0.004 }));
      noise(t, 1.2, 0.07, d, { filter:'bandpass', f:600, f2:6000, q:1, a:0.3 });
      thump(t, 82, 41, 0.8, 0.22, d);
      for (let i = 0; i < 8; i++) noise(t + 0.25 + i * 0.1 + (i % 2) * 0.03, 0.05, 0.07, d, { filter:'bandpass', f:500, q:3 });
    },
    // Incendio impact / Weasley rockets / Seamus: a sharp transient, a falling fiery blast and crackle
    bang: (t, d) => {
      crack(t, 0.45, d, 1500);
      noise(t, 0.6, 0.4, d, { filter:'lowpass', f:3200, f2:160, a:0.002 });
      thump(t, 110, 38, 0.35, 0.38, d);
      for (let i = 0; i < 10; i++) noise(t + 0.08 + Math.random() * 0.45, 0.02, 0.04 + Math.random() * 0.08, d, { filter:'highpass', f:3800 });
    },
    incendioRoar: (t, d) => { // a fire roar: a swelling band of noise with a fast flame flutter and a low rumble
      const g = ac.createGain(); g.gain.value = 1; g.connect(d);
      const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 17; lg.gain.value = 0.45; l.connect(lg); lg.connect(g.gain); l.start(t); l.stop(t + 1.2);
      noise(t, 1.0, 0.3, g, { filter:'bandpass', f:330, f2:1500, q:0.9, a:0.1, glide:0.45 });
      noise(t, 0.9, 0.1, d, { filter:'highpass', f:3500, a:0.2 });
      osc('sawtooth', 70, t, 0.9, 0.07, d, { f2:52, filter:'lowpass', ff:300, a:0.1 });
      for (let i = 0; i < 8; i++) noise(t + 0.15 + Math.random() * 0.7, 0.015, 0.05, d, { filter:'highpass', f:4500 });
    },
    // Petrificus / the dementor and hinkypunk deaths: crystalline falling chimes and a frosty hiss
    icy: (t, d) => {
      [3136, 2637, 2093, 1568].forEach((f, i) => osc('sine', f, t + i * 0.05, 0.55, 0.036, d, { a:0.002 }));
      osc('sine', 4186, t + 0.03, 0.25, 0.013, d); osc('sine', 3520, t + 0.1, 0.25, 0.012, d);
      noise(t, 0.7, 0.065, d, { filter:'highpass', f:3500, f2:9000, a:0.04 });
    },
    freezeCrack: (t, d) => { // ice locks: a burst of sharp cracks, a low creak and a glassy ping
      for (let i = 0; i < 7; i++) noise(t + i * 0.022 + Math.random() * 0.012, 0.012, 0.17 - i * 0.015, d, { filter:'bandpass', f:2400 + Math.random() * 3000, q:4, a:0.0008 });
      osc('sawtooth', 95, t + 0.05, 0.4, 0.07, d, { f2:70, filter:'lowpass', ff:500, vib:23, vibDepth:9, a:0.01 });
      osc('sine', 2960, t + 0.12, 0.6, 0.035, d, { a:0.001 }); osc('sine', 4440, t + 0.12, 0.35, 0.018, d, { a:0.001 });
      thump(t, 160, 70, 0.12, 0.18, d);
    },
    transform: (t, d) => { // Wingardium Leviosa / transfiguration: a rising whoop and a sparkle on top
      osc('sine', 420, t, 0.32, 0.075, d, { f2:1400, glide:0.26 });
      osc('triangle', 630, t + 0.04, 0.28, 0.026, d, { f2:2100, glide:0.24 });
      osc('sine', 2093, t + 0.25, 0.35, 0.03, d); osc('sine', 3136, t + 0.3, 0.3, 0.018, d);
    },
    bombarda: (t, d) => { // a huge blast: a click transient, a square punch, a sub drop and falling debris
      crack(t, 0.6, d, 1200);
      osc('square', 150, t, 0.1, 0.12, d, { f2:45, a:0.001 });
      thump(t, 85, 24, 1.0, 0.6, d);
      noise(t, 1.2, 0.55, d, { filter:'lowpass', f:3500, f2:100, a:0.002 });
      for (let i = 0; i < 18; i++) noise(t + 0.12 + Math.random() * 0.9, 0.025, 0.04 + Math.random() * 0.09, d, { filter:'highpass', f:3200 });
    },
    bigBang: (t, d) => { // a deep rumbling boom (the firework dragon's hit, and the tail under Bombarda)
      noise(t, 1.5, 0.55, d, { filter:'lowpass', f:2400, f2:70, a:0.003 });
      thump(t, 66, 26, 1.1, 0.5, d);
      for (let i = 0; i < 22; i++) noise(t + 0.15 + Math.random() * 1.0, 0.025, 0.04 + Math.random() * 0.1, d, { filter:'highpass', f:3500 });
    },
    hareChime: (t, d) => { osc('sine', 1568, t, 0.5, 0.032, d, { a:0.004 }); osc('sine', 2349, t + 0.06, 0.5, 0.022, d); osc('sine', 3136, t + 0.11, 0.3, 0.01, d); },
    spellLumos: (t, d) => { // Lumos Maxima: a soft "fwoom" and a bright, swelling cluster of light
      noise(t, 0.5, 0.11, d, { filter:'bandpass', f:300, f2:2400, q:1, a:0.05 });
      [1760, 2217, 2637, 3520].forEach((f, i) => osc('sine', f, t + i * 0.02, 1.0, 0.034, d, { a:0.06, vib:11, vibDepth:f * 0.006 }));
      osc('sine', 4400, t + 0.1, 0.6, 0.013, d, { a:0.1 });
      osc('sine', 220, t, 0.4, 0.11, d, { f2:110 });
    },
    spellReducto: (t, d) => { // Reducto: a rising blasting curse, a crack and a solid thump at the target
      osc('sawtooth', 300, t, 0.24, 0.1, d, { f2:1600, filter:'lowpass', ff:2600, a:0.004 });
      noise(t, 0.2, 0.07, d, { filter:'bandpass', f:1200, f2:5000, q:2 });
      crack(t + 0.18, 0.4, d, 1600);
      thump(t + 0.18, 140, 45, 0.3, 0.3, d);
      noise(t + 0.18, 0.35, 0.18, d, { filter:'lowpass', f:2600, f2:250 });
    },
    spellAguamenti: (t, d) => { // Aguamenti: a gushing water jet with gurgles and a splash
      noise(t, 0.85, 0.2, d, { filter:'bandpass', f:900, f2:1600, q:0.6, a:0.05 });
      noise(t, 0.7, 0.06, d, { filter:'highpass', f:5000, a:0.08 });
      for (let i = 0; i < 7; i++) osc('sine', 300 + Math.random() * 400, t + 0.08 + i * 0.08, 0.07, 0.04, d, { f2:700 + Math.random() * 500 });
      noise(t + 0.55, 0.35, 0.14, d, { filter:'lowpass', f:2200, f2:400 });
    },
    abReducto: (t, d) => { osc('sawtooth', 300, t, 0.3, 0.09, d, { f2:1400, filter:'lowpass', ff:2600 }); noise(t, 0.12, 0.07, d, { filter:'highpass', f:3000 }); crack(t + 0.22, 0.2, d, 2000); },
    abReductoHit: (t, d) => { crack(t, 0.35, d, 1500); noise(t, 0.6, 0.35, d, { filter:'lowpass', f:2400, f2:120 }); thump(t, 90, 35, 0.5, 0.32, d); for (let i = 0; i < 8; i++) noise(t + 0.08 + Math.random() * 0.4, 0.03, 0.05, d, { filter:'highpass', f:2500 }); },
    ultBoom: (t, d) => { // the hero's ultimate: a deep boom, a silver choir chord swelling over it, rising bells
      crack(t, 0.5, d, 1500);
      thump(t, 62, 28, 1.5, 0.55, d);
      noise(t, 1.0, 0.3, d, { filter:'lowpass', f:2200, f2:120, a:0.003 });
      choir(['D4', 'A4', 'D5', 'F#5'], t + 0.05, 1.6, 0.03, d);
      [1175, 1760, 2349, 2960].forEach((f, i) => osc('sine', f, t + 0.1 + i * 0.08, 1.4, 0.03, d, { a:0.02 }));
      noise(t + 0.1, 1.4, 0.05, d, { filter:'highpass', f:5000, a:0.4 });
    },

    /* ----- Allies: shots ----- */
    crossbow:(t, d) => { crack(t, 0.25, d, 2500); osc('triangle', 220, t, 0.25, 0.17, d, { f2:150, a:0.001 }); osc('sawtooth', 440, t, 0.08, 0.035, d, { f2:300, filter:'lowpass', ff:1800 }); thump(t, 95, 50, 0.12, 0.14, d); },
    launch:  (t, d) => { noise(t, 0.5, 0.1, d, { filter:'bandpass', f:600, f2:4200, q:2.5, a:0.06 }); osc('sine', 800, t, 0.45, 0.025, d, { f2:2600, a:0.05 }); },
    dragon:  (t, d) => {
      noise(t, 0.8, 0.11, d, { filter:'bandpass', f:500, f2:3000, q:2, a:0.08 });
      osc('sawtooth', 120, t, 0.9, 0.11, d, { f2:70, filter:'lowpass', ff:900, vib:14, vibDepth:18, a:0.1 });
    },
    deepZap: (t, d) => { osc('sawtooth', 520, t, 0.35, 0.11, d, { f2:120, filter:'lowpass', ff:2200 }); osc('square', 60, t, 0.25, 0.05, d, { filter:'lowpass', ff:400 }); thump(t, 80, 45, 0.3, 0.18, d); for (let i = 0; i < 3; i++) crack(t + i * 0.04, 0.06, d, 3000 + i * 800); },
    mollyZap:(t, d) => { osc('sawtooth', 900, t, 0.22, 0.09, d, { f2:300, filter:'lowpass', ff:2600 }); osc('square', 440, t, 0.1, 0.035, d, { f2:220 }); crack(t, 0.08, d, 3500); },
    bow:     (t, d) => { osc('triangle', 330, t, 0.16, 0.11, d, { f2:250, a:0.001 }); noise(t, 0.05, 0.09, d, { filter:'highpass', f:2500 }); noise(t + 0.03, 0.12, 0.04, d, { filter:'bandpass', f:1800, f2:900, q:2 }); },
    knife:   (t, d) => noise(t, 0.09, 0.07, d, { filter:'bandpass', f:2500, f2:5000, q:3 }),
    slash:   (t, d) => { noise(t, 0.16, 0.18, d, { filter:'bandpass', f:1200, f2:4000, q:1.5 }); bell([1180, 2650], t + 0.08, 0.25, 0.045, d); },
    screech: (t, d) => { osc('sawtooth', 1600, t, 0.45, 0.08, d, { f2:900, filter:'bandpass', ff:2200, q:2, vib:22, vibDepth:80 }); noise(t, 0.4, 0.07, d, { filter:'bandpass', f:600, f2:1800, q:1.2, a:0.05 }); },
    chain:   (t, d) => { for (let i = 0; i < 6; i++) noise(t + i * 0.025, 0.03, 0.09, d, { filter:'highpass', f:2500 + i * 300 }); osc('square', 180, t, 0.15, 0.045, d, { f2:600 }); },
    mandrake:(t, d) => {
      osc('sawtooth', 900, t, 0.6, 0.18, d, { f2:1350, glide:0.2, vib:27, vibDepth:110, filter:'bandpass', ff:2400, q:2 });
      osc('square', 1400, t + 0.02, 0.5, 0.035, d, { vib:31, vibDepth:140 });
    },
    swordRing:(t, d) => { bell([1568, 3520, 5274], t, 0.35, 0.045, d); },
    clank:   (t, d) => { bell([523, 1290, 2211, 3170], t, 0.35, 0.08, d); noise(t, 0.04, 0.11, d, { filter:'highpass', f:3000 }); },
    clang:   (t, d) => { bell([880, 2160, 3410], t, 0.22, 0.065, d); noise(t, 0.03, 0.09, d, { filter:'highpass', f:4000 }); },
    // Hits
    hitStupor: (t, d) => { noise(t, 0.1, 0.12, d, { filter:'bandpass', f:1800, q:3 }); osc('square', 220, t, 0.07, 0.035, d, { f2:110 }); thump(t, 150, 70, 0.08, 0.08, d); },
    hitCharm:  (t, d) => { osc('sine', 3200, t, 0.12, 0.035, d, { f2:1600 }); noise(t, 0.03, 0.04, d, { filter:'highpass', f:5000 }); },
    hitBolt:   (t, d) => { crack(t, 0.12, d, 1800); noise(t, 0.08, 0.18, d, { filter:'lowpass', f:900 }); thump(t, 160, 70, 0.1, 0.17, d); },
    hit:     (t, d) => { thump(t, 180, 85, 0.07, 0.1, d); noise(t, 0.02, 0.04, d, { filter:'bandpass', f:1500, q:2 }); },
    crit:    (t, d) => { crack(t, 0.1, d, 2500); osc('sine', 2349, t, 0.25, 0.055, d); osc('sine', 3136, t + 0.05, 0.3, 0.045, d); thump(t, 200, 80, 0.1, 0.12, d); },
    bonk:    (t, d) => { osc('triangle', 520, t, 0.2, 0.2, d, { f2:250 }); osc('sine', 1046, t, 0.14, 0.07, d, { f2:690 }); noise(t, 0.04, 0.12, d, { filter:'bandpass', f:1500, q:2 }); },
    disarm:  (t, d) => { noise(t, 0.32, 0.08, d, { filter:'bandpass', f:900, f2:3200, q:3 }); osc('sine', 2093, t + 0.05, 0.25, 0.045, d); osc('sine', 3136, t + 0.13, 0.3, 0.03, d); },
    zapHit:  (t, d) => { for (let i = 0; i < 5; i++) noise(t + i * 0.03, 0.025, 0.1, d, { filter:'highpass', f:2000 + i * 500 }); osc('sawtooth', 220, t, 0.18, 0.05, d, { f2:60, filter:'lowpass', ff:1800 }); },
    mollyBurst:(t, d) => { noise(t, 0.22, 0.15, d, { filter:'lowpass', f:2400, f2:400 }); thump(t, 180, 70, 0.18, 0.13, d); },
    claw:    (t, d) => { for (let i = 0; i < 3; i++) noise(t + i * 0.045, 0.06, 0.13, d, { filter:'bandpass', f:2600 - i * 300, f2:900, q:2 }); },
    thunk:   (t, d) => { thump(t, 260, 120, 0.07, 0.11, d); noise(t, 0.03, 0.08, d, { filter:'bandpass', f:1800, q:2 }); },
    resist:  (t, d) => { osc('triangle', 300, t, 0.1, 0.055, d, { f2:230 }); noise(t, 0.05, 0.045, d, { filter:'lowpass', f:600 }); },
    poison:  (t, d) => { for (let i = 0; i < 4; i++) osc('sine', 400 + Math.random() * 500, t + i * 0.05, 0.06, 0.03, d, { f2:900 + Math.random() * 400 }); },
    sizzle:  (t, d) => noise(t, 0.35, 0.045, d, { filter:'highpass', f:4500, a:0.03 }),
    heroBolt: (t, d) => { osc('sine', 1320, t, 0.14, 0.055, d, { f2:660 }); osc('triangle', 990, t, 0.1, 0.045, d, { f2:1980 }); noise(t, 0.05, 0.045, d, { filter:'highpass', f:4000 }); },
    heroHit: (t, d) => { noise(t, 0.08, 0.13, d, { filter:'bandpass', f:2200, q:2 }); bell([1760, 2637], t, 0.18, 0.028, d); thump(t, 170, 80, 0.07, 0.07, d); },

    /* ----- Enemies: presence and deaths ----- */
    whoosh: (t, d) => noise(t, 0.6, 0.11, d, { filter:'bandpass', f:300, f2:1400, q:1.5, a:0.15 }),
    rise:   (t, d) => { osc('sawtooth', 85, t, 0.8, 0.065, d, { f2:70, filter:'lowpass', ff:320, vib:6, vibDepth:6, a:0.2 }); noise(t, 0.5, 0.055, d, { filter:'lowpass', f:400 }); },
    poof:   (t, d) => { noise(t, 0.45, 0.18, d, { filter:'lowpass', f:1400, f2:200, a:0.02 }); osc('sine', 220, t, 0.3, 0.07, d, { f2:60 }); },
    disapparate: (t, d) => { // a Death Eater vanishes: a sharp crack, then a swirl sucked into nothing
      crack(t, 0.45, d, 1800);
      thump(t, 300, 60, 0.08, 0.18, d);
      noise(t + 0.01, 0.5, 0.11, d, { filter:'bandpass', f:2400, f2:300, q:2, glide:0.45, a:0.01 });
      osc('sawtooth', 600, t + 0.02, 0.3, 0.028, d, { f2:80, filter:'lowpass', ff:1500 });
    },
    dementorFade: (t, d) => { // a dementor dissolves: a ghostly falling whistle, a cold wind and a last glassy ping
      noise(t, 1.5, 0.09, d, { filter:'bandpass', f:1800, f2:500, q:4, a:0.2, glide:1.4 });
      osc('sine', 880, t, 1.3, 0.03, d, { f2:330, a:0.1, vib:4, vibDepth:12 });
      osc('sine', 1330, t + 0.05, 1.2, 0.016, d, { f2:500, a:0.15 });
      noise(t, 1.6, 0.06, d, { filter:'lowpass', f:600, a:0.4 });
      osc('sine', 2637, t + 1.1, 0.5, 0.018, d, { a:0.002 });
    },
    growl:  (t, d) => { osc('sawtooth', 190, t, 0.38, 0.11, d, { f2:85, filter:'lowpass', ff:800, vib:13, vibDepth:25 }); noise(t, 0.3, 0.05, d, { filter:'bandpass', f:500, q:1.5 }); },
    squish: (t, d) => { noise(t, 0.16, 0.15, d, { filter:'bandpass', f:700, q:2 }); osc('square', 140, t, 0.08, 0.035, d, { f2:60 }); for (let i = 0; i < 4; i++) noise(t + 0.08 + i * 0.035, 0.015, 0.05, d, { filter:'bandpass', f:3500, q:5 }); },
    groan:  (t, d) => { osc('sawtooth', 130, t, 0.6, 0.085, d, { f2:55, filter:'lowpass', ff:450, vib:5, vibDepth:8 }); noise(t, 0.3, 0.055, d, { filter:'lowpass', f:500 }); noise(t + 0.25, 0.3, 0.05, d, { filter:'bandpass', f:900, q:2 }); },
    thud:   (t, d) => { thump(t, 90, 30, 0.7, 0.42, d); noise(t, 0.45, 0.18, d, { filter:'lowpass', f:350 }); osc('sawtooth', 110, t, 0.5, 0.05, d, { f2:50, filter:'lowpass', ff:400 }); crack(t, 0.08, d, 900); },
    stomp:  (t, d) => { thump(t, 62, 28, 0.4, 0.42, d); noise(t, 0.2, 0.14, d, { filter:'lowpass', f:220 }); },
    stompSmall: (t, d) => { thump(t, 78, 35, 0.25, 0.2, d); noise(t, 0.14, 0.07, d, { filter:'lowpass', f:250 }); },
    apparate: (t, d) => { crack(t, 0.5, d, 1500); osc('square', 100, t, 0.07, 0.16, d, { f2:40 }); noise(t + 0.03, 0.35, 0.09, d, { filter:'bandpass', f:900, f2:300, q:1.5 }); },
    dragonBreath: (t, d) => { // the dragon on the field: two heavy wingbeats and a smouldering rumble
      for (let i = 0; i < 2; i++) { noise(t + i * 0.42, 0.3, 0.14, d, { filter:'lowpass', f:420, f2:150, a:0.06 }); thump(t + i * 0.42, 70, 40, 0.3, 0.12, d); }
      osc('sawtooth', 58, t + 0.2, 1.0, 0.05, d, { f2:46, filter:'lowpass', ff:260, vib:7, vibDepth:4, a:0.25 });
    },
    beastGrowl: (t, d) => { // three heads, three growls (Bolyhoska) and other big beasts
      [150, 118, 176].forEach((f, i) => osc('sawtooth', f, t + i * 0.09, 0.7, 0.07, d, { f2:f * 0.6, filter:'lowpass', ff:700, vib:11 + i * 3, vibDepth:20, a:0.06 }));
      noise(t, 0.8, 0.05, d, { filter:'bandpass', f:450, q:1.2, a:0.1 });
    },
    roar: (t, d) => { // a dragon's roar: a wide rasping sweep with a sub rumble
      osc('sawtooth', 160, t, 1.3, 0.13, d, { f2:85, filter:'lowpass', ff:1600, ff2:500, vib:19, vibDepth:24, a:0.08 });
      osc('sawtooth', 163, t, 1.3, 0.09, d, { f2:88, filter:'lowpass', ff:1400, ff2:400, a:0.1 });
      noise(t, 1.3, 0.2, d, { filter:'bandpass', f:900, f2:350, q:1.1, a:0.1 });
      thump(t, 55, 30, 1.2, 0.3, d);
    },
    chitter: (t, d) => { for (let i = 0; i < 12; i++) noise(t + i * 0.035 + Math.random() * 0.01, 0.015, 0.09, d, { filter:'bandpass', f:2800 + Math.random() * 1800, q:6 }); osc('sawtooth', 240, t, 0.4, 0.04, d, { f2:160, filter:'bandpass', ff:900, q:3, vib:30, vibDepth:40 }); },
    // Bellatrix's laugh: six short formant "ha" syllables, falling in pitch
    cackle: (t, d) => {
      for (let i = 0; i < 6; i++) {
        const ti = t + i * 0.14;
        noise(ti, 0.05, 0.09, d, { filter:'bandpass', f:2600, q:1 });
        const f0 = (540 - i * 26 + Math.random() * 30) * PV;
        const v = ac.createOscillator(); v.type = 'sawtooth';
        v.frequency.setValueAtTime(f0, ti + 0.03); v.frequency.linearRampToValueAtTime(f0 * 0.84, ti + 0.13);
        const g = ac.createGain(); env(g, ti + 0.03, 0.02, 0.5, 0.12);
        [[950, 6], [1450, 7], [2600, 8]].forEach(([fq, q]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; v.connect(b); b.connect(g); });
        g.connect(d); v.start(ti + 0.03); v.stop(ti + 0.2);
      }
    },
    // Fenrir Greyback's howl: a breathy rise, a long wavering sustain, then a falling tail through vowel formants
    howl: (t, d) => {
      const f0 = (290 + Math.random() * 40) * PV, end = t + 2.3;
      const g = ac.createGain(); g.gain.value = 0;
      g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.45, t + 0.35);
      g.gain.setValueAtTime(0.4, t + 1.5); g.gain.exponentialRampToValueAtTime(0.0001, end);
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
      noise(t, 2.1, 0.03, d, { filter:'bandpass', f:1100, q:1.4, a:0.3 });
    },
    // Avada Kedavra: a rushing roar with a green crackle and a deep thump
    avada: (t, d) => {
      noise(t, 0.75, 0.28, d, { filter:'bandpass', f:220, f2:2600, q:1.6, a:0.12, glide:0.55 });
      osc('sawtooth', 110, t, 0.8, 0.08, d, { f2:440, filter:'lowpass', ff:600, ff2:2800, vib:18, vibDepth:30, a:0.08 });
      osc('sawtooth', 112, t, 0.8, 0.06, d, { f2:452, filter:'lowpass', ff:600, ff2:2800, a:0.08 });
      thump(t + 0.5, 95, 34, 0.7, 0.4, d);
      noise(t + 0.5, 0.5, 0.2, d, { filter:'lowpass', f:1800, f2:160 });
      for (let i = 0; i < 18; i++) noise(t + 0.08 + Math.random() * 0.8, 0.015 + Math.random() * 0.02, 0.05 + Math.random() * 0.09, d, { filter:'highpass', f:3000 + Math.random() * 3000 });
    },
    hiss: (t, d) => { // Nagini / the Basilisk: a long sibilant hiss with a slight tremble
      noise(t, 0.95, 0.12, d, { filter:'highpass', f:4200, a:0.09 });
      noise(t + 0.05, 0.8, 0.06, d, { filter:'bandpass', f:6500, f2:5200, q:2, a:0.1 });
    },
    icyWind: (t, d) => noise(t, 1.2, 0.05, d, { filter:'bandpass', f:700, f2:1400, q:3, a:0.4 }),
    drip: (t, d) => { osc('sine', 1400 + Math.random() * 600, t, 0.12, 0.03, d, { f2:2600, glide:0.05, a:0.001 }); },
    // Boss entrances: a deep boom and a dissonant swell, then the boss's own voice
    bossIntro: (t, d) => {
      thump(t, 48, 30, 1.6, 0.48, d); noise(t, 1.2, 0.18, d, { filter:'lowpass', f:400, f2:80 });
      ['D3', 'Eb3', 'A3'].forEach(n => osc('sawtooth', hz(n), t + 0.1, 1.4, 0.035, d, { filter:'lowpass', ff:600, ff2:1400, a:0.3 }));
      const v = BOSS_VOICE[lastEnemyKey()];
      if (v) v(t + 0.35, d);
    },
    eliteIntro: (t, d) => { thump(t, 60, 34, 0.9, 0.33, d); osc('sawtooth', hz('D3'), t, 0.8, 0.035, d, { filter:'lowpass', ff:700, a:0.2 }); },
    telegraph: (t, d) => { // a short rising warning: a filtered saw sweep under two quick ticks
      osc('sawtooth', 330, t, 0.42, 0.065, d, { f2:990, filter:'bandpass', ff:900, ff2:2600, q:3, a:0.04 });
      osc('sine', hz('A5'), t + 0.02, 0.07, 0.045, d); osc('sine', hz('E6'), t + 0.2, 0.09, 0.045, d);
    },
    parry: (t, d) => { // Protego blocks a curse: a bright shield chime over a dull deflected thud
      noise(t, 0.05, 0.15, d, { filter:'highpass', f:2600 });
      bell([1319, 1976, 2637, 3951], t, 0.7, 0.065, d);
      thump(t, 180, 90, 0.18, 0.11, d);
      osc('triangle', 2093, t + 0.04, 0.35, 0.028, d, { f2:2793 });
    },
    phase: (t, d) => { // boss phase change: a heavy boom, a dissonant brass stab and a low rising swell
      thump(t, 52, 28, 1.3, 0.48, d); noise(t, 0.9, 0.2, d, { filter:'lowpass', f:600, f2:90 });
      brass(hz('D3'), t + 0.04, 0.5, 0.085, d); brass(hz('Ab3'), t + 0.04, 0.5, 0.065, d);
      osc('sawtooth', hz('D2'), t + 0.2, 1.1, 0.055, d, { f2:hz('A2'), filter:'lowpass', ff:400, ff2:1500, a:0.4 });
      timpani(hz('D2'), t + 0.55, 0.28, d);
    },

    /* ----- Castle, waves and the flow of a battle ----- */
    castle:  (t, d) => { crack(t, 0.3, d, 900); thump(t, 72, 30, 0.8, 0.55, d); noise(t, 0.5, 0.28, d, { filter:'lowpass', f:600, f2:150 }); bell([880, 1320, 1980], t, 1.3, 0.045, d); },
    domeHit: (t, d) => { thump(t, 110, 48, 0.5, 0.065, d); noise(t, 0.4, 0.045, d, { filter:'lowpass', f:500 }); bell([660, 990], t, 0.9, 0.014, d); },
    horn:  (t, d) => { // the wave horn: a two-note call on a brass section, a low octave and a drum
      brass(hz('D4'), t, 0.45, 0.11, d); brass(hz('A3'), t, 0.45, 0.06, d);
      brass(hz('A4'), t + 0.42, 0.95, 0.11, d); brass(hz('D4'), t + 0.42, 0.95, 0.07, d); brass(hz('D3'), t + 0.42, 0.95, 0.08, d);
      timpani(hz('D2'), t + 0.42, 0.26, d);
    },
    bossHorn: (t, d) => {
      brass(hz('D3'), t, 1.4, 0.11, d); brass(hz('Ab3'), t + 0.1, 1.3, 0.085, d); brass(hz('D2'), t, 1.6, 0.1, d);
      timpani(hz('D2'), t, 0.45, d); timpani(hz('D2'), t + 0.5, 0.45, d); timpani(hz('D2'), t + 0.75, 0.55, d);
      noise(t + 0.6, 1.0, 0.07, d, { filter:'highpass', f:4000, a:0.5 });
    },
    earlyCall: (t, d) => { // wave called early: a quick bugle pair and a coin glint
      brass(hz('G4'), t, 0.14, 0.07, d); brass(hz('D5'), t + 0.12, 0.3, 0.08, d);
      osc('sine', 2093, t + 0.14, 0.18, 0.035, d); osc('sine', 3136, t + 0.18, 0.2, 0.025, d);
    },
    win:   (t, d) => { // a short bright flourish (the victory music adds the fanfare)
      ['D5', 'F#5', 'A5', 'D6'].forEach((n, i) => celesta(hz(n), t + i * 0.06, 0.8, 0.032, d));
      brass(hz('D4'), t + 0.2, 0.5, 0.07, d); brass(hz('A4'), t + 0.2, 0.5, 0.06, d);
      noise(t, 1.0, 0.04, d, { filter:'highpass', f:6000, a:0.2 });
    },
    turner: (t, d) => {
      for (let i = 0; i < 10; i++) osc('square', i % 2 ? 2400 : 1800, t + i * 0.11, 0.015, 0.045, d, { filter:'bandpass', ff:2000, q:4 });
      noise(t, 1.0, 0.09, d, { filter:'bandpass', f:3000, f2:300, q:2, a:0.7 });
    },
    owl: (t, d) => { osc('sine', 395, t, 0.35, 0.07, d, { f2:360, a:0.06, vib:5, vibDepth:4 }); osc('sine', 395, t + 0.5, 0.6, 0.07, d, { f2:330, a:0.08, vib:5, vibDepth:4 }); },
    cricket: (t, d) => { for (let i = 0; i < 3; i++) osc('sine', 4300 + Math.random() * 300, t + i * 0.045, 0.03, 0.011, d); },
    newEnemy: (t, d) => { osc('sine', hz('E5'), t, 0.5, 0.04, d); osc('sine', hz('B5'), t + 0.09, 0.6, 0.035, d); osc('sine', hz('E6'), t + 0.09, 0.3, 0.011, d); },
    synergy: (t, d) => { // a group becomes active: a warm rising triad and a shimmer
      ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => celesta(hz(n), t + i * 0.07, 0.6, 0.036, d));
      osc('triangle', hz('C4'), t, 0.6, 0.045, d, { a:0.05 });
      noise(t + 0.2, 0.5, 0.025, d, { filter:'highpass', f:5000, a:0.1 });
    },
    skull: (t, d) => { osc('sawtooth', 110, t, 0.35, 0.07, d, { f2:70, filter:'lowpass', ff:600 }); bell([440, 660], t, 0.4, 0.035, d); },

    /* ----- Building, upgrading, selling, rewards ----- */
    place: (t, d) => { thump(t, 140, 50, 0.25, 0.32, d); noise(t, 0.25, 0.15, d, { filter:'lowpass', f:900, f2:200 }); osc('sine', 1568, t + 0.08, 0.3, 0.025, d); osc('sine', 2349, t + 0.12, 0.3, 0.018, d); },
    upgrade: (t, d) => {
      [523, 659, 784, 1047, 1319].forEach((f, i) => osc('triangle', f, t + i * 0.065, 0.6, 0.085, d, { a:0.003 }));
      noise(t + 0.2, 0.6, 0.035, d, { filter:'highpass', f:6000, a:0.1 });
    },
    levelUpFlourish: (t, d) => { // an ally levels up: a quick harp run, a brass dyad and a sparkle
      ['G4', 'A4', 'B4', 'D5', 'E5', 'G5'].forEach((n, i) => osc('triangle', hz(n), t + i * 0.03, 0.35, 0.05, d, { a:0.002 }));
      brass(hz('G4'), t + 0.18, 0.35, 0.05, d); brass(hz('D5'), t + 0.18, 0.35, 0.045, d);
      osc('sine', hz('G6'), t + 0.22, 0.4, 0.02, d); noise(t + 0.15, 0.4, 0.025, d, { filter:'highpass', f:6500, a:0.08 });
    },
    sell: (t, d) => [1568, 1319, 1175, 988].forEach((f, i) => { osc('sine', f, t + i * 0.06, 0.18, 0.07, d); osc('sine', f * 2.7, t + i * 0.06, 0.08, 0.018, d); }),
    coin: (t, d) => { const f = 1900 + Math.random() * 400; osc('sine', f, t, 0.12, 0.04, d, { a:0.001 }); osc('sine', f * 1.5, t + 0.03, 0.1, 0.026, d, { a:0.001 }); },
    starAward: (t, d, o) => { // the end screen stars, timed to their CSS pop-in (delays 0.67 / 0.99 / 1.31 s)
      const n = Math.max(1, Math.min(3, (o && o.n) | 0 || 3));
      for (let k = 0; k < n; k++) {
        const tk = t + 0.67 + k * 0.32, base = [784, 988, 1175][k];
        thump(tk, 300, 120, 0.12, 0.08, d);
        celesta(base * 2, tk, 0.9, 0.05, d); celesta(base * 3, tk + 0.03, 0.7, 0.025, d);
        noise(tk, 0.4, 0.035, d, { filter:'highpass', f:6000, a:0.02 });
      }
      if (n === 3) { const tf = t + 0.67 + 2 * 0.32 + 0.12; brass(hz('D4'), tf, 0.8, 0.06, d); brass(hz('F#4'), tf, 0.8, 0.05, d); brass(hz('A4'), tf, 0.8, 0.05, d); }
    },
    cardDrop: (t, d, o) => { // a Chocolate Frog card: a flick, a whoosh and a shimmer (longer for rarer cards)
      const r = (o && o.r) || 'c', sp = r === 'l' ? 8 : r === 'e' ? 6 : r === 'r' ? 4 : 2;
      noise(t, 0.04, 0.12, d, { filter:'bandpass', f:2400, q:2, a:0.001 });
      noise(t + 0.03, 0.35, 0.08, d, { filter:'bandpass', f:500, f2:3000, q:1.5, a:0.08 });
      for (let i = 0; i < sp; i++) osc('sine', [1568, 1976, 2349, 2637, 3136, 3520, 3951, 4699][i], t + 0.25 + i * 0.06, 0.6, 0.03, d, { a:0.003 });
      if (r !== 'c') bell([1046, 1568, 2093], t + 0.25, 1.2, 0.03, d);
    },

    /* ----- Misc battle ----- */
    hitCastle: (t, d) => SFX.castle(t, d),
    goat: (t, d) => { // Aberforth's goat Patronus: a short bleat (fast vibrato through two vowel formants)
      for (let k = 0; k < 2; k++) {
        const t0 = t + k * 0.16, v = ac.createOscillator(); v.type = 'sawtooth';
        v.frequency.setValueAtTime((560 - k * 40) * PV, t0); v.frequency.linearRampToValueAtTime((500 - k * 40) * PV, t0 + 0.14);
        const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 22; lg.gain.value = 45; l.connect(lg); lg.connect(v.frequency);
        const g = ac.createGain(); env(g, t0, 0.015, 0.2, 0.15);
        [[800, 5], [1700, 6]].forEach(([fq, q]) => { const b = ac.createBiquadFilter(); b.type = 'bandpass'; b.frequency.value = fq; b.Q.value = q; v.connect(b); b.connect(g); });
        g.connect(d); v.start(t0); l.start(t0); v.stop(t0 + 0.2); l.stop(t0 + 0.2);
      }
    },

    /* ----- Level 4 ("mester") and its abilities ----- */
    masterUp: (t, d) => { // a rising arpeggio with a brass hit and a shimmer
      ['D4', 'F#4', 'A4', 'D5', 'F#5'].forEach((n, i) => { osc('triangle', hz(n), t + i * 0.07, 0.5, 0.06, d); osc('sine', hz(n) * 2, t + i * 0.07, 0.3, 0.022, d); });
      brass(hz('D4'), t + 0.36, 0.7, 0.09, d); brass(hz('A4'), t + 0.36, 0.7, 0.07, d);
      noise(t + 0.3, 0.8, 0.035, d, { filter:'highpass', f:6000, a:0.1 });
    },
    abBuy: (t, d) => { ['A5', 'E6', 'A6'].forEach((n, i) => osc('sine', hz(n), t + i * 0.05, 0.4, 0.045, d)); osc('triangle', hz('A3'), t, 0.35, 0.07, d, { f2:hz('A4') }); },
    abCast: (t, d) => { osc('sine', 660, t, 0.35, 0.055, d, { f2:1320 }); osc('triangle', 990, t + 0.05, 0.3, 0.035, d); },
    abBurst: (t, d) => { for (let i = 0; i < 5; i++) { osc('sawtooth', 1300 - i * 60, t + i * 0.06, 0.12, 0.045, d, { f2:260, filter:'lowpass', ff:3000 }); crack(t + i * 0.06, 0.06, d, 3000); } },
    abStag: (t, d) => { // galloping hooves under a silver chord
      for (let i = 0; i < 8; i++) noise(t + i * 0.09 + (i % 2) * 0.03, 0.04, 0.11, d, { filter:'bandpass', f:500, q:3 });
      bell([1175, 1568, 2349], t, 0.9, 0.035, d);
    },
    abGuard: (t, d) => { [784, 1175, 1568].forEach((f, i) => osc('sine', f, t + i * 0.04, 1.2, 0.03, d, { a:0.1, vib:5, vibDepth:f * 0.005 })); },
    abTriple: (t, d) => { [0, 0.12, 0.24].forEach((dt, i) => bell([1568 + i * 200, 2349 + i * 300], t + dt, 0.6, 0.035, d)); osc('sine', 392, t, 0.8, 0.05, d, { a:0.05 }); },
    abFan: (t, d) => { for (let i = 0; i < 7; i++) osc('sine', 1760 + i * 180 + Math.random() * 100, t + i * 0.035, 0.08, 0.035, d); },
    abDance: (t, d) => { ['E5', 'G#5', 'B5', 'E6', 'B5', 'G#5'].forEach((n, i) => osc('triangle', hz(n), t + i * 0.08, 0.12, 0.045, d)); },
    abBirds: (t, d) => { for (let i = 0; i < 6; i++) osc('sine', 2800 + Math.random() * 1200, t + i * 0.07, 0.07, 0.03, d, { f2:3600 + Math.random() * 1500 }); },
    abPeck: (t, d) => osc('sine', 3400, t, 0.05, 0.026, d, { f2:2600 }),
    abScream: (t, d) => { // a mature mandrake's cry: shrill, wobbling, very loud
      osc('sawtooth', 900, t, 0.9, 0.11, d, { f2:1500, filter:'bandpass', ff:1800, q:2, vib:16, vibDepth:180, a:0.04 });
      osc('square', 1300, t + 0.05, 0.8, 0.045, d, { f2:900, filter:'bandpass', ff:2400, q:3, vib:11, vibDepth:120 });
      noise(t, 0.8, 0.07, d, { filter:'bandpass', f:2600, q:1.5, a:0.05 });
    },
    abSnare: (t, d) => { for (let i = 0; i < 4; i++) osc('sawtooth', 80 + Math.random() * 40, t + i * 0.12, 0.3, 0.045, d, { f2:50, filter:'lowpass', ff:400 }); noise(t, 0.6, 0.05, d, { filter:'bandpass', f:600, f2:300, q:2 }); },
    abWillow: (t, d) => { noise(t, 0.25, 0.13, d, { filter:'bandpass', f:400, f2:1600, q:1.5 }); thump(t + 0.18, 120, 50, 0.2, 0.23, d); noise(t + 0.18, 0.1, 0.16, d, { filter:'lowpass', f:900 }); },
    abDragon: (t, d) => { osc('sawtooth', 240, t, 0.9, 0.11, d, { f2:110, filter:'lowpass', ff:900, vib:9, vibDepth:20 }); noise(t, 0.9, 0.13, d, { filter:'bandpass', f:800, f2:3000, q:1, a:0.1 }); for (let i = 0; i < 10; i++) noise(t + 0.3 + Math.random() * 0.6, 0.02, 0.05, d, { filter:'highpass', f:4000 }); },
    abSwamp: (t, d) => { for (let i = 0; i < 6; i++) osc('sine', 120 + Math.random() * 80, t + i * 0.09, 0.12, 0.07, d, { f2:260 + Math.random() * 120 }); noise(t, 0.5, 0.045, d, { filter:'lowpass', f:500 }); },
    abFinale: (t, d) => { for (let i = 0; i < 5; i++) noise(t + i * 0.07, 0.35, 0.065, d, { filter:'bandpass', f:600, f2:4200, q:2.5, a:0.04 }); },
    abPig: (t, d) => { osc('sawtooth', 520, t, 0.18, 0.07, d, { f2:380, filter:'bandpass', ff:1100, q:4, vib:30, vibDepth:40 }); },
    abPigHit: (t, d) => { // "oink"
      osc('sawtooth', 420, t, 0.22, 0.11, d, { f2:300, filter:'bandpass', ff:900, q:5, vib:28, vibDepth:35 });
      osc('sawtooth', 380, t + 0.25, 0.16, 0.08, d, { f2:280, filter:'bandpass', ff:850, q:5, vib:28, vibDepth:35 });
    },
    abBark: (t, d) => { for (let k = 0; k < 2; k++) { osc('sawtooth', 330, t + k * 0.22, 0.12, 0.13, d, { f2:180, filter:'bandpass', ff:900, q:2 }); noise(t + k * 0.22, 0.08, 0.09, d, { filter:'bandpass', f:1200, q:2 }); } },
    abBite: (t, d) => { noise(t, 0.06, 0.11, d, { filter:'bandpass', f:1500, q:2 }); osc('square', 200, t, 0.06, 0.045, d, { f2:120 }); },
    abMotor: (t, d) => { // the flying motorbike: an engine rev and a roar of fire
      osc('sawtooth', 70, t, 1.1, 0.13, d, { f2:190, filter:'lowpass', ff:700, ff2:1600, vib:30, vibDepth:12, glide:0.6 });
      osc('square', 72, t, 1.1, 0.045, d, { f2:195, filter:'lowpass', ff:500, glide:0.6 });
      noise(t + 0.3, 0.8, 0.11, d, { filter:'bandpass', f:700, f2:2600, q:1, a:0.08 });
    },
    abMarch: (t, d) => { for (let i = 0; i < 6; i++) { bell([523 + (i % 2) * 40, 1290, 2211], t + i * 0.14, 0.18, 0.035, d); thump(t + i * 0.14, 90, 50, 0.08, 0.11, d); } },
    abTeacup: (t, d) => { noise(t, 0.3, 0.13, d, { filter:'lowpass', f:1400, f2:300 }); bell([2637, 3951, 5274], t + 0.15, 0.7, 0.045, d); },
    abBoulder: (t, d) => { noise(t, 0.3, 0.09, d, { filter:'bandpass', f:300, f2:900, q:1.2 }); osc('sine', 140, t, 0.25, 0.09, d, { f2:90 }); },
    abBoulderHit: (t, d) => { thump(t, 70, 30, 0.6, 0.45, d); noise(t, 0.5, 0.27, d, { filter:'lowpass', f:700, f2:120 }); for (let i = 0; i < 6; i++) noise(t + 0.05 + Math.random() * 0.3, 0.03, 0.07, d, { filter:'bandpass', f:1800, q:2 }); },
    abTree: (t, d) => { noise(t, 0.5, 0.18, d, { filter:'bandpass', f:250, f2:1400, q:1.2, a:0.1 }); thump(t + 0.35, 60, 28, 0.4, 0.36, d); noise(t + 0.35, 0.3, 0.18, d, { filter:'lowpass', f:600 }); },
    abGoats: (t, d) => { for (let i = 0; i < 12; i++) noise(t + i * 0.07 + Math.random() * 0.03, 0.04, 0.09, d, { filter:'bandpass', f:450 + Math.random() * 200, q:3 }); bell([1047, 1568], t, 0.8, 0.03, d); },
    abBigPatronus: (t, d) => { choir(['D5', 'F#5', 'A5'], t, 1.2, 0.03, d); bell([1175, 1760, 2349, 3136], t, 1.4, 0.045, d); noise(t, 1, 0.045, d, { filter:'highpass', f:5000, a:0.2 }); },
    abRally: (t, d) => { brass(hz('G4'), t, 0.25, 0.08, d); brass(hz('C5'), t + 0.2, 0.5, 0.09, d); snare(t, 0.07, d); snare(t + 0.2, 0.07, d); },
    abSnakeSlay: (t, d) => { noise(t, 0.2, 0.18, d, { filter:'bandpass', f:1000, f2:5000, q:1.4 }); bell([1568, 2637, 3520, 5274], t + 0.12, 0.9, 0.06, d); thump(t + 0.12, 110, 45, 0.4, 0.27, d); },
    abHares: (t, d) => { for (let i = 0; i < 5; i++) osc('sine', 1568 + i * 220, t + i * 0.06, 0.4, 0.026, d); },
    abRoar: (t, d) => { // the lion hat roars
      osc('sawtooth', 110, t, 1, 0.15, d, { f2:70, filter:'lowpass', ff:700, ff2:300, vib:22, vibDepth:14, a:0.05 });
      noise(t, 1, 0.15, d, { filter:'bandpass', f:500, f2:220, q:1.2, a:0.05 });
    },
    abLynx: (t, d) => { osc('sine', 1760, t, 0.4, 0.035, d, { f2:2637 }); noise(t, 0.15, 0.045, d, { filter:'highpass', f:4000 }); },
    abStorm: (t, d) => { thump(t, 55, 30, 1.2, 0.27, d); noise(t, 1.2, 0.16, d, { filter:'lowpass', f:900, f2:150, a:0.02 }); },
    abThunder: (t, d) => { crack(t, 0.28, d, 2000); noise(t + 0.02, 0.5, 0.18, d, { filter:'lowpass', f:1200, f2:160 }); thump(t, 80, 35, 0.4, 0.23, d); },
    abDuel: (t, d) => { for (let i = 0; i < 4; i++) { osc('sawtooth', 900 - i * 50, t + i * 0.09, 0.14, 0.07, d, { f2:300, filter:'lowpass', ff:2600 }); crack(t + i * 0.09, 0.05, d, 3500); } },
    abSoap: (t, d) => { for (let i = 0; i < 8; i++) osc('sine', 900 + Math.random() * 1400, t + Math.random() * 0.5, 0.05, 0.026, d, { f2:2200 + Math.random() * 1500 }); noise(t, 0.6, 0.045, d, { filter:'highpass', f:3000, a:0.05 }); },
    abGust: (t, d) => { noise(t, 0.7, 0.18, d, { filter:'bandpass', f:300, f2:1200, q:1, a:0.15 }); noise(t + 0.15, 0.5, 0.09, d, { filter:'bandpass', f:900, f2:300, q:1.2 }); },
    abFury: (t, d) => { osc('sawtooth', 1900, t, 0.6, 0.09, d, { f2:1000, filter:'bandpass', ff:2400, q:2, vib:24, vibDepth:120 }); },
    abStars: (t, d) => { for (let i = 0; i < 3; i++) osc('sine', 2400 - i * 200, t + i * 0.12, 0.6, 0.035, d, { f2:600 }); },
    abStarHit: (t, d) => { noise(t, 0.4, 0.2, d, { filter:'lowpass', f:2000, f2:200 }); thump(t, 120, 45, 0.3, 0.18, d); bell([2093, 3136], t, 0.5, 0.026, d); },
    abArrows: (t, d) => { for (let i = 0; i < 12; i++) noise(t + i * 0.07 + Math.random() * 0.04, 0.05, 0.045, d, { filter:'bandpass', f:2500 + Math.random() * 1500, q:3 }); },
    abElves: (t, d) => { for (let i = 0; i < 5; i++) { noise(t + i * 0.05, 0.03, 0.11, d, { filter:'highpass', f:1800 }); osc('square', 600 + i * 90, t + i * 0.05, 0.05, 0.026, d, { f2:300 }); } },
    abElfPop: (t, d) => { crack(t, 0.26, d, 1800); osc('square', 160, t, 0.05, 0.09, d, { f2:60 }); },
    // The movable hero, Dumbledore's Army, the wave-call skull
    heroMove: (t, d) => { osc('triangle', hz('E5'), t, 0.09, 0.05, d); osc('triangle', hz('B5'), t + 0.07, 0.12, 0.05, d); },
    heroSelect: (t, d) => { osc('sine', hz('G5'), t, 0.12, 0.055, d); osc('sine', hz('D6'), t + 0.05, 0.16, 0.045, d); },
    heroLevel: (t, d) => { ['C5', 'E5', 'G5', 'C6'].forEach((n, i) => { brass(hz(n), t + i * 0.09, 0.28, 0.06, d); }); bell([2093, 3136, 4186], t + 0.36, 1, 0.045, d); },
    heroDie: (t, d) => { ['A4', 'F4', 'D4'].forEach((n, i) => osc('triangle', hz(n), t + i * 0.16, 0.4, 0.065, d)); noise(t, 0.6, 0.055, d, { filter:'lowpass', f:900, f2:200 }); },
    heroRespawn: (t, d) => { ['D5', 'F#5', 'A5', 'D6'].forEach((n, i) => osc('sine', hz(n), t + i * 0.07, 0.6, 0.04, d)); noise(t, 0.6, 0.035, d, { filter:'highpass', f:5000, a:0.2 }); },
    confringo: (t, d) => { osc('sawtooth', 700, t, 0.12, 0.07, d, { f2:200, filter:'lowpass', ff:2400 }); crack(t + 0.1, 0.35, d, 1500); noise(t + 0.1, 0.7, 0.38, d, { filter:'lowpass', f:2600, f2:140 }); thump(t + 0.1, 75, 30, 0.6, 0.42, d); },
    arresto: (t, d) => { [1568, 1175, 880, 659].forEach((f, i) => osc('sine', f, t + i * 0.09, 0.7, 0.04, d, { vib:4, vibDepth:f * 0.01 })); osc('sine', 220, t, 1.1, 0.055, d, { f2:110, a:0.1 }); },
    incarcerous: (t, d) => { for (let i = 0; i < 5; i++) noise(t + i * 0.06, 0.08, 0.09, d, { filter:'bandpass', f:900 + i * 150, f2:400, q:3 }); osc('triangle', 180, t + 0.3, 0.2, 0.07, d, { f2:120 }); },
    daCall: (t, d) => { // Dumbledore's Army answers: a bright call, a brass chord and a rush of feet
      bell([1568, 2349, 3136], t, 0.6, 0.045, d);
      ['G4', 'C5', 'E5'].forEach((n, i) => brass(hz(n), t + 0.08 + i * 0.06, 0.4, 0.055, d));
      noise(t, 0.4, 0.06, d, { filter:'bandpass', f:600, f2:2400, q:1.5, a:0.05 });
      for (let i = 0; i < 8; i++) noise(t + 0.2 + i * 0.07 + Math.random() * 0.03, 0.04, 0.05, d, { filter:'bandpass', f:450 + Math.random() * 250, q:3 });
    },
  };
  // Boss entrance voices (played by bossIntro from the spawned boss's enemy key)
  const BOSS_VOICE = {
    voldemort: (t, d) => { SFX.hiss(t, d); choir(['C3', 'F#3', 'C4'], t, 1.6, 0.03, d); },
    nagini: (t, d) => SFX.hiss(t, d),
    bazilliszkusz: (t, d) => { SFX.hiss(t, d); thump(t + 0.2, 50, 30, 1, 0.25, d); },
    mennydorgo: (t, d) => SFX.roar(t, d),
    fenrir: (t, d) => SFX.howl(t, d),
    bellatrix: (t, d) => SFX.cackle(t, d),
    aragog: (t, d) => SFX.chitter(t, d),
    mosag: (t, d) => SFX.chitter(t, d),
    bolyhoska: (t, d) => SFX.beastGrowl(t, d),
    dolohov: (t, d) => SFX.deepZap(t, d),
    lucius: (t, d) => { for (let i = 0; i < 3; i++) thump(t + i * 0.28, 420, 300, 0.05, 0.08, d); bell([622, 932, 1480], t + 0.85, 1.2, 0.03, d); },
    squid: (t, d) => { for (let i = 0; i < 10; i++) osc('sine', 120 + Math.random() * 160, t + i * 0.08, 0.12, 0.08, d, { f2:300 + Math.random() * 200 }); thump(t, 45, 28, 1.2, 0.3, d); },
  };

  /* ---------- Mixing tables ---------- */
  // Minimum gap (s) between two plays of the same sound (prevents a wall of noise with many towers)
  const LIMIT = { knife:0.05, bow:0.08, hareChime:0.6, slash:0.06, coin:0.05, hit:0.03, charm:0.05, stupor:0.04, clang:0.25, stomp:0.22, stompSmall:0.3, whoosh:0.15, rise:0.3, domeHit:0.3, crit:0.1, growl:0.08, squish:0.06, poof:0.06,
    bonk:0.1, disarm:0.15, zapHit:0.06, mollyBurst:0.06, claw:0.2, thunk:0.05, resist:0.25, poison:0.4, sizzle:0.3, swordRing:0.12, thud:0.08, groan:0.15, icy:0.08,
    howl:1.5, avada:0.3, hiss:1.2, goat:0.5, protego:0.3, bombarda:0.15, bigBang:0.15, bang:0.05, patronus:0.12, transform:0.1,
    masterUp:0.3, abBuy:0.1, abCast:0.25, abBurst:0.3, abReducto:0.3, abReductoHit:0.2, abStag:0.6, abGuard:0.5, abTriple:0.4, abFan:0.3, abDance:0.5,
    abBirds:0.4, abPeck:0.06, abScream:0.6, abSnare:0.4, abWillow:0.2, abDragon:0.6, abSwamp:0.5, abFinale:0.4, abPig:0.3, abPigHit:0.3, abBark:0.5, abBite:0.2,
    abMotor:0.8, abMarch:0.6, abTeacup:0.3, abBoulder:0.3, abBoulderHit:0.2, abTree:0.4, abGoats:0.6, abBigPatronus:0.6, abRally:0.5, abSnakeSlay:0.3,
    abHares:0.4, abRoar:0.6, abLynx:0.3, abStorm:0.6, abThunder:0.08, abDuel:0.3, abSoap:0.5, abGust:0.4, abFury:0.4, abStars:0.4, abStarHit:0.12,
    abArrows:0.5, abElves:0.5, abElfPop:0.15, bossIntro:1, eliteIntro:1,
    heroBolt:0.15, heroHit:0.12, heroMove:0.15, heroSelect:0.15, heroLevel:0.5, heroDie:1, heroRespawn:1, confringo:0.3, arresto:0.5, incarcerous:0.5, daCall:0.5, skull:0.3, word:0.2, pause:0.1,
    telegraph:0.25, parry:0.2, phase:1, earlyCall:0.4, synergy:0.5, newEnemy:0.6,
    incendioRoar:0.3, freezeCrack:0.2, ultBoom:1, disapparate:0.05, dementorFade:0.2, levelUpFlourish:0.15,
    spellStupor:0.15, spellProtegoMax:0.5, spellPatronum:0.8, spellLumos:0.4, spellReducto:0.3, spellAguamenti:0.4,
    dragonBreath:1.5, beastGrowl:1.5, roar:1.5, chitter:0.5, drip:0.3, icyWind:1, starAward:1, cardDrop:0.3, click:0.03, select:0.04 };
  // Voice cap per name (default: 4, priority >= 3: 3, priority 0: 3)
  const VCAP = { coin:3, hit:3, hitStupor:3, hitCharm:3, cricket:2, owl:1, stomp:2, stompSmall:2, bombarda:2, bigBang:2, bang:3, thud:2, poof:3, squish:3, disapparate:3, dementorFade:2, icy:3,
    horn:1, bossHorn:1, bossIntro:1, castle:2, ultBoom:1, starAward:1, howl:1, avada:2, hiss:2, cackle:1, roar:1, dragonBreath:1, beastGrowl:1, drip:2, word:2, click:2, select:2 };
  // Priority: 4 = always (wave, boss, castle, rewards), 3 = UI and the player's actions, 2 = deaths / abilities, 1 = shots, 0 = hits and ambience
  const PRI = Object.create(null);
  const setPri = (p, names) => names.split(' ').forEach(n => { PRI[n] = p; });
  setPri(4, 'bossIntro bossHorn horn phase castle win ultBoom starAward cardDrop earlyCall newEnemy heroDie heroLevel masterUp eliteIntro');
  // stupor / patronus / icy are also the shots of whole tower rows: they rank as shots (the player's own spells use spell*)
  setPri(3, 'click select pause spellStupor protego spellProtegoMax spellPatronum bang incendioRoar freezeCrack transform charm bombarda bigBang hareChime spellLumos spellReducto spellAguamenti abReducto place upgrade sell levelUpFlourish abBuy telegraph parry avada turner daCall heroSelect heroMove heroRespawn synergy skull domeHit');
  setPri(1, 'stupor patronus');
  setPri(2, 'icy poof thud growl squish groan disapparate dementorFade hiss howl cackle roar chitter beastGrowl apparate whoosh rise dragonBreath confringo arresto incarcerous');
  setPri(0, 'hit hitStupor hitCharm hitBolt coin crit bonk thunk resist poison sizzle zapHit mollyBurst claw heroHit cricket owl drip icyWind word abPeck stomp stompSmall clank');
  // Approximate length (s) of each sound, for the voice bookkeeping (default 0.5)
  const DUR = { howl:2.4, avada:1.4, bigBang:1.6, bombarda:1.3, bossIntro:2.2, patronus:1.2, spellPatronum:1.7, protego:1.2, spellProtegoMax:1.8, castle:1.4, ultBoom:1.8,
    incendioRoar:1.1, dementorFade:1.7, horn:1.5, bossHorn:1.8, win:1.2, cackle:1, phase:1.4, upgrade:0.9, masterUp:1.2, starAward:2.4, cardDrop:1.4, spellLumos:1.1,
    hiss:1, roar:1.4, dragonBreath:1.2, beastGrowl:1, abBigPatronus:1.4, abMotor:1.2, abStorm:1.2, abGuard:1.3, abScream:0.9, owl:1.1, cricket:0.15, coin:0.15, hit:0.1,
    click:0.06, select:0.17, word:0.07, stupor:0.2, charm:0.15, knife:0.1, thunk:0.1, hitStupor:0.12, hitCharm:0.13, drip:0.13 };
  // Random pitch variation (+-); musical sounds stay in tune
  const VAR = Object.create(null);
  'horn bossHorn win upgrade sell masterUp heroLevel heroRespawn heroDie synergy newEnemy earlyCall starAward cardDrop levelUpFlourish abBuy click select pause protego spellProtegoMax spellPatronum patronus daCall abRally phase bossIntro abBigPatronus hareChime'
    .split(' ').forEach(n => { VAR[n] = 0; });
  VAR.coin = 0.06; VAR.hit = 0.08; VAR.stomp = 0.08; VAR.stompSmall = 0.1; VAR.poof = 0.06; VAR.squish = 0.08; VAR.disapparate = 0.05;
  // Reverb send per sound (default 0.15)
  const WET = { patronus:0.6, upgrade:0.4, castle:0.5, domeHit:0.7, owl:0.8, horn:0.45, bossHorn:0.5, win:0.4, cackle:0.35, bigBang:0.4, bang:0.25, icy:0.5, mandrake:0.3, clank:0.3,
    howl:0.75, avada:0.5, hiss:0.2, goat:0.5, protego:0.6, bombarda:0.4,
    masterUp:0.5, abBuy:0.4, abStag:0.5, abGuard:0.6, abTriple:0.6, abBigPatronus:0.7, abHares:0.5, abScream:0.4, abRoar:0.4, abStorm:0.5, abThunder:0.4,
    abSnakeSlay:0.4, abTeacup:0.4, bossIntro:0.6, eliteIntro:0.5, abRally:0.4, heroLevel:0.5, heroRespawn:0.6, confringo:0.4, arresto:0.6, daCall:0.45,
    parry:0.5, phase:0.6, synergy:0.5, newEnemy:0.5, earlyCall:0.3,
    incendioRoar:0.35, freezeCrack:0.5, ultBoom:0.7, disapparate:0.3, dementorFade:0.8, levelUpFlourish:0.45, spellStupor:0.3, spellProtegoMax:0.7, spellPatronum:0.75,
    spellLumos:0.6, spellReducto:0.35, spellAguamenti:0.3, roar:0.5, dragonBreath:0.5, beastGrowl:0.4, chitter:0.3, drip:0.9, icyWind:0.6, starAward:0.5, cardDrop:0.5,
    click:0.04, select:0.1, coin:0.08, hit:0.05 };
  // Music ducking under the big hits (depth 0..1)
  const DUCK = { bombarda:0.45, bigBang:0.35, bossIntro:0.5, bossHorn:0.35, phase:0.45, ultBoom:0.5, castle:0.15, avada:0.15, abBigPatronus:0.25, spellPatronum:0.3, roar:0.35, horn:0.2, eliteIntro:0.3 };

  /* ---------- Voice manager ---------- */
  // 24 voices: with 30 a dense late wave overloaded the audio thread on a laptop (dropouts heard as jammed sounds)
  const MAXV = 24;
  function gameSpeed() {
    try { if (typeof B !== 'undefined' && B && B.speed > 1) return Math.min(3, B.speed); } catch (e) { /* no battle */ }
    return 1;
  }
  // Token bucket for the small sounds (shots, hits): at most BUDGET_RATE starts per second, bursts of BUDGET_MAX
  const BUDGET_RATE = 24, BUDGET_MAX = 6;
  let tokens = BUDGET_MAX, tokenT = 0;
  function budget(now) {
    tokens = Math.min(BUDGET_MAX, tokens + Math.max(0, now - tokenT) * BUDGET_RATE); tokenT = now;
    if (tokens < 1) return false;
    tokens -= 1; return true;
  }
  let mix = { slots:[] };
  function purge(now) {
    const s = mix.slots; let w = 0;
    for (let i = 0; i < s.length; i++) if (s[i].end > now) s[w++] = s[i];
    s.length = w;
  }
  function kill(i, now) {
    const v = mix.slots[i];
    try { const p = v.g.gain; hold(p, now); p.linearRampToValueAtTime(0, now + 0.04); } catch (e) { /* already gone */ }
    mix.slots.splice(i, 1); stats.stolen++;
  }
  function admit(name, pri, now) {
    purge(now);
    const s = mix.slots; let same = 0, oldest = -1;
    for (let i = 0; i < s.length; i++) if (s[i].name === name) { same++; if (oldest < 0 || s[i].end < s[oldest].end) oldest = i; }
    const cap = VCAP[name] || (pri >= 3 || pri === 0 ? 3 : 4);
    if (same >= cap) { if (pri < 3) return false; kill(oldest, now); }
    if (s.length >= MAXV) {
      let lo = 0;
      for (let i = 1; i < s.length; i++) if (s[i].pri < s[lo].pri || (s[i].pri === s[lo].pri && s[i].end < s[lo].end)) lo = i;
      if (s[lo].pri < pri || (s[lo].pri === pri && pri >= 3)) kill(lo, now); else return false;
    }
    return true;
  }

  function sfx(name, o) {
    if (!ac || !N || (settings.muted && !offline) || !SFX[name]) return;
    o = o || NOOPT;
    const now = o.at != null ? o.at : ac.currentTime;
    const pri = PRI[name] == null ? 1 : PRI[name];
    // At 2x / 3x game speed the shots and hits come 2-3 times as often: stretch their gaps so the number of sounds
    // per real second (and the load on the audio thread) stays that of normal speed
    const gap = (LIMIT[name] == null ? 0.03 : LIMIT[name]) * (pri <= 2 && !offline ? gameSpeed() : 1), lp = lastPlayed[name];
    if (lp != null && now >= lp && now - lp < gap) { stats.gapped++; return; }
    if (pri <= 1 && !offline && !budget(now)) { stats.budget = (stats.budget || 0) + 1; return; }
    if (!admit(name, pri, now)) { stats.dropped++; return; }
    lastPlayed[name] = now;
    let pan = 0;
    if (o.x != null) { const w = (typeof LW === 'number' && LW > 0) ? LW : 960; pan = Math.max(-0.7, Math.min(0.7, ((o.x / w) * 2 - 1) * 0.7)); }
    const d = out(pan, WET[name] == null ? 0.15 : WET[name]);
    let vol = o.vol == null ? 1 : o.vol;
    const va = VAR[name] == null ? 0.035 : VAR[name];
    if (va) { PV = 1 + (Math.random() * 2 - 1) * va; vol *= 0.9 + Math.random() * 0.2; }
    const busy = mix.slots.length;
    if (pri <= 1 && busy > 12) vol *= Math.max(0.55, 1 - (busy - 12) * 0.025); // a crowded mix: the small sounds step back
    d.gain.value = vol;
    try { SFX[name](now + 0.005, d, o); } catch (e) { stats.sfxErrors = (stats.sfxErrors || 0) + 1; if (stats.sfxErrors < 5) console.warn('sfx', name, e); } finally { PV = 1; }
    mix.slots.push({ name, pri, end:now + (DUR[name] || 0.5), g:d });
    stats.played++;
    if (DUCK[name]) duck(DUCK[name], now);
  }

  /* ---------- Music instruments (cheap: one filter and one envelope per chord) ---------- */
  function vca(t, a, peak, holdT, rel, d) {
    const g = ac.createGain(), p = g.gain, h = Math.max(a, holdT);
    p.value = 0; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + a);
    p.setValueAtTime(peak, t + h); p.setTargetAtTime(0, t + h, rel * 0.25);
    g.connect(d); return g;
  }
  function pk(t, peak, dec, d) { // percussive envelope
    const g = ac.createGain(), p = g.gain;
    p.value = 0; p.setValueAtTime(0, t); p.linearRampToValueAtTime(peak, t + 0.003); p.setTargetAtTime(0, t + 0.003, dec * 0.22);
    g.connect(d); return g;
  }
  function vo(type, f, t, end, dest, det) { const v = ac.createOscillator(); v.type = type; v.frequency.value = f; if (det) v.detune.value = det; v.connect(dest); v.start(t); v.stop(end); return v; }
  function flt(f, q, dest, type) { const b = ac.createBiquadFilter(); b.type = type || 'lowpass'; b.frequency.value = f; b.Q.value = q || 0.7; b.connect(dest); return b; }
  function lfo(rate, depth, t, end) { const l = ac.createOscillator(); l.frequency.value = rate; const g = ac.createGain(); g.gain.value = depth; l.connect(g); l.start(t); l.stop(end); return g; }
  function nz(t, dur, dest) { const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true; s.connect(dest); s.start(t, Math.random() * 1.5); s.stop(t + dur); return s; }

  function mStrings(ms, t, dur, vol, d, cut) {
    const end = t + dur + 0.9, g = vca(t, Math.min(0.3, dur * 0.3), vol, dur, 0.7, d), f = flt(cut || 1500, 0.6, g), vib = lfo(5.3, 6, t, end);
    for (let i = 0; i < ms.length; i++) { const fr = mf(ms[i]); vib.connect(vo('sawtooth', fr, t, end, f, -7).detune); vib.connect(vo('sawtooth', fr, t, end, f, 7).detune); }
  }
  function mBrass(ms, t, dur, vol, d) {
    const end = t + dur + 0.4, g = vca(t, 0.045, vol, dur, 0.25, d), f = flt(450, 1.1, g), p = f.frequency;
    p.setValueAtTime(450, t); p.linearRampToValueAtTime(2600, t + 0.06); p.setTargetAtTime(1300, t + 0.08, 0.25);
    for (let i = 0; i < ms.length; i++) { const fr = mf(ms[i]); vo('sawtooth', fr, t, end, f, -5); vo('sawtooth', fr, t, end, f, 5); }
  }
  function mHorn(m, t, dur, vol, d) {
    const end = t + dur + 0.5, g = vca(t, 0.08, vol, dur, 0.3, d), f = flt(950, 0.8, g), fr = mf(m);
    vo('triangle', fr, t, end, f); vo('sawtooth', fr, t, end, f, 4);
  }
  function mPluck(m, t, vol, d, dec) {
    dec = dec || 1.2; const fr = mf(m);
    vo('triangle', fr, t, t + dec * 1.3, pk(t, vol, dec, d));
    vo('sine', fr * 2, t, t + dec * 0.6, pk(t, vol * 0.3, dec * 0.4, d));
  }
  function mHarpsi(m, t, vol, d) {
    const fr = mf(m), f = flt(650, 0.7, pk(t, vol, 0.75, d), 'highpass');
    vo('sawtooth', fr, t, t + 0.95, f); vo('sawtooth', fr * 2, t, t + 0.95, f, 4);
  }
  function mMallet(m, t, vol, d) {
    const fr = mf(m);
    vo('sine', fr, t, t + 1.1, pk(t, vol, 0.9, d));
    vo('sine', fr * 3.98, t, t + 0.25, pk(t, vol * 0.3, 0.16, d));
  }
  function mCelesta(m, t, vol, d) {
    const fr = mf(m);
    vo('sine', fr, t, t + 1.6, pk(t, vol, 1.3, d));
    vo('sine', fr * 4, t, t + 0.4, pk(t, vol * 0.28, 0.3, d));
  }
  function mBell(m, t, vol, d, dec) {
    const fr = mf(m), P = [1, 2.76, 5.4, 8.93], A = [1, 0.5, 0.28, 0.14], D = [1, 0.6, 0.35, 0.2];
    for (let i = 0; i < 4; i++) vo('sine', fr * P[i], t, t + dec * D[i] * 1.3, pk(t, vol * A[i], dec * D[i], d));
  }
  function mFiddle(m, t, dur, vol, d) {
    const end = t + dur + 0.3, g = vca(t, 0.035, vol, dur * 0.92, 0.18, d), f = flt(2800, 2.2, g), vib = lfo(5.8, 0, t, end);
    vib.gain.setValueAtTime(0, t); vib.gain.linearRampToValueAtTime(14, t + Math.min(0.3, dur));
    vib.connect(vo('sawtooth', mf(m), t, end, f).detune);
  }
  function mFlute(m, t, dur, vol, d) {
    const end = t + dur + 0.25, fr = mf(m), g = vca(t, 0.06, vol, dur * 0.95, 0.15, d), vib = lfo(5, 8, t, end);
    vib.connect(vo('sine', fr, t, end, g).detune);
    nz(t, 0.14, flt(fr * 2, 2, pk(t, vol * 0.12, 0.12, d), 'bandpass'));
  }
  function mReed(m, t, dur, vol, d) {
    const end = t + dur + 0.2, g = vca(t, 0.03, vol, dur * 0.95, 0.12, d), f = flt(1500, 1, g), vib = lfo(5.5, 10, t, end);
    vib.connect(vo('square', mf(m), t, end, f).detune);
  }
  function mChoir(ms, t, dur, vol, d, vowel) {
    const end = t + dur + 1, g = vca(t, Math.min(0.45, dur * 0.4), vol, dur, 0.8, d), mix2 = ac.createGain(), vib = lfo(4.8, 10, t, end);
    const F = vowel === 'o' ? [[480, 6], [820, 7]] : [[700, 5], [1150, 6]];
    for (let i = 0; i < 2; i++) mix2.connect(flt(F[i][0], F[i][1], g, 'bandpass'));
    for (let i = 0; i < ms.length; i++) vib.connect(vo('sawtooth', mf(ms[i]), t, end, mix2).detune);
  }
  function mOrgan(ms, t, dur, vol, d) {
    const end = t + dur + 0.4, g = vca(t, 0.06, vol, dur, 0.25, d), f = flt(1700, 0.5, g);
    for (let i = 0; i < ms.length; i++) { const fr = mf(ms[i]); vo('square', fr, t, end, f); vo('triangle', fr * 2, t, end, f); }
  }
  function mBass(m, t, dur, vol, d) {
    const fr = mf(m), end = t + dur + 0.25, g = vca(t, 0.008, vol, dur * 0.85, 0.15, d);
    vo('sine', fr, t, end, g); vo('triangle', fr, t, end, g);
  }
  function mPizz(m, t, vol, d) { vo('sawtooth', mf(m), t, t + 0.45, flt(900, 1, pk(t, vol, 0.35, d))); }
  function mStacc(m, t, vol, d) { const fr = mf(m), f = flt(2200, 0.8, pk(t, vol, 0.18, d)); vo('sawtooth', fr, t, t + 0.25, f, -6); vo('sawtooth', fr, t, t + 0.25, f, 6); }
  // Percussion
  function mKick(t, vol, d) { const v = vo('sine', 120, t, t + 0.5, pk(t, vol, 0.4, d)); v.frequency.setValueAtTime(120, t); v.frequency.exponentialRampToValueAtTime(42, t + 0.14); }
  function mTimp(m, t, vol, d) {
    const fr = mf(m), v = vo('sine', fr * 1.06, t, t + 1.2, pk(t, vol, 1.0, d));
    v.frequency.setValueAtTime(fr * 1.06, t); v.frequency.exponentialRampToValueAtTime(fr, t + 0.1);
    nz(t, 0.12, flt(500, 0.7, pk(t, vol * 0.35, 0.08, d)));
  }
  function mSnare(t, vol, d) { nz(t, 0.2, flt(1900, 0.6, pk(t, vol, 0.15, d), 'bandpass')); vo('triangle', 190, t, t + 0.08, pk(t, vol * 0.5, 0.06, d)); }
  function mHat(t, vol, d) { nz(t, 0.06, flt(7500, 0.7, pk(t, vol, 0.04, d), 'highpass')); }
  function mShaker(t, vol, d) { nz(t, 0.1, flt(5500, 1, pk(t, vol, 0.07, d), 'bandpass')); }
  function mFrame(t, vol, d, f0) { const v = vo('sine', f0 || 160, t, t + 0.25, pk(t, vol, 0.2, d)); v.frequency.setValueAtTime(f0 || 160, t); v.frequency.exponentialRampToValueAtTime((f0 || 160) * 0.45, t + 0.08); nz(t, 0.06, flt(1500, 0.7, pk(t, vol * 0.4, 0.04, d))); }
  function mTaiko(t, vol, d) { const v = vo('sine', 88, t, t + 0.7, pk(t, vol, 0.6, d)); v.frequency.setValueAtTime(88, t); v.frequency.exponentialRampToValueAtTime(46, t + 0.2); nz(t, 0.15, flt(300, 0.7, pk(t, vol * 0.5, 0.12, d))); }
  function mTick(t, vol, d) { vo('square', 2900, t, t + 0.04, flt(3000, 6, pk(t, vol, 0.025, d), 'bandpass')); }
  function mRim(t, vol, d) { vo('sine', 1700, t, t + 0.05, pk(t, vol, 0.03, d)); nz(t, 0.08, flt(2500, 2, pk(t, vol * 0.6, 0.02, d), 'bandpass')); }
  function mSwell(t, dur, vol, d) { const g = ac.createGain(), p = g.gain; p.value = 0; p.setValueAtTime(0, t); p.linearRampToValueAtTime(vol, t + dur); p.setTargetAtTime(0, t + dur, 0.08); g.connect(d); nz(t, dur + 0.5, flt(5000, 0.5, g, 'highpass')); }
  function mCrash(t, vol, d) { nz(t, 1.8, flt(4000, 0.4, pk(t, vol, 1.4, d), 'highpass')); }

  function lead(inst, m, t, dur, vol, d) {
    switch (inst) {
      case 'fiddle': mFiddle(m, t, dur, vol, d); break;
      case 'flute': mFlute(m, t, dur, vol, d); break;
      case 'reed': mReed(m, t, dur, vol, d); break;
      case 'brass': mBrass([m], t, dur, vol, d); break;
      case 'horn': mHorn(m, t, dur, vol, d); break;
      case 'strings': mStrings([m], t, dur, vol, d, 2800); break;
      case 'choir': mChoir([m], t, dur, vol, d, 'o'); break;
      case 'harpsi': mHarpsi(m, t, vol, d); break;
      case 'mallet': mMallet(m, t, vol, d); break;
      case 'celesta': mCelesta(m, t, vol, d); break;
      case 'pluck': mPluck(m, t, vol, d); break;
      default: mStacc(m, t, vol, d);
    }
  }
  function pluckish(inst, m, t, vol, d) {
    switch (inst) {
      case 'pluck': mPluck(m, t, vol, d, 0.9); break;
      case 'harpsi': mHarpsi(m, t, vol, d); break;
      case 'mallet': mMallet(m, t, vol, d); break;
      case 'celesta': mCelesta(m, t, vol, d); break;
      case 'pizz': mPizz(m, t, vol, d); break;
      default: mStacc(m, t, vol, d);
    }
  }

  /* ---------- Score helpers ---------- */
  // "D5:2 F5 r:1" -> [[midi|null, length], ...]; the default length is 1 unit
  function seq(str) { return str.trim().split(/\s+/).map(tok => { const p = tok.split(':'); return [p[0] === 'r' ? null : midi(p[0]), p[1] ? +p[1] : 1]; }); }
  // A melody over several bars -> bars[k] = [[midi, offset, length], ...] (units: steps of the track)
  function line(str, barLen, name) {
    const bars = []; let pos = 0;
    for (const [m, len] of seq(str)) {
      const b = Math.floor(pos / barLen + 1e-9);
      if (!bars[b]) bars[b] = [];
      if (m != null) bars[b].push([m, pos - b * barLen, len]);
      pos += len;
    }
    const n = Math.round(pos / barLen);
    if (Math.abs(n * barLen - pos) > 1e-6) console.warn('AUDIO: melody "' + name + '" does not fill whole bars', pos, barLen);
    for (let k = 0; k < n; k++) bars[k] = bars[k] || [];
    bars.length = n; bars.total = pos;
    return bars;
  }
  // "A2:A3,C4,E4 D2:F#3,A3,D4" -> [{ b:midi, c:[midi...] }, ...]
  function prog(str) { return str.trim().split(/\s+/).map(tok => { const [b, c] = tok.split(':'); return { b:midi(b), c:c.split(',').map(midi) }; }); }
  function playLine(bar, t, unit, inst, vol, d, shift) {
    if (!bar) return;
    for (let k = 0; k < bar.length; k++) { const n = bar[k]; lead(inst, n[0] + (shift || 0), t + n[1] * unit, n[2] * unit * 0.94, vol, d); }
  }

  /* ---------- Battle themes (original), rendered by one adaptive engine ----------
   * Units: a bar has beats x sub steps; melodies count in steps. Layers: L0 calm (between waves), L1 a wave is on,
   * L2 the second third of the level, L3 the last quarter or danger (elite / low castle). Boss layer: while a boss is
   * on the field, the boss progression, choir, taiko and the boss motif take over. */
  const THEMES = {
    // Roxmorts: a lively jig in A Dorian, 6/8. Fiddle tune, lute-like harp, frame drum and shaker.
    village: { label:'Roxmorts', key:'A dorian', bpm:100, beats:2, sub:3, wet:0.3,
      prog:'A2:A3,C4,E4 D2:F#3,A3,D4 A2:A3,C4,E4 G2:G3,B3,D4 A2:A3,C4,E4 D2:F#3,A3,D4 C2:G3,C4,E4 E2:G#3,B3,E4',
      pad:'strings', padVol:0.018, padCut:1300,
      ost:{ inst:'pluck', pat:[0, 1, 2, 3, 2, 1], vol:0.05 },
      bass:{ inst:'pizz', pat:[0, null, null, 7, null, null], vol:0.1 },
      perc:{ kind:'frame', kick:[0, 3], snare:[], hat:[1, 2, 4, 5] },
      mel:{ inst:'fiddle', vol:0.06, str:'E5:2 A5 A5:2 B5 A5 F#5 D5 F#5:2 A5 E5:2 C5 E5 A5 C6 B5:2 G5 D5:3 E5:2 A5 A5 B5 C6 D6:2 C6 B5 A5 F#5 G5 E5 C5 D5 B4 G4 A4:3 E5 A5:2' },
      cnt:{ inst:'flute', vol:0.035, str:'C5:6 D5:3 A4:3 C5:6 D5:6 E5:6 F#5:3 D5:3 E5:3 D5:3 B4:6' },
      calm:'celesta',
      boss:{ prog:'A2:A3,C4,E4 Bb1:Bb3,D4,F4 A2:A3,C4,E4 E2:G#3,B3,E4', motif:'A3:3 C4 B3 A3 Bb3:6 A3:2 E4:4 G#3:6' } },
    // The Forbidden Forest: E minor with a Phrygian F, 4/4. Pizzicato in 3+3+2, toms, a lonely flute, a low horn.
    forest: { label:'Tiltott Rengeteg', key:'E minor (phrygian)', bpm:96, beats:4, sub:4, wet:0.45,
      prog:'E2:E3,G3,B3 C2:E3,G3,C4 E2:E3,G3,B3 F2:F3,A3,C4 A1:A3,C4,E4 C2:G3,C4,E4 B1:B3,D#4,F#4 B1:B3,D#4,F#4',
      pad:'strings', padVol:0.016, padCut:1000,
      ost:{ inst:'pizz', pat:[0, null, 2, 0, null, 2, 1, null, 0, null, 2, 0, null, 2, 3, null], vol:0.07 },
      bass:{ inst:'bass', pat:[0, null, null, 0, null, null, 0, null, 0, null, null, 0, null, null, 7, null], vol:0.07 },
      perc:{ kind:'tom', kick:[0, 6, 8, 14], snare:[4, 12], hat:[2, 6, 10, 14] },
      mel:{ inst:'flute', vol:0.055, str:'B4:6 C5:2 B4:4 G4:4 E5:8 D5:4 C5:4 B4:6 G4:2 A4:4 B4:4 C5:12 r:4 A4:6 C5:2 E5:4 A5:4 G5:6 E5:2 C5:8 D#5:4 F#5:4 A5:4 F#5:4 B4:12 r:4' },
      cnt:{ inst:'horn', vol:0.04, str:'E4:16 E4:8 G4:8 G4:16 A4:16 E4:16 E4:16 F#4:16 D#4:16' },
      calm:'flute',
      boss:{ prog:'E2:E3,G3,B3 F2:F3,A3,C4 E2:E3,G3,A#3 B1:B2,D#3,F#3', motif:'E3:4 F3:4 E3:2 B2:6 F3:8 A3:4 G3:4 E3:4 G3:4 A#3:8 B3:16' } },
    // The Black Lake and the grounds: B minor, a slow rolling 6/8. Harp arpeggios, oboe, string swells.
    lake: { label:'Fekete-tó', key:'B minor', bpm:76, beats:2, sub:3, wet:0.55,
      prog:'B1:B3,D4,F#4 G1:B3,D4,G4 D2:A3,D4,F#4 A1:A3,C#4,E4 B1:B3,D4,F#4 E2:B3,E4,G4 F#1:A#3,C#4,E4 F#1:A#3,C#4,F#4',
      pad:'strings', padVol:0.02, padCut:1200,
      ost:{ inst:'pluck', pat:[0, 1, 2, 3, 2, 1], vol:0.05 },
      bass:{ inst:'bass', pat:[0, null, null, 7, null, null], vol:0.07 },
      perc:{ kind:'soft', kick:[0], snare:[], hat:[2, 5] },
      mel:{ inst:'reed', vol:0.05, str:'F#5:3 D5:2 B4 D5:2 E5 B4:3 A4:2 D5 F#5:2 A5 G5:3 E5:3 F#5:2 E5 D5:2 C#5 B4:2 E5 G5:3 F#5:2 E5 C#5:2 A#4 C#5:6' },
      cnt:{ inst:'strings', vol:0.026, str:'D4:6 D4:6 F#4:6 E4:6 D4:6 E4:6 E4:6 C#4:6' },
      calm:'celesta',
      boss:{ prog:'B1:B3,D4,F#4 C2:C4,E4,G4 B1:B3,D4,F#4 F#1:A#3,C#4,F#4', motif:'B2:3 C3:2 D3 E3:3 C3:3 B2:2 F#3:4 F#2:6' } },
    // Castle halls and courtyard: a heroic A minor march, 4/4. Spiccato strings, brass tune, snare and a castle bell.
    castle: { label:'Kastély', key:'A minor', bpm:116, beats:4, sub:4, wet:0.5,
      prog:'A1:A3,C4,E4 F1:A3,C4,F4 C2:G3,C4,E4 G1:G3,B3,D4 A1:A3,C4,E4 D2:A3,D4,F4 Bb1:Bb3,D4,F4 E2:G#3,B3,E4',
      pad:'strings', padVol:0.016, padCut:1600,
      ost:{ inst:'stacc', pat:[0, 0, 1, 0, 2, 0, 1, 0, 0, 0, 1, 0, 2, 1, 3, 2], vol:0.035 },
      bass:{ inst:'pizz', pat:[0, null, 0, null, 0, null, 0, null, 0, null, 0, null, 0, null, 7, null], vol:0.09 },
      perc:{ kind:'orch', kick:[0, 8], snare:[4, 12], hat:[2, 6, 10, 14] },
      mel:{ inst:'brass', vol:0.05, str:'A4:4 E4:2 A4:2 C5:6 B4:2 A4:4 C5:4 F5:8 E5:4 D5:2 C5:2 G4:8 B4:4 D5:4 B4:4 G4:4 A4:4 E4:2 A4:2 C5:6 E5:2 F5:6 E5:2 D5:4 A4:4 Bb4:4 D5:4 F5:4 D5:4 E5:8 B4:4 G#4:4' },
      cnt:{ inst:'horn', vol:0.04, str:'C4:16 C4:16 C4:8 E4:8 D4:16 E4:16 F4:8 D4:8 D4:16 B3:16' },
      calm:'celesta',
      colour:(i, t, sp, d, lvl) => { if (lvl >= 1 && i % 8 === 0) mBell(midi('E4'), t, 0.05, d, 2.4); },
      boss:{ prog:'A1:A3,C4,E4 Bb1:Bb3,D4,F4 A1:A3,C4,E4 E2:G#3,B3,E4', motif:'A2:8 C3:4 B2:4 Bb2:12 A2:4 A2:4 E3:4 C3:8 G#2:16' } },
    // The Chamber of Secrets and the dungeons: C# minor, slow and slithering. Low clarinet, choir, drips, hiss.
    chamber: { label:'Titkok Kamrája', key:'C# minor', bpm:88, beats:4, sub:4, wet:0.65,
      prog:'C#2:C#3,E3,G#3 D2:D3,F#3,A3 C#2:C#3,E3,G#3 A1:C#3,E3,A3 F#1:C#3,F#3,A3 G1:D3,G3,B3 G#1:G#2,C3,D#3 G#1:G#2,C3,D#3',
      pad:'choir', padVol:0.014,
      ost:{ inst:'pizz', pat:[0, null, null, 1, null, null, 0, null, null, 2, null, null, 1, null, null, null], vol:0.08 },
      bass:{ inst:'bass', pat:[0, null, null, null, null, null, null, null, 0, null, null, null, null, null, null, null], vol:0.08 },
      perc:{ kind:'dark', kick:[0, 10], snare:[], hat:[4, 12] },
      mel:{ inst:'reed', vol:0.045, str:'G#4:8 A4:4 G#4:4 F#4:8 A4:8 E4:4 G#4:4 C#5:8 C#5:8 E5:8 F#4:8 A4:4 C#5:4 D5:8 B4:8 C5:8 D#5:4 C5:4 G#4:16' },
      cnt:{ inst:'strings', vol:0.022, str:'E4:16 F#4:16 E4:16 E4:16 F#4:16 G4:16 G#4:16 G#4:16' },
      calm:'celesta',
      colour:(i, t, sp, d) => { if (i % 2) mCelesta(midi(i % 4 === 1 ? 'G#6' : 'D#7'), t + sp * 6, 0.018, d); if (i % 4 === 0) mBass(midi('C#1'), t, sp * 60, 0.03, d); },
      boss:{ prog:'C#2:C#3,E3,G#3 D2:D3,F#3,A3 C#2:C#3,E3,G#3 G#1:G#2,C3,D#3', motif:'C#3:8 D3:8 E3:4 D3:4 C#3:8 G#2:8 A2:8 G#2:16' } },
    // The Ministry of Magic: cold and mechanical, F minor. A ticking clock, mallet arpeggios, rim clicks, low brass.
    ministry: { label:'Minisztérium', key:'F minor', bpm:120, beats:4, sub:4, wet:0.35,
      prog:'F1:F3,Ab3,C4 F1:F3,Ab3,C4 Db2:F3,Ab3,Db4 Db2:F3,Ab3,Db4 Bb1:F3,Bb3,Db4 Gb1:Gb3,Bb3,Db4 C2:E3,G3,C4 C2:E3,G3,C4',
      pad:'strings', padVol:0.014, padCut:2200,
      ost:{ inst:'mallet', pat:[0, 2, 1, 3, 0, 2, 1, 3, 0, 2, 1, 3, 0, 2, 1, 2], vol:0.045, oct:1 },
      bass:{ inst:'bass', pat:[0, null, null, 0, null, null, 0, null, 0, null, null, 0, null, null, 0, null], vol:0.07 },
      perc:{ kind:'metal', kick:[0, 8], snare:[4, 12], hat:[0, 2, 4, 6, 8, 10, 12, 14] },
      mel:{ inst:'strings', vol:0.04, str:'C5:12 Db5:4 C5:8 Ab4:8 Db5:12 Eb5:4 F5:16 F5:8 Db5:8 Db5:8 Gb5:8 E5:12 F5:2 E5:2 C5:16' },
      cnt:{ inst:'brass', vol:0.03, str:'F3:16 Ab3:16 F3:16 Ab3:16 Bb3:16 Bb3:16 G3:16 E3:16' },
      calm:'mallet',
      colour:(i, t, sp, d) => { for (let j = 0; j < 4; j++) mTick(t + j * sp * 4, j ? 0.025 : 0.04, d); },
      boss:{ prog:'F1:F3,Ab3,C4 Gb1:Gb3,Bb3,Db4 F1:F3,Ab3,C4 C2:E3,G3,C4', motif:'F2:4 F2:4 Ab2:4 C3:4 Gb2:8 Bb2:8 F2:4 C3:4 Ab2:8 E2:16' } },
    // Malfoy Manor: a dark minuet in G minor, 3/4. Harpsichord, a cold solo violin, cellos and a low choir.
    manor: { label:'Malfoy-kúria', key:'G minor', bpm:108, beats:3, sub:2, wet:0.5,
      prog:'G1:G3,Bb3,D4 F#1:F#3,A3,D4 Eb2:G3,Bb3,Eb4 C2:G3,C4,Eb4 D2:F#3,A3,D4 G1:G3,Bb3,D4 C2:G3,C4,Eb4 D2:F#3,C4,D4',
      pad:'strings', padVol:0.015, padCut:1100,
      ost:{ inst:'harpsi', pat:[0, 2, 1, 2, 3, 2], vol:0.03 },
      bass:{ inst:'pizz', pat:[0, null, 7, null, 7, null], vol:0.09 },
      perc:{ kind:'light', kick:[0], snare:[], hat:[3] },
      mel:{ inst:'fiddle', vol:0.05, str:'D5:2 G5 F#5 G5:2 A5:2 D5:2 C5 Bb4 Bb4:2 Eb5 D5 Eb5:2 G5:3 F5 Eb5 D5 C5 D5 Eb5 F#5 A5:2 G5:2 Bb5:2 D5:2 Eb5:2 C5 Bb4 A4:2 D5:6' },
      cnt:{ inst:'strings', vol:0.026, str:'G3:6 F#3:6 G3:6 G3:6 A3:6 Bb3:6 C4:6 C4:3 A3:3' },
      calm:'harpsi',
      boss:{ prog:'G1:G3,Bb3,D4 Ab1:Ab3,C4,Eb4 G1:G3,Bb3,D4 D2:F#3,A3,D4', motif:'G2:6 Ab2:4 C3:2 Bb2:2 G2:4 F#2:6' } },
    // Dragons and legendary beasts: an epic gallop in C minor. Galloping strings, brass, taiko.
    dragon: { label:'Sárkányok', key:'C minor', bpm:132, beats:4, sub:4, wet:0.45,
      prog:'C2:G3,C4,Eb4 Ab1:Ab3,C4,Eb4 Bb1:Bb3,D4,F4 C2:G3,C4,Eb4 C2:G3,C4,Eb4 Ab1:Ab3,C4,Eb4 F1:Ab3,C4,F4 G1:G3,B3,D4',
      pad:'strings', padVol:0.016, padCut:1700,
      ost:{ inst:'stacc', pat:[0, null, 0, 0, 1, null, 1, 1, 2, null, 2, 2, 1, null, 1, 1], vol:0.038 },
      bass:{ inst:'pizz', pat:[0, null, 0, 0, 0, null, 0, 0, 0, null, 0, 0, 0, null, 0, 0], vol:0.08 },
      perc:{ kind:'taiko', kick:[0, 3, 8, 11], snare:[4, 12], hat:[2, 6, 10, 14] },
      mel:{ inst:'brass', vol:0.05, str:'G4:6 C5:2 Eb5:8 Eb5:4 C5:4 Ab4:8 Bb4:6 D5:2 F5:8 Eb5:4 D5:4 C5:8 G5:6 F5:2 Eb5:4 G5:4 Ab5:8 G5:4 Eb5:4 F5:6 Eb5:2 C5:4 Ab4:4 B4:8 D5:8' },
      cnt:{ inst:'horn', vol:0.04, str:'Eb4:16 C4:16 D4:16 Eb4:16 Eb4:16 Eb4:16 C4:16 D4:16' },
      calm:'horn',
      colour:(i, t, sp, d, lvl) => { if (lvl >= 2 && i % 8 === 7) mSwell(t + sp * 8, sp * 8, 0.04, d); },
      boss:{ prog:'C2:G3,C4,Eb4 Db2:Ab3,Db4,F4 C2:G3,C4,Eb4 G1:G3,B3,D4', motif:'C3:6 Eb3:2 G3:8 Ab2:4 Db3:4 F3:8 C3:4 G2:4 Eb3:8 B2:8 D3:8' } },
    // The Battle of Hogwarts (chapter 7): the title theme returns as a march in D minor, with choir and big drums.
    hogwarts: { label:'A roxforti csata', key:'D minor', bpm:124, beats:4, sub:4, wet:0.55,
      prog:'D2:A3,D4,F4 C2:G3,C4,E4 F1:A3,C4,F4 Bb1:Bb3,D4,F4 G1:G3,Bb3,D4 Eb2:G3,Bb3,Eb4 A1:A3,C#4,E4 A1:G3,C#4,E4',
      pad:'strings', padVol:0.016, padCut:1700,
      ost:{ inst:'stacc', pat:[0, 1, 2, 1, 0, 1, 2, 1, 0, 1, 2, 1, 3, 2, 1, 2], vol:0.034 },
      bass:{ inst:'pizz', pat:[0, null, 0, null, 0, null, 0, null, 0, null, 0, null, 0, null, 7, null], vol:0.09 },
      perc:{ kind:'orch', kick:[0, 6, 8], snare:[4, 12], hat:[2, 10, 14] },
      mel:{ inst:'brass', vol:0.05, str:'D5:4 A4:2 D5:2 F5:8 E5:4 D5:4 C5:4 A4:4 C5:4 A4:2 C5:2 F5:8 D5:12 r:4 G4:4 Bb4:2 D5:2 G5:8 F5:4 Eb5:4 D5:4 Bb4:4 E5:4 D5:2 C#5:2 E5:8 A4:12 r:4' },
      cnt:{ inst:'choir', vol:0.03, str:'F4:16 E4:16 F4:16 F4:16 D4:16 Eb4:16 E4:16 C#4:16' },
      calm:'celesta',
      colour:(i, t, sp, d, lvl) => { if (lvl >= 2 && i % 4 === 0) mBell(midi('D3'), t, 0.05, d, 3); },
      // the final duel: i - VI - #iv dim - V, heartbeat timpani and the tolling bell
      boss:{ prog:'D2:A3,D4,F4 Bb1:Bb3,D4,F4 G#1:G#3,B3,D4 A1:A3,C#4,E4', motif:'D3:8 F3:4 E3:4 D3:8 A2:8 G#2:8 B2:4 D3:4 C#3:16', heart:true } },
  };
  // Map theme -> music theme; chapters 5-7 and L4 are fixed (their maps may fall back to older looks)
  const THEME_OF = { village:'village', square:'village', station:'village', hut:'forest', willow:'forest', deepforest:'forest', forest:'forest',
    boathouse:'lake', bridge:'lake', park:'lake', lake:'lake', quidditch:'lake', courtyard:'castle', hall:'castle', chamber:'chamber', dungeon:'chamber',
    ministry:'ministry', manor:'manor', dragon:'dragon' };
  const CH_THEME = { 1:'village', 2:'forest', 3:'lake', 4:'chamber', 5:'ministry', 6:'manor', 7:'hogwarts' };
  const INDOOR = new Set(['hall', 'chamber', 'dungeon', 'ministry', 'manor']);

  for (const k in THEMES) { // compile the scores once
    const th = THEMES[k];
    th.steps = th.beats * th.sub; th.sp = 60 / th.bpm / th.sub;
    th.prog = prog(th.prog); th.boss.prog = prog(th.boss.prog);
    th.mel.bars = line(th.mel.str, th.steps, k + '.mel'); th.cnt.bars = line(th.cnt.str, th.steps, k + '.cnt');
    th.boss.bars = line(th.boss.motif, th.steps, k + '.boss');
  }

  const tn = b => (b < 36 ? b + 12 : b); // keep the timpani in their range (C2 and up)
  function themeBar(th, i, t, d, L) {
    const sp = th.sp, steps = th.steps, sub = th.sub, barDur = sp * steps;
    const boss = !!L.boss, lvl = boss ? 3 : L.lvl;
    const P = boss ? th.boss.prog : th.prog, pc = P[i % P.length], ch = pc.c, bs = pc.b;
    // Pad (always), the boss choir, the boss-level drone
    const pv = th.padVol * (lvl === 0 ? 0.8 : 1);
    if (th.pad === 'choir') mChoir(ch, t, barDur, pv, d, 'o'); else mStrings(ch, t, barDur, pv, d, th.padCut);
    if (boss) mChoir(ch, t, barDur, 0.024, d, 'o');
    else if (L.bossLevel && lvl >= 1) mHorn(bs, t, barDur * 0.95, 0.03, d);
    // Bass
    const bp = th.bass;
    if (lvl === 0) mBass(bs, t, barDur * 0.6, bp.vol * 0.35, d);
    else for (let j = 0; j < steps; j++) {
      const o = bp.pat[j]; if (o == null) continue;
      if (bp.inst === 'bass') mBass(bs + o, t + j * sp, sp * 1.8, bp.vol, d); else mPizz(bs + o, t + j * sp, bp.vol, d);
    }
    // Ostinato
    const op = th.ost, oct = (op.oct || 0) * 12;
    for (let j = 0; j < steps; j++) {
      const idx = op.pat[j]; if (idx == null) continue;
      if (lvl === 0 && j % sub) continue;
      const m = (idx >= ch.length ? ch[idx - ch.length] + 12 : ch[idx]) + oct;
      pluckish(op.inst, m, t + j * sp, op.vol * (lvl === 0 ? 0.55 : 1) * (boss ? 1.15 : 1) * (j % sub ? 0.75 : 1), d);
    }
    // Percussion
    if (lvl >= 1) percBar(th, i, t, sp, d, lvl, boss, bs);
    if (boss && L.bossStart) { mCrash(t, 0.06, d); mTimp(tn(bs), t, 0.3, d); }
    else if (lvl >= 3 && i % 8 === 0) mCrash(t, 0.035, d);
    // Melody / boss motif / counter-melody / brass stabs
    const unit = sp;
    if (boss) {
      const bb = th.boss.bars[i % th.boss.bars.length];
      playLine(bb, t, unit, 'brass', 0.06, d, 0); playLine(bb, t, unit, 'horn', 0.045, d, 12);
      if (th.boss.heart) for (let k = 0; k < 2; k++) { const tb = t + k * sp * steps / 2; mTimp(tn(bs), tb, 0.24, d); mTimp(tn(bs), tb + sp * sub * 0.38, 0.15, d); }
      if (th.boss.heart && i % 4 === 0) mBell(midi('D3'), t, 0.045, d, 3.2);
    } else {
      const mb = th.mel.bars, cyc = Math.floor(i / mb.length);
      if (lvl >= 2) playLine(mb[i % mb.length], t, unit, th.mel.inst, th.mel.vol, d, 0);
      else if (lvl === 0 && th.calm && cyc % 2 === 1) playLine(mb[i % mb.length], t, unit, th.calm, 0.03, d, th.calm === 'horn' ? -12 : 0);
      if (lvl >= 3) { const cb = th.cnt.bars; playLine(cb[i % cb.length], t, unit, th.cnt.inst, th.cnt.vol, d, 0); }
      if (lvl >= 3 && i % 2 === 0) mBrass(ch, t, sp * sub * 0.7, 0.022, d);
    }
    if (th.colour) th.colour(i, t, sp, d, lvl, boss);
  }
  function percBar(th, i, t, sp, d, lvl, boss, bs) {
    const pc = th.perc, k = pc.kind, steps = th.steps, sub = th.sub;
    if (boss) { // taiko on every beat, the theme's backbeat, a roll into each fourth bar
      for (let j = 0; j < steps; j += sub) mTaiko(t + j * sp, j ? 0.2 : 0.28, d);
      for (const j of pc.snare) mSnare(t + j * sp, 0.05, d);
      if (i % 4 === 3) for (let j = steps - sub; j < steps; j++) mSnare(t + j * sp, 0.03 + 0.012 * (j - steps + sub), d);
      return;
    }
    for (const j of pc.kick) {
      const tj = t + j * sp;
      if (k === 'frame') mFrame(tj, 0.2, d); else if (k === 'orch') mTimp(tn(bs), tj, j ? 0.18 : 0.24, d);
      else if (k === 'tom') mTaiko(tj, 0.16, d); else if (k === 'metal') mKick(tj, 0.22, d);
      else if (k === 'taiko') mTaiko(tj, 0.24, d); else if (k === 'dark') mTaiko(tj, 0.14, d);
      else if (k === 'soft') mTimp(tn(bs), tj, 0.14, d); else mTimp(tn(bs), tj, 0.1, d);
    }
    for (const j of pc.snare) {
      const tj = t + j * sp;
      if (k === 'tom') mFrame(tj, 0.13, d, 240); else if (k === 'metal') mRim(tj, 0.06, d); else mSnare(tj, k === 'frame' ? 0.03 : 0.045, d);
    }
    if (lvl >= 2 || k === 'frame' || k === 'metal') for (const j of pc.hat) {
      const tj = t + j * sp;
      if (k === 'frame' || k === 'tom' || k === 'soft') mShaker(tj, 0.022, d); else if (k === 'metal') mTick(tj, 0.022, d);
      else if (k === 'dark') nz(tj, 0.5, flt(6000, 0.8, vca(tj, 0.15, 0.012, 0.2, 0.2, d), 'highpass'));
      else if (k === 'light') mTick(tj, 0.015, d); else mHat(tj, 0.018, d);
    }
    if (lvl >= 3 && i % 4 === 3) for (let j = steps - sub; j < steps; j++) mSnare(t + j * sp, 0.025 + 0.01 * (j - steps + sub), d);
  }

  /* ---------- Fixed tracks: title, map, base, victory, defeat (original) ---------- */
  // Title: the main theme, D minor waltz (3/4, 90 bpm, 16 bars, played twice: celesta + harp, then horn + strings)
  const TITLE = { mel:line('D5 A4 D5 F5:2 E5 D5 C5 A4 Bb4:3 G4 Bb4 D5 G5:2 F5 E5 D5 C#5 A4:3 D5 F5 A5 Bb5:2 A5 G5 F5 E5 F5:2 D5 Bb4 D5 G5 F5:1.5 E5:0.5 D5 E5 C#5 E5 D5:3', 3, 'title'),
    prog:prog('D2:D3,F3,A3 C2:C3,E3,G3 F2:F3,A3,C4 Bb1:Bb2,D3,F3 G2:G3,Bb3,D4 Eb2:Eb3,G3,Bb3 A2:E3,G3,C#4 A2:A3,C#4,E4 D2:D3,F3,A3 Bb1:Bb2,D3,F3 C2:C3,E3,G3 F2:F3,A3,D4 G2:G3,Bb3,D4 Bb1:Bb2,D3,F3 A2:E3,A3,C#4 D2:D3,F3,A3') };
  // Map / menus: F Lydian, 3/4, 72 bpm. Music box arpeggios, a flute in the second half.
  const MAPM = { mel:line('A4 C5 F5 G5:2 B4 C5 E5 A5 G5 F5:2 D5 F5 A5 B5:2 G5 E5:1.5 D5:0.5 C5 C5:3', 3, 'map'),
    prog:prog('F2:F3,A3,C4 F2:G3,B3,D4 A2:A3,C4,E4 F2:F3,A3,C4 D2:D3,F3,A3 G2:G3,B3,D4 C2:C3,E3,G3 C2:C3,F3,G3') };
  // Base: G major hearth tune, 4/4, 84 bpm. Lute pattern, clarinet, warm strings and the crackle of the fire.
  const BASEM = { mel:line('B4:1.5 A4:0.5 G4 D5 E5:2 D5 B4 C5:1.5 B4:0.5 A4 G4 A4:3 r B4 D5 G5:1.5 F#5:0.5 E5 C5 E5 G5 F#5:1.5 E5:0.5 D5 C5 B4:3 r', 4, 'base'),
    prog:prog('G2:G3,B3,D4 E2:E3,G3,B3 C2:C3,E3,G3 D2:D3,F#3,A3 B1:B2,D3,G3 C2:C3,E3,G3 A1:A2,C3,E3 G2:G3,B3,D4') };

  const TRACKS = {
    title: { key:'D minor', bpm:90, beats:3, bars:0, wet:0.5, len:3 * 60 / 90, bar(i, t, d) {
      const spb = 60 / 90, k = i % 16, pass = Math.floor(i / 16) % 2, pc = TITLE.prog[k], c = pc.c;
      mPluck(pc.b + 12, t, 0.08, d, 1.6);
      mPluck(c[1] + 12, t + spb, 0.04, d); mPluck(c[2] + 12, t + spb, 0.035, d);
      mPluck(c[1] + 12, t + spb * 2, 0.035, d); mPluck(c[2] + 12, t + spb * 2, 0.03, d);
      if (pass === 0) {
        if (k % 2 === 0) mStrings(c, t, spb * 6, 0.012, d, 1000);
        playLine(TITLE.mel[k], t, spb, 'celesta', 0.06, d, 0);
        if (k === 15) mSwell(t + spb, spb * 2, 0.03, d);
      } else {
        mStrings(c, t, spb * 3, 0.016, d, 1300);
        mBass(pc.b, t, spb * 2.8, 0.05, d);
        playLine(TITLE.mel[k], t, spb, 'horn', 0.055, d, -12);
        playLine(TITLE.mel[k], t, spb, 'strings', 0.02, d, 0);
        for (let j = 0; j < 3; j++) mCelesta(c[(j + k) % 3] + 24, t + spb * (j + 0.5), 0.014, d);
        if (k % 4 === 0) mTimp(pc.b, t, 0.2, d);
      }
    } },
    map: { key:'F lydian', bpm:72, beats:3, bars:0, wet:0.55, gain:1.4, len:3 * 60 / 72, bar(i, t, d) {
      const spb = 60 / 72, k = i % 8, pass = Math.floor(i / 8) % 2, pc = MAPM.prog[k], c = pc.c, arp = [0, 1, 2, 3, 2, 1];
      mPluck(pc.b + 12, t, 0.06, d, 1.8);
      for (let j = 0; j < 6; j++) { const idx = arp[j]; mCelesta((idx >= 3 ? c[0] + 12 : c[idx]) + 12, t + j * spb / 2, j ? 0.022 : 0.03, d); }
      if (k % 2 === 0) mStrings(c, t, spb * 6, 0.012, d, 1000);
      if (pass === 1) playLine(MAPM.mel[k], t, spb, 'flute', 0.045, d, 0);
      else if (k === 0) mBell(c[2] + 24, t + spb * 1.5, 0.015, d, 2.5);
    } },
    base: { key:'G major', bpm:84, beats:4, bars:0, wet:0.35, gain:1.4, len:4 * 60 / 84, bar(i, t, d) {
      const spb = 60 / 84, k = i % 8, pass = Math.floor(i / 8) % 2, pc = BASEM.prog[k], c = pc.c;
      mPluck(pc.b + 12, t, 0.07, d, 1.2); mPluck(pc.b + 19, t + spb * 2, 0.05, d, 1.0);
      const off = [c[1], c[2], c[1], c[0] + 12];
      for (let j = 0; j < 4; j++) mPluck(off[j] + 12, t + spb * (j + 0.5), 0.03, d, 0.7);
      mStrings(c, t, spb * 4, 0.012, d, 850);
      if (pass === 1) {
        playLine(BASEM.mel[k], t, spb, 'reed', 0.045, d, 0);
        mHorn(pc.b + 12, t, spb * 1.9, 0.018, d); mHorn(c[0], t + spb * 2, spb * 1.9, 0.016, d);
        mShaker(t + spb, 0.012, d); mShaker(t + spb * 3, 0.012, d);
      }
      // the crackle of the hearth: a few tiny deterministic ticks per bar
      for (let j = 0; j < 3; j++) { const h = ((i * 7 + j * 13) % 16) / 16, tc = t + h * spb * 4; nz(tc, 0.07, flt(3000 + j * 900, 0.7, pk(tc, 0.01, 0.02, d), 'highpass')); }
    } },
    victory: { key:'D major', bpm:100, beats:4, bars:3, wet:0.5, len:4 * 60 / 100, bar(i, t, d) {
      const spb = 0.6;
      if (i === 0) {
        ['A4', 'D5', 'F#5'].forEach((n, j) => mBrass([midi(n)], t + j * spb * 0.5, spb * 0.45, 0.04, d));
        mBrass([midi('D4'), midi('F#4'), midi('A4'), midi('D5')], t + spb * 1.5, spb * 2.4, 0.026, d);
        for (let j = 0; j < 4; j++) mTimp(midi('D2'), t + spb * (1.5 + j * 0.25), 0.12 + j * 0.04, d);
        ['D6', 'A5', 'F#5', 'D5'].forEach((n, j) => mCelesta(midi(n), t + spb * (2 + j * 0.25), 0.035, d));
        mStrings([midi('D4'), midi('F#4'), midi('A4')], t + spb * 1.5, spb * 2.5, 0.018, d, 1800);
      } else if (i === 1) {
        mCrash(t, 0.04, d);
        mStrings([midi('D4'), midi('G4'), midi('B4')], t, spb * 2, 0.02, d, 1800); mStrings([midi('D4'), midi('F#4'), midi('A4')], t + spb * 2, spb * 2, 0.02, d, 1800);
        playLine(line('B4 C#5 D5:2', 4, 'vic')[0], t, spb, 'horn', 0.05, d, 0);
        mBass(midi('G2'), t, spb * 2, 0.06, d); mBass(midi('D2'), t + spb * 2, spb * 2, 0.06, d);
      } else if (i === 2) {
        mBrass([midi('D4'), midi('A4'), midi('D5'), midi('F#5')], t, spb * 1.5, 0.026, d);
        mChoir([midi('D4'), midi('A4'), midi('F#5')], t, spb * 2.5, 0.022, d, 'a');
        mTimp(midi('D2'), t, 0.3, d); mBass(midi('D2'), t, spb * 2, 0.07, d);
      }
    } },
    defeat: { key:'D minor', bpm:60, beats:4, bars:3, wet:0.6, len:4, bar(i, t, d) {
      const spb = 1;
      if (i === 0) {
        mStrings([midi('D3'), midi('F3'), midi('A3')], t, spb * 4, 0.02, d, 900);
        playLine(line('A4 G4 F4 E4', 4, 'def')[0], t, spb, 'reed', 0.045, d, 0);
        mTimp(midi('D2'), t, 0.14, d);
      } else if (i === 1) {
        mStrings([midi('Bb2'), midi('D3'), midi('F3')], t, spb * 2, 0.02, d, 900); mStrings([midi('A2'), midi('C#3'), midi('E3')], t + spb * 2, spb * 2, 0.02, d, 900);
        playLine(line('D4:2 C#4:2', 4, 'def2')[0], t, spb, 'reed', 0.04, d, 0);
        mBell(midi('D3'), t + spb * 2, 0.03, d, 3);
      } else if (i === 2) {
        mStrings([midi('D3'), midi('A3')], t, spb * 3, 0.018, d, 700);
        mChoir([midi('D4')], t, spb * 3, 0.016, d, 'o');
        mTimp(midi('D2'), t, 0.1, d);
      }
    } },
  };
  // Themed battle tracks (one per theme; 'battle', 'boss' and 'finale' share them)
  const THEME_TRACKS = {};
  for (const k in THEMES) { const th = THEMES[k]; THEME_TRACKS[k] = { key:th.key, bpm:th.bpm, beats:th.beats, bars:0, wet:th.wet, len:th.sp * th.steps, theme:k, bar(i, t, d, L) { themeBar(th, i, t, d, L); } }; }

  /* ---------- Track control, adaptive layers ---------- */
  let track = null, trackName = null, trackTheme = null, trackId = null, trackGain = null, barIdx = 0, nextBar = 0, trackDone = false, doneAt = 0;
  let intensity = 0, waveN = -1, waveTotal = 0, force = null;
  const LYR = { lvl:0, boss:false, bossStart:false, bossLevel:false, frac:0 };
  const barLog = []; // the start times of the last scheduled bars (for the gap test)
  const LOOKAHEAD = 0.5; // a bar is scheduled this early: rides out main-thread stalls up to about half a second

  function byId(id) { try { return document.getElementById(id); } catch (e) { return null; } }
  function resolveTheme(key) {
    if (key === 'finale') return 'hogwarts';
    let mapTheme = null, lvlId = null;
    try { if (typeof run !== 'undefined' && run && run.level) lvlId = String(run.level); } catch (e) { /* no run */ }
    try { if (typeof B !== 'undefined' && B && B.map) mapTheme = B.map.theme; } catch (e) { /* no battle */ }
    const m = lvlId && /^(c|L)(\d+)l/.exec(lvlId);
    if (m) {
      if (m[1] === 'c' && (m[2] === '5' || m[2] === '6' || m[2] === '7')) return CH_THEME[m[2]];
      if (m[1] === 'L' && m[2] === '4') return 'dragon';
    }
    return THEME_OF[mapTheme] || (m && m[1] === 'c' && CH_THEME[m[2]]) || 'castle';
  }
  function music(name, o) {
    let key = name, theme = null;
    // showBase() / showTree() call music('title') after mounting their screens
    if (key === 'title') { if (byId('baseMount')) key = 'base'; else if (byId('treeMount')) key = 'map'; }
    if (key === 'battle' || key === 'boss' || key === 'finale') theme = (o && o.theme && THEMES[o.theme]) ? o.theme : resolveTheme(key);
    const id = theme ? key + ':' + theme : key;
    if (id === trackId) return;
    trackName = key; trackTheme = theme; trackId = id;
    if (key === 'battle' || key === 'boss' || key === 'finale') { waveN = -1; waveTotal = 0; }
    if (!ac) return; // started on the first user gesture
    startTrack();
  }
  function makeTrack(name, theme) { return theme ? THEME_TRACKS[theme] : (name && TRACKS[name]) || null; }
  function startTrack() {
    const t0 = ac.currentTime;
    if (trackGain) {
      const old = trackGain; hold(old.gain, t0); old.gain.setTargetAtTime(0, t0, 0.35);
      setTimeout(() => { try { old.disconnect(); } catch (e) { /* gone */ } }, 3000);
    }
    track = makeTrack(trackName, trackTheme);
    trackGain = ac.createGain(); trackGain.gain.value = track && track.gain || 1; trackGain.connect(N.duck);
    N.musicSend.gain.setTargetAtTime(track ? track.wet * 0.7 : 0.3, t0, 0.3);
    barIdx = 0; nextBar = t0 + 0.12; trackDone = false;
    LYR.boss = false; LYR.bossLevel = trackName === 'boss' || trackName === 'finale';
  }
  function setIntensity(v) { intensity = +v || 0; }
  function setWave(n, total) { waveN = n | 0; waveTotal = total | 0; }
  // Battle state, read once per bar (guarded: the globals of index.html)
  const PROBE = { ok:false, wave:0, total:0, boss:null };
  function probe() {
    PROBE.ok = false; PROBE.boss = null;
    try {
      if (typeof B === 'undefined' || !B || !B.enemies) return PROBE;
      PROBE.ok = true; PROBE.wave = B.wave | 0; PROBE.total = B.waves ? B.waves.length : 0;
      const en = B.enemies;
      for (let i = 0; i < en.length; i++) { const e = en[i]; if (!e.dead && e.def && e.def.boss) { PROBE.boss = e.k; break; } }
    } catch (e) { PROBE.ok = false; }
    return PROBE;
  }
  function computeLayers() {
    let boss, frac = waveTotal > 0 ? Math.max(0, waveN) / waveTotal : 0;
    const p = probe();
    if (p.ok) { boss = !!p.boss; if (waveN < 0 && p.total) frac = p.wave / p.total; }
    else boss = LYR.bossLevel && intensity >= 2;
    let lvl = intensity <= 0 ? 0 : 1 + (frac >= 0.34 ? 1 : 0) + (intensity >= 2 || frac >= 0.75 ? 1 : 0);
    if (force) { if (force.lvl != null) lvl = force.lvl; if (force.boss != null) boss = !!force.boss; }
    LYR.bossStart = boss && !LYR.boss; LYR.boss = boss; LYR.lvl = Math.max(0, Math.min(3, lvl)); LYR.frac = frac;
  }
  function silentMusic() { return settings.muted || settings.music < 0.01; }

  /* ---------- Ambience: crickets and owls outdoors, drips in the dungeons, the dementor chill, beasts ---------- */
  function makeDrone() {
    const s = ac.createBufferSource(); s.buffer = noiseBuf; s.loop = true;
    const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 520; f.Q.value = 3;
    const l = ac.createOscillator(), lg = ac.createGain(); l.frequency.value = 0.3; lg.gain.value = 220; l.connect(lg); lg.connect(f.frequency);
    const lo = ac.createOscillator(); lo.type = 'sine'; lo.frequency.value = 55;
    const lgain = ac.createGain(); lgain.gain.value = 0.25;
    droneGain = ac.createGain(); droneGain.gain.value = 0;
    s.connect(f); f.connect(droneGain); lo.connect(lgain); lgain.connect(droneGain);
    droneGain.connect(N.sfxBus);
    const send = ac.createGain(); send.gain.value = 0.6; droneGain.connect(send); send.connect(N.sfxVerb);
    s.start(); l.start(); lo.start();
  }
  function setDementors(n) { if (droneGain && ac) droneGain.gain.setTargetAtTime(Math.min(1, n * 0.35) * 0.15, ac.currentTime, 0.6); }
  function setAmbience(on) {
    ambOn = !!on;
    if (!on) { setDementors(0); return; }
    let th = null; try { if (typeof B !== 'undefined' && B && B.map) th = B.map.theme; } catch (e) { /* none */ }
    ambKind = th === 'chamber' || th === 'dungeon' ? 'drip' : INDOOR.has(th) ? 'in' : 'out';
  }
  let nextPresence = 0, nextBeast = 0;
  function presence(now) { // big beasts on the field make themselves heard now and then
    if (now < nextPresence) return;
    nextPresence = now + 0.5;
    if (now < nextBeast) return;
    try {
      if (typeof B === 'undefined' || !B || !B.enemies) return;
      const en = B.enemies;
      for (let i = 0; i < en.length; i++) {
        const e = en[i]; if (e.dead) continue;
        const s = e.k === 'mennydorgo' ? 'dragonBreath' : e.k === 'bolyhoska' ? 'beastGrowl' : e.k === 'bazilliszkusz' ? 'hiss' : e.k === 'aragog' || e.k === 'mosag' ? 'chitter' : null;
        if (s) { sfx(s, { x:e.x, vol:0.7 }); nextBeast = now + 3.5 + Math.random() * 2.5; return; }
      }
    } catch (e) { /* not in a battle */ }
  }

  function tick() {
    if (!ac) return;
    heal();
    const now = ac.currentTime;
    if (track && !trackDone) {
      let guard = 0;
      while (nextBar < now + LOOKAHEAD && guard++ < 6) {
        if (nextBar < now - 0.05) nextBar = now + 0.05; // fell far behind (a long main-thread stall): resync instead of a burst
        computeLayers();
        // A bar that throws must not stop the music for good: log it and move on to the next bar
        if (!silentMusic()) { try { track.bar(barIdx, nextBar, trackGain, LYR); } catch (e) { stats.barErrors = (stats.barErrors || 0) + 1; if (stats.barErrors < 5) console.warn('music bar', trackId, barIdx, e); } }
        barLog.push(nextBar); if (barLog.length > 48) barLog.shift();
        nextBar += track.len; barIdx++;
        if (track.bars && barIdx >= track.bars) { trackDone = true; doneAt = nextBar; break; }
      }
    }
    if (trackDone && trackName === 'victory' && now > doneAt + 2.5) { trackId = null; music('map'); }
    if (ambOn && !settings.muted) {
      if (ambKind === 'out') {
        if (now > nextCricket) { nextCricket = now + 0.3 + Math.random() * 0.9; sfx('cricket', { x:Math.random() * 960, vol:0.7 }); }
        if (now > nextOwl) { if (nextOwl) sfx('owl', { x:Math.random() < 0.5 ? 60 : 900 }); nextOwl = now + 14 + Math.random() * 18; }
      } else if (ambKind === 'drip' && now > nextDrip) { if (nextDrip) sfx('drip', { x:Math.random() * 960, vol:0.8 }); nextDrip = now + 1.5 + Math.random() * 3; }
      presence(now);
    }
  }

  /* ---------- Settings API ---------- */
  function setVolume(kind, v) { if (kind !== 'music' && kind !== 'sfx') return; settings[kind] = Math.max(0, Math.min(1, +v || 0)); save(); applyVolumes(); }
  function toggleMute() { settings.muted = !settings.muted; save(); applyVolumes(); return settings.muted; }

  /* ---------- Test hooks (tools/audio-test.html) ---------- */
  function swap(st) { const cur = { ac, N, noiseBuf, mix, lastPlayed, offline }; ({ ac, N, noiseBuf, mix, lastPlayed, offline } = st); return cur; }
  // Renders music and/or sounds through the full master chain on an OfflineAudioContext and measures the levels.
  // spec: { seconds, music:'title'|'battle'|..., theme, lvl, boss, bossFrom (s), sfx:[[name, at, opts]], musicVol, sfxVol }
  function renderOffline(spec) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const sec = spec.seconds || 4, sr = 44100, ctx = new OAC(2, Math.ceil(sr * sec), sr);
    const live = swap({ ac:null, N:null, noiseBuf:null, mix:{ slots:[] }, lastPlayed:Object.create(null), offline:true });
    const bars = [], s0 = Object.assign({}, stats);
    try {
      build(ctx);
      N.master.gain.value = 1;
      N.musicBus.gain.value = (spec.musicVol == null ? 1 : spec.musicVol) * 0.8;
      N.sfxBus.gain.value = N.sfxVerb.gain.value = (spec.sfxVol == null ? 1 : spec.sfxVol) * 0.9;
      if (spec.music) {
        const name = spec.music, theme = spec.theme || ((name === 'battle' || name === 'boss') ? 'castle' : name === 'finale' ? 'hogwarts' : null);
        const tr = makeTrack(name, theme), g = ac.createGain(); g.gain.value = tr.gain || 1; g.connect(N.duck);
        N.musicSend.gain.value = tr.wet * 0.7;
        const L = { lvl:spec.lvl | 0, boss:false, bossStart:false, bossLevel:name === 'boss' || name === 'finale', frac:0 };
        let t = 0.05, i = 0;
        while (t < sec) {
          const b = !!spec.boss || (spec.bossFrom != null && t >= spec.bossFrom);
          L.bossStart = b && !L.boss; L.boss = b;
          tr.bar(i, t, g, L); bars.push(t);
          t += tr.len; i++;
          if (tr.bars && i >= tr.bars) break;
        }
      }
      if (spec.sfx) for (const s of spec.sfx) sfx(s[0], Object.assign({ at:s[1] }, s[2] || {}));
    } finally { swap(live); }
    const voiceStats = { played:stats.played - s0.played, dropped:stats.dropped - s0.dropped, stolen:stats.stolen - s0.stolen, gapped:stats.gapped - s0.gapped };
    return ctx.startRendering().then(buf => {
      const L0 = buf.getChannelData(0), R0 = buf.getChannelData(1), n = L0.length, win = Math.floor(sr * 0.05);
      let peak = 0, peakAt = 0, sum = 0, clip = 0, wMax = 0, quiet = 0, wins = 0;
      for (let w = 0; w + win <= n; w += win) {
        let s = 0;
        for (let i = w; i < w + win; i++) { const a = L0[i], b = R0[i]; s += a * a + b * b; const m = Math.max(Math.abs(a), Math.abs(b)); if (m > peak) { peak = m; peakAt = i / sr; } if (m >= 0.999) clip++; }
        sum += s; const r = Math.sqrt(s / (2 * win)); if (r > wMax) wMax = r; if (r < 0.001) quiet++; wins++;
      }
      const rms = Math.sqrt(sum / (2 * wins * win)), db = x => x > 0 ? Math.round(20 * Math.log10(x) * 10) / 10 : -Infinity;
      return { peak, peakAt, peakDb:db(peak), rms, rmsDb:db(rms), maxWindowRmsDb:db(wMax), clippedSamples:clip, silentWindows:quiet, windows:wins, bars, voiceStats };
    });
  }
  const _debug = {
    renderOffline,
    state:() => ({ ctx:ac ? ac.state : 'none', track:trackId, theme:trackTheme, layers:Object.assign({}, LYR), intensity, nextBar, barIdx, now:ac ? ac.currentTime : 0,
      voices:mix.slots.length, voiceNames:mix.slots.map(s => s.name), stats:Object.assign({}, stats), barLog:barLog.slice(), duck:N ? N.duck.gain.value : 1 }),
    force:o => { force = o || null; },
    themes:() => Object.keys(THEMES).map(k => { const th = THEMES[k]; return { id:k, label:th.label, key:th.key, bpm:th.bpm, meter:th.beats + 'x' + th.sub, barSec:+(th.sp * th.steps).toFixed(4), progBars:th.prog.length, melBars:th.mel.bars.length, cntBars:th.cnt.bars.length, bossBars:th.boss.bars.length, melSteps:th.mel.bars.total, steps:th.steps }; }),
    tracks:() => Object.keys(TRACKS).map(k => ({ id:k, key:TRACKS[k].key, bpm:TRACKS[k].bpm, beats:TRACKS[k].beats, barSec:+TRACKS[k].len.toFixed(4), bars:TRACKS[k].bars || 'loop' })),
    sfxNames:() => Object.keys(SFX),
    resolveTheme, maxVoices:MAXV, ensure, sampleRate:() => (ac ? ac.sampleRate : 0),
    // Builds (without rendering) every bar of every track in every layer state and returns the ones that throw
    sweep:(bars) => {
      const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext, errs = [];
      const live = swap({ ac:null, N:null, noiseBuf:null, mix:{ slots:[] }, lastPlayed:Object.create(null), offline:true });
      try {
        build(new OAC(2, 128, 44100));
        const g = ac.createGain(); g.connect(N.duck);
        const states = [{ lvl:0 }, { lvl:1 }, { lvl:2 }, { lvl:3 }, { lvl:3, boss:true, bossStart:true }, { lvl:1, bossLevel:true }, { lvl:3, boss:true, bossLevel:true }];
        const all = Object.keys(TRACKS).map(k => [k, TRACKS[k]]).concat(Object.keys(THEME_TRACKS).map(k => ['theme:' + k, THEME_TRACKS[k]]));
        for (const [id, tr] of all) for (const s of states) for (let i = 0; i < (bars || 64); i++) {
          const L = Object.assign({ lvl:0, boss:false, bossStart:false, bossLevel:false, frac:0 }, s);
          try { tr.bar(i, 0.1 + i * tr.len, g, L); } catch (e) { errs.push({ id, s:JSON.stringify(s), i, err:String(e) }); break; }
        }
      } finally { swap(live); }
      return errs;
    },
    // Live level meter for the soak test: music after the duck, the final output, and the gain reduction of each compressor
    meter:() => {
      if (!ac || !N) return null;
      if (!N.taps) {
        const mk = src => { const a = ac.createAnalyser(); a.fftSize = 2048; src.connect(a); return a; };
        N.taps = { music:mk(N.musicBus), out:mk(N.limiter), buf:new Float32Array(2048) };
      }
      const rms = a => { a.getFloatTimeDomainData(N.taps.buf); let s = 0; for (let i = 0; i < 2048; i++) s += N.taps.buf[i] * N.taps.buf[i]; const r = Math.sqrt(s / 2048); return r > 0 ? Math.round(20 * Math.log10(r) * 10) / 10 : -120; };
      const ps = ac.playbackStats || ac.playoutStats;
      const under = ps ? { sec:ps.underrunDuration != null ? ps.underrunDuration : ps.fallbackFramesDuration, n:ps.underrunEvents != null ? ps.underrunEvents : ps.fallbackFramesEvents } : null;
      return { under, musicDb:rms(N.taps.music), outDb:rms(N.taps.out), glue:+N.glue.reduction.toFixed(1), limiter:+N.limiter.reduction.toFixed(1), sfxComp:+N.sfxComp.reduction.toFixed(1), duck:+N.duck.gain.value.toFixed(2) };
    },
  };

  return { sfx, music, setIntensity, setWave, setDementors, setAmbience, setVolume, toggleMute, settings, _debug };
})();
