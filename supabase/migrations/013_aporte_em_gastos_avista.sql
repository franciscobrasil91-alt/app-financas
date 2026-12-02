-- Migration 013: aporte em aplicação lançado pelo Controle Mensal
-- Um lançamento com aplicacao_id preenchido é um aporte: sai do caixa do mês
-- (deixa de aparecer como "gasto não identificado") e soma no saldo da aplicação em Reservas.
alter table public.gastos_avista
  add column if not exists aplicacao_id uuid references public.aplicacoes(id) on delete set null;
