// Produção: a API e as telas já compiladas (npm run build) no mesmo endereço.
import { serveStatic } from "@hono/node-server/serve-static";
import { iniciar } from "./iniciar.ts";

const porta = Number(process.env.PORT || 3200);
await iniciar(porta, (app) => {
  app.use("/*", serveStatic({ root: "./dist" }));
  app.get("/assets/*", (c) => c.notFound());
  app.get("/*", serveStatic({ path: "./dist/index.html" }));
});
console.log(`Arremi em http://localhost:${porta}`);
