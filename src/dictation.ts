//· dictation ·
// Lo que se dicta, escrito en el cursor mientras se habla (el dictado del
// prompt de ideas en la app de Mac, con el reconocedor de Apple). El anfitrión
// pasa cada resultado: uno a medias (volátil) sustituye al anterior, y en gris;
// uno definitivo lo fija y el siguiente empieza detrás. Lo de en medio sigue
// siendo texto: se puede teclear, mover el cursor o borrar mientras se dicta,
// y el tramo a medias se mueve con los cambios. También se apunta qué tramos
// son dictados (dictatedRanges), para que al parar se corrijan solo ellos y
// no lo tecleado.

import { type EditorState, type Extension, StateEffect, StateField, type TransactionSpec } from "@codemirror/state"
import { Decoration, EditorView } from "@codemirror/view"

type Range = { from: number; to: number }

const setPending = StateEffect.define<Range | null>()

const clearDictated = StateEffect.define<null>()
const addDictated = StateEffect.define<Range>()

const pendingMark = Decoration.mark({ class: "cm-dictating" })

// El tramo a medias: dónde está el texto volátil, o null si no hay
const pendingField = StateField.define<Range | null>({
  create: () => null,
  update(range, tr) {
    for (const effect of tr.effects) if (effect.is(setPending)) return effect.value
    if (!range || !tr.docChanged) return range
    const from = tr.changes.mapPos(range.from, 1)
    const to = tr.changes.mapPos(range.to, -1)
    return to > from ? { from, to } : null
  },
  provide: (self) =>
    EditorView.decorations.from(self, (range) =>
      range ? Decoration.set([pendingMark.range(range.from, range.to)]) : Decoration.none,
    ),
})

// Lo dictado en esta tanda, tramo a tramo, movido con los cambios: un volátil
// sustituido deja su tramo vacío (y se cae) y el nuevo se suma
const dictatedField = StateField.define<Range[]>({
  create: () => [],
  update(ranges, tr) {
    let next = ranges
    if (tr.docChanged)
      next = next
        .map((range) => ({ from: tr.changes.mapPos(range.from, 1), to: tr.changes.mapPos(range.to, -1) }))
        .filter((range) => range.to > range.from)
    for (const effect of tr.effects) {
      if (effect.is(clearDictated)) next = []
      else if (effect.is(addDictated)) next = [...next, effect.value]
    }
    return next
  },
})

// Los tramos dictados, de arriba abajo, juntos los que solo separa un blanco:
// lo que se corrige al parar, cada uno de una vez
export const dictatedRanges = (state: EditorState): Range[] => {
  const ranges = [...(state.field(dictatedField, false) ?? [])].sort((a, b) => a.from - b.from)
  const merged: Range[] = []
  for (const range of ranges) {
    const last = merged.at(-1)
    if (last && (range.from <= last.to || !state.doc.sliceString(last.to, range.from).trim()))
      last.to = Math.max(last.to, range.to)
    else merged.push({ ...range })
  }
  return merged
}

// Lo que pide un espacio delante: empezar pegado a una palabra. No, si va
// al principio, tras un espacio o un salto, o si lo dictado empieza por un
// signo que se pega a lo de antes
const NEEDS_SPACE_AFTER = /\S$/
const STICKS_TO_BEFORE = /^[\s,.;:!?)\]»”]/
// El reconocedor manda la frase de después de una pausa con un espacio
// delante, que la separa de la anterior. Al principio, tras un espacio o tras
// un salto, sobra: dejaba los párrafos dictados con un blanco delante (Nacho,
// 2026-12-14)
const AFTER_BLANK = /(^|\s)$/

// Escribir un resultado: el volátil sustituye al tramo a medias (o a la
// selección, si es el primero), y el definitivo además lo cierra. El cursor,
// detrás. Sin texto, solo quita el tramo
export const dictate = (state: EditorState, said: string, final: boolean): TransactionSpec => {
  const pending = state.field(pendingField, false) ?? null
  const range = pending ?? state.selection.main
  const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from)
  const text = AFTER_BLANK.test(before) ? said.replace(/^[ \t]+/, "") : said
  const spaced = !pending && text && NEEDS_SPACE_AFTER.test(before) && !STICKS_TO_BEFORE.test(text)
  const insert = spaced ? ` ${text}` : text
  const end = range.from + insert.length
  // el espacio de delante no es del tramo: el siguiente volátil lo deja
  const written = { from: range.from + (spaced ? 1 : 0), to: end }
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: end },
    effects: [
      setPending.of(final || !text ? null : written),
      ...(text ? [addDictated.of(written)] : []),
    ],
    scrollIntoView: true,
    userEvent: "input.dictation",
  }
}

// Parar: lo volátil se queda como esté, ya sin gris, y la tanda se cierra (lo
// que hubiera que corregir se lee antes, con dictatedRanges)
export const endDictation = (state: EditorState): TransactionSpec | null =>
  state.field(pendingField, false) || state.field(dictatedField, false)?.length
    ? { effects: [setPending.of(null), clearDictated.of(null)] }
    : null

export const dictation = (): Extension => [pendingField, dictatedField]
