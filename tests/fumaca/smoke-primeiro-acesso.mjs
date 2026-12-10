#!/usr/bin/env node
/**
 * Fumaça do primeiro acesso do usuário interno.
 *
 * A suíte de Python prova o contrato: `usuario_google` cria a conta sem nome,
 * `/api/me` devolve `precisa_nome`, o pedido responde 400 enquanto o cadastro
 * não fecha e o mesmo token enxerga o escopo depois da aprovação. O que ela não
 * vê é a tela que o usuário interno percorre:
 *
 *   1. `/admin` abre o modal "Complete seu cadastro" e esconde os menus;
 *   2. salvar o nome destrava a consulta e libera "Solicitar locais";
 *   3. o pedido de uma comarca (Vitória) fica pendente no modo 0;
 *   4. o administrador aprova em Solicitações;
 *   5. o F5 do mesmo usuário cai em Minha gestão, e a consulta libera a edição
 *      do escopo.
 *
 * A conta nasce pelo caminho real (`app.usuario_google`) numa cópia
 * descartável, com `nome=''`, aprovada e sem admin. Nunca toca no `contatos.db`
 * do dono.
 *
 * Uso:
 *   cd tests/fumaca && node smoke-primeiro-acesso.mjs   (PW_HEADED=1 para ver)
 */
import { execFileSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { chromium } from 'playwright';
import { PYTHON, copiarApp, entrar, esperar, subirServidor } from './comum.mjs';

const falhas = [];
const ok = m => console.log('  ok   ' + m);
const falha = m => { falhas.push(m); console.log('  FALHA ' + m); };
const conferir = (cond, m) => cond ? ok(m) : falha(m);
const texto = async loc => ((await loc.textContent()) || '').replace(/\s+/g, ' ').trim();

const EMAIL = 'primeiro.acesso@exemplo.jus.br';
const USUARIO = 'primeiro.acesso';
const SENHA = 'segredo1';
const NOME = 'Pessoa de Teste';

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
  const pasta = copiarApp('dc2-primeiro-');
  let servidor;
  let navegador;
  let ctxAdmin;
  try {
    // ---- 0) conta nova pelo caminho real ----
    // Sobe uma vez só para o `init_db` semear a base; desliga antes de mexer no
    // SQLite. `usuario_google` é a função que o login Google usa: a conta nasce
    // aprovada, sem nome e sem admin. A senha local é só para o teste entrar.
    servidor = await subirServidor(pasta, false, m => falhas.push(m));
    if (!await esperar(servidor.base + '/healthz')) {
      throw new Error('servidor não respondeu em 40 s\n' + servidor.log().slice(-2000));
    }
    await servidor.parar();

    const preparo = `
import sqlite3, app
con = sqlite3.connect("contatos.db")
con.row_factory = sqlite3.Row
linha, motivo = app.usuario_google(con, "${EMAIL}", "")
assert linha is not None, motivo
con.execute("UPDATE usuarios SET senha_sha256=? WHERE id=?",
            (app.gerar_hash("${SENHA}"), linha["id"]))
con.commit()
print("usuario:", linha["usuario"], "| nome:", repr(linha["nome"]),
      "| admin:", linha["admin"], "| aprovado:", linha["aprovado"])
con.close()
`;
    let criada;
    try {
      criada = execFileSync(PYTHON, ['-c', preparo], {
        cwd: pasta, stdio: ['ignore', 'pipe', 'pipe']
      }).toString().trim();
    } catch (e) {
      throw new Error('preparo da conta falhou: ' +
        String((e.stderr || e.stdout || e.message)).trim());
    }
    console.log('conta de teste: ' + criada);
    conferir(/nome: ''/.test(criada) && /admin: 0/.test(criada) && /aprovado: 1/.test(criada),
      'a conta nasce aprovada, sem nome e sem admin');

    servidor = await subirServidor(pasta, false, m => falhas.push(m));
    if (!await esperar(servidor.base + '/healthz')) {
      throw new Error('servidor não respondeu em 40 s\n' + servidor.log().slice(-2000));
    }
    console.log('servidor: ' + servidor.base + ' (cópia em ' + pasta + ')');

    navegador = await chromium.launch({ headless: !process.env.PW_HEADED });
    const ctx = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
    const token = await entrar(servidor.base, USUARIO, SENHA);
    await ctx.addInitScript(t => localStorage.setItem('contatos-token', t), token);
    const pagina = await ctx.newPage();
    const erros = [];
    ligarErros(pagina, erros);

    // ---- 1) o modal do primeiro acesso, com a tela ainda fechada ----
    console.log('\n1) primeiro acesso: o modal de cadastro');
    await pagina.goto(servidor.base + '/admin', { waitUntil: 'domcontentloaded' });
    const modal = pagina.locator('#modal-nome');
    await modal.waitFor({ state: 'visible', timeout: 20000 });
    conferir((await texto(pagina.locator('#n-titulo'))) === 'Complete seu cadastro',
      'o modal pede o nome antes de liberar a tela');
    conferir((await pagina.locator('#n-nome').inputValue()) === '',
      'o campo de nome abre vazio para a conta nova');
    conferir(await pagina.locator('#btn-sair').isVisible(),
      'a conta logada pode sair sem preencher o nome');
    conferir((await texto(pagina.locator('#who-line'))).includes(USUARIO),
      'a sidebar mostra o usuário mesmo antes do nome');
    for (const id of ['menu-dash', 'menu-gestao', 'menu-sol', 'menu-usu',
                      'menu-reg', 'menu-meus', 'menu-notif']) {
      conferir(await pagina.locator('#' + id).isHidden(),
        '#' + id + ' fica escondido enquanto o cadastro não fecha');
    }

    await pagina.locator('#n-salvar').click();
    const validou = await pagina.waitForFunction(
      () => /Informe seu nome completo/.test(
        (document.getElementById('n-status') || {}).textContent || ''),
      null, { timeout: 10000 }).then(() => true).catch(() => false);
    conferir(validou, 'salvar sem nome mostra o erro de validação');
    conferir(await modal.isVisible(), 'o modal continua aberto sem nome');

    // ---- 2) salvar o nome destrava a consulta ----
    console.log('\n2) salvar o nome e pedir acesso aos locais');
    await pagina.locator('#n-nome').fill('  ' + NOME.replace(' ', '   ') + '  ');
    await pagina.locator('#n-salvar').click();
    const fechou = await pagina.waitForFunction(
      () => document.getElementById('modal-nome').classList.contains('hidden'),
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(fechou, 'salvar o nome fecha o modal');
    if (!fechou) {
      throw new Error('o modal não fechou: ' + await texto(pagina.locator('#n-status')));
    }
    await pagina.locator('#btn-pedir-locais').waitFor({ state: 'visible', timeout: 20000 });
    await pagina.waitForFunction(
      () => document.querySelectorAll('#lista .fc-card').length > 0,
      null, { timeout: 20000 });
    conferir(await pagina.locator('#btn-pedir-locais').isVisible(),
      'depois do nome, "Solicitar locais" aparece');
    conferir((await texto(pagina.locator('#estado-hint'))).includes('Visitante'),
      'a dica de estado diz Visitante (sem escopo)');
    conferir((await texto(pagina.locator('#profile-badge'))).includes('Visitante'),
      'o selo do perfil diz Visitante');
    conferir(await pagina.locator('#menu-meus').isVisible(),
      'Meus pedidos aparece para quem já tem cadastro');
    conferir(await pagina.locator('#menu-gestao').isHidden(),
      'Minha gestão só aparece depois de um escopo aprovado');

    await pagina.locator('#btn-pedir-locais').click();
    await pagina.locator('#view-pedido').waitFor({ state: 'visible', timeout: 15000 });
    conferir((await texto(pagina.locator('#view-pedido .fa-head h2'))) === 'Solicitar acesso a locais',
      'o formulário abre no modo "Solicitar acesso a locais"');
    const arvore = await pagina.waitForFunction(
      () => document.querySelectorAll('#p-arvore .fa-loc').length >= 60,
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(arvore, 'a árvore carregou as comarcas');

    const vitoria = pagina.locator('#p-arvore .fa-loc:not(.fa-loc--orgao)',
      { hasText: 'Vitória' }).first();
    conferir(await vitoria.isVisible(), 'Vitória aparece entre as comarcas');
    await vitoria.locator('input.fa-loc-check').click();
    const marcou = await pagina.waitForFunction(
      () => /\(1 selecionado\)/.test(
        (document.getElementById('ped-sel-count') || {}).textContent || ''),
      null, { timeout: 10000 }).then(() => true).catch(() => false);
    conferir(marcou, 'marcar Vitória conta um local selecionado');

    await pagina.locator('#p-enviar').click();
    const pendente = await pagina.waitForFunction(
      () => /Pedido enviado\. Aguarde a aprovação do administrador/.test(
        (document.getElementById('p-status') || {}).textContent || ''),
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(pendente, 'o pedido fica pendente (modo 0, sem autoaprovação)');
    if (!pendente) {
      throw new Error('o pedido não foi aceito: ' + await texto(pagina.locator('#p-status')));
    }

    // ---- 3) o administrador aprova na fila ----
    console.log('\n3) aprovação em Solicitações');
    const tokenAdmin = await entrar(servidor.base, 'admin', 'admin123');
    ctxAdmin = await navegador.newContext({ viewport: { width: 1440, height: 900 } });
    await ctxAdmin.addInitScript(t => localStorage.setItem('contatos-token', t), tokenAdmin);
    const adm = await ctxAdmin.newPage();
    const errosAdmin = [];
    ligarErros(adm, errosAdmin);
    await adm.goto(servidor.base + '/admin', { waitUntil: 'domcontentloaded' });
    await adm.locator('#menu-sol').waitFor({ state: 'visible', timeout: 20000 });
    conferir(await adm.locator('#menu-sol').isVisible(),
      'o administrador vê o menu Solicitações');
    await adm.locator('#menu-sol').click();
    await adm.locator('#view-solicitacoes').waitFor({ state: 'visible', timeout: 15000 });
    const card = adm.locator('#pedidos .sol-card', { hasText: NOME }).first();
    const achou = await card.waitFor({ state: 'visible', timeout: 15000 })
      .then(() => true).catch(() => false);
    conferir(achou, 'a solicitação de ' + NOME + ' aparece na fila');
    if (!achou) throw new Error('a solicitação não apareceu: ' + await texto(adm.locator('#pedidos')));
    const cartao = await texto(card);
    conferir(cartao.includes('Comarca'), 'o cartão identifica o nível Comarca');
    conferir(cartao.includes('Vitória'), 'o cartão identifica Vitória');
    await card.locator('button[data-apr]').click();
    const aprovou = await adm.waitForFunction(
      () => document.querySelectorAll('#pedidos .sol-card').length === 0,
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(aprovou, 'aprovar remove a solicitação da fila');
    conferir((await texto(adm.locator('#ped-resumo'))) === 'Nenhuma pendente',
      'a fila fica sem pendentes');
    await ctxAdmin.close();
    ctxAdmin = null;

    // ---- 4) F5 do usuário: Minha gestão e edição no escopo ----
    console.log('\n4) o mesmo usuário, depois da aprovação');
    await pagina.reload({ waitUntil: 'domcontentloaded' });
    await pagina.locator('#view-minha-gestao').waitFor({ state: 'visible', timeout: 20000 });
    const gestao = await pagina.waitForFunction(
      () => /Vitória/.test((document.getElementById('mg-sub') || {}).textContent || ''),
      null, { timeout: 20000 }).then(() => true).catch(() => false);
    conferir(gestao, 'o F5 cai em Minha gestão com o escopo de Vitória');
    conferir((await texto(pagina.locator('#mg-resumo'))).includes('comarca'),
      'o resumo do escopo conta a comarca');
    conferir((await texto(pagina.locator('#profile-badge'))).includes('Vitória'),
      'o selo do perfil passa a nomear Vitória');
    conferir(await pagina.locator('#menu-gestao').isVisible(),
      'o menu Minha gestão aparece depois da aprovação');
    conferir(await pagina.locator('#menu-dash').isHidden(),
      'o Dashboard continua fora do perfil do gestor');
    conferir(await pagina.locator('#btn-pedir-locais').isVisible(),
      'quem tem escopo parcial continua podendo pedir mais locais');

    await pagina.locator('#mg-lista [data-abrir-escopo]').first().click();
    await pagina.locator('#lista [data-nav="forum"]').first().waitFor({ state: 'visible', timeout: 15000 });
    conferir((await pagina.locator('#lista [data-nav="forum"]').count()) > 0,
      '"Abrir na consulta" leva à lista de fóruns de Vitória');
    await pagina.locator('#lista [data-nav="forum"]').first().click();
    await pagina.locator('#lista [data-no]').first().waitFor({ state: 'visible', timeout: 15000 });
    await pagina.locator('#lista [data-no]').first().click();
    const edita = await pagina.locator('#btn-novo-contato').waitFor({ state: 'visible', timeout: 15000 })
      .then(() => true).catch(() => false);
    conferir(edita, 'a unidade liberada mostra "Novo contato" (edição habilitada)');
    let edicoes = await pagina.locator('#lista [data-edit]').count();
    if (!edicoes) {
      const setor = pagina.locator('#lista [data-no]').first();
      if (await setor.count()) {
        await setor.click();
        await pagina.locator('#lista [data-edit]').first()
          .waitFor({ state: 'visible', timeout: 15000 }).catch(() => {});
      }
      edicoes = await pagina.locator('#lista [data-edit]').count();
    }
    conferir(edicoes > 0, 'os contatos do escopo mostram a ação de editar');

    await pagina.waitForTimeout(300);
    conferir(erros.length === 0,
      'nenhum erro de JS no console do usuário' + (erros.length ? ': ' + erros.join(' | ') : ''));
    conferir(errosAdmin.length === 0,
      'nenhum erro de JS no console do administrador' + (errosAdmin.length ? ': ' + errosAdmin.join(' | ') : ''));
    if (process.env.CAPTURA) {
      await pagina.screenshot({ path: process.env.CAPTURA, fullPage: false });
      console.log('  captura: ' + process.env.CAPTURA);
    }
    await ctx.close();
  } finally {
    if (ctxAdmin) await ctxAdmin.close().catch(() => {});
    if (navegador) await navegador.close().catch(() => {});
    if (servidor) await servidor.parar().catch(() => {});
    rmSync(pasta, { recursive: true, force: true });
  }

  console.log('');
  if (falhas.length) {
    console.log('FUMAÇA DO PRIMEIRO ACESSO FALHOU (' + falhas.length + ')');
    falhas.forEach(f => console.log('  - ' + f));
    process.exit(1);
  }
  console.log('FUMAÇA DO PRIMEIRO ACESSO OK');
}

main().catch(e => { console.error(e); process.exit(2); });
