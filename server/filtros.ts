// Filtros da lista: lidos do endereço da página e traduzidos para SQL com parâmetros.
import type { Db } from "./db.ts";
import { FATOR_ESTRADA, SAO_CARLOS } from "./coletas/municipios.ts";
import { numero, semAcento } from "../shared/formato.ts";

export type Cond = { chave: string; rotulo: string; sql: string };
export type Consulta = { conds: Cond[]; params: unknown[]; dist: string; ordem: string };

export const ORDENS: Record<string, string> = {
  data: "c.proxima_data ASC NULLS LAST, c.ret_desf DESC NULLS LAST",
  retorno: "c.ret_desf DESC NULLS LAST",
  desconto: "c.desconto DESC NULLS LAST",
  preco: "c.preco ASC NULLS LAST",
  distancia: "dist ASC NULLS LAST",
  novidade: "o.primeira_vez DESC",
};

export const DE = `FROM oferta o JOIN calculo c ON c.oferta_id=o.id LEFT JOIN municipio m ON m.codigo=o.municipio
  LEFT JOIN analise a ON a.oferta_id=o.id LEFT JOIN usuario u ON u.id=a.responsavel_id`;

const SEM_ACENTO = (c: string) => `translate(lower(coalesce(${c},'')),'áàâãäéèêëíìîïóòôõöúùûüç','aaaaaeeeeiiiiooooouuuuc')`;
const lista = (v: string | null) => (v ? v.split(",").filter(Boolean) : []);

export async function montar(db: Db, q: URLSearchParams): Promise<Consulta> {
  const params: unknown[] = [];
  const p = (v: unknown) => { params.push(v); return `$${params.length}`; };
  const conds: Cond[] = [];
  const add = (chave: string, rotulo: string, sql: string) => conds.push({ chave, rotulo, sql });
  const em = (chave: string, rotulo: string, col: string) => {
    const v = lista(q.get(chave));
    if (v.length) add(chave, rotulo, `${col} IN (${v.map((x) => p(x)).join(",")})`);
  };
  const faixa = (chave: string, rotulo: string, col: string, op: ">=" | "<=", div = 1) => {
    const n = numero(q.get(chave));
    if (n != null) add(chave, rotulo, `${col} ${op} ${p(n / div)}::float8`);
  };

  // Distância: a de São Carlos já vem calculada por estrada; de outra cidade, é estimada pela linha reta.
  let dist = "m.dist_km";
  const origem = Number(q.get("origem")) || SAO_CARLOS;
  if (origem !== SAO_CARLOS) {
    const [o] = await db.q<{ lat: number; lon: number }>("SELECT lat, lon FROM municipio WHERE codigo=$1", [origem]);
    if (o?.lat != null) {
      const la = `${p(o.lat)}::float8`, lo = `${p(o.lon)}::float8`;
      dist = `(${FATOR_ESTRADA}*12742*asin(least(1,sqrt(power(sin(radians(m.lat-${la})/2),2)+cos(radians(${la}))*cos(radians(m.lat))*power(sin(radians(m.lon-${lo})/2),2)))))`;
    }
  }
  if (q.get("encerradas") !== "1") conds.push({ chave: "", rotulo: "", sql: "o.ativa" });
  const raio = numero(q.get("raio"));
  if (raio) add("raio", "Raio", `${dist} <= ${p(raio)}::float8`);
  em("uf", "UF", "o.uf");
  em("tipo", "Tipo", "o.tipo");
  em("modalidade", "Modalidade", "o.modalidade");
  em("fonte", "Fonte", "o.fonte");
  em("selo", "Selo", "c.selo");
  em("etapa", "Etapa do funil", "a.etapa");
  const cidade = Number(q.get("cidade"));
  if (cidade) add("cidade", "Cidade", `o.municipio = ${p(cidade)}::int`);
  faixa("preco_min", "Preço mínimo", "c.preco", ">=");
  faixa("preco_max", "Preço máximo", "c.preco", "<=");
  faixa("retorno", "Retorno favorável", "c.ret_fav", ">=", 100);
  faixa("retorno_desf", "Retorno desfavorável", "c.ret_desf", ">=", 100);
  faixa("desconto", "Desconto", "c.desconto", ">=", 100);
  faixa("area", "Área", "coalesce(CASE WHEN o.tipo='Terreno' THEN o.area_terreno END,o.area_privativa,o.area_total,o.area_terreno)", ">=");
  faixa("quartos", "Quartos", "o.quartos", ">=");
  const dias = numero(q.get("dias"));
  if (dias) add("dias", "Data", `c.proxima_data >= now() AND c.proxima_data < (date_trunc('day', now() AT TIME ZONE 'America/Sao_Paulo') + make_interval(days => ${p(Math.min(3650, Math.round(dias)) + 1)}::int)) AT TIME ZONE 'America/Sao_Paulo'`);
  if (q.get("financiamento") === "1") add("financiamento", "Aceita financiamento", "o.financiamento");
  if (q.get("gravame") === "sim") add("gravame", "Gravame", "o.gravame");
  if (q.get("gravame") === "nao") add("gravame", "Gravame", "o.gravame IS NOT TRUE");
  if (q.get("novas") === "1") add("novas", "Novas desde ontem", "o.primeira_vez > now() - interval '24 hours'");
  if (q.get("queda") === "1") add("queda", "Com queda de preço", "EXISTS (SELECT 1 FROM historico h WHERE h.oferta_id=o.id AND h.campo='Queda de preço' AND h.em > now() - interval '7 days')");
  const falta: Record<string, string> = {
    segundo: "o.modalidade='Leilão SFI' AND NOT EXISTS (SELECT 1 FROM etapa e WHERE e.oferta_id=o.id AND e.tipo='2')",
    data: "c.proxima_data IS NULL",
    area: "coalesce(o.area_privativa,o.area_total,o.area_terreno) IS NULL",
    local: "NOT o.local_confirmado",
  };
  if (falta[q.get("falta") ?? ""]) add("falta", "Dado faltante", falta[q.get("falta")!]);
  if (!q.get("etapa") && q.get("descartadas") !== "1") conds.push({ chave: "", rotulo: "", sql: "a.etapa IS DISTINCT FROM 'descartado'" });
  const busca = semAcento(q.get("q") ?? "").toLowerCase().trim().slice(0, 100);
  if (busca) {
    const termos = busca.split(/\s+/).map((t) => {
      const x = p(`%${t.replace(/[%_\\]/g, "\\$&")}%`);
      return `(${["o.endereco", "o.bairro", "coalesce(m.nome,o.cidade)", "o.descricao"].map((c) => `${SEM_ACENTO(c)} LIKE ${x}`).join(" OR ")} OR o.codigo LIKE ${x})`;
    });
    add("q", "Busca", termos.join(" AND "));
  }
  return { conds, params, dist, ordem: ORDENS[q.get("ordem") ?? ""] ?? ORDENS.data };
}

export const onde = (conds: Cond[]) => (conds.length ? "WHERE " + conds.map((c) => `(${c.sql})`).join(" AND ") : "");

export const CAMPOS_LISTA = (dist: string) => `o.id,o.fonte,o.codigo,o.modalidade,o.tipo,o.endereco,o.bairro,o.uf,coalesce(m.nome,o.cidade) AS cidade,o.municipio,
  o.local_confirmado,o.area_total,o.area_privativa,o.area_terreno,o.quartos,o.vagas,o.avaliacao,o.financiamento,o.gravame,o.ativa,o.detalhe_em,o.link,o.descricao,o.foto,o.parcial,o.matricula_url,
  ${dist} AS dist, m.dist_estimada, m.populacao, c.selo,c.motivo,c.fraca,c.preco,c.etapa_preco,c.proxima_data,c.proxima_minimo,c.proxima_tipo,c.desconto,
  c.ret_fav,c.ret_desf,c.lance_fav,c.lance_desf,a.etapa,u.nome AS responsavel,o.primeira_vez`;

/** Com zero resultados, descobre qual filtro, se removido, devolve mais ofertas. */
export async function filtroQueMaisRestringe(db: Db, c: Consulta) {
  let melhor: { chave: string; rotulo: string; total: number } | null = null;
  for (const x of c.conds.filter((y) => y.chave)) {
    // Mantém os parâmetros do filtro removido em uso, para o banco não reclamar de parâmetro sobrando.
    const resto = c.conds.map((y) => (y === x ? { ...y, sql: `(${y.sql}) IS NOT NULL OR true` } : y));
    const [r] = await db.q<{ n: number }>(`SELECT count(*)::int n FROM (SELECT ${c.dist} AS dist ${DE} ${onde(resto)}) t`, c.params);
    if (r.n && (!melhor || r.n > melhor.total)) melhor = { chave: x.chave, rotulo: x.rotulo, total: r.n };
  }
  return melhor;
}
