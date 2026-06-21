import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, AlertTriangle, CheckCircle2, Info, AlertCircle } from 'lucide-react'

/* ── Status badge ──────────────────────────────────── */
const ESTADO = {
  enviada    : { label:'Enviada',      cls:'badge-enviada' },
  en_proceso : { label:'En Proceso',   cls:'badge-en_proceso' },
  en_revision: { label:'En Revisión',  cls:'badge-en_revision' },
  aprobada   : { label:'Aprobada',     cls:'badge-aprobada' },
  rechazada  : { label:'Rechazada',    cls:'badge-rechazada' },
  emitida    : { label:'Emitida',      cls:'badge-emitida' },
  entregada  : { label:'Entregada',    cls:'badge-entregada' },
}
export function StatusBadge({ estado }) {
  const e = ESTADO[estado] || { label: estado, cls:'badge bg-gray-100 text-gray-600' }
  return <span className={e.cls}>{e.label}</span>
}

/* ── Priority badge ────────────────────────────────── */
const PRIO = {
  baja   : { label:'Bajo',    cls:'text-emerald-600 font-semibold' },
  media  : { label:'Media',   cls:'text-amber-600 font-semibold' },
  alta   : { label:'Alto',    cls:'text-orange-600 font-semibold' },
  urgente: { label:'Urgente', cls:'text-red-600 font-bold' },
}
export function PriorityBadge({ prioridad }) {
  const p = PRIO[prioridad] || { label: prioridad, cls:'text-gray-600' }
  return <span className={`text-xs ${p.cls}`}>{p.label}</span>
}

/* ── Progress bar ──────────────────────────────────── */
export function ProgressBar({ value = 0, showLabel = true, height = 'h-1.5' }) {
  const color = value >= 75 ? 'bg-emerald-500' : value >= 40 ? 'bg-amber-400' : 'bg-red-400'
  return (
    <div className="flex items-center gap-2">
      {showLabel && <span className="text-[11px] font-semibold text-gray-500 w-8 text-right">{value}%</span>}
      <div className={`flex-1 bg-gray-200 rounded-full ${height} min-w-[60px] overflow-hidden`}>
        <div className={`${color} ${height} rounded-full fill-bar`} style={{ width:`${value}%` }} />
      </div>
    </div>
  )
}

function useModalLifecycle(open, onClose) {
  useEffect(() => {
    if (!open) return undefined
    const previousOverflow = document.body.style.overflow
    const previousOverscroll = document.body.style.overscrollBehavior
    document.body.style.overflow = 'hidden'
    document.body.style.overscrollBehavior = 'contain'
    document.body.classList.add('modal-open')
    const onKey = (ev) => {
      if (ev.key === 'Escape' && onClose) onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previousOverflow
      document.body.style.overscrollBehavior = previousOverscroll
      document.body.classList.remove('modal-open')
      document.removeEventListener('keydown', onKey)
    }
  }, [open, onClose])
}

function ModalPortal({ children }) {
  if (typeof document === 'undefined') return children
  return createPortal(children, document.body)
}

/* ── Modal ─────────────────────────────────────────── */
const SIZES = { sm:'max-w-sm', md:'max-w-md', lg:'max-w-2xl', xl:'max-w-4xl', full:'max-w-6xl' }
export function Modal({ open, onClose, title, children, size = 'md' }) {
  useModalLifecycle(open, onClose)
  if (!open) return null
  return (
    <ModalPortal>
      <div className="modal-layer" role="dialog" aria-modal="true" aria-label={title || 'Ventana modal'}>
        <button type="button" aria-label="Cerrar modal" className="modal-backdrop" onClick={onClose} />
        <div className={`modal-panel w-full ${SIZES[size] || SIZES.md} animate-scale`} onClick={(ev) => ev.stopPropagation()}>
          {title && (
            <div className="modal-header">
              <h3 className="font-bold text-gray-800">{title}</h3>
              <button type="button" onClick={onClose} className="btn-icon bg-gray-100 text-gray-500 hover:bg-gray-200" aria-label="Cerrar">
                <X size={16}/>
              </button>
            </div>
          )}
          <div className="modal-body">{children}</div>
        </div>
      </div>
    </ModalPortal>
  )
}

/* ── Confirm modal ─────────────────────────────────── */
export function ConfirmModal({ open, onClose, onConfirm, title, message, loading }) {
  useModalLifecycle(open, onClose)
  if (!open) return null
  return (
    <ModalPortal>
      <div className="modal-layer" role="alertdialog" aria-modal="true" aria-label={title || 'Confirmación'}>
        <button type="button" aria-label="Cancelar" className="modal-backdrop" onClick={onClose} />
        <div className="modal-panel w-full max-w-sm p-7 text-center animate-scale" onClick={(ev) => ev.stopPropagation()}>
          <div className="w-14 h-14 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-4">
            <AlertTriangle className="text-red-500" size={26}/>
          </div>
          <h3 className="font-bold text-gray-800 mb-2">{title}</h3>
          <p className="text-gray-500 text-sm mb-6 leading-relaxed">{message}</p>
          <div className="flex gap-3">
            <button type="button" onClick={onClose} className="flex-1 btn-ghost">Cancelar</button>
            <button type="button" onClick={onConfirm} disabled={loading} className="flex-1 btn-danger">
              {loading ? 'Procesando…' : 'Confirmar'}
            </button>
          </div>
        </div>
      </div>
    </ModalPortal>
  )
}

/* ── Stats card ────────────────────────────────────── */
export function StatsCard({ label, value, icon, iconBg='bg-navy-50', color='text-navy-900', trend }) {
  return (
    <div className="card flex items-center justify-between gap-3 hover:shadow-lift transition-shadow">
      <div>
        <p className="text-xs text-gray-500 mb-0.5">{label}</p>
        <p className={`text-2xl font-black ${color}`}>{value}</p>
        {trend && <p className="text-[10px] text-gray-400 mt-0.5">{trend}</p>}
      </div>
      <div className={`stat-icon ${iconBg}`}>{icon}</div>
    </div>
  )
}

/* ── Spinner ───────────────────────────────────────── */
export function Spinner({ size = 28 }) {
  return (
    <div className="flex items-center justify-center">
      <div className="animate-spin rounded-full border-[3px] border-gray-200 border-t-cyan-500"
        style={{ width: size, height: size }}/>
    </div>
  )
}

/* ── Empty state ───────────────────────────────────── */
export function EmptyState({ icon, title, desc, action }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center animate-fade">
      <div className="w-16 h-16 bg-gray-100 rounded-2xl flex items-center justify-center mb-4 text-gray-300">
        {icon}
      </div>
      <p className="font-semibold text-gray-600 mb-1">{title}</p>
      {desc && <p className="text-sm text-gray-400 mb-5 max-w-xs">{desc}</p>}
      {action}
    </div>
  )
}

/* ── Toast-style alert ─────────────────────────────── */
export function Alert({ type='info', title, message }) {
  const styles = {
    success: { bg:'bg-emerald-50 border-emerald-200', icon:<CheckCircle2 size={16} className="text-emerald-500"/>, text:'text-emerald-800' },
    warning: { bg:'bg-amber-50 border-amber-200',     icon:<AlertCircle  size={16} className="text-amber-500"/>,   text:'text-amber-800'   },
    error  : { bg:'bg-red-50 border-red-200',         icon:<AlertTriangle size={16} className="text-red-500"/>,    text:'text-red-800'     },
    info   : { bg:'bg-blue-50 border-blue-200',       icon:<Info size={16} className="text-blue-500"/>,            text:'text-blue-800'    },
  }
  const s = styles[type]
  return (
    <div className={`flex gap-3 p-3.5 rounded-xl border ${s.bg}`}>
      <div className="flex-shrink-0 mt-0.5">{s.icon}</div>
      <div>
        {title && <p className={`text-sm font-semibold ${s.text}`}>{title}</p>}
        {message && <p className={`text-xs mt-0.5 ${s.text}`}>{message}</p>}
      </div>
    </div>
  )
}

/* ── Field wrapper ─────────────────────────────────── */
export function Field({ label, required, children, hint }) {
  return (
    <div>
      {label && (
        <label className="block text-xs font-semibold text-gray-700 mb-1.5">
          {label}{required && <span className="text-red-400 ml-0.5">*</span>}
        </label>
      )}
      {children}
      {hint && <p className="text-[11px] text-gray-400 mt-1">{hint}</p>}
    </div>
  )
}
