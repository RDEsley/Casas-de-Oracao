"use client";

import Link from "next/link";
import Script from "next/script";
import { useSyncExternalStore } from "react";
import { GA_ID, readConsent, subscribeConsent, writeConsent, type Consent } from "../lib/analytics";

const useConsent = () => useSyncExternalStore<Consent | "loading">(subscribeConsent, readConsent, () => "loading");

/** Google Analytics só carrega depois do "Aceitar" (LGPD). Sem NEXT_PUBLIC_GA_ID não faz nada. */
export default function GoogleAnalytics() {
  const consent = useConsent();
  if (!GA_ID) return null;

  if (consent === "unset") {
    return <aside className="consent-banner" role="region" aria-label="Estatísticas de uso">
      <p><b>Podemos contar a sua visita?</b><small>Usamos o Google Analytics, com cookies, só para saber quantas pessoas usam o app. <Link href="/privacidade">Saiba mais</Link></small></p>
      <div>
        <button onClick={() => writeConsent("denied")}>Recusar</button>
        <button onClick={() => writeConsent("granted")}>Aceitar</button>
      </div>
    </aside>;
  }

  if (consent !== "granted") return null;
  return <>
    <Script id="ga-init">{`window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config',${JSON.stringify(GA_ID)},{allow_google_signals:false,allow_ad_personalization_signals:false});`}</Script>
    <Script id="ga-script" src={`https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(GA_ID)}`} />
  </>;
}

/** Botão da política de privacidade para mudar de ideia a qualquer momento. */
export function ConsentToggle() {
  const consent = useConsent();
  if (!GA_ID || consent === "loading") return null;
  const granted = consent === "granted";
  return <p>
    Neste aparelho, o Google Analytics está <b>{granted ? "ativado" : "desativado"}</b>.{" "}
    <button className="consent-toggle" onClick={() => writeConsent(granted ? "denied" : "granted")}>{granted ? "Desativar" : "Ativar"}</button>
  </p>;
}
