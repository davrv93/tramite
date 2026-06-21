# Auditoría rápida contra prototipos

Se revisaron los prototipos PDF principales del paquete: dashboard, bandeja, catálogo, nueva solicitud, mis solicitudes, pagos, plantillas, instituciones y flujos de agregar/editar/eliminar.

## Paleta detectada en prototipos

- Azul institucional profundo: alrededor de `#003a6b`, `#002d57`, `#00224a`.
- Cian/turquesa de acción: alrededor de `#00b8b0` y variantes `#009991`.
- Dorado/ayuda/énfasis: alrededor de `#f5a400`.
- Fondo general: gris claro azulado `#eef3f9` / `#f0f3f9`.
- Cards: blanco, bordes suaves y sombras discretas.

## Ajustes aplicados

- `tailwind.config.js` fue normalizado con paletas `primary`, `navy`, `cyan/teal` y `gold`.
- `index.css` ajusta body, sidebar, cards, botones, badges, tablas, stepper y hero banner.
- El layout mantiene el patrón visual de los prototipos: barra superior azul, sidebar azul profundo, acento dorado para ayuda, cards blancas y tablas compactas.
- Se corrigieron puntos de UX: rutas muertas de pagos, persistencia de sesión, API same-origin, notificaciones por usuario y creación de múltiples solicitudes cuando se seleccionan varios documentos.

## Brechas conscientes

- Los prototipos incluyen algunos módulos pendientes/placeholder como auditoría avanzada, reportes descargables, validación real de archivos y pago real. Se dejó UI funcional o estructura preparada, pero no se integró pasarela de pago ni almacenamiento binario real de archivos.
- Los adjuntos se registran como metadatos de archivo en seed/API; no se implementó subida multipart física porque el prototipo entregado no trae backend de archivos.
