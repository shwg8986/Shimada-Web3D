import { Vector3, Euler, MathUtils } from "three";
import {
  createPlaneWithGeometricArt,
  createImageSphere,
  createVideoSphere,
} from "./objCreateFunc.ts";
import { font } from "./main.ts";

const pentagon_radius = 50;

// 幾何学アートパネルの作成（旧：ビデオパネル）
export function createPlanesWithVideos() {
  createPlaneWithGeometricArt(
    20,
    10,
    "#ffffff",
    "#000000",
    new Vector3(
      -pentagon_radius * Math.sin(36 * (Math.PI / 180)),
      7,
      -pentagon_radius * Math.sin(54 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(36), 0),
    "content0",
    "ripple",
    "Profile"
  );

  createPlaneWithGeometricArt(
    20,
    10,
    "#ffffff",
    "#000000",
    new Vector3(
      -pentagon_radius * Math.sin(72 * (Math.PI / 180)),
      7,
      pentagon_radius * Math.sin(18 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(108), 0),
    "content1",
    "spiral",
    "Experience"
  );

  createPlaneWithGeometricArt(
    20,
    10,
    "#ffffff",
    "#000000",
    new Vector3(0, 7, pentagon_radius),
    new Euler(0, MathUtils.degToRad(180), 0),
    "content2",
    "grid",
    "Education"
  );

  createPlaneWithGeometricArt(
    20,
    10,
    "#ffffff",
    "#000000",
    new Vector3(
      pentagon_radius * Math.sin(72 * (Math.PI / 180)),
      7,
      pentagon_radius * Math.sin(18 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(252), 0),
    "content3",
    "voronoi",
    "Publication"
  );

  createPlaneWithGeometricArt(
    20,
    10,
    "#ffffff",
    "#000000",
    new Vector3(
      pentagon_radius * Math.sin(36 * (Math.PI / 180)),
      7,
      -pentagon_radius * Math.sin(54 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(324), 0),
    "content4",
    "radial",
    "Link"
  );
}

// ビデオ球体の作成 - PC版
export function createVideoSpheres_PC() {
  createVideoSphere(
    5,
    new Vector3(0, 8, -pentagon_radius),
    new Euler(0, 0, 0),
    // "../shortVideo/tourEiffel3d_st.MP4",
    new URL("../shortVideo/tourEiffel3d_st.MP4", import.meta.url).toString(),
    new URL(
      "../shortVideo/posters/tourEiffel3d_st.jpg",
      import.meta.url
    ).toString(),
    "Paris",
    font
  );
  createVideoSphere(
    5,
    new Vector3(
      pentagon_radius * Math.sin(72 * (Math.PI / 180)),
      8,
      -pentagon_radius * Math.sin(18 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(288), 0),
    // "../shortVideo/cruiseThai3d.MP4",
    new URL("../shortVideo/cruiseThai3d.mp4", import.meta.url).toString(),
    new URL(
      "../shortVideo/posters/cruiseThai3d.jpg",
      import.meta.url
    ).toString(),
    "Bangkok",
    font
  );
  createVideoSphere(
    5,
    new Vector3(
      -pentagon_radius * Math.sin(72 * (Math.PI / 180)),
      8,
      -pentagon_radius * Math.sin(18 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(72), 0),
    // "../shortVideo/warsawOld23d_st.MP4",
    new URL("../shortVideo/warsawOld23d_st.MP4", import.meta.url).toString(),
    new URL(
      "../shortVideo/posters/warsawOld23d_st.jpg",
      import.meta.url
    ).toString(),
    "Warsaw",
    font
  );
}

// 画像球体の作成 - スマホ版
export function createImageSpheres_smartPhone() {
  createImageSphere(
    5,
    new Vector3(0, 8, -pentagon_radius),
    new Euler(0, 0, 0),
    new URL("../360Images/paris.webp", import.meta.url).toString(),
    new URL("../360Images/paris_preview.webp", import.meta.url).toString(),
    "Paris",
    font
  );

  createImageSphere(
    5,
    new Vector3(
      pentagon_radius * Math.sin(72 * (Math.PI / 180)),
      8,
      -pentagon_radius * Math.sin(18 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(288), 0),
    new URL("../360Images/bangkok.webp", import.meta.url).toString(),
    new URL("../360Images/bangkok_preview.webp", import.meta.url).toString(),
    "Bangkok",
    font
  );

  createImageSphere(
    5,
    new Vector3(
      -pentagon_radius * Math.sin(72 * (Math.PI / 180)),
      8,
      -pentagon_radius * Math.sin(18 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(72), 0),
    new URL("../360Images/warsaw.webp", import.meta.url).toString(),
    new URL("../360Images/warsaw_preview.webp", import.meta.url).toString(),
    "Warsaw",
    font
  );
}

// 画像球体の作成 - PC, スマホ共通
export function createImageSpheres_PC_smartPhone() {
  createImageSphere(
    5,
    new Vector3(
      -pentagon_radius * Math.sin(36 * (Math.PI / 180)),
      8,
      pentagon_radius * Math.sin(54 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(144), 0),
    new URL("../360Images/vitre.webp", import.meta.url).toString(),
    new URL("../360Images/vitre_preview.webp", import.meta.url).toString(),
    "Vitre",
    font
  );
  createImageSphere(
    5,
    new Vector3(
      pentagon_radius * Math.sin(36 * (Math.PI / 180)),
      8,
      pentagon_radius * Math.sin(54 * (Math.PI / 180))
    ),
    new Euler(0, MathUtils.degToRad(216), 0),
    new URL("../360Images/singapore.webp", import.meta.url).toString(),
    new URL("../360Images/singapore_preview.webp", import.meta.url).toString(),
    "Singapore",
    font
  );
}
