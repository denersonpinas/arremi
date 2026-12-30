-- Venda por decisão da Justiça: Leilões Judiciais (vários leiloeiros) e Comprei (PGFN).
INSERT INTO fonte VALUES
 ('judiciais','Leilões Judiciais','https://www.leiloesjudiciais.com.br/','API pública, sem senha. Traz lotes de leiloeiros parceiros, e não todos os leilões da Justiça. O site não publica limite nem regra de reuso: uso interno, com uma consulta por cidade ao dia.',true,true,30),
 ('comprei','Comprei (PGFN)','https://comprei.pgfn.gov.br/','Site público da Procuradoria da Fazenda, sem senha. O robots.txt permite a leitura, mas a API não é documentada e pode mudar. Uso interno.',true,true,30)
ON CONFLICT (id) DO NOTHING;
ALTER TABLE oferta ADD COLUMN processo text;
ALTER TABLE oferta ADD COLUMN vara text;
-- Preenchido quando não se vende o imóvel inteiro: "16,67% do imóvel", "Direitos sobre o imóvel".
ALTER TABLE oferta ADD COLUMN parcial text;
ALTER TABLE oferta ADD COLUMN aviso text;
ALTER TABLE oferta ADD COLUMN foto text;
ALTER TABLE oferta ADD COLUMN matricula_url text;
-- Datas e mínimos como a fonte informou. Se não mudaram lá, o que a equipe corrigiu nas etapas fica como está.
ALTER TABLE oferta ADD COLUMN etapas_fonte text;
