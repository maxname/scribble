#!/bin/sh
# Writes the SPA's runtime settings (src/config.ts) from the environment, so
# one image serves every environment. Unset variables are left out (the app
# falls back to its defaults); SCRIBBLE_API_URL="" means "this origin" (/api).
# Also writes the security headers nginx.conf includes, with a CSP that lets
# the page reach exactly these addresses. A bad address stops the container.
set -eu
mkdir -p /tmp/scribble

# `"key": "value"` for a set variable (JSON-escaped), nothing when unset.
entry() {
  key=$1
  var=$2
  eval "set_=\${$var+set}"
  [ "$set_" = set ] || return 0
  eval "value=\${$var}"
  escaped=$(printf '%s' "$value" | sed 's/\\/\\\\/g; s/"/\\"/g')
  printf '"%s": "%s", ' "$key" "$escaped"
}

{
  printf 'window.__SCRIBBLE_CONFIG__ = { '
  entry apiUrl SCRIBBLE_API_URL
  entry collabUrl SCRIBBLE_COLLAB_URL
  entry oidcAuthority SCRIBBLE_OIDC_AUTHORITY
  entry oidcClientId SCRIBBLE_OIDC_CLIENT_ID
  entry iconifyUrl SCRIBBLE_ICONIFY_URL
  printf '};\n'
} > /tmp/scribble/config.js
echo "scribble: wrote /tmp/scribble/config.js"

fail() {
  echo "scribble: $*" >&2
  exit 1
}

# " scheme://host[:port]" of an absolute URL, nothing for "" or a path (this
# origin; same-origin ws(s) is covered by 'self'). $1 = the variable's name,
# $2 = its value, $3 = the schemes it may use (an ERE). Only the strict origin
# is printed, so nothing else from the environment reaches the header.
origin() {
  problem="$1 must be a path on this origin or a ${3%s?}(s) URL, got \"$2\""
  case $2 in
    //*) fail "$problem" ;;
    *://*) ;;
    *) return 0 ;;
  esac
  found=$(printf '%s\n' "$2" | sed -nE "s,^(($3)://(\[[0-9A-Fa-f:.]+\]|[A-Za-z0-9.-]+)(:[0-9]+)?)([/?#].*)?\$,\1,p")
  [ -n "$found" ] || fail "$problem"
  printf ' %s' "$found"
}

# Unset variables take the app's defaults (src/config.ts).
api=$(origin SCRIBBLE_API_URL "${SCRIBBLE_API_URL-http://127.0.0.1:3000}" 'https?')
collab=$(origin SCRIBBLE_COLLAB_URL "${SCRIBBLE_COLLAB_URL-ws://127.0.0.1:1234}" 'wss?')
oidc=$(origin SCRIBBLE_OIDC_AUTHORITY \
  "${SCRIBBLE_OIDC_AUTHORITY-http://localhost:8080/realms/scribble}" 'https?')
iconify=$(origin SCRIBBLE_ICONIFY_URL "${SCRIBBLE_ICONIFY_URL-https://api.iconify.design}" 'https?')

# script-src: the bundle, /config.js and /boot.js only (no inline scripts, no
# eval: Pixi uses pixi.js/unsafe-eval, Zod runs jitless — public/boot.js).
# style-src: Tailwind, Base UI, sonner and the canvas set inline styles.
# img-src: data: (agent attachments, draw.io pictures), blob: (library images
# fetched with the token), Iconify's previews. connect-src: the API, collab,
# Keycloak (discovery, tokens), Iconify search, data: (draw.io pictures read
# with fetch). frame-src: the silent sign-in iframe (oidc-client-ts renews in
# it when Keycloak gives no refresh token), which goes to Keycloak and comes
# back to this origin — hence frame-ancestors 'self': no other site can frame
# the app, the app can frame itself. worker-src blob: for Pixi's image workers.
csp="default-src 'self'"
csp="$csp; script-src 'self'"
csp="$csp; style-src 'self' 'unsafe-inline'"
csp="$csp; img-src 'self' data: blob:$iconify"
csp="$csp; font-src 'self' data:"
csp="$csp; connect-src 'self' data:$api$collab$oidc$iconify"
csp="$csp; frame-src 'self'$oidc"
csp="$csp; worker-src 'self' blob:"
csp="$csp; object-src 'none'"
csp="$csp; base-uri 'self'"
csp="$csp; form-action 'self'"
csp="$csp; frame-ancestors 'self'"

# Optional HSTS (Helm web.hsts), e.g. "max-age=31536000; includeSubDomains".
# Browsers only honour it over HTTPS, i.e. behind a TLS-terminating ingress.
hsts=${SCRIBBLE_HSTS:-}
if [ -n "$hsts" ]; then
  case $hsts in
    max-age=*) ;;
    *) fail "SCRIBBLE_HSTS must start with max-age=<seconds>, got \"$hsts\"" ;;
  esac
  rest=${hsts#max-age=}
  age=${rest%%;*}
  case $age in
    "" | *[!0-9]*) fail "SCRIBBLE_HSTS: max-age must be a number of seconds, got \"$hsts\"" ;;
  esac
  case ${rest#"$age"} in
    "" | "; includeSubDomains" | "; preload" | "; includeSubDomains; preload") ;;
    *) fail "SCRIBBLE_HSTS may only add \"; includeSubDomains\" and \"; preload\", got \"$hsts\"" ;;
  esac
fi

{
  echo "# Written by 40-scribble-config.sh at container start."
  echo "add_header Content-Security-Policy \"$csp\" always;"
  echo "add_header X-Frame-Options \"SAMEORIGIN\" always;"
  echo "add_header X-Content-Type-Options \"nosniff\" always;"
  echo "add_header Referrer-Policy \"strict-origin-when-cross-origin\" always;"
  echo "add_header Permissions-Policy \"camera=(), microphone=(), geolocation=()\" always;"
  if [ -n "$hsts" ]; then
    echo "add_header Strict-Transport-Security \"$hsts\" always;"
  fi
} > /tmp/scribble/security-headers.conf
echo "scribble: wrote /tmp/scribble/security-headers.conf"
