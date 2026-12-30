import { useEffect, useState } from "react";
import type { Premissas as P, PremissasCenario } from "../../shared/calculo.ts";
import { dataHora } from "../../shared/formato.ts";
import { MODALIDADES, SELOS, type Selo } from "../../shared/tipos.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Erro, Estado, Num, pct, useUsuario } from "../ui.tsx";

export function Premissas() {
  const u = useUsuario(), admin = u.perfil === "admin";
  const { dados: d, erro, carregando, recarregar } = useDados<any>("/premissas");
  const [p, setP] = useState<P | null>(null);
  const [previa, setPrevia] = useState<any>(null);
  const [ok, setOk] = useState<string | null>(null);
  const acao = useAcao();
  useEffect(() => { if (d) setP(d.atual); }, [d]);
  if (!d || !p) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const por = (m: Partial<P>) => { setPrevia(null); setOk(null); setP({ ...p, ...m }); };
  const cen = (c: "fav" | "desf", k: keyof PremissasCenario, v: number | null) => por({ [c]: { ...p[c], [k]: v } } as any);
  const campo = (rot: string, k: "retornoMinimo" | "selic" | "comissao" | "itbi" | "registro" | "corretagem" | "imposto" | "raioKm", ehPct: boolean) => <label>{rot}<Num pct={ehPct} disabled={!admin} valor={p[k]} onValor={(v) => por({ [k]: v } as any)} /></label>;
  const linha = (rot: string, k: keyof PremissasCenario, ehPct = false) => <tr><td>{rot}</td>{(["fav", "desf"] as const).map((c) => <td key={c} className="num"><Num aria-label={`${rot}, ${c === "fav" ? "favorável" : "desfavorável"}`} pct={ehPct} disabled={!admin} valor={p[c][k]} onValor={(v) => cen(c, k, v)} /></td>)}</tr>;
  return (
    <>
      <h1>Premissas</h1>
      <p className="notice info">Os valores iniciais vêm do estudo de viabilidade e são estimativas. O imposto de 15% supõe compra como pessoa física: confirme com um contador antes do primeiro negócio.</p>
      <section className="card"><div className="ch"><h2>Meta e região</h2></div><div className="form">{campo("Retorno mínimo no período (%)", "retornoMinimo", true)}{campo("Selic de referência ao ano (%)", "selic", true)}{campo("Raio a partir de São Carlos (km)", "raioKm", false)}</div></section>
      <div className="two">
        <section className="card"><div className="ch"><h2>Custos iguais nos dois cenários</h2></div><div className="form">{campo("Comissão do leiloeiro (%)", "comissao", true)}{campo("ITBI padrão (%)", "itbi", true)}{campo("Registro (R$)", "registro", false)}{campo("Corretagem na venda (%)", "corretagem", true)}{campo("Imposto sobre o ganho (%)", "imposto", true)}</div>
          <h2 style={{ margin: "16px 0 8px" }}>Comissão por modalidade (%)</h2><p className="muted small" style={{ marginBottom: 8 }}>Em branco, vale a comissão geral.</p><div className="form">{MODALIDADES.map((m) => <label key={m}>{m}<Num pct disabled={!admin} placeholder={pct(p.comissao)} valor={p.comissaoModalidade[m]} onValor={(v) => { const n = { ...p.comissaoModalidade }; if (v == null) delete n[m]; else n[m] = v; por({ comissaoModalidade: n }); }} /></label>)}</div></section>
        <section className="card"><div className="ch"><h2>Custos por cenário</h2></div><table className="cen"><thead><tr><th>Item</th><th className="num">Favorável</th><th className="num">Desfavorável</th></tr></thead><tbody>{linha("Dívidas (% da avaliação)", "dividasPct", true)}{linha("Desocupação e reforma (R$)", "obra")}{linha("Custo mensal (R$)", "custoMensal")}{linha("Prazo até a venda (meses)", "meses")}</tbody></table>
          <p className="muted small" style={{ marginTop: 12 }}>{d.itbi.length ? `ITBI próprio: ${d.itbi.map((m: any) => `${m.nome} ${pct(m.itbi)}`).join(", ")}.` : "Nenhuma cidade tem ITBI próprio. Cadastre em Fontes e coletas."}</p></section>
      </div>
      <Erro>{acao.erro}</Erro>
      {ok && <p className="notice info" role="status">{ok}</p>}
      {previa && <section className="card"><div className="ch"><h2>O que muda se você salvar</h2></div><p><b>{previa.mudam.toLocaleString("pt-BR")}</b> ofertas mudam de selo. Análises já aprovadas não mudam.</p><table style={{ maxWidth: 420, marginTop: 8 }}><thead><tr><th>Selo</th><th className="num">Hoje</th><th className="num">Depois</th></tr></thead><tbody>{(Object.keys(SELOS) as Selo[]).map((s) => <tr key={s}><td>{SELOS[s].nome}</td><td className="num">{previa.antes[s].toLocaleString("pt-BR")}</td><td className="num">{previa.depois[s].toLocaleString("pt-BR")}</td></tr>)}</tbody></table></section>}
      {admin ? <div className="row">{!previa ? <button className="btn primary" disabled={acao.enviando} onClick={() => acao.rodar(async () => setPrevia(await api("POST", "/premissas/previa", p)))}>Ver o que muda</button> : <><button className="btn primary" disabled={acao.enviando} onClick={() => acao.rodar(async () => { const r = await api("PUT", "/premissas", p); setPrevia(null); await recarregar(); setOk(`Premissas salvas. ${r.recalculadas.toLocaleString("pt-BR")} ofertas recalculadas.`); })}>Salvar premissas</button><button className="btn" onClick={() => setPrevia(null)}>Continuar editando</button></>}</div> : <p className="muted">Só o administrador altera as premissas.</p>}
      {!!d.versoes.length && <section className="card"><div className="ch"><h2>Versões anteriores</h2></div><ul className="lista">{d.versoes.map((v: any) => <li key={v.id} className="apurar"><span>{dataHora(v.em)}, {v.autor}</span><span className="muted">Meta de {pct(v.dados.retornoMinimo)}</span></li>)}</ul></section>}
    </>
  );
}
