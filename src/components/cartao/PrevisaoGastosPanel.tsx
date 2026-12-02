'use client'
import { useState, useTransition } from 'react'
import { Plus, Pencil, Trash2, Loader2, TrendingUp, CalendarDays, Lock } from 'lucide-react'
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
import {
  salvarPrevisao, deletarPrevisao, salvarPrevisaoMes, deletarPrevisaoMes,
} from '@/app/(dashboard)/cartao/previsao-actions'
import type { PrevisaoLinha } from '@/lib/previsao'
import { formatCurrency, mesRefPadrao, mesReferenciaLabel } from '@/lib/utils'

interface Props {
  previsoes: PrevisaoLinha[]
  cartoes: { id: string; nome: string }[]
  categorias: { id: string; nome: string }[]
  mesRef: number
}

const refParaInput = (ref: number) => `${Math.floor(ref / 100)}-${String(ref % 100).padStart(2, '0')}`
const inputParaRef = (v: string) => parseInt(v.replace('-', ''))

export function PrevisaoGastosPanel({ previsoes, cartoes, categorias, mesRef }: Props) {
  const [open, setOpen] = useState(false)
  const [modo, setModo] = useState<'recorrente' | 'mes'>('recorrente')
  const [editId, setEditId] = useState<string | undefined>() // id da recorrente em edição
  const [cartaoId, setCartaoId] = useState('')
  const [categoriaId, setCategoriaId] = useState('')
  const [valor, setValor] = useState('')
  const [mesSel, setMesSel] = useState(refParaInput(mesRef))
  const [pending, startTransition] = useTransition()

  function abrirNovo() {
    setModo('recorrente'); setEditId(undefined)
    setCartaoId(cartoes[0]?.id ?? ''); setCategoriaId(''); setValor(''); setMesSel(refParaInput(mesRef))
    setOpen(true)
  }
  function editarRecorrente(p: PrevisaoLinha) {
    setModo('recorrente'); setEditId(p.recorrente_id ?? undefined)
    setCartaoId(p.cartao_id); setCategoriaId(p.categoria_id)
    // se o mês tem ajuste, o valor "padrão" não é o previsto exibido; deixa em branco p/ digitar
    setValor(p.ajuste_id ? '' : String(p.previsto)); setOpen(true)
  }
  function ajustarMes(p: PrevisaoLinha) {
    setModo('mes'); setEditId(undefined)
    setCartaoId(p.cartao_id); setCategoriaId(p.categoria_id)
    setValor(String(p.previsto)); setMesSel(refParaInput(mesRef)); setOpen(true)
  }

  function salvar() {
    const v = parseFloat(valor.replace(',', '.'))
    if (!cartaoId || !categoriaId || isNaN(v)) {
      toast.error('Preencha cartão, categoria e o valor')
      return
    }
    if (modo === 'recorrente' && !(v > 0)) {
      toast.error('O valor mensal precisa ser maior que zero')
      return
    }
    startTransition(async () => {
      const r = modo === 'recorrente'
        ? await salvarPrevisao({
            id: editId, cartao_id: cartaoId, categoria_id: categoriaId,
            valor_mensal: v, mes_inicio: mesRefPadrao(),
          })
        : await salvarPrevisaoMes({
            cartao_id: cartaoId, categoria_id: categoriaId,
            mes_referencia: inputParaRef(mesSel), valor: v,
          })
      if (r.error) toast.error(r.error)
      else { toast.success('Previsão salva'); setOpen(false) }
    })
  }

  function excluirRecorrente(p: PrevisaoLinha) {
    if (!p.recorrente_id) return
    if (!confirm(`Remover a previsão mensal de ${p.categoria_nome} (${p.cartao_nome})? Ela some de todos os meses. Valores ajustados para um mês específico continuam.`)) return
    startTransition(async () => {
      const r = await deletarPrevisao(p.recorrente_id!)
      if (r.error) toast.error(r.error)
    })
  }
  function desfazerAjuste(p: PrevisaoLinha) {
    if (!p.ajuste_id) return
    startTransition(async () => {
      const r = await deletarPrevisaoMes(p.ajuste_id!)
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
              Entra na fatura e vai sendo abatida pelas compras da mesma categoria. Zera quando a fatura fecha.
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
            <div key={`${p.cartao_id}|${p.categoria_id}`} className="space-y-1">
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="font-medium truncate">
                  {p.categoria_nome} <span className="text-xs text-muted-foreground font-normal">· {p.cartao_nome}</span>
                  {p.ajuste_id && (
                    <span className="ml-2 text-[10px] uppercase tracking-wide rounded bg-amber-100 text-amber-700 px-1.5 py-0.5">
                      só este mês
                    </span>
                  )}
                </span>
                <span className="flex items-center gap-1 shrink-0">
                  <span className={estourou ? 'text-red-600 font-medium' : 'text-muted-foreground'}>
                    {formatCurrency(p.realizado)} de {formatCurrency(p.previsto)}
                  </span>
                  <button onClick={() => ajustarMes(p)} className="p-1 text-muted-foreground hover:text-foreground" aria-label="Ajustar só um mês" title="Ajustar só um mês">
                    <CalendarDays className="h-3.5 w-3.5" />
                  </button>
                  {p.recorrente_id && (
                    <>
                      <button onClick={() => editarRecorrente(p)} className="p-1 text-muted-foreground hover:text-foreground" aria-label="Editar previsão mensal" title="Editar previsão mensal">
                        <Pencil className="h-3.5 w-3.5" />
                      </button>
                      <button onClick={() => excluirRecorrente(p)} className="p-1 text-muted-foreground hover:text-red-600" aria-label="Remover previsão mensal" title="Remover previsão mensal">
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  {!p.recorrente_id && p.ajuste_id && (
                    <button onClick={() => desfazerAjuste(p)} className="p-1 text-muted-foreground hover:text-red-600" aria-label="Remover previsão deste mês" title="Remover previsão deste mês">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </span>
              </div>
              <div className="h-2 rounded-full bg-gray-100 overflow-hidden">
                <div
                  className={estourou ? 'h-full bg-red-500' : 'h-full bg-blue-500'}
                  style={{ width: `${pct}%` }}
                />
              </div>
              <p className="text-xs text-muted-foreground flex items-center gap-2 flex-wrap">
                {p.fechada ? (
                  <span className="inline-flex items-center gap-1">
                    <Lock className="h-3 w-3" /> Fatura fechada — vale só o que foi gasto ({formatCurrency(p.realizado)}).
                  </span>
                ) : estourou ? (
                  <span>Passou {formatCurrency(p.realizado - p.previsto)} da previsão — a fatura já reflete o valor real.</span>
                ) : (
                  <span>Ainda previsto na fatura: {formatCurrency(p.restante)}</span>
                )}
                {p.ajuste_id && p.recorrente_id && (
                  <button onClick={() => desfazerAjuste(p)} className="underline hover:text-foreground">
                    voltar ao valor mensal
                  </button>
                )}
              </p>
            </div>
          )
        })}
      </div>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {modo === 'mes' ? 'Previsão para um mês específico' : editId ? 'Editar previsão mensal' : 'Nova previsão de gasto'}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {!editId && (
              <div className="grid grid-cols-2 gap-2">
                <Button type="button" size="sm" variant={modo === 'recorrente' ? 'default' : 'outline'} onClick={() => setModo('recorrente')}>
                  Todo mês (ex.: gasolina)
                </Button>
                <Button type="button" size="sm" variant={modo === 'mes' ? 'default' : 'outline'} onClick={() => setModo('mes')}>
                  Só um mês (ex.: viagem)
                </Button>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label>Cartão</Label>
                <Select value={cartaoId} onValueChange={setCartaoId} disabled={!!editId}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {cartoes.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label>Categoria</Label>
                <Select value={categoriaId} onValueChange={setCategoriaId} disabled={!!editId}>
                  <SelectTrigger><SelectValue placeholder="Selecione" /></SelectTrigger>
                  <SelectContent>
                    {categorias.map((c) => <SelectItem key={c.id} value={c.id}>{c.nome}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            {modo === 'mes' && (
              <div className="space-y-1">
                <Label>Mês da fatura</Label>
                <Input type="month" value={mesSel} onChange={(e) => setMesSel(e.target.value)} />
              </div>
            )}
            <div className="space-y-1">
              <Label>{modo === 'mes' ? 'Valor previsto nesse mês (R$)' : 'Valor previsto por mês (R$)'}</Label>
              <Input inputMode="decimal" placeholder="0,00" value={valor} onChange={(e) => setValor(e.target.value)} />
            </div>
            <p className="text-xs text-muted-foreground">
              {modo === 'mes'
                ? `Em ${mesReferenciaLabel(inputParaRef(mesSel) || mesRef)}, esse valor substitui a previsão mensal dessa categoria (use 0 para não prever nada).`
                : 'Compras lançadas nesse cartão com essa categoria abatem o valor previsto no mês da fatura.'}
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
