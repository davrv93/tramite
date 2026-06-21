# LAMB Tramites v14.3 - Paquete de migracion y manual

Este paquete contiene la version v14.2 con documentacion adicional de migracion y operacion.

## Documentos incluidos

- `docs/PLAN_MIGRACION_POSTGRES_OAUTH_SYNC.md`: plan tecnico de migracion a PostgreSQL, sincronizacion academica y autenticacion configurable.
- `docs/COMANDOS_SUGERIDOS_EC2.md`: comandos sugeridos para EC2, PostgreSQL, MinIO, backups y verificacion.
- `docs/MANUAL_USUARIO_FINAL_LAMB_TRAMITES.pdf`: manual no tecnico para usuarios finales.
- `docs/manual/MANUAL_USUARIO_FINAL_LAMB_TRAMITES.md`: fuente editable del manual de usuario.

## Scripts nuevos o reforzados

- `scripts/seed_courses_all_students.sh`: crea cursos demo para todos los alumnos y sincroniza hacia PostgreSQL cuando corresponde.
- `scripts/verificar_migracion_postgres.sh`: valida contenedores, health, tablas academicas y solicitudes en PostgreSQL.

## Despliegue recomendado

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v14_3_migracion_manual.zip -d lamb_tramites_v14_3
cd lamb_tramites_v14_3
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

## Validacion rapida

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
cd ~/apps/lamb-tramites
bash scripts/verificar_migracion_postgres.sh
bash scripts/seed_courses_all_students.sh
```

