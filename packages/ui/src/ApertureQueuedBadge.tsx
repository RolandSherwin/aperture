import { useGT } from "./i18n";
import { ListPlusIcon } from "lucide-react";

import { APERTURE_GLASS_PILL } from "./ApertureMessageEffects";

export function ApertureQueuedBadge({ count }: { count: number }) {
  const gt = useGT();
  return (
    <div className={`${APERTURE_GLASS_PILL} gap-1 px-2 py-0.5`}>
      <ListPlusIcon aria-hidden="true" className="size-3" />
      {gt({ context: "badge, edits waiting to be sent for this message" })`${{ count }} queued`}
    </div>
  );
}
