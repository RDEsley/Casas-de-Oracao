// Revisão semanal da base em um comando só: relê o relatório oficial do zero, reposiciona pelo IBGE, separa as casas
// sem culto regular, valida e escreve o que mudou em relação ao último commit. Não faz commit nem publica nada.
//   npm run data:weekly                   todos os estados (retomável: se parar, rode de novo)
//   npm run data:weekly -- --uf=DF,GO     só alguns
//   npm run data:weekly -- --report       só compara a base atual com o último commit
import { execFileSync, spawn } from "node:child_process";
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { STATES } from "./lib/states.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = new URL("../data/churches/", import.meta.url);
const OFFICIAL_CACHE = new URL("../.cache/official/", import.meta.url);
const REVIEW_DIR = new URL("../.cache/weekly/", import.meta.url);
const PREVIOUS_CACHE = new URL("anterior/", REVIEW_DIR);
const PROGRESS = new URL("em-andamento.json", REVIEW_DIR);
// Uma leitura interrompida há mais tempo que isto já está velha: começa outra.
const RESUME_LIMIT = 3 * 24 * 60 * 60 * 1000;
// O site oficial às vezes responde incompleto; queda maior que esta em um estado pede conferência antes de publicar.
const MAX_DROP = 0.03;
// Leituras simultâneas: cada grupo de estados tem um processo próprio. Mais que isto pesa no site oficial.
const GROUPS = 3;
const GROUP_CONCURRENCY = 4;
// Arquivos do cadastro completo, relidos junto com os estados.
const REGISTRY_FILES = ["registry", "registry-details"];

const ufArg = process.argv.find((item) => item.startsWith("--uf="))?.split("=")[1].toUpperCase().split(",");
const unknown = ufArg?.filter((uf) => !STATES.some((state) => state.uf === uf)) ?? [];
if (unknown.length) { console.error(`Estado desconhecido: ${unknown.join(", ")}`); process.exit(1); }
const ufs = STATES.map((state) => state.uf).filter((uf) => !ufArg || ufArg.includes(uf));

/** Roda scripts ao mesmo tempo e espera todos: se um falhar, os outros ainda guardam o que leram. */
async function run(...commands) {
  const results = await Promise.all(commands.map(([script, ...args]) => new Promise((resolve) => {
    console.log(`> ${script} ${args.join(" ")}`);
    spawn(process.execPath, [`scripts/${script}`, ...args], { cwd: ROOT, stdio: "inherit" })
      .on("error", () => resolve({ script, status: 1 }))
      .on("close", (status) => resolve({ script, status }));
  })));
  const failed = results.filter((result) => result.status !== 0);
  if (failed.length) {
    console.error(`\n${failed.map((result) => result.script).join(", ")} falhou. Nada foi publicado. Rode o mesmo comando de novo para continuar de onde parou.`);
    process.exit(1);
  }
}

/** Divide os estados em grupos com quantidade parecida de casas. */
function splitStates() {
  const groups = Array.from({ length: GROUPS }, () => ({ size: 0, ufs: [] }));
  const sized = ufs.map((uf) => ({ uf, size: committed(uf).count })).sort((a, b) => b.size - a.size);
  for (const { uf, size } of sized) {
    const group = groups.reduce((smallest, item) => (item.size < smallest.size ? item : smallest));
    group.ufs.push(uf);
    group.size += size;
  }
  return groups.filter((group) => group.ufs.length).map((group) => group.ufs.join(","));
}

/** Tira do caminho a leitura anterior; em uma retomada, mantém o que esta mesma revisão já leu. */
async function startFresh() {
  await mkdir(PREVIOUS_CACHE, { recursive: true });
  const saved = JSON.parse(await readFile(PROGRESS, "utf8").catch(() => "null"));
  const progress = saved && Date.now() - saved.startedAt < RESUME_LIMIT ? saved : { startedAt: Date.now(), cleared: [] };
  for (const uf of [...ufs, ...REGISTRY_FILES].filter((item) => !progress.cleared.includes(item))) {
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

const REASONS = {
  "no-service": "sem nenhum culto no relatório (fechada, em reforma ou sem agenda: o relatório não diz qual)",
  "no-time": "o relatório lista o dia sem a hora",
  irregular: "culto que não é semanal",
  removed: "saiu do cadastro oficial",
};

function compare(uf, before, after, changes) {
  const old = new Map(before.churches.map((church) => [church.id, church]));
  const current = new Set(after.churches.map((church) => church.id));
  const renumbered = new Map(after.churches.filter((church) => church.formerId).map((church) => [church.formerId, church.id]));
  const skipped = new Map(after.skipped.map((item) => [item.id, item]));
  const listedBefore = new Set((before.skipped ?? []).map((item) => item.id));
  for (const item of after.skipped) {
    if (!old.has(item.id) && !listedBefore.has(item.id)) changes.notices.push(`${label(uf, item)}: ${REASONS[item.reason] ?? item.reason}${item.scheduleText ? ` — ${item.scheduleText}` : ""}`);
  }
  for (const church of after.churches) {
    const previous = old.get(church.id);
    if (!previous && old.has(church.formerId)) { changes.renumbered.push(`${church.formerId} → ${label(uf, church)}`); continue; }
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
    if (!current.has(church.id) && !renumbered.has(church.id)) changes.removed.push(`${label(uf, church)}: ${REASONS[skipped.get(church.id)?.reason] ?? "não está mais no arquivo do estado"}`);
  }
  const drop = before.count - after.count;
  if (drop >= 3 && drop / before.count > MAX_DROP) changes.alerts.push(`${uf}: caiu de ${before.count} para ${after.count} casas`);
}

if (!process.argv.includes("--report")) {
  await startFresh();
  const groups = splitStates();
  await run(
    ...groups.map((group) => ["update-churches.mjs", `--uf=${group}`, `--concurrency=${GROUP_CONCURRENCY}`, "--no-index"]),
    ["update-registry.mjs"],
  );
  await run(...groups.map((group) => ["geocode-churches.mjs", `--uf=${group}`, "--no-index"]));
  await run(["update-notices.mjs"]);
}

const changes = { added: [], removed: [], schedule: [], address: [], routeGained: [], routeLost: [], renumbered: [], notices: [], unknown: [], contacts: 0, alerts: [] };
for (const uf of ufs) compare(uf, committed(uf), JSON.parse(await readFile(new URL(`${uf}.json`, DATA_DIR), "utf8")), changes);

// Texto que o leitor não conhece na página de alguma casa: é onde um aviso oficial novo ("em reforma") apareceria.
const readCache = async (name) => JSON.parse(await readFile(new URL(`${name}.json`, OFFICIAL_CACHE), "utf8").catch(() => "null"));
for (const name of [...ufs, "registry-details"]) {
  for (const [id, detail] of Object.entries(await readCache(name) ?? {})) {
    if (detail.unknown?.length) changes.unknown.push(`${id} ${detail.name} (${detail.city}/${detail.state}): ${detail.unknown.join(" | ")}`);
  }
}
const missed = await readCache("registry-missed") ?? [];
if (missed.length) changes.alerts.push(`${missed.length} casas com culto não vieram na listagem oficial (seção "Casas a conferir na leitura"); rode de novo os estados delas`);
const manual = JSON.parse(await readFile(new URL("../data/notices.json", import.meta.url), "utf8"));
const soon = new Date(Date.now() + 8 * 86_400_000).toLocaleDateString("sv-SE");
const expiring = manual.filter((notice) => notice.endsOn <= soon).map((notice) => `${notice.church}: "${notice.message}" vence em ${notice.endsOn} (fonte: ${notice.source})`);

const sections = [
  ["Casas novas", changes.added],
  ["Casas que saíram da agenda", changes.removed],
  ["Conteúdo novo no relatório oficial, que o app ainda não mostra", changes.unknown],
  ["Avisos manuais vencidos ou a vencer em 8 dias", expiring],
  ["Casas a conferir na leitura", missed],
  ["Outras casas sem culto semanal, novas nesta revisão", changes.notices],
  ["Horários alterados", changes.schedule],
  ["Trocaram de código", changes.renumbered],
  ["Nome ou endereço alterado", changes.address],
  ["Ganharam rota", changes.routeGained],
  ["Perderam rota", changes.routeLost],
];
const date = new Date().toLocaleDateString("sv-SE");
const reportFile = new URL(`relatorio-${date}.md`, REVIEW_DIR);
await mkdir(REVIEW_DIR, { recursive: true });
await writeFile(reportFile, [
  `# Revisão da base em ${date}`,
  `Estados: ${ufs.join(", ")}. Comparação com o último commit.`,
  ...(changes.alerts.length ? [`## ATENÇÃO: queda suspeita\n${changes.alerts.map((line) => `- ${line}`).join("\n")}`] : []),
  ...sections.map(([title, lines]) => `## ${title}: ${lines.length}\n${lines.map((line) => `- ${line}`).join("\n")}`),
  `## Contatos ou ministério alterados: ${changes.contacts}`,
].join("\n\n") + "\n");

await run(["validate-data.mjs"]);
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
