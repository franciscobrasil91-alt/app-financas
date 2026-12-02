'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { calcPrevisoes, type PrevisaoLinha } from '@/lib/previsao'

export async function getPrevisoesMes(mesRef: number): Promise<PrevisaoLinha[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []
  const r = await calcPrevisoes(supabase, user.id, [mesRef])
  return r[mesRef] ?? []
}

function revalidar() {
  revalidatePath('/cartao')
  revalidatePath('/checklist')
  revalidatePath('/dashboard')
}

export async function salvarPrevisao(payload: {
  id?: string
  cartao_id: string
  categoria_id: string
  valor_mensal: number
  mes_inicio: number
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }
  if (!(payload.valor_mensal > 0)) return { error: 'Informe um valor maior que zero' }

  if (payload.id) {
    const { error } = await supabase
      .from('previsoes_gasto_cartao')
      .update({ cartao_id: payload.cartao_id, categoria_id: payload.categoria_id, valor_mensal: payload.valor_mensal })
      .eq('id', payload.id)
      .eq('user_id', user.id)
    if (error) return { error: error.code === '23505' ? 'Já existe uma previsão para esse cartão e categoria' : error.message }
  } else {
    const { error } = await supabase.from('previsoes_gasto_cartao').insert({
      user_id: user.id,
      cartao_id: payload.cartao_id,
      categoria_id: payload.categoria_id,
      valor_mensal: payload.valor_mensal,
      mes_inicio: payload.mes_inicio,
    })
    if (error) return { error: error.code === '23505' ? 'Já existe uma previsão para esse cartão e categoria' : error.message }
  }

  revalidar()
  return { success: true }
}

export async function deletarPrevisao(id: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('previsoes_gasto_cartao')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
  if (error) return { error: error.message }

  revalidar()
  return { success: true }
}

// ─── Previsão pontual (só para um mês) ───────────────────────────────────────

export async function salvarPrevisaoMes(payload: {
  cartao_id: string
  categoria_id: string
  mes_referencia: number
  valor: number
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }
  if (!(payload.valor >= 0)) return { error: 'Informe um valor válido' }

  const { error } = await supabase
    .from('previsoes_gasto_cartao_mes')
    .upsert(
      {
        user_id: user.id,
        cartao_id: payload.cartao_id,
        categoria_id: payload.categoria_id,
        mes_referencia: payload.mes_referencia,
        valor: payload.valor,
      },
      { onConflict: 'user_id,cartao_id,categoria_id,mes_referencia' }
    )
  if (error) return { error: error.message }

  revalidar()
  return { success: true }
}

export async function deletarPrevisaoMes(id: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('previsoes_gasto_cartao_mes')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)
  if (error) return { error: error.message }

  revalidar()
  return { success: true }
}
