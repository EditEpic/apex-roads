// Real-time procedural Web Audio API F1 Engine Synthesizer
// Distinct firing-order harmonic stacks for V10, V8, and V6 Turbo Hybrid

export class F1EngineAudio {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.engineType = 'V10';
    this.lastTurboBoost = 0;

    // Nodes
    this.masterGain = null;
    this.engineGain = null;
    this.turboGain = null;
    this.tireGain = null;
    this.windGain = null;
    this.noiseBuffer = null;

    this.osc1 = null; // fundamental firing order
    this.osc2 = null; // 2nd harmonic / rasp
    this.osc3 = null; // upper intake scream
    this.oscSub = null; // crankshaft sub
    this.turboOsc = null; // V6H turbo spool whine
    this.mgukOsc = null; // V6H electric MGU-K whine

    this.engineFilter = null;
    this.screamPeak = null;
    this.shaper = null;
    this.tireFilter = null;
    this.windFilter = null;
  }

  init() {
    if (this.ready) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();
    const ctx = this.ctx;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.0;
    this.masterGain.connect(ctx.destination);

    // Reusable noise buffer (2s)
    const bufSize = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = white * 0.65 + lastOut * 1.4;
    }

    // Engine bus
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0.0;

    // Soft-clipping waveshaper for metallic F1 exhaust grit
    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = this.makeDistortionCurve(18);
    this.shaper.oversample = '2x';

    // Resonant exhaust bandpass/lowpass chain
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 1800;
    this.engineFilter.Q.value = 2.4;

    this.screamPeak = ctx.createBiquadFilter();
    this.screamPeak.type = 'peaking';
    this.screamPeak.frequency.value = 2200;
    this.screamPeak.Q.value = 3.2;
    this.screamPeak.gain.value = 9;

    this.shaper.connect(this.engineFilter);
    this.engineFilter.connect(this.screamPeak);
    this.screamPeak.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    // Oscillators
    this.osc1 = ctx.createOscillator();
    this.osc2 = ctx.createOscillator();
    this.osc3 = ctx.createOscillator();
    this.oscSub = ctx.createOscillator();

    this.osc1.type = 'sawtooth';
    this.osc2.type = 'triangle';
    this.osc3.type = 'sawtooth';
    this.oscSub.type = 'triangle';

    const g1 = ctx.createGain(); g1.gain.value = 0.42;
    const g2 = ctx.createGain(); g2.gain.value = 0.28;
    const g3 = ctx.createGain(); g3.gain.value = 0.19;
    const gSub = ctx.createGain(); gSub.gain.value = 0.25;

    this.osc1.connect(g1); g1.connect(this.shaper);
    this.osc2.connect(g2); g2.connect(this.shaper);
    this.osc3.connect(g3); g3.connect(this.shaper);
    this.oscSub.connect(gSub); gSub.connect(this.shaper);

    this.osc1.start();
    this.osc2.start();
    this.osc3.start();
    this.oscSub.start();

    // Turbo & MGU-K whine bus
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboGain.connect(this.masterGain);

    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 1800;
    const tg = ctx.createGain(); tg.gain.value = 0.18;
    this.turboOsc.connect(tg); tg.connect(this.turboGain);
    this.turboOsc.start();

    this.mgukOsc = ctx.createOscillator();
    this.mgukOsc.type = 'triangle';
    this.mgukOsc.frequency.value = 500;
    const mg = ctx.createGain(); mg.gain.value = 0.09;
    this.mgukOsc.connect(mg); mg.connect(this.turboGain);
    this.mgukOsc.start();

    // Tire screech noise loop
    const tireSrc = ctx.createBufferSource();
    tireSrc.buffer = this.noiseBuffer;
    tireSrc.loop = true;
    this.tireFilter = ctx.createBiquadFilter();
    this.tireFilter.type = 'bandpass';
    this.tireFilter.frequency.value = 1350;
    this.tireFilter.Q.value = 5.5;
    this.tireGain = ctx.createGain();
    this.tireGain.gain.value = 0;
    tireSrc.connect(this.tireFilter);
    this.tireFilter.connect(this.tireGain);
    this.tireGain.connect(this.masterGain);
    tireSrc.start();

    // Wind / road surface noise loop
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = this.noiseBuffer;
    windSrc.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 420;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    windSrc.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.masterGain);
    windSrc.start();

    this.ready = true;
  }

  makeDistortionCurve(amount) {
    const n = 256;
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = (i * 2) / n - 1;
      curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
    }
    return curve;
  }

  setEngineType(type) {
    this.engineType = type || 'V10';
    if (!this.ready) return;
    if (type === 'V10') {
      this.screamPeak.frequency.value = 2400;
      this.screamPeak.gain.value = 11;
      this.shaper.curve = this.makeDistortionCurve(20);
    } else if (type === 'V8') {
      this.screamPeak.frequency.value = 1950;
      this.screamPeak.gain.value = 9;
      this.shaper.curve = this.makeDistortionCurve(24);
    } else {
      // V6 Hybrid: throatier core + turbo whine
      this.screamPeak.frequency.value = 1350;
      this.screamPeak.gain.value = 6.5;
      this.shaper.curve = this.makeDistortionCurve(15);
    }
  }

  triggerShiftPop(isUpshift = true) {
    if (!this.ready || this.settings.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vol = (this.settings.turboVolume ?? 0.7) * 0.42;
    if (vol <= 0.01) return;

    // Short sharp exhaust pop / ignition cut crackle
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isUpshift ? 680 : 520, now);
    filter.frequency.exponentialRampToValueAtTime(160, now + (isUpshift ? 0.08 : 0.14));
    filter.Q.value = 2.0;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isUpshift ? 0.09 : 0.15));

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.16);

    // Subtle mechanical paddle clunk
    const clunk = ctx.createOscillator();
    clunk.type = 'triangle';
    clunk.frequency.setValueAtTime(isUpshift ? 240 : 190, now);
    clunk.frequency.exponentialRampToValueAtTime(65, now + 0.045);
    const cg = ctx.createGain();
    cg.gain.setValueAtTime(vol * 0.35, now);
    cg.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
    clunk.connect(cg);
    cg.connect(this.masterGain);
    clunk.start(now);
    clunk.stop(now + 0.055);
  }

  update(physics, throttle, active) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    if (!active || this.settings.muted) {
      this.masterGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }

    const master = this.settings.masterVolume ?? 0.7;
    this.masterGain.gain.setTargetAtTime(master * 0.36, now, 0.04);

    // Firing order frequency: cylinders / 2 * (RPM / 60)
    const cylinders = this.engineType === 'V10' ? 10 : this.engineType === 'V8' ? 8 : 6;
    const firingFreq = (physics.rpm / 60) * (cylinders / 2);

    // Smooth frequency transitions
    this.osc1.frequency.setTargetAtTime(firingFreq, now, 0.015);
    this.osc2.frequency.setTargetAtTime(firingFreq * (this.engineType === 'V10' ? 1.5 : 2.0), now, 0.015);
    this.osc3.frequency.setTargetAtTime(firingFreq * (this.engineType === 'V10' ? 2.5 : 3.0), now, 0.015);
    this.oscSub.frequency.setTargetAtTime(firingFreq * 0.5, now, 0.015);

    const rpmNorm = Math.min(1, physics.rpm / physics.car.maxRpm);
    const cutMult = physics.revLimitCut ? 0.35 : physics.shiftTimer > 0 ? 0.25 : 1.0;

    // Load-sensitive filter opens dramatically under throttle
    const cutoff = 500 + rpmNorm * (this.engineType === 'V10' ? 4600 : this.engineType === 'V8' ? 3800 : 2800) * (0.45 + throttle * 0.75);
    this.engineFilter.frequency.setTargetAtTime(cutoff, now, 0.025);

    const engVol = (this.settings.engineVolume ?? 0.85) * (0.28 + throttle * 0.42 + rpmNorm * 0.28) * cutMult;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.02);

    // Turbo & MGU-K whine (especially prominent on V6 Hybrid!)
    const isHybrid = this.engineType === 'V6H';
    const turboLevel = isHybrid
      ? (this.settings.turboVolume ?? 0.7) * (0.08 + rpmNorm * 0.42 + throttle * 0.22)
      : (this.settings.turboVolume ?? 0.7) * (rpmNorm * 0.06);

    const turboFreq = 1600 + rpmNorm * 3400 + throttle * 650;
    const mgukFreq = 320 + Math.min(1, physics.speedMs / 95) * 1450;
    this.turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.05);
    this.mgukOsc.frequency.setTargetAtTime(mgukFreq, now, 0.05);
    this.turboGain.gain.setTargetAtTime(turboLevel * (physics.shiftTimer > 0 ? 0.4 : 1.0), now, 0.04);

    // Wastegate flutter hint on sharp lift-off in V6H
    if (isHybrid && this.lastTurboBoost > 0.65 && throttle < 0.12) {
      this.triggerShiftPop(false);
    }
    this.lastTurboBoost = throttle * rpmNorm;

    // Tire screech & off-road gravel rumble
    const offRoad = physics.surface !== 'asphalt' && physics.surface !== 'curb';
    const speedFactor = Math.min(1, physics.speedMs / 35);
    const screech = offRoad
      ? speedFactor * 0.28
      : physics.tireSlip * speedFactor * 0.45;
    this.tireFilter.frequency.setTargetAtTime(offRoad ? 240 : 1200 + physics.tireSlip * 550, now, 0.04);
    this.tireFilter.Q.setTargetAtTime(offRoad ? 1.1 : 6.0, now, 0.04);
    this.tireGain.gain.setTargetAtTime(screech * (this.settings.tireVolume ?? 0.6), now, 0.03);

    // Wind rush proportional to speed
    const windLevel = Math.pow(Math.min(1, physics.speedMs / 92), 1.45) * 0.36;
    this.windFilter.frequency.setTargetAtTime(260 + physics.speedMs * 18, now, 0.06);
    this.windGain.gain.setTargetAtTime(windLevel * (this.settings.windVolume ?? 0.45), now, 0.05);
  }
}
