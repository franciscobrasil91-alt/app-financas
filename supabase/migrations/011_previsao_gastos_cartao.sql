-- Migration 011: previsão de gastos recorrentes no cartão (combustível, supermercado...)
-- A previsão entra na fatura dos meses futuros; as compras reais da mesma
-- categoria + cartão (no mês da fatura) vão abatendo o valor previsto.
-- restante = max(0, valor_mensal - realizado)
-- Execute no SQL Editor do Supabase

create table if not exists public.previsoes_gasto_cartao (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null,
  cartao_id     uuid references public.cartoes_credito(id) on delete cascade not null,
  categoria_id  uuid references public.categorias(id) on delete cascade not null,
  valor_mensal  numeric(12,2) not null check (valor_mensal > 0),
  mes_inicio    integer not null,            -- YYYYMM: primeiro mês em que a previsão vale
  ativa         boolean not null default true,
  created_at    timestamptz default now(),
  unique (user_id, cartao_id, categoria_id)
);

alter table public.previsoes_gasto_cartao enable row level security;

create policy "users own previsoes_gasto_cartao"
  on public.previsoes_gasto_cartao
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.previsoes_gasto_cartao to authenticated;
