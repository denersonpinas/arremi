// Posição de cada imóvel no mapa: casa o endereço da oferta com o cadastro aberto de endereços do IBGE (CNEFE 2022).
// Baixa um arquivo por município, só dos que têm oferta aberta sem posição. Nenhum endereço de imóvel é enviado para fora.
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createInflateRaw } from "node:zlib";
import type { Db } from "../db.ts";
import { semAcento } from "../../shared/formato.ts";
import { haversine } from "./municipios.ts";

const BASE = "https://ftp.ibge.gov.br/Cadastro_Nacional_de_Enderecos_para_Fins_Estatisticos/Censo_Demografico_2022/Arquivos_CNEFE/CSV/Municipio";

const TIPOS = new Set("RUA R AVENIDA AV TRAVESSA TV TRAV ALAMEDA AL ESTRADA EST RODOVIA ROD PRACA PC VIA VIELA PASSAGEM LARGO ACESSO CAMINHO SERVIDAO".split(" "));
const FORA = new Set("DE DA DO DAS DOS E DOUTOR DOUTORA DR DRA PROFESSOR PROFESSORA PROF PROFA CORONEL CEL CAPITAO CAP MAJOR MAJ GENERAL GAL TENENTE TEN SARGENTO SGT SOLDADO CABO PADRE PE FREI IRMA DOM DONA COMENDADOR COM ENGENHEIRO ENG VEREADOR VER PREFEITO PREF DEPUTADO DEP SENADOR GOVERNADOR PRESIDENTE PRES MARECHAL MAL MONSENHOR MONS PASTOR DESEMBARGADOR BARAO VISCONDE MAESTRO EXPEDICIONARIO".split(" "));
const ABREVIA: Record<string, string> = { JD: "JARDIM", VL: "VILA", PQ: "PARQUE", RES: "RESIDENCIAL", STO: "SANTO", STA: "SANTA", CJ: "CONJUNTO", COND: "CONDOMINIO" };
const GENERICOS = new Set("LOTEAMENTO RESIDENCIAL CONDOMINIO CONJUNTO HABITACIONAL BAIRRO NUCLEO DE DA DO DAS DOS E".split(" "));
const palavras = (s: string) => semAcento(s).toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean).map((p) => (/^\d+$/.test(p) ? String(Number(p)) : p));

/** "RUA CEL. DOMINGOS MARINO, N. 50" vira "DOMINGOS MARINO". */
export function chaveRua(s: string): string {
  let p = palavras(s.split(",")[0].replace(/\s+ANTIG[AO]\s.*$/i, ""));
  if (p.length > 1 && TIPOS.has(p[0])) p = p.slice(1);
  const c = p.filter((x) => !FORA.has(x));
  return (c.length ? c : p).join(" ");
}
export function chaveBairro(s: string): string {
  const p = palavras(s).map((x) => ABREVIA[x] ?? x);
  const c = p.filter((x) => !GENERICOS.has(x));
  return (c.length ? c : p).join(" ");
}
export const numeroDaRua = (endereco: string): number | null => Number(endereco.match(/,\s*N[.º°o]*\s*(\d{1,6})\b/i)?.[1] ?? 0) || null;

export type Ponto = { num: number; lat: number; lon: number; bairro: string };
export type Posicao = { lat: number | null; lon: number | null; precisao: "endereco" | "rua" | "bairro" | "cidade" };

const mediana = (v: number[]) => [...v].sort((a, b) => a - b)[v.length >> 1];
const centro = (ps: Ponto[]) => ({ lat: mediana(ps.map((p) => p.lat)), lon: mediana(ps.map((p) => p.lon)) });
/** 90% dos pontos a até "km" do centro. Se não, há ruas homônimas em lugares diferentes. */
const juntos = (ps: Ponto[], km: number) => { const c = centro(ps); return ps.filter((p) => haversine(c, p) <= km).length >= ps.length * 0.9; };
const mesmoBairro = (a: string, b: string) => !!a && !!b && (a === b || (Math.min(a.length, b.length) >= 6 && (a.includes(b) || b.includes(a))));

/** Escolhe a melhor posição e diz o quanto ela é exata. Na dúvida, desce um nível em vez de arriscar. */
export function escolher(num: number | null, bairro: string, exatos: Ponto[], parecidos: Ponto[], doBairro: Ponto[]): Posicao {
  for (const [rua, exata] of [[exatos, true], [parecidos, false]] as const) {
    if (!rua.length) continue;
    const noBairro = rua.filter((p) => mesmoBairro(p.bairro, bairro));
    const ps = noBairro.length ? noBairro : rua;
    if (num) {
      const iguais = ps.filter((p) => p.num === num);
      if (iguais.length && juntos(iguais, 0.4)) return { ...centro(iguais), precisao: exata ? "endereco" : "rua" };
    }
    if (!juntos(ps, 2)) continue;
    const perto = num ? ps.filter((p) => p.num && Math.abs(p.num - num) <= 100) : [];
    return { ...centro(perto.length ? perto : ps), precisao: "rua" };
  }
  if (doBairro.length && juntos(doBairro, 3)) return { ...centro(doBairro), precisao: "bairro" };
  return { lat: null, lon: null, precisao: "cidade" };
}

/** Entrega o conteúdo comprimido do primeiro arquivo de um ZIP, sem o cabeçalho. */
async function* semCabecalho(origem: AsyncIterable<Uint8Array>) {
  let b: Buffer | null = Buffer.alloc(0), falta = 0;
  for await (const x of origem) {
    if (!b) {
      // Depois do arquivo vem o índice do ZIP, que não interessa.
      yield x.subarray(0, falta);
      if ((falta -= x.length) <= 0) return;
      continue;
    }
    b = Buffer.concat([b, x]);
    if (b.length < 30) continue;
    if (b.readUInt32LE(0) !== 0x04034b50 || b.readUInt16LE(8) !== 8 || !b.readUInt32LE(18)) throw new Error("O arquivo de endereços do IBGE mudou de formato.");
    const ini = 30 + b.readUInt16LE(26) + b.readUInt16LE(28);
    if (b.length <= ini) continue;
    falta = b.readUInt32LE(18);
    const resto = b.subarray(ini);
    b = null;
    yield resto.subarray(0, falta);
    if ((falta -= resto.length) <= 0) return;
  }
}

export type Pedido = { id: number; endereco: string; bairro: string };

export async function casar(zip: AsyncIterable<Uint8Array>, pedidos: Pedido[]): Promise<(Posicao & { id: number })[]> {
  const ps = pedidos.map((p) => ({ id: p.id, num: numeroDaRua(p.endereco), rua: chaveRua(p.endereco), bairro: chaveBairro(p.bairro) }));
  const novo = () => ({ exatos: [] as Ponto[], parecidos: new Map<string, Ponto[]>() });
  const ruas = new Map(ps.map((p) => [p.rua, novo()]));
  const bairros = new Map<string, Ponto[]>(ps.filter((p) => p.bairro).map((p) => [p.bairro, []]));
  const cacheRua = new Map<string, { chave: string; exatas: string[]; parecidas: string[] }>();
  const cacheBairro = new Map<string, string>();
  const parecida = (a: string, b: string) => { const [m, M] = a.length < b.length ? [a, b] : [b, a]; return m.includes(" ") && M.startsWith(m + " "); };
  let col: Record<string, number> | null = null;

  const linha = (l: string) => {
    const c = l.replace(/\r$/, "").split(";");
    if (!col) {
      col = Object.fromEntries(c.map((n, i) => [n.replace(/^\uFEFF/, ""), i]));
      if (["DSC_LOCALIDADE", "NOM_SEGLOGR", "NUM_ENDERECO", "LATITUDE", "LONGITUDE", "NV_GEO_COORD"].some((n) => !(n in col!))) throw new Error("As colunas do cadastro de endereços do IBGE mudaram.");
      return;
    }
    // Níveis 5 e 6 são o centro da localidade ou do setor, não o endereço.
    if (Number(c[col.NV_GEO_COORD]) > 4) return;
    const bruta = `${c[col.NOM_TIPO_SEGLOGR]} ${c[col.NOM_TITULO_SEGLOGR]} ${c[col.NOM_SEGLOGR]}`;
    let r = cacheRua.get(bruta);
    if (!r) {
      const chave = chaveRua(bruta);
      const alvo = [...ruas.keys()];
      cacheRua.set(bruta, (r = { chave, exatas: alvo.filter((k) => k === chave), parecidas: alvo.filter((k) => k !== chave && parecida(k, chave)) }));
    }
    const nb = c[col.DSC_LOCALIDADE];
    let bairro = cacheBairro.get(nb);
    if (bairro === undefined) cacheBairro.set(nb, (bairro = chaveBairro(nb)));
    const doBairro = bairros.get(bairro);
    if (!r.exatas.length && !r.parecidas.length && !doBairro) return;
    const p = { num: Number(c[col.NUM_ENDERECO]) || 0, lat: Number(c[col.LATITUDE]), lon: Number(c[col.LONGITUDE]), bairro };
    if (!p.lat || !p.lon) return;
    for (const k of r.exatas) ruas.get(k)!.exatos.push(p);
    for (const k of r.parecidas) { const m = ruas.get(k)!.parecidos; m.get(r.chave)?.push(p) ?? m.set(r.chave, [p]); }
    doBairro?.push(p);
  };
  await pipeline(zip, semCabecalho, createInflateRaw(), async (saida: AsyncIterable<Buffer>) => {
    const dec = new TextDecoder();
    let sobra = "";
    for await (const x of saida) {
      const ls = (sobra + dec.decode(x, { stream: true })).split("\n");
      sobra = ls.pop()!;
      for (const l of ls) if (l.trim()) linha(l);
    }
    if (sobra.trim()) linha(sobra);
  });
  if (!col) throw new Error("O arquivo de endereços do IBGE veio vazio.");
  return ps.map((p) => {
    const r = ruas.get(p.rua)!;
    // Nome parecido só vale quando aponta para uma única rua da cidade.
    const parecidos = r.parecidos.size === 1 ? [...r.parecidos.values()][0] : [];
    return { id: p.id, ...escolher(p.num, p.bairro, r.exatos, parecidos, bairros.get(p.bairro) ?? []) };
  });
}

const CHAVE = "concat_ws('|', o.municipio, o.endereco, o.bairro)";
let rodando: Promise<unknown> | null = null;

/** Localiza as ofertas abertas ainda sem posição, das cidades mais próximas para as mais distantes. */
export async function localizar(db: Db, aviso: (s: string) => void = console.log) {
  if (rodando) return;
  const tarefa = (async () => {
    const pend = await db.q<Pedido & { municipio: number; uf: string; nome: string; chave: string }>(
      `SELECT o.id, o.endereco, coalesce(o.bairro,'') bairro, o.municipio, m.uf, m.nome, ${CHAVE} AS chave FROM oferta o JOIN municipio m ON m.codigo=o.municipio
       WHERE o.ativa AND o.fonte IN ('caixa','judiciais','comprei') AND o.endereco IS NOT NULL AND o.posicao_chave IS DISTINCT FROM ${CHAVE} ORDER BY m.dist_km NULLS LAST, o.id`);
    if (!pend.length) return;
    const cidades = new Map<number, typeof pend>();
    for (const p of pend) cidades.get(p.municipio)?.push(p) ?? cidades.set(p.municipio, [p]);
    aviso(`Localizando ${pend.length} imóveis de ${cidades.size} cidades no cadastro de endereços do IBGE...`);
    const indices = new Map<string, string>();
    let falhas = 0;
    const uma = async ([cod, lista]: [number, typeof pend], ultima = false): Promise<void> => {
      try {
        const pasta = `${BASE}/${String(cod).slice(0, 2)}_${lista[0].uf}`;
        const arq = indices.get(pasta)?.match(new RegExp(`href="(${cod}_[A-Z0-9_'%-]+\\.zip)"`, "i"))?.[1];
        if (!arq) throw new Error("cidade sem arquivo no IBGE");
        const r = await fetch(`${pasta}/${arq}`, { signal: AbortSignal.timeout(15 * 60_000) });
        if (!r.ok || !r.body) throw new Error(`erro ${r.status}`);
        const pos = await casar(Readable.fromWeb(r.body as any), lista);
        const chaves = new Map(lista.map((p) => [p.id, p.chave]));
        await db.q(
          `UPDATE oferta o SET lat=x.lat, lon=x.lon, precisao=x.precisao, posicao_chave=x.chave
           FROM jsonb_to_recordset($1::text::jsonb) AS x(id int,lat float8,lon float8,precisao text,chave text) WHERE o.id=x.id`,
          [JSON.stringify(pos.map((p) => ({ ...p, chave: chaves.get(p.id) })))]);
      } catch (e) {
        // O servidor do IBGE às vezes derruba a conexão: tenta mais uma vez.
        if (!ultima) { await new Promise((s) => setTimeout(s, 3000)); return uma([cod, lista], true); }
        falhas++;
        aviso(`Endereços de ${lista[0].nome}: ${(e as Error).message}. Nova tentativa na próxima rotina.`);
      }
    };
    for (const pasta of new Set(pend.map((p) => `${BASE}/${String(p.municipio).slice(0, 2)}_${p.uf}`))) {
      const r = await fetch(`${pasta}/`, { signal: AbortSignal.timeout(60_000) });
      if (r.ok) indices.set(pasta, await r.text());
    }
    const fila = [...cidades];
    await Promise.all(Array.from({ length: 3 }, async () => { for (let c; (c = fila.shift()); ) await uma(c); }));
    aviso(`Imóveis localizados no mapa.${falhas ? ` ${falhas} cidades ficaram para depois.` : ""}`);
  })();
  rodando = tarefa;
  try { await tarefa; } finally { rodando = null; }
}
