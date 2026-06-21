# v14.8.3 - Hotfix OAuth + estudiantes

## Problema corregido

Después de validar correctamente el OAuth institucional, el backend podía caerse al crear o actualizar el alumno local asociado al usuario externo con el error:

```txt
SqliteError: no such column: updated_at
```

Esto ocurría porque algunas bases persistentes venían de versiones anteriores donde la tabla `estudiantes` no tenía columnas `created_at` y `updated_at`, pero el flujo OAuth nuevo actualiza `estudiantes.updated_at` al registrar/sincronizar al usuario externo.

## Corrección aplicada

- Se agregaron migraciones defensivas para `estudiantes.created_at` y `estudiantes.updated_at`.
- La definición base de `estudiantes` ahora incluye columnas de integración académica:
  - `username_academico`
  - `id_persona`
  - `id_plan_programa`
  - `created_at`
  - `updated_at`
- El login OAuth puede crear/actualizar el usuario local y el estudiante espejo sin romper bases antiguas.
- La sincronización académica al login puede registrar cursos y espejos académicos después del login.

## Comando de despliegue

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v14_8_3_hotfix_oauth_estudiantes.zip -d lamb_v14_8_3
cd lamb_v14_8_3
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2_oauth_password_upeu_prod.sh 18.223.188.232 ubuntu
```

## Verificación rápida en EC2

```bash
cd ~/apps/lamb-tramites

docker compose ps
curl http://localhost:39580/api/health

docker compose exec -T backend node <<'NODE'
const Database = require('better-sqlite3')
const db = new Database(process.env.DB_PATH || '/data/lamb_tramites.sqlite')
console.table(db.prepare('PRAGMA table_info(estudiantes)').all().map(c => ({ name: c.name, type: c.type })))
NODE
```

Debe aparecer `updated_at` en la tabla `estudiantes`.
