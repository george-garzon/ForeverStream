import { HugeiconsIcon, type HugeiconsIconProps, type IconSvgElement } from "@hugeicons/react";
// One import per icon: the package's main entry loads several thousand of them.
import ArrowRight02Icon from "@hugeicons/core-free-icons/ArrowRight02Icon";
import BellIcon from "@hugeicons/core-free-icons/BellIcon";
import BubbleChatIcon from "@hugeicons/core-free-icons/BubbleChatIcon";
import ChartColumnIcon from "@hugeicons/core-free-icons/ChartColumnIcon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import DashboardSpeed01Icon from "@hugeicons/core-free-icons/DashboardSpeed01Icon";
import Film01Icon from "@hugeicons/core-free-icons/Film01Icon";
import GithubIcon from "@hugeicons/core-free-icons/GithubIcon";
import Key01Icon from "@hugeicons/core-free-icons/Key01Icon";
import Home01Icon from "@hugeicons/core-free-icons/Home01Icon";
import LiveStreaming02Icon from "@hugeicons/core-free-icons/LiveStreaming02Icon";
import Mail01Icon from "@hugeicons/core-free-icons/Mail01Icon";
import Moon02Icon from "@hugeicons/core-free-icons/Moon02Icon";
import NextIcon from "@hugeicons/core-free-icons/NextIcon";
import PauseIcon from "@hugeicons/core-free-icons/PauseIcon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import PlayListIcon from "@hugeicons/core-free-icons/PlayListIcon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import PuzzleIcon from "@hugeicons/core-free-icons/PuzzleIcon";
import RepeatIcon from "@hugeicons/core-free-icons/RepeatIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import SecurityCheckIcon from "@hugeicons/core-free-icons/SecurityCheckIcon";
import ServerStack01Icon from "@hugeicons/core-free-icons/ServerStack01Icon";
import ShuffleIcon from "@hugeicons/core-free-icons/ShuffleIcon";
import SmileIcon from "@hugeicons/core-free-icons/SmileIcon";
import SparklesIcon from "@hugeicons/core-free-icons/SparklesIcon";
import StopIcon from "@hugeicons/core-free-icons/StopIcon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import UserCircleIcon from "@hugeicons/core-free-icons/UserCircleIcon";

type P = Omit<HugeiconsIconProps, "icon">;

/** Hugeicons at the site's default size and weight. The stroke width sits on the paths, so CSS has to set it on `svg *`. */
const hugeicon = (icon: IconSvgElement) =>
  function Icon(p: P) {
    return <HugeiconsIcon icon={icon} size={18} strokeWidth={1.7} aria-hidden {...p} />;
  };

export const IconArrow = hugeicon(ArrowRight02Icon);
export const IconBell = hugeicon(BellIcon);
export const IconBroadcast = hugeicon(LiveStreaming02Icon);
export const IconChat = hugeicon(BubbleChatIcon);
export const IconCheck = hugeicon(Tick02Icon);
export const IconClock = hugeicon(Clock01Icon);
export const IconFilm = hugeicon(Film01Icon);
export const IconGauge = hugeicon(DashboardSpeed01Icon);
export const IconGitHub = hugeicon(GithubIcon);
export const IconHome = hugeicon(Home01Icon);
export const IconKey = hugeicon(Key01Icon);
export const IconLibrary = hugeicon(PlayListIcon);
export const IconLoop = hugeicon(RepeatIcon);
export const IconMail = hugeicon(Mail01Icon);
export const IconMoon = hugeicon(Moon02Icon);
export const IconNext = hugeicon(NextIcon);
export const IconPause = hugeicon(PauseIcon);
export const IconPlay = hugeicon(PlayIcon);
export const IconPlus = hugeicon(PlusSignIcon);
export const IconPuzzle = hugeicon(PuzzleIcon);
export const IconSearch = hugeicon(Search01Icon);
export const IconServer = hugeicon(ServerStack01Icon);
export const IconShield = hugeicon(SecurityCheckIcon);
export const IconShuffle = hugeicon(ShuffleIcon);
export const IconSmile = hugeicon(SmileIcon);
export const IconSpark = hugeicon(SparklesIcon);
export const IconStop = hugeicon(StopIcon);
export const IconSun = hugeicon(Sun03Icon);
export const IconUser = hugeicon(UserCircleIcon);
export const IconVote = hugeicon(ChartColumnIcon);
