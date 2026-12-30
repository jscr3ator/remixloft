// Collects the licence notices of the code we ship into public/licences.txt: node scripts/licences.mjs
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
const seen = new Set(), out = [];
const texts = (dir, deep = false) => existsSync(dir) ? readdirSync(dir).flatMap((f) => { const p = `${dir}/${f}`; return statSync(p).isDirectory() ? (deep ? texts(p, true) : []) : deep || /^(licen[cs]e|copying|notice)/i.test(f) ? [p] : []; }) : [];
const go = (n) => {
  const dir = `node_modules/${n}`; if (seen.has(n) || n.startsWith("@types/") || !existsSync(`${dir}/package.json`)) return; seen.add(n);
  const j = JSON.parse(readFileSync(`${dir}/package.json`, "utf8")), repo = typeof j.repository === "string" ? j.repository : j.repository?.url ?? "";
  out.push(`${"=".repeat(70)}\n${n} ${j.version} (${j.license})\n${repo.replace(/^git\+/, "")}\n\n${[...texts(dir), ...texts(`${dir}/licenses`, true)].map((p) => readFileSync(p, "utf8").trim()).join("\n\n")}\n`);
  Object.keys(j.dependencies ?? {}).forEach(go);
};
Object.keys(JSON.parse(readFileSync("package.json", "utf8")).dependencies).forEach(go);
writeFileSync("public/licences.txt", out.join("\n")); console.log(seen.size, "packages");
