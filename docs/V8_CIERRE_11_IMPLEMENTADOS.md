# Lamb Trámites — v8 cierre funcional

Esta versión implementa los 11 pendientes priorizados, dejando el chatbot sin cambios funcionales.

## Cambios incluidos

1. **Boleta de pago en nueva solicitud**
   - La boleta subida en el wizard ahora se guarda como adjunto de categoría `pago`.
   - Aparece correctamente en `/pagos` para validación.

2. **Adjuntos seed sin enlaces rotos**
   - Los adjuntos precargados con rutas `/uploads/...` se normalizan al iniciar el backend.
   - Si el archivo físico no existe, se crea un PDF demo válido en el volumen persistente.

3. **Plantillas seed funcionales**
   - Las plantillas iniciales ahora reciben contenido editable por defecto.
   - Ver/descargar ya no depende de archivos inexistentes.

4. **Documentos finales en PDF**
   - La generación de documento final ahora produce PDF simple válido.
   - Incluye datos del trámite, estudiante, flujo, actas, acuerdos, VB, firmas y códigos de verificación.

5. **Consejo y firmas con formularios formales**
   - Se reemplazan los `prompt()` por modales formales.
   - Consejo registra número de acta, fecha de sesión, acuerdo y observación.
   - Firma/VB permite seleccionar firmante configurado y guarda código de verificación.

6. **Botones muertos corregidos**
   - Navbar: Mi perfil y Configuración navegan a páginas reales.
   - Portal alumno: Ayuda y Configuración ya no redirigen a pantallas incorrectas.
   - Dashboard: enlaces de ayuda llevan a página de ayuda.
   - Detalle solicitud: botón Ayuda abre modal funcional.

7. **Descarga pública segura**
   - Se agregan botones para copiar enlace temporal en adjuntos, comprobantes, archivos de catálogo, plantillas y documentos emitidos.
   - Los enlaces usan `/api/public/download/:token` y expiran.

8. **Roles especializados**
   - Se soportan roles: `admin`, `secretaria`, `secretaria_general`, `finanzas`, `registro_academico`, `consejo_facultad`, `consejo_universitario`, `rectorado`, `estudiante`.
   - La gestión de usuarios muestra roles especializados.
   - Usuarios seed adicionales usan contraseña `sec123`.

9. **Rutas de aprobación versionadas**
   - Si una ruta ya está usada por solicitudes, al editar/agregar/quitar etapas se crea una nueva versión.
   - Las solicitudes existentes conservan su snapshot anterior para no romper historial.

10. **Borrados seguros**
   - `solicitudes` e `instituciones` ahora se desactivan lógicamente.
   - No se elimina trazabilidad ni historial.

11. **Recuperación de contraseña**
   - El login implementa recuperación demo: genera token y permite cambiar contraseña.
   - En producción el token debe enviarse por correo institucional.

## Despliegue EC2

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v8_cierre_11.zip -d lamb_tramites_v8
cd lamb_tramites_v8
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

## Puertos

- Frontend: `39580`
- Backend API: `39581`
- MinIO API: `39582`
- MinIO Console: `39583`

## Nota

No se incluye `frontend/package-lock.json` ni `frontend/node_modules`. El frontend está precompilado en `frontend/dist`, por lo que EC2 no ejecuta `npm ci` del frontend.
