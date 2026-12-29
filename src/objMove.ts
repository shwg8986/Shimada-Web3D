import {
  Mesh,
  Vector3,
  SphereGeometry,
  Group,
  MathUtils,
  Frustum,
  Matrix4,
} from "three";
import { PointerLockControls } from "three/addons/controls/PointerLockControls.js";
import { getMoveInput } from "./cameraMoveControls.ts";
import { getCurrentWorld } from "./worlds.ts";
import { canStandInFalls } from "./fallsWorld.ts";
import { FALLS_SPHERE_RADIUS } from "./fallsLayout.ts";
import { camera, compassNeedle } from "./setup.ts";
import {
  drone1,
  drone2,
  tabObjects,
  PROP_SPIN_SPEED,
  type NameLetter,
} from "./objCreateFunc.ts";
import { isMobile } from "./utils.ts";

// ワールド座標計算用の使い回しベクトル
const _tmpCamWorld = new Vector3();

// ===== 動画再生UI（再生ボタン・読み込み中表示）の制御 =====
// 現在カメラが入っている動画球体。再生ボタンのクリック対象を保持する。
let activeVideoSphere: Mesh | null = null;

const getPlayButton = () => document.getElementById("play-button");
const getVideoLoading = () => document.getElementById("video-loading");

function showPlayButton() {
  const el = getPlayButton();
  if (el) el.style.display = "flex";
}
function hidePlayButton() {
  const el = getPlayButton();
  if (el) el.style.display = "none";
}
function showVideoLoading() {
  const el = getVideoLoading();
  if (el) el.style.display = "flex";
}
function hideVideoLoading() {
  const el = getVideoLoading();
  if (el) el.style.display = "none";
}

// 再生ボタンにクリックイベントを配線する（初期化時に1度だけ呼ぶ）
export function initVideoPlaybackControls() {
  const playButton = getPlayButton();
  if (!playButton) return;

  playButton.addEventListener("click", () => {
    if (!activeVideoSphere) return;
    const sphere = activeVideoSphere;
    const video = sphere.userData.video as HTMLVideoElement;

    hidePlayButton();
    showVideoLoading(); // クリック直後は読み込み中を表示

    // 動画ごとに1度だけ playing / waiting を監視して読み込み中表示を切り替える
    if (!sphere.userData.uiListenersAttached) {
      video.addEventListener("playing", () => {
        if (activeVideoSphere === sphere) hideVideoLoading();
      });
      video.addEventListener("waiting", () => {
        if (activeVideoSphere === sphere) showVideoLoading();
      });
      sphere.userData.uiListenersAttached = true;
    }

    sphere.userData.isPlaying = true;
    const playPromise = video.play();
    if (playPromise && typeof playPromise.catch === "function") {
      playPromise.catch(() => {
        // 再生開始に失敗したら再生ボタンに戻す
        if (activeVideoSphere === sphere) {
          hideVideoLoading();
          showPlayButton();
          sphere.userData.isPlaying = false;
        }
      });
    }
  });
}

// ドローンの位置を更新する関数
export function updateDrones(elapsedTime: number) {
  if (drone1 && drone2) {
    drone1.position.x =
      100 * Math.sin(elapsedTime * 0.5) + 5 * Math.cos(elapsedTime * 1.2);
    drone1.position.y = 60 + 5 * Math.sin(elapsedTime * 0.7);
    drone1.position.z =
      -200 * Math.cos(elapsedTime * 0.3) + -5 * Math.sin(elapsedTime * 1.5);

    drone2.position.x =
      -50 * Math.sin(elapsedTime * 0.5) - 10 * Math.cos(elapsedTime * 1.2);
    drone2.position.y = 90 + 10 * Math.sin(elapsedTime * 0.7);
    drone2.position.z =
      100 * Math.cos(elapsedTime * 0.3) + 10 * Math.sin(elapsedTime * 1.5);

    // プロペラを回転させる
    spinPropellers(drone1, elapsedTime);
    spinPropellers(drone2, elapsedTime);
  }
}

// ドローンに取り付けた疑似プロペラを回転させる
function spinPropellers(drone: Group, elapsedTime: number) {
  const propellers = drone.userData.propellers as Group[] | undefined;
  if (!propellers) return;
  propellers.forEach((propeller) => {
    const dir = propeller.userData.spinDir ?? 1;
    propeller.rotation.y = elapsedTime * PROP_SPIN_SPEED * dir;
  });
}

// コンパスの向きを更新する関数
export function updateCompass() {
  // カメラの向きを取得
  const direction = new Vector3();
  camera.getWorldDirection(direction);
  // 方位角を計算
  const angle = Math.atan2(direction.x, direction.z);
  const degree = angle * (180 / Math.PI) + 180;
  // 方位磁針の針を回転
  compassNeedle.style.transform = `rotate(${-degree}deg)`;
}

// カメラの移動を更新する関数
const MOVE_SPEED = 12; // 1秒あたりの移動距離（画面のリフレッシュレートに依存させない）
const _previousPosition = new Vector3();

export function updateCameraControls(
  controls: PointerLockControls,
  deltaTime: number
) {
  const input = getMoveInput();
  if (input.x === 0 && input.y === 0) return;

  _previousPosition.copy(camera.position);
  controls.moveForward(input.y * MOVE_SPEED * deltaTime);
  controls.moveRight(input.x * MOVE_SPEED * deltaTime);

  // 滝のワールドでは岩の中へ入らないようにする
  if (getCurrentWorld() === "falls" && !canStandInFalls(camera.position)) {
    camera.position.copy(_previousPosition);
  }
}

const NAME_MIN_PIXELS = isMobile() ? 6 : 8; // 遠くからでも読める文字の大きさ
const NAME_FALLS_SCALE = 0.3; // 近づいたときの文字の大きさ（海を1とする）

// 球体の名前の並べ方。
//  海: 1文字ずつ、球のまわりの傾いた軌道を公転する
//  滝: 遠くから見上げるため、球のすぐ下に1行でカメラへ向け、距離に応じて大きくする
function updateNameLabel(sphere: Mesh, elapsedTime: number, distance: number) {
  const label = sphere.userData.nameLabel as Group | undefined;
  if (!label) return;
  const letters = label.userData.letters as NameLetter[];

  if (getCurrentWorld() === "ocean") {
    const orbitRadius = 6; // 公転の半径
    const orbitSpeed = 1.5; // 公転の速度
    label.position.copy(sphere.position);
    label.rotation.set(0, 0, 0);
    label.scale.setScalar(1);
    letters.forEach(({ mesh }, index) => {
      const angle = orbitSpeed * elapsedTime - index * 0.2; // 文字ごとに逆方向にずらす
      const rise = orbitRadius * Math.sin(angle);
      mesh.position.set(orbitRadius * Math.cos(angle), rise, rise);
      mesh.rotation.copy(sphere.rotation);
    });
    return;
  }

  const unitsPerPixel =
    (2 * Math.tan(MathUtils.degToRad(camera.fov / 2)) * distance) /
    window.innerHeight;
  const scale = Math.max(NAME_FALLS_SCALE, NAME_MIN_PIXELS * unitsPerPixel);
  label.position.copy(sphere.position);
  label.position.y -= sphere.userData.radius + 0.4 + scale;
  label.scale.set(scale, scale, 0.01); // 厚みをなくして細い字に見せる
  camera.getWorldQuaternion(label.quaternion);
  letters.forEach(({ mesh, x }) => {
    mesh.position.set(x, 0, 0);
    mesh.rotation.set(0, 0, 0);
  });
}

export function updateSpheres(
  spheres: Mesh[],
  elapsedTime: number,
  amplitude: number,
  frequency: number
) {
  const yOffset = amplitude * Math.sin(frequency * elapsedTime);

  // VR中はカメラが Dolly の子になるため、ローカルではなくワールド座標で判定する。
  // （デスクトップではカメラの親がシーンなのでワールド=ローカルで挙動は不変）
  const camWorld = camera.getWorldPosition(_tmpCamWorld);

  const world = getCurrentWorld();

  spheres.forEach((sphere) => {
    const initialPosition: Vector3 = sphere.userData.homes[world];
    sphere.position.x = initialPosition.x;
    sphere.position.z = initialPosition.z;
    const baseRadius = (sphere.geometry as SphereGeometry).parameters.radius;
    sphere.userData.radius = world === "falls" ? FALLS_SPHERE_RADIUS : baseRadius;
    sphere.scale.setScalar(sphere.userData.radius / baseRadius);

    // カメラが球体の中にいるかどうかをチェック
    const distanceToCamera = camWorld.distanceTo(sphere.position);
    const isInsideSphere = distanceToCamera < sphere.userData.radius;

    // 状態が変わったときだけ処理を実行
    if (isInsideSphere) {
      if (currentSphere !== sphere) enterSphere(sphere);
    } else if (currentSphere === sphere) {
      leaveSpheres();
    }

    // 滝では名前を最前面に描くので、球体の中から透けて見えないように隠す
    if (sphere.userData.nameLabel) {
      sphere.userData.nameLabel.visible = world === "ocean" || !currentSphere;
    }

    if (!isInsideSphere) {
      sphere.position.y = initialPosition.y + yOffset;
      if (sphere.userData.metalBox) {
        const radius = (sphere.geometry as SphereGeometry).parameters.radius;
        sphere.userData.metalBox.position.set(
          initialPosition.x,
          initialPosition.y - radius - 2 + yOffset,
          initialPosition.z
        );
      }

      updateNameLabel(sphere, elapsedTime, distanceToCamera);
    } else {
      sphere.position.y = initialPosition.y;
      if (sphere.userData.metalBox) {
        sphere.userData.metalBox.position.y =
          initialPosition.y - sphere.userData.radius - 1;
      }
    }
  });
}

// 現在カメラが入っている360球体
let currentSphere: Mesh | null = null;

// 球体の中にいる間は back ボタンだけを出し、ほかのUIはすべて隠す（style.css）
function setInsideSphereUI(isInside: boolean) {
  document.body.classList.toggle("inside-sphere", isInside);
}

function enterSphere(sphere: Mesh) {
  leaveSpheres();
  currentSphere = sphere;
  setInsideSphereUI(true);
  sphere.userData.loadDetail?.();
  if (sphere.userData.video) {
    // 自動再生はせず、再生ボタンを表示してユーザーのクリックを待つ
    activeVideoSphere = sphere;
    showPlayButton();
  }
}

export function isInsideAnySphere() {
  return currentSphere !== null;
}

// 球体から出たときの後始末（動画の停止・UIの復帰）
export function leaveSpheres() {
  const sphere = currentSphere;
  if (!sphere) return;
  currentSphere = null;
  activeVideoSphere = null;
  setInsideSphereUI(false);
  sphere.userData.releaseDetail?.();
  hidePlayButton();
  hideVideoLoading();
  if (sphere.userData.isPlaying) {
    sphere.userData.video.pause();
    sphere.userData.isPlaying = false;
  }
}

// 幾何学アートの更新関数
let frameCount = 0;
const _frustum = new Frustum();
const _viewProjection = new Matrix4();
export function updateGeometricArt(deltaTime: number) {
  frameCount++;
  // スマホでは3フレームに1回。5枚を同じフレームで描かないよう順番にずらす
  const interval = isMobile() ? 3 : 1;
  _frustum.setFromProjectionMatrix(
    _viewProjection.multiplyMatrices(
      camera.projectionMatrix,
      camera.matrixWorldInverse
    )
  );

  tabObjects.forEach((plane, index) => {
    if ((frameCount + index) % interval !== 0) return;
    if (!_frustum.intersectsObject(plane)) return; // 見えていない絵は描き直さない
    if (plane.userData.artGenerator && plane.userData.artTexture) {
      plane.userData.artGenerator.update(deltaTime * interval);
      // パターンを再描画
      plane.userData.artGenerator.draw(plane.userData.artType);
      // テクスチャを更新
      plane.userData.artTexture.needsUpdate = true;
    }
  });
}
