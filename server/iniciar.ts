import fs from "node:fs";
import { serve } from "@hono/node-server";
import { Cron } from "croner";
import { abrirBanco, type Db } from "./db.ts";
import { criarApp } from "./app.ts";
import { sincronizarMunicipios } from "./coletas/municipios.ts";
import { coletarPncp } from "./coletas/gravar.ts";
import { localizar } from "./coletas/enderecos.ts";
import { recalcular } from "./recalculo.ts";

if (fs.existsSync(".env")) process.loadEnvFile(".env");

async function rotina(db: Db) {
  const [{ n }] = await db.q<{ n: number }>("SELECT count(*)::int n FROM municipio");
  if (!n) {
    console.log("Carregando municípios (IBGE e distâncias)...");
    const r = await sincronizarMunicipios(db);
    console.log(`${r.total} municípios, ${r.comRota} com rota por estrada.${r.aviso ? ` ${r.aviso}` : ""}`);
  }
  // Datas que passaram mudam o selo mesmo sem coleta nova.
  await recalcular(db);
  const [f] = await db.q<any>("SELECT ativa, automatica, (SELECT max(inicio) FROM coleta WHERE fonte='pncp' AND situacao='ok') ultima FROM fonte WHERE id='pncp'");
  if (f.ativa && f.automatica && (!f.ultima || Date.now() - +new Date(f.ultima) > 20 * 3600_000)) {
    console.log("Coletando leilões do PNCP...");
    const r = await coletarPncp(db, "automática");
    console.log(`PNCP: ${r.mensagem}.`);
  }
}

export async function iniciar(porta: number, antes?: (app: ReturnType<typeof criarApp>) => void) {
  const db = await abrirBanco();
  // Uma coleta interrompida pelo desligamento não pode ficar "rodando" para sempre.
  await db.q("UPDATE coleta SET situacao='erro', fim=now(), mensagem='Interrompida: o servidor foi desligado.' WHERE situacao='rodando'");
  await db.q("UPDATE matricula_leitura SET situacao='erro', etapa=NULL, mensagem='A leitura parou porque o servidor foi desligado. Pesquise de novo.' WHERE situacao='lendo'");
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
