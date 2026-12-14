//· dictation tests ·
// Lo dictado en el cursor, sobre un EditorState sin DOM: los volátiles se
// sustituyen, el definitivo se queda y lo siguiente va detrás.

import { EditorSelection, EditorState } from "@codemirror/state"
import { describe, expect, test } from "bun:test"

import type { EditorView } from "@codemirror/view"

import {
  cleanedSpec,
  closeParagraph,
  dictate,
  dictatedRanges,
  dictation,
  dropWords,
  endDictation,
  listeningSpec,
  nextFinished,
} from "./dictation"
import { learnedWord, wordFixes } from "./word-fixes"

// el texto con el cursor en «|»
const start = (marked: string) =>
  EditorState.create({
    doc: marked.replace("|", ""),
    selection: EditorSelection.cursor(marked.indexOf("|")),
    extensions: [dictation(), wordFixes()],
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

  test("el espacio con el que llega una frase no se queda al principio de un párrafo", () => {
    let state = say(start("Primero.\n\n|"), " Segundo")
    state = say(state, " Segundo párrafo.", true)
    expect(show(state)).toBe("Primero.\n\nSegundo párrafo.|")
    expect(show(say(start("|"), " Hola", true))).toBe("Hola|")
  })

  test("si la frase llega con su salto de línea, el espacio de detrás del salto sobra", () => {
    expect(show(say(start("Estoy probando|"), "\n parece que sí", true))).toBe("Estoy probando\nparece que sí|")
    expect(show(say(start("Fin.|"), "\n\n  y otro párrafo", true))).toBe("Fin.\n\ny otro párrafo|")
  })

  test("tras una palabra, el espacio con el que llega sí la separa", () => {
    expect(show(say(start("Hola|"), " qué tal", true))).toBe("Hola qué tal|")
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

describe("lo dictado, para corregirlo al parar", () => {
  const dictated = (state: EditorState) => dictatedRanges(state).map((r) => state.doc.sliceString(r.from, r.to))

  test("los volátiles sustituidos no dejan tramos sueltos", () => {
    let state = say(start("hola |"), "fíjate")
    state = say(state, "fíjate que")
    state = say(state, "fíjate que ahora", true)
    expect(dictated(state)).toEqual(["fíjate que ahora"])
  })

  test("dos frases dictadas seguidas son un tramo, sin lo tecleado de antes", () => {
    let state = say(start("Lo escrito. |"), "Una frase.", true)
    state = say(state, "Otra frase.", true)
    expect(dictated(state)).toEqual(["Una frase. Otra frase."])
  })

  test("lo tecleado en medio separa los tramos", () => {
    let state = say(start("|"), "primero", true)
    state = state.update({ changes: { from: state.doc.length, insert: " tecleado" }, selection: { anchor: state.doc.length + 9 } }).state
    state = say(state, "segundo", true)
    expect(dictated(state)).toEqual(["primero", "segundo"])
  })

  test("al parar, la tanda se cierra", () => {
    let state = say(start("|"), "algo", true)
    const end = endDictation(state)
    expect(end).not.toBeNull()
    if (end) state = state.update(end).state
    expect(dictatedRanges(state)).toEqual([])
  })
})

describe("limpiar mientras se habla", () => {
  test("una limpieza que quita palabras que dicen algo no entra", () => {
    const state = say(start("|"), "Estoy probando un audio.", true)
    const finished = nextFinished(state)
    expect(finished).toBeDefined()
    if (!finished) return
    const next = state.update(cleanedSpec(state, finished, "Estoy probando un audio.", "Un audio.")).state
    expect(next.doc.toString()).toBe("Estoy probando un audio.")
    expect(nextFinished(next)).toBeUndefined()
  })

  test("una frase terminada espera su limpieza; una a medias, no", () => {
    let state = say(start("|"), "eh quiero")
    expect(nextFinished(state)).toBeUndefined()
    state = say(state, "eh quiero quiero eso.", true)
    const finished = nextFinished(state)
    expect(finished && state.doc.sliceString(finished.from, finished.to)).toBe("eh quiero quiero eso.")
  })

  test("la limpieza entra, el cursor sigue donde dictas y al parar ya no se repasa", () => {
    let state = say(start("|"), "eh quiero quiero eso.", true)
    const finished = nextFinished(state)!
    state = say(state, "y lo otro")
    state = state.update(cleanedSpec(state, finished, "eh quiero quiero eso.", "Quiero eso.")).state
    expect(show(state)).toBe("Quiero eso. y lo otro|")
    expect(nextFinished(state)).toBeUndefined()
    expect(dictatedRanges(state).map((r) => state.doc.sliceString(r.from, r.to))).toEqual(["y lo otro"])
  })

  test("si has tocado la frase mientras tanto, la limpieza no entra", () => {
    let state = say(start("|"), "eh hola.", true)
    const finished = nextFinished(state)!
    state = state.update({ changes: { from: 0, to: 2, insert: "ah" } }).state
    state = state.update(cleanedSpec(state, finished, "eh hola.", "Hola.")).state
    expect(state.doc.toString()).toBe("ah hola.")
    expect(nextFinished(state)).toBeUndefined()
  })

  test("al parar, las que esperan se olvidan: las repasa la limpieza de parar", () => {
    let state = say(start("|"), "una frase.", true)
    state = state.update(endDictation(state)!).state
    expect(nextFinished(state)).toBeUndefined()
  })
})

// lo que hace el usuario a mano: teclear en el cursor, o ↩
const type = (state: EditorState, text: string) => {
  const head = state.selection.main.head
  return state.update({
    changes: { from: head, insert: text },
    selection: { anchor: head + text.length },
    userEvent: text === "\n" ? "input" : "input.type",
  }).state
}

describe("hablar y teclear a la vez", () => {
  test("dropWords quita las primeras palabras y deja el resto", () => {
    expect(dropWords("hola qué tal estás", 2)).toBe("tal estás")
    expect(dropWords(" hola qué", 5)).toBe("")
    expect(dropWords("hola", 0)).toBe("hola")
  })

  test("↩ con una frase a medias: lo dicho se queda arriba y el resto va al párrafo nuevo", () => {
    let state = say(start("|"), "Hablo de una cosa")
    state = type(state, "\n")
    state = say(state, "Hablo de una cosa y ahora de otra")
    expect(show(state)).toBe("Hablo de una cosa\nY ahora de otra|")
    state = say(state, "Hablo de una cosa y ahora de otra.", true)
    expect(show(state)).toBe("Hablo de una cosa\nY ahora de otra.|")
    // la frase siguiente ya va entera, detrás
    state = say(state, "Siguiente.", true)
    expect(show(state)).toBe("Hablo de una cosa\nY ahora de otra. Siguiente.|")
  })

  test("corregir dentro de la frase en gris: la corrección se queda, el resto va detrás y el cursor no se mueve", () => {
    let state = say(start("|"), "uso cubernetes en")
    // el cursor tras «cubernetes», se borra y se escribe «Kubernetes»
    const at = "uso ".length
    state = state.update({
      changes: { from: at, to: at + "cubernetes".length, insert: "Kubernetes" },
      selection: { anchor: at + "Kubernetes".length },
      userEvent: "input.type",
    }).state
    state = say(state, "uso cubernetes en producción")
    expect(show(state)).toBe("uso Kubernetes| en producción")
    state = say(state, "Uso cubernetes en producción.", true)
    expect(show(state)).toBe("uso Kubernetes| en producción.")
  })

  test("corregir una palabra aún en gris también se aprende", () => {
    let state = say(start("|"), "uso cubernetes")
    const at = "uso ".length
    state = state.update({
      changes: { from: at, to: at + 1, insert: "K" },
      selection: { anchor: at + 1 },
      userEvent: "input.type",
    }).state
    // el cursor sale de la palabra: aprendida
    state = state.update({ selection: { anchor: 0 }, userEvent: "select" }).state
    expect(learnedWord(state)).toBe("Kubernetes")
  })

  test("teclear al final de la frase a medias: el resto sigue detrás de lo tecleado", () => {
    let state = say(start("|"), "primero esto")
    state = type(state, ",")
    state = say(state, "primero esto y luego aquello", true)
    expect(show(state)).toBe("primero esto, y luego aquello|")
  })

  test("sin teclear nada, la frase se sustituye como siempre", () => {
    let state = say(start("|"), "uno")
    state = say(state, "uno dos", true)
    expect(show(state)).toBe("uno dos|")
  })

  test("parar con una frase cortada cierra el corte", () => {
    let state = say(start("|"), "algo a medias")
    state = type(state, "\n")
    const end = endDictation(state)
    expect(end).not.toBeNull()
    if (end) state = state.update(end).state
    state = say(state, "nuevo", true)
    expect(show(state)).toBe("algo a medias\nNuevo|")
  })
})

describe("↩ con el micro abierto", () => {
  // una vista de mentira: el estado y lo que se despacha
  const press = (state: EditorState) => {
    let now = state
    const view = { get state() { return now }, dispatch: (spec: Parameters<EditorState["update"]>[0]) => (now = now.update(spec).state) }
    const handled = closeParagraph(view as unknown as EditorView)
    return { handled, state: now }
  }
  const listening = (marked: string) => start(marked).update(listeningSpec(true)).state

  test("al final de una línea que acaba en letra, le pone su punto", () => {
    const { handled, state } = press(listening("Hablo de esto|"))
    expect(handled).toBe(false)
    expect(show(state)).toBe("Hablo de esto.|")
  })

  test("si ya acaba en signo, en medio de la línea o sin micro, no hace nada", () => {
    expect(show(press(listening("Ya acaba.|")).state)).toBe("Ya acaba.|")
    expect(show(press(listening("en| medio")).state)).toBe("en| medio")
    expect(show(press(start("sin micro|")).state)).toBe("sin micro|")
  })

  test("tras un salto, el punto con el que llega una frase se cae", () => {
    expect(show(say(start("Uno.\n\n|"), ". por lo demás bien", true))).toBe("Uno.\n\nPor lo demás bien|")
    expect(show(say(start("Fin|"), ". Y sigo", true))).toBe("Fin. Y sigo|")
  })

  test("tras un salto, lo dictado empieza en mayúscula", () => {
    expect(show(say(start("Uno.\n|"), "y otro", true))).toBe("Uno.\nY otro|")
    expect(show(say(start("Uno.\n\n|"), "¿y esto?", true))).toBe("Uno.\n\n¿Y esto?|")
  })
})
