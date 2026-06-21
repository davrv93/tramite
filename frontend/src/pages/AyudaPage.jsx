import { HelpCircle, FileText, CreditCard, Paperclip, ShieldCheck } from 'lucide-react'

export default function AyudaPage() {
  const blocks = [
    { icon:<FileText size={18}/>, title:'Solicitudes', text:'Crea trámites desde Nueva solicitud, adjunta requisitos y revisa el avance en Mis solicitudes.' },
    { icon:<Paperclip size={18}/>, title:'Adjuntos y subsanación', text:'Si un requisito fue observado, abre el detalle del trámite y adjunta un nuevo archivo o comentario de subsanación.' },
    { icon:<CreditCard size={18}/>, title:'Pagos', text:'Los trámites con costo aparecen en Pagos. Puedes subir comprobantes y Finanzas los valida desde el panel operativo.' },
    { icon:<ShieldCheck size={18}/>, title:'VB, consejo y firmas', text:'Los trámites especiales pasan por validación, VB, consejos y firmas configurables por el administrador.' },
  ]
  return <div className="page animate-fade"><div className="card flex items-center gap-3"><div className="w-10 h-10 rounded-xl bg-gold-500 text-white flex items-center justify-center"><HelpCircle size={18}/></div><div><h2 className="font-bold text-gray-800">Ayuda y soporte</h2><p className="text-xs text-gray-400">Guía rápida del Sistema de tramites Lamb</p></div></div><div className="grid grid-cols-1 md:grid-cols-2 gap-4">{blocks.map(b=><div key={b.title} className="card"><div className="w-10 h-10 rounded-xl bg-cyan-50 text-cyan-600 flex items-center justify-center mb-3">{b.icon}</div><h3 className="font-black text-gray-800">{b.title}</h3><p className="text-sm text-gray-500 mt-2 leading-relaxed">{b.text}</p></div>)}</div><div className="card bg-navy-950 text-white"><h3 className="font-black">Soporte institucional</h3><p className="text-sm text-white/70 mt-2">Para incidencias técnicas o dudas de flujo, contacta a Mesa de Partes / Secretaría General. En esta versión el botón de soporte abre esta guía funcional.</p></div></div>
}
