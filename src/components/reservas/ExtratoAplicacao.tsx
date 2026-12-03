'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { Trash2, Loader2, ArrowDownCircle, ArrowUpCircle, RefreshCw } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { registrarMovimento, deletarMovimento } from '@/app/(dashboard)/reservas/extrato-actions'
import { formatCurrency, cn } from '@/lib/utils'
import type { Mov } from '@/lib/reservas'

interface Props {
  aplicacaoId: string
  movimentos: Mov[] // em ordem cronológica
  saldoAtual: number
}

const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })
const fmtData = (d: string) => { const [y, m, dia] = d.slice(0, 10).split('-'); return `${dia}/${m}/${y}` }
const num = (v: string) => parseFloat(v.replace(/\./g, '').replace(',', '.'))

export function ExtratoAplicacao({ aplicacaoId, movimentos, saldoAtual }: Props) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()

  const [valorAtual, setValorAtual] = useState('')
  const [dataAtual, setDataAtual] = useState(hoje())
  const [irBanco, setIrBanco] = useState('')
  const [iofBanco, setIofBanco] = useState('')

  const [tipo, setTipo] = useState<'aporte' | 'resgate'>('aporte')
  const [valorMov, setValorMov] = useState('')
  const [dataMov, setDataMov] = useState(hoje())
  const [obs, setObs] = useState('')

  function enviar(payload: Parameters<typeof registrarMovimento>[0], ok: string, limpar: () => void) {
    startTransition(async () => {
      const r = await registrarMovimento(payload)
      if (r.error) toast.error(r.error)
      else { toast.success(ok); limpar(); router.refresh() }
    })
  }

  function salvarValorAtual(e: React.FormEvent) {
    e.preventDefault()
    const v = num(valorAtual)
    if (isNaN(v) || v < 0) return toast.error('Informe o valor atual')
    const temImp = irBanco !== '' || iofBanco !== ''
    const impostos = temImp ? (num(irBanco || '0') || 0) + (num(iofBanco || '0') || 0) : undefined
    enviar(
      { aplicacao_id: aplicacaoId, tipo: 'saldo', data: dataAtual, valor: v, impostos },
      'Valor atual salvo',
      () => { setValorAtual(''); setIrBanco(''); setIofBanco('') }
    )
  }

  function salvarMovimento(e: React.FormEvent) {
    e.preventDefault()
    const v = num(valorMov)
    if (!(v > 0)) return toast.error('Informe um valor maior que zero')
    enviar(
      { aplicacao_id: aplicacaoId, tipo, data: dataMov, valor: v, observacao: obs },
      tipo === 'aporte' ? 'Aporte registrado' : 'Resgate registrado',
      () => { setValorMov(''); setObs('') }
    )
  }

  function excluir(m: Mov) {
    if (!confirm('Remover este lançamento do extrato?')) return
    startTransition(async () => {
      const r = await deletarMovimento(m.id)
      if (r.error) toast.error(r.error)
      else router.refresh()
    })
  }

  // Extrato mais recente primeiro
  const lista = [...movimentos].reverse()

  return (
    <div className="space-y-6">
      <div className="grid gap-4 md:grid-cols-2">
        {/* Valor atual */}
        <form onSubmit={salvarValorAtual} className="rounded-lg border bg-white p-4 space-y-3">
          <div className="flex items-center gap-2">
            <RefreshCw className="h-4 w-4 text-orange-600" />
            <h3 className="font-semibold text-sm">Atualizar valor atual</h3>
          </div>
          <p className="text-xs text-muted-foreground">
            Digite o valor que o banco mostra hoje (bruto, com rendimento). Com dois valores em datas
            diferentes o sistema calcula quanto a aplicação realmente rende e projeta o futuro com essa taxa.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Valor atual (R$)</Label>
              <Input inputMode="decimal" placeholder={saldoAtual.toFixed(2).replace('.', ',')} value={valorAtual} onChange={(e) => setValorAtual(e.target.value.replace(/[^\d,\.]/g, ''))} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Data</Label>
              <Input type="date" value={dataAtual} onChange={(e) => setDataAtual(e.target.value)} />
            </div>
          </div>
          <div className="space-y-1">
            <Label className="text-xs">Impostos no resgate, como aparece no app do banco (opcional)</Label>
            <div className="grid grid-cols-2 gap-2">
              <Input inputMode="decimal" placeholder="Imposto de Renda" value={irBanco} onChange={(e) => setIrBanco(e.target.value.replace(/[^\d,\.]/g, ''))} />
              <Input inputMode="decimal" placeholder="IOF" value={iofBanco} onChange={(e) => setIofBanco(e.target.value.replace(/[^\d,\.]/g, ''))} />
            </div>
            <p className="text-xs text-muted-foreground">Com isso o líquido deixa de ser estimado e passa a usar o cálculo do banco.</p>
          </div>
          <Button type="submit" size="sm" disabled={pending || !valorAtual} className="bg-orange-500 hover:bg-orange-600">
            {pending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />} Salvar valor atual
          </Button>
        </form>

        {/* Aporte / resgate */}
        <form onSubmit={salvarMovimento} className="rounded-lg border bg-white p-4 space-y-3">
          <h3 className="font-semibold text-sm">Novo aporte ou resgate</h3>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" size="sm" variant={tipo === 'aporte' ? 'default' : 'outline'} onClick={() => setTipo('aporte')}>
              Aporte (entrou)
            </Button>
            <Button type="button" size="sm" variant={tipo === 'resgate' ? 'default' : 'outline'} onClick={() => setTipo('resgate')}>
              Resgate (saiu)
            </Button>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-xs">Valor (R$)</Label>
              <Input inputMode="decimal" placeholder="0,00" value={valorMov} onChange={(e) => setValorMov(e.target.value.replace(/[^\d,\.]/g, ''))} />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Data</Label>
              <Input type="date" value={dataMov} onChange={(e) => setDataMov(e.target.value)} />
            </div>
          </div>
          <Input placeholder="Observação (opcional)" value={obs} onChange={(e) => setObs(e.target.value)} />
          <Button type="submit" size="sm" disabled={pending || !valorMov}>
            {pending && <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />} Registrar
          </Button>
        </form>
      </div>

      {/* Extrato */}
      <div className="rounded-lg border bg-white overflow-hidden">
        <div className="px-4 py-3 border-b bg-orange-50">
          <h3 className="font-semibold text-sm text-orange-800">Extrato</h3>
        </div>
        {lista.length === 0 ? (
          <p className="p-4 text-sm text-muted-foreground text-center">Nenhum lançamento ainda.</p>
        ) : (
          <div className="divide-y">
            {lista.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-4 py-2.5">
                {m.tipo === 'aporte' && <ArrowDownCircle className="h-4 w-4 text-emerald-600 shrink-0" />}
                {m.tipo === 'resgate' && <ArrowUpCircle className="h-4 w-4 text-rose-500 shrink-0" />}
                {m.tipo === 'saldo' && <RefreshCw className="h-4 w-4 text-orange-500 shrink-0" />}
                <div className="flex-1 min-w-0">
                  <p className="text-sm">
                    {m.tipo === 'aporte' ? 'Aporte' : m.tipo === 'resgate' ? 'Resgate' : 'Valor atual informado'}
                    {m.observacao && <span className="text-muted-foreground"> · {m.observacao}</span>}
                    {m.tipo === 'saldo' && m.impostos != null && <span className="text-muted-foreground"> · impostos {formatCurrency(m.impostos)}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{fmtData(m.data)}</p>
                </div>
                <span className={cn('text-sm font-semibold tabular-nums shrink-0',
                  m.tipo === 'aporte' ? 'text-emerald-600' : m.tipo === 'resgate' ? 'text-rose-500' : 'text-orange-600')}>
                  {m.tipo === 'resgate' ? '− ' : m.tipo === 'aporte' ? '+ ' : ''}{formatCurrency(m.valor)}
                </span>
                {m.gasto_id ? (
                  <span className="w-6" />
                ) : (
                  <button onClick={() => excluir(m)} className="text-muted-foreground hover:text-destructive shrink-0" title="Remover">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}
