//· word-fixes ·
// Aprender lo que corriges (Nacho, 2026-12-14): si cambias a mano una palabra
// que dictaste (el reconocedor oyó «cubernetes» y escribes «Kubernetes»), al
// salir de ella el editor la da como palabra aprendida, y la app propone
// añadirla al vocabulario del proyecto, que es lo que el reconocedor usa de
// pistas. Se recuerda qué tramos fueron dictados también después de parar el
// micro (rememberDictated, de dictation), con sus limpiezas. Cuenta lo
// tecleado, lo borrado y lo pegado; la palabra se da por acabada cuando el
// cursor sale de ella. Una palabra nueva escrita al lado no es una
// corrección: tiene que cambiar una que ya estaba.

import { type EditorState, StateEffect, StateField, type Transaction } from "@codemirror/state"

type Range = { from: number; to: number }
type Fixing = Range & { original: string }

// los tramos dictados que se recuerdan, como mucho
const MAX_RECENT = 40

export const rememberDictated = StateEffect.define<Range>()

type Value = {
  recent: Range[]
  fixing: Fixing | null
  // la palabra aprendida en esta transacción, o null
  learned: string | null
}

const BY_HAND = ["input.type", "input.paste", "delete"]
const byHand = (tr: Transaction) => BY_HAND.some((event) => tr.isUserEvent(event))

// Lo que vale como palabra aprendida: distinta de la que había (una
// mayúscula también cuenta: los nombres propios), de tres letras o más, sin
// espacios y empezando por una letra
export const learnableWord = (original: string, now: string): string | null =>
  now !== original && /^\p{L}[\p{L}\p{N}._+#-]{2,}$/u.test(now) ? now : null

const inside = (recent: Range[], range: Range) =>
  recent.some((dictated) => range.from < dictated.to && range.to > dictated.from)

const finish = (state: EditorState, fixing: Fixing) => {
  const word = state.wordAt(fixing.from) ?? state.wordAt(fixing.to)
  return word ? learnableWord(fixing.original, state.sliceDoc(word.from, word.to)) : null
}

const fixesField = StateField.define<Value>({
  create: () => ({ recent: [], fixing: null, learned: null }),
  update({ recent, fixing }, tr) {
    let next = recent
    let current = fixing
    if (tr.docChanged) {
      next = recent
        .map((range) => ({ from: tr.changes.mapPos(range.from, -1), to: tr.changes.mapPos(range.to, 1) }))
        .filter((range) => range.to > range.from)
      current = current && {
        ...current,
        from: tr.changes.mapPos(current.from, -1),
        to: tr.changes.mapPos(current.to, 1),
      }
    }
    // un volátil sustituye al de antes de su frase (se solapan): así se puede
    // corregir lo dictado aún en gris, sin llenar la lista de repetidos
    for (const effect of tr.effects)
      if (effect.is(rememberDictated)) {
        const added = effect.value
        next = [...next.filter((range) => range.to <= added.from || range.from >= added.to), added].slice(-MAX_RECENT)
      }

    let learned: string | null = null
    const head = tr.state.selection.main.head
    // la que se estaba corrigiendo, acabada: el cursor ha salido de ella
    if (current && (head < current.from || head > current.to || !tr.state.wordAt(head))) {
      learned = finish(tr.state, current)
      current = null
    }
    // una corrección que empieza: a mano, sobre una palabra que estaba
    if (!current && tr.docChanged && byHand(tr)) {
      const ranges: Range[] = []
      tr.changes.iterChangedRanges((fromA, toA) => ranges.push({ from: fromA, to: toA }))
      const changed = ranges[0]
      const word = changed && tr.startState.wordAt(changed.from)
      if (word && inside(recent, word)) {
        current = {
          from: tr.changes.mapPos(word.from, -1),
          to: tr.changes.mapPos(Math.max(word.to, changed.to), 1),
          original: tr.startState.sliceDoc(word.from, word.to),
        }
        // si el cursor ya no está en ella (una palabra pegada entera), acabada
        if (!tr.state.wordAt(head) || head < current.from || head > current.to) {
          learned = finish(tr.state, current)
          current = null
        }
      }
    }
    return { recent: next, fixing: current, learned }
  },
})

// La palabra aprendida en este estado (la de su última transacción), o null
export const learnedWord = (state: EditorState): string | null => state.field(fixesField, false)?.learned ?? null

export const wordFixes = () => fixesField
