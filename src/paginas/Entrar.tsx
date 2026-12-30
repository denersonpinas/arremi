import { useState } from "react";
import { useNavigate } from "react-router";
import { api, useAcao } from "../api.ts";
import { Erro } from "../ui.tsx";

const campos = (f: HTMLFormElement) => Object.fromEntries(new FormData(f)) as Record<string, string>;
const Senha = ({ nova }: { nova?: boolean }) => (
  <label className="rotulo">Senha{nova && <span className="muted" style={{ fontWeight: 400 }}>Pelo menos 10 caracteres</span>}
    <input className="field" name="senha" type="password" required minLength={nova ? 10 : undefined} autoComplete={nova ? "new-password" : "current-password"} /></label>
);

export function Entrar({ primeiro, falta2fa, aoEntrar }: { primeiro: boolean; falta2fa: boolean; aoEntrar: () => void }) {
  const { erro, enviando, rodar } = useAcao();
  const enviar = (url: string) => (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const c = campos(e.currentTarget); void rodar(async () => { await api("POST", url, c); aoEntrar(); }); };
  return (
    <div className="acesso"><div className="card">
      <h1>Arremi</h1>
      {falta2fa ? (
        <form key="codigo" onSubmit={enviar("/entrar/codigo")}>
          <label className="rotulo">Código do aplicativo autenticador<input className="field mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" required autoFocus /></label>
          <Erro>{erro}</Erro><button className="btn primary" disabled={enviando}>Confirmar</button>
          <button type="button" className="btn ghost" onClick={async () => { await api("POST", "/sair", {}); aoEntrar(); }}>Entrar com outra conta</button>
        </form>
      ) : primeiro ? (
        <form key="primeiro" onSubmit={enviar("/primeiro-acesso")}>
          <p className="muted">Primeiro acesso. A conta criada aqui será a de administrador, que aprova lances e convida a equipe.</p>
          <label className="rotulo">Nome<input className="field" name="nome" required autoComplete="name" /></label>
          <label className="rotulo">E-mail<input className="field" name="email" type="email" required autoComplete="username" /></label>
          <Senha nova /><Erro>{erro}</Erro><button className="btn primary" disabled={enviando}>Criar conta de administrador</button>
        </form>
      ) : (
        <form key="entrar" onSubmit={enviar("/entrar")}>
          <label className="rotulo">E-mail<input className="field" name="email" type="email" required autoComplete="username" /></label>
          <Senha /><Erro>{erro}</Erro><button className="btn primary" disabled={enviando}>Entrar</button>
          <p className="muted small">Não tem conta ou esqueceu a senha? Peça acesso ao administrador.</p>
        </form>
      )}
    </div></div>
  );
}

export function Convite({ aoEntrar }: { aoEntrar: () => void }) {
  const { erro, enviando, rodar } = useAcao();
  const nav = useNavigate();
  return (
    <div className="acesso"><div className="card">
      <h1>Criar senha</h1>
      <form onSubmit={(e) => { e.preventDefault(); const { senha } = campos(e.currentTarget); void rodar(async () => { await api("POST", "/convite", { senha, token: location.hash.slice(1) }); nav("/", { replace: true }); aoEntrar(); }); }}>
        <Senha nova /><Erro>{erro}</Erro><button className="btn primary" disabled={enviando}>Salvar e entrar</button>
      </form>
    </div></div>
  );
}

export function DuasEtapas({ aoAtivar }: { aoAtivar: () => void }) {
  const [d, setD] = useState<{ segredo: string; qr: string } | null>(null);
  const { erro, enviando, rodar } = useAcao();
  if (!d) return <div className="col"><p>Além da senha, a entrada passa a pedir um código do celular.</p><Erro>{erro}</Erro><div><button className="btn primary" disabled={enviando} onClick={() => rodar(async () => setD(await api("POST", "/conta/2fa/iniciar", {})))}>Ativar verificação em duas etapas</button></div></div>;
  return (
    <form className="col" onSubmit={(e) => { e.preventDefault(); const c = campos(e.currentTarget); void rodar(async () => { await api("POST", "/conta/2fa/confirmar", c); aoAtivar(); }); }}>
      <p>Leia o código com um aplicativo autenticador e digite o número que aparecer.</p>
      <img src={d.qr} width={200} height={200} alt="Código QR para o aplicativo autenticador" />
      <p className="small muted">Se não conseguir ler, digite esta chave no aplicativo:<br /><span className="mono" style={{ overflowWrap: "anywhere" }}>{d.segredo}</span></p>
      <label className="rotulo">Código de 6 números<input className="field mono" name="codigo" inputMode="numeric" autoComplete="one-time-code" required /></label>
      <Erro>{erro}</Erro><div><button className="btn primary" disabled={enviando}>Confirmar</button></div>
    </form>
  );
}
