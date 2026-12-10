import { useGT } from "./i18n";
import { ArrowUpIcon } from "lucide-react";
import { useState } from "react";

import { useApertureHost } from "./ApertureHost";

export function ApertureAskInput({
  mode,
  onSubmit,
}: {
  mode: "custom" | "redirect";
  onSubmit: (text: string) => void;
}) {
  const gt = useGT();
  const { Button, Input } = useApertureHost().components;
  const [text, setText] = useState("");
  const trimmed = text.trim();
  const label = mode === "redirect" ? gt`Redirect toward…` : gt`Ask or tell it…`;
  return (
    <form
      className="aperture-glass flex w-64 animate-aperture-bloom items-center gap-1 rounded-2xl border border-(--aperture-edge) bg-(--aperture-glass-strong) p-1.5 shadow-aperture-card motion-reduce:animate-none"
      onSubmit={(event) => {
        event.preventDefault();
        if (trimmed) onSubmit(trimmed);
      }}
    >
      <Input
        size="sm"
        autoFocus
        aria-label={label}
        placeholder={label}
        value={text}
        onChange={(event) => setText(event.currentTarget.value)}
      />
      <Button type="submit" size="icon-xs" aria-label={gt`Send to the agent`} disabled={!trimmed}>
        <ArrowUpIcon aria-hidden="true" />
      </Button>
    </form>
  );
}
