import * as THREE from "three";
import { camera, renderer } from "./setup.ts";
import { handleInteraction, isMobile } from "./utils.ts";
import {
  onMouseWheel,
  onKeyDown,
  onKeyUp,
  setupJoystick,
  moveCameraHome,
  setCameraFov,
  rotateCameraByDrag,
  clearMoveInput,
} from "./cameraMoveControls.ts";
import { videoSpheres, imageSpheres, tabObjects } from "./objCreateFunc.ts";
import { initVideoPlaybackControls } from "./objMove.ts";
import { cancelIntroAnimation } from "./loadingAnimation.ts";
import { getCurrentWorld, getWorldHome } from "./worlds.ts";
import { getPixelRatio } from "./adaptiveResolution.ts";

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// これ以上動いたらクリックではなくドラッグとみなす（px）
const DRAG_THRESHOLD = { mouse: 5, touch: 10 };

// 画面に触れているポインタ（マウスは1つ、タッチは指の本数ぶん）
const pointers = new Map<number, { x: number; y: number }>();
let pressStart = { x: 0, y: 0 };
let isDragging = false;
let pinchDistance = 0;

function currentPinchDistance() {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function onPointerDown(event: PointerEvent) {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });

  if (pointers.size === 1) {
    pressStart = { x: event.clientX, y: event.clientY };
    isDragging = false;
  } else {
    isDragging = true; // 2本指になった時点でタップではない
    if (pointers.size === 2) pinchDistance = currentPinchDistance();
  }
}

function onPointerMove(event: PointerEvent) {
  const pointer = pointers.get(event.pointerId);
  if (!pointer) {
    updateHoverCursor(event);
    return;
  }

  const deltaX = event.clientX - pointer.x;
  const deltaY = event.clientY - pointer.y;
  pointer.x = event.clientX;
  pointer.y = event.clientY;

  if (pointers.size === 2) {
    const distance = currentPinchDistance();
    setCameraFov(camera.fov - (distance - pinchDistance) * 0.1);
    pinchDistance = distance;
    return;
  }
  if (pointers.size > 2) return;

  if (!isDragging) {
    const threshold =
      event.pointerType === "mouse" ? DRAG_THRESHOLD.mouse : DRAG_THRESHOLD.touch;
    isDragging =
      Math.hypot(event.clientX - pressStart.x, event.clientY - pressStart.y) >
      threshold;
  }
  if (isDragging) rotateCameraByDrag(deltaX, deltaY);
}

function onPointerUp(event: PointerEvent) {
  if (!pointers.delete(event.pointerId)) return;
  if (pointers.size === 0 && !isDragging) {
    handleInteraction(event.clientX, event.clientY);
  }
}

function onPointerCancel(event: PointerEvent) {
  pointers.delete(event.pointerId);
}

// ウィンドウリサイズ時の処理
function onWindowResize() {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();

  if (renderer.xr.isPresenting) return; // VR中の解像度はヘッドセット側が決める
  renderer.setPixelRatio(getPixelRatio());
  renderer.setSize(window.innerWidth, window.innerHeight);
}

// マウスホバー時の処理
function updateHoverCursor(event: PointerEvent) {
  const canvas = event.currentTarget as HTMLElement;
  mouse.x = (event.clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(event.clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);

  const intersects = raycaster.intersectObjects([
    ...videoSpheres,
    ...imageSpheres,
    ...(getCurrentWorld() === "ocean" ? tabObjects : []),
  ]);
  canvas.style.cursor = intersects.length > 0 ? "pointer" : "default";
}

// イベントリスナーの設定
export function setupEventListeners() {
  const canvas = document.getElementById(
    "canvasContainer"
  ) as HTMLCanvasElement;

  const header = document.querySelector(".header");
  if (isMobile()) header?.classList.add("mobile-header");

  // どこかをポインタ操作したらイントロ演出を即中断する
  // （canvas外のUI: タブ・ヘッダー・backボタン等のクリックも対象）
  document.addEventListener("pointerdown", () => cancelIntroAnimation(), {
    passive: true,
    capture: true,
  });

  // マウス・タッチ共通のポインタイベント
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerCancel);

  // キーボードイベント
  document.addEventListener("keydown", () => cancelIntroAnimation(), {
    passive: true,
  });
  document.addEventListener("keydown", onKeyDown, { passive: true });
  document.addEventListener("keyup", onKeyUp, { passive: true });
  window.addEventListener("blur", clearMoveInput);

  // マウスホイールイベント
  canvas.addEventListener("wheel", onMouseWheel, { passive: true });

  // ヘッダーまたはバックボタンをクリックしたときにカメラをリセット
  const resetCamera = () => {
    moveCameraHome(getWorldHome());
    setCameraFov(75);
  };
  header?.addEventListener("click", resetCamera);
  document
    .getElementById("back-button")
    ?.addEventListener("click", resetCamera);

  // リサイズイベント
  window.addEventListener("resize", onWindowResize);

  setupJoystick();

  // 動画の再生ボタンを配線
  initVideoPlaybackControls();
}

// アコーディオンの初期化
export function initializeAccordions() {
  document.querySelectorAll(".accordion").forEach((accordion) => {
    const header = accordion.querySelector(".accordion-header");
    const content = accordion.querySelector(".accordion-content");
    const toggle = accordion.querySelector(".accordion-toggle");
    if (!header || !content || !toggle) return;

    header.addEventListener("click", () => {
      const isActive = content.classList.toggle("active");
      toggle.innerHTML = isActive ? "&#9660;" : "&#9650;";
    });
  });
}
