import { createContext, useContext, useEffect, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { FUNIL, MOTIVOS_DESCARTE, SELOS, type EtapaFunil, type Perfil, type Selo as TSelo } from "../shared/tipos.ts";
import { data, diasAte, km, NAO_INFORMADO, numero, pct, reais, relativo, titulo, urlDaMatricula } from "../shared/formato.ts";
import { api, useAcao } from "./api.ts";

export type Usuario = { id: number; nome: string; email: string; perfil: Perfil; totp_ativo: boolean };
export const Sessao = createContext<Usuario>(null!);
export const useUsuario = () => useContext(Sessao);

export type Oferta = {
  id: number; fonte: string; codigo: string; modalidade: string | null; tipo: string; endereco: string | null; bairro: string | null; uf: string; cidade: string;
  municipio: number | null; local_confirmado: boolean; area_total: number | null; area_privativa: number | null; area_terreno: number | null; quartos: number | null;
  avaliacao: number | null; gravame: boolean | null; ativa: boolean; detalhe_em: string | null; link: string; descricao: string | null; foto: string | null; parcial: string | null; matricula_url: string | null; dist: number | null; dist_estimada: boolean;
  selo: TSelo; motivo: string; fraca: boolean; preco: number | null; etapa_preco: string | null; proxima_data: string | null; proxima_minimo: number | null; proxima_tipo: string | null;
  desconto: number | null; ret_fav: number | null; ret_desf: number | null; lance_fav: number | null; lance_desf: number | null; etapa: EtapaFunil | null; responsavel: string | null;
};

export const NOME_ETAPA: Record<string, string> = { "1": "1º leilão", "2": "2º leilão", unica: "Venda" };

export function Selo({ selo, motivo, fraca }: { selo: TSelo; motivo?: string; fraca?: boolean }) {
  const s = SELOS[selo];
  return (
    <span title={motivo}>
      <span className={`selo ${selo}`}><span aria-hidden>{s.icone}</span>{s.nome}</span>
      {fraca && (selo === "vale" || selo === "atencao") && <span className="muted small" style={{ display: "block", marginTop: 2 }}>estimativa fraca</span>}
    </span>
  );
}
/** A foto vem direto do site da fonte para o navegador de quem abre a tela. Nada é copiado nem guardado aqui. */
type ComFoto = { fonte: string; codigo: string; foto?: string | null };
export const urlDaFoto = (o: ComFoto) => (o.fonte === "caixa" ? `https://venda-imoveis.caixa.gov.br/fotos/F${o.codigo.padStart(13, "0")}21.jpg` : o.foto ?? null);
export function Foto({ o, classe, alt = "" }: { o: ComFoto; classe: string; alt?: string }) {
  const url = urlDaFoto(o);
  const [falhou, setFalhou] = useState<string | null>(null);
  if (!url || falhou === url) return <span className={`foto vazia ${classe}`}>Sem foto</span>;
  return <img className={`foto ${classe}`} src={url} alt={alt} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFalhou(url)} />;
}
/** Abre a matrícula do cartório, em PDF, direto do site da Caixa ou do leiloeiro. */
export function Matricula({ o, classe = "small", children = "Matrícula ↗" }: { o: { fonte: string; codigo: string; uf: string; matricula_url?: string | null }; classe?: string; children?: ReactNode }) {
  const url = o.matricula_url ?? urlDaMatricula(o);
  return url ? <a className={classe} href={url} target="_blank" rel="noreferrer" title={`Abrir a matrícula em PDF no site ${o.fonte === "caixa" ? "da Caixa" : "do leiloeiro"}`}>{children}</a> : null;
}
export const Parcial = ({ o }: { o: { parcial?: string | null } }) => (o.parcial ? <span className="tag warn" title="A venda não é do imóvel inteiro">! {o.parcial}</span> : null);
export const NOME_FONTE: Record<string, string> = { caixa: "Caixa", pncp: "PNCP", judiciais: "Leilões Judiciais", comprei: "Comprei (PGFN)" };
export const Origem = ({ de }: { de: "Fonte" | "Calculado" | "Equipe" }) => <span className="origem">{de}</span>;

export function Prazo({ quando }: { quando: string | null }) {
  if (!quando) return <span className="muted">Sem data</span>;
  const d = diasAte(quando);
  return <span className={`prazo ${d < 0 ? "" : d <= 2 ? "u" : d <= 7 ? "w" : ""}`} style={d > 7 || d < 0 ? { paddingLeft: 0 } : undefined}>{d >= 0 && d <= 2 ? "! " : ""}{relativo(quando)}<span>{data(quando)}</span></span>;
}

export const Dupla = ({ a, b, f }: { a: number | null; b: number | null; f: (v: number | null) => string }) =>
  a == null ? <span className="muted">Falta apurar</span> : <span className="dupla" title="Favorável / desfavorável">{f(a)} <span className="d">/ {f(b)}</span></span>;

export const nomeOferta = (o: { tipo: string; bairro: string | null; endereco: string | null; fonte?: string }) =>
  o.bairro ? `${o.tipo}, ${titulo(o.bairro)}` : o.fonte === "pncp" ? `${o.tipo === "Outro" ? "Imóvel" : o.tipo} de órgão público` : `${o.tipo}, ${titulo(o.endereco) || "endereço não informado"}`;
export const Local = ({ o }: { o: Pick<Oferta, "cidade" | "uf" | "dist" | "dist_estimada" | "local_confirmado"> }) => (
  <>{o.cidade}{o.uf !== "SP" ? `, ${o.uf}` : ""}<span className="sub">{o.local_confirmado ? `${o.dist != null && o.dist_estimada ? "cerca de " : ""}${km(o.dist)}` : "local a confirmar"}</span></>
);

export const Erro = ({ children }: { children: ReactNode }) => (children ? <p className="erro" role="alert">{children}</p> : null);
export function Estado({ erro, carregando, tentar }: { erro?: string | null; carregando?: boolean; tentar?: () => void }) {
  if (erro) return <div className="card vazio"><b>Não foi possível carregar</b><span>{erro}</span>{tentar && <button className="btn" onClick={tentar}>Tentar de novo</button>}</div>;
  return carregando ? <div className="card vazio" role="status">Carregando…</div> : null;
}

/** Campo numérico em formato brasileiro. "pct" mostra 5 e guarda 0,05. */
export function Num({ valor, onValor, pct: ehPct, ...p }: { valor: number | null | undefined; onValor: (v: number | null) => void; pct?: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "value" | "onChange">) {
  const mostrar = (v: number | null | undefined) => (v == null ? "" : (ehPct ? v * 100 : v).toLocaleString("pt-BR", { maximumFractionDigits: 2 }));
  const [t, setT] = useState(mostrar(valor));
  const foco = useRef(false);
  useEffect(() => { if (!foco.current) setT(mostrar(valor)); }, [valor]);
  return (
    <input {...p} className={`field ${p.className ?? ""}`} inputMode="decimal" value={t}
      onFocus={() => { foco.current = true; }}
      onBlur={() => { foco.current = false; setT(mostrar(valor)); }}
      onChange={(e) => { setT(e.target.value); const n = numero(e.target.value); onValor(n == null ? null : ehPct ? Math.round(n * 1e4) / 1e6 : n); }} />
  );
}

export function Janela({ titulo: t, fechar, children }: { titulo: string; fechar: () => void; children: ReactNode }) {
  const r = useRef<HTMLDialogElement>(null);
  useEffect(() => { r.current?.showModal(); }, []);
  return <dialog ref={r} onClose={fechar} aria-label={t}><h2 style={{ marginBottom: 12 }}>{t}</h2>{children}</dialog>;
}

/** Muda a etapa do funil e pede só o que aquela etapa exige. */
export function MoverEtapa({ id, atual, sugerido, aprovado, aoMover }: { id: number; atual: EtapaFunil | null; sugerido?: number | null; aprovado?: number | null; aoMover: () => void }) {
  const u = useUsuario();
  const [para, setPara] = useState<EtapaFunil | null>(null);
  const { erro, enviando, rodar, setErro } = useAcao();
  const [v, setV] = useState<any>({});
  if (u.perfil === "leitor") return atual ? <span className="tag info">{FUNIL[atual]}</span> : null;
  const travada = u.perfil !== "admin" && !!atual && ["aprovado", "lance", "arrematado", "perdido"].includes(atual);
  if (travada) return <span className="tag info">{FUNIL[atual!]}</span>;
  const opcoes = (Object.keys(FUNIL) as EtapaFunil[]).filter((e) => e !== atual && (u.perfil === "admin" || ["triagem", "analise", "descartado"].includes(e)));
  const enviar = (etapa: EtapaFunil, extra: object = {}) =>
    rodar(async () => { await api("POST", `/ofertas/${id}/mover`, { etapa, ...extra }); setPara(null); aoMover(); });
  const escolher = (e: EtapaFunil) => {
    setErro(null);
    setV({ lance_aprovado: sugerido ? Math.floor(sugerido) : null, lance_valor: null, lance_data: new Date().toLocaleDateString("en-CA"), valor_final: null, motivo: MOTIVOS_DESCARTE[0] });
    if (e === "triagem" || e === "analise") void enviar(e);
    setPara(e);
  };
  return (
    <>
      <select className="field" aria-label="Mover no funil" value="" disabled={enviando} onChange={(e) => escolher(e.target.value as EtapaFunil)}>
        <option value="" disabled>{atual ? `${FUNIL[atual]}: mover para…` : "Pôr no funil…"}</option>
        {opcoes.map((e) => <option key={e} value={e}>{FUNIL[e]}</option>)}
      </select>
      {para && (["triagem", "analise"].includes(para) ? !!erro : true) && (
        <Janela titulo={`Mover para ${FUNIL[para]}`} fechar={() => { setPara(null); setErro(null); }}>
          <form onSubmit={(e) => { e.preventDefault(); void enviar(para, v); }}>
            {para === "aprovado" && <label className="rotulo">Lance máximo aprovado (R$)<Num valor={v.lance_aprovado} onValor={(n) => setV({ ...v, lance_aprovado: n })} autoFocus /></label>}
            {para === "lance" && <>
              <label className="rotulo">Valor do lance (R$){aprovado ? <span className="muted">Máximo aprovado: {reais(aprovado)}</span> : null}<Num valor={v.lance_valor} onValor={(n) => setV({ ...v, lance_valor: n })} autoFocus /></label>
              <label className="rotulo">Data do lance<input className="field" type="date" value={v.lance_data} onChange={(e) => setV({ ...v, lance_data: e.target.value })} /></label>
            </>}
            {(para === "arrematado" || para === "perdido") && <label className="rotulo">Valor final, se souber (R$)<Num valor={v.valor_final} onValor={(n) => setV({ ...v, valor_final: n })} autoFocus /></label>}
            {para === "descartado" && <label className="rotulo">Motivo<select className="field" value={v.motivo} onChange={(e) => setV({ ...v, motivo: e.target.value })}>{MOTIVOS_DESCARTE.map((m) => <option key={m}>{m}</option>)}</select></label>}
            <Erro>{erro}</Erro>
            <div className="row" style={{ justifyContent: "flex-end" }}>
              <button type="button" className="btn" onClick={() => { setPara(null); setErro(null); }}>Fechar</button>
              {!["triagem", "analise"].includes(para) && <button className="btn primary" disabled={enviando}>{para === "aprovado" ? "Aprovar lance" : para === "descartado" ? "Descartar" : "Salvar"}</button>}
            </div>
          </form>
        </Janela>
      )}
    </>
  );
}

export { NAO_INFORMADO, pct, reais };
