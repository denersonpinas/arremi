import { useState } from "react";
import { PERFIS, type Perfil } from "../../shared/tipos.ts";
import { dataHora } from "../../shared/formato.ts";
import { api, useAcao, useDados } from "../api.ts";
import { Erro, Estado, useUsuario } from "../ui.tsx";
import { DuasEtapas } from "./Entrar.tsx";

export function Equipe({ recarregar }: { recarregar: () => void }) {
  const u = useUsuario();
  return <><h1>Equipe e conta</h1><section className="card"><div className="ch"><h2>Sua conta</h2></div><p style={{ marginBottom: 12 }}>{u.nome}, {u.email}, {PERFIS[u.perfil].toLowerCase()}</p>{u.totp_ativo ? <span className="tag info">✓ Verificação em duas etapas ativa</span> : <DuasEtapas aoAtivar={recarregar} />}</section>{u.perfil === "admin" && <Pessoas eu={u.id} />}</>;
}

function Pessoas({ eu }: { eu: number }) {
  const { dados: d, erro, carregando, recarregar } = useDados<any>("/equipe");
  const [link, setLink] = useState<{ nome: string; url: string } | null>(null);
  const [f, setF] = useState({ nome: "", email: "", perfil: "analista" as Perfil });
  const acao = useAcao();
  if (!d) return <Estado erro={erro} carregando={carregando} tentar={recarregar} />;
  const mudar = (id: number, m: object) => acao.rodar(async () => { await api("PATCH", `/equipe/${id}`, m); await recarregar(); });
  return (
    <>
      <section className="card"><div className="ch"><h2>Convidar</h2></div>
        <form className="form" onSubmit={(e) => { e.preventDefault(); void acao.rodar(async () => { const r = await api("POST", "/equipe", f); setLink({ nome: f.nome, url: r.link }); setF({ nome: "", email: "", perfil: "analista" }); await recarregar(); }); }}>
          <label>Nome<input className="field" required value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} /></label><label>E-mail<input className="field" type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label><label>Perfil<select className="field" value={f.perfil} onChange={(e) => setF({ ...f, perfil: e.target.value as Perfil })}>{Object.entries(PERFIS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></label><div><button className="btn primary" disabled={acao.enviando}>Gerar convite</button></div></form>
        <p className="muted small" style={{ marginTop: 8 }}>Administrador faz tudo e aprova lances. Analista busca, analisa e move até “Em análise”. Leitor vê e exporta.</p>
        {link && <div className="notice info" style={{ marginTop: 12 }}>Envie este link para {link.nome}. Ele vale por 3 dias e uma única vez, e só aparece agora:<br /><span className="mono" style={{ overflowWrap: "anywhere" }}>{link.url}</span> <button className="link" onClick={() => navigator.clipboard.writeText(link.url)}>Copiar</button></div>}
        <Erro>{acao.erro}</Erro></section>
      <section className="card flush"><div className="ch"><h2>Pessoas</h2></div><div className="tab-wrap"><table><thead><tr><th>Nome</th><th>Perfil</th><th>Situação</th><th>Duas etapas</th><th /></tr></thead><tbody>{d.usuarios.map((p: any) => <tr key={p.id}><td>{p.nome}<span className="sub">{p.email}</span></td><td>{p.id === eu ? PERFIS[p.perfil as Perfil] : <select className="field" aria-label={`Perfil de ${p.nome}`} value={p.perfil} onChange={(e) => mudar(p.id, { perfil: e.target.value })}>{Object.entries(PERFIS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>}</td><td>{!p.ativo ? "Sem acesso" : p.entrou ? "Ativo" : "Convite enviado"}</td><td>{p.totp_ativo ? "Ativa" : "Não ativada"}</td><td>{p.id !== eu && <div className="row">{p.ativo && <button className="btn" onClick={() => acao.rodar(async () => { const r = await api("POST", `/equipe/${p.id}/convite`, {}); setLink({ nome: p.nome, url: r.link }); })}>Novo link de senha</button>}<button className="btn" onClick={() => mudar(p.id, { ativo: !p.ativo })}>{p.ativo ? "Retirar acesso" : "Devolver acesso"}</button></div>}</td></tr>)}</tbody></table></div></section>
      <section className="card"><div className="ch"><h2>Registro de decisões</h2></div><ul className="lista">{d.registro.map((r: any) => <li key={r.id} className="apurar"><span>{r.nome ?? "Sistema"}: {r.acao}{r.alvo ? ` (${r.alvo})` : ""}</span><span className="muted small">{dataHora(r.em)}</span></li>)}</ul></section>
    </>
  );
}
