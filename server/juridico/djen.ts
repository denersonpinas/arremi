// Diário de Justiça Eletrônico Nacional: API pública do CNJ, sem senha e sem captcha, com limite de consultas por minuto.
// O DataJud ficou de fora de propósito: a Portaria CNJ 160/2020 (redação de 2026) só permite uso não comercial.
import { semAcento } from "../../shared/formato.ts";

const API = "https://comunicaapi.pje.jus.br/api/v1/comunicacao";
export type ProcessoAchado = { numero: string; tribunal: string; orgao: string; classe: string; ultima: string; publicacoes: number; polo: string | null; citaCaixa: boolean; citaCidade: boolean; link: string | null };
export type ResultadoDjen = { publicacoes: number; lidas: number; processos: ProcessoAchado[] };

const chave = (s: string) => semAcento(s).toUpperCase().replace(/[^A-Z0-9]/g, "");
// O diário devolve "AçãO TRABALHISTA": acentos em minúscula no meio das maiúsculas.
const frase = (s: string) => { const m = s.toLocaleLowerCase("pt-BR"); return m.charAt(0).toUpperCase() + m.slice(1); };
const PALAVRA = (s: string) => semAcento(s).toUpperCase();

export function agrupar(itens: any[], total: number, nome: string | null, cidade: string): ResultadoDjen {
  const por = new Map<string, ProcessoAchado>();
  let lidas = 0;
  for (const i of itens) {
    if (i.ativo === false || !i.numero_processo) continue;
    // A busca por nome aceita pedaços: só fica a publicação dirigida ao nome inteiro.
    const parte = nome ? (i.destinatarios ?? []).find((d: any) => chave(d.nome ?? "") === chave(nome)) : null;
    if (nome && !parte) continue;
    lidas++;
    const texto = PALAVRA(String(i.texto ?? "")), n = String(i.numero_processo), v = por.get(n);
    const p = v ?? { numero: n, tribunal: String(i.siglaTribunal ?? ""), orgao: String(i.nomeOrgao ?? ""), classe: frase(String(i.nomeClasse ?? "")), ultima: "", publicacoes: 0, polo: parte?.polo ?? null, citaCaixa: false, citaCidade: false, link: null };
    p.publicacoes++;
    if (String(i.data_disponibilizacao) > p.ultima) { p.ultima = String(i.data_disponibilizacao); p.link = /^https:\/\//.test(i.link ?? "") ? i.link : null; }
    p.citaCaixa ||= /CAIXA ECONOMICA FEDERAL/.test(texto);
    p.citaCidade ||= PALAVRA(`${i.nomeOrgao ?? ""} ${texto}`).includes(PALAVRA(cidade));
    por.set(n, p);
  }
  return { publicacoes: total, lidas, processos: [...por.values()].sort((a, b) => +b.citaCaixa - +a.citaCaixa || +b.citaCidade - +a.citaCidade || b.ultima.localeCompare(a.ultima)).slice(0, 50) };
}

let ultima = 0;
export async function buscarDjen(tipo: "nome" | "processo", termo: string, cidade: string, busca: typeof fetch = fetch): Promise<ResultadoDjen> {
  const url = `${API}?${new URLSearchParams({ [tipo === "nome" ? "nomeParte" : "numeroProcesso"]: termo, itensPorPagina: "100", pagina: "1" })}`;
  for (let vez = 0; ; vez++) {
    const espera = ultima + 1500 - Date.now();
    ultima = Date.now() + Math.max(0, espera);
    if (espera > 0) await new Promise((s) => setTimeout(s, espera));
    const r = await busca(url, { signal: AbortSignal.timeout(45_000), headers: { accept: "application/json" } });
    // A própria API pede um minuto de espera quando o limite estoura.
    if (r.status === 429 && vez < 1) { await new Promise((s) => setTimeout(s, 61_000)); continue; }
    if (!r.ok) throw new Error(r.status === 429 ? "O diário da Justiça pediu para esperar. Tente de novo em alguns minutos." : `O diário da Justiça respondeu com erro ${r.status}.`);
    const d: any = await r.json();
    if (!Array.isArray(d.items)) throw new Error("O diário da Justiça mudou o formato da resposta.");
    return agrupar(d.items, Number(d.count) || 0, tipo === "nome" ? termo : null, cidade);
  }
}
