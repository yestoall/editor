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
//
// Hablar y teclear a la vez (Nacho, 2026-12-14). Si tecleas, pulsas ↩ o
// mueves el cursor con una frase a medias, la frase se corta (cutField): lo
// dicho hasta ahí se queda donde está, con lo que le hayas cambiado, y el
// resto de esa frase, que el reconocedor sigue mandando entera, llega sin sus
// primeras palabras. Va donde tengas el cursor, o, si estás corrigiendo
// dentro de la frase, detrás de ella y sin moverte el cursor. Antes, el resto
// volvía a la frase de arriba, se llevaba el cursor y pisaba lo corregido.
// Con el micro abierto, ↩ al final de una línea le pone su punto si acaba en
// letra (paragraphKeys), y lo dictado al principio de una línea empieza en
// mayúscula.

import { isolateHistory } from "@codemirror/commands"
import {
  EditorState,
  type Extension,
  Prec,
  StateEffect,
  StateField,
  type Transaction,
  type TransactionSpec,
} from "@codemirror/state"
import { Decoration, EditorView, keymap } from "@codemirror/view"

import { onlyCleans, showRemovedEffect } from "./removed-words"
import { rememberDictated } from "./word-fixes"

type Range = { from: number; to: number }
// el tramo a medias y cuántas palabras traía, entera, la frase del reconocedor
type Pending = Range & { words: number }

const setPending = StateEffect.define<Pending | null>()

const clearDictated = StateEffect.define<null>()
const addDictated = StateEffect.define<Range>()
const forgetDictated = StateEffect.define<Range>()

const pendingMark = Decoration.mark({ class: "cm-dictating" })

// El tramo a medias: dónde está el texto volátil, o null si no hay
const pendingField = StateField.define<Pending | null>({
  create: () => null,
  update(range, tr) {
    for (const effect of tr.effects) if (effect.is(setPending)) return effect.value
    if (!range || !tr.docChanged) return range
    const from = tr.changes.mapPos(range.from, 1)
    const to = tr.changes.mapPos(range.to, -1)
    return to > from ? { from, to, words: range.words } : null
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

//- el corte: teclear con una frase a medias -
// words: las palabras de la frase que ya están escritas, y que el reconocedor
// seguirá mandando delante; from y to: la frase cortada, movida con los
// cambios; follow: lo que falte va al cursor (si no, detrás de la frase)
type Cut = Range & { words: number; follow: boolean }

const setCut = StateEffect.define<Cut | null>()

const cutField = StateField.define<Cut | null>({
  create: () => null,
  update(cut, tr) {
    for (const effect of tr.effects) if (effect.is(setCut)) return effect.value
    if (!cut || !tr.docChanged) return cut
    return { ...cut, from: tr.changes.mapPos(cut.from, -1), to: tr.changes.mapPos(cut.to, 1) }
  },
})

// Lo que hace el usuario (no el dictado ni su limpieza): teclear, ↩, pegar,
// borrar o mover el cursor
const byUser = (tr: Transaction) =>
  (tr.isUserEvent("input") && !tr.isUserEvent("input.dictation") && !tr.isUserEvent("input.rewrite")) ||
  tr.isUserEvent("delete") ||
  tr.isUserEvent("move") ||
  tr.isUserEvent("select")

// Con una frase a medias, lo que haga el usuario la corta. Con un corte ya
// hecho, decide de nuevo adónde va lo que falte: el cursor dentro de la frase
// (corrigiendo), detrás de ella; fuera, al cursor
const cutOnInput = EditorState.transactionExtender.of((tr) => {
  if (!byUser(tr)) return null
  const pending = tr.startState.field(pendingField, false)
  const cut = tr.startState.field(cutField, false)
  if (!pending && !cut) return null
  const froms: number[] = []
  const tos: number[] = []
  if (pending) froms.push(tr.changes.mapPos(pending.from, -1)), tos.push(tr.changes.mapPos(pending.to, -1))
  if (cut) froms.push(tr.changes.mapPos(cut.from, -1)), tos.push(tr.changes.mapPos(cut.to, 1))
  const from = Math.min(...froms)
  const to = Math.max(...tos)
  const head = tr.newSelection.main.head
  const words = pending ? pending.words : (cut?.words ?? 0)
  return {
    effects: [
      ...(pending ? [setPending.of(null)] : []),
      setCut.of({ from, to, words, follow: head < from || head > to }),
    ],
  }
})

// Una frase sin sus primeras palabras (las que ya están escritas)
export const dropWords = (said: string, count: number) =>
  count > 0 ? said.replace(new RegExp(`^\\s*(?:\\S+\\s*){1,${count}}`), "") : said

const wordCount = (said: string) => said.split(/\s+/).filter(Boolean).length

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
  // lo que quite de más (onlyCleans), mejor sin limpiar
  if (!now || state.sliceDoc(now.from, now.to) !== sent || cleaned === sent || !onlyCleans(sent, cleaned))
    return dropFinishedSpec(range.id)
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
// tras un salto de línea, la primera letra en mayúscula: tras un ↩, el
// reconocedor sigue la frase de antes en minúscula (al principio del texto
// empieza frase, y ya la pone él)
const LINE_START = /\n$/
// y sin el signo con el que a veces llega una frase (el punto de la anterior,
// que el reconocedor decide al oír la siguiente): tras un ↩ dejaba el
// párrafo empezando por «. » (Nacho, 2026-12-14)
const LEADING_MARKS = /^[\s.,;:]+/
const capitalized = (text: string) => text.replace(/^(\P{L}*)(\p{Ll})/u, (_, lead, letter) => lead + letter.toUpperCase())

// Escribir un resultado: el volátil sustituye al tramo a medias (o a la
// selección, si es el primero), y el definitivo además lo cierra. El cursor,
// detrás. Sin texto, solo quita el tramo
export const dictate = (state: EditorState, said: string, final: boolean): TransactionSpec => {
  const pending = state.field(pendingField, false) ?? null
  const cut = state.field(cutField, false) ?? null
  // cortada, lo que ya está escrito no se repite, y lo que falta va al cursor
  // o detrás de la frase, sin mover el cursor
  const behind = cut && !cut.follow && !pending
  const range = pending ?? (behind ? { from: cut.to, to: cut.to } : state.selection.main)
  const before = state.doc.sliceString(Math.max(0, range.from - 1), range.from)
  const unbroken = dropWords(said, cut?.words ?? 0).replace(BLANK_AFTER_BREAK, "\n")
  const trimmed = AFTER_BLANK.test(before) ? unbroken.replace(/^[ \t]+/, "") : unbroken
  const text = LINE_START.test(before) ? capitalized(trimmed.replace(LEADING_MARKS, "")) : trimmed
  const spaced = !pending && text && NEEDS_SPACE_AFTER.test(before) && !STICKS_TO_BEFORE.test(text)
  const insert = spaced ? ` ${text}` : text
  const end = range.from + insert.length
  // el espacio de delante no es del tramo: el siguiente volátil lo deja
  const written = { from: range.from + (spaced ? 1 : 0), to: end }
  const keepCursor = behind || (cut && !cut.follow && pending)
  return {
    changes: { from: range.from, to: range.to, insert },
    ...(keepCursor ? {} : { selection: { anchor: end } }),
    effects: [
      setPending.of(final || !text ? null : { ...written, words: wordCount(said) }),
      ...(final ? [setCut.of(null)] : []),
      ...(text ? [addDictated.of(written), rememberDictated.of(written)] : []),
      ...(final && text.trim() ? [addFinished.of({ id: ++lastFinished, ...written })] : []),
    ],
    scrollIntoView: true,
    userEvent: "input.dictation",
  }
}

// Parar: lo volátil se queda como esté, ya sin gris, y la tanda se cierra (lo
// que hubiera que corregir se lee antes, con dictatedRanges)
export const endDictation = (state: EditorState): TransactionSpec | null =>
  state.field(pendingField, false) || state.field(dictatedField, false)?.length || state.field(cutField, false)
    ? { effects: [setPending.of(null), setCut.of(null), clearDictated.of(null), dropFinished.of(null)] }
    : null

//- ↩ con el micro abierto -
const setListening = StateEffect.define<boolean>()

const listeningField = StateField.define<boolean>({
  create: () => false,
  update: (on, tr) => tr.effects.reduce((now, effect) => (effect.is(setListening) ? effect.value : now), on),
})

// Lo dice quien dicta: si el micro está abierto
export const listeningSpec = (on: boolean): TransactionSpec => ({ effects: setListening.of(on) })

const ENDS_IN_WORD = /[\p{L}\p{N}]$/u

// ↩ al final de una línea que acaba en letra o número, con el micro abierto:
// primero su punto (un paso de ↩, como lo tecleado), y luego el ↩ de siempre
export const closeParagraph = (view: EditorView) => {
  const { state } = view
  const selection = state.selection.main
  if (!state.field(listeningField, false) || !selection.empty) return false
  const line = state.doc.lineAt(selection.head)
  if (selection.head !== line.to || !ENDS_IN_WORD.test(line.text)) return false
  view.dispatch({ changes: { from: line.to, insert: "." }, selection: { anchor: line.to + 1 }, userEvent: "input" })
  return false
}

const paragraphKeys = Prec.high(keymap.of([{ key: "Enter", run: closeParagraph }]))

export const dictation = (): Extension => [
  pendingField,
  dictatedField,
  finishedField,
  cutField,
  cutOnInput,
  listeningField,
  paragraphKeys,
]
