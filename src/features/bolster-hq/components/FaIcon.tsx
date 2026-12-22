import type { IconDefinition } from "@fortawesome/fontawesome-svg-core";
import {
  faApple,
  faGithub,
  faGitlab,
  faGoogle,
  faMeta,
  faMicrosoft,
  faStripe,
} from "@fortawesome/free-brands-svg-icons";
import {
  faBellSlash as faRegBellSlash,
  faBookmark as faRegBookmark,
  faCheckCircle as faRegCheckCircle,
  faCheckSquare as faRegCheckSquare,
  faClock as faRegClock,
  faCommentDots as faRegCommentDots,
  faCopy as faRegCopy,
  faFile as faRegFile,
  faFileCode as faRegFileCode,
  faFileLines as faRegFileLines,
  faMoon as faRegMoon,
  faPaperPlane as faRegPaperPlane,
  faSmile as faRegSmile,
  faSun as faRegSun,
  faTrashCan as faRegTrashCan,
  faUser as faRegUser,
} from "@fortawesome/free-regular-svg-icons";
import {
  faArrowDown,
  faArrowLeft,
  faArrowUp,
  faAt,
  faBarsStaggered,
  faBold,
  faBolt,
  faBrain,
  faCheck,
  faChevronDown,
  faCode,
  faDatabase,
  faDownload,
  faEllipsisVertical,
  faFont,
  faGear,
  faGlobe,
  faGrip,
  faHashtag,
  faHeadphones,
  faItalic,
  faLayerGroup,
  faLink,
  faListOl,
  faListUl,
  faLock,
  faMagnifyingGlass,
  faMagnifyingGlassMinus,
  faMagnifyingGlassPlus,
  faMicrochip,
  faMicrophone,
  faPalette,
  faPaperclip,
  faPen,
  faPenNib,
  faPlug,
  faPlus,
  faQuoteLeft,
  faRotate,
  faShare,
  faShieldHalved,
  faSliders,
  faStop,
  faStrikethrough,
  faTableColumns,
  faThumbtack,
  faUserPlus,
  faWandMagicSparkles,
  faWifi,
  faXmark,
} from "@fortawesome/free-solid-svg-icons";
import {
  FontAwesomeIcon,
  type FontAwesomeIconProps,
} from "@fortawesome/react-fontawesome";

const FREE_ICONS = {
  arrowDown: faArrowDown,
  arrowLeft: faArrowLeft,
  arrowUp: faArrowUp,
  at: faAt,
  bellOff: faRegBellSlash,
  bold: faBold,
  bookmark: faRegBookmark,
  bolt: faBolt,
  brain: faBrain,
  check: faCheck,
  checkCircle: faRegCheckCircle,
  checkSquare: faRegCheckSquare,
  chevronDown: faChevronDown,
  clock: faRegClock,
  code: faCode,
  codeBlock: faRegFileCode,
  copy: faRegCopy,
  cpu: faMicrochip,
  database: faDatabase,
  download: faDownload,
  file: faRegFile,
  fileText: faRegFileLines,
  forward: faShare,
  globe: faGlobe,
  grid: faGrip,
  hash: faHashtag,
  headphones: faHeadphones,
  italic: faItalic,
  layers: faLayerGroup,
  link: faLink,
  listBullet: faListUl,
  listOrdered: faListOl,
  lock: faLock,
  message: faRegCommentDots,
  mic: faMicrophone,
  moon: faRegMoon,
  moreVertical: faEllipsisVertical,
  palette: faPalette,
  panelLeft: faBarsStaggered,
  panelRight: faTableColumns,
  paperclip: faPaperclip,
  pencil: faPen,
  penTool: faPenNib,
  pin: faThumbtack,
  plug: faPlug,
  plus: faPlus,
  quote: faQuoteLeft,
  refresh: faRotate,
  search: faMagnifyingGlass,
  send: faRegPaperPlane,
  settings: faGear,
  shield: faShieldHalved,
  sliders: faSliders,
  smile: faRegSmile,
  smilePlus: faRegSmile,
  sparkles: faWandMagicSparkles,
  stop: faStop,
  strikethrough: faStrikethrough,
  sun: faRegSun,
  textFormat: faFont,
  trash: faRegTrashCan,
  user: faRegUser,
  userPlus: faUserPlus,
  wifi: faWifi,
  wifiOff: faWifi,
  x: faXmark,
  zoomIn: faMagnifyingGlassPlus,
  zoomOut: faMagnifyingGlassMinus,
  // Brands
  brandGithub: faGithub,
  brandGitlab: faGitlab,
  brandGoogle: faGoogle,
  brandApple: faApple,
  brandMicrosoft: faMicrosoft,
  brandMeta: faMeta,
  brandStripe: faStripe,
} satisfies Record<string, IconDefinition>;

export type FaIconName = keyof typeof FREE_ICONS;

/* Bolster uses Font Awesome Pro light everywhere and never solid. Those icons are
   licensed and this repository is public, so `pnpm brand:assets` generates them
   and they are never committed. import.meta.glob gives an empty result when the
   file is absent, and HQ then shows the free set above. Company logos have no
   light version and always come from the free set. */
const lightIcons: Partial<Record<FaIconName, IconDefinition>> =
  Object.values(
    import.meta.glob<Partial<Record<FaIconName, IconDefinition>>>(
      "../brand-icons.generated.json",
      { eager: true, import: "default" },
    ),
  )[0] ?? {};

interface FaIconProps {
  name: FaIconName;
  className?: string;
  style?: FontAwesomeIconProps["style"];
  spin?: boolean;
}

export function FaIcon({
  name,
  className = "w-3.5 h-3.5",
  style,
  spin,
}: FaIconProps) {
  return (
    <FontAwesomeIcon
      icon={lightIcons[name] ?? FREE_ICONS[name]}
      className={className}
      style={style}
      spin={spin}
      fixedWidth
    />
  );
}
