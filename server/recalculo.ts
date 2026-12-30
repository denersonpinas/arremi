import type { Db } from "./db.ts";
import { avaliar, PREMISSAS_PADRAO, type Avaliacao, type Premissas } from "../shared/calculo.ts";
import type { EtapaVenda, Selo } from "../shared/tipos.ts";

export async function lerPremissas(db: Db): Promise<Premissas> {
  const [r] = await db.q<{ dados: Premissas }>("SELECT dados FROM premissas ORDER BY id DESC LIMIT 1");
  return r ? { ...PREMISSAS_PADRAO, ...r.dados } : PREMISSAS_PADRAO;
}

export const areaUtil = (o: { tipo: string; area_privativa: number | null; area_total: number | null; area_terreno: number | null }) =>
  (o.tipo === "Terreno" ? o.area_terreno : null) || o.area_privativa || o.area_total || o.area_terreno || null;

type LinhaCalc = {
  id: number; modalidade: string | null; tipo: string; avaliacao: number | null; gravame: boolean | null; parcial: string | null;
  area_total: number | null; area_privativa: number | null; area_terreno: number | null; itbi: number | null;
  ajustes: any; preco_m2: number | null; premissas_fixas: Premissas | null; etapas: EtapaVenda[] | null; selo_atual: Selo | null;
};

async function carregar(db: Db, ids?: number[]): Promise<LinhaCalc[]> {
  return db.q<LinhaCalc>(
    `SELECT o.id, o.modalidade, o.tipo, o.avaliacao, o.gravame, o.parcial, o.area_total, o.area_privativa, o.area_terreno, m.itbi,
       a.ajustes, a.preco_m2, a.premissas_fixas, c.selo AS selo_atual,
       (SELECT json_agg(json_build_object('tipo', e.tipo, 'data', e.data, 'minimo', e.minimo)) FROM etapa e WHERE e.oferta_id = o.id) AS etapas
     FROM oferta o LEFT JOIN municipio m ON m.codigo = o.municipio LEFT JOIN analise a ON a.oferta_id = o.id LEFT JOIN calculo c ON c.oferta_id = o.id
     WHERE ${ids ? "o.id = ANY(string_to_array($1, ',')::int[])" : "o.ativa"}`,
    ids ? [ids.join(",")] : [],
  );
}

const avaliarLinha = (l: LinhaCalc, p: Premissas, agora: Date): Avaliacao =>
  avaliar(
    {
      modalidade: l.modalidade, avaliacao: l.avaliacao, area: areaUtil(l), gravame: l.gravame, parcial: l.parcial, etapas: l.etapas ?? [],
      itbiMunicipio: l.itbi, ajustes: l.ajustes, precoM2: l.preco_m2, agora,
    },
    l.premissas_fixas ? { ...PREMISSAS_PADRAO, ...l.premissas_fixas } : p,
  );

// Coletas de fontes diferentes podem terminar juntas: um recálculo por vez, para não travarem as mesmas linhas.
let vez: Promise<unknown> = Promise.resolve();
/** Refaz o cálculo de todas as ofertas ativas, ou só das informadas. */
export function recalcular(db: Db, ids?: number[]): Promise<number> {
  const r = vez.then(() => refazer(db, ids));
  vez = r.catch(() => {});
  return r;
}
async function refazer(db: Db, ids?: number[]): Promise<number> {
  if (ids && !ids.length) return 0;
  const p = await lerPremissas(db);
  const agora = new Date();
  const linhas = (await carregar(db, ids)).map((l) => {
    const a = avaliarLinha(l, p, agora);
    return {
      oferta_id: l.id, selo: a.selo, motivo: a.motivo, fraca: a.fraca, preco: a.preco, etapa_preco: a.etapaPreco,
      proxima_data: a.proxima?.data ?? null, proxima_minimo: a.proxima?.minimo ?? null, proxima_tipo: a.proxima?.tipo ?? null,
      revenda: a.revenda, desconto: a.desconto, ret_fav: a.fav?.retorno ?? null, ret_desf: a.desf?.retorno ?? null,
      ano_fav: a.fav?.retornoAno ?? null, ano_desf: a.desf?.retornoAno ?? null,
      lance_fav: a.fav?.lanceMaximo ?? null, lance_desf: a.desf?.lanceMaximo ?? null,
    };
  });
  const cols = "oferta_id,selo,motivo,fraca,preco,etapa_preco,proxima_data,proxima_minimo,proxima_tipo,revenda,desconto,ret_fav,ret_desf,ano_fav,ano_desf,lance_fav,lance_desf";
  for (let i = 0; i < linhas.length; i += 2000) {
    await db.q(
      `INSERT INTO calculo (${cols}) SELECT ${cols} FROM jsonb_to_recordset($1::text::jsonb) AS x(
         oferta_id int,selo text,motivo text,fraca bool,preco float8,etapa_preco text,proxima_data timestamptz,proxima_minimo float8,proxima_tipo text,
         revenda float8,desconto float8,ret_fav float8,ret_desf float8,ano_fav float8,ano_desf float8,lance_fav float8,lance_desf float8)
       ON CONFLICT (oferta_id) DO UPDATE SET ${cols.split(",").slice(1).map((c) => `${c}=EXCLUDED.${c}`).join(",")}, em=now()`,
      [JSON.stringify(linhas.slice(i, i + 2000))],
    );
  }
  return linhas.length;
}

/** Quantas ofertas mudariam de selo com premissas novas, sem gravar nada. */
export async function previaPremissas(db: Db, nova: Premissas) {
  const agora = new Date();
  const conta = (): Record<Selo, number> => ({ vale: 0, atencao: 0, fora: 0, faltam: 0 });
  const antes = conta(), depois = conta();
  let mudam = 0;
  for (const l of await carregar(db)) {
    const s = avaliarLinha(l, nova, agora).selo;
    if (l.selo_atual) { antes[l.selo_atual]++; if (l.selo_atual !== s) mudam++; }
    depois[s]++;
  }
  return { antes, depois, mudam };
}
