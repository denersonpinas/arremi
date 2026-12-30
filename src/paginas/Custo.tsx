import { useEffect, useState } from "react";
import { custoAquisicao, LIMITES, preencher, type CampoSimulacao, type Simulacao } from "../../shared/custo.ts";
import { api, useAcao } from "../api.ts";
import { Erro, Num, Origem, pct, reais, useUsuario } from "../ui.tsx";

type Mudancas = Partial<Simulacao>;

/** Custo de aquisição no formato da planilha da equipe. Guarda só o que foi mudado: o resto acompanha os dados do imóvel. */
export function Custo({ d, aoSalvar }: { d: any; aoSalvar: () => Promise<void> }) {
  const u = useUsuario(), edita = u.perfil !== "leitor", o = d.oferta;
  const salvas: Mudancas = d.analise?.simulacao ?? {}, carga = JSON.stringify(salvas);
  const [m, setM] = useState<Mudancas>(salvas);
  const [salvo, setSalvo] = useState(false);
  const acao = useAcao();
  useEffect(() => { setM(JSON.parse(carga)); }, [carga]);
  const { valores, origem } = preencher(o, d.analise, d.premissas);
  const s: Simulacao = { ...valores, ...m };
  const por = (k: CampoSimulacao, v: number | null) => { setSalvo(false); setM((x) => { const n = { ...x }; if (v == null) delete n[k]; else n[k] = v; return n; }); };
  const fora = (Object.keys(LIMITES) as CampoSimulacao[]).filter((k) => s[k] < LIMITES[k][0] || s[k] > LIMITES[k][1]);
  const mudou = JSON.stringify(Object.entries(m).sort()) !== JSON.stringify(Object.entries(salvas).sort());
  const salvar = () => acao.rodar(async () => { await api("PATCH", `/ofertas/${o.id}/analise`, { simulacao: m }); await aoSalvar(); setSalvo(true); });

  const price = custoAquisicao(s, "price"), sac = custoAquisicao(s, "sac"), financia = s.entrada < 1;
  const cols = financia ? [price, sac] : [price];
  type R = typeof price;
  const campo = (rot: string, k: CampoSimulacao, tipo: "pct" | "reais" | "meses" = "reais", valor?: number) => (
    <tr><td><label htmlFor={`c-${k}`}>{rot}{tipo === "pct" ? " (%)" : tipo === "meses" ? " (meses)" : " (R$)"}</label>
      <span className="sub">{m[k] != null ? <>Mudado por você · <button type="button" className="link small" disabled={!edita} onClick={() => por(k, null)}>voltar ao automático</button></> : origem[k]}</span></td>
      <td className="num"><Num id={`c-${k}`} className={fora.includes(k) ? "mudado" : ""} aria-invalid={fora.includes(k)} pct={tipo === "pct"} disabled={!edita} valor={s[k]} onValor={(v) => por(k, v)} /></td>
      <td className="num">{valor == null ? "" : reais(valor)}</td></tr>);
  const grupo = (nome: string, filhos: any) => <section className="card flush"><div className="ch"><h2>{nome}</h2></div><div className="tab-wrap"><table className="cen"><tbody>{filhos}</tbody></table></div></section>;
  const linha = (rot: string, f: (r: R) => number | null, forte = false, nota?: string) => (
    <tr><td>{forte ? <b>{rot}</b> : rot}{nota && <span className="sub">{nota}</span>}</td>{cols.map((r, i) => { const v = f(r); return <td key={i} className={`num ${v != null && v < 0 ? "neg" : ""}`}>{forte ? <b>{reais(v)}</b> : reais(v)}</td>; })}</tr>);

  return (
    <div className="main-side">
      <div className="col" style={{ gap: 16 }}>
        {grupo("Valores", <>{campo("Valor da arrematação", "compra")}{campo("Valor avaliado", "avaliacao")}{campo("Valor de venda", "venda")}<tr><td>Desconto</td><td /><td className="num">{pct(price.desconto)}</td></tr></>)}
        {grupo("Custos da arrematação", <>{campo("Comissão do leiloeiro", "comissao", "pct", price.comissao)}{campo("ITBI", "itbi", "pct", price.itbi)}{campo("Registro", "registro")}{campo("Advogado", "advogado")}</>)}
        {grupo("Financiamento", <>{campo("Entrada", "entrada", "pct", price.entrada)}<tr><td>Valor financiado</td><td className="num">{pct(1 - s.entrada)}</td><td className="num">{reais(price.financiado)}</td></tr>{financia && <>{campo("Juros ao ano", "juros", "pct")}{campo("Prazo do financiamento", "prazo", "meses")}</>}</>)}
        {grupo("Depois da posse", <>{campo("Reforma", "reforma")}{campo("IPTU e condomínio atrasados", "outros")}{campo("Prazo até a venda", "meses", "meses")}{campo("IPTU por mês", "iptuMes", "reais", price.iptu)}{campo("Condomínio por mês", "condominioMes", "reais", price.condominio)}</>)}
        {grupo("Venda", <>{campo("Comissão do corretor", "corretagem", "pct", price.corretor)}{campo("Imposto sobre o ganho", "imposto", "pct")}</>)}
      </div>
      <div className="col" style={{ gap: 16 }}>
        <section className="card flush"><div className="ch"><h2>Resultado</h2><Origem de="Calculado" /></div>
          {!s.compra || !s.venda ? <p className="muted" style={{ padding: 16 }}>Informe o valor da arrematação e o de venda para ver o resultado.</p> : fora.length ? <p className="neg" style={{ padding: 16 }}>Um dos campos está fora do limite aceito.</p> :
          <div className="tab-wrap"><table><thead><tr><th /> {financia ? <><th className="num">Price</th><th className="num">SAC</th></> : <th className="num">À vista</th>}</tr></thead><tbody>
            {linha(financia ? "Entrada" : "Valor da arrematação", (r) => r.entrada)}
            {linha("Custos da arrematação", (r) => r.arrematacao, false, "comissão, ITBI, registro e advogado")}
            {linha("Reforma e atrasados", (r) => r.extras)}
            {financia && linha("Parcelas até a venda", (r) => r.parcelas, false, `${s.meses} meses`)}
            {linha("IPTU e condomínio do período", (r) => r.iptu + r.condominio)}
            {linha("Custo total", (r) => r.custo, true, "o que sai do bolso até a venda")}
            {linha("Valor de venda", () => s.venda)}
            {linha("Comissão do corretor", (r) => -r.corretor)}
            {linha("Imposto sobre o ganho", (r) => -r.imposto)}
            {financia && linha("Saldo devedor", (r) => -r.saldo, false, "quitado na venda")}
            {linha("Valor real da venda", (r) => r.vendaReal, true)}
            {linha("Lucro líquido", (r) => r.lucro, true)}
            <tr><td><b>Lucro sobre o custo</b></td>{cols.map((r, i) => <td key={i} className={`num ${r.lucro < 0 ? "neg" : ""}`}><b>{pct(r.retorno)}</b></td>)}</tr>
          </tbody></table></div>}
        </section>
        {edita && <div className="row"><button className="btn primary" disabled={acao.enviando || !mudou || fora.length > 0} onClick={salvar}>Salvar simulação</button><span className="muted" role="status">{mudou ? "Há mudanças não salvas" : salvo ? "Simulação salva" : ""}</span></div>}
        <Erro>{acao.erro}</Erro>
        <p className="muted small">É uma simulação. O imposto considera todos os custos como dedutíveis, e a Receita não aceita todos eles, então o valor real pode ser maior.{financia ? " As parcelas não incluem TR, seguros nem tarifas do banco." : ""} Os números desta aba não mudam o selo nem o lance máximo, que seguem as premissas da equipe.</p>
      </div>
    </div>
  );
}
