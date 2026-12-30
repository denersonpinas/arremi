// Lista de imóveis da Caixa: um CSV por UF, em Latin-1. Também lê o texto copiado da página de um imóvel.
import { numero, chaveNome } from "../../shared/formato.ts";
import type { EtapaVenda } from "../../shared/tipos.ts";

export type LinhaCaixa = {
  codigo: string;
  uf: string;
  cidade: string;
  bairro: string;
  endereco: string;
  preco: number | null;
  avaliacao: number | null;
  financiamento: boolean;
  descricao: string;
  modalidade: string;
  link: string;
  tipo: string;
  area_total: number | null;
  area_privativa: number | null;
  area_terreno: number | null;
  quartos: number | null;
  vagas: number | null;
};
export type ArquivoCaixa = { geradoEm: string | null; ufs: string[]; linhas: LinhaCaixa[]; ignoradas: number };

export class FormatoMudou extends Error {}
export class AcessoRecusado extends Error {}

const COLUNAS = ["NDOIMOVEL", "UF", "CIDADE", "BAIRRO", "ENDERECO", "PRECO", "VALORDEAVALIACAO", "DESCONTO", "FINANCIAMENTO", "DESCRICAO", "MODALIDADEDEVENDA", "LINKDEACESSO"];

export function modalidadeCaixa(s: string): string {
  const k = chaveNome(s);
  if (k.includes("SFI")) return "Leilão SFI";
  if (k.includes("LICITACAO")) return "Licitação Aberta";
  if (k.includes("DIRETA")) return "Venda Direta";
  if (k.includes("ONLINE")) return "Venda Online";
  return s;
}

export function tipoImovel(s: string): string {
  const k = chaveNome(s);
  if (/APARTAMENTO|^APTO|FLAT|KITNET/.test(k)) return "Apartamento";
  if (/CASA|SOBRADO/.test(k)) return "Casa";
  if (/TERRENO|GLEBA|LOTE/.test(k)) return "Terreno";
  if (/COMERCIAL|LOJA|SALA|GALPAO|PREDIO/.test(k)) return "Comercial";
  return "Outro";
}

const positivo = (n: number | null) => (n && n > 0 ? n : null);

export function lerDescricao(d: string) {
  const area = (re: RegExp) => positivo(Number(d.match(re)?.[1] ?? 0));
  const int = (re: RegExp) => { const m = d.match(re); return m ? Number(m[1]) : null; };
  return {
    tipo: tipoImovel(d.split(",")[0]),
    area_total: area(/([\d.]+) de área total/i),
    area_privativa: area(/([\d.]+) de área privativa/i),
    area_terreno: area(/([\d.]+) de área do terreno/i),
    quartos: int(/(\d+) qto/i),
    vagas: int(/(\d+) vaga/i),
  };
}

export function decodificar(b: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    return new TextDecoder("windows-1252").decode(b);
  }
}

export function lerCsvCaixa(texto: string): ArquivoCaixa {
  const linhas = texto.replace(/^\uFEFF/, "").split(/\r?\n/).filter((l) => l.replace(/[;\s]/g, ""));
  if (/^\s*<(!doctype|html)/i.test(texto)) throw new FormatoMudou("O arquivo é uma página da internet, não a lista CSV. Baixe a lista de novo no site da Caixa.");
  const iCab = linhas.slice(0, 6).findIndex((l) => chaveNome(l).includes("MODALIDADEDEVENDA"));
  if (iCab < 0) throw new FormatoMudou("Não encontrei o cabeçalho da lista da Caixa neste arquivo.");
  const cab = linhas[iCab].split(";").map(chaveNome);
  const faltam = COLUNAS.filter((c, i) => (i === 0 ? !/^N.?DOIMOVEL$/.test(cab[0]) : cab[i] !== c));
  if (faltam.length) throw new FormatoMudou(`As colunas da lista da Caixa mudaram (${faltam.join(", ").toLowerCase()}).`);

  const g = linhas.slice(0, iCab).join(" ").match(/(\d{2})\/(\d{2})\/(\d{4})/);
  const out: LinhaCaixa[] = [];
  const vistos = new Set<string>();
  let ignoradas = 0;
  for (const l of linhas.slice(iCab + 1)) {
    const c = l.split(";").map((x) => x.trim());
    const codigo = c[0].replace(/\D/g, "");
    const uf = (c[1] ?? "").toUpperCase();
    if (c.length < 12 || !codigo || !/^[A-Z]{2}$/.test(uf) || !c[2] || vistos.has(codigo)) { ignoradas++; continue; }
    vistos.add(codigo);
    out.push({
      codigo, uf, cidade: c[2], bairro: c[3], endereco: c[4],
      preco: positivo(numero(c[5])), avaliacao: positivo(numero(c[6])),
      financiamento: /^s/i.test(c[8]), descricao: c[9], modalidade: modalidadeCaixa(c[10]),
      // O link é montado com o código, para não guardar um endereço vindo do arquivo.
      link: `https://venda-imoveis.caixa.gov.br/sistema/detalhe-imovel.asp?hdnimovel=${codigo}`,
      ...lerDescricao(c[9]),
    });
  }
  if (!out.length) throw new FormatoMudou("A lista não tem nenhum imóvel legível.");
  if (ignoradas > out.length * 0.05) throw new FormatoMudou(`${ignoradas} linhas da lista não puderam ser lidas. O formato pode ter mudado.`);
  return { geradoEm: g ? `${g[3]}-${g[2]}-${g[1]}` : null, ufs: [...new Set(out.map((x) => x.uf))].sort(), linhas: out, ignoradas };
}

/** Baixa a lista de uma UF. Se o site pedir verificação contra robôs, para na hora: a ferramenta não contorna bloqueio. */
export async function baixarLista(uf: string): Promise<Uint8Array> {
  const r = await fetch(`https://venda-imoveis.caixa.gov.br/listaweb/Lista_imoveis_${uf}.csv`, {
    redirect: "manual", signal: AbortSignal.timeout(60_000), headers: { "user-agent": "FerramentaInterna/0.1" },
  });
  if (r.status >= 300 && r.status < 400 || r.status === 403 || r.status === 429) {
    throw new AcessoRecusado("A Caixa recusou o acesso automático. Baixe a lista no navegador e use o envio manual.");
  }
  if (!r.ok) throw new Error(`A Caixa respondeu com erro ${r.status}.`);
  const b = new Uint8Array(await r.arrayBuffer());
  if (/^\s*</.test(new TextDecoder("latin1").decode(b.slice(0, 50)))) {
    throw new AcessoRecusado("A Caixa devolveu uma página de verificação no lugar da lista. Use o envio manual.");
  }
  return b;
}

// ---------- texto copiado da página do imóvel ----------
export type DetalheLido = {
  codigo: string | null;
  etapas: EtapaVenda[];
  avaliacao: number | null;
  area_total: number | null;
  area_privativa: number | null;
  area_terreno: number | null;
  quartos: number | null;
  vagas: number | null;
  matricula: string | null;
  cep: string | null;
  leiloeiro: string | null;
  pagamento: string | null;
  regra_dividas: string | null;
  gravame: boolean | null;
};

/** Data e hora de Brasília em ISO. Sem hora, considera o fim do dia. */
export function dataBr(d: string, h?: string | null): string | null {
  const m = d.match(/(\d{2})\/(\d{2})\/(\d{4})/);
  if (!m) return null;
  const t = h?.match(/(\d{1,2})\s*[h:]\s*(\d{2})?/i);
  const iso = `${m[3]}-${m[2]}-${m[1]}T${t ? `${t[1].padStart(2, "0")}:${t[2] ?? "00"}` : "23:59"}:00-03:00`;
  return isNaN(+new Date(iso)) ? null : new Date(iso).toISOString();
}

export function lerDetalheCaixa(texto: string): DetalheLido {
  const t = texto.replace(/\u00a0/g, " ").replace(/[ \t]+/g, " ");
  const um = (re: RegExp) => t.match(re)?.[1]?.trim() || null;
  const VALOR = String.raw`\s*[:\-–]?\s*R\$\s*([\d.]+,\d{2})`;
  const DATA = String.raw`[^\d\n]{0,12}(\d{2}\/\d{2}\/\d{4})(?:\s*(?:[-–]|às)?\s*(\d{1,2}\s*[h:]\s*\d{0,2}))?`;
  const minimo = (n: string) => numero(um(new RegExp(String.raw`m[ií]nimo de venda\s*(?:do\s*)?${n}\s*[ºo°]\s*leil[ãa]o${VALOR}`, "i")));
  const quando = (rotulo: string) => { const m = t.match(new RegExp(rotulo + DATA, "i")); return m ? dataBr(m[1], m[2]) : null; };

  const etapas: EtapaVenda[] = [];
  for (const n of ["1", "2"] as const) {
    const e = { tipo: n, data: quando(String.raw`data do ${n}\s*[ºo°]\s*leil[ãa]o`), minimo: minimo(n) };
    if (e.data || e.minimo) etapas.push(e);
  }
  if (!etapas.length) {
    const e = {
      tipo: "unica" as const,
      data: quando(String.raw`data d[ao] (?:licita[çc][ãa]o aberta|licita[çc][ãa]o|venda online|leil[ãa]o)`),
      minimo: numero(um(new RegExp(String.raw`m[ií]nimo de venda${VALOR}`, "i"))),
    };
    if (e.data || e.minimo) etapas.push(e);
  }
  const area = (nome: string) => positivo(numero(um(new RegExp(String.raw`[áa]rea ${nome}\s*[=:]\s*([\d.,]+)\s*m`, "i"))));
  const bloco = (inicio: string, fim: string) =>
    um(new RegExp(`${inicio}[^\\n:]*:\\s*([\\s\\S]{5,900}?)(?=\\n\\s*(?:${fim})|$)`, "i"))?.replace(/\s*\n\s*/g, " ").slice(0, 800) ?? null;
  const int = (re: RegExp) => { const v = um(re); return v == null ? null : Number(v); };

  return {
    codigo: um(/n[úu]mero do im[óo]vel\s*:?\s*([\d.\- ]{8,20})/i)?.replace(/\D/g, "") || null,
    etapas,
    avaliacao: numero(um(new RegExp(String.raw`valor de avalia[çc][ãa]o${VALOR}`, "i"))),
    area_total: area("total"),
    area_privativa: area("privativa"),
    area_terreno: area("do terreno"),
    quartos: int(/quartos\s*:?\s*(\d+)/i),
    vagas: int(/(?:garagem|vagas?)\s*:?\s*(\d+)/i),
    matricula: um(/matr[íi]cula\(?s?\)?\s*:?\s*([\d.\/, ]*\d)/i),
    cep: um(/CEP\s*:?\s*(\d{5}-?\d{3})/i),
    leiloeiro: um(/leiloeiro(?:\(a\))?\s*:\s*([^\n]{3,90})/i),
    pagamento: bloco("formas de pagamento", "regras|corretores|baixar|matr[íi]cula|condom[íi]nio"),
    regra_dividas: bloco("regras para pagamento das despesas", "formas|corretores|baixar|descri[çc][ãa]o|im[óo]vel"),
    gravame: /gravame|penhora|indisponibilidade/i.test(t) ? true : null,
  };
}
