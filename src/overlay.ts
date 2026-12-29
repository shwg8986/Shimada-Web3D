import { tabObjects } from "./objCreateFunc.ts";
import { isCameraMoving, moveCameraTo } from "./cameraMoveControls.ts";
import { getCurrentWorld } from "./worlds.ts";

// 指定されたコンテンツを表示する関数
export function showContent(id: string) {
  const overlay = document.getElementById("overlay");
  const selectedContent = document.getElementById(id);
  if (!overlay || !selectedContent) {
    console.error(`Content with ID ${id} not found.`);
    return;
  }

  overlay.classList.add("active");
  document.body.classList.add("overlay-open"); // 表示中は2D/3DトグルをCSSで隠す
  document
    .querySelectorAll(".content-item")
    .forEach((content) =>
      content.classList.toggle("active", content === selectedContent)
    );
  overlay.querySelector(".content")?.scrollTo(0, 0);

  const selectedTab = document.getElementById(id.replace("content", "tab"));
  document
    .querySelectorAll(".tab")
    .forEach((tab) => tab.classList.toggle("active", tab === selectedTab));
}

// オーバーレイを閉じる関数
export function closeOverlay() {
  document.getElementById("overlay")?.classList.remove("active");
  document.body.classList.remove("overlay-open");
  document
    .querySelectorAll(".content-item, .tab")
    .forEach((el) => el.classList.remove("active"));
}

// 対応するパネルの前へ移動してからコンテンツを開く。
// パネルのないワールドではその場で開く。
export function openContent(contentId: string) {
  if (isCameraMoving()) return; // カメラ移動中の場合は何もしない

  const panel = tabObjects.find((obj) => obj.userData.contentId === contentId);
  if (panel && getCurrentWorld() === "ocean") {
    moveCameraTo(panel.position, panel.rotation.clone(), () =>
      showContent(contentId)
    );
  } else {
    showContent(contentId);
  }
}

// 前後のコンテンツを表示する関数（端まで行ったら循環させる）
function showAdjacent(step: 1 | -1) {
  const contents = Array.from(document.querySelectorAll(".content-item"));
  const current = contents.findIndex((el) => el.classList.contains("active"));
  if (current === -1) return;
  openContent(
    contents[(current + step + contents.length) % contents.length].id
  );
}

export function initOverlay() {
  document.querySelectorAll(".tab").forEach((tab) => {
    tab.addEventListener("click", () =>
      openContent(tab.id.replace("tab", "content"))
    );
  });

  document
    .querySelectorAll(".next-button")
    .forEach((button) =>
      button.addEventListener("click", () => showAdjacent(1))
    );
  document
    .querySelectorAll(".prev-button")
    .forEach((button) =>
      button.addEventListener("click", () => showAdjacent(-1))
    );

  // オーバーレイ外側のクリック・閉じるボタン・Escで閉じる
  const overlay = document.getElementById("overlay");
  overlay?.addEventListener("click", (event) => {
    if (event.target === overlay) closeOverlay();
  });
  document
    .getElementById("close-button")
    ?.addEventListener("click", closeOverlay);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeOverlay();
  });
}
