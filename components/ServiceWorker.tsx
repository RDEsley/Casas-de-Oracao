"use client";

import { useEffect } from "react";

/** Tempo em segundo plano a partir do qual a tela é considerada antiga. Acima de uma ida e volta ao Waze. */
const STALE_AFTER_MS = 2 * 60 * 60 * 1000;

/**
 * Registra o service worker que torna o site instalável (só em produção) e recarrega o app quando a
 * pessoa volta a ele depois de horas, para trazer a base e a versão publicadas nesse meio-tempo.
 */
export default function ServiceWorker() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js").catch(() => { /* instalação é opcional */ });
  }, []);

  useEffect(() => {
    let hiddenAt: number | null = null;
    let stale = false;
    let checking = false;

    const refresh = async () => {
      if (!stale || checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        // HEAD não passa pelo cache do service worker: sem conexão, a lista que já está na tela é mantida.
        const response = await fetch("/", { method: "HEAD", cache: "no-store", signal: AbortSignal.timeout(5000) });
        if (response.ok && document.visibilityState === "visible") window.location.reload();
      } catch { /* tenta de novo quando a conexão voltar ou no próximo retorno ao app */ }
      checking = false;
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        hiddenAt = Date.now();
        return;
      }
      if (hiddenAt !== null && Date.now() - hiddenAt >= STALE_AFTER_MS) stale = true;
      hiddenAt = null;
      void refresh();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", refresh);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", refresh);
    };
  }, []);

  return null;
}
