-- Simulação do custo de aquisição: guarda só o que a pessoa mudou em cima do preenchimento automático.
ALTER TABLE analise ADD COLUMN simulacao jsonb NOT NULL DEFAULT '{}'::jsonb;
