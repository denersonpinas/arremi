// Entrada na Vercel. Não há disco nem processo permanente: o banco é externo e as tarefas longas usam waitUntil.
import crypto from "node:crypto";
import { getRequestListener } from "@hono/node-server";
import { waitUntil } from "@vercel/functions";
import { abrirBanco, urlDoBanco } from "./db.ts";
import { criarApp } from "./app.ts";
import { localizar } from "./coletas/enderecos.ts";
import { encerrarPresas, rotina } from "./rotina.ts";

// A função vive até 5 minutos. Depois de 6, o que ainda consta em andamento parou.
const LIMITE_MIN = 6;
const json = (corpo: unknown, status: number) => Response.json(corpo, { status, headers: { "cache-control": "no-store" } });

let aberto: Promise<{ db: Awaited<ReturnType<typeof abrirBanco>>; app: ReturnType<typeof criarApp> }> | null = null;
const abrir = () => (aberto ??= (async () => {
  const db = await abrirBanco();
  const mapa = () => waitUntil(localizar(db).catch((e) => console.error("Posição no mapa:", (e as Error).message)));
  return { db, app: criarApp(db, mapa, {}, waitUntil) };
})().catch((e) => { aberto = null; throw e; }));

function autorizado(req: Request): boolean {
  const s = process.env.CRON_SECRET, a = Buffer.from(req.headers.get("authorization") ?? ""), b = Buffer.from(`Bearer ${s}`);
  return !!s && a.length === b.length && crypto.timingSafeEqual(a, b);
}

export async function atender(req: Request): Promise<Response> {
  if (!urlDoBanco()) return json({ erro: "O banco de dados ainda não foi conectado. Crie um Postgres na Vercel, em Storage, e publique de novo." }, 503);
  const agendada = new URL(req.url).pathname === "/api/rotina";
  if (agendada && !autorizado(req)) return json({ erro: "Pedido recusado." }, 401);
  try {
    const { db, app } = await abrir();
    await encerrarPresas(db, LIMITE_MIN);
    if (!agendada) return await app.fetch(req);
    waitUntil(rotina(db).catch((e) => console.error("Rotina:", (e as Error).message)).then(() => localizar(db)).catch((e) => console.error("Posição no mapa:", (e as Error).message)));
    return json({ ok: true }, 202);
  } catch (e) {
    console.error(e);
    return json({ erro: "Não foi possível falar com o banco de dados. Tente de novo em instantes." }, 503);
  }
}
export default getRequestListener(atender);
