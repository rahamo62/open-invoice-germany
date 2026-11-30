// Ermittelt für alle Laufzeit-Pakete (dependencies) die neueste Version innerhalb der
// aktuellen Hauptversion und gibt npm-install-Angaben aus:
//   Zeile 1: fest gepinnte Pakete  (z. B. next@16.4.6 react@19.3.1)  -> npm install --save-exact
//   Zeile 2: Pakete mit Bereich    (z. B. zod@^4.6.7)                 -> npm install
// Hauptversionssprünge werden nie vorgeschlagen. Paare wie next/eslint-config-next
// werden gemeinsam angehoben.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";

const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const deps = { ...pkg.dependencies };
// Mit Next.js zusammen aktualisieren (gleiche Version erforderlich)
if (pkg.devDependencies?.["eslint-config-next"]) deps["eslint-config-next"] = pkg.devDependencies["eslint-config-next"];

const exact = [];
const ranged = [];

function cmp(a, b) {
  const pa = a.split(/[.-]/).map(Number), pb = b.split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] || 0) !== (pb[i] || 0)) return (pa[i] || 0) - (pb[i] || 0);
  return 0;
}

for (const [name, spec] of Object.entries(deps)) {
  const m = /^(\^|~)?(\d+)\.(\d+)\.(\d+)$/.exec(spec.trim());
  if (!m) continue; // z. B. "^4", "latest", git-URLs: nicht anfassen
  const [, prefix, major, minor] = m;
  const current = `${m[2]}.${m[3]}.${m[4]}`;
  // Erlaubter Bereich: bei 0.x und "~" nur innerhalb der Unterversion (wie npm selbst)
  const range = prefix === "~" || major === "0" ? `~${major}.${minor}.0` : `^${major}.0.0`;
  let versions;
  try {
    const out = execFileSync("npm", ["view", `${name}@${range}`, "version", "--json"], { encoding: "utf8" });
    versions = [].concat(JSON.parse(out || "[]"));
  } catch {
    process.stderr.write(`  (Version von ${name} nicht ermittelbar – übersprungen)\n`);
    continue;
  }
  const stable = versions.filter((v) => /^\d+\.\d+\.\d+$/.test(v)).sort(cmp);
  const latest = stable.at(-1);
  if (!latest || cmp(latest, current) <= 0) continue;
  process.stderr.write(`  ${name}: ${current} -> ${latest}\n`);
  if (prefix) ranged.push(`${name}@${prefix}${latest}`);
  else exact.push(`${name}@${latest}`);
}

process.stdout.write(`${exact.join(" ")}\n${ranged.join(" ")}\n`);
