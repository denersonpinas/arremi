// Copia o banco do computador para o da nuvem, uma única vez. A nuvem recebe os dados e grava com a conexão que já tem,
// então a senha do banco não sai da Vercel.
import type { Db } from "./db.ts";

const FORA = ["migracao", "sessao"];
export type Copia = { tabela: string; linhas: unknown[] }[];

/** Tabelas na ordem em que podem ser gravadas: primeiro as que as outras citam. */
async function ordemDasTabelas(db: Db): Promise<string[]> {
  const nomes = (await db.q<{ t: string }>("SELECT table_name t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1")).map((x) => x.t).filter((t) => !FORA.includes(t));
  const fks = await db.q<{ filha: string; mae: string }>("SELECT conrelid::regclass::text filha, confrelid::regclass::text mae FROM pg_constraint WHERE contype='f' AND conrelid<>confrelid");
  const ordem: string[] = [];
  while (ordem.length < nomes.length) {
    const livre = nomes.filter((t) => !ordem.includes(t) && fks.every((f) => f.filha !== t || ordem.includes(f.mae) || FORA.includes(f.mae)));
    if (!livre.length) throw new Error("As tabelas dependem umas das outras em círculo.");
    ordem.push(...livre);
  }
  return ordem;
}

export async function exportar(db: Db): Promise<Copia> {
  const copia: Copia = [];
  for (const tabela of await ordemDasTabelas(db)) copia.push({ tabela, linhas: (await db.q<{ j: unknown }>(`SELECT to_jsonb(x) j FROM "${tabela}" x`)).map((l) => l.j) });
  return copia;
}

/** Só grava num banco sem usuários. Devolve quantas linhas entraram em cada tabela. */
export async function importar(db: Db, copia: Copia): Promise<Record<string, number>> {
  const ordem = await ordemDasTabelas(db), dados = new Map(copia.map((c) => [c.tabela, c.linhas]));
  return db.tx(async (t) => {
    await t.q("SELECT pg_advisory_xact_lock(71904)");
    const [{ n }] = await t.q<{ n: number }>("SELECT count(*)::int n FROM usuario");
    if (n) throw new Error("O banco já tem usuários.");
    // A estrutura nova já nasce com algumas linhas padrão, que dão lugar às copiadas.
    for (const tab of [...ordem].reverse()) await t.q(`DELETE FROM "${tab}"`);
    for (const tab of ordem) {
      const linhas = dados.get(tab) ?? [];
      for (let i = 0; i < linhas.length; i += 500)
        await t.q(`INSERT INTO "${tab}" SELECT * FROM jsonb_populate_recordset(NULL::"${tab}", $1::text::jsonb)`, [JSON.stringify(linhas.slice(i, i + 500))]);
    }
    for (const { t: tab, c } of await t.q<{ t: string; c: string }>("SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema='public' AND column_default LIKE 'nextval(%'"))
      await t.q(`SELECT setval(pg_get_serial_sequence('"${tab}"','${c}'), coalesce(max("${c}"),0)+1, false) FROM "${tab}"`);
    const total: Record<string, number> = {};
    for (const tab of ordem) total[tab] = (await t.q<{ n: number }>(`SELECT count(*)::int n FROM "${tab}"`))[0].n;
    return total;
  });
}
