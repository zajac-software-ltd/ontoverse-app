/**
 * Lightweight load-time diagnostics (browser side).
 *
 * Every measurement is also published through the User Timing API
 * (`performance.measure("ov:<name>")`), so it appears in the DevTools
 * Performance panel under "Timings". `perfTrace.report()` prints them as a table
 * together with the server's `Server-Timing` metrics and the response size.
 *
 * The automatic report after the graph is drawn is on in development builds and
 * can be forced either way:  localStorage.ontoversePerf = "1" | "0".
 * Manual access from the console: `__ovPerf.report()`.
 */
export interface PerfEntry {
  name: string;
  ms: number;
}

const entries: PerfEntry[] = [];
const notes: Array<[string, string | number]> = [];
const marks = new Map<string, number>();
let itemsUrl: string | undefined;

const hasPerf = () => typeof performance !== "undefined";
const now = () => performance.now();

// Recording covers one load: it starts at reset() (or module load) and stops after
// autoReport(), so later zoom/pan updates don't grow the table or the browser's
// User Timing buffer. It is also off entirely when diagnostics are disabled.
let active = true;

function record(name: string, ms: number): void {
  if (!active || !enabled()) return;
  entries.push({ name, ms });
  try {
    performance.measure(`ov:${name}`, { start: now() - ms, duration: ms });
  } catch {
    /* User Timing options object not supported: the table still works. */
  }
}

function time<T>(name: string, fn: () => T): T {
  if (!hasPerf()) return fn();
  const t0 = now();
  try {
    return fn();
  } finally {
    record(name, now() - t0);
  }
}

async function timeAsync<T>(name: string, fn: () => Promise<T>): Promise<T> {
  if (!hasPerf()) return fn();
  const t0 = now();
  try {
    return await fn();
  } finally {
    record(name, now() - t0);
  }
}

/**
 * Returns `lap(name)`, which records the time since the previous lap (or since
 * this call) — handy for timing consecutive sections of one function.
 */
function lapper(): (name: string) => void {
  let last = hasPerf() ? now() : 0;
  return (name) => {
    if (!hasPerf()) return;
    const t = now();
    record(name, t - last);
    last = t;
  };
}

/** Remember "now" under `name` so a later {@link since} can measure up to it. */
function mark(name: string): void {
  if (hasPerf()) marks.set(name, now());
}

/** Record the time elapsed since `mark(fromMark)` as `name`. */
function since(name: string, fromMark: string): void {
  const t0 = marks.get(fromMark);
  if (hasPerf() && t0 !== undefined) record(name, now() - t0);
}

/**
 * Record how long the browser needs, from now, to style + lay out + paint what
 * has just been written to the DOM (next frame, then a task after it), then call
 * `done`. This is the "invisible" cost that no JavaScript timer sees.
 */
function afterPaint(name: string, done?: () => void): void {
  if (!hasPerf() || typeof requestAnimationFrame === "undefined") {
    done?.();
    return;
  }
  const t0 = now();
  requestAnimationFrame(() => {
    setTimeout(() => {
      record(name, now() - t0);
      done?.();
    }, 0);
  });
}

function note(name: string, value: string | number): void {
  notes.push([name, value]);
}

/** Tell the report which resource is the graph payload (for size + Server-Timing). */
function setItemsUrl(url: string): void {
  itemsUrl = url;
}

function reset(): void {
  active = true;
  entries.length = 0;
  notes.length = 0;
  marks.clear();
}

function enabled(): boolean {
  try {
    const flag = globalThis.localStorage?.getItem("ontoversePerf");
    if (flag === "1") return true;
    if (flag === "0") return false;
  } catch {
    /* storage blocked */
  }
  return (
    typeof process !== "undefined" && process.env?.NODE_ENV !== "production"
  );
}

function resourceRows(): Array<{ what: string; value: string }> {
  const rows: Array<{ what: string; value: string }> = [];
  if (!hasPerf() || !itemsUrl) return rows;
  const list = performance.getEntriesByType("resource").filter((e) =>
    e.name.includes(itemsUrl as string),
  ) as PerformanceResourceTiming[];
  const r = list[list.length - 1];
  if (!r) return rows;
  const mb = (b: number) => `${(b / 1048576).toFixed(2)} MB`;
  rows.push({
    what: "response size (decoded / transferred)",
    value: `${mb(r.decodedBodySize)} / ${mb(r.transferSize)}`,
  });
  rows.push({
    what: "request → first byte (server + latency)",
    value: `${(r.responseStart - r.requestStart).toFixed(0)} ms`,
  });
  rows.push({
    what: "first byte → last byte (download)",
    value: `${(r.responseEnd - r.responseStart).toFixed(0)} ms`,
  });
  for (const st of r.serverTiming ?? []) {
    rows.push({
      what: `server: ${st.name}`,
      value: [st.duration ? `${st.duration.toFixed(0)} ms` : "", st.description]
        .filter(Boolean)
        .join("  "),
    });
  }
  return rows;
}

function report(title = "Ontoverse load diagnostics"): void {
  if (typeof console === "undefined") return;
  console.groupCollapsed?.(`[ontoverse perf] ${title}`);
  console.table(
    entries.map((e) => ({ step: e.name, ms: Math.round(e.ms * 10) / 10 })),
  );
  const extra = [
    ...resourceRows(),
    ...notes.map(([what, value]) => ({ what, value: String(value) })),
  ];
  if (extra.length) console.table(extra);
  console.groupEnd?.();
}

/** Print the report if diagnostics are enabled (see top of file). */
function autoReport(title?: string): void {
  if (!active) return;
  if (enabled()) report(title);
  active = false;
}

export const perfTrace = {
  time,
  timeAsync,
  lapper,
  mark,
  since,
  afterPaint,
  note,
  setItemsUrl,
  reset,
  report,
  autoReport,
  enabled,
};

if (typeof window !== "undefined") {
  (window as unknown as { __ovPerf?: typeof perfTrace }).__ovPerf = perfTrace;
}
