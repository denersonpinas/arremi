import { useEffect, useState } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate } from "react-router";
import { PERFIS } from "../shared/tipos.ts";
import { dataHora, relativo } from "../shared/formato.ts";
import { api, useDados } from "./api.ts";
import { Estado, Sessao, useUsuario, type Usuario } from "./ui.tsx";
import { Convite, Entrar, DuasEtapas } from "./paginas/Entrar.tsx";
import { Painel } from "./paginas/Painel.tsx";
import { Leiloes } from "./paginas/Leiloes.tsx";
import { Ficha } from "./paginas/Ficha.tsx";
import { Analise } from "./paginas/Analise.tsx";
import { Funil } from "./paginas/Funil.tsx";
import { Fontes } from "./paginas/Fontes.tsx";
import { Premissas } from "./paginas/Premissas.tsx";
import { Equipe } from "./paginas/Equipe.tsx";

type S = { usuario: Usuario | null; falta2fa: boolean; primeiroAcesso: boolean; exige2fa: boolean };

export function App() {
  const { dados: s, erro, recarregar } = useDados<S>("/sessao");
  const { pathname } = useLocation();
  if (pathname === "/convite") return <Convite aoEntrar={recarregar} />;
  if (!s) return <div className="acesso"><Estado erro={erro} carregando tentar={recarregar} /></div>;
  if (!s.usuario) return <Entrar primeiro={s.primeiroAcesso} falta2fa={s.falta2fa} aoEntrar={recarregar} />;
  if (s.exige2fa && !s.usuario.totp_ativo) return <div className="acesso"><div className="card"><h1>Ative a segunda etapa</h1><DuasEtapas aoAtivar={recarregar} /></div></div>;
  return <Sessao.Provider value={s.usuario}><Casca recarregar={recarregar} /></Sessao.Provider>;
}

function Casca({ recarregar }: { recarregar: () => void }) {
  const u = useUsuario();
  const nav = useNavigate();
  const loc = useLocation();
  const [mais, setMais] = useState(false);
  const { dados: sit, recarregar: verSituacao } = useDados<any>("/situacao");
  useEffect(() => { setMais(false); window.scrollTo(0, 0); void verSituacao(); }, [loc.pathname]);
  const problema = sit?.problemas?.[0];
  const ESTADO: Record<string, string> = { atrasada: "atrasada", erro: "com erro", recusada: "sem acesso automático" };
  return (
    <div className="casca">
      <aside className={`menu ${mais ? "aberto" : ""}`}>
        <Link to="/" className="marca">Arremi</Link>
        <nav aria-label="Encontrar"><span>Encontrar</span><NavLink to="/" end>Painel</NavLink><NavLink to="/leiloes">Leilões</NavLink></nav>
        <nav aria-label="Decidir"><span>Decidir</span><NavLink to="/funil">Funil</NavLink></nav>
        <nav aria-label="Administrar"><span>Administrar</span><NavLink to="/admin/fontes">Fontes e coletas</NavLink><NavLink to="/admin/premissas">Premissas</NavLink><NavLink to="/admin/equipe">Equipe e conta</NavLink></nav>
        <div className="eu">{u.nome}<br />{PERFIS[u.perfil]}<br /><button className="link" onClick={async () => { await api("POST", "/sair", {}); nav("/"); recarregar(); }}>Sair</button></div>
      </aside>
      <div style={{ minWidth: 0 }}>
        <header className="topo">
          <form role="search" onSubmit={(e) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get("q") ?? "").trim(); nav(`/leiloes?${new URLSearchParams(q ? { q, raio: "", encerradas: "1", descartadas: "1" } : {})}`); }}>
            <input className="field" name="q" type="search" placeholder="Código, endereço, bairro ou cidade" aria-label="Busca geral" />
            <button className="btn">Buscar</button>
          </form>
          <div className="estado">
            {sit && (problema
              ? <Link className="warn" to="/admin/fontes">! {problema.nome} {ESTADO[problema.estado]}{problema.ultima_boa ? `, dados de ${relativo(problema.ultima_boa)}` : ", ainda sem dados"}</Link>
              : <Link to="/admin/fontes">Atualizado em {dataHora(sit.atualizado)}</Link>)}
          </div>
        </header>
        <main className="conteudo">
          <Routes>
            <Route path="/" element={<Painel />} />
            <Route path="/leiloes" element={<Leiloes />} />
            <Route path="/leiloes/:id" element={<Ficha />} />
            <Route path="/leiloes/:id/analise" element={<Analise />} />
            <Route path="/funil" element={<Funil />} />
            <Route path="/admin/fontes" element={<Fontes />} />
            <Route path="/admin/premissas" element={<Premissas />} />
            <Route path="/admin/equipe" element={<Equipe recarregar={recarregar} />} />
            <Route path="/entrar" element={<Navigate to="/" replace />} />
            <Route path="*" element={<div className="card vazio"><b>Página não encontrada</b><span>O endereço pode ter mudado.</span><Link className="btn" to="/leiloes">Ver leilões</Link></div>} />
          </Routes>
        </main>
      </div>
      <nav className="barra-baixo" aria-label="Principal"><NavLink to="/" end>Painel</NavLink><NavLink to="/leiloes">Leilões</NavLink><NavLink to="/funil">Funil</NavLink><button aria-expanded={mais} onClick={() => setMais(!mais)}>Mais</button></nav>
    </div>
  );
}
