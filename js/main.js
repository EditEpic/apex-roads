import * as THREE from 'three';
import { F1_CARS, getCarById } from './data/cars.js?v=2026b';
import { DEFAULT_SETTINGS, loadSettings, saveSettings, applyQualityPreset } from './data/settings.js';
import { OpenWorldGenerator } from './world/worldGen.js?v=sa_1to2';
import { F1_CIRCUITS, getCircuitById, F1CircuitWorld } from './world/circuits.js?v=sponsors_hp';
import { buildF1CarMesh } from './car/carModel.js?v=sponsors_hp';
import { F1Physics } from './car/physics.js?v=f1_25';
import { F1EngineAudio } from './audio/engineAudio.js?v=f1_25';
import { TeamMultiplayer, generateTeamCode, sanitizeTeamCode } from './net/multiplayer.js';
import { clamp, lerp } from './utils/noise.js';

// ---- Atmosphere palettes (Time of Day) ----
const TIME_PALETTES = {
  dawn:    { sky: '#f2a98d', fog: '#e3b09c', sun: '#ffd3b0', sunInt: 1.1, hemiSky: '#90b4e8', hemiGnd: '#6b5d52', sunPos: [90, 28, 120] },
  morning: { sky: '#9ecdf5', fog: '#b9daf5', sun: '#fff4df', sunInt: 1.4, hemiSky: '#cde6ff', hemiGnd: '#6e7e62', sunPos: [100, 75, 80] },
  noon:    { sky: '#70b7f5', fog: '#a3d0f5', sun: '#ffffff', sunInt: 1.65, hemiSky: '#d4ecff', hemiGnd: '#728268', sunPos: [40, 140, 60] },
  golden:  { sky: '#e6b88a', fog: '#dfb690', sun: '#ffd29d', sunInt: 1.5, hemiSky: '#9cc2ea', hemiGnd: '#6e644c', sunPos: [-120, 42, -70] },
  sunset:  { sky: '#c46f6a', fog: '#b8766a', sun: '#ff9666', sunInt: 1.25, hemiSky: '#6876a8', hemiGnd: '#4f4038', sunPos: [-140, 18, -40] },
  night:   { sky: '#0c1424', fog: '#101a2e', sun: '#8cb4ff', sunInt: 0.45, hemiSky: '#233558', hemiGnd: '#121822', sunPos: [80, 90, -80] }
};

const CAMERA_MODES = ['chase', 'low_chase', 'tcam', 'cockpit', 'hood'];
const CAMERA_LABELS = {
  chase: 'CHASE CAM',
  low_chase: 'LOW CHASE',
  tcam: 'F1 T-CAM',
  cockpit: 'COCKPIT',
  hood: 'NOSE CAM'
};

// ---- State ----
const settings = loadSettings();
let currentCar = getCarById(settings.carId);
let started = false;
let paused = false;
let activeSettingsTab = 'controls';
let lastFrameTime = performance.now();
let fpsAcc = 0;
let fpsFrames = 0;
let displayedFps = 60;
let toastTimeout = null;
let frameLimiterLast = 0;

// ---- Three.js setup ----
const canvas = document.getElementById('game-canvas');
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: settings.antialias,
  powerPreference: 'high-performance'
});
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.08;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(settings.fov, window.innerWidth / window.innerHeight, 0.15, 1600);

const hemiLight = new THREE.HemisphereLight('#cde6ff', '#6e7e62', 0.9);
scene.add(hemiLight);

const sunLight = new THREE.DirectionalLight('#ffd29d', 1.45);
sunLight.position.set(-120, 42, -70);
sunLight.shadow.mapSize.width = 2048;
sunLight.shadow.mapSize.height = 2048;
scene.add(sunLight);

// Headlight for night driving
const headLight = new THREE.SpotLight('#fff6df', 0, 120, Math.PI / 5, 0.45);
scene.add(headLight);
scene.add(headLight.target);

// Stylized GTA San Andreas gradient sky dome + glowing sun disc + drifting clouds
const skyCanvas = document.createElement('canvas');
skyCanvas.width = 4;
skyCanvas.height = 256;
const skyCtx = skyCanvas.getContext('2d');
const skyTex = new THREE.CanvasTexture(skyCanvas);
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(1200, 16, 12),
  new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false, depthWrite: false })
);
scene.add(skyDome);

const sunDisc = new THREE.Mesh(
  new THREE.SphereGeometry(28, 14, 12),
  new THREE.MeshBasicMaterial({ color: '#fff3c4', fog: false })
);
scene.add(sunDisc);

const cloudGroup = new THREE.Group();
const cloudMat = new THREE.MeshBasicMaterial({ color: '#ffffff', transparent: true, opacity: 0.72, fog: false });
const cloudGeo = new THREE.BoxGeometry(1, 1, 1);
for (let i = 0; i < 24; i++) {
  const c = new THREE.Group();
  const a = (i / 24) * Math.PI * 2;
  const dist = 240 + (i % 5) * 140;
  c.position.set(Math.cos(a) * dist, 110 + (i % 3) * 28, Math.sin(a) * dist);
  for (let p = 0; p < 3; p++) {
    const puff = new THREE.Mesh(cloudGeo, cloudMat);
    puff.scale.set(28 + (p * 11), 8 + (p % 2) * 5, 18 + (p * 6));
    puff.position.set((p - 1) * 18, (p % 2) * 4, (p - 1) * 4);
    c.add(puff);
  }
  cloudGroup.add(c);
}
scene.add(cloudGroup);

function updateSkyGradient(topColor, midColor, horizonColor) {
  const grad = skyCtx.createLinearGradient(0, 0, 0, 256);
  grad.addColorStop(0.0, topColor);
  grad.addColorStop(0.45, midColor);
  grad.addColorStop(0.62, horizonColor);
  grad.addColorStop(1.0, horizonColor);
  skyCtx.fillStyle = grad;
  skyCtx.fillRect(0, 0, 4, 256);
  skyTex.needsUpdate = true;
}

// Rain particles (lightweight points)
const rainGeo = new THREE.BufferGeometry();
const RAIN_COUNT = 550;
const rainPos = new Float32Array(RAIN_COUNT * 3);
for (let i = 0; i < RAIN_COUNT; i++) {
  rainPos[i * 3] = (Math.random() - 0.5) * 90;
  rainPos[i * 3 + 1] = Math.random() * 45;
  rainPos[i * 3 + 2] = (Math.random() - 0.5) * 90;
}
rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
const rainMat = new THREE.PointsMaterial({ color: '#c4dcff', size: 0.25, transparent: true, opacity: 0.55 });
const rainPoints = new THREE.Points(rainGeo, rainMat);
rainPoints.visible = false;
scene.add(rainPoints);

// World, Car, Physics, Audio
const openWorld = new OpenWorldGenerator(settings);
let activeMapId = 'open_world'; // 'open_world' | circuit.id
let world = openWorld;
scene.add(world.group);

// Race lap timer state (active when driving on an F1 circuit)
let raceLap = 1;
let raceLapStart = performance.now();
let raceBestMs = null;
let lastTrackProgress = 0;

function formatLapTime(ms) {
  if (ms == null || !isFinite(ms)) return '--:--.---';
  const mins = Math.floor(ms / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const rem = Math.floor(ms % 1000);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(rem).padStart(3, '0')}`;
}

function switchMap(mapId, broadcast = true) {
  if (mapId === activeMapId) return;
  scene.remove(world.group);
  activeMapId = mapId;

  if (mapId === 'open_world') {
    world = openWorld;
    document.getElementById('race-hud').classList.add('hidden');
  } else {
    const spec = getCircuitById(mapId);
    world = new F1CircuitWorld(spec);
    settings.timeOfDay = spec.mood || 'golden';
    applyAtmosphere();
    raceLap = 1;
    raceBestMs = null;
    raceLapStart = performance.now();
    lastTrackProgress = 0;
    document.getElementById('race-track').textContent = spec.shortName;
    document.getElementById('race-lap').textContent = `LAP 1/${spec.laps}`;
    document.getElementById('race-best').textContent = 'BEST --:--.---';
    document.getElementById('race-hud').classList.remove('hidden');
  }

  scene.add(world.group);
  const sp = world.getNearestRoadSpawn(0, 0);
  physics.spawn(sp.x, sp.y, sp.z, sp.yaw);
  world.update(physics.x, physics.z);
  showToast(mapId === 'open_world' ? 'SAN ANDREAS OPEN WORLD' : `CIRCUIT: ${getCircuitById(mapId).shortName}`, 'perfect');

  // Host broadcasts circuit switch to all teammates!
  if (broadcast && typeof mp !== 'undefined' && mp.isActive() && mp.role === 'host') {
    mp.broadcastFromHost({ type: 'welcome', teamCode: mp.teamCode, world: { mapId, seed: settings.seed, timeOfDay: settings.timeOfDay, weather: settings.weather } });
  }
}

let carMesh = buildF1CarMesh(currentCar);
scene.add(carMesh.root);

const physics = new F1Physics(currentCar, settings);
const audio = new F1EngineAudio(settings);
audio.setEngineType(currentCar.engineType);

// Spawn cleanly on nearest road
const initSpawn = world.getNearestRoadSpawn(0, 0);
physics.spawn(initSpawn.x, initSpawn.y, initSpawn.z, initSpawn.yaw);
world.update(physics.x, physics.z);

// Hook shifting events
physics.onShift = (gear, quality, isUpshift) => {
  audio.triggerShiftPop(isUpshift);
  if (quality === 'perfect') showToast(`PERFECT SHIFT · G${gear}`, 'perfect');
  else if (quality === 'early') showToast(`EARLY SHIFT · G${gear}`, 'early');
  else if (quality === 'late') showToast(`LATE SHIFT · G${gear}`, 'late');
  else if (gear === -1) showToast('REVERSE', 'info');
  else if (gear === 0) showToast('NEUTRAL', 'info');
};

// ---- Input state ----
const keys = new Set();
const touch = { left: false, right: false, gas: false, brake: false, drs: false };

function onKeyDown(e) {
  if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
    e.preventDefault();
  }
  const isRepeat = e.repeat;
  keys.add(e.code);

  if (!isRepeat) {
    if (e.code === 'KeyE' || e.code === 'ShiftLeft' || e.code === 'ShiftRight' || e.code === 'KeyX') {
      if (started && !paused) physics.shiftUp(keys.has('KeyV') || keys.has('KeyZ'));
    } else if (e.code === 'KeyQ' || e.code === 'ControlLeft' || e.code === 'ControlRight' || e.code === 'KeyZ') {
      if (started && !paused) physics.shiftDown(keys.has('KeyV'));
    } else if (e.code === 'KeyC') {
      cycleCamera();
    } else if (e.code === 'KeyR') {
      resetUpright();
    } else if (e.code === 'KeyT') {
      teleportToRoad();
    } else if (e.code === 'KeyM') {
      settings.muted = !settings.muted;
      saveSettings(settings);
      updateHudStatic();
      showToast(settings.muted ? 'AUDIO MUTED' : 'AUDIO ON', 'info');
    } else if (e.code === 'KeyG') {
      toggleModal('garage-modal');
    } else if (e.code === 'KeyB') {
      const m = physics.cycleErsMode();
      showToast(`ERS: ${m}`, 'info');
    } else if (e.code === 'Tab') {
      e.preventDefault();
      toggleModal('map-modal');
    } else if (e.code === 'KeyL') {
      toggleModal('team-modal');
    } else if (e.code === 'KeyP' || e.code === 'Escape') {
      if (!document.getElementById('garage-modal').classList.contains('hidden')) {
        closeModal('garage-modal');
      } else if (!document.getElementById('map-modal').classList.contains('hidden')) {
        closeModal('map-modal');
      } else if (!document.getElementById('circuits-modal').classList.contains('hidden')) {
        closeModal('circuits-modal');
      } else if (!document.getElementById('team-modal').classList.contains('hidden')) {
        closeModal('team-modal');
      } else if (started) {
        toggleModal('settings-modal');
      }
    }
  }
}

function onKeyUp(e) {
  keys.delete(e.code);
}

window.addEventListener('keydown', onKeyDown);
window.addEventListener('keyup', onKeyUp);
window.addEventListener('resize', applyRendererSettings);

// Touch button bindings
document.querySelectorAll('[data-touch]').forEach((btn) => {
  const name = btn.dataset.touch;
  const down = (e) => {
    e.preventDefault();
    audio.init();
    if (name === 'upshift') physics.shiftUp(true);
    else if (name === 'downshift') physics.shiftDown(true);
    else if (name === 'drs') touch.drs = !touch.drs;
    else touch[name] = true;
  };
  const up = (e) => {
    e.preventDefault();
    if (name in touch && name !== 'drs') touch[name] = false;
  };
  btn.addEventListener('touchstart', down, { passive: false });
  btn.addEventListener('touchend', up, { passive: false });
  btn.addEventListener('mousedown', down);
  btn.addEventListener('mouseup', up);
  btn.addEventListener('mouseleave', up);
});

function readInput() {
  const left = keys.has('KeyA') || keys.has('ArrowLeft') || touch.left;
  const right = keys.has('KeyD') || keys.has('ArrowRight') || touch.right;
  const gas = keys.has('KeyW') || keys.has('ArrowUp') || touch.gas;
  const brake = keys.has('KeyS') || keys.has('ArrowDown') || touch.brake;
  const drs = keys.has('KeyF') || keys.has('Space') || touch.drs;
  const clutch = keys.has('KeyV');

  return {
    steer: (left ? 1 : 0) - (right ? 1 : 0),
    throttle: gas ? 1 : 0,
    brake: brake ? 1 : 0,
    drs,
    clutch
  };
}

// ---- Apply settings ----
function applyRendererSettings() {
  const scale = clamp(settings.resolutionScale || 0.9, 0.5, 1.0);
  const w = window.innerWidth;
  const h = window.innerHeight;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5) * scale);
  renderer.setSize(w, h, false);
  renderer.shadowMap.enabled = !!settings.shadows;
  camera.aspect = w / h;
  camera.fov = settings.fov || 68;
  camera.updateProjectionMatrix();
}

function applyAtmosphere() {
  const pal = TIME_PALETTES[settings.timeOfDay] || TIME_PALETTES.golden;
  const isOvercast = settings.weather === 'overcast' || settings.weather === 'rain';
  const isFog = settings.weather === 'fog';

  const skyCol = new THREE.Color(pal.sky);
  if (isOvercast) skyCol.lerp(new THREE.Color('#7a8796'), 0.48);
  if (isFog) skyCol.lerp(new THREE.Color('#b8c4cf'), 0.55);

  scene.background = skyCol;
  // Paint rich warm GTA-SA sky gradient matching current time of day
  const topCol = new THREE.Color(pal.sky).multiplyScalar(settings.timeOfDay === 'night' ? 0.65 : 0.72).offsetHSL(0.02, 0.12, -0.14);
  const midCol = skyCol.clone();
  const horCol = new THREE.Color(pal.fog);
  updateSkyGradient(`#${topCol.getHexString()}`, `#${midCol.getHexString()}`, `#${horCol.getHexString()}`);
  sunDisc.material.color.set(settings.timeOfDay === 'night' ? '#d8e6ff' : pal.sun);
  sunDisc.visible = !isOvercast && !isFog;
  cloudMat.opacity = settings.timeOfDay === 'night' ? 0.18 : isOvercast ? 0.85 : 0.68;
  cloudMat.color.set(settings.timeOfDay === 'night' ? '#2c3d5c' : settings.timeOfDay === 'sunset' ? '#ffd0b0' : '#ffffff');

  const fogNear = isFog ? 28 : settings.drawDistance * 75;
  const fogFar = isFog ? 190 : settings.drawDistance * 165;
  scene.fog = settings.fog ? new THREE.Fog(isFog ? '#b8c4cf' : pal.fog, fogNear, fogFar) : null;

  sunLight.color.set(pal.sun);
  sunLight.intensity = isOvercast ? pal.sunInt * 0.55 : pal.sunInt;
  sunLight.position.set(pal.sunPos[0], pal.sunPos[1], pal.sunPos[2]);
  hemiLight.color.set(pal.hemiSky);
  hemiLight.groundColor.set(pal.hemiGnd);

  rainPoints.visible = settings.weather === 'rain' && settings.particles;
  headLight.intensity = settings.timeOfDay === 'night' ? 3.2 : 0;
}

function updateHudStatic() {
  document.getElementById('hud-car-tag').textContent = `${currentCar.shortName} · ${currentCar.engineType}`;
  document.getElementById('hud-max-rpm').textContent = `${currentCar.maxRpm.toLocaleString()} MAX`;
  document.getElementById('hud-unit').textContent = settings.units === 'MPH' ? 'MPH' : 'KM/H';
  document.getElementById('hud-cam-label').textContent = CAMERA_LABELS[settings.cameraMode] || 'CHASE';
  document.getElementById('btn-hud-mute').textContent = settings.muted ? 'MUTED' : 'SFX';
  document.getElementById('hud-fps').classList.toggle('hidden', !settings.showFps);
  document.getElementById('minimap-wrap').classList.toggle('hidden', !settings.showMinimap || settings.minimalHud);
  document.getElementById('telemetry-panel').classList.toggle('hidden', !settings.showTelemetry || settings.minimalHud);
  document.getElementById('hud-info-strip').classList.toggle('hidden', settings.minimalHud);
  document.getElementById('touch-controls').classList.toggle('hidden', !settings.touchControls);

  const transLabel =
    settings.transmission === 'auto' ? 'AUTO' :
    settings.transmission === 'manual' ? 'MAN+C' : 'MAN';
  document.getElementById('badge-trans').textContent = transLabel;
  document.getElementById('badge-abs').classList.toggle('on', !!settings.abs);
  document.getElementById('badge-tcs').classList.toggle('on', !!settings.tcs);

  // Start overlay preview
  document.getElementById('start-car-name').textContent = currentCar.name;
  document.getElementById('start-car-spec').textContent =
    `${currentCar.engineLabel} · ${currentCar.maxRpm.toLocaleString()} RPM · ${currentCar.gears.length}-Speed · ${currentCar.year}`;
}

function selectCar(carId) {
  currentCar = getCarById(carId);
  settings.carId = currentCar.id;
  saveSettings(settings);

  scene.remove(carMesh.root);
  carMesh = buildF1CarMesh(currentCar);
  scene.add(carMesh.root);

  physics.setCar(currentCar);
  audio.setEngineType(currentCar.engineType);
  updateHudStatic();
  renderGarage();
  showToast(`LOADED ${currentCar.name.toUpperCase()}`, 'info');
}

function cycleCamera() {
  const idx = CAMERA_MODES.indexOf(settings.cameraMode);
  settings.cameraMode = CAMERA_MODES[(idx + 1) % CAMERA_MODES.length];
  saveSettings(settings);
  updateHudStatic();
  showToast(CAMERA_LABELS[settings.cameraMode], 'info');
}

function resetUpright() {
  const surf = world.getSurfaceInfo(physics.x, physics.z);
  physics.spawn(physics.x, surf.height + 0.8, physics.z, physics.yaw);
  showToast('CAR RESET', 'info');
}

function teleportToRoad() {
  const sp = world.getNearestRoadSpawn(physics.x, physics.z);
  physics.spawn(sp.x, sp.y, sp.z, sp.yaw);
  showToast('TELEPORTED TO ROAD', 'info');
}

function showToast(text, kind = 'info') {
  const el = document.getElementById('shift-toast');
  el.textContent = text;
  el.className = `shift-toast show ${kind}`;
  if (toastTimeout) clearTimeout(toastTimeout);
  toastTimeout = setTimeout(() => el.classList.remove('show'), 1100);
}

// ---- Modals ----
function openModal(id) {
  document.getElementById(id).classList.remove('hidden');
  paused = true;
  if (id === 'garage-modal') renderGarage();
  if (id === 'map-modal') renderWorldMap();
  if (id === 'circuits-modal') renderCircuits();
  if (id === 'settings-modal') renderSettingsTab();
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
  const anyOpen =
    !document.getElementById('garage-modal').classList.contains('hidden') ||
    !document.getElementById('map-modal').classList.contains('hidden') ||
    !document.getElementById('circuits-modal').classList.contains('hidden') ||
    !document.getElementById('team-modal').classList.contains('hidden') ||
    !document.getElementById('settings-modal').classList.contains('hidden');
  paused = anyOpen;
}

function renderCircuits() {
  const grid = document.getElementById('circuit-grid');
  const openCard = `
    <div class="car-card ${activeMapId === 'open_world' ? 'selected' : ''}" data-map-id="open_world">
      <div class="car-swatch"><span style="background:#4e7a3c"></span><span style="background:#d9b578"></span><span style="background:#1b7da8"></span></div>
      <div class="car-card-title">San Andreas State</div>
      <div class="car-card-meta">OPEN WORLD · FREE ROAM</div>
      <div class="car-card-desc">Los Santos, Vinewood, Santa Maria Pier, LSIA, Mount Chiliad, San Fierro &amp; Las Venturas.</div>
    </div>
  `;
  const trackCards = F1_CIRCUITS.map((c) => `
    <div class="car-card ${activeMapId === c.id ? 'selected' : ''}" data-map-id="${c.id}">
      <div class="car-swatch"><span style="background:#ff2e4c"></span><span style="background:${c.groundColor}"></span><span style="background:#f4f6f8"></span></div>
      <div class="car-card-title">${c.name}</div>
      <div class="car-card-meta">${c.country.toUpperCase()} · ${c.laps} LAPS</div>
      <div class="car-card-desc">${c.description}</div>
    </div>
  `).join('');
  grid.innerHTML = openCard + trackCards;
  grid.querySelectorAll('[data-map-id]').forEach((el) => {
    el.addEventListener('click', () => {
      switchMap(el.dataset.mapId, true);
      closeModal('circuits-modal');
    });
  });
}

function toggleModal(id) {
  const el = document.getElementById(id);
  if (el.classList.contains('hidden')) openModal(id);
  else closeModal(id);
}

// ---- Garage UI ----
function renderGarage() {
  const grid = document.getElementById('car-grid');
  grid.innerHTML = F1_CARS.map((c) => {
    const sel = c.id === currentCar.id ? 'selected' : '';
    return `
      <div class="car-card ${sel}" data-car-id="${c.id}">
        <div class="car-swatch">
          <span style="background:${c.colors.primary}"></span>
          <span style="background:${c.colors.secondary}"></span>
          <span style="background:${c.colors.accent}"></span>
        </div>
        <div class="car-card-title">${c.name}</div>
        <div class="car-card-meta">${c.year} · ${c.engineLabel} · ${c.gears.length}-SPD</div>
        <div class="car-card-desc">${c.description}</div>
        <div class="car-stats">
          <div class="stat-row"><span>SPEED</span><div class="stat-bar"><i style="width:${c.stats.speed}%"></i></div></div>
          <div class="stat-row"><span>ACCEL</span><div class="stat-bar"><i style="width:${c.stats.accel}%;background:#1fe074"></i></div></div>
          <div class="stat-row"><span>GRIP</span><div class="stat-bar"><i style="width:${c.stats.grip}%;background:#00d2ff"></i></div></div>
          <div class="stat-row"><span>SOUND</span><div class="stat-bar"><i style="width:${c.stats.sound}%;background:#ffb020"></i></div></div>
        </div>
      </div>
    `;
  }).join('');

  grid.querySelectorAll('.car-card').forEach((card) => {
    card.addEventListener('click', () => {
      selectCar(card.dataset.carId);
      closeModal('garage-modal');
    });
  });
}

// ---- Settings Schema & Dynamic Renderer ----
const SETTINGS_SCHEMA = {
  controls: [
    { key: 'steeringSensitivity', type: 'range', label: 'Steering Sensitivity', desc: 'How sharply the car turns in response to steering input.', min: 0.3, max: 2.5, step: 0.05 },
    { key: 'steeringReturnSpeed', type: 'range', label: 'Steering Return Speed', desc: 'How quickly the wheel centers after releasing steering.', min: 0.4, max: 2.5, step: 0.05 },
    { key: 'steeringLinearity', type: 'range', label: 'Steering Linearity Curve', desc: 'Higher values give finer precision near center at high speed.', min: 0.8, max: 2.2, step: 0.05 },
    { key: 'steeringDeadzone', type: 'range', label: 'Steering Deadzone', desc: 'Ignore tiny inputs near center.', min: 0, max: 0.15, step: 0.01 },
    { key: 'throttleSensitivity', type: 'range', label: 'Throttle Sensitivity', desc: 'Scale accelerator responsiveness.', min: 0.5, max: 1.8, step: 0.05 },
    { key: 'brakeSensitivity', type: 'range', label: 'Brake Sensitivity', desc: 'Scale braking force responsiveness.', min: 0.5, max: 1.8, step: 0.05 },
    { key: 'touchControls', type: 'toggle', label: 'On-Screen Touch Controls', desc: 'Show touch steering, pedals & shift buttons.' }
  ],
  transmission: [
    {
      key: 'transmission', type: 'select', label: 'Transmission Mode', desc: 'Choose full manual shifting, auto-clutch manual, or automatic.',
      options: [
        ['manual_autoclutch', 'Manual (Paddle Shift + Auto-Clutch)'],
        ['manual', 'Full Manual (Hold V for Clutch)'],
        ['auto', 'Automatic']
      ]
    },
    { key: 'autoBlip', type: 'toggle', label: 'Auto-Blip Downshifts', desc: 'Automatically rev-match and pop exhaust on downshifts.' },
    { key: 'revLimiter', type: 'toggle', label: 'Rev Limiter Protection', desc: 'Bounces RPM at redline instead of over-revving.' },
    { key: 'abs', type: 'toggle', label: 'ABS (Anti-Lock Brakes)', desc: 'Prevents brake lockup on hard stops.' },
    { key: 'tcs', type: 'toggle', label: 'TCS (Traction Control)', desc: 'Reduces wheelspin in low gears and off-road.' },
    { key: 'esc', type: 'toggle', label: 'ESC (Stability Control)', desc: 'Keeps the rear end planted through high-speed sweepers.' },
    { key: 'driftAssist', type: 'toggle', label: 'Playful Slip / Drift Mode', desc: 'Loosens rear lateral grip for dramatic slides.' },
    { key: 'downforceScale', type: 'range', label: 'Aero Downforce Multiplier', desc: 'Adjust cornering grip generated at speed.', min: 0.5, max: 1.6, step: 0.05 }
  ],
  graphics: [
    {
      key: 'qualityPreset', type: 'select', label: 'Low-End Quality Preset', desc: 'Quickly optimize resolution, draw distance, and foliage.',
      options: [['ultra_low', 'Ultra Low (Max FPS)'], ['low', 'Low'], ['medium', 'Medium'], ['high', 'High']],
      onChange: (val) => applyQualityPreset(settings, val)
    },
    { key: 'resolutionScale', type: 'range', label: 'Resolution Scale', desc: 'Lower this (e.g. 0.55) for huge FPS boosts on weak GPUs.', min: 0.5, max: 1.0, step: 0.05 },
    { key: 'drawDistance', type: 'range', label: 'World Draw Distance', desc: 'Chunk radius loaded around the car.', min: 2, max: 5, step: 1 },
    { key: 'foliageDensity', type: 'range', label: 'Tree & Rock Density', desc: 'Set to 0 for bare ultra-fast terrain.', min: 0, max: 1.0, step: 0.05 },
    { key: 'shadows', type: 'toggle', label: 'Real-Time Shadows', desc: 'Turn off for smoother performance on low-end devices.' },
    { key: 'fog', type: 'toggle', label: 'Atmospheric Distance Fog', desc: 'Smoothly blends horizon and enhances depth.' },
    { key: 'particles', type: 'toggle', label: 'Rain & Exhaust Effects', desc: 'Toggle weather particles.' },
    {
      key: 'fpsCap', type: 'select', label: 'FPS Cap', desc: 'Limit frame rate to reduce heat & battery drain.',
      options: [['0', 'Unlimited'], ['30', '30 FPS'], ['60', '60 FPS'], ['120', '120 FPS']]
    },
    { key: 'showFps', type: 'toggle', label: 'Show FPS Counter', desc: 'Display live performance readout.' }
  ],
  camera: [
    {
      key: 'cameraMode', type: 'select', label: 'Camera View', desc: 'Cycle anytime with C.',
      options: [['chase', 'Chase Cam'], ['low_chase', 'Low Chase'], ['tcam', 'F1 T-Cam (Broadcast)'], ['cockpit', 'Cockpit'], ['hood', 'Nose Cam']]
    },
    { key: 'fov', type: 'range', label: 'Field of View (FOV)', desc: 'Wider FOV increases sensation of speed.', min: 55, max: 100, step: 1 },
    { key: 'dynamicFov', type: 'toggle', label: 'Speed-Based Dynamic FOV', desc: 'Subtly widens FOV as you accelerate past 200 km/h.' },
    { key: 'cameraShake', type: 'range', label: 'Camera Shake', desc: 'Vibration off-road and over curbs.', min: 0, max: 1.0, step: 0.05 },
    { key: 'units', type: 'select', label: 'Speed Units', desc: 'Metric or imperial speedometer.', options: [['KMH', 'KM/H'], ['MPH', 'MPH']] },
    { key: 'showMinimap', type: 'toggle', label: 'Show Minimap', desc: 'Shows nearby roads and heading.' },
    { key: 'showTelemetry', type: 'toggle', label: 'Show Pedal Telemetry', desc: 'Shows throttle, brake, clutch, steering & assists.' },
    { key: 'minimalHud', type: 'toggle', label: 'Minimal Slow-Roads HUD', desc: 'Hide extra panels for clean cruising.' }
  ],
  audio: [
    { key: 'muted', type: 'toggle', label: 'Mute All Audio', desc: 'Toggle anytime with M.' },
    { key: 'masterVolume', type: 'range', label: 'Master Volume', desc: 'Overall output level.', min: 0, max: 1.0, step: 0.05 },
    { key: 'engineVolume', type: 'range', label: 'F1 Engine Volume', desc: 'V10 / V8 / V6 firing-order scream.', min: 0, max: 1.2, step: 0.05 },
    { key: 'turboVolume', type: 'range', label: 'Turbo / Shift Pops', desc: 'Hybrid turbo whine, MGU-K & exhaust crackle.', min: 0, max: 1.2, step: 0.05 },
    { key: 'tireVolume', type: 'range', label: 'Tire Screech & Gravel', desc: 'Slip angle screech and off-road rumble.', min: 0, max: 1.2, step: 0.05 },
    { key: 'windVolume', type: 'range', label: 'Wind Rush', desc: 'High-speed aerodynamic air noise.', min: 0, max: 1.2, step: 0.05 }
  ],
  world: [
    {
      key: 'biome', type: 'select', label: 'Open-World Biome', desc: 'Explore all mixed biomes or lock to your favorite.',
      options: [['mixed', 'All Biomes (Seamless Open World)'], ['alpine', 'Alpine Mountains'], ['coastal', 'Coastal Plains'], ['desert', 'Desert Dunes'], ['sakura', 'Sakura Hills']],
      rebuildWorld: true
    },
    {
      key: 'timeOfDay', type: 'select', label: 'Time of Day', desc: 'Change sun angle and sky mood.',
      options: [['dawn', 'Dawn'], ['morning', 'Morning'], ['noon', 'Noon'], ['golden', 'Golden Hour'], ['sunset', 'Sunset'], ['night', 'Night (Headlights On)']]
    },
    {
      key: 'weather', type: 'select', label: 'Weather', desc: 'Adjust visibility and rain.',
      options: [['clear', 'Clear Sky'], ['overcast', 'Overcast'], ['rain', 'Rain'], ['fog', 'Thick Fog']]
    },
    { key: 'seed', type: 'text', label: 'World Seed', desc: 'Enter any text to generate a new infinite open world.', rebuildWorld: true },
    {
      key: 'fastTravel', type: 'select', label: 'Fast Travel Landmark', desc: 'Jump instantly to any iconic San Andreas district.',
      options: [
        ['', '— Select Destination —'],
        ['downtown', 'Downtown Los Santos (Maze Bank)'],
        ['vinewood', 'Vinewood Sign & Hills'],
        ['pier', 'Santa Maria Beach & Pier'],
        ['grove', 'Grove Street / Ganton'],
        ['airport', 'LSIA Speed Runway (620m)'],
        ['chiliad', 'Mount Chiliad Base'],
        ['san_fierro', 'San Fierro (Gant Bridge)'],
        ['venturas', 'Las Venturas Strip (Pyramid)']
      ],
      onChange: (val) => {
        const spots = {
          downtown: [0, 0, 0],
          vinewood: [0, 320, 0],
          pier: [-390, 0, -Math.PI / 2],
          grove: [340, 0, Math.PI / 2],
          airport: [-240, -460, Math.PI / 2],
          chiliad: [-780, -320, 0],
          san_fierro: [-880, 740, 0],
          venturas: [320, 820, 0]
        };
        const sp = spots[val];
        if (sp) {
          const info = world.getSurfaceInfo(sp[0], sp[1]);
          physics.spawn(sp[0], info.height + 0.6, sp[1], sp[2]);
          world.update(sp[0], sp[1]);
          showToast(`ARRIVED: ${val.toUpperCase()}`, 'perfect');
          closeModal('settings-modal');
        }
      }
    }
  ]
};

function renderSettingsTab() {
  const body = document.getElementById('settings-body');
  const items = SETTINGS_SCHEMA[activeSettingsTab] || [];

  body.innerHTML = items.map((item) => {
    const val = settings[item.key];
    let ctrl = '';
    if (item.type === 'range') {
      ctrl = `
        <input type="range" data-key="${item.key}" min="${item.min}" max="${item.max}" step="${item.step}" value="${val}" />
        <span class="setting-val" id="val-${item.key}">${Number(val).toFixed(item.step < 0.1 ? 2 : 0)}</span>
      `;
    } else if (item.type === 'toggle') {
      ctrl = `
        <label class="toggle">
          <input type="checkbox" data-key="${item.key}" ${val ? 'checked' : ''} />
          <span></span>
        </label>
      `;
    } else if (item.type === 'select') {
      const opts = item.options.map(([ov, ol]) => `<option value="${ov}" ${String(val) === String(ov) ? 'selected' : ''}>${ol}</option>`).join('');
      ctrl = `<select data-key="${item.key}">${opts}</select>`;
    } else if (item.type === 'text') {
      ctrl = `<input type="text" data-key="${item.key}" value="${val}" style="width:140px" />`;
    }

    return `
      <div class="setting-row">
        <div class="setting-info">
          <div class="setting-label">${item.label}</div>
          <div class="setting-desc">${item.desc}</div>
        </div>
        <div class="setting-ctrl">${ctrl}</div>
      </div>
    `;
  }).join('');

  body.querySelectorAll('[data-key]').forEach((el) => {
    const key = el.dataset.key;
    const item = items.find((i) => i.key === key);

    const handle = () => {
      let nextVal = el.type === 'checkbox' ? el.checked : el.type === 'range' ? parseFloat(el.value) : el.value;
      if (key === 'fpsCap') nextVal = parseInt(el.value, 10) || 0;
      settings[key] = nextVal;
      if (item.onChange) {
        item.onChange(nextVal);
        renderSettingsTab();
      }
      if (el.type === 'range') {
        const span = document.getElementById(`val-${key}`);
        if (span) span.textContent = Number(nextVal).toFixed(item.step < 0.1 ? 2 : 0);
      }
      saveSettings(settings);
      applyRendererSettings();
      applyAtmosphere();
      updateHudStatic();

      if (key === 'drawDistance' || key === 'foliageDensity' || key === 'qualityPreset' || item.rebuildWorld) {
        if (key === 'seed') world.setSeed(nextVal);
        else world.clearChunks();
        world.update(physics.x, physics.z);
        if (key === 'seed') teleportToRoad();
      }
    };

    el.addEventListener(el.type === 'text' ? 'change' : 'input', handle);
    if (el.tagName === 'SELECT' || el.type === 'checkbox') el.addEventListener('change', handle);
  });
}

// ---- Wire up buttons ----
document.getElementById('btn-play').addEventListener('click', () => {
  audio.init();
  started = true;
  document.getElementById('start-overlay').classList.add('hidden');
  document.getElementById('hud').classList.remove('hidden');
  applyRendererSettings();
  applyAtmosphere();
  updateHudStatic();
});

document.getElementById('btn-start-garage').addEventListener('click', () => {
  audio.init();
  openModal('garage-modal');
});

document.getElementById('btn-start-circuits').addEventListener('click', () => {
  audio.init();
  openModal('circuits-modal');
});

document.getElementById('btn-start-multiplayer').addEventListener('click', () => {
  audio.init();
  openModal('team-modal');
});

document.getElementById('btn-start-settings').addEventListener('click', () => {
  audio.init();
  openModal('settings-modal');
});

document.getElementById('btn-hud-garage').addEventListener('click', () => openModal('garage-modal'));
document.getElementById('btn-hud-map').addEventListener('click', () => openModal('map-modal'));
document.getElementById('minimap-wrap').addEventListener('click', () => openModal('map-modal'));
document.getElementById('btn-hud-circuits').addEventListener('click', () => openModal('circuits-modal'));
document.getElementById('btn-hud-team').addEventListener('click', () => openModal('team-modal'));
document.getElementById('btn-hud-settings').addEventListener('click', () => openModal('settings-modal'));
document.getElementById('btn-hud-road').addEventListener('click', teleportToRoad);
document.getElementById('btn-hud-reset').addEventListener('click', resetUpright);
document.getElementById('btn-hud-cam').addEventListener('click', cycleCamera);
document.getElementById('btn-hud-mute').addEventListener('click', () => {
  settings.muted = !settings.muted;
  saveSettings(settings);
  updateHudStatic();
});

document.querySelectorAll('[data-close]').forEach((btn) => {
  btn.addEventListener('click', () => closeModal(btn.dataset.close));
});

document.querySelectorAll('#settings-tabs .tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('#settings-tabs .tab').forEach((t) => t.classList.remove('active'));
    tab.classList.add('active');
    activeSettingsTab = tab.dataset.tab;
    renderSettingsTab();
  });
});

document.getElementById('btn-reset-settings').addEventListener('click', () => {
  Object.assign(settings, DEFAULT_SETTINGS);
  saveSettings(settings);
  applyRendererSettings();
  applyAtmosphere();
  updateHudStatic();
  world.setSeed(settings.seed);
  world.update(physics.x, physics.z);
  renderSettingsTab();
  showToast('DEFAULTS RESTORED', 'info');
});

document.querySelectorAll('[data-quick-preset]').forEach((chip) => {
  chip.addEventListener('click', () => {
    document.querySelectorAll('[data-quick-preset]').forEach((c) => c.classList.remove('active'));
    chip.classList.add('active');
    applyQualityPreset(settings, chip.dataset.quickPreset);
    saveSettings(settings);
    applyRendererSettings();
    world.clearChunks();
    world.update(physics.x, physics.z);
  });
});

// ---- Camera controller ----
const camPos = new THREE.Vector3();
const camTarget = new THREE.Vector3();
const desiredCamPos = new THREE.Vector3();

function updateCamera(dt) {
  const sinY = Math.sin(physics.yaw);
  const cosY = Math.cos(physics.yaw);
  const mode = settings.cameraMode || 'chase';

  const speedKmh = physics.speedMs * 3.6;
  const targetFov = settings.fov + (settings.dynamicFov ? clamp((speedKmh - 100) * 0.06, 0, 14) : 0);
  if (Math.abs(camera.fov - targetFov) > 0.05) {
    camera.fov = lerp(camera.fov, targetFov, dt * 6);
    camera.updateProjectionMatrix();
  }

  let back = 7.4;
  let height = 2.65;
  let lookAhead = 6.0;
  let lookHeight = 1.0;

  if (mode === 'low_chase') {
    back = 6.2; height = 1.55; lookAhead = 8.0; lookHeight = 0.8;
  } else if (mode === 'tcam') {
    back = 0.35; height = 1.38; lookAhead = 14.0; lookHeight = 0.9;
  } else if (mode === 'cockpit') {
    back = -0.02; height = 0.92; lookAhead = 16.0; lookHeight = 0.72;
  } else if (mode === 'hood') {
    back = -1.65; height = 0.72; lookAhead = 18.0; lookHeight = 0.55;
  }

  // Slight camera shake off-road or high speed
  const shakeAmt =
    (settings.cameraShake ?? 0.45) *
    ((physics.surface !== 'asphalt' ? 0.09 : 0.014) * clamp(physics.speedMs / 35, 0, 1.5));
  const sx = (Math.random() - 0.5) * shakeAmt;
  const sy = (Math.random() - 0.5) * shakeAmt;

  desiredCamPos.set(
    physics.x - sinY * back + sx,
    physics.y + height + sy,
    physics.z - cosY * back
  );

  // Prevent camera going underground
  const camGround = world.getHeight(desiredCamPos.x, desiredCamPos.z);
  if (desiredCamPos.y < camGround + 0.55) desiredCamPos.y = camGround + 0.55;

  if (mode === 'chase' || mode === 'low_chase') {
    camPos.lerp(desiredCamPos, clamp(dt * 11, 0, 1));
  } else {
    camPos.copy(desiredCamPos);
  }

  camTarget.set(
    physics.x + sinY * lookAhead,
    physics.y + lookHeight,
    physics.z + cosY * lookAhead
  );

  camera.position.copy(camPos);
  camera.lookAt(camTarget);

  // Update night headlight beam
  if (headLight.intensity > 0) {
    headLight.position.set(physics.x + sinY * 2.2, physics.y + 0.85, physics.z + cosY * 2.2);
    headLight.target.position.set(physics.x + sinY * 32, physics.y - 0.6, physics.z + cosY * 32);
  }
}

// ---- Minimap renderer ----
const minimapCanvas = document.getElementById('minimap');
const mctx = minimapCanvas.getContext('2d');
let minimapTick = 0;

function drawMinimap() {
  if (!settings.showMinimap || settings.minimalHud) return;
  minimapTick++;
  if (minimapTick % 3 !== 0) return;

  const w = minimapCanvas.width;
  const h = minimapCanvas.height;
  const scale = 2.6; // meters per pixel

  mctx.clearRect(0, 0, w, h);
  mctx.fillStyle = 'rgba(14, 24, 34, 0.85)';
  mctx.fillRect(0, 0, w, h);

  // Draw track spline when on an F1 circuit, or road grid in open world
  if (activeMapId !== 'open_world' && world.samples) {
    mctx.strokeStyle = '#cbd5e1';
    mctx.lineWidth = 4;
    mctx.beginPath();
    for (let i = 0; i < world.samples.length; i += 3) {
      const s = world.samples[i];
      const mx = w / 2 + (s.x - physics.x) / scale;
      const my = h / 2 + (s.z - physics.z) / scale;
      if (i === 0) mctx.moveTo(mx, my);
      else mctx.lineTo(mx, my);
    }
    mctx.closePath();
    mctx.stroke();
  } else {
    const step = 6;
    for (let py = 0; py < h; py += step) {
      for (let px = 0; px < w; px += step) {
        const wx = physics.x + (px - w / 2) * scale;
        const wz = physics.z + (py - h / 2) * scale;
        const r = world.getRoadData(wx, wz);
        if (r.dist < 11) {
          mctx.fillStyle = '#cbd5e1';
          mctx.fillRect(px, py, step, step);
        }
      }
    }
  }

  // Remote teammate markers
  for (const r of remoteCarMeshes.values()) {
    const mx = w / 2 + (r.target.x - physics.x) / scale;
    const my = h / 2 + (r.target.z - physics.z) / scale;
    if (mx >= 4 && mx <= w - 4 && my >= 4 && my <= h - 4) {
      mctx.fillStyle = '#00d2ff';
      mctx.beginPath();
      mctx.arc(mx, my, 4, 0, Math.PI * 2);
      mctx.fill();
    }
  }

  // GPS Waypoint marker on minimap (if set)
  if (mapWaypoint) {
    const wx = w / 2 + (mapWaypoint.x - physics.x) / scale;
    const wy = h / 2 + (mapWaypoint.z - physics.z) / scale;
    const clampedX = clamp(wx, 8, w - 8);
    const clampedY = clamp(wy, 8, h - 8);
    mctx.fillStyle = '#ffdf38';
    mctx.strokeStyle = '#000';
    mctx.lineWidth = 2;
    mctx.beginPath();
    mctx.arc(clampedX, clampedY, 5, 0, Math.PI * 2);
    mctx.fill();
    mctx.stroke();
  }

  // Player arrow at center
  mctx.save();
  mctx.translate(w / 2, h / 2);
  mctx.rotate(-physics.yaw + Math.PI);
  mctx.fillStyle = '#ff2e4c';
  mctx.beginPath();
  mctx.moveTo(0, -7);
  mctx.lineTo(5, 6);
  mctx.lineTo(0, 3);
  mctx.lineTo(-5, 6);
  mctx.closePath();
  mctx.fill();
  mctx.restore();

  document.getElementById('hud-coords').textContent = `${Math.round(physics.x)}, ${Math.round(physics.z)}`;
}

// ---- HUD updater ----
const shiftLights = Array.from(document.querySelectorAll('#shift-lights .sl'));

function updateHud(input) {
  const speedConv = settings.units === 'MPH' ? 2.23694 : 3.6;
  const dispSpeed = Math.round(Math.abs(physics.forwardSpeed) * speedConv);

  document.getElementById('hud-speed').textContent = dispSpeed;
  document.getElementById('hud-gear').textContent =
    physics.gear === -1 ? 'R' : physics.gear === 0 ? 'N' : physics.gear;

  const rpmPct = clamp((physics.rpm / currentCar.maxRpm) * 100, 0, 100);
  document.getElementById('hud-rpm-fill').style.width = `${rpmPct}%`;
  document.getElementById('hud-rpm-text').textContent = `${Math.round(physics.rpm).toLocaleString()} RPM`;

  // Shift lights (lit between 62% and 98% RPM)
  const litRatio = clamp((physics.rpm / currentCar.maxRpm - 0.62) / 0.34, 0, 1);
  const litCount = Math.round(litRatio * shiftLights.length);
  const blink = physics.rpm > currentCar.maxRpm * 0.96 && (performance.now() % 120) < 60;
  shiftLights.forEach((sl, i) => {
    sl.classList.toggle('lit', blink ? true : i < litCount);
  });

  // Hold O for instant ERS Overtake boost!
  physics.overtakeHeld = keys.has('KeyO');

  // Drive-through Pit Stop repair at either Pit Garage icon!
  if (activeMapId === 'open_world') {
    const nearPitLS = Math.hypot(physics.x + 160, physics.z + 160) < 22;
    const nearPitLV = Math.hypot(physics.x - 520, physics.z - 960) < 22;
    if ((nearPitLS || nearPitLV) && (physics.damage.frontWing > 0.05 || physics.damage.tires[0] > 0.1 || physics.ersCharge < 90)) {
      physics.repairAll();
      showToast('PIT STOP: REPAIRED & FRESH TIRES', 'perfect');
    }
  }

  // Badges & bars
  document.getElementById('badge-drs').classList.toggle('drs-on', physics.drsActive);
  const ersModeShort = physics.ersMode === 'OVERTAKE' ? 'OVT' : physics.ersMode === 'HOTLAP' ? 'HOT' : physics.ersMode === 'MEDIUM' ? 'MED' : 'OFF';
  const ersPct = Math.round(physics.ersCharge);
  document.getElementById('badge-ers').textContent = ersModeShort;
  document.getElementById('hud-ers-mode').textContent = ersModeShort;
  document.getElementById('hud-ers-fill').style.width = `${ersPct}%`;
  document.getElementById('hud-ers-pct').textContent = `${ersPct}%`;

  // Update F1 25 Car Damage Diagram colors (green -> yellow -> orange -> red)
  const dmgColor = (wear) => {
    if (wear < 0.25) return '#1fe074';
    if (wear < 0.55) return '#ffdf38';
    if (wear < 0.80) return '#ff8000';
    return '#ff2e4c';
  };
  document.getElementById('dmg-fw').setAttribute('fill', dmgColor(physics.damage.frontWing));
  document.getElementById('dmg-rw').setAttribute('fill', dmgColor(physics.damage.rearWing));
  document.getElementById('dmg-floor').setAttribute('fill', dmgColor(physics.damage.floor));
  document.getElementById('dmg-eng').setAttribute('fill', dmgColor(physics.damage.engine));
  document.getElementById('dmg-fl').setAttribute('fill', dmgColor(physics.damage.tires[0]));
  document.getElementById('dmg-fr').setAttribute('fill', dmgColor(physics.damage.tires[1]));
  document.getElementById('dmg-rl').setAttribute('fill', dmgColor(physics.damage.tires[2]));
  document.getElementById('dmg-rr').setAttribute('fill', dmgColor(physics.damage.tires[3]));
  document.getElementById('dmg-fw-pct').textContent = `${Math.round((1 - physics.damage.frontWing) * 100)}%`;
  document.getElementById('dmg-rw-pct').textContent = `${Math.round((1 - physics.damage.rearWing) * 100)}%`;
  document.getElementById('dmg-flr-pct').textContent = `${Math.round((1 - physics.damage.floor) * 100)}%`;
  document.getElementById('dmg-eng-pct').textContent = `${Math.round((1 - physics.damage.engine) * 100)}%`;

  document.getElementById('bar-throttle').style.height = `${Math.round(input.throttle * 100)}%`;
  document.getElementById('bar-brake').style.height = `${Math.round(input.brake * 100)}%`;
  document.getElementById('bar-clutch').style.height = `${Math.round(physics.clutch * 100)}%`;
  document.getElementById('bar-steer').style.left = `${50 - clamp(physics.steerAngle, -1, 1) * 44}%`;

  document.getElementById('hud-surface-tag').textContent = physics.surface.toUpperCase();
  document.getElementById('hud-biome-tag').textContent = world.getBiomeAt(physics.x, physics.z).toUpperCase();
  document.getElementById('hud-fps').textContent = `${displayedFps} FPS`;

  // Subtle high-speed edge vignette
  const lines = document.getElementById('speed-lines');
  lines.style.opacity = clamp((physics.speedMs - 55) / 45, 0, 0.75).toFixed(2);
}

// ---- Sync 3D F1 car mesh with physics ----
function updateCarVisuals(dt, input) {
  carMesh.root.position.set(physics.x, physics.y, physics.z);
  carMesh.root.rotation.set(0, physics.yaw, 0);
  carMesh.body.rotation.x = -physics.pitch + physics.bodyPitch;
  carMesh.body.rotation.z = physics.roll + physics.bodyRoll;

  // Spinning wheels
  for (const w of carMesh.wheels) {
    w.spinGroup.rotation.x = physics.wheelSpinAngle;
  }
  // Front steering pivots
  for (const p of carMesh.steerPivots) {
    p.rotation.y = clamp(physics.steerAngle, -1, 1) * 0.42;
  }
  // DRS flap animation
  const drsTarget = physics.drsActive ? -0.78 : 0;
  carMesh.drsPivot.rotation.x = lerp(carMesh.drsPivot.rotation.x, drsTarget, dt * 14);

  // Exhaust pop flame on gear shift
  const flameAlpha = physics.exhaustPop > 0.1 ? physics.exhaustPop : 0;
  carMesh.exhaustGlowMat.opacity = flameAlpha;
  carMesh.exhaustFlame.scale.set(1, 0.7 + flameAlpha * 0.9, 1);

  // Glowing carbon brake discs under hard braking
  const discHeat = clamp(input.brake * (physics.speedMs / 35), 0, 0.9);
  for (const m of carMesh.brakeDiscMats) m.opacity = discHeat;

  // Blinking FIA rain light in rain/night/braking
  const blinkOn =
    input.brake > 0.1 ||
    ((settings.weather === 'rain' || settings.timeOfDay === 'night') && (performance.now() % 380) < 190);
  carMesh.rainLightMat.color.set(blinkOn ? '#ff2438' : '#3a0a10');

  // Rain update around player
  if (rainPoints.visible) {
    rainPoints.position.set(physics.x, physics.y, physics.z);
    const arr = rainPoints.geometry.attributes.position.array;
    for (let i = 0; i < RAIN_COUNT; i++) {
      arr[i * 3 + 1] -= 42 * dt;
      if (arr[i * 3 + 1] < -2) arr[i * 3 + 1] = 44;
    }
    rainPoints.geometry.attributes.position.needsUpdate = true;
  }
}

// ---- Main Loop ----
function loop(now) {
  requestAnimationFrame(loop);

  // Optional FPS cap for low-end devices / battery saving
  if (settings.fpsCap > 0) {
    const minInterval = 1000 / settings.fpsCap;
    if (now - frameLimiterLast < minInterval - 1) return;
    frameLimiterLast = now;
  }

  const dt = Math.min((now - lastFrameTime) / 1000, 0.05);
  lastFrameTime = now;

  // FPS meter
  fpsAcc += dt;
  fpsFrames++;
  if (fpsAcc >= 0.4) {
    displayedFps = Math.round(fpsFrames / fpsAcc);
    fpsAcc = 0;
    fpsFrames = 0;
  }

  const input = readInput();

  if (started && !paused) {
    physics.step(dt, input, world);
    world.update(physics.x, physics.z);
    updateCarVisuals(dt, input);
    updateCamera(dt);
    drawMinimap();
    updateHud(input);
    audio.update(physics, input.throttle, true);

    // Live lap timer when racing on an F1 circuit
    if (activeMapId !== 'open_world' && world.spec) {
      const elapsed = now - raceLapStart;
      document.getElementById('race-time').textContent = formatLapTime(elapsed);
      const info = world.getSurfaceInfo(physics.x, physics.z);
      const p = info.progress || 0;
      if (lastTrackProgress > 0.85 && p < 0.15 && elapsed > 8000) {
        if (raceBestMs == null || elapsed < raceBestMs) {
          raceBestMs = elapsed;
          document.getElementById('race-best').textContent = `BEST ${formatLapTime(raceBestMs)}`;
          showToast(`FASTEST LAP · ${formatLapTime(elapsed)}`, 'perfect');
        }
        raceLap++;
        raceLapStart = now;
        if (raceLap > world.spec.laps) {
          showToast(`RACE COMPLETE!`, 'perfect');
          raceLap = 1;
        }
        document.getElementById('race-lap').textContent = `LAP ${raceLap}/${world.spec.laps}`;
      }
      lastTrackProgress = p;
    }
  } else {
    // Gentle scenic orbit on start screen
    const angle = now * 0.00018;
    updateCarVisuals(dt, { brake: 0 });
    camera.position.set(
      physics.x + Math.sin(physics.yaw + angle) * 9.5,
      physics.y + 3.2,
      physics.z + Math.cos(physics.yaw + angle) * 9.5
    );
    camera.lookAt(physics.x, physics.y + 0.85, physics.z);
    audio.update(physics, 0, false);
  }

  // Always sync & animate remote teammates in real time
  if (mp.isActive()) {
    mp.sendLocalState(now, {
      carId: currentCar.id,
      x: Number(physics.x.toFixed(2)),
      y: Number(physics.y.toFixed(2)),
      z: Number(physics.z.toFixed(2)),
      yaw: Number(physics.yaw.toFixed(3)),
      pitch: Number(physics.pitch.toFixed(3)),
      roll: Number(physics.roll.toFixed(3)),
      steer: Number(physics.steerAngle.toFixed(2)),
      wheelSpin: Number(physics.wheelSpinAngle.toFixed(2)),
      drs: physics.drsActive ? 1 : 0,
      brake: input.brake > 0.1 ? 1 : 0,
      exhaustPop: Number(physics.exhaustPop.toFixed(2)),
      gear: physics.gear,
      speedKmh: Math.round(Math.abs(physics.forwardSpeed) * 3.6)
    });
  }
  // Keep sky dome, sun disc, and drifting clouds centered around player
  skyDome.position.set(physics.x, physics.y, physics.z);
  const sp = (TIME_PALETTES[settings.timeOfDay] || TIME_PALETTES.golden).sunPos;
  sunDisc.position.set(physics.x + sp[0] * 6, physics.y + sp[1] * 6, physics.z + sp[2] * 6);
  cloudGroup.position.set(physics.x, 0, physics.z);
  cloudGroup.rotation.y += dt * 0.004;

  updateRemoteCars(dt);

  renderer.render(scene, camera);
}

// ---- Multiplayer (Team Code WebRTC) ----
const remoteCarMeshes = new Map(); // id -> { mesh, carId, name, sprite, target }

function makeNameSprite(text) {
  const cvs = document.createElement('canvas');
  cvs.width = 256;
  cvs.height = 64;
  const ctx = cvs.getContext('2d');
  ctx.fillStyle = 'rgba(10, 14, 22, 0.78)';
  ctx.strokeStyle = 'rgba(0, 210, 255, 0.75)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(10, 10, 236, 44, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 26px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(text || 'Driver').slice(0, 14), 128, 33);

  const tex = new THREE.CanvasTexture(cvs);
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.8, 0.95, 1);
  sprite.position.set(0, 2.25, 0);
  return sprite;
}

function lerpAngle(a, b, t) {
  let diff = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return a + diff * t;
}

function updateRemoteCars(dt) {
  const activeIds = new Set(mp.remotePlayers.keys());

  // Remove cars that left
  for (const [id, entry] of remoteCarMeshes.entries()) {
    if (!activeIds.has(id)) {
      scene.remove(entry.mesh.root);
      remoteCarMeshes.delete(id);
    }
  }

  // Create or smoothly update cars
  for (const [id, p] of mp.remotePlayers.entries()) {
    let entry = remoteCarMeshes.get(id);
    const wantedCarId = p.carId || 'rb19';
    if (!entry || entry.carId !== wantedCarId) {
      if (entry) scene.remove(entry.mesh.root);
      const spec = getCarById(wantedCarId);
      const mesh = buildF1CarMesh(spec);
      const sprite = makeNameSprite(p.name || 'Driver');
      mesh.root.add(sprite);
      mesh.root.position.set(p.x || 0, p.y || 3, p.z || 0);
      scene.add(mesh.root);
      entry = { mesh, carId: wantedCarId, name: p.name || 'Driver', sprite, target: p };
      remoteCarMeshes.set(id, entry);
    }

    entry.target = p;
    const t = clamp(dt * 12, 0, 1);
    const root = entry.mesh.root;
    root.position.x = lerp(root.position.x, p.x || 0, t);
    root.position.y = lerp(root.position.y, p.y || 3, t);
    root.position.z = lerp(root.position.z, p.z || 0, t);
    root.rotation.y = lerpAngle(root.rotation.y, p.yaw || 0, t);
    entry.mesh.body.rotation.x = lerp(entry.mesh.body.rotation.x, -(p.pitch || 0), t);
    entry.mesh.body.rotation.z = lerp(entry.mesh.body.rotation.z, p.roll || 0, t);

    for (const w of entry.mesh.wheels) w.spinGroup.rotation.x = p.wheelSpin || 0;
    for (const sp of entry.mesh.steerPivots) sp.rotation.y = clamp(p.steer || 0, -1, 1) * 0.42;
    entry.mesh.drsPivot.rotation.x = lerp(entry.mesh.drsPivot.rotation.x, p.drs ? -0.78 : 0, t);
    entry.mesh.exhaustGlowMat.opacity = p.exhaustPop > 0.1 ? p.exhaustPop : 0;
    entry.mesh.rainLightMat.color.set(p.brake ? '#ff2438' : '#3a0a10');
  }
}

const mpStatusEl = document.getElementById('mp-status');
const mpShareRow = document.getElementById('mp-share-row');
const mpLeaveBtn = document.getElementById('btn-mp-leave');
const mpRosterEl = document.getElementById('mp-roster');
const mpCountEl = document.getElementById('mp-count');
const hudTeamTag = document.getElementById('hud-team-tag');
const mpNameInput = document.getElementById('mp-name');
const mpCodeInput = document.getElementById('mp-code');

// Restore saved driver name
try {
  const savedName = localStorage.getItem('apex_roads_driver_name');
  if (savedName) mpNameInput.value = savedName;
} catch {}

const mp = new TeamMultiplayer({
  onStatus: ({ status, message, teamCode }) => {
    mpStatusEl.textContent = message;
    mpStatusEl.className = `mp-status ${status}`;
    const connected = status === 'connected';
    mpShareRow.classList.toggle('hidden', !connected);
    mpLeaveBtn.classList.toggle('hidden', status === 'offline');
    hudTeamTag.classList.toggle('hidden', !connected);
    if (connected) {
      hudTeamTag.textContent = `TEAM ${teamCode} · ${mp.remotePlayers.size + 1}`;
    }
  },
  onPlayersChange: (players) => {
    mpCountEl.textContent = String(players.length);
    if (mp.isActive()) {
      hudTeamTag.textContent = `TEAM ${mp.teamCode} · ${players.length + 1}`;
    }
    if (players.length === 0) {
      mpRosterEl.innerHTML = '<div class="mp-empty">No teammates connected yet. Share your team code!</div>';
      return;
    }
    mpRosterEl.innerHTML = players.map((p) => {
      const spec = getCarById(p.carId);
      const spd = p.speedKmh || 0;
      return `
        <div class="mp-player-row">
          <span class="mp-player-name">${String(p.name || 'Driver').replace(/[<>&]/g, '')}</span>
          <span class="mp-player-car">${spec.shortName} · ${spd} km/h</span>
        </div>
      `;
    }).join('');
  },
  onWorldSync: (worldCfg) => {
    if (worldCfg.mapId && worldCfg.mapId !== activeMapId) {
      switchMap(worldCfg.mapId, false);
    }
    let changed = false;
    if (worldCfg.seed && worldCfg.seed !== settings.seed) {
      settings.seed = worldCfg.seed;
      world.setSeed(worldCfg.seed);
      changed = true;
    }
    if (worldCfg.biome && worldCfg.biome !== settings.biome) {
      settings.biome = worldCfg.biome;
      world.clearChunks();
      changed = true;
    }
    if (worldCfg.timeOfDay) settings.timeOfDay = worldCfg.timeOfDay;
    if (worldCfg.weather) settings.weather = worldCfg.weather;
    saveSettings(settings);
    applyAtmosphere();
    if (changed) {
      world.update(physics.x, physics.z);
      teleportToRoad();
    }
    showToast('WORLD SYNCED WITH TEAM', 'info');
  },
  onToast: (text, kind) => showToast(text, kind)
});

function getDriverName() {
  const name = mpNameInput.value.trim().slice(0, 18) || 'Driver';
  try { localStorage.setItem('apex_roads_driver_name', name); } catch {}
  return name;
}

document.getElementById('btn-mp-random').addEventListener('click', () => {
  mpCodeInput.value = generateTeamCode();
});

document.getElementById('btn-mp-host').addEventListener('click', () => {
  audio.init();
  const code = sanitizeTeamCode(mpCodeInput.value) || generateTeamCode();
  mpCodeInput.value = code;
  mp.hostTeam(code, getDriverName(), {
    mapId: activeMapId,
    seed: settings.seed,
    biome: settings.biome,
    timeOfDay: settings.timeOfDay,
    weather: settings.weather
  });
});

document.getElementById('btn-mp-join').addEventListener('click', () => {
  audio.init();
  const code = sanitizeTeamCode(mpCodeInput.value);
  mpCodeInput.value = code;
  mp.joinTeam(code, getDriverName());
});

document.getElementById('btn-mp-leave').addEventListener('click', () => {
  mp.leave();
  for (const entry of remoteCarMeshes.values()) scene.remove(entry.mesh.root);
  remoteCarMeshes.clear();
  showToast('LEFT TEAM', 'info');
});

document.getElementById('btn-mp-copy-code').addEventListener('click', () => {
  if (mp.teamCode && navigator.clipboard) {
    navigator.clipboard.writeText(mp.teamCode).catch(() => {});
    showToast(`COPIED ${mp.teamCode}`, 'perfect');
  }
});

document.getElementById('btn-mp-copy-link').addEventListener('click', () => {
  if (mp.teamCode && navigator.clipboard) {
    const url = `${window.location.origin}${window.location.pathname}?team=${mp.teamCode}`;
    navigator.clipboard.writeText(url).catch(() => {});
    showToast('INVITE LINK COPIED', 'perfect');
  }
});

// Auto-fill team code from invite link (?team=CODE)
const urlTeam = sanitizeTeamCode(new URLSearchParams(window.location.search).get('team'));
if (urlTeam) {
  mpCodeInput.value = urlTeam;
  openModal('team-modal');
} else {
  mpCodeInput.value = generateTeamCode();
}

// ---- Interactive Full-Screen GTA-Style World Map & POIs ----
const MAP_POIS = [
  { id: 'mazebank', name: 'Maze Bank Tower', icon: '🏛', x: -48, z: 48, yaw: 0, color: '#00d2ff' },
  { id: 'nightclub', name: 'Downtown Lounge & Club', icon: '🍸', x: 140, z: -80, yaw: 0, color: '#ff2e88' },
  { id: 'pit_ls', name: 'LS Pit Garage (Pay & Spray)', icon: '🔧', x: -160, z: -160, yaw: 0, color: '#ffd200' },
  { id: 'vinewood', name: 'Vinewood Sign & Hills', icon: '⭐', x: 0, z: 320, yaw: 0, color: '#ffffff' },
  { id: 'pier', name: 'Santa Maria Beach & Pier', icon: '🎡', x: -390, z: 0, yaw: -Math.PI / 2, color: '#ff9640' },
  { id: 'grove', name: 'Grove Street / Ganton', icon: '🏠', x: 340, z: 0, yaw: Math.PI / 2, color: '#22f078' },
  { id: 'airport', name: 'LSIA Speed Runway (620m)', icon: '✈', x: -240, z: -460, yaw: Math.PI / 2, color: '#47c7fc' },
  { id: 'chiliad', name: 'Mount Chiliad Summit', icon: '⛰', x: -780, z: -320, yaw: 0, color: '#b5d69c' },
  { id: 'san_fierro', name: 'San Fierro (Gant Bridge)', icon: '🌉', x: -880, z: 740, yaw: 0, color: '#ff5d38' },
  { id: 'venturas', name: 'Las Venturas Strip & Pyramid', icon: '🔺', x: 320, z: 820, yaw: 0, color: '#ffdf38' },
  { id: 'pit_lv', name: 'Venturas Pit Garage', icon: '🔧', x: 520, z: 960, yaw: 0, color: '#ffd200' }
];

let selectedMapPoi = MAP_POIS[0];
let mapWaypoint = null; // { x, z, name }
const wmapCanvas = document.getElementById('world-map-canvas');
const wmCtx = wmapCanvas.getContext('2d');
const MAP_WORLD_HALF = 1600;

function worldToMap(wx, wz) {
  const s = wmapCanvas.width;
  return {
    mx: ((wx + MAP_WORLD_HALF) / (MAP_WORLD_HALF * 2)) * s,
    my: ((MAP_WORLD_HALF - wz) / (MAP_WORLD_HALF * 2)) * s
  };
}

function mapToWorld(mx, my) {
  const s = wmapCanvas.width;
  return {
    wx: (mx / s) * (MAP_WORLD_HALF * 2) - MAP_WORLD_HALF,
    wz: MAP_WORLD_HALF - (my / s) * (MAP_WORLD_HALF * 2)
  };
}

function updateMapSidebar() {
  const d = Math.round(Math.hypot(selectedMapPoi.x - physics.x, selectedMapPoi.z - physics.z));
  document.getElementById('map-sel-icon').textContent = selectedMapPoi.icon;
  document.getElementById('map-sel-name').textContent = selectedMapPoi.name;
  document.getElementById('map-sel-dist').textContent = `${d} m away (${Math.round(selectedMapPoi.x)}, ${Math.round(selectedMapPoi.z)})`;

  const list = document.getElementById('map-poi-list');
  list.innerHTML = MAP_POIS.map((p) => {
    const dist = Math.round(Math.hypot(p.x - physics.x, p.z - physics.z));
    return `
      <div class="map-poi-item ${selectedMapPoi.id === p.id ? 'selected' : ''}" data-poi-id="${p.id}">
        <span>${p.icon}</span>
        <span>${p.name}</span>
        <span>${dist}m</span>
      </div>
    `;
  }).join('');

  list.querySelectorAll('[data-poi-id]').forEach((el) => {
    el.addEventListener('click', () => {
      selectedMapPoi = MAP_POIS.find((p) => p.id === el.dataset.poiId) || MAP_POIS[0];
      renderWorldMap();
    });
  });
}

function renderWorldMap() {
  const s = wmapCanvas.width;
  wmCtx.fillStyle = '#0e4a6d'; // Pacific Ocean
  wmCtx.fillRect(0, 0, s, s);

  // Island regions painted in crisp GTA San Andreas colors
  const drawRect = (x0, z0, x1, z1, col) => {
    const a = worldToMap(x0, z1);
    const b = worldToMap(x1, z0);
    wmCtx.fillStyle = col;
    wmCtx.fillRect(a.mx, a.my, b.mx - a.mx, b.my - a.my);
  };

  drawRect(-1420, -1420, 1420, 1420, '#507a3d'); // Base island green
  drawRect(-260, 620, 1420, 1420, '#d9b578');    // Las Venturas Desert
  drawRect(-1420, 620, -260, 1420, '#78877c');   // San Fierro Hills
  drawRect(-1420, -760, -640, 620, '#466b38');   // Mount Chiliad / Whetstone
  drawRect(-520, -560, -335, 620, '#e2c994');    // Santa Maria Beach
  drawRect(-335, -280, 260, 280, '#8f8b80');     // Downtown Los Santos
  drawRect(-640, -640, 1420, -280, '#696e73');   // LSIA Airport Apron
  drawRect(-310, -481, 310, -439, '#22262c');    // LSIA Runway

  // Street Grid lines
  wmCtx.strokeStyle = 'rgba(30, 34, 42, 0.55)';
  wmCtx.lineWidth = 2;
  for (let g = -1280; g <= 1280; g += 160) {
    const a = worldToMap(g, -1400), b = worldToMap(g, 1400);
    wmCtx.beginPath(); wmCtx.moveTo(a.mx, a.my); wmCtx.lineTo(b.mx, b.my); wmCtx.stroke();
    const c = worldToMap(-1400, g), d = worldToMap(1400, g);
    wmCtx.beginPath(); wmCtx.moveTo(c.mx, c.my); wmCtx.lineTo(d.mx, d.my); wmCtx.stroke();
  }

  // City labels
  wmCtx.font = 'bold 13px system-ui, sans-serif';
  wmCtx.textAlign = 'center';
  wmCtx.fillStyle = 'rgba(255,255,255,0.85)';
  const lbl = (txt, x, z) => { const p = worldToMap(x, z); wmCtx.fillText(txt, p.mx, p.my); };
  lbl('LOS SANTOS', 20, -40);
  lbl('SAN FIERRO', -880, 1020);
  lbl('LAS VENTURAS', 520, 1060);
  lbl('MOUNT CHILIAD', -1050, -380);

  // Waypoint highlight ring
  if (mapWaypoint) {
    const wp = worldToMap(mapWaypoint.x, mapWaypoint.z);
    wmCtx.strokeStyle = '#ffdf38';
    wmCtx.lineWidth = 3;
    wmCtx.beginPath();
    wmCtx.arc(wp.mx, wp.my, 12, 0, Math.PI * 2);
    wmCtx.stroke();
  }

  // Draw POI Icons
  wmCtx.font = '18px system-ui, sans-serif';
  wmCtx.textBaseline = 'middle';
  for (const p of MAP_POIS) {
    const pt = worldToMap(p.x, p.z);
    const isSel = selectedMapPoi.id === p.id;
    wmCtx.fillStyle = isSel ? 'rgba(0, 210, 255, 0.92)' : 'rgba(10, 14, 22, 0.85)';
    wmCtx.beginPath();
    wmCtx.arc(pt.mx, pt.my, isSel ? 15 : 12, 0, Math.PI * 2);
    wmCtx.fill();
    wmCtx.fillText(p.icon, pt.mx, pt.my + 1);
  }

  // Teammates on map
  for (const r of remoteCarMeshes.values()) {
    const rp = worldToMap(r.target.x, r.target.z);
    wmCtx.fillStyle = '#00d2ff';
    wmCtx.beginPath();
    wmCtx.arc(rp.mx, rp.my, 6, 0, Math.PI * 2);
    wmCtx.fill();
  }

  // Player red marker arrow
  const pp = worldToMap(physics.x, physics.z);
  wmCtx.fillStyle = '#ff2e4c';
  wmCtx.strokeStyle = '#fff';
  wmCtx.lineWidth = 2;
  wmCtx.beginPath();
  wmCtx.arc(pp.mx, pp.my, 7, 0, Math.PI * 2);
  wmCtx.fill();
  wmCtx.stroke();

  updateMapSidebar();
}

wmapCanvas.addEventListener('click', (e) => {
  const rect = wmapCanvas.getBoundingClientRect();
  const mx = (e.clientX - rect.left) * (wmapCanvas.width / rect.width);
  const my = (e.clientY - rect.top) * (wmapCanvas.height / rect.height);
  const { wx, wz } = mapToWorld(mx, my);

  // Snap to nearby icon if clicked close, else custom map pin
  let hit = null;
  for (const p of MAP_POIS) {
    if (Math.hypot(p.x - wx, p.z - wz) < 140) { hit = p; break; }
  }
  selectedMapPoi = hit || { id: 'custom', name: 'Custom Pin', icon: '📍', x: wx, z: wz, yaw: 0, color: '#ffdf38' };
  renderWorldMap();
});

document.getElementById('btn-map-waypoint').addEventListener('click', () => {
  mapWaypoint = { x: selectedMapPoi.x, z: selectedMapPoi.z, name: selectedMapPoi.name };
  showToast(`GPS SET: ${selectedMapPoi.name.toUpperCase()}`, 'info');
  renderWorldMap();
});

document.getElementById('btn-map-tp').addEventListener('click', () => {
  if (activeMapId !== 'open_world') switchMap('open_world', true);
  const info = world.getSurfaceInfo(selectedMapPoi.x, selectedMapPoi.z);
  physics.spawn(selectedMapPoi.x, info.height + 0.6, selectedMapPoi.z, selectedMapPoi.yaw || 0);
  world.update(selectedMapPoi.x, selectedMapPoi.z);
  closeModal('map-modal');
  showToast(`ARRIVED: ${selectedMapPoi.name.toUpperCase()}`, 'perfect');
});

// Initialize visuals immediately
applyRendererSettings();
applyAtmosphere();
updateHudStatic();
requestAnimationFrame(loop);
