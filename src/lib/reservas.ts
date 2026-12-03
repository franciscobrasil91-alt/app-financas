// Cálculos do extrato de aplicações: valor atual, taxa real estimada e líquido de IR/IOF.
import { calcAliquotaIR, calcAliquotaIOF } from '@/lib/utils'

export type TipoMov = 'aporte' | 'resgate' | 'saldo'

export interface Mov {
  id: string
  tipo: TipoMov
  data: string // YYYY-MM-DD
  valor: number
  observacao?: string | null
  gasto_id?: string | null
  impostos?: number | null // IR + IOF informados pelo banco (só em tipo 'saldo')
  created_at?: string
}

const DIA = 86400000
const t = (d: string) => new Date(d.slice(0, 10) + 'T12:00:00Z').getTime()

// Ordem cronológica; no mesmo dia, aportes/resgates vêm antes do "valor atual" informado
export function ordenar(movs: Mov[]): Mov[] {
  const peso = (m: Mov) => (m.tipo === 'saldo' ? 1 : 0)
  return [...movs].sort((a, b) =>
    t(a.data) - t(b.data) || peso(a) - peso(b) || (a.created_at ?? '').localeCompare(b.created_at ?? '')
  )
}

// Valor atual (bruto): último valor informado + aportes − resgates feitos depois dele
export function valorAtual(movs: Mov[]): number | null {
  if (!movs.length) return null
  let v = 0
  for (const m of ordenar(movs)) {
    if (m.tipo === 'aporte') v += Number(m.valor)
    else if (m.tipo === 'resgate') v -= Number(m.valor)
    else v = Number(m.valor)
  }
  return Math.round(v * 100) / 100
}

export interface TaxaEstimada {
  taxa: number // % ao ano (bruta)
  de: string
  ate: string
  dias: number
}

// Taxa anual que explica a evolução entre dois valores informados, considerando aportes/resgates no meio
export function taxaEstimada(movs: Mov[]): TaxaEstimada | null {
  const ord = ordenar(movs)
  const snaps = ord.filter((m) => m.tipo === 'saldo')
  if (!snaps.length) return null
  const last = snaps[snaps.length - 1]
  const lastT = t(last.data)

  const anteriores = snaps.slice(0, -1).filter((s) => lastT - t(s.data) >= 14 * DIA)
  let base: Mov | null = null
  if (anteriores.length) {
    const naJanela = anteriores.filter((s) => lastT - t(s.data) <= 150 * DIA)
    base = naJanela.length ? naJanela[0] : anteriores[anteriores.length - 1]
  }

  // Precisa de dois valores informados em datas diferentes: um só valor não diz quanto rendeu
  if (!base) return null

  const baseT = t(base.data)
  const baseV = Number(base.valor)
  const fluxos = ord.filter((m) => m.tipo !== 'saldo' && t(m.data) <= lastT && t(m.data) > baseT)
  const inicioT = baseT

  const alvo = Number(last.valor)
  const g = (r: number) => {
    let total = baseV * Math.pow(1 + r, (lastT - baseT) / DIA / 365)
    for (const f of fluxos) {
      const sinal = f.tipo === 'aporte' ? 1 : -1
      total += sinal * Number(f.valor) * Math.pow(1 + r, (lastT - t(f.data)) / DIA / 365)
    }
    return total - alvo
  }

  let lo = -0.95, hi = 10
  if (g(lo) * g(hi) > 0) return null
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2
    if (g(lo) * g(mid) <= 0) hi = mid
    else lo = mid
  }
  const taxa = ((lo + hi) / 2) * 100
  if (!isFinite(taxa) || taxa < -50 || taxa > 200) return null

  return {
    taxa: Math.round(taxa * 100) / 100,
    de: base.data,
    ate: last.data,
    dias: Math.round((lastT - inicioT) / DIA),
  }
}

export interface Liquido {
  bruto: number
  principal: number
  rendimento: number
  iof: number
  ir: number
  liquido: number
  confiavel: boolean // false = sem histórico de aportes para estimar
  calibradoEm?: string // data do valor com impostos informados pelo banco (usado no lugar da estimativa)
}

// Líquido se sacar tudo hoje. Aportes são consumidos pelos resgates na ordem (mais antigos primeiro);
// o rendimento é repartido entre os aportes proporcionalmente a valor × dias, e cada parte paga a
// alíquota da sua idade (IOF nos primeiros 30 dias, depois IR regressivo). É uma estimativa.
export function liquidoSeSacar(
  movs: Mov[],
  bruto: number,
  tributacao: 'isento' | 'regressivo' | string,
  hoje: Date = new Date()
): Liquido {
  // Se o banco informou os impostos, parte deles (não da estimativa)
  const ord = ordenar(movs)
  const cal = [...ord].reverse().find((m) => m.tipo === 'saldo' && m.impostos != null)
  if (cal && tributacao !== 'isento') {
    const calT = t(cal.data)
    const depois = ord.filter((m) => m.tipo !== 'saldo' && t(m.data) > calT)
    const aportes = depois.filter((m) => m.tipo === 'aporte').reduce((s, m) => s + Number(m.valor), 0)
    const resgates = depois.filter((m) => m.tipo === 'resgate').reduce((s, m) => s + Number(m.valor), 0)
    const base = Number(cal.impostos) * (1 - Math.min(1, resgates / Math.max(1, Number(cal.valor))))
    const rendNovo = Math.max(0, bruto - (Number(cal.valor) + aportes - resgates))
    const impostos = Math.round((base + rendNovo * 0.15) * 100) / 100 // rendimento novo, a 15% (alíquota das faixas longas)
    const principalCal = bruto - impostos
    return {
      bruto, principal: 0, rendimento: 0, iof: 0, ir: impostos,
      liquido: Math.round(principalCal * 100) / 100, confiavel: true, calibradoEm: cal.data,
    }
  }

  const lotes: { t: number; valor: number }[] = []
  for (const m of ord) {
    if (m.tipo === 'aporte') lotes.push({ t: t(m.data), valor: Number(m.valor) })
    else if (m.tipo === 'resgate') {
      let resto = Number(m.valor)
      for (const l of lotes) {
        if (resto <= 0) break
        const usa = Math.min(l.valor, resto)
        l.valor -= usa
        resto -= usa
      }
    }
  }
  const vivos = lotes.filter((l) => l.valor > 0.005)
  const principal = vivos.reduce((s, l) => s + l.valor, 0)
  const rendimento = Math.max(0, bruto - principal)

  if (!vivos.length || rendimento <= 0 || tributacao === 'isento') {
    return { bruto, principal, rendimento, iof: 0, ir: 0, liquido: bruto, confiavel: vivos.length > 0 }
  }

  const agora = hoje.getTime()
  const dias = (l: { t: number }) => Math.max(0, Math.floor((agora - l.t) / DIA))
  const pesos = vivos.map((l) => l.valor * Math.max(1, dias(l)))
  const somaPesos = pesos.reduce((s, p) => s + p, 0)

  let iof = 0
  let ir = 0
  vivos.forEach((l, i) => {
    const parte = rendimento * (pesos[i] / somaPesos)
    const d = dias(l)
    const iofParte = d < 30 ? parte * calcAliquotaIOF(d) : 0
    iof += iofParte
    ir += (parte - iofParte) * calcAliquotaIR(d)
  })

  return {
    bruto, principal, rendimento,
    iof: Math.round(iof * 100) / 100,
    ir: Math.round(ir * 100) / 100,
    liquido: Math.round((bruto - iof - ir) * 100) / 100,
    confiavel: true,
  }
}
