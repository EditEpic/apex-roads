// Realistic procedural Web Audio API Formula 1 Power Unit Synthesizer
// Tuned especially for 2026 F1 1.6L V6 Hybrid (50/50 ICE + 350kW MGU-K, no MGU-H):
//  - Combustion-jittered firing-order oscillator stack (no flat synth buzz)
//  - Dual exhaust-header formant filters + dynamic waveshaper saturation
//  - Prominent 2026 MGU-K electric inverter whine (both accel & braking regen!)
//  - Raw unmuffled turbocharger spool whistle + wastegate flutter on lift-off
//  - Seamless-shift ignition-cut crackle, overrun burble, downshift blips & tire/wind audio

export class F1EngineAudio {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.engineType = 'V6H';
    this.lastThrottle = 0;
    this.lastTurboBoost = 0;
    this.overrunTimer = 0;

    // Master & buses
    this.masterGain = null;
    this.engineGain = null;
    this.mgukGain = null;
    this.turboGain = null;
    this.tireGain = null;
    this.windGain = null;
    this.noiseBuffer = null;

    // Combustion ICE oscillators
    this.oscMain = null;     // primary firing frequency
    this.oscDetune = null;   // slightly detuned bank for real V-engine thickness
    this.oscHarm = null;     // upper firing order snarl
    this.oscSub = null;      // crankshaft low-end body
    this.roughLfo = null;    // combustion cycle irregularity FM
    this.roughGain = null;

    // Exhaust body & formant shaping
    this.shaper = null;
    this.lowpass = null;
    this.barkFormant = null;    // exhaust throat (~620–850 Hz)
    this.headerFormant = null;  // metallic collector snarl (~1650–2500 Hz)

    // 2026 Hybrid electric & turbo layers
    this.mgukOsc1 = null;    // primary inverter harmonic
    this.mgukOsc2 = null;    // upper crystalline electric harmonic
    this.mgukFilter = null;
    this.turboOsc = null;    // high-RPM spool whistle
    this.turboNoiseGain = null;
    this.turboNoiseFilter = null;

    // Ambient / tires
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

    // Subtle master limiter/compressor so high-RPM layers stay punchy without clipping
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 18;
    comp.ratio.value = 6;
    comp.attack.value = 0.004;
    comp.release.value = 0.08;
    this.masterGain.connect(comp);
    comp.connect(ctx.destination);

    // Reusable noise buffer (2s, blended pink/white for organic air & exhaust crackle)
    const bufSize = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    for (let i = 0; i < bufSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.96 * b0 + white * 0.08;
      b1 = 0.85 * b1 + white * 0.16;
      data[i] = Math.max(-1, Math.min(1, white * 0.45 + b0 * 1.4 + b1 * 0.8));
    }

    // ---- ICE Engine Bus ----
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = this.makeDistortionCurve(28);
    this.shaper.oversample = '2x';

    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.lowpass.frequency.value = 1900;
    this.lowpass.Q.value = 1.6;

    this.barkFormant = ctx.createBiquadFilter();
    this.barkFormant.type = 'peaking';
    this.barkFormant.frequency.value = 680;
    this.barkFormant.Q.value = 2.6;
    this.barkFormant.gain.value = 8.5;

    this.headerFormant = ctx.createBiquadFilter();
    this.headerFormant.type = 'peaking';
    this.headerFormant.frequency.value = 1850;
    this.headerFormant.Q.value = 3.2;
    this.headerFormant.gain.value = 9.0;

    this.shaper.connect(this.lowpass);
    this.lowpass.connect(this.barkFormant);
    this.barkFormant.connect(this.headerFormant);
    this.headerFormant.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    // Dual-bank V-engine oscillators
    this.oscMain = ctx.createOscillator();
    this.oscDetune = ctx.createOscillator();
    this.oscHarm = ctx.createOscillator();
    this.oscSub = ctx.createOscillator();

    this.oscMain.type = 'sawtooth';
    this.oscDetune.type = 'sawtooth';
    this.oscHarm.type = 'square';
    this.oscSub.type = 'triangle';

    // Tiny detune gives realistic twin-bank exhaust phasing
    this.oscDetune.detune.value = 9;

    // Combustion cycle roughness (FM flutter proportional to firing rate)
    this.roughLfo = ctx.createOscillator();
    this.roughLfo.type = 'sawtooth';
    this.roughLfo.frequency.value = 52;
    this.roughGain = ctx.createGain();
    this.roughGain.gain.value = 16;
    this.roughLfo.connect(this.roughGain);
    this.roughGain.connect(this.oscMain.frequency);
    this.roughGain.connect(this.oscDetune.frequency);
    this.roughLfo.start();

    const gMain = ctx.createGain(); gMain.gain.value = 0.36;
    const gDet = ctx.createGain(); gDet.gain.value = 0.24;
    const gHarm = ctx.createGain(); gHarm.gain.value = 0.14;
    const gSub = ctx.createGain(); gSub.gain.value = 0.30;

    this.oscMain.connect(gMain); gMain.connect(this.shaper);
    this.oscDetune.connect(gDet); gDet.connect(this.shaper);
    this.oscHarm.connect(gHarm); gHarm.connect(this.shaper);
    this.oscSub.connect(gSub); gSub.connect(this.shaper);

    this.oscMain.start();
    this.oscDetune.start();
    this.oscHarm.start();
    this.oscSub.start();

    // ---- 2026 MGU-K Electric Inverter Whine ----
    this.mgukGain = ctx.createGain();
    this.mgukGain.gain.value = 0;
    this.mgukFilter = ctx.createBiquadFilter();
    this.mgukFilter.type = 'bandpass';
    this.mgukFilter.frequency.value = 1400;
    this.mgukFilter.Q.value = 2.4;

    this.mgukOsc1 = ctx.createOscillator();
    this.mgukOsc1.type = 'sawtooth';
    this.mgukOsc2 = ctx.createOscillator();
    this.mgukOsc2.type = 'triangle';

    const mg1 = ctx.createGain(); mg1.gain.value = 0.16;
    const mg2 = ctx.createGain(); mg2.gain.value = 0.12;
    this.mgukOsc1.connect(mg1); mg1.connect(this.mgukFilter);
    this.mgukOsc2.connect(mg2); mg2.connect(this.mgukFilter);
    this.mgukFilter.connect(this.mgukGain);
    this.mgukGain.connect(this.masterGain);
    this.mgukOsc1.start();
    this.mgukOsc2.start();

    // ---- Raw 2026 Turbo Spool Whistle & Air Rush ----
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 2200;
    const tOscG = ctx.createGain(); tOscG.gain.value = 0.22;
    this.turboOsc.connect(tOscG);
    tOscG.connect(this.turboGain);
    this.turboGain.connect(this.masterGain);
    this.turboOsc.start();

    const turboNoiseSrc = ctx.createBufferSource();
    turboNoiseSrc.buffer = this.noiseBuffer;
    turboNoiseSrc.loop = true;
    this.turboNoiseFilter = ctx.createBiquadFilter();
    this.turboNoiseFilter.type = 'bandpass';
    this.turboNoiseFilter.frequency.value = 3200;
    this.turboNoiseFilter.Q.value = 4.2;
    this.turboNoiseGain = ctx.createGain();
    this.turboNoiseGain.gain.value = 0;
    turboNoiseSrc.connect(this.turboNoiseFilter);
    this.turboNoiseFilter.connect(this.turboNoiseGain);
    this.turboNoiseGain.connect(this.masterGain);
    turboNoiseSrc.start();

    // ---- Tire Screech & Off-road Gravel ----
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

    // ---- Aerodynamic Wind Rush ----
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
    this.setEngineType(this.engineType);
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
    this.engineType = type || 'V6H';
    if (!this.ready) return;

    if (type === 'V10') {
      this.barkFormant.frequency.value = 920;
      this.barkFormant.gain.value = 9;
      this.headerFormant.frequency.value = 2550;
      this.headerFormant.gain.value = 12;
      this.shaper.curve = this.makeDistortionCurve(24);
      this.roughGain.gain.value = 11;
    } else if (type === 'V8') {
      this.barkFormant.frequency.value = 820;
      this.barkFormant.gain.value = 9;
      this.headerFormant.frequency.value = 2150;
      this.headerFormant.gain.value = 10.5;
      this.shaper.curve = this.makeDistortionCurve(28);
      this.roughGain.gain.value = 14;
    } else {
      // 2026 F1 1.6L V6 Hybrid (raw unmuffled exhaust bark, no MGU-H!)
      this.barkFormant.frequency.value = 640;
      this.barkFormant.gain.value = 10.5;
      this.headerFormant.frequency.value = 1780;
      this.headerFormant.gain.value = 9.5;
      this.shaper.curve = this.makeDistortionCurve(34);
      this.roughGain.gain.value = 20;
    }
  }

  // Raw wastegate flutter ("stu-tu-tu") when lifting off boost on 2026 cars
  triggerWastegateFlutter() {
    if (!this.ready || this.settings.muted) return;
    const vol = (this.settings.turboVolume ?? 0.7) * 0.24;
    if (vol <= 0.01) return;

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const pulses = 4;
    for (let i = 0; i < pulses; i++) {
      const t = now + i * 0.055;
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuffer;

      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 - i * 260, t);
      bp.Q.value = 4.5;

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(vol * Math.pow(0.74, i), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.048);

      src.connect(bp);
      bp.connect(g);
      g.connect(this.masterGain);
      src.start(t);
      src.stop(t + 0.055);
    }
  }

  // Crisp seamless-shift ignition-cut boom + exhaust pop + downshift bark
  triggerShiftPop(isUpshift = true) {
    if (!this.ready || this.settings.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vol = (this.settings.turboVolume ?? 0.7) * 0.52;
    if (vol <= 0.01) return;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isUpshift ? 540 : 780, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + (isUpshift ? 0.085 : 0.14));
    filter.Q.value = isUpshift ? 1.8 : 2.3;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isUpshift ? 0.095 : 0.15));

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.16);

    // Pneumatic F1 paddle-shift thump
    const thump = ctx.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(isUpshift ? 175 : 145, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.06);
    const tg = ctx.createGain();
    tg.gain.setValueAtTime(vol * 0.55, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    thump.connect(tg);
    tg.connect(this.masterGain);
    thump.start(now);
    thump.stop(now + 0.07);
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
    this.masterGain.gain.setTargetAtTime(master * 0.34, now, 0.04);

    // Firing order: V6 (3 per rev), V8 (4 per rev), V10 (5 per rev)
    const cylinders = this.engineType === 'V10' ? 10 : this.engineType === 'V8' ? 8 : 6;
    const firingFreq = (physics.rpm / 60) * (cylinders / 2);
    const rpmNorm = Math.min(1, physics.rpm / physics.car.maxRpm);
    const speedNorm = Math.min(1, physics.speedMs / 96);

    this.oscMain.frequency.setTargetAtTime(firingFreq, now, 0.012);
    this.oscDetune.frequency.setTargetAtTime(firingFreq * 1.003, now, 0.012);
    this.oscHarm.frequency.setTargetAtTime(firingFreq * (this.engineType === 'V10' ? 1.5 : 2.0), now, 0.012);
    this.oscSub.frequency.setTargetAtTime(firingFreq * 0.5, now, 0.012);

    // Roughness modulation follows crankshaft speed
    this.roughLfo.frequency.setTargetAtTime(Math.max(18, firingFreq * 0.16), now, 0.03);
    this.roughGain.gain.setTargetAtTime(
      (this.engineType === 'V6H' ? 22 : 12) * (0.45 + rpmNorm * 0.55),
      now,
      0.03
    );

    // Shift ignition cut (MGU-K keeps slight torque fill during shifts!)
    const cutMult = physics.revLimitCut ? 0.28 : physics.shiftTimer > 0 ? 0.22 : 1.0;

    // Load-sensitive exhaust filter + dynamic bark resonance
    const baseCut = this.engineType === 'V10' ? 4800 : this.engineType === 'V8' ? 4100 : 3250;
    const cutoff = 420 + rpmNorm * baseCut * (0.4 + throttle * 0.78);
    this.lowpass.frequency.setTargetAtTime(cutoff, now, 0.02);

    const engVol =
      (this.settings.engineVolume ?? 0.85) *
      (0.26 + throttle * 0.44 + rpmNorm * 0.3) *
      cutMult;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.018);

    // ---- 2026 F1 MGU-K Electric Inverter Scream (50/50 Hybrid!) ----
    const isHybrid = this.engineType === 'V6H';
    const isBrakingRegen = isHybrid && throttle < 0.08 && physics.speedMs > 18;
    const mgukTargetVol = isHybrid
      ? (this.settings.turboVolume ?? 0.7) * (0.08 + speedNorm * 0.28 + throttle * 0.22 + (isBrakingRegen ? 0.24 : 0))
      : 0;
    // Futuristic rising inverter pitch (drops slightly under regen braking)
    const mgukFreq = isBrakingRegen
      ? 620 + speedNorm * 1350
      : 420 + speedNorm * 1950 + throttle * 240;

    this.mgukOsc1.frequency.setTargetAtTime(mgukFreq, now, 0.035);
    this.mgukOsc2.frequency.setTargetAtTime(mgukFreq * 1.98, now, 0.035);
    this.mgukFilter.frequency.setTargetAtTime(mgukFreq * 1.25, now, 0.04);
    this.mgukGain.gain.setTargetAtTime(mgukTargetVol, now, 0.03);

    // ---- Raw 2026 Turbo Spool Whistle & Intake Air ----
    const boost = throttle * rpmNorm;
    const turboVol = isHybrid
      ? (this.settings.turboVolume ?? 0.7) * (0.06 + boost * 0.46)
      : (this.settings.turboVolume ?? 0.7) * (rpmNorm * 0.04);
    const turboFreq = 1900 + rpmNorm * 3800 + throttle * 750;
    this.turboOsc.frequency.setTargetAtTime(turboFreq, now, 0.04);
    this.turboGain.gain.setTargetAtTime(turboVol * (physics.shiftTimer > 0 ? 0.45 : 1.0), now, 0.035);

    this.turboNoiseFilter.frequency.setTargetAtTime(2400 + rpmNorm * 2800, now, 0.04);
    this.turboNoiseGain.gain.setTargetAtTime(
      isHybrid ? (this.settings.turboVolume ?? 0.7) * boost * 0.16 : 0,
      now,
      0.035
    );

    // Wastegate flutter on sharp lift-off (2026 no-MGU-H signature!)
    if (isHybrid && this.lastTurboBoost > 0.58 && throttle < 0.15) {
      this.triggerWastegateFlutter();
    }
    this.lastTurboBoost = boost;

    // Subtle overrun exhaust crackle when coasting down from high RPM
    this.overrunTimer -= 0.016;
    if (throttle < 0.08 && rpmNorm > 0.58 && this.overrunTimer <= 0 && Math.random() < 0.14) {
      this.overrunTimer = 0.09 + Math.random() * 0.14;
      this.triggerShiftPop(true);
    }
    this.lastThrottle = throttle;

    // ---- Tire Screech & Off-road Gravel ----
    const offRoad = physics.surface !== 'asphalt' && physics.surface !== 'curb';
    const spdFactor = Math.min(1, physics.speedMs / 34);
    const screech = offRoad ? spdFactor * 0.30 : physics.tireSlip * spdFactor * 0.44;
    this.tireFilter.frequency.setTargetAtTime(offRoad ? 240 : 1220 + physics.tireSlip * 520, now, 0.04);
    this.tireFilter.Q.setTargetAtTime(offRoad ? 1.1 : 6.0, now, 0.04);
    this.tireGain.gain.setTargetAtTime(screech * (this.settings.tireVolume ?? 0.6), now, 0.03);

    // ---- Aerodynamic Wind Rush ----
    const windLevel = Math.pow(speedNorm, 1.45) * 0.38;
    this.windFilter.frequency.setTargetAtTime(260 + physics.speedMs * 19, now, 0.06);
    this.windGain.gain.setTargetAtTime(windLevel * (this.settings.windVolume ?? 0.45), now, 0.05);
  }
}
