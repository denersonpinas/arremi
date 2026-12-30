// Vendas por decisão da Justiça: portal Leilões Judiciais e Comprei, da PGFN. As duas respostas viram o mesmo formato.
import { chaveNome } from "../../shared/formato.ts";
import type { EtapaVenda } from "../../shared/tipos.ts";
import { AcessoRecusado, dataBr, FormatoMudou } from "./caixa.ts";
import { areasDe, enderecoDe, matriculaDe, parcialDe, processoDe, semHtml, semPartes, tipoDe, tribunalDe, varaDe } from "./textos.ts";

const PORTAL = "https://www.leiloesjudiciais.com.br", COMPREI = "https://comprei.pgfn.gov.br";
export const FOTOS_PORTAL = "https://s3-sa-east-1.amazonaws.com/906de634c48fb7d34136160b4c353ae4/public/fotos/";
const PAUSA = Number(process.env.JUDICIAIS_PAUSA_MS || 300);
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ItemJudicial = {
  codigo: string; modalidade: string; tipo: string; descricao: string; endereco: string | null; bairro: string | null; cep: string | null; uf: string; cidade: string;
  area_total: number | null; area_privativa: number | null; area_terreno: number | null; matricula: string | null; matricula_url: string | null; avaliacao: number | null;
  pagamento: string | null; regra_dividas: string | null; leiloeiro: string | null; edital_url: string | null; link: string; foto: string | null;
  processo: string | null; vara: string | null; parcial: string | null; aviso: string | null; etapas: EtapaVenda[];
};
export type Cidade = { codigo: number; nome: string; uf: string };

const valor = (v: unknown) => { const n = Number(v); return v != null && v !== "" && n > 1 ? n : null; };
const https = (s: unknown) => (typeof s === "string" && /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null);
const texto = (v: unknown, max: number) => semHtml(v).slice(0, max) || null;

async function pedir(url: string, opcoes: RequestInit = {}): Promise<any> {
  const nome = url.startsWith(PORTAL) ? "O Leilões Judiciais" : "O Comprei";
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { ...opcoes, redirect: "manual", signal: AbortSignal.timeout(30_000) });
      if (r.status === 401 || r.status === 403 || r.status === 429) throw new AcessoRecusado(`${nome} recusou o acesso automático.`);
      if (!r.ok) throw new Error(`${nome} respondeu com erro ${r.status}.`);
      const t = await r.text();
      try { return JSON.parse(t); } catch { throw new FormatoMudou(`O formato da resposta mudou. ${nome} não devolveu dados.`); }
    } catch (e) {
      // Recusa é recusa: a ferramenta não insiste nem contorna.
      if (e instanceof AcessoRecusado || e instanceof FormatoMudou || i >= 2) throw e;
      await dormir(PAUSA * 5 * (i + 1));
    }
  }
}

// ---------- Leilões Judiciais ----------
export async function buscarNoPortal(consulta: string, uf: string, categoria = "imoveis"): Promise<any[]> {
  const r = await pedir(`${PORTAL}/api/mcp/messages`, {
    method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "search_leiloes", arguments: { query: consulta, estado: uf, categoria } } }),
  });
  let d: any;
  try { d = JSON.parse(r.result.content[0].text); } catch { /* tratado abaixo */ }
  if (!Array.isArray(d?.results)) throw new FormatoMudou("O formato da resposta do Leilões Judiciais mudou.");
  return d.results;
}

/** Um anúncio torto não derruba a coleta. Muitos, sim: aí o formato é que mudou. */
const conferirIlegiveis = (ilegiveis: number, lidos: number, nome: string) => {
  if (ilegiveis > Math.max(2, lidos * 0.1)) throw new FormatoMudou(`${ilegiveis} de ${lidos} anúncios do ${nome} não puderam ser lidos. O formato pode ter mudado.`);
};

/** O portal repete anúncios do Comprei. Neles a compra só acontece lá, então vale a oferta da fonte original. */
export const ehDoComprei = (l: any): boolean =>
  (Array.isArray(l?.usuariovistorialotexstatusliberacaoextra) && l.usuariovistorialotexstatusliberacaoextra.some((x: any) => /comprei/i.test(x?.nm ?? ""))) || /comprei\.pgfn/i.test(String(l?.nm_descricao ?? ""));

export function traduzirLote(l: any): ItemJudicial {
  const data = typeof l?.dt_fechamento === "string" ? new Date(l.dt_fechamento.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")) : null;
  if (!l?.lote_id || !l.leilao_id || !l.nm_cidade || !l.nm_estado || typeof l.nm_titulo_lote !== "string" || !("dt_fechamento" in l) || (data && isNaN(+data))) throw new FormatoMudou("O formato da resposta do Leilões Judiciais mudou.");
  // Leilão ainda sem data marcada vem com a data vazia.
  const quando = data?.toISOString() ?? null;
  const titulo = semHtml(l.nm_titulo_lote), completa = semHtml(l.nm_descricao), tudo = `${titulo}. ${completa}`;
  const processo = processoDe(tudo), extrajudicial = !processo && /extrajudicial|aliena[çc][ãa]o fiduci[áa]ria|9\.514/i.test(tudo);
  // No portal, "lance mínimo" é a avaliação, "lance inicial" é o mínimo de hoje, e o do segundo leilão é o da próxima etapa.
  const avaliacao = valor(l.vl_lanceminimo), atual = valor(l.vl_lanceinicial) ?? avaliacao, proximo = valor(l.vl_lanceinicialsegundoleilao);
  const etapas: EtapaVenda[] = proximo && atual && proximo < atual
    ? [{ tipo: "1", data: quando, minimo: atual }, { tipo: "2", data: null, minimo: proximo }]
    : [{ tipo: "unica", data: quando, minimo: atual }];
  const anexo = (re: RegExp) => https((Array.isArray(l.anexos) ? l.anexos : []).find((a: any) => re.test(a?.nm ?? ""))?.nm_path_completo);
  const f = Array.isArray(l.fotos) ? l.fotos[0] : null, foto = f ? `${f.nm_path_incompleto}640x480/${f.nm_path}` : null;
  const local = enderecoDe(completa);
  const parcelas = Number(l.nu_parcelas), entrada = Number(l.vl_percentualentrada);
  const avisos = [
    !processo && !extrajudicial && "O anúncio não informa o número do processo. Confira no edital se o leilão é judicial.",
    /encontra-se ocupad|im[óo]vel ocupad/i.test(completa) && "O anúncio diz que o imóvel está ocupado.",
    /art(?:igo|\.)?\s*843/i.test(completa) && "O mínimo reserva a cota do coproprietário ou cônjuge (art. 843 do CPC).",
  ].filter(Boolean);
  return {
    codigo: String(l.lote_id), modalidade: extrajudicial ? "Leilão extrajudicial" : "Leilão judicial", tipo: tipoDe(titulo, l.nm_subcategoria ?? ""),
    descricao: semPartes(`${titulo}. ${completa}`).slice(0, 4000), endereco: local?.endereco ?? null, bairro: local?.bairro ?? null, cep: null, uf: l.nm_estado, cidade: l.nm_cidade,
    ...areasDe(titulo, completa), matricula: matriculaDe(completa), matricula_url: anexo(/^matr[íi]cula/i), avaliacao,
    pagamento: parcelas > 1 ? `À vista ou parcelado, com entrada de ${entrada || 25}% e até ${parcelas} parcelas. Confira no edital.` : null, regra_dividas: null,
    leiloeiro: [texto(l.nm_leiloeiro, 150), texto(l.nm_url_leiloeiro, 100)].filter(Boolean).join(", ") || null, edital_url: anexo(/^edital/i),
    link: `${PORTAL}/lote/${Number(l.leilao_id)}/${Number(l.lote_id)}`, foto: foto?.startsWith(FOTOS_PORTAL) && https(foto) ? foto : null,
    processo, vara: varaDe(completa) ?? tribunalDe(processo), parcial: parcialDe(titulo, completa), aviso: avisos.join(" ") || null, etapas,
  };
}

const LIMITE = 10;
/** Uma busca por cidade, porque cada resposta traz no máximo 10 lotes. Lote vencido que ainda consta como aberto fica de fora. */
export async function buscarJudiciais(cidades: Cidade[], comComprei: boolean, agora = new Date()) {
  const itens = new Map<string, ItemJudicial & { municipio: number }>(), falhas: number[] = [], cheias: string[] = [];
  let vencidos = 0, repetidos = 0, seguidas = 0, ilegiveis = 0, iguais = 0;
  const lidos = new Set<number>(), anuncios = new Set<string>();
  for (const c of cidades) {
    try {
      let lotes = await buscarNoPortal(`${c.nome}/${c.uf}`, c.uf);
      if (lotes.length >= LIMITE) {
        for (const cat of ["apartamentos", "casas"]) { await dormir(PAUSA); lotes = lotes.concat(await buscarNoPortal(`${c.nome}/${c.uf}`, c.uf, cat)); }
        cheias.push(c.nome);
      }
      for (const l of lotes.sort((a, b) => Number(a?.lote_id) - Number(b?.lote_id))) {
        if (l?.nm_estado !== c.uf || chaveNome(l.nm_cidade ?? "") !== chaveNome(c.nome) || lidos.has(l.lote_id)) continue;
        lidos.add(l.lote_id);
        let i: ItemJudicial;
        try { i = traduzirLote(l); } catch { ilegiveis++; continue; }
        const quando = i.etapas[0].data;
        const igual = i.processo && i.matricula ? [i.processo, i.matricula, l.nm_titulo_lote, quando, i.etapas[0].minimo].join("|") : null;
        if (quando && +new Date(quando) < +agora) vencidos++;
        else if (comComprei && ehDoComprei(l)) repetidos++;
        // Há imóvel publicado várias vezes, igual em tudo: fica o primeiro anúncio.
        else if (igual && anuncios.has(igual)) iguais++;
        else { itens.set(i.codigo, { ...i, municipio: c.codigo }); if (igual) anuncios.add(igual); }
      }
      seguidas = 0;
    } catch (e) {
      if (e instanceof AcessoRecusado || e instanceof FormatoMudou || ++seguidas >= 3) throw e;
      falhas.push(c.codigo);
    }
    await dormir(PAUSA);
  }
  conferirIlegiveis(ilegiveis, lidos.size, "Leilões Judiciais");
  return { lidos: lidos.size, itens: [...itens.values()], falhas, vencidos, repetidos, iguais, cheias, ilegiveis };
}

// ---------- Comprei ----------
/** Códigos de UF do próprio Comprei (/gateway/sdc/uf). */
const UFS: Record<string, number> = { AC: 22, AL: 43, AM: 21, AP: 23, BA: 50, CE: 30, DF: 10, ES: 72, GO: 11, MA: 31, MG: 60, MS: 13, MT: 12, PA: 20, PB: 42, PE: 40, PI: 32, PR: 90, RJ: 70, RN: 41, RO: 24, RR: 25, RS: 0, SC: 91, SE: 51, SP: 80, TO: 14 };
const dataComprei = (s: unknown) => { const m = String(s ?? "").match(/^(\d\d\/\d\d\/\d{4})(?: (\d\d:\d\d))?/); return m ? dataBr(m[1], m[2]) : null; };

export function traduzirAnuncio(a: any): ItemJudicial {
  // "R. Padre Anchieta - De 1 A 99998, 339, Vila Aparecida - Lencois Paulista/SP"
  const m = String(a?.endereco ?? "").match(/^(.*) - ([^/]+)\/([A-Z]{2})\s*$/);
  const fim = dataComprei(a?.prazoParaEncerramento);
  if (!a?.id || !m || !fim || a.valorAvaliacao === undefined || a.precoAtual === undefined) throw new FormatoMudou("O formato da resposta do Comprei mudou.");
  const titulo = semHtml(a.titulo).replace(/^[\W_]+/, ""), completa = semHtml(a.descricao);
  const p = m[1].split(",").map((x) => x.trim()), rua = p[0].split(" - ")[0].trim();
  const numero = p.slice(1).find((x) => /^\d{1,6}\b/.test(x))?.match(/^\d+/)?.[0], rural = /^A\. Rural/i.test(rua);
  const abre = a.situacaoAnuncio === 2 ? String(a.dataFinalNegociacaoDevedor ?? "").match(/^\d\d\/\d\d\/\d{4}/)?.[0] : null;
  return {
    codigo: String(a.id), modalidade: "Venda direta judicial", tipo: tipoDe(titulo) === "Outro" && !/vaga|rural|s[íi]tio|fazenda|ch[áa]cara/i.test(titulo) ? tipoDe(completa.slice(0, 300)) : tipoDe(titulo),
    descricao: semPartes(`${titulo}. ${completa}`).slice(0, 4000), endereco: rural ? null : `${rua}${numero ? `, N. ${numero}` : ""}`, bairro: p.length > 1 ? p.at(-1)!.split(" - ")[0] || null : null,
    cep: null, uf: m[3], cidade: m[2].trim(), ...areasDe(titulo, completa), matricula: texto(a.matriculaBem, 60), matricula_url: null, avaliacao: valor(a.valorAvaliacao),
    pagamento: null, regra_dividas: null, leiloeiro: texto(a.nomeCorretor, 150), edital_url: null, link: `${COMPREI}/anuncio/detalhe/${Number(a.id)}`, foto: null,
    processo: null, vara: null, parcial: parcialDe(titulo, completa),
    aviso: a.situacaoAnuncio === 2 ? `Anúncio ainda não ativado.${abre ? ` O devedor pode negociar até ${abre}; depois disso a compra abre.` : ""}` : null,
    etapas: [{ tipo: "unica", data: fim, minimo: valor(a.precoAtual) }],
  };
}

export async function buscarComprei(uf: string, agora = new Date()): Promise<{ lidos: number; itens: ItemJudicial[]; ilegiveis: number }> {
  if (!(uf in UFS)) throw new Error(`UF desconhecida no Comprei: ${uf}.`);
  const itens = new Map<string, ItemJudicial>();
  let lidos = 0, ilegiveis = 0;
  for (let n = 0; n < 40; n++) {
    const r = await pedir(`${COMPREI}/gateway/anuncio/publico?ufs%5B0%5D=${UFS[uf]}&vendedor=&disponivelProposta=false&page=${n}&size=50&sort=1`, { headers: { accept: "application/json" } });
    if (!Array.isArray(r?.content) || typeof r.last !== "boolean") throw new FormatoMudou("O formato da resposta do Comprei mudou.");
    lidos += r.content.length;
    for (const a of r.content) {
      let i: ItemJudicial;
      try { i = traduzirAnuncio(a); } catch { ilegiveis++; continue; }
      if (!a.bemVendido && +new Date(i.etapas[0].data!) >= +agora) itens.set(i.codigo, i);
    }
    if (r.last) { conferirIlegiveis(ilegiveis, lidos, "Comprei"); return { lidos, itens: [...itens.values()], ilegiveis }; }
    await dormir(PAUSA);
  }
  throw new FormatoMudou("O Comprei devolveu páginas demais.");
}

/** Processo, vara e gravames só estão na página do anúncio. A leitura conta como uma visita, então é feita uma vez por imóvel. */
export async function detalharAnuncio(i: ItemJudicial): Promise<ItemJudicial> {
  const d = await pedir(`${COMPREI}/gateway/anuncio/visitar/${i.codigo}`, { headers: { accept: "application/json" } });
  await dormir(PAUSA);
  if (String(d?.id) !== i.codigo || !("processos" in d) || !("juizo" in d)) throw new FormatoMudou("O formato da página do Comprei mudou.");
  const cru = String(Array.isArray(d.processos) ? d.processos[0] ?? "" : ""), entrada = Number(d.percentualMinimoValorEntrada), parcelas = Number(d.quantidadeMaximaDeParcelas);
  const cep = String(d.cep ?? "").padStart(8, "0"), processo = processoDe(cru) ?? texto(cru, 40), gravames = texto(d.observacaoGravames, 1000);
  return {
    ...i, processo, vara: texto(d.juizo, 200) ?? tribunalDe(processo), cep: /^[1-9]\d{7}$|^0[1-9]\d{6}$/.test(cep) ? cep.replace(/(\d{5})/, "$1-") : null,
    matricula: texto(d.matricula, 60) ?? i.matricula,
    pagamento: parcelas > 1 ? `À vista ou parcelado, com entrada de ${entrada || 25}% e até ${parcelas} parcelas, corrigidas pela Selic. O juiz pode mudar as condições.` : i.pagamento,
    regra_dividas: `${d.gravames ? `Gravames na matrícula: ${gravames ?? "sim, sem detalhe"}. ` : ""}Pelas normas do Comprei, a venda judicial entrega o bem livre de ônus, salvo se o juiz decidir diferente. Confirme na decisão.`,
  };
}

