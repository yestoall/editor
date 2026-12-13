//· completions tests ·
// Lo que propone el editor al escribir, sin DOM: CompletionContext sobre un
// EditorState.

import { CompletionContext, type CompletionResult } from "@codemirror/autocomplete"
import { EditorSelection, EditorState } from "@codemirror/state"
import { describe, expect, test } from "bun:test"

import { type MentionList, mentionCompletions, skillCompletions, tagCompletions } from "./completions"

// el texto con el cursor en «|»
const contextAt = (marked: string, explicit = false) => {
  const state = EditorState.create({
    doc: marked.replace("|", ""),
    selection: EditorSelection.cursor(marked.indexOf("|")),
  })
  return new CompletionContext(state, marked.indexOf("|"), explicit)
}
const labels = (result: CompletionResult | null) => result?.options.map((option) => option.label)

describe("las skills, al escribir «/»", () => {
  const source = skillCompletions(() => ["/git", "/documenta", "/idea"])
  test("propone todas desde la barra", () => {
    const result = source(contextAt("hazlo y /|"))
    expect(result?.from).toBe(8)
    expect(labels(result)).toEqual(["/git", "/documenta", "/idea"])
  })
  test("también con algo escrito: el filtro lo pone el editor", () => {
    expect(source(contextAt("hazlo y /do|"))?.from).toBe(8)
  })
  test("sin skills (al escribir una cita), «/» no propone nada", () => {
    expect(labels(skillCompletions(() => [])(contextAt("hazlo y /|")))).toEqual([])
  })
  test("no en mitad de una ruta ni sin barra", () => {
    expect(source(contextAt("src/edi|"))).toBeNull()
    expect(source(contextAt("hazlo y |"))).toBeNull()
  })
})

describe("los tags de Citas, al escribir «#»", () => {
  const source = tagCompletions(() => [
    { name: "amor", count: 165 },
    { name: "Pasión", count: 40 },
    { name: "redes sociales", count: 29 },
    { name: "compasión", count: 7 },
  ])
  const applied = (result: CompletionResult | null) => result?.options.map((option) => option.apply)

  test("desde la almohadilla, los más usados", () => {
    const result = source(contextAt("La vida\n#|"))
    expect(result?.from).toBe(8)
    expect(labels(result)).toEqual(["#amor", "#Pasión", "#redes sociales", "#compasión"])
  })

  test("sin distinguir mayúsculas ni tildes, y lo que empieza igual primero", () => {
    expect(labels(source(contextAt("La vida\n#pasion|")))).toEqual(["#Pasión", "#compasión"])
  })

  test("inserta la forma guardada, con «_» donde hay espacios", () => {
    expect(applied(source(contextAt("#redes|")))).toEqual(["#redes_sociales"])
  })

  test("no pegada a una palabra", () => {
    expect(source(contextAt("en C#|"))).toBeNull()
  })
})

describe("lo que se nombra con un signo", () => {
  const files: MentionList = {
    sign: "@",
    match: "fuzzy",
    options: ["src/app/capture.tsx", "README.md"].map((path) => ({ label: `@${path}`, insert: `@${path}` })),
  }
  const ideas: MentionList = {
    sign: "#",
    match: "words",
    options: [
      { label: "La ventana de captura crece", insert: "La ventana de captura crece\ndesde la mitad" },
      { label: "Pegar imágenes", insert: "Pegar imágenes" },
    ],
  }
  const source = mentionCompletions(() => [files, ideas])
  const applied = (result: CompletionResult | null) => result?.options.map((option) => option.apply)

  test("con «@», los ficheros, para el filtro de CodeMirror", () => {
    const result = source(contextAt("mira @src|"))
    expect(result?.from).toBe(5)
    expect(labels(result)).toEqual(["@src/app/capture.tsx", "@README.md"])
    expect(result?.filter).toBeUndefined()
  })

  test("con «#», lo escrito dentro, sin tildes ni mayúsculas, e inserta el texto entero", () => {
    const result = source(contextAt("#IMAGENES|"))
    expect(result?.from).toBe(0)
    expect(applied(result)).toEqual(["Pegar imágenes"])
    expect(applied(source(contextAt("haz esto: #|")))).toEqual([
      "La ventana de captura crece\ndesde la mitad",
      "Pegar imágenes",
    ])
  })

  test("no pegado a una palabra (un correo, C#) ni sin listas", () => {
    expect(source(contextAt("nacho@yes|"))).toBeNull()
    expect(source(contextAt("C#|"))).toBeNull()
    expect(mentionCompletions(() => [])(contextAt("#|"))).toBeNull()
  })
})
