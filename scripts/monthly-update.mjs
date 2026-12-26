// Revisão mensal da base em um comando só: relê o relatório oficial do zero, reposiciona pelo IBGE,
// valida e escreve o que mudou em relação ao último commit. Não faz commit nem publica nada.
//   npm run data:monthly                   todos os estados (retomável: se parar, rode de novo)
//   npm run data:monthly -- --uf=DF,GO     só alguns
//   npm run data:monthly -- --report       só compara a base atual com o último commit
import { execFileSync, spawnSync } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { STATES } from "./lib/states.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = new URL("../data/churches/", import.meta.url);
const OFFICIAL_CACHE = new URL("../.cache/official/", import.meta.url);
const MONTHLY_DIR = new URL("../.cache/monthly/", import.meta.url);
const PREVIOUS_CACHE = new URL("anterior/", MONTHLY_DIR);
const PROGRESS = new URL("em-andamento.json", MONTHLY_DIR);
// Uma leitura interrompida há mais tempo que isto já está velha: começa outra.
const RESUME_LIMIT = 3 * 24 * 60 * 60 * 1000;
// O site oficial às vezes responde incompleto; queda maior que esta em um estado pede conferência antes de publicar.
const MAX_DROP = 0.03;

const ufArg = process.argv.find((item) => item.startsWith("--uf="))?.split("=")[1].toUpperCase().split(",");
const unknown = ufArg?.filter((uf) => !STATES.some((state) => state.uf === uf)) ?? [];
if (unknown.length) { console.error(`Estado desconhecido: ${unknown.join(", ")}`); process.exit(1); }
const ufs = STATES.map((state) => state.uf).filter((uf) => !ufArg || ufArg.includes(uf));

function run(script, ...args) {
  console.log(`\n> ${script} ${args.join(" ")}`);
  const { status } = spawnSync(process.execPath, [`scripts/${script}`, ...args], { cwd: ROOT, stdio: "inherit" });
  if (status !== 0) {
    console.error(`\n${script} falhou. Nada foi publicado. Rode o mesmo comando de novo para continuar de onde parou.`);
    process.exit(1);
  }
}

/** Tira do caminho a leitura anterior; em uma retomada, mantém o que esta mesma revisão já leu. */
async function startFresh() {
  await mkdir(PREVIOUS_CACHE, { recursive: true });
  const saved = JSON.parse(await readFile(PROGRESS, "utf8").catch(() => "null"));
  const progress = saved && Date.now() - saved.startedAt < RESUME_LIMIT ? saved : { startedAt: Date.now(), cleared: [] };
  for (const uf of ufs.filter((item) => !progress.cleared.includes(item))) {
    await rename(new URL(`${uf}.json`, OFFICIAL_CACHE), new URL(`${uf}.json`, PREVIOUS_CACHE)).catch((error) => {
      if (error.code !== "ENOENT") throw error;
    });
    progress.cleared.push(uf);
    await writeFile(PROGRESS, JSON.stringify(progress));
  }
}

const committed = (uf) => JSON.parse(execFileSync("git", ["show", `HEAD:data/churches/${uf}.json`], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));
const schedule = (church) => church.services.map((item) => `${item.day} ${item.time}${item.type === "Culto oficial" ? "" : " (jovens e menores)"}`);
const label = (uf, church) => `${church.id} ${church.name} (${church.city}/${uf})`;

function compare(uf, before, after, changes) {
  const old = new Map(before.churches.map((church) => [church.id, church]));
  const current = new Set(after.churches.map((church) => church.id));
  const skipped = new Set(after.skipped.map((item) => item.id));
  for (const church of after.churches) {
    const previous = old.get(church.id);
    if (!previous) { changes.added.push(`${label(uf, church)}: ${church.address}`); continue; }
    const was = schedule(previous);
    const now = schedule(church);
    const gone = was.filter((item) => !now.includes(item));
    const fresh = now.filter((item) => !was.includes(item));
    if (gone.length || fresh.length) changes.schedule.push(`${label(uf, church)}: saiu ${gone.join(", ") || "nada"}; entrou ${fresh.join(", ") || "nada"}`);
    if (previous.name !== church.name || previous.address !== church.address) changes.address.push(`${label(uf, church)}: "${previous.name}, ${previous.address}" → "${church.name}, ${church.address}"`);
    const had = previous.coordinateStatus === "verified";
    const has = church.coordinateStatus === "verified";
    if (had && !has) changes.routeLost.push(label(uf, church));
    if (!had && has) changes.routeGained.push(label(uf, church));
    // Nomes e telefones são de pessoas: o relatório só conta, não lista.
    if (JSON.stringify([previous.ministry, previous.phones]) !== JSON.stringify([church.ministry, church.phones])) changes.contacts += 1;
  }
  for (const church of before.churches) {
    if (!current.has(church.id)) changes.removed.push(`${label(uf, church)}${skipped.has(church.id) ? ": ficou sem horário no relatório oficial" : ""}`);
  }
  const drop = before.count - after.count;
  if (drop >= 3 && drop / before.count > MAX_DROP) changes.alerts.push(`${uf}: caiu de ${before.count} para ${after.count} casas`);
}

if (!process.argv.includes("--report")) {
  await startFresh();
  run("update-churches.mjs", `--uf=${ufs.join(",")}`);
  run("geocode-churches.mjs", `--uf=${ufs.join(",")}`);
}

const changes = { added: [], removed: [], schedule: [], address: [], routeGained: [], routeLost: [], contacts: 0, alerts: [] };
for (const uf of ufs) compare(uf, committed(uf), JSON.parse(await readFile(new URL(`${uf}.json`, DATA_DIR), "utf8")), changes);

const sections = [
  ["Casas novas", changes.added],
  ["Casas que saíram", changes.removed],
  ["Horários alterados", changes.schedule],
  ["Nome ou endereço alterado", changes.address],
  ["Ganharam rota", changes.routeGained],
  ["Perderam rota", changes.routeLost],
];
const date = new Date().toLocaleDateString("sv-SE");
const reportFile = new URL(`relatorio-${date}.md`, MONTHLY_DIR);
await mkdir(MONTHLY_DIR, { recursive: true });
await writeFile(reportFile, [
  `# Revisão da base em ${date}`,
  `Estados: ${ufs.join(", ")}. Comparação com o último commit.`,
  ...(changes.alerts.length ? [`## ATENÇÃO: queda suspeita\n${changes.alerts.map((line) => `- ${line}`).join("\n")}`] : []),
  ...sections.map(([title, lines]) => `## ${title}: ${lines.length}\n${lines.map((line) => `- ${line}`).join("\n")}`),
  `## Contatos ou ministério alterados: ${changes.contacts}`,
].join("\n\n") + "\n");

run("validate-data.mjs");
// Só encerra a revisão depois de validada; antes disso, uma nova execução retoma a leitura.
if (!process.argv.includes("--report")) await rm(PROGRESS, { force: true });

console.log("\nResumo");
for (const [title, lines] of sections) console.log(`  ${title}: ${lines.length}`);
console.log(`  Contatos ou ministério alterados: ${changes.contacts}`);
console.log(`Lista completa: ${fileURLToPath(reportFile)}`);
if (changes.alerts.length) {
  console.error(`\nATENÇÃO, confira antes de publicar (o site oficial pode ter respondido incompleto):\n  ${changes.alerts.join("\n  ")}`);
  process.exit(1);
}
