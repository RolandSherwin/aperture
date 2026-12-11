import { type ApertureTurn, extractBlockquoteCitation, projectApertureTurns } from "@aperture/core";
import { useMemo } from "react";

import { APERTURE_ORIGINAL_ATTR, APERTURE_SLOT_ATTR, APERTURE_TURN_ATTR } from "./domHost";
import { ApertureMarkdown } from "./markdown";

/** The turn list of a DOM chat page, marked up so the DOM host adapter can find each turn and its overlay slot. */
export function ApertureThread({ turns }: { turns: ReadonlyArray<ApertureTurn> }) {
  // An edit request and its reply fold into the turn they edit, so they get no row of their own.
  const { hiddenTurnIds } = useMemo(
    () => projectApertureTurns(turns, new Set(), extractBlockquoteCitation),
    [turns],
  );
  const visible = turns.filter((turn) => !hiddenTurnIds.has(turn.id));
  return (
    <>
      {visible.map((turn) => (
        <article key={turn.id} className={`turn turn-${turn.role}`} {...{ [APERTURE_TURN_ATTR]: turn.id }}>
          <div {...{ [APERTURE_ORIGINAL_ATTR]: "" }}>
            <ApertureMarkdown text={turn.text} streaming={turn.streaming === true} streamId={turn.id} />
          </div>
          <div {...{ [APERTURE_SLOT_ATTR]: "" }} />
        </article>
      ))}
    </>
  );
}
