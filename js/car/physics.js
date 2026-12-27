import { clamp, lerp } from '../utils/noise.js';

const WHEEL_RADIUS = 0.36;

export class F1Physics {
  constructor(carSpec, settings) {
    this.car = carSpec;
    this.settings = settings;

    this.x = 0;
    this.y = 3;
    this.z = 0;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = 0;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.bodyPitch = 0;
    this.bodyRoll = 0;

    // Drivetrain / shifting state
    this.gear = 1; // -1 = R, 0 = N, 1..N
    this.rpm = carSpec.idleRpm;
    this.clutch = 0; // 0 engaged, 1 pressed
    this.shiftTimer = 0;
    this.revLimitCut = false;
    this.drsActive = false;
    this.exhaustPop = 0;
    this.wheelSpinAngle = 0;
    this.slipAngle = 0;
    this.tireSlip = 0;
    this.surface = 'asphalt';
    this.grounded = true;
    this.speedMs = 0;
    this.forwardSpeed = 0;
    this.lateralSpeed = 0;
    this.steerAngle = 0;

    // F1 25 ERS & Damage Systems
    this.ersCharge = 100;       // 0 - 100% battery SoC
    this.ersMode = 'MEDIUM';    // NONE | MEDIUM | HOTLAP | OVERTAKE
    this.ersDeploying = false;
    this.overtakeHeld = false;
    this.damage = {
      frontWing: 0, // 0 = pristine, 1 = destroyed
      rearWing: 0,
      floor: 0,
      engine: 0,
      tires: [0, 0, 0, 0] // FL, FR, RL, RR wear (0..1)
    };
    this.lastImpactTime = 0;

    // Events pushed out to main loop / audio
    this.onShift = null; // (newGear, quality, isUpshift)
    this.onRevLimit = null;
    this.onDamage = null;
  }

  setCar(carSpec) {
    this.car = carSpec;
    if (this.gear > carSpec.gears.length) this.gear = carSpec.gears.length;
    this.rpm = Math.max(carSpec.idleRpm, Math.min(this.rpm, carSpec.maxRpm));
  }

  repairAll() {
    this.damage.frontWing = 0;
    this.damage.rearWing = 0;
    this.damage.floor = 0;
    this.damage.engine = 0;
    this.damage.tires = [0, 0, 0, 0];
    this.ersCharge = 100;
  }

  cycleErsMode() {
    const modes = ['NONE', 'MEDIUM', 'HOTLAP', 'OVERTAKE'];
    const idx = modes.indexOf(this.ersMode);
    this.ersMode = modes[(idx + 1) % modes.length];
    return this.ersMode;
  }

  spawn(x, y, z, yaw = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.vx = 0;
    this.vy = 0;
    this.vz = 0;
    this.yaw = yaw;
    this.yawRate = 0;
    this.pitch = 0;
    this.roll = 0;
    this.gear = 1;
    this.rpm = this.car.idleRpm;
    this.drsActive = false;
    this.grounded = true;
    this.repairAll();
  }

  getGearRatio(g) {
    if (g === -1) return -this.car.reverseRatio;
    if (g === 0) return 0;
    return this.car.gears[clamp(g - 1, 0, this.car.gears.length - 1)];
  }

  getTorqueMultiplier(rpm) {
    const norm = rpm / this.car.maxRpm;
    if (this.car.engineType === 'V6H') {
      // Strong low-mid hybrid torque + strong top end
      if (norm < 0.25) return 0.65 + norm * 1.2;
      if (norm < 0.85) return 0.95 + Math.sin(((norm - 0.25) / 0.6) * Math.PI) * 0.14;
      return Math.max(0.45, 1.0 - (norm - 0.85) * 2.2);
    }
    if (this.car.engineType === 'V8') {
      if (norm < 0.3) return 0.52 + norm * 1.2;
      if (norm < 0.9) return 0.88 + Math.sin(((norm - 0.3) / 0.6) * Math.PI) * 0.2;
      return Math.max(0.42, 1.0 - (norm - 0.9) * 3.0);
    }
    // V10 screams on top!
    if (norm < 0.35) return 0.48 + norm * 1.1;
    if (norm < 0.92) return 0.86 + Math.sin(((norm - 0.35) / 0.57) * Math.PI) * 0.25;
    return Math.max(0.4, 1.02 - (norm - 0.92) * 3.4);
  }

  shiftUp(clutchPressed = false) {
    if (this.settings.transmission === 'manual' && !clutchPressed && this.gear >= 1) {
      // Still allow crunch shift but with longer pause
      this.shiftTimer = 0.14;
    } else {
      this.shiftTimer = 0.065;
    }

    if (this.gear < this.car.gears.length) {
      const prevRatio = this.rpm / this.car.maxRpm;
      const prevGear = this.gear;
      this.gear += 1;
      if (prevGear >= 1) {
        this.exhaustPop = 1.0;
        let quality = 'normal';
        if (prevRatio >= 0.88 && prevRatio <= 0.985) quality = 'perfect';
        else if (prevRatio < 0.65) quality = 'early';
        else if (prevRatio > 0.985) quality = 'late';
        if (this.onShift) this.onShift(this.gear, quality, true);
      } else {
        if (this.onShift) this.onShift(this.gear, 'info', true);
      }
    }
  }

  shiftDown(clutchPressed = false) {
    if (this.gear > -1) {
      if (this.gear === 1 && this.forwardSpeed > 14) {
        // Prevent accidental reverse at high speed
        this.gear = 0;
        if (this.onShift) this.onShift(0, 'info', false);
        return;
      }
      this.gear -= 1;
      this.shiftTimer = this.settings.transmission === 'manual' && !clutchPressed ? 0.12 : 0.055;
      if (this.gear >= 1 && this.settings.autoBlip) {
        this.exhaustPop = 0.85;
        this.rpm = Math.min(this.car.maxRpm * 0.98, this.rpm + 2200);
      }
      if (this.onShift) this.onShift(this.gear, 'info', false);
    }
  }

  step(dt, input, world) {
    dt = Math.min(dt, 0.05);

    const sens = this.settings.steeringSensitivity ?? 1.0;
    const retSpeed = this.settings.steeringReturnSpeed ?? 1.2;
    const lin = this.settings.steeringLinearity ?? 1.35;
    const deadzone = this.settings.steeringDeadzone ?? 0.02;

    // Input shaping
    let rawSteer = input.steer;
    if (Math.abs(rawSteer) < deadzone) rawSteer = 0;
    const shapedSteer = Math.sign(rawSteer) * Math.pow(Math.abs(rawSteer), lin);

    const steerRate = rawSteer !== 0 ? 7.2 * sens : 10.5 * retSpeed;
    const targetSteer = shapedSteer * clamp(0.75 * sens, 0.3, 1.4);
    this.steerAngle = lerp(this.steerAngle, targetSteer, clamp(dt * steerRate, 0, 1));

    const throttle = clamp(input.throttle * (this.settings.throttleSensitivity ?? 1.0), 0, 1);
    const brake = clamp(input.brake * (this.settings.brakeSensitivity ?? 1.0), 0, 1);
    this.clutch = this.settings.transmission === 'manual' ? (input.clutch ? 1 : 0) : 0;

    // Crisp speed-sensitive steering lock (nimble in slow corners, rock-solid at 320 km/h)
    const speedFactor = 1 / (1 + this.speedMs * 0.019);
    const maxWheelSteer = 0.50 * clamp(speedFactor + 0.30, 0.34, 1.0);
    const effectiveSteer = clamp(this.steerAngle, -1, 1) * maxWheelSteer;

    // DRS availability
    const wantsDrs = !!input.drs && this.forwardSpeed > 32 && brake < 0.05 && Math.abs(this.steerAngle) < 0.35;
    this.drsActive = wantsDrs;

    // Basis vectors
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    const forwardX = sinY;
    const forwardZ = cosY;
    const rightX = cosY;
    const rightZ = -sinY;

    this.forwardSpeed = this.vx * forwardX + this.vz * forwardZ;
    this.lateralSpeed = this.vx * rightX + this.vz * rightZ;
    this.speedMs = Math.hypot(this.vx, this.vz);

    // Surface info
    const surf = world.getSurfaceInfo(this.x, this.z);
    this.surface = surf.surface;

    const surfaceGrip =
      surf.surface === 'asphalt' ? 1.0 :
      surf.surface === 'curb' ? 0.92 :
      surf.surface === 'grass' ? 0.54 :
      surf.surface === 'sand' ? 0.46 :
      surf.surface === 'snow' ? 0.40 : 0.35;

    const surfaceDrag =
      surf.surface === 'asphalt' ? 1.0 :
      surf.surface === 'curb' ? 1.05 :
      surf.surface === 'grass' ? 1.9 :
      surf.surface === 'sand' ? 2.4 :
      surf.surface === 'snow' ? 1.6 : 4.0;

    // Auto transmission logic
    if (this.settings.transmission === 'auto' && this.shiftTimer <= 0) {
      if (this.gear === 0 && throttle > 0.1) this.gear = 1;
      if (this.gear >= 1) {
        if (this.rpm > this.car.shiftRpm && this.gear < this.car.gears.length && throttle > 0.25) {
          this.shiftUp(true);
        } else if (this.rpm < this.car.maxRpm * 0.48 && this.gear > 1) {
          this.shiftDown(true);
        }
      }
      if (brake > 0.4 && this.forwardSpeed < 1.5 && this.gear >= 1) {
        this.gear = -1;
      } else if (throttle > 0.3 && this.forwardSpeed > -1.0 && this.gear === -1) {
        this.gear = 1;
      }
    }

    if (this.shiftTimer > 0) this.shiftTimer = Math.max(0, this.shiftTimer - dt);
    if (this.exhaustPop > 0) this.exhaustPop = Math.max(0, this.exhaustPop - dt * 3.8);

    // Drivetrain RPM calculation
    const ratio = this.getGearRatio(this.gear);
    const totalRatio = Math.abs(ratio) * this.car.finalDrive;

    if (this.gear === 0 || this.clutch > 0.5) {
      // Free revving!
      const target = this.car.idleRpm + throttle * (this.car.maxRpm * 1.01 - this.car.idleRpm);
      this.rpm = lerp(this.rpm, target, dt * (throttle > 0.05 ? 7.5 : 4.2));
    } else {
      const wheelRpm = (Math.abs(this.forwardSpeed) / (2 * Math.PI * WHEEL_RADIUS)) * 60;
      const coupledRpm = wheelRpm * totalRatio;
      const blended = Math.max(this.car.idleRpm, coupledRpm);
      // Crisp clutch slip only at launch (< 6 m/s) so every gear feels tightly connected!
      if (Math.abs(this.forwardSpeed) < 6 && throttle > 0.1) {
        const launchRpm = this.car.idleRpm + throttle * (this.car.maxRpm * 0.38);
        this.rpm = lerp(this.rpm, Math.max(blended, launchRpm), dt * 11.0);
      } else {
        this.rpm = lerp(this.rpm, blended, dt * 19.0);
      }
    }

    // Rev limiter bounce + slight engine wear if held on redline
    this.revLimitCut = false;
    if (this.settings.revLimiter && this.rpm >= this.car.maxRpm * 0.992) {
      this.revLimitCut = (performance.now() % 75) < 38;
      this.rpm = this.car.maxRpm * (this.revLimitCut ? 0.955 : 0.992);
      this.damage.engine = clamp(this.damage.engine + dt * 0.015, 0, 1);
      if (this.onRevLimit && this.revLimitCut) this.onRevLimit();
    }

    // ---- F1 25 ERS Deployment & Braking Regeneration ----
    const wantOvertake = this.overtakeHeld || this.ersMode === 'OVERTAKE';
    let ersPowerMult = 1.0;
    this.ersDeploying = false;
    if (throttle > 0.25 && this.forwardSpeed > 10 && this.ersCharge > 1.5 && this.ersMode !== 'NONE') {
      const drainRate = wantOvertake ? 16.5 : this.ersMode === 'HOTLAP' ? 10.5 : 4.2;
      this.ersCharge = Math.max(0, this.ersCharge - drainRate * dt);
      ersPowerMult = wantOvertake ? 1.24 : this.ersMode === 'HOTLAP' ? 1.15 : 1.07;
      this.ersDeploying = true;
    } else if (brake > 0.1 || (throttle < 0.08 && this.speedMs > 12)) {
      // MGU-K harvest under braking & coasting
      const regenRate = (brake > 0.1 ? 15.0 : 5.5) * clamp(this.speedMs / 60, 0.3, 1.3);
      this.ersCharge = Math.min(100, this.ersCharge + regenRate * dt);
    }

    // ---- Tire Wear & Aero Damage Impact on Grip ----
    const avgTireWear = (this.damage.tires[0] + this.damage.tires[1] + this.damage.tires[2] + this.damage.tires[3]) / 4;
    const tireGripFactor = 1.0 - avgTireWear * 0.36;
    const aeroLoss = this.damage.frontWing * 0.28 + this.damage.rearWing * 0.24 + this.damage.floor * 0.20;
    const engineHealthFactor = 1.0 - this.damage.engine * 0.25;

    // Longitudinal forces
    const aeroDownforce =
      0.00055 * this.car.downforce * (1 - aeroLoss) * (this.settings.downforceScale ?? 1.0) * (this.drsActive ? 0.76 : 1.0) * this.speedMs * this.speedMs;
    const effectiveGrip = (this.car.baseGrip * surfaceGrip * tireGripFactor) + aeroDownforce * 0.95;

    let driveForce = 0;
    if (this.gear !== 0 && this.clutch < 0.5 && this.shiftTimer <= 0 && !this.revLimitCut && this.grounded) {
      const torqueCurve = this.getTorqueMultiplier(this.rpm);
      let wheelTorque = this.car.peakTorqueNm * torqueCurve * throttle * totalRatio * ersPowerMult * engineHealthFactor;

      // Traction Control System (TCS) prevents excessive wheelspin
      const maxTractionForce = this.car.massKg * 9.81 * effectiveGrip * 1.18;
      if (this.settings.tcs && Math.abs(wheelTorque / WHEEL_RADIUS) > maxTractionForce) {
        wheelTorque = maxTractionForce * WHEEL_RADIUS * 0.96;
      }

      driveForce = (wheelTorque / WHEEL_RADIUS) * Math.sign(ratio);
      if (this.rpm >= this.car.maxRpm * 0.995 && this.settings.revLimiter) {
        driveForce *= 0.1;
      }
    }

    // Engine braking
    const engineBrake =
      this.gear !== 0 && throttle < 0.06 && this.grounded
        ? -Math.sign(this.forwardSpeed) * (this.rpm / this.car.maxRpm) * 1400
        : 0;

    // Braking force (with ABS option)
    let brakeForce = 0;
    if (brake > 0.01 && this.grounded) {
      const maxBrake = this.car.massKg * 9.81 * (this.settings.abs ? 2.45 : 2.1) * surfaceGrip;
      brakeForce = -Math.sign(this.forwardSpeed || 1) * brake * maxBrake;
      if (Math.abs(this.forwardSpeed) < 0.8 && this.gear >= 0) {
        brakeForce = 0;
        this.vx *= 0.8;
        this.vz *= 0.8;
      }
    }

    // Aerodynamic drag + rolling resistance
    const drsDragMult = this.drsActive ? 0.78 : 1.0;
    const aeroDrag = 0.52 * this.car.dragCoeff * drsDragMult * this.speedMs * this.speedMs;
    const rolling = (220 + Math.abs(this.forwardSpeed) * 14) * surfaceDrag;
    const dragForce = -Math.sign(this.forwardSpeed) * (aeroDrag + rolling);

    const netForwardAccel = (driveForce + engineBrake + brakeForce + dragForce) / this.car.massKg;

    // Steering & lateral cornering force (snappy GTA-SA arcade-sim feel!)
    const driftMult = this.settings.driftAssist ? 0.58 : 1.0;
    const trailBrakeBoost = 1 + brake * 0.18;
    const desiredTurnRate =
      Math.abs(this.forwardSpeed) > 0.4
        ? (this.forwardSpeed / 2.75) * Math.tan(effectiveSteer) * clamp(effectiveGrip * 0.68, 0.62, 1.48) * trailBrakeBoost
        : 0;

    const maxYawRate = (this.settings.esc ? 2.55 : 3.55) * (0.65 + surfaceGrip * 0.42);
    const targetYaw = clamp(desiredTurnRate, -maxYawRate, maxYawRate);
    const yawResp = this.settings.esc ? 12.0 : 8.2;
    this.yawRate = lerp(this.yawRate, targetYaw, clamp(dt * yawResp * (this.grounded ? 1 : 0.18), 0, 1));
    this.yaw += this.yawRate * dt;

    // Update forward/lateral velocity with responsive tire grip
    this.forwardSpeed += netForwardAccel * dt;
    const latGrip = clamp(effectiveGrip * 5.8 * driftMult * (this.grounded ? 1 : 0.06), 0.25, 16.5);
    const prevLat = this.lateralSpeed;
    // Rotate current velocity into new heading
    const newSin = Math.sin(this.yaw);
    const newCos = Math.cos(this.yaw);
    const curFwd = this.vx * newSin + this.vz * newCos;
    const curLat = this.vx * newCos - this.vz * newSin;

    const nextFwd = curFwd + netForwardAccel * dt;
    const nextLat = lerp(curLat, 0, clamp(latGrip * dt, 0, 1));

    this.vx = newSin * nextFwd + newCos * nextLat;
    this.vz = newCos * nextFwd - newSin * nextLat;
    this.forwardSpeed = nextFwd;
    this.lateralSpeed = nextLat;

    // Compute slip for audio / particles
    this.slipAngle = Math.abs(this.forwardSpeed) > 3 ? Math.atan2(Math.abs(this.lateralSpeed), Math.abs(this.forwardSpeed)) : 0;
    const wheelSpin =
      !this.settings.tcs && this.gear === 1 && throttle > 0.7 && this.speedMs < 22 ? 0.55 : 0;
    this.tireSlip = clamp(this.slipAngle * 2.2 + wheelSpin + (Math.abs(prevLat) > 6 ? 0.3 : 0), 0, 1);

    // Progressive tire wear from high slip, braking & off-road surfaces
    const wearMult = surf.surface === 'asphalt' ? 1.0 : surf.surface === 'curb' ? 1.6 : 3.2;
    const baseWear = (0.002 + this.tireSlip * 0.014 + brake * 0.008) * (this.speedMs / 65) * wearMult * dt;
    this.damage.tires[0] = clamp(this.damage.tires[0] + baseWear * (this.steerAngle < 0 ? 1.25 : 0.85), 0, 1);
    this.damage.tires[1] = clamp(this.damage.tires[1] + baseWear * (this.steerAngle > 0 ? 1.25 : 0.85), 0, 1);
    this.damage.tires[2] = clamp(this.damage.tires[2] + baseWear * (throttle > 0.7 ? 1.2 : 0.85), 0, 1);
    this.damage.tires[3] = clamp(this.damage.tires[3] + baseWear * (throttle > 0.7 ? 1.2 : 0.85), 0, 1);

    // Move horizontally
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // Vertical gravity & ground hugging
    const targetGround = world.getSurfaceInfo(this.x, this.z);
    const rideHeight = 0.02;
    const floorY = targetGround.height + rideHeight;

    if (this.y > floorY + 0.18 || this.vy > 0.5) {
      this.grounded = false;
      this.vy -= 22.0 * dt;
      this.y += this.vy * dt;
      if (this.y <= floorY) {
        if (this.vy < -7.5) {
          // Heavy bottoming impact damages floor & wings!
          const sev = clamp((-this.vy - 7.5) / 14, 0.05, 0.35);
          this.damage.floor = clamp(this.damage.floor + sev, 0, 1);
          this.damage.frontWing = clamp(this.damage.frontWing + sev * 0.65, 0, 1);
          this.damage.rearWing = clamp(this.damage.rearWing + sev * 0.45, 0, 1);
          if (this.onDamage) this.onDamage('FLOOR / WING IMPACT');
        }
        this.y = floorY;
        this.vy = 0;
        this.grounded = true;
      }
    } else {
      const slopeVy = (floorY - this.y) / Math.max(dt, 0.016);
      this.y = floorY;
      this.vy = clamp(slopeVy, -8, 10);
      this.grounded = true;
    }

    // Terrain alignment pitch & roll
    const n = targetGround.normal;
    const fwdDotN = newSin * n.x + newCos * n.z;
    const rgtDotN = newCos * n.x - newSin * n.z;
    this.pitch = lerp(this.pitch, fwdDotN, clamp(dt * 8.5, 0, 1));
    this.roll = lerp(this.roll, -rgtDotN, clamp(dt * 8.5, 0, 1));

    // Dynamic chassis squat/dive/roll visual feel
    const targetBodyPitch = clamp(-netForwardAccel * 0.0022, -0.045, 0.045);
    const targetBodyRoll = clamp(this.yawRate * this.speedMs * 0.0009, -0.06, 0.06);
    this.bodyPitch = lerp(this.bodyPitch, targetBodyPitch, dt * 8);
    this.bodyRoll = lerp(this.bodyRoll, targetBodyRoll, dt * 8);

    // Wheel rotation
    this.wheelSpinAngle += (this.forwardSpeed / WHEEL_RADIUS) * dt;
  }
}
