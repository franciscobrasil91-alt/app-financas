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
    .select('id, aplicacao_id, tipo, data, valor, observacao, gasto_id, impostos, created_at')
    .eq('user_id', user.id)
  if (error || !data) return {}
  const out: Record<string, Mov[]> = {}
  for (const m of data as any[]) {
    ;(out[m.aplicacao_id] ??= []).push({ ...m, valor: Number(m.valor), impostos: m.impostos != null ? Number(m.impostos) : null })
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
    .select('id, tipo, data, valor, observacao, gasto_id, impostos, created_at')
    .eq('aplicacao_id', aplicacaoId)
    .eq('user_id', user.id)

  const movimentos = ordenar(((data ?? []) as any[]).map((m) => ({ ...m, valor: Number(m.valor), impostos: m.impostos != null ? Number(m.impostos) : null })))
  return { aplicacao: ap as any, movimentos }
}

export async function registrarMovimento(payload: {
  aplicacao_id: string
  tipo: 'aporte' | 'resgate' | 'saldo'
  data: string
  valor: number
  observacao?: string
  impostos?: number // IR + IOF mostrados pelo banco (só para tipo 'saldo')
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

  const impostos = payload.tipo === 'saldo' && payload.impostos != null && payload.impostos >= 0 ? payload.impostos : null

  // Um único valor atual por dia: se já existe, atualiza
  let existenteId: string | null = null
  if (payload.tipo === 'saldo') {
    const { data: ex } = await supabase
      .from('aplicacao_movimentos')
      .select('id')
      .eq('aplicacao_id', payload.aplicacao_id)
      .eq('user_id', user.id)
      .eq('tipo', 'saldo')
      .eq('data', payload.data)
      .limit(1)
      .maybeSingle()
    existenteId = (ex as any)?.id ?? null
  }

  const linha = {
    valor: payload.valor,
    observacao: payload.observacao?.trim() || null,
    ...(payload.tipo === 'saldo' ? { impostos } : {}),
  }
  const { error } = existenteId
    ? await supabase.from('aplicacao_movimentos').update(linha as any).eq('id', existenteId).eq('user_id', user.id)
    : await supabase.from('aplicacao_movimentos').insert({
        user_id: user.id,
        aplicacao_id: payload.aplicacao_id,
        tipo: payload.tipo,
        data: payload.data,
        ...linha,
      } as any)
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
