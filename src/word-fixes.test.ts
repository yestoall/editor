//· word-fixes tests ·
// Corregir a mano una palabra dictada, sobre un EditorState sin DOM.

import { EditorSelection, EditorState } from "@codemirror/state"
import { describe, expect, test } from "bun:test"

import { dictate, dictation } from "./dictation"
import { learnableWord, learnedWord, wordFixes } from "./word-fixes"

const dictated = (text: string) => {
  const state = EditorState.create({ extensions: [dictation(), wordFixes()] })
  return state.update(dictate(state, text, true)).state
}

// teclear: sustituye from..to por insert y deja el cursor detrás
const type = (state: EditorState, from: number, to: number, insert: string) =>
  state.update({
    changes: { from, to, insert },
    selection: EditorSelection.cursor(from + insert.length),
    userEvent: "input.type",
  }).state

const moveTo = (state: EditorState, pos: number) =>
  state.update({ selection: EditorSelection.cursor(pos), userEvent: "select" }).state

describe("aprender lo que corriges", () => {
  test("cambiar a mano una palabra dictada la aprende al salir de ella", () => {
    let state = dictated("hay que subirlo a cubernetes hoy")
    const from = state.doc.toString().indexOf("cubernetes")
    state = type(state, from, from + "cubernetes".length, "Kubernetes")
    expect(learnedWord(state)).toBeNull()
    state = moveTo(state, 0)
    expect(learnedWord(state)).toBe("Kubernetes")
  })

  test("letra a letra, dentro de la palabra, también", () => {
    let state = dictated("abre el figma ya")
    const from = state.doc.toString().indexOf("figma")
    state = state.update({ changes: { from, to: from + 1 }, selection: EditorSelection.cursor(from), userEvent: "delete" }).state
    state = type(state, from, from, "F")
    state = moveTo(state, state.doc.length)
    expect(learnedWord(state)).toBe("Figma")
  })

  test("una palabra nueva escrita al lado no es una corrección", () => {
    let state = dictated("hola")
    state = type(state, state.doc.length, state.doc.length, " Kubernetes")
    state = moveTo(state, 0)
    expect(learnedWord(state)).toBeNull()
  })

  test("lo tecleado fuera de lo dictado no cuenta", () => {
    let state = EditorState.create({ doc: "cubernetes", extensions: [dictation(), wordFixes()] })
    state = type(state, 0, 10, "Kubernetes")
    state = moveTo(state, 0)
    expect(learnedWord(state)).toBeNull()
  })

  test("lo que vale como palabra aprendida", () => {
    expect(learnableWord("cubernetes", "Kubernetes")).toBe("Kubernetes")
    expect(learnableWord("igual", "igual")).toBeNull()
    expect(learnableWord("eso", "es")).toBeNull()
    expect(learnableWord("dos", "dos palabras")).toBeNull()
  })
})
