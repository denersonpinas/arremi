import { useCallback, useEffect, useRef, useState } from "react";

export class ErroApi extends Error {
  constructor(msg: string, public status: number) { super(msg); }
}
export async function api<T = any>(metodo: string, url: string, corpo?: unknown): Promise<T> {
  const binario = corpo instanceof Blob;
  // A Vercel recusa pedidos acima de 4,5 MB. A lista em CSV encolhe umas dez vezes.
  if (corpo instanceof Blob && corpo.size > 4e6 && corpo.type !== "application/pdf") corpo = await new Response(corpo.stream().pipeThrough(new CompressionStream("gzip"))).blob();
  let r: Response;
  try {
    r = await fetch(`/api${url}`, {
      method: metodo,
      headers: { "x-achei": "1", ...(corpo && !binario ? { "content-type": "application/json" } : {}) },
      body: corpo == null ? undefined : corpo instanceof Blob ? corpo : JSON.stringify(corpo),
    });
  } catch {
    throw new ErroApi("Sem conexão com o servidor. Confira se ele está no ar.", 0);
  }
  const d = await r.json().catch(() => null);
  if (!r.ok) {
    if (r.status === 401 && !url.startsWith("/entrar") && url !== "/sessao") location.assign("/entrar");
    throw new ErroApi(d?.erro ?? (r.status === 413 ? "Arquivo grande demais. Na internet o limite é de 4,5 MB." : "Algo deu errado. Tente de novo."), r.status);
  }
  return d;
}

/** Busca dados e refaz a busca quando a URL muda. Ignora respostas que chegam fora de ordem. */
export function useDados<T = any>(url: string | null) {
  const [dados, setDados] = useState<T | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [carregando, setCarregando] = useState(true);
  const vez = useRef(0);
  const recarregar = useCallback(async () => {
    if (!url) return;
    const n = ++vez.current;
    setCarregando(true);
    try {
      const d = await api<T>("GET", url);
      if (n === vez.current) { setDados(d); setErro(null); }
    } catch (e) {
      if (n === vez.current) setErro((e as Error).message);
    } finally {
      if (n === vez.current) setCarregando(false);
    }
  }, [url]);
  useEffect(() => { void recarregar(); }, [recarregar]);
  return { dados, erro, carregando, recarregar };
}

/** Executa uma ação, guardando erro e estado de envio. */
export function useAcao() {
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const rodar = async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    setErro(null); setEnviando(true);
    try { return await fn(); } catch (e) { setErro((e as Error).message); } finally { setEnviando(false); }
  };
  return { erro, enviando, rodar, setErro };
}
