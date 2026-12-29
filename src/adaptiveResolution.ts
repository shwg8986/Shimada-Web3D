// 描画が追いつかない端末では、少しずつ解像度を下げてなめらかさを優先する
import { renderer } from "./setup.ts";
import { isMobile } from "./utils.ts";

const WINDOW_SECONDS = 2;
const SLOW_FRAME = 1 / 42;
const STEP = 0.25;

let scale = 2; // 高精細なスマホで負荷が跳ね上がらないよう、最初から2倍を上限にする
let seconds = 0;
let frames = 0;
let frameBeforeStep = 0; // 直前に下げたときの1フレームの時間（0 = 下げていない）
let isSettled = false;

export function getPixelRatio() {
  return Math.min(window.devicePixelRatio, scale);
}

function setScale(value: number) {
  scale = value;
  renderer.setPixelRatio(getPixelRatio());
}

export function resetResolutionTimer() {
  seconds = 0;
  frames = 0;
}

export function updateResolution(delta: number) {
  if (isSettled) return;
  // タブの切り替えや読み込みによる一時的な停止は数えない
  if (delta > 0.25) return resetResolutionTimer();
  seconds += delta;
  frames++;
  if (seconds < WINDOW_SECONDS) return;
  const frame = seconds / frames;
  resetResolutionTimer();

  // 下げても速くならないなら原因は解像度ではない（省電力モードの30fps制限など）ので元に戻す
  if (frameBeforeStep && frame > frameBeforeStep * 0.93) {
    setScale(scale + STEP);
    isSettled = true;
    return;
  }
  frameBeforeStep = 0;
  const lowest = isMobile() ? 1.25 : 1;
  const current = getPixelRatio();
  if (frame < SLOW_FRAME || current - STEP < lowest) return;
  frameBeforeStep = frame;
  setScale(current - STEP);
}
