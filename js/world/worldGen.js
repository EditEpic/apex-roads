import * as THREE from 'three';
import { fbm2D, hash2D, hashString, lerp, smoothstep, clamp } from '../utils/noise.js';

export const CHUNK_SIZE = 160;
const ROAD_SPACING = 320;
const ROAD_HALF_WIDTH = 7.5;
const SHOULDER_WIDTH = 2.8;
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
      flatShading: false,
      map: this.createTerrainDetailTexture()
    });

    // Crisp shared procedural road texture (tiny 256x256, zero external assets, fast on low-end GPUs)
    this.roadMaterial = this.createRoadMaterial();
    this.intersectionMaterial = this.createIntersectionMaterial();

    this.waterMesh = null;
    this.buildWaterPlane();
  }

  createTerrainDetailTexture() {
    const cvs = document.createElement('canvas');
    cvs.width = 256;
    cvs.height = 256;
    const ctx = cvs.getContext('2d');
    // Neutral light base so vertex colors shine cleanly through
    ctx.fillStyle = '#ecece6';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 3200; i++) {
      const gx = (i * 59 + Math.floor(i / 7) * 13) % 256;
      const gy = (i * 97 + Math.floor(i / 5) * 23) % 256;
      const s = 1 + (i % 3);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.065)' : 'rgba(255,255,240,0.08)';
      ctx.fillRect(gx, gy, s, s);
    }
    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(8, 8);
    return tex;
  }

  createRoadMaterial() {
    const cvs = document.createElement('canvas');
    cvs.width = 256;
    cvs.height = 256;
    const ctx = cvs.getContext('2d');

    // Asphalt base
    ctx.fillStyle = '#2c3037';
    ctx.fillRect(0, 0, 256, 256);

    // Subtle dark rubber tire wear tracks in left & right lanes
    ctx.fillStyle = 'rgba(0, 0, 0, 0.16)';
    ctx.fillRect(46, 0, 22, 256);
    ctx.fillRect(82, 0, 22, 256);
    ctx.fillRect(152, 0, 22, 256);
    ctx.fillRect(188, 0, 22, 256);

    // Subtle aggregate grain
    for (let i = 0; i < 2000; i++) {
      const gx = (i * 73) % 256;
      const gy = (i * 137 + Math.floor(i / 4)) % 256;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.045)' : 'rgba(0,0,0,0.075)';
      ctx.fillRect(gx, gy, 2, 2);
    }

    // Subtle outer gravel/shoulder border
    ctx.fillStyle = '#4a4d52';
    ctx.fillRect(0, 0, 10, 256);
    ctx.fillRect(246, 0, 10, 256);

    // Crisp solid white edge lines
    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(14, 0, 7, 256);
    ctx.fillRect(235, 0, 7, 256);

    // Crisp dashed yellow center line
    ctx.fillStyle = '#f2c94c';
    ctx.fillRect(124, 24, 8, 96);
    ctx.fillRect(124, 152, 8, 96);

    const tex = new THREE.CanvasTexture(cvs);
    tex.wrapS = THREE.ClampToEdgeWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.anisotropy = 4;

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
    cvs.width = 128;
    cvs.height = 128;
    const ctx = cvs.getContext('2d');
    ctx.fillStyle = '#2d3138';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 600; i++) {
      ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect((i * 41) % 128, (i * 89) % 128, 2, 2);
    }
    // Crosswalk bars on edges
    ctx.fillStyle = 'rgba(238,242,246,0.75)';
    for (let k = 14; k < 114; k += 18) {
      ctx.fillRect(k, 4, 10, 12);
      ctx.fillRect(k, 112, 10, 12);
      ctx.fillRect(4, k, 12, 10);
      ctx.fillRect(112, k, 12, 10);
    }
    const tex = new THREE.CanvasTexture(cvs);
    return new THREE.MeshLambertMaterial({
      map: tex,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3
    });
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

  // Domain-warped grid of smooth, realistic sweeping highways
  getRoadWarpX(z) {
    return Math.sin(z * 0.0028 + this.s1) * 38 + Math.sin(z * 0.0062 + this.s2) * 10;
  }

  getRoadWarpZ(x) {
    return Math.sin(x * 0.0028 + this.s3) * 38 + Math.sin(x * 0.0062 + this.s4) * 10;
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

    // Flatten road corridor cleanly slightly under the asphalt ribbon so triangles never poke through
    const blend = smoothstep(ROAD_HALF_WIDTH + SHOULDER_WIDTH + 1.5, ROAD_HALF_WIDTH + 22, road.dist);
    const depressedRoad = roadH - (road.dist < ROAD_HALF_WIDTH + 1.0 ? 0.18 : 0.04);
    return lerp(depressedRoad, baseH, blend);
  }

  getSurfaceInfo(x, z) {
    const eps = 1.0;
    const road = this.getRoadData(x, z);
    const biome = this.getBiomeAt(x, z);
    const onAsphalt = road.dist <= ROAD_HALF_WIDTH;

    // Match physics ground height EXACTLY to the visible asphalt ribbon top!
    const roadTopY = road.isIntersection
      ? this.getRoadGradeHeight(x, z) + 0.18
      : this.getRoadGradeHeight(x, z) + (road.isNS ? 0.14 : 0.15);

    const h = onAsphalt ? roadTopY : this.getHeight(x, z);
    const hx = onAsphalt
      ? (road.isIntersection ? this.getRoadGradeHeight(x + eps, z) + 0.18 : this.getRoadGradeHeight(x + eps, z) + (road.isNS ? 0.14 : 0.15))
      : this.getHeight(x + eps, z);
    const hz = onAsphalt
      ? (road.isIntersection ? this.getRoadGradeHeight(x, z + eps) + 0.18 : this.getRoadGradeHeight(x, z + eps) + (road.isNS ? 0.14 : 0.15))
      : this.getHeight(x, z + eps);

    const normal = new THREE.Vector3(h - hx, eps, h - hz).normalize();

    let surface = 'grass';
    if (onAsphalt) {
      surface = 'asphalt';
    } else if (road.dist <= ROAD_HALF_WIDTH + SHOULDER_WIDTH && !road.isIntersection) {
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

      // Compute clean natural terrain vertex color (no gray blobs; crisp road ribbons sit on top!)
      if (h < WATER_LEVEL + 1.4) {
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

    // Crisp smooth highway ribbon meshes inside this chunk
    const roadsGroup = this.createChunkRoads(startX, startZ);
    group.add(roadsGroup);

    // Lightweight instanced foliage & rocks
    const props = this.createChunkProps(cx, cz, startX, startZ);
    group.add(props);

    return { group, mesh, roadsGroup, props };
  }

  createChunkRoads(startX, startZ) {
    const rGroup = new THREE.Group();
    const endX = startX + CHUNK_SIZE;
    const endZ = startZ + CHUNK_SIZE;
    const pad = ROAD_HALF_WIDTH + 60;
    const step = 8;
    const uvScale = 0.042; // 1 tile per ~24m

    // Find candidate N-S road lines (cellX = k * ROAD_SPACING)
    const minKX = Math.floor((startX - pad) / ROAD_SPACING);
    const maxKX = Math.ceil((endX + pad) / ROAD_SPACING);
    const nsLines = [];

    for (let k = minKX; k <= maxKX; k++) {
      const cellX = k * ROAD_SPACING;
      const pts = [];
      for (let z = startZ; z <= endZ + step * 0.1; z += step) {
        const zz = Math.min(z, endZ);
        const rx = cellX - this.getRoadWarpX(zz);
        if (rx >= startX - ROAD_HALF_WIDTH - 4 && rx <= endX + ROAD_HALF_WIDTH + 4) {
          pts.push({ x: rx, z: zz, y: this.getRoadGradeHeight(rx, zz) + 0.14 });
        }
      }
      if (pts.length >= 2) {
        nsLines.push(cellX);
        rGroup.add(this.buildRibbonMesh(pts, true, uvScale));
        // Highway lamp posts every ~48m along N-S road for huge sense of speed!
        this.addRoadLamps(rGroup, pts, true);
      }
    }

    // Find candidate E-W road lines (cellZ = k * ROAD_SPACING)
    const minKZ = Math.floor((startZ - pad) / ROAD_SPACING);
    const maxKZ = Math.ceil((endZ + pad) / ROAD_SPACING);
    const ewLines = [];

    for (let k = minKZ; k <= maxKZ; k++) {
      const cellZ = k * ROAD_SPACING;
      const pts = [];
      for (let x = startX; x <= endX + step * 0.1; x += step) {
        const xx = Math.min(x, endX);
        const rz = cellZ - this.getRoadWarpZ(xx);
        if (rz >= startZ - ROAD_HALF_WIDTH - 4 && rz <= endZ + ROAD_HALF_WIDTH + 4) {
          pts.push({ x: xx, z: rz, y: this.getRoadGradeHeight(xx, rz) + 0.15 });
        }
      }
      if (pts.length >= 2) {
        ewLines.push(cellZ);
        rGroup.add(this.buildRibbonMesh(pts, false, uvScale));
        this.addRoadLamps(rGroup, pts, false);
      }
    }

    // Clean intersection pads where N-S and E-W cross inside this chunk
    for (const cellX of nsLines) {
      for (const cellZ of ewLines) {
        // Refine intersection point with 2 fast iterations
        let ix = cellX - this.getRoadWarpX(cellZ);
        let iz = cellZ - this.getRoadWarpZ(ix);
        ix = cellX - this.getRoadWarpX(iz);
        iz = cellZ - this.getRoadWarpZ(ix);
        if (ix >= startX - 10 && ix <= endX + 10 && iz >= startZ - 10 && iz <= endZ + 10) {
          const padSize = ROAD_HALF_WIDTH * 2.15;
          const padGeo = new THREE.PlaneGeometry(padSize, padSize);
          padGeo.rotateX(-Math.PI / 2);
          const padMesh = new THREE.Mesh(padGeo, this.intersectionMaterial);
          padMesh.position.set(ix, this.getRoadGradeHeight(ix, iz) + 0.18, iz);
          padMesh.receiveShadow = this.settings.shadows;
          rGroup.add(padMesh);
        }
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
      // Perpendicular normal in XZ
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
        const a = vIdx;
        const b = vIdx + 1;
        const c = vIdx + 2;
        const d = vIdx + 3;
        // Counter-clockwise winding when viewed from above so normals point UP (+Y)
        indices.push(a, b, c, b, d, c);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.roadMaterial);
    mesh.receiveShadow = this.settings.shadows;
    return mesh;
  }

  addRoadLamps(rGroup, pts, isNS) {
    if ((this.settings.foliageDensity ?? 0.7) < 0.25) return;
    if (!this.lampPoleMat) {
      this.lampPoleMat = new THREE.MeshLambertMaterial({ color: '#58606b' });
      this.lampBulbMat = new THREE.MeshBasicMaterial({ color: '#ffe5a3' });
      this.lampPoleGeo = new THREE.BoxGeometry(0.18, 6.8, 0.18);
      this.lampArmGeo = new THREE.BoxGeometry(1.9, 0.14, 0.16);
      this.lampBulbGeo = new THREE.BoxGeometry(0.65, 0.14, 0.28);
    }

    const step = 6; // every ~48m along road
    for (let i = 2; i < pts.length - 1; i += step) {
      const p = pts[i];
      const side = (Math.floor((isNS ? p.z : p.x) / 48) % 2 === 0) ? 1 : -1;
      const offset = ROAD_HALF_WIDTH + 1.5;
      const lx = isNS ? p.x + side * offset : p.x;
      const lz = isNS ? p.z : p.z + side * offset;

      const pole = new THREE.Mesh(this.lampPoleGeo, this.lampPoleMat);
      pole.position.set(lx, p.y + 3.2, lz);
      rGroup.add(pole);

      const arm = new THREE.Mesh(this.lampArmGeo, this.lampPoleMat);
      arm.position.set(
        isNS ? lx - side * 0.85 : lx,
        p.y + 6.55,
        isNS ? lz : lz - side * 0.85
      );
      if (!isNS) arm.rotation.y = Math.PI / 2;
      rGroup.add(arm);

      const bulb = new THREE.Mesh(this.lampBulbGeo, this.lampBulbMat);
      bulb.position.set(
        isNS ? lx - side * 1.45 : lx,
        p.y + 6.45,
        isNS ? lz : lz - side * 1.45
      );
      if (!isNS) bulb.rotation.y = Math.PI / 2;
      rGroup.add(bulb);
    }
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
      const trunkGeo = new THREE.CylinderGeometry(0.28, 0.45, 3.2, 6);
      const trunkMat = new THREE.MeshLambertMaterial({ color: pal.treeTrunk });
      const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treeMatrices.length);
      treeMatrices.forEach((m, i) => trunkInst.setMatrixAt(i, m));
      trunkInst.instanceMatrix.needsUpdate = true;
      propsGroup.add(trunkInst);

      const crownGeo =
        biome === 'sakura'
          ? new THREE.DodecahedronGeometry(2.7, 0)
          : new THREE.ConeGeometry(2.35, 5.4, 7);
      const crownMat = new THREE.MeshLambertMaterial({ color: pal.treePrimary });
      const crownInst = new THREE.InstancedMesh(crownGeo, crownMat, crownMatrices.length);
      crownMatrices.forEach((m, i) => crownInst.setMatrixAt(i, m));
      crownInst.instanceMatrix.needsUpdate = true;
      crownInst.castShadow = this.settings.shadows;
      propsGroup.add(crownInst);

      // Second fuller upper tier for richer GTA-SA style silhouettes
      const topMatrices = crownMatrices.map((m) => {
        const tm = m.clone();
        const pos = new THREE.Vector3();
        const quat = new THREE.Quaternion();
        const scl = new THREE.Vector3();
        tm.decompose(pos, quat, scl);
        pos.y += 2.2 * scl.y;
        scl.multiplyScalar(0.72);
        tm.compose(pos, quat, scl);
        return tm;
      });
      const topGeo =
        biome === 'sakura'
          ? new THREE.DodecahedronGeometry(2.3, 0)
          : new THREE.ConeGeometry(2.0, 4.4, 7);
      const topMat = new THREE.MeshLambertMaterial({ color: pal.treeSecondary });
      const topInst = new THREE.InstancedMesh(topGeo, topMat, topMatrices.length);
      topMatrices.forEach((m, i) => topInst.setMatrixAt(i, m));
      topInst.instanceMatrix.needsUpdate = true;
      propsGroup.add(topInst);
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
