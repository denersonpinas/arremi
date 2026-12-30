// Conferência e gravação das coletas. Nada é gravado se o formato mudou ou se o volume caiu demais.
import type { Db } from "../db.ts";
import { lerCsvCaixa, decodificar, baixarLista, AcessoRecusado, type ArquivoCaixa, type LinhaCaixa } from "./caixa.ts";
import { buscarPncp } from "./pncp.ts";
import { chaveNome, reais, titulo } from "../../shared/formato.ts";
import { recalcular } from "../recalculo.ts";

const QUEDA_MAX = 0.3;

/** Grafias da Caixa que não batem com o nome atual do IBGE. */
const chavesAlternativas = (cidade: string) => {
  const k = chaveNome(cidade);
  return [k, k.replace(/D(?=OESTE$)/, "DO"), k.replace(/MOGI/, "MOJI"), k.replace(/MOJI/, "MOGI")];
};

type Existente = {
  id: number; codigo: string; ativa: boolean; preco_lista: number | null; avaliacao: number | null; modalidade: string | null;
  bairro: string | null; endereco: string | null; uf: string;
};

export type Previa = {
  geradoEm: string | null; ufs: string[]; total: number; ignoradas: number;
  novos: number; alterados: number; encerrados: number; quedasDePreco: number; semMunicipio: number;
  bloqueio: string | null; exemplos: { texto: string; campo: string; antigo: string; novo: string }[];
};

type Mudanca = { oferta_id: number; campo: string; antigo: string | null; novo: string | null };

async function comparar(db: Db, arq: ArquivoCaixa) {
  const atuais = await db.q<Existente>(
    "SELECT id,codigo,ativa,preco_lista,avaliacao,modalidade,bairro,endereco,uf FROM oferta WHERE fonte='caixa' AND uf = ANY(string_to_array($1, ','))",
    [arq.ufs.join(",")],
  );
  const porCodigo = new Map(atuais.map((o) => [o.codigo, o]));
  const mudancas: Mudanca[] = [];
  const alterados = new Set<number>();
  const novos: LinhaCaixa[] = [];
  let quedas = 0;
  const anota = (o: Existente, campo: string, antigo: string | null, novo: string | null) => { mudancas.push({ oferta_id: o.id, campo, antigo, novo }); alterados.add(o.id); };
  for (const l of arq.linhas) {
    const o = porCodigo.get(l.codigo);
    if (!o) { novos.push(l); continue; }
    if (!o.ativa) anota(o, "Situação", "Encerrada", "Voltou à lista");
    if (o.preco_lista !== l.preco) {
      const queda = !!o.preco_lista && !!l.preco && l.preco < o.preco_lista;
      anota(o, queda ? "Queda de preço" : "Preço da lista", reais(o.preco_lista), reais(l.preco));
      if (queda) quedas++;
    }
    if (o.avaliacao !== l.avaliacao) anota(o, "Avaliação", reais(o.avaliacao), reais(l.avaliacao));
    if (o.modalidade !== l.modalidade) anota(o, "Modalidade", o.modalidade, l.modalidade);
  }
  const vistos = new Set(arq.linhas.map((l) => l.codigo));
  const encerrar = atuais.filter((o) => o.ativa && !vistos.has(o.codigo));

  let bloqueio: string | null = null;
  for (const uf of arq.ufs) {
    const antes = atuais.filter((o) => o.ativa && o.uf === uf).length;
    const agora = arq.linhas.filter((l) => l.uf === uf).length;
    if (antes >= 20 && agora < antes * (1 - QUEDA_MAX)) {
      bloqueio = `A lista de ${uf} tem ${agora} imóveis, contra ${antes} da anterior. A queda passa de 30%, então nada será gravado.`;
    }
  }
  return { novos, mudancas, alterados, encerrar, quedas, bloqueio, porCodigo };
}

async function mapaMunicipios(db: Db) {
  const ms = await db.q<{ codigo: number; uf: string; chave: string }>("SELECT codigo, uf, chave FROM municipio");
  const m = new Map(ms.map((x) => [`${x.uf}|${x.chave}`, x.codigo]));
  return (uf: string, cidade: string) => { for (const k of chavesAlternativas(cidade)) { const c = m.get(`${uf}|${k}`); if (c) return c; } return null; };
}

export async function previaCaixa(db: Db, bytes: Uint8Array): Promise<Previa> {
  const arq = lerCsvCaixa(decodificar(bytes));
  const c = await comparar(db, arq);
  const achar = await mapaMunicipios(db);
  return {
    geradoEm: arq.geradoEm, ufs: arq.ufs, total: arq.linhas.length, ignoradas: arq.ignoradas,
    novos: c.novos.length, alterados: c.alterados.size, encerrados: c.encerrar.length, quedasDePreco: c.quedas,
    semMunicipio: arq.linhas.filter((l) => !achar(l.uf, l.cidade)).length, bloqueio: c.bloqueio,
    exemplos: c.mudancas.slice(0, 10).map((m) => {
      const o = [...c.porCodigo.values()].find((x) => x.id === m.oferta_id)!;
      return { texto: `${titulo(o.endereco)}, ${titulo(o.bairro)}`, campo: m.campo, antigo: m.antigo ?? "", novo: m.novo ?? "" };
    }),
  };
}

type Resumo = { lidos: number; novos: number; alterados: number; encerrados: number; mensagem?: string | null };

/** Abre um registro de coleta, roda e fecha com o resultado. Uma coleta por fonte de cada vez. */
async function comRegistro(db: Db, fonte: string, origem: string, escopo: string | null, fn: () => Promise<Resumo>) {
  const [aberta] = await db.q("SELECT id FROM coleta WHERE fonte=$1 AND situacao='rodando' AND inicio > now() - interval '30 minutes'", [fonte]);
  if (aberta) throw new Error("Já existe uma coleta desta fonte em andamento.");
  const [{ id }] = await db.q<{ id: number }>("INSERT INTO coleta (fonte,origem,escopo) VALUES ($1,$2,$3) RETURNING id", [fonte, origem, escopo]);
  try {
    const r = await fn();
    await db.q("UPDATE coleta SET fim=now(), situacao='ok', lidos=$2, novos=$3, alterados=$4, encerrados=$5, mensagem=$6 WHERE id=$1",
      [id, r.lidos, r.novos, r.alterados, r.encerrados, r.mensagem ?? null]);
    return r;
  } catch (e) {
    await db.q("UPDATE coleta SET fim=now(), situacao=$2, mensagem=$3 WHERE id=$1", [id, e instanceof AcessoRecusado ? "recusada" : "erro", (e as Error).message.slice(0, 500)]);
    throw e;
  }
}

async function gravarHistorico(t: Db, ms: Mudanca[]) {
  for (let i = 0; i < ms.length; i += 2000) {
    await t.q("INSERT INTO historico (oferta_id,campo,antigo,novo) SELECT oferta_id,campo,antigo,novo FROM jsonb_to_recordset($1::text::jsonb) AS x(oferta_id int,campo text,antigo text,novo text)", [JSON.stringify(ms.slice(i, i + 2000))]);
  }
}
const encerrarOfertas = async (t: Db, ids: number[]) => {
  if (!ids.length) return;
  await t.q("UPDATE oferta SET ativa=false, encerrada_em=now() WHERE id = ANY(string_to_array($1, ',')::int[])", [ids.join(",")]);
  await gravarHistorico(t, ids.map((id) => ({ oferta_id: id, campo: "Situação", antigo: "Aberta", novo: "Saiu da lista" })));
};

export async function gravarCaixa(db: Db, bytes: Uint8Array, origem: "envio manual" | "automática") {
  const arq = lerCsvCaixa(decodificar(bytes));
  return comRegistro(db, "caixa", origem, arq.ufs.join(", "), async () => {
    const c = await comparar(db, arq);
    if (c.bloqueio) throw new Error(c.bloqueio);
    const achar = await mapaMunicipios(db);
    await db.tx(async (t) => {
      for (let i = 0; i < arq.linhas.length; i += 2000) {
        const lote = arq.linhas.slice(i, i + 2000).map((l) => ({ ...l, municipio: achar(l.uf, l.cidade) }));
        const json = JSON.stringify(lote);
        // O que foi lido na ficha (gravame, matrícula, 2º leilão) não vem na lista e por isso não é tocado aqui.
        await t.q(
          `INSERT INTO oferta (fonte,codigo,modalidade,tipo,descricao,endereco,bairro,uf,cidade,municipio,area_total,area_privativa,area_terreno,quartos,vagas,avaliacao,preco_lista,financiamento,link)
           SELECT 'caixa',codigo,modalidade,tipo,descricao,endereco,bairro,uf,cidade,municipio,area_total,area_privativa,area_terreno,quartos,vagas,avaliacao,preco,financiamento,link
           FROM jsonb_to_recordset($1::text::jsonb) AS x(codigo text,modalidade text,tipo text,descricao text,endereco text,bairro text,uf text,cidade text,municipio int,
             area_total float8,area_privativa float8,area_terreno float8,quartos int,vagas int,avaliacao float8,preco float8,financiamento bool,link text)
           ON CONFLICT (fonte,codigo) DO UPDATE SET modalidade=EXCLUDED.modalidade, tipo=EXCLUDED.tipo, descricao=EXCLUDED.descricao, endereco=EXCLUDED.endereco,
             bairro=EXCLUDED.bairro, municipio=EXCLUDED.municipio, area_total=coalesce(EXCLUDED.area_total,oferta.area_total),
             area_privativa=coalesce(EXCLUDED.area_privativa,oferta.area_privativa), area_terreno=coalesce(EXCLUDED.area_terreno,oferta.area_terreno),
             quartos=coalesce(EXCLUDED.quartos,oferta.quartos), vagas=coalesce(EXCLUDED.vagas,oferta.vagas),
             avaliacao=EXCLUDED.avaliacao, preco_lista=EXCLUDED.preco_lista, financiamento=EXCLUDED.financiamento, ativa=true, encerrada_em=NULL, ultima_vez=now()`,
          [json],
        );
      }
      // Modalidade nova invalida as etapas lidas antes.
      const trocou = c.mudancas.filter((m) => m.campo === "Modalidade" || m.campo === "Situação").map((m) => m.oferta_id);
      if (trocou.length) {
        await t.q("DELETE FROM etapa WHERE oferta_id = ANY(string_to_array($1, ',')::int[])", [trocou.join(",")]);
        await t.q("UPDATE oferta SET detalhe_em=NULL WHERE id = ANY(string_to_array($1, ',')::int[])", [trocou.join(",")]);
      }
      // O preço da lista vale para a etapa única, ou para o 1º leilão enquanto ele não passou.
      await t.q(
        `INSERT INTO etapa (oferta_id,tipo,minimo)
         SELECT o.id, CASE WHEN o.modalidade='Leilão SFI' THEN '1' ELSE 'unica' END, o.preco_lista FROM oferta o
         WHERE o.fonte='caixa' AND o.ativa AND o.uf = ANY(string_to_array($1, ',')) AND NOT EXISTS (SELECT 1 FROM etapa e WHERE e.oferta_id=o.id)`,
        [arq.ufs.join(",")],
      );
      const mudouPreco = c.mudancas.filter((m) => m.campo === "Preço da lista" || m.campo === "Queda de preço").map((m) => m.oferta_id);
      if (mudouPreco.length) {
        await t.q(
          `UPDATE etapa e SET minimo=o.preco_lista FROM oferta o WHERE o.id=e.oferta_id AND o.id = ANY(string_to_array($1, ',')::int[])
             AND e.tipo = (SELECT x.tipo FROM etapa x WHERE x.oferta_id=o.id ORDER BY (x.data IS NOT NULL AND x.data < now()), x.tipo LIMIT 1)`,
          [mudouPreco.join(",")],
        );
      }
      await gravarHistorico(t, c.mudancas);
      await encerrarOfertas(t, c.encerrar.map((o) => o.id));
    });
    await recalcular(db);
    return {
      lidos: arq.linhas.length, novos: c.novos.length, alterados: c.alterados.size, encerrados: c.encerrar.length,
      mensagem: arq.geradoEm ? `Lista gerada pela Caixa em ${arq.geradoEm.split("-").reverse().join("/")}` : null,
    };
  });
}

export async function coletarCaixa(db: Db, uf: string) {
  let bytes: Uint8Array;
  try {
    bytes = await baixarLista(uf);
  } catch (e) {
    await comRegistro(db, "caixa", "automática", uf, async () => { throw e; }).catch(() => {});
    throw e;
  }
  return gravarCaixa(db, bytes, "automática");
}

export async function coletarPncp(db: Db, origem: "manual" | "automática") {
  return comRegistro(db, "pncp", origem, "Brasil", async () => {
    const { lidos, itens } = await buscarPncp();
    const atuais = await db.q<{ id: number; codigo: string; ativa: boolean; avaliacao: number | null; data: Date | null }>(
      "SELECT o.id,o.codigo,o.ativa,o.avaliacao,e.data FROM oferta o LEFT JOIN etapa e ON e.oferta_id=o.id AND e.tipo='unica' WHERE o.fonte='pncp'");
    const antes = atuais.filter((o) => o.ativa).length;
    if (antes >= 20 && itens.length < antes * (1 - QUEDA_MAX)) {
      throw new Error(`O PNCP trouxe ${itens.length} leilões de imóveis, contra ${antes} antes. A queda passa de 30%, então nada foi gravado.`);
    }
    const por = new Map(atuais.map((o) => [o.codigo, o]));
    const conhecidos = new Set((await db.q<{ codigo: number }>("SELECT codigo FROM municipio")).map((m) => m.codigo));
    const ms: Mudanca[] = [];
    let novos = 0;
    for (const i of itens) {
      const o = por.get(i.codigo);
      if (!o) { novos++; continue; }
      if (!o.ativa) ms.push({ oferta_id: o.id, campo: "Situação", antigo: "Encerrada", novo: "Voltou à lista" });
      if (o.avaliacao !== i.preco) ms.push({ oferta_id: o.id, campo: "Valor estimado", antigo: reais(o.avaliacao), novo: reais(i.preco) });
      if ((o.data ? +new Date(o.data) : null) !== (i.data ? +new Date(i.data) : null)) {
        const f = (d: any) => (d ? new Date(d).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" }) : null);
        ms.push({ oferta_id: o.id, campo: "Data", antigo: f(o.data), novo: f(i.data) });
      }
    }
    const vistos = new Set(itens.map((i) => i.codigo));
    const sairam = atuais.filter((o) => o.ativa && !vistos.has(o.codigo)).map((o) => o.id);
    await db.tx(async (t) => {
      for (const i of itens) {
        // O valor do PNCP é a soma estimada do edital, não o mínimo de cada lote: entra como valor de referência.
        const [{ id }] = await t.q<{ id: number }>(
          `INSERT INTO oferta (fonte,codigo,modalidade,tipo,descricao,endereco,uf,cidade,municipio,local_confirmado,avaliacao,leiloeiro,edital_url,link)
           VALUES ('pncp',$1,'Leilão público',$2,$3,$4,$5,$6,$7,false,$8,$9,$10,$11)
           ON CONFLICT (fonte,codigo) DO UPDATE SET descricao=EXCLUDED.descricao, avaliacao=EXCLUDED.avaliacao, edital_url=EXCLUDED.edital_url,
             ativa=true, encerrada_em=NULL, ultima_vez=now() RETURNING id`,
          [i.codigo, i.tipo, i.descricao, null, i.uf, i.cidade, i.municipio && conhecidos.has(i.municipio) ? i.municipio : null, i.preco, i.orgao, i.sistema, i.link],
        );
        await t.q("INSERT INTO etapa (oferta_id,tipo,data) VALUES ($1,'unica',$2) ON CONFLICT (oferta_id,tipo) DO UPDATE SET data=EXCLUDED.data", [id, i.data]);
      }
      await gravarHistorico(t, ms);
      await encerrarOfertas(t, sairam);
    });
    await recalcular(db);
    return { lidos, novos, alterados: new Set(ms.map((m) => m.oferta_id)).size, encerrados: sairam.length, mensagem: `${itens.length} dos ${lidos} leilões abertos citam imóveis` };
  });
}
