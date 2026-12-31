// Collects every sentence people can see, from the website and the server, and compares it with src/i18n/en.txt.
//   node scripts/words.mjs          list what is missing or unused, and check every language file
//   node scripts/words.mjs --add    append missing sentences to en.txt with new numbers
import fs from "node:fs"; import path from "node:path"; import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), ".."), dir = path.join(root, "src/i18n");
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const read = (f) => fs.readFileSync(f, "utf8"), found = new Set(), literal = String.raw`"((?:[^"\\]|\\.)*)"`;
const take = (s) => found.add(JSON.parse(`"${s}"`));
for (const f of walk(path.join(root, "src")).filter((f) => /\.tsx?$/.test(f))) { const s = read(f); for (const m of s.matchAll(new RegExp(String.raw`\b(?:t|say)\(\s*${literal}`, "g"))) take(m[1]); for (const m of s.matchAll(/<T k="([^"]*)"/g)) found.add(m[1]); if (/format\.ts$/.test(f)) for (const m of s.matchAll(/\? "([^"]+)" : a === "speed" \? "([^"]+)" : "([^"]+)"/g)) m.slice(1).forEach((x) => found.add(x)); }
const server = path.join(root, "../backend/foodrelay");
if (fs.existsSync(server)) for (const f of walk(server).filter((f) => f.endsWith(".py"))) for (const m of read(f).matchAll(new RegExp(String.raw`(?<![\w.])m\(\s*${literal}`, "g"))) take(m[1]);
for (const s of read(path.join(dir, "names.txt")).split(/\r?\n/)) if (s.trim()) found.add(s.trim());
const parse = (f) => new Map(read(f).split(/\r?\n/).filter((r) => r.includes("|")).map((r) => [r.slice(0, r.indexOf("|")), r.slice(r.indexOf("|") + 1)]));
const en = parse(path.join(dir, "en.txt")), have = new Set([...en.values()].map((s) => s.toLowerCase())), missing = [...found].filter((s) => !have.has(s.toLowerCase())), low = new Set([...found].map((s) => s.toLowerCase()));
if (process.argv.includes("--add")) { let n = Math.max(0, ...[...en.keys()].map(Number)); const seen = new Set(), add = missing.filter((s) => !seen.has(s.toLowerCase()) && seen.add(s.toLowerCase())); fs.appendFileSync(path.join(dir, "en.txt"), add.map((s) => `${++n}|${s}\n`).join("")); console.log("added", add.length); process.exit(); }
let bad = missing.length; missing.forEach((s) => console.log("missing from en.txt:", s)); [...en].filter(([, s]) => !low.has(s.toLowerCase())).forEach(([n, s]) => console.log("no longer used:", n, s));
const gaps = (s) => (s.match(/\{\w+\}/g) ?? []).sort().join();
for (const f of fs.readdirSync(dir).filter((f) => /^[a-z]{2}\.txt$/.test(f) && f !== "en.txt")) { const o = parse(path.join(dir, f)); for (const [n, s] of en) { const x = o.get(n); const wrong = !x?.trim() ? "no translation" : gaps(x) !== gaps(s) ? `gaps differ: ${x}` : (x.split("**").length !== s.split("**").length) ? `bold differs: ${x}` : ""; if (wrong) { bad++; console.log(f, n, wrong, "|", s); } } }
console.log(bad ? `${bad} problems` : `all ${en.size} sentences are ready in every language`); process.exit(bad ? 1 : 0);
