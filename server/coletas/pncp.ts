// Leilões públicos do PNCP. A API não separa imóveis de veículos: a triagem é feita pelo texto do objeto.
import { semAcento } from "../../shared/formato.ts";
import { tipoImovel } from "./caixa.ts";

const BASE = "https://pncp.gov.br/api/consulta/v1/contratacoes/proposta";
/** Códigos do PNCP: 1 = leilão eletrônico, 13 = leilão presencial. */
const MODALIDADES = [1, 13];
const PAUSA = Number(process.env.PNCP_PAUSA_MS || 3000);
const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type ItemPncp = {
  codigo: string; uf: string; cidade: string; municipio: number | null; descricao: string; tipo: string;
  orgao: string; preco: number | null; data: string | null; link: string; sistema: string | null;
};

/** Diz se o objeto fala em venda de imóvel. "Bens móveis" e concessões de uso ficam de fora. */
export function citaImovel(objeto: string): boolean {
  const t = semAcento(objeto).toLowerCase();
  if (/\b(concess|permiss|locac|cessao)\w*/.test(t) && !/\b(alienac|vend)\w*/.test(t)) return false;
  return /\bimove(l|is)\b|\bterrenos?\b|\blotes? (urban|de terren|residenc|industr|comerc)|\bapartamentos?\b|\bcasas?\b (residenc|localiz|situad)|\bglebas?\b|\bareas? (publica|urbana|rural|de terra|remanesc)|\bdominio pleno\b/.test(t);
}

export function linkPncp(controle: string): string {
  const m = controle.match(/^(\d{14})-\d+-(\d+)\/(\d{4})$/);
  return m ? `https://pncp.gov.br/app/editais/${m[1]}/${m[3]}/${Number(m[2])}` : "https://pncp.gov.br/app/editais";
}

const iso = (s?: string | null) => (s ? new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(s) ? s : `${s}-03:00`).toISOString() : null);
const urlWeb = (s?: string | null) => (s && /^https?:\/\//i.test(s.trim()) ? s.trim() : null);

export function traduzir(d: any): ItemPncp {
  if (!d?.numeroControlePNCP || !d?.unidadeOrgao?.ufSigla || typeof d.objetoCompra !== "string") {
    throw new Error("O formato da resposta do PNCP mudou.");
  }
  const v = Number(d.valorTotalEstimado);
  return {
    codigo: d.numeroControlePNCP,
    uf: d.unidadeOrgao.ufSigla,
    cidade: d.unidadeOrgao.municipioNome,
    municipio: Number(d.unidadeOrgao.codigoIbge) || null,
    descricao: d.objetoCompra.trim().slice(0, 4000),
    tipo: tipoImovel(d.objetoCompra),
    orgao: d.orgaoEntidade?.razaoSocial ?? "",
    // Alguns órgãos informam R$ 0,01 no lugar do valor.
    preco: v > 1 ? v : null,
    data: iso(d.dataEncerramentoProposta),
    link: linkPncp(d.numeroControlePNCP),
    sistema: urlWeb(d.linkSistemaOrigem),
  };
}

async function pagina(modalidade: number, n: number): Promise<any> {
  const fim = new Date(Date.now() + 400 * 86400000).toISOString().slice(0, 10).replaceAll("-", "");
  const url = `${BASE}?dataFinal=${fim}&codigoModalidadeContratacao=${modalidade}&pagina=${n}&tamanhoPagina=50`;
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(90_000) });
      if (r.status === 204) return { data: [], totalPaginas: 0 };
      if (r.ok) return await r.json();
      throw new Error(`O PNCP respondeu com erro ${r.status}.`);
    } catch (e) {
      if (i >= 2) throw e;
      await dormir(PAUSA * 5 * (i + 1));
    }
  }
}

export async function buscarPncp(): Promise<{ lidos: number; itens: ItemPncp[] }> {
  let lidos = 0;
  const itens = new Map<string, ItemPncp>();
  for (const m of MODALIDADES) {
    for (let n = 1; ; n++) {
      const r = await pagina(m, n);
      if (!Array.isArray(r?.data)) throw new Error("O formato da resposta do PNCP mudou.");
      lidos += r.data.length;
      for (const d of r.data) if (citaImovel(d.objetoCompra ?? "")) { const t = traduzir(d); itens.set(t.codigo, t); }
      if (n >= (r.totalPaginas ?? 1)) break;
      await dormir(PAUSA);
    }
    await dormir(PAUSA);
  }
  return { lidos, itens: [...itens.values()] };
}
