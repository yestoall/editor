//· image-fit ·
// Cómo se guarda una imagen que entra en una idea (ADR 0022 de ideas): a 2.000
// px de lado como mucho, para no llenar iCloud con fotos de 48 megapíxeles. Un
// PNG sigue en PNG, porque suele ser una captura con texto; lo demás va en
// JPEG, que ocupa poco. Solo la regla: los píxeles los pinta quien la usa.

export const IMAGE_MAX_SIDE = 2000
export const JPEG_QUALITY = 0.85

export type ImageType = "image/png" | "image/jpeg"

export type ImageFit = { width: number; height: number; type: ImageType }

export const imageFit = ({ width, height, type }: { width: number; height: number; type: string }): ImageFit => {
  const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(width, height))
  return {
    width: Math.round(width * scale),
    height: Math.round(height * scale),
    type: type === "image/png" ? "image/png" : "image/jpeg",
  }
}
