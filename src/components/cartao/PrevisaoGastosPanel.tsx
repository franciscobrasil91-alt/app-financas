'use client'
import { useState, useTransition } from 'react'
import { Plus, Pencil, Trash2, Loader2, TrendingUp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from '@/components/ui/select'
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from '@/components/ui/dialog'
import { salvarPrevisao, deletarPrevisao } from '@/app/(dashboard)/cartao/previsao-actions'
import type { PrevisaoLinha } from '@/lib/previsao'
import { formatCurrency, mesRefPadrao } from '@/lib/utils'

interface Props {
  previsoes: PrevisaoLinha[]
  cartoes: { id: string; nome: string }[]
  categorias: { id: string; nome: string }[]
  mesRef: number
}

export function PrevisaoGastosPanel({ previsoes, cartoes, categorias, mesRef }: Props) {
  const [open, setOpen] = useState(false)
  const [editId, setEditId] = useState<string | undefined>()
  const [cartaoId, setCartaoId] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [valor, setValor] = useState('')
  const [pending, startTransition] = useTransition()

  function abrirNovo() {
    setEditId(undefined); setCartaoId(cartoes[0]?.id ?? ''); setCategoriaId(''); setValor(''); setOpen(true)
  }
  function abrirEdicao(p: PrevisaoLinha) {
    setEditId(p.id); setCartaoId(p.cartao_id); setCategoriaId(p.categoria_id)
    setValor(String(p.previsto)); setOpen(true)
  }

  function salvar() {
    const v = parseFloat(valor.replace(',', '.'))
    if (!cartaoId || !categoriaId || !(v > 0)) {
      toast.error('Preencha cartão, categoria e um valor maior que zero')
      return
    }
    startTransition(async () => {
      const r = await salvarPrevisao({
        id: editId, cartao_id: cartaoId, categoria_id: categoriaId,
        valor_mensal: v, mes_inicio: mesRefPadrao(),
      })
      if (r.error) toast.error(r.error)
      else { toast.success('Previsão salva'); setOpen(false) }
    })
  }

  function excluir(p: PrevisaoLinha) {
    if (!confirm(`Remover a previsão de ${p.categoria_nome} (${p.cartao_nome})?`)) return
    startTransition(async () => {
      const r = await deletarPrevisao(p.id)
      if (r.error) toast.error(r.error)
    })
  }

  const totalRestante = previsoes.reduce((s, p) => s + p.restante, 0)

  return (
    <div className="rounded-xl border bg-white shadow-sm">
      <div className="flex items-center justify-between px-4 py-3 border-b">
        <div className="flex items-center gap-2">
          <TrendingUp className="h-4 w-4 text-blue-600" />
          <div>
            <h2 className="font-semibold text-sm">Previsão de gastos no cartão</h2>
            <p className="text-xs text-muted-foreground">
              Entra na fatura dos meses futuros e vai sendo abatida pelas compras da mesma categoria.
              {totalRestante > 0 && <> Falta gastar <strong>{formatCurrency(totalRestante)}</strong> neste mês.</>}
            </p>
          </div>
        </div>
        {cartoes.length > 0 && (
          <Button size="sm" variant="outline" onClick={abrirNovo}>
            <Plus className="h-4 w-4 mr-1" /> Nova previsão
          </Button>
        )}
      </div>

      <div className="p-4 space-y-3">
        {previsoes.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-2">
            Nenhuma previsão. Ex.: Combustível R$ 800/mês, Supermercado R$ 1.200/mês.
          </p>
        ) : previsoes.map((p) => {
          const pct = Math.min(100, p.previsto > 0 ? (p.realizado / p.previsto) * 100 : 0)
          const estourou = p.realizado > p.previsto
          return (
            <div key={p.id} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium truncate">
                  {p.categoria_nome} <span className="text-xs text-muted-foreground font-normal">· {p.cartao_nome}</span>
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <span className={estourou ? 'text-red-600 font-medium' : 'text-muted-foreground'}>
                    {formatCurrency(p.realizado)} de {formatCurrency(p.previsto)}
                  </span>
                  <button onClick={() => abrirEdicao(p)} className="p-1 text-muted-foreground hover:text-foreground" aria-label="Editar">
                    <Pencil className="h-3.5 w-3.5" />
                  </button>
                  <button onClick={() => excluir(p)} className="p-1 text-muted-foreground hover:text-red-600" aria-label="Remover">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className={estourou ? 'h-full bg-red-500' : 'h-full bg-blue-500'}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground">
                {estourou
                  ? `Passou ${formatCurrency(p.realizado - p.previsto)} da previsão — a fatura já reflete o valor real.`
                  : `Ainda previsto na fatura: ${formatCurrency(p.restante)}`}
              </p>
            </div>
          )
        })}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{editId ? 'Editar previsão' : 'Nova previsão de gasto'}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Cartão</Label>
                <Select value={cartaoId} onValueChange={setCartaoId}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {cartoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Categoria</Label>
                <Select value={categoriaId} onValueChange={setCategoriaId}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {categorias.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1">
              <Label>Valor previsto por mês (R$)</Label>
              <Input inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
            </div>
            <p className="text-xs text-muted-foreground">
              Compras lançadas nesse cartão com essa categoria abatem o valor previsto no mês da fatura.
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={salvar} disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />} Salvar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
