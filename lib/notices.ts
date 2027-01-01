import type { ChurchItem, Service } from "./churches";
import { DAYS } from "./schedule";

/**
 * Aviso confirmado por uma fonte e escrito à mão em data/notices.json. O relatório oficial não informa
 * fechamento nem reforma, então é por aqui que esse tipo de informação entra, sempre com fonte e prazo.
 */
export type ManualNotice = {
  church: string;
  kind: "closed" | "changed" | "info";
  message: string;
  startsOn: string;
  endsOn: string;
  source: string;
};

/** Casa do relatório sem agenda semanal com hora (ver scripts/update-notices.mjs). */
export type UnscheduledChurch = {
  id: string;
  officialId: number;
  name: string;
  city: string;
  address: string;
  reason: "no-service" | "irregular" | "no-time" | "removed";
  scheduleText: string;
  checkedAt: string;
  since?: string;
};
export type UnscheduledItem = UnscheduledChurch & { state: string; notices?: ManualNotice[] };

export type ChurchNotice = { level: "closed" | "warning"; title: string; text: string };

const date = (value: string) => value.split("-").reverse().join("/");
const WEEKDAYS: Record<string, string> = { D: "domingo", 2: "segunda", 3: "terça", 4: "quarta", 5: "quinta", 6: "sexta", S: "sábado" };
const sameService = (a: Service, b: Service) => a.day === b.day && a.time === b.time && a.type === b.type;
const describe = (services: Service[]) => services
  .map((service) => `${service.day} ${service.time}${service.type === "Culto oficial" ? "" : " (jovens e menores)"}`).join(", ");

const activeManual = (notices: ManualNotice[] | undefined, today: string): ChurchNotice[] => (notices ?? [])
  .filter((notice) => notice.startsOn <= today && today <= notice.endsOn)
  .map((notice) => ({
    level: notice.kind === "closed" ? "closed" : "warning",
    title: notice.kind === "closed" ? "Sem culto no momento" : notice.kind === "changed" ? "Mudança temporária" : "Aviso",
    text: `${notice.message} Fonte: ${notice.source}. Válido até ${date(notice.endsOn)}.`,
  }));

/** Avisos de uma casa com agenda, do mais grave para o menos grave. `today` no formato AAAA-MM-DD. */
export function churchNotices(church: ChurchItem, today: string): ChurchNotice[] {
  const notices = activeManual(church.notices, today).sort((a, b) => Number(b.level === "closed") - Number(a.level === "closed"));
  const change = church.scheduleChange;
  if (change) {
    const gone = change.before.filter((old) => !church.services.some((service) => sameService(old, service)));
    notices.push({
      level: "warning",
      title: "Horário mudou há pouco",
      text: `A mudança apareceu no relatório oficial em ${date(change.date)}.${gone.length ? ` Não vale mais: ${describe(gone)}.` : ""}`,
    });
  }
  if (church.untimedDays?.length) {
    const days = church.untimedDays.map((short) => DAYS.find((item) => item.short === short)?.long ?? short).join(", ");
    notices.push({ level: "warning", title: "Há culto sem hora informada", text: `O relatório oficial lista ${days}, mas não diz o horário. Confirme antes de ir.` });
  }
  return notices;
}

/** "1º e 3º DT 15:00" → "1º e 3º domingo do mês, às 15:00". Fora desse formato, só as siglas dos dias viram palavras. */
export function readableSchedule(text: string) {
  const match = /^(\d[ºª°](?:\s*(?:,|e)\s*\d[ºª°])*)\s+([D2-6S])[MTN](?:\s+(\d{2}:\d{2}))?$/.exec(text);
  if (!match) {
    return text.replace(/\bRJM\b/g, "jovens e menores")
      .replace(/(?<![\dº°ª:])\b([D2-6S])[MTN]\b/g, (_, day: string) => WEEKDAYS[day]);
  }
  const ordinals = match[1].replace(/[ºª°]/g, /[2-6]/.test(match[2]) ? "ª" : "º");
  return `${ordinals} ${WEEKDAYS[match[2]]} do mês, ${match[3] ? `às ${match[3]}` : "sem hora informada"}`;
}

export function unscheduledNotice(item: UnscheduledItem, today: string): ChurchNotice {
  const [manual] = activeManual(item.notices, today);
  if (manual) return manual;
  const since = item.since ? ` desde ${date(item.since)}` : "";
  if (item.reason === "irregular") return { level: "warning", title: "Não tem culto toda semana", text: `No relatório oficial: ${readableSchedule(item.scheduleText)}. Confirme antes de ir.` };
  if (item.reason === "no-time") return { level: "warning", title: "Horário não informado", text: "O relatório oficial lista dias de culto, mas não a hora. Confirme antes de ir." };
  if (item.reason === "removed") return { level: "closed", title: "Saiu do relatório oficial", text: `Não aparece mais no relatório${since}. Pode ter fechado ou mudado de lugar: não vá sem confirmar.` };
  return { level: "closed", title: "Sem culto informado", text: `O relatório oficial não traz nenhum culto nesta casa${since}. Ela pode estar fechada, em reforma ou sem agenda: não vá sem confirmar.` };
}
