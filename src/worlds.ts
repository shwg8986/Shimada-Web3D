// 3Dワールド（海／滝）の切り替え
import * as THREE from "three";
import { camera, oceanWorld, renderer } from "./setup.ts";
import {
  getFallsHome,
  hurryFalls,
  prepareFalls,
  setFallsVisible,
} from "./fallsWorld.ts";
import {
  cancelCameraMove,
  clearMoveInput,
  setCameraFov,
} from "./cameraMoveControls.ts";
import { leaveSpheres } from "./objMove.ts";
import { setSphereTextStyle } from "./objCreateFunc.ts";
import { startTransition } from "./worldTransition.ts";

export type WorldId = "ocean" | "falls";

const OCEAN_HOME = new THREE.Vector3(0, 10, 0);

let currentWorld: WorldId = "ocean";
let isSwitching = false;
let pendingWorld: WorldId | null = null;

export function getCurrentWorld() {
  return currentWorld;
}

// 現在のワールドの初期位置
export function getWorldHome() {
  return currentWorld === "ocean" ? OCEAN_HOME : getFallsHome();
}

function updateWorldButton() {
  // ボタンはアイコンだけなので、読み上げとツールチップで行き先を伝える
  const button = document.getElementById("world-toggle");
  const label =
    currentWorld === "ocean" ? "滝のワールドへ移動" : "海のワールドへ移動";
  button?.setAttribute("aria-label", label);
  button?.setAttribute("title", label);
}

function applyWorld(world: WorldId) {
  currentWorld = world;
  leaveSpheres(); // 360球体の中にいた場合の動画・ボタン表示を片付ける
  oceanWorld.visible = world === "ocean";
  setFallsVisible(world === "falls");
  setSphereTextStyle(world === "falls" ? 0xf3efff : 0x000000, world === "falls");
  document.body.classList.toggle("world-falls", world === "falls");

  cancelCameraMove();
  clearMoveInput();
  camera.rotation.set(0, 0, 0);
  setCameraFov(75);
  startGlide();
  updateWorldButton();
}

// ===== 到着時のカメラ: 少し離れた高い所から、ゆっくり初期位置へ寄っていく =====

const GLIDE_SECONDS = 3.4;
const glideFrom = new THREE.Vector3();
const glideTo = new THREE.Vector3();
let glideTime = GLIDE_SECONDS;

function startGlide() {
  glideTo.copy(getWorldHome());
  glideFrom.copy(glideTo);
  glideFrom.y += currentWorld === "falls" ? 9 : 5;
  glideFrom.z += currentWorld === "falls" ? 14 : 7;
  camera.position.copy(glideFrom);
  glideTime = 0;
}

function updateGlide(delta: number) {
  if (glideTime >= GLIDE_SECONDS) return;
  glideTime += Math.min(delta, 1 / 30);
  const t = Math.min(glideTime / GLIDE_SECONDS, 1);
  camera.position.lerpVectors(glideFrom, glideTo, 1 - Math.pow(1 - t, 3));
}

// ===== 切り替え =====

export async function switchWorld(world: WorldId) {
  if (isSwitching || world === currentWorld || renderer.xr.isPresenting) return;
  isSwitching = true;
  document.body.classList.add("world-switching");
  try {
    if (world === "falls") {
      hurryFalls();
      await prepareFalls();
    }
    pendingWorld = world; // 次に描画した直後の updateWorldSwitch で入れ替える
  } catch (error) {
    console.error("ワールドを準備できませんでした:", error);
    finishSwitch();
  }
}

function finishSwitch() {
  isSwitching = false;
  document.body.classList.remove("world-switching");
}

// 毎フレーム、描画の直後に呼ぶ
export function updateWorldSwitch(delta: number) {
  updateGlide(delta);
  if (!pendingWorld) return;
  const world = pendingWorld;
  pendingWorld = null;
  startTransition(world, finishSwitch);
  applyWorld(world);
}

export function initWorldSwitch() {
  document.getElementById("world-toggle")?.addEventListener("click", () => {
    switchWorld(currentWorld === "ocean" ? "falls" : "ocean");
  });
  // 操作が始まったら、カメラの自動移動はその場でやめて操作を優先する
  for (const type of ["pointerdown", "keydown", "wheel"]) {
    window.addEventListener(type, () => (glideTime = GLIDE_SECONDS), {
      passive: true,
      capture: true,
    });
  }
  updateWorldButton();
}
