/** Task → factory matching. Pure so it can be unit-tested; swap for embeddings later. */

const STOP = new Set(
  "a an and are as at be by can could do for from get give how i in into is it me my of on or our please should so that the this to up us we what when with would you your new make create".split(
    " "
  )
);

export function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, " ")
      .split(/\s+/)
      .map((w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, "") : w))
      .filter((w) => w.length > 1 && !STOP.has(w))
  );
}

/** Overlap between a task and a factory's triggers/name. 0..1. Swap for embeddings later. */
export function scoreFactory(task: string, f: { name: string; description: string; triggers: string[] }): number {
  const t = tokens(task);
  if (!t.size) return 0;
  let best = 0;
  for (const c of [...f.triggers, f.name, `${f.name} ${f.description}`]) {
    const ct = tokens(c);
    if (!ct.size) continue;
    let shared = 0;
    for (const w of t) if (ct.has(w)) shared++;
    const recall = shared / ct.size; // how much of the trigger the task covers
    const precision = shared / t.size;
    best = Math.max(best, (2 * recall * precision) / (recall + precision || 1));
  }
  return Math.round(best * 100) / 100;
}

