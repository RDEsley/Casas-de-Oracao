// Junta à base as casas que a listagem de cultos não mostra, para o app avisar "confirme antes de ir" em vez de
// simplesmente não as encontrar. Fica em "skipped" no arquivo de cada estado, com um motivo:
//   no-service  cadastrada sem nenhum culto (pode estar fechada, em reforma ou em construção; o relatório não diz)
//   irregular   culto que não é semanal ("1º e 3º DT 15:00")
//   no-time     o relatório lista o dia, mas não a hora
//   removed     estava na base e saiu do cadastro oficial
// Depende de update-churches.mjs e update-registry.mjs já terem rodado.
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { rebuildIndex } from "./lib/index.mjs";
import { STATES } from "./lib/states.mjs";
import { createOfficialClient, parseDetail, unscheduledEntry } from "./lib/official.mjs";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const DATA_DIR = new URL("../data/churches/", import.meta.url);
const CACHE_DIR = new URL("../.cache/official/", import.meta.url);
const DETAILS = new URL("registry-details.json", CACHE_DIR);
const CONCURRENCY = 5;
// Por quanto tempo uma casa que saiu do relatório ainda aparece como aviso.
const REMOVED_DAYS = 120;
const today = new Date().toLocaleDateString("sv-SE");
const readJson = async (url, fallback) => JSON.parse(await readFile(url, "utf8").catch(() => "null")) ?? fallback;
const committed = (uf) => JSON.parse(execFileSync("git", ["show", `HEAD:data/churches/${uf}.json`], { cwd: ROOT, encoding: "utf8", maxBuffer: 256 * 1024 * 1024 }));

const registry = await readJson(new URL("registry.json", CACHE_DIR), null);
if (!registry?.complete) { console.error("Cadastro incompleto: rode scripts/update-registry.mjs antes."); process.exit(1); }
const records = new Map(Object.values(registry.pages).flat().map((record) => [record.id, record]));

const states = new Map();
const listed = new Set();
for (const { uf } of STATES) {
  const data = await readJson(new URL(`${uf}.json`, DATA_DIR), null);
  states.set(uf, data);
  data.churches.forEach((church) => listed.add(church.id));
}

const details = await readJson(DETAILS, {});
const outside = [...records.values()].filter((record) => !listed.has(record.id));
const queue = outside.filter((record) => !details[record.id]);
console.log(`${outside.length} casas fora da listagem de cultos; ${queue.length} a ler.`);
const post = queue.length ? await createOfficialClient() : null;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) {
    const record = queue.shift();
    details[record.id] = parseDetail(await post("/service/localidade-detalhe", { codigo: String(record.officialId) }));
  }
}));
await writeFile(DETAILS, JSON.stringify(details));

const entries = new Map(STATES.map(({ uf }) => [uf, new Map()]));
const missed = [];
for (const record of outside) {
  const detail = details[record.id];
  if (!entries.has(detail.state) || !detail.name || !detail.city) { missed.push(`${record.id}: detalhe incompleto`); continue; }
  // Tem agenda semanal com hora e mesmo assim não veio na listagem: a leitura do estado falhou ou a casa acabou de mudar.
  if (detail.services.length) { missed.push(`${record.id} ${detail.name} (${detail.city}/${detail.state}): tem culto e não veio na listagem`); continue; }
  entries.get(detail.state).set(record.id, unscheduledEntry(record, detail));
}

// O relatório às vezes troca o código BR de uma casa; o identificador interno continua o mesmo. Não é casa removida.
const officialIds = new Set([...[...states.values()].flatMap((data) => data.churches), ...records.values()].map((item) => item.officialId));

const counts = {};
for (const [uf, data] of states) {
  const before = committed(uf);
  const current = entries.get(uf);
  const earlier = new Map((before.skipped ?? []).map((item) => [item.id, item]));
  const active = new Map(before.churches.map((church) => [church.id, church]));
  for (const item of current.values()) {
    // Tinha culto na base publicada e deixou de ter: é o sinal mais forte de que algo mudou por lá.
    const since = active.has(item.id) ? today : earlier.get(item.id)?.since;
    if (since) item.since = since;
  }
  const gone = (item) => !records.has(item.id) && !listed.has(item.id) && !officialIds.has(item.officialId);
  const beforeByOfficialId = new Map(before.churches.map((church) => [church.officialId, church]));
  for (const church of data.churches) {
    const previous = beforeByOfficialId.get(church.officialId);
    const formerId = previous && previous.id !== church.id ? previous.id : previous?.formerId;
    if (formerId) church.formerId = formerId;
  }
  for (const church of active.values()) {
    if (gone(church)) current.set(church.id, { id: church.id, officialId: church.officialId, name: church.name, city: church.city, address: church.address, reason: "removed", scheduleText: "", checkedAt: today, since: today });
  }
  for (const item of earlier.values()) {
    if (item.reason === "removed" && gone(item) && Date.now() - Date.parse(item.since) < REMOVED_DAYS * 86_400_000) current.set(item.id, item);
  }
  const skipped = [...current.values()].sort((a, b) => a.id.localeCompare(b.id));
  skipped.forEach((item) => { counts[item.reason] = (counts[item.reason] ?? 0) + 1; });
  const lines = data.churches.map((church) => `    ${JSON.stringify(church)}`).join(",\n");
  const notes = skipped.map((item) => `    ${JSON.stringify(item)}`).join(",\n");
  await writeFile(new URL(`${uf}.json`, DATA_DIR), `{\n  "state": "${uf}",\n  "updatedAt": "${data.updatedAt}",\n  "count": ${data.churches.length},\n  "skipped": [${notes ? `\n${notes}\n  ` : ""}],\n  "churches": [\n${lines}\n  ]\n}\n`);
}
await rebuildIndex();
console.log(`Avisos gravados: ${Object.entries(counts).map(([reason, count]) => `${reason} ${count}`).join(", ") || "nenhum"}.`);
if (missed.length) console.log(`Conferir (${missed.length}):\n  ${missed.slice(0, 40).join("\n  ")}`);
await writeFile(new URL("registry-missed.json", CACHE_DIR), JSON.stringify(missed));
