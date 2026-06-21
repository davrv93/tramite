# V14.6.1 Hotfix de arranque backend

## Problema corregido
El backend fallaba al iniciar con:

```txt
ReferenceError: Cannot access 'now' before initialization
```

La causa era que `applyRuntimeIntegrationDefaults()` se ejecutaba durante el boot inicial antes de declararse `now()` y `setConfigValue()`.

## Correccion
Se movio la ejecucion de `applyRuntimeIntegrationDefaults()` para despues de declarar los helpers necesarios.

## Validacion
Se valido sintaxis con:

```bash
node --check backend/server.js
```

## Despliegue

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v14_6_1_hotfix_backend_boot.zip -d lamb_v14_6_1
cd lamb_v14_6_1
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2.sh 18.223.188.232 ubuntu
```

Luego validar:

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
cd ~/apps/lamb-tramites
docker compose ps
docker compose logs --tail=120 backend
curl http://localhost:39580/api/health
```
