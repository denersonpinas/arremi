# Arremi

Ferramenta interna para encontrar, analisar e acompanhar leilões de imóveis em um raio de São Carlos (SP).

## Como abrir

Precisa do Node 22 ou mais novo. Não precisa instalar banco de dados.

```powershell
npm install
npm run dev
```

Abra http://localhost:3200. No primeiro acesso você cria a conta de administrador e, em **Equipe e conta**, gera os links de convite para as outras pessoas.

Na primeira vez em uma máquina nova, o servidor carrega os municípios do IBGE e coleta o PNCP sozinho. Isso leva alguns minutos.

## Uso do dia a dia

1. **Fontes e coletas**: baixe a lista de imóveis no site da Caixa, pelo navegador, e envie o CSV. A tela mostra o que muda antes de gravar.
2. **Leilões**: filtre por raio, selo, tipo, preço e retorno. Os mesmos filtros valem para mapa, lista e cards. Há exportação CSV e a matrícula em PDF de cada imóvel da Caixa.
3. **Ficha**: em Leilão SFI, a lista só traz o 1º leilão. Use **Ler 2º leilão**: abra a página da Caixa, copie o texto, cole e confira.
4. **Ficha, aba Jurídico e débitos**: a ferramenta lê a matrícula, mostra ônus e penhoras e procura processos do antigo dono. IPTU, condomínio e certidões você consulta pelos links e anota ali.
5. **Análise de margem**: ajuste custos, informe o preço de mercado e salve a versão.
6. **Funil**: a aprovação de lance é só do administrador e exige responsável, edital, matrícula, dívidas e ocupação apurados.

### Selos

- **Vale analisar**: atinge a meta no cenário favorável e não dá prejuízo no desfavorável.
- **Atenção**: atinge a meta no favorável, mas dá prejuízo no desfavorável, tem gravame ou vende só uma parte do imóvel ou direitos.
- **Fora da meta**: não atinge a meta nem no favorável.
- **Faltam dados**: falta preço, avaliação, área ou a leitura do 2º leilão, ou a data já passou.

"Estimativa fraca" quer dizer que a revenda usa só a avaliação da fonte, sem preço de mercado apurado.

## Valores assumidos

Os números mudam na tela **Premissas**.

| Item | Valor | Origem |
| --- | --- | --- |
| Retorno mínimo | 20% no período | Assumido, a confirmar |
| Raio | 100 km de São Carlos | Assumido, a confirmar |
| Equipe | pensada para até 10 pessoas, sem trava no sistema | Assumido, a confirmar |
| Imposto sobre o ganho | 15% | Estudo, supõe pessoa física |
| Comissão do leiloeiro | 5% em todas as modalidades | Estudo |
| ITBI | 2%, com alíquota própria por cidade | Estudo |

## Fontes

- **Caixa**: o site usa proteção contra robôs e recusou o acesso automático. A ferramenta não tenta contornar. O caminho é o envio manual do CSV.
- **PNCP**: coleta diária às 5h (horário de Brasília) enquanto o servidor estiver ligado. O preço mínimo e o local do imóvel costumam estar só no edital.
- **Leilões Judiciais**: API pública do portal, com uma busca por dia em cada cidade até uma vez e meia o raio, mais as incluídas à parte. Cobre os leiloeiros parceiros, e não todos os leilões da Justiça. Lote com data vencida e anúncio repetido do Comprei ficam de fora.
- **Comprei (PGFN)**: venda direta judicial de bens com dívida federal. Traz o estado todo. Processo, vara e gravames são lidos uma vez por imóvel, só nessas mesmas cidades. A API não é documentada e pode mudar.
- **Imóveis da União**: o termo de uso proíbe robôs. Há só o link.

## Comandos

| Comando | Para quê |
| --- | --- |
| `npm run dev` | Desenvolvimento, com recarga automática |
| `npm run build` e `npm start` | Versão compilada |
| `npm test` e `npm run typecheck` | Testes e verificação de tipos |
| `npm run job -- caixa <arquivo.csv>` | Importa a lista da Caixa |
| `npm run job -- pncp` | Coleta o PNCP |
| `npm run job -- comprei` e `npm run job -- judiciais` | Coletam as vendas judiciais, nesta ordem |
| `npm run job -- municipios` | Atualiza municípios e distâncias |
| `npm run job -- recalcular` | Recalcula os selos |
| `npm run job -- localizar` | Põe no mapa os imóveis ainda sem posição |

Com o banco embutido, desligue o servidor antes de usar `npm run job`.
- **Matrícula**: o PDF da Caixa é uma imagem. O texto é reconhecido neste computador (tesseract.js), sem enviar o documento a ninguém. A leitura pode errar, então a tela aponta falhas e pede conferência no PDF.
- **Diário de Justiça Eletrônico Nacional (CNJ)**: API pública, sem senha. A pesquisa envia o nome do antigo dono e os processos citados na matrícula, só quando alguém pesquisa o imóvel. Não achar nada não prova que não há processo.
- **DataJud (CNJ)**: não é usado. As regras só permitem uso não comercial, e ele não busca por nome.
- **IPTU, condomínio, CNDT, protestos, dívida ativa e certidão**: pedem captcha, senha, pagamento ou contato direto. Há link e campo de anotação.

O banco fica em `.data/pg`. Para fazer backup, desligue o servidor e copie a pasta `.data`.

## O que difere da arquitetura

- Roda no computador, com Postgres embutido (PGlite). Cloudflare e Supabase dependem de contas suas.
- O login é próprio: senha, convite por link e verificação em duas etapas. As permissões são conferidas na API.
- As distâncias são calculadas uma vez por município, sem PostGIS.
- Não guarda arquivos. A foto principal do imóvel é mostrada direto do site da Caixa, sem cópia, e só para uso interno. Senha esquecida: o administrador gera um link novo.
- A matrícula abre em PDF direto do site da Caixa, também sem cópia. No PNCP ela costuma vir nos anexos do edital.
- Da matrícula ficam guardados no banco o texto dos atos, nomes, CPFs e processos encontrados. O PDF não é guardado.
- Das vendas judiciais ficam o processo, a vara e o texto do anúncio, sem o nome de quem perdeu o imóvel quando o texto o identifica. A foto e a matrícula abrem direto do site de origem.
- A posição no mapa vem do cadastro aberto de endereços do IBGE (CNEFE 2022), baixado por cidade depois de cada lista nova. Quando o número ou a rua não são achados, o ponto fica na rua, no bairro ou no centro da cidade, e a tela avisa.
- Ainda não existem: Agenda, Municípios, Cadastrar leilão, Comparar, avisos por e-mail e Carteira.

## Na Vercel

Cada envio para a branch `main` publica a ferramenta. `npm run build:vercel` monta as telas e uma função para a API, na região de São Paulo.

1. Na Vercel, abra o projeto, entre em **Storage** e crie um Postgres (Neon) em São Paulo. Isso preenche `DATABASE_URL`.
2. Em **Settings, Environment Variables**, crie `CRON_SECRET` com um texto longo e aleatório. Sem ele, a coleta diária não roda.
3. Publique de novo.

Senhas e endereços ficam só nas variáveis da Vercel. Não os coloque em arquivos do projeto: o `.env` local serve apenas para a cópia do computador, que usa o banco embutido e não precisa de senha.

Branches com nome `judiciais-*` não geram versão de teste, porque hoje os testes da Vercel usam o mesmo banco da produção.

O que muda na internet:

- A verificação em duas etapas é obrigatória e o primeiro acesso é bloqueado, para ninguém virar administrador antes de você.
- Cada tarefa tem até 5 minutos. A posição no mapa de uma lista grande pode levar mais de um dia para completar.
- PDF enviado pela tela pode ter até 4,5 MB. A lista da Caixa em CSV é compactada antes de ir.
- O limite de tentativas de senha vale por cópia da função, e não para todas juntas.
- Peça autorização à Caixa para o uso dos dados e configure backup do banco.

## Organização

- `shared/calculo.ts`: a única fórmula de margem, usada na tela e no servidor.
- `server/`: API, login, coletas e recálculo. `server/vercel.ts` é a entrada na Vercel.
- `server/juridico/`: leitura da matrícula e pesquisa de processos.
- `src/`: telas. `src/ds.css` vem do design system do Radar de Licitações.
- `db/`: estrutura do banco.
- `tests/`: cálculo, leitura das fontes e API.
