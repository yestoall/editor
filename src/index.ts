//· index ·
// Lo que usa una app desde fuera del componente. El editor en sí es el
// componente DOM, que se importa de su subruta, `@yestoall/editor/dom-editor`.
// Aquí, los módulos puros y los tipos que la app necesita para montarlo
// (letras, colores, reescritura, vocabulario, el modelo de cita y sus tags, y
// los diccionarios y las palabras dejadas de la corrección en gris, y el
// signo de una imagen y cómo se reduce, y lo que se nombra con un signo en
// las sugerencias).

export * from "./ai-row"
export type { MentionList, MentionOption } from "./completions"
export * from "./cita"
export * from "./css"
export * from "./fonts"
export { fixReadyLabel } from "./fix-ready"
export * from "./gray-files"
export type { EditorImages } from "./image-extension"
export * from "./image-fit"
export * from "./image-signs"
export { leftWords } from "./gray-left"
export * from "./link-urls"
export * from "./note-format"
export * from "./rewrite"
export * from "./skills"
export * from "./tag-suggestions"
export * from "./vocabulary"
