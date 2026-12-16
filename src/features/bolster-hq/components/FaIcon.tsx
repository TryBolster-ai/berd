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
  faBrain,
  faCheck,
  faChevronDown,
  faCode,
  faDatabase,
  faEllipsisVertical,
  faGear,
  faGlobe,
  faGrip,
  faHashtag,
  faHeadphones,
  faLayerGroup,
  faLink,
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
  faRotate,
  faShare,
  faShieldHalved,
  faSliders,
  faStop,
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

const ICON_MAP = {
  arrowDown: faArrowDown,
  arrowLeft: faArrowLeft,
  arrowUp: faArrowUp,
  at: faAt,
  bellOff: faRegBellSlash,
  bookmark: faRegBookmark,
  brain: faBrain,
  check: faCheck,
  checkCircle: faRegCheckCircle,
  checkSquare: faRegCheckSquare,
  chevronDown: faChevronDown,
  clock: faRegClock,
  code: faCode,
  copy: faRegCopy,
  cpu: faMicrochip,
  database: faDatabase,
  fileText: faRegFileLines,
  forward: faShare,
  globe: faGlobe,
  grid: faGrip,
  hash: faHashtag,
  headphones: faHeadphones,
  layers: faLayerGroup,
  link: faLink,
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
  refresh: faRotate,
  search: faMagnifyingGlass,
  send: faRegPaperPlane,
  settings: faGear,
  shield: faShieldHalved,
  sliders: faSliders,
  smilePlus: faRegSmile,
  sparkles: faWandMagicSparkles,
  stop: faStop,
  sun: faRegSun,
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

export type FaIconName = keyof typeof ICON_MAP;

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
      icon={ICON_MAP[name]}
      className={className}
      style={style}
      spin={spin}
      fixedWidth
    />
  );
}
