# Ruta secreta de disponibilidad

Se agregó una ruta no publicada en menús para habilitar o inhabilitar el acceso general al sistema.

## Ruta frontend

```txt
/lamb-control-2026
```

En EC2:

```txt
http://18.223.188.232:39580/lamb-control-2026
```

## Clave secreta

La clave se configura con la variable de entorno:

```txt
SECRET_SYSTEM_KEY=LAMB-2026-CONTROL
```

Puedes cambiarla antes de desplegar:

```bash
SECRET_SYSTEM_KEY='TU_CLAVE_SEGURA' bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

## Persistencia en BD

El estado se guarda en `sistema_config`:

- `system_enabled=1`: sistema habilitado.
- `system_enabled=0`: sistema inhabilitado.
- `system_disabled_message`: mensaje visible en login.

## API agregada

- `GET /api/system/status`: estado público para el login.
- `GET /api/secret/system/status?secret=...`: consulta protegida por clave.
- `POST /api/secret/system/toggle`: cambia el estado protegido por clave.

Cuando el sistema está inhabilitado, `/api/auth/login` responde `423` y bloquea nuevos inicios de sesión.
