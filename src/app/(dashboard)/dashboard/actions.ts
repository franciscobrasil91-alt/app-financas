'use server'
import { createClient } from '@/lib/supabase/server'
import { revalidatePath } from 'next/cache'
import { addMonthsToRef, mesReferenciaLabelCurto, dateToMesRef, gerarGradeMeses, mesAtualSP } from '@/lib/utils'
import type { DashboardSummary, ProjecaoMes, EvolucaoReserva } from '@/lib/types'
import { taxaEstimada } from '@/lib/reservas'
import { getMovimentosPorAplicacao } from '../reservas/extrato-actions'
import { calcPrevisoes, restantePorCartao, totalRestante } from '@/lib/previsao'

export async function getDashboardData(mesRef: number) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  // Item inativo continua no mês atual e nos passados; só some dos meses futuros
  const filtroAtiva = mesRef > mesAtualSP() ? [true] : [true, false]

  // Tudo em paralelo — busca IDs junto para calcular pendentes via checklist
  const [
    { data: receitasValores },
    { data: despesasValores },
    { data: lancamentosCartao },
    { data: aportesValores },
    { data: saldoBancario },
    { data: saldoHojeRow },
    { data: checklistRaw },
    previsoesPorMes,
    { data: aportesFeitos },
  ] = await Promise.all([
    supabase
      .from('receitas_valores')
      .select('receita_id, valor, receita:receitas!inner(ativa)')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .in('receitas.ativa', filtroAtiva)
      .gt('valor', 0),
    supabase
      .from('despesas_valores')
      .select('despesa_id, valor, despesa:despesas!inner(ativa)')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .in('despesas.ativa', filtroAtiva)
      .gt('valor', 0),
    supabase
      .from('lancamentos_cartao')
      .select('cartao_id, valor_parcela')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef),
    supabase
      .from('aportes_valores')
      .select('aplicacao_id, valor, aplicacao:aplicacoes!inner(ativa)')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .eq('aplicacoes.ativa', true),
    supabase
      .from('saldos_bancarios')
      .select('saldo')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .maybeSingle(),
    supabase
      .from('saldo_inicial_mes')
      .select('saldo_hoje')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .maybeSingle(),
    supabase
      .from('checklist_mensal')
      .select('tipo, referencia_id, concluido, valor_pago')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef),
    calcPrevisoes(supabase, user.id, [mesRef]),
    supabase
      .from('gastos_avista')
      .select('aplicacao_id, valor')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesRef)
      .not('aplicacao_id', 'is', null),
  ])

  // Conjunto de itens concluídos + mapa de valores parcialmente pagos
  const concluidos = new Set<string>()
  const valoresPagos = new Map<string, number>()
  for (const c of checklistRaw ?? []) {
    const key = `${c.tipo}:${c.referencia_id}`
    if (c.concluido) concluidos.add(key)
    if ((c as any).valor_pago != null) valoresPagos.set(key, Number((c as any).valor_pago))
  }

  // Totais completos — usados nos cards secundários
  const totalReceitas = (receitasValores ?? []).reduce((s, r) => s + Number(r.valor), 0)
  const totalDespesas = (despesasValores ?? []).reduce((s, d) => s + Number(d.valor), 0)
  const totalReservas = (aportesValores ?? []).reduce((s, a) => s + Number(a.valor), 0)

  // Agrupa lancamentos por cartao_id (igual ao ChecklistSection)
  const cartaoMap = new Map<string, number>()
  for (const l of lancamentosCartao ?? []) {
    cartaoMap.set(l.cartao_id, (cartaoMap.get(l.cartao_id) ?? 0) + Number(l.valor_parcela))
  }
  // Previsão de gastos recorrentes: soma só o restante ainda não gasto
  for (const [cartaoId, restante] of Array.from(restantePorCartao(previsoesPorMes[mesRef] ?? []).entries())) {
    if (restante > 0) cartaoMap.set(cartaoId, (cartaoMap.get(cartaoId) ?? 0) + restante)
  }
  const totalCartao = Array.from(cartaoMap.values()).reduce((s, v) => s + v, 0)

  // Pendentes = ainda não concluídos, descontando o que foi pago parcialmente
  const recPendente = (receitasValores ?? [])
    .filter(r => !concluidos.has(`receita:${(r as any).receita_id}`))
    .reduce((s, r) => {
      const pago = valoresPagos.get(`receita:${(r as any).receita_id}`) ?? 0
      return s + Math.max(0, Number(r.valor) - pago)
    }, 0)

  const despPendente = (despesasValores ?? [])
    .filter(d => !concluidos.has(`despesa:${(d as any).despesa_id}`))
    .reduce((s, d) => {
      const pago = valoresPagos.get(`despesa:${(d as any).despesa_id}`) ?? 0
      return s + Math.max(0, Number(d.valor) - pago)
    }, 0)

  const fatPendente = Array.from(cartaoMap.entries())
    .filter(([cartaoId]) => !concluidos.has(`cartao:${cartaoId}`))
    .reduce((s, [cartaoId, v]) => {
      const pago = valoresPagos.get(`cartao:${cartaoId}`) ?? 0
      return s + Math.max(0, v - pago)
    }, 0)

  // Saldo Previsto = mesma fórmula do Controle Mensal: saldoAtual + recPendente - (despPendente + fatPendente + aportes pendentes)
  // Quando saldo_hoje não foi informado, usa 0 como base (igual ao checklist sem saldo preenchido)
  const saldoHoje = saldoHojeRow?.saldo_hoje != null ? Number(saldoHojeRow.saldo_hoje) : 0
  // Aportes previstos para reservas que ainda não foram feitos neste mês
  const aporteFeito = new Map<string, number>()
  for (const g of (aportesFeitos ?? []) as any[]) {
    aporteFeito.set(g.aplicacao_id, (aporteFeito.get(g.aplicacao_id) ?? 0) + Number(g.valor))
  }
  const aportePendente = (aportesValores ?? []).reduce(
    (s: number, a: any) => s + Math.max(0, Number(a.valor) - (aporteFeito.get(a.aplicacao_id) ?? 0)),
    0
  )
  const saldoPrevisto = saldoHoje + recPendente - despPendente - fatPendente - aportePendente

  const summary: DashboardSummary = {
    totalReceitas,
    totalDespesas,
    totalCartao,
    totalReservas,
    saldoPrevisto,
    saldoBancario: saldoBancario?.saldo ?? null,
  }

  return summary
}

export async function getProjecao(mesInicio: number): Promise<ProjecaoMes[]> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return []

  const meses = Array.from({ length: 6 }, (_, i) => addMonthsToRef(mesInicio, i))
  const previsoesPorMes = await calcPrevisoes(supabase, user.id, meses)
  const mesAgora = mesAtualSP()
  const filtroAtivaMes = (mes: number) => (mes > mesAgora ? [true] : [true, false])

  // Todos os 6 meses em paralelo — de ~6×latência para ~1×latência
  const resultados = await Promise.all(
    meses.map(async (mes) => {
      const [{ data: rv }, { data: dv }, { data: lc }, { data: av }] = await Promise.all([
        supabase.from('receitas_valores').select('valor, receita:receitas!inner(ativa)').eq('user_id', user.id).eq('mes_referencia', mes).in('receitas.ativa', filtroAtivaMes(mes)),
        supabase.from('despesas_valores').select('valor, despesa:despesas!inner(ativa)').eq('user_id', user.id).eq('mes_referencia', mes).in('despesas.ativa', filtroAtivaMes(mes)),
        supabase.from('lancamentos_cartao').select('valor_parcela').eq('user_id', user.id).eq('mes_referencia', mes),
        supabase.from('aportes_valores').select('valor').eq('user_id', user.id).eq('mes_referencia', mes),
      ])

      const receitas = (rv ?? []).reduce((s, r) => s + Number(r.valor), 0)
      const saidas =
        (dv ?? []).reduce((s, d) => s + Number(d.valor), 0) +
        (lc ?? []).reduce((s, l) => s + Number(l.valor_parcela), 0) +
        totalRestante(previsoesPorMes[mes] ?? []) +
        (av ?? []).reduce((s, a) => s + Number(a.valor), 0)

      return {
        mesLabel: mesReferenciaLabelCurto(mes),
        mes,
        receitas,
        saidas,
        saldo: receitas - saidas,
        deficit: saidas > receitas,
      }
    })
  )

  return resultados
}

export async function salvarSaldoBancario(mesRef: number, saldo: number) {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { error: 'Não autenticado' }

  const { error } = await supabase
    .from('saldos_bancarios')
    .upsert(
      { user_id: user.id, mes_referencia: mesRef, saldo, updated_at: new Date().toISOString() },
      { onConflict: 'user_id,mes_referencia' }
    )

  if (error) return { error: error.message }
  revalidatePath('/dashboard')
  return { success: true }
}

// Evolução futura da reserva: saldo de hoje + rendimento (taxa real estimada, ou a cadastrada) + aportes previstos.
export async function getEvolucaoReserva(qtd = 24): Promise<EvolucaoReserva | null> {
  const supabase = createClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null

  const mesAtual = dateToMesRef(new Date())
  const meses = gerarGradeMeses(mesAtual, qtd)

  const [{ data: aps }, movsPorAplic, { data: feitos }] = await Promise.all([
    supabase
      .from('aplicacoes')
      .select('id, saldo_atual, taxa_anual, valores:aportes_valores(mes_referencia, valor)')
      .eq('user_id', user.id)
      .eq('ativa', true),
    getMovimentosPorAplicacao(),
    supabase
      .from('gastos_avista')
      .select('aplicacao_id, valor')
      .eq('user_id', user.id)
      .eq('mes_referencia', mesAtual)
      .not('aplicacao_id', 'is', null),
  ])
  if (!aps?.length) return null

  const feitoMes = new Map<string, number>()
  for (const g of (feitos ?? []) as any[]) {
    feitoMes.set(g.aplicacao_id, (feitoMes.get(g.aplicacao_id) ?? 0) + Number(g.valor))
  }

  const hoje = (aps as any[]).reduce((s, a) => s + Number(a.saldo_atual ?? 0), 0)
  const valor = new Array(qtd + 1).fill(0)
  const semRend = new Array(qtd + 1).fill(0)
  valor[0] = hoje
  semRend[0] = hoje

  let usaTaxaReal = false
  let taxaPonderada = 0
  let aportesPrevistos = 0

  for (const a of aps as any[]) {
    const saldo0 = Number(a.saldo_atual ?? 0)
    const real = taxaEstimada(movsPorAplic[a.id] ?? [])
    if (real) usaTaxaReal = true
    const taxa = real ? real.taxa : Number(a.taxa_anual ?? 0)
    taxaPonderada += taxa * saldo0
    const i = Math.pow(1 + taxa / 100, 1 / 12) - 1
    const planejado: Record<number, number> = {}
    for (const v of a.valores ?? []) planejado[v.mes_referencia] = Number(v.valor)

    let v = saldo0
    let sem = saldo0
    meses.forEach((mes, k) => {
      // no mês atual, o que já foi aportado está dentro do saldo de hoje
      const previsto = planejado[mes] ?? 0
      const aporte = k === 0 ? Math.max(0, previsto - (feitoMes.get(a.id) ?? 0)) : previsto
      v = v * (1 + i) + aporte
      sem += aporte
      aportesPrevistos += aporte
      valor[k + 1] += v
      semRend[k + 1] += sem
    })
  }

  const pontos = valor.map((v, k) => ({
    label: k === 0 ? 'Hoje' : mesReferenciaLabelCurto(meses[k - 1]),
    valor: Math.round(v * 100) / 100,
    semRendimento: Math.round(semRend[k] * 100) / 100,
  }))

  return {
    pontos,
    hoje,
    em12: pontos[Math.min(12, qtd)].valor,
    fim: pontos[qtd].valor,
    aportesPrevistos,
    taxaMedia: hoje > 0 ? taxaPonderada / hoje : 0,
    usaTaxaReal,
  }
}
