import { readFile } from "node:fs/promises";
import path from "node:path";
import { type ChurchItem, type LocatedChurch, type Service, hasCoordinates } from "../churches";
import { type Coordinate, straightLineKm } from "../geo";
import type { ManualNotice, UnscheduledChurch, UnscheduledItem } from "../notices";
import { type Period, periodFor } from "../schedule";
import { STATES, isUf } from "../states";
import { type SearchDoc, queryTerms, scoreDoc, searchDoc } from "./text-search";

const DATA_DIR = path.join(process.cwd(), "data", "churches");

type StateIndex = {
  count: number;
  verified: number;
  updatedAt: string;
  bounds: { south: number; north: number; west: number; east: number } | null;
  cities: Record<string, number>;
};
export type DataIndex = { updatedAt: string; total: number; prefixes: Record<string, string[]>; states: Record<string, StateIndex> };

type StateData = { churches: ChurchItem[]; search: Map<string, SearchDoc>; unscheduled: UnscheduledItem[] };

const stateCache = new Map<string, Promise<StateData>>();
let indexCache: Promise<DataIndex> | null = null;
let noticeCache: Promise<Map<string, ManualNotice[]>> | null = null;

const loadNotices = () => noticeCache ??= readFile(path.join(process.cwd(), "data", "notices.json"), "utf8")
  .then((text) => {
    const byChurch = new Map<string, ManualNotice[]>();
    for (const notice of JSON.parse(text) as ManualNotice[]) byChurch.set(notice.church, [...(byChurch.get(notice.church) ?? []), notice]);
    return byChurch;
  })
  .catch((error) => { noticeCache = null; throw error; });

export const loadIndex = () => indexCache ??= readFile(path.join(DATA_DIR, "index.json"), "utf8")
  .then((text) => JSON.parse(text) as DataIndex)
  .catch((error) => { indexCache = null; throw error; });

export function loadState(uf: string) {
  if (!isUf(uf)) return Promise.resolve({ churches: [], search: new Map(), unscheduled: [] } satisfies StateData);
  let pending = stateCache.get(uf);
  if (!pending) {
    pending = Promise.all([readFile(path.join(DATA_DIR, `${uf}.json`), "utf8"), loadNotices()]).then(([text, notices]) => {
      const data = JSON.parse(text) as { churches: ChurchItem[]; skipped: UnscheduledChurch[] };
      const withNotices = <T extends { id: string }>(item: T) => (notices.has(item.id) ? { ...item, notices: notices.get(item.id) } : item);
      const churches = data.churches.map(withNotices);
      const unscheduled = data.skipped.map((item) => ({ ...withNotices(item), state: uf }));
      const search = new Map([...churches, ...unscheduled].map((item) => [item.id, searchDoc(item.name, `${item.city} ${item.address}`)]));
      return { churches, search, unscheduled };
    });
    pending.catch(() => stateCache.delete(uf));
    stateCache.set(uf, pending);
  }
  return pending;
}

const distanceToBounds = (point: Coordinate, bounds: NonNullable<StateIndex["bounds"]>) => {
  const latitude = Math.min(Math.max(point.latitude, bounds.south), bounds.north);
  const longitude = Math.min(Math.max(point.longitude, bounds.west), bounds.east);
  return straightLineKm(point, { latitude, longitude });
};

/** Estados cuja área de casas fica a menos de `radiusKm` do ponto (ou, se nenhum, o mais próximo). */
export async function statesNear(point: Coordinate, radiusKm = 120) {
  const index = await loadIndex();
  const ranked = Object.entries(index.states)
    .filter(([, state]) => state.bounds)
    .map(([uf, state]) => ({ uf, distance: distanceToBounds(point, state.bounds!) }))
    .sort((a, b) => a.distance - b.distance);
  const near = ranked.filter((state) => state.distance <= radiusKm).map((state) => state.uf);
  return near.length ? near : ranked.slice(0, 1).map((state) => state.uf);
}

export type SearchParams = {
  origin?: Coordinate;
  uf?: string;
  city?: string;
  query?: string;
  day: string;
  period: Period;
  limit: number;
  offset: number;
};

export type SearchItem = { church: ChurchItem; distanceKm: number | null; matching: Service[] };

const matchesFilter = (service: Service, day: string, period: Period) =>
  service.day === day && (period === "Todos" || periodFor(service.time) === period);

export async function searchChurches(params: SearchParams) {
  const { origin, day, period } = params;
  const terms = queryTerms(params.query ?? "");
  let ufs: string[] = origin ? await statesNear(origin) : params.uf ? [params.uf] : [];
  const find = async (list: string[]) => (await Promise.all(list.map(loadState)))
    .flatMap((state) => state.churches.map((church) => {
      const doc = state.search.get(church.id);
      const match = terms.length && doc ? scoreDoc(terms, doc) : { score: 0, fuzzy: false };
      return match && (!params.city || church.city === params.city) ? { church, ...match } : null;
    }))
    .filter((item) => item !== null)
    // Havendo casas que batem certinho, as que só se parecem (erro de digitação) ficam de fora.
    .filter((item, _, all) => !item.fuzzy || all.every((other) => other.fuzzy));
  let everyone = await find(ufs);
  // Uma casa procurada pelo nome pode ficar longe do ponto de saída: sem nada por perto, procura no país todo.
  if (terms.length && origin && !everyone.length) {
    ufs = STATES.map((state) => state.uf);
    everyone = await find(ufs);
  }
  const scoreOf = new Map(everyone.map(({ church, score }) => [church.id, score]));

  const scored: SearchItem[] = everyone.map(({ church }) => ({
    church,
    matching: church.services.filter((service) => matchesFilter(service, day, period)),
    distanceKm: origin && hasCoordinates(church) ? straightLineKm(origin, church) : null,
  }));

  const matching = scored.filter((item) => item.matching.length > 0);
  // Com texto, as casas que casam melhor (nome exato antes de erro de digitação) vêm primeiro.
  const byDistance = (a: SearchItem, b: SearchItem) => (scoreOf.get(b.church.id) ?? 0) - (scoreOf.get(a.church.id) ?? 0)
    || (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)
    || a.church.city.localeCompare(b.church.city, "pt-BR") || a.church.name.localeCompare(b.church.name, "pt-BR");
  const located = matching.filter((item) => item.distanceKm !== null).sort(byDistance);
  const unlocated = matching.filter((item) => item.distanceKm === null).sort(byDistance);

  // Com ponto de saída, só casas com posição entram na ordem de distância; as sem posição
  // aparecem à parte (mesma cidade das mais próximas), nunca misturadas como se estivessem perto.
  // Quem procura pelo nome quer achar a casa mesmo sem posição: com texto, elas entram depois das localizadas.
  const ranked = origin && !terms.length ? located : [...located, ...unlocated];
  const items = ranked.slice(params.offset, params.offset + params.limit);

  let unlocatedNearby: SearchItem[] = [];
  let others: Array<{ church: ChurchItem; distanceKm: number | null; days: string[] }> = [];
  const daysOf = (church: ChurchItem) => [...new Set(church.services.filter((service) => period === "Todos" || periodFor(service.time) === period).map((service) => service.day))];
  if (terms.length) {
    // Casas encontradas pelo texto, mas sem culto no dia/período filtrado: mostradas com os dias em que há culto.
    others = scored.filter((item) => !item.matching.length).sort(byDistance)
      .map((item) => ({ church: item.church, distanceKm: item.distanceKm, days: daysOf(item.church) }))
      .filter((item) => item.days.length > 0)
      .slice(0, 6);
  } else if (origin) {
    const cities = new Set(located.slice(0, 5).map((item) => `${item.church.state}/${item.church.city}`));
    unlocatedNearby = unlocated.filter((item) => cities.has(`${item.church.state}/${item.church.city}`)).slice(0, 6);
    {
      const limit = located[2]?.distanceKm ?? Infinity;
      others = scored
        .filter((item): item is SearchItem & { distanceKm: number } => item.distanceKm !== null && !item.matching.length && item.distanceKm < limit)
        .sort(byDistance)
        .map((item) => ({
          church: item.church,
          distanceKm: item.distanceKm,
          days: daysOf(item.church),
        }))
        .filter((item) => item.days.length > 0)
        .slice(0, 3);
    }
  }

  // Casas sem agenda semanal: pelo texto, pela cidade escolhida ou nas cidades das casas mais próximas.
  const nearCities = new Set(origin ? located.slice(0, 5).map((item) => `${item.church.state}/${item.church.city}`) : []);
  const unscheduled = (await Promise.all(ufs.map(loadState))).flatMap((state) => state.unscheduled.flatMap((item) => {
    if (params.city && item.city !== params.city) return [];
    if (terms.length) {
      const match = scoreDoc(terms, state.search.get(item.id)!);
      return match ? [{ item, ...match }] : [];
    }
    return params.city || nearCities.has(`${item.state}/${item.city}`) ? [{ item, score: 0, fuzzy: false }] : [];
  }))
    .filter((found) => !found.fuzzy || !everyone.some((other) => !other.fuzzy))
    .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name, "pt-BR"))
    .slice(0, 8)
    .map((found) => found.item);

  return { items, total: ranked.length, unlocatedNearby, others, unscheduled, states: ufs };
}

export async function findChurches(ids: string[]) {
  const index = await loadIndex();
  const wanted = new Set(ids);
  const ufs = new Set(ids.flatMap((id) => index.prefixes[id.slice(0, 5)] ?? []));
  const states = await Promise.all([...ufs].map(loadState));
  return {
    churches: states.flatMap((state) => state.churches.filter((church) => wanted.has(church.id) || (church.formerId && wanted.has(church.formerId)))),
    unscheduled: states.flatMap((state) => state.unscheduled.filter((item) => wanted.has(item.id))),
  };
}

export type { LocatedChurch };
