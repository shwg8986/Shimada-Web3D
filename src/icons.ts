// Font Awesome のアイコン。外部のWebフォント（約190KB）を読み込む代わりに、
// 使うものだけをSVGとして埋め込む。HTML側は従来どおり <i class="fa-solid fa-..."> と書ける
import {
  faBaseball,
  faChevronUp,
  faCode,
  faCompass,
  faCube,
  faDiagramProject,
  faDumbbell,
  faFlask,
  faList,
  faMoon,
  faPizzaSlice,
  faPlane,
  faTableTennisPaddleBall,
  faWineGlass,
} from "@fortawesome/free-solid-svg-icons";
import {
  faGithub,
  faInstagram,
  faLinkedin,
  faResearchgate,
  faXTwitter,
} from "@fortawesome/free-brands-svg-icons";

const icons = new Map(
  [
    faBaseball,
    faChevronUp,
    faCode,
    faCompass,
    faCube,
    faDiagramProject,
    faDumbbell,
    faFlask,
    faList,
    faMoon,
    faPizzaSlice,
    faPlane,
    faTableTennisPaddleBall,
    faWineGlass,
    faGithub,
    faInstagram,
    faLinkedin,
    faResearchgate,
    faXTwitter,
  ].map((icon) => [`fa-${icon.iconName}`, icon.icon])
);

export function renderIcons(root: ParentNode = document) {
  root.querySelectorAll("i[class*='fa-']").forEach((element) => {
    if (element.firstElementChild) return;
    const name = [...element.classList].find((c) => icons.has(c));
    if (!name) return;
    const [width, height, , , path] = icons.get(name)!;
    const d = Array.isArray(path) ? path.join("") : path;
    element.innerHTML = `<svg viewBox="0 0 ${width} ${height}" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
  });
}
