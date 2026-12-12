#!/usr/bin/env node
/**
 * Fumaça da primeira entrada no demo — o caminho do recrutador.
 *
 * A suíte de Python prova a API e o HTML servido; ela não vê o portão do demo,
 * que é montado pelo JavaScript a partir de `/api/config` e de `/api/me`. Este
 * teste abre o app como quem chega pela primeira vez, sem token:
 *
 *   1. consulta pública em `/`, com o atalho "Acesso administrativo" na sidebar;
 *   2. `/admin` sem sessão: o portão com os dois perfis do demo;
 *   3. "Entrar como administrador": Dashboard, menus de admin e banner de demo;
 *   4. "Sair" e "Entrar como gestor": Minha gestão com o escopo de Vitória;
 *   5. "Solicitar locais": o formulário abre inteiro, mas o envio está desligado
 *      e a árvore já marca Vitória como coberta.
 *
 * Roda com `DEMO_LOGIN=1`, `SIMULACAO_AUTO_APROVAR=0` e `LOCAL_LOGIN=0` — as
 * flags do `render.yaml` —, numa cópia descartável. Nunca toca no `contatos.db`
 * do dono. O login local fica desligado de propósito: o caminho testado é o do
 * portão, não o atalho da suíte.
 *
 * Uso:
 *   cd tests/fumaca && node smoke-entrada.mjs   (PW_HEADED=1 para ver)
 */
import { chromium } from 'playwright';
import { rmSync } from 'node:fs';
import { copiarApp, esperar, subirServidor } from './comum.mjs';

const falhas = [];
const ok = m => console.log('  ok   ' + m);
const falha = m => { falhas.push(m); console.log('  FALHA ' + m); };
const conferir = (cond, m) => cond ? ok(m) : falha(m);
const texto = async loc => ((await loc.textContent()) || '').replace(/\s+/g, ' ').trim();

/** Erros de console da página, com o ruído de CDN (Leaflet/tiles) filtrado. */
function ligarErros(pagina, erros) {
  pagina.on('pageerror', e => erros.push('pageerror: ' + e.message));
  pagina.on('console', m => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/unpkg\.com|tile\.openstreetmap|ERR_(BLOCKED|INTERNET|CONNECTION|NAME_NOT_RESOLVED)/.test(t)) return;
    const onde = (m.location() && m.location().url) || '';
    erros.push('console: ' + t + (onde ? ' @ ' + onde : ''));
  });
}

async function main() {
  const pasta = copiarApp('dc2-entrada-');
  let servidor;
  let navegador;
  try {
    servidor = await subirServidor(pasta, false, m => falhas.push(m), {
      DEMO_LOGIN: '1',
      LOCAL_LOGIN: '0',
      INTRANET_ONLY: '0'
    });
    if (!await esperar(servidor.base + '/healthz')) {
      throw new Error('servidor não respondeu em 40 s\n' + servidor.log().slice(-2000));
    }
    console.log('servidor: ' + servidor.base + ' (cópia em ' + pasta + ')');

    navegador = await chromium.launch({ headless: !process.env.PW_HEADED });
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
    const pagina = await ctx.newPage();
    const erros = [];
    ligarErros(pagina, erros);

    // ---- 1) consulta pública: a porta de entrada e o atalho ----
    console.log('\n1) consulta pública → atalho do acesso administrativo');
    await pagina.goto(servidor.base + '/', { waitUntil: 'domcontentloaded' });
    const atalho = pagina.locator('.sidebar-admin-link');
    await atalho.waitFor({ state: 'visible', timeout: 15000 });
    conferir(await atalho.isVisible(), 'a consulta pública mostra "Acesso administrativo" na sidebar');
    conferir((await atalho.getAttribute('href')) === '/admin', 'o atalho aponta para /admin');
    conferir((await texto(pagina.locator('.sidebar-admin-demo'))) === 'demo',
      'o atalho leva o selo "demo", para não se confundir com o sistema oficial');
    conferir(await pagina.locator('footer a[href="/admin"]').isVisible(),
      'o rodapé mantém a segunda entrada para /admin');
    await atalho.click();
    await pagina.waitForURL('**/admin', { timeout: 15000 });
    ok('clicar no atalho chega ao /admin');

    // ---- 2) portão do demo, sem sessão ----
    console.log('\n2) portão do demo (sem sessão)');
    const portao = pagina.locator('#demo-side');
    await portao.waitFor({ state: 'visible', timeout: 15000 });
    conferir((await texto(pagina.locator('.demo-side-title'))) === 'Acesso administrativo',
      'o portão se chama "Acesso administrativo"');
    conferir(/escrita fica desligada/.test(await texto(pagina.locator('.demo-side-nota'))),
      'a nota do portão avisa que a escrita está desligada');
    conferir((await texto(pagina.locator('#btn-demo .demo-side-btn-top'))) === 'Entrar como administrador',
      'o primeiro perfil é o administrador');
    conferir((await texto(pagina.locator('#btn-demo .demo-side-btn-sub'))) === 'Todos os locais',
      'o subtítulo do administrador diz "Todos os locais"');
    conferir((await texto(pagina.locator('#btn-demo-gestor .demo-side-btn-top'))) === 'Entrar como gestor',
      'o segundo perfil é o gestor');
    conferir((await texto(pagina.locator('#btn-demo-gestor .demo-side-btn-sub'))) === 'Exemplo de escopo: Vitória',
      'o subtítulo do gestor dá o exemplo de Vitória');
    const real = pagina.locator('#demo-side .demo-side-rodape a');
    conferir((await real.getAttribute('href')) === '/oauth/login',
      'o rodapé do portão leva ao login real, para quem tem conta');
    conferir(await pagina.locator('#who-line').isHidden(),
      'a linha "Sem acesso administrativo" some quando o portão está no lugar');
    conferir(await pagina.locator('#btn-pedir').isHidden(),
      'o pedido de acesso real some no portão');
    conferir(await pagina.locator('#btn-entrar').isHidden(),
      'o botão de entrar some no portão');
    // O #5 da revisão de 10/12: sem sessão, a lista oferecia um "Solicitar este
    // local" por cartão (70 links para o login do Google) e os perfis do demo
    // só existiam no rodapé da sidebar. Agora o aviso traz os dois perfis.
    conferir(await pagina.locator('#aviso-acesso').isVisible(),
      'sem sessão, o aviso de demonstração oferece os dois perfis do demo');
    conferir((await texto(pagina.locator('#aviso-acesso-admin'))) === 'Entrar como administrador',
      'o aviso tem o botão "Entrar como administrador"');
    conferir((await texto(pagina.locator('#aviso-acesso-gestor'))) === 'Entrar como gestor',
      'o aviso tem o botão "Entrar como gestor"');
    conferir((await pagina.locator('#lista [data-solloc]').count()) === 0,
      'sem sessão, nenhum cartão oferece "Solicitar este local"');

    // ---- 2b) celular: o aviso entra no demo com um toque ----
    // A versão de 12/12 só movia o foco para o portão da sidebar. O teste conferia
    // o foco — um efeito que ninguém vê — e passava com o botão "mudo" no desktop.
    // Agora o critério é o que o visitante enxerga: a sessão nasce e os botões somem.
    console.log('\n2b) celular: o aviso entra no demo com um toque');
    const ctxCel = await navegador.newContext({
      viewport: { width: 375, height: 667 }, isMobile: true, hasTouch: true });
    try {
      const cel = await ctxCel.newPage();
      const errosCel = [];
      ligarErros(cel, errosCel);
      await cel.goto(servidor.base + '/admin', { waitUntil: 'domcontentloaded' });
      await cel.locator('#aviso-acesso-admin').waitFor({ state: 'visible', timeout: 15000 });
      const larguraCel = await cel.evaluate(() => window.innerWidth);
      const bAdmin = await cel.locator('#aviso-acesso-admin').boundingBox();
      const bGestor = await cel.locator('#aviso-acesso-gestor').boundingBox();
      conferir(!!bAdmin && !!bGestor && bAdmin.x >= 0 && bGestor.x + bGestor.width <= larguraCel,
        'no celular os dois botões do aviso cabem na largura da tela');
      const bTexto = await cel.locator('.aviso-demo-texto').boundingBox();
      const bFechar = await cel.locator('#aviso-demo-x').boundingBox();
      conferir(!!bTexto && !!bFechar && bFechar.y < bTexto.y + bTexto.height,
        'no celular o "×" fica na linha do texto, não sozinho embaixo');
      conferir(!(await cel.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)),
        'sem rolagem horizontal no celular');
      await cel.locator('#aviso-acesso-gestor').tap();
      await cel.locator('#aviso-acesso').waitFor({ state: 'hidden', timeout: 20000 });
      ok('um toque em "Entrar como gestor" no celular some com os botões do aviso');
      conferir(await cel.evaluate(() => !!localStorage.getItem('contatos-token')),
        'o toque criou a sessão demo no celular');
      errosCel.forEach(e => erros.push('celular: ' + e));
    } finally {
      await ctxCel.close();
    }

    // ---- 3) administrador: Dashboard e menus de admin ----
    console.log('\n3) entrar como administrador (pelo botão do aviso)');
    await pagina.locator('#aviso-acesso-admin').click();
    await pagina.locator('#who-line', { hasText: 'demo-admin' })
      .waitFor({ state: 'visible', timeout: 20000 });
    ok('a sessão demo-admin entra');
    await pagina.locator('#view-dashboard').waitFor({ state: 'visible', timeout: 15000 });
    const dashboardPronto = await pagina.waitForFunction(
      () => document.querySelectorAll('#dash-cards .dash-card').length > 0,
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(dashboardPronto, 'o Dashboard carregou os cartões da base');
    conferir(await pagina.locator('#menu-dash').isVisible(),
      'o menu Dashboard aparece para o administrador');
    conferir(await pagina.locator('#menu-gestao').isHidden(),
      'o menu Minha gestão não aparece para o administrador');
    conferir(await pagina.locator('#menu-sol').isVisible(),
      'Solicitações aparece para o administrador');
    conferir(await pagina.locator('#menu-usu').isVisible(),
      'Usuários aparece para o administrador');
    conferir(await pagina.locator('#menu-reg').isVisible(),
      'Registro aparece para o administrador');
    conferir(await pagina.locator('#btn-pedir-locais').isHidden(),
      'quem vê todos os locais não recebe o botão "Solicitar locais"');
    conferir(await pagina.locator('#aviso-demo').isVisible(),
      'o banner de modo demonstração aparece');
    conferir((await pagina.locator('body').getAttribute('data-demo')) === '1',
      'o corpo da página está marcado como demo');
    conferir(await pagina.locator('#demo-side').isHidden(),
      'o portão desaparece depois do login');
    conferir(/demo-admin@/.test(await texto(pagina.locator('#who-mail'))),
      'a sidebar mostra o e-mail da conta demo');

    // ---- 3b) sair devolve o portão ----
    console.log('\n3b) sair devolve o portão');
    await pagina.locator('#btn-sair').click();
    await portao.waitFor({ state: 'visible', timeout: 15000 });
    ok('sair devolve o portão do demo');
    conferir(await pagina.locator('#who-line').isHidden(),
      'sem sessão, a identidade some de novo');

    // ---- 4) gestor: Minha gestão com Vitória ----
    console.log('\n4) entrar como gestor');
    await pagina.locator('#btn-demo-gestor').click();
    await pagina.locator('#who-line', { hasText: 'demo-gestor' })
      .waitFor({ state: 'visible', timeout: 20000 });
    ok('a sessão demo-gestor entra');
    await pagina.locator('#view-minha-gestao').waitFor({ state: 'visible', timeout: 15000 });
    const gestaoPronta = await pagina.waitForFunction(
      () => /Vitória/.test((document.getElementById('mg-sub') || {}).textContent || ''),
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(gestaoPronta, 'Minha gestão mostra o escopo de Vitória');
    conferir((await pagina.locator('#mg-resumo .mg-chip').count()) >= 4,
      'o resumo do escopo tem os chips de locais e contatos');
    conferir(await pagina.locator('#menu-gestao').isVisible(),
      'o menu Minha gestão aparece para o gestor');
    conferir(await pagina.locator('#menu-dash').isHidden(),
      'o Dashboard não aparece para o gestor');
    conferir(await pagina.locator('#menu-sol').isHidden(),
      'Solicitações é do administrador, não do gestor');
    conferir(await pagina.locator('#menu-usu').isHidden(),
      'Usuários é do administrador, não do gestor');
    conferir(await pagina.locator('#menu-meus').isVisible(),
      'Meus pedidos aparece para quem tem escopo parcial');
    conferir(await pagina.locator('#btn-pedir-locais').isVisible(),
      'o gestor recebe o botão "Solicitar locais"');
    conferir(await pagina.locator('#aviso-demo').isVisible(),
      'o banner de demonstração continua visível');
    conferir((await pagina.locator('body').getAttribute('data-demo')) === '1',
      'o corpo continua marcado como demo');

    // ---- 5) o formulário de pedido abre, mas o envio está desligado ----
    console.log('\n5) solicitar locais no modo demonstração');
    await pagina.locator('#btn-pedir-locais').click();
    await pagina.locator('#view-pedido').waitFor({ state: 'visible', timeout: 15000 });
    conferir((await texto(pagina.locator('#view-pedido .fa-head h2'))) === 'Solicitar acesso a locais',
      'o formulário abre no modo "Solicitar acesso a locais"');
    const arvorePronta = await pagina.waitForFunction(
      () => document.querySelectorAll('#p-arvore .fa-loc').length >= 60,
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(arvorePronta, 'a árvore de locais carregou as comarcas');
    conferir((await texto(pagina.locator('#ped-dica'))).includes('somente leitura'),
      'o aviso do formulário diz que o ambiente é somente leitura');
    conferir(await pagina.locator('#p-enviar').isDisabled(),
      'o botão "Enviar pedido" está desabilitado no demo');
    conferir(await pagina.locator('#ped-demo-nota').isVisible(),
      'a nota do modo demonstração aparece no formulário');
    conferir((await texto(pagina.locator('#ped-demo-nota'))).includes('desligado'),
      'a nota explica que o envio está desligado');
    const vitoria = pagina.locator('#p-arvore .fa-loc', { hasText: 'Vitória' }).first();
    conferir((await vitoria.count()) > 0, 'Vitória aparece na árvore de locais');
    conferir(await vitoria.evaluate(el => el.classList.contains('fa-loc--liberado')),
      'a linha de Vitória leva o selo de local já liberado');
    conferir(await vitoria.locator('input.fa-loc-check').isDisabled(),
      'o local já coberto pelo escopo vem marcado e travado');

    await pagina.waitForTimeout(300);
    conferir(erros.length === 0,
      'nenhum erro de JS no console' + (erros.length ? ': ' + erros.join(' | ') : ''));
    if (process.env.CAPTURA) {
      await pagina.screenshot({ path: process.env.CAPTURA, fullPage: false });
      console.log('  captura: ' + process.env.CAPTURA);
    }
    await ctx.close();
  } finally {
    if (navegador) await navegador.close().catch(() => {});
    if (servidor) await servidor.parar().catch(() => {});
    rmSync(pasta, { recursive: true, force: true });
  }

  console.log('');
  if (falhas.length) {
    console.log('FUMAÇA DA ENTRADA FALHOU (' + falhas.length + ')');
    falhas.forEach(f => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('FUMAÇA DA ENTRADA OK');
}

main().catch(e => { console.error(e); process.exit(2); });
