import { Vector3 } from "three";

// 滝のワールドでの球体の位置（作成順）。岩壁の段の上に、高さも間隔もばらして置く。
// この位置の岩は fallsWorld.ts 側で自動的にくぼませる
export const FALLS_SPHERE_RADIUS = 2.8; // 海では5

export const FALLS_SPHERE_POSITIONS = [
  new Vector3(-9.8, 20, -31.5),
  new Vector3(28, 17, -24.5),
  new Vector3(12, 33.5, -39),
  new Vector3(-28, 31.5, -12),
  new Vector3(-21, 16, -13),
];
