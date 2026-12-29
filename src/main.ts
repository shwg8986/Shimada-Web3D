/*
学び

<ビルド時におけるパスの設定について>
相対パス: ビルド時に問題になることが多いので、できるだけ避ける。
絶対パス: ビルド時に問題が発生しにくい。

相対パスを用いる場合は、import.meta.urlで現在のモジュールのURLを取得し、new URLを使用することでファイルパスの解決に役立つ
 */

import "./style.css";
import * as THREE from "three";
import {
  waitForLoadingText,
  hideLoadingScreen,
  startIntroAnimation,
} from "./loadingAnimation";
import { FontLoader, Font } from "three/addons/loaders/FontLoader.js";

import {
  setupScene,
  setupCamera,
  setupRenderer,
  setupControls,
  setUpCompass,
  setupWater,
  setupSkybox,
  setupLights,
  scene,
  camera,
  renderer,
  controls,
  water,
  oceanWorld,
} from "./setup.ts";

import {
  videoSpheres,
  imageSpheres,
  loadDrones,
} from "./objCreateFunc.ts";

import {
  createPlanesWithVideos,
  createVideoSpheres_PC,
  createImageSpheres_PC_smartPhone,
  createImageSpheres_smartPhone,
} from "./objCreate.ts";

import {
  updateDrones,
  updateCompass,
  updateCameraControls,
  updateSpheres,
  updateGeometricArt,
  isInsideAnySphere,
} from "./objMove.ts";

import { initOverlay } from "./overlay.ts";

import { setupEventListeners, initializeAccordions } from "./eventListeners.ts";

import { isMobile } from "./utils.ts";
import { isCameraMoving } from "./cameraMoveControls.ts";

// 追加演出系モジュール
import { initTimeOfDay } from "./timeOfDay.ts";
import { initParticles, updateParticles } from "./particles.ts";
import { initWaterRipples, updateWaterRipples } from "./waterRipples.ts";
import { initClickMarkers, updateClickMarkers } from "./clickMarkers.ts";
import { initXR, updateXR } from "./xr.ts";

// ワールドの切り替え・操作方法の画面
import {
  getCurrentWorld,
  initWorldSwitch,
  updateWorldSwitch,
} from "./worlds.ts";
import { renderTransition } from "./worldTransition.ts";
import { prepareFalls, updateFallsWorld } from "./fallsWorld.ts";
import { renderFalls } from "./fallsRender.ts";
import { initHelp, isHelpOpen } from "./help.ts";
import {
  resetResolutionTimer,
  updateResolution,
} from "./adaptiveResolution.ts";

// 2D表示モード（2D⇔3D切り替え）
import { init2DMode, is2DMode } from "./mode2d.ts";

// グローバル変数の定義
let font: Font | undefined;

// 通信が遅いときに、読み込み画面のまま待たせる上限
const MAX_ASSET_WAIT_MS = 8000;

async function init() {
  try {
    // 画面の操作に関わるものは、3Dの準備より先に使える状態にする
    initializeAccordions();
    initOverlay();

    setupScene(); // シーンの設定
    setupCamera(); // カメラの設定
    setupRenderer(); // レンダラーの設定
    setupControls(); // カメラ制御の設定
    setUpCompass(); // コンパスの設定
    setupWater(); // 水面の設定
    setupSkybox(); // 空の設定
    setupEventListeners(); // イベントリスナーの設定
    init2DMode();
    initWorldSwitch();
    initHelp();
    setupEnvironment();

    await Promise.race([
      setupSpheres(),
      new Promise((resolve) => setTimeout(resolve, MAX_ASSET_WAIT_MS)),
    ]);

    // 読み込み画面の裏で描画を始め、最初の重い1フレームを済ませておく
    animate();
  } catch (error) {
    console.error("初期化エラー:", error);
  }

  await waitForLoadingText();
  hideLoadingScreen();
  if (!camera) return;
  startIntroAnimation();

  // 切り替えを待たせないよう、落ち着いた頃に滝のワールドを裏で用意しておく
  if (!is2DMode()) {
    window.setTimeout(() => prepareFalls().catch(console.error), 3500);
  }
}

// フォントの読み込み。失敗したら1度だけ読み直し、それでも駄目なら文字なしで続ける
async function loadFont() {
  const url = new URL(
    "../fonts/helvetiker_regular.typeface.json",
    import.meta.url
  ).toString();
  const fontLoader = new FontLoader();
  try {
    font = await fontLoader.loadAsync(url).catch(() => fontLoader.loadAsync(url));
  } catch (error) {
    console.error("フォントを読み込めませんでした:", error);
  }
}

// 360度の画像・動画の球体（名前の立体文字にフォントが必要）
async function setupSpheres() {
  await loadFont();
  createImageSpheres_PC_smartPhone(); // 画像球体の作成
  if (isMobile()) {
    createImageSpheres_smartPhone(); // 画像球体の作成
  } else {
    createVideoSpheres_PC(); // ビデオ球体の作成
  }
}

// 環境オブジェクトの初期設定
function setupEnvironment() {
  createPlanesWithVideos(); // 幾何学アートパネルの作成
  loadDrones().catch(console.error); // ドローンの読み込み
  setupLights(); // ライトの設定
  initTimeOfDay(); // 夕焼けの空
  initParticles(); // ドローンの軌跡・弾ける粒子
  initWaterRipples(); // カーソルに反応する水面の波紋
  initClickMarkers(); // クリック可能を示す▽マーカー
  initXR(); // WebXR（VR）対応
}

// アニメーションの処理

function animate() {
  const clock = new THREE.Clock();
  let frame = 0;
  // WebXR ではブラウザの XR フレームループを使う必要があるため、
  // requestAnimationFrame ではなく renderer.setAnimationLoop を用いる。
  // （非XR時も内部的に rAF で動作する）
  renderer.setAnimationLoop(() => {
    // 2D表示中は3Dの更新・描画を止めて負荷を抑える（VRプレゼン中は除く）
    if (is2DMode() && !renderer.xr.isPresenting) {
      clock.getDelta(); // 復帰時にdeltaが跳ねないように読み捨てる
      return;
    }
    // 文章を読んでいる間は背景がほぼ隠れるので、描く回数を4分の1にして電池を節約する
    const isReading =
      !isCameraMoving() &&
      (isHelpOpen() || document.body.classList.contains("overlay-open"));
    if (isReading && !renderer.xr.isPresenting && ++frame % 4 !== 0) return;

    const frameTime = clock.getDelta();
    const deltaTime = Math.min(frameTime, 0.1);
    const elapsedTime = clock.elapsedTime;

    // 360度の球体とその目印は、どちらのワールドにもある
    updateSpheres(videoSpheres, elapsedTime, 1.5, 1.0);
    updateSpheres(imageSpheres, elapsedTime, 1.5, 1.0);
    updateClickMarkers(elapsedTime);

    const isOcean = getCurrentWorld() === "ocean";
    const isInside = isInsideAnySphere();
    // 球体の中からは見えない海と、その映り込みは描かない
    oceanWorld.visible = isOcean && !isInside;
    if (isOcean && !isInside) {
      updateOcean(deltaTime, elapsedTime);
    } else if (!isOcean) {
      updateFallsWorld(deltaTime);
    }

    // VR 移動（プレゼンテーション中のみ動作）
    updateXR(deltaTime);

    // カメラの移動処理（VR中は Dolly 側で移動するのでスキップ）
    if (controls && !renderer.xr.isPresenting) {
      updateCameraControls(controls, deltaTime);
    }

    // コンパスの向きを更新
    updateCompass();

    if (isOcean) {
      renderer.render(scene, camera);
    } else {
      renderFalls(deltaTime, isInside);
    }
    if (!renderer.xr.isPresenting) {
      renderTransition(deltaTime);
      updateWorldSwitch(deltaTime);
      const isSwitching = document.body.classList.contains("world-switching");
      if (isReading || isSwitching || document.hidden) resetResolutionTimer();
      else updateResolution(frameTime);
    }
  });
}

// 海のワールドの更新
function updateOcean(deltaTime: number, elapsedTime: number) {
  updateDrones(elapsedTime);
  updateGeometricArt(deltaTime); // 幾何学アート

  // パーティクル・水面の波紋
  updateParticles(deltaTime);
  updateWaterRipples(deltaTime);
  water.material.uniforms["time"].value += deltaTime;
}

// 初期化関数の呼び出し
init();

export { font };
