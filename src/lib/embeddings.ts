import { createHash } from "node:crypto";

/**
 * Text → vector. With OPENAI_API_KEY or VOYAGE_API_KEY set, a hosted embedding model is used;
 * otherwise a local feature-hashing embedding (words, word pairs and character trigrams hashed
 * into 384 dimensions). The local one needs no network and catches shared vocabulary and
 * spelling variants; the hosted ones also catch meaning ("churn risk" ≈ "might not renew").
 */

export const LOCAL_MODEL = "local-hash-384";
const DIM = 384;

const STOP = new Set(
  "a an and are as at be by for from has have in is it its of on or our that the their this to was we were will with you your".split(" ")
);

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) ?? [])
    .map((w) => w.replace(/'s$/, ""))
    .filter((w) => w.length > 1 && !STOP.has(w))
    .map(stem);
}

function stem(w: string): string {
  if (w.length > 5 && w.endsWith("ing")) return w.slice(0, -3);
  if (w.length > 4 && w.endsWith("ies")) return w.slice(0, -3) + "y";
  if (w.length > 4 && w.endsWith("es") && /(ss|sh|ch|x)es$/.test(w)) return w.slice(0, -2);
  if (w.length > 3 && w.endsWith("s") && !w.endsWith("ss")) return w.slice(0, -1);
  if (w.length > 4 && w.endsWith("ed")) return w.slice(0, -2);
  return w;
}

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

export function localEmbed(text: string): Float32Array {
  const v = new Float32Array(DIM);
  const add = (feat: string, w: number) => {
    const h = fnv(feat);
    v[h % DIM] += (h & 0x80000000 ? -1 : 1) * w;
  };
  const toks = tokenize(text);
  toks.forEach((t, i) => {
    add("w:" + t, 1);
    if (i > 0) add("b:" + toks[i - 1] + "_" + t, 0.5);
    const p = `_${t}_`;
    for (let j = 0; j + 3 <= p.length; j++) add("c:" + p.slice(j, j + 3), 0.25);
  });
  return normalize(v);
}

function normalize(v: Float32Array): Float32Array {
  let n = 0;
  for (const x of v) n += x * x;
  n = Math.sqrt(n) || 1;
  for (let i = 0; i < v.length; i++) v[i] /= n;
  return v;
}

export function cosine(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export const toBlob = (v: Float32Array) => Buffer.from(v.buffer, v.byteOffset, v.byteLength);
export const fromBlob = (b: Uint8Array) => new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength));
export const textHash = (t: string) => createHash("sha256").update(t).digest("hex").slice(0, 16);

/** The hosted model in use, if any. */
export function remoteModel(): { model: string; embed: (texts: string[]) => Promise<Float32Array[]> } | null {
  if (process.env.OPENAI_API_KEY)
    return {
      model: "openai:text-embedding-3-small",
      embed: async (input) => {
        const r = await fetch("https://api.openai.com/v1/embeddings", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.OPENAI_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "text-embedding-3-small", input }),
        });
        if (!r.ok) throw new Error(`OpenAI embeddings ${r.status}`);
        const j = (await r.json()) as { data: { embedding: number[] }[] };
        return j.data.map((d) => normalize(Float32Array.from(d.embedding)));
      },
    };
  if (process.env.VOYAGE_API_KEY)
    return {
      model: "voyage:voyage-3-lite",
      embed: async (input) => {
        const r = await fetch("https://api.voyageai.com/v1/embeddings", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.VOYAGE_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model: "voyage-3-lite", input }),
        });
        if (!r.ok) throw new Error(`Voyage embeddings ${r.status}`);
        const j = (await r.json()) as { data: { embedding: number[] }[] };
        return j.data.map((d) => normalize(Float32Array.from(d.embedding)));
      },
    };
  return null;
}
