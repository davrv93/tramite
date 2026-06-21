# V14.1 - Proxy API same-origin y compatibilidad de puertos

Esta version corrige el problema en el que el navegador intentaba llamar el API por un puerto anterior o por un puerto explicito.

## Regla principal

El frontend debe llamar siempre:

```txt
/api/...
```

No debe llamar directamente:

```txt
http://IP:39580/api/...
http://IP:39581/api/...
http://IP:48792/api/...
```

Nginx dentro del contenedor `frontend` recibe `/api/*` y lo proxya internamente a:

```txt
http://backend:8000/api/*
```

## Puertos publicados

- Frontend principal: `48791`
- API principal/debug: `48792`
- Frontend compatibilidad: `39580`
- API compatibilidad/debug: `39581`
- MinIO API: `48793`
- MinIO consola: `48794`
- PostgreSQL: `48795`

El puerto `39580` queda como alias para evitar errores si el navegador o alguna version anterior del frontend queda cacheada.

## Recomendacion

Usar preferentemente:

```txt
http://18.223.188.232:48791
```

Pero tambien respondera:

```txt
http://18.223.188.232:39580
```

Ambos puertos sirven la misma web y ambos proxyan `/api` al backend.
