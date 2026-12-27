// Persistent settings schema + low-end presets

const STORAGE_KEY = 'apex_roads_settings_v1';

export const DEFAULT_SETTINGS = {
  // Car
  carId: 'f2004',

  // Controls & Steering
  steeringSensitivity: 1.0,      // 0.3 - 2.5
  steeringReturnSpeed: 1.2,      // 0.4 - 2.5
  steeringLinearity: 1.35,       // 0.8 - 2.2 (higher = finer center control)
  steeringDeadzone: 0.02,        // 0.0 - 0.15
  throttleSensitivity: 1.0,      // 0.5 - 1.8
  brakeSensitivity: 1.0,         // 0.5 - 1.8
  touchControls: false,

  // Transmission & Assists
  transmission: 'manual_autoclutch', // 'manual', 'manual_autoclutch', 'auto'
  autoBlip: true,
  revLimiter: true,
  abs: true,
  tcs: true,
  esc: true,
  driftAssist: false,
  downforceScale: 1.0,           // 0.5 - 1.6

  // Graphics (High-Poly GTA San Andreas Default!)
  qualityPreset: 'high',
  resolutionScale: 1.0,          // 0.5 - 1.0
  drawDistance: 4,               // 2 - 5 chunks radius
  foliageDensity: 1.0,           // 0 - 1.0
  shadows: true,
  antialias: true,
  fog: true,
  particles: true,
  fpsCap: 0,                     // 0 unlimited, 30, 60, 120
  showFps: true,

  // Camera & HUD
  cameraMode: 'chase',           // chase, low_chase, tcam, cockpit, hood
  fov: 68,                       // 55 - 100
  dynamicFov: true,
  cameraShake: 0.45,             // 0 - 1.0
  units: 'KMH',                  // KMH | MPH
  showMinimap: true,
  showTelemetry: true,
  minimalHud: false,

  // Audio
  muted: false,
  masterVolume: 0.7,
  engineVolume: 0.85,
  turboVolume: 0.7,
  tireVolume: 0.6,
  windVolume: 0.45,

  // World
  biome: 'mixed',                // mixed, alpine, desert, coastal, sakura
  timeOfDay: 'golden',           // dawn, morning, noon, golden, sunset, night
  weather: 'clear',              // clear, overcast, rain, fog
  seed: 'MONZA-88'
};

export const QUALITY_PRESETS = {
  ultra_low: {
    resolutionScale: 0.55,
    drawDistance: 2,
    foliageDensity: 0.15,
    shadows: false,
    antialias: false,
    fog: true,
    particles: false,
    fpsCap: 30
  },
  low: {
    resolutionScale: 0.72,
    drawDistance: 2,
    foliageDensity: 0.35,
    shadows: false,
    antialias: false,
    fog: true,
    particles: true,
    fpsCap: 60
  },
  medium: {
    resolutionScale: 0.9,
    drawDistance: 3,
    foliageDensity: 0.7,
    shadows: false,
    antialias: true,
    fog: true,
    particles: true,
    fpsCap: 0
  },
  high: {
    resolutionScale: 1.0,
    drawDistance: 4,
    foliageDensity: 1.0,
    shadows: true,
    antialias: true,
    fog: true,
    particles: true,
    fpsCap: 0
  }
};

export function loadSettings() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_SETTINGS, ...parsed };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore quota errors
  }
}

export function applyQualityPreset(settings, presetName) {
  const preset = QUALITY_PRESETS[presetName];
  if (!preset) return settings;
  Object.assign(settings, preset, { qualityPreset: presetName });
  return settings;
}
