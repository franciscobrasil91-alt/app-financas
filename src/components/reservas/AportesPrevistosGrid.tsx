'use client'
import { useState, useTransition } from 'react'
import { Loader2, CalendarClock } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { salvarAportesPrevistos } from '@/app/(dashboard)/reservas/actions'
import { mesReferenciaLabelCurto } from '@/lib/utils'

interface Linha {
  id: string
  nome: string
  valores: Record<number, number> // mesRef → valor previsto
}

interface Props {
  aplicacoes: Linha[]
  meses: number[] // YYYYMM, em ordem
}

const fmt = (n: number) => (n > 0 ? String(n).replace('.', ',') : '')
const parse = (v: string) => parseFloat(v.replace(/\./g, '').replace(',', '.')) || 0

export function AportesPrevistosGrid({ aplicacoes, meses }: Props) {
  const [pending, startTransition] = useTransition()
  // valor digitado por célula + último valor salvo, para só gravar quando mudar
  const [celulas, setCelulas] = useState<Record<string, string>>(
    Object.fromEntries(aplicacoes.flatMap((a) => meses.map((m) => [`${a.id}|${m}`, fmt(a.valores[m] ?? 0)])))
  )
  const [salvos, setSalvos] = useState<Record<string, number>>(
    Object.fromEntries(aplicacoes.flatMap((a) => meses.map((m) => [`${a.id}|${m}`, a.valores[m] ?? 0])))
  )
  const [base, setBase] = useState<Record<string, string>>({})

  function salvar(aplicacaoId: string, mes: number) {
    const k = `${aplicacaoId}|${mes}`
    const v = parse(celulas[k] ?? '')
    if (v === (salvos[k] ?? 0)) return
    startTransition(async () => {
      const r = await salvarAportesPrevistos(aplicacaoId, { [mes]: v })
      if (r.error) toast.error(r.error)
      else setSalvos((p) => ({ ...p, [k]: v }))
    })
  }

  function preencherTodos(aplicacaoId: string) {
    const v = parse(base[aplicacaoId] ?? '')
    if (!(v > 0)) return toast.error('Digite um valor para replicar')
    const valores: Record<number, number> = {}
    for (const m of meses) valores[m] = v
    startTransition(async () => {
      const r = await salvarAportesPrevistos(aplicacaoId, valores)
      if (r.error) {
        toast.error(r.error)
        return
      }
      setCelulas((p) => ({ ...p, ...Object.fromEntries(meses.map((m) => [`${aplicacaoId}|${m}`, fmt(v)])) }))
      setSalvos((p) => ({ ...p, ...Object.fromEntries(meses.map((m) => [`${aplicacaoId}|${m}`, v])) }))
      toast.success(`Aporte de ${fmt(v)} previsto em todos os meses`)
    })
  }

  return (
    <div className="bg-white rounded-lg border overflow-hidden">
      <div className="flex items-center gap-2 px-4 py-3 border-b bg-orange-50">
        <CalendarClock className="h-4 w-4 text-orange-600" />
        <div className="flex-1">
          <h3 className="text-sm font-semibold text-orange-800">Aportes previstos</h3>
          <p className="text-xs text-orange-700/80">
            O que você pretende investir em cada mês. Aparece em &quot;Aportes para Reservas&quot; no Controle Mensal
            e entra no &quot;A pagar&quot; e na projeção. Salva ao sair do campo.
          </p>
        </div>
        {pending && <Loader2 className="h-4 w-4 animate-spin text-orange-600" />}
      </div>

      <div className="overflow-x-auto">
        <table className="text-sm min-w-full">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="sticky left-0 z-10 bg-white text-left font-medium px-3 py-2 min-w-[150px]">Aplicação</th>
              {meses.map((m) => (
                <th key={m} className="px-1 py-2 text-xs font-medium text-muted-foreground capitalize min-w-[96px]">
                  {mesReferenciaLabelCurto(m)}
                </th>
              ))}
              <th className="px-3 py-2 text-xs font-medium text-muted-foreground min-w-[190px]">Replicar em todos</th>
            </tr>
          </thead>
          <tbody>
            {aplicacoes.map((a) => (
              <tr key={a.id} className="border-b last:border-0">
                <td className="sticky left-0 z-10 bg-white px-3 py-2 font-medium truncate max-w-[180px]">{a.nome}</td>
                {meses.map((m) => {
                  const k = `${a.id}|${m}`
                  return (
                    <td key={m} className="px-1 py-1.5">
                      <Input
                        className="h-8 text-sm text-right px-2"
                        inputMode="decimal"
                        placeholder="0,00"
                        value={celulas[k] ?? ''}
                        onChange={(e) => setCelulas((p) => ({ ...p, [k]: e.target.value.replace(/[^\d,\.]/g, '') }))}
                        onBlur={() => salvar(a.id, m)}
                        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                      />
                    </td>
                  )
                })}
                <td className="px-3 py-1.5">
                  <div className="flex gap-1.5">
                    <Input
                      className="h-8 w-24 text-sm"
                      inputMode="decimal"
                      placeholder="Valor"
                      value={base[a.id] ?? ''}
                      onChange={(e) => setBase((p) => ({ ...p, [a.id]: e.target.value.replace(/[^\d,\.]/g, '') }))}
                    />
                    <Button type="button" size="sm" variant="outline" className="h-8" onClick={() => preencherTodos(a.id)}>
                      Replicar
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
