// O que roda uma vez por dia: municípios na primeira vez, selos, PNCP e posição no mapa.
import type { Db } from "./db.ts";
import { sincronizarMunicipios } from "./coletas/municipios.ts";
import { coletarPncp } from "./coletas/gravar.ts";
import { recalcular } from "./recalculo.ts";

export async function rotina(db: Db) {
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

/** Uma tarefa interrompida não pode ficar "rodando" para sempre. Minutos: idade mínima para considerar parada. */
export async function encerrarPresas(db: Db, minutos: number) {
  await db.q("UPDATE coleta SET situacao='erro', fim=now(), mensagem='Interrompida antes de terminar.' WHERE situacao='rodando' AND inicio <= now() - make_interval(mins => $1::int)", [minutos]);
  await db.q("UPDATE matricula_leitura SET situacao='erro', etapa=NULL, mensagem='A leitura parou antes de terminar. Pesquise de novo.' WHERE situacao='lendo' AND em <= now() - make_interval(mins => $1::int)", [minutos]);
}
