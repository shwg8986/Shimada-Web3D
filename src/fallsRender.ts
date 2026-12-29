// 滝のワールド専用の描画。光をにじませ（ブルーム）、明るい部分は色を保ったまま丸める。
import * as THREE from "three";
import type { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { scene, camera, renderer } from "./setup.ts";
import { isMobile } from "./utils.ts";

const FinishShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    void main() {
      vec3 color = texture2D(tDiffuse, vUv).rgb;
      // 一番明るい成分を基準に縮めるので、重なった光も白ではなく元の色で残る
      float peak = max(color.r, max(color.g, color.b));
      if (peak > 0.6) color *= (0.6 + 0.4 * (1.0 - exp(-(peak - 0.6) / 0.4))) / peak;
      color *= 1.0 - 0.32 * smoothstep(0.45, 0.95, length(vUv - 0.5) * 1.25);
      gl_FragColor = vec4(color, 1.0);
    }
  `,
};

let composer: EffectComposer | null = null;
const composerSize = new THREE.Vector3(); // z は解像度の倍率
const size = new THREE.Vector2();
const wanted = new THREE.Vector3();

// 重い環境では自動でブルームを切る
const SLOW_FRAME = 1 / 28;
let slowSeconds = 0;
let isTooSlow = false;

// 光のにじみはPCだけで使うので、部品も必要になってから読み込む
async function createComposer() {
  const [
    { EffectComposer },
    { RenderPass },
    { ShaderPass },
    { UnrealBloomPass },
  ] = await Promise.all([
    import("three/addons/postprocessing/EffectComposer.js"),
    import("three/addons/postprocessing/RenderPass.js"),
    import("three/addons/postprocessing/ShaderPass.js"),
    import("three/addons/postprocessing/UnrealBloomPass.js"),
  ]);
  const target = new THREE.WebGLRenderTarget(1, 1, {
    type: THREE.HalfFloatType,
    samples: 4,
  });
  const created = new EffectComposer(renderer, target);
  created.addPass(new RenderPass(scene, camera));
  created.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), 0.24, 0.5, 0.55));
  created.addPass(new ShaderPass(FinishShader));
  composer = created;
  return created;
}

// 切り替えの瞬間に止まらないよう、シェーダーを先に用意しておく
export async function warmUpFalls(group: THREE.Object3D) {
  if (isMobile()) {
    await renderer.compileAsync(group, camera);
    return;
  }
  const { renderTarget1 } = composer ?? (await createComposer());
  const direct = renderer.compileAsync(group, camera);
  // 描画先によってシェーダーの内容が変わるため、ブルーム用の描画先でも用意する
  renderer.setRenderTarget(renderTarget1);
  const bloomed = renderer.compileAsync(group, camera);
  renderer.setRenderTarget(null);
  await Promise.all([direct, bloomed]);
}

export function renderFalls(delta: number, isInsideSphere: boolean) {
  // 360度写真の中では写真本来の明るさを保つ
  if (
    !composer ||
    isMobile() ||
    isTooSlow ||
    isInsideSphere ||
    renderer.xr.isPresenting
  ) {
    renderer.render(scene, camera);
    return;
  }

  slowSeconds = delta > SLOW_FRAME ? slowSeconds + delta : 0;
  if (slowSeconds > 3) isTooSlow = true;

  renderer.getSize(size);
  wanted.set(size.x, size.y, renderer.getPixelRatio());
  if (!wanted.equals(composerSize)) {
    composerSize.copy(wanted);
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(size.x, size.y);
  }
  composer.render(delta);
}
