// Tarefas avulsas. Com o banco embutido, pare o servidor antes: só um processo pode abrir a pasta.
import fs from "node:fs";
import { abrirBanco, abrirRemoto } from "./db.ts";
import { enviarBanco } from "./enviar.ts";
import { sincronizarMunicipios } from "./coletas/municipios.ts";
import { coletarPncp, gravarCaixa } from "./coletas/gravar.ts";
import { localizar } from "./coletas/enderecos.ts";
import { recalcular } from "./recalculo.ts";

if (fs.existsSync(".env")) process.loadEnvFile(".env");
const [tarefa, arg] = process.argv.slice(2);
const db = await abrirBanco();
try {
  if (tarefa === "municipios") console.log(await sincronizarMunicipios(db));
  else if (tarefa === "pncp") console.log(await coletarPncp(db, "manual"));
  else if (tarefa === "caixa" && arg) console.log(await gravarCaixa(db, fs.readFileSync(arg), "envio manual"));
  else if (tarefa === "recalcular") console.log(await recalcular(db));
  else if (tarefa === "localizar") await localizar(db);
  else if (tarefa === "enviar") {
    const url = process.env.DESTINO_URL;
    if (!url) console.log("Ponha o endereço do banco novo em DESTINO_URL, no arquivo .env.");
    else { const para = await abrirRemoto(url); try { await enviarBanco(db, para); console.log("Banco enviado."); } finally { await para.fechar(); } }
  }
  else console.log("Use: npm run job -- municipios | pncp | caixa <arquivo.csv> | recalcular | localizar | enviar");
} finally {
  await db.fechar();
}
