//· image-fit tests ·
// Cómo se guarda una imagen que entra en una idea: a qué tamaño y en qué formato.

import { describe, expect, test } from "bun:test"

import { imageFit } from "./image-fit"

describe("el tamaño", () => {
  test("una foto grande baja a 2.000 px de lado, con sus proporciones", () => {
    expect(imageFit({ width: 4032, height: 3024, type: "image/jpeg" })).toMatchObject({ width: 2000, height: 1500 })
  })

  test("una captura del iPhone, alta, baja por su alto", () => {
    expect(imageFit({ width: 1290, height: 2796, type: "image/png" })).toMatchObject({ width: 923, height: 2000 })
  })

  test("una que ya cabe se queda como está", () => {
    expect(imageFit({ width: 800, height: 600, type: "image/png" })).toMatchObject({ width: 800, height: 600 })
  })
})

describe("el formato", () => {
  test("un PNG sigue siendo PNG, para que el texto de una captura se lea nítido", () => {
    expect(imageFit({ width: 800, height: 600, type: "image/png" }).type).toBe("image/png")
  })

  test("lo demás se guarda como JPEG", () => {
    for (const type of ["image/jpeg", "image/heic", "image/webp", "image/gif", ""])
      expect(imageFit({ width: 800, height: 600, type }).type).toBe("image/jpeg")
  })
})
