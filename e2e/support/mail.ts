/** Boîte mail de test locale (Mailpit, lancée par scripts/e2e-supabase.mjs). Aucun e-mail ne sort de la machine. */
import { expect } from "@playwright/test";

const base = () => {
  const url = process.env.E2E_MAIL_URL ?? "";
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(url)) throw new Error("Parcours E2E : E2E_MAIL_URL doit pointer vers la boîte mail locale.");
  return url;
};

/** Premier lien du dernier e-mail reçu par `to`, dont l'adresse contient `contains`. */
export async function lastLink(to: string, contains: string): Promise<string> {
  let link = "";
  await expect.poll(async () => {
    const search = await fetch(`${base()}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`).then((r) => r.json()) as { messages?: { ID: string }[] };
    const id = search.messages?.[0]?.ID;
    if (!id) return "";
    const message = await fetch(`${base()}/api/v1/message/${id}`).then((r) => r.json()) as { HTML?: string; Text?: string };
    const found = [...`${message.HTML ?? ""} ${message.Text ?? ""}`.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((m) => m[0].replace(/&amp;/g, "&")).find((u) => u.includes(contains));
    link = found ?? "";
    return link;
  }, { timeout: 20_000, message: `e-mail pour ${to}` }).not.toBe("");
  return link;
}
