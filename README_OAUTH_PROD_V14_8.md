# Despliegue rápido v14.8

```bash
cd ~/Downloads
unzip lamb_tramites_upeu_ec2_ready_v14_8_oauth_prod_validado.zip -d lamb_v14_8
cd lamb_v14_8
PEM=$HOME/Downloads/cur.pem bash scripts/deploy_ec2_oauth_password_upeu_prod.sh 18.223.188.232 ubuntu
```

URL:

```txt
http://18.223.188.232:39580
```

Login: usuario OAuth UPeU + contraseña.

Validar:

```bash
ssh -i ~/Downloads/cur.pem ubuntu@18.223.188.232
cd ~/apps/lamb-tramites
docker compose ps
curl http://localhost:39580/api/health
USERNAME=davidroncal PASSWORD='CAMBIAR' bash scripts/test_oauth_password_config.sh
```

## Hotfix V14.8.1

Si el login respondía `Credenciales incorrectas`, normalmente no estaba usando OAuth de forma efectiva sino fallback local. En v14.8.1 Docker Compose pasa explícitamente `AUTH_LOCAL_FALLBACK=0` y las variables del Password Grant al contenedor backend.
