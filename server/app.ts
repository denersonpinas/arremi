// API da ferramenta. Toda permissão é conferida aqui, no servidor, e não apenas escondida na tela.
import { gunzipSync } from "node:zlib";
import { Hono, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import { bodyLimit } from "hono/body-limit";
import QRCode from "qrcode";
import type { Db } from "./db.ts";
import * as auth from "./auth.ts";
import { montar, onde, DE, CAMPOS_LISTA, filtroQueMaisRestringe } from "./filtros.ts";
import { lerPremissas, previaPremissas, recalcular, areaUtil } from "./recalculo.ts";
import { FormatoMudou, AcessoRecusado, lerDetalheCaixa } from "./coletas/caixa.ts";
import { FOTOS_PORTAL } from "./coletas/judiciais.ts";
import { previaCaixa, gravarCaixa, coletarCaixa, coletarComprei, coletarJudiciais, coletarPncp } from "./coletas/gravar.ts";
import { PREMISSAS_PADRAO, type Ajustes, type Premissas } from "../shared/calculo.ts";
import { LIMITES } from "../shared/custo.ts";
import { FUNIL, MODALIDADES, MOTIVOS_DESCARTE, PERFIS, type EtapaFunil, type EtapaVenda, type Perfil } from "../shared/tipos.ts";
import { criarPesquisa, ehPdf, type Pecas } from "./juridico/pesquisa.ts";
import { SITUACOES_VERIFICACAO, VERIFICACOES } from "../shared/juridico.ts";
import { chaveNome, dataHora, reais, urlDaMatricula } from "../shared/formato.ts";

class Erro extends Error {
  constructor(public status: 400 | 401 | 403 | 404 | 409 | 422 | 429, msg: string) { super(msg); }
}
type Vars = { Variables: { usuario: auth.Usuario } };
type C = Context<Vars>;

const NUVEM = !!process.env.VERCEL;
const ENDERECO = process.env.APP_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "http://localhost:3200");
const HTTPS = NUVEM || ENDERECO.startsWith("https://");
const COOKIE = HTTPS ? "__Host-sessao" : "sessao";
const exige2fa = () => NUVEM || process.env.EXIGIR_2FA === "true";

const num = (v: unknown, nome: string, min = 0, max = 1e12): number | null => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) throw new Erro(422, `Valor inválido em "${nome}".`);
  return v;
};
const txt = (v: unknown, max = 2000): string | null => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const dia = (v: unknown, nome: string): string | null => {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v !== "string" || !/^\d{4}-\d\d-\d\d$/.test(v) || isNaN(Date.parse(v))) throw new Erro(422, `Data inválida em "${nome}".`);
  return v;
};
const urlOk = (v: unknown): string | null => {
  const t = txt(v, 1000);
  if (t && !/^https?:\/\//i.test(t)) throw new Erro(422, "O link precisa começar com http:// ou https://.");
  return t;
};

/** segurar mantém viva, na nuvem, uma tarefa que continua depois da resposta. aposLista roda depois que uma lista nova é gravada, sem segurar a resposta. */
export function criarApp(db: Db, aposLista: () => void = () => {}, pecas: Partial<Pecas> = {}, segurar: (p: Promise<unknown>) => void = () => {}) {
  const app = new Hono<Vars>();
  app.use(secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"], imgSrc: ["'self'", "data:", "blob:", "https://venda-imoveis.caixa.gov.br", FOTOS_PORTAL],
      connectSrc: ["'self'", "https://tiles.openfreemap.org"], workerSrc: ["'self'", "blob:"], fontSrc: ["'self'", "data:"], frameAncestors: ["'none'"],
    },
    xFrameOptions: "DENY",
  }));
  app.use(async (c, next) => { await next(); c.header("X-Robots-Tag", "noindex, nofollow"); });

  app.onError((e, c) => {
    if (e instanceof Erro) return c.json({ erro: e.message }, e.status);
    if (e instanceof FormatoMudou) return c.json({ erro: e.message }, 422);
    if (e instanceof AcessoRecusado) return c.json({ erro: e.message, recusada: true }, 409);
    console.error(e);
    return c.json({ erro: "Algo deu errado no servidor. Tente de novo." }, 500);
  });

  const api = new Hono<Vars>();
  api.use(bodyLimit({ maxSize: 20 * 1024 * 1024, onError: (c) => c.json({ erro: "Arquivo maior que 20 MB." }, 413) }));
  // Pedidos que gravam só são aceitos da própria ferramenta.
  api.use(async (c, next) => {
    if (c.req.method !== "GET" && c.req.header("x-achei") !== "1") throw new Erro(403, "Pedido recusado.");
    c.header("Cache-Control", "no-store");
    await next();
  });

  const corpo = async (c: C): Promise<any> => {
    const b = await c.req.json().catch(() => null);
    if (!b || typeof b !== "object") throw new Erro(400, "Pedido inválido.");
    return b;
  };
  /** Arquivo enviado. A tela compacta os grandes, porque a Vercel recusa pedidos acima de 4,5 MB. */
  const arquivo = async (c: C): Promise<Uint8Array> => {
    const b = new Uint8Array(await c.req.arrayBuffer());
    if (b[0] !== 0x1f || b[1] !== 0x8b) return b;
    try { return new Uint8Array(gunzipSync(b, { maxOutputLength: 60 * 1024 * 1024 })); } catch { throw new Erro(422, "O arquivo está corrompido ou é grande demais."); }
  };
  const registrar = (usuario: number | null, acao: string, alvo?: string | number | null, dados?: unknown) =>
    db.q("INSERT INTO registro (usuario_id,acao,alvo,dados) VALUES ($1,$2,$3,$4::text::jsonb)", [usuario, acao, alvo == null ? null : String(alvo), dados ? JSON.stringify(dados) : null]);
  const gravarCookie = (c: C, s: { token: string; segundos: number }) =>
    setCookie(c, COOKIE, s.token, { httpOnly: true, sameSite: "Lax", secure: HTTPS, path: "/", maxAge: s.segundos });

  // ---------- acesso ----------
  api.get("/sessao", async (c) => {
    const s = await auth.lerSessao(db, getCookie(c, COOKIE));
    const [{ n }] = await db.q<{ n: number }>("SELECT count(*)::int n FROM usuario");
    return c.json({ usuario: s?.etapa === "ok" ? s.usuario : null, falta2fa: s?.etapa === "2fa", primeiroAcesso: n === 0 && !NUVEM, exige2fa: exige2fa() });
  });

  api.post("/primeiro-acesso", async (c) => {
    // Na internet, qualquer um poderia chegar antes. Lá, o administrador vem com o banco enviado deste computador.
    if (NUVEM) throw new Erro(403, "O primeiro acesso é feito no computador, antes de enviar o banco.");
    const b = await corpo(c);
    const nome = txt(b.nome, 100), email = txt(b.email, 200)?.toLowerCase();
    if (!nome || !email || !/^\S+@\S+\.\S+$/.test(email)) throw new Erro(422, "Informe nome e e-mail válidos.");
    const ruim = auth.problemaNaSenha(b.senha);
    if (ruim) throw new Erro(422, ruim);
    const hash = await auth.gerarHash(b.senha);
    const r = await db.q<{ id: number }>("INSERT INTO usuario (nome,email,perfil,senha_hash) SELECT $1,$2,'admin',$3 WHERE NOT EXISTS (SELECT 1 FROM usuario) RETURNING id", [nome, email, hash]);
    if (!r.length) throw new Erro(403, "O primeiro acesso já foi feito. Peça acesso ao administrador.");
    gravarCookie(c, await auth.criarSessao(db, r[0].id, "ok"));
    await registrar(r[0].id, "Primeiro acesso");
    return c.json({ ok: true });
  });

  api.post("/entrar", async (c) => {
    const b = await corpo(c);
    const email = (txt(b.email, 200) ?? "").toLowerCase();
    if (auth.bloqueado(email)) throw new Erro(429, "Muitas tentativas. Aguarde 15 minutos.");
    const [u] = await db.q<any>("SELECT id, senha_hash, totp_ativo FROM usuario WHERE email=$1 AND ativo", [email]);
    if (!(await auth.conferirSenha(String(b.senha ?? "").slice(0, 200), u?.senha_hash ?? null))) {
      auth.errou(email);
      throw new Erro(401, "E-mail ou senha incorretos.");
    }
    auth.acertou(email);
    gravarCookie(c, await auth.criarSessao(db, u.id, u.totp_ativo ? "2fa" : "ok"));
    return c.json({ falta2fa: u.totp_ativo });
  });

  api.post("/entrar/codigo", async (c) => {
    const token = getCookie(c, COOKIE);
    const s = await auth.lerSessao(db, token);
    if (!s || s.etapa !== "2fa") throw new Erro(401, "Entre de novo com e-mail e senha.");
    const chave = `2fa:${s.usuario.id}`;
    if (auth.bloqueado(chave)) throw new Erro(429, "Muitas tentativas. Aguarde 15 minutos.");
    const [u] = await db.q<any>("SELECT totp_segredo FROM usuario WHERE id=$1", [s.usuario.id]);
    if (!auth.conferirTotp(u.totp_segredo, String((await corpo(c)).codigo ?? ""))) { auth.errou(chave); throw new Erro(401, "Código incorreto."); }
    auth.acertou(chave);
    await db.q("DELETE FROM sessao WHERE token_hash=$1", [auth.hashToken(token!)]);
    gravarCookie(c, await auth.criarSessao(db, s.usuario.id, "ok"));
    return c.json({ ok: true });
  });

  api.post("/sair", async (c) => {
    const t = getCookie(c, COOKIE);
    if (t) await db.q("DELETE FROM sessao WHERE token_hash=$1", [auth.hashToken(t)]);
    deleteCookie(c, COOKIE, { path: "/", secure: HTTPS });
    return c.json({ ok: true });
  });

  api.post("/convite", async (c) => {
    const b = await corpo(c);
    const ruim = auth.problemaNaSenha(b.senha);
    if (ruim) throw new Erro(422, ruim);
    const hash = await auth.gerarHash(b.senha);
    const [u] = await db.q<any>(
      `UPDATE usuario SET senha_hash=$2, convite_hash=NULL, convite_expira=NULL WHERE convite_hash=$1 AND convite_expira > now() AND ativo RETURNING id, totp_ativo`,
      [auth.hashToken(String(b.token ?? "")), hash]);
    if (!u) throw new Erro(403, "Convite inválido ou vencido. Peça um novo ao administrador.");
    await db.q("DELETE FROM sessao WHERE usuario_id=$1", [u.id]);
    gravarCookie(c, await auth.criarSessao(db, u.id, u.totp_ativo ? "2fa" : "ok"));
    await registrar(u.id, "Definiu a senha pelo convite");
    return c.json({ falta2fa: u.totp_ativo });
  });

  // Daqui para baixo, só com sessão completa.
  api.use(async (c, next) => {
    const s = await auth.lerSessao(db, getCookie(c, COOKIE));
    if (!s || s.etapa !== "ok") throw new Erro(401, "Entre para continuar.");
    if (exige2fa() && !s.usuario.totp_ativo && !c.req.path.startsWith("/api/conta/")) throw new Erro(403, "Ative a verificação em duas etapas para continuar.");
    c.set("usuario", s.usuario);
    await next();
  });
  const exigir = (c: C, ...perfis: Perfil[]) => {
    if (!perfis.includes(c.get("usuario").perfil)) throw new Erro(403, perfis.length === 1 ? "Só o administrador pode fazer isso." : "Seu perfil é só de leitura.");
  };
  const idDe = (c: C) => { const n = Number(c.req.param("id")); if (!Number.isInteger(n) || n < 1) throw new Erro(404, "Não encontrado."); return n; };

  api.post("/conta/2fa/iniciar", async (c) => {
    const u = c.get("usuario");
    if (u.totp_ativo) throw new Erro(409, "A verificação em duas etapas já está ativa.");
    const segredo = auth.novoSegredo();
    await db.q("UPDATE usuario SET totp_segredo=$2 WHERE id=$1", [u.id, segredo]);
    const uri = `otpauth://totp/${encodeURIComponent(`Arremi:${u.email}`)}?secret=${segredo}&issuer=${encodeURIComponent("Arremi")}`;
    return c.json({ segredo, qr: await QRCode.toDataURL(uri, { margin: 1, width: 200 }) });
  });
  api.post("/conta/2fa/confirmar", async (c) => {
    const u = c.get("usuario");
    const [r] = await db.q<any>("SELECT totp_segredo FROM usuario WHERE id=$1", [u.id]);
    if (!r.totp_segredo || !auth.conferirTotp(r.totp_segredo, String((await corpo(c)).codigo ?? ""))) throw new Erro(422, "Código incorreto. Confira a hora do celular.");
    await db.q("UPDATE usuario SET totp_ativo=true WHERE id=$1", [u.id]);
    await registrar(u.id, "Ativou a verificação em duas etapas");
    return c.json({ ok: true });
  });

  // ---------- situação dos dados ----------
  async function situacaoFontes() {
    const fontes = await db.q<any>(
      `SELECT f.*, (SELECT max(fim) FROM coleta c WHERE c.fonte=f.id AND c.situacao='ok') AS ultima_boa,
         (SELECT row_to_json(c) FROM coleta c WHERE c.fonte=f.id ORDER BY id DESC LIMIT 1) AS ultima,
         (SELECT count(*)::int FROM oferta o WHERE o.fonte=f.id AND o.ativa) AS ativos FROM fonte f ORDER BY f.id`);
    return fontes.map((f) => {
      const atraso = !f.ultima_boa || Date.now() - +new Date(f.ultima_boa) > f.prazo_horas * 3600_000;
      const estado = !f.ativa ? "desligada" : f.ultima?.situacao === "rodando" ? "rodando" : ["erro", "recusada"].includes(f.ultima?.situacao) ? f.ultima.situacao : atraso ? "atrasada" : "ok";
      return { ...f, estado };
    });
  }
  api.get("/situacao", async (c) => {
    const f = (await situacaoFontes()).filter((x) => x.ativa);
    const boas = f.map((x) => x.ultima_boa).filter(Boolean).map((x) => +new Date(x));
    return c.json({ atualizado: boas.length ? new Date(Math.max(...boas)) : null, problemas: f.filter((x) => x.estado !== "ok" && x.estado !== "rodando").map((x) => ({ nome: x.nome, estado: x.estado, ultima_boa: x.ultima_boa })) });
  });

  // ---------- painel ----------
  const SQL_PENDENCIAS = `(NOT a.edital_lido)::int + (NOT a.matricula_lida)::int + (a.dividas IS NULL)::int + (a.ocupacao IS NULL)::int
     + ((SELECT count(*) FROM comparavel k WHERE k.oferta_id=o.id) < 3)::int`;
  api.get("/painel", async (c) => {
    const u = c.get("usuario");
    const p = await lerPremissas(db);
    const q = new URLSearchParams({ raio: String(p.raioKm) });
    const conta = async (extra: Record<string, string>) => {
      const f = await montar(db, new URLSearchParams({ ...Object.fromEntries(q), ...extra }));
      return (await db.q<{ n: number }>(`SELECT count(*)::int n ${DE} ${onde(f.conds)}`, f.params))[0].n;
    };
    const base = await montar(db, new URLSearchParams({ ...Object.fromEntries(q), selo: "vale" }));
    const [total, vale, novas, queda, semana] = [await conta({}), await conta({ selo: "vale" }), await conta({ novas: "1" }), await conta({ queda: "1" }), await conta({ dias: "7" })];
    return c.json({
      raio: p.raioKm,
      temPremissas: (await db.q("SELECT 1 FROM premissas LIMIT 1")).length > 0,
      numeros: { total, vale, novas, queda, semana },
      comigo: await db.q(
        `SELECT o.id,o.tipo,o.bairro,o.endereco,coalesce(m.nome,o.cidade) cidade,a.etapa,a.prazo::text prazo,c.proxima_data,${SQL_PENDENCIAS} AS pendencias ${DE}
         WHERE a.responsavel_id=$1 AND a.etapa IN ('triagem','analise','aprovado','lance') ORDER BY a.prazo NULLS LAST, c.proxima_data NULLS LAST LIMIT 10`, [u.id]),
      melhores: await db.q(`SELECT ${CAMPOS_LISTA(base.dist)} ${DE} ${onde(base.conds)} ORDER BY c.ret_desf DESC NULLS LAST LIMIT 10`, base.params),
      datas: await db.q(
        `SELECT o.id,o.tipo,o.bairro,coalesce(m.nome,o.cidade) cidade,e.tipo etapa_venda,e.data,e.minimo,a.etapa ${DE} JOIN etapa e ON e.oferta_id=o.id
         WHERE a.etapa IN ('triagem','analise','aprovado','lance') AND e.data BETWEEN now() AND now()+interval '14 days' ORDER BY e.data LIMIT 20`),
      mudancas: await db.q(
        `SELECT h.id,h.oferta_id,h.campo,h.antigo,h.novo,h.em,o.tipo,o.bairro,coalesce(m.nome,o.cidade) cidade ${DE} JOIN historico h ON h.oferta_id=o.id
         WHERE a.etapa IN ('triagem','analise','aprovado','lance') AND h.em > now()-interval '14 days' ORDER BY h.id DESC LIMIT 10`),
      coletas: (await situacaoFontes()).filter((f) => f.ativa).map((f) => ({ nome: f.nome, estado: f.estado, ultima_boa: f.ultima_boa, mensagem: f.ultima?.mensagem ?? null })),
    });
  });

  // ---------- leilões ----------
  const consulta = (c: C) => new URL(c.req.url).searchParams;
  api.get("/ofertas", async (c) => {
    const q = consulta(c);
    const f = await montar(db, q);
    const tam = 50, pagina = Math.max(1, Math.floor(Number(q.get("pagina")) || 1));
    const [{ n }] = await db.q<{ n: number }>(`SELECT count(*)::int n ${DE} ${onde(f.conds)}`, f.params);
    const itens = n ? await db.q(`SELECT ${CAMPOS_LISTA(f.dist)} ${DE} ${onde(f.conds)} ORDER BY ${f.ordem}, o.id LIMIT ${tam} OFFSET ${(pagina - 1) * tam}`, f.params) : [];
    return c.json({ total: n, pagina, paginas: Math.ceil(n / tam), itens, sugestao: n ? null : await filtroQueMaisRestringe(db, f) });
  });

  api.get("/ofertas/mapa", async (c) => {
    const f = await montar(db, consulta(c));
    const [{ n }] = await db.q<{ n: number }>(`SELECT count(*)::int n ${DE} ${onde(f.conds)}`, f.params);
    // Sem posição própria, o imóvel aparece no centro da cidade, e a tela diz isso.
    const itens = await db.q(
      `SELECT o.id,o.fonte,o.codigo,o.foto,o.tipo,o.endereco,o.bairro,o.uf,coalesce(m.nome,o.cidade) cidade,o.modalidade,o.local_confirmado,c.selo,c.motivo,c.fraca,c.preco,c.desconto,c.ret_fav,c.ret_desf,c.proxima_data,
         coalesce(o.lat,m.lat) lat,coalesce(o.lon,m.lon) lon,CASE WHEN o.lat IS NULL THEN 'cidade' ELSE o.precisao END precisao, ${f.dist} AS dist ${DE}
       ${onde([...f.conds, { chave: "", rotulo: "", sql: "coalesce(o.lat,m.lat) IS NOT NULL" }])} ORDER BY ${f.ordem}, o.id LIMIT 6000`, f.params);
    return c.json({ total: n, itens });
  });

  api.get("/ofertas/csv", async (c) => {
    const f = await montar(db, consulta(c));
    const r = await db.q<any>(`SELECT ${CAMPOS_LISTA(f.dist)} ${DE} ${onde(f.conds)} ORDER BY ${f.ordem}, o.id LIMIT 20000`, f.params);
    // Aspas em tudo e apóstrofo antes de =, +, - e @, para a planilha não executar texto vindo da fonte.
    const cel = (v: unknown) => { const s = v == null ? "" : typeof v === "number" ? String(Math.round(v * 10000) / 10000).replace(".", ",") : String(v); return `"${(typeof v === "string" && /^[=+\-@\t]/.test(s) ? "'" + s : s).replace(/"/g, '""')}"`; };
    const cols: [string, (o: any) => unknown][] = [
      ["Selo", (o) => o.selo], ["Fonte", (o) => o.fonte], ["Código", (o) => `n. ${o.codigo}`], ["Tipo", (o) => o.tipo], ["Endereço", (o) => o.endereco], ["Bairro", (o) => o.bairro],
      ["Cidade", (o) => o.cidade], ["UF", (o) => o.uf], ["Distância (km)", (o) => o.dist], ["Modalidade", (o) => o.modalidade],
      ["Próxima data", (o) => (o.proxima_data ? dataHora(o.proxima_data) : null)], ["Mínimo (R$)", (o) => o.preco], ["Avaliação (R$)", (o) => o.avaliacao],
      ["Desconto", (o) => o.desconto], ["Retorno favorável", (o) => o.ret_fav], ["Retorno desfavorável", (o) => o.ret_desf],
      ["Lance máximo favorável (R$)", (o) => o.lance_fav], ["Lance máximo desfavorável (R$)", (o) => o.lance_desf], ["Área (m²)", areaUtil], ["Link", (o) => o.link], ["Matrícula (PDF)", (o) => o.matricula_url ?? urlDaMatricula(o)], ["O que se vende", (o) => o.parcial ?? "Imóvel inteiro"],
    ];
    const linhas = [cols.map(([n]) => cel(n)).join(";"), ...r.map((o) => cols.map(([, fn]) => cel(fn(o))).join(";"))];
    await registrar(c.get("usuario").id, "Exportou CSV", null, { linhas: r.length });
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", 'attachment; filename="leiloes.csv"');
    return c.body("\uFEFF" + linhas.join("\r\n"));
  });

  async function oferta(id: number) {
    const [o] = await db.q<any>(
      `SELECT o.*, coalesce(m.nome,o.cidade) cidade, m.dist_km, m.tempo_min, m.dist_estimada, m.populacao, m.area_km2, m.itbi AS itbi_municipio, m.lat, m.lon,
         c.selo,c.motivo,c.fraca,c.preco,c.etapa_preco,c.proxima_data,c.proxima_minimo,c.proxima_tipo,c.revenda,c.desconto,c.ret_fav,c.ret_desf,c.ano_fav,c.ano_desf,c.lance_fav,c.lance_desf,
         (SELECT count(*)::int FROM oferta x WHERE x.municipio=o.municipio AND x.ativa) AS abertas_cidade, d.nome AS detalhe_autor
       FROM oferta o LEFT JOIN municipio m ON m.codigo=o.municipio LEFT JOIN calculo c ON c.oferta_id=o.id LEFT JOIN usuario d ON d.id=o.detalhe_por WHERE o.id=$1`, [id]);
    if (!o) throw new Erro(404, "Oferta não encontrada.");
    return o;
  }
  const garantirAnalise = (id: number, u: number) => db.q("INSERT INTO analise (oferta_id,atualizado_por) VALUES ($1,$2) ON CONFLICT DO NOTHING", [id, u]);

  api.get("/ofertas/:id", async (c) => {
    const id = idDe(c);
    const o = await oferta(id);
    const [analise] = await db.q<any>(
      `SELECT a.*, a.prazo::text prazo, a.lance_data::text lance_data, r.nome responsavel, p.nome aprovador, t.nome atualizador FROM analise a
       LEFT JOIN usuario r ON r.id=a.responsavel_id LEFT JOIN usuario p ON p.id=a.aprovado_por LEFT JOIN usuario t ON t.id=a.atualizado_por WHERE a.oferta_id=$1`, [id]);
    return c.json({
      oferta: { ...o, area: areaUtil(o) },
      etapas: await db.q("SELECT tipo,data,minimo FROM etapa WHERE oferta_id=$1 ORDER BY tipo", [id]),
      analise: analise ?? null,
      // O mesmo imóvel pode estar em mais de um anúncio ou fonte: compara só os números da matrícula, na mesma cidade.
      repetidas: o.matricula && o.municipio ? await db.q(
        `SELECT x.id, f.nome fonte, x.modalidade, c.preco, c.proxima_data FROM oferta x JOIN fonte f ON f.id=x.fonte LEFT JOIN calculo c ON c.oferta_id=x.id
         WHERE x.ativa AND x.id<>$1 AND x.municipio=$2 AND regexp_replace(x.matricula,'\\D','','g')=$3 ORDER BY c.preco NULLS LAST LIMIT 5`, [id, o.municipio, String(o.matricula).replace(/\D/g, "") || "-"]) : [],
      historico: await db.q("SELECT id,campo,antigo,novo,em FROM historico WHERE oferta_id=$1 ORDER BY id DESC LIMIT 100", [id]),
      comparaveis: await db.q("SELECT k.id,k.endereco,k.area,k.preco,k.data::text AS data,k.link,k.em,u.nome autor FROM comparavel k JOIN usuario u ON u.id=k.usuario_id WHERE oferta_id=$1 ORDER BY k.id", [id]),
      comentarios: await db.q("SELECT k.id,k.texto,k.em,u.nome autor FROM comentario k JOIN usuario u ON u.id=k.usuario_id WHERE oferta_id=$1 ORDER BY k.id DESC", [id]),
      versoes: await db.q("SELECT v.id,v.lance,v.dados,v.em,u.nome autor FROM analise_versao v JOIN usuario u ON u.id=v.usuario_id WHERE oferta_id=$1 ORDER BY v.id DESC LIMIT 20", [id]),
      premissas: analise?.premissas_fixas ? { ...PREMISSAS_PADRAO, ...analise.premissas_fixas } : await lerPremissas(db),
      equipe: await db.q("SELECT id,nome,perfil FROM usuario WHERE ativo AND perfil <> 'leitor' ORDER BY nome"),
    });
  });

  // Lê o texto que a pessoa copiou da página oficial. Só interpreta; quem grava é a rota seguinte, depois da conferência.
  api.post("/ofertas/:id/detalhe/ler", async (c) => {
    exigir(c, "admin", "analista");
    const o = await oferta(idDe(c));
    const t = txt((await corpo(c)).texto, 60_000);
    if (!t) throw new Erro(422, "Cole o texto da página do imóvel.");
    const d = lerDetalheCaixa(t);
    if (d.codigo && d.codigo !== o.codigo) throw new Erro(422, `O texto é do imóvel ${d.codigo}, mas esta ficha é do ${o.codigo}.`);
    if (!d.etapas.length && !d.avaliacao) throw new Erro(422, "Não encontrei datas nem valores neste texto. Copie a página inteira do imóvel ou preencha os campos à mão.");
    return c.json(d);
  });

  api.put("/ofertas/:id/detalhe", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), u = c.get("usuario"), b = await corpo(c), o = await oferta(id);
    const etapas: EtapaVenda[] = (Array.isArray(b.etapas) ? b.etapas : []).slice(0, 2).map((e: any) => {
      if (!["1", "2", "unica"].includes(e?.tipo)) throw new Erro(422, "Etapa de venda inválida.");
      if (e.data && isNaN(+new Date(e.data))) throw new Erro(422, "Data da etapa inválida.");
      return { tipo: e.tipo, data: e.data ? new Date(e.data).toISOString() : null, minimo: num(e.minimo, "mínimo") };
    });
    if (new Set(etapas.map((e) => e.tipo)).size !== etapas.length) throw new Erro(422, "Etapa de venda repetida.");
    const antes = await db.q<any>("SELECT tipo,data,minimo FROM etapa WHERE oferta_id=$1", [id]);
    const nomes = { "1": "1º leilão", "2": "2º leilão", unica: "Venda" } as const;
    let municipio = o.municipio;
    if (b.municipio !== undefined && b.municipio !== o.municipio) {
      if (!(await db.q("SELECT 1 FROM municipio WHERE codigo=$1", [num(b.municipio, "município")])).length) throw new Erro(422, "Município não encontrado.");
      municipio = b.municipio;
    }
    await db.tx(async (t) => {
      const anota = (campo: string, a: string | null, n: string | null) => a === n ? null : t.q("INSERT INTO historico (oferta_id,campo,antigo,novo) VALUES ($1,$2,$3,$4)", [id, campo, a, n]);
      for (const e of etapas) {
        const v = antes.find((x) => x.tipo === e.tipo);
        await anota(`${nomes[e.tipo]}, data`, v?.data ? dataHora(v.data) : null, e.data ? dataHora(e.data) : null);
        await anota(`${nomes[e.tipo]}, mínimo`, v?.minimo ? reais(v.minimo) : null, e.minimo ? reais(e.minimo) : null);
      }
      if (etapas.length) {
        await t.q("DELETE FROM etapa WHERE oferta_id=$1", [id]);
        for (const e of etapas) await t.q("INSERT INTO etapa VALUES ($1,$2,$3,$4)", [id, e.tipo, e.data, e.minimo]);
      }
      await t.q(
        `UPDATE oferta SET area_total=$2,area_privativa=$3,area_terreno=$4,quartos=$5,vagas=$6,matricula=$7,cep=$8,leiloeiro=$9,pagamento=$10,regra_dividas=$11,gravame=$12,
           endereco=coalesce($13,endereco),bairro=coalesce($14,bairro),municipio=$15,local_confirmado=$16,avaliacao=coalesce($17,avaliacao),edital_url=coalesce($18,edital_url),detalhe_em=now(),detalhe_por=$19 WHERE id=$1`,
        [id, num(b.area_total, "área total"), num(b.area_privativa, "área privativa"), num(b.area_terreno, "área do terreno"), num(b.quartos, "quartos", 0, 100), num(b.vagas, "vagas", 0, 100),
          txt(b.matricula, 200), txt(b.cep, 9), txt(b.leiloeiro, 200), txt(b.pagamento), txt(b.regra_dividas), typeof b.gravame === "boolean" ? b.gravame : null,
          txt(b.endereco, 500), txt(b.bairro, 200), municipio, o.local_confirmado || b.local_confirmado === true, num(b.avaliacao, "avaliação"), urlOk(b.edital_url), u.id]);
    });
    await recalcular(db, [id]);
    await registrar(u.id, "Atualizou os dados da oferta", id);
    return c.json({ ok: true });
  });

  function lerAjustes(v: any): Ajustes {
    const a: any = {};
    for (const k of ["comissao", "itbi", "corretagem", "imposto"]) { const n = num(v?.[k], k, 0, 1); if (n != null) a[k] = n; }
    const r = num(v?.registro, "registro"); if (r != null) a.registro = r;
    for (const cen of ["fav", "desf"]) {
      const x: any = {};
      for (const k of ["dividas", "obra", "custoMensal"]) { const n = num(v?.[cen]?.[k], k); if (n != null) x[k] = n; }
      const m = num(v?.[cen]?.meses, "prazo", 1, 120); if (m != null) x.meses = m;
      if (Object.keys(x).length) a[cen] = x;
    }
    return a;
  }

  function lerSimulacao(v: any) {
    const s: Record<string, number> = {};
    for (const [k, [min, max]] of Object.entries(LIMITES)) { const n = num(v?.[k], "simulação", min, max); if (n != null) s[k] = n; }
    return s;
  }

  api.patch("/ofertas/:id/analise", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), u = c.get("usuario"), b = await corpo(c);
    await oferta(id);
    await garantirAnalise(id, u.id);
    const [a] = await db.q<any>("SELECT aprovado_em FROM analise WHERE oferta_id=$1", [id]);
    const contas = ["dividas", "preco_m2", "ajustes"].some((k) => k in b);
    if (a.aprovado_em && contas && u.perfil !== "admin") throw new Erro(403, "O lance já foi aprovado. Só o administrador muda os números.");
    const campos: Record<string, (v: any) => unknown> = {
      responsavel_id: (v) => num(v, "responsável"), prazo: (v) => dia(v, "prazo"), edital_lido: (v) => v === true, matricula_lida: (v) => v === true,
      dividas: (v) => num(v, "dívidas"), ocupacao: (v) => (["desocupado", "ocupado"].includes(v) ? v : null), preco_m2: (v) => num(v, "preço por m²", 1, 1e6),
      ajustes: (v) => JSON.stringify(lerAjustes(v)), simulacao: (v) => JSON.stringify(lerSimulacao(v)),
    };
    const vals: unknown[] = [id, u.id], sets: string[] = [];
    for (const [k, fn] of Object.entries(campos)) if (k in b) { vals.push(fn(b[k])); sets.push(`${k}=$${vals.length}${k === "ajustes" || k === "simulacao" ? "::text::jsonb" : ""}`); }
    if (!sets.length) throw new Erro(422, "Nada para salvar.");
    if (b.responsavel_id && !(await db.q("SELECT 1 FROM usuario WHERE id=$1 AND ativo AND perfil<>'leitor'", [b.responsavel_id])).length) throw new Erro(422, "Responsável inválido.");
    await db.q(`UPDATE analise SET ${sets.join(",")}, atualizado_por=$2, atualizado_em=now() WHERE oferta_id=$1`, vals);
    if ("dividas" in b) {
      // Dívida apurada vale nos dois cenários, no lugar da premissa.
      const d = num(b.dividas, "dívidas");
      await db.q(
        d == null
          ? `UPDATE analise SET ajustes = (ajustes #- '{fav,dividas}') #- '{desf,dividas}' WHERE oferta_id=$1`
          : `UPDATE analise SET ajustes = ajustes || jsonb_build_object('fav', coalesce(ajustes->'fav','{}'::jsonb) || jsonb_build_object('dividas',$2::float8), 'desf', coalesce(ajustes->'desf','{}'::jsonb) || jsonb_build_object('dividas',$2::float8)) WHERE oferta_id=$1`,
        d == null ? [id] : [id, d]);
    }
    if (contas) await recalcular(db, [id]);
    return c.json({ ok: true });
  });

  api.post("/ofertas/:id/versoes", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), b = await corpo(c), u = c.get("usuario");
    await oferta(id);
    const lance = num(b.lance, "lance", 1);
    if (!lance) throw new Erro(422, "Informe o lance.");
    if (JSON.stringify(b.dados ?? {}).length > 20_000) throw new Erro(422, "Análise grande demais.");
    await db.q("INSERT INTO analise_versao (oferta_id,usuario_id,lance,dados) VALUES ($1,$2,$3,$4::text::jsonb)", [id, u.id, lance, JSON.stringify(b.dados ?? {})]);
    return c.json({ ok: true });
  });
  api.post("/ofertas/:id/comentarios", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), t = txt((await corpo(c)).texto, 4000);
    await oferta(id);
    if (!t) throw new Erro(422, "Escreva o comentário.");
    await db.q("INSERT INTO comentario (oferta_id,usuario_id,texto) VALUES ($1,$2,$3)", [id, c.get("usuario").id, t]);
    return c.json({ ok: true });
  });
  api.post("/ofertas/:id/comparaveis", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), b = await corpo(c), end = txt(b.endereco, 300), area = num(b.area, "área", 1, 1e7), preco = num(b.preco, "preço", 1);
    await oferta(id);
    if (!end || !area || !preco) throw new Erro(422, "Informe endereço, área e preço do comparável.");
    await db.q("INSERT INTO comparavel (oferta_id,endereco,area,preco,data,link,usuario_id) VALUES ($1,$2,$3,$4,$5,$6,$7)", [id, end, area, preco, dia(b.data, "data"), urlOk(b.link), c.get("usuario").id]);
    return c.json({ ok: true });
  });
  api.delete("/ofertas/:id/comparaveis/:cid", async (c) => {
    exigir(c, "admin", "analista");
    await db.q("DELETE FROM comparavel WHERE id=$1 AND oferta_id=$2", [Number(c.req.param("cid")) || 0, idDe(c)]);
    return c.json({ ok: true });
  });

  // ---------- jurídico e débitos ----------
  const pesquisa = criarPesquisa(db, pecas, segurar);
  api.get("/ofertas/:id/juridico", async (c) => { const id = idDe(c); await oferta(id); return c.json(await pesquisa.ver(id)); });
  // Sem corpo, baixa a matrícula da Caixa. Com corpo, lê o PDF enviado.
  api.post("/ofertas/:id/juridico/pesquisar", async (c) => {
    exigir(c, "admin", "analista");
    const o = await oferta(idDe(c)), u = c.get("usuario"), b = await arquivo(c);
    if (b.length && !ehPdf(b)) throw new Erro(422, "O arquivo precisa ser um PDF.");
    if (!b.length && !urlDaMatricula(o)) throw new Erro(422, "Esta fonte não publica a matrícula. Baixe o PDF na página do anúncio ou nos anexos do edital e envie aqui.");
    if (!(await pesquisa.pedir(o, u.id, b.length ? b : null))) throw new Erro(409, "A pesquisa deste imóvel já está em andamento.");
    await registrar(u.id, b.length ? "Enviou a matrícula e pesquisou" : "Pesquisou a matrícula", o.id);
    return c.json({ ok: true });
  });
  api.put("/ofertas/:id/juridico/verificacoes/:item", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), item = c.req.param("item") ?? "", b = await corpo(c);
    if (!Object.hasOwn(VERIFICACOES, item)) throw new Erro(404, "Consulta desconhecida.");
    await oferta(id);
    if (b.situacao == null) await db.q("DELETE FROM verificacao WHERE oferta_id=$1 AND item=$2", [id, item]);
    else {
      if (!Object.hasOwn(SITUACOES_VERIFICACAO, b.situacao)) throw new Erro(422, "Situação inválida.");
      const valor = b.situacao === "debito" && VERIFICACOES[item as keyof typeof VERIFICACOES].valor ? num(b.valor, "valor") : null;
      await db.q(`INSERT INTO verificacao (oferta_id,item,situacao,valor,nota,por) VALUES ($1,$2,$3,$4,$5,$6)
        ON CONFLICT (oferta_id,item) DO UPDATE SET situacao=$3, valor=$4, nota=$5, por=$6, em=now()`, [id, item, b.situacao, valor, txt(b.nota, 1000), c.get("usuario").id]);
    }
    return c.json({ ok: true });
  });

  // ---------- funil ----------
  api.post("/ofertas/:id/mover", async (c) => {
    exigir(c, "admin", "analista");
    const id = idDe(c), b = await corpo(c), u = c.get("usuario"), para = b.etapa as EtapaFunil;
    if (!(para in FUNIL)) throw new Erro(422, "Etapa inválida.");
    await oferta(id);
    await garantirAnalise(id, u.id);
    const [a] = await db.q<any>(`SELECT a.*, (SELECT count(*)::int FROM comparavel k WHERE k.oferta_id=a.oferta_id) comps FROM analise a WHERE oferta_id=$1`, [id]);
    const admin = u.perfil === "admin";
    if (!admin && (["aprovado", "lance", "arrematado", "perdido"].includes(para) || ["aprovado", "lance", "arrematado", "perdido"].includes(a.etapa))) {
      throw new Erro(403, "Só o administrador aprova lances e muda análises aprovadas.");
    }
    const sets: Record<string, unknown> = { etapa: para };
    if (para === "analise" && !a.responsavel_id) throw new Erro(422, "Defina o responsável antes de mover para Em análise.");
    if (para === "aprovado") {
      const falta = [!a.responsavel_id && "responsável", !a.edital_lido && "edital", !a.matricula_lida && "matrícula", a.dividas == null && "dívidas", !a.ocupacao && "ocupação", a.comps < 3 && `comparáveis (${a.comps} de 3)`].filter(Boolean);
      if (falta.length) throw new Erro(422, `Falta apurar: ${falta.join(", ")}.`);
      const lance = num(b.lance_aprovado, "lance aprovado", 1);
      if (!lance) throw new Erro(422, "Informe o lance máximo aprovado.");
      Object.assign(sets, { lance_aprovado: lance, aprovado_por: u.id, aprovado_em: new Date().toISOString(), premissas_fixas: JSON.stringify(await lerPremissas(db)) });
    }
    if (["lance", "arrematado", "perdido"].includes(para) && !a.lance_aprovado) throw new Erro(422, "O lance ainda não foi aprovado.");
    if (para === "lance") {
      const v = num(b.lance_valor, "valor do lance", 1), d = dia(b.lance_data, "data do lance");
      if (!v || !d) throw new Erro(422, "Informe o valor e a data do lance.");
      if (v > a.lance_aprovado) throw new Erro(422, `O lance passa do máximo aprovado (${reais(a.lance_aprovado)}).`);
      Object.assign(sets, { lance_valor: v, lance_data: d });
    }
    if (para === "arrematado" || para === "perdido") {
      if (!a.lance_valor) throw new Erro(422, "Registre o lance antes do resultado.");
      sets.valor_final = num(b.valor_final, "valor final", 1);
    }
    if (para === "descartado") {
      if (!(MOTIVOS_DESCARTE as readonly string[]).includes(b.motivo)) throw new Erro(422, "Escolha o motivo do descarte.");
      sets.motivo_descarte = b.motivo;
    }
    // Voltar para triagem ou análise desfaz a aprovação.
    if (para === "triagem" || para === "analise") Object.assign(sets, { lance_aprovado: null, aprovado_por: null, aprovado_em: null, premissas_fixas: null, motivo_descarte: null, lance_valor: null, lance_data: null, valor_final: null });
    const ks = Object.keys(sets);
    await db.q(`UPDATE analise SET ${ks.map((k, i) => `${k}=$${i + 3}${k === "premissas_fixas" ? "::text::jsonb" : ""}`).join(",")}, atualizado_por=$2, atualizado_em=now() WHERE oferta_id=$1`, [id, u.id, ...ks.map((k) => sets[k])]);
    await registrar(u.id, `Moveu para ${FUNIL[para]}`, id, { ...sets, premissas_fixas: undefined });
    await recalcular(db, [id]);
    return c.json({ ok: true });
  });

  api.get("/funil", async (c) =>
    c.json({
      itens: await db.q(
        `SELECT ${CAMPOS_LISTA("m.dist_km")},a.prazo::text prazo,a.responsavel_id,a.lance_aprovado,a.lance_valor,a.valor_final,a.motivo_descarte,${SQL_PENDENCIAS} AS pendencias ${DE}
         WHERE a.etapa IS NOT NULL AND (a.etapa NOT IN ('descartado','arrematado','perdido') OR a.atualizado_em > now()-interval '90 days') ORDER BY c.proxima_data NULLS LAST, o.id`),
      motivos: await db.q("SELECT motivo_descarte motivo, count(*)::int n FROM analise WHERE etapa='descartado' GROUP BY 1 ORDER BY 2 DESC"),
      equipe: await db.q("SELECT id,nome FROM usuario WHERE ativo AND perfil<>'leitor' ORDER BY nome"),
    }));

  // ---------- filtros salvos e municípios ----------
  api.get("/filtros", async (c) => c.json(await db.q("SELECT id,nome,consulta FROM filtro_salvo WHERE usuario_id=$1 ORDER BY nome", [c.get("usuario").id])));
  api.post("/filtros", async (c) => {
    const b = await corpo(c), nome = txt(b.nome, 60);
    if (!nome) throw new Erro(422, "Dê um nome ao filtro.");
    await db.q("INSERT INTO filtro_salvo (usuario_id,nome,consulta) VALUES ($1,$2,$3)", [c.get("usuario").id, nome, String(b.consulta ?? "").slice(0, 2000)]);
    return c.json({ ok: true });
  });
  api.delete("/filtros/:id", async (c) => { await db.q("DELETE FROM filtro_salvo WHERE id=$1 AND usuario_id=$2", [idDe(c), c.get("usuario").id]); return c.json({ ok: true }); });

  api.get("/municipios", async (c) => {
    const k = chaveNome(c.req.query("q") ?? ""), cod = Number(c.req.query("codigo"));
    if (cod) return c.json(await db.q("SELECT codigo,nome,uf FROM municipio WHERE codigo=$1", [cod]));
    if (k.length < 2) return c.json([]);
    return c.json(await db.q("SELECT codigo,nome,uf FROM municipio WHERE chave LIKE $1 ORDER BY (chave=$2) DESC, dist_km NULLS LAST LIMIT 12", [`${k}%`, k]));
  });
  api.patch("/municipios/:id", async (c) => {
    exigir(c, "admin");
    const id = idDe(c), b = await corpo(c);
    if ("itbi" in b) await db.q("UPDATE municipio SET itbi=$2 WHERE codigo=$1", [id, num(b.itbi, "ITBI", 0, 0.2)]);
    if ("monitorado" in b) await db.q("UPDATE municipio SET monitorado=$2 WHERE codigo=$1", [id, b.monitorado === true]);
    await recalcular(db, (await db.q<{ id: number }>("SELECT id FROM oferta WHERE municipio=$1 AND ativa", [id])).map((x) => x.id));
    await registrar(c.get("usuario").id, "Alterou município", id, b);
    return c.json({ ok: true });
  });

  // ---------- fontes e coletas ----------
  api.get("/fontes", async (c) => {
    const p = await lerPremissas(db);
    return c.json({
      raio: p.raioKm,
      fontes: await situacaoFontes(),
      coletas: await db.q("SELECT c.*, f.nome FROM coleta c JOIN fonte f ON f.id=c.fonte ORDER BY c.id DESC LIMIT 30"),
      qualidade: await db.q(
        `SELECT f.nome, count(*)::int total, count(*) FILTER (WHERE c.proxima_data IS NOT NULL)::int com_data, count(o.cep)::int com_cep,
           count(coalesce(o.area_privativa,o.area_total,o.area_terreno))::int com_area, count(*) FILTER (WHERE o.modalidade='Leilão SFI')::int sfi,
           count(*) FILTER (WHERE o.modalidade='Leilão SFI' AND EXISTS (SELECT 1 FROM etapa e WHERE e.oferta_id=o.id AND e.tipo='2'))::int com_segundo
         FROM oferta o JOIN fonte f ON f.id=o.fonte JOIN calculo c ON c.oferta_id=o.id WHERE o.ativa GROUP BY f.nome ORDER BY 2 DESC`),
      cidades: await db.q(
        `SELECT m.codigo,m.nome,m.uf,m.dist_km,m.tempo_min,m.dist_estimada,m.populacao,m.itbi,m.monitorado,count(o.id)::int abertas,
           count(*) FILTER (WHERE c.selo='vale')::int vale,
           count(*) FILTER (WHERE o.modalidade='Leilão SFI' AND NOT EXISTS (SELECT 1 FROM etapa e WHERE e.oferta_id=o.id AND e.tipo='2'))::int sem_segundo
         FROM municipio m LEFT JOIN oferta o ON o.municipio=m.codigo AND o.ativa LEFT JOIN calculo c ON c.oferta_id=o.id
         WHERE m.monitorado OR m.dist_km <= $1 GROUP BY m.codigo HAVING m.monitorado OR count(o.id)>0 ORDER BY m.dist_km`, [p.raioKm]),
    });
  });
  const bytesDe = async (c: C) => { const b = await arquivo(c); if (!b.length) throw new Erro(422, "O arquivo está vazio."); return b; };
  api.post("/fontes/caixa/previa", async (c) => { exigir(c, "admin"); return c.json(await previaCaixa(db, await bytesDe(c))); });
  api.post("/fontes/caixa/gravar", async (c) => {
    exigir(c, "admin");
    const b = await bytesDe(c);
    const p = await previaCaixa(db, b);
    if (p.bloqueio) throw new Erro(422, p.bloqueio);
    const r = await gravarCaixa(db, b, "envio manual");
    await registrar(c.get("usuario").id, "Enviou a lista da Caixa", p.ufs.join(","), r);
    aposLista();
    return c.json(r);
  });
  api.post("/fontes/:fonte/coletar", async (c) => {
    exigir(c, "admin");
    const f = c.req.param("fonte");
    const [x] = await db.q<any>("SELECT ativa FROM fonte WHERE id=$1", [f]);
    if (!x?.ativa) throw new Erro(409, "Esta fonte está desligada.");
    const msg = (e: unknown) => { throw e instanceof AcessoRecusado || e instanceof FormatoMudou ? e : new Erro(409, (e as Error).message); };
    if (f === "pncp") return c.json(await coletarPncp(db, "manual").catch(msg));
    if (f === "comprei" || f === "judiciais") {
      const r = await (f === "comprei" ? coletarComprei : coletarJudiciais)(db, "manual").catch(msg);
      aposLista();
      return c.json(r);
    }
    if (f !== "caixa") throw new Erro(404, "Esta fonte não tem coleta automática.");
    const uf = c.req.query("uf") ?? "SP";
    if (!/^[A-Z]{2}$/.test(uf)) throw new Erro(422, "UF inválida.");
    const r = await coletarCaixa(db, uf).catch(msg);
    aposLista();
    return c.json(r);
  });
  api.patch("/fontes/:fonte", async (c) => {
    exigir(c, "admin");
    const f = c.req.param("fonte")!, b = await corpo(c);
    if (f === "uniao") throw new Erro(409, "O termo de uso desta fonte proíbe coleta automática.");
    if (typeof b.ativa === "boolean") await db.q("UPDATE fonte SET ativa=$2 WHERE id=$1", [f, b.ativa]);
    await registrar(c.get("usuario").id, b.ativa ? "Ligou a fonte" : "Desligou a fonte", f);
    return c.json({ ok: true });
  });

  // ---------- premissas ----------
  function lerPremissasDoCorpo(b: any): Premissas {
    const n = (v: unknown, nome: string, min: number, max: number) => { const x = num(v, nome, min, max); if (x == null) throw new Erro(422, `Preencha "${nome}".`); return x; };
    const cen = (x: any, s: string) => ({ dividasPct: n(x?.dividasPct, `dívidas (${s})`, 0, 1), obra: n(x?.obra, `reforma (${s})`, 0, 1e7), custoMensal: n(x?.custoMensal, `custo mensal (${s})`, 0, 1e6), meses: n(x?.meses, `prazo (${s})`, 1, 120) });
    const cm: Record<string, number> = {};
    for (const m of MODALIDADES) { const v = num(b.comissaoModalidade?.[m], `comissão em ${m}`, 0, 1); if (v != null) cm[m] = v; }
    return {
      comissao: n(b.comissao, "comissão", 0, 1), comissaoModalidade: cm, itbi: n(b.itbi, "ITBI", 0, 0.2), registro: n(b.registro, "registro", 0, 1e6), corretagem: n(b.corretagem, "corretagem", 0, 0.5),
      imposto: n(b.imposto, "imposto", 0, 0.6), retornoMinimo: n(b.retornoMinimo, "retorno mínimo", 0, 5), selic: n(b.selic, "Selic", 0, 1), raioKm: n(b.raioKm, "raio", 1, 5000), fav: cen(b.fav, "favorável"), desf: cen(b.desf, "desfavorável"),
    };
  }
  api.get("/premissas", async (c) => c.json({
    atual: await lerPremissas(db),
    versoes: await db.q("SELECT p.id,p.em,p.dados,u.nome autor FROM premissas p LEFT JOIN usuario u ON u.id=p.usuario_id ORDER BY p.id DESC LIMIT 10"),
    itbi: await db.q("SELECT codigo,nome,uf,itbi FROM municipio WHERE itbi IS NOT NULL ORDER BY nome"),
  }));
  api.post("/premissas/previa", async (c) => { exigir(c, "admin"); return c.json(await previaPremissas(db, lerPremissasDoCorpo(await corpo(c)))); });
  api.put("/premissas", async (c) => {
    exigir(c, "admin");
    const p = lerPremissasDoCorpo(await corpo(c)), u = c.get("usuario");
    await db.q("INSERT INTO premissas (dados,usuario_id) VALUES ($1::text::jsonb,$2)", [JSON.stringify(p), u.id]);
    await registrar(u.id, "Alterou as premissas", null, p);
    return c.json({ recalculadas: await recalcular(db) });
  });

  // ---------- equipe ----------
  api.get("/equipe", async (c) => {
    exigir(c, "admin");
    return c.json({
      usuarios: await db.q("SELECT id,nome,email,perfil,ativo,totp_ativo,(senha_hash IS NOT NULL) entrou,convite_expira FROM usuario ORDER BY nome"),
      registro: await db.q("SELECT r.id,r.acao,r.alvo,r.em,u.nome FROM registro r LEFT JOIN usuario u ON u.id=r.usuario_id ORDER BY r.id DESC LIMIT 50"),
    });
  });
  const novoConvite = async (id: number) => {
    const t = auth.novoToken();
    await db.q("UPDATE usuario SET convite_hash=$2, convite_expira=now()+interval '3 days' WHERE id=$1", [id, auth.hashToken(t)]);
    return `${ENDERECO}/convite#${t}`;
  };
  api.post("/equipe", async (c) => {
    exigir(c, "admin");
    const b = await corpo(c), nome = txt(b.nome, 100), email = txt(b.email, 200)?.toLowerCase();
    if (!nome || !email || !/^\S+@\S+\.\S+$/.test(email) || !(b.perfil in PERFIS)) throw new Erro(422, "Informe nome, e-mail e perfil.");
    const r = await db.q<{ id: number }>("INSERT INTO usuario (nome,email,perfil) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id", [nome, email, b.perfil]);
    if (!r.length) throw new Erro(409, "Já existe uma pessoa com este e-mail.");
    await registrar(c.get("usuario").id, "Convidou uma pessoa", r[0].id, { perfil: b.perfil });
    return c.json({ link: await novoConvite(r[0].id) });
  });
  api.post("/equipe/:id/convite", async (c) => {
    exigir(c, "admin");
    const id = idDe(c);
    if (!(await db.q("SELECT 1 FROM usuario WHERE id=$1 AND ativo", [id])).length) throw new Erro(404, "Pessoa não encontrada ou sem acesso.");
    await registrar(c.get("usuario").id, "Gerou novo link de acesso", id);
    return c.json({ link: await novoConvite(id) });
  });
  api.patch("/equipe/:id", async (c) => {
    exigir(c, "admin");
    const id = idDe(c), b = await corpo(c), u = c.get("usuario");
    if (id === u.id) throw new Erro(409, "Você não pode mudar o próprio perfil nem tirar o próprio acesso.");
    if (b.perfil !== undefined) { if (!(b.perfil in PERFIS)) throw new Erro(422, "Perfil inválido."); await db.q("UPDATE usuario SET perfil=$2 WHERE id=$1", [id, b.perfil]); }
    if (typeof b.ativo === "boolean") {
      await db.q("UPDATE usuario SET ativo=$2, convite_hash=NULL WHERE id=$1", [id, b.ativo]);
      if (!b.ativo) await db.q("DELETE FROM sessao WHERE usuario_id=$1", [id]);
    }
    await registrar(u.id, "Alterou uma pessoa da equipe", id, { perfil: b.perfil, ativo: b.ativo });
    return c.json({ ok: true });
  });

  api.notFound((c) => c.json({ erro: "Endereço não encontrado." }, 404));
  app.route("/api", api);
  app.all("/api/*", (c) => c.json({ erro: "Endereço não encontrado." }, 404));
  return app;
}
