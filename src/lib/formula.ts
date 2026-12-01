/**
 * A small spreadsheet formula evaluator for the in-hub sheet editor: numbers, cell references
 * (B2), ranges inside functions (SUM(B2:B5)), + - * / ^, parentheses, and SUM, AVERAGE, MIN,
 * MAX, COUNT, ROUND, ABS. Anything else shows #ERR, and the formula is still saved to .xlsx
 * unchanged, so Excel or Sheets computes it properly.
 */

export type Grid = (string | number | null)[][];

export const colName = (i: number): string =>
  i < 26
    ? String.fromCharCode(65 + i)
    : colName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26));
const colIndex = (s: string) =>
  [...s.toUpperCase()].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

export function parseRef(ref: string): [number, number] | null {
  const m = /^([A-Za-z]{1,3})(\d{1,6})$/.exec(ref);
  return m ? [Number(m[2]) - 1, colIndex(m[1])] : null;
}

type Val = number | number[];
class CycleError extends Error {}

export function evaluate(
  grid: Grid,
  r: number,
  c: number,
  seen = new Set<string>(),
): number | string | null {
  const raw = grid[r]?.[c] ?? null;
  if (typeof raw !== "string" || !raw.startsWith("=")) return raw;
  const key = `${r}:${c}`;
  if (seen.has(key)) return "#CYCLE";
  seen.add(key);
  try {
    const v = new Parser(raw.slice(1), (rr, cc) => {
      const x = evaluate(grid, rr, cc, seen);
      if (x === "#CYCLE") throw new CycleError();
      return typeof x === "number"
        ? x
        : typeof x === "string" && x.trim() !== "" && !isNaN(Number(x))
          ? Number(x)
          : x === null || x === ""
            ? 0
            : NaN;
    }).run();
    seen.delete(key);
    if (Array.isArray(v) || !isFinite(v)) return "#ERR";
    return Math.round(v * 1e10) / 1e10;
  } catch (e) {
    seen.delete(key);
    return e instanceof CycleError ? "#CYCLE" : "#ERR";
  }
}

const FNS: Record<string, (xs: number[]) => number> = {
  SUM: (xs) => xs.reduce((a, b) => a + b, 0),
  AVERAGE: (xs) =>
    xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN,
  MIN: (xs) => Math.min(...xs),
  MAX: (xs) => Math.max(...xs),
  COUNT: (xs) => xs.filter((x) => !isNaN(x)).length,
  ABS: (xs) => Math.abs(xs[0]),
  ROUND: (xs) => Number(xs[0].toFixed(Math.max(0, xs[1] ?? 0))),
};

class Parser {
  private i = 0;
  constructor(
    private s: string,
    private cell: (r: number, c: number) => number,
  ) {}
  run(): Val {
    const v = this.expr();
    this.ws();
    if (this.i < this.s.length) throw new Error("Unexpected " + this.s[this.i]);
    return v;
  }
  private ws() {
    while (this.s[this.i] === " ") this.i++;
  }
  private num(v: Val): number {
    if (Array.isArray(v)) throw new Error("Range outside a function");
    return v;
  }
  private expr(): Val {
    let v = this.term();
    for (;;) {
      this.ws();
      const op = this.s[this.i];
      if (op !== "+" && op !== "-") return v;
      this.i++;
      const r = this.num(this.term());
      v = op === "+" ? this.num(v) + r : this.num(v) - r;
    }
  }
  private term(): Val {
    let v = this.power();
    for (;;) {
      this.ws();
      const op = this.s[this.i];
      if (op !== "*" && op !== "/") return v;
      this.i++;
      const r = this.num(this.power());
      v = op === "*" ? this.num(v) * r : this.num(v) / r;
    }
  }
  private power(): Val {
    const b = this.unary();
    this.ws();
    if (this.s[this.i] === "^") {
      this.i++;
      return Math.pow(this.num(b), this.num(this.power()));
    }
    return b;
  }
  private unary(): Val {
    this.ws();
    if (this.s[this.i] === "-") {
      this.i++;
      return -this.num(this.unary());
    }
    if (this.s[this.i] === "+") {
      this.i++;
      return this.unary();
    }
    return this.atom();
  }
  private atom(): Val {
    this.ws();
    const rest = this.s.slice(this.i);
    if (rest[0] === "(") {
      this.i++;
      const v = this.expr();
      this.ws();
      if (this.s[this.i++] !== ")") throw new Error("Missing )");
      return v;
    }
    const n = /^\d+(\.\d+)?(e[+-]?\d+)?/i.exec(rest);
    if (n) {
      this.i += n[0].length;
      return Number(n[0]);
    }
    const fn = /^([A-Za-z]+)\s*\(/.exec(rest);
    if (fn && FNS[fn[1].toUpperCase()]) {
      this.i += fn[0].length;
      const args: number[] = [];
      this.ws();
      if (this.s[this.i] !== ")")
        for (;;) {
          const v = this.expr();
          args.push(...(Array.isArray(v) ? v : [v]));
          this.ws();
          if (this.s[this.i] === ",") {
            this.i++;
            continue;
          }
          break;
        }
      if (this.s[this.i++] !== ")") throw new Error("Missing )");
      return FNS[fn[1].toUpperCase()](args.filter((x) => !isNaN(x)));
    }
    const range = /^([A-Za-z]{1,3}\d{1,6}):([A-Za-z]{1,3}\d{1,6})/.exec(rest);
    if (range) {
      this.i += range[0].length;
      const [a, b] = [parseRef(range[1])!, parseRef(range[2])!];
      const out: number[] = [];
      for (let r = Math.min(a[0], b[0]); r <= Math.max(a[0], b[0]); r++)
        for (let c = Math.min(a[1], b[1]); c <= Math.max(a[1], b[1]); c++)
          out.push(this.cell(r, c));
      return out;
    }
    const ref = /^[A-Za-z]{1,3}\d{1,6}/.exec(rest);
    if (ref) {
      this.i += ref[0].length;
      const [r, c] = parseRef(ref[0])!;
      return this.cell(r, c);
    }
    throw new Error("Can't read " + rest.slice(0, 10));
  }
}
