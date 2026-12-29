{{- /*
The --maxmemory of a Redis or Valkey container: `maxMemory` when given, otherwise 75% of the container's memory
limit, which leaves room for the process itself. A limit above what Redis may use gets the pod killed before
Redis evicts or refuses anything. `fallback` applies to a container without a limit.
Usage: include "qelos.maxmemory" (dict "settings" .Values.redis "fallback" "1536mb")
*/ -}}
{{- define "qelos.maxmemory" -}}
{{- $settings := .settings | default dict -}}
{{- $limit := dig "resources" "limits" "memory" "" $settings | toString -}}
{{- if $settings.maxMemory -}}
{{- $settings.maxMemory -}}
{{- else if not $limit -}}
{{- .fallback -}}
{{- else -}}
{{- if not (regexMatch "^[0-9]+(\\.[0-9]+)?(Mi|Gi|M|G)$" $limit) -}}
{{- fail (printf "cannot tell maxmemory from the memory limit %q: use Mi or Gi, or set maxMemory" $limit) -}}
{{- end -}}
{{- $megabytes := get (dict "Mi" 1.0 "Gi" 1024.0 "M" 0.95367 "G" 953.67) (regexFind "[A-Za-z]+$" $limit) -}}
{{- printf "%dmb" (int (mulf (regexFind "^[0-9.]+" $limit) $megabytes 0.75)) -}}
{{- end -}}
{{- end -}}
