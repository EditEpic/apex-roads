import * as THREE from 'three';
import { clamp } from '../utils/noise.js';

// Iconic F1-inspired closed racing circuits (smooth Catmull-Rom splines)
// Each shares the same interface as OpenWorldGenerator:
//   group, getSurfaceInfo(x, z), getHeight(x, z), getBiomeAt(x, z),
//   getRoadData(x, z), getNearestRoadSpawn(x, z), update(x, z)

export const F1_CIRCUITS = [
  {
    id: 'monza',
    name: 'Monza — Temple of Speed',
    shortName: 'MONZA',
    country: 'Italy',
    laps: 3,
    trackWidth: 15,
    groundColor: '#4e7a3c',
    waterColor: '#1e7ba8',
    treeColor: '#2d5c2b',
    mood: 'golden',
    description: 'Ultra-fast long straights, heavy braking chicanes, and sweeping Parabolica.',
    points: [
      [0, -240], [260, -240], [340, -190], [340, -80], [250, -10],
      [180, 90], [230, 190], [120, 260], [-80, 260], [-220, 200],
      [-280, 80], [-240, -40], [-290, -140], [-210, -240]
    ]
  },
  {
    id: 'monaco',
    name: 'Monaco — Monte Carlo',
    shortName: 'MONACO',
    country: 'Monaco',
    laps: 3,
    trackWidth: 10.5,
    groundColor: '#9b968a',
    waterColor: '#1382b8',
    treeColor: '#367536',
    mood: 'morning',
    description: 'Tight Mediterranean harbor circuit with sharp hairpins, barriers & azure sea.',
    points: [
      [0, -180], [120, -180], [190, -140], [210, -40], [150, 30],
      [210, 95], [160, 165], [70, 130], [20, 175], [-90, 150],
      [-150, 75], [-115, -15], [-185, -80], [-145, -175]
    ]
  },
  {
    id: 'suzuka',
    name: 'Suzuka International',
    shortName: 'SUZUKA',
    country: 'Japan',
    laps: 3,
    trackWidth: 13.5,
    groundColor: '#568545',
    waterColor: '#25709e',
    treeColor: '#f2a1bc', // Sakura accent!
    mood: 'morning',
    description: 'Flowing Esses, technical Spoon curve, and the blistering 130R sweeper.',
    points: [
      [0, -250], [200, -250], [280, -190], [230, -110], [290, -40],
      [240, 40], [180, 120], [110, 210], [-20, 250], [-140, 220],
      [-220, 120], [-260, -10], [-190, -110], [-120, -160], [-170, -240]
    ]
  },
  {
    id: 'nurburgring',
    name: 'Nürburgring — Green Hell',
    shortName: 'NURBURGRING',
    country: 'Germany',
    laps: 2,
    trackWidth: 13.5,
    groundColor: '#3f6336',
    waterColor: '#265c7a',
    treeColor: '#234729',
    mood: 'overcast',
    description: 'High-speed forest undulations, sweeping corners & a massive flat-out straight.',
    points: [
      [0, -340], [290, -340], [390, -240], [360, -70], [420, 110],
      [300, 250], [140, 340], [-40, 300], [-180, 360], [-340, 260],
      [-390, 90], [-300, -60], [-360, -210], [-230, -340]
    ]
  },
  {
    id: 'abudhabi',
    name: 'Abu Dhabi — Yas Marina',
    shortName: 'ABU DHABI',
    country: 'UAE',
    laps: 3,
    trackWidth: 14.5,
    groundColor: '#d9be8c',
    waterColor: '#1990ab',
    treeColor: '#3a7a36',
    mood: 'sunset',
    description: 'Twilight desert marina with twin DRS straights and glowing trackside hotel.',
    points: [
      [0, -230], [240, -230], [300, -160], [240, -80], [290, 40],
      [210, 170], [70, 220], [-90, 220], [-220, 150], [-260, 20],
      [-170, -60], [-230, -150], [-150, -230]
    ]
  }
];

export function getCircuitById(id) {
  return F1_CIRCUITS.find((c) => c.id === id) || F1_CIRCUITS[0];
}

export class F1CircuitWorld {
  constructor(circuitSpec) {
    this.spec = circuitSpec;
    this.group = new THREE.Group();
    this.samples = [];
    this.sampleCount = 360;
    this.halfW = circuitSpec.trackWidth / 2;

    this.buildEnvironment();
    this.buildTrack();
  }

  buildEnvironment() {
    // Large smooth surrounding ground plane
    const gGeo = new THREE.PlaneGeometry(3200, 3200);
    gGeo.rotateX(-Math.PI / 2);
    const gMat = new THREE.MeshLambertMaterial({ color: this.spec.groundColor });
    const ground = new THREE.Mesh(gGeo, gMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    // Coastal harbor water accent for Monaco / Abu Dhabi
    if (this.spec.id === 'monaco' || this.spec.id === 'abudhabi') {
      const wGeo = new THREE.PlaneGeometry(1800, 900);
      wGeo.rotateX(-Math.PI / 2);
      const wMat = new THREE.MeshStandardMaterial({
        color: this.spec.waterColor,
        roughness: 0.25,
        metalness: 0.4
      });
      const water = new THREE.Mesh(wGeo, wMat);
      water.position.set(0, -0.4, 720);
      this.group.add(water);
    }

    // Trackside trees / buildings silhouette around circuit
    const trunkMat = new THREE.MeshLambertMaterial({ color: '#5b402c' });
    const leafMat = new THREE.MeshLambertMaterial({ color: this.spec.treeColor });
    const bldgMat = new THREE.MeshLambertMaterial({
      color: this.spec.id === 'abudhabi' ? '#25394f' : '#c8c2b4'
    });

    for (let i = 0; i < 42; i++) {
      const angle = (i / 42) * Math.PI * 2;
      const dist = 460 + (i % 4) * 55;
      const px = Math.cos(angle) * dist;
      const pz = Math.sin(angle) * dist;
      if (this.spec.id === 'monaco' || (this.spec.id === 'abudhabi' && i % 2 === 0)) {
        const h = 24 + (i % 5) * 18;
        const b = new THREE.Mesh(new THREE.BoxGeometry(28, h, 24), bldgMat);
        b.position.set(px, h / 2, pz);
        this.group.add(b);
      } else {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.6, 0.9, 6, 6), trunkMat);
        t.position.set(px, 3, pz);
        this.group.add(t);
        const c = new THREE.Mesh(new THREE.ConeGeometry(5.5, 13, 7), leafMat);
        c.position.set(px, 11, pz);
        this.group.add(c);
      }
    }
  }

  buildTrack() {
    const vecs = this.spec.points.map(([x, z]) => new THREE.Vector3(x, 0.08, z));
    const curve = new THREE.CatmullRomCurve3(vecs, true, 'catmullrom', 0.45);
    this.samples = [];
    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      const pt = curve.getPointAt(t);
      const tan = curve.getTangentAt(t).normalize();
      this.samples.push({ x: pt.x, z: pt.z, tx: tan.x, tz: tan.z, t });
    }

    // Crisp procedural F1 track texture with red/white apex curbs!
    const cvs = document.createElement('canvas');
    cvs.width = 512;
    cvs.height = 512;
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = '#252930';
    ctx.fillRect(0, 0, 512, 512);
    // Racing rubber groove
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(140, 0, 232, 512);
    // Red & white FIA curbs on left & right edges
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = (y / 64) % 2 === 0 ? '#d92638' : '#f4f6f8';
      ctx.fillRect(0, y, 28, 64);
      ctx.fillRect(484, y, 28, 64);
    }
    // Solid white track limits lines
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(32, 0, 12, 512);
    ctx.fillRect(468, 0, 12, 512);

    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;

    const n = this.sampleCount;
    const pos = new Float32Array((n + 1) * 2 * 3);
    const uvs = new Float32Array((n + 1) * 2 * 2);
    const idx = [];
    const totalW = this.halfW + 1.1; // includes curb width

    for (let i = 0; i <= n; i++) {
      const s = this.samples[i % n];
      const nx = -s.tz;
      const nz = s.tx;
      const vi = i * 2;
      pos[vi * 3] = s.x - nx * totalW;
      pos[vi * 3 + 1] = 0.1;
      pos[vi * 3 + 2] = s.z - nz * totalW;
      pos[(vi + 1) * 3] = s.x + nx * totalW;
      pos[(vi + 1) * 3 + 1] = 0.1;
      pos[(vi + 1) * 3 + 2] = s.z + nz * totalW;

      uvs[vi * 2] = 0;
      uvs[vi * 2 + 1] = i * 0.25;
      uvs[(vi + 1) * 2] = 1;
      uvs[(vi + 1) * 2 + 1] = i * 0.25;

      if (i < n) {
        const a = vi, b = vi + 1, c = vi + 2, d = vi + 3;
        idx.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();

    const trackMesh = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide })
    );
    trackMesh.receiveShadow = true;
    this.group.add(trackMesh);

    // Checkered Start / Finish gantry
    const s0 = this.samples[0];
    const yaw0 = Math.atan2(s0.tx, s0.tz);
    const gantry = new THREE.Group();
    gantry.position.set(s0.x, 0.1, s0.z);
    gantry.rotation.y = yaw0;

    const pMat = new THREE.MeshLambertMaterial({ color: '#1b1e24' });
    const postL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.5, 1.1), pMat);
    postL.position.set(-(this.halfW + 2.2), 4.25, 0);
    gantry.add(postL);
    const postR = postL.clone();
    postR.position.x = this.halfW + 2.2;
    gantry.add(postR);

    const beam = new THREE.Mesh(
      new THREE.BoxGeometry((this.halfW + 2.6) * 2, 1.8, 1.2),
      new THREE.MeshBasicMaterial({ color: '#ff2e4c' })
    );
    beam.position.set(0, 8.2, 0);
    gantry.add(beam);

    // Checkered start line strip
    const checkerCvs = document.createElement('canvas');
    checkerCvs.width = 128;
    checkerCvs.height = 32;
    const cc = checkerCvs.getContext('2d');
    for (let x = 0; x < 128; x += 16) {
      for (let y = 0; y < 32; y += 16) {
        cc.fillStyle = ((x + y) / 16) % 2 === 0 ? '#ffffff' : '#111418';
        cc.fillRect(x, y, 16, 16);
      }
    }
    const lineMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(this.halfW * 2, 3.2),
      new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(checkerCvs) })
    );
    lineMesh.rotation.x = -Math.PI / 2;
    lineMesh.position.y = 0.05;
    gantry.add(lineMesh);

    this.group.add(gantry);
  }

  getClosestSample(x, z) {
    let bestDist = Infinity;
    let best = this.samples[0];
    for (let i = 0; i < this.samples.length; i++) {
      const s = this.samples[i];
      const d = (x - s.x) * (x - s.x) + (z - s.z) * (z - s.z);
      if (d < bestDist) {
        bestDist = d;
        best = s;
      }
    }
    return { dist: Math.sqrt(bestDist), sample: best };
  }

  getHeight() {
    return 0.1;
  }

  getBiomeAt() {
    return this.spec.shortName;
  }

  getRoadData(x, z) {
    const c = this.getClosestSample(x, z);
    return { dist: c.dist, isNS: true, isIntersection: false };
  }

  getNearestRoadSpawn(x, z) {
    const s = x === 0 && z === 0 ? this.samples[0] : this.getClosestSample(x, z).sample;
    return { x: s.x, y: 0.35, z: s.z, yaw: Math.atan2(s.tx, s.tz) };
  }

  getSurfaceInfo(x, z) {
    const c = this.getClosestSample(x, z);
    let surface = 'grass';
    if (c.dist <= this.halfW) surface = 'asphalt';
    else if (c.dist <= this.halfW + 1.5) surface = 'curb';
    return {
      height: 0.1,
      normal: new THREE.Vector3(0, 1, 0),
      surface,
      biome: this.spec.shortName,
      progress: c.sample.t
    };
  }

  update() {
    // Circuit is pre-built and lightweight; no chunk streaming needed!
  }
}
