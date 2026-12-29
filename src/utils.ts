import * as THREE from "three";
import { camera } from "./setup.ts";
import { tabObjects, videoSpheres, imageSpheres } from "./objCreateFunc.ts";
import {
  isCameraMoving,
  moveCameraInsideSphere,
  moveCameraTo,
} from "./cameraMoveControls.ts";
import { showContent } from "./overlay.ts";
import { getCurrentWorld } from "./worlds.ts";
import { pickFalls, sendPulse } from "./fallsWorld.ts";

const raycaster = new THREE.Raycaster();
const mouse = new THREE.Vector2();

// カメラが360球体の中にいるか。
// 中にいるときに球体自身がクリック対象になると、視点が正面へ引き戻されてしまう。
function isCameraInsideSphere() {
  return [...videoSpheres, ...imageSpheres].some(
    (sphere) =>
      camera.position.distanceTo(sphere.position) < sphere.userData.radius
  );
}

// クリック・タップを処理する関数
export function handleInteraction(clientX: number, clientY: number) {
  if (isCameraMoving()) return;

  mouse.x = (clientX / window.innerWidth) * 2 - 1;
  mouse.y = -(clientY / window.innerHeight) * 2 + 1;
  raycaster.setFromCamera(mouse, camera);

  if (isCameraInsideSphere()) return;

  const isFalls = getCurrentWorld() === "falls";
  const [hit] = raycaster.intersectObjects([
    ...videoSpheres,
    ...imageSpheres,
    ...(isFalls ? [] : tabObjects),
  ]);

  // 滝のワールドでは、球体が手前になければ岩や水面に光の波紋を広げる
  const fallsPoint = isFalls ? pickFalls(raycaster, hit) : null;
  if (fallsPoint) {
    sendPulse(fallsPoint);
    return;
  }
  if (!hit) return;

  const { position, rotation, userData } = hit.object;
  if (userData.video || userData.isImage) {
    userData.loadDetail?.(); // 移動している間に高精細な写真を読み始める
    moveCameraInsideSphere(position, rotation, () => {});
  } else if (userData.contentId) {
    moveCameraTo(position, rotation.clone(), () =>
      showContent(userData.contentId)
    );
  }
}

// スマホとPCの判定
export function isMobile() {
  const userAgent = navigator.userAgent || navigator.vendor;
  return /android|webos|iphone|ipad|ipod|blackberry|iemobile|opera mini/i.test(
    userAgent
  );
}
