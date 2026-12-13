//· dictation ·
// Lo que se dicta, escrito en el cursor mientras se habla (el dictado del
// prompt de ideas en la app de Mac, con el reconocedor de Apple). El anfitrión
// pasa cada resultado: uno a medias (volátil) sustituye al anterior, y en gris;
// uno definitivo lo fija y el siguiente empieza detrás. Lo de en medio sigue
// siendo texto: se puede teclear, mover el cursor o borrar mientras se dicta,
// y el tramo a medias se mueve con los cambios.

import { type EditorState, type Extension, StateEffect, StateField, type TransactionSpec } from "@codemirror/state"
import { Decoration, EditorView } from "@codemirror/view"

type Range = { from: number; to: number }

const setPending = StateEffect.define<Range | null>()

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

// Lo que pide un espacio delante: empezar pegado a una palabra. No, si va
// al principio, tras un espacio o un salto, o si lo dictado empieza por un
// signo que se pega a lo de antes
const NEEDS_SPACE_AFTER = /\S$/
const STICKS_TO_BEFORE = /^[\s,.;:!?)\]»”]/

// Escribir un resultado: el volátil sustituye al tramo a medias (o a la
// selección, si es el primero), y el definitivo además lo cierra. El cursor,
// detrás. Sin texto, solo quita el tramo
export const dictate = (state: EditorState, text: string, final: boolean): TransactionSpec => {
  const pending = state.field(pendingField, false) ?? null
  const range = pending ?? state.selection.main
  const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from)
  const spaced = !pending && text && NEEDS_SPACE_AFTER.test(before) && !STICKS_TO_BEFORE.test(text)
  const insert = spaced ? ` ${text}` : text
  const end = range.from + insert.length
  return {
    changes: { from: range.from, to: range.to, insert },
    selection: { anchor: end },
    // el espacio de delante no es del tramo: el siguiente volátil lo deja
    effects: setPending.of(final || !text ? null : { from: range.from + (spaced ? 1 : 0), to: end }),
    scrollIntoView: true,
    userEvent: "input.dictation",
  }
}

// Parar a medias: lo volátil se queda como esté, ya sin gris
export const endDictation = (state: EditorState): TransactionSpec | null =>
  state.field(pendingField, false) ? { effects: setPending.of(null) } : null

export const dictation = (): Extension => pendingField
