'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { garantirAbertura, recalcularSaldoAtual, hojeSaoPaulo } from '@/lib/reservas-db'

export async function getAplicacoes() {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data } = await supabase
    .from('aplicacoes')
    .select(`
      *,
      valores:aportes_valores(mes_referencia, valor)
    `)
    .eq('user_id', user.id)
    .order('nome')

  return data ?? []
}

export async function criarAplicacao(formData: {
  nome: string
  tipo: string
  taxa_anual: number
  tributacao: string
  saldo_atual: number
  data_inicio?: string
  ativa: boolean
  valores: Record<number, number>
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: aplicacao, error } = await supabase
    .from('aplicacoes')
    .insert({
      user_id: user.id,
      nome: formData.nome,
      tipo: formData.tipo,
      taxa_anual: formData.taxa_anual,
      tributacao: formData.tributacao,
      saldo_atual: formData.saldo_atual,
      data_inicio: formData.data_inicio || null,
      ativa: formData.ativa,
    })
    .select()
    .single()

  if (error || !aplicacao) return { error: error?.message ?? 'Erro' }

  const valoresRows = Object.entries(formData.valores)
    .filter(([, v]) => v > 0)
    .map(([mesRef, valor]) => ({
      aplicacao_id: aplicacao.id,
      user_id: user.id,
      mes_referencia: parseInt(mesRef),
      valor,
    }))

  if (valoresRows.length > 0) {
    await supabase.from('aportes_valores').insert(valoresRows)
  }

  revalidatePath('/reservas')
  revalidatePath('/dashboard')
  return { success: true }
}

export async function atualizarAplicacao(id: string, formData: {
  nome: string
  tipo: string
  taxa_anual: number
  tributacao: string
  saldo_atual: number
  data_inicio?: string
  ativa: boolean
  valores: Record<number, number>
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: antes } = await supabase
    .from('aplicacoes')
    .select('id, saldo_atual, data_inicio')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  const { error } = await supabase
    .from('aplicacoes')
    .update({
      nome: formData.nome,
      tipo: formData.tipo,
      taxa_anual: formData.taxa_anual,
      tributacao: formData.tributacao,
      saldo_atual: formData.saldo_atual,
      data_inicio: formData.data_inicio || null,
      ativa: formData.ativa,
    })
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) return { error: error.message }

  // Mudou o saldo na edição → vira um "valor atual informado" no extrato (mantém a taxa real e o líquido coerentes)
  if (antes && Number(antes.saldo_atual ?? 0) !== Number(formData.saldo_atual)) {
    await garantirAbertura(supabase, user.id, { ...(antes as any), saldo_atual: antes.saldo_atual })
    const { error: eMov } = await supabase.from('aplicacao_movimentos').insert({
      user_id: user.id,
      aplicacao_id: id,
      tipo: 'saldo',
      data: hojeSaoPaulo(),
      valor: formData.saldo_atual,
      observacao: 'Ajustado na edição da aplicação',
    })
    if (!eMov) await recalcularSaldoAtual(supabase, user.id, id)
  }

  const valoresRows = Object.entries(formData.valores).map(([mesRef, valor]) => ({
    aplicacao_id: id,
    user_id: user.id,
    mes_referencia: parseInt(mesRef),
    valor: valor || 0,
  }))

  if (valoresRows.length > 0) {
    await supabase
      .from('aportes_valores')
      .upsert(valoresRows, { onConflict: 'aplicacao_id,mes_referencia' })
  }

  revalidatePath('/reservas')
  revalidatePath('/dashboard')
  return { success: true }
}

export async function deletarAplicacao(id: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  await supabase.from('aplicacoes').delete().eq('id', id).eq('user_id', user.id)
  revalidatePath('/reservas')
  revalidatePath('/dashboard')
  return { success: true }
}

// ─── Aportes mensais previstos (aparecem no Controle Mensal) ─────────────────

function revalidarAportes() {
  revalidatePath('/reservas')
  revalidatePath('/checklist')
  revalidatePath('/dashboard')
}

export async function salvarAportesPrevistos(aplicacaoId: string, valores: Record<number, number>) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: ap } = await supabase
    .from('aplicacoes')
    .select('id')
    .eq('id', aplicacaoId)
    .eq('user_id', user.id)
    .maybeSingle()
  if (!ap) return { error: 'Aplicação não encontrada' }

  const rows = Object.entries(valores).map(([mes, valor]) => ({
    aplicacao_id: aplicacaoId,
    user_id: user.id,
    mes_referencia: parseInt(mes),
    valor: valor > 0 ? valor : 0,
  }))
  if (rows.length === 0) return { success: true }

  const { error } = await supabase
    .from('aportes_valores')
    .upsert(rows, { onConflict: 'aplicacao_id,mes_referencia' })
  if (error) return { error: error.message }

  revalidarAportes()
  return { success: true }
}
