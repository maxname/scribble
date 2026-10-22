# scribble on k3s-node

`https://scribble.maxname.io`: TLS ends at the Angie proxy, which passes
everything (WebSockets on `/collab` included) to the cluster's ingress-nginx.
Keycloak is `https://kc.maxname.io`.

## Once

1. Keycloak: import `scribble-realm.json` (realm `scribble`, public client
   `scribble-web`, redirect `https://scribble.maxname.io/*`, no users), then
   create the users in the realm (with an e-mail: members are invited by it).
2. Angie: `scribble.maxname.io` → the ingress, with WebSocket upgrade and a
   long read timeout (collab sockets live as long as the page is open), body
   size ≥ 55 MB (project import).
3. Namespace and the two secrets:

   ```bash
   kubectl --context k3s-node create namespace scribble
   kubectl --context k3s-node -n scribble create secret docker-registry ghcr-pull \
     --docker-server=ghcr.io --docker-username=<github user> --docker-password=<token with read:packages>
   kubectl --context k3s-node -n scribble create secret generic scribble-agent \
     --from-literal=api-key=<Anthropic API key>
   ```

## Each release

The release workflow publishes `ghcr.io/maxname/scribble-server|web:<version>`
and the chart `oci://ghcr.io/maxname/charts/scribble`:

```bash
helm --kube-context k3s-node upgrade --install scribble oci://ghcr.io/maxname/charts/scribble \
  --version <version> -n scribble -f deploy/k3s-node/values.yaml
```

The server runs pending migrations and converts pages to the current schema
on start. PostgreSQL and Redis come with the chart (their passwords are
generated once and kept in their secrets); the database's volume is on
`local-path`.
