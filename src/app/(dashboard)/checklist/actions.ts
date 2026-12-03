'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { mesAtualSP } from '@/lib/utils'
import { calcPrevisoes } from '@/lib/previsao'
import { garantirAbertura, recalcularSaldoAtual } from '@/lib/reservas-db'

export interface FaturaCartao {
  cartao_id: string
  nome: string
  total: number
  previsto?: number // parte do total que ainda é previsão (não realizada)
}

export interface ItemDespesa {
  id: string
  descricao: string
  valor: number
  dia_vencimento: number | null
}

export interface ItemReceita {
  id: string
  descricao: string
  valor: number
}

export interface ChecklistData {
  faturas: FaturaCartao[]
  despesas: ItemDespesa[]
  receitas: ItemReceita[]
  concluidos: Record<string, boolean>      // chave: "tipo:referencia_id"
  valoresPagos: Record<string, number>     // chave: "tipo:referencia_id" — somente pagamentos parciais
}

export async function getChecklistData(mesRef: number): Promise<ChecklistData> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { faturas: [], despesas: [], receitas: [], concluidos: {}, valoresPagos: {} }

  // Item inativo continua aparecendo no mês atual e nos passados; só some dos meses futuros
  const filtroAtiva = mesRef > mesAtualSP() ? [true] : [true, false]

  // Todas as 4 queries em paralelo
  const [
    { data: lancamentos },
    { data: despesasRaw },
    { data: receitasRaw },
    { data: checkRaw },
  ] = await Promise.all([
    supabase
      .from('lancamentos_cartao')
      .select('cartao_id, valor_parcela, cartao:cartoes_credito(id, nome)')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef),
    supabase
      .from('despesas')
      .select('id, descricao, dia_vencimento, despesas_valores!inner(valor, mes_referencia)')
      .eq('user_id', user.id)
      .in('ativa', filtroAtiva)
      .eq('despesas_valores.mes_referencia', mesRef)
      .gt('despesas_valores.valor', 0),
    supabase
      .from('receitas')
      .select('id, descricao, receitas_valores!inner(valor, mes_referencia)')
      .eq('user_id', user.id)
      .in('ativa', filtroAtiva)
      .eq('receitas_valores.mes_referencia', mesRef)
      .gt('receitas_valores.valor', 0),
    supabase
      .from('checklist_mensal')
      .select('tipo, referencia_id, concluido, valor_pago')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef),
  ])

  const cartaoMap = new Map<string, FaturaCartao>()
  for (const l of lancamentos ?? []) {
    const cartao = l.cartao as any
    if (!cartao) continue
    const atual = cartaoMap.get(cartao.id)
    if (atual) {
      atual.total += Number(l.valor_parcela)
    } else {
      cartaoMap.set(cartao.id, { cartao_id: cartao.id, nome: cartao.nome, total: Number(l.valor_parcela) })
    }
  }
  // Previsão de gastos recorrentes: soma só o que ainda não foi gasto
  const previsoesMes = (await calcPrevisoes(supabase, user.id, [mesRef]))[mesRef] ?? []
  for (const p of previsoesMes) {
    if (p.restante <= 0) continue
    const atual = cartaoMap.get(p.cartao_id)
    if (atual) {
      atual.total += p.restante
      atual.previsto = (atual.previsto ?? 0) + p.restante
    } else {
      cartaoMap.set(p.cartao_id, { cartao_id: p.cartao_id, nome: p.cartao_nome, total: p.restante, previsto: p.restante })
    }
  }
  const faturas = Array.from(cartaoMap.values()).filter((f) => f.total > 0)

  const despesas: ItemDespesa[] = (despesasRaw ?? []).map((d: any) => ({
    id: d.id,
    descricao: d.descricao,
    dia_vencimento: d.dia_vencimento,
    valor: Number(d.despesas_valores?.[0]?.valor ?? 0),
  }))

  const receitas: ItemReceita[] = (receitasRaw ?? []).map((r: any) => ({
    id: r.id,
    descricao: r.descricao,
    valor: Number(r.receitas_valores?.[0]?.valor ?? 0),
  }))

  const concluidos: Record<string, boolean> = {}
  const valoresPagos: Record<string, number> = {}
  for (const c of checkRaw ?? []) {
    const key = `${c.tipo}:${c.referencia_id}`
    concluidos[key] = c.concluido
    if ((c as any).valor_pago != null) valoresPagos[key] = Number((c as any).valor_pago)
  }

  // Fatura paga parcialmente cujo valor pago já cobre o total → conta como paga
  for (const f of faturas) {
    const key = `cartao:${f.cartao_id}`
    if (!concluidos[key] && (valoresPagos[key] ?? 0) >= f.total - 0.005) concluidos[key] = true
  }

  return { faturas, despesas, receitas, concluidos, valoresPagos }
}

// Usado apenas para DESmarcar um item (concluido=false) — limpa valor_pago junto
export async function toggleChecklist(
  mesRef: number,
  tipo: 'cartao' | 'despesa' | 'receita',
  referenciaId: string,
  concluido: boolean
) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('checklist_mensal')
    .upsert(
      { user_id: user.id, mes_referencia: mesRef, tipo, referencia_id: referenciaId, concluido, valor_pago: null } as any,
      { onConflict: 'user_id,mes_referencia,tipo,referencia_id' }
    )

  if (error) return { error: error.message }

  revalidatePath('/checklist')
  return { success: true }
}

// Registra pagamento total ou parcial de um item
// Se valorPago >= valorTotal → concluido=true (pago integralmente)
// Se valorPago < valorTotal  → concluido=false, valor_pago=valorPago (pago parcialmente)
export async function registrarPagamento(
  mesRef: number,
  tipo: 'cartao' | 'despesa' | 'receita',
  referenciaId: string,
  valorPago: number,
  valorTotal: number
) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const concluido = valorPago >= valorTotal

  const { error } = await supabase
    .from('checklist_mensal')
    .upsert(
      {
        user_id: user.id,
        mes_referencia: mesRef,
        tipo,
        referencia_id: referenciaId,
        concluido,
        valor_pago: concluido ? null : valorPago,
      } as any,
      { onConflict: 'user_id,mes_referencia,tipo,referencia_id' }
    )

  if (error) return { error: error.message }

  revalidatePath('/checklist')
  return { success: true, concluido }
}

// ─── Saldo Inicial ────────────────────────────────────────────────────────────

export async function getSaldoInicial(mesRef: number): Promise<number | null> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const { data } = await supabase
    .from('saldo_inicial_mes')
    .select('valor')
    .eq('user_id', user.id)
    .eq('mes_referencia', mesRef)
    .maybeSingle()

  return data?.valor ?? null
}

export async function salvarSaldoInicial(mesRef: number, valor: number) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('saldo_inicial_mes')
    .upsert(
      { user_id: user.id, mes_referencia: mesRef, valor, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,mes_referencia' }
    )

  if (error) return { error: error.message }
  revalidatePath('/checklist')
  return { success: true }
}

export async function salvarSaldoHoje(mesRef: number, valor: number) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('saldo_inicial_mes')
    .upsert(
      { user_id: user.id, mes_referencia: mesRef, saldo_hoje: valor, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,mes_referencia' }
    )

  if (error) return { error: error.message }
  return { success: true }
}

// ─── Gastos à Vista ───────────────────────────────────────────────────────────

export interface GastoAvista {
  id: string
  descricao: string
  valor: number
  data_gasto: string
  categoria_id: string | null
  categoria?: { nome: string; cor: string | null } | null
  aplicacao_id?: string | null // preenchido = aporte em aplicação (vai para Reservas)
}

export async function getGastosAvista(mesRef: number): Promise<GastoAvista[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const { data } = await supabase
    .from('gastos_avista')
    .select('id, descricao, valor, data_gasto, categoria_id, aplicacao_id, categoria:categorias(nome, cor)')
    .eq('user_id', user.id)
    .eq('mes_referencia', mesRef)
    .order('data_gasto', { ascending: false })
    .order('created_at', { ascending: false })

  return (data ?? []).map((g: any) => ({
    id: g.id,
    descricao: g.descricao,
    valor: Number(g.valor),
    data_gasto: g.data_gasto,
    categoria_id: g.categoria_id,
    categoria: g.categoria ?? null,
    aplicacao_id: g.aplicacao_id ?? null,
  }))
}

export async function criarGastoAvista(payload: {
  mesRef: number
  descricao: string
  valor: number
  data_gasto: string
  categoria_id?: string
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: novo, error } = await supabase.from('gastos_avista').insert({
    user_id: user.id,
    mes_referencia: payload.mesRef,
    descricao: payload.descricao,
    valor: payload.valor,
    data_gasto: payload.data_gasto,
    categoria_id: payload.categoria_id ?? null,
  }).select('id').single()

  if (error) return { error: error.message }
  revalidatePath('/checklist')
  return { success: true, id: novo?.id as string | undefined }
}

// Aporte em aplicação: sai do caixa do mês e soma no saldo da aplicação (Reservas)
export async function criarAporteAplicacao(payload: {
  mesRef: number
  aplicacao_id: string
  valor: number
  data_gasto: string
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }
  if (!(payload.valor > 0)) return { error: 'Informe um valor maior que zero' }

  const { data: ap } = await supabase
    .from('aplicacoes')
    .select('id, nome, saldo_atual, data_inicio')
    .eq('id', payload.aplicacao_id)
    .eq('user_id', user.id)
    .single()
  if (!ap) return { error: 'Aplicação não encontrada' }

  // Aplicação antiga sem extrato: registra o saldo atual como saldo inicial antes do aporte
  await garantirAbertura(supabase, user.id, ap as any)

  const { data: novo, error } = await supabase
    .from('gastos_avista')
    .insert({
      user_id: user.id,
      mes_referencia: payload.mesRef,
      descricao: `Aplicação: ${ap.nome}`,
      valor: payload.valor,
      data_gasto: payload.data_gasto,
      aplicacao_id: ap.id,
    } as any)
    .select('id')
    .single()
  if (error || !novo) return { error: error?.message ?? 'Erro ao registrar' }

  // Registra no extrato da aplicação; o saldo da aplicação é recalculado a partir dele
  const { error: eMov } = await supabase.from('aplicacao_movimentos').insert({
    user_id: user.id,
    aplicacao_id: ap.id,
    tipo: 'aporte',
    data: payload.data_gasto,
    valor: payload.valor,
    observacao: 'Lançado no Controle Mensal',
    gasto_id: novo.id,
  })
  const recalculado = !eMov && (await recalcularSaldoAtual(supabase, user.id, ap.id))
  if (!recalculado) {
    // Sem extrato disponível: soma direto no saldo da aplicação
    const { error: e2 } = await supabase
      .from('aplicacoes')
      .update({ saldo_atual: Number(ap.saldo_atual ?? 0) + payload.valor })
      .eq('id', ap.id)
      .eq('user_id', user.id)
    if (e2) {
      await supabase.from('gastos_avista').delete().eq('id', novo.id).eq('user_id', user.id)
      return { error: e2.message }
    }
  }

  revalidatePath('/checklist')
  revalidatePath('/reservas')
  revalidatePath('/dashboard')
  return { success: true, id: novo.id as string, nome: ap.nome as string }
}

// ─── Criação de item pontual direto no checklist ─────────────────────────────

export async function criarDespesaPontual(mesRef: number, data: {
  descricao: string
  valor: number
  dia_vencimento?: number | null
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: despesa, error: e1 } = await supabase
    .from('despesas')
    .insert({ user_id: user.id, descricao: data.descricao, tipo: 'pontual', dia_vencimento: data.dia_vencimento ?? null, ativa: true })
    .select('id')
    .single()

  if (e1) return { error: e1.message }

  const { error: e2 } = await supabase
    .from('despesas_valores')
    .insert({ despesa_id: despesa.id, user_id: user.id, mes_referencia: mesRef, valor: data.valor })

  if (e2) return { error: e2.message }

  revalidatePath('/checklist')
  return { success: true, id: despesa.id }
}

export async function criarReceitaPontual(mesRef: number, data: {
  descricao: string
  valor: number
}) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { data: receita, error: e1 } = await supabase
    .from('receitas')
    .insert({ user_id: user.id, descricao: data.descricao, tipo: 'pontual', ativa: true })
    .select('id')
    .single()

  if (e1) return { error: e1.message }

  const { error: e2 } = await supabase
    .from('receitas_valores')
    .insert({ receita_id: receita.id, user_id: user.id, mes_referencia: mesRef, valor: data.valor })

  if (e2) return { error: e2.message }

  revalidatePath('/checklist')
  return { success: true, id: receita.id }
}

// ─── Remoção de item do mês no checklist ─────────────────────────────────────

export async function removerDespesaDoMes(id: string, mesRef: number) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  // Remove o valor deste mês
  await supabase
    .from('despesas_valores')
    .delete()
    .eq('despesa_id', id)
    .eq('mes_referencia', mesRef)

  // Remove também do checklist se estava marcado
  await supabase
    .from('checklist_mensal')
    .delete()
    .eq('user_id', user.id)
    .eq('mes_referencia', mesRef)
    .eq('tipo', 'despesa')
    .eq('referencia_id', id)

  // Se for pontual e não tiver mais valores, apaga o registro pai
  const { count } = await supabase
    .from('despesas_valores')
    .select('*', { count: 'exact', head: true })
    .eq('despesa_id', id)

  if (count === 0) {
    await supabase.from('despesas').delete().eq('id', id).eq('user_id', user.id)
  }

  revalidatePath('/checklist')
  revalidatePath('/despesas')
  return { success: true }
}

export async function removerReceitaDoMes(id: string, mesRef: number) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  await supabase
    .from('receitas_valores')
    .delete()
    .eq('receita_id', id)
    .eq('mes_referencia', mesRef)

  await supabase
    .from('checklist_mensal')
    .delete()
    .eq('user_id', user.id)
    .eq('mes_referencia', mesRef)
    .eq('tipo', 'receita')
    .eq('referencia_id', id)

  // Se for pontual e não tiver mais valores, apaga o registro pai
  const { count } = await supabase
    .from('receitas_valores')
    .select('*', { count: 'exact', head: true })
    .eq('receita_id', id)

  if (count === 0) {
    await supabase.from('receitas').delete().eq('id', id).eq('user_id', user.id)
  }

  revalidatePath('/checklist')
  revalidatePath('/receitas')
  return { success: true }
}

// ─── Edição inline de despesa/receita no checklist ───────────────────────────

export async function editarDespesaChecklist(
  id: string,
  mesRef: number,
  data: { descricao: string; valor: number; dia_vencimento?: number | null }
) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const [r1, r2] = await Promise.all([
    supabase
      .from('despesas')
      .update({ descricao: data.descricao, dia_vencimento: data.dia_vencimento ?? null })
      .eq('id', id)
      .eq('user_id', user.id),
    supabase
      .from('despesas_valores')
      .upsert(
        { despesa_id: id, user_id: user.id, mes_referencia: mesRef, valor: data.valor },
        { onConflict: 'despesa_id,mes_referencia' }
      ),
  ])

  if (r1.error) return { error: r1.error.message }
  if (r2.error) return { error: r2.error.message }

  revalidatePath('/checklist')
  revalidatePath('/despesas')
  return { success: true }
}

export async function editarReceitaChecklist(
  id: string,
  mesRef: number,
  data: { descricao: string; valor: number }
) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const [r1, r2] = await Promise.all([
    supabase
      .from('receitas')
      .update({ descricao: data.descricao })
      .eq('id', id)
      .eq('user_id', user.id),
    supabase
      .from('receitas_valores')
      .upsert(
        { receita_id: id, user_id: user.id, mes_referencia: mesRef, valor: data.valor },
        { onConflict: 'receita_id,mes_referencia' }
      ),
  ])

  if (r1.error) return { error: r1.error.message }
  if (r2.error) return { error: r2.error.message }

  revalidatePath('/checklist')
  revalidatePath('/receitas')
  return { success: true }
}

export async function deletarGastoAvista(id: string) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  // Se era um aporte em aplicação, desfaz o valor no saldo da aplicação
  const { data: gasto } = await supabase
    .from('gastos_avista')
    .select('valor, aplicacao_id')
    .eq('id', id)
    .eq('user_id', user.id)
    .maybeSingle()

  const { error } = await supabase
    .from('gastos_avista')
    .delete()
    .eq('id', id)
    .eq('user_id', user.id)

  if (error) return { error: error.message }

  const aplicacaoId = (gasto as any)?.aplicacao_id as string | null | undefined
  if (aplicacaoId) {
    // O movimento do extrato some junto (cascade); recalcula o saldo a partir do que sobrou
    const recalculado = await recalcularSaldoAtual(supabase, user.id, aplicacaoId)
    if (!recalculado) {
      const { data: ap } = await supabase
        .from('aplicacoes')
        .select('saldo_atual')
        .eq('id', aplicacaoId)
        .eq('user_id', user.id)
        .maybeSingle()
      if (ap) {
        await supabase
          .from('aplicacoes')
          .update({ saldo_atual: Math.max(0, Number(ap.saldo_atual ?? 0) - Number(gasto!.valor)) })
          .eq('id', aplicacaoId)
          .eq('user_id', user.id)
      }
    }
    revalidatePath('/reservas')
    revalidatePath('/dashboard')
  }

  revalidatePath('/checklist')
  return { success: true }
}

// ─── Aportes previstos (Reservas) no mês ─────────────────────────────────────

export interface AportePrevisto {
  aplicacao_id: string
  nome: string
  previsto: number
  realizado: number // já lançado como aporte neste mês
}

export async function getAportesPrevistosMes(mesRef: number): Promise<AportePrevisto[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const [{ data: previstos }, { data: feitos }] = await Promise.all([
    supabase
      .from('aportes_valores')
      .select('aplicacao_id, valor, aplicacao:aplicacoes!inner(nome, ativa)')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .eq('aplicacoes.ativa', true)
      .gt('valor', 0),
    supabase
      .from('gastos_avista')
      .select('aplicacao_id, valor')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .not('aplicacao_id', 'is', null),
  ])

  const realizado = new Map<string, number>()
  for (const g of (feitos ?? []) as any[]) {
    realizado.set(g.aplicacao_id, (realizado.get(g.aplicacao_id) ?? 0) + Number(g.valor))
  }

  return ((previstos ?? []) as any[]).map((p) => ({
    aplicacao_id: p.aplicacao_id,
    nome: p.aplicacao?.nome ?? 'Aplicação',
    previsto: Number(p.valor),
    realizado: realizado.get(p.aplicacao_id) ?? 0,
  }))
}
