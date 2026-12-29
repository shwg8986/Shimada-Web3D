// 操作方法の画面（「操作方法」ボタン または Hキーで開く）
import { isMobile } from "./utils.ts";
import { clearMoveInput } from "./cameraMoveControls.ts";

function selectDevice(dialog: HTMLElement, device: string) {
  dialog.querySelectorAll<HTMLElement>("[data-help-tab]").forEach((tab) => {
    tab.setAttribute(
      "aria-pressed",
      String(tab.dataset.helpTab === device)
    );
  });
  dialog.querySelectorAll<HTMLElement>("[data-help-panel]").forEach((panel) => {
    panel.hidden = panel.dataset.helpPanel !== device;
  });
}

export function isHelpOpen() {
  const dialog = document.getElementById("help-dialog");
  return (dialog as HTMLDialogElement | null)?.open ?? false;
}

export function initHelp() {
  const dialog = document.getElementById("help-dialog") as HTMLDialogElement;
  const button = document.getElementById("help-button");
  if (!dialog || !button) return;

  const open = () => {
    if (dialog.open) return;
    clearMoveInput();
    dialog.showModal();
  };

  selectDevice(dialog, isMobile() ? "touch" : "pc");
  button.addEventListener("click", open);

  dialog.addEventListener("click", (event) => {
    const target = event.target as HTMLElement;
    const tab = target.closest<HTMLElement>("[data-help-tab]");
    if (tab) selectDevice(dialog, tab.dataset.helpTab!);
    // 枠の外側（dialog自身）か閉じるボタンで閉じる
    if (target === dialog || target.closest("[data-help-close]")) {
      dialog.close();
    }
  });

  document.addEventListener("keydown", (event) => {
    if (event.key.toLowerCase() !== "h" || event.repeat) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (dialog.open) {
      dialog.close();
    } else if (
      !document.body.classList.contains("mode-2d") &&
      !document.body.classList.contains("overlay-open")
    ) {
      open();
    }
  });
}
