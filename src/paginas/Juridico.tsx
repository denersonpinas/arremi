import { useEffect, useRef, useState } from "react";
import { data, dataHora } from "../../shared/formato.ts";
import { formatarDocumento, formatarProcesso, ONUS, SITUACOES_VERIFICACAO, tribunalAtende, VERIFICACOES, type Ato, type ItemVerificacao, type LeituraMatricula } from "../../shared/juridico.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Erro, Estado, Matricula, Num, Origem, reais, useUsuario } from "../ui.tsx";

type Processo = { numero: string; tribunal: string; orgao: string; classe: string; ultima: string; publicacoes: number; polo: string | null; citaCaixa: boolean; citaCidade: boolean; link: string | null };
type Consulta = { tipo: "nome" | "processo"; termo: string; situacao: "ok" | "erro"; mensagem: string | null; em: string; resultado: { publicacoes: number; lidas: number; processos: Processo[] } | null };
type Verificacao = { item: ItemVerificacao; situacao: keyof typeof SITUACOES_VERIFICACAO; valor: number | null; nota: string | null; em: string; autor: string };
type Dados = {
  matricula: { situacao: "lendo" | "ok" | "erro"; etapa: string | null; origem: "caixa" | "envio"; mensagem: string | null; paginas: number | null; confianca: number | null; em: string; autor: string | null } | null;
  leitura: LeituraMatricula | null; consultas: Consulta[]; verificacoes: Verificacao[];
};

/** Pesquisa jurídica do imóvel. Regra da tela: o que não foi consultado aparece como não consultado, nunca como limpo. */
export function Juridico({ o, dividas, aoMudar }: { o: any; dividas: number | null; aoMudar: () => void }) {
  const u = useUsuario(), edita = u.perfil !== "leitor";
  const { dados: d, erro, carregando, recarregar } = useDados<Dados>(`/ofertas/${o.id}/juridico`);
  const acao = useAcao();
  const pediu = useRef(false), arquivo = useRef<HTMLInputElement>(null);
  const m = d?.matricula, lendo = m?.situacao === "lendo";
  const pesquisar = (pdf?: File) => acao.rodar(async () => { await api("POST", `/ofertas/${o.id}/juridico/pesquisar`, pdf); await recarregar(); });
  // Na primeira visita a pesquisa começa sozinha. Depois fica guardada, e só roda de novo se alguém pedir.
  useEffect(() => { if (d && !d.matricula && edita && o.fonte === "caixa" && !pediu.current) { pediu.current = true; void pesquisar(); } }, [d]);
  useEffect(() => { if (!lendo) return; const t = setInterval(() => void recarregar(), 2000); return () => clearInterval(t); }, [lendo]);
  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const l = d.leitura;
  return (
    <div className="col" style={{ gap: 16 }}>
      <section className="card"><div className="ch"><h2>Pesquisa automática</h2>{edita && <span className="row">
        {m && !lendo && o.fonte === "caixa" && <button className="btn" disabled={acao.enviando} onClick={() => void pesquisar()}>Pesquisar de novo</button>}
        {!lendo && <button className="btn" disabled={acao.enviando} onClick={() => arquivo.current?.click()}>Enviar PDF da matrícula</button>}
        <input ref={arquivo} type="file" accept="application/pdf,.pdf" hidden aria-label="PDF da matrícula" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void pesquisar(f); }} /></span>}</div>
        <Erro>{acao.erro}</Erro>
        {lendo && <p role="status"><b>{m.etapa ?? "Pesquisando"}…</b><span className="muted" style={{ display: "block" }}>Leva menos de um minuto na maioria dos imóveis. Você pode sair desta aba, a pesquisa continua.</span></p>}
        {m?.situacao === "erro" && (o.fonte === "caixa" && m.origem === "caixa" && /403/.test(m.mensagem ?? "") ? <div className="notice"><b>O site da Caixa recusou o pedido do nosso servidor na internet (erro 403).</b> No seu navegador o arquivo costuma abrir normalmente. Faça assim:<ol style={{ margin: "8px 0 0", paddingLeft: 20 }}><li><Matricula o={o} classe="">Abra a matrícula no site da Caixa ↗</Matricula> e salve o PDF.</li>{edita && <li>Clique em <b>Enviar PDF da matrícula</b>, aqui em cima. A leitura e a pesquisa continuam sozinhas.</li>}</ol></div> : <p className="notice">{m.mensagem}</p>)}
        {!m && <p className="muted">{o.fonte === "caixa" ? "Ninguém pesquisou este imóvel ainda." : o.fonte === "pncp" ? "O PNCP não separa a matrícula. Baixe o PDF dos anexos do edital e envie aqui." : <>{o.matricula_url ? <Matricula o={o} classe="">Baixe a matrícula em PDF ↗</Matricula> : <a href={o.link} target="_blank" rel="noreferrer">Procure a matrícula no anúncio ↗</a>} e envie aqui para a ferramenta ler.</>}</p>}
        {l && <p className="muted">Matrícula {m!.origem === "envio" ? "enviada pela equipe" : "do site da Caixa"}, {m!.paginas} páginas, lida em {dataHora(m!.em)}{m!.autor ? ` a pedido de ${m!.autor}` : ""}. A leitura é feita sobre a imagem do documento e pode errar: confira no <Matricula o={o} classe="">PDF ↗</Matricula> antes de decidir.</p>}
      </section>
      {l && <Resumo l={l} consultas={d.consultas} uf={o.uf} />}
      {l && <Onus l={l} />}
      {l && <Processos l={l} consultas={d.consultas} uf={o.uf} />}
      <Debitos o={o} d={d} edita={edita} dividas={dividas} recarregar={recarregar} aoMudar={aoMudar} />
      {l && <Atos l={l} />}
    </div>
  );
}

const vigentes = (l: LeituraMatricula) => l.atos.filter((a) => a.onus && a.situacao !== "baixado");

/** Processo citado na matrícula, que cita a Caixa ou a cidade, ou que corre no estado do imóvel. O resto pode ser outra pessoa de mesmo nome. */
const provavel = (c: Consulta, p: Processo, uf: string) => c.tipo === "processo" || p.citaCaixa || p.citaCidade || tribunalAtende(p.tribunal, uf);
const numeros = (cs: Consulta[], f: (c: Consulta, p: Processo) => boolean) => new Set(cs.flatMap((c) => c.resultado?.processos.filter((p) => f(c, p)).map((p) => p.numero) ?? []));

function Resumo({ l, consultas, uf }: { l: LeituraMatricula; consultas: Consulta[]; uf: string }) {
  const v = vigentes(l), falhou = consultas.some((c) => c.situacao === "erro");
  const perto = numeros(consultas, (c, p) => provavel(c, p, uf)), processos = numeros(consultas, () => true).size, longe = processos - perto.size;
  const L = ({ t, children }: { t: string; children: any }) => <><dt>{t}</dt><dd>{children ?? <span className="muted">Não reconhecido na leitura</span>}</dd></>;
  return (
    <section className="card"><div className="ch"><h2>O que a matrícula diz</h2><Origem de="Calculado" /></div>
      {l.falhas.length > 0 && <div className="notice" style={{ marginBottom: 12 }}><b>Leitura incompleta.</b> {l.falhas.join(" ")}</div>}
      <dl>
        <L t="Ônus em aberto">{!l.atos.length ? <b>Não foi possível verificar</b> : v.length ? <span className="tag warn">! {v.length} {v.length > 1 ? "encontrados" : "encontrado"}</span> : "Nenhum reconhecido. Confira no PDF."}</L>
        <L t="Processos no diário">{!consultas.length ? <b>Não pesquisado: nome do devedor não reconhecido</b> : falhou && !processos ? <b>A consulta falhou</b> : processos ? `${perto.size} para conferir${longe ? ` e ${longe} com o mesmo nome em outros tribunais` : ""}${falhou ? " (uma consulta falhou)" : ""}` : `Nenhuma publicação encontrada${falhou ? " (uma consulta falhou)" : ""}`}</L>
        <L t="Matrícula">{l.matricula}</L>
        <L t="Inscrição na prefeitura">{l.inscricao && <><span className="mono">{l.inscricao}</span>{l.inscricaoParcial ? " (da área maior, não da unidade)" : ""}</>}</L>
        <L t="Propriedade">{l.consolidada ? "Consolidada em nome do credor" : null}</L>
        <L t="Data mais recente no documento">{l.certidao && data(l.certidao + "T12:00:00-03:00")}</L>
      </dl>
      {l.pessoas.length > 0 && <><h3 style={{ margin: "16px 0 4px" }}>Pessoas citadas</h3><ul className="lista">{[...l.pessoas].sort((a, b) => +b.devedor - +a.devedor).map((p) => <li key={p.documento} className="apurar"><span>{p.nome}<span className="sub">{p.documento.length === 11 ? "CPF" : "CNPJ"} <span className="mono">{formatarDocumento(p.documento)}</span></span></span>{p.devedor && <span className="tag">Antigo dono ou devedor</span>}</li>)}</ul></>}
    </section>
  );
}

const nomeAto = (a: Ato) => `${a.sigla}.${a.numero}`;
function Onus({ l }: { l: LeituraMatricula }) {
  const todos = l.atos.filter((a) => a.onus), ordem = { vigente: 0, conferir: 1, baixado: 2 };
  if (!todos.length) return null;
  return (
    <section className="card"><div className="ch"><h2>Ônus e restrições</h2><Origem de="Calculado" /></div>
      <ul className="lista">{[...todos].sort((a, b) => ordem[a.situacao!] - ordem[b.situacao!]).map((a) => (
        <li key={a.numero}><div className="row" style={{ justifyContent: "space-between" }}><b>{ONUS[a.onus!]}{a.valor ? `, ${reais(a.valor)}` : ""}</b>{a.situacao === "baixado" ? <span className="tag">Encerrado</span> : <span className="tag warn">! {a.situacao === "vigente" ? "Em aberto" : "Conferir baixa"}</span>}</div>
          <span className="sub">{nomeAto(a)}{a.data ? `, ${data(a.data + "T12:00:00-03:00")}` : ""}, página {a.pagina}. {a.porque ?? (a.situacao === "vigente" ? "Nenhum cancelamento reconhecido." : "")}</span>
          <details><summary>Ver o trecho lido</summary><p className="trecho">{a.texto}</p></details></li>))}</ul>
    </section>
  );
}

const POLO: Record<string, string> = { A: "ativo (autor)", P: "passivo (réu)" };
function ListaProcessos({ ps }: { ps: Processo[] }) {
  return <ul className="lista">{ps.map((p) => <li key={p.numero}><div className="row" style={{ justifyContent: "space-between" }}><span className="mono">{formatarProcesso(p.numero)}</span><span className="row">{p.citaCaixa && <span className="tag warn">Cita a Caixa</span>}{p.citaCidade && <span className="tag">Cita a cidade do imóvel</span>}</span></div>
    <span className="sub">{[p.tribunal, p.classe, p.orgao].filter(Boolean).join(" · ")}</span><span className="sub">{p.polo && POLO[p.polo] ? `Parte no polo ${POLO[p.polo]}. ` : ""}Última publicação em {data(p.ultima + "T12:00:00-03:00")}.{p.link && <> <a href={p.link} target="_blank" rel="noreferrer">Abrir no tribunal ↗</a></>}</span></li>)}</ul>;
}
function Processos({ l, consultas, uf }: { l: LeituraMatricula; consultas: Consulta[]; uf: string }) {
  return (
    <section className="card"><div className="ch"><h2>Processos na Justiça</h2><Origem de="Fonte" /></div>
      <p className="muted">Fonte: <a href="https://comunica.pje.jus.br/" target="_blank" rel="noreferrer">Diário de Justiça Eletrônico Nacional ↗</a>, do CNJ. Mostra processos que tiveram publicação no diário. Pode haver processo sem publicação e pessoa com o mesmo nome.</p>
      {!consultas.length && <p className="notice" style={{ marginTop: 8 }}>Nada foi pesquisado, porque a leitura não reconheceu com segurança o nome do devedor nem um número de processo.</p>}
      {consultas.map((c) => <div key={c.tipo + c.termo} style={{ marginTop: 16 }}>
        <h3>{c.tipo === "nome" ? c.termo : <>Processo citado na matrícula: <span className="mono">{formatarProcesso(c.termo)}</span></>}</h3>
        {c.situacao === "erro" ? <p className="notice">Não consultado. {c.mensagem} Use “Pesquisar de novo”.</p>
          : !c.resultado!.processos.length ? <p className="muted">Nenhuma publicação encontrada em {dataHora(c.em)}. Isso não prova que não há processo. Confira também se o nome foi lido certo.</p>
          : <><p className="muted small">Consultado em {dataHora(c.em)}.{c.resultado!.publicacoes > 100 ? ` O diário tem ${c.resultado!.publicacoes} publicações para esta busca e a ferramenta leu as 100 mais recentes.` : ""}</p>
            <ListaProcessos ps={c.resultado!.processos.filter((p) => provavel(c, p, uf))} />
            {c.resultado!.processos.some((p) => !provavel(c, p, uf)) && <details><summary>{c.resultado!.processos.filter((p) => !provavel(c, p, uf)).length} em outros tribunais, que podem ser de outra pessoa com o mesmo nome</summary><ListaProcessos ps={c.resultado!.processos.filter((p) => !provavel(c, p, uf))} /></details>}</>}
      </div>)}
      {l.pessoas.some((p) => p.devedor) && <p className="muted small" style={{ marginTop: 12 }}>A busca por CPF precisa ser feita à mão, no site do tribunal. Os links estão em Débitos e certidões.</p>}
    </section>
  );
}

function Debitos({ o, d, edita, dividas, recarregar, aoMudar }: { o: any; d: Dados; edita: boolean; dividas: number | null; recarregar: () => Promise<void>; aoMudar: () => void }) {
  const itens = (Object.keys(VERIFICACOES) as ItemVerificacao[]).filter((k) => !("soUf" in VERIFICACOES[k]) || (VERIFICACOES[k] as any).soUf === o.uf);
  const feitas = new Map(d.verificacoes.map((v) => [v.item, v]));
  const comValor = itens.filter((k) => VERIFICACOES[k].valor), faltam = comValor.filter((k) => !feitas.has(k) || (feitas.get(k)!.situacao === "debito" && feitas.get(k)!.valor == null));
  const soma = comValor.reduce((s, k) => s + (feitas.get(k)?.valor ?? 0), 0);
  const acao = useAcao();
  return (
    <section className="card"><div className="ch"><h2>Débitos e certidões</h2><Origem de="Equipe" /></div>
      <p className="muted">Estas fontes pedem captcha, senha ou pedido direto, então a consulta é feita por você e anotada aqui. {o.regra_dividas ? <>Regra desta venda: {o.regra_dividas}</> : "Quem paga cada dívida depende da modalidade: confira na página do imóvel e no edital."}</p>
      <ul className="lista" style={{ marginTop: 12 }}>{itens.map((k) => <Item key={k} k={k} o={o} v={feitas.get(k)} inscricao={d.leitura?.inscricao ?? null} edita={edita} recarregar={recarregar} />)}</ul>
      <div className="row total-debitos" style={{ justifyContent: "space-between" }}><span><b>Débitos anotados: {reais(soma)}</b><span className="sub">{faltam.length ? `Total incompleto. Falta consultar: ${faltam.map((k) => VERIFICACOES[k].nome).join("; ")}. Até lá, o cálculo do lance fica com a reserva atual para dívidas.` : "Todas as consultas de valor foram feitas."}</span></span>
        {edita && !faltam.length && dividas !== soma && <button className="btn" disabled={acao.enviando} onClick={() => void acao.rodar(async () => { await api("PATCH", `/ofertas/${o.id}/analise`, { dividas: soma }); aoMudar(); })}>Usar {reais(soma)} no cálculo do lance</button>}</div>
      <Erro>{acao.erro}</Erro>
    </section>
  );
}

function Item({ k, o, v, inscricao, edita, recarregar }: { k: ItemVerificacao; o: any; v?: Verificacao; inscricao: string | null; edita: boolean; recarregar: () => Promise<void> }) {
  const def = VERIFICACOES[k], acao = useAcao();
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState<{ situacao: string; valor: number | null; nota: string }>({ situacao: "", valor: null, nota: "" });
  const abrir = () => { setF({ situacao: v?.situacao ?? "", valor: v?.valor ?? null, nota: v?.nota ?? "" }); setAberto(true); };
  const link = k === "iptu" ? `https://www.google.com/search?${new URLSearchParams({ q: `prefeitura ${o.cidade} ${o.uf} consulta débitos IPTU certidão` })}` : "link" in def ? def.link : null;
  return (
    <li><div className="row" style={{ justifyContent: "space-between", alignItems: "flex-start" }}>
      <span style={{ flex: "1 1 260px" }}><b>{def.nome}</b><span className="sub">{def.como}{k === "iptu" && inscricao ? <> Inscrição lida: <span className="mono">{inscricao}</span>.</> : null}{link && <> <a href={link} target="_blank" rel="noreferrer">{k === "iptu" ? "Procurar o site da prefeitura" : "Abrir a consulta"} ↗</a></>}</span>
        {v && <span className="sub">{SITUACOES_VERIFICACAO[v.situacao]}, por {v.autor} em {data(v.em)}.{v.nota ? ` ${v.nota}` : ""}</span>}</span>
      <span className="row">{!v ? <span className="tag">Não consultado</span> : v.situacao === "debito" ? <span className="tag warn">! {v.valor != null ? reais(v.valor) : "Há registro"}</span> : <span className="tag">{v.situacao === "na" ? "Não se aplica" : "Nada encontrado"}</span>}
        {edita && !aberto && <button className="btn" onClick={abrir} aria-label={`Anotar ${def.nome}`}>{v ? "Mudar" : "Anotar"}</button>}</span></div>
      {aberto && <form className="form" style={{ marginTop: 8 }} onSubmit={(e) => { e.preventDefault(); void acao.rodar(async () => { await api("PUT", `/ofertas/${o.id}/juridico/verificacoes/${k}`, { situacao: f.situacao || null, valor: f.valor, nota: f.nota }); await recarregar(); setAberto(false); }); }}>
        <label>Resultado<select className="field" autoFocus value={f.situacao} onChange={(e) => setF({ ...f, situacao: e.target.value })}><option value="">Não consultado</option>{Object.entries(SITUACOES_VERIFICACAO).map(([s, n]) => <option key={s} value={s}>{n}</option>)}</select></label>
        {def.valor && f.situacao === "debito" && <label>Valor (R$)<Num valor={f.valor} onValor={(valor) => setF({ ...f, valor })} /></label>}
        {f.situacao && <label className="larga">Observação<input className="field" maxLength={1000} value={f.nota} onChange={(e) => setF({ ...f, nota: e.target.value })} placeholder="Número da certidão, parcelas, com quem falou" /></label>}
        <div className="larga row"><button className="btn primary" disabled={acao.enviando}>Salvar</button><button type="button" className="btn" onClick={() => setAberto(false)}>Cancelar</button></div><Erro>{acao.erro}</Erro></form>}
    </li>
  );
}

function Atos({ l }: { l: LeituraMatricula }) {
  if (!l.atos.length) return null;
  return (
    <section className="card"><div className="ch"><h2>Histórico da matrícula</h2><Origem de="Calculado" /></div>
      <ul className="lista">{l.atos.map((a) => <li key={a.numero}><details><summary><b>{nomeAto(a)}</b> {a.titulo}{a.data ? `, ${data(a.data + "T12:00:00-03:00")}` : ""}</summary><p className="trecho">{a.texto}</p></details></li>)}</ul>
    </section>
  );
}
