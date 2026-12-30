// Monta a pasta .vercel/output: telas estáticas e uma função só para a API.
// Formato: https://vercel.com/docs/build-output-api
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";
import { nodeFileTrace } from "@vercel/nft";
import { criarApp } from "../server/app.ts";

const SAIDA = ".vercel/output", FUNCAO = `${SAIDA}/functions/api.func`;
// Têm arquivos próprios (binário, wasm, dicionário) e vão inteiros, fora do pacote.
const INTEIROS = ["@napi-rs/canvas", "pdfjs-dist", "tesseract.js", "tesseract.js-core", "@tesseract.js-data/por"];

fs.rmSync(SAIDA, { recursive: true, force: true });
fs.cpSync("dist", `${SAIDA}/static`, { recursive: true });
fs.cpSync("db", `${FUNCAO}/db`, { recursive: true });
await build({
  entryPoints: ["server/vercel.ts"], outfile: `${FUNCAO}/server/index.mjs`, bundle: true, platform: "node", target: "node24", format: "esm",
  external: [...INTEIROS, "@electric-sql/pglite", "pg-native"],
  banner: { js: 'import { createRequire as __cr } from "node:module"; const require = __cr(import.meta.url);' },
});
// O rastreio acha também o que esses pacotes usam.
const { fileList } = await nodeFileTrace(["@napi-rs/canvas/index.js", "pdfjs-dist/legacy/build/pdf.mjs", "tesseract.js/src/index.js", "tesseract.js/src/worker-script/node/index.js"].map((p) => `node_modules/${p}`));
const copiar = (f: string) => { const d = `${FUNCAO}/${f.replaceAll("\\", "/")}`; fs.mkdirSync(path.dirname(d), { recursive: true }); fs.cpSync(f, d, { recursive: true, dereference: true }); };
for (const f of fileList) if (fs.statSync(f).isFile()) copiar(f);
for (const p of ["tesseract.js-core", "@tesseract.js-data/por/4.0.0_best_int", "@tesseract.js-data/por/package.json", "tesseract.js/package.json", "tesseract.js/src", "pdfjs-dist/package.json", "pdfjs-dist/standard_fonts", "pdfjs-dist/wasm", "pdfjs-dist/legacy/build/pdf.worker.mjs"]) copiar(`node_modules/${p}`);
for (const p of fs.readdirSync("node_modules/@napi-rs")) if (p.startsWith("canvas")) copiar(`node_modules/@napi-rs/${p}`);

fs.writeFileSync(`${FUNCAO}/package.json`, '{"type":"module"}');
fs.writeFileSync(`${FUNCAO}/.vc-config.json`, JSON.stringify({
  runtime: "nodejs24.x", handler: "server/index.mjs", launcherType: "Nodejs", shouldAddHelpers: false, supportsResponseStreaming: true,
  // São Paulo: perto da equipe e das fontes brasileiras.
  regions: ["gru1"], maxDuration: 300,
}, null, 2));
// Os arquivos estáticos levam os mesmos cabeçalhos de segurança da API.
const cabecalhos = Object.fromEntries((await criarApp(null as any).request("/")).headers);
delete cabecalhos["content-type"]; delete cabecalhos["content-length"];
fs.writeFileSync(`${SAIDA}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: "/(.*)", headers: cabecalhos, continue: true },
    { src: "/assets/(.*)", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
    { src: "/api(/.*)?", dest: "/api" },
    { handle: "filesystem" },
    { src: "/assets/(.*)", status: 404 },
    { src: "/(.*)", dest: "/index.html" },
  ],
  // 8h em UTC, 5h em Brasília.
  crons: [{ path: "/api/rotina", schedule: "0 8 * * *" }],
}, null, 2));
console.log("Pronto em .vercel/output");
