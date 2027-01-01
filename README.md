# Diretório de Contatos — evolução Python + SQLite

[![Testes](https://github.com/EnzoMoulin/diretorio-contatos-v2/actions/workflows/testes.yml/badge.svg)](https://github.com/EnzoMoulin/diretorio-contatos-v2/actions/workflows/testes.yml)
[![Python 3.15](https://img.shields.io/badge/Python-3.15-3776AB?logo=python&logoColor=white)](https://www.python.org/downloads/)
<!-- Manutenção: ao subir o PYTHON_VERSION no render.yaml, trocar esta série (3.15) aqui e em docs/cartilha-deploy.html. -->

**O que este repositório é, em engenharia:** um diretório com quatro níveis
hierárquicos e 856 nós, servindo 1.802 contatos na base de demonstração, em
Python stdlib + SQLite, com busca FTS5 no servidor, API REST, 102 casos de teste
(`unittest`), fumaça em navegador real (Playwright) e CI em duas pernas. O domínio
é o de um tribunal estadual; o modelo — consulta aberta, escrita restrita por
nível — é o de qualquer rede com filiais, campi ou secretarias.

> **Status: fase 2 de um produto só, em manutenção evolutiva.** O congelamento de 19/11/2026
> (decisão de 12/11) vale para novas frentes: a evolução de produto acontece no
> [v3](https://github.com/EnzoMoulin/diretorio-contatos-v3). Ajustes de demonstração pedidos pelo
> dono entram aqui — a aba **Minha gestão** (06/12/2026) é um deles. Continua público como
> evidência do arco v1→v2 e da declaração de que a interface parte da do v1. As três lacunas de
> evidência que restavam (cobertura de linha, latência sob carga e e-mail por API) foram medidas
> em 07/12/2026 e estão em [`docs/testes.md`](docs/testes.md); não há issue aberta nem frente
> nova prevista além dos ajustes de demonstração.

> Case real de estágio em tribunal estadual: o MVP original (Google Apps Script + Google
> Sheets) validou o fluxo a custo zero no ecossistema Workspace do tribunal;
> esta é a **fase 2 — reescrita em Python + SQLite**, com a mesma arquitetura
> e a mesma modelagem (consulta pública + área administrativa com login,
> permissões por nível, solicitações de acesso, registro de alterações e
> navegação em camadas Comarca → Fórum → Unidade → Setor com mapa).
>
> **Dados mascarados** — estrutura organizacional baseada em informação
> pública (comarcas reais do ES); nomes de pessoas e e-mails fictícios
> (`@exemplo.jus.br`); telefones com os 4 últimos dígitos ocultos. Nenhum dado
> real ou interno do tribunal é usado aqui.
> Fase 1 — MVP corporativo (Google Apps Script + Sheets): repositório privado
> (código institucional); o arco técnico está documentado abaixo, em
> [Estudo de caso](#estudo-de-caso-v1--v2--v3).

## Demonstração

> **Demo público suspenso desde 22/12/2026.** O v3 (Laravel + Postgres no Neon) entrou no ar em
> [diretorio-contatos-v3.onrender.com](https://diretorio-contatos-v3.onrender.com/) e ocupa o lugar
> deste demo no Render free; o serviço da v2 foi **suspenso, não apagado**, então
> `diretorio-contatos-v2.onrender.com` não responde enquanto estiver suspenso. Para ver a v2 ao
> vivo, rode localmente (`python3 app.py`, §Como rodar) — é stdlib, sem dependências.

**Painel administrativo (somente leitura, no demo local):**
`http://localhost:8000/admin` (§Como rodar) → nos **dois perfis no rodapé
da barra lateral**, **“Entrar como administrador”** (todos os locais) ou **“Entrar como gestor”** (o papel
de **gestor de conteúdo**, com escopo de exemplo em Vitória). As duas sessões enxergam as telas do perfil
escolhido e o servidor recusa qualquer escrita (`403`) — é o caminho para avaliar o painel
sem depender da aprovação do dono. O escopo de Vitória foi escolhido só para a demonstração:
na operação, o gestor de conteúdo pode receber comarca, fórum/órgão, unidade ou setor.
Para quem for testar: na consulta, o link **Acesso administrativo** fica no rodapé da barra lateral (abaixo de “Consulta Pública”) e também no rodapé da página — é por ali que se chega ao portão, e no `/admin` os dois perfis ficam no mesmo lugar, no rodapé da barra lateral; a URL `/admin` também abre direto. Quem cai no `/admin` sem sessão vê, no alto da lista, o aviso de demonstração com os botões **Entrar como administrador** e **Entrar como gestor**, que entram direto no demo, com um clique ou toque, em qualquer largura de tela.

[![Prévia do screencast: a busca na consulta pública e o setor aberto com a fonte](docs/img/screencast.gif)](docs/demo-fluxo.mp4)

<sub>**Prévia de 4,4 s.** O screencast completo tem **36 s**, sem áudio e com legendas,
gravado no modo do deploy (`SIMULACAO_AUTO_APROVAR=0`): a busca com o caminho de cada
resultado, a hierarquia comarca › fórum › unidade › setor, o portão com os dois perfis de
demonstração, o aviso de escrita desligada, o painel (com a nota do indicador "sem
alteração"), a trilha de 35 alterações em 12 meses e a entrada do gestor pelo aviso do
`/admin`. Clique na prévia para abrir o `mp4`; o hash do arquivo está em
`docs/demo-fluxo.sha256` e o CI o confere a cada push.</sub>

### Capturas do v2

Capturas e screencast de **12/12/2026** (consulta pública e área administrativa) — não são do MVP em Apps Script. O aviso de demonstração já é o atual, com os botões **Entrar como administrador** e **Entrar como gestor**, e o painel mostra a nota do indicador "sem alteração" (o número não é o total da base).

![Consulta no desktop](docs/img/desktop.png)
![Consulta no celular, com menu gaveta](docs/img/mobile.png)

#### Área administrativa (dono do demo)
![Painel](docs/img/admin-painel.png)
![Minha gestão do gestor, com as raízes do escopo de Vitória](docs/img/admin-gestor.png)
<sub>O gestor entra na aba **Minha gestão**, que resume o escopo: ela lista só as
raízes (aqui, a comarca de Vitória) e o que cada uma contém. “Abrir na consulta”
leva ao nível correspondente na árvore, onde a edição acontece, sem misturar os locais.
O admin cai no **Dashboard** com a base inteira.</sub>

![Pedido de locais do gestor: 69 comarcas e a Sede na mesma lista](docs/img/admin-pedido.png)
<sub>Em **Solicitar acesso a locais**, a lista abre inteira: as 69 comarcas e a
**Sede Administrativa** como órgão, sem escolher uma comarca por vez. O filtro acima
reduz por nome e o contador diz quantas sobraram; no demo o formulário abre, mas o
envio fica desligado. A imagem foi feita com o perfil `gestor`.</sub>

![Solicitações de acesso](docs/img/admin-solicitacoes.png)
<sub>Captura de **Solicitações de acesso** com dois pedidos fictícios
(Marina Alves, comarca de Vitória; Rafael Gomes, unidade) pendentes — é o
comportamento do demo público, que sobe com `SIMULACAO_AUTO_APROVAR=0`: os pedidos
esperam a aprovação do dono, e só a aprovação concede edição. A tela mostra busca
por nome/e-mail, seleção em lote com “Aprovar selecionados” desabilitado enquanto
nada está marcado e o nível de cada pedido em badge. A imagem foi feita em
ambiente local, com o perfil de demonstração `admin`.</sub>

![Registro de alterações](docs/img/admin-registro.png)

## Estudo de caso: v1 → v2 → v3
Mesmo produto, três fases de maturidade — a interface e as regras de negócio
são as mesmas; o que evolui é a fundação técnica. A tabela é o resumo; o arco
completo, com as decisões e o que cada fase custou, vem em seguida.

| Aspecto | v1 — MVP (privado) | v2 — reescrita (este repo) | v3 — no ar ([diretorio-contatos-v3](https://github.com/EnzoMoulin/diretorio-contatos-v3)) |
|---|---|---|---|
| Runtime + dados | Apps Script + Sheets (planilha como banco, sem FKs) | Python stdlib + SQLite (FKs, zero dependências) | Migrações versionadas + Postgres gerenciado (Neon) |
| Concorrência | `LockService` por execução | `ThreadingHTTPServer` + lock em escrita | PHP-FPM atrás do nginx, pool de conexões |
| Busca | Substring no frontend | FTS5 no servidor + autocomplete com highlight | Ranking por relevância, tolerância a erro de digitação |
| Auth | Sessão Google + planilha | Google OAuth + login local (só dev, `LOCAL_LOGIN`) com PBKDF2 | Expiração de sessão, papéis granulares |
| Testes | Sem testes automatizados | 102 casos (`unittest`, banco temporário) + fumaça Playwright + CI em duas pernas + cobertura de linha e latência medidas | Pest, DDL em Postgres, acessibilidade e contrato v2 × v3 no CI |
| Hospedagem | Apps Script Web App publicado (`/exec`) | Render free — web service único, disco efêmero | Laravel + Blade/Alpine num serviço Docker + Postgres gerenciado |

> **Onde a v3 está (31/12/2026):** a consulta pública está fechada e no ar em
> [diretorio-contatos-v3.onrender.com](https://diretorio-contatos-v3.onrender.com/) — mapa municipal com pinos e
> Sede, páginas de comarca, local e contato, busca global paginada por tipo (também por endereço e
> CEP, com sugestões ao vivo, paleta no Ctrl+K e buscas recentes), favoritos, ficha A4 do local e
> folha A4 da comarca com recorte por canal, "Perto de mim" por CEP ou GPS e a API de leitura. O
> backoffice `/admin` (Filament 5) está no ar com login próprio e **conta de demonstração pública
> para recrutadores** em `/admin/login` (`DEMO` lê o painel inteiro e não grava; só a conta `ADMIN`
> e o papel `EDITOR`, no escopo concedido, editam — com histórico e fila de pedidos; os e-mails de
> Usuários ficam fora do alcance do `DEMO`) — Resources de Comarcas, Locais, Unidades, Contatos,
> Telefones úteis e Usuários, além de Conferência, Histórico e Pedidos de acesso. A revisão do
> painel de 28–29/12/2026 trouxe a **Visão geral** em três blocos (Resumo da base, Fila de trabalho,
> Últimas mudanças), os rótulos **Unidades** e **Pedidos de acesso**, o grupo **Canais**, subtítulo
> e legenda nas nove abas, dois temas, a marca da consulta na topbar, a sidebar sem rolagem e a
> saída do arquivamento do banco e das regras públicas (9 migrations). Em 30–31/12/2026 o painel
> fechou o **papel único `EDITOR`** (o `GESTOR_COMARCA` foi absorvido), a gaveta no celular com
> alvos de 44 px, botão de fechar e campos de 16 px (sem zoom no iPhone), a marca ancorada no eixo
> dos ícones da sidebar, a topbar única com um selo só, a apresentação pública como "Diretório de
> contatos · Espírito Santo" com o selo "Demonstração · dados fictícios" e a **remediação dos 18
> achados da auditoria técnica** (limites de requisição na API e nas buscas, trava na aprovação de
> pedidos, sessão segura e CORS no Render, CSP e HSTS no nginx, cache de comarcas). O benchmark da
> base sintética 10× mediu as rotas e as quatro otimizações da busca entraram em 26/12/2026. A
> suíte está em **432 testes / 3.091 asserções** e o repositório está sem issue aberta.

Por que três fases em vez de reescrever direto: o v1 validou o produto a custo
zero dentro do ecossistema onde os dados viviam; o v2 prova a mesma arquitetura
sem dependência de fornecedor; o v3 endurece para escala.

O v1 nasceu como proposta de estágio no Laboratório de Inovação e IA do
Tribunal de Justiça do Estado do Espírito Santo (TJES): a proposta e o MVP
foram apresentados e aprovados, e o piloto entrou em testes internos (Google
Apps Script + Sheets, repositório privado por ser código institucional; lá o
sistema atendia pelo nome PJES, sigla que deu nome ao arquivo de seed até a
limpeza do histórico, quando ele virou `seed_legado.json`).
O v2 é a reescrita do backend em Python, com a mesma modelagem e a mesma
experiência: projeto pessoal, sem marca institucional, sem nome de pessoa e
com dados fictícios. As duas interfaces, a pública e a de gestão (`/admin`),
partem das telas do v1: o `public.js` é o script de navegação do v1 portado
(mesma estrutura e mesmos nomes de função) e o `/admin` é a mesma aplicação,
com as telas de gestão a mais. O `public.js` abre com o cabeçalho declarando
essa origem. O que segue é o arco técnico: decisões, o que mudou e por quê.

### Fase 1 — MVP no ecossistema (Apps Script + Sheets)

```mermaid
flowchart LR
    Browser["Navegador (HTML + JS)"] --> GAS["Apps Script Web App\n(API + auth Google)"]
    GAS --> Sheets[("Google Sheets\n(privada 14 abas, pública 5)")]
    GAS -.-> Lock["LockService\n(escrita)"]
    GAS -.-> Cache["CacheService\n(leitura)"]
```

- **Decisão central:** planilha como banco — custo zero, zero infraestrutura, e os
  dados já viviam no Workspace do tribunal; front e back conversando em JSON.
- **O que segurou o piloto:** `LockService` em escrita, cache com TTL, autorização
  sempre no servidor.
- **Limite que motivou a v2:** planilha não tem chave estrangeira nem teste, e tudo
  ficava preso ao ecossistema Google — sem como provar a arquitetura fora dele.

### Fase 2 — reescrita em Python stdlib + SQLite

```mermaid
flowchart LR
    Browser["Navegador (HTML + CSS + JS)"] --> HTTP["http.server\n(Threading + sessões)"]
    HTTP --> SQL[("SQLite\n(11 tabelas, FKs)")]
    HTTP -.-> FTS["FTS5 + triggers\n(busca)"]
    HTTP -.-> LRU["lru_cache\n(hierarquia)"]
```

- **Reescrito do zero:** `http.server` + `sqlite3`, seed mascarado versionado, FTS5
  com triggers, PBKDF2, `VACUUM INTO` com download no admin, `lru_cache` com
  invalidação, painel de alterações e obsoletos, 102 casos de teste em banco
  temporário e fumaça do admin num Chromium real (nos dois modos de aprovação).
- **Portado fiel:** fluxo Comarca → Fórum → Unidade → Setor, regras de escopo por
  nível e UX das telas — iguais de propósito.
- **Por que só stdlib:** zero dependência = deploy gratuito trivial e prova de que a
  arquitetura se sustenta sem fornecedor.

### Fase 3 — direção (endurecer para escala)

Laravel + TALL num serviço Docker, Postgres gerenciado, migrações versionadas, papéis
granulares, paginação e ranking de busca tolerante a erro de digitação.

## Arquitetura
- **Duas superfícies com permissões separadas** — pública e administrativa,
  separadas por configuração de ambiente:
  - `/` pública: só consulta; falha fechada (nenhuma mutação sem token)
  - `/admin` interna: a consulta abre em leitura e o acesso (perfis do demo ou login) fica no rodapé da barra lateral; sem token válido, nenhuma tela de gestão aparece
  - **sessão de demonstração** (`DEMO_LOGIN=1`, ligada no demo): dois perfis —
    **administrador** (vê todos os locais) e **gestor de conteúdo** (vê o escopo
    liberado; no demo, Vitória é um exemplo). O servidor leva os dois a `403` em
    toda escrita — é o caminho de avaliação do painel sem depender do dono
- **Portão de acesso (para avaliação)**: login por conta Google; com
  `DOMINIOS_PERMITIDOS` vazio (o padrão do demo), qualquer conta entra como
  visitante; preenchido (ex.: `tjes.jus.br`), só e-mails desses domínios entram —
  a checagem é no servidor, antes de criar a conta; a allowlist `ADMIN_EMAILS`
  também precisa ser do domínio. Os atalhos `DEMO_LOGIN` e `LOCAL_LOGIN` não
  passam por essa regra: num deploy institucional, desligue-os. O `/admin`
  pode ser restrito
  à rede local com `INTRANET_ONLY=1` (no demo público fica `0`, e o portão é
  o login).
  O demo público é **somente leitura** (`SIMULACAO_AUTO_APROVAR=0`): pedido de
  acesso fica pendente e só o dono aprova. Rodando localmente com
  `SIMULACAO_AUTO_APROVAR=1` a aprovação é automática, sinalizada na tela.
- **Tabela de usuários decide permissões**: sem cadastro, mesmo no interno a
  visão seria só consulta; com cadastro, edita os locais do seu escopo
  (`acessos`, com herança comarca > fórum > unidade > setor; a Sede
  Administrativa é uma raiz desse mesmo nível — a tabela `comarcas` guarda
  todas as raízes, e `tipo='ORGAO'` distingue o órgão —, então um acesso
  `comarca` no id dela cobre a estrutura central inteira); admin edita tudo.
  A herança vale também na leitura do perfil: o selo e a tela de Configurações
  listam só o escopo mais alto de cada ramo, sem repetir o fórum que a comarca
  já cobre
- **Consulta em cards por nível**: sem tabela — Comarca → Fórum → Unidade →
  Setor em cards clicáveis com contagem, botão voltar e breadcrumb; contato em card
  com `tel:` + `mailto:`; Criar/Editar/Remover só onde há cobertura

## O que faz
- **Procedência de cada contato**: quando existe documento, o contato carrega **de onde veio** (`fonte`)
  e **de quando é** (`vigente_desde`) — `ofício 432/2024 — diretoria do foro` desde 03/2024, `catálogo de
  ramais — agosto/2026` desde 08/2026. Sem documento declarado o contato fica **sem fonte**: a linha de
  procedência não aparece, em vez de carimbar "sem documento" em 1.473 dos 1.802.
  Aparece discreto sob o contato, no público e no interno. Antes disso, a única pista era o texto livre
  "Contato provisório — validar vigência." na observação, que não filtrava, não ordenava e não expirava.
  Editar telefone ou e-mail marca o contato como `edição manual`, com a data do dia — é a confirmação
  humana do dado, e é ela que responde "esse ramal ainda vale?".
- **Fila de reconfirmação**: o botão **Reconfirmar** lista os contatos com procedência
  registrada, do documento mais antigo para o mais novo, com a fonte e o mês ao lado. É a rotina de
  manutenção que o campo `vigente_desde` existe para permitir — os 43 do ofício de 2024 aparecem
  primeiro porque são os mais prováveis de ter mudado. O recorte segue o escopo: o admin vê a base
  inteira (329 dos 1.802 contatos); o gestor vê só os contatos dos locais que pode conferir, e o
  servidor recusa 403 fora deles. Sem nada para reconfirmar, o botão fica desabilitado e explica o
  motivo no `title` — antes o clique fechava a caixa no mesmo gesto e parecia JavaScript quebrado.
- **Consulta pública** (`/`): **mapa clicável à esquerda como porta de entrada**
  (Leaflet + GeoJSON do IBGE versionado em `frontend/geodata/` filtra por comarca) + **painel à direita**
  com busca global (alcança todos os níveis: nome, cargo, telefone, e-mail,
  setor, unidade, fórum e comarca) e **menus em cascata** Comarca → Fórum →
  Unidade → Setor, com breadcrumb do caminho. A tabela **começa vazia**, com orientação
  — nada de despejar todos os contatos de cara. O rodapé tem um link discreto para o
  acesso interno.
- **Acesso interno** (`/admin`, URL separada, alcançável pelo link **Acesso
  administrativo** no rodapé da barra lateral da consulta e no rodapé da página): entra direto em **consulta** (mapa + cascata + tabela vazia), sem login e
  sem funções administrativas; logado, os locais liberados vêm marcados com ✓
  (consulta em todos, edição só no escopo); clicar no mapa filtra qualquer local.
  Botões na base da sidebar: **Acesso administrativo** (login com Google, sem
  senha; com acesso aprovado, eleva e libera
  gestão por escopo + Solicitações + Registro), **Solicitar acesso** (só
  deslogado: leva ao login com Google; no primeiro retorno o cadastro pede o
  **nome completo**, que é o nome que o administrador vê no pedido) e
  **Solicitar locais** (árvore com a lista completa
  das 69 comarcas, filtro por nome e a Sede Administrativa em bloco próprio —
  é órgão, não comarca —, com fórum > unidade > setor dentro das comarcas e
  unidade > setor sob a Sede, para quem já tem cadastro); **Sair do acesso administrativo**
  volta à consulta, continua no interno e invalida a sessão no servidor.
  No demo público, **Solicitar locais** abre o formulário completo para o avaliador
  percorrer a árvore, com o motivo logo abaixo dos locais escolhidos e a
  identidade da conta na barra lateral; só o botão de envio fica desligado,
  com aviso. O badge do
  acesso é **Acesso administrativo** (não “Consulta pública”), e o aviso de
  demonstração pode ser fechado no **×** sem perder a sessão.
  Primeiro login entra como visitante; sem nome salvo, o cadastro o pede antes de
  abrir a tela, e o perfil de Administrador não é pedido
  pela tela: ele vem apenas da allowlist `ADMIN_EMAILS` do dono do ambiente.
  Com `DOMINIOS_PERMITIDOS` preenchido, o login Google recusa e-mail fora da
  lista antes de criar a conta; a allowlist de admin não abre exceção.
- **Gestão dentro da consulta, com escopo por nível**: o usuário cria/edita/remove
  contatos só onde tem cobertura (comarca, fórum, unidade ou setor, com herança de
  cima); fora dela, só consulta. Ao lado de cada nível selecionado sem cobertura,
  botão **Solicitar acesso** com modal de confirmação dinâmico (comarca inteira
  = tudo abaixo; fórum inteiro = unidades e setores; unidade inteira = setores; setor = só ele).
  Admin aprova e a cobertura amplia. Servidor barra tudo fora do escopo (403).
- **Solicitação de acesso**: um só formulário, de locais (árvore com a lista
  completa das comarcas, filtro por nome e fórum > unidade > setor dentro de cada
  uma), com o **Motivo** logo abaixo dos locais escolhidos. A identidade vem da
  conta (nome, e-mail e usuário na barra lateral) — não se digita mais, e sem
  nome salvo o envio responde 400 até o cadastro ser completado. Um pedido por
  local → aprovação pelo administrador (no demo
  público é manual, porque o ambiente é somente leitura) ou automática, quando
  o servidor roda com `SIMULACAO_AUTO_APROVAR=1`; o acesso libera na conta
  Google do solicitante. Servidor barra duplicata, excesso de pendentes e tudo
  fora do escopo (403). A árvore usa a mesma regra dos cartões: comarca liberada
  cobre os fóruns, as unidades e os setores abaixo dela — o que já é seu aparece
  desabilitado e etiquetado ("já liberado" ou "incluído na comarca"), para não
  pedir de novo o que o acesso atual já alcança.
- **Registro de alterações**: criar / editar / remover / pedidos / aprovações, com
  **gráfico de alterações por mês** (12 meses, SVG desenhado pelo DOM, mês vazio como zero)
  e a lista das últimas 50 com o autor de cada uma. No ambiente público o banco renasce a
  cada boot, então a trilha nasce com registros **fictícios de demonstração** — o servidor
  manda a flag `demonstracao` e o card declara isso no rodapé; as ações de contato da trilha
  apontam contatos do seed (um por linha), e é esse vínculo que alimenta o indicador "sem
  alteração"; base já existente nunca ganha linha inventada
- **Minha gestão** (gestor): aba própria no menu Administração, que resume o escopo e lista
  só as raízes (comarca, fórum, unidade ou setor), com os totais de cada uma e o botão
  **Abrir na consulta** para o nível correspondente na árvore — é lá que a edição acontece.
  É onde o gestor cai ao entrar; o visitante sem escopo não vê a aba.
- **Dashboard** (admin): cards de comarcas, fóruns, unidades, setores, contatos,
  pendências e alterações (30 dias e 6 meses ou mais), gráfico de contatos por comarca e
  últimas alterações. É onde o admin cai ao entrar; o gestor usa **Minha gestão** para a
  lista das raízes.
- **Meus pedidos**: lista os pedidos do próprio usuário com status (pendente, aprovado,
  recusado), motivo da recusa e data; o CTA **Solicitar acesso a locais** abre o formulário
  de locais direto (o nome já veio do cadastro).
- **Notificações** (só logado): solicitações chegam aos admins, aprovação
  chega ao solicitante, criar/editar/remover avisa os admins; badge de não
  lidas, marcar uma/todas como lidas. A lista separa **não lidas** e **já lidas**,
  usa ícone por tipo e tempo relativo ("há 3 horas", "ontem") com a data completa
  no `title`; a ação de marcar uma como lida fica em cada item e o estado vazio
  explica o que aparece ali. A aba só aparece após o login.
- **Configurações**: tema claro/escuro para todo mundo (externo e interno,
  com ou sem login); logado ganha **Sua conta**, que edita nome completo e nome
  de usuário e mostra o perfil de acesso, o e-mail da conta e o escopo (sem senha:
  identidade Google ou login local)
- **E-mails clicáveis**: toda coluna de e-mail abre o app de e-mail (mailto)
- **Imprimir / Salvar PDF**: botão aparece após selecionar uma comarca e
  imprime todos os contatos do nível atual (comarca, fórum, unidade ou setor);
  Dashboard e Registro têm botão próprio; folha limpa em A4

## Stack
- Backend: Python **3.15.2** — versão exata do demo, fixada em `render.yaml` (`PYTHON_VERSION`) e
  testada pelo CI —, somente biblioteca padrão (`http.server` + `sqlite3`) — zero dependências
- Frontend: HTML + CSS + JS puro (sem framework); mapa com Leaflet via CDN
- Banco: SQLite local (`contatos.db`, criado na primeira execução) com 1.802 contatos
  (1.516 nas 69 comarcas e 286 da estrutura central), vindos da base mascarada versionada.
  Os dois blocos batem com o catálogo oficial da Corregedoria: 286 é o número de contatos da
  Sede no catálogo de ramais de 28/08/2026 (179 nós), conferido em 12/11/2026 — a inclusão da
  estrutura central em `/api/contatos` é decisão registrada, não regressão. O seed é gravado na
  ordem de leitura do catálogo (`idx` 0…1.801: fórum antes das unidades, cada unidade seguida
  dos seus setores, rótulo agrupado no primeiro lugar), e `/api/contatos` ordena por `ordem_idx`

## Como rodar
```bash
SIMULACAO_AUTO_APROVAR=1 DEMO_LOGIN=1 ADMIN_EMAILS=seu@gmail.com python3 app.py
# pública: http://localhost:8000   admin: http://localhost:8000/admin
bash teste_rapido.sh                            # códigos do fluxo completo (encerra o que estiver na 8000)
python3 -m unittest discover -s tests -t . -v   # com o servidor no ar
cd tests/fumaca && npm ci && npx playwright install chromium && node smoke.mjs
```
O botão de demonstração só aparece com `DEMO_LOGIN=1`; sem a flag, a rota
`/api/demo-login` responde `404`. A variável `DOMINIOS_PERMITIDOS` é opcional:
vazia (o padrão do demo) mantém a entrada aberta; com `tjes.jus.br`, o login
Google recusa e-mail de outro domínio antes de criar a conta. Os testes batem na
API por HTTP e leem
`SIMULACAO_AUTO_APROVAR`, `DEMO_LOGIN` e `ADMIN_EMAILS`
do **ambiente de quem roda**, não do processo que serve. A contagem muda por perna
(o `medir-modos-testes.sh` roda as três), medidas com Python 3.15.2:

| Ambiente de quem roda | Resultado |
|---|---|
| `SIMULACAO_AUTO_APROVAR=1` com `ADMIN_EMAILS` | 102 rodando, 1 pulado (`Ran 103`) — o pulado é a classe `TestSomenteLeitura`, que só vale no modo 0 |
| `SIMULACAO_AUTO_APROVAR=1` sem `ADMIN_EMAILS` | 101 rodando, 2 pulados (`Ran 103`) — a classe acima e `test_admin_na_allowlist_recebe_admin` |
| `SIMULACAO_AUTO_APROVAR=0` com `ADMIN_EMAILS` | 102 rodando, 2 pulados (`Ran 104`) — `test_cadeia_completa_com_limpeza` e a classe `TestAdminPorAllowlist` |

No modo 0 pulam `test_cadeia_completa_com_limpeza` e a classe
`TestAdminPorAllowlist` inteira — **mesmo com `ADMIN_EMAILS` exportado**, porque a
causa é a flag, não a allowlist. E o `unittest` conta a classe pulada como **um**
skip, embora ela tenha mais de um teste: por isso o `Ran N` não soma os casos e
`skipped=2` no modo 0 não quer dizer "dois testes pulados". O CI roda as duas
pernas em paralelo.

O número de casos vive em quatro lugares que não se leem entre si — este README, a
cartilha em HTML, o PDF dela e o rótulo `esperado:` do `medir-modos-testes.sh` — e
já ficou para trás mais de uma vez. `scripts/contagens.json` é a fonte única;
`scripts/conferir-contagens.py` varre **todo** `*.md` e `*.html` versionado atrás
de "N casos" (documento novo entra na conferência sozinho), confere esta tabela, a
fumaça, o PDF e os rótulos, e falha quando discordam. O CI roda isso antes dos
testes e, antes ainda, só `tests/test_integridade_dados.py`: base quebrada aparece
em segundos, não no fim da suíte.

### Fumaça e acessibilidade (navegador real)
Os testes de Python batem na API e conferem o HTML servido; não provam que o
JavaScript monta a tela. Cinco scripts Playwright fazem isso num Chromium real,
numa cópia temporária do app: o caminho completo (Reconfirmar → primeira linha da
fila → CSV → gráfico) mais o que o visitante vê no modo somente leitura — **44
verificações** no `smoke.mjs`; a fila vazia e a fila filtrada do gestor; a primeira entrada
de quem abre o demo (consulta → portão → admin/gestor → pedido desligado); o
primeiro acesso do usuário interno (modal do nome → pedido de comarca → aprovação
→ F5 em Minha gestão com edição liberada); e a acessibilidade medida — nome
acessível, foco por Tab e contraste WCAG AA nos dois temas (10 checagens), que
corrigiu três contrastes do tema escuro. O que cada script faz, o cache dos
estáticos (`?v=`) e o bug que a fumaça pegou na primeira execução estão em
[`docs/testes.md`](docs/testes.md).

## Fluxo de contribuição e CI

Nada entra na `master` por push direto. O caminho é sempre:

```
issue (problema) → branch → commits semânticos → PR ("Closes #N") → CI verde → squash merge
```

- **Issue primeiro.** Os formulários de bug e de ideia pedem problema, trade-off e definição de
  pronto; issue em branco não existe. Ideia registrada aqui não é compromisso — este repositório
  está fechado e a evolução acontece no [v3](https://github.com/EnzoMoulin/diretorio-contatos-v3).
- **PR com `Closes #N`.** O merge fecha a issue sozinho: o problema e o código que o resolveu ficam
  no mesmo fio do histórico. `Refs #N` quando a mudança só encosta na issue.
- **Descrição do PR com trade-offs**, não só a lista de arquivos.
- **Checks obrigatórios no ruleset `protege-default`** — PR vermelho não tem botão de merge.

| Job / passo de `.github/workflows/testes.yml` | O que prova |
| :--- | :--- |
| job `testes (SIMULACAO_AUTO_APROVAR=1)` | os 102 casos no modo de avaliação, com fila e aprovação ativas |
| job `testes (SIMULACAO_AUTO_APROVAR=0)` | os mesmos casos no modo do demo publicado (somente leitura) |
| passo `e-mails dos fóruns`, nos dois jobs de `test` | os 72 e-mails de cabeçalho do catálogo de comarcas de junho/2026 (fixture `docs/catalogo-emails-foruns.json`; 69 preenchidos e Prainha, Serra e Cachoeiro vazios) contra o seed |
| job `fumaça do admin (navegador real)` | 44 checagens do `smoke.mjs` (Reconfirmar, CSV, gráfico) + fila vazia e fila filtrada do gestor no `smoke-fila` |
| passo `fumaça da entrada`, no mesmo job | consulta pública → portão do demo → admin/gestor → formulário de pedido desligado |
| passo `fumaça do primeiro acesso`, no mesmo job | modal do nome → pedido de comarca → aprovação em Solicitações → F5 em Minha gestão com edição liberada |
| passo `acessibilidade medida`, no mesmo job | 10 checagens de nome acessível, foco por Tab e contraste WCAG AA nos dois temas |

O workflow também confere o hash do screencast e as contagens declaradas antes de rodar a suíte:
número errado em documento não é problema que teste de comportamento resolva.

## Roadmap

As três lacunas de evidência que existiam — cobertura de linha, latência sob carga e
e-mail por API HTTP — foram medidas e fechadas em 07/12/2026; os números e os comandos
estão em [`docs/testes.md`](docs/testes.md). Não há issue aberta. O demo público da v2 está
suspenso desde 22/12/2026 (o v3 ocupa o lugar no Render free); localmente roda em modo somente
leitura.

A evolução de produto — busca com sinônimos, mapa, `/ramais`, paridade de contrato — está no
repositório da v3, não aqui.

## Hospedagem (pôr no ar)
Só stdlib: sem `pip install`. No Render (gratuito) o serviço nasce do
`render.yaml` (`INTRANET_ONLY=0`, `LOCAL_LOGIN=0`, `SIMULACAO_AUTO_APROVAR=0`,
`DOMINIOS_PERMITIDOS` vazio no demo, `PORT` do ambiente, health check em
`/healthz` — 200 sem tocar no banco, para seed
lento não ser lido como serviço morto). O passo a passo completo, as decisões e o
checklist de validação estão na [cartilha de deploy](docs/cartilha-deploy.html)
(também em PDF); aqui fica só o que muda a leitura do demo.

> **Sucessor:** o v3 (Laravel + TALL, com Postgres gerenciado no Neon e um único
> serviço Docker) entrou no ar em 22/12/2026 em
> [diretorio-contatos-v3.onrender.com](https://diretorio-contatos-v3.onrender.com/) e ocupa o
> lugar deste serviço no Render free; a v2 foi **suspensa** — não apagada. Este repositório
> continua público, e este README aponta para o v3.

- **Banco efêmero:** `contatos.db` nasce do seed mascarado a cada boot limpo;
  usuários, pedidos e aprovações não sobrevivem ao restart, e como o demo é somente
  leitura a vitrine sempre abre íntegra.
- **Dorme:** 15 minutos sem tráfego e cerca de 1 minuto para acordar. A espera é por
  serviço: um único app no ar resolve a cota (750 h de instância por mês por
  workspace; um serviço sempre ativo já consome ~730 h), não o cold start. O
  primeiro acesso pode levar um minuto; os seguintes são imediatos.
- **Somente leitura:** pedido de acesso fica pendente e só o dono aprova em
  `/admin → Solicitações`. Admin nunca vem de "primeiro login": só da allowlist
  `ADMIN_EMAILS` — sem ela ninguém é admin. O link para divulgar é `/` (público,
  sem login); `/admin` depende de conta Google e, com a tela de consentimento em
  "Testing", só entram os usuários de teste do projeto — o client OAuth tipo Web
  (origem + redirect `/oauth/callback`) está no passo 04 da cartilha.
- **Privacidade é teste, não promessa:** `tests/test_sem_telefone_real.py` varre o
  seed e os arquivos versionados e falha o CI se aparecer telefone fora da máscara
  `XXXX` (ou do bloco fictício `3333-00NN`) — e, no seed, se um rótulo virar
  **nome de pessoa** (a base de demonstração usa `Gabinete de Desembargador 01`).
  A limpeza se confere sozinha a cada push, em vez de depender de alguém lembrar.

## Como avaliar (2 minutos)
1. Suba o demo local (§Como rodar) e abra [http://localhost:8000](http://localhost:8000) (sem login): clique no mapa, use a busca, favorite e imprima um contato. O demo público da v2 está suspenso desde 22/12/2026; o do v3 está em [diretorio-contatos-v3.onrender.com](https://diretorio-contatos-v3.onrender.com/).
2. Navegue comarca → fórum → unidade → setor: a consulta é o produto, e a árvore abre no nível que você clicar.
3. Para o painel, clique em **Acesso administrativo** — no rodapé da barra lateral da consulta ou no rodapé da página — e escolha **administrador** ou **gestor** no portão. Se você abrir `/admin` direto e ficar sem sessão, o próprio aviso de demonstração, no alto da lista, traz os botões **Entrar como administrador** e **Entrar como gestor**, que entram direto. O demo é **somente leitura**: a escrita fica desligada e cada botão explica o que faria; um pedido de acesso feito com conta Google real fica pendente, esperando aprovação manual, como em produção. O gestor cai em **Minha gestão**, com as raízes do escopo dele separadas da consulta; o admin cai no **Dashboard** com a base inteira. As telas de gestão — minha gestão, o pedido de locais, painel, solicitações com pedido pendente e registro de alterações — estão nas capturas do topo.
4. Quer ver o app em 36 segundos? O [screencast](#demonstração) e as capturas estão no topo do README. O arquivo é conferível: na raiz do repositório, `sha256sum -c docs/demo-fluxo.sha256` responde `docs/demo-fluxo.mp4: OK` — `SUCESSO` se o sistema estiver em português. Qualquer outra resposta significa que o arquivo não é o que foi gravado.
5. Para ver o fluxo ao vivo (login, aprovação, edição com registro), me chame no LinkedIn ([linkedin.com/in/enzodadaltomoulin](https://linkedin.com/in/enzodadaltomoulin)).

Privacidade: o demo guarda o e-mail e o nome da sua conta Google só enquanto o servidor estiver ativo; o banco é recriado do seed a cada boot limpo, então esses dados somem no reinício. O que é tratado, por quê e por quanto tempo está na [Política de Privacidade](docs/privacidade.html) e nos [Termos de Uso](docs/termos.html).

## E-mail de verdade (opcional)
Sem provedor configurado, os avisos ficam só dentro do sistema. O envio é por **API HTTP**
(o plano free do Render bloqueia SMTP nas portas 25/465/587), com dois provedores
embutidos: Brevo (padrão) e Resend. Crie a chave no painel do provedor, verifique o
remetente e rode:
```bash
EMAIL_API_KEY=xkeysib-... EMAIL_FROM=avisos@seudominio.com EMAIL_PROVEDOR=brevo python3 app.py
```
`EMAIL_PROVEDOR=resend` troca o endpoint; `EMAIL_FROM` precisa ser um remetente
verificado na conta. Pedido novo vai para os admins; aprovação, para o solicitante.
Falha de envio não quebra o fluxo: a função devolve `False`, a aprovação continua e o
aviso fica no sistema. No Render, as três variáveis vão no painel (a chave nunca no
repositório) e o `render.yaml` só declara os nomes.

## Login local (só dev/testes)
O login por usuário/senha (`/api/login`, `admin`/`admin123`) existe para testes
automatizados e avaliação sem Google. `admin`/`admin123` são credenciais de
demonstração: ficam desativadas no deploy, que roda com `LOCAL_LOGIN=0` (as
rotas somem com 404). As senhas usam PBKDF2-HMAC-SHA256
com salt; hashes sha256 legados são convertidos no primeiro login.

## Endpoints
| Método | Rota | Auth | Descrição |
|---|---|---|---|
| GET | `/api/hierarquia` | não | árvore completa (comarca → fórum → unidade → setor → contato) |
| GET | `/api/comarcas` | não | comarcas + contagens |
| GET | `/api/foruns?comarca_id=` | não | fóruns da comarca |
| GET | `/api/unidades?forum_id=` | não | unidades do fórum |
| GET | `/api/setores?unidade_id=` | não | setores da unidade |
| GET | `/api/contatos?q=&setor_id=&unidade_id=&forum_id=&comarca_id=` | não | lista/busca com escopo |
| GET | `/api/contatos/<id>` | `X-Admin-Token` | um contato, com o caminho até a comarca (só no seu escopo) |
| GET | `/api/me` | `X-Admin-Token` | usuário + flag admin + escopo + selo do perfil (`perfil_rotulo`, curto) e lista completa dos escopos (`perfil_lista`; o `title` do selo usa até três e, acima disso, aponta para Configurações) |
| POST | `/api/me/conta` | `X-Admin-Token` | edita o próprio nome completo e nome de usuário (3–40, letras sem acento, números, `.`, `-` ou `_`; único) |
| POST | `/api/me/nome` | `X-Admin-Token` | grava o nome no primeiro acesso (2–120 caracteres, espaços normalizados) |
| GET | `/api/historico` | `X-Admin-Token` (admin) | últimas 50 alterações, com o autor de cada uma |
| GET | `/api/historico/mensal` | `X-Admin-Token` (admin) | série de 12 meses (meses vazios com zero) e totais por ação — alimenta o gráfico do Registro |
| GET | `/oauth/login` | não | inicia login com Google |
| GET | `/oauth/callback` | não | retorno do Google → sessão |
| POST | `/api/logout` | token | encerra a sessão |
| POST | `/api/login` | não | dev/testes `{usuario, senha}` → `{token}` (só `LOCAL_LOGIN=1`) |
| POST | `/api/contatos` | `X-Admin-Token` | cria em `setor_id`, ou em `forum_id`/`comarca_id`/`unidade_id` (contato geral, resolvido no setor virtual) — só no seu escopo |
| POST | `/api/contatos/<id>/conferir` | `X-Admin-Token` | marca o contato como conferido: grava autor e data e registra a ação no histórico (só no seu escopo) |
| PUT | `/api/contatos/<id>` | `X-Admin-Token` | edita nome, cargo, telefone e e-mail (só no seu escopo) |
| DELETE | `/api/contatos/<id>` | `X-Admin-Token` | remove (só no seu escopo) |
| POST | `/api/uteis` | `X-Admin-Token` (admin) | cria telefone útil `{nome, tipo, valor}` |
| PUT | `/api/uteis/<uid>` | `X-Admin-Token` (admin) | edita nome, tipo e valor |
| DELETE | `/api/uteis/<uid>` | `X-Admin-Token` (admin) | remove |
| POST | `/api/uteis/<uid>/conferir` | `X-Admin-Token` (admin) | marca como conferido hoje (autor e data no histórico) |
| POST | `/api/pedidos` | token | solicita acesso (com local) |
| GET | `/api/pedidos` | `X-Admin-Token` (admin) | pendentes (com local pedido) |
| POST | `/api/pedidos/<id>/aprovar` | `X-Admin-Token` (admin) | aprova, cria usuário e concede escopo |
| POST | `/api/pedidos/<id>/recusar` | `X-Admin-Token` (admin) | recusa com motivo (notifica + e-mail) |
| GET | `/api/meus-pedidos` | `X-Admin-Token` | meus pedidos + motivo de recusa |
| GET | `/api/usuarios` | `X-Admin-Token` (admin) | usuários + último login + nº de locais |
| POST | `/api/usuarios/<id>/ativo` | `X-Admin-Token` (admin) | ativa/desativa (`{"ativo":0/1}`); desativar revoga as sessões abertas |
| GET | `/api/busca?q=` | não | busca FTS5 com highlight (autocomplete) |
| POST | `/api/backup` | `X-Admin-Token` (admin) | gera `backups/diretorio-*.db` (VACUUM INTO) |
| GET | `/api/backup/<arq>` | `X-Admin-Token` (admin) | baixa o `.db` gerado |
| GET | `/api/resumo` | `X-Admin-Token` (admin) | totais por fórum/unidade/setor + últimos 5 + pendentes + saúde |
| POST | `/api/me/senha` | `X-Admin-Token` | troca a própria senha (só `LOCAL_LOGIN=1`) |
| GET | `/api/notificacoes` | `X-Admin-Token` | minhas notificações + `nao_lidas` |
| POST | `/api/notificacoes/lida` | `X-Admin-Token` | marca uma como lida (`{"id"}`) |
| POST | `/api/notificacoes/lidas` | `X-Admin-Token` | marca todas como lidas |

## Fase 1 — MVP corporativo (Google Apps Script)
Implementação validada no ecossistema Workspace (auth Google, papéis,
hierarquia, auditoria). Repositório privado (código institucional) — o arco
técnico está documentado acima, em
[Estudo de caso](#estudo-de-caso-v1--v2--v3).

## Experiência de uso (detalhes)
- **Favoritos** (aba na sidebar + estrela em cada contato, com contador): salvos no navegador, em ordem A–Z, com filtro próprio, impressão, exportação CSV, download de todos em um `.vcf` e limpeza com confirmação
- **Baixar contato (.vcf)**: cada contato gera o cartão para importar na agenda do celular
- **Link direto**: cada contato tem URL `?contato=id` que abre direto nele com destaque; no celular abre o menu de compartilhar do sistema
- **Exportar CSV**: botão na barra acima do painel, ao lado de Reconfirmar, baixa o que está na tela — `Nome;Tipo;Valor;Fonte;Desde;Conferido em;Conferido por` — com BOM para o Excel; coluna vazia significa "não registrado" (contato sem fonte, nunca conferido); sem contato na tela ele não é um clique morto — numa unidade ou setor sem contato o botão fica cinza com o motivo no `title` e no `aria-label`, e nas telas de navegação sai de cena; na unidade vazia a barra ainda traz "Novo contato" ao lado dele, para a ação que resolve o estado ficar no mesmo lugar do aviso
- **Busca de verdade**: `/` foca o campo, setas navegam, Enter abre, Esc fecha; termo grifado nos resultados e semântica de combobox para leitor de tela; opção ativa anunciada
- **Mobile de verdade**: até 900px a sidebar vira gaveta (hambúrguer por vista, fecha no Esc e ao trocar de aba) e o mapa ganha altura mínima — validado em render headless 390px
- **Acessibilidade medida**: pares de cor auditados no WCAG AA (4.5+), anel de foco visível, skip-link para o conteúdo, `reduced-motion` respeitado em tudo, favicon e `theme-color`
- **Impressão limpa**: cabeçalho com data/hora de geração; fixos da tela (skip-link, avisos) não saem no papel

## Estrutura
```
app.py                 backend + API (stdlib, com escopo por local)
frontend/public.html   consulta pública (busca + camadas + mapa + modal)
frontend/public.js     lógica da consulta pública
frontend/admin.html    área administrativa (consulta + modais)
frontend/admin.js      estados de acesso + gestão por escopo + solicitações + registro
frontend/mapa.js       mapa Leaflet compartilhado (densidade + clique filtra)
frontend/style.css     tema (paleta, tipografia e componentes)
frontend/geodata/      malha municipal do ES (GeoJSON do IBGE, procedência no LEIAME.md)
docs/testes.md         cada script de teste, o cache ?v= e a conferência de contagens
docs/cartilha-deploy.html  runbook de deploy (com o PDF ao lado)
docs/demo-fluxo.mp4    screencast do fluxo completo (com o .sha256)
```

## Licença
© Enzo Francisco Costa Dadalto Moulin — todos os direitos reservados. Projeto de portfólio: sem licença
de uso, cópia ou redistribuição. Os termos completos estão em [`LICENSE`](LICENSE).

Exceção: a malha municipal em `frontend/geodata/` é dado público do IBGE,
publicado pelo projeto [geodata-br](https://github.com/tbrugz/geodata-br) sob
CC0 1.0 (domínio público) — procedência e commit no `frontend/geodata/LEIAME.md`.
