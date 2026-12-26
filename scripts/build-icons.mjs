// Gera os PNG/ICO/OG a partir de public/favicons/icon.svg (usa o sharp que acompanha o Next).
//   node scripts/build-icons.mjs
import { createRequire } from "node:module";
import { readFile, writeFile } from "node:fs/promises";

const require = createRequire(new URL("../node_modules/next/package.json", import.meta.url));
const sharp = require("sharp");
const DIR = new URL("../public/favicons/", import.meta.url);
const svg = await readFile(new URL("icon.svg", DIR));

const png = (size) => sharp(svg, { density: Math.max(72, Math.round((72 * size) / 512) * 4) }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

const sizes = [16, 32, 48, 64, 128, 180, 192, 256, 512];
const buffers = new Map();
for (const size of sizes) {
  buffers.set(size, await png(size));
  await writeFile(new URL(`favicon-${size}x${size}.png`, DIR), buffers.get(size));
}

// ICO com PNGs embutidos (16, 32 e 48 px).
const icoSizes = [16, 32, 48];
const header = Buffer.alloc(6 + 16 * icoSizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(icoSizes.length, 4);
let offset = header.length;
icoSizes.forEach((size, index) => {
  const data = buffers.get(size);
  const entry = 6 + index * 16;
  header.writeUInt8(size, entry);
  header.writeUInt8(size, entry + 1);
  header.writeUInt16LE(1, entry + 4);
  header.writeUInt16LE(32, entry + 6);
  header.writeUInt32LE(data.length, entry + 8);
  header.writeUInt32LE(offset, entry + 12);
  offset += data.length;
});
await writeFile(new URL("favicon.ico", DIR), Buffer.concat([header, ...icoSizes.map((size) => buffers.get(size))]));

// Ícone "maskable": fundo até a borda e o desenho na zona segura central (80%).
const maskable = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1D4FB8"/><stop offset=".55" stop-color="#14397F"/><stop offset="1" stop-color="#0B8A8C"/></linearGradient></defs>
  <rect width="512" height="512" fill="url(#bg)"/>
  <g transform="translate(51.2 41) scale(.8)">${svg.toString().replace(/^[\s\S]*?<defs>/, "<defs>").replace(/<g clip-path="url\(#tile\)">[\s\S]*?<\/g>/, "").replace("</svg>", "")}</g>
</svg>`);
await writeFile(new URL("icon-maskable-512.png", DIR), await sharp(maskable, { density: 288 }).resize(512, 512).png().toBuffer());
await writeFile(new URL("icon-maskable-192.png", DIR), await sharp(maskable, { density: 288 }).resize(192, 192).png().toBuffer());

// Imagem de pré-visualização (Open Graph / WhatsApp): 1200x630, com a tela real do app.
// O número é arredondado para baixo para não envelhecer a cada atualização da base.
const { total } = JSON.parse(await readFile(new URL("../data/churches/index.json", import.meta.url), "utf8"));
const screen = await readFile(new URL("../docs/screenshots/og-app.png", import.meta.url));
const phone = { x: 772, y: 64, width: 356, bezel: 12 };
const screenHeight = Math.round((phone.width * 1260) / 780);
const og = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1200" height="630" viewBox="0 0 1200 630">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#14397F"/><stop offset="1" stop-color="#0B8A8C"/></linearGradient>
    <clipPath id="screen"><rect x="${phone.x}" y="${phone.y}" width="${phone.width}" height="700" rx="36"/></clipPath>
  </defs>
  <rect width="1200" height="630" fill="url(#g)"/>
  <circle cx="950" cy="330" r="390" fill="#fff" opacity=".07"/>
  <image href="data:image/png;base64,${buffers.get(256).toString("base64")}" x="72" y="64" width="104" height="104"/>
  <g font-family="Georgia, 'Times New Roman', serif" font-size="78" font-weight="700" fill="#fff">
    <text x="72" y="266">Localizador de</text>
    <text x="72" y="354">Casas de Oração</text>
  </g>
  <g font-family="Segoe UI, Arial, sans-serif">
    <text x="72" y="424" font-size="35" font-weight="600" fill="#FFD978">Mais de ${Math.floor(total / 1000)} mil casas em todo o Brasil</text>
    <text x="72" y="474" font-size="32" fill="#E6EFFB">Dias, horários e distância até você</text>
    <text x="72" y="572" font-size="23" fill="#DCE8F8">Projeto independente, sem vínculo com a instituição.</text>
  </g>
  <rect x="${phone.x - phone.bezel}" y="${phone.y - phone.bezel}" width="${phone.width + 2 * phone.bezel}" height="720" rx="48" fill="#0A1B3D"/>
  <g clip-path="url(#screen)">
    <rect x="${phone.x}" y="${phone.y}" width="${phone.width}" height="700" fill="#F4F7FB"/>
    <image href="data:image/png;base64,${screen.toString("base64")}" x="${phone.x}" y="${phone.y}" width="${phone.width}" height="${screenHeight}"/>
  </g>
</svg>`);
await writeFile(new URL("../og-casas-de-oracao.png", DIR), await sharp(og).png({ compressionLevel: 9 }).toBuffer());
console.log("Ícones gerados.");
