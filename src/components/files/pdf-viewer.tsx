"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { Button } from "@/components/ui/button";
import { EditorBar } from "./use-save";

/** Renders every page of a PDF onto canvases, with zoom. Text stays selectable via pdf.js's text layer. */
export function PdfViewer({ src }: { src: string }) {
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [page, setPage] = useState(1);
  const pagesRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let task: { destroy: () => Promise<void> } | null = null;
    let cancelled = false;
    (async () => {
      try {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL(
          "pdfjs-dist/build/pdf.worker.min.mjs",
          import.meta.url,
        ).toString();
        const data = await fetch(src).then((r) => {
          if (!r.ok) throw new Error("Couldn't load the file");
          return r.arrayBuffer();
        });
        const loading = pdfjs.getDocument({ data });
        task = loading;
        const doc = await loading.promise;
        if (cancelled) return;
        setPdf(doc);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Couldn't open this PDF");
      }
    })();
    return () => {
      cancelled = true;
      task?.destroy();
    };
  }, [src]);

  // Track which page is in view for the "3 / 12" counter.
  useEffect(() => {
    const root = pagesRef.current;
    if (!root || !pdf) return;
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries)
          if (e.isIntersecting)
            setPage(Number((e.target as HTMLElement).dataset.page));
      },
      { threshold: 0.5 },
    );
    root.querySelectorAll("[data-page]").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [pdf, zoom]);

  return (
    <div>
      <EditorBar
        right={
          pdf && (
            <span
              className="text-muted-foreground text-xs tabular-nums"
              data-testid="pdf-pages"
            >
              Page {page} of {pdf.numPages}
            </span>
          )
        }
      >
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom out"
          onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.25).toFixed(2)))}
        >
          <Minus />
        </Button>
        <span className="w-12 text-center text-xs tabular-nums">
          {Math.round(zoom * 100)}%
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Zoom in"
          onClick={() => setZoom((z) => Math.min(3, +(z + 0.25).toFixed(2)))}
        >
          <Plus />
        </Button>
      </EditorBar>
      <div
        ref={pagesRef}
        className="flex flex-col items-center gap-4 overflow-x-auto px-2 py-6 sm:px-6"
        data-testid="pdf-viewer"
      >
        {error ? (
          <p className="text-destructive py-20 text-sm">{error}</p>
        ) : !pdf ? (
          <Loader2 className="text-muted-foreground my-20 size-6 animate-spin" />
        ) : (
          Array.from({ length: pdf.numPages }, (_, i) => (
            <PdfPage key={i} pdf={pdf} n={i + 1} zoom={zoom} />
          ))
        )}
      </div>
    </div>
  );
}

function PdfPage({
  pdf,
  n,
  zoom,
}: {
  pdf: PDFDocumentProxy;
  n: number;
  zoom: number;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);

  useEffect(() => {
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    let live = true;
    (async () => {
      const page = await pdf.getPage(n);
      if (!live || !canvas.current) return;
      // Fit the page to the screen on phones, then apply zoom.
      const base = page.getViewport({ scale: 1 });
      const fit = Math.min(1.25, (window.innerWidth - 32) / base.width);
      const viewport = page.getViewport({ scale: fit * zoom });
      const dpr = window.devicePixelRatio || 1;
      const c = canvas.current;
      c.width = Math.floor(viewport.width * dpr);
      c.height = Math.floor(viewport.height * dpr);
      setSize({ w: viewport.width, h: viewport.height });
      task = page.render({
        canvas: c,
        viewport,
        transform: dpr === 1 ? undefined : [dpr, 0, 0, dpr, 0, 0],
      });
      await task.promise.catch(() => {});
    })();
    return () => {
      live = false;
      task?.cancel();
    };
  }, [pdf, n, zoom]);

  return (
    <div
      data-page={n}
      className="bg-white shadow-sm ring-1 ring-black/5"
      style={
        size
          ? { width: size.w, height: size.h }
          : { width: 612, maxWidth: "100%", aspectRatio: "612/792" }
      }
    >
      <canvas
        ref={canvas}
        className="block size-full"
        aria-label={`Page ${n}`}
      />
    </div>
  );
}
