/** Starts the workflow scheduler once per server process (Node runtime only). */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as unknown as { __hubScheduler?: NodeJS.Timeout };
  if (g.__hubScheduler) return;
  const { runDueWorkflows } = await import("./lib/workflows");
  const { runDueSyncs } = await import("./lib/sync");
  const tick = () => {
    try {
      runDueWorkflows();
    } catch (e) {
      console.error("[hub] scheduler tick failed", e);
    }
    try {
      // Pull changes from connected apps on their schedule (webhooks trigger pulls sooner).
      runDueSyncs();
    } catch (e) {
      console.error("[hub] sync tick failed", e);
    }
  };
  g.__hubScheduler = setInterval(tick, 30_000);
  setTimeout(tick, 5_000);
}
