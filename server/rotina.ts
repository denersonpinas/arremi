// O que roda uma vez por dia: municípios na primeira vez, selos, fontes automáticas e posição no mapa.
import type { Db } from "./db.ts";
import { sincronizarMunicipios } from "./coletas/municipios.ts";
import { coletarComprei, coletarJudiciais, coletarPncp } from "./coletas/gravar.ts";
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
  // O PNCP é lento, e a nuvem corta a rotina em 5 minutos: as outras fontes andam ao lado. O Comprei vem antes, para o portal não repetir os anúncios dele.
  await Promise.all([
    seVencida(db, "pncp", coletarPncp),
    seVencida(db, "comprei", coletarComprei).then(() => seVencida(db, "judiciais", coletarJudiciais)),
  ]);
}

/** Coleta a fonte se a última boa tem mais de 20 horas. Uma fonte com problema não impede as outras: o erro fica no registro da coleta. */
async function seVencida(db: Db, fonte: string, coletar: (db: Db, origem: "automática") => Promise<{ mensagem?: string | null }>) {
  try {
    const [f] = await db.q<any>("SELECT nome, ativa, automatica, (SELECT max(inicio) FROM coleta WHERE fonte=$1 AND situacao='ok') ultima FROM fonte WHERE id=$1", [fonte]);
    if (!f?.ativa || !f.automatica || (f.ultima && Date.now() - +new Date(f.ultima) <= 20 * 3600_000)) return;
    console.log(`Coletando ${f.nome}...`);
    console.log(`${f.nome}: ${(await coletar(db, "automática")).mensagem}.`);
  } catch (e) {
    console.error(`Coleta de ${fonte}:`, (e as Error).message);
  }
}

/** Uma tarefa interrompida não pode ficar "rodando" para sempre. Minutos: idade mínima para considerar parada. */
export async function encerrarPresas(db: Db, minutos: number) {
  await db.q("UPDATE coleta SET situacao='erro', fim=now(), mensagem='Interrompida antes de terminar.' WHERE situacao='rodando' AND inicio <= now() - make_interval(mins => $1::int)", [minutos]);
  await db.q("UPDATE matricula_leitura SET situacao='erro', etapa=NULL, mensagem='A leitura parou antes de terminar. Pesquise de novo.' WHERE situacao='lendo' AND em <= now() - make_interval(mins => $1::int)", [minutos]);
}
