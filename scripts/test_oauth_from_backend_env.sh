#!/usr/bin/env bash
set -euo pipefail

# Uso:
#   OAUTH_TEST_USERNAME=usuario OAUTH_TEST_PASSWORD='clave' bash scripts/test_oauth_from_backend_env.sh

cd "${APP_DIR:-/home/ubuntu/apps/lamb-tramites}"
: "${OAUTH_TEST_USERNAME:?Falta OAUTH_TEST_USERNAME}"
: "${OAUTH_TEST_PASSWORD:?Falta OAUTH_TEST_PASSWORD}"

docker compose exec -T backend node <<'NODE'
const username = process.env.OAUTH_TEST_USERNAME
const password = process.env.OAUTH_TEST_PASSWORD
function envTrim(name, fallback='') { const v = process.env[name]; return v == null ? fallback : String(v).trim() }
const tokenUrl = envTrim('OAUTH2_TOKEN_URL', `${envTrim('OAUTH2_BASE_URL','https://oauth.upeu.edu.pe').replace(/\/+$/,'')}/oauth/token/`)
const clientId = envTrim('OAUTH2_CLIENT_ID')
const clientSecret = envTrim('OAUTH2_CLIENT_SECRET')
const authStyle = envTrim('OAUTH2_CLIENT_AUTH_STYLE','form').toLowerCase()
const grantType = envTrim('OAUTH2_PASSWORD_GRANT_TYPE','password')
if (!clientId || !clientSecret) { console.error('Falta client_id/client_secret en el contenedor backend'); process.exit(2) }
const form = new URLSearchParams()
form.set('grant_type', grantType)
form.set('username', username)
form.set('password', password)
if (authStyle !== 'basic') {
  form.set('client_id', clientId)
  form.set('client_secret', clientSecret)
}
const headers = { Accept:'application/json', 'Content-Type':'application/x-www-form-urlencoded' }
if (authStyle === 'basic') headers.Authorization = 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64')
console.log('token_url=', tokenUrl)
console.log('client_id=', clientId.slice(0,6) + '...')
console.log('auth_style=', authStyle)
fetch(tokenUrl, { method:'POST', headers, body: form }).then(async r => {
  const text = await r.text()
  console.log('status=', r.status)
  console.log(text)
  process.exit(r.ok ? 0 : 1)
}).catch(e => { console.error(e); process.exit(1) })
NODE
