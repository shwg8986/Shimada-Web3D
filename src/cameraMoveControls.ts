import { Euler, Vector3, MathUtils } from "three";
import { camera } from "./setup";
import nipplejs from "nipplejs";

const FOV_MIN = 20;
const FOV_MAX = 120;
const PITCH_LIMIT = MathUtils.degToRad(89); // 真上・真下を越えて裏返らないようにする

// 押下中のキーとスティックの入力。x: 右が正 / y: 前進が正
const pressedDirections = new Set<string>();
const stick = { x: 0, y: 0 };

const KEY_DIRECTIONS: Record<string, string> = {
  w: "forward",
  arrowup: "forward",
  s: "backward",
  arrowdown: "backward",
  a: "left",
  arrowleft: "left",
  d: "right",
  arrowright: "right",
};

// 2D表示・パネル・操作ガイドを開いている間は、3D側を動かさない
export function isSceneInputBlocked() {
  return (
    document.body.classList.contains("mode-2d") ||
    document.body.classList.contains("overlay-open") ||
    document.querySelector("dialog[open]") !== null
  );
}

// 現在の移動入力（-1〜1）
export function getMoveInput() {
  if (isSceneInputBlocked()) return { x: 0, y: 0 };
  const has = (name: string) => (pressedDirections.has(name) ? 1 : 0);
  return {
    x: MathUtils.clamp(has("right") - has("left") + stick.x, -1, 1),
    y: MathUtils.clamp(has("forward") - has("backward") + stick.y, -1, 1),
  };
}

// 入力を全解除する（キーを押したままウィンドウを離れると keyup が届かないため）
export function clearMoveInput() {
  pressedDirections.clear();
  stick.x = stick.y = 0;
}

// 移動時にカメラのピッチ角度をリセットするための関数
export function resetCameraPitch() {
  camera.rotation.set(0, camera.rotation.y, 0);
}

// ドラッグ量に応じて視点を回転する
export function rotateCameraByDrag(deltaX: number, deltaY: number) {
  camera.rotation.y -= deltaX * 0.005;
  camera.rotation.x = MathUtils.clamp(
    camera.rotation.x - deltaY * 0.005,
    -PITCH_LIMIT,
    PITCH_LIMIT
  );
}

// 視野角を変えてズームする
export function setCameraFov(fov: number) {
  camera.fov = MathUtils.clamp(fov, FOV_MIN, FOV_MAX);
  camera.updateProjectionMatrix();
}

// ズーム機能の実装 - PC
export function onMouseWheel(event: WheelEvent) {
  setCameraFov(camera.fov + event.deltaY * 0.05);
}

// 左下のジョイスティックの設定 - 移動
export function setupJoystick() {
  const joystickContainer = document.getElementById("joystickContainer");
  if (!joystickContainer) return;

  const joystick = nipplejs.create({
    zone: joystickContainer,
    mode: "static",
    position: { left: "50%", bottom: "50%" },
    color: "#fff",
  });

  joystick.on("start", () => resetCameraPitch());

  joystick.on("move", (_, data) => {
    // 倒した向きと量をそのまま使う（上下左右の判定名だと常に斜め移動になる）
    const strength = Math.min(data.force, 1);
    stick.x = Math.cos(data.angle.radian) * strength;
    stick.y = Math.sin(data.angle.radian) * strength;
  });

  joystick.on("end", () => {
    stick.x = stick.y = 0;
  });
}

// キーボードの押下処理 - 移動
export function onKeyDown(event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key.toLowerCase()];
  if (!direction || event.ctrlKey || event.metaKey || event.altKey) return;
  if (isSceneInputBlocked()) return;
  if (!event.repeat) resetCameraPitch();
  pressedDirections.add(direction);
}

// キーボードの離上処理
export function onKeyUp(event: KeyboardEvent) {
  const direction = KEY_DIRECTIONS[event.key.toLowerCase()];
  if (direction) pressedDirections.delete(direction);
}

// ===== カメラの自動移動 =====

const MOVE_DURATION_MS = 300;
let activeMove = 0; // 実行中の移動の番号（0 = 移動していない）
let lastMove = 0;

export function isCameraMoving() {
  return activeMove !== 0;
}

export function cancelCameraMove() {
  activeMove = 0;
}

// 最短の回り方になるよう、現在の角度に近い等価な角度へ直す
function nearestAngle(from: number, to: number) {
  return from + MathUtils.euclideanModulo(to - from + Math.PI, Math.PI * 2) - Math.PI;
}

// position / rotation までなめらかに移動する。途中で別の移動が始まったら打ち切る
function animateCameraTo(
  position: Vector3,
  rotation: { x: number; y: number; z: number },
  onComplete: () => void
) {
  const id = (activeMove = ++lastMove);
  const startPosition = camera.position.clone();
  const startRotation = camera.rotation.clone();
  const targetY = nearestAngle(startRotation.y, rotation.y);
  const startTime = performance.now();

  const step = (time: number) => {
    if (activeMove !== id) return;
    const t = MathUtils.clamp((time - startTime) / MOVE_DURATION_MS, 0, 1);
    camera.position.lerpVectors(startPosition, position, t);
    camera.rotation.set(
      MathUtils.lerp(startRotation.x, rotation.x, t),
      MathUtils.lerp(startRotation.y, targetY, t),
      MathUtils.lerp(startRotation.z, rotation.z, t)
    );
    if (t < 1) {
      requestAnimationFrame(step);
    } else {
      activeMove = 0;
      onComplete();
    }
  };
  requestAnimationFrame(step);
}

// パネルの正面（20離れた位置）へ移動する関数
export function moveCameraTo(
  targetPosition: Vector3,
  targetRotation: Euler,
  onComplete: () => void
) {
  const offset = new Vector3(0, 0, 20).applyEuler(targetRotation);
  animateCameraTo(
    targetPosition.clone().add(offset),
    targetRotation,
    onComplete
  );
}

// 指定した位置そのものへ、正面を向いて移動する関数
export function moveCameraHome(position: Vector3) {
  animateCameraTo(position.clone(), { x: 0, y: 0, z: 0 }, () => {});
}

// カメラを球体の内部に移動する関数
export function moveCameraInsideSphere(
  spherePosition: Vector3,
  sphereRotation: Euler,
  onComplete: () => void
) {
  // パノラマ正面の補正:
  // SphereGeometry の UV では等角画像の中央(U=0.5)がローカル +X 方向に
  // マッピングされる一方、カメラの前方は -Z 方向。両者は90°ずれているため、
  // そのまま sphereRotation.y を使うと入った瞬間に正面ではなく真横を向く。
  // -π/2 補正することでカメラがパノラマ正面を向くようにする。
  animateCameraTo(
    spherePosition.clone(),
    {
      x: sphereRotation.x,
      y: sphereRotation.y - Math.PI / 2,
      z: sphereRotation.z,
    },
    onComplete
  );
}
