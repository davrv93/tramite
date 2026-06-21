# V11 Cierre operativo LAMB Trámites

Esta versión toma como base la v10 y agrega cierres funcionales orientados a una demo institucional más sólida y una operación mínima en EC2.

## 1. Eliminación de `prompt()`

Se reemplazaron los cuadros nativos `window.prompt()` por modales internos en frontend para acciones críticas:

- Observación / rechazo de pagos.
- Observación / rechazo de requisitos.
- Acciones administrativas que requerían comentarios.

Esto evita experiencias poco profesionales y mantiene consistencia visual con el sistema.

## 2. Firma/VB visual demo

Se amplió la configuración de firmantes para permitir:

- Subir imagen de firma demo.
- Subir imagen de sello demo.
- Asociar firma y sello al firmante.
- Visualizar firma/sello en `Admin > Configuración`.
- Insertar firma/sello en el PDF final cuando existen.

Todas las firmas/sellos demo se presentan bajo la condición:

```txt
DEMO / SIN VALIDEZ LEGAL
```

No se pretende suplantar firmas reales. La funcionalidad demuestra la capacidad técnica del sistema para manejar firmas visuales, sellos, VB y trazabilidad documental.

## 3. Permisos finos por rol

Se reforzó la autorización backend por capacidades.

Roles principales:

- `admin`: configuración global.
- `finanzas`: validación y observación de pagos.
- `registro_academico`: validación académica de requisitos.
- `secretaria_general`: VB, emisión, plantillas y reportes generales.
- `consejo_facultad`: aprobación de etapas del Consejo de Facultad.
- `consejo_universitario`: aprobación de etapas del Consejo Universitario.
- `rectorado`: firma / validación final.
- `estudiante`: creación y seguimiento de solicitudes propias.

Aunque el frontend puede mostrar algunas vistas administrativas, el backend ya bloquea acciones fuera del rol autorizado.

## 4. Reportes y exportaciones

Se agregaron endpoints de reportes con filtros por fecha, estado, documento, estudiante y responsable:

- `GET /api/reportes/solicitudes.xls`
- `GET /api/reportes/pagos.xls`
- `GET /api/reportes/auditoria.xls`
- `GET /api/reportes/tramites.pdf`

Los Excel se generan como SpreadsheetML compatible con Excel/LibreOffice. El PDF de trámites se genera en backend.

En frontend se agregaron accesos de exportación en:

- Bandeja administrativa.
- Pagos.
- Auditoría.

## 5. Recuperación de contraseña con correo

El flujo de recuperación ahora soporta SMTP real.

Variables:

```env
SMTP_HOST=
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=
SMTP_PASS=
SMTP_FROM=Sistema LAMB <no-reply@lamb.edu.pe>
RECOVERY_EXPOSE_TOKEN=0
```

Si SMTP está configurado, el sistema envía el enlace de recuperación por correo. Si no está configurado, mantiene un modo demo controlado para mostrar el token/enlace.

## 6. Sesión reforzada

Se reemplazó el token simple por un token firmado tipo JWT usando HMAC-SHA256 sin dependencia externa.

Incluye:

- `JWT_SECRET` desde variable de entorno.
- Expiración de access token.
- Refresh token.
- Renovación automática desde frontend.
- Logout con revocación de `jti` en BD.
- Tabla `auth_revoked_tokens`.

Variables:

```env
JWT_SECRET=CAMBIA_ESTA_CLAVE_LARGA_EN_PRODUCCION
JWT_EXPIRES_SECONDS=28800
JWT_REFRESH_SECONDS=604800
```

## 7. Backups operativos

Se agregaron scripts:

```txt
scripts/backup_db.sh
scripts/restore_db.sh
scripts/backup_minio.sh
scripts/restore_minio.sh
scripts/install_backup_cron.sh
```

Uso recomendado en EC2:

```bash
cd ~/apps/lamb-tramites
bash scripts/install_backup_cron.sh
```

Backups por defecto:

```txt
/home/ubuntu/backups/lamb-tramites
```

Restauración ejemplo:

```bash
bash scripts/restore_db.sh /home/ubuntu/backups/lamb-tramites/db/lamb_tramites_db_YYYYmmdd_HHMMSS.sqlite.gz
bash scripts/restore_minio.sh /home/ubuntu/backups/lamb-tramites/minio/lamb_tramites_minio_YYYYmmdd_HHMMSS.tar.gz
```

## Despliegue EC2

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v11_cierre_operativo.zip -d lamb_tramites_v11
cd lamb_tramites_v11
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

No ejecutar:

```bash
docker compose down -v
```

porque elimina volúmenes persistentes de base de datos, MinIO y archivos.

