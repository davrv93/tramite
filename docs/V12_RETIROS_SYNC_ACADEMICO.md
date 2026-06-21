# V12 - Retiros académicos y sincronización académica

## Implementado

### Solicitud por estudiante autenticado
- Si el usuario autenticado tiene rol `estudiante`, el wizard de nueva solicitud usa automáticamente su ficha y su `codigo_estudiante`.
- Ya no se solicita buscar por código para iniciar una solicitud propia.
- El buscador queda disponible solo para personal administrativo/staff.

### Motor de variables visible
- Los documentos finales siguen usando variables como `{{nombre_completo}}`, `{{codigo_estudiante}}`, `{{programa}}`, `{{facultad}}`, `{{codigo_solicitud}}`, `{{codigo_verificacion}}`.
- Se agregaron variables para retiros:
  - `{{tipo_retiro}}`
  - `{{motivo_retiro}}`
  - `{{cursos_retiro}}`
  - `{{cursos_retiro_detalle}}`
  - `{{estado_sincronizacion}}`

### Nuevos trámites
- Retiro definitivo (`RET-DEF`).
- Retiro temporal (`RET-TEMP`).
- Retiro de asignatura (`RET-ASIG`).

### Selección de cursos
- Para Retiro de asignatura aparece el requisito funcional `Selección de cursos`.
- El sistema lista los cursos activos del alumno autenticado desde la tabla espejo `acad_curso_alumno`.
- El alumno selecciona los cursos de los que desea retirarse.
- Para retiro definitivo/temporal se consideran todos los cursos activos del alumno.

### Ruta de retiro
Flujo creado automáticamente:
1. Recepción.
2. Revisión Director de Escuela.
3. Procesamiento Secretaría General.
4. Actualización académica y cierre.

### Roles
- Se agregó rol `director_escuela`.
- Usuario demo:
  - `director.escuela@upeu.edu.pe`
  - contraseña `sec123`

### Tablas espejo académicas
Se agregaron tablas locales espejo para demostrar integración con Oracle sin tocar el esquema real:
- `acad_programa_estudio`
- `acad_plan_programa`
- `acad_curso`
- `acad_curso_detalle`
- `acad_plan_curso`
- `acad_carga_curso`
- `persona`
- `persona_natural`
- `acad_curso_alumno`

También:
- `solicitud_cursos_retiro`
- `oracle_sync_jobs`

### Sincronización al ejecutar solicitudes
Cuando Secretaría General procesa un retiro:
- Se actualiza `acad_curso_alumno.estado` en la tabla espejo:
  - `RD`: retiro definitivo.
  - `RT`: retiro temporal.
  - `RA`: retiro de asignatura.
- Se registra `fecha_fin_curso`.
- Se marca `solicitud_retiro_id`.
- Se genera un job en `oracle_sync_jobs` con `payload_json` y `sql_preview` equivalente para Oracle `DAVID.ACAD_CURSO_ALUMNO`.

> Nota: esta v12 no escribe directamente en Oracle. Deja la capa preparada y trazable para conectar el driver real Oracle después, sin romper demo ni datos locales.
