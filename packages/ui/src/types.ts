import type {
  ApertureHostAdapter,
  ApertureKeyEvent,
  ApertureQueuedEditInput,
  ApertureSelection,
  ApertureStorage,
  RedirectPredictor,
} from "@aperture/core";
import type {
  ButtonHTMLAttributes,
  ComponentType,
  InputHTMLAttributes,
  ReactNode,
  TextareaHTMLAttributes,
} from "react";

export type ApertureButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly size?: "xs" | "xs-pill" | "icon-xs" | "icon-xs-pill";
  readonly variant?: "default" | "ghost" | "ghost-muted" | "outline";
};

export type ApertureInputProps = Omit<InputHTMLAttributes<HTMLInputElement>, "size"> & {
  readonly size?: "sm";
};

export type ApertureTextareaProps = TextareaHTMLAttributes<HTMLTextAreaElement> & {
  readonly size?: "sm";
};

export interface ApertureMarkdownProps {
  readonly text: string;
  readonly streaming: boolean;
  readonly streamId: string;
}

export interface AperturePopoverProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly trigger: ReactNode;
  readonly triggerTitle?: string;
  readonly side: "top" | "bottom";
  readonly align: "start" | "end";
  readonly width: "sm" | "md";
  readonly children: ReactNode;
}

export interface ApertureHostComponents {
  readonly Button: ComponentType<ApertureButtonProps>;
  readonly Input: ComponentType<ApertureInputProps>;
  readonly Textarea: ComponentType<ApertureTextareaProps>;
  readonly Markdown: ComponentType<ApertureMarkdownProps>;
  readonly Popover: ComponentType<AperturePopoverProps>;
}

/** What the ring and its panels read from the host: components, storage and optional capabilities. */
export interface ApertureRingAdapter<Selection extends ApertureSelection = ApertureSelection> {
  readonly send: (prompt: string) => void;
  readonly formatCitation: (selection: Selection) => string;
  readonly subscribeKeys: (handler: (event: ApertureKeyEvent) => boolean) => () => void;
  readonly storage: ApertureStorage;
  readonly queueEdit?: ((edit: ApertureQueuedEditInput) => void) | undefined;
  readonly queuedCount?: number | undefined;
  /** Whether edits queue instead of sending, held for the whole conversation, not one Ring. */
  readonly queueing?: boolean | undefined;
  readonly toggleQueueing?: (() => void) | undefined;
  readonly capabilities?: ApertureHostAdapter["capabilities"];
  readonly runBlind?: ApertureHostAdapter["runBlind"];
  readonly openSideChat?: ApertureHostAdapter["openSideChat"];
  readonly openDrawer?: ApertureHostAdapter["openDrawer"];
  readonly citeSelection?: ((selection: Selection) => void) | undefined;
  readonly readAloud?: ((selection: Selection) => void) | undefined;
  readonly predictRedirects?: RedirectPredictor | undefined;
}
