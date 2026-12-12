#!/usr/bin/env node
/**
 * Runs the ORIGINAL and the OPTIMISED graph query against the database in the
 * environment (DB_SCHEME/DB_HOST/DB_PORT/DB_USERNAME/DB_PASSWORD/DB_DATABASE) and
 * checks they return exactly the same nodes and relationships. Read-only.
 *
 *   (set -a; . apps/ontoverse-demo-app/.env.local; set +a; node scripts/compare-graph-queries.mjs)
 *
 * Needs Node >= 22.6 (imports the TypeScript query module directly).
 */
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const require = createRequire(path.join(here, "../apps/ontoverse-demo-app/package.json"));
const neo4j = require("neo4j-driver");
const queries = await import(
  pathToFileURL(path.join(here, "../apps/ontoverse-demo-app/lib/items/model/cypherQuery.ts")).href
);

const url = `${process.env.DB_SCHEME || "neo4j"}://${process.env.DB_HOST || "localhost"}:${process.env.DB_PORT || "7687"}`;
const driver = neo4j.driver(url, neo4j.auth.basic(process.env.DB_USERNAME || "neo4j", process.env.DB_PASSWORD || ""));
const database = process.env.DB_DATABASE || undefined;

async function run(label, cypher) {
  const session = driver.session({ database, defaultAccessMode: neo4j.session.READ });
  const t0 = Date.now();
  try {
    const res = await session.run(cypher);
    const ms = Date.now() - t0;
    const nodes = new Set();
    const rels = new Set();
    for (const rec of res.records) {
      const v = rec.get("result");
      if (neo4j.isRelationship(v)) rels.add(v.identity.toString());
      else nodes.add(v.identity.toString());
    }
    console.log(`${label.padEnd(10)} ${String(ms).padStart(7)} ms   records=${res.records.length}  nodes=${nodes.size}  relationships=${rels.size}`);
    return { nodes, rels };
  } finally {
    await session.close();
  }
}

const diff = (a, b) => [...a].filter((x) => !b.has(x));

try {
  const fast = await run("optimised", queries.CYPHER_GRAPH_DATA);
  const legacy = await run("legacy", queries.CYPHER_GRAPH_DATA_LEGACY);
  const problems = [
    ["nodes only in legacy", diff(legacy.nodes, fast.nodes)],
    ["nodes only in optimised", diff(fast.nodes, legacy.nodes)],
    ["relationships only in legacy", diff(legacy.rels, fast.rels)],
    ["relationships only in optimised", diff(fast.rels, legacy.rels)],
  ].filter(([, ids]) => ids.length);
  if (problems.length === 0) {
    console.log("\nIDENTICAL: same nodes and same relationships.");
  } else {
    console.log("\nDIFFERENT:");
    for (const [what, ids] of problems) console.log(`  ${what}: ${ids.length}  e.g. ${ids.slice(0, 5).join(", ")}`);
    process.exitCode = 1;
  }
} finally {
  await driver.close();
}
