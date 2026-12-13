//· dictation tests ·
// Lo dictado en el cursor, sobre un EditorState sin DOM: los volátiles se
// sustituyen, el definitivo se queda y lo siguiente va detrás.

import { EditorSelection, EditorState } from "@codemirror/state"
import { describe, expect, test } from "bun:test"

import { dictate, dictation, endDictation } from "./dictation"

// el texto con el cursor en «|»
const start = (marked: string) =>
  EditorState.create({
    doc: marked.replace("|", ""),
    selection: EditorSelection.cursor(marked.indexOf("|")),
    extensions: dictation(),
  })

const show = (state: EditorState) => {
  const text = state.doc.toString()
  const head = state.selection.main.head
  return text.slice(0, head) + "|" + text.slice(head)
}

const say = (state: EditorState, text: string, final = false) => state.update(dictate(state, text, final)).state

describe("dictar", () => {
  test("un volátil y luego otro lo sustituye", () => {
    let state = say(start("|"), "Hola")
    state = say(state, "Hola qué tal")
    expect(show(state)).toBe("Hola qué tal|")
  })

  test("el definitivo se queda y el siguiente va detrás, con un espacio", () => {
    let state = say(start("|"), "Hola qué", false)
    state = say(state, "Hola, qué tal.", true)
    state = say(state, "Bien")
    state = say(state, "Bien, gracias.", true)
    expect(show(state)).toBe("Hola, qué tal. Bien, gracias.|")
  })

  test("pegado a una palabra pone un espacio; tras un espacio, no", () => {
    expect(show(say(start("mira|"), "esto", true))).toBe("mira esto|")
    expect(show(say(start("mira |"), "esto", true))).toBe("mira esto|")
  })

  test("un signo se pega a lo de antes", () => {
    expect(show(say(start("vale|"), ", ya está", true))).toBe("vale, ya está|")
  })

  test("en medio del texto, entre lo que había", () => {
    expect(show(say(start("antes | después"), "en medio", true))).toBe("antes en medio| después")
  })

  test("sustituye lo seleccionado", () => {
    const state = EditorState.create({
      doc: "una palabra mal",
      selection: EditorSelection.range(4, 11),
      extensions: dictation(),
    })
    expect(show(say(state, "frase", true))).toBe("una frase| mal")
  })

  test("si tecleas delante mientras dicta, el tramo a medias se mueve", () => {
    let state = say(start("hola |"), "esto es")
    state = state.update({ changes: { from: 0, insert: "¡" } }).state
    state = say(state, "esto es lo dicho", true)
    expect(state.doc.toString()).toBe("¡hola esto es lo dicho")
  })

  test("parar a medias deja lo volátil como estaba y lo siguiente va aparte", () => {
    let state = say(start("|"), "a medias")
    const end = endDictation(state)
    expect(end).not.toBeNull()
    if (end) state = state.update(end).state
    state = say(state, "otra", true)
    expect(state.doc.toString()).toBe("a medias otra")
  })

  test("sin nada a medias, parar no hace nada", () => {
    expect(endDictation(start("hola|"))).toBeNull()
  })

  test("un volátil vacío quita el tramo", () => {
    let state = say(start("hola |"), "algo")
    state = say(state, "")
    expect(show(state)).toBe("hola |")
  })
})
