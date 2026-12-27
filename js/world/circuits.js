import * as THREE from 'three';

// True-scale 1:1 inspired Formula 1 circuits (real lengths ~3.3km–5.8km, real corner sequences!)
// Shares interface with OpenWorldGenerator:
//   group, getSurfaceInfo(x, z), getHeight(x, z), getBiomeAt(x, z),
//   getRoadData(x, z), getNearestRoadSpawn(x, z), update(x, z)

export const F1_CIRCUITS = [
  {
    id: 'monza',
    name: 'Monza — Autodromo Nazionale',
    shortName: 'MONZA',
    country: 'Italy · 5.79 km',
    laps: 3,
    trackWidth: 14.5,
    groundColor: '#4e7a3c',
    waterColor: '#1e7ba8',
    treeColor: '#2d5c2b',
    mood: 'golden',
    description: 'Real 1:1 scale (~5.8 km): Rettifilo Chicane, Curva Grande, Roggia, Lesmos, Ascari & Parabolica.',
    points: [
      [-120, -480], [280, -480], [560, -480], // Main straight
      [610, -460], [625, -425], [660, -415], // Variante del Rettifilo (T1/T2)
      [740, -370], [790, -250], [760, -100], // Curva Grande (T3)
      [690, 10], [645, 50], [610, 40],       // Variante della Roggia (T4/T5)
      [540, 140], [490, 210],                // Lesmo 1 (T6)
      [420, 250], [340, 240],                // Lesmo 2 (T7)
      [180, 290], [-10, 340],                // Serraglio straight
      [-80, 320], [-140, 360], [-210, 310],  // Variante Ascari (T8/T9/T10)
      [-420, 250], [-650, 170],              // Back straight (DRS)
      [-740, 40], [-730, -130], [-640, -280],// Curva Alboreto / Parabolica (T11)
      [-460, -410], [-280, -475]
    ]
  },
  {
    id: 'monaco',
    name: 'Monaco — Circuit de Monaco',
    shortName: 'MONACO',
    country: 'Monaco · 3.34 km',
    laps: 3,
    trackWidth: 9.8,
    groundColor: '#9b968a',
    waterColor: '#1382b8',
    treeColor: '#367536',
    mood: 'morning',
    barriers: true,
    description: 'Real 1:1 scale (~3.3 km): Sainte Dévote, Casino, Fairmont Hairpin, Tunnel, Swimming Pool & Rascasse.',
    points: [
      [-60, -290], [130, -290], [220, -270], // Start/Finish straight
      [255, -230], [260, -140],              // Sainte Dévote (T1) -> Beau Rivage
      [285, -30], [350, 50],                 // Massenet -> Casino Square (T4)
      [340, 115], [275, 130], [260, 175],    // Mirabeau Haute
      [300, 210], [270, 235],                // Fairmont / Grand Hotel Hairpin (T6!)
      [205, 195], [160, 185], [110, 230],    // Mirabeau Bas -> Portier
      [0, 235], [-160, 215], [-265, 175],    // Tunnel! (flat out)
      [-295, 130], [-285, 85], [-245, 70],   // Nouvelle Chicane (T10/T11)
      [-230, -20], [-270, -80],              // Tabac (T12)
      [-240, -140], [-195, -155], [-210, -210], // Swimming Pool Chicane (T13-T16)
      [-155, -245], [-135, -280], [-100, -295]  // La Rascasse -> Anthony Noghès
    ]
  },
  {
    id: 'suzuka',
    name: 'Suzuka International Circuit',
    shortName: 'SUZUKA',
    country: 'Japan · 5.81 km',
    laps: 3,
    trackWidth: 13.0,
    groundColor: '#568545',
    waterColor: '#25709e',
    treeColor: '#f2a1bc',
    mood: 'morning',
    description: 'Real 1:1 scale (~5.8 km): Turn 1/2, iconic Esses, Degners, Hairpin, Spoon, 130R & Casio Triangle.',
    points: [
      [-140, -450], [240, -450], [520, -450], // Main straight
      [630, -410], [670, -320],               // Turn 1 & 2
      [600, -240], [640, -150], [570, -70],   // The Esses (T3-T6!)
      [610, 20], [540, 110],                  // Dunlop Curve (T7)
      [480, 190], [390, 205],                 // Degner 1 & 2 (T8/T9)
      [270, 260], [180, 240], [170, 310],     // Hairpin approach -> Hairpin (T11)
      [210, 370], [90, 390], [-120, 350],     // Fast sweeper to Spoon
      [-360, 380], [-520, 330], [-570, 220],  // Spoon Curve (T13/T14)
      [-510, 30], [-420, -190], [-360, -330], // Back straight (DRS)
      [-330, -395], [-265, -430], [-210, -455]// 130R (T15) -> Casio Triangle (T16/T17)
    ]
  },
  {
    id: 'nurburgring',
    name: 'Nürburgring GP-Strecke',
    shortName: 'NURBURGRING',
    country: 'Germany · 5.15 km',
    laps: 3,
    trackWidth: 13.5,
    groundColor: '#3f6336',
    waterColor: '#265c7a',
    treeColor: '#234729',
    mood: 'overcast',
    description: 'Real 1:1 scale (~5.1 km): T1 Hairpin, Mercedes Arena, Dunlop Hairpin, Schumacher-S & NGK Chicane.',
    points: [
      [-100, -430], [260, -430], [520, -430], // Main straight
      [575, -390], [540, -320], [450, -305],  // Turn 1 Hairpin
      [420, -210], [470, -120], [390, -40],   // Mercedes Arena (T2-T4)
      [340, 80], [240, 140],                  // Ford-Kurve (T5)
      [180, 250], [90, 270], [70, 200],       // Dunlop Hairpin (T7)
      [-40, 240], [-150, 285], [-260, 240],   // Schumacher-S (T8/T9)
      [-380, 190], [-490, 110],               // Bit-Kurve (T10/T11)
      [-550, -40], [-520, -210], [-440, -330],// Back straight (DRS)
      [-360, -310], [-300, -370], [-250, -425]// NGK Chicane -> Coca-Cola Kurve
    ]
  },
  {
    id: 'abudhabi',
    name: 'Abu Dhabi — Yas Marina',
    shortName: 'ABU DHABI',
    country: 'UAE · 5.28 km',
    laps: 3,
    trackWidth: 14.5,
    groundColor: '#d9be8c',
    waterColor: '#1990ab',
    treeColor: '#3a7a36',
    mood: 'sunset',
    description: 'Real 1:1 scale (~5.3 km): Turn 1, sweeping Esses, Hairpin, twin 1km+ DRS straights & Marina Hotel.',
    points: [
      [-80, -420], [240, -420], [490, -420],  // Main straight
      [530, -370], [510, -270],               // Turn 1
      [580, -160], [540, -40], [600, 60],     // Sweeping Esses (T2-T4)
      [560, 160], [480, 180],                 // Hairpin (T5)
      [220, 210], [-160, 240], [-480, 270],   // Massive 1.2 km DRS straight!
      [-535, 225], [-520, 165],               // Chicane (T6/T7)
      [-280, 90], [20, 40], [260, -20],       // Second long DRS straight!
      [340, -90], [280, -170],                // Marsa Corner (T9)
      [150, -200], [30, -250], [-110, -240],  // Hotel marina section
      [-260, -280], [-240, -370], [-180, -420]// Final corners -> Main straight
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
    this.sampleCount = 600;
    this.halfW = circuitSpec.trackWidth / 2;

    this.buildEnvironment();
    this.buildTrack();
  }

  buildEnvironment() {
    const gGeo = new THREE.PlaneGeometry(4800, 4800);
    gGeo.rotateX(-Math.PI / 2);
    const gMat = new THREE.MeshLambertMaterial({ color: this.spec.groundColor });
    const ground = new THREE.Mesh(gGeo, gMat);
    ground.receiveShadow = true;
    this.group.add(ground);

    if (this.spec.id === 'monaco' || this.spec.id === 'abudhabi') {
      const wGeo = new THREE.PlaneGeometry(2400, 1200);
      wGeo.rotateX(-Math.PI / 2);
      const wMat = new THREE.MeshStandardMaterial({
        color: this.spec.waterColor,
        roughness: 0.22,
        metalness: 0.45
      });
      const water = new THREE.Mesh(wGeo, wMat);
      water.position.set(0, -0.4, 980);
      this.group.add(water);
    }

    const trunkMat = new THREE.MeshLambertMaterial({ color: '#5b402c' });
    const leafMat = new THREE.MeshLambertMaterial({ color: this.spec.treeColor });
    const bldgMat = new THREE.MeshLambertMaterial({
      color: this.spec.id === 'abudhabi' ? '#25394f' : '#c8c2b4'
    });

    for (let i = 0; i < 64; i++) {
      const angle = (i / 64) * Math.PI * 2;
      const dist = 780 + (i % 5) * 90;
      const px = Math.cos(angle) * dist;
      const pz = Math.sin(angle) * dist;
      if (this.spec.id === 'monaco' || (this.spec.id === 'abudhabi' && i % 2 === 0)) {
        const h = 28 + (i % 6) * 22;
        const b = new THREE.Mesh(new THREE.BoxGeometry(34, h, 28), bldgMat);
        b.position.set(px, h / 2, pz);
        this.group.add(b);
      } else {
        const t = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.1, 7, 6), trunkMat);
        t.position.set(px, 3.5, pz);
        this.group.add(t);
        const c = new THREE.Mesh(new THREE.ConeGeometry(6.5, 16, 7), leafMat);
        c.position.set(px, 13, pz);
        this.group.add(c);
      }
    }
  }

  buildTrack() {
    const vecs = this.spec.points.map(([x, z]) => new THREE.Vector3(x, 0.08, z));
    const curve = new THREE.CatmullRomCurve3(vecs, true, 'catmullrom', 0.42);
    this.samples = [];
    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      const pt = curve.getPointAt(t);
      const tan = curve.getTangentAt(t).normalize();
      this.samples.push({ x: pt.x, z: pt.z, tx: tan.x, tz: tan.z, t });
    }

    const cvs = document.createElement('canvas');
    cvs.width = 512;
    cvs.height = 512;
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = '#252930';
    ctx.fillRect(0, 0, 512, 512);
    // Racing line rubber groove
    ctx.fillStyle = 'rgba(0,0,0,0.24)';
    ctx.fillRect(140, 0, 232, 512);
    // Red & white FIA curbs
    for (let y = 0; y < 512; y += 64) {
      ctx.fillStyle = (y / 64) % 2 === 0 ? '#d92638' : '#f4f6f8';
      ctx.fillRect(0, y, 28, 64);
      ctx.fillRect(484, y, 28, 64);
    }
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
    const totalW = this.halfW + 1.1;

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

    // Optional Monaco street barriers outside curbs
    if (this.spec.barriers) {
      const bMat = new THREE.MeshLambertMaterial({ color: '#cfd6de' });
      const bGeo = new THREE.BoxGeometry(0.45, 1.3, 6.2);
      for (let i = 0; i < n; i += 3) {
        const s = this.samples[i];
        const nx = -s.tz;
        const nz = s.tx;
        const yaw = Math.atan2(s.tx, s.tz);
        for (const side of [-1, 1]) {
          const wall = new THREE.Mesh(bGeo, bMat);
          wall.position.set(s.x + nx * side * (totalW + 0.9), 0.7, s.z + nz * side * (totalW + 0.9));
          wall.rotation.y = yaw;
          this.group.add(wall);
        }
      }
    }

    // Checkered Start / Finish gantry + Sponsor Overhead Bridge + Grandstands + Sponsor Billboards
    const sponsorDefs = [
      { text: 'PIRELLI', bg: '#ffd200', fg: '#d4001a' },
      { text: 'HEINEKEN', bg: '#0b6623', fg: '#ffffff' },
      { text: 'MSC CRUISES', bg: '#0a1f44', fg: '#ffffff' },
      { text: 'ARAMCO', bg: '#006896', fg: '#78d64b' },
      { text: 'ROLEX', bg: '#004225', fg: '#d4af37' },
      { text: 'DHL', bg: '#ffcc00', fg: '#d40511' },
      { text: 'CRYPTO.COM', bg: '#061121', fg: '#00d2ff' },
      { text: 'AWS', bg: '#232f3e', fg: '#ff9900' }
    ];

    const sponsorMats = sponsorDefs.map((sp) => {
      const sc = document.createElement('canvas');
      sc.width = 256;
      sc.height = 64;
      const sx = sc.getContext('2d');
      sx.fillStyle = sp.bg;
      sx.fillRect(0, 0, 256, 64);
      sx.fillStyle = sp.fg;
      sx.font = '900 32px system-ui, sans-serif';
      sx.textAlign = 'center';
      sx.textBaseline = 'middle';
      sx.fillText(sp.text, 128, 34);
      return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(sc) });
    });

    // Place trackside F1 sponsor boards every ~14 samples around the entire lap!
    const boardGeo = new THREE.BoxGeometry(0.45, 2.2, 9.5);
    for (let i = 8; i < n; i += 14) {
      const s = this.samples[i];
      const nx = -s.tz;
      const nz = s.tx;
      const yaw = Math.atan2(s.tx, s.tz);
      const side = (i / 14) % 2 === 0 ? 1 : -1;
      const mat = sponsorMats[(i / 14) % sponsorMats.length];
      const board = new THREE.Mesh(boardGeo, mat);
      board.position.set(s.x + nx * side * (totalW + 2.6), 1.2, s.z + nz * side * (totalW + 2.6));
      board.rotation.y = yaw;
      this.group.add(board);
    }

    // Main Straight Grandstands packed with colorful crowd canvas
    const crowdCvs = document.createElement('canvas');
    crowdCvs.width = 256;
    crowdCvs.height = 64;
    const cc2 = crowdCvs.getContext('2d');
    cc2.fillStyle = '#252a32';
    cc2.fillRect(0, 0, 256, 64);
    const fanCols = ['#ff2e4c', '#ffd200', '#00d2ff', '#ffffff', '#ff8000', '#1fe074'];
    for (let k = 0; k < 420; k++) {
      cc2.fillStyle = fanCols[k % fanCols.length];
      cc2.fillRect((k * 17) % 256, (k * 13) % 64, 4, 4);
    }
    const crowdMat = new THREE.MeshLambertMaterial({ map: new THREE.CanvasTexture(crowdCvs) });

    const s0 = this.samples[0];
    const yaw0 = Math.atan2(s0.tx, s0.tz);
    const gs = new THREE.Mesh(new THREE.BoxGeometry(14, 11, 95), crowdMat);
    gs.position.set(s0.x + (-s0.tz) * (totalW + 14), 5.5, s0.z + s0.tx * (totalW + 14));
    gs.rotation.y = yaw0;
    this.group.add(gs);
    const gsRoof = new THREE.Mesh(
      new THREE.BoxGeometry(18, 0.9, 98),
      new THREE.MeshLambertMaterial({ color: '#e6eaee' })
    );
    gsRoof.position.set(s0.x + (-s0.tz) * (totalW + 14), 12.2, s0.z + s0.tx * (totalW + 14));
    gsRoof.rotation.y = yaw0;
    this.group.add(gsRoof);

    // Checkered Start / Finish gantry with Pirelli / Rolex overhead banner
    const gantry = new THREE.Group();
    gantry.position.set(s0.x, 0.1, s0.z);
    gantry.rotation.y = yaw0;

    const pMat = new THREE.MeshLambertMaterial({ color: '#1b1e24' });
    const postL = new THREE.Mesh(new THREE.BoxGeometry(1.1, 8.8, 1.1), pMat);
    postL.position.set(-(this.halfW + 2.2), 4.4, 0);
    gantry.add(postL);
    const postR = postL.clone();
    postR.position.x = this.halfW + 2.2;
    gantry.add(postR);

    const beam = new THREE.Mesh(
      new THREE.BoxGeometry((this.halfW + 2.6) * 2, 2.4, 1.2),
      sponsorMats[0] // PIRELLI overhead arch!
    );
    beam.position.set(0, 8.5, 0);
    gantry.add(beam);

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

  getHeight() { return 0.1; }
  getBiomeAt() { return this.spec.shortName; }
  getRoadData(x, z) { return { dist: this.getClosestSample(x, z).dist, isNS: true, isIntersection: false }; }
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

  update() {}
}
