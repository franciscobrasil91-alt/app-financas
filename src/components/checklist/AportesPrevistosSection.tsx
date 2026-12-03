'use client'
import { useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import { PiggyBank, Loader2, CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog'
import { criarAporteAplicacao } from '@/app/(dashboard)/checklist/actions'
import type { AportePrevisto } from '@/app/(dashboard)/checklist/actions'
import { formatCurrency, cn } from '@/lib/utils'

const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' })

export function AportesPrevistosSection({ aportes, mesRef }: { aportes: AportePrevisto[]; mesRef: number }) {
  const router = useRouter()
  const [pending, startTransition] = useTransition()
  const [alvo, setAlvo] = useState<AportePrevisto | null>(null)
  const [valor, setValor] = useState('')
  const [data, setData] = useState(hoje())

  if (aportes.length === 0) return null

  const total = aportes.reduce((s, a) => s + a.previsto, 0)
  const pendente = aportes.reduce((s, a) => s + Math.max(0, a.previsto - a.realizado), 0)

  function abrir(a: AportePrevisto) {
    setAlvo(a)
    setValor(String(Math.max(0, a.previsto - a.realizado)).replace('.', ','))
    setData(hoje())
  }

  function registrar() {
    if (!alvo) return
    const v = parseFloat(valor.replace(/\./g, '').replace(',', '.'))
    if (!(v > 0)) return toast.error('Informe um valor maior que zero')
    startTransition(async () => {
      const r = await criarAporteAplicacao({ mesRef, aplicacao_id: alvo.aplicacao_id, valor: v, data_gasto: data })
      if (r.error) toast.error(r.error)
      else {
        toast.success('Aporte registrado — saldo da reserva atualizado!')
        setAlvo(null)
        router.refresh()
      }
    })
  }

  return (
    <div className="rounded-xl border bg-white overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 border-b bg-violet-50">
        <div className="flex items-center gap-2 text-violet-700">
          <PiggyBank className="h-4 w-4" />
          <h2 className="font-semibold text-sm">Aportes para Reservas</h2>
        </div>
        <div className="text-right">
          <span className="text-sm font-bold text-violet-700">{formatCurrency(total)}</span>
          {pendente < total && <p className="text-xs text-violet-600/70">{formatCurrency(pendente)} pendente</p>}
        </div>
      </div>
      <div className="p-3 space-y-2">
        {aportes.map((a) => {
          const resta = Math.max(0, a.previsto - a.realizado)
          const feito = resta === 0
          return (
            <div
              key={a.aplicacao_id}
              className={cn('flex items-center gap-3 rounded-lg border px-3 py-2.5', feito ? 'bg-gray-50 opacity-70' : 'bg-white')}
            >
              {feito
                ? <CheckCircle2 className="h-5 w-5 text-green-500 shrink-0" />
                : <PiggyBank className="h-5 w-5 text-violet-400 shrink-0" />}
              <div className="flex-1 min-w-0">
                <p className={cn('text-sm truncate', feito && 'line-through text-muted-foreground')}>{a.nome}</p>
                {a.realizado > 0 && (
                  <p className="text-xs text-amber-600">
                    Aportado: {formatCurrency(a.realizado)}{!feito && <> · Restante: {formatCurrency(resta)}</>}
                  </p>
                )}
              </div>
              <span className={cn('text-sm font-semibold tabular-nums shrink-0', feito ? 'text-gray-400' : 'text-violet-600')}>
                {formatCurrency(a.previsto)}
              </span>
              {!feito && (
                <Button size="sm" variant="outline" className="shrink-0" onClick={() => abrir(a)}>
                  Aportar
                </Button>
              )}
            </div>
          )
        })}
        <p className="text-xs text-muted-foreground px-1">
          Ao aportar, o valor sai do caixa do mês e entra na reserva (aparece também em Outros Gastos do Mês).
        </p>
      </div>

      <Dialog open={!!alvo} onOpenChange={(o) => !o && setAlvo(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Registrar aporte</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground truncate">{alvo?.nome}</p>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Valor (R$)</Label>
                <Input inputMode="decimal" value={valor} onChange={(e) => setValor(e.target.value.replace(/[^\d,\.]/g, ''))} autoFocus onKeyDown={(e) => e.key === 'Enter' && registrar()} />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Data</Label>
                <Input type="date" value={data} onChange={(e) => setData(e.target.value)} />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAlvo(null)}>Cancelar</Button>
            <Button onClick={registrar} disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Registrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
