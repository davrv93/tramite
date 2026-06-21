# Frontend precompilado para EC2

Este proyecto esta preparado para que EC2 NO ejecute `npm ci` en el frontend.

- `frontend/Dockerfile`: sirve `frontend/dist` con Nginx. No instala dependencias.
- `frontend/Dockerfile.build`: fallback para construir desde codigo fuente dentro de Docker.
- `scripts/deploy_ec2.sh`: intenta compilar `frontend/dist` localmente si hay Node/npm; si no hay Node, usa el `dist` incluido en el ZIP.

Si deseas reconstruir el frontend dentro del servidor, cambia temporalmente `docker-compose.yml` para usar `Dockerfile.build`, pero para EC2 se recomienda mantener el modo precompilado.
