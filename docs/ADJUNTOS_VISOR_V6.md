# V6 - Descarga autenticada y visor de documentos

## Problema corregido

En versiones previas, algunos botones de descarga abrían directamente rutas como:

- `/api/adjuntos/:id/download`
- `/api/catalogo/archivos/:id/download`

Al abrirse en una pestaña nueva, el navegador no enviaba el `Authorization: Bearer ...` del frontend, por eso el backend respondía:

```json
{ "message": "Sesión inválida o expirada" }
```

## Solución aplicada

El frontend ya no abre esas URLs protegidas directamente. Ahora descarga los archivos usando `axios` con `responseType: 'blob'`, por lo que el interceptor agrega automáticamente el token de sesión.

Se agregaron métodos:

- `catalogoApi.descargarArchivo(id)`
- `uploadsApi.descargar(id)`

## Visor de documentos

Se agregó el componente:

- `frontend/src/components/DocumentViewer.jsx`

El visor permite:

- Ver PDFs en un modal interno.
- Ver imágenes (`png`, `jpg`, `jpeg`, `webp`).
- Ver textos simples.
- Descargar archivos desde el mismo visor.
- Mostrar aviso cuando el tipo de archivo no tiene vista previa nativa del navegador.

## Pantallas actualizadas

- `/admin/catalogo`: archivos de categoría, documento, requisito y ruta ahora tienen botón **Ver** y botón **Descargar**.
- Detalle de solicitud: adjuntos de requisitos ahora tienen botón **Ver** y botón **Descargar**.

## Nota de despliegue

El ZIP no incluye `frontend/package-lock.json` y el frontend ya va precompilado en `frontend/dist`.
El Dockerfile productivo del frontend solo copia `dist` a Nginx; no ejecuta `npm ci` en EC2.
