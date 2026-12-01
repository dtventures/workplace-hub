"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Columns3, Plus, Rows3, Trash2 } from "lucide-react";
import type { Cell, SheetModel } from "@/lib/office";
import { colName, evaluate } from "@/lib/formula";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import { EditorBar, SaveButton, useSave } from "./use-save";

type Pos = [number, number];

const parse = (raw: string): Cell => {
  if (raw === "") return null;
  if (raw.startsWith("=")) return raw;
  const n = Number(raw.replace(/,/g, ""));
  return raw.trim() !== "" && isFinite(n) && /^[\s\d.,+-e]+$/i.test(raw)
    ? n
    : raw;
};
const show = (v: Cell | string) =>
  typeof v === "number"
    ? v.toLocaleString(undefined, {
        maximumFractionDigits: Math.abs(v) < 1 && v !== 0 ? 4 : 2,
      })
    : (v ?? "");

/** Drop empty rows and columns at the edges so saved files stay tidy. */
function trim(rows: Cell[][]): Cell[][] {
  const filled = (c: Cell) => c !== null && c !== "";
  let last = rows.length;
  while (last > 0 && !rows[last - 1]?.some(filled)) last--;
  return rows.slice(0, last).map((r) => {
    let end = r.length;
    while (end > 0 && !filled(r[end - 1])) end--;
    return r.slice(0, end).map((c) => c ?? null);
  });
}

/** A spreadsheet grid with a formula bar. Formulas compute live and save as real Excel formulas. */
export function SheetEditor({
  id,
  model: initial,
  readOnly,
}: {
  id: string;
  model: SheetModel;
  readOnly?: boolean;
}) {
  const [model, setModel] = useState<SheetModel>(() =>
    initial.sheets.length
      ? initial
      : { sheets: [{ name: "Sheet1", rows: [] }] },
  );
  const [tab, setTab] = useState(0);
  const [sel, setSel] = useState<Pos>([0, 0]);
  const [editing, setEditing] = useState<string | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const s = useSave(id, () => ({
    kind: "sheet",
    model: {
      sheets: model.sheets.map((sh) => ({ ...sh, rows: trim(sh.rows) })),
    },
  }));

  const rows = model.sheets[tab].rows;
  const nRows = Math.max(rows.length + 10, 30);
  const nCols = Math.max(Math.max(0, ...rows.map((r) => r.length)) + 3, 10);
  const raw = (r: number, c: number) => rows[r]?.[c] ?? null;
  const values = useMemo(() => {
    const out = new Map<string, Cell | string>();
    rows.forEach((row, r) =>
      row.forEach((_, c) => out.set(`${r}:${c}`, evaluate(rows, r, c))),
    );
    return out;
  }, [rows]);

  function update(fn: (rows: Cell[][]) => Cell[][]) {
    if (readOnly) return;
    setModel((m) => ({
      sheets: m.sheets.map((sh, i) =>
        i === tab ? { ...sh, rows: fn(sh.rows.map((r) => [...r])) } : sh,
      ),
    }));
    s.markDirty();
  }
  function setCell([r, c]: Pos, text: string) {
    update((rs) => {
      while (rs.length <= r) rs.push([]);
      while (rs[r].length <= c) rs[r].push(null);
      rs[r][c] = parse(text);
      return rs;
    });
  }
  const move = (dr: number, dc: number) =>
    setSel(([r, c]) => [
      Math.max(0, Math.min(nRows - 1, r + dr)),
      Math.max(0, Math.min(nCols - 1, c + dc)),
    ]);
  const cellInput = useRef<HTMLInputElement>(null);
  // The selected cell always holds a focused input, so typing goes straight into it.
  useEffect(
    () => cellInput.current?.focus({ preventScroll: false }),
    [sel, tab],
  );
  const focusCell = () =>
    requestAnimationFrame(() => cellInput.current?.focus());

  function commit(dr = 0, dc = 0) {
    if (editing !== null) setCell(sel, editing);
    setEditing(null);
    move(dr, dc);
    focusCell();
  }

  function onCellKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const k = e.key;
    if (editing !== null) {
      if (k === "Enter") commit(1, 0);
      else if (k === "Tab") commit(0, e.shiftKey ? -1 : 1);
      else if (k === "Escape") setEditing(null);
      else return;
    } else if (k === "ArrowUp") move(-1, 0);
    else if (k === "ArrowDown" || k === "Enter") move(1, 0);
    else if (k === "ArrowLeft") move(0, -1);
    else if (k === "ArrowRight") move(0, 1);
    else if (k === "Tab") move(0, e.shiftKey ? -1 : 1);
    else if (k === "F2" && !readOnly) setEditing(String(raw(...sel) ?? ""));
    else if ((k === "Backspace" || k === "Delete") && !readOnly)
      setCell(sel, "");
    else return;
    e.preventDefault();
  }

  const selRaw = String(raw(...sel) ?? "");

  return (
    <div className="flex h-[calc(100svh-7.5rem)] min-h-[420px] flex-col">
      <EditorBar right={<SaveButton {...s} readOnly={readOnly} />}>
        {!readOnly && (
          <>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => update((rs) => (rs.splice(sel[0] + 1, 0, []), rs))}
            >
              <Rows3 /> <span className="hidden sm:inline">Insert row</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                update((rs) =>
                  rs.map((r) =>
                    r.length > sel[1] ? (r.splice(sel[1] + 1, 0, null), r) : r,
                  ),
                )
              }
            >
              <Columns3 />{" "}
              <span className="hidden sm:inline">Insert column</span>
            </Button>
            <Button
              variant="ghost"
              size="sm"
              aria-label="Delete row"
              onClick={() => update((rs) => (rs.splice(sel[0], 1), rs))}
            >
              <Trash2 /> <span className="hidden sm:inline">Delete row</span>
            </Button>
            <Separator orientation="vertical" className="mx-1 !h-5" />
          </>
        )}
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span
            className="text-muted-foreground w-10 shrink-0 text-center font-mono text-xs"
            data-testid="cell-name"
          >
            {colName(sel[1])}
            {sel[0] + 1}
          </span>
          <span className="text-muted-foreground font-serif text-sm italic">
            fx
          </span>
          <input
            className="h-8 min-w-0 flex-1 rounded-md border bg-transparent px-2 font-mono text-sm outline-none focus-visible:ring-2"
            aria-label="Formula bar"
            data-testid="formula-bar"
            readOnly={readOnly}
            value={editing ?? selRaw}
            onChange={(e) => setEditing(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commit(1, 0);
              if (e.key === "Escape") (setEditing(null), focusCell());
            }}
          />
        </div>
      </EditorBar>

      <div
        ref={grid}
        className="bg-background relative min-h-0 flex-1 overflow-auto outline-none"
        data-testid="sheet-grid"
      >
        <table className="border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="bg-muted sticky top-0 left-0 z-20 w-10 min-w-10 border-r border-b" />
              {Array.from({ length: nCols }, (_, c) => (
                <th
                  key={c}
                  className={cn(
                    "bg-muted text-muted-foreground sticky top-0 z-10 h-7 min-w-[104px] border-r border-b text-xs font-normal",
                    c === sel[1] && "bg-accent text-foreground",
                  )}
                >
                  {colName(c)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: nRows }, (_, r) => (
              <tr key={r}>
                <th
                  className={cn(
                    "bg-muted text-muted-foreground sticky left-0 z-10 h-7 border-r border-b text-xs font-normal tabular-nums",
                    r === sel[0] && "bg-accent text-foreground",
                  )}
                >
                  {r + 1}
                </th>
                {Array.from({ length: nCols }, (_, c) => {
                  const active = r === sel[0] && c === sel[1];
                  const v = values.get(`${r}:${c}`) ?? null;
                  const err =
                    typeof v === "string" &&
                    v.startsWith("#") &&
                    typeof raw(r, c) === "string" &&
                    String(raw(r, c)).startsWith("=");
                  return (
                    <td
                      key={c}
                      data-cell={`${colName(c)}${r + 1}`}
                      onMouseDown={(e) => {
                        // Keep focus in the cell input instead of letting the click blur it.
                        if (e.target !== cellInput.current) e.preventDefault();
                        if (editing !== null && !active) commit();
                        setSel([r, c]);
                        focusCell();
                      }}
                      onDoubleClick={() =>
                        !readOnly &&
                        (setEditing(String(raw(r, c) ?? "")), focusCell())
                      }
                      className={cn(
                        "relative h-7 max-w-[240px] truncate border-r border-b px-2 whitespace-nowrap",
                        typeof v === "number" && "text-right tabular-nums",
                        r === 0 && "font-medium",
                        err && "text-destructive",
                        active &&
                          "outline-primary z-[1] outline-2 -outline-offset-1",
                      )}
                    >
                      {active && (
                        <input
                          ref={cellInput}
                          aria-label={`Cell ${colName(c)}${r + 1}`}
                          readOnly={readOnly}
                          className={cn(
                            "bg-background absolute inset-0 w-full px-2 font-mono text-sm outline-none",
                            editing === null && "opacity-0",
                          )}
                          value={editing ?? ""}
                          onChange={(e) => setEditing(e.target.value)}
                          onKeyDown={onCellKey}
                        />
                      )}
                      {show(v)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div
        className="bg-muted/60 flex items-center gap-1 overflow-x-auto border-t px-2 py-1"
        role="tablist"
        aria-label="Sheets"
      >
        {model.sheets.map((sh, i) => (
          <button
            key={i}
            role="tab"
            aria-selected={i === tab}
            onClick={() => (setTab(i), setSel([0, 0]), setEditing(null))}
            className={cn(
              "rounded px-3 py-1 text-xs whitespace-nowrap",
              i === tab
                ? "bg-background font-medium shadow-sm"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {sh.name}
          </button>
        ))}
        {!readOnly && (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label="Add sheet"
            onClick={() => {
              setModel((m) => ({
                sheets: [
                  ...m.sheets,
                  { name: `Sheet${m.sheets.length + 1}`, rows: [] },
                ],
              }));
              setTab(model.sheets.length);
              s.markDirty();
            }}
          >
            <Plus />
          </Button>
        )}
      </div>
    </div>
  );
}
