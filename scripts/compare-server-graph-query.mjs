#!/usr/bin/env node
/**
 * Runs both graph queries of @ontoverse/server against a database and checks they
 * return the same nodes and relationships, timing each. Read-only. Build the
 * server package first, and pass the app's connection settings:
 *
 *   node --env-file=<app>/.env.local scripts/compare-server-graph-query.mjs [schema.json]
 *
 * The schema defaults to the Collection / Paper / PaperClone one.
 */
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { buildGraphDataQuery, buildOptimisedGraphDataQuery } from "../packages/server/dist/index.js";

const require = createRequire(new URL("../packages/server/package.json", import.meta.url));
const neo4j = require("neo4j-driver");

const schema = process.argv[2]
  ? JSON.parse(readFileSync(process.argv[2], "utf8"))
  : {
      itemLabel: "Paper",
      collectionLabel: "Collection",
      cloneLabel: "PaperClone",
      memberOfRelationship: "MEMBER_OF",
      parentOfRelationship: "PARENT_OF",
    };
const env = process.env;
const driver = neo4j.driver(
  `${env.DB_SCHEME || "neo4j"}://${env.DB_HOST || "localhost"}:${env.DB_PORT || "7687"}`,
  neo4j.auth.basic(env.DB_USERNAME || "neo4j", env.DB_PASSWORD || ""),
);

async function run(cypher) {
  const session = driver.session({
    database: env.DB_DATABASE || undefined,
    defaultAccessMode: neo4j.session.READ,
  });
  try {
    const started = performance.now();
    const { records } = await session.run(cypher);
    const ms = performance.now() - started;
    const nodes = [];
    const relationships = [];
    for (const record of records) {
      const value = record.get("result");
      (neo4j.isRelationship(value) ? relationships : nodes).push(value.identity.toString());
    }
    return { ms, nodes, relationships };
  } finally {
    await session.close();
  }
}

const same = (a, b) => a.length === b.length && [...a].sort().join() === [...b].sort().join();

try {
  const queries = { original: buildGraphDataQuery(schema), optimised: buildOptimisedGraphDataQuery(schema) };
  const results = {};
  // The first round warms the database's caches and is not reported.
  for (const round of [0, 1, 2, 3]) {
    for (const [name, cypher] of Object.entries(queries)) {
      const result = await run(cypher);
      results[name] ??= { ...result, times: [] };
      if (round) results[name].times.push(result.ms);
    }
  }
  for (const [name, { times, nodes, relationships }] of Object.entries(results)) {
    const median = [...times].sort((a, b) => a - b)[1];
    console.log(`${name.padEnd(10)} ${median.toFixed(0).padStart(6)} ms  nodes=${nodes.length}  relationships=${relationships.length}`);
  }
  const { original, optimised } = results;
  const identical =
    same(original.nodes, optimised.nodes) && same(original.relationships, optimised.relationships);
  console.log(identical ? "IDENTICAL nodes and relationships" : "DIFFERENT results");
  console.log(`node order ${original.nodes.join() === optimised.nodes.join() ? "unchanged" : "differs"}`);
  if (!identical) process.exitCode = 1;
} finally {
  await driver.close();
}
