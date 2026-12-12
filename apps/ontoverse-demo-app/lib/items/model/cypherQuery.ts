/*
 * Graph payload: collections, items (Paper), clones (PaperClone), and edges — Neo4j labels unchanged.
 *
 * Same result set as CYPHER_GRAPH_DATA_LEGACY, without its O(N^2) pairing of all nodes:
 *   nodes = every Collection  +  every Paper/PaperClone that is a MEMBER_OF a leaf collection
 *           (a leaf collection = one with no PARENT_OF edge to another Collection)
 *   edges = every relationship whose two endpoints are both in that node set
 * Membership is decided per relationship endpoint (a cheap local pattern check) instead of by
 * cross-joining the whole node list with itself.
 */
const inGraph = (v: string) => `(
    ${v}:Collection
    OR ((${v}:Paper OR ${v}:PaperClone)
        AND any(l IN [(${v})-[:MEMBER_OF]->(m:Collection) | m]
                WHERE NOT (l)-[:PARENT_OF]->(:Collection)))
  )`;

export const CYPHER_GRAPH_DATA = `
MATCH (c:Collection)
RETURN c AS result

UNION

MATCH (leaf:Collection)
WHERE NOT (leaf)-[:PARENT_OF]->(:Collection)
MATCH (p)-[:MEMBER_OF]->(leaf)
WHERE p:Paper OR p:PaperClone
RETURN DISTINCT p AS result

UNION

MATCH (a)-[r]->(b)
WHERE ${inGraph("a")} AND ${inGraph("b")}
RETURN r AS result
`;

/* ORIGINAL query, kept for comparison / fallback (GRAPH_QUERY=legacy). O(N^2): every node is paired with every node. */
export const CYPHER_GRAPH_DATA_LEGACY = `
/* Step 1: Define all relevant nodes (leaf-connected items + all collections) */
CALL {
  MATCH (leaf:Collection)
  WHERE NOT (leaf)-[:PARENT_OF]->(:Collection)

  MATCH (p)
  WHERE (p:Paper OR p:PaperClone) AND (p)-[:MEMBER_OF]->(leaf)

  MATCH (c:Collection)

  RETURN collect(DISTINCT p) + collect(DISTINCT c) AS allNodes
}

UNWIND allNodes AS n
RETURN n AS result

UNION

CALL {
  MATCH (leaf:Collection)
  WHERE NOT (leaf)-[:PARENT_OF]->(:Collection)
  MATCH (p)
  WHERE (p:Paper OR p:PaperClone) AND (p)-[:MEMBER_OF]->(leaf)
  MATCH (c:Collection)
  RETURN collect(DISTINCT p) + collect(DISTINCT c) AS allNodes
}
UNWIND allNodes AS n
WITH collect(n) AS nodeSet
UNWIND nodeSet AS a
UNWIND nodeSet AS b
MATCH (a)-[r]->(b)
RETURN r AS result
`;
