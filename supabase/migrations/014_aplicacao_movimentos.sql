-- Migration 014: extrato (conta corrente) de cada aplicação
-- tipo 'aporte'  = dinheiro que entrou na aplicação
-- tipo 'resgate' = dinheiro que saiu da aplicação
-- tipo 'saldo'   = valor atual informado por você (bruto, como o banco mostra) numa data
-- Com os valores informados o sistema calcula a taxa real de rendimento e o líquido de IR/IOF.
create table if not exists public.aplicacao_movimentos (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid references auth.users(id) on delete cascade not null,
  aplicacao_id  uuid references public.aplicacoes(id) on delete cascade not null,
  tipo          text not null check (tipo in ('aporte','resgate','saldo')),
  data          date not null default current_date,
  valor         numeric(14,2) not null check (valor >= 0),
  observacao    text,
  gasto_id      uuid references public.gastos_avista(id) on delete cascade, -- aporte lançado no Controle Mensal
  created_at    timestamptz default now()
);

create index if not exists idx_aplic_mov on public.aplicacao_movimentos (aplicacao_id, data);

alter table public.aplicacao_movimentos enable row level security;

create policy "users own aplicacao_movimentos"
  on public.aplicacao_movimentos
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

grant select, insert, update, delete on public.aplicacao_movimentos to authenticated;
