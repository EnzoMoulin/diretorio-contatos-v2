/* Acesso interno: consulta unificada com a pública (frontend/public.js é a referência)
   + gestão por escopo. Navegação SÓ por /api/hierarquia:
   Início (Comarcas) > Fóruns | Sede > Fórum > Nó (Unidade/Setor).
   "Acesso administrativo" (login e-mail+senha) eleva quem tem cadastro;
   "Solicitar acesso" abre o formulário; "Sair" volta à consulta (continua no interno). */
const $ = id => document.getElementById(id);
let token = localStorage.getItem('contatos-token') || '';
let me = null;            // {id, usuario, admin, escopo: 'all' | [{nivel, alvo_id}]}
let demoLogin = false;    // /api/config respondeu demo_login: mostra o portão na página
const pedPendentes = new Set(); // alvo_id com pedido aguardando aprovação (o card mostra "Pedido pendente")
let H = { comarcas: [], uteis: [] };  // espelho de /api/hierarquia
let estado = { comarcaId: '', forumId: '', noId: '' };
let mapForumComarca = {};   // forumId -> comarcaId
let mapNoForum = {};        // unidadeId -> forumId ('' quando unidade direta do órgão)
let mapNoComarca = {};      // unidadeId|setorId -> comarcaId
let mapSetorUnidade = {};   // setorId -> unidadeId
let indiceBusca = null;
let fullCache = null;       // id -> contato completo de /api/contatos (p/ edição)
let setorAlvo = null;       // setor_id do create-box atual
let geraisAlvo = null;      // {campo:'forum_id'|'comarca_id', id} quando o box é dos Contatos Gerais
let unidadeAlvo = null;     // id da Unidade quando o box é "Contatos desta Unidade"
let editId = null;
let confPed = null;         // {nivel, alvo_id}

const ICON_PESSOA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>';
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, m =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
}
const auth = () => ({ 'Content-Type': 'application/json', 'X-Admin-Token': token });

/* Procedência do dado: fonte (de onde veio) e vigência (de quando é). */
// A observação genérica ("Contato provisório — validar vigência.") vira ruído
// quando `fonte` + `vigente_desde` já dizem de onde veio e de quando: a linha de
// procedência carrega a mesma informação com data. Some com ela só nesse caso —
// observação que tem conteúdo próprio continua aparecendo inteira.
var OBS_GENERICA = /^contato provis[oó]rio\s*[—–-]\s*validar vig[eê]ncia\.?$/i;
function obsVisivel(c) {
  var t = String((c && c.observacao) || "").trim();
  if (!t) return "";
  if (c && c.fonte && OBS_GENERICA.test(t)) return "";
  // A fonte já aparece na linha de procedência, menor e com data. Quando a
  // observação repete o mesmo texto, o cartão mostra a mesma frase duas vezes
  // ("Catálogo de ramais — agosto/2026" em cima e embaixo): fica só a de baixo.
  if (c && c.fonte) {
    var norm = function (s) { return String(s).toLocaleLowerCase("pt-BR").replace(/\s+/g, " ").trim(); };
    if (norm(t) === norm(c.fonte)) return "";
  }
  return t;
}

/* Procedência + conferência na mesma linha. São duas datas diferentes:
   `vigente_desde` é de quando é o documento; `conferido_em` é de quando alguém
   olhou o dado e disse que continua valendo. */
function htmlVigencia(c) {
  const fonte = String((c && c.fonte) || '').trim();
  const conf = String((c && c.conferido_em) || '').trim();
  const partes = [];
  if (fonte) {
    const vig = String((c && c.vigente_desde) || '').trim();
    const data = /^\d{4}-\d{2}/.test(vig)
      ? '<span class="fc-contato-fonte-data" title="Vigente desde ' + esc(vig) + '">desde ' +
        vig.slice(5, 7) + '/' + vig.slice(0, 4) + '</span>'
      : '';
    partes.push(esc(fonte) + data);
  }
  if (conf) {
    const dia = /^\d{4}-\d{2}-\d{2}/.test(conf)
      ? conf.slice(8, 10) + '/' + conf.slice(5, 7) + '/' + conf.slice(0, 4) : conf;
    const por = String((c && c.conferido_por) || '').trim();
    partes.push('<span class="fc-contato-conferido" title="Conferido' +
      (por ? ' por ' + esc(por) : '') + ' em ' + esc(conf) + '">✓ conferido ' + esc(dia) + '</span>');
  }
  if (!partes.length) return '';
  return '<p class="fc-contato-fonte">' + partes.join(' · ') + '</p>';
}

/* Aviso flutuante: substitui o alert() nativo, que trava a página e aparece
   com a moldura do navegador. Um por vez, some sozinho em 3,2 s.
   Chama-se mostrarToast porque o código antigo já tinha chamadas guardadas por
   `typeof mostrarToast === 'function'` — elas passam a funcionar. */
function mostrarToast(txt, tipo) {
  const classe = tipo === 'erro' || tipo === 'error' ? 'erro'
    : tipo === 'success' || tipo === 'ok' ? 'ok' : '';
  let el = document.querySelector('.toast');
  if (!el) { el = document.createElement('div'); el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  el.className = 'toast aberto' + (classe ? ' ' + classe : '');
  el.textContent = txt;
  clearTimeout(mostrarToast._t);
  mostrarToast._t = setTimeout(() => el.classList.remove('aberto'), 3200);
}
const toast = mostrarToast;
const logado = () => !!me;

const VIEWS = ['consulta', 'dashboard', 'minha-gestao', 'solicitacoes', 'meus-pedidos', 'usuarios', 'registro', 'config', 'notificacoes', 'pedido'];
function mostrarConsulta() {
  VIEWS.forEach(v => { const s = $('view-' + v); if (s) s.classList.add('hidden'); });
  $('view-consulta').classList.remove('hidden');
  // A view que escondia o mapa pode ter deixado o contêiner com 0×0: sem este
  // aviso o Leaflet desenha pela metade até um F5.
  invalidarMapa();
}
function marcarMenu(v) {
  document.querySelectorAll('.menu-item[data-view]').forEach(b => {
    const ativo = b.dataset.view === v;
    b.classList.toggle('active', ativo);
    // O menu rola quando a janela é baixa: garante que o item ativo apareça.
    if (ativo && b.scrollIntoView) b.scrollIntoView({ block: 'nearest' });
  });
}
document.querySelectorAll('.menu-item[data-view]').forEach(btn => {
  btn.onclick = () => {
    marcarMenu(btn.dataset.view);
    const v = btn.dataset.view;
    if (v === 'consulta') { mostrarConsulta(); renderInicio(); }
    else if (v === 'sede') { mostrarConsulta(); abrirSede(); }
    else if (v === 'uteis') { mostrarConsulta(); renderUteis(); }
    else if (v === 'favoritos') { renderFavoritos(); }
    else {
      VIEWS.forEach(x => $('view-' + x).classList.add('hidden'));
      $('view-' + v).classList.remove('hidden');
      if (v === 'solicitacoes') carregarPedidos();
      if (v === 'meus-pedidos') carregarMeusPedidos();
      if (v === 'usuarios') carregarUsuarios();
      if (v === 'registro') carregarHistorico();
      if (v === 'dashboard') carregarDashboard();
      if (v === 'minha-gestao') carregarMinhaGestao();
      if (v === 'notificacoes') carregarNotificacoes();
    }
  };
});

// O selo do perfil abre Configurações: no celular não existe `title`, e é ali
// que a lista de escopos se lê. O item do menu já sabe trocar a view e marcar
// o menu — o selo empresta o clique dele em vez de repetir a lógica.
$('profile-badge').addEventListener('click', () => {
  const item = document.querySelector('.menu-item[data-view="config"]');
  if (item) item.click();
});

/* ---- formato (igual ao público) ---- */
function fmtTipoContato(tipo) {
  const t = String(tipo || '').trim().toUpperCase();
  if (t === 'E_MAIL' || t === 'EMAIL' || t === 'E-MAIL') return 'E-mail';
  if (t === 'WHATSAPP') return 'WhatsApp';
  if (t === 'RAMAL') return 'Ramal';
  if (t === 'TELEFONE') return 'Telefone';
  return tipo || 'Contato';
}
function fmtTipoNo(tipo) {
  const mapa = { UNIDADE: 'Unidade', SECRETARIA: 'Secretaria', VARA: 'Vara',
    JUIZADO: 'Juizado', SETOR: 'Setor', GABINETE: 'Gabinete',
    ASSESSORIA: 'Assessoria', SALAAUDIENCIA: 'Sala de audiência',
    SECAO: 'Seção', COMISSAO: 'Comissão', COORDENADORIA: 'Coordenadoria',
    ESCOLA: 'Escola', OUVIDORIA: 'Ouvidoria', ORGAO: 'Órgão',
    GENERICO: 'Unidade organizacional' };
  const bruto = String(tipo || '').trim();
  if (!bruto) return 'Unidade organizacional';
  const chave = bruto.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (mapa[chave]) return mapa[chave];
  // Tipo novo no seed não pode cair na tela em CAIXA ALTA: o rótulo é texto
  // de interface, não o dado.
  const minus = { de: 1, da: 1, do: 1, das: 1, dos: 1, e: 1 };
  return bruto.toLocaleLowerCase('pt-BR').split(/\s+/).map((palavra, i) =>
    (i && minus[palavra]) ? palavra
      : palavra.charAt(0).toLocaleUpperCase('pt-BR') + palavra.slice(1)).join(' ');
}
function fmtValor(tipo, valor) {
  const t = String(tipo || '').toUpperCase();
  const s = String(valor || '').trim();
  const n = s.replace(/\D/g, '');
  if (!s) return '';
  if ((t.indexOf('TELEFONE') >= 0 || t.indexOf('WHATSAPP') >= 0 || t === 'CELULAR') && n.indexOf('27') === 0) {
    if (n.length === 10) return '(' + n.slice(0, 2) + ') ' + n.slice(2, 6) + '-' + n.slice(6);
    if (n.length === 11) return '(' + n.slice(0, 2) + ') ' + n.slice(2, 7) + '-' + n.slice(7);
  }
  return s;
}
function hrefContato(tipo, valor) {
  const t = String(tipo || '').toUpperCase();
  const s = String(valor || '').trim();
  const n = s.replace(/\D/g, '');
  if (!s) return '';
  if (t === 'WHATSAPP' && n) return 'https://wa.me/' + (n.indexOf('55') === 0 ? n : '55' + n);
  if ((t === 'TELEFONE' || t === 'CELULAR') && n) return 'tel:+55' + (n.indexOf('55') === 0 ? n.slice(2) : n);
  if (t === 'E-MAIL' || t === 'EMAIL' || t === 'E_MAIL') return 'mailto:' + encodeURIComponent(s);
  return '';
}
function linkEndereco(endereco) {
  const texto = String(endereco || '').trim();
  if (!texto) return '<span class="fc-muted">Endereço não informado</span>';
  return '<a class="fc-endereco" title="' + esc(texto) + '" href="https://www.google.com/maps/search/?api=1&query=' +
    encodeURIComponent(texto) + '" target="_blank" rel="noopener noreferrer">📍 ' + esc(texto) + '</a>';
}
/* O botão de copiar fica fora do texto truncado: dentro dele, o `line-clamp`
   do endereço esconderia o botão justamente quando o endereço é longo. */
function botaoCopiarEndereco(endereco) {
  const texto = String(endereco || '').trim();
  if (!texto) return '';
  return '<button type="button" class="fc-icon-btn fc-copy-btn" data-copy-value="' + esc(texto) +
    '" data-copy-label="Endereço" title="Copiar endereço" aria-label="Copiar endereço"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>';
}
function copiarTexto(texto) {
  const valor = String(texto || '').trim();
  if (!valor) return;
  function flash() {
    const btn = document.activeElement;
    if (!btn || !btn.textContent) return;
    const t = btn.textContent;
    btn.textContent = '✓';
    setTimeout(function () { btn.textContent = t; }, 1200);
  }
  function fallback() {
    try {
      const area = document.createElement('textarea');
      area.value = valor;
      document.body.appendChild(area);
      area.select();
      document.execCommand('copy');
      area.remove();
      flash();
    } catch (e) {}
  }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(valor).then(flash, fallback);
  } else fallback();
}
function vincularCopias() {
  document.querySelectorAll('[data-copy-value]').forEach(btn => {
    if (btn.dataset.copyOk) return;
    btn.dataset.copyOk = '1';
    btn.onclick = (e) => {
      if (e) { e.preventDefault(); e.stopPropagation(); }
      copiarTexto(btn.getAttribute('data-copy-value'));
    };
  });
}

const FAV_KEY = 'dc2-favs';
function lerFavs() { try { return JSON.parse(localStorage.getItem(FAV_KEY)) || {}; } catch (e) { return {}; } }
function salvarFavs(f) { try { localStorage.setItem(FAV_KEY, JSON.stringify(f)); } catch (e) {} }
function chaveFav(o) { return o.id ? 'id:' + o.id : 'u:' + o.tipo + '|' + o.valor; }
const SVG_ESTRELA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';
const SVG_BAIXAR = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>';
const SVG_LINK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>';
function botaoLink(id, nome) {
  return '<button type="button" class="fc-icon-btn fc-link-btn" data-link-id="' + esc(id) + '" title="Copiar link do contato" aria-label="Copiar link do contato ' + esc(nome) + '">' + SVG_LINK + '</button>';
}
function piscarBotao(btn) {
  if (!btn) return;
  try {
    btn.style.background = '#dbeafe';
    setTimeout(() => { btn.style.background = ''; }, 900);
  } catch (e) {}
}
function botaoFav(o, nome) {
  const k = chaveFav(o), on = !!lerFavs()[k];
  return '<button type="button" class="fc-icon-btn fc-fav-btn" data-fav-key="' + esc(k) + '" data-fav-nome="' + esc(nome) + '" data-fav-tipo="' + esc(o.tipo) + '" data-fav-valor="' + esc(o.valor) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="Favoritar" aria-label="Favoritar ' + esc(nome) + '">' + SVG_ESTRELA + '</button>';
}
function botaoVcf(o, nome) {
  return '<button type="button" class="fc-icon-btn fc-vcf-btn" data-vcf-nome="' + esc(nome) + '" data-vcf-tipo="' + esc(o.tipo) + '" data-vcf-valor="' + esc(o.valor) + '" title="Baixar contato (.vcf)" aria-label="Baixar contato ' + esc(nome) + '">' + SVG_BAIXAR + '</button>';
}
function botaoFavChave(k, f) {
  const on = !!lerFavs()[k];
  return '<button type="button" class="fc-icon-btn fc-fav-btn" data-fav-key="' + esc(k) + '" data-fav-nome="' + esc(f.nome) + '" data-fav-tipo="' + esc(f.tipo) + '" data-fav-valor="' + esc(f.valor) + '" aria-pressed="' + (on ? 'true' : 'false') + '" title="Favoritar" aria-label="Favoritar ' + esc(f.nome) + '">' + SVG_ESTRELA + '</button>';
}
function linhaFavorito(k, f) {
  const tipo = fmtTipoContato(f.tipo);
  const valor = fmtValor(f.tipo, f.valor);
  const href = hrefContato(f.tipo, f.valor);
  const externo = /^(https?:|mailto:)/.test(href);
  const valorHtml = href
    ? '<a class="fc-contato-valor" href="' + esc(href) + '" ' +
      (externo ? 'target="_blank" rel="noopener noreferrer"' : '') + '>' + esc(valor) + '</a>'
    : '<span class="fc-contato-valor">' + esc(valor) + '</span>';
  return '<article class="fc-contato">' +
    '<div class="fc-contato-main"><h4>' + esc(f.nome || valor) + '</h4><span class="fc-contato-tipo">' + esc(tipo) + '</span></div>' +
    '<div class="fc-contato-side">' + valorHtml +
    '<div class="fc-contato-actions">' +
    '<button type="button" class="fc-icon-btn fc-copy-btn" data-copy-value="' + esc(valor) +
    '" data-copy-label="' + esc(tipo) + '" title="Copiar ' + esc(tipo) + '" aria-label="Copiar ' + esc(tipo) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>' +
    botaoFavChave(k, f) +
    (String(k).indexOf('id:') === 0 ? botaoLink(String(k).slice(3), f.nome || valor) : '') +
    '<button type="button" class="fc-icon-btn fc-vcf-btn" data-vcf-nome="' + esc(f.nome || valor) + '" data-vcf-tipo="' + esc(f.tipo) + '" data-vcf-valor="' + esc(f.valor) + '" title="Baixar contato (.vcf)" aria-label="Baixar contato ' + esc(f.nome || valor) + '">' + SVG_BAIXAR + '</button>' +
    '</div></div></article>';
}
function renderFavoritos() {
  mostrarConsulta();
  marcarMenu('favoritos');
  const c = host();
  if (!c) return;
  const favs = lerFavs();
  const chaves = Object.keys(favs).sort((a, b) =>
    String(favs[a].nome || '').localeCompare(String(favs[b].nome || ''), 'pt-BR'));
  c.innerHTML = '<div class="fc-head"><div><h2 class="fc-title">Favoritos</h2>' +
    '<p class="fc-subtitle">Seus contatos marcados com estrela, neste navegador.</p></div></div>' +
    (chaves.length
      ? '<div class="fc-toolbar"><button type="button" class="fc-btn" id="fc-fav-todos" title="Baixar todos em um .vcf">' + SVG_BAIXAR + ' Baixar todos (.vcf)</button>' +
        '<button type="button" class="fc-btn" id="fc-fav-limpar" title="Remover todos os favoritos">Limpar favoritos</button>' +
        '<input type="search" id="fc-fav-filtro" class="fc-busca-input" placeholder="Filtrar favoritos..." aria-label="Filtrar favoritos" style="max-width:220px"></div>' +
        '<div class="fc-contatos">' + chaves.map(k => linhaFavorito(k, favs[k])).join('') + '</div>' +
        '<div class="fc-print-footer"><button type="button" class="fc-btn" id="fc-print-fav" title="Imprimir / Salvar PDF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2-2h-2"/><rect x="6" y="14" width="12" height="8"/></svg> Imprimir / Salvar PDF</button>' +
        '<button type="button" class="fc-btn" data-scroll-top title="Voltar ao topo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg> Voltar ao topo</button></div>'
      : '<div class="fc-empty">Nenhum favorito ainda. Toque na estrela de um contato para guardar aqui.</div>');
  const btnPrintFav = document.getElementById('fc-print-fav');
  if (btnPrintFav) btnPrintFav.onclick = () => {
    abrirImpressao('Favoritos', '<ul>' + chaves.map(k => { const f = favs[k]; return contatoPrint({ tipo: f.tipo, descricao: f.nome, valor: f.valor }); }).join('') + '</ul>');
  };
  const painelFav = host() && host().closest('.fc-panel');
  const rolaFav = !!(painelFav && painelFav.scrollHeight > painelFav.clientHeight + 4);
  const topoFav = host() && host().querySelector('[data-scroll-top]');
  if (topoFav) topoFav.classList.toggle('hidden', !rolaFav);
  const btnTodos = document.getElementById('fc-fav-todos');
  if (btnTodos) btnTodos.onclick = () => baixarVcfTodos();
  const btnLimpar = document.getElementById('fc-fav-limpar');
  if (btnLimpar) btnLimpar.onclick = function () { limparFavs(this); };
  const filtroFav = document.getElementById('fc-fav-filtro');
  if (filtroFav) filtroFav.oninput = () => {
    const t = filtroFav.value.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    host().querySelectorAll('.fc-contato').forEach(a => {
      const txt = (a.textContent || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
      a.classList.toggle('hidden', t !== '' && txt.indexOf(t) === -1);
    });
  };
  vincularAcoes();
}
function sincronizarFavs() {
  const f = lerFavs();
  document.querySelectorAll('[data-fav-key]').forEach(b => {
    b.setAttribute('aria-pressed', f[b.getAttribute('data-fav-key')] ? 'true' : 'false');
  });
  const n = Object.keys(f).length;
  const badge = document.getElementById('fav-count');
  if (badge) { badge.textContent = n; badge.classList.toggle('hidden', n === 0); }
  const menuFav = document.querySelector('.menu-item[data-view="favoritos"]');
  if (menuFav && menuFav.classList.contains('active')) renderFavoritos();
}
function alternarFavorito(d) {
  const f = lerFavs();
  const era = !!f[d.key];
  if (era) delete f[d.key];
  else f[d.key] = { key: d.key, nome: d.nome, tipo: d.tipo, valor: d.valor };
  salvarFavs(f);
  sincronizarFavs();
  if (typeof mostrarToast === 'function') mostrarToast(era ? 'Removido dos favoritos.' : 'Adicionado aos favoritos.', 'success');
}
function baixarVcf(d) {
  const nome = String(d.nome || 'contato').replace(/[\r\n]+/g, ' ').trim() || 'contato';
  const valor = String(d.valor || '').replace(/[\r\n]+/g, ' ').trim();
  if (!valor) return;
  const linhas = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + nome];
  if (/e-?mail/i.test(d.tipo || '')) linhas.push('EMAIL:' + valor);
  else linhas.push('TEL;TYPE=WORK,VOICE:' + valor);
  linhas.push('END:VCARD');
  const blob = new Blob([linhas.join('\r\n')], { type: 'text/vcard' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = nome.replace(/[/\\:*?"<>|]+/g, '').slice(0, 60) + '.vcf';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  if (typeof mostrarToast === 'function') mostrarToast('Contato baixado.', 'success');
}
function baixarVcfTodos() {
  const f = lerFavs();
  const chaves = Object.keys(f).sort((a, b) =>
    String(f[a].nome || '').localeCompare(String(f[b].nome || ''), 'pt-BR'));
  if (!chaves.length) {
    if (typeof mostrarToast === 'function') mostrarToast('Nada para baixar.', 'warning');
    return;
  }
  const blocos = chaves.map(k => {
    const d = f[k];
    const nome = String(d.nome || 'contato').replace(/[\r\n]+/g, ' ').trim() || 'contato';
    const valor = String(d.valor || '').replace(/[\r\n]+/g, ' ').trim();
    const linhas = ['BEGIN:VCARD', 'VERSION:3.0', 'FN:' + nome];
    if (/e-?mail/i.test(d.tipo || '')) linhas.push('EMAIL:' + valor);
    else linhas.push('TEL;TYPE=WORK,VOICE:' + valor);
    linhas.push('END:VCARD');
    return linhas.join('\r\n');
  });
  const blob = new Blob([blocos.join('\r\n')], { type: 'text/vcard' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = 'favoritos.vcf';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  if (typeof mostrarToast === 'function') mostrarToast(chaves.length + ' contato(s) baixado(s).', 'success');
}
function limparFavs(btn) {
  if (!btn.getAttribute('data-armado')) {
    btn.setAttribute('data-armado', '1');
    btn.textContent = 'Confirmar limpeza?';
    setTimeout(() => { btn.removeAttribute('data-armado'); btn.textContent = 'Limpar favoritos'; }, 4000);
    return;
  }
  salvarFavs({});
  sincronizarFavs();
  if (typeof mostrarToast === 'function') mostrarToast('Favoritos removidos.', 'success');
}
document.addEventListener('click', (e) => {
  const t = e.target;
  const fb = t && t.closest ? t.closest('.fc-fav-btn') : null;
  if (fb) {
    alternarFavorito({
      key: fb.getAttribute('data-fav-key'), nome: fb.getAttribute('data-fav-nome'),
      tipo: fb.getAttribute('data-fav-tipo'), valor: fb.getAttribute('data-fav-valor')
    });
    return;
  }
  const vb = t && t.closest ? t.closest('.fc-vcf-btn') : null;
  if (vb) {
    baixarVcf({
      nome: vb.getAttribute('data-vcf-nome'), tipo: vb.getAttribute('data-vcf-tipo'),
      valor: vb.getAttribute('data-vcf-valor')
    });
    return;
  }
  const lk = t && t.closest ? t.closest('.fc-link-btn') : null;
  if (lk) {
    const linkId = lk.getAttribute('data-link-id');
    if (linkId) {
      const linkUrl = String(window.location.href).split('?')[0] + '?contato=' + encodeURIComponent(linkId);
      if (navigator.share) { navigator.share({ title: 'Contato — Diretório de Contatos', url: linkUrl }).catch(() => {}); piscarBotao(lk); }
      else { copiarTexto(linkUrl); piscarBotao(lk); }
    }
  }
});

/* ---- hierarquia ---- */
function todosNos(lista, saida) {
  saida = saida || [];
  (lista || []).forEach(no => { saida.push(no); todosNos(no.filhos || [], saida); });
  return saida;
}
function qtdSetores(lista) {
  return todosNos(lista || [], []).filter(no =>
    String(no.tipo || '').toUpperCase() === 'SETOR').length;
}
function rotuloQuantidade(valor, singular, plural) {
  const total = Number(valor || 0);
  return total > 0 ? total + ' ' + (total === 1 ? singular : plural) : '';
}
function badgeQuantidade(valor, singular, plural) {
  const texto = rotuloQuantidade(valor, singular, plural);
  return texto ? '<span class="fc-pill">' + esc(texto) + '</span>' : '';
}
function resumoQuantidades(itens) { return itens.filter(Boolean).join(' • '); }
function ehOrgao(comarca) {
  return String(comarca && comarca.tipo || '').toUpperCase() === 'ORGAO';
}
function encontrarComarca(id) {
  return (H.comarcas || []).filter(m => String(m.id) === String(id))[0] || null;
}
function encontrarForum(id) {
  let achado = null;
  (H.comarcas || []).some(m => {
    const f = (m.foruns || []).filter(item => String(item.id) === String(id))[0];
    if (f) { achado = f; return true; }
    return false;
  });
  return achado;
}
function encontrarNo(lista, id) {
  for (const no of (lista || [])) {
    if (String(no.id) === String(id)) return no;
    const filho = encontrarNo(no.filhos || [], id);
    if (filho) return filho;
  }
  return null;
}
// unidade (nó-raiz) por id, em qualquer comarca/fórum/órgão
function acharUnidade(id) {
  for (const m of (H.comarcas || [])) {
    for (const f of (m.foruns || [])) {
      const no = (f.nos || []).filter(n => String(n.id) === String(id))[0];
      if (no) return { no, forum: f, comarca: m };
    }
    const no = (m.nos || []).filter(n => String(n.id) === String(id))[0];
    if (no) return { no, forum: null, comarca: m };
  }
  return null;
}
function comarcaAtual() { return encontrarComarca(estado.comarcaId); }
function forumAtual() { return encontrarForum(estado.forumId); }
function raizAtual() {
  const m = comarcaAtual();
  return ehOrgao(m) ? m : forumAtual();
}
function noAtual() {
  const raiz = raizAtual();
  return raiz ? encontrarNo(raiz.nos || [], estado.noId) : null;
}
function caminhoAteNo(lista, id, caminho) {
  caminho = caminho || [];
  for (const no of (lista || [])) {
    const atual = caminho.concat([no]);
    if (String(no.id) === String(id)) return atual;
    const achado = caminhoAteNo(no.filhos || [], id, atual);
    if (achado) return achado;
  }
  return null;
}
function encontrarPai(lista, id, pai) {
  for (const no of (lista || [])) {
    if (String(no.id) === String(id)) return pai || null;
    const achado = encontrarPai(no.filhos || [], id, no);
    if (achado) return achado;
  }
  return null;
}

/* ---- cobertura por escopo ('all' ou [{nivel, alvo_id}]) ---- */
function podeEditar() {
  // No demo os botões de escrita continuam visíveis: o clique é interceptado
  // no JS e explica o que a ação faria no sistema real. O servidor também
  // recusa a escrita (403) — a tela não promete o que não acontece.
  return logado();
}
function cobre(nivel, id) {
  if (!logado()) return false;
  if (me.escopo === 'all') return true;
  const g = new Set((me.escopo || []).map(a => a.nivel + ':' + a.alvo_id));
  id = String(id);
  if (g.has(nivel + ':' + id)) return true;
  if (nivel === 'forum') {
    const c = mapForumComarca[id];
    return !!(c && g.has('comarca:' + c));
  }
  if (nivel === 'unidade') {
    const f = mapNoForum[id], c = mapNoComarca[id];
    return (!!f && g.has('forum:' + f)) || (!!c && g.has('comarca:' + c));
  }
  if (nivel === 'setor') {
    const u = mapSetorUnidade[id];
    if (!u) return false;
    const f = mapNoForum[u], c = mapNoComarca[u];
    return g.has('unidade:' + u) || (!!f && g.has('forum:' + f)) || (!!c && g.has('comarca:' + c));
  }
  return false;
}
// ' ✓' nos níveis editáveis (só p/ escopo parcial logado); '' caso contrário.
function covMark(nivel, id) {
  if (!logado() || me.escopo === 'all') return '';
  return cobre(nivel, id) ? ' ✓' : '';
}
function solBtn(nivel, id) {
  if (cobre(nivel, id)) return '';
  // Pedido já enviado e ainda não decidido: não oferece de novo nem deixa
  // o visitante achar que o clique anterior não funcionou.
  // No ambiente somente leitura (=0 no servidor) a aprovação não vem sozinha:
  // o rótulo e o title dizem isso, senão o visitante espera um aval que
  // ninguém vai dar. Title sozinho não bastava (só aparece no hover e não
  // chega a leitor de tela), por isso o aria-label repete a frase.
  if (logado() && pedPendentes.has(String(id))) {
    const auto = !!(me && me.aprovacao_automatica);
    const rotulo = auto ? 'Pedido pendente' : 'Aguardando Administrador';
    const aviso = auto
      ? 'Pedido aguardando aprovação do administrador'
      : 'Pedido registrado em ambiente de avaliação somente leitura: a aprovação é feita por um Administrador.';
    return '<button type="button" class="fc-access pendente" disabled ' +
      'title="' + esc(aviso) + '" aria-label="' + esc(rotulo + '. ' + aviso) + '">' +
      esc(rotulo) + '</button>';
  }
  if (!logado()) {
    // Sem sessão, no demo, o portão da sidebar é a entrada — e no celular ele
    // mora na gaveta. Um "Solicitar este local" em cada um dos 70 cartões
    // mandava o visitante ao login do Google antes de ele ver os perfis.
    if (demoLogin) return '';
    return '<button type="button" class="fc-access" data-solloc="' + esc(nivel) +
      '" data-id="' + esc(id) + '">Solicitar este local</button>';
  }
  return '<button type="button" class="fc-access" data-sol="' + esc(nivel) +
    '" data-id="' + esc(id) + '">Solicitar acesso</button>';
}

/* ---- breadcrumb ---- */
function breadcrumbHtml(comarca, forum, no) {
  const itens = [{ tipo: 'COMARCA', id: comarca.id, nome: comarca.nome }];
  if (forum) itens.push({ tipo: 'FORUM', id: forum.id, nome: forum.nome });
  if (no) {
    (caminhoAteNo((forum || comarca).nos || [], no.id, []) || []).forEach(item => {
      itens.push({ tipo: 'NO', id: item.id, nome: item.nome });
    });
  }
  if (itens.length < 2) return '';
  return '<nav class="fc-breadcrumb" aria-label="Caminho da estrutura">' + itens.map((item, i) => {
    const ultimo = i === itens.length - 1;
    const conteudo = ultimo
      ? '<span class="fc-breadcrumb-current" aria-current="page">' + esc(item.nome) + '</span>'
      : '<button type="button" data-breadcrumb-type="' + esc(item.tipo) + '" data-breadcrumb-id="' +
        esc(item.id) + '">' + esc(item.nome) + '</button>';
    return conteudo + (ultimo ? '' : '<span class="fc-breadcrumb-separator" aria-hidden="true">›</span>');
  }).join('') + '</nav>';
}
function vincularBreadcrumbs() {
  document.querySelectorAll('[data-breadcrumb-type]').forEach(btn => {
    btn.onclick = () => {
      const tipo = btn.getAttribute('data-breadcrumb-type');
      const id = btn.getAttribute('data-breadcrumb-id');
      if (tipo === 'COMARCA') {
        estado.comarcaId = id; estado.forumId = ''; estado.noId = '';
        if (ehOrgao(comarcaAtual())) renderOrgao();
        else renderForuns();
      } else if (tipo === 'FORUM') {
        estado.forumId = id; estado.noId = '';
        renderForum();
      } else if (tipo === 'NO') abrirNo(id);
    };
  });
}

/* ---- cards ---- */
function opcoesComarcas(comarcas, selecionado, rotuloVazio) {
  return '<option value="">' + esc(rotuloVazio || 'Selecione a Comarca') + '</option>' + (comarcas || [])
    .filter(m => !ehOrgao(m)).map(m =>
      '<option value="' + esc(m.id) + '"' + (String(m.id) === String(selecionado) ? ' selected' : '') +
      '>' + esc(m.nome) + ' (' + (m.qtdContatos || 0) + ((m.qtdContatos || 0) === 1 ? ' contato)' : ' contatos)') + '</option>').join('');
}
// ctxOk: o contexto do contato está coberto → mostra Editar/Remover
function contatosCards(contatos, ctxOk) {
  // `fc-empty-contatos` é o marcador de "esta é uma tela de contatos e ela
  // está vazia": é o que faz o Exportar CSV ficar cinza com o motivo em vez de
  // desaparecer sem explicação (ver atualizarExportar).
  if (!contatos || !contatos.length) return '<div class="fc-empty fc-empty-contatos">Nenhum contato cadastrado.</div>';
  return '<div class="fc-contatos">' + contatos.map(c => {
    const tipo = fmtTipoContato(c.tipo);
    const valor = fmtValor(c.tipo, c.valor);
    const href = hrefContato(c.tipo, c.valor);
    const externo = /^(https?:|mailto:)/.test(href);
    const valorHtml = href
      ? '<a class="fc-contato-valor" href="' + esc(href) + '" ' +
        (externo ? 'target="_blank" rel="noopener noreferrer"' : '') + '>' + esc(valor) + '</a>'
      : '<span class="fc-contato-valor">' + esc(valor) + '</span>';
    let acoes = '<button type="button" class="fc-icon-btn fc-copy-btn" data-copy-value="' + esc(valor) +
      '" data-copy-label="' + esc(tipo) + '" title="Copiar ' + esc(tipo) + '" aria-label="Copiar ' +
      esc(tipo) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>' +
      botaoFav({ id: c.id, tipo: c.tipo, valor: c.valor }, String(c.descricao || '').trim() || tipo) +
      botaoVcf({ tipo: c.tipo, valor: c.valor }, String(c.descricao || '').trim() || tipo) +
      botaoLink(c.id, String(c.descricao || '').trim() || tipo);
    if (ctxOk) {
      acoes += '<button type="button" class="fc-icon-btn fc-icon-btn--ok" data-conf="' + esc(c.id) +
        '" title="Marcar como conferido hoje" aria-label="Marcar como conferido hoje"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="20 6 9 17 4 12"/></svg><span class="fc-rotulo">Conferi</span></button>' +
        '<button type="button" class="fc-icon-btn" data-edit="' + esc(c.id) +
        '" title="Editar contato" aria-label="Editar contato"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span class="fc-rotulo">Editar</span></button>' +
        '<button type="button" class="fc-icon-btn fc-icon-btn--danger" data-del="' + esc(c.id) +
        '" title="Remover contato" aria-label="Remover contato"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span class="fc-rotulo">Remover</span></button>';
    }
    const descricao = String(c.descricao || '').trim();
    const descricaoHtml = descricao && descricao.toLocaleLowerCase('pt-BR') !== String(tipo).toLocaleLowerCase('pt-BR')
      ? '<h4>' + esc(descricao) + '</h4>' : '';
    const observacao = obsVisivel(c);
    const observacaoHtml = observacao
      ? '<p class="fc-contato-observacao' + (/contato provis[oó]rio/i.test(observacao) ? ' fc-contato-observacao--provisoria' : '') + '">' + esc(observacao) + '</p>'
      : '';
    return '<article class="fc-contato" data-contato="' + esc(c.id) + '"' +
      (c.fonte ? ' data-fonte="' + esc(c.fonte) + '"' : '') +
      (c.vigente_desde ? ' data-vigente-desde="' + esc(c.vigente_desde) + '"' : '') +
      (c.conferido_em ? ' data-conferido-em="' + esc(c.conferido_em) + '" data-conferido-por="' + esc(c.conferido_por || '') + '"' : '') + '>' +
      '<div class="fc-contato-main">' + descricaoHtml + '<span class="fc-contato-tipo">' + esc(tipo) + '</span>' + observacaoHtml + htmlVigencia(c) + '</div>' +
      '<div class="fc-contato-side">' + valorHtml + '<div class="fc-contato-actions">' + acoes + '</div></div></article>';
  }).join('') + '</div>';
}
function cardContatosGerais(contatos, comPrint, ctxOk, alvo) {
  const lista = contatos || [];
  // Gerais também aceita contato novo: antes o botão só existia dentro de
  // Setor, então fórum e comarca ficavam sem como cadastrar o contato geral.
  const podeNovo = !!(alvo && logado() && ctxOk);
  return '<div class="fc-section"><div class="fc-card fc-card--toggle" data-gerais-toggle title="Expandir/recolher contatos gerais">' +
    '<div class="fc-card-head"><div><h3>Contatos Gerais</h3></div>' +
    '<div class="fc-meta">' +
    (podeNovo ? '<button type="button" class="btn-primary btn-novo" data-gerais-novo="' + esc(alvo.campo) +
      '" data-alvo-id="' + esc(String(alvo.id)) + '">Novo contato</button>' : '') +
    badgeQuantidade(lista.length, 'Contato', 'Contatos') +
    (comPrint ? '<button type="button" class="fc-icon-btn" data-gerais-print title="Imprimir / Salvar PDF dos Contatos Gerais"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg></button>' : '') +
    '<span class="fc-toggle" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 9 12 15 18 9"/></svg></span></div></div></div>' +
    '<div data-gerais-body hidden>' +
    (podeNovo ? criarBoxHtml(false, 'Novo contato nos Contatos Gerais') : '') +
    (lista.length ? contatosCards(lista, ctxOk) : '<div class="fc-empty">Sem contatos gerais.</div>') + '</div></div>';
}
function cardNo(no) {
  const tipo = fmtTipoNo(no.tipo);
  const nivel = String(no.tipo || '').toUpperCase() === 'SETOR' ? 'setor' : 'unidade';
  return '<div class="fc-card" data-nav="no" data-no="' + esc(no.id) + '">' +
    '<div class="fc-card-head"><div><h4>' + esc(no.nome) + covMark(nivel, no.id) + '</h4></div></div>' +
    '<div class="fc-meta"><span class="fc-pill fc-pill-type">' + esc(tipo) + '</span>' +
    badgeQuantidade(qtdSetores(no.filhos || []), 'Setor', 'Setores') +
    badgeQuantidade(no.qtdContatos, 'Contato', 'Contatos') + solBtn(nivel, no.id) + '</div></div>';
}
function exportarCsvVisivel() {
  const host = document.getElementById("lista") || document;
  // Procedência e conferência viajam com o dado: quem recebe a planilha precisa
  // saber de onde veio cada contato, de quando ele é e o que já foi revisado —
  // sem essas colunas o arquivo parece uma base intocada, sem origem.
  const linhas = [["Nome", "Tipo", "Valor", "Fonte", "Desde", "Conferido em", "Conferido por"]];
  host.querySelectorAll(".fc-contato").forEach(a => {
    const t = a.querySelector(".fc-contato-tipo");
    const n = a.querySelector("h4");
    const v = a.querySelector(".fc-contato-valor");
    const em = a.dataset.conferidoEm || "";
    const vig = a.dataset.vigenteDesde || "";
    linhas.push([(n ? n.textContent : "").trim(), (t ? t.textContent : "").trim(), (v ? v.textContent : "").trim(),
      a.dataset.fonte || "", vig ? dataCurta(vig) : "",
      em ? dataCurta(em) : "", a.dataset.conferidoPor || ""]);
  });
  if (linhas.length < 2) {
    if (typeof mostrarToast === "function") mostrarToast("Nada para exportar.", "warning");
    return;
  }
  const csv = "﻿" + linhas.map(r => r.map(x => '"' + String(x).replace(/"/g, '""') + '"').join(";")).join("\r\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "contatos.csv";
  document.body.appendChild(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  if (typeof mostrarToast === "function") mostrarToast("CSV exportado.", "success");
}
/* A barra acima do painel é o lugar das ações sobre o que está na tela. O CSV
   nasceu no rodapé, depois da lista inteira e em letra pequena: era o único
   caminho de saída do dado e o pixel menos visível da tela. Agora ele fica ao
   lado do Reconfirmar, com o mesmo peso visual. */
function vincularBarraPainel() {
  const b = $('fc-exportar');
  if (!b || b.getAttribute('data-ok')) return;
  b.setAttribute('data-ok', '1');
  b.onclick = () => exportarCsvVisivel();
}
/* Fila vazia era um botão que não fazia nada: o clique abria e fechava a caixa
   no mesmo gesto, sem texto nenhum — impossível distinguir de JS quebrado. O
   estado agora está no próprio botão: desabilitado, com o motivo no `title`
   (hover) e no `aria-label` (leitor de tela, que não lê `title`). A contagem
   usa o filtro sem ordenar: ordenar 329 itens a cada render é desperdício que
   só não dói nesta escala. */
function atualizarContagemReconfirmar() {
  const n = $('fc-antigos-n'), b = $('fc-antigos');
  if (!n || !b) return;
  const carregado = !!(H && (H.comarcas || []).length);
  const qtd = carregado ? contatosComProcedencia().length : 0;
  n.textContent = qtd ? String(qtd) : '';
  n.classList.toggle('hidden', !qtd);
  const txt = $('fc-antigos-txt');
  const dica = 'Fila de revisão: quem nunca foi conferido primeiro, depois a conferência mais antiga';
  const recorte = (me && me.escopo === 'all') ? 'desta base' : 'do seu escopo';
  const motivo = 'Nada para reconfirmar: nenhum contato ' + recorte + ' tem data de vigência registrada';
  // A barra aparece antes de a hierarquia chegar, e nesse instante não dá para
  // saber se a fila está vazia. O botão fica desabilitado e mudo por um instante,
  // em vez de habilitado para um clique que abriria caixa nenhuma.
  const carregando = !carregado;
  const vazio = carregado && qtd === 0;
  // O estado também é texto visível: `title` só existe no hover e botão
  // desabilitado nem recebe foco, então só ele deixaria o motivo inalcançável.
  if (txt) txt.textContent = vazio ? 'Nada para reconfirmar' : 'Reconfirmar';
  b.disabled = vazio || carregando;
  b.classList.toggle('vazio', vazio || carregando);
  b.title = carregando ? 'Carregando a fila de revisão…' : (vazio ? motivo : dica);
  if (carregando) b.setAttribute('aria-label', 'Carregando a fila de revisão');
  else if (vazio) b.setAttribute('aria-label', motivo);
  else b.removeAttribute('aria-label');  // sem rótulo extra: "Reconfirmar 329" já é o nome
}
/* O Exportar CSV tem estado próprio pela mesma razão do Reconfirmar: sem
   contato na tela não há o que exportar, e o motivo vai no `title` (hover) e
   no `aria-label` (leitor de tela, que não lê `title`) — botão desabilitado
   nem recebe foco, então sem o par o estado fica sem explicação.
   Três estados, e a diferença importa: na tela de contatos vazia (unidade ou
   setor sem contato cadastrado) o botão fica no lugar, cinza, dizendo por quê,
   porque ali a pergunta é "para onde foi o Exportar?"; nas telas de navegação
   (início, comarca, fórum) não existe ação sobre o que está na tela, então o
   botão sai de cena em vez de virar botão morto em toda tela do sistema. */
function atualizarExportar(tem, telaVazia) {
  const exp = $('fc-exportar');
  if (!exp) return;
  const dica = 'Exportar os contatos visíveis em CSV, com fonte e data de vigência';
  const motivo = 'Nada para exportar: nenhum contato cadastrado nesta unidade ou setor';
  exp.classList.toggle('hidden', !tem && !telaVazia);
  exp.disabled = !tem;
  exp.title = tem ? dica : motivo;
  if (tem) exp.removeAttribute('aria-label');
  else exp.setAttribute('aria-label', motivo);
}
/* Na unidade sem contato a ação que resolve o estado é cadastrar o primeiro, e
   ela mora no fim do painel (botão do cabeçalho da seção de contatos). Aqui ela
   sobe para a barra, ao lado do Exportar cinza: quem lê o aviso de "sem
   contato" enxerga a saída e a entrada no mesmo lugar. O botão da barra só
   delega o clique ao do painel — uma implementação só, e a permissão é a mesma
   que já decide o outro (sem `btn-novo-contato` na tela, este não aparece). */
function atualizarNovoNaBarra(telaVazia) {
  const b = $('fc-novo');
  if (!b) return;
  const doPainel = $('btn-novo-contato');
  const caixa = $('create-box');
  const formularioAberto = !!(caixa && !caixa.classList.contains('hidden'));
  const mostrar = !!(telaVazia && doPainel && !formularioAberto);
  b.classList.toggle('hidden', !mostrar);
  b.onclick = () => {
    const alvo = $('btn-novo-contato');
    if (!alvo) return;
    alvo.click();
    // O formulário aberto assume o papel: o botão da barra sai de cena, senão
    // ficam dois "Novo contato" na mesma tela.
    b.classList.add('hidden');
  };
}
function atualizarBarraPainel() {
  vincularBarraPainel();
  const lista = $('lista');
  const tem = !!(lista && lista.querySelector('.fc-contato'));
  const telaVazia = !!(lista && lista.querySelector('.fc-empty-contatos'));
  atualizarExportar(tem, telaVazia);
  atualizarNovoNaBarra(telaVazia);
  atualizarContagemReconfirmar();
}
function vincularAcoes() {
  vincularCopias();
  atualizarBarraPainel();
  document.querySelectorAll('[data-gerais-toggle]').forEach(card => {
    const corpo0 = card.nextElementSibling;
    const pr0 = card.querySelector('[data-gerais-print]');
    if (pr0 && corpo0) pr0.classList.toggle('hidden', corpo0.hasAttribute('hidden'));
    if (card.dataset.tgOk) return;
    card.dataset.tgOk = '1';
    card.onclick = (e) => {
      if (e && e.target && e.target.closest && e.target.closest('[data-gerais-print]')) return;
      const body = card.nextElementSibling;
      if (!body) return;
      const abrir = body.hasAttribute('hidden');
      if (abrir) body.removeAttribute('hidden');
      else body.setAttribute('hidden', '');
      card.classList.toggle('aberto', abrir);
      const pr = card.querySelector('[data-gerais-print]');
      if (pr) pr.classList.toggle('hidden', !abrir);
    };
  });
  document.querySelectorAll('[data-gerais-novo]').forEach(btn => {
    btn.onclick = (e) => {
      e.stopPropagation();
      setorAlvo = null;
      geraisAlvo = { campo: btn.getAttribute('data-gerais-novo'),
                     id: btn.getAttribute('data-alvo-id') };
      const card = btn.closest('[data-gerais-toggle]');
      const body = card ? card.nextElementSibling : null;
      if (body) body.removeAttribute('hidden');
      if (card) card.classList.add('aberto');
      const pr = card ? card.querySelector('[data-gerais-print]') : null;
      if (pr) pr.classList.remove('hidden');
      const box = $('create-box');
      if (box) box.classList.remove('hidden');
      const st = $('save-status');
      if (st) st.textContent = '';
      const campo = $('f-valor');
      if (campo) campo.focus();
    };
  });
  // O formulário dos Gerais nasce dentro do cartão, fora do renderNo — os
  // botões são religados aqui, junto com o resto das ações da lista.
  const salvarGerais = $('salvar');
  if (salvarGerais) salvarGerais.onclick = salvarContato;
  const fecharGerais = $('fechar-create');
  if (fecharGerais) fecharGerais.onclick = () => {
    esconderCreate();
    const st = $('save-status');
    if (st) st.textContent = '';
  };
  document.querySelectorAll('[data-scroll-top]').forEach(btn => {
    if (btn.dataset.stOk) return;
    btn.dataset.stOk = '1';
    btn.onclick = () => {
      let el = btn.parentElement;
      while (el) {
        try {
          const st = window.getComputedStyle(el);
          if ((st.overflowY === 'auto' || st.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 4) {
            el.scrollTo({ top: 0, behavior: 'smooth' });
            return;
          }
        } catch (e) {}
        el = el.parentElement;
      }
      try { window.scrollTo({ top: 0, behavior: 'smooth' }); } catch (e) {}
    };
  });
  document.querySelectorAll('#lista [data-sol]').forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      const h = el.closest('.fc-card') ? el.closest('.fc-card').querySelector('h3, h4') : null;
      abrirConf(el.dataset.sol, el.dataset.id, h ? h.textContent.replace(/ ✓$/, '') : el.dataset.id);
    };
  });
  document.querySelectorAll('#lista [data-solloc]').forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      try { sessionStorage.setItem('pedirLocal', el.dataset.solloc + ':' + el.dataset.id); } catch (err) {}
      location.href = '/oauth/login';
    };
  });
  document.querySelectorAll('#lista [data-goto]').forEach(el => {
    el.onclick = (e) => {
      e.stopPropagation();
      const n = el.dataset.goto, id = el.dataset.id;
      if (n === 'comarca') abrirComarca(id);
      else if (n === 'forum') abrirForum(id);
      else abrirNo(id);
    };
  });
  document.querySelectorAll('#lista [data-edit]').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); abrirEdicao(b.dataset.edit); };
  });
  document.querySelectorAll('#lista [data-conf]').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); conferirContato(b.dataset.conf, b); };
  });
  document.querySelectorAll('#lista [data-del]').forEach(b => {
    b.onclick = (e) => { e.stopPropagation(); excluirContato(b.dataset.del); };
  });
}

/* ---- barras inferiores ---- */
function barraAcoesUnidade(tipoNo, rotuloVoltar) {
  const rotulo = tipoNo === 'Setor' ? 'Setor' : 'Unidade';
  const artigo = rotulo === 'Unidade' ? 'da' : 'do';
  return '<div class="fc-print-footer fc-actions-row">' +
    '<button type="button" class="fc-btn" id="fc-back-bottom">← ' + esc(rotuloVoltar || 'Voltar') + '</button>' +
    '<button type="button" class="fc-btn" id="fc-print-unit" title="Imprimir / Salvar PDF dos contatos ' +
    artigo + ' ' + rotulo + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg> Imprimir / Salvar PDF</button>' +
    '<button type="button" class="fc-btn" data-scroll-top title="Voltar ao topo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg> Voltar ao topo</button></div>';
}
function barraNavegacaoInferior(rotuloVoltar, semLinha) {
  // `false` = tela sem volta (Sede): sem botão, e o "Voltar ao topo" vai para a direita
  const semVoltar = rotuloVoltar === false;
  return '<div class="fc-bottom-nav' + (semLinha ? ' fc-bottom-nav--colado' : '') +
    (semVoltar ? ' fc-bottom-nav--sem-voltar' : '') + '">' +
    (semVoltar ? '' : '<button type="button" class="fc-btn" id="fc-back-bottom">← ' + esc(rotuloVoltar || 'Voltar') + '</button>') +
    '<button type="button" class="fc-btn" data-scroll-top title="Voltar ao topo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg> Voltar ao topo</button></div>';
}
function destacarMapaAdmin(nome) {
  if (typeof destacarComarcaMapa === 'function') destacarComarcaMapa(nome || '');
}
function locsMapa() {
  return H.comarcas.filter(m => !ehOrgao(m)).map(m => ({ nome: m.nome, total: m.qtdContatos || 0, foruns: m.qtdForuns || 0 }));
}

/* ---- telas ---- */
function host() { return $('lista'); }
// Toda navegação entre telas recomeça do topo do painel.
if (!window.__fcRolarNavOk) {
  window.__fcRolarNavOk = true;
  document.addEventListener('click', (e) => {
    const t = e.target && e.target.closest ? e.target.closest('[data-nav],[data-breadcrumb-type],.menu-item,.fc-back') : null;
    if (!t) return;
    const h = host();
    const p = h && h.closest ? h.closest('.fc-panel') : null;
    if (p) p.scrollTop = 0; else window.scrollTo(0, 0);
  });
}
function renderInicio() {
  const c = host();
  if (!c) return;
  marcarMenu('consulta');
  estado.comarcaId = ''; estado.forumId = ''; estado.noId = '';
  esconderCreate();
  const todas = H.comarcas || [];
  const comarcas = todas.filter(m => !ehOrgao(m));
  const orgaos = todas.filter(m => ehOrgao(m));
  const totalComarcas = comarcas.length;
  const totalContatos = comarcas.reduce((t, m) => t + (m.qtdContatos || 0), 0);
  const resumoCatalogo = rotuloQuantidade(totalComarcas, 'comarca', 'comarcas') + ' · ' +
    totalContatos.toLocaleString('pt-BR') + (totalContatos === 1 ? ' contato' : ' contatos');
  const cardLocal = m => {
    const setores = (m.foruns || []).reduce((t, f) => t + qtdSetores(f.nos || []), 0);
    return '<div class="fc-card" data-nav="comarca" data-comarca="' + esc(m.id) + '">' +
      '<div class="fc-card-head"><div><h3>' + esc(m.nome) + covMark('comarca', m.id) + '</h3></div></div>' +
      '<div class="fc-meta">' +
      badgeQuantidade(m.qtdForuns, 'Fórum', 'Fóruns') +
      badgeQuantidade(m.qtdUnidades, 'Unidade', 'Unidades') +
      badgeQuantidade(setores, 'Setor', 'Setores') +
      badgeQuantidade(m.qtdContatos, 'Contato', 'Contatos') + solBtn('comarca', m.id) + '</div></div>';
  };
  const cardsComarcas = comarcas.map(cardLocal).join('');
  const cardsOrgaos = orgaos.map(cardLocal).join('');
  c.innerHTML = '<div class="fc-head"><div><h2 class="fc-title">Comarcas</h2></div>' +
    (totalComarcas ? '<select id="fc-comarca" class="fc-select fc-select-jump" aria-label="Ir para a comarca">' +
      opcoesComarcas(comarcas, '', 'Ir para…') + '</select>' : '') + '</div>' +
    '<p class="fc-subtitle fc-subtitle--intro">' + esc(resumoCatalogo) + '</p>' +
    '<div class="fc-section fc-section--comarcas"><div class="fc-comarcas-grid">' + cardsComarcas + '</div>' +
    (cardsOrgaos ? '<div class="fc-divisor">Órgão administrativo</div><div class="fc-orgao-grid">' + cardsOrgaos + '</div>' : '') +
    '</div>' +
    '<div class="fc-print-footer"><button type="button" class="fc-btn" data-scroll-top title="Voltar ao topo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg> Voltar ao topo</button></div>';
  const seletor = $('fc-comarca');
  if (seletor) seletor.onchange = (e) => { if (e.target.value) abrirComarca(e.target.value); };
  c.querySelectorAll('[data-comarca]').forEach(el => {
    el.onclick = () => abrirComarca(el.getAttribute('data-comarca'));
  });
  vincularAcoes();
  destacarMapaAdmin('');
}
function abrirComarca(id) {
  estado.comarcaId = String(id);
  estado.forumId = ''; estado.noId = '';
  marcarMenu('consulta');
  const m = comarcaAtual();
  if (!m) return;
  if (ehOrgao(m)) renderOrgao();
  else if ((m.foruns || []).length === 1) abrirForum(m.foruns[0].id);
  else renderForuns();
  destacarMapaAdmin(m.nome);
}
function renderForuns() {
  const c = host();
  const m = comarcaAtual();
  if (!c || !m) return;
  if (ehOrgao(m)) return renderOrgao();
  esconderCreate();
  const resumo = resumoQuantidades([
    rotuloQuantidade(m.qtdForuns, 'Fórum', 'Fóruns'),
    rotuloQuantidade(m.qtdUnidades, 'Unidade', 'Unidades'),
    rotuloQuantidade((m.foruns || []).reduce((t, f) => t + qtdSetores(f.nos || []), 0), 'Setor', 'Setores'),
    rotuloQuantidade(m.qtdContatos, 'Contato', 'Contatos')
  ]);
  c.innerHTML = '<button type="button" class="fc-back" id="fc-back-home">← Comarcas</button>' +
    '<div class="fc-head"><div><h2 class="fc-title">' + esc(m.nome) + '</h2>' +
    '<p class="fc-subtitle">' + esc(resumo) + '</p></div></div>' +
    '<select id="fc-comarca" class="fc-select">' + opcoesComarcas(H.comarcas || [], m.id) + '</select>' +
    '<div class="fc-section"><h3>Fóruns</h3>' +
    (m.foruns || []).map(f =>
      '<div class="fc-card" data-nav="forum" data-forum="' + esc(f.id) + '">' +
      '<div class="fc-card-head"><div><h3>' + esc(f.nome) + covMark('forum', f.id) + '</h3>' + linkEndereco(f.endereco) + '</div></div>' +
      '<div class="fc-meta">' + badgeQuantidade(f.qtdUnidades, 'Unidade', 'Unidades') +
      badgeQuantidade(qtdSetores(f.nos || []), 'Setor', 'Setores') +
      badgeQuantidade(f.qtdContatos, 'Contato', 'Contatos') + solBtn('forum', f.id) + '</div></div>'
    ).join('') + '</div>' + barraNavegacaoInferior('Comarcas');
  $('fc-back-home').onclick = renderInicio;
  $('fc-back-bottom').onclick = renderInicio;
  $('fc-comarca').onchange = (e) => { if (e.target.value) abrirComarca(e.target.value); };
  c.querySelectorAll('[data-nav="forum"]').forEach(el => {
    el.onclick = () => abrirForum(el.getAttribute('data-forum'));
  });
  vincularAcoes();
  destacarMapaAdmin(m.nome);
}
function renderOrgao() {
  const c = host();
  const m = comarcaAtual();
  if (!c || !m || !ehOrgao(m)) return;
  esconderCreate();
  const ctxOk = podeEditar() && cobre('comarca', m.id);
  const resumo = resumoQuantidades([
    rotuloQuantidade(m.qtdUnidades, 'Unidade', 'Unidades'),
    rotuloQuantidade(qtdSetores(m.nos || []), 'Setor', 'Setores'),
    rotuloQuantidade(m.qtdContatos, 'Contato', 'Contatos')
  ]);
  c.innerHTML = '<div class="fc-head"><div><h2 class="fc-title">' + esc(m.nome) + '</h2>' +
    '<p class="fc-subtitle">' + esc(resumo) + '</p>' + breadcrumbHtml(m, null, null) + '</div></div>' +
    '<div class="fc-address-row"><div class="fc-inherit"><span class="fc-inherit-texto"><strong>Endereço da Sede:</strong> ' + linkEndereco(m.endereco) + '</span>' +
    (m.cep ? '<span class="fc-cep" title="CEP da Sede">CEP ' + esc(m.cep) + '</span>' : '') + botaoCopiarEndereco(m.endereco) + '</div></div>' +
    cardContatosGerais(m.contatos || [], true, ctxOk, { campo: 'comarca_id', id: m.id }) +
    '<div class="fc-section"><div class="fc-section-title"><h3>Unidades</h3></div>' +
    ((m.nos || []).length ? (m.nos || []).map(cardNo).join('') : '<div class="fc-empty">Nenhuma Unidade cadastrada.</div>') +
    '</div>' + barraNavegacaoInferior(false, true);
  const bp = document.querySelector('[data-gerais-print]');
  if (bp) bp.onclick = (e) => { if (e && e.stopPropagation) e.stopPropagation(); imprimirOrgao(); };
  c.querySelectorAll('[data-no]').forEach(el => {
    el.onclick = () => abrirNo(el.getAttribute('data-no'));
  });
  vincularBreadcrumbs();
  vincularAcoes();
  destacarMapaAdmin(m.nome);
}
function abrirSede() {
  const orgao = (H.comarcas || []).filter(ehOrgao)[0];
  if (orgao) abrirComarca(orgao.id);
  marcarMenu('sede');
}
function renderUteis() {
  const c = host();
  if (!c) return;
  marcarMenu('uteis');
  estado.comarcaId = ''; estado.forumId = ''; estado.noId = '';
  esconderCreate();
  const uteis = H.uteis || [];
  // Telefones Úteis são globais (não têm escopo): só o administrador edita.
  const podeGerir = podeEditar() && !!(me && me.admin);
  c.innerHTML = '<div class="fc-head"><div><h2 class="fc-title">Telefones Úteis</h2>' +
    '<p class="fc-subtitle">Canais de atendimento e serviços de apoio.</p></div>' +
    (podeGerir ? '<button type="button" class="btn-primary btn-novo" id="btn-novo-util">Novo contato</button>' : '') + '</div>' +
    (uteis.length ? '<div class="fc-contatos">' + uteis.map(u => {
      const href = hrefContato(u.tipo, u.valor);
      const valorHtml = href ? '<a class="fc-contato-valor" href="' + esc(href) + '">' + esc(u.valor) + '</a>'
        : '<span class="fc-contato-valor">' + esc(u.valor) + '</span>';
      return '<article class="fc-contato" data-contato="' + esc(u.id) + '"><div class="fc-contato-main"><h4>' + esc(u.nome || u.valor) + '</h4>' +
        '<span class="fc-contato-tipo">' + esc(fmtTipoContato(u.tipo)) + '</span></div>' +
        '<div class="fc-contato-side">' + valorHtml +
        '<div class="fc-contato-actions"><button type="button" class="fc-icon-btn fc-copy-btn" data-copy-value="' + esc(u.valor) +
        '" data-copy-label="' + esc(fmtTipoContato(u.tipo)) + '" title="Copiar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg></button>' +
        botaoFav({ tipo: u.tipo, valor: u.valor }, u.nome || u.valor) +
        botaoVcf({ tipo: u.tipo, valor: u.valor }, u.nome || u.valor) +
        botaoLink(u.id, u.nome || u.valor) +
        (podeGerir ?          '<button type="button" class="fc-icon-btn" data-util-edit="' + esc(u.id) +
          '" title="Editar telefone útil" aria-label="Editar telefone útil"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg><span class="fc-rotulo">Editar</span></button>' +
          '<button type="button" class="fc-icon-btn fc-icon-btn--danger" data-util-del="' + esc(u.id) +
          '" title="Remover telefone útil" aria-label="Remover telefone útil"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/></svg><span class="fc-rotulo">Remover</span></button>' : '') +
        '</div>' +
        '</div></article>';
    }).join('') + '</div>' : '<div class="fc-empty">Nenhum telefone útil cadastrado.</div>') +
    '<div class="fc-print-footer"><button type="button" class="fc-btn" id="fc-print-uteis" title="Imprimir / Salvar PDF"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><polyline points="6 9 6 2 18 2 18 9"/><path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><rect x="6" y="14" width="12" height="8"/></svg> Imprimir / Salvar PDF</button>' +
    '<button type="button" class="fc-btn" data-scroll-top title="Voltar ao topo"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><line x1="12" y1="19" x2="12" y2="5"/><polyline points="5 12 12 5 19 12"/></svg> Voltar ao topo</button></div>';
  $('fc-print-uteis').onclick = () => {
    abrirImpressao('Telefones Úteis', '<ul>' + uteis.map(u =>
      contatoPrint({ tipo: u.tipo, descricao: u.nome, valor: u.valor })).join('') + '</ul>');
  };
  const novoUtil = $('btn-novo-util');
  if (novoUtil) novoUtil.onclick = () => abrirFormUtil(null);
  c.querySelectorAll('[data-util-edit]').forEach(b => {
    b.onclick = () => abrirFormUtil(b.getAttribute('data-util-edit'));
  });
  c.querySelectorAll('[data-util-del]').forEach(b => {
    b.onclick = () => excluirUtil(b.getAttribute('data-util-del'));
  });
  vincularAcoes();
}
function abrirForum(id) {
  estado.forumId = String(id);
  estado.noId = '';
  renderForum();
}
function renderForum() {
  const c = host();
  const f = forumAtual();
  const m = comarcaAtual();
  if (!c || !f || !m) return;
  esconderCreate();
  const ctxOk = podeEditar() && cobre('forum', f.id);
  c.innerHTML = '<button type="button" class="fc-back" id="fc-back-comarca">← ' + esc(m.nome) + '</button>' +
    '<div class="fc-head"><div><h2 class="fc-title">' + esc(f.nome) + '</h2>' +
    breadcrumbHtml(m, f, null) + '</div></div>' +
    '<div class="fc-meta"><span class="fc-pill fc-pill-type">Fórum</span>' +
    badgeQuantidade(f.qtdUnidades, 'Unidade', 'Unidades') + '</div>' +
    '<div class="fc-address-row"><div class="fc-inherit"><span class="fc-inherit-texto"><strong>Endereço do Fórum:</strong> ' + linkEndereco(f.endereco) + '</span>' +
    (f.cep ? '<span class="fc-cep" title="CEP do Fórum">CEP ' + esc(f.cep) + '</span>' : '') + botaoCopiarEndereco(f.endereco) + '</div></div>' +
    cardContatosGerais(f.contatos || [], true, ctxOk, { campo: 'forum_id', id: f.id }) +
    '<div class="fc-section"><div class="fc-section-title"><h3>Unidades</h3></div>' +
    ((f.nos || []).length ? (f.nos || []).map(cardNo).join('') : '<div class="fc-empty">Nenhuma Unidade cadastrada.</div>') +
    '</div>' + barraNavegacaoInferior('Fóruns', true);
  $('fc-back-comarca').onclick = renderForuns;
  $('fc-back-bottom').onclick = renderForuns;
  const bp = document.querySelector('[data-gerais-print]');
  if (bp) bp.onclick = (e) => { if (e && e.stopPropagation) e.stopPropagation(); imprimirForum(); };
  c.querySelectorAll('[data-no]').forEach(el => {
    el.onclick = () => abrirNo(el.getAttribute('data-no'));
  });
  vincularBreadcrumbs();
  vincularAcoes();
  destacarMapaAdmin(m.nome);
}
function abrirNo(id) {
  estado.noId = String(id);
  renderNo();
}
function renderNo() {
  const c = host();
  const f = forumAtual();
  const m = comarcaAtual();
  const raiz = raizAtual();
  const no = noAtual();
  if (!c || !raiz || !m || !no) return;
  const pai = encontrarPai(raiz.nos || [], no.id, null);
  const tipo = fmtTipoNo(no.tipo);
  const tipoTela = String(no.tipo || '').toUpperCase() === 'SETOR' ? 'Setor' : 'Unidade';
  const nivelNo = tipoTela === 'Setor' ? 'setor' : 'unidade';
  const ctxOk = podeEditar() && cobre(nivelNo, no.id);
  // Formulário de novo contato: mora dentro da seção "Contatos deste Setor" —
  // ele já foi um bloco fixo no topo do painel, e o clique no botão abria o
  // formulário lá em cima, longe de onde a pessoa clicou. Nasce fechado, para
  // não empurrar a lista de quem só veio consultar, e o `×` fecha de novo.
  // Unidade também aceita contato próprio: o POST leva `unidade_id` e o
  // servidor resolve o setor virtual que a tela esconde.
  const podeNovo = logado() && ctxOk;
  if (!podeNovo) { setorAlvo = null; unidadeAlvo = null; }
  const alvoNo = tipoTela === 'Setor' ? setorAlvo : unidadeAlvo;
  const boxAberto = podeNovo && alvoNo === no.id;
  c.innerHTML =
    '<button type="button" class="fc-back" id="fc-back-no">← ' + esc(pai ? pai.nome : raiz.nome) + '</button>' +
    '<div class="fc-head"><div><h2 class="fc-title">' + esc(no.nome) + covMark(nivelNo, no.id) + '</h2>' +
    breadcrumbHtml(m, f, no) + '</div></div>' +
    '<div class="fc-meta"><span class="fc-pill fc-pill-type">' + esc(tipo) + '</span>' +
    badgeQuantidade(qtdSetores(no.filhos || []), 'Setor', 'Setores') + solBtn(nivelNo, no.id) + '</div>' +
    '<div class="fc-address-row"><div class="fc-inherit"><span class="fc-inherit-texto"><strong>Endereço:</strong> ' + linkEndereco(no.enderecoExibicao) +
    (no.endereco ? '' : ' <span class="fc-muted">(' + (pai ? 'herdado da Unidade' : (ehOrgao(m) ? 'herdado da Sede' : 'herdado do Fórum')) + ')</span>') + '</span>' +
    (no.cepExibicao ? '<span class="fc-cep" title="CEP do endereço exibido">CEP ' + esc(no.cepExibicao) + '</span>' : '') +
    botaoCopiarEndereco(no.enderecoExibicao) + '</div></div>' +
    '<div class="fc-section"><div class="fc-section-title"><h3>Contatos ' + (tipoTela === 'Setor' ? 'deste Setor' : 'desta Unidade') + '</h3>' +
    (podeNovo
      ? '<button type="button" class="btn-primary btn-novo" id="btn-novo-contato">Novo contato</button>' : '') + '</div>' +
    (podeNovo ? criarBoxHtml(boxAberto, tipoTela === 'Setor'
      ? 'Novo contato neste setor' : 'Novo contato nesta unidade') : '') +
    contatosCards(no.contatos || [], ctxOk) + '</div>' +
    ((no.filhos || []).length
      ? '<div class="fc-section"><div class="fc-section-title"><h3>Setores</h3></div>' +
        no.filhos.map(cardNo).join('') + '</div>'
      : '') +
    barraAcoesUnidade(tipoTela, pai ? 'Unidade' : (ehOrgao(m) ? 'Sede' : 'Fórum'));
  $('fc-back-no').onclick = () => {
    if (pai) abrirNo(pai.id);
    else { estado.noId = ''; if (ehOrgao(m)) renderOrgao(); else renderForum(); }
  };
  $('fc-back-bottom').onclick = $('fc-back-no').onclick;
  $('fc-print-unit').onclick = imprimirUnidade;
  c.querySelectorAll('[data-no]').forEach(el => {
    el.onclick = () => abrirNo(el.getAttribute('data-no'));
  });
  vincularBreadcrumbs();
  vincularAcoes();
  destacarMapaAdmin(m.nome);
  if (podeNovo) {
    $('btn-novo-contato').onclick = () => {
      if (tipoTela === 'Setor') { setorAlvo = no.id; unidadeAlvo = null; }
      else { unidadeAlvo = no.id; setorAlvo = null; }
      geraisAlvo = null;
      $('create-box').classList.remove('hidden');
      $('save-status').textContent = '';
      $('f-valor').focus();
    };
    $('fechar-create').onclick = () => { esconderCreate(); $('save-status').textContent = ''; };
    $('salvar').onclick = salvarContato;
  }
}
// O formulário nasce e morre junto com o innerHTML da lista, então os handlers
// são religados a cada render — mesmo padrão dos botões `data-no`. O HTML é
// literal, sem interpolação: nada de dado de usuário entra por aqui.
/* Tipos do modelo: `cargo` guarda o tipo, `telefone`/`email` guardam o valor e
   `descricao` diz quem atende. O formulário pede exatamente essas três coisas —
   antes pedia "Nome" e "Cargo", e o card (que mostra tipo + valor + descrição)
   saía sem o que a pessoa tinha digitado. */
const TIPOS_CONTATO = ['Telefone', 'Ramal', 'WhatsApp', 'E-mail'];
const TIPOS_UTIL = ['Telefone', 'WhatsApp'];   // o formulário do útil só oferece estes dois

function criarBoxHtml(aberto, titulo) {
  return '<div class="create-box' + (aberto ? '' : ' hidden') + '" id="create-box">' +
    '<div class="create-box-head"><h3>' + esc(titulo || 'Novo contato neste setor') + '</h3>' +
    '<button type="button" class="create-close" id="fechar-create" aria-label="Fechar o formulário de novo contato">×</button></div>' +
    '<div class="form-grid">' +
    '<select id="f-tipo" class="fc-select" aria-label="Tipo do contato">' +
    TIPOS_CONTATO.map(t => '<option value="' + esc(t) + '">' + esc(t) + '</option>').join('') +
    '</select>' +
    '<input id="f-valor" placeholder="Número ou e-mail*" autocomplete="off">' +
    '<input id="f-desc" placeholder="Quem atende (ex.: Gabinete) — opcional" autocomplete="off">' +
    '<button id="salvar" class="btn-primary">Salvar</button><span id="save-status"></span>' +
    '</div></div>';
}
function esconderCreate() {
  setorAlvo = null;
  unidadeAlvo = null;
  geraisAlvo = null;
  const box = $('create-box');
  if (box) box.classList.add('hidden');
}
function renderEstadoAtual() {
  if (!estado.comarcaId) return renderInicio();
  const m = comarcaAtual();
  if (!m) return renderInicio();
  if (ehOrgao(m)) return renderOrgao();
  if (estado.noId && noAtual()) return renderNo();
  if (estado.forumId && forumAtual()) return renderForum();
  return renderForuns();
}

/* ---- busca global do cabeçalho ---- */
function normBusca(s) {
  return String(s == null ? '' : s).toLowerCase()
    .normalize('NFD').replace(/[̀-ͯ]/g, '');
}
function construirIndiceBusca() {
  const indice = [];
  (H.comarcas || []).forEach(m => {
    (m.foruns || []).forEach(f => {
      (f.contatos || []).forEach(c => {
        indice.push({ contato: c, comarcaId: m.id, forumId: f.id, noId: '',
          caminho: m.nome + ' › ' + f.nome + ' › Contatos gerais' });
      });
      (function percorrer(nos, trilha) {
        (nos || []).forEach(no => {
          const rota = trilha.concat([no.nome || fmtTipoNo(no.tipo)]);
          (no.contatos || []).forEach(c => {
            indice.push({ contato: c, comarcaId: m.id, forumId: f.id, noId: no.id,
              caminho: m.nome + ' › ' + f.nome + ' › ' + rota.join(' › ') });
          });
          percorrer(no.filhos || [], rota);
        });
      })((f.nos || []), []);
    });
    // contatos gerais do órgão + unidades diretas da comarca
    (m.contatos || []).forEach(c => {
      indice.push({ contato: c, comarcaId: m.id, forumId: '', noId: '',
        caminho: m.nome + ' › Contatos gerais' });
    });
    (function percorrer(nos, trilha) {
      (nos || []).forEach(no => {
        const rota = trilha.concat([no.nome || fmtTipoNo(no.tipo)]);
        (no.contatos || []).forEach(c => {
          indice.push({ contato: c, comarcaId: m.id, forumId: '', noId: no.id,
            caminho: m.nome + ' › ' + rota.join(' › ') });
        });
        percorrer(no.filhos || [], rota);
      });
    })((m.nos || []), []);
  });
  return indice;
}
function buscarContatos(termo) {
  if (indiceBusca === null) indiceBusca = construirIndiceBusca();
  const t = normBusca(termo);
  if (t.length < 2) return [];
  const saida = [];
  for (let i = 0; i < indiceBusca.length && saida.length < 8; i++) {
    const item = indiceBusca[i], c = item.contato;
    const texto = normBusca([c.descricao, c.tipo, c.valor, c.observacao, item.caminho].join(' '));
    if (texto.indexOf(t) !== -1) saida.push(item);
  }
  return saida;
}
function destacarContato(id) {
  try {
    const el = document.querySelector('[data-contato="' + String(id).replace(/"/g, '') + '"]');
    if (!el) return;
    if (el.scrollIntoView) el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('fc-contato--achado');
    void el.offsetWidth;
    el.classList.add('fc-contato--achado');
  } catch (e) {}
}
function expandirGeraisSePreciso() {
  try {
    document.querySelectorAll('[data-gerais-toggle]').forEach(tg => {
      const body = tg.nextElementSibling;
      if (body && body.hasAttribute('hidden')) tg.click();
    });
  } catch (e) {}
}
function irParaResultado(item) {
  if (!item) return;
  mostrarConsulta();
  marcarMenu('consulta');
  estado.comarcaId = String(item.comarcaId);
  estado.forumId = '';
  estado.noId = '';
  const m = comarcaAtual();
  if (!m) return;
  destacarMapaAdmin(m.nome);
  if (ehOrgao(m)) {
    if (item.noId) abrirNo(item.noId);
    else { renderOrgao(); expandirGeraisSePreciso(); }
  } else if (item.forumId) {
    estado.forumId = String(item.forumId);
    if (item.noId) abrirNo(item.noId);
    else { renderForum(); expandirGeraisSePreciso(); }
  } else renderForuns();
  destacarContato(item.contato.id);
}
function realcarBusca(termo, texto){
  const base = esc(texto), b = esc(String(termo || "").trim());
  if(!b) return base;
  const lower = base.toLowerCase(), alvo = b.toLowerCase();
  let out = "", i = 0, j;
  while((j = lower.indexOf(alvo, i)) !== -1){
    out += base.slice(i, j) + "<mark>" + base.slice(j, j + b.length) + "</mark>";
    i = j + b.length;
  }
  return out + base.slice(i);
}
// ---- reconfirmar: a fila de manutenção -------------------------------------
// `vigente_desde` não serve só para exibir: é a fila de manutenção. Quanto mais
// velha a data, mais provável que o ramal tenha mudado desde o documento. A
// lista sai do mesmo índice da busca e ordena por quem precisa mais: primeiro
// os que nunca foram conferidos, depois os conferidos há mais tempo — e, entre
// iguais, o documento mais antigo. Cada linha mostra a fonte e a conferência,
// e o ✓ marca ali mesmo, sem sair da fila.
function cobreItem(item) {
  // O JSON da árvore não expõe `setor_id`; o nó onde o contato foi pendurado
  // (`noId`) é o nível mais próximo e basta para repetir a herança do `cobre()`.
  if (!item || !me) return false;
  if (me.escopo === 'all') return true;
  if (item.noId) {
    if (mapSetorUnidade[item.noId]) return cobre('setor', item.noId);
    return cobre('unidade', item.noId);
  }
  if (item.forumId) return cobre('forum', item.forumId);
  return cobre('comarca', item.comarcaId);
}
function contatosComProcedencia() {
  if (indiceBusca === null) indiceBusca = construirIndiceBusca();
  return indiceBusca
    .filter(item => String(item.contato.vigente_desde || '').trim() !== '')
    .filter(item => cobreItem(item));
}
function contatosParaReconfirmar() {
  return contatosComProcedencia().sort((a, b) => {
      const ka = String(a.contato.conferido_em || '').trim();
      const kb = String(b.contato.conferido_em || '').trim();
      if (ka !== kb) return ka.localeCompare(kb);
      return String(a.contato.vigente_desde).localeCompare(String(b.contato.vigente_desde));
    });
}
function dataCurta(iso) {
  return /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(8, 10) + '/' + iso.slice(5, 7) + '/' + iso.slice(0, 4) : iso;
}
function marcarFila(aberta) {
  const b = $('fc-antigos');
  if (b) b.setAttribute('aria-expanded', aberta ? 'true' : 'false');
}
function pintarReconfirmar() {
  const caixa = $('fc-busca-resultados');
  if (!caixa) return;
  const itens = contatosParaReconfirmar();
  if (!itens.length) { caixa.setAttribute('hidden', ''); marcarFila(false); atualizarContagemReconfirmar(); return; }
  const pendentes = itens.filter(i => !String(i.contato.conferido_em || '').trim()).length;
  const recorte = (me && me.escopo === 'all') ? '' : ' no seu escopo';
  const cabecalho = '<div class="fc-busca-cabecalho">' + itens.length +
    ' contatos com procedência registrada' + recorte + ' · ' + pendentes + ' nunca conferidos</div>';
  caixa.innerHTML = [cabecalho].concat(itens.map((item, i) => {
    const c = item.contato;
    const quando = String(c.vigente_desde || '').slice(0, 7).split('-').reverse().join('/');
    const conf = String(c.conferido_em || '').trim();
    const confTxt = conf ? ' · conferido ' + dataCurta(conf) : ' · nunca conferido';
    return '<div class="fc-reconf-row" role="presentation">' +
      '<button type="button" class="fc-busca-item" data-reconf-i="' + i + '" role="option">' +
      '<strong>' + esc(c.descricao || fmtTipoContato(c.tipo)) + '</strong>' +
      '<small>' + esc(fmtTipoContato(c.tipo) + (c.valor ? ' · ' + c.valor : '')) + '</small>' +
      '<small>' + esc(item.caminho) + '</small>' +
      '<small class="fc-busca-fonte">' + esc(c.fonte || '') + ' · desde ' + esc(quando) +
      esc(confTxt) + '</small></button>' +
      '<button type="button" class="fc-conf-btn" data-conf-i="' + i +
      '" title="Marcar como conferido hoje" aria-label="Marcar como conferido hoje">✓</button>' +
      '</div>';
  })).join('');
  caixa.removeAttribute('hidden');
  marcarFila(true);
  caixa.querySelectorAll('[data-reconf-i]').forEach(btn => {
    const item = itens[+btn.getAttribute('data-reconf-i')];
    btn.onclick = () => { caixa.setAttribute('hidden', ''); caixa.innerHTML = ''; marcarFila(false); irParaResultado(item); };
  });
  caixa.querySelectorAll('[data-conf-i]').forEach(btn => {
    btn.onclick = async (ev) => {
      ev.stopPropagation();
      const c = itens[+btn.getAttribute('data-conf-i')].contato;
      btn.disabled = true;
      const r = await fetch('/api/contatos/' + encodeURIComponent(c.id) + '/conferir',
        { method: 'POST', headers: auth(), body: '{}' });
      if (!r.ok) {
        btn.disabled = false;
        mostrarToast('Não foi possível conferir: ' + await r.text(), 'erro');
        return;
      }
      await recarregarHierarquia(true);
      pintarReconfirmar();
      mostrarToast('Conferido hoje.');
    };
  });
}
function vincularReconfirmar() {
  const botao = $('fc-antigos');
  if (!botao || botao.getAttribute('data-ok')) return;
  botao.setAttribute('data-ok', '1');
  botao.addEventListener('click', (ev) => {
    ev.preventDefault();
    // Sem isto o "fecha ao clicar fora" da busca global fecha a fila no mesmo
    // clique que a abriu: o botão está fora do `caixa`, então o listener de
    // documento também disparava e apagava o que tinha acabado de ser pintado.
    ev.stopPropagation();
    const caixa = $('fc-busca-resultados');
    if (caixa && !caixa.hasAttribute('hidden') && caixa.querySelector('[data-reconf-i]')) {
      caixa.setAttribute('hidden', ''); caixa.innerHTML = ''; marcarFila(false); return;
    }
    pintarReconfirmar();
  });
}

function vincularBuscaGlobal() {
  const campo = $('fc-busca'), caixa = $('fc-busca-resultados');
  if (!campo || !caixa || campo.getAttribute('data-busca-ok')) return;
  campo.setAttribute('data-busca-ok', '1');
  function fechar() { caixa.setAttribute('hidden', ''); caixa.innerHTML = ''; campo.setAttribute('aria-expanded', 'false'); campo.removeAttribute('aria-activedescendant'); marcarFila(false); }
  let indiceAtivo = -1;
  function pintarAtivo() {
    caixa.querySelectorAll('[data-busca-i]').forEach((btn, i) => {
      if (i === indiceAtivo) { btn.classList.add('ativo'); btn.setAttribute('aria-selected', 'true'); btn.scrollIntoView({ block: 'nearest' }); campo.setAttribute('aria-activedescendant', btn.id); }
      else { btn.classList.remove('ativo'); btn.setAttribute('aria-selected', 'false'); }
    });
  }
  campo.addEventListener('input', () => {
    indiceAtivo = -1;
    const resultados = buscarContatos(campo.value);
    if (!resultados.length) { fechar(); return; }
    caixa.innerHTML = resultados.map((item, i) => {
      const c = item.contato;
      return '<button type="button" class="fc-busca-item" data-busca-i="' + i + '" role="option" id="fc-busca-opcao-' + i + '" aria-selected="false">' +
        '<strong>' + realcarBusca(campo.value, c.descricao || fmtTipoContato(c.tipo)) + '</strong>' +
        '<small>' + realcarBusca(campo.value, fmtTipoContato(c.tipo) + (c.valor ? ' · ' + c.valor : '')) + '</small>' +
        '<small>' + realcarBusca(campo.value, item.caminho) + '</small></button>';
    }).join('');
    caixa.removeAttribute('hidden');
    campo.setAttribute('aria-expanded', 'true');
    caixa.querySelectorAll('[data-busca-i]').forEach(btn => {
      const item = resultados[+btn.getAttribute('data-busca-i')];
      btn.onclick = () => { fechar(); campo.value = ''; irParaResultado(item); };
      btn.onmouseenter = () => { indiceAtivo = resultados.indexOf(item); pintarAtivo(); };
    });
  });
  campo.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { fechar(); campo.blur(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const r = buscarContatos(campo.value);
      if (!r.length) return;
      e.preventDefault();
      indiceAtivo = e.key === 'ArrowDown' ? (indiceAtivo + 1) % r.length : (indiceAtivo - 1 + r.length) % r.length;
      pintarAtivo();
    }
    else if (e.key === 'Enter') {
      const r = buscarContatos(campo.value);
      if (r.length) { const alvo = indiceAtivo >= 0 ? r[indiceAtivo] : r[0]; fechar(); campo.value = ''; irParaResultado(alvo); }
    }
  });
  document.addEventListener('click', (e) => {
    if (e.target !== campo && !caixa.contains(e.target)) fechar();
  });
}

/* ---- impressão (janela de impressão, como no original) ---- */
function contatoPrint(c) {
  const tipo = fmtTipoContato(c.tipo);
  const descricao = String(c.descricao || '').trim();
  const observacao = obsVisivel(c);
  const complemento = descricao && descricao.toLocaleLowerCase('pt-BR') !== String(tipo).toLocaleLowerCase('pt-BR')
    ? ' — ' + esc(descricao) : '';
  const nota = observacao ? '<small class="note">' + esc(observacao) + '</small>' : '';
  return '<li><strong>' + esc(tipo) + ':</strong> ' + esc(c.valor || '') + complemento + nota + '</li>';
}
function noPrint(no, nivel) {
  nivel = nivel || 0;
  const titulo = Math.min(6, nivel + 3);
  const contatos = (no.contatos || []).length
    ? '<ul>' + (no.contatos || []).map(contatoPrint).join('') + '</ul>'
    : '<p class="muted">Sem contatos diretos.</p>';
  return '<section class="unit"><h' + titulo + '>' + esc(no.nome) + '</h' + titulo + '>' +
    '<p class="meta">' + esc(fmtTipoNo(no.tipo)) + ' • ' +
    esc(no.enderecoExibicao || 'Endereço não informado') +
    (no.cepExibicao ? ' • CEP ' + esc(no.cepExibicao) : '') + '</p>' +
    contatos + (no.filhos || []).map(filho => noPrint(filho, nivel + 1)).join('') +
    '</section>';
}
function abrirImpressao(titulo, corpo) {
  const w = window.open('', '_blank');
  if (!w) return;
  const css =
    'body{font-family:Arial,Helvetica,sans-serif;color:#0f172a;margin:24px;line-height:1.45}' +
    'h1{font-size:22px;margin:0 0 4px}h2{font-size:18px;border-bottom:2px solid #0f172a;padding-bottom:5px;margin-top:24px}' +
    'h3,h4,h5,h6{font-size:15px;margin:16px 0 4px}.meta{color:#64748b;font-size:11px;margin:0 0 8px}.muted{color:#94a3b8;font-style:italic;font-size:12px}' +
    'ul{margin:5px 0 10px;padding-left:20px}li{font-size:12px;margin:2px 0}.note{display:block;color:#64748b;font-size:9px;margin-top:1px}.forum{break-before:auto}.unit{break-inside:auto;page-break-inside:auto;border-left:2px solid #e2e8f0;padding-left:10px;margin:9px 0}.unit>h3,.unit>h4,.unit>h5,.unit>h6{break-after:avoid-page;page-break-after:avoid}.unit>ul{break-inside:avoid-page;page-break-inside:avoid}' +
    '@media print{@page{size:A4 portrait;margin:12mm}html,body{margin:0;padding:0}.forum,.unit{break-before:auto;page-break-before:auto}}';
  const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + esc(titulo) +
    '</title><style>' + css + '</style></head><body><h1>' + esc(titulo) +
    '<p class="meta">Gerado em ' + esc(new Date().toLocaleString('pt-BR')) +
    '</p>' + corpo + '<script>window.onload=function(){setTimeout(function(){window.print();},250)}<\/script></body></html>';
  w.document.open();
  w.document.write(html);
  w.document.close();
}
function imprimirOrgao() {
  const m = comarcaAtual();
  if (!m) return;
  const corpo = (m.contatos || []).length
    ? '<ul>' + (m.contatos || []).map(contatoPrint).join('') + '</ul>'
    : '<p class="muted">Sem contatos gerais.</p>';
  abrirImpressao('Contatos Gerais — Sede',
    '<section><h2>Sede</h2>' +
    '<p class="meta">' + esc(m.endereco || 'Endereço não informado') +
    (m.cep ? ' • CEP ' + esc(m.cep) : '') + '</p>' + corpo + '</section>');
}
function imprimirForum() {
  const f = raizAtual();
  const m = comarcaAtual();
  if (!f || !m) return;
  const corpo = (f.contatos || []).length
    ? '<ul>' + (f.contatos || []).map(contatoPrint).join('') + '</ul>'
    : '<p class="muted">Sem contatos gerais.</p>';
  abrirImpressao('Contatos Gerais — ' + f.nome,
    '<section><h2>' + esc(f.nome) + '</h2>' +
    '<p class="meta">' + esc(m.nome) + ' • ' +
    esc(f.endereco || 'Endereço não informado') +
    (f.cep ? ' • CEP ' + esc(f.cep) : '') + '</p>' + corpo + '</section>');
}
function imprimirUnidade() {
  const no = noAtual();
  if (!no) return;
  abrirImpressao('Contatos — ' + no.nome, noPrint(no, 0));
}

/* ---- carga da hierarquia (única fonte da navegação) ---- */
function construirMapas() {
  mapForumComarca = {}; mapNoForum = {}; mapNoComarca = {}; mapSetorUnidade = {};
  (H.comarcas || []).forEach(m => {
    (m.foruns || []).forEach(f => {
      mapForumComarca[String(f.id)] = String(m.id);
      (f.nos || []).forEach(no => {
        const nid = String(no.id);
        mapNoForum[nid] = String(f.id);
        mapNoComarca[nid] = String(m.id);
        (no.filhos || []).forEach(s => {
          const sid = String(s.id);
          mapSetorUnidade[sid] = nid;
          mapNoComarca[sid] = String(m.id);
        });
      });
    });
    (m.nos || []).forEach(no => {
      const nid = String(no.id);
      if (!(nid in mapNoForum)) mapNoForum[nid] = '';
      mapNoComarca[nid] = String(m.id);
      (no.filhos || []).forEach(s => {
        const sid = String(s.id);
        mapSetorUnidade[sid] = nid;
        mapNoComarca[sid] = String(m.id);
      });
    });
  });
}
let linkContatoProcessado = false;
function abrirLinkContato() {
  if (linkContatoProcessado) return;
  linkContatoProcessado = true;
  let id = null;
  try { id = new URLSearchParams(window.location.search).get('contato'); } catch (e) {}
  if (!id) return;
  if (indiceBusca === null) indiceBusca = construirIndiceBusca();
  for (const item of indiceBusca) {
    // Aceita ?contato=1491 antigo (só número) além do ?contato=C1491 atual.
    if (String(item.contato.id) === String(id) || String(item.contato.id) === 'C' + String(id)) {
      irParaResultado(item);
      return;
    }
  }
  // Telefone útil: não está no índice de contatos; abre a tela e destaca.
  const util = (H.uteis || []).find(u => String(u.id) === String(id));
  if (util) {
    mostrarConsulta();
    renderUteis();
    destacarContato(util.id);
  }
}
/* ---- carga da hierarquia (IDs únicos M/F/U/S/C direto do banco) ---- */
async function recarregarHierarquia(preservar) {
  const dados = await (await fetch('/api/hierarquia')).json();
  H = dados && dados.comarcas ? dados : { comarcas: [], uteis: [] };
  construirMapas();
  indiceBusca = null;
  fullCache = null;
  if (preservar) renderEstadoAtual();
  else renderInicio();
  abrirLinkContato();
}
async function fullContatos() {
  if (!fullCache) {
    const todos = await (await fetch('/api/contatos')).json();
    fullCache = {};
    (Array.isArray(todos) ? todos : []).forEach(c => { fullCache[c.id] = c; });
  }
  return fullCache;
}

/* ---- gestão: editar / remover / criar ---- */
async function abrirEdicao(id) {
  const todos = await fullContatos();
  let c = todos[id];
  if (!c) {
    // Fora da lista plana já carregada (contato recém-criado, cache antigo):
    // busca o registro sozinho antes de dizer que ele não existe.
    const r = await fetch('/api/contatos/' + encodeURIComponent(id), { headers: auth() });
    if (r.ok) { c = await r.json(); todos[id] = c; }
  }
  if (!c) { toast('Contato não encontrado.', 'erro'); return; }
  editId = id; // ids de contato são texto (C1, C669): Number() os transformava em NaN
  $('e-nome').value = c.nome || c.descricao || '';
  $('e-cargo').value = c.cargo || c.tipo || '';
  $('e-tel').value = c.telefone || '';
  $('e-email').value = c.email || '';
  $('e-status').textContent = '';
  $('modal-edit').classList.remove('hidden');
}
$('e-cancel').onclick = () => $('modal-edit').classList.add('hidden');
$('e-salvar').onclick = async () => {
  const corpo = { nome: $('e-nome').value.trim(), cargo: $('e-cargo').value.trim(),
                  telefone: $('e-tel').value.trim(), email: $('e-email').value.trim() };
  const r = await fetch('/api/contatos/' + editId, { method: 'PUT', headers: auth(), body: JSON.stringify(corpo) });
  if (r.ok) { $('modal-edit').classList.add('hidden'); await recarregarHierarquia(true); }
  else $('e-status').textContent = 'Erro: ' + await r.text();
};
/* Conferir é dizer "este dado continua valendo hoje": grava quem olhou e
   quando, sem mexer no valor nem na procedência. Fica com o escopo do setor,
   como editar e remover — o servidor recusa fora dele. */
async function conferirContato(id, botao) {
  if (!id) return;
  if (botao) botao.disabled = true;
  const r = await fetch('/api/contatos/' + encodeURIComponent(id) + '/conferir',
    { method: 'POST', headers: auth(), body: '{}' });
  if (!r.ok) {
    if (botao) botao.disabled = false;
    mostrarToast('Não foi possível conferir: ' + await r.text(), 'erro');
    return;
  }
  await recarregarHierarquia(true);
  mostrarToast('Conferido hoje.');
}
async function excluirContato(id) {
  if (!confirm('Remover este contato?')) return;
  const r = await fetch('/api/contatos/' + id, { method: 'DELETE', headers: auth() });
  if (!r.ok) toast('Erro: ' + await r.text(), 'erro');
  await recarregarHierarquia(true);
}
// Telefones Úteis: dados globais, sem escopo de setor. Só o administrador vê
// os botões e o servidor recusa quem não for admin.
let utilEditando = null;
function abrirFormUtil(id) {
  const u = id ? (H.uteis || []).find(x => x.id === id) : null;
  if (id && !u) { mostrarToast('Telefone útil não encontrado.', 'erro'); return; }
  utilEditando = u ? u.id : null;
  $('u-nome').value = u ? (u.nome || '') : '';
  $('u-tipo').value = u ? (u.tipo || 'Telefone') : 'Telefone';
  $('u-valor').value = u ? (u.valor || '') : '';
  $('u-status').textContent = '';
  $('modal-util').classList.remove('hidden');
  $('u-nome').focus();
}
$('u-cancel').onclick = () => $('modal-util').classList.add('hidden');
$('u-salvar').onclick = async () => {
  const corpo = { nome: $('u-nome').value.trim(), tipo: $('u-tipo').value,
                  valor: $('u-valor').value.trim() };
  if (!corpo.nome || !corpo.valor) { $('u-status').textContent = 'Informe o nome e o número.'; return; }
  if (!TIPOS_UTIL.includes(corpo.tipo)) { $('u-status').textContent = 'Escolha o tipo: Telefone ou WhatsApp.'; return; }
  const r = await fetch('/api/uteis' + (utilEditando ? '/' + encodeURIComponent(utilEditando) : ''),
    { method: utilEditando ? 'PUT' : 'POST', headers: auth(), body: JSON.stringify(corpo) });
  if (!r.ok) { $('u-status').textContent = 'Erro: ' + await r.text(); return; }
  $('modal-util').classList.add('hidden');
  const criando = !utilEditando;
  utilEditando = null;
  await recarregarHierarquia(true);
  renderUteis();
  mostrarToast(criando ? 'Telefone criado.' : 'Telefone atualizado.');
};
async function excluirUtil(id) {
  if (!id || !confirm('Remover este telefone útil?')) return;
  const r = await fetch('/api/uteis/' + encodeURIComponent(id), { method: 'DELETE', headers: auth() });
  if (!r.ok) { mostrarToast('Erro: ' + await r.text(), 'erro'); return; }
  await recarregarHierarquia(true);
  renderUteis();
  mostrarToast('Telefone removido.');
}
// `setorAlvo`/`geraisAlvo` dizem qual formulário está aberto; quem os define é
// o botão "Novo contato" (setor, fórum ou comarca). O POST leva o nível certo:
// contato geral é gravado no setor virtual, sem o formulário saber disso.
async function salvarContato() {
  const alvo = setorAlvo ? { setor_id: setorAlvo }
    : (unidadeAlvo ? { unidade_id: unidadeAlvo }
    : (geraisAlvo ? { [geraisAlvo.campo]: geraisAlvo.id } : null));
  if (!alvo) { $('save-status').textContent = 'Local inválido.'; return; }
  const tipo = $('f-tipo').value;
  const valor = $('f-valor').value.trim();
  const quem = $('f-desc').value.trim() || 'Geral';
  if (!valor) { $('save-status').textContent = 'Informe o número ou o e-mail.'; return; }
  const ehEmail = String(tipo).toUpperCase() === 'E-MAIL';
  const corpo = Object.assign({ cargo: tipo, nome: quem, descricao: quem,
                  telefone: ehEmail ? '' : valor, email: ehEmail ? valor : '' }, alvo);
  const r = await fetch('/api/contatos', { method: 'POST', headers: auth(), body: JSON.stringify(corpo) });
  if (r.ok) {
    $('save-status').textContent = '';
    // O render seguinte recria o formulário vazio; não há o que limpar aqui.
    await recarregarHierarquia(true);
    mostrarToast('Contato criado.');
  } else $('save-status').textContent = 'Erro: ' + await r.text();
}

/* Texto do aviso de acesso: o demo público sobe somente leitura (=0) e o
   ambiente local/testes usa a aprovação automática (=1). A frase vem do
   /api/me para a interface nunca prometer o que o servidor não vai fazer. */
function aplicarAvisoAcesso() {
  const auto = !!(me && me.aprovacao_automatica);
  const dica = $('ped-dica');
  if (dica) dica.textContent = auto
    ? 'Ambiente de avaliação: a aprovação é automática (sinalizada como automática).'
    : 'Ambiente de avaliação: este ambiente é somente leitura — o pedido fica pendente e a aprovação é feita por um Administrador.';
  const man = $('manual-acesso-txt');
  if (man) man.textContent = auto
    ? 'Sem cadastro a visão é só consulta; com cadastro, gestão no seu escopo. Neste ambiente de avaliação a aprovação é automática e sinalizada como tal.'
    : 'Sem cadastro a visão é só consulta; com cadastro, gestão no seu escopo. Neste ambiente a aprovação é feita por um Administrador (o demo público é somente leitura).';
}

/* ---- acesso: entrar / pedir / sair ---- */
function aplicarPortao() {
  const mostrar = demoLogin && !logado();
  const bloco = $('demo-side');
  if (bloco) bloco.classList.toggle('hidden', !mostrar);
  // No demo o bloco ocupa o lugar do convite e do pedido de acesso: a
  // demonstração não cria solicitação, e o login real vive no rodapé do bloco.
  ['who-line', 'estado-hint', 'btn-pedir'].forEach(id => {
    const el = $(id);
    if (el) el.classList.toggle('hidden', mostrar);
  });
  const b = $('btn-entrar');
  if (b) b.classList.toggle('hidden', logado() || mostrar);
  // O aviso de demonstração também é a entrada mais à vista para quem chega sem
  // sessão (a outra é o rodapé da sidebar, gaveta no celular).
  aplicarAvisoDemo();
}
// Mora junto do portão porque depende das mesmas duas fontes: `demoLogin` chega
// de /api/config (assíncrono) e `me` de /api/me. Chamado de `aplicarPortao()`,
// roda nos dois momentos; chamado só do `refresh()`, o aviso do visitante
// aparecia tarde — ou nunca, quando a config chegava depois.
function aplicarAvisoDemo() {
  const visitanteDemo = Boolean(demoLogin) && !logado();
  const av = $('aviso-demo');
  if (av) av.classList.toggle('hidden', !((me && me.demo) || visitanteDemo) || avisoDemoFechado());
  const cta = $('aviso-acesso');
  if (cta) cta.classList.toggle('hidden', !visitanteDemo);
}
function avisoDemoFechado() {
  try { return sessionStorage.getItem('contatos-aviso-demo') === '1'; } catch (e) { return false; }
}
const avisoDemoX = $('aviso-demo-x');
if (avisoDemoX) {
  avisoDemoX.onclick = () => {
    try { sessionStorage.setItem('contatos-aviso-demo', '1'); } catch (e) {}
    const av = $('aviso-demo');
    if (av) av.classList.add('hidden');
  };
}
// Entrada direta do aviso. O primeiro desenho levava o visitante ao portão da
// sidebar (gaveta no celular, já à vista no desktop): no desktop o clique só
// movia o foco — sem anel visível —, e o botão parecia quebrado. Os dois botões
// chamam a mesma `entrarDemo()` do portão e entram com um clique, em qualquer
// largura, sem depender da gaveta.
const avisoAdmin = $('aviso-acesso-admin');
if (avisoAdmin) avisoAdmin.onclick = () => entrarDemo('admin', avisoAdmin);
const avisoGestor = $('aviso-acesso-gestor');
if (avisoGestor) avisoGestor.onclick = () => entrarDemo('gestor', avisoGestor);
// Configurações · linha Escopo. O selo do cabeçalho tem teto de uma linha; aqui
// a lista cabe em largura de parágrafo, mas um gestor com muitos escopos enchia
// o cartão de endereços. Até três, tudo à vista; do quarto em diante, o resto
// abre num disclosure (`aria-expanded` + `hidden`), e nada some para quem usa
// leitor de tela — o botão diz quantos estão escondidos.
const ESCOPOS_VISIVEIS = 3;
// O `refresh()` repinta o cartão a cada ação; sem esta flag, o disclosure
// fecharia sozinho no meio da leitura. Vive só nesta carga de página.
let escopoRestoAberto = false;

function pintarEscopo(me) {
  const alvo = $('conf-escopo');
  alvo.textContent = '';
  const escopos = (me.perfil && me.perfil.escopos) || [];
  if (!escopos.length) {
    alvo.textContent = me.escopo === 'all'
      ? 'Todos os locais (administrador).'
      : 'Sem escopo — a visão é só de consulta.';
    return;
  }
  // DOM, não innerHTML: nome de unidade é dado e não passa por construtor de
  // string — aqui não há superfície de injeção para o `test_render_seguro`
  // vigiar. Os itens são `span` porque `.config-value` é flex-column.
  const linha = (e) => {
    const s = document.createElement('span');
    s.className = 'config-escopo-item';
    s.textContent = `${e.nome} (${e.nivel})`;
    return s;
  };
  escopos.slice(0, ESCOPOS_VISIVEIS).forEach(e => alvo.appendChild(linha(e)));
  if (escopos.length <= ESCOPOS_VISIVEIS) return;

  const resto = document.createElement('div');
  resto.id = 'conf-escopo-resto';
  resto.className = 'config-escopo-resto';
  resto.hidden = !escopoRestoAberto;
  escopos.slice(ESCOPOS_VISIVEIS).forEach(e => resto.appendChild(linha(e)));
  alvo.appendChild(resto);

  const ocultos = escopos.length - ESCOPOS_VISIVEIS;
  const rotulo = () => (resto.hidden
    ? (ocultos === 1 ? 'Ver o escopo restante' : `Ver os ${ocultos} escopos restantes`)
    : 'Mostrar menos');
  const botao = document.createElement('button');
  botao.type = 'button';
  botao.className = 'config-ver-mais';
  botao.setAttribute('aria-expanded', String(!resto.hidden));
  botao.setAttribute('aria-controls', 'conf-escopo-resto');
  botao.textContent = rotulo();
  botao.addEventListener('click', () => {
    resto.hidden = !resto.hidden;
    escopoRestoAberto = !resto.hidden;
    botao.setAttribute('aria-expanded', String(!resto.hidden));
    botao.textContent = rotulo();
  });
  alvo.appendChild(botao);
}

async function refresh() {
  me = null;
  if (token) {
    const r = await fetch('/api/me', { headers: auth() });
    if (r.ok) me = await r.json();
    else { token = ''; localStorage.removeItem('contatos-token'); }
  }
  document.body.dataset.demo = me && me.demo ? '1' : '0';
  // Conta sem nome não passa daqui: o nome é do cadastro, não do pedido.
  // O resto da tela (menus, consulta) espera o cadastro ficar completo; só a
  // identidade da barra lateral é atualizada, para o modal não abrir sobre
  // uma tela dizendo "sem acesso".
  if (me && me.precisa_nome) {
    $('who-line').innerHTML = ICON_PESSOA + ' ' + esc(me.usuario);
    $('who-mail').classList.remove('hidden');
    $('who-mail').innerHTML = ICON_PESSOA + ' ' + esc(me.email || me.usuario);
    $('btn-sair').classList.remove('hidden');
    abrirNomeCadastro();
    return;
  }
  // O aviso também fala com quem chega sem sessão: sem ele, a única pista dos
  // perfis de demonstração é o portão no rodapé da sidebar (gaveta no celular).
  aplicarAvisoDemo();
  const dentro = logado();
  await carregarPendentes();
  // O gestor (não-admin, com escopo parcial) cai em "Minha gestão"; o admin
  // mantém o Dashboard da base inteira. Sem escopo, nenhum dos dois aparece.
  const temEscopo = dentro && me && me.admin !== 1 && me.escopo !== 'all' && (me.escopo || []).length > 0;
  // "Minha gestão" é a área do gestor, separada da consulta pública; o
  // Dashboard (base inteira) é do admin. Um perfil não vê o item do outro.
  $('menu-gestao').classList.toggle('hidden', !temEscopo);
  $('menu-dash').classList.toggle('hidden', !(dentro && me && (me.admin === 1 || me.escopo === 'all')));
  $('menu-notif').classList.toggle('hidden', !dentro);
  $('menu-sol').classList.toggle('hidden', !(dentro && me && me.admin));
  $('menu-meus').classList.toggle('hidden', !(dentro && me && me.escopo !== 'all'));
  $('menu-usu').classList.toggle('hidden', !(dentro && me && me.admin));
  ligarBackup();
  $('menu-reg').classList.toggle('hidden', !(dentro && me && me.admin));
  $('who-mail').classList.toggle('hidden', !dentro);
  if (dentro) $('who-mail').innerHTML = ICON_PESSOA + ' ' + esc(me.email || me.usuario);
  $('who-line').innerHTML = dentro ? ICON_PESSOA + ' ' + esc(me.usuario) : 'Sem acesso administrativo';
  // O bloco da demonstração vive no rodapé da sidebar; some quando alguém
  // entra e volta no logout. Sem demo_login ele nunca aparece.
  aplicarPortao();
  // O cadastro só existe para quem ainda não entrou: logado, a identidade já
  // está resolvida e o caminho é "Solicitar locais". No demo o portão deslogado
  // ocupa o lugar do botão, e a conta demo é somente leitura.
  const semEscopo = dentro && me && !me.admin && me.escopo !== 'all' &&
    (!Array.isArray(me.escopo) || !me.escopo.length);
  $('btn-pedir').classList.toggle('hidden', dentro || demoLogin);
  // Quem enxerga todos os locais não tem o que pedir: o botão da árvore só
  // faz sentido para escopo parcial — mesmo critério do botão por nó, que não
  // desenha "Solicitar acesso" quando `escopo === 'all'`.
  $('btn-pedir-locais').classList.toggle('hidden', !(dentro && me && me.escopo !== 'all'));
  $('btn-sair').classList.toggle('hidden', !dentro);
  // A fila é recortada pelo escopo: o admin vê a base inteira; o gestor vê
  // só os contatos que o servidor já deixaria conferir. Sem escopo, não aparece.
  const podeFila = dentro && !!me && (me.admin === 1 || me.escopo === 'all' ||
    (Array.isArray(me.escopo) && me.escopo.length > 0));
  const bFila = $('fc-antigos');
  if (bFila) bFila.classList.toggle('hidden', !podeFila);
  $('secao-admin').classList.toggle('hidden', !dentro);
  $('secao-consulta').classList.toggle('hidden', !dentro);
  $('btn-pedir').onclick = () => {
    if (logado()) { abrirPedidoNovo('cadastro'); return; }
    sessionStorage.setItem('pedirAposLogin', 'cadastro');
    location.href = '/oauth/login';
  };
  const av = $('aviso-sem-escopo');
  if (av) {
    av.classList.toggle('hidden', !semEscopo);
    const b = $('aviso-pedir-locais');
    if (b && !b.dataset.ligado) { b.dataset.ligado = '1'; b.onclick = () => abrirPedidoNovo('locais'); }
  }
  $('btn-pedir-locais').onclick = () => abrirPedidoNovo('locais');
  const meusNovo = $('meus-novo');
  if (meusNovo && !meusNovo.dataset.ligado) {
    meusNovo.dataset.ligado = '1';
    meusNovo.onclick = () => abrirPedidoNovo('locais');
  }
  const ehAdmin = dentro && (me.admin === 1 || me.escopo === 'all');
  const ehVisitante = dentro && !ehAdmin && !(me.escopo || []).length;
  const demoNota = me && me.demo ? ' · demonstração somente leitura' : '';
  // "Locais liberados" conta escopos efetivos, não linhas de `acessos`: quem
  // tem a comarca e um fórum dela por concessão antiga tem um escopo, e a
  // linha de Configurações logo abaixo diz o mesmo número.
  const liberados = (me && me.perfil && me.perfil.escopos) ? me.perfil.escopos.length : 0;
  $('estado-hint').textContent = !dentro
    ? 'Solicite acesso administrativo abaixo.'
    : (ehAdmin
      ? 'Logado como ' + me.usuario + ' (admin: todos os locais).' + demoNota
      : (ehVisitante
        ? 'Visitante — ' + me.usuario + ' (' + (me.email || 'sem e-mail') + '). Solicite acesso ou locais.' + demoNota
        : 'Logado como ' + me.usuario + ` (locais liberados: ${liberados}).` + demoNota));
  // O selo é uma faixa de uma linha: nome próprio só de comarca, o resto em
  // contagem (a regra mora em `rotulo_perfil`, no servidor, onde tem teste).
  // O texto é um <span> porque é ele que ganha ellipsis — no contêiner flex o
  // `text-overflow` não pega nó de texto solto.
  const selo = $('profile-badge');
  const rotuloSelo = dentro
    ? (me.perfil_rotulo || me.usuario)
    : 'Acesso administrativo';
  // O selo é botão: no celular não existe `title`, e é por ele que se chega à
  // lista de escopos em Configurações. Sem login não há ação — desabilitado,
  // sem prometer uma.
  selo.disabled = !dentro;
  selo.innerHTML = dentro
    ? ICON_PESSOA + '<span>' + esc(rotuloSelo) + '</span>'
      + '<span class="so-leitor"> — abrir Configurações</span>'
    : '<i>●</i><span>' + esc(rotuloSelo) + '</span>';
  // O `title` carrega a lista inteira até três escopos — acima disso ela vira
  // balão de várias linhas, que ninguém lê: o ponteiro passa a apontar para
  // Configurações, onde a lista é a mesma do disclosure (mesmo corte em três).
  // Não vai `aria-label`: o ellipsis é visual e o nome acessível já é o texto.
  const quantosEscopos = liberados;
  selo.title = !dentro
    ? rotuloSelo
    : (quantosEscopos > ESCOPOS_VISIVEIS
      ? `${quantosEscopos} escopos — detalhes em Configurações`
      : (me.perfil_lista ? 'Escopo: ' + me.perfil_lista : rotuloSelo));
  // A lista de pedidos é da administração (o GET /api/pedidos é admin-only).
  // Pedir para quem não é admin devolvia 403 a cada carga da página — e o
  // console do visitante enchia com um erro que não é erro. O badge e a view
  // são do admin; para os demais, nada a buscar.
  if (dentro && ehAdmin) carregarPedidos();
  aplicarAvisoAcesso();
  if (dentro) notifBadge(); else $('notif-count').textContent = '';
  // Cada papel entra na visão que é dele: o gestor em Minha gestão, o admin no
  // Dashboard (a base inteira) e o visitante sem escopo na consulta. A consulta
  // fica a um clique no menu para todos. Evita o pisca-pisca de abrir a consulta
  // e trocar de view depois.
  if (temEscopo) {
    VIEWS.forEach(v => { const s = $('view-' + v); if (s) s.classList.add('hidden'); });
    $('view-minha-gestao').classList.remove('hidden');
    marcarMenu('minha-gestao');
  } else if (ehAdmin) {
    VIEWS.forEach(v => { const s = $('view-' + v); if (s) s.classList.add('hidden'); });
    $('view-dashboard').classList.remove('hidden');
    marcarMenu('dashboard');
  } else {
    mostrarConsulta();
    marcarMenu('consulta');
  }
  if (dentro) {
    $('conf-logado').classList.remove('hidden');
    $('conf-conta').textContent = me.email || '—';
    $('conf-perfil').textContent = me.perfil_rotulo || '—';
    const iNome = $('conf-nome'), iUsuario = $('conf-usuario');
    if (iNome && document.activeElement !== iNome) iNome.value = me.nome || '';
    if (iUsuario && document.activeElement !== iUsuario) iUsuario.value = me.usuario || '';
    pintarEscopo(me);
  }
  else $('conf-logado').classList.add('hidden');
  $('conf-email').textContent = !me ? 'Entre para ver o estado'
    : (me.email_ok ? 'Configurado (envia de verdade)' : 'Só no sistema (sem provedor de e-mail)');
  await recarregarHierarquia(true);
  initMapa('map', 'map-msg', locsMapa(), nome => {
    const com = H.comarcas.find(x => !ehOrgao(x) && norm(x.nome) === norm(nome));
    if (com) abrirComarca(com.id);
  });
  // A view inicial já foi escolhida acima; aqui só carrega o conteúdo dela e
  // remarca o menu, porque `recarregarHierarquia` passa por `renderInicio` e
  // marca "Comarcas" como ativo. O admin precisa do resumo depois de `H`.
  if (temEscopo) {
    carregarMinhaGestao();
    marcarMenu('minha-gestao');
  } else if (ehAdmin) {
    carregarDashboard();
    marcarMenu('dashboard');
  }
}
$('btn-entrar').onclick = () => { $('modal-login').classList.remove('hidden'); $('l-status').textContent = ''; };
$('l-cancel').onclick = () => $('modal-login').classList.add('hidden');
(function capturarTokenGoogle() {
  const m = (location.hash || '').match(/[#&]token=([A-Za-z0-9]+)/);
  if (m) {
    token = m[1]; localStorage.setItem('contatos-token', token);
    history.replaceState(null, '', location.pathname + location.search);
  }
})();
$('btn-sair').onclick = async () => {
  try {
    await fetch('/api/logout', { method: 'POST', headers: auth() });
  } catch (e) {}
  token = ''; localStorage.removeItem('contatos-token');
  refresh();
};

/* ---- cadastro: nome completo ---- */
// O nome é a única identidade que o Google não garante (pode faltar no
// userinfo e nunca existiu para contas locais). Ele é colhido aqui, uma vez,
// e o pedido de acesso passa a usá-lo em vez de pedir de novo.
function abrirNomeCadastro() {
  const m = $('modal-nome');
  if (!m || !me) return;
  const inp = $('n-nome');
  if (!inp.value) inp.value = me.nome || '';
  $('n-status').textContent = '';
  m.classList.remove('hidden');
  setTimeout(() => { try { inp.focus(); } catch (e) {} }, 40);
}
async function salvarNomeCadastro() {
  const nome = $('n-nome').value.trim();
  if (nome.length < 2) {
    $('n-status').textContent = 'Informe seu nome completo.';
    return;
  }
  const r = await fetch('/api/me/nome', { method: 'POST', headers: auth(),
    body: JSON.stringify({ nome }) });
  const txt = await r.text();
  let j = {};
  try { j = JSON.parse(txt); } catch (e) {}
  if (!r.ok) { $('n-status').textContent = 'Erro: ' + (j.erro || txt); return; }
  me.nome = j.nome || nome;
  me.precisa_nome = false;
  $('modal-nome').classList.add('hidden');
  await refresh();
}
$('n-salvar').onclick = salvarNomeCadastro;
$('n-sair').onclick = () => $('btn-sair').click();
$('n-nome').addEventListener('keydown', ev => {
  if (ev.key === 'Enter') { ev.preventDefault(); salvarNomeCadastro(); }
});

/* ---- conta: nome completo e nome de usuário ---- */
// Identidade da conta não é dado do diretório (a mesma regra do cadastro):
// fica fora do bloqueio do demo, como o `/api/me/nome`. O e-mail é a
// identidade do Google e não muda por aqui.
function atualizarBarraConta() {
  if (!me) return;
  $('who-line').innerHTML = ICON_PESSOA + ' ' + esc(me.usuario);
  $('who-mail').innerHTML = ICON_PESSOA + ' ' + esc(me.email || me.usuario);
  const demoNota = me.demo ? ' · demonstração somente leitura' : '';
  const liberados = (me.perfil && me.perfil.escopos) ? me.perfil.escopos.length : 0;
  if (me.admin === 1 || me.escopo === 'all') {
    $('estado-hint').textContent = 'Logado como ' + me.usuario + ' (admin: todos os locais).' + demoNota;
  } else if (!(me.escopo || []).length) {
    $('estado-hint').textContent = 'Visitante — ' + me.usuario + ' (' + (me.email || 'sem e-mail') + '). Solicite acesso ou locais.' + demoNota;
  } else {
    $('estado-hint').textContent = 'Logado como ' + me.usuario + ` (locais liberados: ${liberados}).` + demoNota;
  }
}
async function salvarConta(ev) {
  if (ev) ev.preventDefault();
  const st = $('conf-status');
  const nome = $('conf-nome').value.trim().replace(/\s+/g, ' ');
  const usuario = $('conf-usuario').value.trim().toLowerCase();
  st.dataset.erro = '';
  if (nome.length < 2) {
    st.textContent = 'Informe seu nome completo.';
    st.dataset.erro = '1'; $('conf-nome').focus(); return;
  }
  if (!/^[a-z0-9][a-z0-9._-]{2,39}$/.test(usuario)) {
    st.textContent = 'Nome de usuário inválido: use 3 a 40 caracteres, letras sem acento, números, ponto, hífen ou sublinhado.';
    st.dataset.erro = '1'; $('conf-usuario').focus(); return;
  }
  const btn = $('conf-salvar');
  btn.disabled = true;
  st.textContent = 'Salvando…';
  try {
    const r = await fetch('/api/me/conta', { method: 'POST', headers: auth(),
      body: JSON.stringify({ nome, usuario }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      st.textContent = 'Erro: ' + (j.erro || 'não foi possível salvar');
      st.dataset.erro = '1';
      return;
    }
    me.nome = j.nome || nome;
    me.usuario = j.usuario || usuario;
    $('conf-nome').value = me.nome;
    $('conf-usuario').value = me.usuario;
    atualizarBarraConta();
    st.textContent = 'Dados salvos.';
    mostrarToast('Dados da conta atualizados.');
  } catch (e) {
    st.textContent = 'Erro de rede ao salvar. Tente de novo.';
    st.dataset.erro = '1';
  } finally {
    btn.disabled = false;
  }
}
$('conf-form').addEventListener('submit', salvarConta);

/* ---- árvore de locais do pedido (comarcas > fóruns > unidades > setores) ----
   A lista mostra o diretório inteiro, não uma comarca por vez: o pedido pode
   crescer para vários locais, e quem decide o recorte é quem marca. O filtro
   existe porque são 69 comarcas — rolar até Cachoeiro não é navegação. */
let pedSel = new Set();
let pedComAberto = new Set(), pedForumAberto = new Set(), pedUnidAberta = new Set();
const chavePed = (nivel, id) => nivel + ':' + id;
// Acesso acima cobre o que está abaixo: comarca liberada inclui os fóruns,
// as unidades e os setores dela. A marca da árvore usa a mesma regra de
// `cobre()` que os cartões já usam — chave exata sozinha deixava o fórum
// selecionável embaixo de uma comarca liberada.
function pedExato(nivel, id) {
  if (!logado()) return false;
  if (me.escopo === 'all') return true;
  return (me.escopo || []).some(a => a.nivel === nivel && String(a.alvo_id) === String(id));
}
function pedDescendentes(com) {
  const fora = [];
  (com.foruns || []).forEach(f => {
    fora.push(chavePed('forum', f.id));
    (f.nos || []).forEach(u => {
      fora.push(chavePed('unidade', u.id));
      (u.filhos || []).forEach(s => fora.push(chavePed('setor', s.id)));
    });
  });
  // A Sede não tem fórum: as unidades penduram direto na raiz do órgão.
  (com.nos || []).forEach(u => {
    fora.push(chavePed('unidade', u.id));
    (u.filhos || []).forEach(s => fora.push(chavePed('setor', s.id)));
  });
  return fora;
}
function preencherLocais() {
  pedSel = new Set();
  pedComAberto = new Set(); pedForumAberto = new Set(); pedUnidAberta = new Set();
  const campo = $('p-filtro');
  if (campo) {
    campo.value = '';
    // `oninput`, não `onchange`: filtrar 69 comarcas enquanto digita é o uso.
    campo.oninput = () => renderArvore();
  }
  renderArvore();
}
function pedComarcasVisiveis() {
  const termo = normBusca($('p-filtro') ? $('p-filtro').value : '');
  return (H.comarcas || []).filter(m => !ehOrgao(m) &&
    (!termo || normBusca(m.nome).indexOf(termo) >= 0))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}
// A Sede é pedível como órgão, mas não entra na lista alfabética: ela não é
// uma comarca judiciária e misturá-la entre "Afonso Cláudio" e "Água Doce"
// sugeriria que é mais uma. O bloco próprio fica no topo e é filtrável pelo
// mesmo campo.
function pedOrgaoVisivel() {
  const termo = normBusca($('p-filtro') ? $('p-filtro').value : '');
  return (H.comarcas || []).filter(m => ehOrgao(m) &&
    (!termo || normBusca(m.nome).indexOf(termo) >= 0))[0] || null;
}
function pedLinha(nivel, id, nome, detalhe, extraCls, temFilhos, aberto, onAbrir, tagCobertura) {
  const k = chavePed(nivel, id);
  const ja = cobre(nivel, id);
  const linha = document.createElement('div');
  linha.className = 'fa-loc' + (extraCls ? ' ' + extraCls : '');
  const chk = document.createElement('input');
  chk.type = 'checkbox'; chk.className = 'fa-loc-check';
  chk.checked = pedSel.has(k); chk.disabled = ja;
  chk.onchange = () => { pedAlternar(nivel, id, chk.checked); };
  linha.appendChild(chk);
  const meio = document.createElement('div');
  meio.className = 'fa-loc-body';
  if (temFilhos) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'fa-nome-btn';
    btn.textContent = (aberto ? '▾ ' : '▸ ') + nome;
    btn.title = ja ? 'Já incluído no seu acesso — abra para ver as unidades e os setores' : 'Abrir para escolher unidades e setores';
    btn.onclick = e => { e.preventDefault(); e.stopPropagation(); onAbrir(); };
    meio.appendChild(btn);
  } else {
    const b = document.createElement('span'); b.className = 'fa-loc-nome'; b.textContent = nome; meio.appendChild(b);
  }
  if (detalhe) { const sm = document.createElement('small'); sm.textContent = detalhe; meio.appendChild(sm); }
  if (ja && me.escopo !== 'all') {
    linha.classList.add('fa-loc--liberado');
    const exato = pedExato(nivel, id);
    // A etiqueta aparece onde o acesso começa: no nível concedido ("já
    // liberado") e no fórum logo abaixo de uma comarca liberada. Repetir a
    // pílula em unidade e setor transformava a árvore num paredão de tags.
    if (exato || tagCobertura || nivel === 'forum') {
      const jv = document.createElement('small');
      jv.className = 'fa-loc-tag';
      jv.textContent = exato ? '✓ já liberado'
        : (tagCobertura ? '✓ incluído no órgão' : '✓ incluído na comarca');
      jv.title = exato ? ''
        : (tagCobertura ? 'O órgão liberado já inclui esta unidade e tudo abaixo dela.'
                        : 'A comarca liberada já inclui este fórum e tudo abaixo dele.');
      meio.appendChild(jv);
    }
  }
  linha.appendChild(meio);
  linha.onclick = e => {
    if (e.target === chk || (e.target.closest && e.target.closest('button'))) return;
    if (chk.disabled) return;
    chk.checked = !chk.checked;
    pedAlternar(nivel, id, chk.checked);
  };
  return linha;
}
function pedAlternar(nivel, id, marcado) {
  const k = chavePed(nivel, id);
  if (marcado) {
    // Marcar um nível apaga os descendentes já marcados: o pedido não precisa
    // repetir o que o nível acima já inclui.
    if (nivel === 'comarca') {
      const com = encontrarComarca(id);
      if (com) pedDescendentes(com).forEach(x => pedSel.delete(x));
    } else if (nivel === 'forum') {
      const f = encontrarForum(id);
      ((f && f.nos) || []).forEach(u => {
        pedSel.delete(chavePed('unidade', u.id));
        (u.filhos || []).forEach(s => pedSel.delete(chavePed('setor', s.id)));
      });
    } else if (nivel === 'unidade') {
      const ach = acharUnidade(id);
      ((ach && ach.no && ach.no.filhos) || []).forEach(s => pedSel.delete(chavePed('setor', s.id)));
    }
    pedSel.add(k);
  } else pedSel.delete(k);
  renderArvore(true);
}
function atualizarContagemPed() {
  const n = pedSel.size;
  $('ped-sel-count').textContent = n ? `(${n} selecionado${n === 1 ? '' : 's'})` : '';
  const alvo = $('ped-comarcas-n');
  if (!alvo) return;
  const total = (H.comarcas || []).filter(m => !ehOrgao(m)).length;
  const vis = pedComarcasVisiveis().length;
  const org = !!pedOrgaoVisivel();
  let texto = vis === total ? plur(total, 'comarca', 'comarcas')
    : `${vis} de ${total} comarcas`;
  if (org) texto = vis ? texto + ' + Sede' : 'Sede Administrativa';
  alvo.textContent = total ? texto : '';
}
function renderArvore(manterRolagem) {
  const box = $('p-arvore');
  if (!box) return;
  const top = manterRolagem ? box.scrollTop : 0;
  box.textContent = '';
  const total = (H.comarcas || []).filter(m => !ehOrgao(m)).length;
  const lista = pedComarcasVisiveis();
  const org = pedOrgaoVisivel();
  if (!total && !org) {
    const aviso = document.createElement('p');
    aviso.className = 'fa-dica';
    aviso.style.margin = '6px 4px';
    aviso.textContent = 'Os locais não carregaram. Recarregue a página para tentar de novo.';
    box.appendChild(aviso);
    atualizarContagemPed();
    return;
  }
  if (!lista.length && !org) {
    const aviso = document.createElement('p');
    aviso.className = 'fa-dica';
    aviso.style.margin = '6px 4px';
    aviso.textContent = 'Nenhum local com esse nome.';
    box.appendChild(aviso);
    atualizarContagemPed();
    return;
  }
  // Uma unidade e os setores dela valem nos dois caminhos: dentro de um fórum
  // (comarca) e direto sob a raiz (Sede, que não tem fórum).
  const appendUnidade = (u, clsU, clsS, tagCobertura) => {
    const abertoU = pedUnidAberta.has(String(u.id));
    const linhaU = pedLinha('unidade', u.id, u.nome, null, clsU, (u.filhos || []).length > 0, abertoU,
      () => {
        if (abertoU) pedUnidAberta.delete(String(u.id));
        else pedUnidAberta.add(String(u.id));
        renderArvore(true);
      }, tagCobertura);
    if (u.selecionavelAcesso === false) linhaU.querySelector('input').disabled = true;
    box.appendChild(linhaU);
    if (!abertoU) return;
    (u.filhos || []).forEach(s => {
      const linhaS = pedLinha('setor', s.id, s.nome, null, clsS, false);
      if (s.selecionavelAcesso === false) linhaS.querySelector('input').disabled = true;
      box.appendChild(linhaS);
    });
  };
  if (org) {
    const abertoO = pedComAberto.has(String(org.id));
    const detO = `órgão • ${plur((org.nos || []).length, 'unidade', 'unidades')} • ${plur(org.qtdContatos || 0, 'contato', 'contatos')}`;
    box.appendChild(pedLinha('comarca', org.id, org.nome, detO, 'fa-loc--comarca fa-loc--orgao',
      (org.nos || []).length > 0, abertoO,
      () => {
        if (abertoO) pedComAberto.delete(String(org.id));
        else pedComAberto.add(String(org.id));
        renderArvore(true);
      }));
    if (abertoO) (org.nos || []).forEach(u => appendUnidade(u, 'fa-loc--sub', 'fa-loc--sub2', true));
  }
  lista.forEach(com => {
    const abertoC = pedComAberto.has(String(com.id));
    const detC = `${plur((com.foruns || []).length, 'fórum', 'fóruns')} • ${plur(com.qtdContatos || 0, 'contato', 'contatos')}`;
    const linhaC = pedLinha('comarca', com.id, com.nome, detC, 'fa-loc--comarca',
      (com.foruns || []).length > 0, abertoC,
      () => {
        if (abertoC) pedComAberto.delete(String(com.id));
        else pedComAberto.add(String(com.id));
        renderArvore(true);
      });
    // Comarca sem contato não é pedível: o selo diz por quê, em vez de a linha
    // parecer selecionável e o pedido não servir para nada.
    if (!(com.qtdContatos || 0)) {
      linhaC.querySelector('input').disabled = true;
      linhaC.classList.add('fa-loc--liberado');
      const sem = document.createElement('small');
      sem.className = 'fa-loc-tag fa-loc-tag--vazio';
      sem.textContent = 'sem contatos';
      linhaC.querySelector('.fa-loc-body').appendChild(sem);
    }
    box.appendChild(linhaC);
    if (!abertoC) return;
    (com.foruns || []).forEach(f => {
      const abertoF = pedForumAberto.has(String(f.id));
      const temU = (f.nos || []).length > 0;
      box.appendChild(pedLinha('forum', f.id, f.nome, plur(f.qtdContatos || 0, 'contato', 'contatos'),
        'fa-loc--sub', temU, abertoF,
        () => {
          if (abertoF) pedForumAberto.delete(String(f.id));
          else pedForumAberto.add(String(f.id));
          renderArvore(true);
        }));
      if (!abertoF) return;
      (f.nos || []).forEach(u => appendUnidade(u, 'fa-loc--sub2', 'fa-loc--sub3'));
    });
  });
  box.scrollTop = top;
  atualizarContagemPed();
}
async function abrirPedidoNovo(modo) {
  if (!logado()) {
    sessionStorage.setItem('pedirAposLogin', 'pedido');
    $('modal-login').classList.remove('hidden');
    $('l-status').textContent = 'Entre com sua conta Google para solicitar acesso.';
    return;
  }
  window._pedModo = 'pedido';
  mostrarPedido();
  $('p-status').textContent = '';
  const modoLocais = modo === 'locais';
  const tituloPed = document.querySelector('#view-pedido .fa-head h2');
  if (tituloPed) tituloPed.textContent = modoLocais ? 'Solicitar acesso a locais' : 'Solicitar acesso administrativo';
  $('ped-hint').textContent = modoLocais
    ? 'Escolha comarcas, a Sede, fóruns, unidades ou setores para ampliar seu acesso. O que já está liberado aparece marcado.'
    : 'Escolha os locais que você precisa gerenciar. A conta já está identificada; a aprovação é do administrador.';
  if (!(H.comarcas || []).length) { try { await recarregarHierarquia(true); } catch (e) {} }
  preencherLocais();
  $('bloco-locais').classList.remove('hidden');
  // Caixa de Administrador só para o dono do ambiente (allowlist ADMIN_EMAILS).
  const podeAdmin = !!(me && me.pode_admin);
  $('bloco-admin').classList.toggle('hidden', !podeAdmin);
  if (!podeAdmin) $('p-admin').checked = false;
  // No demo o formulário abre inteiro (é o fluxo que o recrutador precisa
  // ver), mas o envio fica desligado. O aviso explica o porquê no lugar do
  // clique que não faria nada.
  const demo = !!(me && me.demo);
  const env = $('p-enviar');
  if (env) {
    env.disabled = demo;
    env.title = demo ? 'No modo demonstração o envio está desligado.' : '';
  }
  const nota = $('ped-demo-nota');
  if (nota) nota.classList.toggle('hidden', !demo);
}
function mostrarPedido() {
  VIEWS.forEach(v => { const s = $('view-' + v); if (s) s.classList.add('hidden'); });
  $('view-pedido').classList.remove('hidden');
  document.querySelectorAll('.menu-item[data-view]').forEach(b => b.classList.remove('active'));
  try { window.scrollTo(0, 0); } catch (e) {}
}
// A identidade do pedido é a da sessão: o nome vem do cadastro, o e-mail da
// conta Google e o usuário do próprio cadastro. Nada disso se digita aqui.
function voltarConsulta() {
  mostrarConsulta();
  marcarMenu('consulta');
  renderInicio();
}
$('p-cancel').onclick = () => {
  voltarConsulta();
};
$('ped-voltar').onclick = () => voltarConsulta();

/* ---- confirmação dinâmica de solicitação por nível (via hierarquia) ---- */
const plur = (n, um, muitos) => `${n} ${n === 1 ? um : muitos}`;
async function abrirConf(nivel, id, nome) {
  confPed = { nivel, alvo_id: id };
  $('c-status').textContent = '';
  $('c-motivo').value = '';
  let texto = '';
  if (nivel === 'comarca') {
    const m = encontrarComarca(id);
    texto = `Solicitar acesso à comarca <b>${esc(nome || (m && m.nome) || id)}</b> inteira — ` +
            `abrange ${plur(m ? m.qtdForuns : 0, 'fórum', 'fóruns')} e ` +
            `${plur(m ? m.qtdUnidades : 0, 'unidade', 'unidades')}` +
            `${(m && m.qtdUnidades) ? ' — com os setores de cada uma' : ''}?`;
  } else if (nivel === 'forum') {
    const f = encontrarForum(id);
    const nSet = f ? qtdSetores(f.nos || []) : 0;
    texto = `Solicitar acesso ao fórum <b>${esc(nome || (f && f.nome) || id)}</b> inteiro — ` +
            `abrange ${plur((f ? f.nos : []).length, 'unidade', 'unidades')} e ` +
            `${plur(nSet, 'setor', 'setores')}?`;
  } else if (nivel === 'unidade') {
    const ach = acharUnidade(id);
    const nSet = ach ? (ach.no.filhos || []).length : 0;
    texto = `Solicitar acesso à unidade <b>${esc(nome || (ach && ach.no.nome) || id)}</b> inteira — ` +
            `abrange ${plur(nSet, 'setor', 'setores')}?`;
  } else {
    texto = `Solicitar acesso ao setor <b>${esc(nome || id)}</b>?`;
  }
  $('conf-texto').innerHTML = texto;
  const demo = !!(me && me.demo);
  const env = $('c-enviar');
  if (env) {
    env.disabled = demo;
    env.title = demo ? 'No modo demonstração o envio está desligado.' : '';
  }
  const nota = $('c-demo-nota');
  if (nota) nota.classList.toggle('hidden', !demo);
  $('modal-conf').classList.remove('hidden');
}
$('c-cancel').onclick = () => $('modal-conf').classList.add('hidden');
$('c-enviar').onclick = async () => {
  const corpo = { nome: me.usuario, email: me.email, usuario: me.usuario,
                  motivo: $('c-motivo').value.trim(),
                  nivel: confPed.nivel, alvo_id: confPed.alvo_id };
  const r = await fetch('/api/pedidos', { method: 'POST',
    headers: auth(), body: JSON.stringify(corpo) });
  if (!r.ok) { $('c-status').textContent = 'Erro: ' + await r.text(); return; }
  $('c-status').textContent = 'Pedido enviado. Aguarde a aprovação do administrador.';
  // Depois de enviar, o formulário sai de cena: sem botão que parece clicável
  // e sem dar a impressão de que dá para pedir duas vezes.
  $('c-enviar').disabled = true;
  pedPendentes.add(String(confPed.alvo_id));
  if (typeof renderInicio === 'function') { try { renderInicio(); } catch (e) {} }
  setTimeout(() => {
    $('modal-conf').classList.add('hidden');
    $('c-enviar').disabled = false;
    $('c-status').textContent = '';
    $('c-motivo').value = '';
  }, 2600);
};
$('p-enviar').onclick = async () => {
  const corpo = { motivo: $('p-motivo').value.trim(),
                  admin: ($('p-admin').checked === true),
                  escopos: [...pedSel].map(k => {
                    const i = k.indexOf(':');
                    return { tipo: k.slice(0, i), id: k.slice(i + 1) };
                  }) };
  const r = await fetch('/api/pedidos', { method: 'POST',
    headers: auth(), body: JSON.stringify(corpo) });
  const txt = await r.text();
  let j = {};
  try { j = JSON.parse(txt); } catch (e) {}
  if (r.ok && j.auto_aprovado) {
    $('p-status').textContent = 'Acesso liberado automaticamente (ambiente de avaliação).';
    try { me = await (await fetch('/api/me', { headers: auth() })).json(); } catch (e) {}
    setTimeout(() => voltarConsulta(), 900);
    return;
  }
  $('p-status').textContent = r.ok
    ? 'Pedido enviado. Aguarde a aprovação do administrador.'
    : 'Erro: ' + (j.erro || txt);
};

/* ---- dashboard ---- */
function escopoInfo(nivel, id) {
  nivel = String(nivel || ''); id = String(id || '');
  if (nivel === 'comarca') {
    const no = encontrarComarca(id);
    return no ? { nivel, id, no, comarca: no, forum: null } : null;
  }
  if (nivel === 'forum') {
    const no = encontrarForum(id);
    const comarca = encontrarComarca(mapForumComarca[id]);
    return no && comarca ? { nivel, id, no, comarca, forum: no } : null;
  }
  if (nivel === 'unidade') {
    const ach = acharUnidade(id);
    return ach ? { nivel, id, no: ach.no, comarca: ach.comarca, forum: ach.forum } : null;
  }
  if (nivel === 'setor') {
    const uid = mapSetorUnidade[id];
    const ach = uid ? acharUnidade(uid) : null;
    if (!ach) return null;
    const no = encontrarNo(ach.no.filhos || [], id);
    return no ? { nivel, id, no, comarca: ach.comarca, forum: ach.forum, unidade: ach.no } : null;
  }
  return null;
}
// Escopos podem vir com pai e filho (comarca + fórum). O pai já cobre o
// filho; manter os dois dobraria os contatos no painel.
function escopoRaizes() {
  const lista = Array.isArray(me && me.escopo) ? me.escopo.slice() : [];
  const chaves = new Set(lista.map(a => String(a.nivel) + ':' + String(a.alvo_id)));
  const ordem = { comarca: 1, forum: 2, unidade: 3, setor: 4 };
  lista.sort((a, b) => (ordem[a.nivel] || 9) - (ordem[b.nivel] || 9));
  const vistos = new Set(), saida = [];
  for (const a of lista) {
    const nivel = String(a.nivel || ''), id = String(a.alvo_id || '');
    if (!nivel || !id || vistos.has(nivel + ':' + id)) continue;
    let ancestrais = [];
    if (nivel === 'forum') ancestrais = [['comarca', mapForumComarca[id]]];
    else if (nivel === 'unidade') {
      const f = mapNoForum[id], c = mapNoComarca[id];
      ancestrais = f ? [['forum', f], ['comarca', c]] : [['comarca', c]];
    } else if (nivel === 'setor') {
      const u = mapSetorUnidade[id];
      if (u) {
        const f = mapNoForum[u], c = mapNoComarca[u];
        ancestrais = [['unidade', u], ['comarca', c]];
        if (f) ancestrais.push(['forum', f]);
      }
    }
    if (ancestrais.some(([n, i]) => i && chaves.has(n + ':' + String(i)))) continue;
    const info = escopoInfo(nivel, id);
    if (info) { vistos.add(nivel + ':' + id); saida.push(info); }
  }
  return saida;
}
function contarEscopo(raizes) {
  const ids = { comarca: new Set(), forum: new Set(), unidade: new Set(), setor: new Set() };
  const addArvore = (no) => {
    const t = String(no.tipo || '').toUpperCase();
    if (t === 'SETOR') ids.setor.add(String(no.id));
    else if (t === 'UNIDADE') ids.unidade.add(String(no.id));
    (no.filhos || []).forEach(addArvore);
  };
  raizes.forEach(r => {
    ids.comarca.add(String(r.comarca.id));
    if (r.forum) ids.forum.add(String(r.forum.id));
    if (r.nivel === 'comarca') {
      (r.no.foruns || []).forEach(f => { ids.forum.add(String(f.id)); (f.nos || []).forEach(addArvore); });
      (r.no.nos || []).forEach(addArvore);
    } else if (r.nivel === 'forum') {
      (r.no.nos || []).forEach(addArvore);
    } else if (r.nivel === 'unidade') {
      addArvore(r.no);
    } else if (r.nivel === 'setor') {
      ids.setor.add(String(r.no.id));
    }
  });
  return {
    comarcas: ids.comarca.size, foruns: ids.forum.size, unidades: ids.unidade.size,
    setores: ids.setor.size,
    contatos: raizes.reduce((a, r) => a + Number(r.no.qtdContatos || 0), 0)
  };
}
function resumoEscopo(r) {
  const partes = [];
  if (r.nivel === 'comarca') {
    partes.push(rotuloQuantidade(r.no.qtdForuns, 'fórum', 'fóruns'));
    partes.push(rotuloQuantidade(r.no.qtdUnidades, 'unidade', 'unidades'));
    const unidades = (r.no.foruns || []).reduce((a, f) => a.concat(f.nos || []), []).concat(r.no.nos || []);
    partes.push(rotuloQuantidade(qtdSetores(unidades), 'setor', 'setores'));
  } else if (r.nivel === 'forum') {
    partes.push(rotuloQuantidade(r.no.qtdUnidades, 'unidade', 'unidades'));
    partes.push(rotuloQuantidade(qtdSetores(r.no.nos || []), 'setor', 'setores'));
  } else if (r.nivel === 'unidade') {
    partes.push(rotuloQuantidade(qtdSetores(r.no.filhos || []), 'setor', 'setores'));
  }
  partes.push(rotuloQuantidade(r.no.qtdContatos, 'contato', 'contatos'));
  return partes.filter(Boolean).join(' · ');
}
function cardEscopo(r) {
  const rot = { comarca: 'Comarca', forum: 'Fórum', unidade: 'Unidade', setor: 'Setor' }[r.nivel] || r.nivel;
  const icone = { comarca: '🏙️', forum: '🏢', unidade: '🏬', setor: '🗂️' }[r.nivel] || '📍';
  const trilha = [];
  if (r.nivel !== 'comarca') {
    trilha.push(r.comarca.nome);
    if (r.forum) trilha.push(r.forum.nome);
    if (r.nivel === 'setor' && r.unidade) trilha.push(r.unidade.nome);
  }
  return '<article class="escopo-card">' +
    '<span class="escopo-icone" aria-hidden="true">' + icone + '</span>' +
    '<div class="escopo-corpo"><div class="escopo-top">' +
      '<span class="escopo-nivel escopo-nivel--' + esc(r.nivel) + '">' + esc(rot) + '</span>' +
      '<b>' + esc(r.no.nome) + '</b>' +
    '</div><p>' +
      (trilha.length ? '<span class="escopo-trilha">' + esc(trilha.join(' › ')) + '</span> · ' : '') +
      esc(resumoEscopo(r)) +
    '</p></div>' +
    '<button type="button" class="btn-ghost dark" data-abrir-escopo="' + esc(r.nivel) + '" data-id="' + esc(r.id) + '">Abrir na consulta</button>' +
    '</article>';
}
function abrirEscopo(nivel, id) {
  const info = escopoInfo(nivel, id);
  if (!info) return;
  if (String(nivel) === 'comarca') { mostrarConsulta(); abrirComarca(id); return; }
  estado.comarcaId = String(info.comarca.id);
  estado.forumId = info.forum ? String(info.forum.id) : '';
  estado.noId = (nivel === 'unidade' || nivel === 'setor') ? String(id) : '';
  mostrarConsulta();
  marcarMenu('consulta');
  if (nivel === 'forum') renderForum(); else renderNo();
}
function carregarMinhaGestao() {
  if (!logado() || !me || me.admin === 1 || me.escopo === 'all') return;
  const raizes = escopoRaizes();
  const c = contarEscopo(raizes);
  const locais = raizes.length === 1 ? '1 local' : `${raizes.length} locais`;
  const comarcas = [...new Set(raizes.map(r => r.comarca.nome))].join(', ');
  const sub = $('mg-sub');
  if (sub) {
    sub.textContent = raizes.length
      ? `Seu escopo: ${comarcas} — ${locais} e ${c.contatos} ${c.contatos === 1 ? 'contato' : 'contatos'}.`
      : 'Nenhum local liberado ainda. Peça acesso para começar.';
  }
  const resumo = $('mg-resumo');
  if (resumo) {
    resumo.innerHTML = raizes.length ? [
      [raizes.length, 'local', 'locais'],
      [c.comarcas, 'comarca', 'comarcas'],
      [c.foruns, 'fórum', 'fóruns'],
      [c.unidades, 'unidade', 'unidades'],
      [c.setores, 'setor', 'setores'],
      [c.contatos, 'contato', 'contatos'],
    ].map(([n, s, p]) => `<span class="mg-chip"><b>${Number(n)}</b> ${esc(Number(n) === 1 ? s : p)}</span>`).join('') : '';
  }
  const lista = $('mg-lista');
  if (lista) {
    const html = raizes.map(cardEscopo).join('') ||
      '<div class="fc-empty">Nenhum local no seu escopo.</div>';
    lista.innerHTML = html;
    document.querySelectorAll('#mg-lista [data-abrir-escopo]').forEach(b => {
      b.onclick = () => abrirEscopo(b.dataset.abrirEscopo, b.dataset.id);
    });
  }
}
async function carregarDashboard() {
  if (!logado()) return;
  // O gestor não usa mais o Dashboard: a área dele é "Minha gestão".
  if (!(me.admin === 1 || me.escopo === 'all')) return;
  const r = await (await fetch('/api/resumo', { headers: auth() })).json();
  if (!r || r.erro) return;
  const coms = (H.comarcas || []).filter(m => !ehOrgao(m));
  const totalGeral = coms.reduce((a, c) => a + (c.qtdContatos || 0), 0);
  // totalGeral soma só as comarcas; a estrutura central (sede, gabinetes,
  // núcleos) não entra na conta. O total do banco vem em saude.total_contatos.
  const totalTodos = Number((r.saude || {}).total_contatos || totalGeral);
  const totalCentral = Math.max(0, totalTodos - totalGeral);
  $('dash-sub').textContent =
    `Admin: ${totalTodos.toLocaleString('pt-BR')} contatos — ${totalGeral.toLocaleString('pt-BR')} em ${coms.length} comarcas e ${totalCentral.toLocaleString('pt-BR')} na Sede.`;
  // "Sem alteração (6m+)": contato sem linha de registro nem conferência nos
  // últimos 180 dias. Numa base recém-carregada ele se aproxima do total, e o
  // demo explicava isso só no title (que não abre no dedo); a nota abaixo dos
  // cartões diz o mesmo em texto visível, e só no modo demonstração.
  const obsoletos = Number((r.saude || {}).obsoletos_180d || 0);
  const comRegistro = Math.max(0, totalTodos - obsoletos);
  const pctObsoletos = totalTodos ? Math.round(1000 * obsoletos / totalTodos) / 10 : 0;
  $('dash-cards').innerHTML = [
    ['🏙️ Comarcas', coms.length],
    ['🏢 Fóruns', r.por_forum.length],
    ['🏬 Unidades', r.por_unidade.length],
    ['🗂️ Setores', r.por_setor.length],
    ['👥 Contatos cadastrados', totalTodos],
    ['⏳ Solicitações pendentes', r.pendentes],
    ['🔄 Alterações no registro (30d)', (r.saude || {}).alteracoes_30d || 0],
    ['🕓 Sem alteração no registro (6m+)', obsoletos,
     'Contatos sem alteração no registro nem conferência nos últimos 6 meses.'],
  ].map(([t, v, dica]) => `<div class="dash-card"${dica ? ' title="' + esc(dica) + '"' : ''}><span>${Number(v).toLocaleString('pt-BR')}</span>${esc(t)}</div>`).join('');
  const nota = $('dash-nota');
  if (nota) {
    if (me.demo) {
      nota.textContent =
        'Sem alteração (6m+): no demo, ' +
        `${obsoletos.toLocaleString('pt-BR')} de ${totalTodos.toLocaleString('pt-BR')} contatos ` +
        `(${pctObsoletos.toLocaleString('pt-BR')}%) vêm de uma carga única — só ` +
        `${comRegistro.toLocaleString('pt-BR')} foram tocados pela trilha de exemplo no semestre. ` +
        'Numa instalação em uso, o número cai conforme as alterações e conferências são registradas.';
      nota.classList.remove('hidden');
    } else {
      nota.textContent = '';
      nota.classList.add('hidden');
    }
  }
  const max = Math.max(1, ...coms.map(c => c.qtdContatos || 0));
  $('dash-mun').innerHTML = coms.map(c => {
    const w = Math.round(100 * (c.qtdContatos || 0) / max);
    return `<div class="bar-row"><span class="bar-label">${esc(c.nome)}</span>` +
      `<span class="bar-track"><span class="bar-fill" style="width:${w}%"></span></span>` +
      `<span class="bar-num">${c.qtdContatos || 0}</span></div>`;
  }).join('');
  $('dash-ult').innerHTML = (r.ultimos || []).map(x =>
    `<li><b>${esc(x.acao)}</b> — ${esc(x.detalhe)} <i>${esc(x.data)}</i></li>`
  ).join('') || '<li>Sem registros.</li>';
}

/* ---- configurações: tema ---- */
function aplicarTema() {
  const dark = (localStorage.getItem('contatos-theme') || 'light') === 'dark';
  document.body.dataset.theme = dark ? 'dark' : 'light';
  const t = $('toggle-dark-mode');
  if (t) t.checked = dark;
}
$('toggle-dark-mode').onchange = (e) => {
  localStorage.setItem('contatos-theme', e.target.checked ? 'dark' : 'light');
  aplicarTema();
};
aplicarTema();
try { sincronizarFavs(); } catch (e) {}

/* ---- notificações ---- */
// Agrupadas por estado (não lidas / já lidas), com ícone por tipo e tempo
// relativo. O carimbo do banco é UTC (`datetime('now')`), então a leitura
// converte para o fuso do navegador antes de comparar com o agora.
const SVG_NT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">';
const NOTIF_ICONES = {
  aprovada: { classe: 'ok', svg: SVG_NT + '<path d="M20 6 9 17l-5-5"/></svg>' },
  recusada: { classe: 'erro', svg: SVG_NT + '<circle cx="12" cy="12" r="9"/><path d="m15 9-6 6M9 9l6 6"/></svg>' },
  solicitacao: { classe: 'pedido', svg: SVG_NT + '<path d="M4 5h16v14H4z"/><path d="m4 7 8 6 8-6"/></svg>' },
  pedido: { classe: 'pedido', svg: SVG_NT + '<path d="M4 5h16v14H4z"/><path d="m4 7 8 6 8-6"/></svg>' },
  contato: { classe: 'contato', svg: SVG_NT + '<path d="M12 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8z"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>' },
  info: { classe: 'info', svg: SVG_NT + '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></svg>' }
};
function notifIcone(tipo) {
  const t = NOTIF_ICONES[String(tipo || 'info')] || NOTIF_ICONES.info;
  return '<span class="nt-icone nt-icone--' + t.classe + '" aria-hidden="true">' + t.svg + '</span>';
}
function notifQuando(v) {
  const bruto = String(v || '');
  const d = new Date(bruto ? bruto.replace(' ', 'T') + 'Z' : '');
  if (isNaN(d.getTime())) return { curto: bruto, titulo: bruto, iso: '' };
  const min = Math.floor((Date.now() - d.getTime()) / 60000);
  let curto;
  if (min < 1) curto = 'agora';
  else if (min < 60) curto = 'há ' + min + ' min';
  else if (min < 1440) {
    const h = Math.floor(min / 60);
    curto = 'há ' + h + (h === 1 ? ' hora' : ' horas');
  } else if (min < 2880) curto = 'ontem';
  else if (min < 10080) curto = 'há ' + Math.floor(min / 1440) + ' dias';
  else curto = d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
  const titulo = d.toLocaleString('pt-BR',
    { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  return { curto: curto, titulo: titulo, iso: d.toISOString() };
}
function notifHtml(n) {
  const nova = !n.lida;
  const q = notifQuando(n.data);
  const botao = nova
    ? '<button type="button" class="nt-lida" data-nid="' + n.id + '" title="Marcar como lida" aria-label="Marcar esta notificação como lida">' +
      '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m5 12.5 4.5 4.5L19 7"/></svg></button>'
    : '';
  return '<li class="nt-item' + (nova ? ' nt-item--nova' : '') + '">' +
    notifIcone(n.tipo) +
    '<div class="nt-corpo">' +
      '<p class="nt-texto">' + esc(n.texto) + '</p>' +
      '<p class="nt-meta"><time datetime="' + esc(q.iso) + '" title="' + esc(q.titulo) + '">' + esc(q.curto) + '</time></p>' +
    '</div>' + botao +
  '</li>';
}
function notifGrupo(titulo, itens) {
  return '<section class="nt-grupo">' +
    '<h2 class="nt-grupo-tit">' + esc(titulo) + ' <span class="nt-conta">' + itens.length + '</span></h2>' +
    '<ul class="nt-lista">' + itens.map(notifHtml).join('') + '</ul>' +
  '</section>';
}
function notifListaHtml(lista) {
  const naoLidas = lista.filter(n => !n.lida);
  const lidas = lista.filter(n => n.lida);
  const grupos = [
    naoLidas.length ? notifGrupo('Não lidas', naoLidas) : '',
    lidas.length ? notifGrupo('Já lidas', lidas) : ''
  ].filter(Boolean).join('');
  return grupos || notifVazio();
}
function notifVazio() {
  return '<div class="nt-vazio">' +
    '<span class="nt-vazio-icone" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg></span>' +
    '<b>Nada por aqui</b>' +
    '<p>Avisos de solicitações, aprovações e mudanças nos contatos aparecem nesta aba.</p>' +
  '</div>';
}
async function notifBadge() {
  if (!logado()) { $('notif-count').textContent = ''; return; }
  const r = await (await fetch('/api/notificacoes', { headers: auth() })).json();
  $('notif-count').textContent = r.nao_lidas ? r.nao_lidas : '';
}
async function carregarNotificacoes() {
  const dentro = logado();
  $('notif-logado').classList.toggle('hidden', !dentro);
  $('notif-entrar').classList.toggle('hidden', dentro);
  const bt = $('btn-todas-lidas');
  if (!dentro) {
    $('notif-resumo').textContent = '';
    if (bt) bt.classList.add('hidden');
    return;
  }
  const r = await (await fetch('/api/notificacoes', { headers: auth() })).json();
  const lista = Array.isArray(r.lista) ? r.lista : [];
  const naoLidas = lista.filter(n => !n.lida);
  $('notif-lista').innerHTML = notifListaHtml(lista);
  $('notif-resumo').textContent = !lista.length
    ? ''
    : naoLidas.length
      ? naoLidas.length + (naoLidas.length === 1 ? ' não lida' : ' não lidas') + ' · ' + lista.length + ' no total'
      : 'Tudo lido · ' + lista.length + (lista.length === 1 ? ' notificação' : ' notificações');
  $('notif-count').textContent = naoLidas.length ? naoLidas.length : '';
  if (bt) bt.classList.toggle('hidden', !naoLidas.length);
  document.querySelectorAll('#notif-lista [data-nid]').forEach(b => {
    b.onclick = async () => {
      b.disabled = true;
      await fetch('/api/notificacoes/lida', { method: 'POST', headers: auth(),
        body: JSON.stringify({ id: +b.dataset.nid }) });
      carregarNotificacoes();
    };
  });
}
$('btn-todas-lidas').onclick = async () => {
  await fetch('/api/notificacoes/lidas', { method: 'POST', headers: auth() });
  carregarNotificacoes();
};

/* ---- meus pedidos ---- */
function fmtDia(v){
  if (!v) return '';
  const d = new Date(String(v).replace(' ', 'T'));
  return isNaN(d) ? String(v).slice(0, 10) : d.toLocaleDateString('pt-BR');
}
async function carregarMeusPedidos() {
  if (!logado()) return;
  const r = await fetch('/api/meus-pedidos', { headers: auth() });
  const lista = r.ok ? await r.json() : [];
  const nomes = { comarca: 'Comarca', forum: 'Fórum', unidade: 'Unidade', setor: 'Setor', admin: 'Administrador' };
  const linhas = (Array.isArray(lista) ? lista : []).map(p => {
    const st = pedNormalizar(p.status || 'pendente');
    const classe = st.startsWith('aprov') ? 'ok' : (st.startsWith('recus') ? 'recusado' : 'pendente');
    const rotulo = st.startsWith('aprov') ? 'Aprovado' : (st.startsWith('recus') ? 'Recusado' : 'Pendente');
    const alvo = p.nivel === 'admin' && !p.alvo_id
      ? 'Perfil de administrador'
      : (nomes[p.nivel] || 'Cadastro') + (p.alvo_nome ? ' · ' + p.alvo_nome : '');
    return '<li class="pedido-item">' +
      '<div class="pedido-info">' +
        '<div class="pedido-linha"><span class="pedido-status pedido-status--' + classe + '">' + esc(rotulo) + '</span>' +
        (p.criado_em ? '<span class="pedido-data">' + esc(fmtDia(p.criado_em)) + '</span>' : '') + '</div>' +
        '<p class="pedido-alvo">' + esc(alvo) + '</p>' +
        (p.motivo ? '<p class="pedido-motivo">' + esc(p.motivo) + '</p>' : '') +
        (p.status === 'recusado' && p.motivo_recusa ? '<p class="pedido-recusa"><b>Motivo da recusa:</b> ' + esc(p.motivo_recusa) + '</p>' : '') +
      '</div></li>';
  }).join('') || '<li class="pedido-vazio"><span class="pedido-vazio-icone" aria-hidden="true">🗂️</span>' +
    '<p>Você ainda não fez pedidos.</p>' +
    '<p class="hint">Use “Solicitar acesso a locais” para pedir uma comarca, fórum, unidade ou setor. O status aparece aqui.</p></li>';
  $('meus-pedidos').innerHTML = linhas;
}
/* ---- pedidos pendentes do próprio usuário ---- */
async function carregarPendentes() {
  pedPendentes.clear();
  if (!logado()) return;
  try {
    const r = await fetch('/api/meus-pedidos', { headers: auth() });
    const lista = r.ok ? await r.json() : [];
    (Array.isArray(lista) ? lista : []).forEach(p => {
      if (String(p.status || '').toLowerCase().startsWith('pend') && p.alvo_id)
        pedPendentes.add(String(p.alvo_id));
    });
  } catch (e) {}
}

/* ---- backup ---- */
function ligarBackup(){
  const b = $('btn-backup');
  if (!b || b.dataset.ligado) return;
  b.dataset.ligado = '1';
  b.onclick = async () => {
    const st = $('backup-status');
    st.textContent = 'Gerando…';
    const r = await fetch('/api/backup', { method: 'POST', headers: auth() });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { st.textContent = 'Erro: ' + (j.erro || ''); return; }
    st.textContent = `Pronto (${j.kb} KB).`;
    location.href = '/api/backup/' + encodeURIComponent(j.arquivo);
  };
}
/* ---- usuários (revisão de acessos) ---- */
let usuCache = [];
function usuNorm(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");}
function fmtUltimoLogin(v){
  if (!v) return 'nunca';
  try {
    const d = new Date(String(v).replace(' ', 'T'));
    return isNaN(d) ? String(v) : d.toLocaleDateString('pt-BR');
  } catch (e) { return String(v); }
}
async function carregarUsuarios() {
  if (!logado()) return;
  usuLigar();
  const r = await fetch('/api/usuarios', { headers: auth() });
  if (!r.ok) { $('usuarios').innerHTML = '<li>Sem permissão (só administrador).</li>'; return; }
  usuCache = await r.json();
  renderUsuarios();
}
function usuLigar(){
  const f = $('usu-filtro');
  if (f && !f.dataset.ligado) { f.dataset.ligado = '1'; f.oninput = renderUsuarios; }
}
function renderUsuarios(){
  const termo = usuNorm($('usu-filtro') && $('usu-filtro').value);
  const lista = usuCache
    .filter(u => !termo || usuNorm(u.usuario).includes(termo) || usuNorm(u.email).includes(termo))
    .sort((a, b) => (Number(!!a.demo) - Number(!!b.demo)) ||
      String(a.ultimo_login || '').localeCompare(String(b.ultimo_login || '')));
  $('usuarios').innerHTML = lista.map(u => {
    const demo = !!u.demo;
    return '<li class="usu-row">' +
      '<span class="usu-avatar" aria-hidden="true">' + esc(pedIniciais(u.usuario)) + '</span>' +
      '<div class="usu-corpo"><div class="usu-topo"><b>' + esc(u.usuario) + '</b>' +
      (demo ? '<span class="usu-chip">conta de demonstração</span>' : '') +
      (u.ativo ? '' : '<span class="usu-chip usu-chip--off">desativado</span>') + '</div>' +
      '<span class="usu-mail">' + esc(u.email || 'sem e-mail') + '</span>' +
      '<p class="usu-meta">' + (u.admin ? '<b>Administrador</b>' : (u.n_acessos || 0) + ' local(is)') +
      (demo ? '' : ' · último acesso: <b>' + esc(fmtUltimoLogin(u.ultimo_login)) + '</b>') + '</p></div>' +
      (demo || u.admin ? '' : '<button class="btn-ghost dark" data-usu="' + esc(u.id) + '" data-at="' + (u.ativo ? 0 : 1) + '">' + (u.ativo ? 'Desativar' : 'Reativar') + '</button>') +
      '</li>';
  }).join('') || '<li>' + (termo ? 'Nenhum usuário para este filtro.' : 'Nenhum usuário.') + '</li>';
  document.querySelectorAll('#usuarios button[data-usu]').forEach(b => {
    b.onclick = async () => {
      const acao = b.dataset.at === '0' ? 'desativar' : 'reativar';
      if (!confirm(`${acao} ${b.closest('li').querySelector('b').textContent}?`)) return;
      await fetch('/api/usuarios/' + b.dataset.usu + '/ativo', {
        method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
        body: JSON.stringify({ ativo: Number(b.dataset.at) })
      });
      carregarUsuarios();
    };
  });
}
/* ---- solicitações / registro ---- */
let pedidosCache = [];
function pedNormalizar(s){return String(s||"").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"");}
function pedSelecionados(){
  return [...document.querySelectorAll('#pedidos input[type=checkbox]:checked')].map(c=>c.dataset.id);
}
function pedAtualizarLote(){
  const btn = $('ped-aprovar-lote'); if(!btn) return;
  const n = pedSelecionados().length;
  btn.disabled = !n; btn.textContent = n ? `Aprovar selecionados (${n})` : 'Aprovar selecionados';
}
async function carregarPedidos() {
  if (!logado()) return;
  pedLigarBarra();
  const lista = await (await fetch('/api/pedidos', { headers: auth() })).json();
  pedidosCache = Array.isArray(lista) ? lista : [];
  const n = pedidosCache.length;
  $('ped-count').textContent = n || '';
  renderPedidos();
}
function pedIniciais(nome) {
  const partes = String(nome || '').trim().split(/\s+/).filter(Boolean);
  return (((partes[0] || '?')[0] || '?') + (partes.length > 1 ? (partes[partes.length - 1][0] || '') : '')).toUpperCase();
}
function renderPedidos(){
  const termo = pedNormalizar($('ped-filtro') && $('ped-filtro').value);
  const lista = pedidosCache.filter(p => !termo ||
    pedNormalizar(p.nome).includes(termo) || pedNormalizar(p.email).includes(termo));
  $('pedidos').innerHTML = lista.map(p => {
    const nivel = p.nivel === 'admin' ? 'admin' : (p.nivel || 'cadastro');
    // A Sede é gravada como `comarca` (é a raiz da tabela), mas chamá-la de
    // comarca no cartão de solicitação seria falso: o tipo da linha manda.
    const orgaoPed = nivel === 'comarca' && String(p.comarca_tipo || '').toUpperCase() === 'ORGAO';
    const nivelRotulo = orgaoPed ? 'Órgão'
      : ({ comarca: 'Comarca', forum: 'Fórum', unidade: 'Unidade', setor: 'Setor', admin: 'Administrador', cadastro: 'Cadastro' }[nivel] || nivel);
    const alvo = p.nivel === 'admin' && !p.alvo_id
      ? 'Perfil de administrador'
      : (p.alvo_nome || p.localidade || 'Sem local definido');
    const sub = p.comarca && p.alvo_nome && p.alvo_nome !== p.comarca ? 'Comarca de ' + p.comarca : '';
    return '<li class="sol-card">' +
      '<label class="sol-check"><input type="checkbox" data-id="' + esc(p.id) + '" aria-label="Selecionar solicitação de ' + esc(p.nome) + '"></label>' +
      '<span class="sol-avatar" aria-hidden="true">' + esc(pedIniciais(p.nome)) + '</span>' +
      '<div class="sol-corpo">' +
        '<div class="sol-quem"><b>' + esc(p.nome) + '</b><span>' + esc(p.email) + '</span></div>' +
        '<p class="sol-alvo"><span class="sol-nivel sol-nivel--' + esc(nivel) + '">' + esc(nivelRotulo) + '</span>' +
          '<span class="sol-alvo-texto">' + esc(alvo) + (sub ? ' <span class="sol-comarca">· ' + esc(sub) + '</span>' : '') + '</span></p>' +
        '<div class="sol-meta"><span>usuário <code>' + esc(p.usuario_desejado) + '</code></span>' +
        (p.criado_em ? '<span class="sol-sep" aria-hidden="true">·</span><span>' + esc(fmtDia(p.criado_em)) + '</span>' : '') + '</div>' +
        (p.motivo ? '<p class="sol-motivo">“' + esc(p.motivo) + '”</p>' : '') +
      '</div>' +
      '<div class="sol-acoes">' +
        '<button type="button" class="btn-primary sol-apr" data-apr="' + esc(p.id) + '">Aprovar</button>' +
        '<button type="button" class="btn-ghost dark sol-rec" data-rec="' + esc(p.id) + '">Recusar</button>' +
      '</div></li>';
  }).join('') || '<li class="sol-vazio"><span class="sol-vazio-icone" aria-hidden="true">✓</span>' +
    '<b>' + (termo ? 'Nenhuma solicitação para este filtro.' : 'Nenhuma solicitação pendente.') + '</b>' +
    '<p>' + (termo ? 'Tente outro nome ou e-mail.' : 'Quando alguém pedir acesso a um local, a solicitação aparece aqui para aprovação.') + '</p></li>';
  const n = pedidosCache.length;
  if ($('ped-resumo')) $('ped-resumo').textContent = n ? n + (n === 1 ? ' pendente' : ' pendentes') : 'Nenhuma pendente';
  const barra = $('ped-lote-bar');
  if (barra) barra.classList.toggle('hidden', n === 0);
  if ($('ped-todas')) { $('ped-todas').checked = false; $('ped-todas').disabled = n === 0; }
  pedAtualizarLote();
  document.querySelectorAll('#pedidos button[data-apr]').forEach(b => {
    b.onclick = async () => {
      const r = await fetch('/api/pedidos/' + b.dataset.apr + '/aprovar',
        { method: 'POST', headers: auth() });
      const j = await r.json();
      toast(r.ok ? `Aprovado: ${j.usuario} — acesso liberado` : 'Erro: ' + (j.erro || ''), r.ok ? 'ok' : 'erro');
      carregarPedidos();
    };
  });
  document.querySelectorAll('#pedidos button[data-rec]').forEach(b => {
    b.onclick = (e) => {
      e.stopPropagation();
      abrirRecusa(b.dataset.rec);
    };
  });
  document.querySelectorAll('#pedidos input[type=checkbox]').forEach(c => {
    c.onchange = pedAtualizarLote;
  });
}
/* ---- recusa com motivo ---- */
let recId = null;
function abrirRecusa(id) {
  recId = id;
  $('rec-motivo').value = '';
  $('rec-status').textContent = '';
  $('modal-rec').classList.remove('hidden');
}
async function enviarRecusa() {
  const motivo = ($('rec-motivo').value || '').trim();
  if (!motivo) { $('rec-status').textContent = 'Informe o motivo — ele aparece para o solicitante.'; return; }
  const r = await fetch('/api/pedidos/' + recId + '/recusar', {
    method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, auth()),
    body: JSON.stringify({ motivo })
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) { $('rec-status').textContent = 'Erro: ' + (j.erro || ''); return; }
  $('modal-rec').classList.add('hidden');
  carregarPedidos();
}
function pedPreselecionar(nivel, id) {
  id = String(id);
  let alvo = null, comId = null, forumId = null, unidId = null;
  (H.comarcas || []).forEach(m => {
    if (nivel === 'comarca' && String(m.id) === id) { alvo = m; comId = m.id; }
    (m.foruns || []).forEach(f => {
      if (nivel === 'forum' && String(f.id) === id) { alvo = f; comId = m.id; forumId = f.id; }
      (f.nos || []).forEach(u => {
        if (nivel === 'unidade' && String(u.id) === id) { alvo = u; comId = m.id; forumId = f.id; }
        (u.filhos || []).forEach(s => {
          if (nivel === 'setor' && String(s.id) === id) { alvo = s; comId = m.id; forumId = f.id; unidId = u.id; }
        });
      });
    });
    // Unidades da Sede: sem fórum, penduram direto na raiz.
    (m.nos || []).forEach(u => {
      if (nivel === 'unidade' && String(u.id) === id) { alvo = u; comId = m.id; }
      (u.filhos || []).forEach(s => {
        if (nivel === 'setor' && String(s.id) === id) { alvo = s; comId = m.id; unidId = u.id; }
      });
    });
  });
  if (!alvo || !comId) return false;
  // Abre o caminho inteiro até o nó pré-selecionado: com a lista completa, o
  // alvo pode estar em qualquer comarca e fechado dentro de fórum/unidade.
  pedSel = new Set([chavePed(nivel, id)]);
  pedComAberto = new Set([String(comId)]);
  pedForumAberto = new Set(forumId ? [String(forumId)] : []);
  pedUnidAberta = new Set(unidId ? [String(unidId)] : []);
  const campo = $('p-filtro');
  if (campo) campo.value = '';
  renderArvore();
  const marcado = $('p-arvore') && $('p-arvore').querySelector('.fa-loc-check:checked');
  if (marcado && marcado.closest('.fa-loc')) marcado.closest('.fa-loc').scrollIntoView({ block: 'nearest' });
  return true;
}
function pedLigarBarra(){
  const rc = $('rec-cancel');
  if (rc && !rc.dataset.ligado) {
    rc.dataset.ligado = '1';
    rc.onclick = () => $('modal-rec').classList.add('hidden');
    $('rec-enviar').onclick = enviarRecusa;
  }
  const f = $('ped-filtro');
  if (f && !f.dataset.ligado) { f.dataset.ligado = '1'; f.oninput = renderPedidos; }
  const t = $('ped-todas');
  if (t && !t.dataset.ligada) {
    t.dataset.ligada = '1';
    t.onchange = () => {
      document.querySelectorAll('#pedidos input[type=checkbox]').forEach(c => { c.checked = t.checked; });
      pedAtualizarLote();
    };
  }
  const b = $('ped-aprovar-lote');
  if (b && !b.dataset.ligado) {
    b.dataset.ligado = '1';
    b.onclick = async () => {
      const ids = pedSelecionados();
      if (!ids.length || !confirm(`Aprovar ${ids.length} solicitação(ões)?`)) return;
      let ok = 0, falhas = 0;
      for (const id of ids) {
        const r = await fetch('/api/pedidos/' + id + '/aprovar', { method: 'POST', headers: auth() });
        r.ok ? ok++ : falhas++;
      }
      toast(`Lote concluído: ${ok} aprovada(s)` + (falhas ? `, ${falhas} falha(s)` : '') + '.', falhas ? 'erro' : 'ok');
      carregarPedidos();
    };
  }
}
async function carregarHistorico() {
  if (!logado()) return;
  // A lista e o gráfico vêm de rotas diferentes: a lista é o detalhe (50
  // últimas), o mensal é a série de 12 meses já preenchida com zeros.
  const [h, mensal] = await Promise.all([
    fetch('/api/historico', { headers: auth() }).then(r => r.json()).catch(() => []),
    fetch('/api/historico/mensal', { headers: auth() }).then(r => r.json()).catch(() => null)
  ]);
  $('hist').innerHTML = (Array.isArray(h) ? h : []).map(x =>
    `<li><b>${esc(x.acao)}</b> — ${esc(x.detalhe)}` +
    (x.autor ? ` · por ${esc(x.autor)}` : '') +
    ` <i>${esc(x.data)}</i></li>`
  ).join('') || '<li>Sem registros.</li>';
  desenharMensal(mensal);
}

const MES_ABREV = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun',
                   'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const ROTULO_ACAO = {
  criar: 'Criação', editar: 'Edição', remover: 'Remoção', aprovar: 'Aprovação',
  recusar: 'Recusa', pedido: 'Solicitação', backup: 'Backup',
  ativo: 'Usuário', init: 'Carga inicial'
};
function rotuloAcao(a) { return ROTULO_ACAO[a] || String(a || '—'); }

/* Gráfico de barras da trilha de auditoria, desenhado em SVG pelo DOM (sem
   innerHTML): 12 meses vindos do servidor, mês vazio já com zero. */
function desenharMensal(d) {
  const alvo = $('hist-mensal');
  if (!alvo) return;
  alvo.textContent = '';
  if (!d || !Array.isArray(d.meses) || !d.meses.length) return;
  const meses = d.meses.map(m => ({
    mes: String(m.mes || ''), total: Math.max(0, +m.total || 0)
  }));
  const total = meses.reduce((s, m) => s + m.total, 0);
  const max = Math.max(1, ...meses.map(m => m.total));
  const ultimo = meses[meses.length - 1] || { mes: '', total: 0 };
  const mesAtual = (MES_ABREV[(+ultimo.mes.slice(5, 7) || 1) - 1] || '') +
    '/' + ultimo.mes.slice(0, 4);
  const primeiro = meses[0] || { mes: '' };
  const periodo = (MES_ABREV[(+primeiro.mes.slice(5, 7) || 1) - 1] || '') +
    '/' + primeiro.mes.slice(0, 4) + ' a ' + mesAtual;

  const card = document.createElement('div');
  card.className = 'hm-card';

  const cab = document.createElement('div');
  cab.className = 'hm-head';
  const esq = document.createElement('div');
  const titulo = document.createElement('h3');
  titulo.textContent = 'Alterações por mês';
  const sub = document.createElement('p');
  sub.textContent = 'Alterações na trilha de auditoria, de ' + periodo + '.';
  esq.append(titulo, sub);
  const dir = document.createElement('div');
  dir.className = 'hm-num';
  const num = document.createElement('b');
  num.textContent = String(total);
  const rot = document.createElement('span');
  rot.textContent = total === 1 ? ' alteração em 12 meses' : ' alterações em 12 meses';
  const agora = document.createElement('em');
  agora.className = 'hm-mes-atual';
  agora.textContent = ultimo.total + ' em ' + mesAtual + ' (mês em curso)';
  dir.append(num, rot, agora);
  cab.append(esq, dir);
  card.append(cab);

  const NS = 'http://www.w3.org/2000/svg';
  const W = 640, H = 172, PL = 6, PR = 6, PT = 18, PB = 30;
  const baseY = H - PB, alturaMax = baseY - PT;
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 ' + W + ' ' + H);
  svg.setAttribute('class', 'hm-svg');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label',
    'Gráfico de barras: ' + total + ' alterações nos últimos 12 meses');

  [0, 0.5, 1].forEach(frac => {
    const linha = document.createElementNS(NS, 'line');
    const y = baseY - alturaMax * frac;
    linha.setAttribute('x1', String(PL));
    linha.setAttribute('x2', String(W - PR));
    linha.setAttribute('y1', String(y));
    linha.setAttribute('y2', String(y));
    linha.setAttribute('class', frac === 0 ? 'hm-base' : 'hm-grid');
    svg.append(linha);
  });

  const slot = (W - PL - PR) / meses.length;
  const larg = Math.min(30, slot * 0.58);
  meses.forEach((m, i) => {
    const cx = PL + slot * i + slot / 2;
    const h = m.total ? Math.max(3, m.total / max * alturaMax) : 0;
    const atual = i === meses.length - 1;
    // Trilho: o mês sem alteração aparece como coluna vazia, não como ausência.
    const trilho = document.createElementNS(NS, 'rect');
    trilho.setAttribute('x', String(cx - larg / 2));
    trilho.setAttribute('y', String(PT));
    trilho.setAttribute('width', String(larg));
    trilho.setAttribute('height', String(alturaMax));
    trilho.setAttribute('rx', '4');
    trilho.setAttribute('class', 'hm-trilho');
    svg.append(trilho);

    const barra = document.createElementNS(NS, 'rect');
    barra.setAttribute('x', String(cx - larg / 2));
    barra.setAttribute('width', String(larg));
    barra.setAttribute('rx', '4');
    if (h) {
      barra.setAttribute('y', String(baseY - h));
      barra.setAttribute('height', String(h));
      barra.setAttribute('class', 'hm-bar' + (atual ? ' hm-now' : ''));
      barra.style.animationDelay = (i * 30) + 'ms';
    } else {
      barra.setAttribute('y', String(baseY - 2));
      barra.setAttribute('height', '2');
      barra.setAttribute('class', 'hm-bar hm-zero');
      // Zero é dado, não ausência: o mês sem alteração mostra "0".
      const zero = document.createElementNS(NS, 'text');
      zero.setAttribute('x', String(cx));
      zero.setAttribute('y', String(baseY - 6));
      zero.setAttribute('text-anchor', 'middle');
      zero.setAttribute('class', 'hm-valor hm-valor-zero');
      zero.textContent = '0';
      svg.append(zero);
    }
    const dica = document.createElementNS(NS, 'title');
    const mes = m.mes.slice(0, 7).split('-');
    dica.textContent = (MES_ABREV[(+mes[1] || 1) - 1] || '?') + '/' + mes[0] + ' · ' +
      m.total + (m.total === 1 ? ' alteração' : ' alterações');
    barra.append(dica);
    svg.append(barra);

    if (m.total) {
      const valor = document.createElementNS(NS, 'text');
      valor.setAttribute('x', String(cx));
      valor.setAttribute('y', String(baseY - h - 4));
      valor.setAttribute('text-anchor', 'middle');
      valor.setAttribute('class', 'hm-valor' + (atual ? ' hm-lbl-now' : ''));
      valor.textContent = String(m.total);
      svg.append(valor);
    }

    const rotulo = document.createElementNS(NS, 'text');
    rotulo.setAttribute('x', String(cx));
    rotulo.setAttribute('y', String(baseY + 15));
    rotulo.setAttribute('text-anchor', 'middle');
    rotulo.setAttribute('class', 'hm-lbl' + (atual ? ' hm-lbl-now' : ''));
    rotulo.textContent = MES_ABREV[(+mes[1] || 1) - 1] || '?';
    svg.append(rotulo);
    if (i === 0 || mes[1] === '01') {
      const ano = document.createElementNS(NS, 'text');
      ano.setAttribute('x', String(cx));
      ano.setAttribute('y', String(baseY + 26));
      ano.setAttribute('text-anchor', 'middle');
      ano.setAttribute('class', 'hm-lbl-ano');
      ano.textContent = mes[0];
      svg.append(ano);
    }
  });
  card.append(svg);

  const acoes = Array.isArray(d.acoes) ? d.acoes : [];
  if (acoes.length) {
    const legenda = document.createElement('div');
    legenda.className = 'hm-legenda';
    const etiqueta = document.createElement('span');
    etiqueta.className = 'hm-legenda-titulo';
    etiqueta.textContent = 'Por tipo';
    legenda.append(etiqueta);
    acoes.slice(0, 6).forEach(a => {
      const chip = document.createElement('span');
      chip.className = 'hm-chip';
      const n = document.createElement('b');
      n.textContent = String(a.total);
      chip.append(n, document.createTextNode(rotuloAcao(a.acao)));
      legenda.append(chip);
    });
    card.append(legenda);
  }
  if (total === 0) {
    const vazio = document.createElement('p');
    vazio.className = 'hm-vazio';
    vazio.textContent = 'Nenhuma alteração registrada nos últimos 12 meses.';
    card.append(vazio);
  }
  if ((+d.total_geral || 0) > total) {
    const rodape = document.createElement('p');
    rodape.className = 'hm-vazio';
    rodape.textContent = (+d.total_geral) + ' alterações no total, desde o início da trilha.';
    card.append(rodape);
  }
  // Honestidade do ambiente: o demo nasce com trilha fictícia porque o banco é
  // recriado a cada boot. Quem lê o gráfico precisa saber disso pelo servidor
  // (`demonstracao`), não por texto fixo que mentiria numa base real.
  if (d.demonstracao === true) {
    const nota = document.createElement('p');
    nota.className = 'hm-vazio hm-nota-demo';
    nota.textContent = 'Inclui registros fictícios de demonstração: neste ambiente ' +
      'o banco é recriado a cada boot e a trilha real recomeça vazia.';
    card.append(nota);
  }
  alvo.append(card);
}

// O bloco da demonstração só aparece quando o servidor liga a flag: a mesma
// tela serve ao demo público (somente leitura) e ao admin de verdade. Ele mora
// no rodapé da sidebar, no mesmo lugar do acesso real — o modal ficou só com
// o login Google.
(async () => {
  try {
    const cfg = await (await fetch('/api/config')).json();
    demoLogin = !!(cfg && cfg.demo_login);
    aplicarPortao();
  } catch (e) { /* servidor sem /api/config */ }
})();
async function entrarDemo(perfil, btn) {
  btn.disabled = true;
  $('l-status').textContent = '';
  const gs = $('gate-status');
  if (gs) gs.textContent = '';
  // O portão da sidebar fica fechado na gaveta do celular: a falha também
  // precisa aparecer no aviso, de onde o visitante clicou.
  const ae = $('aviso-acesso-erro');
  if (ae) ae.textContent = '';
  try {
    const r = await fetch('/api/demo-login?perfil=' + encodeURIComponent(perfil), { method: 'POST' });
    const d = await r.json();
    if (!r.ok) throw new Error(d.erro || 'demonstração indisponível');
    token = d.token;
    localStorage.setItem('contatos-token', token);
    $('modal-login').classList.add('hidden');
    await refresh();
  } catch (e) {
    $('l-status').textContent = e.message;
    if (gs) gs.textContent = e.message;
    if (ae) ae.textContent = e.message;
  } finally {
    btn.disabled = false;
  }
}
$('btn-demo').onclick = () => entrarDemo('admin', $('btn-demo'));
$('btn-demo-gestor').onclick = () => entrarDemo('gestor', $('btn-demo-gestor'));

// No demo a escrita é recusada no servidor (403). Em vez de esconder o botão
// — que esvaziaria a demonstração — o clique é interceptado na fase de captura
// e explica o que a ação faria. O `stopImmediatePropagation` impede o handler
// original de abrir formulário ou disparar fetch.
const DEMO_ESCRITA = [
  '#fc-novo', '#btn-novo-contato', '#btn-novo-util', '[data-gerais-novo]',
  '[data-edit]', '[data-del]', '[data-conf]', '[data-conf-i]',
  '#btn-todas-lidas', '#notif-lista [data-nid]', '#usuarios [data-usu]',
  '#pedidos button', '#ped-aprovar-lote', '#btn-backup',
  '#btn-pedir', '#p-enviar', '#c-enviar'
].join(',');
function demoAcao(el) {
  if (el.matches('#fc-novo, #btn-novo-contato, #btn-novo-util, [data-gerais-novo]')) return 'criar um contato';
  if (el.matches('[data-edit]')) return 'editar este contato';
  if (el.matches('[data-del]')) return 'excluir este contato';
  if (el.matches('[data-conf]')) return 'marcar este contato como conferido';
  if (el.matches('[data-conf-i]')) return 'reconfirmar este contato';
  if (el.matches('#btn-pedir, #p-enviar, #c-enviar')) return 'enviar uma solicitação de acesso';
  if (el.matches('#btn-todas-lidas, #notif-lista [data-nid]')) return 'marcar notificações como lidas';
  if (el.matches('#usuarios [data-usu]')) return 'ativar ou desativar um usuário';
  if (el.matches('#pedidos button, #ped-aprovar-lote')) return 'aprovar ou recusar uma solicitação';
  if (el.matches('#btn-backup')) return 'gerar um backup do banco';
  return 'alterar dados';
}
document.addEventListener('click', function (e) {
  if (!(me && me.demo)) return;
  const el = e.target && e.target.closest ? e.target.closest(DEMO_ESCRITA) : null;
  if (!el) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  mostrarToast('Modo demonstração: ' + demoAcao(el) + ' está desligado. No sistema real, a ação seria registrada no histórico.', 'warning');
}, true);
(async () => {
  vincularBuscaGlobal();
  vincularReconfirmar();
  await refresh();
  try {
    // Quem já enxerga todos os locais (admin) não tem o que pedir: se a flag
    // sobrou de um login anterior, ela não pode abrir o formulário por cima do
    // painel.
    const ehAdmin = !!(me && (me.admin === 1 || me.escopo === 'all'));
    if (sessionStorage.getItem('pedirAposLogin') && logado() && !ehAdmin) {
      sessionStorage.removeItem('pedirAposLogin');
      abrirPedidoNovo('cadastro');
    } else if (ehAdmin) {
      sessionStorage.removeItem('pedirAposLogin');
    }
    const pend = sessionStorage.getItem('pedirLocal');
    if (pend && logado() && !ehAdmin) {
      sessionStorage.removeItem('pedirLocal');
      const i = pend.indexOf(':');
      if (i > 0 && me && me.usuario) {
        const nv = pend.slice(0, i), aid = pend.slice(i + 1);
        abrirPedidoNovo('locais').then(() => { pedPreselecionar(nv, aid); }).catch(() => {});
      } else {
        sessionStorage.setItem('pedirAposLogin', 'cadastro');
        abrirPedidoNovo('cadastro');
      }
    }
  } catch (e) {}
})();

document.addEventListener("keydown", function(e){
  if(e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
  var t = e.target;
  if(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  var ids = ["fc-busca", "campo-pesquisa"];
  for(var i = 0; i < ids.length; i++){
    var b = document.getElementById(ids[i]);
    if(b && b.offsetParent !== null){ e.preventDefault(); b.focus(); return; }
  }
});
window.addEventListener("beforeprint", function(){
  var m = document.getElementById("print-meta");
  if(!m){ m = document.createElement("div"); m.id = "print-meta"; m.className = "print-meta"; document.body.prepend(m); }
  m.textContent = "Diretório de Contatos · Gerado em " + new Date().toLocaleString("pt-BR");
});
window.addEventListener("afterprint", function(){
  var m = document.getElementById("print-meta");
  if(m) m.remove();
});

document.addEventListener("keydown", function(e){
  if(e.key !== "Escape") return;
  var cx = document.getElementById("fc-busca-resultados");
  if(cx && !cx.hasAttribute("hidden")){ cx.setAttribute("hidden", ""); cx.innerHTML = ""; }
  var x = document.querySelector(".leaflet-popup-close-button");
  if(x){ x.click(); }
  var ae = document.activeElement;
  if(ae && (ae.id === "fc-busca" || ae.id === "campo-pesquisa")) ae.blur();
  document.querySelectorAll(".modal").forEach(function(m){
    if(m.classList.contains("hidden") || m.style.display === "none" || m.offsetParent === null) return;
    if(m.id === "modal-sem-acesso" && typeof fecharModalSemAcesso === "function") fecharModalSemAcesso();
    else m.classList.add("hidden");
  });
});

(function(){
  var BP = 900;
  function movel(){ return window.matchMedia && window.matchMedia("(max-width:" + BP + "px)").matches; }
  document.querySelectorAll(".fc-page-head").forEach(function(h){
    if (h.querySelector(".hamburger")) return;
    var b = document.createElement("button");
    b.type = "button";
    b.className = "hamburger";
    b.textContent = "☰";
    b.setAttribute("aria-label", "Abrir menu de navegação");
    b.setAttribute("aria-expanded", "false");
    b.addEventListener("click", function(){ definir(!document.body.classList.contains("nav-open")); });
    h.insertBefore(b, h.firstChild);
  });
  var bd = document.createElement("button");
  bd.type = "button";
  bd.className = "nav-backdrop";
  bd.setAttribute("aria-label", "Fechar menu lateral");
  bd.setAttribute("tabindex", "-1");
  bd.addEventListener("click", function(){ definir(false); });
  document.body.appendChild(bd);
  function botoes(){
    return Array.prototype.slice.call(document.querySelectorAll(".fc-page-head .hamburger"));
  }
  function definir(aberto){
    var ativo = Boolean(aberto && movel());
    document.body.classList.toggle("nav-open", ativo);
    botoes().forEach(function(b){
      b.setAttribute("aria-expanded", ativo ? "true" : "false");
      b.setAttribute("aria-label", ativo ? "Fechar menu de navegação" : "Abrir menu de navegação");
      b.textContent = ativo ? "✕" : "☰";
    });
  }
  document.querySelectorAll(".sidebar .menu-item").forEach(function(m){
    m.addEventListener("click", function(){ definir(false); });
  });
  document.addEventListener("keydown", function(e){
    if (e.key === "Escape" && document.body.classList.contains("nav-open")) definir(false);
  });
  if (window.matchMedia) window.matchMedia("(max-width:" + BP + "px)").addEventListener("change", function(){ definir(false); });
})();

/* Botão de limpar a busca: o "x" nativo do type=search só existe no WebKit,
   e o mesmo campo serve nas duas telas. */
(function () {
  var campo = document.getElementById('fc-busca'),
      btn = document.getElementById('fc-busca-limpar');
  if (!campo || !btn) return;
  function sincronizar() { btn.classList.toggle('hidden', !campo.value); }
  function limpar() {
    campo.value = '';
    campo.dispatchEvent(new Event('input', { bubbles: true }));
    campo.focus();
  }
  campo.addEventListener('input', sincronizar);
  campo.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && campo.value) limpar();
  });
  btn.addEventListener('click', limpar);
  sincronizar();
})();
