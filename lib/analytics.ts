/** ID de métricas do Google Analytics 4 ("G-..."). Sem ele, nem o script nem o aviso de consentimento existem. */
export const GA_ID = process.env.NEXT_PUBLIC_GA_ID?.trim() ?? "";

const CONSENT_KEY = "ccb-analytics-consent";
const CONSENT_EVENT = "analytics-consent-change";

export type Consent = "granted" | "denied" | "unset";

export function readConsent(): Consent {
  try {
    const value = localStorage.getItem(CONSENT_KEY);
    return value === "granted" || value === "denied" ? value : "unset";
  } catch {
    // Sem armazenamento não há como lembrar a escolha: trata como recusa e não insiste.
    return "denied";
  }
}

export function writeConsent(value: Exclude<Consent, "unset">) {
  try { localStorage.setItem(CONSENT_KEY, value); } catch { /* sem armazenamento */ }
  // Chave oficial do gtag para interromper a coleta mesmo com o script já carregado.
  (window as unknown as Record<string, boolean>)[`ga-disable-${GA_ID}`] = value === "denied";
  if (value === "denied") {
    for (const item of document.cookie.split(";")) {
      const name = item.split("=")[0].trim();
      if (name !== "_ga" && !name.startsWith("_ga_")) continue;
      // O gtag grava no domínio mais alto que o navegador aceitar; apaga em todos os níveis possíveis.
      const labels = location.hostname.split(".");
      document.cookie = `${name}=; Max-Age=0; path=/`;
      labels.forEach((_, index) => { document.cookie = `${name}=; Max-Age=0; path=/; domain=${labels.slice(index).join(".")}`; });
    }
  }
  window.dispatchEvent(new Event(CONSENT_EVENT));
}

export function subscribeConsent(listener: () => void) {
  window.addEventListener(CONSENT_EVENT, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CONSENT_EVENT, listener);
    window.removeEventListener("storage", listener);
  };
}
