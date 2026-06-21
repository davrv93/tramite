# V14.5 - Corrección de modales, acciones editar y nueva IP

## Objetivo
Corregir el problema donde los modales no abrían correctamente o aparecían fuera de la vista, afectando acciones como editar, crear, confirmar, ver documentos y formularios administrativos.

## Cambios aplicados

- Se restauraron estilos globales obligatorios para `modal-layer`, `modal-backdrop`, `modal-panel`, `modal-header` y `modal-body`.
- Los modales siguen usando `React Portal`, pero ahora cuentan con CSS fijo de overlay centrado.
- El fondo queda bloqueado al abrir un modal.
- Los formularios de editar/crear vuelven a mostrarse centrados.
- Los visores de documentos quedan sobre toda la app y no dependen del scroll de la página.
- Se actualizó la IP por defecto del despliegue a `18.223.188.232`.
- Se mantiene compatibilidad de puertos:
  - `39580` frontend compatible.
  - `48791` frontend alterno.
  - `/api` por proxy same-origin.

## Deploy sugerido

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v14_5_fix_modales_editar_ip.zip -d lamb_tramites_v14_5
cd lamb_tramites_v14_5
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

## Validación

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
cd ~/apps/lamb-tramites
docker compose ps
curl http://localhost:39580/api/health
curl http://localhost:48791/api/health
```

Probar en navegador:

- `http://18.223.188.232:39580/admin/catalogo`
- `http://18.223.188.232:39580/admin/configuracion`
- `http://18.223.188.232:39580/admin/usuarios`
- botones Nuevo, Editar, Eliminar, Ver documento y Confirmar.
