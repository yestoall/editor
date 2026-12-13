//· image-extension ·
// Las imágenes de una idea en el editor (ADR 0022 de ideas). Su signo, solo
// en su línea (image-signs), se pinta como un bloque con la imagen a su ancho;
// es atómico: el cursor lo salta, borrar lo quita entero y ⌘Z lo devuelve.
// Pegar o soltar una imagen la reduce aquí (image-fit), se la da al anfitrión
// para que la guarde y mete su signo donde estaba el cursor. La imagen la
// sirve el anfitrión: sin él (el navegador), el bloque dice que ahí hay una.
// En miniatura (el prompt de ideas, donde la ventana es pequeña), la imagen
// baja a un alto fijo y al pulsarla se abre entera encima; Esc o un clic la
// cierran.

import { type EditorState, type Extension, RangeSetBuilder, StateField, type TransactionSpec } from "@codemirror/state"
import { Decoration, type DecorationSet, EditorView, WidgetType } from "@codemirror/view"

import { imageFit, type ImageType, JPEG_QUALITY } from "./image-fit"
import { imageLineName, imageSign } from "./image-signs"

// Lo que el editor necesita del anfitrión para las imágenes. Son funciones
// porque cruzan el puente del webview en el iPhone: los bytes van en base64.
// Sin load, el bloque solo dice que ahí hay una imagen; sin save, pegar o
// soltar una imagen hace lo de siempre. save devuelve el nombre, o null si no
// se ha podido guardar (el anfitrión ya ha dicho por qué)
export type EditorImages = {
  load?: (name: string) => Promise<string | null>
  save?: (data: string, type: ImageType) => Promise<string | null>
  // la imagen no se ha podido leer ni reducir (un formato que el navegador no
  // sabe pintar): save no llega a saberlo, y alguien tiene que decirlo
  failed?: () => Promise<void>
  // elegir una foto fuera del editor (la galería del iPhone, desde la barra
  // del teclado): el anfitrión la reduce y la guarda, y da su nombre o null
  pick?: () => Promise<string | null>
}

const TEXTS = {
  loading: "Bajando la imagen de iCloud…",
  missing: "Esta imagen ya no está en iCloud.",
  unavailable: "Aquí hay una imagen. Abre la idea en el iPhone o en la app de Mac para verla.",
}

// Meter el signo de una imagen en pos, siempre en su propia línea: parte la
// línea si hace falta, ocupa una vacía y no deja otra vacía detrás. El cursor
// queda en la línea de después, para seguir escribiendo
export const insertImage = (state: EditorState, pos: number, name: string, to = pos): TransactionSpec => {
  const line = state.doc.lineAt(pos)
  const before = state.doc.sliceString(line.from, pos)
  const after = state.doc.sliceString(to, state.doc.lineAt(to).to)
  const last = state.doc.lineAt(to).number === state.doc.lines
  const prefix = before ? "\n" : ""
  const sign = imageSign(name)
  if (after || last) {
    const insert = `${prefix}${sign}\n`
    return { changes: { from: pos, to, insert }, selection: { anchor: pos + insert.length }, scrollIntoView: true }
  }
  // al final de una línea que no es la última: el salto que ya hay la cierra
  const insert = `${prefix}${sign}`
  return { changes: { from: pos, to, insert }, selection: { anchor: pos + insert.length + 1 }, scrollIntoView: true }
}

//- el bloque -

class ImageWidget extends WidgetType {
  constructor(
    readonly name: string,
    readonly url: (name: string) => Promise<string | null>,
    readonly available: boolean,
    readonly thumbnail: boolean,
  ) {
    super()
  }

  eq(other: ImageWidget) {
    return other.name === this.name && other.available === this.available && other.thumbnail === this.thumbnail
  }

  toDOM(view: EditorView) {
    const block = document.createElement("div")
    block.className = this.thumbnail ? "cm-image is-thumb" : "cm-image"
    const note = document.createElement("div")
    note.className = "cm-image-note"
    block.append(note)
    if (!this.available) {
      note.textContent = TEXTS.unavailable
      return block
    }
    note.textContent = TEXTS.loading
    void this.url(this.name).then((url) => {
      if (!url) {
        note.textContent = TEXTS.missing
        return
      }
      const img = document.createElement("img")
      img.alt = ""
      img.draggable = false
      img.onload = () => {
        note.remove()
        block.append(img)
        view.requestMeasure()
      }
      // en miniatura, pulsarla la abre: antes que CodeMirror, que pondría ahí el cursor
      if (this.thumbnail)
        img.addEventListener("mousedown", (event) => {
          event.preventDefault()
          event.stopPropagation()
          openViewer(url)
        })
      img.onerror = () => {
        note.textContent = TEXTS.missing
      }
      img.src = url
    })
    return block
  }

  get estimatedHeight() {
    return this.thumbnail ? 108 : 160
  }

  ignoreEvent() {
    return false
  }
}

// La imagen entera, encima de todo, con un velo sobre el editor. Se cierra con
// Esc, que no llega a nadie más (el anfitrión deja pasar su Esc si ve
// .cm-image-viewer), o con un clic en cualquier sitio
const openViewer = (url: string) => {
  document.querySelector(".cm-image-viewer")?.remove()
  const viewer = document.createElement("div")
  viewer.className = "cm-image-viewer"
  const img = document.createElement("img")
  img.alt = ""
  img.draggable = false
  img.src = url
  const hint = document.createElement("div")
  hint.className = "cm-image-viewer-hint"
  const key = document.createElement("div")
  key.className = "cm-image-viewer-key"
  key.textContent = "Esc"
  hint.append(key)
  viewer.append(img, hint)
  const close = () => {
    viewer.remove()
    window.removeEventListener("keydown", onKey, true)
  }
  const onKey = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return
    event.preventDefault()
    event.stopPropagation()
    close()
  }
  viewer.addEventListener("mousedown", (event) => {
    event.preventDefault()
    close()
  })
  window.addEventListener("keydown", onKey, true)
  document.body.append(viewer)
}

const imageBlocks = (state: EditorState, widget: (name: string) => ImageWidget): DecorationSet => {
  const builder = new RangeSetBuilder<Decoration>()
  for (let n = 1; n <= state.doc.lines; n++) {
    const line = state.doc.line(n)
    const name = imageLineName(line.text)
    if (name) builder.add(line.from, line.to, Decoration.replace({ widget: widget(name), block: true }))
  }
  return builder.finish()
}

//- pegar y soltar -

const IMAGE_TYPE = /^image\//

const imageFiles = (files: FileList | null | undefined) => [...(files ?? [])].filter((file) => IMAGE_TYPE.test(file.type))

const toBase64 = (bytes: Uint8Array) => {
  let binary = ""
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

// La decodifica el motor del navegador (también HEIC en WebKit), la pinta a
// su tamaño reducido y la saca en su formato
const reduce = async (file: File): Promise<{ data: string; type: ImageType }> => {
  const bitmap = await createImageBitmap(file)
  const fit = imageFit({ width: bitmap.width, height: bitmap.height, type: file.type })
  const canvas = document.createElement("canvas")
  canvas.width = fit.width
  canvas.height = fit.height
  const context = canvas.getContext("2d")
  if (!context) throw new Error("canvas sin contexto")
  // el JPEG no tiene transparencia: lo transparente saldría negro
  if (fit.type === "image/jpeg") {
    context.fillStyle = "#fff"
    context.fillRect(0, 0, fit.width, fit.height)
  }
  context.drawImage(bitmap, 0, 0, fit.width, fit.height)
  bitmap.close()
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob(resolve, fit.type, fit.type === "image/jpeg" ? JPEG_QUALITY : undefined),
  )
  if (!blob) throw new Error("canvas sin imagen")
  return { data: toBase64(new Uint8Array(await blob.arrayBuffer())), type: fit.type }
}

// Guarda las imágenes una tras otra y mete cada signo donde toca: la primera
// donde se pegó o se soltó, y las siguientes detrás de la anterior. Si mientras
// se guardaba el texto ha cambiado (has seguido escribiendo), ese sitio ya no
// vale: va donde esté el cursor
const saveAndInsert = async (view: EditorView, files: File[], from: number, to: number, images: EditorImages) => {
  let range = { from, to }
  for (const file of files) {
    const doc = view.state.doc
    let saved: { data: string; type: ImageType }
    try {
      saved = await reduce(file)
    } catch {
      await images.failed?.()
      return
    }
    const name = await images.save?.(saved.data, saved.type).catch(() => null)
    if (!name || !view.dom.isConnected) return
    if (view.state.doc !== doc) range = view.state.selection.main
    view.dispatch(insertImage(view.state, range.from, name, range.to))
    const head = view.state.selection.main.head
    range = { from: head, to: head }
  }
}

// Las imágenes de una idea: el bloque siempre (sin load, el que lo dice) y
// pegar y soltar si el anfitrión sabe guardarlas. Con thumbnails, en miniatura
export const ideaImages = (images: EditorImages, { thumbnails = false } = {}): Extension => {
  const cache = new Map<string, Promise<string | null>>()
  const url = (name: string) => {
    let pending = cache.get(name)
    if (!pending) {
      pending = (images.load?.(name) ?? Promise.resolve(null)).catch(() => null)
      // lo que no se ha encontrado se vuelve a pedir la próxima vez
      void pending.then((found) => found ?? cache.delete(name))
      cache.set(name, pending)
    }
    return pending
  }
  const widget = (name: string) => new ImageWidget(name, url, !!images.load, thumbnails)
  const field = StateField.define<DecorationSet>({
    create: (state) => imageBlocks(state, widget),
    update: (blocks, tr) => (tr.docChanged ? imageBlocks(tr.state, widget) : blocks),
    provide: (self) => [EditorView.decorations.from(self), EditorView.atomicRanges.of((view) => view.state.field(self))],
  })
  if (!images.save) return field
  return [
    field,
    EditorView.domEventHandlers({
      // sin esto, WebKit no deja soltar un fichero; los demás handlers siguen
      dragover(event) {
        if (event.dataTransfer?.types.includes("Files")) event.preventDefault()
        return false
      },
      paste(event, view) {
        // con texto (lo copiado de una web lleva también sus imágenes), se pega el texto
        if (event.clipboardData?.getData("text/plain")) return false
        const files = imageFiles(event.clipboardData?.files)
        if (!files.length) return false
        event.preventDefault()
        const { from, to } = view.state.selection.main
        void saveAndInsert(view, files, from, to, images)
        return true
      },
      drop(event, view) {
        const files = imageFiles(event.dataTransfer?.files)
        if (!files.length) return false
        event.preventDefault()
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY }) ?? view.state.selection.main.head
        void saveAndInsert(view, files, pos, pos, images)
        return true
      },
    }),
  ]
}
