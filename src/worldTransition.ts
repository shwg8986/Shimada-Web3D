// ワールド切り替えの演出。切り替え直前の画面を写し取り、次の景色の上に重ねて溶かしていく。
//  - 海 → 滝: 今の景色が細い光の糸になって、上から流れ落ちる
//  - 滝 → 海: 波打つ水面が下からせり上がり、通り過ぎたところから海が現れる
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { renderer } from "./setup.ts";

const DURATION = { falls: 2.1, ocean: 1.8 };

const material = new THREE.ShaderMaterial({
  uniforms: {
    uPrevious: { value: null },
    uProgress: { value: 0 },
    uToFalls: { value: 1 },
    uReduced: { value: 0 },
    uSize: { value: new THREE.Vector2(1, 1) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = vec4(position.xy, 0.0, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D uPrevious;
    uniform float uProgress;
    uniform float uToFalls;
    uniform float uReduced;
    uniform vec2 uSize;
    varying vec2 vUv;

    float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
    float noise(float x) {
      float i = floor(x);
      float f = fract(x);
      return mix(hash(i), hash(i + 1.0), f * f * (3.0 - 2.0 * f));
    }

    // 戻り値: rgb = 加える色（乗算済み） / a = 前の景色を残す割合
    vec4 dissolveToFalls() {
      float thread = floor(vUv.x * uSize.x / 2.0);
      float seed = hash(thread);
      float delay = noise(vUv.x * 5.0) * 0.45 + noise(vUv.x * 19.0 + 7.0) * 0.2 + seed * 0.35;
      float front = uProgress * 1.75 - delay * 0.7;
      float ahead = (1.0 - vUv.y) - front; // 正: まだ前の景色

      // 境目の近くでは、前の景色の色が糸を引いて下へ伸びる
      float pull = exp(-max(ahead, 0.0) * 9.0) * smoothstep(0.0, 0.15, uProgress);
      vec3 old = texture2D(uPrevious, vec2(vUv.x, min(vUv.y + pull * (0.05 + seed * 0.16), 1.0))).rgb;
      float keep = smoothstep(-0.05 - seed * 0.22, 0.02, ahead);

      float trail = exp(-max(-ahead, 0.0) * (7.0 + seed * 9.0)) * step(ahead, 0.0);
      float spark = exp(-abs(ahead) * 90.0);
      float line = pow(seed, 5.0);
      vec3 tint = mix(old, vec3(0.72, 0.86, 1.0), 0.55);
      float fade = 1.0 - smoothstep(0.75, 1.0, uProgress);
      return vec4(old * keep + tint * (trail * line * 0.55 + spark * line * 0.8) * fade, keep);
    }

    vec4 dissolveToOcean() {
      float x = vUv.x * uSize.x / uSize.y;
      float wave = sin(x * 3.1 + uProgress * 7.0) * 0.022
        + sin(x * 7.3 - uProgress * 9.0) * 0.009
        + sin(x * 17.0 + uProgress * 12.0) * 0.003;
      float above = vUv.y - (uProgress * 1.16 - 0.08) - wave; // 正: まだ水の上
      float keep = smoothstep(-0.16, 0.0, above);

      // 水面のすぐ下は、沈んでいく前の景色が揺らいで見える
      float under = 1.0 - step(0.0, above);
      vec2 bend = vec2(sin(vUv.y * 60.0 + uProgress * 20.0) * 0.006, -above * 0.5) * under;
      vec3 old = texture2D(uPrevious, clamp(vUv + bend, 0.0, 1.0)).rgb;
      old = mix(old, old * vec3(0.72, 0.92, 1.0), under);

      float surface = exp(-abs(above) * uSize.y * 0.45);
      float glow = exp(-abs(above) * 26.0) * 0.16;
      float shimmer = 0.55 + 0.45 * sin(x * 11.0 + uProgress * 15.0);
      return vec4(old * keep + vec3(1.0, 0.93, 0.84) * (surface * shimmer * 0.75 + glow), keep);
    }

    void main() {
      if (uReduced > 0.5) {
        float keep = 1.0 - smoothstep(0.0, 0.5, uProgress);
        gl_FragColor = vec4(texture2D(uPrevious, vUv).rgb * keep, keep);
      } else {
        gl_FragColor = uToFalls > 0.5 ? dissolveToFalls() : dissolveToOcean();
      }
    }
  `,
  transparent: true,
  depthTest: false,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.OneMinusSrcAlphaFactor,
});

const quad = new FullScreenQuad(material);
const origin = new THREE.Vector2();
let previous: THREE.FramebufferTexture | null = null;
let duration = 0;
let time = 0;
let onFinish: (() => void) | null = null;

// 描画した直後（同じフレーム内）に呼ぶ。いま画面に出ている絵を写し取って演出を始める
export function startTransition(to: "falls" | "ocean", finish: () => void) {
  const size = renderer.getDrawingBufferSize(material.uniforms.uSize.value);
  previous = new THREE.FramebufferTexture(size.x, size.y);
  renderer.copyFramebufferToTexture(origin, previous);

  material.uniforms.uPrevious.value = previous;
  material.uniforms.uToFalls.value = to === "falls" ? 1 : 0;
  material.uniforms.uReduced.value = window.matchMedia(
    "(prefers-reduced-motion: reduce)"
  ).matches
    ? 1
    : 0;
  duration = DURATION[to];
  time = 0;
  onFinish = finish;
}

// 次の景色を描いた後に重ねる
export function renderTransition(delta: number) {
  if (!previous) return;
  time += Math.min(delta, 1 / 30); // 最初の重い1フレームで演出が飛ばないようにする
  const t = Math.min(time / duration, 1);
  // 出だしで止まって見えないよう、緩急は控えめにする
  material.uniforms.uProgress.value = THREE.MathUtils.lerp(
    t,
    t * t * (3 - 2 * t),
    0.45
  );

  const autoClear = renderer.autoClear;
  renderer.autoClear = false;
  quad.render(renderer);
  renderer.autoClear = autoClear;

  if (t === 1) {
    previous.dispose();
    previous = null;
    onFinish?.();
  }
}
