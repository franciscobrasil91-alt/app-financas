// Previsão de gastos no cartão (combustível, supermercado, viagem...).
//
// previsto(mês, cartão, categoria) = ajuste pontual do mês, se existir;
//                                    senão a previsão recorrente (a partir de mes_inicio).
// restante = max(0, previsto - realizado)
// Depois que a fatura do mês FECHA (hoje > dia de fechamento do cartão naquele mês),
// o restante vale 0: a fatura passa a refletir só o que foi realmente lançado.
//
// "Realizado" = compras novas (não recorrentes, 1ª parcela) da mesma categoria e
// cartão cujo mes_referencia (mês da fatura) é o mês consultado.

export interface PrevisaoLinha {
  cartao_id: string
  cartao_nome: string
  categoria_id: string
  categoria_nome: string
  categoria_cor: string | null
  previsto: number
  realizado: number
  restante: number
  recorrente_id: string | null // linha da previsão recorrente (se houver)
  ajuste_id: string | null     // ajuste pontual deste mês (se houver)
  fechada: boolean             // fatura já fechou → restante zerado
}

function hojeSaoPaulo(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }) // YYYY-MM-DD
}

// O mês da fatura (YYYYMM) já fechou? Compras até o dia de fechamento entram nele.
export function faturaFechada(mesRef: number, diaFechamento: number, hoje = hojeSaoPaulo()): boolean {
  const ano = Math.floor(mesRef / 100)
  const mes = mesRef % 100
  const ultimoDia = new Date(ano, mes, 0).getDate()
  const dia = Math.min(diaFechamento, ultimoDia)
  const fechamento = `${ano}-${String(mes).padStart(2, '0')}-${String(dia).padStart(2, '0')}`
  return hoje > fechamento
}

export async function calcPrevisoes(
  supabase: any,
  userId: string,
  meses: number[]
): Promise<Record<number, PrevisaoLinha[]>> {
  const resultado: Record<number, PrevisaoLinha[]> = {}
  for (const m of meses) resultado[m] = []
  if (meses.length === 0) return resultado

  const [{ data: recorrentes }, { data: ajustes }] = await Promise.all([
    supabase
      .from('previsoes_gasto_cartao')
      .select('id, cartao_id, categoria_id, valor_mensal, mes_inicio, cartao:cartoes_credito(nome, dia_fechamento), categoria:categorias(nome, cor)')
      .eq('user_id', userId)
      .eq('ativa', true),
    supabase
      .from('previsoes_gasto_cartao_mes')
      .select('id, cartao_id, categoria_id, mes_referencia, valor, cartao:cartoes_credito(nome, dia_fechamento), categoria:categorias(nome, cor)')
      .eq('user_id', userId)
      .in('mes_referencia', meses),
  ])

  if (!recorrentes?.length && !ajustes?.length) return resultado

  const categoriasIds = Array.from(new Set([
    ...(recorrentes ?? []).map((p: any) => p.categoria_id),
    ...(ajustes ?? []).map((a: any) => a.categoria_id),
  ]))

  const { data: lancs } = await supabase
    .from('lancamentos_cartao')
    .select('cartao_id, categoria_id, mes_referencia, valor_parcela')
    .eq('user_id', userId)
    .in('mes_referencia', meses)
    .eq('parcela_atual', 1)
    .or('recorrente.is.null,recorrente.eq.false')
    .in('categoria_id', categoriasIds)

  const realizado = new Map<string, number>()
  for (const l of lancs ?? []) {
    const k = `${l.mes_referencia}|${l.cartao_id}|${l.categoria_id}`
    realizado.set(k, (realizado.get(k) ?? 0) + Number(l.valor_parcela))
  }

  const hoje = hojeSaoPaulo()

  for (const mes of meses) {
    const porChave = new Map<string, PrevisaoLinha>()

    const montar = (src: any, previsto: number, recorrenteId: string | null, ajusteId: string | null) => {
      const real = realizado.get(`${mes}|${src.cartao_id}|${src.categoria_id}`) ?? 0
      const fechada = faturaFechada(mes, Number(src.cartao?.dia_fechamento ?? 31), hoje)
      porChave.set(`${src.cartao_id}|${src.categoria_id}`, {
        cartao_id: src.cartao_id,
        cartao_nome: src.cartao?.nome ?? 'Cartão',
        categoria_id: src.categoria_id,
        categoria_nome: src.categoria?.nome ?? 'Categoria',
        categoria_cor: src.categoria?.cor ?? null,
        previsto,
        realizado: real,
        restante: fechada ? 0 : Math.max(0, previsto - real),
        recorrente_id: recorrenteId,
        ajuste_id: ajusteId,
        fechada,
      })
    }

    for (const p of (recorrentes ?? []) as any[]) {
      if (mes < p.mes_inicio) continue
      montar(p, Number(p.valor_mensal), p.id, null)
    }

    // Ajustes pontuais substituem a recorrente (ou criam a linha, se não houver recorrente)
    for (const a of (ajustes ?? []) as any[]) {
      if (a.mes_referencia !== mes) continue
      const k = `${a.cartao_id}|${a.categoria_id}`
      const existente = porChave.get(k)
      montar(a, Number(a.valor), existente?.recorrente_id ?? null, a.id)
    }

    resultado[mes] = Array.from(porChave.values())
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
