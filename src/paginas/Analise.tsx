import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { custosDoCenario, mediana, sensibilidade, simular, type Ajustes, type Custos, type Premissas } from "../../shared/calculo.ts";
import { data, dataHora, km, m2 } from "../../shared/formato.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Erro, Estado, nomeOferta, NOME_ETAPA, Num, Origem, pct, reais, useUsuario } from "../ui.tsx";
import { Faixa } from "./Ficha.tsx";

const CEN = ["fav", "desf"] as const;
type Cen = (typeof CEN)[number];
const NOME: Record<Cen, string> = { fav: "Favorável", desf: "Desfavorável" };

export function Analise() {
  const { id } = useParams();
  const u = useUsuario();
  const { dados: d, erro, carregando, recarregar } = useDados<any>(`/ofertas/${id}`);
  const [aj, setAj] = useState<Ajustes>({});
  const [pm2, setPm2] = useState<number | null>(null);
  const [lance, setLance] = useState<number | null>(null);
  const [salvo, setSalvo] = useState(false);
  const acao = useAcao();
  const carga = d ? JSON.stringify([d.analise?.ajustes ?? {}, d.analise?.preco_m2 ?? null]) : "";
  useEffect(() => { if (d) { setAj(d.analise?.ajustes ?? {}); setPm2(d.analise?.preco_m2 ?? null); } }, [carga]);
  useEffect(() => { if (d && lance == null) setLance(d.oferta.preco ?? d.oferta.avaliacao ?? null); }, [d]);
  const p: Premissas | undefined = d?.premissas;
  const o = d?.oferta;
  const revenda = o ? (pm2 && o.area ? pm2 * o.area : o.avaliacao) : null;
  const calc = useMemo(() => {
    if (!p || !o || !revenda || !lance) return null;
    const faz = (c: Cen) => { const k = custosDoCenario(p, c, { avaliacao: o.avaliacao, modalidade: o.modalidade, itbiMunicipio: o.itbi_municipio, ajustes: aj }); return { k, r: simular(lance, revenda, k, p.retornoMinimo), s: sensibilidade(lance, revenda, k, p.retornoMinimo) }; };
    return { fav: faz("fav"), desf: faz("desf") };
  }, [p, o, revenda, lance, aj]);
  if (!d || !p) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const aprovada = !!d.analise?.aprovado_em;
  const edita = u.perfil === "admin" || (u.perfil === "analista" && !aprovada);
  const med = mediana(d.comparaveis.map((c: any) => c.preco / c.area));
  const mudou = JSON.stringify([aj, pm2]) !== carga;
  const geral = (k: "comissao" | "itbi" | "registro" | "corretagem" | "imposto", v: number | null) => { setSalvo(false); setAj((a) => { const n = { ...a }; if (v == null) delete n[k]; else n[k] = v; return n; }); };
  const porCen = (c: Cen, k: "dividas" | "obra" | "custoMensal" | "meses", v: number | null) => { setSalvo(false); setAj((a) => { const x = { ...a[c] }; if (v == null) delete x[k]; else x[k] = v; const n = { ...a, [c]: x }; if (!Object.keys(x).length) delete n[c]; return n; }); };
  const min = Math.round((o.preco ?? (o.avaliacao ?? 0) * 0.3) || 1), teto = Math.max(o.avaliacao ?? 0, revenda ?? 0), max = Math.max(Math.round(teto), min + 1000);
  const salvar = () => acao.rodar(async () => {
    await api("PATCH", `/ofertas/${id}/analise`, { ajustes: aj, preco_m2: pm2 });
    if (lance && calc) await api("POST", `/ofertas/${id}/versoes`, { lance, dados: { preco_m2: pm2, revenda, ajustes: aj, premissas: p, retorno: [calc.fav.r.retorno, calc.desf.r.retorno], lanceMaximo: [calc.fav.r.lanceMaximo, calc.desf.r.lanceMaximo] } });
    setSalvo(true); await recarregar();
  });
  const confianca = !pm2 ? "Fraca: usa só a avaliação da fonte" : d.comparaveis.length >= 3 ? "Boa: preço apurado com 3 comparáveis ou mais" : "Média: preço informado com menos de 3 comparáveis";
  const linhaGeral = (rot: string, k: "comissao" | "itbi" | "registro" | "corretagem" | "imposto", ehPct: boolean, soma?: (c: Cen) => number) => (
    <tr><td>{rot}<span className="sub">{aj[k] != null ? <>Ajustado neste imóvel · <button type="button" className="link small" onClick={() => geral(k, null)}>voltar ao padrão</button></> : k === "itbi" && o.itbi_municipio != null ? `Alíquota de ${o.cidade}` : "Premissa padrão"}</span></td>
      <td className="num" colSpan={1}><Num aria-label={rot} className={aj[k] != null ? "mudado" : ""} pct={ehPct} disabled={!edita} valor={calc!.fav.k[k as keyof Custos]} onValor={(v) => geral(k, v)} /></td>
      {CEN.map((c) => <td key={c} className="num">{soma ? reais(soma(c)) : reais(calc![c].r[k as "registro"])}</td>)}</tr>);
  const linhaCen = (rot: string, k: "dividas" | "obra" | "custoMensal" | "meses", nota?: string) => (
    <tr><td>{rot}<span className="sub">{CEN.some((c) => aj[c]?.[k] != null) ? <>Ajustado neste imóvel · <button type="button" className="link small" onClick={() => CEN.forEach((c) => porCen(c, k, null))}>voltar ao padrão</button></> : nota ?? "Premissa padrão"}</span></td><td />
      {CEN.map((c) => <td key={c} className="num"><Num aria-label={`${rot}, ${NOME[c].toLowerCase()}`} className={aj[c]?.[k] != null ? "mudado" : ""} disabled={!edita} valor={calc![c].k[k]} onValor={(v) => porCen(c, k, v)} /></td>)}</tr>);
  return (
    <>
      <div><Link to={`/leiloes/${id}`} className="small">← Ficha do imóvel</Link><h1>Análise de margem</h1><p className="muted">{nomeOferta(o)}, {o.cidade}{o.dist_km != null ? ` · ${km(o.dist_km)}` : ""} · {m2(o.area)}</p></div>
      <Faixa d={d} recarregar={recarregar} />
      {aprovada && <p className="notice info">Análise aprovada em {data(d.analise.aprovado_em)}. Ela usa as premissas daquela data. {u.perfil !== "admin" && "Só o administrador muda os números."}</p>}
      {!calc ? <div className="card vazio"><b>Faltam dados para calcular</b><span>{!revenda ? "Informe a avaliação na ficha ou o preço de mercado por m² abaixo." : "Informe o lance que quer simular."}</span><label className="rotulo">Lance (R$)<Num valor={lance} onValor={setLance} /></label></div> : <>
        <section className="card"><div className="ch"><h2>Resultado</h2><Origem de="Calculado" /></div>
          <div className="form simula">
            <label>Lance simulado (R$)<Num valor={lance} onValor={setLance} /></label>
            <label><span className="row" style={{ justifyContent: "space-between" }}><span>{reais(min)}{o.etapa_preco && o.etapa_preco !== "unica" ? ` (${NOME_ETAPA[o.etapa_preco]})` : " (mínimo)"}</span><span>{reais(max)} ({teto === o.avaliacao ? "avaliação" : "revenda"})</span></span><input type="range" aria-label="Lance simulado" min={min} max={max} step={100} value={Math.min(max, Math.max(min, lance ?? min))} onChange={(e) => setLance(Number(e.target.value))} /></label>
          </div>
          <div className="tab-wrap"><table><thead><tr><th></th>{CEN.map((c) => <th key={c} className="num">{NOME[c]}</th>)}</tr></thead><tbody>
            <tr><td><b>Lance máximo</b><span className="sub">para render {pct(p.retornoMinimo)} no período</span></td>{CEN.map((c) => <td key={c} className="num"><b style={{ fontSize: 16 }}>{calc[c].r.lanceMaximo > 0 ? reais(calc[c].r.lanceMaximo) : "Nenhum lance atinge"}</b><span className={`sub ${lance! > calc[c].r.lanceMaximo ? "neg" : ""}`}>{lance! > calc[c].r.lanceMaximo ? "! o lance passa do limite" : `folga de ${reais(calc[c].r.lanceMaximo - lance!)}`}</span></td>)}</tr>
            <tr><td>Lucro</td>{CEN.map((c) => <td key={c} className={`num ${calc[c].r.lucro < 0 ? "neg" : ""}`}>{reais(calc[c].r.lucro)}</td>)}</tr>
            <tr><td>Retorno no período</td>{CEN.map((c) => <td key={c} className="num">{pct(calc[c].r.retorno)}<span className="sub">em {calc[c].k.meses} meses</span></td>)}</tr>
            <tr><td>Retorno ao ano<span className="sub">Selic de referência: {pct(p.selic)}</span></td>{CEN.map((c) => <td key={c} className="num">{pct(calc[c].r.retornoAno)}<span className="sub">{calc[c].r.retornoAno < p.selic ? "abaixo da Selic" : "acima da Selic"}</span></td>)}</tr>
          </tbody></table></div>
        </section>
        <div className="main-side">
          <section className="card flush"><div className="ch"><h2>Custos</h2></div><div className="tab-wrap"><table className="cen"><thead><tr><th>Item</th><th className="num">Regra</th>{CEN.map((c) => <th key={c} className="num">{NOME[c]}</th>)}</tr></thead><tbody>
            <tr><td>Lance</td><td /><td className="num">{reais(lance)}</td><td className="num">{reais(lance)}</td></tr>
            {linhaGeral("Comissão do leiloeiro (%)", "comissao", true)}{linhaGeral("ITBI (%)", "itbi", true)}{linhaGeral("Registro (R$)", "registro", false)}
            {linhaCen("Dívidas (R$)", "dividas", d.analise?.dividas != null ? "Apurado pela equipe" : "Premissa padrão")}{linhaCen("Desocupação e reforma (R$)", "obra")}{linhaCen("Custo mensal (R$)", "custoMensal")}{linhaCen("Prazo até a venda (meses)", "meses")}
            <tr><td><b>Total investido</b></td><td />{CEN.map((c) => <td key={c} className="num"><b>{reais(calc[c].r.investido)}</b></td>)}</tr>
            {linhaGeral("Corretagem na venda (%)", "corretagem", true, () => (revenda ?? 0) * calc.fav.k.corretagem)}{linhaGeral("Imposto sobre o ganho (%)", "imposto", true, (c) => calc[c].r.impostoGanho)}
          </tbody></table></div></section>
          <div className="col" style={{ gap: 16 }}>
            <section className="card"><div className="ch"><h2>O que mais pesa no lucro</h2></div><table><thead><tr><th>Se acontecer</th><th className="num">Fav.</th><th className="num">Desf.</th></tr></thead><tbody>{calc.fav.s.map((s) => <tr key={s.nome}><td>{s.nome}</td><td className="num">{reais(s.efeito)}</td><td className="num">{reais(calc.desf.s.find((x) => x.nome === s.nome)!.efeito)}</td></tr>)}</tbody></table></section>
            <section className="card"><div className="ch"><h2>Versões</h2></div>{d.versoes.length ? <ul className="lista">{d.versoes.map((v: any) => <li key={v.id}><span className="apurar"><b>{reais(v.lance)}</b><span>{v.dados.retorno ? `${pct(v.dados.retorno[0])} / ${pct(v.dados.retorno[1])}` : ""}</span></span><span className="apurar muted small"><span>{v.autor}, {dataHora(v.em)}</span>{edita && <button className="link small" onClick={() => { setAj(v.dados.ajustes ?? {}); setPm2(v.dados.preco_m2 ?? null); setLance(v.lance); setSalvo(false); }}>Carregar</button>}</span></li>)}</ul> : <p className="muted">Nenhuma versão salva.</p>}</section>
          </div>
        </div>
      </>}
      <section className="card" id="revenda"><div className="ch"><h2>Revenda</h2><Origem de="Equipe" /></div>
        <div className="form"><label>Preço de mercado por m² (R$)<Num valor={pm2} disabled={!edita} onValor={(v) => { setSalvo(false); setPm2(v); }} /></label><div className="rotulo">Preço de revenda<b style={{ fontSize: 17, lineHeight: "24px" }}>{reais(revenda)}</b></div><div className="rotulo">Confiança<span style={{ fontWeight: 400 }}>{confianca}</span></div>{med && edita && <div><button className="btn" onClick={() => { setSalvo(false); setPm2(Math.round(med)); }}>Usar mediana: {reais(med)}/m²</button></div>}</div>
        <Comparaveis d={d} id={id!} edita={edita} recarregar={recarregar} />
      </section>
      {edita && <div className="row" style={{ position: "sticky", bottom: 0, background: "var(--bg)", padding: "8px 0" }}><button className="btn primary" disabled={acao.enviando} onClick={salvar}>Salvar versão</button><span className="muted" role="status">{mudou ? "Há mudanças não salvas" : salvo ? "Versão salva" : ""}</span><Erro>{acao.erro}</Erro></div>}
    </>
  );
}

function Comparaveis({ d, id, edita, recarregar }: { d: any; id: string; edita: boolean; recarregar: () => void }) {
  const vazio = { endereco: "", area: null, preco: null, data: "", link: "" };
  const [f, setF] = useState<any>(vazio);
  const { erro, enviando, rodar } = useAcao();
  return (
    <div className="col" style={{ marginTop: 16 }}>
      <h2>Comparáveis ({d.comparaveis.length} de 3)</h2>
      {!!d.comparaveis.length && <div className="tab-wrap"><table><thead><tr><th>Endereço</th><th className="num">Área</th><th className="num">Preço</th><th className="num">Por m²</th><th>Data</th><th>Autor</th><th /></tr></thead><tbody>{d.comparaveis.map((c: any) => <tr key={c.id}><td>{c.link ? <a href={c.link} target="_blank" rel="noreferrer">{c.endereco} ↗</a> : c.endereco}</td><td className="num">{m2(c.area)}</td><td className="num">{reais(c.preco)}</td><td className="num">{reais(c.preco / c.area)}</td><td>{c.data ? data(c.data + "T12:00:00-03:00") : "Não informada"}</td><td>{c.autor}</td><td>{edita && <button className="link" onClick={() => rodar(async () => { await api("DELETE", `/ofertas/${id}/comparaveis/${c.id}`); recarregar(); })}>Excluir</button>}</td></tr>)}</tbody></table></div>}
      {edita && <form className="form" onSubmit={(e) => { e.preventDefault(); void rodar(async () => { await api("POST", `/ofertas/${id}/comparaveis`, { ...f, data: f.data || null }); setF(vazio); recarregar(); }); }}>
        <label>Endereço ou anúncio<input className="field" required value={f.endereco} onChange={(e) => setF({ ...f, endereco: e.target.value })} /></label><label>Área (m²)<Num required valor={f.area} onValor={(v) => setF({ ...f, area: v })} /></label><label>Preço (R$)<Num required valor={f.preco} onValor={(v) => setF({ ...f, preco: v })} /></label><label>Data<input className="field" type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} /></label><label>Link<input className="field" type="url" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></label><div><button className="btn" disabled={enviando}>Adicionar comparável</button></div>
      </form>}
      <Erro>{erro}</Erro>
    </div>
  );
}
