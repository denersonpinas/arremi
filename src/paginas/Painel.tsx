import { Link } from "react-router";
import { dataHora, relativo } from "../../shared/formato.ts";
import { FUNIL, type EtapaFunil } from "../../shared/tipos.ts";
import { useDados } from "../api.ts";
import { Dupla, Estado, Local, NOME_ETAPA, nomeOferta, pct, Prazo, reais, Selo, useUsuario, type Oferta } from "../ui.tsx";

export function Painel() {
  const u = useUsuario();
  const { dados: d, erro, carregando, recarregar } = useDados<any>("/painel");
  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const n = d.numeros;
  const Kpi = ({ v, r, nota, q }: { v: number; r: string; nota?: string; q: string }) => <Link className="kpi" to={`/leiloes?raio=${d.raio}&${q}`}><b>{v.toLocaleString("pt-BR")}</b>{r}{nota && <span className="muted small" style={{ display: "block" }}>{nota}</span>}</Link>;
  return (
    <>
      <div className="head"><h1>Painel</h1><span className="muted">Ofertas a até {d.raio} km de São Carlos</span></div>
      {!d.temPremissas && <p className="notice info">Os cálculos usam os valores do estudo, com meta de 20%. {u.perfil === "admin" ? <Link to="/admin/premissas">Revisar premissas</Link> : "Peça ao administrador para revisar as premissas."}</p>}
      {n.total === 0 && <div className="card vazio"><b>Ainda não há ofertas</b>{d.coletas.map((c: any) => <span key={c.nome}>{c.nome}: {c.ultima_boa ? `última coleta em ${dataHora(c.ultima_boa)}` : (c.mensagem ?? "nenhuma coleta feita")}</span>)}<Link className="btn" to="/admin/fontes">Abrir Fontes e coletas</Link></div>}
      <section className="card">
        <div className="ch"><h2>Precisa de você</h2><Link to="/funil">Ver funil</Link></div>
        {d.comigo.length ? <ul className="lista">{d.comigo.map((o: any) => (
          <li key={o.id} className="apurar"><span><Link className="ink" to={`/leiloes/${o.id}`}>{nomeOferta(o)}</Link> <span className="muted">{o.cidade} · {FUNIL[o.etapa as EtapaFunil]}</span></span>
            <span className="muted">{o.pendencias ? `${o.pendencias} ${o.pendencias === 1 ? "item" : "itens"} a apurar` : "tudo apurado"} · {o.prazo ? `prazo ${relativo(o.prazo + "T23:59:00-03:00")}` : "sem prazo"}</span></li>))}</ul>
          : <p className="muted">Nenhuma análise sob sua responsabilidade. Escolha uma oferta e defina você como responsável.</p>}
      </section>
      <div className="kpis">
        <Kpi v={n.vale} r="Valem analisar" nota={`de ${n.total.toLocaleString("pt-BR")} abertas`} q="selo=vale" />
        <Kpi v={n.novas} r="Novas desde ontem" q="novas=1" />
        <Kpi v={n.queda} r="Com queda de preço" nota="últimos 7 dias" q="queda=1" />
        <Kpi v={n.semana} r="Com data em 7 dias" q="dias=7" />
      </div>
      <section className="card flush">
        <div className="ch"><h2>Melhores ofertas</h2><Link to={`/leiloes?raio=${d.raio}&selo=vale&ordem=retorno`}>Ver todas</Link></div>
        {d.melhores.length ? <div className="tab-wrap"><table><thead><tr><th>Imóvel</th><th>Cidade</th><th>Próxima data</th><th className="num">Mínimo</th><th className="num">Desconto</th><th className="num">Retorno fav. / desf.</th><th>Selo</th></tr></thead>
          <tbody>{d.melhores.map((o: Oferta) => <tr key={o.id}><td><Link className="ink" to={`/leiloes/${o.id}`}>{nomeOferta(o)}</Link></td><td><Local o={o} /></td><td><Prazo quando={o.proxima_data} /></td><td className="num">{reais(o.preco)}</td><td className="num">{pct(o.desconto)}</td><td className="num"><Dupla a={o.ret_fav} b={o.ret_desf} f={pct} /></td><td><Selo {...o} /></td></tr>)}</tbody></table></div>
          : <p className="vazio">Nenhuma oferta da região atinge a meta hoje.</p>}
      </section>
      <div className="two">
        <section className="card"><div className="ch"><h2>Próximas datas do funil</h2><span className="muted small">14 dias</span></div>
          {d.datas.length ? <ul className="lista">{d.datas.map((o: any) => <li key={`${o.id}-${o.etapa_venda}`} className="apurar"><span><Link className="ink" to={`/leiloes/${o.id}`}>{nomeOferta(o)}</Link><span className="muted"> {o.cidade} · {NOME_ETAPA[o.etapa_venda]} · {reais(o.minimo)}</span></span><Prazo quando={o.data} /></li>)}</ul> : <p className="muted">Nenhum leilão das análises em andamento nos próximos 14 dias.</p>}
        </section>
        <section className="card"><div className="ch"><h2>Mudanças no que você acompanha</h2></div>
          {d.mudancas.length ? <ul className="lista">{d.mudancas.map((h: any) => <li key={h.id}><Link className="ink" to={`/leiloes/${h.oferta_id}`}>{nomeOferta(h)}</Link><br /><span className="muted">{h.campo}: {h.antigo ?? "não informado"} → {h.novo ?? "não informado"} · {relativo(h.em)}</span></li>)}</ul> : <p className="muted">Nada mudou nas ofertas do funil nos últimos 14 dias.</p>}
        </section>
      </div>
    </>
  );
}
