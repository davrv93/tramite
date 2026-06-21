# V13 - Sincronizacion academica por API o tablas espejo

## Objetivo

Esta version agrega un integrador academico configurable para retiros definitivos, temporales y de asignatura.

El flujo queda asi:

1. El alumno inicia sesion.
2. Si `academic_sync_on_login=1`, el backend sincroniza sus datos academicos.
3. Si `academic_sync_source=api`, lee la API configurada.
4. Si la API falla o no existe, usa las tablas espejo locales y siembra cursos demo sincronizables.
5. En retiro de asignatura, el alumno selecciona cursos activos desde `acad_curso_alumno` local.
6. Director de Escuela aprueba o rechaza.
7. Secretaria General procesa.
8. El sistema actualiza primero las tablas espejo locales.
9. Luego crea un job en `oracle_sync_jobs` con payload y SQL preview para Oracle.
10. Si hay API de sincronizacion configurada, intenta empujar el retiro al sistema academico.
11. Si no hay API, el job queda como `pendiente_servicio` para despacho posterior.

## Tablas espejo incluidas

- `acad_programa_estudio`
- `acad_plan_programa`
- `acad_curso`
- `acad_curso_detalle`
- `acad_plan_curso`
- `acad_carga_curso`
- `persona`
- `persona_natural`
- `persona_natural_alumno`
- `acad_curso_alumno`
- `solicitud_cursos_retiro`
- `oracle_sync_jobs`
- `academic_sync_runs`

Estas tablas no reemplazan a Oracle; son espejo/staging para demo, auditoria y sincronizacion desacoplada.

## Configuracion desde UI

Ruta:

```txt
Admin > Configuracion > Sincronizacion academica
```

Campos principales:

```txt
academic_sync_enabled
academic_sync_source              local | api | disabled
academic_sync_on_login
academic_sync_fallback_local
academic_sync_push_on_withdrawal
academic_api_base_url
academic_api_token
academic_api_student_endpoint
academic_api_courses_endpoint
academic_api_withdrawal_endpoint
academic_api_timeout_ms
```

Variables disponibles en endpoints:

```txt
{codigo}
{dni}
{id_persona}
{estudiante_id}
```

Ejemplo:

```txt
Base URL: https://academico.midominio.edu.pe/api
Cursos:   /students/{codigo}/courses
Retiro:   /withdrawals/sync
```

## Formato flexible esperado para cursos

La API puede devolver cualquiera de estas formas:

```json
[
  { "id_curso_alumno": 123, "codigo": "MAT101", "nombre": "Calculo I", "creditos": 4 }
]
```

```json
{ "courses": [ ... ] }
```

```json
{ "data": { "cursos": [ ... ] } }
```

Campos reconocidos por curso:

```txt
id_curso_alumno / ID_CURSO_ALUMNO
id_persona / ID_PERSONA
id_plan_programa / ID_PLAN_PROGRAMA
id_carga_curso / ID_CARGA_CURSO
id_curso_detalle / ID_CURSO_DETALLE
id_plan_curso / ID_PLAN_CURSO
codigo / CODIGO / curso_codigo
nombre / NOMBRE / curso_nombre
credito / creditos / CREDITO
estado / ESTADO
grupo / GRUPO
```

## Servicio worker en EC2

Para despachar jobs pendientes:

```bash
cd ~/apps/lamb-tramites
bash scripts/academic_sync_worker.sh
```

Para instalar cron cada 5 minutos:

```bash
cd ~/apps/lamb-tramites
bash scripts/install_academic_sync_cron.sh
```

El worker llama:

```txt
POST /api/academic-sync/dispatch-pending
```

usando `SECRET_SYSTEM_KEY` desde `.env`.

## Seguridad

- La API externa puede usar Bearer Token.
- El token se guarda como configuracion del sistema.
- En la UI se muestra enmascarado.
- La sincronizacion interna por cron usa `SECRET_SYSTEM_KEY`.

## Estados de sync

En `solicitudes.sync_estado`:

```txt
local_actualizado
pendiente_servicio
sincronizado_externo
error_sync
```

En `oracle_sync_jobs.estado`:

```txt
pendiente
pendiente_servicio
sincronizado
error
```
