"use client";

import { Check, Share2 } from "lucide-react";
import { useState } from "react";
import { SITE } from "../lib/site";

/** Compartilha o app pelo menu nativo do aparelho; sem ele, copia o link. */
export default function ShareButton({ className }: { className?: string }) {
  const [copied, setCopied] = useState(false);

  const share = async () => {
    const data = { title: SITE.name, text: "Encontre casas de oração perto de você, com dias e horários dos cultos:", url: SITE.url };
    if (navigator.share) {
      try { await navigator.share(data); } catch { /* cancelado */ }
      return;
    }
    try {
      await navigator.clipboard.writeText(`${data.text} ${data.url}`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch { window.prompt("Copie o link do app:", data.url); }
  };

  return <button className={className} onClick={share} aria-label="Compartilhar app">
    {copied ? <><Check size={16} /><span>Link copiado</span></> : <><Share2 size={16} /><span>Compartilhar</span></>}
  </button>;
}
