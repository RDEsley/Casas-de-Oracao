"use client";

import { HeartHandshake, X } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { cardHidden, hideCard } from "../lib/invite";

/**
 * Cartão discreto no fim da página convidando a apoiar o desenvolvedor.
 * Sem janela automática: quem dispensa o cartão não vê mais nada.
 */
export default function DonationInvite() {
  const [card, setCard] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setCard(!cardHidden()), 1500);
    return () => window.clearTimeout(timer);
  }, []);

  if (!card) return null;

  return <aside className="support-card" aria-label="Apoiar o desenvolvedor">
    <HeartHandshake size={20} />
    <p><b>Este app te ajudou?</b><small>Apoie quem o criou. Não é doação para a igreja.</small></p>
    <Link href="/apoiar">Apoiar</Link>
    <button onClick={() => { hideCard(); setCard(false); }} aria-label="Dispensar"><X size={18} /></button>
  </aside>;
}
