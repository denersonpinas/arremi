// Junta as peças: baixa a matrícula, lê, interpreta e pesquisa o diário da Justiça. Um imóvel por vez.
import type { Db } from "../db.ts";
import { urlDaMatricula } from "../../shared/formato.ts";
import type { LeituraMatricula } from "../../shared/juridico.ts";
import { lerPdf, type Pagina } from "./ler.ts";
import { interpretar } from "./matricula.ts";
import { buscarDjen } from "./djen.ts";

export type Pecas = { baixar: (url: string) => Promise<Uint8Array>; ler: typeof lerPdf; buscar: typeof buscarDjen };
const NOMES_MAX = 4, PROCESSOS_MAX = 6;

async function baixar(url: string): Promise<Uint8Array> {
  const r = await fetch(url, { signal: AbortSignal.timeout(90_000) });
  if (r.status === 404) throw new Error("A Caixa não publicou a matrícula deste imóvel. Se você tiver o PDF, envie aqui.");
  if (!r.ok) throw new Error(`O site da Caixa respondeu com erro ${r.status}. Tente mais tarde ou envie o PDF.`);
  const b = new Uint8Array(await r.arrayBuffer());
  if (!ehPdf(b)) throw new Error("O site da Caixa não devolveu um PDF. Abra a matrícula no navegador e envie o arquivo aqui.");
  return b;
}
export const ehPdf = (b: Uint8Array) => Buffer.from(b.subarray(0, 1024)).includes("%PDF-");

export function criarPesquisa(db: Db, pecas: Partial<Pecas> = {}, segurar: (p: Promise<unknown>) => void = () => {}) {
  const p: Pecas = { baixar, ler: lerPdf, buscar: buscarDjen, ...pecas };
  let fila: Promise<unknown> = Promise.resolve();

  async function consultar(id: number, cidade: string, leitura: LeituraMatricula) {
    const termos = [
      ...[...new Set(leitura.pessoas.filter((x) => x.devedor).map((x) => x.nome))].slice(0, NOMES_MAX).map((termo) => ({ tipo: "nome" as const, termo })),
      ...leitura.processos.slice(0, PROCESSOS_MAX).map((termo) => ({ tipo: "processo" as const, termo })),
    ];
    await db.q("DELETE FROM consulta_djen WHERE oferta_id=$1", [id]);
    for (const { tipo, termo } of termos) {
      let r: any = null, erro: string | null = null;
      try { r = await p.buscar(tipo, termo, cidade); } catch (e) { erro = /diário/.test((e as Error).message) ? (e as Error).message : "Não foi possível falar com o diário da Justiça."; }
      await db.q("INSERT INTO consulta_djen (oferta_id,tipo,termo,situacao,mensagem,resultado) VALUES ($1,$2,$3,$4,$5,$6::text::jsonb)", [id, tipo, termo, erro ? "erro" : "ok", erro, r && JSON.stringify(r)]);
    }
  }

  async function rodar(o: any, pdf: Uint8Array | null) {
    const etapa = (t: string) => db.q("UPDATE matricula_leitura SET etapa=$2 WHERE oferta_id=$1", [o.id, t]);
    try {
      if (!pdf) { await etapa("Baixando a matrícula no site da Caixa"); pdf = await p.baixar(urlDaMatricula(o)!); }
      const paginas = await p.ler(pdf, (n, t) => void etapa(`Lendo a matrícula: ${n} de ${t} páginas`).catch(() => {}));
      const lidas = paginas.filter((x) => x.texto.trim());
      await db.q("UPDATE matricula_leitura SET paginas=$2::text::jsonb, confianca=$3 WHERE oferta_id=$1",
        [o.id, JSON.stringify(paginas), lidas.length ? Math.round(lidas.reduce((s, x) => s + x.confianca, 0) / lidas.length) : 0]);
      await etapa("Pesquisando no diário da Justiça");
      await consultar(o.id, o.cidade, interpretar(paginas));
      await db.q("UPDATE matricula_leitura SET situacao='ok', etapa=NULL, mensagem=NULL, em=now() WHERE oferta_id=$1", [o.id]);
    } catch (e) {
      const m = (e as Error).message;
      if (!/Caixa/.test(m)) console.error("Matrícula:", m);
      await db.q("UPDATE matricula_leitura SET situacao='erro', etapa=NULL, mensagem=$2, em=now() WHERE oferta_id=$1",
        [o.id, /Caixa/.test(m) ? m : /password|Invalid PDF|encrypt/i.test(m) ? "O PDF está protegido ou corrompido." : "Não foi possível ler a matrícula. Tente de novo ou envie o PDF."]);
    }
  }

  return {
    /** Marca como em leitura e entra na fila. A tela acompanha pelo banco. */
    async pedir(o: any, usuario: number, pdf: Uint8Array | null): Promise<boolean> {
      const r = await db.q(
        `INSERT INTO matricula_leitura (oferta_id,situacao,etapa,origem,por) VALUES ($1,'lendo','Na fila',$2,$3)
         ON CONFLICT (oferta_id) DO UPDATE SET situacao='lendo', etapa='Na fila', origem=$2, por=$3, em=now(), mensagem=NULL, paginas=NULL, confianca=NULL
         WHERE matricula_leitura.situacao <> 'lendo' RETURNING oferta_id`, [o.id, pdf ? "envio" : "caixa", usuario]);
      if (!r.length) return false;
      await db.q("DELETE FROM consulta_djen WHERE oferta_id=$1", [o.id]);
      fila = fila.then(() => rodar(o, pdf)).catch((e) => console.error("Matrícula:", (e as Error).message));
      segurar(fila);
      return true;
    },
    async ver(id: number) {
      const [m] = await db.q<any>("SELECT m.situacao,m.etapa,m.origem,m.mensagem,m.paginas,m.confianca,m.em,u.nome autor FROM matricula_leitura m LEFT JOIN usuario u ON u.id=m.por WHERE oferta_id=$1", [id]);
      const paginas = m?.paginas as Pagina[] | undefined;
      // Interpreta na hora: uma regra melhorada vale também para o que já foi lido.
      return {
        matricula: m ? { ...m, paginas: paginas?.length ?? null } : null,
        leitura: m?.situacao === "ok" && paginas ? interpretar(paginas) : null,
        consultas: await db.q("SELECT tipo,termo,situacao,mensagem,resultado,em FROM consulta_djen WHERE oferta_id=$1 ORDER BY tipo,em", [id]),
        verificacoes: await db.q("SELECT v.item,v.situacao,v.valor,v.nota,v.em,u.nome autor FROM verificacao v JOIN usuario u ON u.id=v.por WHERE oferta_id=$1", [id]),
      };
    },
    /** Espera a fila acabar. Usado nos testes. */
    ociosa: () => fila,
  };
}
