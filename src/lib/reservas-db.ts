// Helpers de banco para o extrato das aplicações (uso só no servidor; não são server actions).
import { valorAtual, type Mov } from '@/lib/reservas'

function hojeSaoPaulo(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
}

// Aplicação antiga (criada antes do extrato) ainda sem movimentos: registra o saldo como "Saldo inicial"
export async function garantirAbertura(
  supabase: any,
  userId: string,
  ap: { id: string; saldo_atual: any; data_inicio?: string | null }
): Promise<void> {
  const { count, error } = await supabase
    .from('aplicacao_movimentos')
    .select('id', { count: 'exact', head: true })
    .eq('aplicacao_id', ap.id)
    .eq('user_id', userId)
  if (error || (count ?? 0) > 0) return

  const saldo = Number(ap.saldo_atual ?? 0)
  if (!(saldo > 0)) return

  await supabase.from('aplicacao_movimentos').insert({
    user_id: userId,
    aplicacao_id: ap.id,
    tipo: 'aporte',
    data: ap.data_inicio ?? hojeSaoPaulo(),
    valor: saldo,
    observacao: 'Saldo inicial',
  })
}

// Recalcula aplicacoes.saldo_atual a partir do extrato. Retorna false se não havia extrato para usar.
export async function recalcularSaldoAtual(supabase: any, userId: string, aplicacaoId: string): Promise<boolean> {
  const { data: movs, error } = await supabase
    .from('aplicacao_movimentos')
    .select('id, tipo, data, valor, created_at')
    .eq('aplicacao_id', aplicacaoId)
    .eq('user_id', userId)
  if (error || !movs?.length) return false

  const v = valorAtual(movs as Mov[])
  if (v === null) return false

  const { error: e2 } = await supabase
    .from('aplicacoes')
    .update({ saldo_atual: v })
    .eq('id', aplicacaoId)
    .eq('user_id', userId)
  return !e2
}

export { hojeSaoPaulo }
