// Busca tolerante por texto: ignora acentos, maiúsculas, palavras vazias e abreviações comuns
// de endereço ("qd" = "quadra", "QNM29" = "QNM 29") e aceita pequenos erros de digitação.
import { normalizeSearch } from "../schedule";

const ABBREVIATIONS: Record<string, string> = {
  qd: "quadra", qda: "quadra", cj: "conjunto", conj: "conjunto", lt: "lote", jd: "jardim", jdm: "jardim",
  st: "setor", res: "residencial", resid: "residencial", vl: "vila", pq: "parque", av: "avenida",
  rod: "rodovia", est: "estrada", ch: "chacara", cond: "condominio", nuc: "nucleo", nr: "nucleo",
  sta: "santa", sto: "santo", sra: "senhora", sr: "senhor", ns: "nossa", bl: "bloco",
};
// Palavras que não ajudam a achar uma casa (todas são casas de oração da Congregação).
const STOPWORDS = new Set(["de", "da", "do", "das", "dos", "e", "a", "o", "em", "no", "na", "casa", "casas", "oracao", "ccb", "igreja", "congregacao", "crista", "brasil"]);

export function words(text: string) {
  return normalizeSearch(text)
    .replace(/([a-z])(\d)/g, "$1 $2").replace(/(\d)([a-z]{2,})/g, "$1 $2")
    .split(/[^a-z0-9]+/)
    .filter(Boolean)
    .map((word) => ABBREVIATIONS[word] ?? word.replace(/^0+(?=\d)/, ""));
}

export function queryTerms(query: string) {
  return [...new Set(words(query).filter((word) => !STOPWORDS.has(word)))];
}

export type SearchDoc = { name: string[]; rest: string[] };
export const searchDoc = (name: string, rest: string): SearchDoc => ({ name: words(name), rest: words(rest) });

/** Distância de edição limitada: devolve `max + 1` assim que passa do limite. */
function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, previous[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) current[j] = Math.min(current[j], previous[j - 2] + 1);
      rowMin = Math.min(rowMin, current[j]);
    }
    if (rowMin > max) return max + 1;
    previous = current;
  }
  return previous[b.length];
}

/** Quão bem um termo casa com uma palavra: 3 igual, 2 começo, 1 parecido (erro de digitação), 0 nada. */
function wordScore(term: string, word: string) {
  if (word === term) return 3;
  if (/^\d+$/.test(term)) return 0; // números (quadra, lote) só valem exatos
  if (word.startsWith(term)) return 2;
  if (term.length >= 4) {
    const allowed = term.length >= 7 ? 2 : 1;
    if (editDistance(term, word.slice(0, term.length + allowed), allowed) <= allowed && word.length >= term.length - allowed) return 1;
  }
  return 0;
}

/**
 * Nota da casa para a busca, ou `null` se algum termo não aparece. O nome pesa mais que endereço e cidade.
 * `fuzzy`: algum termo só bateu por semelhança (erro de digitação), não por palavra igual ou começo de palavra.
 */
export function scoreDoc(terms: string[], doc: SearchDoc) {
  let total = 0;
  let fuzzy = false;
  for (const term of terms) {
    let best = 0;
    let strong = false;
    for (const word of doc.name) { const score = wordScore(term, word); best = Math.max(best, score * 2); strong ||= score >= 2; }
    if (best < 6) for (const word of doc.rest) { const score = wordScore(term, word); best = Math.max(best, score); strong ||= score >= 2; }
    if (!best) return null;
    fuzzy ||= !strong;
    total += best;
  }
  return { score: total, fuzzy };
}
