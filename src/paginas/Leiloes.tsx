import { lazy, Suspense, useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { FUNIL, MODALIDADES, SELOS, TIPOS } from "../../shared/tipos.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Foto, Dupla, Erro, Estado, Local, Matricula, NOME_FONTE, Parcial, MoverEtapa, NOME_ETAPA, nomeOferta, pct, Prazo, reais, Selo, type Oferta } from "../ui.tsx";
import { m2 } from "../../shared/formato.ts";

const Mapa = lazy(() => import("./Mapa.tsx"));
const UFS = "AC AL AM AP BA CE DF ES GO MA MG MS MT PA PB PE PI PR RJ RN RO RR RS SC SE SP TO".split(" ");
const ORDENS = { data: "Data mais próxima", retorno: "Maior retorno", desconto: "Maior desconto", preco: "Menor preço", distancia: "Mais perto", novidade: "Mais novas" };
const areaDe = (o: Oferta) => (o.tipo === "Terreno" ? o.area_terreno : null) || o.area_privativa || o.area_total || o.area_terreno;

export function Leiloes() {
  const [sp, setSp] = useSearchParams();
  // Raio padrão de 100 km. "raio=" vazio no endereço quer dizer Brasil inteiro.
  const q = new URLSearchParams(sp);
  if (!q.has("raio") && !q.get("cidade")) q.set("raio", "100");
  const visao = q.get("ver") ?? localStorage.getItem("ver") ?? (window.innerWidth < 820 ? "cartoes" : "tabela");
  const consulta = new URLSearchParams([...q].filter(([k, v]) => v && k !== "ver")).toString();
  const { dados: d, erro, carregando, recarregar } = useDados<any>(visao === "mapa" ? null : `/ofertas?${consulta}`);
  const mudar = (m: Record<string, string | null>) => {
    const n = new URLSearchParams(q);
    for (const [k, v] of Object.entries(m)) v === null ? n.delete(k) : n.set(k, v);
    if (!("pagina" in m)) n.delete("pagina");
    setSp(n);
  };
  return (
    <>
      <div className="head">
        <h1>Leilões</h1>
        <div className="row">
          <div className="visoes" role="group" aria-label="Ver os imóveis em">{(["mapa", "tabela", "cartoes"] as const).map((v) => <button key={v} className={`btn ${visao === v ? "on" : ""}`} aria-pressed={visao === v} onClick={() => { localStorage.setItem("ver", v); mudar({ ver: v, pagina: q.get("pagina") }); }}>{{ tabela: "Lista", cartoes: "Cards", mapa: "Mapa" }[v]}</button>)}</div>
          <a className="btn" href={`/api/ofertas/csv?${consulta}`}>Exportar CSV</a>
        </div>
      </div>
      <div className="split">
        <Filtros q={q} mudar={mudar} limpar={() => setSp(q.get("ver") ? { ver: q.get("ver")! } : {})} aplicar={(c) => setSp(new URLSearchParams(c))} consulta={sp.toString()} />
        <div className="col">
          {visao === "mapa" ? <Suspense fallback={<Estado carregando />}><Mapa consulta={consulta} /></Suspense>
            : !d ? <Estado erro={erro} carregando={carregando} tentar={recarregar} />
            : <>
              {erro && <Erro>{erro}</Erro>}
              <div className="head"><span aria-live="polite">{carregando ? "Buscando…" : `${d.total.toLocaleString("pt-BR")} ${d.total === 1 ? "oferta" : "ofertas"}`}</span>
                <label className="row small">Ordenar por <select className="field" value={q.get("ordem") ?? "data"} onChange={(e) => mudar({ ordem: e.target.value })}>{Object.entries(ORDENS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></div>
              {d.total === 0 ? <div className="card vazio"><b>Nenhuma oferta com estes filtros</b>
                {d.sugestao ? <><span>O filtro que mais restringe é “{d.sugestao.rotulo}”. Sem ele, há {d.sugestao.total.toLocaleString("pt-BR")}.</span><button className="btn" onClick={() => mudar({ [d.sugestao.chave]: d.sugestao.chave === "raio" ? "" : null })}>Remover {d.sugestao.rotulo.toLowerCase()}</button></> : <span>Remova alguns filtros para ver mais resultados.</span>}</div>
                : visao === "cartoes" ? <Cartoes itens={d.itens} /> : <Tabela itens={d.itens} recarregar={recarregar} />}
              {d.paginas > 1 && <div className="row" style={{ justifyContent: "center" }}><button className="btn" disabled={d.pagina <= 1} onClick={() => mudar({ pagina: String(d.pagina - 1) })}>← Anterior</button><span className="muted">Página {d.pagina} de {d.paginas}</span><button className="btn" disabled={d.pagina >= d.paginas} onClick={() => mudar({ pagina: String(d.pagina + 1) })}>Próxima →</button></div>}
            </>}
        </div>
      </div>
    </>
  );
}

const Minimo = ({ o }: { o: Oferta }) => <>{reais(o.preco)}{o.etapa_preco === "2" ? <span className="sub">no 2º leilão</span> : o.modalidade === "Leilão SFI" ? <span className="sub">só o 1º leilão</span> : null}</>;

function Tabela({ itens, recarregar }: { itens: Oferta[]; recarregar: () => void }) {
  return (
    <div className="card flush"><div className="tab-wrap"><table>
      <thead><tr><th>Selo</th><th>Imóvel</th><th>Cidade</th><th>Próxima data</th><th className="num">Mínimo</th><th className="num">Desconto</th><th className="num">Retorno<br />fav. / desf.</th><th className="num">Lance máximo<br />fav. / desf.</th><th>Funil</th></tr></thead>
      <tbody>{itens.map((o) => (
        <tr key={o.id}>
          <td><Selo {...o} />{!o.ativa && <span className="tag">Encerrada</span>}</td>
          <td style={{ minWidth: 240 }}><div className="com-foto"><Foto o={o} classe="mini" /><div><Link className="ink" to={`/leiloes/${o.id}`}>{nomeOferta(o)}</Link><span className="sub">{[areaDe(o) ? m2(areaDe(o)) : "área não informada", o.quartos ? `${o.quartos} qto.` : null, o.modalidade].filter(Boolean).join(" · ")}</span>{o.gravame && <span className="tag warn">! Gravame</span>} <Parcial o={o} /> <Matricula o={o} /></div></div></td>
          <td><Local o={o} /></td>
          <td><Prazo quando={o.proxima_data} />{o.proxima_data && o.proxima_tipo !== "unica" && <span className="sub">{NOME_ETAPA[o.proxima_tipo!]}</span>}</td>
          <td className="num"><Minimo o={o} /></td><td className="num">{pct(o.desconto)}</td>
          <td className="num"><Dupla a={o.ret_fav} b={o.ret_desf} f={pct} /></td><td className="num"><Dupla a={o.lance_fav} b={o.lance_desf} f={reais} /></td>
          <td style={{ width: 140 }}><div style={{ width: 130, display: "grid" }}><MoverEtapa id={o.id} atual={o.etapa} sugerido={o.lance_desf} aoMover={recarregar} /></div></td>
        </tr>))}</tbody>
    </table></div></div>
  );
}
const Cartoes = ({ itens }: { itens: Oferta[] }) => (
  <div className="cartoes">{itens.map((o) => (
    <article key={o.id} className="cartao"><Foto o={o} classe="capa" /><Selo {...o} /><span><Link className="ink" to={`/leiloes/${o.id}`}><b>{nomeOferta(o)}</b></Link>{o.parcial && <><br /><Parcial o={o} /></>}<br /><span className="muted small">{o.cidade}{o.local_confirmado && o.dist != null ? ` · ${Math.round(o.dist)} km` : ""} · {areaDe(o) ? m2(areaDe(o)) : "área não informada"}</span></span>
      <span className="row" style={{ justifyContent: "space-between" }}><b style={{ fontSize: 17 }}>{reais(o.preco)}</b><Prazo quando={o.proxima_data} /></span><span className="row small" style={{ justifyContent: "space-between" }}><span>Retorno <Dupla a={o.ret_fav} b={o.ret_desf} f={pct} /></span><Matricula o={o} /></span></article>))}</div>
);

/** Campo de texto que só atualiza o endereço quando a pessoa termina de digitar. */
function Texto({ valor, mudar, ...p }: { valor: string; mudar: (v: string) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value">) {
  const [t, setT] = useState(valor);
  useEffect(() => setT(valor), [valor]);
  const enviar = () => { if (t !== valor) mudar(t.trim()); };
  return <input {...p} className="field" value={t} onChange={(e) => setT(e.target.value)} onBlur={enviar} onKeyDown={(e) => { if (e.key === "Enter") enviar(); }} />;
}

export function EscolheCidade({ codigo, padrao, mudar, rotulo }: { codigo: string | null; padrao: string; mudar: (c: number | null) => void; rotulo: string }) {
  const [t, setT] = useState("");
  const [ops, setOps] = useState<any[]>([]);
  const { dados } = useDados<any[]>(codigo ? `/municipios?codigo=${codigo}` : null);
  const nome = codigo ? (dados?.[0] ? `${dados[0].nome}, ${dados[0].uf}` : "…") : padrao;
  useEffect(() => {
    if (t.trim().length < 2) { setOps([]); return; }
    let vale = true;
    const h = setTimeout(() => api<any[]>("GET", `/municipios?q=${encodeURIComponent(t)}`).then((r) => vale && setOps(r), () => {}), 200);
    return () => { vale = false; clearTimeout(h); };
  }, [t]);
  return (
    <div className="col" style={{ gap: 4 }}>
      <label className="l">{rotulo}<input className="field" value={t} placeholder={nome} onChange={(e) => setT(e.target.value)} /></label>
      {codigo && !t && <button className="link small" type="button" onClick={() => mudar(null)}>Voltar para {padrao}</button>}
      {ops.map((o) => <button key={o.codigo} type="button" className="btn ghost" style={{ justifyContent: "flex-start" }} onClick={() => { setT(""); mudar(o.codigo); }}>{o.nome}, {o.uf}</button>)}
    </div>
  );
}

function Filtros({ q, mudar, limpar, aplicar, consulta }: { q: URLSearchParams; mudar: (m: Record<string, string | null>) => void; limpar: () => void; aplicar: (c: string) => void; consulta: string }) {
  const [aberto, setAberto] = useState(false);
  const v = (k: string) => q.get(k) ?? "";
  const um = (k: string) => (e: { target: { value: string } }) => mudar({ [k]: e.target.value || null });
  const txt = (k: string) => (x: string) => mudar({ [k]: x || null });
  const salvos = useDados<any[]>("/filtros");
  const [nome, setNome] = useState("");
  const { erro, rodar } = useAcao();
  const opcoes = (k: string, ops: [string, string][]) => {
    const at = v(k).split(",").filter(Boolean);
    return <>{ops.map(([x, n]) => <label key={x} className="check"><input type="checkbox" checked={at.includes(x)} onChange={(e) => mudar({ [k]: (e.target.checked ? [...at, x] : at.filter((y) => y !== x)).join(",") || null })} />{n}</label>)}</>;
  };
  const extras = ["uf", "fonte", "desconto", "area", "quartos", "dias", "gravame", "etapa", "falta", "retorno_desf", "financiamento", "encerradas"].some((k) => v(k));
  return (
    <><button className="btn abre-filtros" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>{aberto ? "Esconder filtros" : "Mostrar filtros"}</button>
    <aside className={`card filters lateral ${aberto ? "aberto" : ""}`} aria-label="Filtros">
      {!!salvos.dados?.length && <div className="col" style={{ gap: 4 }}><h2>Filtros salvos</h2>{salvos.dados.map((f) => <div key={f.id} className="apurar"><button className="link" onClick={() => aplicar(f.consulta)}>{f.nome}</button><button className="link small" aria-label={`Excluir filtro ${f.nome}`} onClick={() => rodar(async () => { await api("DELETE", `/filtros/${f.id}`); void salvos.recarregar(); })}>Excluir</button></div>)}</div>}
      <div className="head"><h2>Filtros</h2><button className="link small" onClick={limpar}>Limpar</button></div>
      {v("q") && <div className="apurar"><span>Busca: <mark>{v("q")}</mark></span><button className="link small" onClick={() => mudar({ q: null })}>Remover</button></div>}
      {v("cidade") && <EscolheCidade codigo={v("cidade")} padrao="todas" rotulo="Só na cidade" mudar={(c) => mudar({ cidade: c ? String(c) : null })} />}
      <EscolheCidade codigo={v("origem") || null} padrao="São Carlos, SP" rotulo="Cidade de origem" mudar={(c) => mudar({ origem: c ? String(c) : null })} />
      <label className="l">Raio<select className="field" value={v("raio")} onChange={(e) => mudar({ raio: e.target.value })}>{[...new Set(["50", "100", "150", "200", "300", ...(v("raio") ? [v("raio")] : [])])].map((r) => <option key={r} value={r}>Até {r} km</option>)}<option value="">Brasil inteiro</option></select></label>
      <div><b className="small">Selo</b>{opcoes("selo", Object.entries(SELOS).map(([k, s]) => [k, s.nome]))}</div>
      <div><b className="small">Tipo</b>{opcoes("tipo", TIPOS.map((t) => [t, t]))}</div>
      <div><b className="small">Modalidade</b>{opcoes("modalidade", MODALIDADES.map((t) => [t, t]))}</div>
      <label className="l">Preço de (R$)<Texto valor={v("preco_min")} mudar={txt("preco_min")} inputMode="numeric" /></label>
      <label className="l">Preço até (R$)<Texto valor={v("preco_max")} mudar={txt("preco_max")} inputMode="numeric" /></label>
      <label className="l">Retorno favorável a partir de (%)<Texto valor={v("retorno")} mudar={txt("retorno")} inputMode="numeric" /></label>
      <details open={extras || undefined}><summary className="link">Mais filtros</summary>
        <div className="filters" style={{ marginTop: 12 }}>
          <label className="l">Retorno desfavorável a partir de (%)<Texto valor={v("retorno_desf")} mudar={txt("retorno_desf")} inputMode="numeric" /></label>
          <label className="l">Desconto a partir de (%)<Texto valor={v("desconto")} mudar={txt("desconto")} inputMode="numeric" /></label>
          <label className="l">Data nos próximos (dias)<Texto valor={v("dias")} mudar={txt("dias")} inputMode="numeric" /></label>
          <label className="l">Área a partir de (m²)<Texto valor={v("area")} mudar={txt("area")} inputMode="numeric" /></label>
          <label className="l">Quartos a partir de<Texto valor={v("quartos")} mudar={txt("quartos")} inputMode="numeric" /></label>
          <label className="l">UF<select className="field" value={v("uf")} onChange={um("uf")}><option value="">Todas</option>{UFS.map((x) => <option key={x}>{x}</option>)}</select></label>
          <label className="l">Fonte<select className="field" value={v("fonte")} onChange={um("fonte")}><option value="">Todas</option>{Object.entries(NOME_FONTE).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label className="l">Etapa do funil<select className="field" value={v("etapa")} onChange={um("etapa")}><option value="">Qualquer</option>{Object.entries(FUNIL).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label>
          <label className="l">Gravame<select className="field" value={v("gravame")} onChange={um("gravame")}><option value="">Tanto faz</option><option value="nao">Sem gravame conhecido</option><option value="sim">Com gravame</option></select></label>
          <label className="l">Dado faltante<select className="field" value={v("falta")} onChange={um("falta")}><option value="">Nenhum</option><option value="segundo">2º leilão não lido</option><option value="data">Sem data</option><option value="area">Sem área</option><option value="local">Local a confirmar</option></select></label>
          <label className="check"><input type="checkbox" checked={v("financiamento") === "1"} onChange={(e) => mudar({ financiamento: e.target.checked ? "1" : null })} />Aceita financiamento</label>
          <label className="check"><input type="checkbox" checked={v("encerradas") === "1"} onChange={(e) => mudar({ encerradas: e.target.checked ? "1" : null })} />Incluir encerradas</label>
        </div>
      </details>
      <form className="col" style={{ gap: 4 }} onSubmit={(e) => { e.preventDefault(); void rodar(async () => { await api("POST", "/filtros", { nome, consulta }); setNome(""); void salvos.recarregar(); }); }}>
        <label className="l">Salvar este filtro<input className="field" value={nome} maxLength={60} placeholder="Nome" onChange={(e) => setNome(e.target.value)} /></label>
        {nome && <button className="btn">Salvar filtro</button>}<Erro>{erro}</Erro>
      </form>
    </aside></>
  );
}
