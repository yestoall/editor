//· image-signs tests ·
// El signo de una imagen en el texto de una idea: cuál cuenta y qué nombre lleva.

import { describe, expect, test } from "bun:test"

import { imageLineName, imageSign, replaceImageSigns } from "./image-signs"

const NAME = "3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.png"
const OTHER = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d.jpg"

describe("escribir y cambiar signos", () => {
  test("el signo de un nombre se lee como su línea", () => {
    expect(imageSign(NAME)).toBe(`![](ideas-img:${NAME})`)
    expect(imageLineName(imageSign(NAME))).toBe(NAME)
  })

  test("cambia cada signo del texto, también dentro de una línea, y deja lo demás", () => {
    const text = `antes\n${imageSign(NAME)}\nen medio ${imageSign(OTHER)} y fin\n![](ideas-img:foto.png)`
    expect(replaceImageSigns(text, (name) => `<${name}>`)).toBe(
      `antes\n<${NAME}>\nen medio <${OTHER}> y fin\n![](ideas-img:foto.png)`,
    )
  })
})

describe("la línea de una imagen", () => {
  test("un signo solo en su línea da el nombre de su fichero", () => {
    expect(imageLineName(`![](ideas-img:${NAME})`)).toBe(NAME)
  })

  test("con más texto en la línea es texto", () => {
    expect(imageLineName(`mira esto ![](ideas-img:${NAME})`)).toBeNull()
    expect(imageLineName(`![](ideas-img:${NAME}) y esto`)).toBeNull()
  })

  test("solo cuentan los nombres que pone la app: uuid y png o jpg", () => {
    expect(imageLineName("![](ideas-img:foto.png)")).toBeNull()
    expect(imageLineName("![](ideas-img:3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.gif)")).toBeNull()
    expect(imageLineName("![](ideas-img:../3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.png)")).toBeNull()
    expect(imageLineName("![](https://example.com/3f2a9c1e-7b4d-4e8a-9c0f-1a2b3c4d5e6f.png)")).toBeNull()
  })
})
