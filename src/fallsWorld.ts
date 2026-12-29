// 「月虹の柱滝 — Moonbow Columns」
//
// 月夜の入り江を囲む六角柱の岩壁を、7色の光の滝が流れ落ちるワールド。
//  - 岩壁: 高さの違う六角柱を馬蹄形に並べたもの（柱状節理がモチーフ）
//  - 滝  : 水の粒を岩の上で実際に転がして軌跡を求め、その軌跡を光の帯として描く
//  - 7つの水源が月虹の7色に対応し、左から右へ色が移り変わる
//  - 水面に落ちた光は渦を描いて中心へ集まり、全体の色は時間とともに巡っていく
//  - 岩の継ぎ目を光が走り、六角形の結晶が漂い、空にはオーロラがかかる
//  - クリックした場所から光の波紋が広がり、触れた水が明るくなって弾む
import * as THREE from "three";
import { scene, camera, renderer } from "./setup.ts";
import { warmUpFalls } from "./fallsRender.ts";
import { isMobile } from "./utils.ts";
import { videoSpheres, imageSpheres } from "./objCreateFunc.ts";
import { FALLS_SPHERE_POSITIONS, FALLS_SPHERE_RADIUS } from "./fallsLayout.ts";
import { isInsideAnySphere } from "./objMove.ts";
import { BlackCat, connectFootholds, type Foothold } from "./blackCat.ts";

// 初期位置。両側の岩の段が始まる、入り江の入り口に立つ（縦長の画面では少し下がる）
const home = new THREE.Vector3();
export function getFallsHome() {
  return home.set(0, 13, camera.aspect < 1 ? 78 : 44);
}

const HEX_SIZE = 2.1; // 六角柱の中心から頂点まで
const WALL_OUTER = 47;
const POOL_DRIFT_SECONDS = 8;
const MAX_PULSES = 4;
const SPHERE_CLEARANCE = FALLS_SPHERE_RADIUS + 1.6;

// 月虹の7色（左の滝から順に）
const MOONBOW = [
  0xff8fa8, 0xffb27a, 0xffe29a, 0x9df0b8, 0x7fe3f0, 0x8fb0ff, 0xc79bff,
].map((hex) => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace));

// 水源の方位（正面が0、左がマイナス）
const SOURCES = [-1.72, -1.16, -0.62, -0.08, 0.46, 1.02, 1.6];

// ===== 地形 =====

// 毎回同じ景色になるよう、シード付きの乱数を使う
function createRandom(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const { smoothstep, clamp, lerp } = THREE.MathUtils;

// 岩壁のおおまかな高さ。柱はこれを段状に丸めて並べる
function terrainAt(x: number, z: number) {
  const r = Math.hypot(x, z);
  const angle = Math.atan2(x, -z);
  const opening = 1 - smoothstep(Math.abs(angle), 1.95, 2.6); // 手前側は開けておく
  const crest =
    27 + 13 * Math.cos(angle + 1.2) + 3.5 * Math.sin(angle * 4 + 0.6);
  return crest * smoothstep(r, 15, 41) * opening;
}

const GRID = 64;
const columnHeights = new Float32Array(GRID * GRID); // 0 = 柱なし（水面）

function cellIndex(q: number, r: number) {
  return (q + GRID / 2) * GRID + (r + GRID / 2);
}

const _cell = { q: 0, r: 0 };
function cellAt(x: number, z: number) {
  const rf = z / (HEX_SIZE * 1.5);
  const qf = x / (HEX_SIZE * Math.sqrt(3)) - rf / 2;
  const sf = -qf - rf;
  let q = Math.round(qf);
  let r = Math.round(rf);
  const s = Math.round(sf);
  const dq = Math.abs(q - qf);
  const dr = Math.abs(r - rf);
  const ds = Math.abs(s - sf);
  if (dq > dr && dq > ds) q = -r - s;
  else if (dr > ds) r = -q - s;
  _cell.q = q;
  _cell.r = r;
  return _cell;
}

function heightAt(x: number, z: number) {
  const { q, r } = cellAt(x, z);
  const half = GRID / 2;
  if (q < -half || r < -half || q >= half || r >= half) return 0;
  return columnHeights[cellIndex(q, r)];
}

// 球体を置く場所の岩の高さの上限。球体と上下の揺れ1.5が収まるようにくぼませる
function ledgeHeightAt(x: number, z: number) {
  let limit = Infinity;
  for (const sphere of FALLS_SPHERE_POSITIONS) {
    if (Math.hypot(x - sphere.x, z - sphere.z) < FALLS_SPHERE_RADIUS + 1.2 + HEX_SIZE) {
      limit = Math.min(limit, sphere.y - FALLS_SPHERE_RADIUS - 2.6);
    }
  }
  return limit;
}

interface Column {
  x: number;
  z: number;
  height: number;
  index: number;
}

function buildColumns(random: () => number): Column[] {
  const columns: Column[] = [];
  const half = GRID / 2;
  for (let q = -half; q < half; q++) {
    for (let r = -half; r < half; r++) {
      const x = HEX_SIZE * Math.sqrt(3) * (q + r / 2);
      const z = HEX_SIZE * 1.5 * r;
      const distance = Math.hypot(x, z);
      if (distance > WALL_OUTER + random() * 3) continue;
      const base = terrainAt(x, z);
      if (base < 0.5) continue;
      const height = Math.max(
        0.35,
        Math.min(
          Math.round(base / 2.4) * 2.4 + (random() - 0.5) * 1.5,
          ledgeHeightAt(x, z)
        )
      );
      const index = cellIndex(q, r);
      columnHeights[index] = height;
      columns.push({ x, z, height, index });
    }
  }
  return columns;
}

// ===== 水の軌跡 =====

interface StreamPoint {
  x: number;
  y: number;
  z: number;
  time: number;
}

interface Landing {
  x: number;
  y: number;
  z: number;
  color: THREE.Color;
}

// 水の粒を1つ、水源から水面まで転がして軌跡を記録する
function traceStream(
  startX: number,
  startZ: number,
  random: () => number,
  onLand: (x: number, y: number, z: number) => void
): StreamPoint[] {
  const dt = 0.035;
  const layer = 0.06 + random() * 0.16; // 水の厚み（粒ごとに少し浮かせる）
  const slideSign = random() < 0.5 ? -1 : 1;
  const wobblePhase = random() * Math.PI * 2;

  let x = startX;
  let z = startZ;
  let y = heightAt(x, z);
  let vx = 0;
  let vy = 0;
  let vz = 0;
  let airborne = false;
  let blockedSteps = 0;
  let poolTime = 0;
  const points: StreamPoint[] = [{ x, y: y + layer, z, time: 0 }];

  for (let step = 1; step < 1100; step++) {
    const time = step * dt;

    if (!airborne && y === 0) {
      // 水面では渦を描きながら中心へ集まる
      const r = Math.hypot(x, z) || 1;
      const spin = 4.6 + Math.sin(wobblePhase) * 1.6;
      vx += ((-x / r) * 2.3 + (z / r) * spin - vx * 1.1) * dt;
      vz += ((-z / r) * 2.3 - (x / r) * spin - vz * 1.1) * dt;
    } else if (!airborne) {
      // 岩の傾き（なければ入り江の中心）に沿って流れる
      const e = 1.5;
      let gx = terrainAt(x - e, z) - terrainAt(x + e, z);
      let gz = terrainAt(x, z - e) - terrainAt(x, z + e);
      if (Math.hypot(gx, gz) < 0.05) {
        gx = -x;
        gz = -z;
      }
      const length = Math.hypot(gx, gz) || 1;
      const wobble = Math.sin(time * 1.9 + wobblePhase) * 3.2;
      gx /= length;
      gz /= length;
      vx += (gx * 6.5 - gz * wobble - vx * 1.4) * dt;
      vz += (gz * 6.5 + gx * wobble - vz * 1.4) * dt;
    } else {
      vy -= 11 * dt;
      y += vy * dt;
    }

    let nextX = x + vx * dt;
    let nextZ = z + vz * dt;
    // 360度の球体にはかからず、左右へ分かれて流れる
    for (const sphere of FALLS_SPHERE_POSITIONS) {
      const dx = nextX - sphere.x;
      const dz = nextZ - sphere.z;
      const distance = Math.hypot(dx, dz) || 1;
      if (distance > SPHERE_CLEARANCE) continue;
      nextX = sphere.x + (dx / distance) * SPHERE_CLEARANCE;
      nextZ = sphere.z + (dz / distance) * SPHERE_CLEARANCE;
      const turn = Math.sign(-dz * vx + dx * vz) || slideSign;
      vx += (-dz / distance) * turn * 5 * dt;
      vz += (dx / distance) * turn * 5 * dt;
    }
    const nextHeight = heightAt(nextX, nextZ);

    if (nextHeight > y + 0.05) {
      // 高い柱にぶつかったら、柱の外周に沿って回り込む
      const { q, r } = cellAt(nextX, nextZ);
      let nx = x - HEX_SIZE * Math.sqrt(3) * (q + r / 2);
      let nz = z - HEX_SIZE * 1.5 * r;
      const length = Math.hypot(nx, nz) || 1;
      nx /= length;
      nz /= length;
      vx = nx * 0.9 - nz * slideSign * 2.6;
      vz = nz * 0.9 + nx * slideSign * 2.6;
      if (++blockedSteps > 70) break;
    } else {
      x = nextX;
      z = nextZ;
    }

    const ground = heightAt(x, z);
    if (airborne) {
      if (y <= ground) {
        y = ground;
        airborne = false;
        if (vy < -4) onLand(x, y, z);
        const scatter = Math.min(-vy * 0.16, 2);
        vx = vx * 0.45 + (random() - 0.5) * scatter;
        vz = vz * 0.45 + (random() - 0.5) * scatter;
        vy = 0;
      }
    } else if (ground < y - 0.05) {
      airborne = true;
      vy = 0;
    }

    points.push({ x, y: y + layer, z, time });
    if (!airborne && ground === 0) {
      poolTime += dt;
      if (poolTime > POOL_DRIFT_SECONDS) break;
    }
  }
  return points;
}

// 軌跡を長さ基準で等間隔に取り直す（落差の角が丸まらないように）
function resample(points: StreamPoint[], count: number): StreamPoint[] {
  const lengths = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const b = points[i];
    lengths.push(
      lengths[i - 1] + Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)
    );
  }
  const total = lengths[lengths.length - 1];
  const result: StreamPoint[] = [];
  let j = 1;
  for (let i = 0; i < count; i++) {
    const target = (total * i) / (count - 1);
    while (j < points.length - 1 && lengths[j] < target) j++;
    const a = points[j - 1];
    const b = points[j];
    const span = lengths[j] - lengths[j - 1] || 1;
    const t = clamp((target - lengths[j - 1]) / span, 0, 1);
    result.push({
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      time: a.time + (b.time - a.time) * t,
    });
  }
  return result;
}

// ===== シェーダー =====

// 全マテリアルで共有する値
const shared = {
  uTime: { value: 0 },
  uScreenHeight: { value: 720 }, // 描画解像度の縦（px）
  // 360度の球体の位置（水や光がかぶらないようにするため）
  uSpheres: { value: FALLS_SPHERE_POSITIONS.map((p) => p.clone()) },
  // xyz: 波紋の中心 / w: 発生時刻
  uPulses: {
    value: Array.from(
      { length: MAX_PULSES },
      () => new THREE.Vector4(0, 0, 0, -100)
    ),
  },
};

const PULSE_GLSL = /* glsl */ `
  uniform float uTime;
  uniform vec4 uPulses[${MAX_PULSES}];

  // 広がる波紋の強さ（波面の近くで1、離れるほど0）
  float pulseAt(vec3 p) {
    float sum = 0.0;
    for (int i = 0; i < ${MAX_PULSES}; i++) {
      float age = uTime - uPulses[i].w;
      if (age < 0.0 || age > 4.5) continue;
      float front = distance(p, uPulses[i].xyz) - age * 17.0;
      sum += exp(-front * front * 0.12) * (1.0 - age / 4.5);
    }
    return min(sum, 1.5);
  }
`;

// カメラから見て球体の手前にくる光を消し、すぐ下の名前の周りも暗めにする
const CLEAR_GLSL = /* glsl */ `
  uniform vec3 uSpheres[${FALLS_SPHERE_POSITIONS.length}];
  float clearOfSpheres(vec3 p) {
    const float R = ${FALLS_SPHERE_RADIUS.toFixed(1)};
    float result = 1.0;
    vec3 ray = p - cameraPosition;
    float reach = length(ray);
    ray /= reach;
    for (int i = 0; i < ${FALLS_SPHERE_POSITIONS.length}; i++) {
      vec3 center = uSpheres[i] - cameraPosition;
      float along = dot(center, ray);
      if (along < 0.0) continue;
      if (reach < along + R) {
        result *= smoothstep(R * 1.02, R * 1.4, length(center - ray * along));
      }
      vec3 label = center - vec3(0.0, R + 1.8, 0.0);
      float offset = length(label - ray * dot(label, ray));
      result *= mix(0.25, 1.0, smoothstep(R * 0.9, R * 2.3, offset));
    }
    return result;
  }
`;

// 全体の色相をゆっくり巡らせる（約2分半で一周）
const DRIFT_GLSL = /* glsl */ `
  vec3 drift(vec3 c) {
    float angle = uTime * 0.042;
    vec3 k = vec3(0.57735);
    vec3 turned = c * cos(angle) + cross(k, c) * sin(angle)
      + k * dot(k, c) * (1.0 - cos(angle));
    return max(turned, 0.0);
  }
`;

const HAZE_GLSL = /* glsl */ `
  const vec3 HAZE = vec3(0.045, 0.062, 0.125);
  const vec3 MOON_DIRECTION = normalize(vec3(0.09, 0.40, -0.90));
`;

function createStreamMaterial(mirrored: boolean) {
  return new THREE.ShaderMaterial({
    uniforms: { ...shared, uMirrored: { value: mirrored ? 1 : 0 } },
    vertexShader: /* glsl */ `
      attribute vec3 aTangent;
      attribute vec4 aFlow;  // x: 流れの時刻 / y: 進み具合(0-1) / z: 個体差 / w: 帯の左右(±1)
      attribute vec3 aColor;
      uniform float uMirrored;
      varying vec4 vFlow;
      varying vec3 vColor;
      varying float vFall;
      varying float vPulse;
      varying float vHeight;
      varying float vStrength;
      uniform float uScreenHeight;
      ${PULSE_GLSL}
      ${DRIFT_GLSL}
      ${CLEAR_GLSL}
      void main() {
        vFlow = aFlow;
        vHeight = position.y;
        vColor = drift(aColor);
        vFall = abs(aTangent.y);
        vPulse = pulseAt(position);

        vec3 p = position;
        p.y += vPulse * 0.7 * (0.4 + aFlow.z);
        vec4 world = modelMatrix * vec4(p, 1.0);
        world.x += uMirrored * sin(world.y * 1.3 + uTime * 1.7) * 0.18;

        vec3 tangent = normalize(mat3(modelMatrix) * aTangent);
        vec3 toCamera = cameraPosition - world.xyz;
        vec3 side = normalize(cross(tangent, toCamera) + vec3(1e-5));
        // 絹糸のような細さ。まれに少し太い筋を混ぜて単調さを避ける
        float width = 0.009 + 0.022 * pow(aFlow.z, 6.0);
        // 1pxより細い線は、幅を1px強に保ったまま明るさを落として細く見せる（ちらつき防止）
        float pixel = 2.0 * length(toCamera) / (projectionMatrix[1][1] * uScreenHeight);
        float drawn = max(width, pixel * 0.62);
        vStrength = mix(1.0, width / drawn, 0.45) * clearOfSpheres(world.xyz);
        world.xyz += side * aFlow.w * drawn * (1.0 + vPulse * 0.5);
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec4 vFlow;
      varying vec3 vColor;
      varying float vFall;
      varying float vPulse;
      varying float vHeight;
      varying float vStrength;
      uniform float uTime;
      void main() {
        float across = 1.0 - abs(vFlow.w);
        float body = smoothstep(0.0, 0.9, across);

        // 先端が明るく、尾を引く光の粒が下流へ動く
        float period = 1.6 + vFlow.z * 2.4;
        float c = fract((vFlow.x - uTime) / period + vFlow.z * 17.0);
        float drop = pow(c, 3.2) * smoothstep(1.0, 0.97, c);

        float ends = smoothstep(0.0, 0.03, vFlow.y) * smoothstep(1.0, 0.75, vFlow.y);
        // 水面では多くの帯が重なるので、白飛びしないよう抑える
        float light = (0.09 + drop * (0.62 + vFall * 0.5)) * mix(0.3, 1.0, smoothstep(0.25, 1.2, vHeight));
        light *= (1.0 + vPulse * 0.9) * vStrength;
        vec3 color = mix(vColor * vColor, vec3(1.0), drop * 0.28);
        gl_FragColor = vec4(color * light * body * ends, 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

async function createStreamGeometry(
  streams: StreamPoint[][],
  colors: THREE.Color[],
  breathe: () => Promise<void>
) {
  const perStream = streams[0].length;
  const vertexCount = streams.length * perStream * 2;
  const position = new Float32Array(vertexCount * 3);
  const tangent = new Float32Array(vertexCount * 3);
  const flow = new Float32Array(vertexCount * 4);
  const color = new Float32Array(vertexCount * 3);
  const index = new Uint32Array(streams.length * (perStream - 1) * 6);
  const random = createRandom(77);
  const t = new THREE.Vector3();

  let v = 0;
  let n = 0;
  for (const [s, points] of streams.entries()) {
    await breathe();
    const seed = random();
    points.forEach((p, i) => {
      const before = points[Math.max(i - 1, 0)];
      const after = points[Math.min(i + 1, perStream - 1)];
      t.set(after.x - before.x, after.y - before.y, after.z - before.z);
      if (t.lengthSq() < 1e-8) t.set(0, -1, 0);
      t.normalize();
      if (i < perStream - 1) {
        index.set([v, v + 1, v + 2, v + 1, v + 3, v + 2], n);
        n += 6;
      }
      for (const side of [-1, 1]) {
        position.set([p.x, p.y, p.z], v * 3);
        tangent.set([t.x, t.y, t.z], v * 3);
        flow.set([p.time, i / (perStream - 1), seed, side], v * 4);
        color.set([colors[s].r, colors[s].g, colors[s].b], v * 3);
        v++;
      }
    });
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aTangent", new THREE.BufferAttribute(tangent, 3));
  geometry.setAttribute("aFlow", new THREE.BufferAttribute(flow, 4));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  return geometry;
}

// 岩の柱。水が通った柱ほど、その水の色で照らされる
function createRocks(columns: Column[], wetness: Map<number, THREE.Color>) {
  const geometry = new THREE.CylinderGeometry(1, 1, 1, 6).toNonIndexed();
  geometry.translate(0, 0.5, 0);
  geometry.computeVertexNormals();

  const glow = new Float32Array(columns.length * 3);
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute vec3 aGlow;
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vGlow;
      varying float vDepth; // 柱の上面からの深さ
      varying float vEdge;  // 側面の左右の縁で1
      varying float vSeed;
      void main() {
        vEdge = normal.y > 0.5 ? 0.5 : uv.x * 6.0;
        vSeed = fract(sin(dot(instanceMatrix[3].xz, vec2(12.99, 78.23))) * 437.58);
        vec4 local = instanceMatrix * vec4(position, 1.0);
        float top = instanceMatrix[1][1];
        vDepth = top - local.y;
        vNormalW = normalize(normal);
        vWorld = local.xyz;
        vGlow = aGlow;
        gl_Position = projectionMatrix * modelViewMatrix * local;
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorld;
      varying vec3 vGlow;
      varying float vDepth;
      varying float vEdge;
      varying float vSeed;
      ${PULSE_GLSL}
      ${DRIFT_GLSL}
      ${HAZE_GLSL}
      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453);
      }
      void main() {
        vec3 n = normalize(vNormalW);
        vec3 glow = drift(vGlow);
        float moon = max(dot(n, normalize(vec3(0.45, 0.62, 0.5))), 0.0);
        float strata = 0.85 + 0.3 * hash(floor(vec2(vWorld.x + vWorld.z, vWorld.y * 1.4)));
        vec3 rock = vec3(0.030, 0.036, 0.062) * strata;
        rock += vec3(0.085, 0.105, 0.17) * moon * strata;

        // 水の照り返し: 上面と、縁から少し下まで
        float nearTop = exp(-vDepth * 0.42);
        rock += glow * (n.y > 0.5 ? 0.34 : 0.22 * nearTop);
        rock += vec3(0.55, 0.6, 0.8) * smoothstep(0.09, 0.0, vDepth) * (1.0 - step(0.5, n.y)) * 0.35;
        
        // 柱の継ぎ目を、光がときどき流れ落ちる
        float seam = smoothstep(0.484, 0.5, abs(fract(vEdge) - 0.5));
        float runner = pow(fract(vWorld.y * 0.045 + uTime * (0.07 + vSeed * 0.08) + vSeed * 9.0), 14.0);
        rock += (glow + vec3(0.05, 0.06, 0.12)) * seam * runner * 0.8;
        rock += (glow + vec3(0.08, 0.10, 0.16)) * pulseAt(vWorld) * 0.45;

        float far = smoothstep(90.0, 240.0, distance(cameraPosition.xz, vWorld.xz));
        gl_FragColor = vec4(mix(rock, HAZE, far * 0.7), 1.0);
      }
    `,
  });

  const mesh = new THREE.InstancedMesh(geometry, material, columns.length);
  const matrix = new THREE.Matrix4();
  const radius = HEX_SIZE * 0.965; // 柱どうしの継ぎ目に影ができる程度の隙間
  columns.forEach((column, i) => {
    matrix.makeScale(radius, column.height, radius);
    matrix.setPosition(column.x, 0, column.z);
    mesh.setMatrixAt(i, matrix);
    const color = wetness.get(column.index);
    if (color) {
      const strongest = Math.max(color.r, color.g, color.b);
      const strength = Math.min(strongest / 60, 1) / strongest;
      glow.set(
        [color.r * strength, color.g * strength, color.b * strength],
        i * 3
      );
    }
  });
  geometry.setAttribute("aGlow", new THREE.InstancedBufferAttribute(glow, 3));
  mesh.computeBoundingSphere();
  return mesh;
}

// 鏡のような入り江の水面。下に置いた鏡像を透かして映り込みに見せる
function createPool() {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vWorld;
      ${PULSE_GLSL}
      ${HAZE_GLSL}
      void main() {
        vec3 toCamera = cameraPosition - vWorld;
        float grazing = 1.0 - abs(normalize(toCamera).y);
        float r = length(vWorld.xz);

        // 滝の足元から中心へ寄せるさざ波
        float ripple = sin(r * 2.6 + uTime * 1.8 + sin(atan(vWorld.x, vWorld.z) * 5.0) * 1.2);
        ripple = smoothstep(0.86, 1.0, ripple) * smoothstep(5.0, 15.0, r) * smoothstep(30.0, 17.0, r);

        vec3 color = vec3(0.012, 0.018, 0.045);
        color += vec3(0.10, 0.14, 0.22) * ripple * 0.5;

        // 月光の道: 月の真下に、横に細く伸びる光のさざめき
        vec3 view = -normalize(toCamera);
        float azimuth = dot(normalize(view.xz), normalize(MOON_DIRECTION.xz));
        float path = exp(-(1.0 - azimuth) * 420.0) * smoothstep(0.02, 0.16, -view.y) * smoothstep(0.75, 0.25, -view.y);
        vec2 w = vWorld.xz;
        float glint = pow(0.5 + 0.5 * sin(w.y * 4.2 + sin(w.x * 0.8 + uTime * 0.5) * 2.2 + uTime * 1.1), 7.0)
          * (0.5 + 0.5 * sin(w.x * 1.4 - uTime * 0.7 + w.y * 0.55));
        color += vec3(1.0, 0.86, 0.64) * path * (0.05 + glint * 0.42);
        color += vec3(0.75, 0.72, 0.95) * pulseAt(vWorld) * 0.35;

        float far = smoothstep(90.0, 340.0, length(toCamera));
        float alpha = mix(0.88, 0.58, pow(grazing, 2.0));
        gl_FragColor = vec4(mix(color, HAZE, far), mix(alpha, 1.0, far));
      }
    `,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(700, 64), material);
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}

// 夜空・月・月虹
function createSkyDome() {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDirection;
      uniform float uTime;
      ${HAZE_GLSL}
      // 風に揺れるカーテン状のオーロラ
      vec3 aurora(vec3 d) {
        if (d.y < 0.05) return vec3(0.0);
        float angle = atan(d.x, -d.z);
        vec3 sum = vec3(0.0);
        for (int i = 0; i < 3; i++) {
          float k = float(i);
          float sway = sin(angle * (2.0 + k) + uTime * 0.11 + k * 2.1) * 0.09
            + sin(angle * (5.0 + k * 2.0) - uTime * 0.17) * 0.035;
          float base = 0.36 + k * 0.15 + sway;
          float rise = d.y - base;
          float curtain = smoothstep(-0.015, 0.02, rise) * exp(-max(rise, 0.0) * 6.5);
          float rays = 0.55 + 0.45 * sin(angle * (46.0 + k * 17.0) + sin(angle * 9.0 + uTime * 0.3) * 3.0);
          vec3 tint = mix(vec3(0.16, 0.85, 0.62), vec3(0.55, 0.32, 0.95), clamp(rise * 4.0 + k * 0.25, 0.0, 1.0));
          sum += tint * curtain * rays * (0.5 + 0.5 * sin(angle * 2.0 + uTime * 0.07 + k * 1.9));
        }
        return sum * 0.34;
      }
      float hash3(vec3 p) {
        p = fract(p * vec3(0.1031, 0.1030, 0.0973));
        p += dot(p, p.yxz + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float noise3(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i), hash3(i + vec3(1, 0, 0)), f.x),
              mix(hash3(i + vec3(0, 1, 0)), hash3(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash3(i + vec3(0, 0, 1)), hash3(i + vec3(1, 0, 1)), f.x),
              mix(hash3(i + vec3(0, 1, 1)), hash3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) {
        float sum = 0.0;
        float gain = 0.5;
        for (int i = 0; i < 5; i++) {
          sum += noise3(p) * gain;
          p = p * 2.03 + 11.7;
          gain *= 0.5;
        }
        return sum;
      }
      // 淡い光をまとった三日月。影の側も、地球照でうっすらと丸く見える
      vec3 drawMoon(vec3 d, vec3 sky) {
        const float SIZE = 0.066; // 見かけの半径（ラジアン）
        vec3 right = normalize(cross(vec3(0.0, 1.0, 0.0), -MOON_DIRECTION));
        vec3 up = cross(-MOON_DIRECTION, right);
        vec2 p = vec2(dot(d, right), dot(d, up)) / SIZE;
        if (dot(d, MOON_DIRECTION) < 0.0) return sky;
        float r = length(p);

        // 光は三日月の明るい側を中心に広がる
        float glow = length(p - vec2(0.55, -0.30));
        vec3 color = sky;
        color += vec3(0.95, 0.80, 0.58) * exp(-glow * 1.7) * 0.34;
        color += vec3(0.30, 0.36, 0.60) * exp(-glow * 0.42) * 0.22;

        float edge = 1.0 - smoothstep(0.975, 1.01, r);
        if (edge > 0.0) {
          vec3 n = vec3(p, sqrt(max(1.0 - r * r, 0.0)));
          float day = dot(n, normalize(vec3(0.76, -0.40, -0.50)));
          float lit = smoothstep(0.0, 0.42, day);
          float tone = fbm(n * 1.7 + vec3(3.1, 0.4, 1.7)); // 海のなだらかな濃淡
          vec3 bright = mix(vec3(1.0, 0.86, 0.66), vec3(1.0, 0.97, 0.90), smoothstep(0.1, 0.6, day));
          bright *= 0.86 + 0.24 * tone;
          // 影の側は夜空に溶け込ませ、輪郭がかすかに分かる程度の明るさだけ足す
          vec3 earthshine = vec3(0.030, 0.036, 0.062) * (0.4 + 0.9 * tone);
          color = mix(color, color + earthshine + bright * lit, edge);
        }

        // 月の近くを流れる、ごく薄い雲
        if (r > 11.0) return color;
        float cloud = fbm(vec3(p.x * 0.30 - uTime * 0.010, p.y * 1.25, uTime * 0.008));
        cloud = smoothstep(0.46, 0.80, cloud) * exp(-r * 0.30) * smoothstep(11.0, 7.0, r);
        return mix(color, vec3(0.34, 0.34, 0.44) * (0.30 + 0.8 * exp(-glow * 0.8)), cloud * 0.45);
      }
      vec3 spectrum(float t) {
        return clamp(vec3(
          1.5 - abs(4.0 * t - 3.2),
          1.5 - abs(4.0 * t - 2.0),
          1.5 - abs(4.0 * t - 0.8)
        ), 0.0, 1.0);
      }
      void main() {
        vec3 d = normalize(vDirection);
        vec3 color = mix(HAZE, vec3(0.008, 0.010, 0.032), smoothstep(-0.02, 0.65, d.y));

        color += aurora(d);


        float ring = degrees(acos(clamp(dot(d, normalize(vec3(-0.12, 0.05, -1.0))), -1.0, 1.0)));
        float band = (ring - 38.0) / 4.5;
        if (band > 0.0 && band < 1.0) {
          color += spectrum(band) * sin(band * 3.14159) * 0.11 * smoothstep(0.0, 0.35, d.y);
        }
        color = drawMoon(d, color);
        gl_FragColor = vec4(color, 1.0);
      }
    `,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(800, 48, 24), material);
  mesh.renderOrder = 1; // 岩を先に描き、隠れる部分の空の計算を省く
  return mesh;
}

function createStars(random: () => number) {
  const count = 900;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < count; i++) {
    p.set(random() * 2 - 1, random() * 0.95 + 0.05, random() * 2 - 1);
    p.normalize().multiplyScalar(760);
    positions.set([p.x, p.y, p.z], i * 3);
    const brightness = 0.25 + Math.pow(random(), 3) * 0.75;
    colors.fill(brightness, i * 3, i * 3 + 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return new THREE.Points(
    geometry,
    new THREE.PointsMaterial({
      size: 1.8,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    })
  );
}

// 光の粒。landings があれば着水のしぶき、なければ水面から昇る光
function createSparks(landings: Landing[], random: () => number) {
  const rising = isMobile() ? 160 : 360;
  const total = landings.length + rising;
  const position = new Float32Array(total * 3);
  const color = new Float32Array(total * 3);
  const seed = new Float32Array(total * 4); // xyz: 個体差 / w: 0=しぶき 1=昇る光

  landings.forEach((landing, i) => {
    position.set([landing.x, landing.y, landing.z], i * 3);
    color.set([landing.color.r, landing.color.g, landing.color.b], i * 3);
    seed.set([random(), random(), random(), 0], i * 4);
  });
  for (let i = landings.length; i < total; i++) {
    const angle = random() * Math.PI * 2;
    const r = 4 + Math.sqrt(random()) * 26;
    position.set([Math.sin(angle) * r, 0, Math.cos(angle) * r], i * 3);
    const c = MOONBOW[Math.floor(random() * MOONBOW.length)];
    color.set([c.r, c.g, c.b], i * 3);
    seed.set([random(), random(), random(), 1], i * 4);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(color, 3));
  geometry.setAttribute("aSeed", new THREE.BufferAttribute(seed, 4));

  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader: /* glsl */ `
      attribute vec3 aColor;
      attribute vec4 aSeed;
      varying vec3 vColor;
      ${PULSE_GLSL}
      ${DRIFT_GLSL}
      ${CLEAR_GLSL}
      void main() {
        float life = fract(uTime / mix(0.7 + aSeed.y * 0.7, 9.0 + aSeed.y * 9.0, aSeed.w) + aSeed.x);
        float angle = aSeed.z * 6.2832;
        vec3 p = position;
        if (aSeed.w < 0.5) {
          p.xz += vec2(cos(angle), sin(angle)) * life * (0.5 + aSeed.y * 1.3);
          p.y += life * (2.6 + aSeed.x) - life * life * 3.2;
        } else {
          p.xz += vec2(sin(uTime * 0.4 + angle), cos(uTime * 0.31 + angle)) * 1.4;
          p.y += life * (8.0 + aSeed.z * 16.0);
        }
        float pulse = pulseAt(p);
        float fade = sin(life * 3.14159);
        vColor = drift(aColor) * fade * (mix(0.30, 0.8, aSeed.w) + pulse) * clearOfSpheres(p);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = clamp((90.0 + aSeed.w * 90.0) * (1.0 + pulse) / -mv.z, 1.5, 26.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;
        gl_FragColor = vec4(vColor * pow(max(1.0 - d, 0.0), 2.0), 1.0);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return points;
}

// 入り江の上を漂う、六角形の結晶
function createCrystals(random: () => number) {
  const count = isMobile() ? 26 : 64;
  const geometry = new THREE.CylinderGeometry(0.5, 0.5, 0.16, 6).toNonIndexed();
  geometry.computeVertexNormals();
  const seeds = new Float32Array(count * 4);
  const colors = new Float32Array(count * 3);
  const mesh = new THREE.InstancedMesh(
    geometry,
    new THREE.ShaderMaterial({
      uniforms: shared,
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        attribute vec3 aColor;
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying vec3 vWorld;
        varying float vPulse;
        ${PULSE_GLSL}
        ${DRIFT_GLSL}
        ${CLEAR_GLSL}
        mat3 turn(float a, float b) {
          return mat3(cos(a), 0.0, -sin(a), 0.0, 1.0, 0.0, sin(a), 0.0, cos(a))
            * mat3(1.0, 0.0, 0.0, 0.0, cos(b), sin(b), 0.0, -sin(b), cos(b));
        }
        void main() {
          vec3 center = instanceMatrix[3].xyz;
          vPulse = pulseAt(center);
          mat3 spin = turn(uTime * (0.15 + aSeed.x * 0.3) + aSeed.y * 6.28,
                           uTime * (0.1 + aSeed.z * 0.25) + aSeed.w * 6.28);
          center.y += sin(uTime * 0.35 + aSeed.y * 6.28) * 1.6 + vPulse * 1.4;
          vWorld = center + spin * position * (0.5 + aSeed.x * 0.9);
          vNormalW = spin * normal;
          vColor = drift(aColor) * clearOfSpheres(center);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(vWorld, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying vec3 vNormalW;
        varying vec3 vWorld;
        varying float vPulse;
        void main() {
          float facing = abs(dot(normalize(vNormalW), normalize(cameraPosition - vWorld)));
          float light = 0.05 + pow(1.0 - facing, 2.0) * 0.4 + pow(facing, 60.0) * 0.45 + vPulse * 0.4;
          gl_FragColor = vec4(vColor * light, 1.0);
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
    count
  );
  const matrix = new THREE.Matrix4();
  for (let i = 0; i < count; i++) {
    const angle = random() * Math.PI * 2;
    const r = 7 + random() * 24;
    const x = Math.sin(angle) * r;
    const z = -Math.cos(angle) * r;
    matrix.makeTranslation(x, heightAt(x, z) + 4 + random() * 15, z);
    mesh.setMatrixAt(i, matrix);
    seeds.set([random(), random(), random(), random()], i * 4);
    const c = MOONBOW[i % MOONBOW.length];
    colors.set([c.r, c.g, c.b], i * 3);
  }
  geometry.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
  geometry.setAttribute("aColor", new THREE.InstancedBufferAttribute(colors, 3));
  mesh.frustumCulled = false;
  mesh.renderOrder = 4;
  return mesh;
}

// ===== ワールドの生成・更新 =====

let fallsGroup: THREE.Group | null = null;
let clickTargets: THREE.Object3D[] = [];
const mirror = new THREE.Group(); // 水面に映る鏡像（上下反転して水面の下に置く）
const sphereReflections = new Map<THREE.Mesh, THREE.Mesh>();
let nextPulse = 0;

// 重い計算を細切れにし、合間に画面の更新と操作を通す
// 切り替えボタンが押されて待たせている間は、1回の計算時間を延ばして早く終わらせる
let sliceMs = 7;
export function hurryFalls() {
  sliceMs = 40;
}

function createBreather() {
  let started = performance.now();
  return async () => {
    if (performance.now() - started < sliceMs) return;
    await new Promise((resolve) => window.setTimeout(resolve));
    started = performance.now();
  };
}

async function buildFallsWorld() {
  const breathe = createBreather();
  const group = new THREE.Group();
  group.name = "falls-world";
  const random = createRandom(20261);
  const columns = buildColumns(random);

  const streamCount = isMobile() ? 1300 : 4200;
  const pointsPerStream = isMobile() ? 84 : 116;
  const maxLandings = isMobile() ? 700 : 2400;

  const streams: StreamPoint[][] = [];
  const colors: THREE.Color[] = [];
  const landings: Landing[] = [];
  const wetness = new Map<number, THREE.Color>();

  for (let i = 0; i < streamCount; i++) {
    await breathe();
    const s = i % SOURCES.length;
    const spread = (random() + random() + random() - 1.5) * 0.3;
    const angle = SOURCES[s] + spread;
    const radius = 38 + random() * 5;
    // 隣の滝との境目では色を少し混ぜる
    const neighbor = clamp(s + Math.sign(spread), 0, SOURCES.length - 1);
    const color = MOONBOW[s]
      .clone()
      .lerp(MOONBOW[neighbor], Math.min(Math.abs(spread) * 1.6, 0.5));

    const path = traceStream(
      Math.sin(angle) * radius,
      -Math.cos(angle) * radius,
      random,
      (x, y, z) => {
        if (landings.length < maxLandings) landings.push({ x, y, z, color });
      }
    );
    if (path.length < 40) continue;

    for (let j = 0; j < path.length; j += 4) {
      const { q, r } = cellAt(path[j].x, path[j].z);
      const key = cellIndex(q, r);
      const sum = wetness.get(key) ?? new THREE.Color(0, 0, 0);
      wetness.set(key, sum.add(color));
    }
    streams.push(resample(path, pointsPerStream));
    colors.push(color);
  }

  const rocks = createRocks(columns, wetness);
  const streamGeometry = await createStreamGeometry(streams, colors, breathe);
  const water = new THREE.Mesh(streamGeometry, createStreamMaterial(false));
  const pool = createPool();
  const sparks = createSparks(landings, random);

  mirror.scale.y = -1;
  const mirroredRocks = new THREE.InstancedMesh(
    rocks.geometry,
    rocks.material,
    columns.length
  );
  mirroredRocks.instanceMatrix = rocks.instanceMatrix;
  mirroredRocks.computeBoundingSphere();
  // 映り込みは揺らいで見えるので、水の本数は3分の1で足りる
  const mirroredGeometry = streamGeometry.clone();
  mirroredGeometry.attributes = streamGeometry.attributes;
  mirroredGeometry.setDrawRange(
    0,
    Math.floor(streams.length / 3) * (pointsPerStream - 1) * 6
  );
  const mirroredWater = new THREE.Mesh(
    mirroredGeometry,
    createStreamMaterial(true)
  );
  mirror.add(mirroredRocks, mirroredWater);

  // 半透明どうしの描画順: 鏡像の水 → 水面 → 手前の水としぶき
  mirroredWater.renderOrder = 1;
  pool.renderOrder = 2;
  water.renderOrder = 3;
  sparks.renderOrder = 4;

  group.add(createSkyDome(), createStars(random), mirror, rocks, pool, water, sparks, createCrystals(random));
  clickTargets = [rocks, pool];

  const footholds = createFootholds(columns, wetness);
  if (footholds.length) {
    cat = new BlackCat(footholds, heightAt);
    group.add(cat.object);
  }
  return group;
}

let cat: BlackCat | null = null;

// 猫が歩ける柱。最初の立ち位置から見える、球体にかからない場所に限る
function createFootholds(
  columns: Column[],
  wetness: Map<number, THREE.Color>
): Foothold[] {
  const eye = getFallsHome();
  const isVisible = (x: number, y: number, z: number) => {
    for (let t = 0.04; t < 1; t += 0.02) {
      const height = heightAt(lerp(x, eye.x, t), lerp(z, eye.z, t));
      if (height > lerp(y, eye.y, t)) return false;
    }
    return true;
  };
  const footholds = columns
    .filter(
      ({ x, z, height }) =>
        height > 1 &&
        height < 28 &&
        Math.hypot(x, z) < 42 &&
        z < 24 &&
        isVisible(x, height + 1.6, z) &&
        FALLS_SPHERE_POSITIONS.every(
          (sphere) =>
            Math.hypot(x - sphere.x, z - sphere.z) > FALLS_SPHERE_RADIUS + 2.4
        )
    )
    .map(({ x, z, height, index }) => {
      // 輪郭の光: 月明かりに、近くの水の色を混ぜる
      const color = new THREE.Color(0.42, 0.46, 0.7);
      const water = wetness.get(index);
      if (water) {
        const strongest = Math.max(water.r, water.g, water.b);
        color.lerp(water.clone().multiplyScalar(0.8 / strongest), 0.6);
      }
      return { x, z, height, color, neighbors: [] };
    });
  const distance = (f: Foothold) => Math.hypot(f.x - eye.x, f.z - eye.z);
  return connectFootholds(footholds, HEX_SIZE * Math.sqrt(3)).sort(
    (a, b) => distance(a) - distance(b)
  );
}

// 景色を裏で組み立てておく。何度呼んでも生成は1度だけ
let preparation: Promise<void> | null = null;
export function prepareFalls() {
  preparation ??= (async () => {
    const group = await buildFallsWorld();
    group.visible = false;
    await warmUpFalls(group);
    scene.add(group);
    fallsGroup = group;
  })().catch((error) => {
    preparation = null; // 次に押したときにやり直せるようにする
    throw error;
  });
  return preparation;
}

export function setFallsVisible(visible: boolean) {
  if (fallsGroup) fallsGroup.visible = visible;
}

export function updateFallsWorld(delta: number) {
  shared.uTime.value += delta;
  shared.uScreenHeight.value = renderer.domElement.height;

  // 球体の中では、球を通り抜けて落ちる水が写真に重ならないよう景色を隠す
  if (fallsGroup) fallsGroup.visible = !isInsideAnySphere();

  if (!isInsideAnySphere()) cat?.update(Math.min(delta, 0.05), camera.position);

  // 360度の球体も水面に映す（球体は後から読み込まれるので毎回確認する）
  for (const sphere of [...videoSpheres, ...imageSpheres]) {
    let reflection = sphereReflections.get(sphere);
    if (!reflection) {
      reflection = new THREE.Mesh(sphere.geometry, sphere.material);
      sphereReflections.set(sphere, reflection);
      mirror.add(reflection);
    }
    reflection.position.copy(sphere.position);
    reflection.rotation.copy(sphere.rotation);
    reflection.scale.copy(sphere.scale);
    const index = FALLS_SPHERE_POSITIONS.indexOf(sphere.userData.homes.falls);
    shared.uSpheres.value[index]?.copy(sphere.position);
  }
}

export function sendPulse(point: THREE.Vector3) {
  cat?.notice(point);
  shared.uPulses.value[nextPulse].set(
    point.x,
    point.y,
    point.z,
    shared.uTime.value
  );
  nextPulse = (nextPulse + 1) % MAX_PULSES;
}

// 指した先の岩・水面の位置を返す。手前に球体があるときは null
export function pickFalls(
  raycaster: THREE.Raycaster,
  sphereHit?: THREE.Intersection
) {
  // 球体は内側の面で当たるため、直径ぶん戻して手前側の距離に直す
  const limit = sphereHit
    ? sphereHit.distance - sphereHit.object.userData.radius * 2
    : 150;
  const [hit] = raycaster.intersectObjects(clickTargets, false);
  return hit && hit.distance < limit ? hit.point : null;
}

// カメラが岩の中や遠くへ出てしまわないかを調べる
export function canStandInFalls(position: THREE.Vector3) {
  return (
    Math.hypot(position.x, position.z) < 130 &&
    heightAt(position.x, position.z) < position.y - 1
  );
}
