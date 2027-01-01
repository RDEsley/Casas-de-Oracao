// Varre o cadastro completo do relatório oficial (busca por nome, termo "BR-") e grava em .cache/official/registry.json
// as casas que a listagem de cultos não mostra: as de culto quinzenal e as que estão sem nenhum culto cadastrado.
// Quem junta isso à base é scripts/update-notices.mjs. Retomável: página já lida não é relida.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createOfficialClient, parseListing } from "./lib/official.mjs";

const TARGET = new URL("../.cache/official/registry.json", import.meta.url);
const CONCURRENCY = 5;
const PAGE_SIZE = 5;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

await mkdir(new URL(".", TARGET), { recursive: true });
const saved = JSON.parse(await readFile(TARGET, "utf8").catch(() => "null")) ?? { total: 0, pages: {} };
if (saved.complete) { console.log("Cadastro completo já lido nesta revisão."); process.exit(0); }

const post = await createOfficialClient();
const readPage = async (page) => parseListing(await post("/service/localidade-relatorio", { search: "BR-", pagina: String(page) }));

const first = await readPage(1);
if (!first.total) throw new Error("O relatório oficial não informou o total de casas.");
if (saved.total !== first.total) saved.pages = {};
saved.total = first.total;
saved.pages[1] = first.records;

const queue = Array.from({ length: Math.ceil(first.total / PAGE_SIZE) }, (_, index) => index + 1).filter((page) => !saved.pages[page]?.length);
console.log(`Cadastro: ${first.total} casas, ${queue.length} páginas a ler.`);
let done = 0;
await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
  while (queue.length) {
    const page = queue.shift();
    saved.pages[page] = (await readPage(page)).records;
    done += 1;
    if (done % 300 === 0) {
      await writeFile(TARGET, JSON.stringify(saved));
      console.log(`  cadastro: ${done} páginas lidas, faltam ${queue.length}`);
    }
    await sleep(50);
  }
}));

const found = new Set(Object.values(saved.pages).flat().map((record) => record.id));
// A paginação pode repetir uma casa e pular outra enquanto o site é atualizado; uma falha pequena é normal, uma grande não.
saved.complete = found.size >= first.total * 0.99;
await writeFile(TARGET, JSON.stringify(saved));
console.log(`Cadastro: ${found.size} de ${first.total} casas lidas.`);
if (!saved.complete) { console.error("Leitura do cadastro incompleta."); process.exit(1); }
