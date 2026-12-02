// Previsão de gastos recorrentes no cartão.
// restante = max(0, previsto - realizado), por (mês da fatura, cartão, categoria).
// "Realizado" = compras novas (não recorrentes, 1ª parcela) da mesma categoria e
// cartão cujo mes_referencia (mês da fatura) é o mês consultado.

export interface PrevisaoLinha {
  id: string
  cartao_id: string
  cartao_nome: string
  categoria_id: string
  categoria_nome: string
  categoria_cor: string | null
  previsto: number
  realizado: number
  restante: number
}

export async function calcPrevisoes(
  supabase: any,
  userId: string,
  meses: number[]
): Promise<Record<number, PrevisaoLinha[]>> {
  const resultado: Record<number, PrevisaoLinha[]> = {}
  for (const m of meses) resultado[m] = []
  if (meses.length === 0) return resultado

  const { data: previsoes } = await supabase
    .from('previsoes_gasto_cartao')
    .select('id, cartao_id, categoria_id, valor_mensal, mes_inicio, cartao:cartoes_credito(nome), categoria:categorias(nome, cor)')
    .eq('user_id', userId)
    .eq('ativa', true)

  if (!previsoes?.length) return resultado

  const { data: lancs } = await supabase
    .from('lancamentos_cartao')
    .select('cartao_id, categoria_id, mes_referencia, valor_parcela')
    .eq('user_id', userId)
    .in('mes_referencia', meses)
    .eq('parcela_atual', 1)
    .or('recorrente.is.null,recorrente.eq.false')
    .in('categoria_id', previsoes.map((p: any) => p.categoria_id))

  const realizado = new Map<string, number>()
  for (const l of lancs ?? []) {
    const k = `${l.mes_referencia}|${l.cartao_id}|${l.categoria_id}`
    realizado.set(k, (realizado.get(k) ?? 0) + Number(l.valor_parcela))
  }

  for (const mes of meses) {
    for (const p of previsoes as any[]) {
      if (mes < p.mes_inicio) continue
      const previsto = Number(p.valor_mensal)
      const real = realizado.get(`${mes}|${p.cartao_id}|${p.categoria_id}`) ?? 0
      resultado[mes].push({
        id: p.id,
        cartao_id: p.cartao_id,
        cartao_nome: p.cartao?.nome ?? 'Cartão',
        categoria_id: p.categoria_id,
        categoria_nome: p.categoria?.nome ?? 'Categoria',
        categoria_cor: p.categoria?.cor ?? null,
        previsto,
        realizado: real,
        restante: Math.max(0, previsto - real),
      })
    }
  }
  return resultado
}

// Soma do restante previsto por cartão
export function restantePorCartao(linhas: PrevisaoLinha[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const l of linhas) m.set(l.cartao_id, (m.get(l.cartao_id) ?? 0) + l.restante)
  return m
}

export function totalRestante(linhas: PrevisaoLinha[]): number {
  return linhas.reduce((s, l) => s + l.restante, 0)
}
