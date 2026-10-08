{{- define "scribble.name" -}}
{{- default .Chart.Name .Values.nameOverride | trunc 63 | trimSuffix "-" -}}
{{- end -}}

{{- define "scribble.fullname" -}}
{{- if .Values.fullnameOverride -}}
{{- .Values.fullnameOverride | trunc 63 | trimSuffix "-" -}}
{{- else if contains (include "scribble.name" .) .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name (include "scribble.name" .) | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "scribble.labels" -}}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version | replace "+" "_" }}
app.kubernetes.io/name: {{ include "scribble.name" . }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
{{- end -}}

{{- define "scribble.selector" -}}
app.kubernetes.io/name: {{ include "scribble.name" .root }}
app.kubernetes.io/instance: {{ .root.Release.Name }}
app.kubernetes.io/component: {{ .component }}
{{- end -}}

{{- define "scribble.image" -}}
{{- $image := index .root.Values.image .component -}}
{{- printf "%s/%s:%s" .root.Values.image.registry $image.repository (default .root.Chart.AppVersion $image.tag) -}}
{{- end -}}

{{/* The ingress host: explicit, else the host of publicUrl. */}}
{{- define "scribble.host" -}}
{{- default (urlParse .Values.publicUrl).host .Values.ingress.host -}}
{{- end -}}

{{- define "scribble.oidcAuthority" -}}
{{- default .Values.oidc.issuer .Values.oidc.authority -}}
{{- end -}}

{{/* Bitnami subchart names follow "<release>-<chart>" unless the release already holds it. */}}
{{- define "scribble.postgresql.fullname" -}}
{{- if contains "postgresql" .Release.Name -}}{{ .Release.Name | trunc 63 | trimSuffix "-" }}{{- else -}}{{ printf "%s-postgresql" .Release.Name | trunc 63 | trimSuffix "-" }}{{- end -}}
{{- end -}}

{{- define "scribble.redis.fullname" -}}
{{- if contains "redis" .Release.Name -}}{{ .Release.Name | trunc 63 | trimSuffix "-" }}{{- else -}}{{ printf "%s-redis" .Release.Name | trunc 63 | trimSuffix "-" }}{{- end -}}
{{- end -}}
