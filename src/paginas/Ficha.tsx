import { useState, type ReactNode } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { data, dataHora, inteiro, km, m2, NAO_INFORMADO, numero, relativo, titulo } from "../../shared/formato.ts";
import { FUNIL, type EtapaVenda } from "../../shared/tipos.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Dupla, Erro, Estado, Foto, Janela, Matricula, MoverEtapa, NOME_ETAPA, nomeOferta, Num, Origem, Parcial, pct, Prazo, reais, Selo, useUsuario } from "../ui.tsx";
import { Custo } from "./Custo.tsx";
import { Juridico } from "./Juridico.tsx";
import { EscolheCidade } from "./Leiloes.tsx";

export function Faixa({ d, recarregar, children }: { d: any; recarregar: () => void; children?: ReactNode }) {
  const o = d.oferta, a = d.analise;
  return (
    <div className="faixa">
      <div><Selo {...o} /></div>
      <div className="n"><span>Mínimo{o.etapa_preco && o.etapa_preco !== "unica" ? ` no ${NOME_ETAPA[o.etapa_preco]}` : ""}</span><b>{reais(o.preco)}</b></div>
      <div className="n"><span>Retorno fav. / desf.</span><b><Dupla a={o.ret_fav} b={o.ret_desf} f={pct} /></b></div>
      <div className="n"><span>{a?.lance_aprovado ? "Lance máximo aprovado" : "Lance máximo fav. / desf."}</span><b>{a?.lance_aprovado ? reais(a.lance_aprovado) : <Dupla a={o.lance_fav} b={o.lance_desf} f={reais} />}</b></div>
      <div><Prazo quando={o.proxima_data} /></div>
      <div className="row" style={{ marginLeft: "auto" }}>{children}<MoverEtapa id={o.id} atual={a?.etapa ?? null} sugerido={o.lance_desf} aprovado={a?.lance_aprovado} aoMover={recarregar} /></div>
    </div>
  );
}

const ORIGEM: Record<string, string> = { caixa: "da Caixa", pncp: "do PNCP", judiciais: "do leilão", comprei: "do Comprei" };
const JUDICIAIS = ["judiciais", "comprei"];

export function Ficha() {
  const { id } = useParams();
  const u = useUsuario();
  const { dados: d, erro, carregando, recarregar } = useDados<any>(`/ofertas/${id}`);
  const [detalhe, setDetalhe] = useState(false);
  const [busca, setBusca] = useSearchParams();
  const aba = ["juridico", "custo"].find((x) => x === busca.get("aba")) ?? "";
  const acao = useAcao();
  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const o = d.oferta, a = d.analise ?? {}, edita = u.perfil !== "leitor";
  const salvar = (campos: object) => acao.rodar(async () => { await api("PATCH", `/ofertas/${id}/analise`, campos); await recarregar(); });
  const falta2 = o.modalidade === "Leilão SFI" && !d.etapas.some((e: EtapaVenda) => e.tipo === "2");
  const L = ({ t, children }: { t: string; children: ReactNode }) => <><dt>{t}</dt><dd>{children ?? <span className="muted">{NAO_INFORMADO}</span>}</dd></>;
  const Lista = ({ m }: { m: number }) => <span className="tag">{m} de 3</span>;
  return (
    <>
      <div className="head">
        <div><Link to="/leiloes" className="small">← Leilões</Link><h1>{nomeOferta(o)}</h1><p className="muted">{titulo(o.endereco) || "Endereço no edital"} · {o.cidade}, {o.uf}{o.local_confirmado ? "" : " (cidade do órgão, local a confirmar)"}</p></div>
        <div className="row"><Matricula o={o} classe="btn">Abrir matrícula (PDF) ↗</Matricula><a className="btn" href={o.link} target="_blank" rel="noreferrer">Abrir página {ORIGEM[o.fonte] ?? "da fonte"} ↗</a></div>
      </div>
      {!o.ativa && <p className="notice">Esta oferta saiu da lista em {data(o.encerrada_em)}. O último preço visto foi {reais(o.preco_lista ?? o.preco)}. A fonte não informa o valor de venda.</p>}
      <Faixa d={d} recarregar={recarregar}><Link className="btn primary" to={`/leiloes/${id}/analise`}>Analisar margem</Link></Faixa>
      <p className="muted" style={{ marginTop: -8 }}>{o.motivo}{o.fraca && o.revenda ? " Estimativa fraca: a revenda usa só a avaliação da fonte, sem preço de mercado apurado." : ""}</p>
      {o.parcial && <p className="notice"><b>! A venda não é do imóvel inteiro: {o.parcial.charAt(0).toLowerCase() + o.parcial.slice(1)}.</b> {/^Direitos/.test(o.parcial) ? "Quem compra direitos pode assumir o saldo do contrato e ainda não vira dono no cartório." : "Quem compra uma parte divide a propriedade com outros donos e costuma ter dificuldade para revender."} Confira no edital antes de usar os números abaixo.</p>}
      {o.aviso && o.ativa && <p className="notice info">{o.aviso}</p>}
      {!!d.repetidas?.length && <p className="notice info">A mesma matrícula aparece em {d.repetidas.map((x: any, i: number) => <span key={x.id}>{i ? ", " : ""}<Link to={`/leiloes/${x.id}`}>{x.fonte}, {reais(x.preco)}</Link></span>)}. Compare antes de decidir.</p>}
      {falta2 && o.ativa && <div className="notice row" style={{ justifyContent: "space-between" }}><span>A lista só traz o 1º leilão. O 2º costuma ser mais barato e muda o resultado.</span>{edita && <button className="btn" onClick={() => setDetalhe(true)}>Ler 2º leilão</button>}</div>}
      <Erro>{acao.erro}</Erro>
      <nav className="abas" aria-label="Partes da ficha">{([["", "Imóvel"], ["custo", "Custo de aquisição"], ["juridico", "Jurídico e débitos"]] as const).map(([k, n]) => <button key={k} className={k === aba ? "on" : ""} aria-current={k === aba ? "page" : undefined} onClick={() => setBusca(k ? { aba: k } : {}, { replace: true })}>{n}</button>)}</nav>
      {aba === "custo" ? <Custo key={o.id} d={d} aoSalvar={recarregar} /> : aba === "juridico" ? <Juridico key={o.id} o={o} dividas={a.dividas ?? null} aoMudar={recarregar} /> : <div className="main-side">
        <div className="col" style={{ gap: 16 }}>
          <section className="card"><div className="ch"><h2>Etapas da venda</h2>{edita && <button className="btn" onClick={() => setDetalhe(true)}>Completar dados</button>}</div>
            {d.etapas.length ? <div className="etapas">{d.etapas.map((e: EtapaVenda) => <div key={e.tipo} className={e.tipo === o.etapa_preco ? "usa" : ""}><span>{e.tipo === "unica" ? o.modalidade : NOME_ETAPA[e.tipo]}</span><b>{reais(e.minimo)}</b><span className="muted">{e.data ? `${dataHora(e.data)}, ${relativo(e.data)}` : "Data não informada na lista"}</span></div>)}</div> : <p className="muted">Nenhuma etapa informada.</p>}
          </section>
          <section className="card"><div className="ch"><h2>Dados do imóvel</h2><span className="row"><Origem de="Fonte" /><span className="muted small">{o.detalhe_em ? `conferido por ${o.detalhe_autor ?? "equipe"} em ${data(o.detalhe_em)}` : `visto em ${data(o.ultima_vez)}`}</span></span></div>
            <dl><L t="Tipo">{o.tipo}</L><L t="Avaliação">{o.avaliacao ? `${reais(o.avaliacao)}${o.fonte === "pncp" ? " (soma do edital)" : ""}` : null}</L><L t="Desconto">{o.desconto == null ? null : pct(o.desconto)}</L><L t="Área privativa">{m2(o.area_privativa)}</L><L t="Área total">{m2(o.area_total)}</L><L t="Área do terreno">{m2(o.area_terreno)}</L><L t="Quartos e vagas">{o.quartos != null || o.vagas != null ? `${o.quartos ?? "?"} quartos, ${o.vagas ?? "?"} vagas` : null}</L><L t="CEP">{o.cep}</L><L t="Matrícula">{o.fonte === "caixa" ? <>{o.matricula ? `${o.matricula} · ` : ""}<Matricula o={o} classe="">Abrir PDF ↗</Matricula></> : o.matricula_url ? <>{o.matricula ? `${o.matricula} · ` : ""}<Matricula o={o} classe="">Abrir PDF ↗</Matricula></> : o.matricula ?? <a href={o.link} target="_blank" rel="noreferrer">{o.fonte === "pncp" ? "Procurar nos anexos do edital ↗" : "Procurar no anúncio ↗"}</a>}</L><L t="Código"><span className="mono">{o.codigo}</span></L></dl>
            {o.fonte !== "caixa" && <p style={{ marginTop: 12, overflowWrap: "anywhere" }}>{o.descricao}</p>}
          </section>
          <section className="card"><div className="ch"><h2>Condições da venda</h2><Origem de="Fonte" /></div>
            <dl><L t="Modalidade">{o.modalidade}</L>{JUDICIAIS.includes(o.fonte) && <><L t="O que se vende">{o.parcial ? <Parcial o={o} /> : "Imóvel inteiro, pelo anúncio"}</L><L t="Processo">{o.processo && <span className="mono">{o.processo}</span>}</L><L t="Vara ou tribunal">{o.vara}</L></>}<L t="Financiamento">{o.financiamento == null ? null : o.financiamento ? "Aceita" : "Não aceita"}</L><L t="Pagamento">{o.pagamento}</L><L t="Regra de dívidas">{o.regra_dividas}</L><L t="Gravame">{o.gravame == null ? null : o.gravame ? <span className="tag warn">! Existe gravame</span> : "Não consta"}</L><L t={o.fonte === "pncp" ? "Órgão" : o.fonte === "comprei" ? "Vendedor" : "Leiloeiro"}>{o.leiloeiro}</L><L t="Edital">{o.edital_url ? <a href={o.edital_url} target="_blank" rel="noreferrer">Abrir ↗</a> : null}</L></dl>
          </section>
          <section className="card"><div className="ch"><h2>Histórico</h2><Origem de="Calculado" /></div>
            {d.historico.length ? <div className="tab-wrap"><table><thead><tr><th>Quando</th><th>Mudança</th><th>Antes</th><th>Depois</th></tr></thead><tbody>{d.historico.map((h: any) => <tr key={h.id}><td className="nowrap">{data(h.em)}</td><td>{h.campo}</td><td>{h.antigo ?? NAO_INFORMADO}</td><td>{h.novo ?? NAO_INFORMADO}</td></tr>)}</tbody></table></div> : <p className="muted">Sem mudanças desde {data(o.primeira_vez)}, quando a oferta apareceu.</p>}
          </section>
        </div>
        <div className="col" style={{ gap: 16 }}>
          {(o.fonte === "caixa" || o.foto) && <figure className="card flush foto-ficha"><Foto o={o} classe="grande" alt={`Foto de ${nomeOferta(o)}`} /><figcaption className="muted small">Foto: {o.fonte === "caixa" ? "Caixa" : "Leilões Judiciais"}. <a href={o.link} target="_blank" rel="noreferrer">Ver na página do imóvel ↗</a></figcaption></figure>}
          <section className="card"><div className="ch"><h2>Falta apurar</h2><Origem de="Equipe" /></div>
            <ul className="lista">
              <li className="apurar"><label className="check"><input type="checkbox" disabled={!edita} checked={!!a.edital_lido} onChange={(e) => salvar({ edital_lido: e.target.checked })} />Edital lido</label></li>
              <li className="apurar"><label className="check"><input type="checkbox" disabled={!edita} checked={!!a.matricula_lida} onChange={(e) => salvar({ matricula_lida: e.target.checked })} />Matrícula lida</label><Matricula o={o}>Abrir ↗</Matricula></li>
              <li className="apurar"><span>Dívidas (R$)<span className="muted small" style={{ display: "block" }}>Vale nos dois cenários. Zero se não houver. <Link to="?aba=juridico">Pesquisar</Link></span></span><CampoNum valor={a.dividas} edita={edita} salvar={(n) => salvar({ dividas: n })} rotulo="Dívidas em reais" /></li>
              <li className="apurar"><span>Ocupação</span><select className="field" aria-label="Ocupação" disabled={!edita} value={a.ocupacao ?? ""} onChange={(e) => salvar({ ocupacao: e.target.value || null })}><option value="">Falta apurar</option><option value="desocupado">Desocupado</option><option value="ocupado">Ocupado</option></select></li>
              <li className="apurar"><span>Comparáveis de mercado</span><span className="row"><Lista m={d.comparaveis.length} /><Link to={`/leiloes/${id}/analise#revenda`}>{edita ? "Adicionar" : "Ver"}</Link></span></li>
            </ul>
          </section>
          <section className="card"><div className="ch"><h2>Equipe</h2>{a.etapa && <span className="tag info">{FUNIL[a.etapa as keyof typeof FUNIL]}</span>}</div>
            <div className="form">
              <label>Responsável<select className="field" disabled={!edita} value={a.responsavel_id ?? ""} onChange={(e) => salvar({ responsavel_id: e.target.value ? Number(e.target.value) : null })}><option value="">Sem responsável</option>{d.equipe.map((p: any) => <option key={p.id} value={p.id}>{p.nome}</option>)}</select></label>
              <label>Prazo da análise<input className="field" type="date" disabled={!edita} value={a.prazo ?? ""} onChange={(e) => salvar({ prazo: e.target.value || null })} /></label>
            </div>
            {a.aprovado_em && <p style={{ marginTop: 12 }}>Lance de até <b>{reais(a.lance_aprovado)}</b> aprovado por {a.aprovador} em {data(a.aprovado_em)}.</p>}
            {a.lance_valor && <p>Lance feito: <b>{reais(a.lance_valor)}</b> em {data(a.lance_data + "T12:00:00-03:00")}.</p>}
            {a.valor_final && <p>Valor final: <b>{reais(a.valor_final)}</b>.</p>}
            {a.etapa === "descartado" && <p>Motivo do descarte: {a.motivo_descarte}.</p>}
            {edita && <Comentar id={id!} aoSalvar={recarregar} />}
            <ul className="lista" style={{ marginTop: 12 }}>{d.comentarios.map((c: any) => <li key={c.id}><span style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{c.texto}</span><span className="muted small" style={{ display: "block" }}>{c.autor}, {dataHora(c.em)}</span></li>)}</ul>
          </section>
          <section className="card"><div className="ch"><h2>{o.cidade}</h2>{o.municipio && <Link to={`/leiloes?cidade=${o.municipio}`}>{inteiro(o.abertas_cidade)} abertas</Link>}</div>
            <dl><L t="De São Carlos">{o.dist_km == null ? null : `${o.dist_estimada ? "cerca de " : ""}${km(o.dist_km)}${o.tempo_min ? `, ${Math.round(o.tempo_min)} min` : ""}`}</L><L t="População">{inteiro(o.populacao)}</L><L t="Área">{o.area_km2 ? `${inteiro(o.area_km2)} km²` : null}</L><L t="ITBI">{o.itbi_municipio != null ? pct(o.itbi_municipio) : "Premissa geral, a confirmar"}</L></dl>
          </section>
        </div>
      </div>}
      {detalhe && <Detalhe d={d} fechar={() => setDetalhe(false)} aoSalvar={() => { setDetalhe(false); void recarregar(); }} />}
    </>
  );
}

function CampoNum({ valor, edita, salvar, rotulo }: { valor: number | null | undefined; edita: boolean; salvar: (n: number | null) => void; rotulo: string }) {
  return <input key={String(valor)} className="field" style={{ width: 120, textAlign: "right" }} aria-label={rotulo} inputMode="decimal" disabled={!edita} placeholder="Falta apurar" defaultValue={valor == null ? "" : valor.toLocaleString("pt-BR")}
    onBlur={(e) => { const n = numero(e.target.value); if (n !== (valor ?? null)) salvar(n); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />;
}

function Comentar({ id, aoSalvar }: { id: string; aoSalvar: () => void }) {
  const [t, setT] = useState("");
  const { erro, enviando, rodar } = useAcao();
  return <form className="col" style={{ marginTop: 12, gap: 8 }} onSubmit={(e) => { e.preventDefault(); void rodar(async () => { await api("POST", `/ofertas/${id}/comentarios`, { texto: t }); setT(""); aoSalvar(); }); }}>
    <textarea className="field" rows={2} aria-label="Comentário" placeholder="Comentário para a equipe" value={t} onChange={(e) => setT(e.target.value)} /><Erro>{erro}</Erro>{t.trim() && <div><button className="btn" disabled={enviando}>Comentar</button></div>}</form>;
}

const paraCampo = (iso: string | null) => (iso ? new Date(+new Date(iso) - 3 * 3600_000).toISOString().slice(0, 16) : "");
const doCampo = (v: string) => (v ? new Date(`${v}:00-03:00`).toISOString() : null);

/** A Caixa bloqueia leitura automática da página do imóvel: a pessoa abre, copia o texto e confere o que foi lido. */
function Detalhe({ d, fechar, aoSalvar }: { d: any; fechar: () => void; aoSalvar: () => void }) {
  const o = d.oferta, caixa = o.fonte === "caixa", sfi = o.modalidade === "Leilão SFI" || d.etapas.some((e: EtapaVenda) => e.tipo !== "unica");
  const inicial = (tipos: string[]) => tipos.map((t) => d.etapas.find((e: EtapaVenda) => e.tipo === t) ?? { tipo: t, data: null, minimo: null });
  const [f, setF] = useState<any>({ ...o, municipio: o.municipio, etapas: inicial(sfi ? ["1", "2"] : ["unica"]) });
  const [texto, setTexto] = useState("");
  const [lido, setLido] = useState(false);
  const { erro, enviando, rodar } = useAcao();
  const por = (k: string) => (v: any) => setF((x: any) => ({ ...x, [k]: v }));
  const etapa = (i: number, m: object) => setF((x: any) => ({ ...x, etapas: x.etapas.map((e: any, j: number) => (j === i ? { ...e, ...m } : e)) }));
  const ler = () => rodar(async () => {
    const r = await api("POST", `/ofertas/${o.id}/detalhe/ler`, { texto });
    const { codigo, etapas, ...resto } = r;
    setF((x: any) => ({ ...x, ...Object.fromEntries(Object.entries(resto).filter(([, v]) => v != null)), etapas: etapas.length ? (sfi ? ["1", "2"].map((t) => etapas.find((e: any) => e.tipo === t) ?? x.etapas.find((e: any) => e.tipo === t)) : etapas) : x.etapas }));
    setLido(true);
  });
  return (
    <Janela titulo="Completar dados da oferta" fechar={fechar}>
      <form onSubmit={(e) => { e.preventDefault(); void rodar(async () => { await api("PUT", `/ofertas/${o.id}/detalhe`, { ...f, etapas: f.etapas.filter((x: any) => x.data || x.minimo) }); aoSalvar(); }); }}>
        {caixa && <div className="col" style={{ gap: 8 }}><p><a href={o.link} target="_blank" rel="noreferrer">Abra a página da Caixa ↗</a>, selecione tudo, copie e cole aqui.</p><textarea className="field" rows={3} value={texto} onChange={(e) => setTexto(e.target.value)} aria-label="Texto da página do imóvel" /><div><button type="button" className="btn" disabled={!texto.trim() || enviando} onClick={ler}>Ler texto</button></div>{lido && <p className="notice info">Texto lido. Confira os campos antes de salvar.</p>}</div>}
        <div className="form">
          {f.etapas.map((e: EtapaVenda, i: number) => [
            <label key={e.tipo + "d"}>{NOME_ETAPA[e.tipo]}, data<input className="field" type="datetime-local" value={paraCampo(e.data)} onChange={(x) => etapa(i, { data: doCampo(x.target.value) })} /></label>,
            <label key={e.tipo + "m"}>{NOME_ETAPA[e.tipo]}, mínimo (R$)<Num valor={e.minimo} onValor={(n) => etapa(i, { minimo: n })} /></label>])}
          <label>Avaliação (R$)<Num valor={f.avaliacao} onValor={por("avaliacao")} /></label>
          <label>Área privativa (m²)<Num valor={f.area_privativa} onValor={por("area_privativa")} /></label>
          <label>Área total (m²)<Num valor={f.area_total} onValor={por("area_total")} /></label>
          <label>Área do terreno (m²)<Num valor={f.area_terreno} onValor={por("area_terreno")} /></label>
          <label>Quartos<Num valor={f.quartos} onValor={por("quartos")} /></label>
          <label>Vagas<Num valor={f.vagas} onValor={por("vagas")} /></label>
          <label>Matrícula<input className="field" value={f.matricula ?? ""} onChange={(e) => por("matricula")(e.target.value)} /></label>
          <label>CEP<input className="field" value={f.cep ?? ""} onChange={(e) => por("cep")(e.target.value)} /></label>
          <label>Gravame<select className="field" value={f.gravame == null ? "" : String(f.gravame)} onChange={(e) => por("gravame")(e.target.value === "" ? null : e.target.value === "true")}><option value="">Não informado</option><option value="false">Não consta</option><option value="true">Existe</option></select></label>
          <label>Leiloeiro<input className="field" value={f.leiloeiro ?? ""} onChange={(e) => por("leiloeiro")(e.target.value)} /></label>
          <label className="larga">Regra de dívidas<textarea className="field" rows={2} value={f.regra_dividas ?? ""} onChange={(e) => por("regra_dividas")(e.target.value)} /></label>
          <label className="larga">Formas de pagamento<textarea className="field" rows={2} value={f.pagamento ?? ""} onChange={(e) => por("pagamento")(e.target.value)} /></label>
          {!o.local_confirmado && <div className="larga filters"><p className="notice">A cidade informada é a do órgão. Confirme o local no edital.</p><EscolheCidade codigo={f.municipio ? String(f.municipio) : null} padrao="não definida" rotulo="Cidade do imóvel" mudar={(c) => por("municipio")(c)} /><label className="l">Endereço<input className="field" value={f.endereco ?? ""} onChange={(e) => por("endereco")(e.target.value)} /></label><label className="l">Bairro<input className="field" value={f.bairro ?? ""} onChange={(e) => por("bairro")(e.target.value)} /></label><label className="check"><input type="checkbox" checked={!!f.local_confirmado} onChange={(e) => por("local_confirmado")(e.target.checked)} />Li o edital e o local está certo</label></div>}
        </div>
        <Erro>{erro}</Erro>
        <div className="row" style={{ justifyContent: "flex-end" }}><button type="button" className="btn" onClick={fechar}>Cancelar</button><button className="btn primary" disabled={enviando}>Salvar dados</button></div>
      </form>
    </Janela>
  );
}
