# GeoJSON dos municípios do Espírito Santo

`municipios-es.geojson` — malha municipal do ES (78 municípios). Cada feature traz
`id` (código IBGE do município), `name` e `description`. É o dado que desenha o
mapa da consulta e o do `/admin`.

## Origem

- Projeto [tbrugz/geodata-br](https://github.com/tbrugz/geodata-br), arquivo
  `geojson/geojs-32-mun.json`.
- Commit de origem `4938e70c5e92234a9e613caf3caf5e4c2ec38ad8` (10/06/2020,
  “encoding: converte geojsons de iso-8859-1 para utf-8”).
- Dados do [IBGE](https://ibge.gov.br/); o projeto de origem os publica sob
  [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/)
  (dedicação ao domínio público).

O arquivo é cópia byte a byte do original — geometria sem simplificação.

## Por que está versionado

Até 12/12/2026 o mapa carregava esse arquivo de `raw.githubusercontent.com` na
branch `master`. Era dependência externa: o conteúdo podia mudar sem aviso, não
passava por `integrity` (o Leaflet tem SRI, o dado não) e, quando a rede bloqueia
o domínio, o mapa caía no aviso “Mapa indisponível offline — use os menus do
painel”. Versionado, o mapa funciona sem rede externa e o conteúdo só muda por
commit.

## Como atualizar

1. Baixe o arquivo do projeto de origem **num commit específico** (não em `master`).
2. Substitua `municipios-es.geojson`, mantendo o nome, e anote aqui o novo commit.
3. Rode `python3 scripts/atualizar-cache-busting.py`: ele reescreve o `?v=` de
   `GEOJSON_URL` em `frontend/public.js` e `frontend/mapa.js` com o hash novo.
4. `python3 -m unittest discover -s tests -t .` e a fumaça do mapa
   (`node tests/fumaca/smoke.mjs` com o servidor no ar).
