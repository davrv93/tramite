# Implementación funcional agregada

## Adjuntos reales
- El formulario de nueva solicitud ahora exige archivos manuales obligatorios.
- Los archivos se convierten a base64 en el frontend y se envían a `POST /api/uploads`.
- El backend guarda en MinIO cuando `STORAGE_PROVIDER=minio`; si MinIO no responde, usa `/data/uploads`.
- Los adjuntos pueden abrirse desde el detalle con `GET /api/adjuntos/:id/download`.

## Validación de requisitos
- Nueva tabla `solicitud_requisitos` para no romper el esquema original de `requisitos`.
- Los requisitos automáticos se validan como simulación institucional en backend sin modificar tablas académicas externas.
- Los requisitos manuales quedan como `adjuntado` al subir archivo y pueden ser aprobados, observados o rechazados por admin/secretaría.

## Consejo, VB y firmas
- Nueva tabla `solicitud_etapas` por solicitud, derivada de `rutas_aprobacion` y `etapas_ruta`.
- Para bachiller, licenciatura y diplomas se agregan etapas de Consejo de Facultad, Consejo Universitario, VB Secretaría General, Firma Decanato y Firma Rectorado.
- Nueva tabla `firmas_config` administrable desde `Admin > Configuración`.
- Nueva tabla `firmas_solicitud` con código de verificación por firma/VB.

## Auditoría
- Nueva tabla `auditoria_eventos`.
- Registra creación de solicitudes, adjuntos, validación de requisitos, avance de etapas, firmas y eliminaciones.

## Rutas admin nuevas
- `/admin/configuracion`
- `/admin/auditoria`

## Puertos
- Frontend: `39580`
- Backend: `39581`
- MinIO API: `39582`
- MinIO Console: `39583`

## v4 - Chatbot de consultas

Se agregó un asistente flotante de consultas para usuarios autenticados. El chatbot usa el contexto operativo de la aplicación desde SQLite: solicitudes, documentos, categorías, requisitos, pagos, adjuntos, etapas de aprobación, firmas/VB y auditoría de configuración.

### Funciones implementadas

- Widget flotante `Asistente LAMB` en portal alumno y panel administrativo.
- Historial persistente en BD mediante `chat_conversaciones` y `chat_mensajes`.
- Endpoint `GET /api/chat/status` para consultar si está habilitado.
- Endpoint `GET /api/chat/history` para recuperar historial de conversación.
- Endpoint `POST /api/chat/message` para responder consultas usando contexto de la app.
- Configuración desde `Admin > Configuración` para habilitar/deshabilitar el chatbot y editar el mensaje inicial.
- Parámetros persistentes en `sistema_config`: `chatbot_enabled` y `chatbot_welcome`.
- Auditoría de consultas mediante `auditoria_eventos` con acción `consulta_chatbot`.

### Consultas soportadas

- Estado de mis solicitudes.
- Detalle por código de solicitud.
- Requisitos por tipo de trámite.
- Pagos pendientes.
- Cómo adjuntar archivos.
- Flujo de VB, firmas y aprobación de consejo.
- Catálogo de servicios activos.
- Indicadores de bandeja para usuarios administrativos.

### Control administrativo

Ruta: `Admin > Configuración > Chatbot de consultas`.

Cuando se deshabilita, el widget desaparece para alumnos, secretaría y administradores, y el API responde con bloqueo temporal.
