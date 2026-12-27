import * as THREE from 'three';

const COMPOUND_COLORS = {
  soft: '#ff2e3d',
  medium: '#ffd200',
  hard: '#e8edf2'
};

// Lightweight recognizable procedural 3D F1 car builder (fast on low-end devices!)
export function buildF1CarMesh(carSpec) {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);

  const c = carSpec.colors;
  const primaryMat = new THREE.MeshPhysicalMaterial({ color: c.primary, roughness: 0.24, metalness: 0.35, clearcoat: 0.85, clearcoatRoughness: 0.18 });
  const secondaryMat = new THREE.MeshPhysicalMaterial({ color: c.secondary, roughness: 0.28, metalness: 0.3, clearcoat: 0.7 });
  const accentMat = new THREE.MeshStandardMaterial({ color: c.accent, roughness: 0.32, metalness: 0.35 });
  const wingMat = new THREE.MeshStandardMaterial({ color: c.wing, roughness: 0.42, metalness: 0.35 });
  const carbonMat = new THREE.MeshStandardMaterial({ color: '#14171c', roughness: 0.65, metalness: 0.2 });
  const tireMat = new THREE.MeshStandardMaterial({ color: '#191b20', roughness: 0.92, metalness: 0.05 });
  const rimMat = new THREE.MeshStandardMaterial({ color: '#d4dbe4', roughness: 0.22, metalness: 0.85 });
  const sidewallMat = new THREE.MeshBasicMaterial({ color: COMPOUND_COLORS[carSpec.tireCompound] || '#ff2e3d' });

  // Forward is +Z so heading aligns cleanly with Math.sin(yaw), Math.cos(yaw)

  // Floor plank / underbody
  const floor = new THREE.Mesh(new THREE.BoxGeometry(1.75, 0.08, 3.65), carbonMat);
  floor.position.set(0, 0.22, -0.2);
  body.add(floor);

  // Rear diffuser
  const diffuser = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.2, 0.5), carbonMat);
  diffuser.position.set(0, 0.26, -2.15);
  diffuser.rotation.x = 0.24;
  body.add(diffuser);

  // Monocoque main tub
  const tub = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.46, 2.35), primaryMat);
  tub.position.set(0, 0.48, 0.05);
  tub.castShadow = true;
  body.add(tub);

  // Sculpted high-poly tapered cylindrical nosecone
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.32, 2.05, 16), primaryMat);
  nose.rotation.x = Math.PI / 2 + 0.08;
  nose.position.set(0, 0.37, 1.85);
  nose.castShadow = true;
  body.add(nose);

  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.165, 16, 12), secondaryMat);
  noseTip.scale.set(1.0, 0.58, 1.45);
  noseTip.position.set(0, 0.29, 2.86);
  body.add(noseTip);

  // Rear-view wing mirrors on carbon stalks
  const mirrorGeo = new THREE.BoxGeometry(0.18, 0.075, 0.09);
  for (const side of [-1, 1]) {
    const stalk = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.025, 0.04), carbonMat);
    stalk.position.set(side * 0.42, 0.68, 0.62);
    body.add(stalk);
    const mir = new THREE.Mesh(mirrorGeo, secondaryMat);
    mir.position.set(side * 0.50, 0.72, 0.62);
    body.add(mir);
  }

  // F1 Steering Wheel visible in cockpit
  const steerWheel = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.14, 0.04), carbonMat);
  steerWheel.position.set(0, 0.71, 0.45);
  steerWheel.rotation.x = -0.35;
  body.add(steerWheel);

  // Racing stripe accent down nose
  const noseStripe = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.03, 1.9), accentMat);
  noseStripe.position.set(0, 0.495, 1.65);
  noseStripe.rotation.x = 0.08;
  body.add(noseStripe);

  // Sidepods (left & right)
  const sidepodGeo = new THREE.BoxGeometry(0.56, 0.38, 1.95);
  const leftPod = new THREE.Mesh(sidepodGeo, primaryMat);
  leftPod.position.set(0.56, 0.44, -0.25);
  leftPod.castShadow = true;
  body.add(leftPod);

  const rightPod = new THREE.Mesh(sidepodGeo, primaryMat);
  rightPod.position.set(-0.56, 0.44, -0.25);
  rightPod.castShadow = true;
  body.add(rightPod);

  // Sidepod livery flashes
  const flashGeo = new THREE.BoxGeometry(0.58, 0.11, 1.35);
  const leftFlash = new THREE.Mesh(flashGeo, secondaryMat);
  leftFlash.position.set(0.57, 0.48, -0.2);
  body.add(leftFlash);

  const rightFlash = new THREE.Mesh(flashGeo, secondaryMat);
  rightFlash.position.set(-0.57, 0.48, -0.2);
  body.add(rightFlash);

  // Cooling inlets
  const inletGeo = new THREE.BoxGeometry(0.42, 0.2, 0.08);
  const leftInlet = new THREE.Mesh(inletGeo, carbonMat);
  leftInlet.position.set(0.54, 0.46, 0.73);
  body.add(leftInlet);
  const rightInlet = new THREE.Mesh(inletGeo, carbonMat);
  rightInlet.position.set(-0.54, 0.46, 0.73);
  body.add(rightInlet);

  // Cockpit opening & driver helmet
  const cockpitWell = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.14, 0.78), carbonMat);
  cockpitWell.position.set(0, 0.69, 0.18);
  body.add(cockpitWell);

  const helmet = new THREE.Mesh(
    new THREE.SphereGeometry(0.16, 20, 16),
    new THREE.MeshPhysicalMaterial({ color: c.accent, roughness: 0.18, metalness: 0.5, clearcoat: 1.0 })
  );
  helmet.position.set(0, 0.78, 0.08);
  body.add(helmet);

  const visor = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.07, 0.1), carbonMat);
  visor.position.set(0, 0.8, 0.21);
  body.add(visor);

  // Modern Halo safety bar (RB19, W11, MCL38, SF-24)
  if (carSpec.halo) {
    const haloRing = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 12, 28, Math.PI * 1.25), carbonMat);
    haloRing.rotation.x = Math.PI / 2;
    haloRing.rotation.z = -Math.PI * 0.125;
    haloRing.position.set(0, 0.88, 0.14);
    body.add(haloRing);

    const haloPillar = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 0.06), carbonMat);
    haloPillar.position.set(0, 0.78, 0.56);
    haloPillar.rotation.x = -0.35;
    body.add(haloPillar);
  }

  // Airbox / intake & T-Cam pod
  const airbox = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.34, 0.82), primaryMat);
  airbox.position.set(0, 0.84, -0.52);
  body.add(airbox);

  const tcamStem = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.16, 0.08), carbonMat);
  tcamStem.position.set(0, 1.07, -0.25);
  body.add(tcamStem);
  const tcamBar = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.05, 0.1), accentMat);
  tcamBar.position.set(0, 1.15, -0.25);
  body.add(tcamBar);

  // Shark fin engine cover
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.42, 1.35), secondaryMat);
  fin.position.set(0, 0.78, -1.25);
  body.add(fin);

  // Front Wing assembly
  const fwWidth = carSpec.wideWing ? 2.02 : 1.82;
  const fwMain = new THREE.Mesh(new THREE.BoxGeometry(fwWidth, 0.05, 0.56), wingMat);
  fwMain.position.set(0, 0.18, 2.55);
  body.add(fwMain);

  const fwFlap = new THREE.Mesh(new THREE.BoxGeometry(fwWidth * 0.96, 0.04, 0.22), secondaryMat);
  fwFlap.position.set(0, 0.26, 2.42);
  fwFlap.rotation.x = -0.32;
  body.add(fwFlap);

  const fwFlap2 = new THREE.Mesh(new THREE.BoxGeometry(fwWidth * 0.92, 0.038, 0.18), accentMat);
  fwFlap2.position.set(0, 0.31, 2.28);
  fwFlap2.rotation.x = -0.38;
  body.add(fwFlap2);

  const fwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.62), primaryMat);
  fwEndL.position.set(fwWidth / 2, 0.26, 2.55);
  body.add(fwEndL);
  const fwEndR = fwEndL.clone();
  fwEndR.position.x = -fwWidth / 2;
  body.add(fwEndR);

  // Rear Wing assembly + animated DRS upper flap
  const rwWidth = carSpec.wideWing ? 1.18 : 1.02;
  const rwPillar = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.62, 0.2), carbonMat);
  rwPillar.position.set(0, 0.64, -2.18);
  body.add(rwPillar);

  const rwLower = new THREE.Mesh(new THREE.BoxGeometry(rwWidth, 0.06, 0.34), wingMat);
  rwLower.position.set(0, 0.9, -2.2);
  body.add(rwLower);

  const drsPivot = new THREE.Group();
  drsPivot.position.set(0, 1.02, -2.18);
  const drsFlap = new THREE.Mesh(new THREE.BoxGeometry(rwWidth, 0.05, 0.24), secondaryMat);
  drsFlap.position.set(0, 0.02, -0.06);
  drsFlap.rotation.x = 0.28;
  drsPivot.add(drsFlap);
  body.add(drsPivot);

  const rwEndL = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.56, 0.52), primaryMat);
  rwEndL.position.set(rwWidth / 2, 0.88, -2.2);
  body.add(rwEndL);
  const rwEndR = rwEndL.clone();
  rwEndR.position.x = -rwWidth / 2;
  body.add(rwEndR);

  // Exhaust tip & FIA rain light + brake glow
  const exhaustGlowMat = new THREE.MeshBasicMaterial({ color: '#ff8a00', transparent: true, opacity: 0.0 });
  const exhaustFlame = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.65, 6), exhaustGlowMat);
  exhaustFlame.rotation.x = -Math.PI / 2;
  exhaustFlame.position.set(0, 0.42, -2.55);
  body.add(exhaustFlame);

  const rainLightMat = new THREE.MeshBasicMaterial({ color: '#ff1a2c' });
  const rainLight = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.08, 0.06), rainLightMat);
  rainLight.position.set(0, 0.36, -2.42);
  body.add(rainLight);

  // Suspension wishbones (front & rear)
  const wishboneGeoF = new THREE.BoxGeometry(1.62, 0.04, 0.07);
  const wbF1 = new THREE.Mesh(wishboneGeoF, carbonMat);
  wbF1.position.set(0, 0.38, 1.65);
  body.add(wbF1);
  const wishboneGeoR = new THREE.BoxGeometry(1.62, 0.04, 0.08);
  const wbR1 = new THREE.Mesh(wishboneGeoR, carbonMat);
  wbR1.position.set(0, 0.38, -1.65);
  body.add(wbR1);

  // 4 Wheels with steering pivots for front
  const wheels = [];
  const steerPivots = [];
  const brakeDiscMats = [];

  const wheelDefs = [
    { x: 0.92, z: 1.65, front: true, radius: 0.35, width: 0.34 },
    { x: -0.92, z: 1.65, front: true, radius: 0.35, width: 0.34 },
    { x: 0.94, z: -1.65, front: false, radius: 0.37, width: 0.44 },
    { x: -0.94, z: -1.65, front: false, radius: 0.37, width: 0.44 }
  ];

  for (const wd of wheelDefs) {
    const pivot = new THREE.Group();
    pivot.position.set(wd.x, wd.radius, wd.z);

    const spinGroup = new THREE.Group();
    const tire = new THREE.Mesh(
      new THREE.CylinderGeometry(wd.radius, wd.radius, wd.width, 28),
      tireMat
    );
    tire.rotation.z = Math.PI / 2;
    tire.castShadow = true;
    spinGroup.add(tire);

    const rim = new THREE.Mesh(
      new THREE.CylinderGeometry(wd.radius * 0.62, wd.radius * 0.62, wd.width + 0.015, 18),
      rimMat
    );
    rim.rotation.z = Math.PI / 2;
    spinGroup.add(rim);

    // Glowing brake disc inside wheel
    const discMat = new THREE.MeshBasicMaterial({ color: '#ff4d00', transparent: true, opacity: 0 });
    const disc = new THREE.Mesh(
      new THREE.CylinderGeometry(wd.radius * 0.48, wd.radius * 0.48, wd.width + 0.025, 16),
      discMat
    );
    disc.rotation.z = Math.PI / 2;
    spinGroup.add(disc);
    brakeDiscMats.push(discMat);

    // Pirelli-style sidewall ring
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(wd.radius * 0.78, 0.022, 10, 28),
      sidewallMat
    );
    ring.rotation.y = Math.PI / 2;
    ring.position.x = wd.x > 0 ? wd.width / 2 + 0.004 : -(wd.width / 2 + 0.004);
    spinGroup.add(ring);

    pivot.add(spinGroup);
    root.add(pivot);
    wheels.push({ spinGroup, radius: wd.radius });
    if (wd.front) steerPivots.push(pivot);
  }

  return {
    root,
    body,
    wheels,
    steerPivots,
    drsPivot,
    rainLightMat,
    exhaustGlowMat,
    exhaustFlame,
    brakeDiscMats
  };
}
