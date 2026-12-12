# Testes

O `README` traz os números; este arquivo explica o que cada script faz. A regra do
repositório é uma só: **nenhum teste roda contra a base real**. Quem precisa de
banco ganha uma cópia temporária em `/tmp` e a apaga ao final.

## `unittest` — a API por HTTP

```bash
SIMULACAO_AUTO_APROVAR=1 ADMIN_EMAILS=seu@gmail.com python3 app.py   # numa aba
python3 -m unittest discover -s tests -t . -v                       # noutra
```

`SIMULACAO_AUTO_APROVAR` e `ADMIN_EMAILS` são lidas do **ambiente de quem roda** o
`unittest`, não do processo que está servindo — exportar só no servidor deixa a
contagem diferente da esperada. O `medir-modos-testes.sh` roda as três pernas de
uma vez e é a ferramenta certa quando o número precisa ser remedido de propósito,
não para conferir o estado a cada mudança. O contrato do `usuario_google` em
`TestUsuarios.test_lista_e_ativo` também cobre `DOMINIOS_PERMITIDOS`: vazio deixa
entrar; preenchido recusa e-mail de fora com `motivo='dominio'` e aceita o domínio
listado. O bloco vive dentro do caso existente para a contagem de 102 não mudar.

Os módulos são os `tests/test_*.py` — 18 arquivos — mais `tests/base.py`, que traz
o `setUp` de banco temporário compartilhado. A lista não é copiada aqui de
propósito: a versão anterior desta linha ainda citava `test_api` e
`test_historico`, que não existem há semanas. `ls tests/test_*.py` é a lista.

## Fumaça e acessibilidade (navegador real)

Os testes de Python batem na API e conferem o HTML servido; não provam que o
JavaScript monta a tela. Cinco scripts Playwright fazem isso numa cópia temporária
do app (nunca tocam no `contatos.db` de quem testa). Uma vez só, para instalar:
`cd tests/fumaca && npm ci && npx playwright install chromium`.

**`smoke.mjs`** é o caminho feliz inteiro: entra com o login local, clica em
**Reconfirmar**, abre a primeira linha da fila, **baixa o CSV** e confere as linhas
do arquivo contra os contatos da tela, confere o gráfico de alterações por mês e
mede a barra de ações em 390 px (o alvo de toque tem de continuar valendo no
celular). Depois reinicia a mesma cópia em `SIMULACAO_AUTO_APROVAR=0` — o modo que
o `render.yaml` publica — e confere o que o visitante lê: chip **Aguardando
Administrador** desabilitado, com o motivo no `title` e no `aria-label`, aviso de
somente leitura, nenhum escopo ganho e nenhum rótulo neutro aposentado na
procedência, enquanto quem tem documento mostra a fonte no texto. São 44
verificações no total.

**`smoke-fila.mjs`** cobre o que o caminho feliz não visita, numa cópia em que todo
`vigente_desde` é apagado e existe um usuário de escopo parcial: com a fila vazia o
**Reconfirmar** fica desabilitado, com o motivo no `title` e no `aria-label`, e o
clique não abre caixa nenhuma; para o usuário de escopo parcial o botão aparece,
mas a fila lista só os contatos do escopo (o teste confere os IDs e o cabeçalho) —
e o mesmo script prova pela API que o `conferir` dele responde 200 dentro do
escopo e 403 fora.

**`smoke-entrada.mjs`** é o caminho de quem abre o v2 sem conta — o recrutador: a
consulta pública, o atalho **Acesso administrativo** na sidebar, o portão do demo
(com o aviso de demonstração oferecendo os dois perfis, que entram com um clique
no desktop e com um toque no celular, e nenhum cartão pedindo "Solicitar este
local" sem sessão), o Dashboard do administrador, o **Sair**, o
**Entrar como gestor** com o escopo de
Vitória e o formulário de **Solicitar locais** aberto, mas com o envio desligado e
Vitória já marcada como coberta. Roda com as flags do `render.yaml`
(`DEMO_LOGIN=1`, `SIMULACAO_AUTO_APROVAR=0`) e com `LOCAL_LOGIN=0`: o login local
desligado é o que garante que o teste passa pelo portão, e não pelo atalho da
suíte.

**`smoke-primeiro-acesso.mjs`** é o caminho do usuário interno que chega sem nome:
cria a conta pelo caminho real (`app.usuario_google`, aprovada, sem admin e sem
nome), abre o `/admin` com o token no `localStorage` e confere o `#modal-nome` — o
título, o campo vazio, o **Sair** disponível e os menus escondidos. Salva o nome
com espaços sobrando (o servidor normaliza), pede a comarca de Vitória, aprova em
**Solicitações** como administrador e dá F5 no mesmo usuário: ele cai em **Minha
gestão**, o selo passa a nomear Vitória e **Abrir na consulta** leva à árvore com
**Novo contato** e a ação de editar liberadas. Precisa de duas subidas: a primeira
cria a base, o preparo insere a conta e a segunda serve o teste. Não é o
`smoke-entrada.mjs`: lá quem entra é o recrutador sem conta; aqui é a conta interna
que já existe e só não tem nome.

**`acessibilidade.mjs`** mede o que o teste de API e o olho de quem desenhou a tela
não pegam: nome acessível de todo controle visível, anel de foco percorrido com
**Tab** de verdade e contraste WCAG AA do texto nos dois temas (10 checagens).
Nasceu medindo e corrigiu três contrastes do tema escuro que estavam abaixo do
mínimo: a legenda do mapa, a atribuição do Leaflet e o rodapé.

O teste pagou o próprio custo na primeira execução: o **Reconfirmar** pintava a
fila e a fechava no mesmo clique, porque o listener de "clique fora" da busca não
distinguia o botão da área de resultados. O `stopPropagation` está comentado no
`admin.js` para ninguém refazer o caminho.

## Cobertura de linha (medida em 07/12/2026)

O número é do **`app.py`**, e só existe se o **servidor** rodar sob `coverage`: os
testes batem na API por HTTP, então medir só a suíte mede o cliente, não o
servidor. Numa cópia do working tree:

```bash
uv venv /tmp/cov && uv pip install --python /tmp/cov/bin/python coverage
cd /tmp/copia
printf 'sigterm = true\nparallel = true\nsource = app\n' > .coveragerc
COVERAGE_FILE=$PWD/.coverage SIMULACAO_AUTO_APROVAR=1 DEMO_LOGIN=1 \
  ADMIN_EMAILS=dono@exemplo.jus.br /tmp/cov/bin/python -m coverage run --parallel-mode app.py &
COVERAGE_FILE=$PWD/.coverage SIMULACAO_AUTO_APROVAR=1 DEMO_LOGIN=1 \
  ADMIN_EMAILS=dono@exemplo.jus.br BASE_API=http://127.0.0.1:8000 \
  /tmp/cov/bin/python -m coverage run --parallel-mode -m unittest discover -s tests -t .
kill %1 && /tmp/cov/bin/python -m coverage combine
/tmp/cov/bin/python -m coverage report -m --include='*/app.py'
```

Resultado: **1.105 de 1.548 statements (71%)**, com `Ran 103` e `OK (skipped=1)`.
As 443 linhas descobertas estão concentradas em `do_POST` (147) e `do_GET` (126)
— login Google/OAuth e logout, login de demonstração, ramos de erro 400/401/403,
download de backup e assets servidos por rota. Nenhum caminho de leitura pública
ficou de fora; o que falta é ramo de erro e integração externa. Frontend não
entra: cobertura de linha aqui é Python.

O `sigterm = true` é o detalhe que faz o número existir: sem ele, o `coverage`
não grava os dados quando o servidor recebe SIGTERM, e o relatório sai com ~27%
— o `app.py` do processo de teste, não o do servidor.

## Latência sob carga (local, 07/12/2026)

`ab -n 2000 -c 20` contra uma cópia recém-semeada, em loopback, na máquina de
desenvolvimento (8 núcleos, 9 GiB, kernel 7.0.0-44, Python 3.15.2). Não é o
Render: lá o free tem 0,1 vCPU e cold start, então o número serve para comparar
mudanças de código, não como promessa de produção.

| Rota | Resposta | req/s | p50 | p95 | p99 | máx |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: |
| `/api/hierarquia` | 686.553 B | 490 | 40 ms | 47 ms | 51 ms | 56 ms |
| `/api/busca?q=cartorio` | 952 B | 729 | 27 ms | 34 ms | 39 ms | 46 ms |

Zero falhas em 2.000 requisições em cada rota. `/api/hierarquia` responde do
`lru_cache`: mede o processo entregando o JSON já montado, e a primeira chamada
de um processo novo (que paga a montagem) não está nesse número. `/api/busca`
mede FTS5 + montagem da resposta a cada requisição.

```bash
ab -n 2000 -c 20 http://127.0.0.1:8000/api/hierarquia
ab -n 2000 -c 20 'http://127.0.0.1:8000/api/busca?q=cartorio'
```

## Cache dos estáticos (`?v=`)

Cada asset referenciado nos HTML carrega `?v=` com os oito primeiros caracteres do
sha256 do próprio arquivo. O GeoJSON versionado segue a mesma regra: `GEOJSON_URL`
em `public.js` e `mapa.js` aponta para `geodata/municipios-es.geojson?v=<hash>`, e
o script de cache-busting reescreve esse `?v=` junto com os dos HTML. Editar um `.js`/`.css` e esquecer o `?v=` fazia o
navegador servir a versão velha — e o teste manual concluir que "não funcionou".

- `scripts/atualizar-cache-busting.py` recalcula (idempotente).
- `scripts/pre-commit` faz o recálculo antes do commit — copie para
  `.git/hooks/pre-commit`; hooks não são versionados.
- `tests/test_cache_busting.py` reprova o CI quando o HTML diverge do disco.
- `tests/test_cache_http.py` guarda os headers: `immutable` só quando o `?v=` bate
  com o conteúdo entregue; HTML nunca é cacheado, porque é ele que carrega a versão
  nova.

## De onde vem o 102

**102 é `Ran − skipped`, não a contagem de métodos no disco.** Quem conta
`def test_` na árvore chega a **106** — e é aí que o número anunciado no currículo
parece não fechar.

A diferença não é código morto: são as duas classes que existem para provar a
configuração oposta, e elas nunca rodam junto com o resto.

| Classe | métodos | só roda com | na outra perna |
| :--- | ---: | :--- | :--- |
| `TestSomenteLeitura` | 3 | `SIMULACAO_AUTO_APROVAR=0` | a classe inteira é pulada |
| `TestAdminPorAllowlist` | 2 | `SIMULACAO_AUTO_APROVAR=1` | a classe inteira é pulada |

E aí entra a contabilidade do `unittest`: **classe pulada no `setUpClass` vira um
objeto só**, não três nem dois. Por isso o rodapé nunca soma 106 e é
`Ran − skipped` que fecha a conta.

Medido nas três pernas em 07/12/2026, com Python 3.15.2:

| Perna | objetos (`Ran`) | `skipped` | rodando |
| :--- | ---: | ---: | ---: |
| modo 1 + `ADMIN_EMAILS` | 103 | 1 | **102** |
| modo 1 sem `ADMIN_EMAILS` | 103 | 2 | 101 |
| modo 0 + `ADMIN_EMAILS` | 104 | 2 | **102** |

Além das duas classes, o modo 0 pula `test_cadeia_completa_com_limpeza`; o modo 1
sem `ADMIN_EMAILS` pula `test_admin_na_allowlist_recebe_admin`. Nenhum dos dois é
caso morto: cada um prova uma configuração que o CI publica.

**Regra prática:** o número publicável é **102** e ele só sai de `Ran − skipped`.
`grep -c 'def test_'` dá 106 e não serve para conferir CV, README nem cartilha: a
fonte é `scripts/contagens.json`, remedida pelo `medir-modos-testes.sh`. Este
arquivo entra na varredura do `conferir-contagens.py`, então qualquer número
seguido de "casos" aqui tem de ser 102.

## Conferência de contagens

`scripts/contagens.json` é a fonte única. `scripts/conferir-contagens.py` varre
**todo** `*.md` e `*.html` versionado atrás de "N casos" — documento novo entra na
conferência sozinho —, confere a tabela das três pernas no `README`, o número da
fumaça, o PDF da cartilha e os rótulos do `medir-modos-testes.sh`, e falha quando
discordam. Na mesma passada ele confere os **links de documentação**: todo link
relativo em `.md` e `.html` versionado — `href`, `src` e `[texto](alvo)` — tem de
apontar para alvo existente e, quando mira um `.md` com âncora, para um título que
gere aquela âncora. Renomear a seção *De onde vem o 102*, uma captura que o README
mostra ou o `admin.js` que o `frontend` carrega reprova o CI em vez de deixar o link
apontando para o vazio. `--medir` roda a suíte nas três pernas em vez de confiar no
que está
escrito. O CI roda essa conferência antes dos testes e, antes ainda, só
`tests/test_integridade_dados.py`: base quebrada aparece em segundos, não no fim da
suíte.

### Quem cita a contagem

O script alcança quatro lugares; o quinto está fora do repositório e só se confere
a olho:

| Onde | O script vê? |
| :--- | :--- |
| `README.md` (tabela das pernas, fumaça e "N casos") | sim |
| `docs/cartilha-deploy.html` | sim |
| `docs/cartilha-deploy.pdf` | sim — pulado, não reprovado, sem `pdftotext` |
| rótulo `esperado:` do `medir-modos-testes.sh` | sim |
| currículo PT e EN — `.docx`, `.pdf`, `.txt` (fora do repo) | **não** |

Mexer no número é uma operação em cinco artefatos. Ordem que evita divergência:
`scripts/contagens.json` → `medir-modos-testes.sh` → README → cartilha (HTML e PDF
no mesmo commit) → currículo.
