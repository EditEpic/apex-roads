import * as THREE from 'three';
import { fbm2D, hash2D, hashString, lerp, smoothstep, clamp } from '../utils/noise.js';

export const CHUNK_SIZE = 160;
const ROAD_SPACING = 160; // tighter urban Los Santos street grid!
const ROAD_HALF_WIDTH = 8.2;
const SHOULDER_WIDTH = 2.6;
const WATER_LEVEL = -1.6;

// District centers in Los Santos coordinates (meters)
// - Downtown LS:    x in [-260, 260], z in [-260, 260]
// - Vinewood Hills: z > 280
// - Santa Maria Beach & Pier: x < -340
// - Grove Street / Ganton: x > 260, z in [-260, 240]
// - LSIA Airport (long flat speed strip!): z < -280

export class OpenWorldGenerator {
  constructor(settings) {
    this.settings = settings;
    this.seed = hashString(String(settings.seed || 'LOS-SANTOS'));
    this.chunks = new Map();
    this.group = new THREE.Group();
    this.tmpColor = new THREE.Color();

    // High-res procedural materials (GTA San Andreas warm California look)
    this.terrainMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: false,
      map: this.createTerrainDetailTexture()
    });
    this.roadMaterial = this.createRoadMaterial();
    this.intersectionMaterial = this.createIntersectionMaterial();
    this.sidewalkMaterial = new THREE.MeshLambertMaterial({ color: '#b5afa2' });
    this.buildingWindowMat = this.createSkyscraperMaterial('#4b627a', '#fff0b8');
    this.buildingGlassMat = this.createSkyscraperMaterial('#2b4a66', '#b8f0ff');
    this.buildingConcreteMat = this.createSkyscraperMaterial('#9e9585', '#ffdf9e');
    this.houseWallMats = [
      new THREE.MeshLambertMaterial({ color: '#dfd1b8' }),
      new THREE.MeshLambertMaterial({ color: '#c8b39a' }),
      new THREE.MeshLambertMaterial({ color: '#d4c3b3' }),
      new THREE.MeshLambertMaterial({ color: '#b8c4b0' })
    ];
    this.roofMats = [
      new THREE.MeshLambertMaterial({ color: '#8f4733' }),
      new THREE.MeshLambertMaterial({ color: '#5c5552' }),
      new THREE.MeshLambertMaterial({ color: '#7a523c' })
    ];
    this.palmTrunkMat = new THREE.MeshLambertMaterial({ color: '#7c5d41' });
    this.palmLeafMat = new THREE.MeshLambertMaterial({ color: '#3b7d34', side: THREE.DoubleSide });
    this.treeTrunkMat = new THREE.MeshLambertMaterial({ color: '#593f2b' });
    this.treeLeafMat = new THREE.MeshLambertMaterial({ color: '#396f32' });
    this.lampPoleMat = new THREE.MeshLambertMaterial({ color: '#4f565f' });
    this.lampBulbMat = new THREE.MeshBasicMaterial({ color: '#ffe6a3' });

    this.lampPoleGeo = new THREE.CylinderGeometry(0.11, 0.16, 7.2, 8);
    this.lampArmGeo = new THREE.BoxGeometry(2.1, 0.16, 0.18);
    this.lampBulbGeo = new THREE.BoxGeometry(0.75, 0.16, 0.34);

    // Persistent iconic landmarks (Vinewood Sign, Maze Bank Tower, Santa Maria Pier & Ferris Wheel, LSIA Runway)
    this.waterMesh = null;
    this.buildWaterPlane();
    this.buildLandmarks();
  }

  setSeed(seedStr) {
    this.seed = hashString(String(seedStr || 'LOS-SANTOS'));
    this.clearChunks();
  }

  createTerrainDetailTexture() {
    const cvs = document.createElement('canvas');
    cvs.width = 512;
    cvs.height = 512;
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = '#edece4';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 6000; i++) {
      const gx = (i * 79 + Math.floor(i / 11) * 19) % 512;
      const gy = (i * 131 + Math.floor(i / 7) * 29) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.06)' : 'rgba(255,250,232,0.08)';
      ctx.fillRect(gx, gy, 2 + (i % 3), 2 + (i % 3));
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(10, 10);
    return tex;
  }

  createRoadMaterial() {
    const cvs = document.createElement('canvas');
    cvs.width = 512;
    cvs.height = 512;
    const ctx = cvs.getContext('2d');

    ctx.fillStyle = '#272a30';
    ctx.fillRect(0, 0, 512, 512);

    // Dark tire wear lanes
    ctx.fillStyle = 'rgba(0,0,0,0.20)';
    ctx.fillRect(88, 0, 46, 512);
    ctx.fillRect(160, 0, 46, 512);
    ctx.fillRect(306, 0, 46, 512);
    ctx.fillRect(378, 0, 46, 512);

    // Asphalt grain
    for (let i = 0; i < 5500; i++) {
      const gx = (i * 97 + Math.floor(i / 9) * 17) % 512;
      const gy = (i * 193 + Math.floor(i / 6) * 13) % 512;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.085)';
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Raised concrete curb borders
    ctx.fillStyle = '#b9b2a4';
    ctx.fillRect(0, 0, 22, 512);
    ctx.fillRect(490, 0, 22, 512);

    // Crisp solid white outer lane lines
    ctx.fillStyle = '#f2f5f8';
    ctx.fillRect(32, 0, 10, 512);
    ctx.fillRect(470, 0, 10, 512);

    // Double yellow center line (GTA San Andreas boulevard style!)
    ctx.fillStyle = '#f5c242';
    ctx.fillRect(244, 0, 8, 512);
    ctx.fillRect(260, 0, 8, 512);

    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 8;

    return new THREE.MeshLambertMaterial({
      map: tex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
  }

  createIntersectionMaterial() {
    const cvs = document.createElement('canvas');
    cvs.width = 256;
    cvs.height = 256;
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = '#272a30';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect((i * 53) % 256, (i * 113) % 256, 2, 2);
    }
    // Crisp zebra crosswalks on all 4 sides
    ctx.fillStyle = 'rgba(244,246,248,0.88)';
    for (let k = 24; k < 232; k += 24) {
      ctx.fillRect(k, 8, 12, 24);
      ctx.fillRect(k, 224, 12, 24);
      ctx.fillRect(8, k, 24, 12);
      ctx.fillRect(224, k, 24, 12);
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.anisotropy = 4;
    return new THREE.MeshLambertMaterial({
      map: tex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
  }

  createSkyscraperMaterial(baseHex, litHex) {
    const cvs = document.createElement('canvas');
    cvs.width = 256;
    cvs.height = 512;
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 512);

    // Concrete horizontal floor bands + warm sunlit / lit office windows
    for (let y = 10; y < 504; y += 22) {
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(0, y - 3, 256, 3);
      for (let x = 10; x < 246; x += 24) {
        const lit = ((x * 7 + y * 13) % 10) > 4;
        ctx.fillStyle = lit ? litHex : 'rgba(18, 28, 42, 0.72)';
        ctx.fillRect(x, y, 16, 13);
      }
    }

    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    return new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.35,
      metalness: 0.35
    });
  }

  buildWaterPlane() {
    const geo = new THREE.PlaneGeometry(4200, 4200);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshStandardMaterial({
      color: '#1b7da8',
      roughness: 0.22,
      metalness: 0.45,
      transparent: true,
      opacity: 0.84
    });
    this.waterMesh = new THREE.Mesh(geo, mat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.group.add(this.waterMesh);
  }

  buildLandmarks() {
    const lm = new THREE.Group();

    // 1. Iconic Downtown Los Santos Maze Bank Tower (center skyline!)
    const mb = new THREE.Mesh(new THREE.CylinderGeometry(20, 24, 175, 16), this.buildingGlassMat);
    mb.position.set(-48, 87.5, 48);
    mb.castShadow = true;
    lm.add(mb);
    const mbCrown = new THREE.Mesh(new THREE.CylinderGeometry(16, 20, 14, 16), this.sidewalkMaterial);
    mbCrown.position.set(-48, 180, 48);
    lm.add(mbCrown);
    const mbPad = new THREE.Mesh(new THREE.CylinderGeometry(26, 28, 2, 16), this.sidewalkMaterial);
    mbPad.position.set(-48, 1.0, 48);
    lm.add(mbPad);

    // 2. Iconic VINEWOOD sign on Vinewood Hills overlooking Downtown!
    const signGroup = new THREE.Group();
    const letterMat = new THREE.MeshLambertMaterial({ color: '#f5f6f0' });
    const strutMat = new THREE.MeshLambertMaterial({ color: '#454b52' });
    const word = 'VINEWOOD';
    for (let i = 0; i < word.length; i++) {
      const lx = (i - 3.5) * 24;
      const lz = 440 + Math.sin(i * 0.4) * 14;
      const baseH = this.getBaseHeight(lx, lz);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(15, 22, 2.6), letterMat);
      panel.position.set(lx, baseH + 14, lz);
      signGroup.add(panel);
      // Support struts
      const sL = new THREE.Mesh(new THREE.BoxGeometry(1.2, 16, 1.2), strutMat);
      sL.position.set(lx - 5, baseH + 4, lz - 1.5);
      signGroup.add(sL);
      const sR = sL.clone();
      sR.position.x = lx + 5;
      signGroup.add(sR);
    }
    lm.add(signGroup);

    // 3. Santa Maria Beach Pier & Ferris Wheel (West Coastline)
    const pierDeck = new THREE.Mesh(
      new THREE.BoxGeometry(165, 1.4, 24),
      new THREE.MeshLambertMaterial({ color: '#9c7d59' })
    );
    pierDeck.position.set(-485, 2.8, 0);
    lm.add(pierDeck);

    // Pier pilings
    const pilingGeo = new THREE.CylinderGeometry(0.6, 0.7, 9, 8);
    const pilingMat = new THREE.MeshLambertMaterial({ color: '#5c4632' });
    for (let px = -560; px <= -410; px += 22) {
      for (const pz of [-9, 9]) {
        const p = new THREE.Mesh(pilingGeo, pilingMat);
        p.position.set(px, -1.2, pz);
        lm.add(p);
      }
    }

    // Giant Santa Maria Ferris Wheel!
    const wheel = new THREE.Mesh(
      new THREE.TorusGeometry(22, 1.1, 10, 28),
      new THREE.MeshBasicMaterial({ color: '#ffdf6b' })
    );
    wheel.position.set(-542, 27, 0);
    wheel.rotation.y = Math.PI / 2;
    lm.add(wheel);

    // 4. Los Santos International Airport (LSIA) wide speed runway (South)
    const runway = new THREE.Mesh(
      new THREE.BoxGeometry(620, 0.25, 42),
      new THREE.MeshLambertMaterial({ color: '#22262c' })
    );
    runway.position.set(0, 1.9, -460);
    lm.add(runway);
    const stripeMat = new THREE.MeshBasicMaterial({ color: '#f5f6f8' });
    for (let rx = -280; rx <= 280; rx += 32) {
      const s = new THREE.Mesh(new THREE.BoxGeometry(14, 0.28, 2.2), stripeMat);
      s.position.set(rx, 1.94, -460);
      lm.add(s);
    }

    // 5. Mount Chiliad towering peak (Southwest)
    const chiliad = new THREE.Mesh(
      new THREE.ConeGeometry(280, 128, 16),
      new THREE.MeshLambertMaterial({ color: '#5d6b52', flatShading: false })
    );
    chiliad.position.set(-1050, 62, -380);
    lm.add(chiliad);

    // 6. Iconic Red Suspension Bridge (Gant Bridge leading to San Fierro!)
    const bridgeDeck = new THREE.Mesh(
      new THREE.BoxGeometry(24, 2, 340),
      new THREE.MeshLambertMaterial({ color: '#2b2f36' })
    );
    bridgeDeck.position.set(-880, 18, 860);
    lm.add(bridgeDeck);
    const towerMat = new THREE.MeshLambertMaterial({ color: '#b53229' });
    for (const tz of [760, 960]) {
      const tL = new THREE.Mesh(new THREE.BoxGeometry(3.5, 86, 3.5), towerMat);
      tL.position.set(-891, 43, tz);
      lm.add(tL);
      const tR = tL.clone();
      tR.position.x = -869;
      lm.add(tR);
      const bar = new THREE.Mesh(new THREE.BoxGeometry(25, 3, 3), towerMat);
      bar.position.set(-880, 74, tz);
      lm.add(bar);
    }

    // 7. Las Venturas Glowing Pyramid Landmark (The Strip, Northeast!)
    const pyramid = new THREE.Mesh(
      new THREE.ConeGeometry(68, 72, 4),
      new THREE.MeshStandardMaterial({ color: '#1b1e24', roughness: 0.25, metalness: 0.55 })
    );
    pyramid.position.set(520, 38, 1080);
    pyramid.rotation.y = Math.PI / 4;
    lm.add(pyramid);
    const pyrBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(1.2, 4.5, 160, 10),
      new THREE.MeshBasicMaterial({ color: '#fff3a8', transparent: true, opacity: 0.35 })
    );
    pyrBeam.position.set(520, 148, 1080);
    lm.add(pyrBeam);

    // 3b. Santa Maria Pier boardwalk booths & warm lights
    const boothColors = ['#e63946', '#457b9d', '#f4a261', '#2a9d8f'];
    for (let i = 0; i < 6; i++) {
      const bx = -430 - i * 18;
      const booth = new THREE.Mesh(
        new THREE.BoxGeometry(9, 5.2, 6),
        new THREE.MeshLambertMaterial({ color: boothColors[i % boothColors.length] })
      );
      booth.position.set(bx, 6.1, i % 2 === 0 ? -7 : 7);
      lm.add(booth);
    }

    // 4b. Red radio tower & summit deck on top of Mount Chiliad
    const chiliadTop = new THREE.Mesh(
      new THREE.BoxGeometry(18, 1.5, 18),
      new THREE.MeshLambertMaterial({ color: '#7a5a3a' })
    );
    chiliadTop.position.set(-1050, 126, -380);
    lm.add(chiliadTop);
    const radioMast = new THREE.Mesh(
      new THREE.CylinderGeometry(0.45, 1.2, 42, 6),
      new THREE.MeshLambertMaterial({ color: '#d4332a' })
    );
    radioMast.position.set(-1050, 147, -380);
    lm.add(radioMast);

    // 7b. Las Venturas Strip glowing neon billboards & Egyptian Obelisk
    const neonColors = ['#ff2e88', '#00e5ff', '#ffdf38', '#22f078'];
    for (let i = 0; i < 8; i++) {
      const nx = 320 + (i % 2 === 0 ? -34 : 34);
      const nz = 760 + i * 68;
      const sign = new THREE.Mesh(
        new THREE.BoxGeometry(3, 18, 22),
        new THREE.MeshBasicMaterial({ color: neonColors[i % neonColors.length] })
      );
      sign.position.set(nx, 16, nz);
      lm.add(sign);
    }
    const obelisk = new THREE.Mesh(
      new THREE.CylinderGeometry(1.5, 4.5, 48, 4),
      new THREE.MeshLambertMaterial({ color: '#e0c692' })
    );
    obelisk.position.set(520, 26, 980);
    lm.add(obelisk);

    // 1b. Red aviation warning beacon on top of Maze Bank Tower
    const beacon = new THREE.Mesh(
      new THREE.SphereGeometry(2.2, 8, 8),
      new THREE.MeshBasicMaterial({ color: '#ff2222' })
    );
    beacon.position.set(-48, 190, 48);
    lm.add(beacon);

    this.group.add(lm);
  }

  clearChunks() {
    for (const chunk of this.chunks.values()) {
      this.disposeChunk(chunk);
    }
    this.chunks.clear();
  }

  disposeChunk(chunk) {
    this.group.remove(chunk.group);
    chunk.mesh.geometry.dispose();
    if (chunk.roadsGroup) {
      chunk.roadsGroup.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
    if (chunk.props) {
      chunk.props.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
  }

  getBiomeAt(x, z) {
    // Full 1:2 scale San Andreas-inspired island layout (approx -1600..1600m)
    if (Math.abs(x) > 1550 || Math.abs(z) > 1550) return 'ocean';
    if (z > 620 && x < -260) return 'san_fierro';
    if (z > 620 && x >= -260) return 'venturas';
    if (x < -640 && z <= 620 && z > -760) return 'chiliad';
    if (x < -340 && x >= -640 && z <= 620 && z > -560) return 'beach';
    if (z > 280 && z <= 620) return 'vinewood';
    if (z < -280 && x >= -640) return 'airport';
    if (x > 260 && z <= 620) return 'grove';
    return 'downtown';
  }

  getRoadWarpX() { return 0; }
  getRoadWarpZ() { return 0; }

  // Crisp, straight, realistic Los Santos avenue & boulevard grid!
  getRoadData(x, z) {
    const cellX = Math.round(x / ROAD_SPACING) * ROAD_SPACING;
    const cellZ = Math.round(z / ROAD_SPACING) * ROAD_SPACING;
    const dx = Math.abs(x - cellX);
    const dz = Math.abs(z - cellZ);
    const dist = Math.min(dx, dz);
    const isNS = dx < dz;
    const isIntersection = dx < ROAD_HALF_WIDTH + 2.5 && dz < ROAD_HALF_WIDTH + 2.5;
    return {
      dist,
      signedOffset: isNS ? x - cellX : z - cellZ,
      isNS,
      isIntersection,
      dx,
      dz,
      curvature: 0,
      nearestX: cellX,
      nearestZ: cellZ,
      alongCoord: isNS ? z : x
    };
  }

  getNearestRoadSpawn(x, z) {
    const r = this.getRoadData(x, z);
    const sx = r.isNS ? r.nearestX + 3.0 : x;
    const sz = r.isNS ? z : r.nearestZ + 3.0;
    const yaw = r.isNS ? 0 : Math.PI / 2;
    const info = this.getSurfaceInfo(sx, sz);
    return { x: sx, y: info.height + 0.5, z: sz, yaw };
  }

  getBaseHeight(x, z) {
    const biome = this.getBiomeAt(x, z);
    // Outer Pacific Ocean surrounding the entire island on all 4 sides
    const edgeDist = Math.max(Math.abs(x), Math.abs(z));
    if (edgeDist > 1420) {
      const drop = smoothstep(1420, 1580, edgeDist);
      return lerp(2.0, -8.0, drop);
    }
    // Las Venturas / Bone County desert (Northeast)
    if (biome === 'venturas') {
      return 2.0 + fbm2D(x * 0.0022, z * 0.0022, 3, this.seed + 31) * 9.5;
    }
    // San Fierro steep coastal hills (Northwest)
    if (biome === 'san_fierro') {
      return 2.8 + Math.abs(fbm2D(x * 0.003, z * 0.003, 3, this.seed + 47)) * 30;
    }
    // Mount Chiliad / Whetstone alpine peak (Southwest)
    if (biome === 'chiliad') {
      const d = Math.hypot(x + 1050, z + 380);
      const peak = Math.max(0, 1 - d / 440) * 140;
      return 2.2 + peak + fbm2D(x * 0.0035, z * 0.0035, 3, this.seed + 61) * 16;
    }
    // Santa Maria Beach slopes gently into the Pacific Ocean (west)
    if (x < -330 && x >= -640) {
      const coastT = smoothstep(-330, -490, x);
      return lerp(1.8, -5.0, coastT);
    }
    // Vinewood Hills rise steeply overlooking Downtown LS (north)
    if (z > 270) {
      const hillRise = smoothstep(270, 500, z) * 52;
      const ridge = fbm2D(x * 0.004, z * 0.004, 3, this.seed + 19) * 20;
      return 2.0 + hillRise + ridge;
    }
    // LSIA Airport flat tarmac apron (south)
    if (z < -260) {
      return 1.8;
    }
    // Flat urban Los Santos basin (Downtown + Grove Street)
    return 1.8 + fbm2D(x * 0.003, z * 0.003, 2, this.seed) * 0.6;
  }

  getRoadGradeHeight(x, z) {
    if (z > 270) return this.getBaseHeight(x, z);
    return 1.8;
  }

  getHeight(x, z) {
    const road = this.getRoadData(x, z);
    const baseH = this.getBaseHeight(x, z);
    const roadH = this.getRoadGradeHeight(x, z);
    if (x < -410) return baseH; // ocean past beach
    const blend = smoothstep(ROAD_HALF_WIDTH + SHOULDER_WIDTH + 1.5, ROAD_HALF_WIDTH + 16, road.dist);
    const depressed = roadH - (road.dist < ROAD_HALF_WIDTH + 1.0 ? 0.16 : 0.02);
    return lerp(depressed, baseH, blend);
  }

  getSurfaceInfo(x, z) {
    const eps = 1.0;
    const road = this.getRoadData(x, z);
    const biome = this.getBiomeAt(x, z);

    // Flat LSIA runway override
    const onRunway = Math.abs(x) < 310 && Math.abs(z + 460) < 21;
    const onAsphalt = onRunway || (road.dist <= ROAD_HALF_WIDTH && x > -410);

    const roadTopY = onRunway
      ? 2.02
      : road.isIntersection
        ? this.getRoadGradeHeight(x, z) + 0.18
        : this.getRoadGradeHeight(x, z) + (road.isNS ? 0.14 : 0.15);

    const h = onAsphalt ? roadTopY : this.getHeight(x, z);
    const hx = onAsphalt
      ? (onRunway ? 2.02 : this.getRoadGradeHeight(x + eps, z) + (road.isNS ? 0.14 : 0.15))
      : this.getHeight(x + eps, z);
    const hz = onAsphalt
      ? (onRunway ? 2.02 : this.getRoadGradeHeight(x, z + eps) + (road.isNS ? 0.14 : 0.15))
      : this.getHeight(x, z + eps);

    const normal = new THREE.Vector3(h - hx, eps, h - hz).normalize();
    let surface = 'grass';
    if (onAsphalt) surface = 'asphalt';
    else if (road.dist <= ROAD_HALF_WIDTH + SHOULDER_WIDTH && x > -410) surface = 'curb';
    else if (h <= WATER_LEVEL + 0.15) surface = 'water';
    else if (biome === 'beach') surface = 'sand';
    else if (biome === 'downtown') surface = 'curb';

    return { height: h, normal, surface, road, biome };
  }

  update(playerX, playerZ) {
    const drawDist = clamp(Math.round(this.settings.drawDistance || 4), 2, 5);
    const cx = Math.floor(playerX / CHUNK_SIZE);
    const cz = Math.floor(playerZ / CHUNK_SIZE);

    this.waterMesh.position.x = playerX;
    this.waterMesh.position.z = playerZ;

    const needed = new Set();
    for (let dx = -drawDist; dx <= drawDist; dx++) {
      for (let dz = -drawDist; dz <= drawDist; dz++) {
        if (dx * dx + dz * dz > (drawDist + 0.55) * (drawDist + 0.55)) continue;
        const key = `${cx + dx},${cz + dz}`;
        needed.add(key);
        if (!this.chunks.has(key)) {
          const chunk = this.createChunk(cx + dx, cz + dz);
          this.chunks.set(key, chunk);
          this.group.add(chunk.group);
        }
      }
    }

    for (const [key, chunk] of this.chunks.entries()) {
      if (!needed.has(key)) {
        this.disposeChunk(chunk);
        this.chunks.delete(key);
      }
    }
  }

  createChunk(cx, cz) {
    const group = new THREE.Group();
    const startX = cx * CHUNK_SIZE;
    const startZ = cz * CHUNK_SIZE;

    // High-polygon smooth terrain grid (48x48 per chunk!)
    const segs = 44;
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = startX + CHUNK_SIZE / 2 + lx;
      const wz = startZ + CHUNK_SIZE / 2 + lz;
      const h = this.getHeight(wx, wz);
      pos.setY(i, h);

      const biome = this.getBiomeAt(wx, wz);
      if (biome === 'venturas') {
        this.tmpColor.set('#d9b578'); // Bone County golden desert sand
      } else if (biome === 'san_fierro') {
        this.tmpColor.set('#7a877d'); // misty San Fierro coastal hills
      } else if (biome === 'chiliad') {
        const t = clamp((h - 10) / 70, 0, 1);
        this.tmpColor.set('#4c753d').lerp(new THREE.Color('#7a7d78'), t);
      } else if (wx < -335) {
        this.tmpColor.set('#e2c994'); // golden Santa Maria sand
      } else if (biome === 'vinewood') {
        const t = clamp((h - 4) / 40, 0, 1);
        this.tmpColor.set('#4f7c3c').lerp(new THREE.Color('#748f48'), t);
      } else if (biome === 'downtown') {
        this.tmpColor.set('#8f8b80'); // urban concrete blocks
      } else if (biome === 'airport') {
        this.tmpColor.set('#696e73'); // tarmac apron
      } else {
        this.tmpColor.set('#5e8545'); // Grove Street lawns
      }

      colors[i * 3] = this.tmpColor.r;
      colors[i * 3 + 1] = this.tmpColor.g;
      colors[i * 3 + 2] = this.tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.terrainMaterial);
    mesh.position.set(startX + CHUNK_SIZE / 2, 0, startZ + CHUNK_SIZE / 2);
    mesh.receiveShadow = true;
    group.add(mesh);

    const roadsGroup = this.createChunkRoads(startX, startZ);
    group.add(roadsGroup);

    const props = this.createLosSantosProps(cx, cz, startX, startZ);
    group.add(props);

    return { group, mesh, roadsGroup, props };
  }

  createChunkRoads(startX, startZ) {
    const rGroup = new THREE.Group();
    const endX = startX + CHUNK_SIZE;
    const endZ = startZ + CHUNK_SIZE;
    if (endX < -390) return rGroup;

    const step = 10;
    const uvScale = 0.04;

    const minKX = Math.floor(startX / ROAD_SPACING);
    const maxKX = Math.ceil(endX / ROAD_SPACING);
    const minKZ = Math.floor(startZ / ROAD_SPACING);
    const maxKZ = Math.ceil(endZ / ROAD_SPACING);

    const nsXs = [];
    for (let k = minKX; k <= maxKX; k++) {
      const rx = k * ROAD_SPACING;
      if (rx < -390 || rx < startX - ROAD_HALF_WIDTH || rx > endX + ROAD_HALF_WIDTH) continue;
      nsXs.push(rx);
      const pts = [];
      for (let z = startZ; z <= endZ + 0.1; z += step) {
        const zz = Math.min(z, endZ);
        pts.push({ x: rx, z: zz, y: this.getRoadGradeHeight(rx, zz) + 0.14 });
      }
      if (pts.length >= 2) {
        rGroup.add(this.buildRibbonMesh(pts, true, uvScale));
        this.addRoadLamps(rGroup, pts, true);
      }
    }

    const ewZs = [];
    for (let k = minKZ; k <= maxKZ; k++) {
      const rz = k * ROAD_SPACING;
      if (rz < startZ - ROAD_HALF_WIDTH || rz > endZ + ROAD_HALF_WIDTH) continue;
      ewZs.push(rz);
      const pts = [];
      for (let x = Math.max(startX, -390); x <= endX + 0.1; x += step) {
        const xx = Math.min(x, endX);
        pts.push({ x: xx, z: rz, y: this.getRoadGradeHeight(xx, rz) + 0.15 });
      }
      if (pts.length >= 2) {
        rGroup.add(this.buildRibbonMesh(pts, false, uvScale));
        this.addRoadLamps(rGroup, pts, false);
      }
    }

    for (const ix of nsXs) {
      for (const iz of ewZs) {
        const padSize = ROAD_HALF_WIDTH * 2.15;
        const padGeo = new THREE.PlaneGeometry(padSize, padSize);
        padGeo.rotateX(-Math.PI / 2);
        const padMesh = new THREE.Mesh(padGeo, this.intersectionMaterial);
        padMesh.position.set(ix, this.getRoadGradeHeight(ix, iz) + 0.18, iz);
        padMesh.receiveShadow = true;
        rGroup.add(padMesh);
      }
    }

    return rGroup;
  }

  buildRibbonMesh(pts, isNS, uvScale) {
    const count = pts.length;
    const positions = new Float32Array(count * 2 * 3);
    const uvs = new Float32Array(count * 2 * 2);
    const indices = [];

    for (let i = 0; i < count; i++) {
      const p = pts[i];
      const prev = pts[Math.max(0, i - 1)];
      const next = pts[Math.min(count - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const len = Math.hypot(tx, tz) || 1;
      tx /= len;
      tz /= len;
      const nx = -tz;
      const nz = tx;

      const vIdx = i * 2;
      positions[vIdx * 3] = p.x - nx * ROAD_HALF_WIDTH;
      positions[vIdx * 3 + 1] = p.y;
      positions[vIdx * 3 + 2] = p.z - nz * ROAD_HALF_WIDTH;

      positions[(vIdx + 1) * 3] = p.x + nx * ROAD_HALF_WIDTH;
      positions[(vIdx + 1) * 3 + 1] = p.y;
      positions[(vIdx + 1) * 3 + 2] = p.z + nz * ROAD_HALF_WIDTH;

      const along = isNS ? p.z : p.x;
      uvs[vIdx * 2] = 0;
      uvs[vIdx * 2 + 1] = along * uvScale;
      uvs[(vIdx + 1) * 2] = 1;
      uvs[(vIdx + 1) * 2 + 1] = along * uvScale;

      if (i < count - 1) {
        const a = vIdx, b = vIdx + 1, c = vIdx + 2, d = vIdx + 3;
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.roadMaterial);
    mesh.receiveShadow = true;
    return mesh;
  }

  addRoadLamps(rGroup, pts, isNS) {
    for (let i = 2; i < pts.length - 1; i += 4) {
      const p = pts[i];
      const side = (Math.floor((isNS ? p.z : p.x) / 40) % 2 === 0) ? 1 : -1;
      const offset = ROAD_HALF_WIDTH + 1.8;
      const lx = isNS ? p.x + side * offset : p.x;
      const lz = isNS ? p.z : p.z + side * offset;

      const pole = new THREE.Mesh(this.lampPoleGeo, this.lampPoleMat);
      pole.position.set(lx, p.y + 3.5, lz);
      rGroup.add(pole);

      const arm = new THREE.Mesh(this.lampArmGeo, this.lampPoleMat);
      arm.position.set(isNS ? lx - side * 0.9 : lx, p.y + 7.0, isNS ? lz : lz - side * 0.9);
      if (!isNS) arm.rotation.y = Math.PI / 2;
      rGroup.add(arm);

      const bulb = new THREE.Mesh(this.lampBulbGeo, this.lampBulbMat);
      bulb.position.set(isNS ? lx - side * 1.6 : lx, p.y + 6.9, isNS ? lz : lz - side * 1.6);
      if (!isNS) bulb.rotation.y = Math.PI / 2;
      rGroup.add(bulb);
    }
  }

  // Build authentic GTA San Andreas city blocks, skyscrapers, houses & palm trees!
  createLosSantosProps(cx, cz, startX, startZ) {
    const props = new THREE.Group();
    const midX = startX + CHUNK_SIZE / 2;
    const midZ = startZ + CHUNK_SIZE / 2;
    const biome = this.getBiomeAt(midX, midZ);

    // Avoid blocking Maze Bank plaza or LSIA runway
    if (biome === 'airport') return props;

    if (biome === 'downtown' || biome === 'san_fierro' || biome === 'venturas') {
      // Dense Los Santos skyline blocks in each quadrant
      const offsets = [
        [36, 36], [116, 36], [36, 116], [116, 116],
        [76, 36], [36, 76], [116, 76], [76, 116]
      ];
      for (let i = 0; i < offsets.length; i++) {
        const bx = startX + offsets[i][0];
        const bz = startZ + offsets[i][1];
        if (Math.hypot(bx + 48, bz - 48) < 42) continue; // Maze Bank Tower plaza
        if (this.getRoadData(bx, bz).dist < ROAD_HALF_WIDTH + 14) continue;

        const r = hash2D(cx * 17 + i, cz * 31, this.seed + 5);
        const w = 18 + r * 18;
        const d = 18 + hash2D(cx, cz + i, this.seed + 9) * 18;
        const h = 28 + Math.pow(hash2D(i, cx * 7 + cz, this.seed + 13), 1.4) * 95;
        const mat = i % 3 === 0 ? this.buildingGlassMat : i % 3 === 1 ? this.buildingWindowMat : this.buildingConcreteMat;

        const bldg = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
        bldg.position.set(bx, 1.8 + h / 2, bz);
        bldg.castShadow = true;
        bldg.receiveShadow = true;
        props.add(bldg);

        // Rooftop AC penthouse unit + aviation beacon on tallest towers
        const roof = new THREE.Mesh(new THREE.BoxGeometry(w * 0.45, 3.2, d * 0.45), this.sidewalkMaterial);
        roof.position.set(bx, 1.8 + h + 1.6, bz);
        props.add(roof);
        if (h > 80) {
          const light = new THREE.Mesh(
            new THREE.SphereGeometry(0.9, 6, 6),
            new THREE.MeshBasicMaterial({ color: '#ff2b2b' })
          );
          light.position.set(bx, 1.8 + h + 4.2, bz);
          props.add(light);
        }
      }

      // Boulevard palm trees along downtown corners
      for (let p = 0; p < 12; p++) {
        const px = startX + 12 + hash2D(p, cx, this.seed + 44) * (CHUNK_SIZE - 24);
        const pz = startZ + 12 + hash2D(cz, p, this.seed + 55) * (CHUNK_SIZE - 24);
        if (this.getRoadData(px, pz).dist < ROAD_HALF_WIDTH + 4 || this.getRoadData(px, pz).dist > ROAD_HALF_WIDTH + 12) continue;
        props.add(this.makePalmTree(px, 1.8, pz, 1.0 + (p % 3) * 0.14));
      }
      return props;
    }

    if (biome === 'grove') {
      // Cozy Ganton / Grove Street residential stucco houses & lawns
      for (let i = 0; i < 6; i++) {
        const hx = startX + 26 + (i % 3) * 48;
        const hz = startZ + 32 + Math.floor(i / 3) * 76;
        if (this.getRoadData(hx, hz).dist < ROAD_HALF_WIDTH + 14) continue;
        const hMesh = new THREE.Mesh(
          new THREE.BoxGeometry(16, 6.2, 12),
          this.houseWallMats[i % this.houseWallMats.length]
        );
        hMesh.position.set(hx, 4.9, hz);
        hMesh.castShadow = true;
        props.add(hMesh);
        const roof = new THREE.Mesh(
          new THREE.ConeGeometry(12.2, 4.2, 4),
          this.roofMats[i % this.roofMats.length]
        );
        roof.position.set(hx, 10.1, hz);
        roof.rotation.y = Math.PI / 4;
        props.add(roof);
        props.add(this.makePalmTree(hx + 11, 1.8, hz + 5, 0.95));
      }
      return props;
    }

    if (biome === 'beach') {
      // Santa Maria Beach palms along shoreline
      for (let i = 0; i < 14; i++) {
        const px = startX + hash2D(cx + i, cz, this.seed + 71) * CHUNK_SIZE;
        const pz = startZ + hash2D(cx, cz + i, this.seed + 83) * CHUNK_SIZE;
        const h = this.getHeight(px, pz);
        if (h < WATER_LEVEL + 1.0) continue;
        if (this.getRoadData(px, pz).dist < ROAD_HALF_WIDTH + 6) continue;
        props.add(this.makePalmTree(px, h, pz, 1.15));
      }
      return props;
    }

    // Vinewood Hills trees & occasional hillside mansions
    for (let i = 0; i < 20; i++) {
      const tx = startX + hash2D(cx * 5 + i, cz, this.seed + 91) * CHUNK_SIZE;
      const tz = startZ + hash2D(cx, cz * 5 + i, this.seed + 97) * CHUNK_SIZE;
      if (this.getRoadData(tx, tz).dist < ROAD_HALF_WIDTH + 7) continue;
      const th = this.getHeight(tx, tz);
      props.add(i % 4 === 0 ? this.makePalmTree(tx, th, tz, 1.05) : this.makeOakTree(tx, th, tz));
    }

    return props;
  }

  makePalmTree(x, y, z, scale = 1.0) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const h = 11.5 * scale;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.22 * scale, 0.44 * scale, h, 8), this.palmTrunkMat);
    trunk.position.y = h / 2;
    trunk.rotation.z = 0.08;
    g.add(trunk);

    const crownY = h - 0.3;
    const crownX = -0.45 * scale;
    for (let i = 0; i < 7; i++) {
      const angle = (i / 7) * Math.PI * 2;
      const frond = new THREE.Mesh(new THREE.BoxGeometry(0.85 * scale, 0.14 * scale, 4.8 * scale), this.palmLeafMat);
      frond.position.set(crownX + Math.sin(angle) * 2.1 * scale, crownY - 0.3, Math.cos(angle) * 2.1 * scale);
      frond.rotation.y = angle;
      frond.rotation.x = 0.38;
      g.add(frond);
    }
    return g;
  }

  makeOakTree(x, y, z) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.55, 5.2, 8), this.treeTrunkMat);
    trunk.position.y = 2.6;
    g.add(trunk);
    const c1 = new THREE.Mesh(new THREE.IcosahedronGeometry(3.4, 1), this.treeLeafMat);
    c1.position.y = 6.6;
    g.add(c1);
    const c2 = new THREE.Mesh(new THREE.IcosahedronGeometry(2.5, 1), this.treeLeafMat);
    c2.position.set(1.4, 8.2, 0.6);
    g.add(c2);
    return g;
  }
}
