#!/usr/bin/env node
/**
 * Generate synthetic graph data (same schema as the demo app) to stress-test
 * RENDERING with 10K..500K items.
 *
 *   node scripts/generate-perf-data.mjs --items 50000 --yes
 *
 * Reads DB_SCHEME/DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_DATABASE from env
 * (same as the app, e.g. `set -a; . apps/ontoverse-demo-app/.env.local; set +a`).
 *
 * Everything created carries `synthetic: true`, so it can be removed with
 *   node scripts/generate-perf-data.mjs --clear --yes
 * Never point this at a shared/production DB: use a scratch database.
 *
 * Options (defaults in brackets):
 *   --items N        number of Paper nodes [50000]
 *   --depth N        collection tree depth, root = level 0 [3]
 *   --branching N    children per collection [8]   (leaves = branching^depth)
 *   --skew S         leaf-size skew: 0 = uniform, 1 = zipf (a few huge leaves) [0.8]
 *   --clones F       fraction of items that also get a PaperClone [0.05]
 *   --sim-within N   avg within-topic similarity edges per item [2]
 *   --sim-cross N    avg cross-topic similarity edges per item [0.5]
 *   --seed N         PRNG seed, for reproducible datasets [42]
 *   --batch-size N   rows per transaction [5000]
 *   --clear          delete previously generated synthetic data and exit
 *   --yes            required, confirms the target DB is disposable
 */
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
// neo4j-driver is installed under the apps, not the repo root.
const require = createRequire(path.join(here, "../apps/ontoverse-demo-app/package.json"));
const neo4j = require("neo4j-driver");

// ---- schema (mirror apps/ontoverse-demo-app/lib/ontoverseConfig.ts) ----
const S = {
  item: "Paper",
  collection: "Collection",
  clone: "PaperClone",
  memberOf: "MEMBER_OF",
  parentOf: "PARENT_OF",
  cloneLink: "MATCHING_PAPER",
  simCross: "SIMILAR_TO_BETWEEN_TOPIC",
  simWithin: "SIMILAR_TO_WITHIN_TOPIC",
};

// ---- args ----
const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i >= 0 ? Number(args[i + 1]) : d;
};
const cfg = {
  items: opt("items", 50000),
  depth: opt("depth", 3),
  branching: opt("branching", 8),
  skew: opt("skew", 0.8),
  clones: opt("clones", 0.05),
  simWithin: opt("sim-within", 2),
  simCross: opt("sim-cross", 0.5),
  seed: opt("seed", 42),
  batch: opt("batch-size", 5000),
};

if (!flag("yes")) {
  console.error("Refusing to run without --yes (this writes/deletes lots of data). Use a scratch DB.");
  process.exit(1);
}

// ---- seeded PRNG (mulberry32) ----
let _s = cfg.seed >>> 0;
const rnd = () => {
  _s = (_s + 0x6d2b79f5) >>> 0;
  let t = _s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const int = (n) => Math.floor(rnd() * n);
const pick = (a) => a[int(a.length)];
const poisson = (mean) => {
  // Knuth; fine for small means
  const L = Math.exp(-mean);
  let k = 0, p = 1;
  do { k++; p *= rnd(); } while (p > L);
  return k - 1;
};

const WORDS = ["protein", "kinase", "receptor", "pathway", "inhibitor", "cohort", "trial", "gene", "expression",
  "binding", "cancer", "immune", "response", "mutation", "therapy", "biomarker", "assay", "dose", "tumour", "cell",
  "signalling", "clinical", "outcome", "genome", "variant", "antibody", "metabolism", "toxicity", "efficacy", "model"];
const JOURNALS = ["Nature", "Science", "Cell", "The Lancet", "NEJM", "PNAS", "JAMA", "Oncogene", "Blood", "Gut"];
const LAST = ["Smith", "Jones", "Patel", "Nowak", "Garcia", "Chen", "Müller", "Rossi", "Kim", "Okafor", "Ivanov", "Silva"];
const sentence = (n) => Array.from({ length: n }, () => pick(WORDS)).join(" ");
const authors = () => Array.from({ length: 1 + int(6) }, () => `${pick(LAST)} ${String.fromCharCode(65 + int(26))}`);

// ---- build collections ----
const collections = []; // {id, name, level, parent}
const leaves = [];
(function build(parent, level, path) {
  const id = `SYNTH:${path}`;
  const node = { id, name: `Synthetic ${path}`, level, parent };
  collections.push(node);
  if (level === cfg.depth) { leaves.push(node); return; }
  for (let i = 0; i < cfg.branching; i++) build(node, level + 1, `${path}.${i}`);
})(null, 0, "R");

// leaf weights: zipf-like skew (weight_i = 1/(i+1)^skew), shuffled so big leaves are scattered
const weights = leaves.map((_, i) => 1 / Math.pow(i + 1, cfg.skew));
for (let i = weights.length - 1; i > 0; i--) { const j = int(i + 1); [weights[i], weights[j]] = [weights[j], weights[i]]; }
const cum = []; weights.reduce((a, w, i) => (cum[i] = a + w), 0);
const total = cum[cum.length - 1];
const pickLeaf = () => {
  const x = rnd() * total;
  let lo = 0, hi = cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < x) lo = m + 1; else hi = m; }
  return lo;
};

// ---- build items ----
const items = [];
const byLeaf = leaves.map(() => []);
for (let i = 0; i < cfg.items; i++) {
  const l = pickLeaf();
  const year = 1995 + int(31);
  items.push({
    id: `SYNTH-P-${i}`,
    leaf: leaves[l].id,
    props: {
      itemID: i,
      nodeID: `SYNTH-P-${i}`,
      title: sentence(6 + int(8)),
      abstract: sentence(60 + int(80)),
      authors: authors(),
      journal: pick(JOURNALS),
      year,
      date: `${year}-${String(1 + int(12)).padStart(2, "0")}-${String(1 + int(28)).padStart(2, "0")}`,
      doi: `10.${1000 + int(9000)}/synth.${i}`,
      pmid: String(10000000 + i),
      keywords: Array.from({ length: 2 + int(5) }, () => pick(WORDS)),
      meshTerms: Array.from({ length: 1 + int(5) }, () => pick(WORDS)),
      graphLevel: cfg.depth + 1,
      synthetic: true,
    },
  });
  byLeaf[l].push(i);
}

// ---- edges ----
const edges = []; // {a, b, type, w}
const seen = new Set();
const addEdge = (a, b, type) => {
  if (a === b) return;
  const key = a < b ? `${a}|${b}|${type}` : `${b}|${a}|${type}`;
  if (seen.has(key)) return;
  seen.add(key);
  edges.push({ a: items[a].id, b: items[b].id, type, w: Math.round(rnd() * 100) / 100 });
};
for (let l = 0; l < byLeaf.length; l++) {
  const members = byLeaf[l];
  if (members.length < 2) continue;
  for (const a of members) {
    for (let k = poisson(cfg.simWithin); k > 0; k--) addEdge(a, pick(members), S.simWithin);
  }
}
for (let a = 0; a < items.length; a++) {
  for (let k = poisson(cfg.simCross); k > 0; k--) addEdge(a, int(items.length), S.simCross);
}

// ---- clones ----
const clones = [];
for (let i = 0; i < items.length; i++) {
  if (rnd() >= cfg.clones) continue;
  const other = leaves[pickLeaf()].id;
  clones.push({ id: `SYNTH-C-${i}`, of: items[i].id, leaf: other, props: { ...items[i].props, nodeID: `SYNTH-C-${i}` } });
}

// ---- write ----
const url = `${process.env.DB_SCHEME || "neo4j"}://${process.env.DB_HOST || "localhost"}:${process.env.DB_PORT || "7687"}`;
const driver = neo4j.driver(url, neo4j.auth.basic(process.env.DB_USERNAME || "neo4j", process.env.DB_PASSWORD || ""));
const database = process.env.DB_DATABASE || undefined;

async function run(cypher, params = {}) {
  const session = driver.session({ database });
  try { return await session.run(cypher, params); } finally { await session.close(); }
}
// JS numbers are sent as floats; the app expects Neo4j integers (LowHigh).
const INT_KEYS = new Set(["itemID", "year", "graphLevel"]);
const fixInts = (v) => {
  if (Array.isArray(v)) return v.map(fixInts);
  if (v && typeof v === "object") {
    return Object.fromEntries(Object.entries(v).map(([k, x]) =>
      [k, INT_KEYS.has(k) && typeof x === "number" ? neo4j.int(x) : fixInts(x)]));
  }
  return v;
};
async function batched(label, rows, cypher) {
  rows = fixInts(rows);
  const t0 = Date.now();
  for (let i = 0; i < rows.length; i += cfg.batch) {
    await run(cypher, { rows: rows.slice(i, i + cfg.batch) });
  }
  console.log(`  ${label}: ${rows.length} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

try {
  if (flag("clear")) {
    let n;
    do {
      const r = await run(`MATCH (n {synthetic: true}) WITH n LIMIT 20000 DETACH DELETE n RETURN count(*) AS c`);
      n = r.records[0].get("c").toNumber();
      console.log(`  deleted ${n}`);
    } while (n > 0);
    process.exit(0);
  }

  console.log(`Generating ${cfg.items} items, ${leaves.length} leaf collections (${collections.length} total), ` +
    `${clones.length} clones, ${edges.length} similarity edges -> ${url}/${database ?? "(default)"}`);

  for (const label of [S.item, S.clone, S.collection]) {
    await run(`CREATE INDEX synth_${label.toLowerCase()}_nodeid IF NOT EXISTS FOR (n:${label}) ON (n.nodeID)`);
  }

  await run(`CREATE INDEX synth_collection_cid IF NOT EXISTS FOR (n:${S.collection}) ON (n.collectionID)`);
  await run(`CALL db.awaitIndexes(120)`);
  await batched("collections", collections.map((c) => ({
    id: c.id, props: { collectionID: c.id, collectionName: c.name, graphLevel: c.level, synthetic: true },
  })), `UNWIND $rows AS r CREATE (c:${S.collection}) SET c = r.props`);
  await batched("collection hierarchy", collections.filter((c) => c.parent).map((c) => ({ p: c.parent.id, c: c.id })),
    `UNWIND $rows AS r MATCH (p:${S.collection} {collectionID: r.p}), (c:${S.collection} {collectionID: r.c}) CREATE (p)-[:${S.parentOf}]->(c)`);

  await batched("items", items.map((i) => ({ props: i.props })),
    `UNWIND $rows AS r CREATE (n:${S.item}) SET n = r.props`);
  await batched("memberOf", items.map((i) => ({ n: i.id, c: i.leaf })),
    `UNWIND $rows AS r MATCH (n:${S.item} {nodeID: r.n}), (c:${S.collection} {collectionID: r.c}) CREATE (n)-[:${S.memberOf}]->(c)`);

  if (clones.length) {
    await batched("clones", clones.map((c) => ({ props: c.props })),
      `UNWIND $rows AS r CREATE (n:${S.clone}) SET n = r.props`);
    await batched("clone memberOf", clones.map((c) => ({ n: c.id, c: c.leaf })),
      `UNWIND $rows AS r MATCH (n:${S.clone} {nodeID: r.n}), (c:${S.collection} {collectionID: r.c}) CREATE (n)-[:${S.memberOf}]->(c)`);
    await batched("clone links", clones.map((c) => ({ n: c.id, o: c.of })),
      `UNWIND $rows AS r MATCH (n:${S.clone} {nodeID: r.n}), (o:${S.item} {nodeID: r.o}) CREATE (n)-[:${S.cloneLink}]->(o)`);
  }

  for (const type of [S.simWithin, S.simCross]) {
    await batched(type, edges.filter((e) => e.type === type),
      `UNWIND $rows AS r MATCH (a:${S.item} {nodeID: r.a}), (b:${S.item} {nodeID: r.b}) CREATE (a)-[:${type} {edgeWeight: r.w, synthetic: true}]->(b)`);
  }
  console.log("Done. Remove with: node scripts/generate-perf-data.mjs --clear --yes");
} finally {
  await driver.close();
}
