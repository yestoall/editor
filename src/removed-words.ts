//· removed-words ·
// Lo que quita la limpieza de lo dictado, a la vista un momento (Nacho,
// 2026-12-14: para fiarse de ella sin releerlo todo). Se comparan palabra a
// palabra el texto de antes y el de después, sin mayúsculas ni signos (una
// tilde o una mayúscula corregidas no cuentan como quitadas), y cada tramo de
// palabras que ya no está se pinta tachado y en gris donde estaba, sin
// ocupar el documento: es un widget. Se va solo a los REMOVED_MS, con un
// fundido; ⌘Z deshace la limpieza entera, como siempre.

import { type Extension, StateEffect, StateField } from "@codemirror/state"
import { Decoration, type DecorationSet, EditorView, ViewPlugin, WidgetType } from "@codemirror/view"

export const REMOVED_MS = 2600

// at: dónde va, contado en el texto de después; text: lo quitado, con el
// espacio que lo separa de lo de al lado
export type Removed = { at: number; text: string }

type Token = { start: number; end: number; key: string }

const tokens = (text: string): Token[] =>
  [...text.matchAll(/\S+/g)]
    .map((match) => ({
      start: match.index,
      end: match.index + match[0].length,
      key: match[0].toLocaleLowerCase("es").replace(/[^\p{L}\p{N}]/gu, ""),
    }))
    .filter((token) => token.key)

// Las palabras de before que no están en after, por tramos seguidos: la
// subsecuencia común más larga dice cuáles casan
export function removedWords(before: string, after: string): Removed[] {
  const a = tokens(before)
  const b = tokens(after)
  // longest[i][j]: lo que casa entre a desde i y b desde j
  const longest = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      longest[i][j] = a[i].key === b[j].key ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1])
  const removed: Removed[] = []
  let run: Token[] = []
  const close = (next: Token | undefined) => {
    if (!run.length) return
    const text = before.slice(run[0].start, run.at(-1)!.end)
    removed.push(next ? { at: next.start, text: `${text} ` } : { at: after.trimEnd().length, text: ` ${text}` })
    run = []
  }
  let i = 0
  let j = 0
  while (i < a.length) {
    if (j < b.length && a[i].key === b[j].key) {
      close(b[j])
      i++
      j++
    } else if (j < b.length && longest[i][j + 1] >= longest[i + 1][j]) j++
    else run.push(a[i++])
  }
  close(undefined)
  return removed
}

class RemovedWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(other: RemovedWidget) {
    return other.text === this.text
  }
  toDOM() {
    const span = document.createElement("span")
    span.className = "cm-removed"
    span.setAttribute("aria-hidden", "true")
    span.textContent = this.text
    return span
  }
  ignoreEvent() {
    return true
  }
}

const showRemoved = StateEffect.define<{ id: number; marks: Removed[] }>()
const hideRemoved = StateEffect.define<number>()

let lastId = 0

// Lo quitado de un tramo que empieza en from: before es lo que había y after
// lo que ha entrado en su lugar
export const showRemovedEffect = (from: number, before: string, after: string) => {
  const marks = removedWords(before, after).map((mark) => ({ ...mark, at: from + mark.at }))
  return marks.length ? [showRemoved.of({ id: ++lastId, marks })] : []
}

type Shown = { id: number; set: DecorationSet }

const removedField = StateField.define<Shown[]>({
  create: () => [],
  update(shown, tr) {
    let next = tr.docChanged ? shown.map(({ id, set }) => ({ id, set: set.map(tr.changes) })) : shown
    for (const effect of tr.effects) {
      if (effect.is(showRemoved)) {
        const set = Decoration.set(
          effect.value.marks.map(({ at, text }) =>
            Decoration.widget({ widget: new RemovedWidget(text), side: -1 }).range(at),
          ),
          true,
        )
        next = [...next, { id: effect.value.id, set }]
      } else if (effect.is(hideRemoved)) next = next.filter(({ id }) => id !== effect.value)
    }
    return next
  },
  provide: (self) => EditorView.decorations.computeN([self], (state) => state.field(self).map(({ set }) => set)),
})

// Se van solas: cada tanda, a los REMOVED_MS de salir
const removedTimer = ViewPlugin.fromClass(
  class {
    timers = new Set<ReturnType<typeof setTimeout>>()
    constructor(readonly view: EditorView) {}
    update(update: { transactions: readonly { effects: readonly StateEffect<unknown>[] }[] }) {
      for (const tr of update.transactions)
        for (const effect of tr.effects)
          if (effect.is(showRemoved)) {
            const { id } = effect.value
            const timer = setTimeout(() => {
              this.timers.delete(timer)
              this.view.dispatch({ effects: hideRemoved.of(id) })
            }, REMOVED_MS)
            this.timers.add(timer)
          }
    }
    destroy() {
      for (const timer of this.timers) clearTimeout(timer)
    }
  },
)

export const removedMarks = (): Extension => [removedField, removedTimer]

// Lo que la limpieza puede quitar sin más: muletillas y titubeos, y las
// palabras de enlace que quedan sueltas de una frase vuelta a empezar
// («quiero que el, quiero que la ventana»)
const FILLERS = new Set(
  [
    "eh ehh em emm mm mmm hm ah este esto o sea pues bueno vale no ya y vamos digamos tipo plan en nada a ver",
    "el la los las lo un una unos unas de del al que se me te le les mi tu su por con para sin si e u ni",
  ]
    .join(" ")
    .split(" "),
)

// Si una limpieza de lo dictado solo quita lo que debe (Nacho, 2026-12-14:
// de «Estoy probando un audio…» se quedó «Un audio…»). Un tramo quitado sin
// nada en su lugar tiene que ser de muletillas o repetir palabras que siguen
// en el texto (lo repetido, una frase empezada y vuelta a empezar). Cambiar
// una palabra por otra (una mal oída) sí vale: no es quitar
export function onlyCleans(before: string, after: string): boolean {
  const a = tokens(before)
  const b = tokens(after)
  const kept = new Set(b.map((token) => token.key))
  const longest = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      longest[i][j] = a[i].key === b[j].key ? longest[i + 1][j + 1] + 1 : Math.max(longest[i + 1][j], longest[i][j + 1])
  let run: Token[] = []
  let replaced = false
  const fine = () => replaced || run.every((token) => FILLERS.has(token.key) || kept.has(token.key))
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].key === b[j].key) {
      if (!fine()) return false
      run = []
      replaced = false
      i++
      j++
    } else if (j < b.length && (i >= a.length || longest[i][j + 1] >= longest[i + 1][j])) {
      replaced = true
      j++
    } else run.push(a[i++])
  }
  return fine()
}
