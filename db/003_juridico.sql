-- Pesquisa jurídica do imóvel. Guarda dados de pessoas (nome e CPF que constam da matrícula, registro público):
-- só entra o que alguém da equipe pediu para pesquisar, imóvel por imóvel.
CREATE TABLE matricula_leitura (
  oferta_id int PRIMARY KEY REFERENCES oferta(id) ON DELETE CASCADE,
  situacao text NOT NULL CHECK (situacao IN ('lendo','ok','erro')),
  etapa text,
  origem text NOT NULL CHECK (origem IN ('caixa','envio')),
  mensagem text,
  paginas jsonb,
  confianca int,
  por int REFERENCES usuario(id),
  em timestamptz NOT NULL DEFAULT now()
);
-- Uma linha por termo pesquisado. Erro fica gravado como erro, nunca como "nada encontrado".
CREATE TABLE consulta_djen (
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  tipo text NOT NULL CHECK (tipo IN ('nome','processo')),
  termo text NOT NULL,
  situacao text NOT NULL CHECK (situacao IN ('ok','erro')),
  mensagem text,
  resultado jsonb,
  em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (oferta_id, tipo, termo)
);
-- O que a equipe consultou à mão. Sem linha = não consultado.
CREATE TABLE verificacao (
  oferta_id int NOT NULL REFERENCES oferta(id) ON DELETE CASCADE,
  item text NOT NULL,
  situacao text NOT NULL CHECK (situacao IN ('limpo','debito','na')),
  valor double precision CHECK (valor >= 0),
  nota text,
  por int NOT NULL REFERENCES usuario(id),
  em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (oferta_id, item)
);
