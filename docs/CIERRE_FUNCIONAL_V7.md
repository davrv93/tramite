# Cierre funcional V7 — Lamb Trámites

Cambios incorporados:

- Pagos: carga de comprobante, visor/descarga, validación, observación y rechazo por Finanzas.
- Plantillas: crear, editar, copiar, ver, descargar, contenido con variables y archivo base opcional.
- Documentos finales: generación HTML institucional por solicitud, registro persistente, visor, descarga y código de verificación.
- Adjuntos: comentarios con archivo, visor y descarga autenticada.
- Descarga segura: tokens temporales de descarga para adjuntos, catálogo, plantillas y documentos emitidos.
- Usuarios: edición real, activación/desactivación, reset de contraseña y creación de ficha de estudiante cuando corresponde.
- Bandeja admin: exportación CSV, ayuda conectada al asistente y avance rápido de etapa.
- Dashboard: leer todas las notificaciones y soporte conectado al asistente.
- Catálogo: categorías/documentos usan desactivación lógica para no romper relaciones históricas.

Notas:

- No se incluye `frontend/package-lock.json`.
- El frontend va precompilado en `frontend/dist` y se sirve con Nginx; no ejecuta `npm ci` en EC2.
- No usar `docker compose down -v` si se desea conservar BD, MinIO y uploads.
