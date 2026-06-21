# V10 - Plantillas PDF base reales en MinIO

Esta version corrige el problema de plantillas descargadas como PDF corrupto.

## Problema corregido

En versiones previas, algunas plantillas seed solo tenian contenido textual en BD. Al descargarlas, el navegador podia recibir texto plano con nombre de archivo `.pdf`, causando error de PDF corrupto.

## Implementacion

Se agregaron PDFs base reales en:

- `backend/seed/base_pdfs/plantilla_certificado_base.pdf`
- `backend/seed/base_pdfs/plantilla_constancia_base.pdf`
- `backend/seed/base_pdfs/plantilla_diploma_base.pdf`
- `backend/seed/base_pdfs/plantilla_record_base.pdf`
- `backend/seed/base_pdfs/plantilla_general_base.pdf`
- `backend/seed/base_pdfs/firma_demo_base.pdf`

Cada PDF contiene variables demostrativas como:

- `{{nombre_completo}}`
- `{{dni}}`
- `{{codigo_estudiante}}`
- `{{programa}}`
- `{{facultad}}`
- `{{codigo_solicitud}}`
- `{{codigo_verificacion}}`
- `{{firma_nombre}}`
- `{{firma_codigo}}`

## MinIO

Al iniciar el backend, se sincronizan las plantillas activas hacia MinIO cuando esta disponible.

- Bucket: `lamb-tramites`
- Prefijo de objetos: `plantillas/base/`
- Ejemplo: `plantillas/base/1-certificado_de_estudios.pdf`

Si MinIO aun no esta listo al primer intento, el backend reintenta despues de unos segundos. Si MinIO no responde, usa almacenamiento local persistente como fallback.

## Descarga y visor

Los endpoints ahora garantizan PDF real antes de responder:

- `GET /api/plantillas/:id/download`
- `GET /api/public/download/:token` cuando el token apunta a una plantilla

Ya no se devuelve texto plano como si fuera PDF.

## Nota de seguridad

Los PDFs base son demostrativos y estan marcados como:

`DEMO / SIN VALIDEZ LEGAL`

No representan firma real ni sustituyen documentos oficiales.
