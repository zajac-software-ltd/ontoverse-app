const FIRST = [
  "Adaptive", "Cellular", "Clinical", "Genomic", "Immune", "Kinase", "Metabolic", "Molecular",
  "Neural", "Oncology", "Protein", "Receptor", "Renal", "Synthetic", "Targeted", "Vascular",
];
const SECOND = [
  "analysis", "biomarkers", "cohort", "expression", "inhibitors", "mapping", "models", "pathways",
  "response", "screening", "signalling", "study", "therapy", "trial", "variants", "outcomes",
];

/** Placeholder text, stable per circle id. */
export function fakeLabel(id: number): string {
  return `${FIRST[(id * 7) % FIRST.length]} ${SECOND[(id * 11 + (id >> 4)) % SECOND.length]}`;
}
