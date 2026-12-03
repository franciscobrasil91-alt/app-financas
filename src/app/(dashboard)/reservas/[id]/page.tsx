import Link from 'next/link'
import { notFound } from 'next/navigation'
import { ArrowLeft, PiggyBank } from 'lucide-react'
import { getExtrato } from '../extrato-actions'
import { ExtratoAplicacao } from '@/components/reservas/ExtratoAplicacao'
import { Badge } from '@/components/ui/badge'
import { formatCurrency } from '@/lib/utils'
import { liquidoSeSacar, taxaEstimada } from '@/lib/reservas'

const TIPOS_LABEL: Record<string, string> = {
  poupanca: 'Poupança', cdb_rdb: 'CDB/RDB', tesouro_direto: 'Tesouro Direto', fundos: 'Fundos', acoes: 'Ações',
}
const fmtData = (d: string) => { const [y, m, dia] = d.slice(0, 10).split('-'); return `${dia}/${m}/${y}` }

export default async function ExtratoPage({ params }: { params: { id: string } }) {
  const ext = await getExtrato(params.id)
  if (!ext) notFound()
  const { aplicacao: a, movimentos } = ext

  const bruto = Number(a.saldo_atual)
  const liq = liquidoSeSacar(movimentos, bruto, a.tributacao)
  const taxa = taxaEstimada(movimentos)
  const totalAportado = movimentos.filter((m) => m.tipo === 'aporte').reduce((s, m) => s + m.valor, 0)
  const totalSacado = movimentos.filter((m) => m.tipo === 'resgate').reduce((s, m) => s + m.valor, 0)
  const saldoInicial = movimentos.find((m) => m.tipo === 'aporte' && m.observacao === 'Saldo inicial')?.valor ?? 0
  const rendPct = liq.principal > 0 ? (liq.rendimento / liq.principal) * 100 : null

  return (
    <div className="p-4 sm:p-6 space-y-6 max-w-4xl mx-auto">
      <div>
        <Link href="/reservas" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-3">
          <ArrowLeft className="h-4 w-4" /> Reservas e Investimentos
        </Link>
        <div className="flex items-center gap-3">
          <div className="bg-orange-100 rounded-lg p-2"><PiggyBank className="h-5 w-5 text-orange-600" /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900">{a.nome}</h1>
            <div className="flex gap-2 mt-1 flex-wrap">
              <Badge variant="warning">{TIPOS_LABEL[a.tipo] ?? a.tipo}</Badge>
              <Badge variant="outline">{a.tributacao === 'isento' ? 'Isento' : 'IR Regressivo'}</Badge>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Valor atual (bruto)</p>
          <p className="text-xl font-bold text-orange-600 tabular-nums">{formatCurrency(bruto)}</p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Líquido se sacar hoje</p>
          <p className="text-xl font-bold text-emerald-600 tabular-nums">{formatCurrency(liq.liquido)}</p>
          <p className="text-xs text-muted-foreground">
            {a.tributacao === 'isento'
              ? 'Isento de IR'
              : liq.calibradoEm
                ? `IR/IOF do banco (${fmtData(liq.calibradoEm)}): ${formatCurrency(liq.ir)}`
              : liq.rendimento > 0 && liq.confiavel
                ? `IR/IOF estimado: ${formatCurrency(liq.ir + liq.iof)}`
                : 'Sem rendimento a tributar ainda'}
          </p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Rendimento acumulado</p>
          <p className="text-xl font-bold tabular-nums">{formatCurrency(liq.rendimento)}</p>
          <p className="text-xs text-muted-foreground">
            {liq.calibradoEm ? 'Veja o rendimento no app do banco' : rendPct !== null ? `${rendPct.toFixed(2).replace('.', ',')}% sobre ${formatCurrency(liq.principal)} aportados` : '—'}
          </p>
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Rendimento real</p>
          {taxa ? (
            <>
              <p className="text-xl font-bold tabular-nums">{taxa.taxa.toFixed(2).replace('.', ',')}% a.a.</p>
              <p className="text-xs text-muted-foreground">
                de {fmtData(taxa.de)} a {fmtData(taxa.ate)} · cadastrada: {Number(a.taxa_anual).toFixed(2).replace('.', ',')}%
              </p>
            </>
          ) : (
            <>
              <p className="text-xl font-bold tabular-nums text-muted-foreground">—</p>
              <p className="text-xs text-muted-foreground">Informe o valor atual em duas datas (14+ dias de diferença)</p>
            </>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Total aportado</p>
          <p className="text-xl font-bold text-emerald-600 tabular-nums">{formatCurrency(totalAportado)}</p>
          {saldoInicial > 0 && (
            <p className="text-xs text-muted-foreground">inclui {formatCurrency(saldoInicial)} de saldo inicial</p>
          )}
        </div>
        <div className="rounded-lg border bg-white p-4">
          <p className="text-xs text-muted-foreground uppercase tracking-wide">Total sacado</p>
          <p className="text-xl font-bold text-rose-500 tabular-nums">{formatCurrency(totalSacado)}</p>
        </div>
      </div>

      <ExtratoAplicacao aplicacaoId={a.id} movimentos={movimentos} saldoAtual={bruto} />

      <p className="text-xs text-muted-foreground">
        O líquido é uma estimativa: o rendimento é dividido entre os aportes pela idade de cada um
        (IOF nos primeiros 30 dias, depois IR regressivo de 22,5% a 15%). O "Saldo inicial" foi tratado como
        valor aportado — para o IR ficar mais preciso, registre aportes antigos com a data correta e remova o saldo inicial.
        A taxa real é bruta (antes do IR) e alimenta a projeção da tela de Reservas.
      </p>
    </div>
  )
}
