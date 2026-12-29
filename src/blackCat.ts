// 滝の崖を気ままに歩く黒猫。柱の上を伝って歩き、段差は跳び、ときどき座って休む。
// 形はすべてコードで作るので、モデルの読み込みはない。
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export interface Foothold {
  x: number;
  z: number;
  height: number;
  color: THREE.Color; // その場所を流れる水の色
  neighbors: Foothold[];
}

const SCALE = 1.45;
const WALK_SPEED = 1.85;
const STRIDE = 1.6; // 4本の脚が一巡する間に進む距離
const MAX_JUMP = 4.4;
const LEG = 0.36; // 太もも・すねの長さ
const HIP = 0.76; // 肩の高さ

const { lerp, clamp } = THREE.MathUtils;

// ===== 形 =====

// 断面の楕円 [位置z, 中心の高さy, 横の半径, 縦の半径] を滑らかにつないだ筒
function loft(rings: number[][], steps = 20, sides = 12) {
  const curve = (k: number) =>
    new THREE.CatmullRomCurve3(rings.map((r) => new THREE.Vector3(r[k], 0, 0)));
  const curves = [0, 1, 2, 3].map(curve);
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const [z, y, rx, ry] = curves.map((c) => c.getPoint(i / steps).x);
    for (let j = 0; j < sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      positions.push(Math.cos(a) * Math.max(rx, 0), y + Math.sin(a) * Math.max(ry, 0), z);
      if (i === steps) continue;
      const p = i * sides + j;
      const q = i * sides + ((j + 1) % sides);
      index.push(p, q, p + sides, q, q + sides, p + sides);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

function ellipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) {
  const geometry = new THREE.SphereGeometry(1, 14, 10);
  geometry.deleteAttribute("uv");
  geometry.scale(rx, ry, rz);
  geometry.computeVertexNormals();
  return geometry.translate(x, y, z);
}

// 肩を原点に、後ろ(-z)へ伸びる胴
function createBodyGeometry() {
  return loft([
    [-1.36, 0.0, 0.0, 0.0],
    [-1.31, 0.0, 0.15, 0.17],
    [-1.08, 0.02, 0.235, 0.265],
    [-0.62, -0.02, 0.215, 0.235],
    [-0.15, -0.03, 0.225, 0.265],
    [0.12, 0.03, 0.19, 0.23],
    [0.36, 0.19, 0.13, 0.15],
    [0.52, 0.32, 0.1, 0.11],
    [0.56, 0.34, 0.0, 0.0],
  ]);
}

function createHeadGeometry() {
  const ear = (side: number) => {
    const geometry = new THREE.ConeGeometry(0.105, 0.24, 8);
    geometry.deleteAttribute("uv");
    geometry.scale(1, 1, 0.55);
    geometry.rotateZ(-side * 0.22);
    return geometry.translate(side * 0.145, 0.27, -0.01);
  };
  return mergeGeometries([
    ellipsoid(0, 0.05, 0.02, 0.245, 0.215, 0.225),
    ellipsoid(0, -0.03, 0.2, 0.115, 0.085, 0.1), // 口もと
    ear(-1),
    ear(1),
  ])!;
}

function createLegGeometry(top: number, bottom: number) {
  const geometry = loft(
    [
      [-LEG - 0.03, 0, 0, 0],
      [-LEG, 0, bottom, bottom],
      [-LEG * 0.4, 0, (top + bottom) / 2, (top + bottom) / 2],
      [0.02, 0, top * 0.8, top * 0.8],
      [0.05, 0, 0, 0],
    ],
    8,
    8
  );
  return geometry.rotateX(-Math.PI / 2); // 下向きに
}

// ===== 色 =====

function createFurMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      uRim: { value: new THREE.Color(0.4, 0.45, 0.7) },
      uBend: { value: 0 }, // 背骨の左右のしなり
    },
    side: THREE.DoubleSide,
    vertexShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorld;
      uniform float uBend;
      void main() {
        vec3 p = position;
        p.x += uBend * p.z * p.z;
        vec4 world = modelMatrix * vec4(p, 1.0);
        vWorld = world.xyz;
        vNormalW = mat3(modelMatrix) * normal;
        gl_Position = projectionMatrix * viewMatrix * world;
      }
    `,
    // 夜の黒猫が岩に溶け込まないよう、輪郭だけ月明かりと近くの水の色で縁取る
    fragmentShader: /* glsl */ `
      varying vec3 vNormalW;
      varying vec3 vWorld;
      uniform vec3 uRim;
      void main() {
        vec3 n = normalize(vNormalW);
        float facing = max(dot(n, normalize(cameraPosition - vWorld)), 0.0);
        float rim = pow(1.0 - facing, 2.6);
        vec3 color = vec3(0.006, 0.006, 0.011);
        color += vec3(0.05, 0.06, 0.10) * max(n.y, 0.0) * 0.5;
        color += uRim * rim * (0.45 + 0.55 * max(n.y * 0.7 + 0.5, 0.0));
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

// ===== 道 =====

// この高さまでの段差は、跳ばずに足を掛けて歩く
const STEP_HEIGHT = 0.7;

function stepCost(a: Foothold, b: Foothold) {
  const rise = Math.abs(a.height - b.height);
  return rise < STEP_HEIGHT ? 1 : 1.8 + rise * 0.6;
}

// なるべく平らな所を選んで歩く道（ダイクストラ法）
function findPath(from: Foothold, to: Foothold) {
  const cost = new Map([[from, 0]]);
  const cameFrom = new Map<Foothold, Foothold>();
  const open = new Set([from]);
  while (open.size) {
    let node = from;
    let best = Infinity;
    for (const candidate of open) {
      if (cost.get(candidate)! < best) best = cost.get((node = candidate))!;
    }
    if (node === to) break;
    open.delete(node);
    for (const next of node.neighbors) {
      const total = best + stepCost(node, next);
      if (total >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, total);
      cameFrom.set(next, node);
      open.add(next);
    }
  }
  const path: Foothold[] = [];
  for (let n: Foothold | undefined = to; n && n !== from; n = cameFrom.get(n)) {
    path.unshift(n);
  }
  return path;
}

// 跳べない段差をつながず、互いに行き来できる一番広い範囲だけを残す
export function connectFootholds(footholds: Foothold[], spacing: number) {
  for (const a of footholds) {
    a.neighbors = footholds.filter(
      (b) =>
        a !== b &&
        Math.hypot(a.x - b.x, a.z - b.z) < spacing * 1.1 &&
        Math.abs(a.height - b.height) < MAX_JUMP
    );
  }
  const rest = new Set(footholds);
  let largest: Foothold[] = [];
  for (const start of footholds) {
    if (!rest.delete(start)) continue;
    const area = [start];
    for (const node of area) {
      for (const next of node.neighbors) if (rest.delete(next)) area.push(next);
    }
    if (area.length > largest.length) largest = area;
  }
  return largest;
}

// ===== 動き =====

// 目標へ、動き出しも止まり際もなめらかに近づく値（臨界減衰ばね）
class Smooth {
  velocity = 0;
  constructor(
    public value: number,
    private readonly seconds: number
  ) {}
  update(target: number, delta: number, seconds = this.seconds) {
    const omega = 2 / seconds;
    const x = omega * delta;
    const decay = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    const change = this.value - target;
    const step = (this.velocity + omega * change) * delta;
    this.velocity = (this.velocity - omega * step) * decay;
    return (this.value = target + (change + step) * decay);
  }
}

const ease = (t: number) => t * t * (3 - 2 * t);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

// 1本の脚。歩くときは足が地面に固定され、体が進んだぶん遅れたら次の場所へ踏み出す
interface Leg {
  isFront: boolean;
  phase: number;
  hip: THREE.Vector3; // 体の中での付け根
  upper: THREE.Mesh;
  lower: THREE.Mesh;
  paw: THREE.Mesh;
  foot: THREE.Vector3; // 足先の位置（ワールド）
  start: THREE.Vector3; // 踏み出したときの位置
  isSwinging: boolean;
}

interface Jump {
  time: number;
  gather: number; // 身をかがめて狙う時間
  air: number;
  lift: number; // 踏み切りの上向きの速さ
  from: THREE.Vector3;
  to: THREE.Vector3;
  node: Foothold;
}

const GRAVITY = 19;
const SWING = 0.4; // 一巡のうち足が宙にある割合
const LAND_SECONDS = 0.34;
const TAIL_RINGS = 13;
const TAIL_SIDES = 7;
const TAIL_LENGTH = 1.25;

const _v = new THREE.Vector3();
const _hip = new THREE.Vector3();
const _knee = new THREE.Vector3();
const _foot = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _bend = new THREE.Vector3();
const DOWN = new THREE.Vector3(0, -1, 0);

export class BlackCat {
  readonly object = new THREE.Group();
  private readonly body = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly eyes: THREE.Mesh;
  private readonly tail: THREE.Mesh;
  private readonly shadow: THREE.Mesh;
  private readonly fur = createFurMaterial();
  private readonly spine = createFurMaterial(); // 胴だけは曲がるときに背骨をしならせる
  private readonly legs: Leg[] = [];

  private at: Foothold;
  private path: Foothold[] = [];
  private jump: Jump | null = null;
  private restSeconds = 3;
  private wantsToSit = true;
  private landing = 1; // 着地してからの経過（0→1）
  private landingImpact = 0;

  private yaw = Math.random() * Math.PI * 2;
  private time = Math.random() * 10;
  private gait = 0;
  private blink = 3;
  private readonly moved = new THREE.Vector3(); // 空中でこの1フレームに進んだ量
  private lookSeconds = 0;
  private readonly lookAt = new THREE.Vector3();

  private readonly speed = new Smooth(0, 0.35);
  private readonly turn = new Smooth(0, 0.22); // 向きを変える速さ
  private readonly height = new Smooth(0, 0.2);
  private readonly sit = new Smooth(0, 0.7);
  private readonly crouch = new Smooth(0, 0.14);
  private readonly pitch = new Smooth(0, 0.16);
  private readonly roll = new Smooth(0, 0.2);
  private readonly bend = new Smooth(0, 0.3);
  private readonly headYaw = new Smooth(0, 0.4);
  private readonly headPitch = new Smooth(0, 0.3);
  private readonly tailLift = new Smooth(0, 0.6);
  private readonly tailSide = new Smooth(0, 0.5);

  constructor(
    private readonly footholds: Foothold[], // 見る人に近い順
    private readonly groundAt: (x: number, z: number) => number
  ) {
    this.at = this.pickFoothold();
    this.spine.uniforms.uRim = this.fur.uniforms.uRim;
    this.object.name = "black-cat";
    this.object.scale.setScalar(SCALE);
    this.object.position.set(this.at.x, this.at.height, this.at.z);
    this.height.value = this.at.height;

    this.body.add(new THREE.Mesh(createBodyGeometry(), this.spine));
    this.head.add(new THREE.Mesh(createHeadGeometry(), this.fur));
    this.eyes = new THREE.Mesh(
      mergeGeometries([
        ellipsoid(-0.1, 0.085, 0.205, 0.042, 0.046, 0.03),
        ellipsoid(0.1, 0.085, 0.205, 0.042, 0.046, 0.03),
      ])!,
      new THREE.MeshBasicMaterial({ color: 0xffd35a })
    );
    this.head.add(this.eyes);
    this.body.add(this.head);

    const thigh = createLegGeometry(0.15, 0.075);
    const shoulder = createLegGeometry(0.11, 0.07);
    const shin = createLegGeometry(0.072, 0.052);
    const paw = ellipsoid(0, 0.0, 0.045, 0.07, 0.045, 0.1);
    // 猫の歩き方: 左後ろ → 左前 → 右後ろ → 右前 の順に踏み出す
    for (const [x, z, phase] of [
      [0.13, -1.1, 0],
      [0.12, 0.0, 0.25],
      [-0.13, -1.1, 0.5],
      [-0.12, 0.0, 0.75],
    ]) {
      const isFront = z === 0;
      const leg: Leg = {
        isFront,
        phase,
        hip: new THREE.Vector3(x, -0.08, z),
        upper: new THREE.Mesh(isFront ? shoulder : thigh, this.fur),
        lower: new THREE.Mesh(shin, this.fur),
        paw: new THREE.Mesh(paw, this.fur),
        foot: new THREE.Vector3(),
        start: new THREE.Vector3(),
        isSwinging: false,
      };
      this.homeOf(leg, leg.foot);
      this.object.add(leg.upper, leg.lower, leg.paw);
      this.legs.push(leg);
    }

    const tail = loft(
      Array.from({ length: 5 }, (_, i) => [i, 0, 0.06, 0.06]),
      TAIL_RINGS - 1,
      TAIL_SIDES
    );
    this.tail = new THREE.Mesh(tail, this.fur);
    this.tail.frustumCulled = false;
    this.body.add(this.tail);

    this.shadow = new THREE.Mesh(
      new THREE.CircleGeometry(1, 20),
      new THREE.MeshBasicMaterial({
        color: 0x000000,
        transparent: true,
        opacity: 0.55,
        depthWrite: false,
      })
    );
    this.shadow.rotation.x = -Math.PI / 2;
    this.object.add(this.body, this.shadow);
    this.update(1 / 60, this.object.position);
  }

  // 近くで光の波紋が起きたら、立ち止まってそちらを見る
  notice(point: THREE.Vector3) {
    if (point.distanceTo(this.object.position) > 16) return;
    this.lookAt.copy(point);
    this.lookSeconds = 3;
  }

  update(delta: number, viewer: THREE.Vector3) {
    this.time += delta;
    this.lookSeconds = Math.max(this.lookSeconds - delta, 0);
    this.landing = Math.min(this.landing + delta / LAND_SECONDS, 1);

    if (this.jump) this.updateJump(delta);
    else if (this.path.length) this.walk(delta);
    else this.rest(delta);

    this.updateFeet(delta);
    this.updateBody(delta, viewer);
    this.updateTail();
    this.legs.forEach((leg) => this.poseLeg(leg));
    this.fur.uniforms.uRim.value.lerp(
      this.at.color,
      1 - Math.exp(-delta * 1.5)
    );
  }

  // ----- 行動 -----

  // 手前の順に並んでいるので、見つけやすい手前の崖を多めに選ぶ
  private pickFoothold() {
    const { length } = this.footholds;
    return this.footholds[Math.floor(Math.pow(Math.random(), 1.8) * length)];
  }

  private rest(delta: number) {
    this.drive(0, 0, delta);
    this.restSeconds -= delta;
    if (this.restSeconds > 0 || this.lookSeconds > 0) return;
    if (this.sit.value > 0.12) return; // 立ち上がるのを待ってから歩き出す

    for (let i = 0; i < 12; i++) {
      const goal = this.pickFoothold();
      const distance = Math.hypot(goal.x - this.at.x, goal.z - this.at.z);
      if (distance < 7 || distance > 30) continue;
      this.path = findPath(this.at, goal);
      break;
    }
    this.restSeconds = 3 + Math.random() * 6;
    this.wantsToSit = Math.random() < 0.7;
  }

  private walk(delta: number) {
    const position = this.object.position;
    const next = this.path[0];
    const rise = next.height - this.at.height;
    const needsJump = Math.abs(rise) >= STEP_HEIGHT;

    // 跳ぶ前は踏み切る場所へ。降りるときは縁の近くまで出る
    const lead = needsJump ? (rise > 0 ? 0 : 0.2) : 1;
    const targetX = lerp(this.at.x, next.x, lead);
    const targetZ = lerp(this.at.z, next.z, lead);
    const dx = targetX - position.x;
    const dz = targetZ - position.z;
    const distance = Math.hypot(dx, dz);

    if (needsJump && distance < 0.4) {
      const heading = Math.atan2(next.x - position.x, next.z - position.z);
      const off = wrapAngle(heading - this.yaw);
      this.drive(0, off, delta);
      if (Math.abs(off) < 0.12 && this.speed.value < 0.25) this.startJump(next);
      return;
    }

    const isLast = this.path.length === 1;
    const after = this.path[1];
    const flowsOn =
      after && Math.abs(after.height - next.height) < STEP_HEIGHT;
    if (!needsJump && distance < (flowsOn ? 1.25 : 0.35)) {
      this.at = next;
      this.path.shift();
      return isLast ? this.drive(0, 0, delta) : this.walk(delta);
    }

    const off = wrapAngle(Math.atan2(dx, dz) - this.yaw);
    // 曲がり角では減速し、止まる場所の手前からゆるめる
    let speed = WALK_SPEED * Math.pow(Math.max(Math.cos(off), 0), 2);
    if (!flowsOn) speed = Math.min(speed, 0.35 + distance * 1.3);
    if (this.lookSeconds > 0) speed = 0;
    this.drive(speed, this.lookSeconds > 0 ? 0 : off, delta);
  }

  // 体の向きのほうへ進む。速さと向きは少しずつ変わる
  private drive(speed: number, off: number, delta: number) {
    this.turn.update(clamp(off * 3.2, -2.3, 2.3), delta);
    this.yaw += this.turn.value * delta;
    const v = Math.max(this.speed.update(speed, delta), 0);
    const position = this.object.position;
    position.x += Math.sin(this.yaw) * v * delta;
    position.z += Math.cos(this.yaw) * v * delta;
    const ground = this.groundNear(position.x, position.z);
    position.y = this.height.update(ground, delta);
  }

  // 今いる柱と歩ける段差の範囲にある地面の高さ（崖の縁では今の高さとみなす）
  private groundNear(x: number, z: number) {
    const ground = this.groundAt(x, z);
    return Math.abs(ground - this.at.height) < STEP_HEIGHT + 0.05
      ? ground
      : this.at.height;
  }

  // ----- 跳ぶ -----

  private startJump(node: Foothold) {
    const from = this.object.position.clone();
    const rise = node.height - from.y;
    const t = rise > 0 ? 0.74 : 0.8;
    const to = new THREE.Vector3(
      lerp(this.at.x, node.x, t),
      node.height,
      lerp(this.at.z, node.z, t)
    );
    // 一番高い所から放物線の速さと時間を決める
    const up = Math.max(rise, 0) + (rise > 0 ? 0.5 : 0.28);
    const lift = Math.sqrt(2 * GRAVITY * up);
    this.jump = {
      time: 0,
      gather: 0.3 + Math.min(Math.abs(rise) * 0.09, 0.35),
      air: lift / GRAVITY + Math.sqrt((2 * (up - rise)) / GRAVITY),
      lift,
      from,
      to,
      node,
    };
  }

  private updateJump(delta: number) {
    const jump = this.jump!;
    jump.time += delta;
    this.speed.update(0, delta);
    this.turn.update(0, delta);
    const t = jump.time - jump.gather;
    if (t < 0) return;

    const s = Math.min(t / jump.air, 1);
    const position = this.object.position;
    this.moved.copy(position);
    // 登るときは、先に体を持ち上げてから前へ出る
    const forward = jump.to.y > jump.from.y ? Math.pow(s, 1.45) : s;
    position.lerpVectors(jump.from, jump.to, forward);
    const time = s * jump.air;
    position.y = jump.from.y + jump.lift * time - (GRAVITY * time * time) / 2;
    this.moved.subVectors(position, this.moved);
    if (s < 1) return;

    for (const leg of this.legs) leg.foot.add(this.moved);
    position.y = jump.to.y;
    this.height.value = jump.to.y;
    this.height.velocity = 0;
    this.landing = 0;
    this.landingImpact = clamp((GRAVITY * jump.air - jump.lift) / 11, 0.35, 1);
    this.speed.value = 0.9; // 着地の勢いのまま歩き出す
    this.speed.velocity = 0;
    this.at = jump.node;
    this.path.shift();
    this.jump = null;
  }

  // ----- 足 -----

  // 付け根の真下の地面
  private homeOf(leg: Leg, target: THREE.Vector3) {
    const { x, y, z } = this.object.position;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    const side = leg.hip.x * SCALE;
    // 座ると後ろ足は少し前へ
    const front = (0.62 + leg.hip.z + (leg.isFront ? 0 : this.sit.value * 0.3)) * SCALE;
    target.set(x + side * cos + front * sin, y, z - side * sin + front * cos);
    target.y = this.jump ? y : this.groundNear(target.x, target.z);
    return target;
  }

  private updateFeet(delta: number) {
    if (this.jump && this.jump.time > this.jump.gather) return this.updateFlyingFeet(delta);

    // その場で向きを変えるときや、止まって足をそろえるときも足踏みする
    const v = this.speed.value;
    let furthest = 0;
    for (const leg of this.legs) {
      furthest = Math.max(furthest, this.homeOf(leg, _v).distanceTo(leg.foot));
    }
    const isSettling = furthest > (0.2 + this.sit.value * 0.15) * SCALE || this.legs.some((leg) => leg.isSwinging);
    const cadence = Math.max(
      v / STRIDE,
      Math.abs(this.turn.value) * 0.42,
      isSettling ? 0.75 : 0
    );
    this.gait += cadence * delta;

    for (const leg of this.legs) {
      const cycle = (this.gait + leg.phase) % 1;
      const home = this.homeOf(leg, _v);
      if (cycle < SWING && cadence > 0) {
        if (!leg.isSwinging) {
          // 動いていないのに踏み替えない
          if (home.distanceTo(leg.foot) < 0.05 && v < 0.1) continue;
          leg.isSwinging = true;
          leg.start.copy(leg.foot);
        }
        // 次に体が来る場所を見越して、少し前へ下ろす
        const s = cycle / SWING;
        const remaining = ((1 - s) * SWING + (1 - SWING) / 2) / cadence;
        const ahead = v * remaining;
        const yaw = this.yaw + this.turn.value * remaining * 0.5;
        home.x += Math.sin(yaw) * ahead;
        home.z += Math.cos(yaw) * ahead;
        home.y = this.groundNear(home.x, home.z);
        const rise = Math.abs(home.y - leg.start.y);
        leg.foot.lerpVectors(leg.start, home, ease(s));
        leg.foot.y =
          lerp(leg.start.y, home.y, ease(clamp(s * 1.6, 0, 1))) +
          Math.sin(Math.PI * Math.pow(s, 0.8)) * (0.15 + rise * 0.35) * SCALE * (1 - this.sit.value * 0.9);
      } else {
        leg.isSwinging = false;
        const ground = this.groundNear(leg.foot.x, leg.foot.z);
        leg.foot.y = lerp(leg.foot.y, ground, 1 - Math.exp(-18 * delta));
      }
    }
  }

  // 空中: 前足は先に離れて着地へ備え、後ろ足は地面を蹴りきってから引き寄せる
  private updateFlyingFeet(delta: number) {
    const jump = this.jump!;
    const s = clamp((jump.time - jump.gather) / jump.air, 0, 1);
    for (const leg of this.legs) {
      const home = this.homeOf(leg, _v);
      const [reach, tuck] = leg.isFront
        ? [lerp(0.34, 0.2, s), lerp(0.42, 0.06, ease(s))]
        : [lerp(-0.5, 0.16, ease(s)), lerp(0.1, 0.24, Math.sin(Math.PI * s)) * (1 - s * 0.6)];
      home.x += Math.sin(this.yaw) * reach * SCALE;
      home.z += Math.cos(this.yaw) * reach * SCALE;
      home.y += tuck * SCALE;
      // 着地する柱の上面より下へは足を伸ばさない
      if (s > 0.6) home.y = Math.max(home.y, jump.to.y);
      const isPushing = !leg.isFront && s < 0.16; // 後ろ足は蹴りきるまで地面に残る
      if (!isPushing) leg.foot.add(this.moved);
      const follow = isPushing ? 0 : 13;
      leg.foot.lerp(home, 1 - Math.exp(-follow * delta));
      leg.isSwinging = false;
    }
  }

  // 付け根と足先を結ぶように、ももとすねを曲げる
  private poseLeg(leg: Leg) {
    _hip.copy(leg.hip);
    _hip.x += this.bend.value * _hip.z * _hip.z;
    _hip.applyEuler(this.body.rotation).add(this.body.position);

    // 足先を体の座標へ
    const { x, y, z } = this.object.position;
    const wx = leg.foot.x - x;
    const wz = leg.foot.z - z;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    _foot.set(wx * cos - wz * sin, leg.foot.y - y, wx * sin + wz * cos);
    _foot.divideScalar(SCALE);
    _foot.y = Math.min(_foot.y + 0.045, _hip.y - 0.18);

    _axis.subVectors(_foot, _hip);
    const reach = clamp(_axis.length(), 0.1, LEG * 1.99);
    _axis.normalize();
    _foot.copy(_hip).addScaledVector(_axis, reach);
    // 前足のひじは後ろへ、後ろ足のひざは前へ曲がる（脚の向きを横から見て直角に回した向き）
    _bend
      .set(0, _axis.z, -_axis.y)
      .multiplyScalar(leg.isFront ? -1 : 1)
      .normalize();
    _knee
      .copy(_hip)
      .addScaledVector(_axis, reach / 2)
      .addScaledVector(_bend, Math.sqrt(Math.max(LEG * LEG - (reach * reach) / 4, 0)));

    leg.upper.position.copy(_hip);
    leg.upper.quaternion.setFromUnitVectors(DOWN, _axis.subVectors(_knee, _hip).normalize());
    leg.lower.position.copy(_knee);
    leg.lower.quaternion.setFromUnitVectors(DOWN, _axis.subVectors(_foot, _knee).normalize());
    leg.paw.position.copy(_foot);
    // 踏み出す間はつま先が下がる
    const lift = clamp((leg.foot.y - y) / SCALE - 0.02, 0, 0.3);
    leg.paw.rotation.x = lift * 2.6;
  }

  // ----- 体・頭・しっぽ -----

  private updateBody(delta: number, viewer: THREE.Vector3) {
    const { jump, time } = this;
    const v = this.speed.value;
    const stride = clamp(v / WALK_SPEED, 0, 1);
    const isSitting =
      !jump && !this.path.length && this.wantsToSit && this.restSeconds > 0 && v < 0.15;
    const sit = this.sit.update(isSitting ? 1 : 0, delta);

    let crouch = 0;
    let pitch = 0;
    if (jump) {
      const t = jump.time - jump.gather;
      const rise = jump.to.y - jump.from.y;
      if (t < 0) {
        // 腰を落として狙いを定め、最後に一気に伸び上がる
        const g = jump.time / jump.gather;
        crouch = g < 0.8 ? 0.2 : 0;
        pitch = g < 0.8 ? clamp(rise * 0.05, -0.12, 0.2) : clamp(0.25 + rise * 0.12, -0.1, 0.6);
      } else {
        const vertical = jump.lift - GRAVITY * Math.min(t, jump.air);
        pitch = clamp(vertical * 0.075, -0.5, 0.62);
      }
    } else if (this.landing < 1) {
      // 前足から着き、体を沈めて勢いを受け止める
      const l = this.landing;
      crouch = this.landingImpact * 0.26 * Math.sin(Math.PI * Math.pow(l, 0.7));
      pitch = -0.2 * this.landingImpact * (1 - l) * (1 - l);
    }
    this.crouch.update(crouch, delta);
    this.pitch.update(pitch, delta);

    // 歩みに合わせた、ごく小さな揺れ
    const beat = this.gait * Math.PI * 2;
    const breath = Math.sin(time * 1.9) * 0.007;
    const lean = this.pitch.value + sit * 0.48;
    this.object.rotation.y = this.yaw;
    this.body.position.set(
      Math.sin(beat + 0.6) * 0.022 * stride,
      HIP + breath - this.crouch.value + Math.sin(beat * 2 + 0.9) * 0.014 * stride + sit * 0.04,
      0.62
    );
    this.roll.update(-this.turn.value * v * 0.016, delta);
    this.body.rotation.set(
      -lean + Math.sin(beat * 2) * 0.012 * stride,
      Math.sin(beat) * 0.035 * stride,
      this.roll.value + Math.sin(beat + 0.3) * 0.035 * stride
    );
    const bend = this.bend.update(clamp(this.turn.value * 0.11, -0.2, 0.2), delta);
    this.spine.uniforms.uBend.value = bend;

    // 頭: 体の傾きや揺れを打ち消して安定させ、曲がる先や気になるものを見る
    let yaw = this.turn.value * 0.3 + Math.sin(time * 0.37) * 0.3 * (1 - stride);
    let nod = -0.06 * stride + Math.sin(time * 0.51) * 0.06 * (1 - stride);
    const glance = Math.sin(time * 0.33) > -0.1 && sit > 0.5; // 座ると、見ている人のほうを向く
    if (jump) {
      nod = clamp((jump.to.y - jump.from.y) * 0.16, -0.55, 0.5);
      yaw = 0;
    } else if (this.lookSeconds > 0 || glance) {
      const { x, y, z } = this.object.position;
      const target = this.lookSeconds > 0 ? this.lookAt : viewer;
      yaw = clamp(wrapAngle(Math.atan2(target.x - x, target.z - z) - this.yaw), -1.2, 1.2);
      nod = clamp(
        Math.atan2(target.y - y - 1.5, Math.hypot(target.x - x, target.z - z)),
        -0.5,
        0.5
      );
    }
    this.headYaw.update(yaw, delta);
    this.headPitch.update(nod, delta);
    this.head.position.set(
      bend * 0.34,
      0.4 - 0.05 * stride - Math.sin(beat * 2 + 0.9) * 0.01 * stride,
      0.57 + Math.sin(beat * 2) * 0.012 * stride
    );
    this.head.rotation.set(
      lean - this.headPitch.value,
      this.headYaw.value,
      -this.body.rotation.z * 0.8 - this.headYaw.value * 0.08
    );

    // まばたき
    this.blink -= delta;
    if (this.blink < -0.13) this.blink = 1.5 + Math.random() * 5;
    this.eyes.visible = this.blink > 0;

    // 跳んでいる間は足元の柱が変わるので影を消す
    this.shadow.visible = !jump || jump.time < jump.gather;
    const grown = ease(this.landing);
    this.shadow.position.set(0, 0.03, lerp(0.05, 0.25, sit));
    this.shadow.scale.set(0.42 * grown, lerp(0.95, 0.62, sit) * grown, 1);

    this.tailLift.update(
      jump ? (jump.time > jump.gather ? 0.1 : -0.35) : stride * 0.35,
      delta
    );
    this.tailSide.update(clamp(-this.turn.value * 0.45, -0.8, 0.8), delta);
  }

  // しっぽ: 根元から先へ波が伝わるように曲げる
  private updateTail() {
    const sit = this.sit.value;
    const lean = -this.body.rotation.x;
    this.tail.position.set(this.bend.value * 1.6, 0.06, -1.27);
    const positions = this.tail.geometry.attributes.position as THREE.BufferAttribute;
    const normals = this.tail.geometry.attributes.normal as THREE.BufferAttribute;
    const step = TAIL_LENGTH / (TAIL_RINGS - 1);
    let x = 0;
    let y = 0;
    let z = 0;
    for (let i = 0; i < TAIL_RINGS; i++) {
      const s = i / (TAIL_RINGS - 1);
      // 上下の角度（立つと後ろへ下げてから先を持ち上げ、座ると地面に沿わせる）
      const standing = -0.75 + s * 2.1 + this.tailLift.value * (0.6 + s);
      const up = lerp(standing, 0.02 + s * 0.2, sit) + lean;
      const side =
        Math.sin(this.time * 1.25 - s * 2.8) * (0.12 + s * 0.5) +
        this.tailSide.value * s +
        sit * s * 1.6;
      const radius = i === TAIL_RINGS - 1 ? 0.012 : lerp(0.066, 0.045, s);
      const cosUp = Math.cos(up);
      const sinUp = Math.sin(up);
      const cosSide = Math.cos(side);
      const sinSide = Math.sin(side);
      for (let j = 0; j < TAIL_SIDES; j++) {
        const a = (j / TAIL_SIDES) * Math.PI * 2;
        const u = Math.cos(a);
        const w = Math.sin(a);
        const nx = u * cosSide + w * sinUp * -sinSide;
        const ny = w * cosUp;
        const nz = u * sinSide + w * sinUp * cosSide;
        const k = i * TAIL_SIDES + j;
        positions.setXYZ(k, x + nx * radius, y + ny * radius, z + nz * radius);
        normals.setXYZ(k, nx, ny, nz);
      }
      x += sinSide * cosUp * step;
      y += sinUp * step;
      z -= cosSide * cosUp * step;
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  }
}
