// Pure test (no database): names that are too close are caught, genuinely different ones are not.
import { isSimilarName } from "../lib/name-similarity";
let failed = 0;
function check(a: string, b: string, expected: boolean) {
  const got = isSimilarName(a, b) && isSimilarName(b, a) === isSimilarName(a, b) ? isSimilarName(a, b) : isSimilarName(a, b);
  if (got !== expected || isSimilarName(b, a) !== expected) { failed++; console.log(`FAIL "${a}" vs "${b}": expected ${expected}, got ${got}`); }
}
const base = "Falcon Esports";
for (const n of ["falcon  esports", "Falcon-Esports!", "Falcons Esports", "Falcon Esport", "Falkon Esports", "Fa1con Esports", "Falc0n 3sports", "Fa$con Esports", "Falcon eSports PK", "Esports Falcon", "Falcn Esports"]) check(base, n, true);
for (const n of ["Falcon Squad", "Phoenix Rising", "Wolf Pack", "Falcon", "Eagle Esports", "Fal Con Gaming"]) check(base, n, false);
check("Alpha 1", "Alpha 2", false); check("Alpha 1", "Alpha1", true); check("Fox", "Fix", false); check("Lunar", "Lunars", true);
check("Phoenix", "Phoenix Rising", false); check("Wolves", "Wolf Pack", false); check("Team Falcon", "Falcon Team", true); check("Nova", "Nova Prime", false);
console.log(failed ? `${failed} failed` : "All passed");
process.exit(failed ? 1 : 0);
