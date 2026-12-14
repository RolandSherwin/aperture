import { type ReactNode, useEffect, useRef } from "react";

import { ApertureMarkdown } from "./markdown";
import type {
  ApertureButtonProps,
  ApertureHostComponents,
  ApertureInputProps,
  AperturePopoverProps,
  ApertureTextareaProps,
} from "./types";

const BUTTON_SIZE = {
  xs: "h-7 gap-1.5 rounded-lg px-2.5 text-xs",
  "xs-pill": "h-6 gap-1 rounded-full px-2 text-xs",
  "icon-xs": "size-7 rounded-lg",
  "icon-xs-pill": "size-6 rounded-full",
} as const;

// A toggle that is on reads as on at rest, not only under the pointer: the active fill and ink, and
// an inner rim of the accent glow that hover never draws.
const BUTTON_PRESSED =
  "aria-pressed:bg-accent aria-pressed:text-accent-foreground aria-pressed:inset-ring aria-pressed:inset-ring-(--aperture-glow)";

const BUTTON_VARIANT = {
  default: "bg-primary text-primary-foreground hover:opacity-90",
  ghost: "hover:bg-accent hover:text-accent-foreground",
  "ghost-muted": "text-muted-foreground hover:bg-accent hover:text-accent-foreground",
  outline: "border border-border hover:bg-accent hover:text-accent-foreground",
} as const;

export function Button({
  size = "xs",
  variant = "default",
  className = "",
  type = "button",
  ...props
}: ApertureButtonProps) {
  return (
    <button
      type={type}
      className={`inline-flex shrink-0 items-center justify-center font-medium outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-3.5 ${BUTTON_PRESSED} ${BUTTON_SIZE[size]} ${BUTTON_VARIANT[variant]} ${className}`}
      {...props}
    />
  );
}

const FIELD =
  "w-full rounded-lg border border-input bg-(--aperture-option) px-2.5 text-sm text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring";

export function Input({ size: _size, className = "", ...props }: ApertureInputProps) {
  return <input className={`h-8 ${FIELD} ${className}`} {...props} />;
}

export function Textarea({ size: _size, className = "", ...props }: ApertureTextareaProps) {
  return <textarea className={`min-h-16 py-1.5 ${FIELD} ${className}`} {...props} />;
}

export function Popover({
  open,
  onOpenChange,
  trigger,
  triggerTitle,
  side,
  align,
  width,
  children,
}: AperturePopoverProps) {
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (event: PointerEvent) => {
      if (!event.composedPath().includes(root.current as EventTarget)) onOpenChange(false);
    };
    const escape = (event: KeyboardEvent) => event.key === "Escape" && onOpenChange(false);
    document.addEventListener("pointerdown", close, true);
    document.addEventListener("keydown", escape, true);
    return () => {
      document.removeEventListener("pointerdown", close, true);
      document.removeEventListener("keydown", escape, true);
    };
  }, [open, onOpenChange]);
  const panel: ReactNode = open ? (
    <div
      role="dialog"
      className={`aperture-glass absolute z-30 rounded-xl border border-border bg-popover p-1 text-popover-foreground shadow-aperture-card ${
        side === "top" ? "bottom-full mb-1" : "top-full mt-1"
      } ${align === "start" ? "start-0" : "end-0"} ${width === "sm" ? "w-56" : "w-72"}`}
    >
      {children}
    </div>
  ) : null;
  return (
    <div ref={root} className="relative">
      <Button
        size="xs-pill"
        variant="ghost-muted"
        aria-expanded={open}
        {...(triggerTitle ? { title: triggerTitle } : {})}
        onClick={() => onOpenChange(!open)}
      >
        {trigger}
      </Button>
      {panel}
    </div>
  );
}

export const DEFAULT_APERTURE_COMPONENTS: ApertureHostComponents = {
  Button,
  Input,
  Textarea,
  Popover,
  Markdown: ApertureMarkdown,
};
