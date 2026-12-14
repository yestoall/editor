//· removed-words tests ·

import { describe, expect, test } from "bun:test"

import { removedWords } from "./removed-words"

describe("removedWords", () => {
  test("las muletillas quitadas, delante de la palabra que sigue", () => {
    const before = "eh bueno quiero que el botón eh sea más grande"
    const after = "Quiero que el botón sea más grande."
    expect(removedWords(before, after)).toEqual([
      { at: 0, text: "eh bueno " },
      { at: after.indexOf("sea"), text: "eh " },
    ])
  })

  test("una mayúscula, una tilde de más o un signo corregidos no cuentan", () => {
    expect(removedWords("hola que tal", "Hola, que tal.")).toEqual([])
  })

  test("una palabra repetida seguida, una sola vez", () => {
    const after = "quiero que salga"
    expect(removedWords("quiero quiero que salga", after)).toEqual([{ at: after.indexOf("que"), text: "quiero " }])
  })

  test("lo quitado al final va detrás del texto", () => {
    expect(removedWords("hazlo ya o sea", "Hazlo ya.")).toEqual([{ at: "Hazlo ya.".length, text: " o sea" }])
  })

  test("sin nada quitado, nada", () => {
    expect(removedWords("todo igual", "todo igual")).toEqual([])
  })
})
