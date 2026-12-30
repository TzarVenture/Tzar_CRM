"use client";

import * as React from "react";
import { FilePdf, FilmStrip, Image as ImageIcon, Paperclip, SpinnerGap, X } from "@phosphor-icons/react";
import { Button } from "@/components/ui/button";
import { errorText, fileSize, uploadFile, type UploadedFile } from "./api";

const ACCEPT = { image: "image/jpeg,image/png", video: "video/mp4", document: "application/pdf" };
const ICON = { image: ImageIcon, video: FilmStrip, document: FilePdf };
const NAME = { image: "photo", video: "video", document: "PDF" };
const LIMITS = { image: "JPG or PNG, up to 5 MB", video: "MP4, up to 16 MB", document: "Up to 16 MB" };

/** Picks one file and uploads it straight away, so pressing Send is instant. */
export function FilePicker({
  value,
  onChange,
  business,
  channel,
  only,
  sample,
  compact,
  disabled,
  onBusy,
}: {
  value?: UploadedFile;
  onChange: (file: UploadedFile | undefined) => void;
  business: string;
  channel: "WHATSAPP" | "EMAIL";
  /** Limit the choice to one kind, for a template that needs it */
  only?: "image" | "video" | "document";
  sample?: boolean;
  /** Show just a paperclip */
  compact?: boolean;
  disabled?: boolean;
  onBusy?: (busy: boolean) => void;
}) {
  const input = React.useRef<HTMLInputElement>(null);
  const [progress, setProgress] = React.useState<{ name: string; percent: number }>();
  const [error, setError] = React.useState<string>();
  const run = React.useRef(0);

  // A file belongs to one sender, so a new brand or channel starts again
  React.useEffect(() => () => void run.current++, [business, channel]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    const mine = ++run.current;
    setError(undefined);
    setProgress({ name: file.name, percent: 0 });
    onBusy?.(true);
    try {
      const done = await uploadFile(file, { business, channel, sample }, (percent) => mine === run.current && setProgress({ name: file.name, percent }));
      if (mine === run.current) onChange(done);
    } catch (err) {
      if (mine === run.current) setError(errorText(err));
    } finally {
      if (mine === run.current) setProgress(undefined);
      onBusy?.(false);
    }
  };

  const Icon = value ? ICON[value.type] : Paperclip;
  const label = only ? `Attach the ${NAME[only]}` : "Attach a photo, video or PDF";

  return (
    <div className={compact ? "contents" : "space-y-2"}>
      <input
        ref={input}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-hidden="true"
        accept={only ? ACCEPT[only] : Object.values(ACCEPT).join(",")}
        onChange={(e) => {
          void pick(e.target.files?.[0]);
          e.target.value = "";
        }}
      />
      {(value || progress || error) && (
        <div className={`flex min-h-11 items-center gap-3 rounded-lg border border-border bg-muted px-3 py-2 text-sm ${compact ? "order-first w-full" : ""}`} aria-live="polite">
          {progress ? <SpinnerGap size={20} className="shrink-0 animate-spin text-muted-foreground" /> : <Icon size={20} className="shrink-0 text-muted-foreground" />}
          <span className={`min-w-0 flex-1 truncate ${error && !progress ? "whitespace-normal text-destructive" : "text-foreground"}`}>
            {progress ? `Uploading ${progress.name} (${progress.percent}%)` : error ? error : `${value!.fileName} (${fileSize(value!.size)})`}
          </span>
          {!progress && (
            <button
              type="button"
              onClick={() => (error ? setError(undefined) : onChange(undefined))}
              aria-label={error ? "Dismiss" : "Remove file"}
              className="-my-1 grid size-9 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground outline-none hover:bg-border hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
      {compact ? (
        <Button type="button" variant="outline" size="icon" className="size-11" disabled={disabled || Boolean(progress)} onClick={() => input.current?.click()} aria-label={label} title={label}>
          <Paperclip size={20} />
        </Button>
      ) : (
        !value &&
        !progress && (
          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" variant="outline" disabled={disabled} onClick={() => input.current?.click()}>
              <Paperclip size={18} /> {label}
            </Button>
            {only && <span className="text-sm text-muted-foreground">{LIMITS[only]}</span>}
          </div>
        )
      )}
    </div>
  );
}
