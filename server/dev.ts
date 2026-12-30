// Desenvolvimento: API na porta seguinte e telas com recarga automática em PORT.
import { createServer } from "vite";
import { iniciar } from "./iniciar.ts";

const porta = Number(process.env.PORT || 3200);
await iniciar(porta + 1);
const vite = await createServer({ server: { port: porta, strictPort: true, proxy: { "/api": `http://127.0.0.1:${porta + 1}` } } });
await vite.listen();
console.log(`Arremi em http://localhost:${porta}`);
