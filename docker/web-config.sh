#!/bin/sh
# Writes the SPA's runtime settings (src/config.ts) from the environment, so
# one image serves every environment. Unset variables are left out (the app
# falls back to its defaults); SCRIBBLE_API_URL="" means "this origin" (/api).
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
