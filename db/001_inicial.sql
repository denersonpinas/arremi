-- Três origens que não se misturam: o que a fonte informou (oferta, etapa), o que a ferramenta
-- calculou (calculo) e o que a equipe apurou (analise). Uma nova coleta nunca apaga uma anotação.
CREATE TABLE usuario (
  id serial PRIMARY KEY,
  nome text NOT NULL,
  email text NOT NULL UNIQUE,
  perfil text NOT NULL CHECK (perfil IN ('admin','analista','leitor')),
  senha_hash text,
  totp_segredo text,
  totp_ativo boolean NOT NULL DEFAULT false,
  ativo boolean NOT NULL DEFAULT true,
  convite_hash text,
  convite_expira timestamptz,
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessao (
  token_hash text PRIMARY KEY,
  usuario_id int NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
  etapa text NOT NULL CHECK (etapa IN ('2fa','ok')),
  expira timestamptz NOT NULL
);
CREATE TABLE registro (
  id serial PRIMARY KEY,
  usuario_id int REFERENCES usuario(id),
  acao text NOT NULL,
  alvo text,
  dados jsonb,
  em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE municipio (
  codigo int PRIMARY KEY,
  nome text NOT NULL,
  uf text NOT NULL,
  chave text NOT NULL,
  populacao int,
  area_km2 double precision,
  lat double precision,
  lon double precision,
  dist_km double precision,
  tempo_min double precision,
  dist_estimada boolean NOT NULL DEFAULT true,
  itbi double precision,
  monitorado boolean NOT NULL DEFAULT false
);
CREATE INDEX ON municipio (uf, chave);

CREATE TABLE fonte (
  id text PRIMARY KEY,
  nome text NOT NULL,
  url text NOT NULL,
  regra_uso text NOT NULL,
  ativa boolean NOT NULL,
  automatica boolean NOT NULL,
  prazo_horas int NOT NULL
);
INSERT INTO fonte VALUES
 ('caixa','Caixa','https://venda-imoveis.caixa.gov.br/sistema/download-lista.asp','O termo do site restringe o uso de textos e imagens. Uso interno, sem republicar. O pedido de autorização à Caixa continua pendente.',true,false,168),
 ('pncp','PNCP','https://pncp.gov.br/app/editais?tipos_documento=edital&status=recebendo_proposta','API pública de consulta, sem login. Traz leilões de prefeituras, estados e União.',true,true,30),
 ('uniao','Imóveis da União','https://imoveis.economia.gov.br/','O termo de uso proíbe robôs e coleta automática. Só link e consulta manual.',false,false,0);

CREATE TABLE coleta (
  id serial PRIMARY KEY,
  fonte text NOT NULL REFERENCES fonte(id),
  origem text NOT NULL,
  escopo text,
  inicio timestamptz NOT NULL DEFAULT now(),
  fim timestamptz,
  situacao text NOT NULL DEFAULT 'rodando' CHECK (situacao IN ('rodando','ok','erro','recusada')),
  lidos int NOT NULL DEFAULT 0,
  novos int NOT NULL DEFAULT 0,
  alterados int NOT NULL DEFAULT 0,
  encerrados int NOT NULL DEFAULT 0,
  mensagem text
);

CREATE TABLE oferta (
  id serial PRIMARY KEY,
  fonte text NOT NULL REFERENCES fonte(id),
  codigo text NOT NULL,
  modalidade text,
  tipo text NOT NULL,
  descricao text,
  endereco text,
  bairro text,
  cep text,
  uf text NOT NULL,
  cidade text NOT NULL,
  municipio int REFERENCES municipio(codigo),
  local_confirmado boolean NOT NULL DEFAULT true,
  area_total double precision,
  area_privativa double precision,
  area_terreno double precision,
  quartos int,
  vagas int,
  matricula text,
  avaliacao double precision,
  preco_lista double precision,
  financiamento boolean,
  pagamento text,
  regra_dividas text,
  gravame boolean,
  leiloeiro text,
  edital_url text,
  link text NOT NULL,
  detalhe_em timestamptz,
  detalhe_por int REFERENCES usuario(id),
  ativa boolean NOT NULL DEFAULT true,
  primeira_vez timestamptz NOT NULL DEFAULT now(),
  ultima_vez timestamptz NOT NULL DEFAULT now(),
  encerrada_em timestamptz,
  UNIQUE (fonte, codigo)
);
CREATE INDEX ON oferta (ativa, municipio);
CREATE INDEX ON oferta (fonte, uf);

CREATE TABLE etapa (
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('1','2','unica')),
  data timestamptz,
  minimo double precision,
  PRIMARY KEY (oferta_id, tipo)
);

CREATE TABLE historico (
  id serial PRIMARY KEY,
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  campo text NOT NULL,
  antigo text,
  novo text,
  em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON historico (oferta_id);
CREATE INDEX ON historico (em);

CREATE TABLE calculo (
  oferta_id int PRIMARY KEY REFERENCES oferta(id) ON DELETE CASCADE,
  selo text NOT NULL,
  motivo text NOT NULL,
  fraca boolean NOT NULL,
  preco double precision,
  etapa_preco text,
  proxima_data timestamptz,
  proxima_minimo double precision,
  proxima_tipo text,
  revenda double precision,
  desconto double precision,
  ret_fav double precision,
  ret_desf double precision,
  ano_fav double precision,
  ano_desf double precision,
  lance_fav double precision,
  lance_desf double precision,
  em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON calculo (selo);

CREATE TABLE premissas (
  id serial PRIMARY KEY,
  dados jsonb NOT NULL,
  usuario_id int REFERENCES usuario(id),
  em timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE analise (
  oferta_id int PRIMARY KEY REFERENCES oferta(id) ON DELETE CASCADE,
  etapa text CHECK (etapa IN ('triagem','analise','aprovado','lance','arrematado','perdido','descartado')),
  responsavel_id int REFERENCES usuario(id),
  prazo date,
  edital_lido boolean NOT NULL DEFAULT false,
  matricula_lida boolean NOT NULL DEFAULT false,
  dividas double precision,
  ocupacao text CHECK (ocupacao IN ('desocupado','ocupado')),
  preco_m2 double precision,
  ajustes jsonb NOT NULL DEFAULT '{}',
  lance_aprovado double precision,
  aprovado_por int REFERENCES usuario(id),
  aprovado_em timestamptz,
  -- Cópia das premissas no momento da aprovação: mudar a premissa geral não altera análise aprovada.
  premissas_fixas jsonb,
  lance_valor double precision,
  lance_data date,
  valor_final double precision,
  motivo_descarte text,
  atualizado_por int REFERENCES usuario(id),
  atualizado_em timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ON analise (etapa);

CREATE TABLE analise_versao (
  id serial PRIMARY KEY,
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  usuario_id int NOT NULL REFERENCES usuario(id),
  lance double precision NOT NULL,
  dados jsonb NOT NULL,
  em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE comparavel (
  id serial PRIMARY KEY,
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  endereco text NOT NULL,
  area double precision NOT NULL CHECK (area > 0),
  preco double precision NOT NULL CHECK (preco > 0),
  data date,
  link text,
  usuario_id int NOT NULL REFERENCES usuario(id),
  em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE comentario (
  id serial PRIMARY KEY,
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  usuario_id int NOT NULL REFERENCES usuario(id),
  texto text NOT NULL,
  em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE filtro_salvo (
  id serial PRIMARY KEY,
  usuario_id int NOT NULL REFERENCES usuario(id) ON DELETE CASCADE,
  nome text NOT NULL,
  consulta text NOT NULL,
  em timestamptz NOT NULL DEFAULT now()
);
