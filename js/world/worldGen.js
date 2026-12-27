import * as THREE from 'three';
import { fbm2D, hash2D, hashString, lerp, smoothstep, clamp } from '../utils/noise.js';

export const CHUNK_SIZE = 160;
const ROAD_SPACING = 320;
const ROAD_HALF_WIDTH = 7.2;
const CURB_WIDTH = 1.6;
const WATER_LEVEL = -1.8;

const BIOME_PALETTES = {
  alpine: {
    grassLow: new THREE.Color('#4f7d43'),
    grassHigh: new THREE.Color('#6a9152'),
    rock: new THREE.Color('#6b727a'),
    snow: new THREE.Color('#e8eef4'),
    sand: new THREE.Color('#c2b28b'),
    treePrimary: '#244d31',
    treeSecondary: '#2f613d',
    treeTrunk: '#523a28',
    water: '#23668e'
  },
  desert: {
    grassLow: new THREE.Color('#cfa365'),
    grassHigh: new THREE.Color('#d9b37a'),
    rock: new THREE.Color('#9c6b49'),
    snow: new THREE.Color('#b88962'),
    sand: new THREE.Color('#e2c388'),
    treePrimary: '#4d6b3c',
    treeSecondary: '#5f7d47',
    treeTrunk: '#6b4c35',
    water: '#2f7f8c'
  },
  coastal: {
    grassLow: new THREE.Color('#5a924a'),
    grassHigh: new THREE.Color('#7aa85a'),
    rock: new THREE.Color('#7c8287'),
    snow: new THREE.Color('#dfe6ec'),
    sand: new THREE.Color('#e5d2a4'),
    treePrimary: '#2e6f40',
    treeSecondary: '#40874f',
    treeTrunk: '#694a34',
    water: '#1e7ba8'
  },
  sakura: {
    grassLow: new THREE.Color('#5c8a4c'),
    grassHigh: new THREE.Color('#7ea862'),
    rock: new THREE.Color('#73737c'),
    snow: new THREE.Color('#f4edf2'),
    sand: new THREE.Color('#d8c8aa'),
    treePrimary: '#f29cb8',
    treeSecondary: '#ffbdd2',
    treeTrunk: '#4d3530',
    water: '#36759c'
  }
};

export class OpenWorldGenerator {
  constructor(settings) {
    this.settings = settings;
    this.seed = hashString(String(settings.seed || 'MONZA-88'));
    this.s1 = (this.seed % 1000) * 0.017;
    this.s2 = ((this.seed >> 5) % 1000) * 0.013;
    this.s3 = ((this.seed >> 9) % 1000) * 0.019;
    this.s4 = ((this.seed >> 13) % 1000) * 0.011;

    this.chunks = new Map();
    this.group = new THREE.Group();
    this.tmpColor = new THREE.Color();
    this.asphaltColor = new THREE.Color('#272b33');
    this.asphaltAltColor = new THREE.Color('#2d323b');
    this.lineColor = new THREE.Color('#e9edf2');
    this.centerLineColor = new THREE.Color('#f2c94c');
    this.curbRed = new THREE.Color('#d92638');
    this.curbWhite = new THREE.Color('#f2f4f7');

    this.terrainMaterial = new THREE.MeshLambertMaterial({
      vertexColors: true,
      flatShading: true
    });

    this.waterMesh = null;
    this.buildWaterPlane();
  }

  setSeed(seedStr) {
    this.seed = hashString(String(seedStr || 'MONZA-88'));
    this.s1 = (this.seed % 1000) * 0.017;
    this.s2 = ((this.seed >> 5) % 1000) * 0.013;
    this.s3 = ((this.seed >> 9) % 1000) * 0.019;
    this.s4 = ((this.seed >> 13) % 1000) * 0.011;
    this.clearChunks();
  }

  buildWaterPlane() {
    const geo = new THREE.PlaneGeometry(3600, 3600);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshLambertMaterial({
      color: '#1e7ba8',
      transparent: true,
      opacity: 0.78
    });
    this.waterMesh = new THREE.Mesh(geo, mat);
    this.waterMesh.position.y = WATER_LEVEL;
    this.group.add(this.waterMesh);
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
    if (chunk.props) {
      chunk.props.traverse((obj) => {
        if (obj.geometry) obj.geometry.dispose();
      });
    }
  }

  getBiomeAt(x, z) {
    if (this.settings.biome && this.settings.biome !== 'mixed') {
      return this.settings.biome;
    }
    const n = fbm2D(x * 0.00055, z * 0.00055, 2, this.seed + 505);
    if (n < -0.28) return 'desert';
    if (n < -0.02) return 'coastal';
    if (n < 0.25) return 'alpine';
    return 'sakura';
  }

  getPalette(biome) {
    return BIOME_PALETTES[biome] || BIOME_PALETTES.alpine;
  }

  // Domain-warped grid of endless winding roads
  getRoadWarpX(z) {
    return Math.sin(z * 0.0044 + this.s1) * 52 + Math.sin(z * 0.0105 + this.s2) * 18;
  }

  getRoadWarpZ(x) {
    return Math.sin(x * 0.0044 + this.s3) * 52 + Math.sin(x * 0.0105 + this.s4) * 18;
  }

  getRoadData(x, z) {
    const wx = x + this.getRoadWarpX(z);
    const wz = z + this.getRoadWarpZ(x);

    const cellX = Math.round(wx / ROAD_SPACING) * ROAD_SPACING;
    const cellZ = Math.round(wz / ROAD_SPACING) * ROAD_SPACING;

    const dx = Math.abs(wx - cellX);
    const dz = Math.abs(wz - cellZ);

    const dist = Math.min(dx, dz);
    const isNS = dx < dz;
    const isIntersection = dx < ROAD_HALF_WIDTH + 2.5 && dz < ROAD_HALF_WIDTH + 2.5;
    const signedOffset = isNS ? wx - cellX : wz - cellZ;

    // Approximate curvature for apex curbs
    const curvature = isNS
      ? Math.abs(Math.sin(z * 0.0044 + this.s1) * 0.5 + Math.sin(z * 0.0105 + this.s2) * 0.5)
      : Math.abs(Math.sin(x * 0.0044 + this.s3) * 0.5 + Math.sin(x * 0.0105 + this.s4) * 0.5);

    return {
      dist,
      signedOffset,
      isNS,
      isIntersection,
      dx,
      dz,
      curvature,
      nearestX: cellX - this.getRoadWarpX(z),
      nearestZ: cellZ - this.getRoadWarpZ(x),
      alongCoord: isNS ? z : x
    };
  }

  getNearestRoadSpawn(x, z) {
    const r = this.getRoadData(x, z);
    let sx = x;
    let sz = z;
    let yaw = 0;

    if (r.isNS) {
      sx = r.nearestX + 2.5; // right lane
      sz = z;
      const eps = 2;
      const dx = (-(this.getRoadWarpX(z + eps) - this.getRoadWarpX(z - eps)));
      yaw = Math.atan2(dx, eps * 2);
    } else {
      sx = x;
      sz = r.nearestZ + 2.5;
      const eps = 2;
      const dz = (-(this.getRoadWarpZ(x + eps) - this.getRoadWarpZ(x - eps)));
      yaw = Math.atan2(eps * 2, dz);
    }
    const info = this.getSurfaceInfo(sx, sz);
    return { x: sx, y: info.height + 0.75, z: sz, yaw };
  }

  getBaseHeight(x, z) {
    const biome = this.getBiomeAt(x, z);
    const broad = fbm2D(x * 0.0018, z * 0.0018, 3, this.seed + 11);
    const detail = fbm2D(x * 0.007, z * 0.007, 2, this.seed + 77);
    const ridge = 1 - Math.abs(fbm2D(x * 0.0012, z * 0.0012, 2, this.seed + 233));

    if (biome === 'desert') {
      return broad * 10 + detail * 2.2 + Math.pow(ridge, 2) * 8;
    }
    if (biome === 'coastal') {
      return broad * 11 + detail * 1.8 - 1.2;
    }
    if (biome === 'sakura') {
      return broad * 15 + detail * 2.5 + 1.5;
    }
    // Alpine
    return broad * 20 + detail * 2.8 + Math.pow(ridge, 2.2) * 18 + 2.0;
  }

  // Smooth lower-frequency height used to grade highways naturally across hills
  getRoadGradeHeight(x, z) {
    const broad = fbm2D(x * 0.0014, z * 0.0014, 2, this.seed + 11);
    return Math.max(WATER_LEVEL + 1.6, broad * 11 + 2.2);
  }

  getHeight(x, z) {
    const road = this.getRoadData(x, z);
    const baseH = this.getBaseHeight(x, z);
    const roadH = this.getRoadGradeHeight(x, z);

    // Flatten road corridor smoothly into the terrain
    const blend = smoothstep(ROAD_HALF_WIDTH + CURB_WIDTH + 1.5, ROAD_HALF_WIDTH + 19, road.dist);
    return lerp(roadH, baseH, blend);
  }

  getSurfaceInfo(x, z) {
    const eps = 1.0;
    const h = this.getHeight(x, z);
    const hx = this.getHeight(x + eps, z);
    const hz = this.getHeight(x, z + eps);

    const normal = new THREE.Vector3(h - hx, eps, h - hz).normalize();
    const road = this.getRoadData(x, z);
    const biome = this.getBiomeAt(x, z);

    let surface = 'grass';
    if (road.dist <= ROAD_HALF_WIDTH) {
      surface = 'asphalt';
    } else if (road.dist <= ROAD_HALF_WIDTH + CURB_WIDTH && road.curvature > 0.55 && !road.isIntersection) {
      surface = 'curb';
    } else if (h <= WATER_LEVEL + 0.15) {
      surface = 'water';
    } else if (biome === 'desert' || h < WATER_LEVEL + 1.4) {
      surface = 'sand';
    } else if (biome === 'alpine' && h > 19) {
      surface = 'snow';
    }

    return { height: h, normal, surface, road, biome };
  }

  update(playerX, playerZ) {
    const drawDist = clamp(Math.round(this.settings.drawDistance || 3), 2, 5);
    const cx = Math.floor(playerX / CHUNK_SIZE);
    const cz = Math.floor(playerZ / CHUNK_SIZE);

    // Move water plane with player for infinite ocean
    this.waterMesh.position.x = playerX;
    this.waterMesh.position.z = playerZ;
    const currentBiome = this.getBiomeAt(playerX, playerZ);
    this.waterMesh.material.color.set(this.getPalette(currentBiome).water);

    const needed = new Set();
    for (let dx = -drawDist; dx <= drawDist; dx++) {
      for (let dz = -drawDist; dz <= drawDist; dz++) {
        if (dx * dx + dz * dz > (drawDist + 0.45) * (drawDist + 0.45)) continue;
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

    const segs = this.settings.qualityPreset === 'ultra_low' ? 18 : this.settings.qualityPreset === 'low' ? 22 : 28;
    const geo = new THREE.PlaneGeometry(CHUNK_SIZE, CHUNK_SIZE, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = startX + CHUNK_SIZE / 2 + lx;
      const wz = startZ + CHUNK_SIZE / 2 + lz;

      const road = this.getRoadData(wx, wz);
      const biome = this.getBiomeAt(wx, wz);
      const pal = this.getPalette(biome);
      const h = this.getHeight(wx, wz);

      pos.setY(i, h);

      // Compute vertex color
      if (road.dist <= ROAD_HALF_WIDTH) {
        const dash = Math.floor(Math.abs(road.alongCoord) / 9) % 2 === 0;
        const isEdge = Math.abs(Math.abs(road.signedOffset) - (ROAD_HALF_WIDTH - 0.55)) < 0.7;
        const isCenter = Math.abs(road.signedOffset) < 0.65 && dash && !road.isIntersection;
        if (isCenter) {
          this.tmpColor.copy(this.centerLineColor);
        } else if (isEdge && !road.isIntersection) {
          this.tmpColor.copy(this.lineColor);
        } else {
          const grain = hash2D(Math.floor(wx * 0.5), Math.floor(wz * 0.5), this.seed) > 0.5;
          this.tmpColor.copy(grain ? this.asphaltColor : this.asphaltAltColor);
        }
      } else if (road.dist <= ROAD_HALF_WIDTH + CURB_WIDTH && road.curvature > 0.55 && !road.isIntersection) {
        const stripe = Math.floor(Math.abs(road.alongCoord) / 3.5) % 2 === 0;
        this.tmpColor.copy(stripe ? this.curbRed : this.curbWhite);
      } else if (h < WATER_LEVEL + 1.4) {
        this.tmpColor.copy(pal.sand);
      } else if (h > 20 && biome === 'alpine') {
        this.tmpColor.copy(pal.snow);
      } else if (h > 13.5 && biome === 'alpine') {
        this.tmpColor.copy(pal.rock);
      } else {
        const t = clamp((h - 1) / 14, 0, 1);
        this.tmpColor.copy(pal.grassLow).lerp(pal.grassHigh, t);
        const tint = (hash2D(Math.floor(wx * 0.1), Math.floor(wz * 0.1), this.seed + 3) - 0.5) * 0.08;
        this.tmpColor.offsetHSL(0, 0, tint);
      }

      colors[i * 3] = this.tmpColor.r;
      colors[i * 3 + 1] = this.tmpColor.g;
      colors[i * 3 + 2] = this.tmpColor.b;
    }

    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.terrainMaterial);
    mesh.position.set(startX + CHUNK_SIZE / 2, 0, startZ + CHUNK_SIZE / 2);
    mesh.receiveShadow = this.settings.shadows;
    group.add(mesh);

    // Lightweight instanced foliage & rocks
    const props = this.createChunkProps(cx, cz, startX, startZ);
    group.add(props);

    return { group, mesh, props };
  }

  createChunkProps(cx, cz, startX, startZ) {
    const propsGroup = new THREE.Group();
    const density = clamp(this.settings.foliageDensity ?? 0.7, 0, 1);
    if (density <= 0.02) return propsGroup;

    const maxAttempts = Math.floor(28 * density);
    const biome = this.getBiomeAt(startX + CHUNK_SIZE / 2, startZ + CHUNK_SIZE / 2);
    const pal = this.getPalette(biome);

    const treeMatrices = [];
    const crownMatrices = [];
    const rockMatrices = [];
    const dummy = new THREE.Object3D();

    for (let i = 0; i < maxAttempts; i++) {
      const rx = hash2D(cx * 31 + i, cz * 17, this.seed + 101);
      const rz = hash2D(cx * 13, cz * 29 + i, this.seed + 202);
      const wx = startX + rx * CHUNK_SIZE;
      const wz = startZ + rz * CHUNK_SIZE;

      const road = this.getRoadData(wx, wz);
      if (road.dist < ROAD_HALF_WIDTH + 6.5) continue;

      const h = this.getHeight(wx, wz);
      if (h < WATER_LEVEL + 1.0) continue;

      const kind = hash2D(cx * 7 + i, cz * 11 + i, this.seed + 303);
      if (kind < 0.78 && biome !== 'desert') {
        const s = 0.75 + hash2D(i, cx + cz, this.seed + 404) * 0.9;
        dummy.position.set(wx, h + 1.4 * s, wz);
        dummy.rotation.set(0, rx * Math.PI * 2, 0);
        dummy.scale.set(s, s, s);
        dummy.updateMatrix();
        treeMatrices.push(dummy.matrix.clone());

        dummy.position.set(wx, h + 4.3 * s, wz);
        dummy.scale.set(s, s * (biome === 'sakura' ? 0.85 : 1.15), s);
        dummy.updateMatrix();
        crownMatrices.push(dummy.matrix.clone());
      } else if (kind > 0.82 || biome === 'desert') {
        const rs = 0.7 + kind * 1.6;
        dummy.position.set(wx, h + rs * 0.35, wz);
        dummy.rotation.set(rx * 2, rz * 3, 0);
        dummy.scale.set(rs * 1.2, rs * 0.75, rs);
        dummy.updateMatrix();
        rockMatrices.push(dummy.matrix.clone());
      }
    }

    if (treeMatrices.length > 0) {
      const trunkGeo = new THREE.CylinderGeometry(0.28, 0.42, 3.0, 5);
      const trunkMat = new THREE.MeshLambertMaterial({ color: pal.treeTrunk });
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeMatrices.length);
      treeMatrices.forEach((m, i) => trunkInst.setMatrixAt(i, m));
      trunkInst.instanceMatrix.needsUpdate = true;
      propsGroup.add(trunkInst);

      const crownGeo =
        biome === 'sakura'
          ? new THREE.DodecahedronGeometry(2.5, 0)
          : new THREE.ConeGeometry(2.2, 5.2, 6);
      const crownMat = new THREE.MeshLambertMaterial({ color: pal.treePrimary, flatShading: true });
      const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, crownMatrices.length);
      crownMatrices.forEach((m, i) => crownInst.setMatrixAt(i, m));
      crownInst.instanceMatrix.needsUpdate = true;
      crownInst.castShadow = this.settings.shadows;
      propsGroup.add(crownInst);
    }

    if (rockMatrices.length > 0) {
      const rockGeo = new THREE.DodecahedronGeometry(1.1, 0);
      const rockMat = new THREE.MeshLambertMaterial({ color: pal.rock, flatShading: true });
      const rockInst = new THREE.InstancedMesh(rockGeo, rockMat, rockMatrices.length);
      rockMatrices.forEach((m, i) => rockInst.setMatrixAt(i, m));
      rockInst.instanceMatrix.needsUpdate = true;
      propsGroup.add(rockInst);
    }

    return propsGroup;
  }
}
