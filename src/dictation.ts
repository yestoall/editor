//· dictation ·
// Lo que se dicta, escrito en el cursor mientras se habla (el dictado del
// prompt de ideas en la app de Mac, con el reconocedor de Apple). El anfitrión
// pasa cada resultado: uno a medias (volátil) sustituye al anterior, y en gris;
// uno definitivo lo fija y el siguiente empieza detrás. Lo de en medio sigue
// siendo texto: se puede teclear, mover el cursor o borrar mientras se dicta,
// y el tramo a medias se mueve con los cambios. También se apunta qué tramos
// son dictados (dictatedRanges), para que al parar se corrijan solo ellos y
// no lo tecleado. Cada frase que el reconocedor da por buena se apunta
// también aparte (finishedField), para limpiarla mientras se sigue hablando
// (cleanedSpec, Nacho, 2026-12-14), sin esperar a parar.

import { isolateHistory } from "@codemirror/commands"
import { type EditorState, type Extension, StateEffect, StateField, type TransactionSpec } from "@codemirror/state"
import { Decoration, EditorView } from "@codemirror/view"

import { showRemovedEffect } from "./removed-words"
import { rememberDictated } from "./word-fixes"

type Range = { from: number; to: number }

const setPending = StateEffect.define<Range | null>()

const clearDictated = StateEffect.define<null>()
const addDictated = StateEffect.define<Range>()
const forgetDictated = StateEffect.define<Range>()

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
      else if (effect.is(forgetDictated)) {
        const gone = effect.value
        next = next.filter((range) => range.to <= gone.from || range.from >= gone.to)
      }
    }
    return next
  },
})

//- las frases terminadas, para limpiarlas mientras se habla -
export type Finished = Range & { id: number }

const addFinished = StateEffect.define<Finished>()
const dropFinished = StateEffect.define<number | null>()

let lastFinished = 0

// Las que esperan su limpieza, movidas con los cambios: una que se borra
// entera se cae, y su limpieza ya no entra
const finishedField = StateField.define<Finished[]>({
  create: () => [],
  update(list, tr) {
    let next = list
    if (tr.docChanged)
      next = next
        .map((range) => ({ ...range, from: tr.changes.mapPos(range.from, 1), to: tr.changes.mapPos(range.to, -1) }))
        .filter((range) => range.to > range.from)
    for (const effect of tr.effects) {
      if (effect.is(addFinished)) next = [...next, effect.value]
      else if (effect.is(dropFinished))
        next = effect.value === null ? [] : next.filter((range) => range.id !== effect.value)
    }
    return next
  },
})

// La primera frase terminada que espera limpieza, o undefined
export const nextFinished = (state: EditorState): Finished | undefined => state.field(finishedField, false)?.[0]

// Dónde está ahora una frase terminada, o undefined si ya no
export const finishedRange = (state: EditorState, id: number): Finished | undefined =>
  state.field(finishedField, false)?.find((range) => range.id === id)

export const dropFinishedSpec = (id: number): TransactionSpec => ({ effects: dropFinished.of(id) })

// La limpieza de una frase terminada, mientras se habla: entra si la frase
// sigue como se mandó (si la has tocado, no) y deja lo quitado a la vista un
// momento. El cursor no se mueve de donde estés dictando: los cambios lo
// llevan. Un paso propio en el historial, que ⌘Z deshace; la frase deja de
// ser dictada, y al parar no se vuelve a limpiar
export const cleanedSpec = (state: EditorState, range: Finished, sent: string, cleaned: string): TransactionSpec => {
  const now = finishedRange(state, range.id)
  if (!now || state.sliceDoc(now.from, now.to) !== sent || cleaned === sent) return dropFinishedSpec(range.id)
  return {
    changes: { from: now.from, to: now.to, insert: cleaned },
    effects: [
      dropFinished.of(range.id),
      forgetDictated.of({ from: now.from, to: now.from + cleaned.length }),
      ...showRemovedEffect(now.from, sent, cleaned),
    ],
    annotations: isolateHistory.of("full"),
    userEvent: "input.rewrite",
  }
}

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
// 2026-12-14). Y a veces llega con el salto de línea delante, «\n parece»:
// el blanco de detrás de cada salto sobra siempre
const AFTER_BLANK = /(^|\s)$/
const BLANK_AFTER_BREAK = /\n[ \t]+/g

// Escribir un resultado: el volátil sustituye al tramo a medias (o a la
// selección, si es el primero), y el definitivo además lo cierra. El cursor,
// detrás. Sin texto, solo quita el tramo
export const dictate = (state: EditorState, said: string, final: boolean): TransactionSpec => {
  const pending = state.field(pendingField, false) ?? null
  const range = pending ?? state.selection.main
  const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from)
  const unbroken = said.replace(BLANK_AFTER_BREAK, "\n")
  const text = AFTER_BLANK.test(before) ? unbroken.replace(/^[ \t]+/, "") : unbroken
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
      ...(final && text.trim() ? [addFinished.of({ id: ++lastFinished, ...written }), rememberDictated.of(written)] : []),
    ],
    scrollIntoView: true,
    userEvent: "input.dictation",
  }
}

// Parar: lo volátil se queda como esté, ya sin gris, y la tanda se cierra (lo
// que hubiera que corregir se lee antes, con dictatedRanges)
export const endDictation = (state: EditorState): TransactionSpec | null =>
  state.field(pendingField, false) || state.field(dictatedField, false)?.length
    ? { effects: [setPending.of(null), clearDictated.of(null), dropFinished.of(null)] }
    : null

export const dictation = (): Extension => [pendingField, dictatedField, finishedField]
