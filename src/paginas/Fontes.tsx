import { useRef, useState } from "react";
import { Link } from "react-router";
import { dataHora, inteiro, km, relativo } from "../../shared/formato.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Erro, Estado, Num, pct, useUsuario } from "../ui.tsx";
import { EscolheCidade } from "./Leiloes.tsx";

const ESTADO: Record<string, [string, string]> = { ok: ["Em dia", "info"], rodando: ["Coletando", "info"], atrasada: ["! Atrasada", "warn"], erro: ["! Com erro", "warn"], recusada: ["! Acesso recusado", "warn"], desligada: ["Desligada", ""] };
const SITUACAO: Record<string, string> = { ok: "Concluída", rodando: "Em andamento", erro: "Com erro", recusada: "Recusada pela fonte" };

export function Fontes() {
  const u = useUsuario(), admin = u.perfil === "admin";
  const { dados: d, erro, carregando, recarregar } = useDados<any>("/fontes");
  const acao = useAcao();
  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const municipio = (c: number, m: object) => acao.rodar(async () => { await api("PATCH", `/municipios/${c}`, m); await recarregar(); });
  const parte = (a: number, b: number) => (b ? pct(a / b) : "–");
  return (
    <>
      <h1>Fontes e coletas</h1>
      <Erro>{acao.erro}</Erro>
      <section className="card flush"><div className="ch"><h2>Situação por fonte</h2></div><div className="tab-wrap"><table><thead><tr><th>Fonte</th><th>Estado</th><th>Última coleta boa</th><th className="num">Ofertas abertas</th><th>Uso permitido</th><th /></tr></thead><tbody>{d.fontes.map((f: any) => <tr key={f.id}>
        <td><a href={f.url} target="_blank" rel="noreferrer">{f.nome} ↗</a></td><td><span className={`tag ${ESTADO[f.estado][1]}`}>{ESTADO[f.estado][0]}</span>{f.ativa && f.estado !== "ok" && f.ultima?.mensagem && <span className="sub">{f.ultima.mensagem}</span>}</td><td>{f.ultima_boa ? <>{dataHora(f.ultima_boa)}<span className="sub">{relativo(f.ultima_boa)}</span></> : f.id === "uniao" ? "Sem coleta" : "Nenhuma"}</td><td className="num">{inteiro(f.ativos)}</td><td style={{ minWidth: 220 }}>{f.regra_uso}</td>
        <td>{admin && f.id !== "uniao" && <div className="row" style={{ flexWrap: "nowrap" }}>{f.id === "pncp" && f.ativa && <button className="btn" disabled={acao.enviando} onClick={() => acao.rodar(async () => { try { await api("POST", "/fontes/pncp/coletar", {}); } finally { await recarregar(); } })}>{acao.enviando ? "Coletando…" : "Coletar agora"}</button>}<button className="btn" disabled={acao.enviando} onClick={() => acao.rodar(async () => { await api("PATCH", `/fontes/${f.id}`, { ativa: !f.ativa }); await recarregar(); })}>{f.ativa ? "Desligar" : "Ligar"}</button></div>}</td></tr>)}</tbody></table></div></section>
      {admin && <EnvioCaixa aoGravar={recarregar} />}
      <section className="card flush"><div className="ch"><h2>Qualidade dos dados</h2></div><div className="tab-wrap"><table><thead><tr><th>Fonte</th><th className="num">Abertas</th><th className="num">Com data</th><th className="num">Com área</th><th className="num">Com CEP</th><th className="num">2º leilão lido</th></tr></thead><tbody>{d.qualidade.map((q: any) => <tr key={q.nome}><td>{q.nome}</td><td className="num">{inteiro(q.total)}</td><td className="num">{parte(q.com_data, q.total)}</td><td className="num">{parte(q.com_area, q.total)}</td><td className="num">{parte(q.com_cep, q.total)}</td><td className="num">{q.sfi ? `${q.com_segundo} de ${inteiro(q.sfi)}` : "Não se aplica"}</td></tr>)}</tbody></table></div></section>
      <section className="card flush"><div className="ch"><h2>Cidades monitoradas</h2><span className="muted small">Até {d.raio} km de São Carlos, mais as incluídas à parte</span></div>
        {admin && <div className="filters" style={{ padding: "0 12px 12px", maxWidth: 320 }}><EscolheCidade codigo={null} padrao="Nome da cidade" rotulo="Monitorar outra cidade" mudar={(c) => c && municipio(c, { monitorado: true })} /></div>}
        <div className="tab-wrap scroll"><table><thead><tr><th>Cidade</th><th className="num">Distância</th><th className="num">População</th><th className="num">Abertas</th><th className="num">Valem analisar</th><th className="num">2º leilão a ler</th><th className="num">ITBI (%)</th><th /></tr></thead><tbody>{d.cidades.map((c: any) => <tr key={c.codigo}><td><Link className="ink" to={`/leiloes?cidade=${c.codigo}`}>{c.nome}</Link>{c.uf !== "SP" && `, ${c.uf}`}</td><td className="num">{km(c.dist_km)}</td><td className="num">{inteiro(c.populacao)}</td><td className="num">{c.abertas}</td><td className="num">{c.vale}</td><td className="num">{c.sem_segundo ? <Link to={`/leiloes?cidade=${c.codigo}&falta=segundo`}>{c.sem_segundo}</Link> : 0}</td><td className="num">{admin ? <Itbi valor={c.itbi} salvar={(v) => municipio(c.codigo, { itbi: v })} nome={c.nome} /> : c.itbi != null ? pct(c.itbi) : "Padrão"}</td><td>{admin && c.monitorado && <button className="link" onClick={() => municipio(c.codigo, { monitorado: false })}>Retirar</button>}</td></tr>)}</tbody></table></div></section>
      <section className="card flush"><div className="ch"><h2>Execuções</h2></div>{d.coletas.length ? <div className="tab-wrap"><table><thead><tr><th>Início</th><th>Fonte</th><th>Origem</th><th>Situação</th><th className="num">Duração</th><th className="num">Lidos</th><th className="num">Novos</th><th className="num">Alterados</th><th className="num">Encerrados</th></tr></thead><tbody>{d.coletas.map((c: any) => <tr key={c.id}><td className="nowrap">{dataHora(c.inicio)}</td><td>{c.nome}<span className="sub">{c.escopo}</span></td><td>{c.origem}</td><td>{SITUACAO[c.situacao]}<span className="sub">{c.mensagem}</span></td><td className="num">{c.fim ? `${Math.max(1, Math.round((+new Date(c.fim) - +new Date(c.inicio)) / 1000))} s` : "–"}</td><td className="num">{inteiro(c.lidos)}</td><td className="num">{inteiro(c.novos)}</td><td className="num">{inteiro(c.alterados)}</td><td className="num">{inteiro(c.encerrados)}</td></tr>)}</tbody></table></div> : <p className="vazio">Nenhuma coleta feita.</p>}</section>
    </>
  );
}

function Itbi({ valor, salvar, nome }: { valor: number | null; salvar: (v: number | null) => void; nome: string }) {
  const [v, setV] = useState(valor);
  return <span onBlur={() => { if (v !== valor) salvar(v); }}><Num pct style={{ width: 80, textAlign: "right" }} aria-label={`ITBI de ${nome}`} placeholder="Padrão" valor={v} onValor={setV} /></span>;
}

function EnvioCaixa({ aoGravar }: { aoGravar: () => void }) {
  const [arq, setArq] = useState<File | null>(null);
  const [p, setP] = useState<any>(null);
  const [ok, setOk] = useState<any>(null);
  const campo = useRef<HTMLInputElement>(null);
  const { erro, enviando, rodar } = useAcao();
  const limpar = () => { setArq(null); setP(null); if (campo.current) campo.current.value = ""; };
  return (
    <section className="card"><div className="ch"><h2>Enviar lista da Caixa</h2></div>
      <div className="col"><p>O site da Caixa bloqueia a coleta automática. <a href="https://venda-imoveis.caixa.gov.br/sistema/download-lista.asp" target="_blank" rel="noreferrer">Baixe a lista do estado ↗</a> no navegador e envie o arquivo aqui, sem abrir no Excel. Nada é gravado antes da sua conferência.</p>
        <div className="row"><input ref={campo} type="file" accept=".csv,text/csv" aria-label="Arquivo CSV da Caixa" onChange={(e) => { const f = e.target.files?.[0] ?? null; setArq(f); setP(null); setOk(null); if (f) void rodar(async () => setP(await api("POST", "/fontes/caixa/previa", f))); }} />{enviando && <span role="status">Processando…</span>}</div>
        <Erro>{erro}</Erro>
        {ok && <p className="notice info" role="status">Lista gravada: {inteiro(ok.novos)} novos, {inteiro(ok.alterados)} alterados e {inteiro(ok.encerrados)} encerrados.</p>}
        {p && <div className="col"><p><b>{p.ufs.join(", ")}</b>, lista gerada em {p.geradoEm ? p.geradoEm.split("-").reverse().join("/") : "data não informada"}, com {inteiro(p.total)} imóveis.</p>
          <div className="kpis">{[["Novos", p.novos], ["Alterados", p.alterados], ["Com queda de preço", p.quedasDePreco], ["Que serão encerrados", p.encerrados]].map(([r, v]) => <div key={r} className="kpi" style={{ cursor: "default" }}><b>{inteiro(v)}</b>{r}</div>)}</div>
          {!!p.exemplos.length && <ul className="lista">{p.exemplos.map((e: any, i: number) => <li key={i}>{e.texto}<span className="muted"> · {e.campo}: {e.antigo} → {e.novo}</span></li>)}</ul>}
          {p.semMunicipio > 0 && <p className="notice">{inteiro(p.semMunicipio)} imóveis têm cidade que não consta no cadastro do IBGE. Eles entram sem distância.</p>}
          {p.bloqueio ? <Erro>{p.bloqueio}</Erro> : <div className="row"><button className="btn primary" disabled={enviando} onClick={() => rodar(async () => { setOk(await api("POST", "/fontes/caixa/gravar", arq)); limpar(); aoGravar(); })}>Gravar lista</button><button className="btn" onClick={limpar}>Cancelar</button></div>}</div>}
      </div></section>
  );
}
