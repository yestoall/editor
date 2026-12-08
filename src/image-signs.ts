//· image-signs ·
// Una imagen dentro de una idea es un signo en su texto: `![](ideas-img:<nombre>)`,
// donde el nombre es un uuid y su extensión. La imagen vive aparte (en la app
// de ideas, en una carpeta de iCloud) y el texto solo la nombra. Aquí, qué
// cuenta como signo: lo usan el editor, para pintarla, y la app, para copiarla
// y limpiar. Sin react-native.

const NAME = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.(?:png|jpg)"

const SIGN = `!\\[\\]\\(ideas-img:(${NAME})\\)`
const LINE = new RegExp(`^\\s*${SIGN}\\s*$`)

// El signo que nombra una imagen
export const imageSign = (name: string) => `![](ideas-img:${name})`

// El nombre de la imagen de una línea que solo lleva su signo; si no, null.
// Es la que el editor pinta como imagen: una con más texto se queda en texto
export const imageLineName = (line: string): string | null => LINE.exec(line)?.[1] ?? null

// Cambia cada signo del texto, esté donde esté, por lo que diga replace con su
// nombre: las rutas al copiar, un marcador al reescribir
export const replaceImageSigns = (text: string, replace: (name: string) => string) =>
  text.replace(new RegExp(SIGN, "g"), (_sign, name: string) => replace(name))
