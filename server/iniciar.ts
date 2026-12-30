import fs from "node:fs";
import { serve } from "@hono/node-server";
import { Cron } from "croner";
import { abrirBanco } from "./db.ts";
import { criarApp } from "./app.ts";
import { localizar } from "./coletas/enderecos.ts";
import { encerrarPresas, rotina } from "./rotina.ts";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

export async function iniciar(porta: number, antes?: (app: ReturnType<typeof criarApp>) => void) {
  const db = await abrirBanco();
  await encerrarPresas(db, 0);
  const localizarDepois = () => { if (process.env.COLETA_AUTOMATICA !== "false") void localizar(db).catch((e) => console.error("Posição no mapa:", (e as Error).message)); };
  const app = criarApp(db, localizarDepois);
  antes?.(app);
  const servidor = serve({ fetch: app.fetch, port: porta, hostname: process.env.HOST || "127.0.0.1" });
  if (process.env.COLETA_AUTOMATICA !== "false") {
    const seguro = () => rotina(db).catch((e) => console.error("Rotina de coleta:", (e as Error).message)).then(localizarDepois);
    void seguro();
    new Cron("0 5 * * *", { timezone: "America/Sao_Paulo", protect: true }, seguro);
  }
  const sair = async () => { servidor.close(); await db.fechar(); process.exit(0); };
  process.on("SIGINT", sair);
  process.on("SIGTERM", sair);
  return { app, db };
}
