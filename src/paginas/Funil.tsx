import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { FUNIL, type EtapaFunil } from "../../shared/tipos.ts";
import { useDados } from "../api.ts";
import { Estado, MoverEtapa, nomeOferta, Prazo, reais, Selo, type Oferta } from "../ui.tsx";

type Item = Oferta & { pendencias: number; prazo: string | null; responsavel_id: number | null; lance_aprovado: number | null; lance_valor: number | null; valor_final: number | null; motivo_descarte: string | null };
const COLUNAS: { nome: string; etapas: EtapaFunil[] }[] = [
  { nome: "Triagem", etapas: ["triagem"] }, { nome: "Em análise", etapas: ["analise"] }, { nome: "Aprovado", etapas: ["aprovado"] }, { nome: "Lance feito", etapas: ["lance"] }, { nome: "Resultado", etapas: ["arrematado", "perdido"] },
];
export function Funil() {
  const { dados: d, erro, carregando, recarregar } = useDados<any>("/funil");
  const [sp, setSp] = useSearchParams();
  const [desc, setDesc] = useState(false);
  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const lista = sp.get("ver") === "lista", resp = sp.get("responsavel") ?? "";
  const mudar = (k: string, v: string) => { const n = new URLSearchParams(sp); v ? n.set(k, v) : n.delete(k); setSp(n); };
  const itens: Item[] = d.itens.filter((i: Item) => !resp || String(i.responsavel_id) === resp);
  const vivos = itens.filter((i) => i.etapa !== "descartado"), fora = itens.filter((i) => i.etapa === "descartado");
  const lance = (i: Item) => (i.valor_final ? `Final: ${reais(i.valor_final)}` : i.lance_valor ? `Lance: ${reais(i.lance_valor)}` : i.lance_aprovado ? `Aprovado até ${reais(i.lance_aprovado)}` : i.lance_fav != null ? `Lance máx. ${reais(i.lance_fav)} / ${reais(i.lance_desf)}` : "Lance máximo: faltam dados");
  const pend = (i: Item) => (["triagem", "analise"].includes(i.etapa!) ? (i.pendencias ? `${i.pendencias} de 5 itens a apurar` : "Tudo apurado") : null);
  const mover = (i: Item) => <MoverEtapa id={i.id} atual={i.etapa} sugerido={i.lance_desf} aprovado={i.lance_aprovado} aoMover={recarregar} />;
  return (
    <>
      <div className="head"><h1>Funil</h1><div className="row">
        <select className="field" aria-label="Responsável" value={resp} onChange={(e) => mudar("responsavel", e.target.value)}><option value="">Todos os responsáveis</option>{d.equipe.map((p: any) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select>
        <button className={`btn ${lista ? "" : "on"}`} aria-pressed={!lista} onClick={() => mudar("ver", "")}>Colunas</button><button className={`btn ${lista ? "on" : ""}`} aria-pressed={lista} onClick={() => mudar("ver", "lista")}>Lista</button></div></div>
      {!vivos.length ? <div className="card vazio"><b>Nenhuma análise no funil</b><span>Em Leilões, escolha “Pôr no funil” na oferta que quer analisar.</span><Link className="btn" to="/leiloes?selo=vale&raio=100">Ver ofertas que valem analisar</Link></div>
        : lista ? <div className="card flush"><div className="tab-wrap"><table><thead><tr><th>Etapa</th><th>Imóvel</th><th>Cidade</th><th>Data</th><th>Lance</th><th>Responsável</th><th>Pendências</th><th /></tr></thead><tbody>{vivos.map((i) => <tr key={i.id}><td>{FUNIL[i.etapa!]}</td><td><Link className="ink" to={`/leiloes/${i.id}`}>{nomeOferta(i)}</Link></td><td>{i.cidade}</td><td><Prazo quando={i.proxima_data} /></td><td>{lance(i)}</td><td>{i.responsavel ?? "Sem responsável"}</td><td>{pend(i) ?? "–"}</td><td>{mover(i)}</td></tr>)}</tbody></table></div></div>
        : <div className="quadro">{COLUNAS.map((c) => { const x = vivos.filter((i) => c.etapas.includes(i.etapa!)); return <section key={c.nome} className="lane" aria-label={c.nome}><header><span>{c.nome}</span><span className="muted">{x.length}</span></header>{x.map((i) => <article key={i.id} className="kcard" style={{ cursor: "default" }}><Link className="ink" to={`/leiloes/${i.id}`}>{nomeOferta(i)}</Link><span className="muted small">{i.cidade} · {i.responsavel ?? "sem responsável"}</span>{c.nome === "Resultado" ? <span className="tag info" style={{ alignSelf: "start" }}>{FUNIL[i.etapa!]}</span> : <><Selo {...i} /><span><Prazo quando={i.proxima_data} /></span></>}<span className="small">{lance(i)}</span>{pend(i) && <span className="small muted">{pend(i)}</span>}{mover(i)}</article>)}</section>; })}</div>}
      {!!fora.length && <section className="card"><div className="ch"><h2>Descartados ({fora.length})</h2><button className="link" aria-expanded={desc} onClick={() => setDesc(!desc)}>{desc ? "Esconder" : "Mostrar"}</button></div><p className="muted">{d.motivos.map((m: any) => `${m.motivo}: ${m.n}`).join(" · ")}</p>{desc && <ul className="lista" style={{ marginTop: 12 }}>{fora.map((i) => <li key={i.id} className="apurar"><span><Link className="ink" to={`/leiloes/${i.id}`}>{nomeOferta(i)}</Link> <span className="muted">{i.cidade} · {i.motivo_descarte}</span></span>{mover(i)}</li>)}</ul>}</section>}
    </>
  );
}
