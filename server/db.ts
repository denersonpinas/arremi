// Uma interface, dois bancos: Postgres embutido (PGlite) no computador, Postgres de verdade com DATABASE_URL.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export type Db = {
  q<T = Record<string, any>>(sql: string, params?: unknown[]): Promise<T[]>;
  tx<T>(fn: (db: Db) => Promise<T>): Promise<T>;
  exec(sql: string): Promise<void>;
  fechar(): Promise<void>;
};

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const falha = () => { throw new Error("Transação aninhada não é suportada."); };

async function abrirPglite(dir?: string): Promise<Db> {
  const { PGlite } = await import("@electric-sql/pglite");
  if (dir) fs.mkdirSync(path.dirname(dir), { recursive: true });
  const pg = dir ? new PGlite(dir) : new PGlite();
  await pg.waitReady;
  return {
    q: async (sql, params = []) => (await pg.query(sql, params as any[])).rows as any,
    exec: async (sql) => void (await pg.exec(sql)),
    tx: (fn) =>
      pg.transaction((t) =>
        fn({
          q: async (sql, params = []) => (await t.query(sql, params as any[])).rows as any,
          exec: async (sql) => void (await t.exec(sql)),
          tx: falha,
          fechar: falha,
        }),
      ) as any,
    fechar: () => pg.close(),
  };
}

async function abrirPostgres(url: string): Promise<Db> {
  const pg = (await import("pg")).default;
  // Mesmos tipos do banco embutido: inteiro grande vira número e data vira meia-noite em UTC.
  pg.types.setTypeParser(20, Number);
  pg.types.setTypeParser(1082, (v: string) => new Date(`${v}T00:00:00Z`));
  const pool = new pg.Pool({ connectionString: url, max: 5 });
  return {
    q: async (sql, params = []) => (await pool.query(sql, params as any[])).rows,
    exec: async (sql) => void (await pool.query(sql)),
    tx: async (fn) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const r = await fn({
          q: async (sql, params = []) => (await c.query(sql, params as any[])).rows as any,
          exec: async (sql) => void (await c.query(sql)),
          tx: falha,
          fechar: falha,
        });
        await c.query("COMMIT");
        return r;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    fechar: () => pool.end(),
  };
}

async function migrar(db: Db) {
  await db.exec("CREATE TABLE IF NOT EXISTS migracao (nome text PRIMARY KEY, em timestamptz NOT NULL DEFAULT now())");
  const lista = async (d: Db) => new Set((await d.q<{ nome: string }>("SELECT nome FROM migracao")).map((r) => r.nome));
  const feitas = await lista(db);
  for (const nome of fs.readdirSync(path.join(RAIZ, "db")).filter((f) => f.endsWith(".sql")).sort()) {
    if (feitas.has(nome)) continue;
    const sql = fs.readFileSync(path.join(RAIZ, "db", nome), "utf8");
    await db.tx(async (t) => {
      // Na nuvem, duas cópias podem subir juntas: só uma aplica.
      await t.q("SELECT pg_advisory_xact_lock(71903)");
      if ((await lista(t)).has(nome)) return;
      await t.exec(sql);
      await t.q("INSERT INTO migracao (nome) VALUES ($1)", [nome]);
    });
  }
}

export const urlDoBanco = () => process.env.DATABASE_URL || process.env.POSTGRES_URL || "";

/** Abre um Postgres pelo endereço, com a estrutura em dia. */
export async function abrirRemoto(url: string): Promise<Db> {
  const db = await abrirPostgres(url);
  await migrar(db);
  return db;
}

/** "memoria" abre um banco descartável, usado nos testes. */
export async function abrirBanco(onde?: "memoria"): Promise<Db> {
  if (onde === "memoria" && process.env.TESTE_DATABASE_URL) {
    // Os mesmos testes num Postgres de verdade. Apaga tudo o que houver nele.
    const db = await abrirPostgres(process.env.TESTE_DATABASE_URL);
    await db.exec("DROP SCHEMA public CASCADE; CREATE SCHEMA public");
    await migrar(db);
    return db;
  }
  const url = urlDoBanco();
  const db = onde === "memoria"
    ? await abrirPglite()
    : url
      ? await abrirPostgres(url)
      : await abrirPglite(path.resolve(RAIZ, process.env.DATA_DIR || ".data/pg"));
  await migrar(db);
  return db;
}
