//· image-extension tests ·
// Meter una imagen en el texto, sobre un EditorState sin DOM: su signo va
// siempre en su propia línea, esté donde esté el cursor.

import { EditorSelection, EditorState } from "@codemirror/state"
import { describe, expect, test } from "bun:test"

import { insertImage } from "./image-extension"
import { imageSign } from "./image-signs"

const NAME = "3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.png"
const SIGN = imageSign(NAME)

// lo que queda al meterla donde está «|», con el cursor en «|»
const insert = (marked: string) => {
  const state = EditorState.create({ doc: marked.replace("|", ""), selection: EditorSelection.cursor(marked.indexOf("|")) })
  const next = state.update(insertImage(state, state.selection.main.head, NAME)).state
  const text = next.doc.toString()
  const head = next.selection.main.head
  return text.slice(0, head) + "|" + text.slice(head)
}

describe("meter una imagen", () => {
  test("en una idea vacía, y el cursor sigue debajo", () => {
    expect(insert("|")).toBe(`${SIGN}\n|`)
  })

  test("al final de una línea con texto, en la siguiente", () => {
    expect(insert("mira esto|")).toBe(`mira esto\n${SIGN}\n|`)
  })

  test("en medio de una línea, la parte en dos", () => {
    expect(insert("antes|después")).toBe(`antes\n${SIGN}\n|después`)
  })

  test("al principio de una línea con texto, encima de ella", () => {
    expect(insert("|hola")).toBe(`${SIGN}\n|hola`)
  })

  test("al final de una línea que no es la última, sin dejar una vacía", () => {
    expect(insert("uno|\ndos")).toBe(`uno\n${SIGN}\n|dos`)
  })

  test("en una línea vacía, la ocupa", () => {
    expect(insert("uno\n|\ndos")).toBe(`uno\n${SIGN}\n|dos`)
  })
})
