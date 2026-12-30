// Senha com scrypt, sessão por cookie e verificação em duas etapas (TOTP, RFC 6238).
import crypto from "node:crypto";
import { promisify } from "node:util";
import type { Db } from "./db.ts";
import type { Perfil } from "../shared/tipos.ts";

const scrypt = promisify(crypto.scrypt) as (s: string, sal: Buffer, n: number) => Promise<Buffer>;

export type Usuario = { id: number; nome: string; email: string; perfil: Perfil; totp_ativo: boolean };

export async function gerarHash(senha: string): Promise<string> {
  const sal = crypto.randomBytes(16);
  return `${sal.toString("base64")}.${(await scrypt(senha, sal, 32)).toString("base64")}`;
}
export async function conferirSenha(senha: string, hash: string | null): Promise<boolean> {
  // Faz a conta mesmo sem usuário, para o tempo de resposta não revelar quais e-mails existem.
  const [sal, h] = (hash ?? `${"A".repeat(22)}==.${"A".repeat(43)}=`).split(".");
  const calc = await scrypt(senha, Buffer.from(sal, "base64"), 32);
  return crypto.timingSafeEqual(calc, Buffer.from(h, "base64")) && !!hash;
}
export function problemaNaSenha(s: unknown): string | null {
  if (typeof s !== "string" || s.length < 10) return "A senha precisa ter pelo menos 10 caracteres.";
  if (s.length > 200) return "A senha pode ter até 200 caracteres.";
  return null;
}

export const novoToken = () => crypto.randomBytes(32).toString("base64url");
export const hashToken = (t: string) => crypto.createHash("sha256").update(t).digest("hex");

// ---------- TOTP ----------
const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export function novoSegredo(): string {
  return [...crypto.randomBytes(32)].map((b) => B32[b & 31]).join("");
}
function base32(s: string): Buffer {
  let bits = "";
  for (const c of s) bits += B32.indexOf(c).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}
export function codigoTotp(segredo: string, passo: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(passo));
  const h = crypto.createHmac("sha1", base32(segredo)).update(msg).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}
export function conferirTotp(segredo: string, codigo: string, agora = Date.now()): boolean {
  const c = codigo.replace(/\D/g, "");
  const p = Math.floor(agora / 30000);
  return c.length === 6 && [p - 1, p, p + 1].some((x) => crypto.timingSafeEqual(Buffer.from(codigoTotp(segredo, x)), Buffer.from(c)));
}

// ---------- sessão ----------
const DIAS = 14;
export async function criarSessao(db: Db, usuarioId: number, etapa: "2fa" | "ok"): Promise<{ token: string; segundos: number }> {
  const token = novoToken();
  const segundos = etapa === "2fa" ? 600 : DIAS * 86400;
  await db.q("DELETE FROM sessao WHERE expira < now()");
  await db.q("INSERT INTO sessao VALUES ($1,$2,$3,$4)", [hashToken(token), usuarioId, etapa, new Date(Date.now() + segundos * 1000).toISOString()]);
  return { token, segundos };
}
export async function lerSessao(db: Db, token?: string): Promise<{ usuario: Usuario; etapa: "2fa" | "ok" } | null> {
  if (!token) return null;
  const [r] = await db.q(
    `SELECT u.id, u.nome, u.email, u.perfil, u.totp_ativo, s.etapa FROM sessao s JOIN usuario u ON u.id = s.usuario_id
     WHERE s.token_hash = $1 AND s.expira > now() AND u.ativo`,
    [hashToken(token)],
  );
  if (!r) return null;
  const { etapa, ...usuario } = r as any;
  return { usuario, etapa };
}

// ---------- limite de tentativas ----------
const tentativas = new Map<string, { n: number; ate: number }>();
/** Até 8 erros a cada 15 minutos por chave. */
export function bloqueado(chave: string): boolean {
  const t = tentativas.get(chave);
  return !!t && t.ate > Date.now() && t.n >= 8;
}
export function errou(chave: string) {
  const t = tentativas.get(chave);
  if (t && t.ate > Date.now()) t.n++;
  else tentativas.set(chave, { n: 1, ate: Date.now() + 15 * 60_000 });
}
export const acertou = (chave: string) => void tentativas.delete(chave);
