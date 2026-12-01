"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Copy,
  Play,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import type { SlidesModel } from "@/lib/office";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { EditorBar, SaveButton, useSave } from "./use-save";

type Slide = SlidesModel["slides"][number];

/**
 * One slide drawn at a fixed 960×540 design size and scaled to fit its box, so thumbnails, the
 * editing canvas and present mode all look the same. The first slide is the dark title slide, as in
 * the .pptx we write.
 */
function SlideFace({
  slide,
  index,
  edit,
}: {
  slide: Slide;
  index: number;
  edit?: { onTitle: (v: string) => void; onBody: (v: string) => void };
}) {
  const box = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setScale(el.clientWidth / 960));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const cover = index === 0;
  const lines = slide.body.split("\n");

  return (
    <div ref={box} className="relative aspect-video w-full overflow-hidden">
      <div
        className={cn(
          "absolute top-0 left-0 flex h-[540px] w-[960px] origin-top-left flex-col text-left",
          cover
            ? "justify-center bg-zinc-900 px-20 text-white"
            : "bg-white px-16 pt-14 text-zinc-900",
        )}
        style={{
          transform: `scale(${scale})`,
          visibility: scale ? "visible" : "hidden",
        }}
      >
        {edit ? (
          <input
            value={slide.title}
            onChange={(e) => edit.onTitle(e.target.value)}
            placeholder="Click to add a title"
            aria-label="Slide title"
            data-testid="slide-title"
            className={cn(
              "w-full bg-transparent font-semibold tracking-tight outline-none placeholder:opacity-40",
              cover ? "text-[52px] leading-tight" : "text-[38px]",
            )}
          />
        ) : (
          <div
            className={cn(
              "font-semibold tracking-tight",
              cover ? "text-[52px] leading-tight" : "text-[38px]",
            )}
          >
            {slide.title || " "}
          </div>
        )}
        {cover && <div className="mt-4 h-1 w-16 rounded bg-white/30" />}
        {edit ? (
          <textarea
            value={slide.body}
            onChange={(e) => edit.onBody(e.target.value)}
            placeholder={cover ? "Subtitle" : "One point per line"}
            aria-label="Slide text"
            data-testid="slide-body"
            className={cn(
              "mt-6 w-full flex-1 resize-none bg-transparent outline-none placeholder:opacity-40",
              cover
                ? "h-[120px] flex-none text-[24px] text-white/70"
                : "pb-10 text-[24px] leading-[1.7]",
            )}
          />
        ) : cover ? (
          <div className="mt-6 text-[24px] whitespace-pre-line text-white/70">
            {slide.body}
          </div>
        ) : (
          <ul className="mt-6 space-y-2 text-[24px] leading-[1.5]">
            {lines
              .filter((l) => l.trim())
              .map((l, i) => (
                <li key={i} className="flex gap-4">
                  <span className="mt-[0.6em] size-2 shrink-0 rounded-full bg-zinc-400" />
                  {l.replace(/^[-•*]\s*/, "")}
                </li>
              ))}
          </ul>
        )}
      </div>
    </div>
  );
}

export function SlidesEditor({
  id,
  model: initial,
  readOnly,
}: {
  id: string;
  model: SlidesModel;
  readOnly?: boolean;
}) {
  const [slides, setSlides] = useState<Slide[]>(() =>
    initial.slides.length ? initial.slides : [{ title: "", body: "" }],
  );
  const [cur, setCur] = useState(0);
  const [presenting, setPresenting] = useState(false);
  const s = useSave(id, () => ({ kind: "slides", model: { slides } }));

  const change = (fn: (xs: Slide[]) => Slide[]) => {
    setSlides((xs) => fn([...xs]));
    s.markDirty();
  };
  const patch = (p: Partial<Slide>) =>
    change((xs) => xs.map((x, i) => (i === cur ? { ...x, ...p } : x)));
  const slide = slides[Math.min(cur, slides.length - 1)];

  return (
    <div className="flex h-[calc(100svh-7.5rem)] min-h-[420px] flex-col">
      <EditorBar right={<SaveButton {...s} readOnly={readOnly} />}>
        {!readOnly && (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                change(
                  (xs) => (xs.splice(cur + 1, 0, { title: "", body: "" }), xs),
                );
                setCur(cur + 1);
              }}
            >
              <Plus /> <span className="hidden sm:inline">New slide</span>
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Duplicate slide"
              onClick={() => (
                change((xs) => (xs.splice(cur + 1, 0, { ...xs[cur] }), xs)),
                setCur(cur + 1)
              )}
            >
              <Copy />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8"
              aria-label="Delete slide"
              disabled={slides.length < 2}
              onClick={() => {
                change((xs) => (xs.splice(cur, 1), xs));
                setCur(Math.max(0, cur - 1));
              }}
            >
              <Trash2 />
            </Button>
            <Separator orientation="vertical" className="mx-1 !h-5" />
          </>
        )}
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setPresenting(true)}
          data-testid="present"
        >
          <Play /> Present
        </Button>
      </EditorBar>

      <div className="flex min-h-0 flex-1 flex-col-reverse md:flex-row">
        <ol
          className="bg-background flex shrink-0 gap-3 overflow-auto border-t p-3 md:w-52 md:flex-col md:border-t-0 md:border-r"
          aria-label="Slides"
          data-testid="slide-list"
        >
          {slides.map((x, i) => (
            <li key={i} className="flex shrink-0 gap-2">
              <span className="text-muted-foreground w-4 pt-1 text-right text-xs tabular-nums">
                {i + 1}
              </span>
              <button
                onClick={() => setCur(i)}
                aria-label={`Slide ${i + 1}`}
                aria-current={i === cur}
                className={cn(
                  "w-32 overflow-hidden rounded-md ring-1 ring-black/10 md:w-full",
                  i === cur && "ring-primary ring-2",
                )}
              >
                <SlideFace slide={x} index={i} />
              </button>
            </li>
          ))}
        </ol>
        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto p-4 sm:p-8">
          <div className="w-full max-w-5xl overflow-hidden rounded-lg shadow-md ring-1 ring-black/5">
            <SlideFace
              key={cur}
              slide={slide}
              index={cur}
              edit={
                readOnly
                  ? undefined
                  : {
                      onTitle: (title) => patch({ title }),
                      onBody: (body) => patch({ body }),
                    }
              }
            />
          </div>
        </div>
      </div>
      {!readOnly && (
        <div className="bg-background border-t px-4 py-2">
          <textarea
            value={slide.notes ?? ""}
            onChange={(e) => patch({ notes: e.target.value })}
            placeholder="Speaker notes"
            aria-label="Speaker notes"
            rows={2}
            className="text-muted-foreground w-full resize-none bg-transparent text-sm outline-none"
          />
        </div>
      )}
      {presenting && (
        <Presenter
          slides={slides}
          start={cur}
          onClose={(i) => (setPresenting(false), setCur(i))}
        />
      )}
    </div>
  );
}

function Presenter({
  slides,
  start,
  onClose,
}: {
  slides: Slide[];
  start: number;
  onClose: (at: number) => void;
}) {
  const [i, setI] = useState(start);
  const root = useRef<HTMLDivElement>(null);
  const go = useCallback(
    (d: number) => setI((n) => Math.max(0, Math.min(slides.length - 1, n + d))),
    [slides.length],
  );
  const close = useCallback(() => {
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    onClose(i);
  }, [i, onClose]);

  useEffect(() => {
    root.current?.requestFullscreen?.().catch(() => {});
    const onKey = (e: KeyboardEvent) => {
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"].includes(e.key))
        (e.preventDefault(), go(1));
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace"].includes(e.key))
        (e.preventDefault(), go(-1));
      else if (e.key === "Escape") close();
    };
    const onFs = () => !document.fullscreenElement && close();
    window.addEventListener("keydown", onKey);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [go, close]);

  return (
    <div
      ref={root}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black"
      data-testid="presenter"
      onClick={() => go(1)}
    >
      <div className="w-full max-w-[calc(100svh*16/9)]">
        <SlideFace slide={slides[i]} index={i} />
      </div>
      <div
        className="absolute right-0 bottom-0 left-0 flex items-center justify-center gap-2 p-4 text-white/60 opacity-0 transition-opacity hover:opacity-100"
        onClick={(e) => e.stopPropagation()}
      >
        <Button
          variant="ghost"
          size="icon"
          className="text-white hover:bg-white/10 hover:text-white"
          aria-label="Previous slide"
          onClick={() => go(-1)}
        >
          <ChevronLeft />
        </Button>
        <span className="text-sm tabular-nums" data-testid="presenter-count">
          {i + 1} / {slides.length}
        </span>
        <Button
          variant="ghost"
          size="icon"
          className="text-white hover:bg-white/10 hover:text-white"
          aria-label="Next slide"
          onClick={() => go(1)}
        >
          <ChevronRight />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="text-white hover:bg-white/10 hover:text-white"
          aria-label="Exit presentation"
          onClick={close}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
