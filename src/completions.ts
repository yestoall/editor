//· completions ·
// Lo que propone el editor al escribir, en la web y el Mac (en el iPhone ya
// están las sugerencias del teclado y la fila de «/» de la barra): las skills
// al escribir «/», en un desplegable, y las palabras, en gris detrás del
// cursor (word-ghost), con el vocabulario del proyecto (vocabulary)
// entre ellas; y lo que el anfitrión nombra con un signo (mentionCompletions).
// Las listas llegan por una función: cambian sin rehacer CodeMirror. En el desplegable, Intro o Tab aceptan y Esc lo cierra.

import {
  acceptCompletion,
  autocompletion,
  type CompletionContext,
  type CompletionResult,
} from "@codemirror/autocomplete"
import { Prec } from "@codemirror/state"
import { keymap } from "@codemirror/view"

import { fold, matchVocabulary, type VocabularyEntry } from "./cita"
import { wordGhost } from "./word-ghost"

// Síncronas: así se prueban sin esperar
type Source = (context: CompletionContext) => CompletionResult | null

// «/» al principio o detrás de un espacio o de lo que abre (no en una ruta)
export const skillCompletions =
  (skills: () => string[]): Source =>
  (context: CompletionContext) => {
    const match = context.matchBefore(/\/[a-z0-9:-]*/)
    if (!match) return null
    const before = context.state.sliceDoc(match.from - 1, match.from)
    if (before && !/[\s(«"“'¿¡]/.test(before)) return null
    return { from: match.from, options: skills().map((label) => ({ label, type: "skill" })), validFor: /^\/[a-z0-9:-]*$/ }
  }

// «#» al principio o detrás de un espacio o de lo que abre (no en «C#»): los
// tags conocidos, al escribir una cita. Filtra ella (sin mayúsculas ni
// tildes, que CodeMirror sí distingue) e inserta la forma guardada con «_»
// donde hay espacios, como se escribe un tag
export const tagCompletions =
  (tags: () => VocabularyEntry[]): Source =>
  (context: CompletionContext) => {
    const match = context.matchBefore(/#[\p{L}\p{N}_.-]*/u)
    if (!match) return null
    const before = context.state.sliceDoc(match.from - 1, match.from)
    if (before && !/[\s(«"“'¿¡]/.test(before)) return null
    const options = matchVocabulary(match.text.slice(1), tags()).map(({ name }) => ({
      label: `#${name}`,
      apply: `#${name.replaceAll(" ", "_")}`,
      type: "tag",
    }))
    return { from: match.from, options, filter: false }
  }

// Lo que el anfitrión sabe nombrar, en un desplegable que se abre con un signo
// (en el prompt de ideas, las ideas pendientes con «#» y los ficheros del repo
// con «@»). label es lo que se ve, e insert lo que entra en su lugar, signo
// incluido. match: «fuzzy», el filtro de CodeMirror sobre el label (que debe
// empezar por el signo), como el «@» de Claude; «words», lo escrito dentro
// del label, sin mayúsculas ni tildes y en el orden en que llega
export type MentionOption = { label: string; insert: string }
export type MentionList = { sign: "#" | "@"; match: "fuzzy" | "words"; options: MentionOption[] }

// cuántas se proponen con «words», que no filtra CodeMirror
const MENTION_LIMIT = 30

export const mentionCompletions =
  (lists: () => MentionList[]): Source =>
  (context: CompletionContext) => {
    for (const list of lists()) {
      const match = context.matchBefore(new RegExp(`\\${list.sign}[^\\s${list.sign}]*`))
      if (!match) continue
      const before = context.state.sliceDoc(match.from - 1, match.from)
      if (before && !/[\s(«"“'¿¡]/.test(before)) continue
      const option = ({ label, insert }: MentionOption) => ({ label, apply: insert, type: "mention" })
      if (list.match === "fuzzy") {
        return { from: match.from, options: list.options.map(option), validFor: new RegExp(`^\\${list.sign}[^\\s]*$`) }
      }
      const wanted = fold(match.text.slice(1))
      const options = list.options.filter(({ label }) => fold(label).includes(wanted)).slice(0, MENTION_LIMIT)
      return { from: match.from, options: options.map(option), filter: false }
    }
    return null
  }

// tags: los conocidos, solo al escribir una cita (que no lleva skills ni
// palabras); mentions, lo que se nombra con un signo (MentionList), si hay algo
export type CompletionLists = { skills: string[]; words: string[]; tags?: VocabularyEntry[]; mentions?: MentionList[] }

export const ideaCompletions = (lists: () => CompletionLists) => [
  autocompletion({
    override: [
      skillCompletions(() => lists().skills),
      // los tags solo cuando los hay: si no, el «#» es de las menciones
      (context) => (lists().tags ? tagCompletions(() => lists().tags ?? [])(context) : null),
      mentionCompletions(() => lists().mentions ?? []),
    ],
    icons: false,
  }),
  // Tab también acepta (de serie, solo Intro); sin desplegable, sigue de largo
  Prec.highest(keymap.of([{ key: "Tab", run: acceptCompletion }])),
  // la palabra en gris, salvo al escribir una cita (la lista trae tags): son
  // frases de otros y no enseñan cómo escribes tú
  lists().tags ? [] : wordGhost(() => lists().words),
]
