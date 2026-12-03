'use client'
import { PiggyBank } from 'lucide-react'
import {
  ResponsiveContainer, ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid, Tooltip,
} from 'recharts'
import { formatCurrency } from '@/lib/utils'
import type { EvolucaoReserva } from '@/lib/types'

const compacto = (v: number) =>
  new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(v)

const CustomTooltip = ({ active, payload, label }: any) => {
  if (!active || !payload?.length) return null
  const p = payload[0].payload
  const rendimento = p.valor - p.semRendimento
  return (
    <div className="bg-white border border-slate-200 rounded-xl shadow-xl p-4 text-sm min-w-[220px]">
      <p className="font-bold text-slate-700 mb-2 capitalize">{label}</p>
      <div className="space-y-1.5">
        <div className="flex justify-between gap-6">
          <span className="text-slate-500">Reserva projetada</span>
          <span className="font-bold text-orange-600">{formatCurrency(p.valor)}</span>
        </div>
        <div className="flex justify-between gap-6">
          <span className="text-slate-500">Hoje + aportes</span>
          <span className="font-semibold text-slate-600">{formatCurrency(p.semRendimento)}</span>
        </div>
        <div className="flex justify-between gap-6 border-t border-slate-100 pt-1.5">
          <span className="text-slate-500">Rendimento projetado</span>
          <span className="font-semibold text-emerald-600">+ {formatCurrency(rendimento)}</span>
        </div>
      </div>
    </div>
  )
}

export function EvolucaoReservaChart({ dados }: { dados: EvolucaoReserva }) {
  const taxa = dados.taxaMedia.toFixed(2).replace('.', ',')
  return (
    <div className="rounded-xl border bg-white p-4 sm:p-5">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3 mb-4">
        <div className="flex items-center gap-2">
          <div className="bg-orange-100 rounded-lg p-2"><PiggyBank className="h-4 w-4 text-orange-600" /></div>
          <div>
            <h2 className="font-semibold text-sm">Evolução da reserva</h2>
            <p className="text-xs text-muted-foreground">
              Saldo de hoje + rendimento + aportes previstos · taxa {taxa}% a.a.
              {dados.usaTaxaReal ? ' (real estimada)' : ' (cadastrada)'}
            </p>
          </div>
        </div>
        <div className="grid grid-cols-3 gap-4 text-right">
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Hoje</p>
            <p className="text-sm font-bold tabular-nums">{formatCurrency(dados.hoje)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Em 12 meses</p>
            <p className="text-sm font-bold tabular-nums text-orange-600">{formatCurrency(dados.em12)}</p>
          </div>
          <div>
            <p className="text-[11px] text-muted-foreground uppercase tracking-wide">Em 24 meses</p>
            <p className="text-sm font-bold tabular-nums text-orange-600">{formatCurrency(dados.fim)}</p>
          </div>
        </div>
      </div>

      <ResponsiveContainer width="100%" height={260}>
        <ComposedChart data={dados.pontos} margin={{ top: 5, right: 10, left: 0, bottom: 0 }}>
          <defs>
            <linearGradient id="reservaGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f97316" stopOpacity={0.35} />
              <stop offset="100%" stopColor="#f97316" stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
          <XAxis dataKey="label" tick={{ fontSize: 11 }} interval={3} tickLine={false} />
          <YAxis tick={{ fontSize: 11 }} tickFormatter={compacto} width={48} tickLine={false} axisLine={false} domain={['auto', 'auto']} />
          <Tooltip content={<CustomTooltip />} />
          <Area type="monotone" dataKey="valor" stroke="#f97316" strokeWidth={2.5} fill="url(#reservaGrad)" dot={false} />
          <Line type="monotone" dataKey="semRendimento" stroke="#94a3b8" strokeWidth={1.5} strokeDasharray="5 4" dot={false} />
        </ComposedChart>
      </ResponsiveContainer>

      <div className="flex items-center gap-4 mt-2 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 bg-orange-500 inline-block" /> Reserva projetada</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 border-t border-dashed border-slate-400 inline-block" /> Só saldo + aportes (sem rendimento)</span>
        <span className="ml-auto">Valores brutos, antes do IR</span>
      </div>
    </div>
  )
}
