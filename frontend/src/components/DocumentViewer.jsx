import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Download, FileText, RefreshCw, X } from 'lucide-react'
import { Spinner, Alert } from './UI'

function saveBlob(blob, filename) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename || 'documento'
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function canPreview(type, name) {
  const lower = String(name || '').toLowerCase()
  return String(type || '').startsWith('application/pdf') ||
    String(type || '').startsWith('image/') ||
    String(type || '').startsWith('text/') ||
    lower.endsWith('.pdf') || lower.endsWith('.png') || lower.endsWith('.jpg') || lower.endsWith('.jpeg') || lower.endsWith('.webp') || lower.endsWith('.txt')
}


function useViewerLifecycle(open, onClose) {
  useEffect(() => {
    if (!open) return undefined
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.body.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'contain'
    document.body.classList.add('modal-open')
    const onKey = (ev) => { if (ev.key === 'Escape' && onClose) onClose() }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.overscrollBehavior = previousOverscroll
      document.body.classList.remove('modal-open')
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])
}

export default function DocumentViewer({ open, onClose, title='Visor de documento', file, fetchBlob }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)
  const [blob, setBlob] = useState(null)
  const [url, setUrl] = useState(null)

  useViewerLifecycle(open, onClose)

  const type = useMemo(() => blob?.type || file?.tipo_archivo || '', [blob, file])
  const previewable = useMemo(() => canPreview(type, file?.nombre_archivo), [type, file])

  useEffect(() => {
    if (!open || !file) return
    let alive = true
    let objectUrl = null
    ;(async () => {
      setLoading(true)
      setError(null)
      setBlob(null)
      setUrl(null)
      try {
        const r = await fetchBlob(file.id)
        const b = r?.data instanceof Blob ? r.data : new Blob([r?.data || ''], { type: file.tipo_archivo || 'application/octet-stream' })
        objectUrl = URL.createObjectURL(b)
        if (alive) {
          setBlob(b)
          setUrl(objectUrl)
        }
      } catch (e) {
        if (alive) setError(e?.response?.data?.message || e.message || 'No se pudo abrir el documento')
      } finally {
        if (alive) setLoading(false)
      }
    })()
    return () => {
      alive = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [open, file, fetchBlob])

  if (!open) return null
  const filename = file?.nombre_archivo || 'documento'

  return createPortal(
    <div className="modal-layer" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-label="Cerrar visor" className="modal-backdrop" onClick={onClose}/>
      <div className="relative bg-white w-full max-w-6xl h-[92vh] rounded-2xl shadow-2xl overflow-hidden animate-scale flex flex-col" onClick={(ev) => ev.stopPropagation()}>
        <div className="px-4 sm:px-6 py-4 border-b border-gray-100 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-600 flex items-center justify-center"><FileText size={18}/></div>
          <div className="flex-1 min-w-0">
            <h3 className="font-bold text-gray-800 truncate">{title}</h3>
            <p className="text-xs text-gray-400 truncate">{filename} · {file?.storage_provider || 'almacenamiento'}</p>
          </div>
          <button disabled={!blob} onClick={() => blob && saveBlob(blob, filename)} className="btn-primary btn-sm"><Download size={14}/> Descargar</button>
          <button onClick={onClose} className="btn-icon bg-gray-100 text-gray-500 hover:bg-gray-200"><X size={16}/></button>
        </div>
        <div className="flex-1 min-h-0 bg-gray-100 p-3 sm:p-4">
          {loading && <div className="h-full flex items-center justify-center"><Spinner size={34}/></div>}
          {error && <div className="max-w-xl mx-auto mt-10"><Alert type="error" title="No se pudo abrir el documento" message={error}/></div>}
          {!loading && !error && url && previewable && String(type).startsWith('image/') && (
            <div className="h-full flex items-center justify-center overflow-auto bg-white rounded-xl border border-gray-200"><img src={url} alt={filename} className="max-w-full max-h-full object-contain"/></div>
          )}
          {!loading && !error && url && previewable && !String(type).startsWith('image/') && (
            <iframe title={filename} src={url} className="w-full h-full bg-white rounded-xl border border-gray-200" />
          )}
          {!loading && !error && url && !previewable && (
            <div className="h-full flex items-center justify-center">
              <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md">
                <FileText className="mx-auto text-gray-300 mb-4" size={48}/>
                <p className="font-bold text-gray-800 mb-1">Vista previa no disponible</p>
                <p className="text-sm text-gray-500 mb-5">Este tipo de archivo puede descargarse, pero el navegador no lo puede previsualizar directamente.</p>
                <button onClick={() => blob && saveBlob(blob, filename)} className="btn-primary justify-center"><Download size={15}/> Descargar archivo</button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  )
}

export { saveBlob }
