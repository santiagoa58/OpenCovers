// Lists the places in the staff app's source where text for people is written in English instead of coming from the
// catalog: JSX text, string attributes that people read, toasts, error messages and validation messages.
// A heuristic, not a parser: it finds what is almost always a miss, and `// i18n-ok` at the end of a line silences it.
//   node scripts/i18n-audit.mjs [files or folders]   (default: src; tests, their helpers in src/test and the ui folder excluded)
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../src/", import.meta.url).pathname;
const args = process.argv.slice(2);
const targets = args.length ? args : [ROOT];

function walk(path, out = []) {
  const st = statSync(path);
  if (st.isDirectory()) {
    for (const name of readdirSync(path)) walk(join(path, name), out);
  } else if (/\.(tsx?)$/.test(path) && !/\.test\.tsx?$/.test(path) && !path.includes("/i18n/") && !path.includes("/src/test/") && !path.includes("/components/ui/")) out.push(path);
  return out;
}

// Text that reads as words: starts with a letter, may hold spaces and punctuation.
const SUSPECT_ATTR = /\b(placeholder|title|aria-label|alt|label|description|helperText|hint|legend)=("|')([^"'{}]*?[A-Za-z]{3,}[^"'{}]*?)\2/g;
const SUSPECT_CALL = /\b(toast\.(?:success|error|info|warning|message)|errorMessage|authErrorMessage|setServerError|setError)\(\s*(?:[^"'`)]*,\s*)?("|')([^"']*[A-Za-z]{3,}[^"']*)\2/g;
const SUSPECT_PROP = /\b(message|required|label|title|description|text|name):\s*("|')([^"'{}]*?[A-Za-z]{3,}[^"'{}]*?)\2/g;

// A line that cannot hold text for people: a comment or an import.
function isSkipped(line) {
  if (/\/\/ i18n-ok/.test(line)) return true;
  const trimmed = line.trim();
  return trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*") || trimmed.startsWith("import ");
}

// JSX text on a line of its own, or between tags: >Some words<
function jsxText(line) {
  const found = [];
  for (const m of line.matchAll(/>([^<>{}=;]*[A-Za-z]{3,}[^<>{}=;]*)</g)) {
    if (/^\s*[A-Za-z]{3,}\s*$/.test(m[1]) && /[=:(]/.test(line.slice(0, m.index))) continue;
    if (!/\s/.test(m[1].trim()) && /^[a-z]/.test(m[1].trim())) continue; // a single lower-case token is code
    found.push(["jsx-text", m[1]]);
  }
  const trimmed = line.trim();
  if (/^[A-Z][A-Za-z0-9 ,.'’!?:;()&/\-—–]*[a-z][A-Za-z0-9 ,.'’!?:;()&/\-—–]*$/.test(trimmed) && !/[{}=;]/.test(trimmed) && /\s/.test(trimmed)) found.push(["jsx-text-line", trimmed]);
  return found;
}

function attributesAndCalls(line) {
  const found = [];
  for (const m of line.matchAll(SUSPECT_ATTR)) found.push(["attr", `${m[1]}="${m[3]}"`]);
  for (const m of line.matchAll(SUSPECT_CALL)) found.push(["call", `${m[1]}("${m[3]}")`]);
  for (const m of line.matchAll(SUSPECT_PROP)) {
    if (/^(name|label|title|description|text)$/.test(m[1]) && !/\s|^[A-Z]/.test(m[3])) continue; // a code identifier
    found.push(["prop", `${m[1]}: "${m[3]}"`]);
  }
  return found;
}

function suspects(line) {
  if (isSkipped(line)) return [];
  return [...jsxText(line), ...attributesAndCalls(line)];
}

const findings = [];
for (const root of targets) {
  for (const file of walk(root)) {
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      for (const [kind, text] of suspects(line)) findings.push(`${file.replace(ROOT, "")}:${i + 1}  ${kind}  ${text.trim().slice(0, 90)}`);
    });
  }
}
console.log(findings.join("\n"));
console.error(`${findings.length} suspect line${findings.length === 1 ? "" : "s"}`);
process.exit(findings.length ? 1 : 0);
