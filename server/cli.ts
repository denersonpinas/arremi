// Tarefas avulsas. Com o banco embutido, pare o servidor antes: só um processo pode abrir a pasta.
import fs from "node:fs";
import { abrirBanco } from "./db.ts";
import { sincronizarMunicipios } from "./coletas/municipios.ts";
import { coletarComprei, coletarJudiciais, coletarPncp, gravarCaixa } from "./coletas/gravar.ts";
import { localizar } from "./coletas/enderecos.ts";
import { recalcular } from "./recalculo.ts";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
const [tarefa, arg] = process.argv.slice(2);
const db = await abrirBanco();
try {
  if (tarefa === "municipios") console.log(await sincronizarMunicipios(db));
  else if (tarefa === "pncp") console.log(await coletarPncp(db, "manual"));
  else if (tarefa === "comprei") console.log(await coletarComprei(db, "manual"));
  else if (tarefa === "judiciais") console.log(await coletarJudiciais(db, "manual"));
  else if (tarefa === "caixa" && arg) console.log(await gravarCaixa(db, fs.readFileSync(arg), "envio manual"));
  else if (tarefa === "recalcular") console.log(await recalcular(db));
  else if (tarefa === "localizar") await localizar(db);
  else console.log("Use: npm run job -- municipios | pncp | comprei | judiciais | caixa <arquivo.csv> | recalcular | localizar");
} finally {
  await db.fechar();
}
