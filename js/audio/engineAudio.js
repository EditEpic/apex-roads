// Completely rebuilt F1 V10 Screamer Audio Engine (Web Audio API, zero external assets)
// Uses:
//  1. Custom PeriodicWave combustion harmonic spectra (NOT plain sawtooth buzz!)
//  2. Titanium exhaust pipe comb-filter resonator (tiny 4-9ms feedback delay = real F1 shriek!)
//  3. Airbox intake howl (high-RPM resonant bandpass noise)
//  4. Twin-bank V-engine phasing + load-sensitive throttle body opening
//  5. Crisp ignition-cut upshift bang, downshift rev-match bark & overrun crackle

export class F1EngineAudio {
  constructor(settings) {
    this.settings = settings;
    this.ctx = null;
    this.ready = false;
    this.engineType = 'V10';
    this.lastTurboBoost = 0;
    this.overrunTimer = 0;

    this.masterGain = null;
    this.engineGain = null;
    this.airboxGain = null;
    this.pipeDelay = null;
    this.pipeFeedback = null;
    this.turboGain = null;
    this.tireGain = null;
    this.windGain = null;
    this.noiseBuffer = null;

    this.oscA = null;
    this.oscB = null;
    this.oscScream = null;
    this.oscSub = null;
    this.airboxFilter = null;
    this.exhaustLow = null;
    this.exhaustPeak1 = null;
    this.exhaustPeak2 = null;
    this.shaper = null;

    this.turboOsc = null;
    this.tireFilter = null;
    this.windFilter = null;

    this.waveV10 = null;
    this.waveV8 = null;
    this.waveV6 = null;
  }

  // Build authentic combustion Fourier harmonic tables for real F1 firing orders
  buildCombustionWave(ctx, realArr, imagArr) {
    return ctx.createPeriodicWave(new Float32Array(realArr), new Float32Array(imagArr), {
      disableNormalization: false
    });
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

    // Master dynamics compressor so the screaming V10 stays huge without clipping
    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -10;
    comp.knee.value = 14;
    comp.ratio.value = 7;
    comp.attack.value = 0.002;
    comp.release.value = 0.07;
    this.masterGain.connect(comp);
    comp.connect(ctx.destination);

    // Custom F1 combustion harmonic spectra (zero flat sawtooth sound!)
    // Index = harmonic number (0 = DC)
    this.waveV10 = this.buildCombustionWave(
      ctx,
      [0, 0.25, 0.90, 0.55, 0.72, 1.00, 0.42, 0.62, 0.38, 0.28, 0.48, 0.22, 0.18, 0.15, 0.12],
      [0, 0.10, 0.25, 0.18, 0.12, 0.40, 0.15, 0.22, 0.10, 0.08, 0.18, 0.06, 0.05, 0.04, 0.03]
    );
    this.waveV8 = this.buildCombustionWave(
      ctx,
      [0, 0.30, 0.85, 0.45, 0.95, 0.40, 0.65, 0.32, 0.50, 0.25, 0.20, 0.15, 0.12],
      [0, 0.12, 0.20, 0.12, 0.35, 0.10, 0.18, 0.08, 0.14, 0.06, 0.05, 0.04, 0.03]
    );
    this.waveV6 = this.buildCombustionWave(
      ctx,
      [0, 0.40, 0.75, 0.95, 0.42, 0.38, 0.68, 0.28, 0.35, 0.22, 0.18, 0.12],
      [0, 0.15, 0.22, 0.30, 0.10, 0.12, 0.20, 0.08, 0.10, 0.06, 0.05, 0.03]
    );

    // Organic noise buffer (2s)
    const bufSize = ctx.sampleRate * 2;
    this.noiseBuffer = ctx.createBuffer(1, bufSize, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufSize; i++) {
      const w = Math.random() * 2 - 1;
      last = (last + 0.06 * w) / 1.06;
      data[i] = Math.max(-1, Math.min(1, w * 0.55 + last * 1.6));
    }

    // ---- Main V10 Exhaust Engine Bus ----
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;

    this.shaper = ctx.createWaveShaper();
    this.shaper.curve = this.makeDistortionCurve(38);
    this.shaper.oversample = '2x';

    // Real titanium exhaust header comb-filter (short feedback delay = unmistakable F1 wail!)
    this.pipeDelay = ctx.createDelay(0.05);
    this.pipeDelay.delayTime.value = 0.0042;
    this.pipeFeedback = ctx.createGain();
    this.pipeFeedback.gain.value = 0.48;
    this.pipeDelay.connect(this.pipeFeedback);
    this.pipeFeedback.connect(this.pipeDelay);

    const dryGain = ctx.createGain();
    dryGain.gain.value = 0.72;
    const wetGain = ctx.createGain();
    wetGain.gain.value = 0.52;

    this.exhaustLow = ctx.createBiquadFilter();
    this.exhaustLow.type = 'lowpass';
    this.exhaustLow.frequency.value = 5400;
    this.exhaustLow.Q.value = 1.4;

    this.exhaustPeak1 = ctx.createBiquadFilter();
    this.exhaustPeak1.type = 'peaking';
    this.exhaustPeak1.frequency.value = 1480;
    this.exhaustPeak1.Q.value = 3.2;
    this.exhaustPeak1.gain.value = 11.5;

    this.exhaustPeak2 = ctx.createBiquadFilter();
    this.exhaustPeak2.type = 'peaking';
    this.exhaustPeak2.frequency.value = 3150;
    this.exhaustPeak2.Q.value = 3.6;
    this.exhaustPeak2.gain.value = 10.0;

    this.shaper.connect(dryGain);
    this.shaper.connect(this.pipeDelay);
    this.pipeDelay.connect(wetGain);

    dryGain.connect(this.exhaustLow);
    wetGain.connect(this.exhaustLow);
    this.exhaustLow.connect(this.exhaustPeak1);
    this.exhaustPeak1.connect(this.exhaustPeak2);
    this.exhaustPeak2.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);

    // 4-oscillator twin-bank F1 firing stack
    this.oscA = ctx.createOscillator();
    this.oscB = ctx.createOscillator();
    this.oscScream = ctx.createOscillator();
    this.oscSub = ctx.createOscillator();

    this.oscA.setPeriodicWave(this.waveV10);
    this.oscB.setPeriodicWave(this.waveV10);
    this.oscScream.type = 'triangle';
    this.oscSub.type = 'sine';
    this.oscB.detune.value = 11;

    const gA = ctx.createGain(); gA.gain.value = 0.44;
    const gB = ctx.createGain(); gB.gain.value = 0.34;
    const gS = ctx.createGain(); gS.gain.value = 0.22;
    const gSub = ctx.createGain(); gSub.gain.value = 0.30;

    this.oscA.connect(gA); gA.connect(this.shaper);
    this.oscB.connect(gB); gB.connect(this.shaper);
    this.oscScream.connect(gS); gS.connect(this.shaper);
    this.oscSub.connect(gSub); gSub.connect(this.shaper);

    this.oscA.start();
    this.oscB.start();
    this.oscScream.start();
    this.oscSub.start();

    // ---- Screaming Carbon Airbox Intake Layer ----
    const airSrc = ctx.createBufferSource();
    airSrc.buffer = this.noiseBuffer;
    airSrc.loop = true;
    this.airboxFilter = ctx.createBiquadFilter();
    this.airboxFilter.type = 'bandpass';
    this.airboxFilter.frequency.value = 2100;
    this.airboxFilter.Q.value = 2.8;
    this.airboxGain = ctx.createGain();
    this.airboxGain.gain.value = 0;
    airSrc.connect(this.airboxFilter);
    this.airboxFilter.connect(this.airboxGain);
    this.airboxGain.connect(this.masterGain);
    airSrc.start();

    // ---- Optional subtle whistle / hybrid layer ----
    this.turboGain = ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc = ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 2600;
    const tG = ctx.createGain(); tG.gain.value = 0.14;
    this.turboOsc.connect(tG);
    tG.connect(this.turboGain);
    this.turboGain.connect(this.masterGain);
    this.turboOsc.start();

    // ---- Tire Screech & Gravel ----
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

    // ---- Wind Rush ----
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
    this.engineType = type || 'V10';
    if (!this.ready) return;

    // Give EVERY car the screaming iconic V10 metallic pipe character (with subtle V8/V6 tuning)
    if (type === 'V8') {
      this.oscA.setPeriodicWave(this.waveV8);
      this.oscB.setPeriodicWave(this.waveV8);
      this.exhaustPeak1.frequency.value = 1280;
      this.exhaustPeak2.frequency.value = 2700;
      this.pipeFeedback.gain.value = 0.44;
    } else if (type === 'V6H') {
      this.oscA.setPeriodicWave(this.waveV6);
      this.oscB.setPeriodicWave(this.waveV6);
      this.exhaustPeak1.frequency.value = 1380;
      this.exhaustPeak2.frequency.value = 2850;
      this.pipeFeedback.gain.value = 0.46;
    } else {
      // Pure 19,000 RPM screaming V10!
      this.oscA.setPeriodicWave(this.waveV10);
      this.oscB.setPeriodicWave(this.waveV10);
      this.exhaustPeak1.frequency.value = 1580;
      this.exhaustPeak2.frequency.value = 3350;
      this.pipeFeedback.gain.value = 0.52;
    }
  }

  triggerShiftPop(isUpshift = true) {
    if (!this.ready || this.settings.muted) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const vol = (this.settings.turboVolume ?? 0.7) * 0.56;
    if (vol <= 0.01) return;

    // Violent V10 seamless-shift exhaust crack!
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(isUpshift ? 920 : 1150, now);
    filter.frequency.exponentialRampToValueAtTime(220, now + (isUpshift ? 0.075 : 0.13));
    filter.Q.value = 1.6;

    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + (isUpshift ? 0.085 : 0.14));

    src.connect(filter);
    filter.connect(g);
    g.connect(this.masterGain);
    src.start(now);
    src.stop(now + 0.15);

    const punch = ctx.createOscillator();
    punch.type = 'sine';
    punch.frequency.setValueAtTime(isUpshift ? 210 : 165, now);
    punch.frequency.exponentialRampToValueAtTime(52, now + 0.055);
    const pg = ctx.createGain();
    pg.gain.setValueAtTime(vol * 0.6, now);
    pg.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    punch.connect(pg);
    pg.connect(this.masterGain);
    punch.start(now);
    punch.stop(now + 0.065);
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
    this.masterGain.gain.setTargetAtTime(master * 0.42, now, 0.03);

    const rpmNorm = Math.min(1, physics.rpm / physics.car.maxRpm);
    // Drive the V10 firing pitch high & screaming! (10 cylinders = 5 firings/rev)
    const firingFreq = (physics.rpm / 60) * 5.0 * (this.engineType === 'V6H' ? 0.84 : this.engineType === 'V8' ? 0.92 : 1.0);

    this.oscA.frequency.setTargetAtTime(firingFreq, now, 0.01);
    this.oscB.frequency.setTargetAtTime(firingFreq * 1.004, now, 0.01);
    this.oscScream.frequency.setTargetAtTime(firingFreq * 2.0, now, 0.01);
    this.oscSub.frequency.setTargetAtTime(firingFreq * 0.5, now, 0.01);

    // Track the exhaust pipe resonance smoothly with RPM (huge realism secret!)
    const pipeMs = Math.max(0.0020, Math.min(0.012, 1 / Math.max(120, firingFreq * 0.75)));
    this.pipeDelay.delayTime.setTargetAtTime(pipeMs, now, 0.025);

    const cutMult = physics.revLimitCut ? 0.25 : physics.shiftTimer > 0 ? 0.18 : 1.0;

    // Wide screaming filter opening up above 10,000 RPM
    const cutoff = 1100 + Math.pow(rpmNorm, 1.35) * 6200 * (0.45 + throttle * 0.75);
    this.exhaustLow.frequency.setTargetAtTime(cutoff, now, 0.02);

    const engVol =
      (this.settings.engineVolume ?? 0.85) *
      (0.30 + throttle * 0.40 + Math.pow(rpmNorm, 1.15) * 0.42) *
      cutMult;
    this.engineGain.gain.setTargetAtTime(engVol, now, 0.015);

    // Carbon airbox intake howl screaming at high RPM
    this.airboxFilter.frequency.setTargetAtTime(1200 + rpmNorm * 3800, now, 0.03);
    this.airboxGain.gain.setTargetAtTime(
      (this.settings.engineVolume ?? 0.85) * Math.pow(rpmNorm, 1.5) * (0.14 + throttle * 0.22) * cutMult,
      now,
      0.025
    );

    // Subtle high-pitch transmission / intake whistle
    const whistleVol = (this.settings.turboVolume ?? 0.7) * (this.engineType === 'V6H' ? 0.24 : 0.10) * rpmNorm;
    this.turboOsc.frequency.setTargetAtTime(1600 + rpmNorm * 4200, now, 0.035);
    this.turboGain.gain.setTargetAtTime(whistleVol * cutMult, now, 0.03);

    // High-RPM overrun crackle on lift-off
    this.overrunTimer -= 0.016;
    if (throttle < 0.08 && rpmNorm > 0.52 && this.overrunTimer <= 0 && Math.random() < 0.16) {
      this.overrunTimer = 0.08 + Math.random() * 0.14;
      this.triggerShiftPop(false);
    }

    // Tire screech & gravel
    const offRoad = physics.surface !== 'asphalt' && physics.surface !== 'curb';
    const spdFactor = Math.min(1, physics.speedMs / 34);
    const screech = offRoad ? spdFactor * 0.28 : physics.tireSlip * spdFactor * 0.42;
    this.tireFilter.frequency.setTargetAtTime(offRoad ? 240 : 1220 + physics.tireSlip * 520, now, 0.04);
    this.tireFilter.Q.setTargetAtTime(offRoad ? 1.1 : 6.0, now, 0.04);
    this.tireGain.gain.setTargetAtTime(screech * (this.settings.tireVolume ?? 0.6), now, 0.03);

    // Wind rush
    const windLevel = Math.pow(Math.min(1, physics.speedMs / 96), 1.45) * 0.36;
    this.windFilter.frequency.setTargetAtTime(260 + physics.speedMs * 19, now, 0.06);
    this.windGain.gain.setTargetAtTime(windLevel * (this.settings.windVolume ?? 0.45), now, 0.05);
  }
}
