/**
 * Tiny server-side stage timer. Collected stages are logged as a table and sent
 * to the browser in a `Server-Timing` header, so they show up in the DevTools
 * Network panel (Timing tab) and in the ontoverse load report.
 */
export interface ServerTimer {
  timeSync<T>(name: string, fn: () => T): T;
  time<T>(name: string, fn: () => Promise<T>): Promise<T>;
  /** Attach a non-timing value (counts, sizes) to the report. */
  note(name: string, value: string | number): void;
  /** `Server-Timing` header value. */
  header(): string;
  /** Print a table to the server console. */
  log(title: string): void;
}

const now = () => performance.now();
// Server-Timing metric names are HTTP tokens: letters, digits and a few symbols.
const token = (name: string) => name.replace(/[^A-Za-z0-9_.-]+/g, "_");

export function createTimer(): ServerTimer {
  const stages: Array<{ name: string; ms: number }> = [];
  const notes: Array<{ name: string; value: string | number }> = [];
  const t0 = now();

  return {
    timeSync(name, fn) {
      const s = now();
      try {
        return fn();
      } finally {
        stages.push({ name, ms: now() - s });
      }
    },
    async time(name, fn) {
      const s = now();
      try {
        return await fn();
      } finally {
        stages.push({ name, ms: now() - s });
      }
    },
    note(name, value) {
      notes.push({ name, value });
    },
    header() {
      const parts = stages.map(
        (s) => `${token(s.name)};dur=${s.ms.toFixed(1)}`,
      );
      parts.push(`total;dur=${(now() - t0).toFixed(1)}`);
      for (const n of notes) parts.push(`${token(n.name)};desc="${n.value}"`);
      return parts.join(", ");
    },
    log(title) {
      console.log(`[ontoverse perf] ${title}`);
      console.table([
        ...stages.map((s) => ({ step: s.name, ms: Math.round(s.ms) })),
        { step: "TOTAL", ms: Math.round(now() - t0) },
      ]);
      if (notes.length) console.table(notes);
    },
  };
}
