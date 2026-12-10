import {
  BadgeCheckIcon,
  BugIcon,
  CornerUpRightIcon,
  FileSearchIcon,
  type LucideIcon,
  MessageSquareIcon,
  Minimize2Icon,
  LightbulbIcon,
  SearchIcon,
  TableIcon,
  WandIcon,
  WorkflowIcon,
  ZapIcon,
} from "lucide-react";

import type { ApertureIconId } from "@aperture/core";

export const APERTURE_ICONS: Readonly<Record<ApertureIconId, LucideIcon>> = {
  search: SearchIcon,
  minimize: Minimize2Icon,
  redirect: CornerUpRightIcon,
  research: FileSearchIcon,
  diagram: WorkflowIcon,
  prove: BadgeCheckIcon,
  lightbulb: LightbulbIcon,
  table: TableIcon,
  bug: BugIcon,
  zap: ZapIcon,
  message: MessageSquareIcon,
  wand: WandIcon,
};
