# V14.4 - Corrección global de modales y enlaces

## Problema corregido
En varias pantallas los modales podían abrirse demasiado abajo o quedar afectados por el contenedor con scroll de la página. También había casos donde el usuario navegaba desde el menú de usuario a rutas poco consistentes según su rol.

## Cambios aplicados

### 1. Modal global mediante portal
Los componentes `Modal` y `ConfirmModal` ahora se renderizan directamente en `document.body` usando React Portal. Esto evita que el modal dependa del scroll, `overflow`, `transform` o altura del contenedor donde fue invocado.

Archivos modificados:

- `frontend/src/components/UI.jsx`
- `frontend/src/index.css`

### 2. Bloqueo de scroll de fondo
Cuando un modal está abierto:

- se bloquea el scroll del body;
- se controla `overscroll-behavior`;
- se permite cerrar con `Escape`;
- el contenido interno del modal conserva scroll propio.

### 3. Visor de documentos corregido
El visor de documentos también usa portal y ya no queda anclado a posiciones extrañas de la pantalla.

Archivo modificado:

- `frontend/src/components/DocumentViewer.jsx`

### 4. Navegación de configuración según rol
El menú de usuario ahora envía a los roles administrativos hacia `/admin/configuracion`, no solo a `admin` o `secretaria_general`.

Archivo modificado:

- `frontend/src/components/Navbar.jsx`

### 5. Build listo para EC2
Se regeneró `frontend/dist` con `VITE_API_URL=/api` para conservar proxy same-origin por Nginx.

No se incluye `frontend/package-lock.json` ni `frontend/node_modules`.

## Validación sugerida en EC2

```bash
cd ~/apps/lamb-tramites
docker compose down --remove-orphans
docker compose up -d --build
docker compose ps
curl http://localhost:39580/api/health
```

Luego probar visualmente:

- `/admin/catalogo` → Nuevo/Editar/Subir archivo.
- `/admin/solicitudes/:id` → Validar requisito, Consejo, Firma/VB, Ver documento.
- `/admin/configuracion` → Firmantes, Sync académico.
- `/admin/usuarios` → Editar usuario y reset de contraseña.
- `/pagos` → subir/validar/observar comprobante.

