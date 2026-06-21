# Catálogo funcional v5

Esta versión corrige la pantalla `/admin/catalogo` para que los botones visibles ejecuten operaciones reales contra el backend y la base de datos.

## Implementado

- CRUD de categorías.
- CRUD de documentos/servicios por categoría.
- CRUD de requisitos por documento.
- CRUD de rutas de aprobación.
- CRUD de etapas de ruta.
- Subida de archivos para categoría, documento, requisito o ruta.
- Visualización y descarga de archivos desde el catálogo.
- Tabla `catalogo_archivos` persistente en SQLite.
- Almacenamiento por MinIO cuando está disponible.
- Fallback local persistente en `/data/uploads` si MinIO no responde.
- El frontend queda precompilado en `frontend/dist`.
- No se incluye `frontend/package-lock.json`.
- El script de despliegue usa por defecto `SKIP_LOCAL_FRONTEND_BUILD=1`, por lo que no ejecuta `npm ci` ni `npm install` del frontend.

## Puertos

- Frontend: `39580`
- Backend API: `39581`
- MinIO API: `39582`
- MinIO Console: `39583`

## MinIO

Credenciales por defecto:

```txt
lambadmin / lambadmin123
```

Consola:

```txt
http://18.223.188.232:39583
```

## Despliegue

Desde macOS:

```bash
unzip lamb_tramites_upeu_ec2_ready_v5_catalogo_minio.zip -d lamb_tramites_v5
cd lamb_tramites_v5
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

El script conserva volúmenes persistentes porque usa `docker compose down --remove-orphans`, no usa `down -v`.

## Validación rápida en EC2

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
cd ~/apps/lamb-tramites
docker compose ps
curl http://localhost:39581/api/health
curl -I http://localhost:39580
```
