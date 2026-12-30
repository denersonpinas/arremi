-- Posição do imóvel no mapa, encontrada pelo endereço no cadastro aberto do IBGE.
-- posicao_chave guarda o endereço usado na busca: se a fonte mudar o endereço, a busca é refeita.
ALTER TABLE oferta ADD COLUMN lat double precision;
ALTER TABLE oferta ADD COLUMN lon double precision;
ALTER TABLE oferta ADD COLUMN precisao text CHECK (precisao IN ('endereco','rua','bairro','cidade'));
ALTER TABLE oferta ADD COLUMN posicao_chave text;
