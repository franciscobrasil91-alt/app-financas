'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { garantirAbertura, recalcularSaldoAtual } from '@/lib/reservas-db'
import { ordenar, type Mov } from '@/lib/reservas'

function revalidar(id: string) {
  revalidatePath('/reservas')
  revalidatePath(`/reservas/${id}`)
  revalidatePath('/dashboard')
  revalidatePath('/checklist')
}

// Movimentos de todas as aplicações (para a lista de Reservas). Falha em silêncio se a tabela ainda não existe.
export async function getMovimentosPorAplicacao(): Promise<Record<string, Mov[]>> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return {}
  const { data, error } = await supabase
    .from('aplicacao_movimentos')
    .select('id, aplicacao_id, tipo, data, valor, observacao, gasto_id, created_at')
    .eq('user_id', user.id)
  if (error || !data) return {}
  const out: Record<string, Mov[]> = {}
  for (const m of data as any[]) {
    ;(out[m.aplicacao_id] ??= []).push({ ...m, valor: Number(m.valor) })
  }
  return out
}

export async function getExtrato(aplicacaoId: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data: ap } = await supabase
    .from('aplicacoes')
    .select('*')
    .eq('id', aplicacaoId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!ap) return null

  await garantirAbertura(supabase, user.id, ap as any)

  const { data } = await supabase
    .from('aplicacao_movimentos')
    .select('id, tipo, data, valor, observacao, gasto_id, created_at')
    .eq('aplicacao_id', aplicacaoId)
    .eq('user_id', user.id)

  const movimentos = ordenar(((data ?? []) as any[]).map((m) => ({ ...m, valor: Number(m.valor) })))
  return { aplicacao: ap as any, movimentos }
}

export async function registrarMovimento(payload: {
  aplicacao_id: string
  tipo: 'aporte' | 'resgate' | 'saldo'
  data: string
  valor: number
  observacao?: string
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  if (payload.tipo === 'saldo' ? !(payload.valor >= 0) : !(payload.valor > 0)) {
    return { error: 'Informe um valor válido' }
  }
  if (!payload.data) return { error: 'Informe a data' }

  const { data: ap } = await supabase
    .from('aplicacoes')
    .select('id, saldo_atual, data_inicio')
    .eq('id', payload.aplicacao_id)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!ap) return { error: 'Aplicação não encontrada' }

  await garantirAbertura(supabase, user.id, ap as any)

  const { error } = await supabase.from('aplicacao_movimentos').insert({
    user_id: user.id,
    aplicacao_id: payload.aplicacao_id,
    tipo: payload.tipo,
    data: payload.data,
    valor: payload.valor,
    observacao: payload.observacao?.trim() || null,
  })
  if (error) return { error: error.message }

  await recalcularSaldoAtual(supabase, user.id, payload.aplicacao_id)
  revalidar(payload.aplicacao_id)
  return { success: true }
}

export async function deletarMovimento(id: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: mov } = await supabase
    .from('aplicacao_movimentos')
    .select('aplicacao_id, gasto_id')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!mov) return { error: 'Movimento não encontrado' }
  if ((mov as any).gasto_id) return { error: 'Esse aporte foi lançado no Controle Mensal — remova por lá.' }

  const { error } = await supabase.from('aplicacao_movimentos').delete().eq('id', id).eq('user_id', user.id)
  if (error) return { error: error.message }

  await recalcularSaldoAtual(supabase, user.id, (mov as any).aplicacao_id)
  revalidar((mov as any).aplicacao_id)
  return { success: true }
}
