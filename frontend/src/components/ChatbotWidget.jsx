import { useEffect, useRef, useState } from 'react'
import { Bot, SendHorizonal, X, Minimize2, MessageCircle, Loader2, AlertTriangle } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { chatApi } from '../services/api'
import lambLogo from '../assets/lamb-logo.png'

const QUICK = [
  '¿Cuáles son mis solicitudes?',
  '¿Qué requisitos necesito?',
  '¿Tengo pagos pendientes?',
  '¿Cómo adjunto un archivo?',
  'Explícame firmas, VB y consejo',
]

function ChatBubble({ m }) {
  const isUser = m.rol === 'user'
  return (
    <div className={`flex ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className={`max-w-[86%] whitespace-pre-line rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${isUser ? 'bg-navy-900 text-white rounded-br-md' : 'bg-white text-slate-700 border border-slate-100 rounded-bl-md'}`}>
        {m.contenido}
      </div>
    </div>
  )
}

export default function ChatbotWidget() {
  const { user } = useAuth()
  const [enabled, setEnabled] = useState(false)
  const [welcome, setWelcome] = useState('Hola, soy el asistente LAMB.')
  const [open, setOpen] = useState(false)
  const [minimized, setMinimized] = useState(false)
  const [messages, setMessages] = useState([])
  const [conversationId, setConversationId] = useState(null)
  const [input, setInput] = useState('')
  const [loading, setLoading] = useState(false)
  const [booting, setBooting] = useState(false)
  const [error, setError] = useState('')
  const bottomRef = useRef(null)

  useEffect(() => {
    let alive = true
    const loadStatus = async () => {
      if (!user) { setEnabled(false); return }
      try {
        const { data } = await chatApi.status()
        if (!alive) return
        setEnabled(Boolean(data.enabled))
        setWelcome(data.welcome || welcome)
      } catch (_) {
        if (alive) setEnabled(false)
      }
    }
    loadStatus()
    window.addEventListener('lamb-chatbot-config-changed', loadStatus)
    return () => { alive = false; window.removeEventListener('lamb-chatbot-config-changed', loadStatus) }
  }, [user])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages, open])

  useEffect(() => {
    const handler = async (ev) => {
      await openChat()
      const msg = ev.detail?.message
      if (msg) setInput(msg)
    }
    window.addEventListener('lamb-chat-open', handler)
    return () => window.removeEventListener('lamb-chat-open', handler)
  }, [messages.length, booting, conversationId])

  const openChat = async () => {
    setOpen(true); setMinimized(false); setError('')
    if (messages.length || booting) return
    setBooting(true)
    try {
      const { data } = await chatApi.history()
      setConversationId(data.conversation_id)
      if (Array.isArray(data.messages) && data.messages.length) setMessages(data.messages)
      else setMessages([{ rol: 'assistant', contenido: data.welcome || welcome, created_at: new Date().toISOString() }])
    } catch (e) {
      setError(e?.response?.data?.message || 'No se pudo iniciar el asistente.')
    } finally {
      setBooting(false)
    }
  }

  const send = async (value = input) => {
    const text = String(value || '').trim()
    if (!text || loading) return
    setInput('')
    setError('')
    const optimistic = { rol: 'user', contenido: text, created_at: new Date().toISOString() }
    setMessages(prev => [...prev, optimistic])
    setLoading(true)
    try {
      const { data } = await chatApi.send(text, conversationId)
      setConversationId(data.conversation_id)
      setMessages(prev => [...prev, { rol: 'assistant', contenido: data.reply, intencion: data.intent, created_at: new Date().toISOString() }])
    } catch (e) {
      const msg = e?.response?.data?.message || 'El asistente no pudo responder en este momento.'
      setError(msg)
      setMessages(prev => [...prev, { rol: 'assistant', contenido: msg, created_at: new Date().toISOString() }])
    } finally {
      setLoading(false)
    }
  }

  if (!user || !enabled) return null

  if (!open) {
    return (
      <button onClick={openChat} className="fixed bottom-5 right-5 z-50 flex items-center gap-3 rounded-2xl bg-navy-900 px-4 py-3 text-white shadow-2xl shadow-navy-900/30 transition hover:-translate-y-0.5 hover:bg-navy-800">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-cyan-400 text-navy-950"><MessageCircle size={20}/></span>
        <span className="hidden text-left sm:block"><span className="block text-xs font-black">Asistente LAMB</span><span className="block text-[10px] text-white/60">Consultas del sistema</span></span>
      </button>
    )
  }

  return (
    <div className={`fixed bottom-5 right-5 z-50 w-[min(390px,calc(100vw-28px))] overflow-hidden rounded-3xl border border-slate-200 bg-slate-50 shadow-2xl transition-all ${minimized ? 'h-[76px]' : 'h-[620px] max-h-[calc(100vh-40px)]'}`}>
      <div className="flex items-center justify-between bg-navy-900 px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 p-1">
            <img src={lambLogo} alt="LAMB" className="max-h-full max-w-full object-contain" />
          </div>
          <div>
            <p className="text-sm font-black leading-none">Asistente LAMB</p>
            <p className="mt-1 flex items-center gap-1 text-[10px] font-semibold text-cyan-200"><Bot size={12}/> Trámites, pagos y requisitos</p>
          </div>
        </div>
        <div className="flex gap-1">
          <button onClick={() => setMinimized(!minimized)} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"><Minimize2 size={16}/></button>
          <button onClick={() => setOpen(false)} className="rounded-lg p-2 text-white/60 hover:bg-white/10 hover:text-white"><X size={16}/></button>
        </div>
      </div>

      {!minimized && (
        <>
          <div className="h-[420px] space-y-3 overflow-y-auto px-4 py-4">
            {booting && <div className="flex justify-center py-10"><Loader2 className="animate-spin text-cyan-500"/></div>}
            {messages.map((m, idx) => <ChatBubble key={m.id || idx} m={m}/>) }
            {loading && <div className="flex justify-start"><div className="rounded-2xl bg-white px-3.5 py-2.5 text-sm text-slate-500 shadow-sm"><Loader2 className="inline animate-spin" size={15}/> Consultando contexto...</div></div>}
            {error && <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-2 text-xs text-amber-700"><AlertTriangle size={14}/> {error}</div>}
            <div ref={bottomRef}/>
          </div>

          <div className="border-t border-slate-200 bg-white px-3 py-3">
            <div className="mb-2 flex gap-1.5 overflow-x-auto pb-1">
              {QUICK.map(q => <button key={q} onClick={() => send(q)} className="whitespace-nowrap rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600 hover:bg-cyan-50 hover:text-cyan-700">{q}</button>)}
            </div>
            <div className="flex items-end gap-2">
              <textarea value={input} onChange={e=>setInput(e.target.value)} onKeyDown={e=>{ if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()} }} placeholder="Escribe tu consulta..." className="max-h-28 min-h-11 flex-1 resize-none rounded-2xl border border-slate-200 px-3 py-2.5 text-sm outline-none focus:border-cyan-400 focus:ring-4 focus:ring-cyan-100" />
              <button onClick={() => send()} disabled={!input.trim() || loading} className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-500 text-white shadow-cyan transition hover:bg-cyan-600 disabled:opacity-50"><SendHorizonal size={18}/></button>
            </div>
          </div>
        </>
      )}
    </div>
  )
}
