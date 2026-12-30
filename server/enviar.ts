// Copia o banco deste computador para um Postgres vazio, com usuários, análises e histórico.
import type { Db } from "./db.ts";

const FORA = ["migracao", "sessao"];

export async function enviarBanco(de: Db, para: Db, aviso: (s: string) => void = console.log) {
  const nomes = (await de.q<{ t: string }>("SELECT table_name t FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY 1")).map((x) => x.t).filter((t) => !FORA.includes(t));
  const [{ n }] = await para.q<{ n: number }>("SELECT count(*)::int n FROM usuario");
  if (n) throw new Error("O banco de destino já tem usuários. O envio só é feito para um banco novo, para não apagar nada.");
  const fks = await de.q<{ filha: string; mae: string }>("SELECT conrelid::regclass::text filha, confrelid::regclass::text mae FROM pg_constraint WHERE contype='f' AND conrelid<>confrelid");
  const ordem: string[] = [];
  while (ordem.length < nomes.length) {
    const livre = nomes.filter((t) => !ordem.includes(t) && fks.every((f) => f.filha !== t || ordem.includes(f.mae) || FORA.includes(f.mae)));
    if (!livre.length) throw new Error("As tabelas dependem umas das outras em círculo.");
    ordem.push(...livre);
  }
  await para.tx(async (t) => {
    // A estrutura nova já nasce com algumas linhas padrão, que dão lugar às daqui.
    for (const tab of [...ordem].reverse()) await t.q(`DELETE FROM "${tab}"`);
    for (const tab of ordem) {
      const linhas = await de.q<{ j: unknown }>(`SELECT to_jsonb(x) j FROM "${tab}" x`);
      for (let i = 0; i < linhas.length; i += 500)
        await t.q(`INSERT INTO "${tab}" SELECT * FROM jsonb_populate_recordset(NULL::"${tab}", $1::text::jsonb)`, [JSON.stringify(linhas.slice(i, i + 500).map((l) => l.j))]);
      if (linhas.length) aviso(`${tab}: ${linhas.length}`);
    }
    for (const { t: tab, c } of await t.q<{ t: string; c: string }>("SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema='public' AND column_default LIKE 'nextval(%'"))
      await t.q(`SELECT setval(pg_get_serial_sequence('"${tab}"','${c}'), coalesce(max("${c}"),0)+1, false) FROM "${tab}"`);
  });
}
