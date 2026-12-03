-- Migration 015: impostos informados pelo banco junto com o valor atual
-- (soma de "Imposto de Renda" + "IOF" da tela "Impostos no resgate" do app do banco)
alter table public.aplicacao_movimentos
  add column if not exists impostos numeric(14,2);
