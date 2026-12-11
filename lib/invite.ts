// Cartão de apoio. Fica só neste aparelho: quem limpa os dados do navegador volta a vê-lo.
const CARD_HIDDEN_KEY = "ccb-donation-card-hidden";

const read = (key: string) => { try { return localStorage.getItem(key); } catch { return null; } };
const write = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* sem armazenamento */ } };

export const cardHidden = () => read(CARD_HIDDEN_KEY) === "1";
export const hideCard = () => write(CARD_HIDDEN_KEY, "1");

/** Quem já copiou o código Pix não precisa mais ver o cartão. */
export const settleInvite = () => { hideCard(); };
