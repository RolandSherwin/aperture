import { useGT } from "./i18n";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import { APERTURE_GLASS_PILL } from "./ApertureMessageEffects";
import { useApertureHost } from "./ApertureHost";

export function ApertureUpdatedPill({
  direction,
  onJump,
}: {
  direction: "above" | "below";
  onJump: () => void;
}) {
  const gt = useGT();
  const { Button } = useApertureHost().components;
  const Icon = direction === "above" ? ArrowUpIcon : ArrowDownIcon;
  return (
    <div className={`${APERTURE_GLASS_PILL} animate-aperture-chip motion-reduce:animate-none`}>
      <Button size="xs-pill" variant="ghost-muted" onClick={onJump}>
        <Icon aria-hidden="true" />
        {direction === "above" ? gt`Updated above` : gt`Updated below`}
      </Button>
    </div>
  );
}
