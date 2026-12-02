-- Migration 012: previsão pontual para um mês específico (ex.: mês de viagem)
-- No mês escolhido, o valor daqui SUBSTITUI a previsão recorrente da mesma
-- categoria + cartão (ou cria uma previsão só para aquele mês, se não houver recorrente).
-- Valor 0 é permitido (ex.: mês em que você não vai gastar nada nessa categoria).
-- Execute no SQL Editor do Supabase

create table if not exists public.previsoes_gasto_cartao_mes (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid references auth.users(id) on delete cascade not null,
  cartao_id       uuid references public.cartoes_credito(id) on delete cascade not null,
  categoria_id    uuid references public.categorias(id) on delete cascade not null,
  mes_referencia  integer not null,   -- YYYYMM da fatura
  valor           numeric(12,2) not null check (valor >= 0),
  created_at      timestamptz default now(),
  unique (user_id, cartao_id, categoria_id, mes_referencia)
);

alter table public.previsoes_gasto_cartao_mes enable row level security;

create policy "users own previsoes_gasto_cartao_mes"
  on public.previsoes_gasto_cartao_mes
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.previsoes_gasto_cartao_mes to authenticated;
