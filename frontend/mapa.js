/* Mapa Leaflet compartilhado (pública + interna) — espelha o mapa original. */
const GEOJSON_URL = 'https://raw.githubusercontent.com/tbrugz/geodata-br/master/geojson/geojs-32-mun.json';
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '');

let _mapaOK = false;      // verdadeiro só depois de o GeoJSON ser desenhado
let _carregando = false;  // uma segunda chamada durante o fetch não duplica a camada
let _map = null;
let _layer = null;
let _legenda = null;
let _onSelect = null;
let _selecionado = '';
let _reencaixar = false;  // o fit rodou com o contêiner escondido (0×0) e precisa ser refeito

function corPorDensidade(n) {
  if (!n) return '#e2e8f0';
  if (n <= 3) return '#bfdbfe';
  if (n <= 7) return '#60a5fa';
  return '#1d63b8';
}

function estiloComarca(nome, total) {
  const isSel = _selecionado && norm(nome) === norm(_selecionado);
  if (isSel) return { fillColor: '#00adb5', fillOpacity: 0.85, color: '#0f172a', weight: 2.4, opacity: 1 };
  return total
    ? { fillColor: '#60a5fa', fillOpacity: 0.42, color: '#2563eb', weight: 1.2, opacity: 1 }
    : { fillColor: '#cbd5e1', fillOpacity: 0.24, color: '#94a3b8', weight: 0.8, opacity: 1 };
}

function destacarComarcaMapa(nome) {
  _selecionado = nome || '';
  if (!_layer) return;
  _layer.eachLayer(l => {
    const nm = l.feature.properties.name || '';
    l.setStyle(estiloComarca(nm, l._total || 0));
  });
}

/* Quem esconde o mapa (troca de view) precisa avisar: o Leaflet mede o
   contêiner na criação e não percebe sozinho que ele voltou a ter tamanho. */
function enquadrarLayer() {
  if (!_map || !_layer) return;
  try {
    const s = _map.getSize();
    // Contêiner escondido mede 0×0 e o fitBounds cairia no zoom máximo (19):
    // marca a pendência e refaz o enquadramento quando a view aparecer.
    if (!s.x || !s.y) { _reencaixar = true; return; }
    _map.fitBounds(_layer.getBounds(), { padding: [14, 14] });
    _reencaixar = false;
  } catch (e) {}
}

function invalidarMapa() {
  if (!_map) return;
  try {
    _map.invalidateSize();
    if (_reencaixar) enquadrarLayer();
  } catch (e) {}
}

async function initMapa(mapId, msgId, locs, onSelect) {
  const msg = document.getElementById(msgId);
  _onSelect = onSelect || _onSelect;
  if (typeof L === 'undefined') {
    if (msg) msg.textContent = 'Mapa indisponível offline — use os menus do painel.';
    return false;
  }
  const desenhar = async () => {
    const dens = {};
    (locs || []).forEach(l => { dens[norm(l.nome)] = { total: l.total || 0, foruns: l.foruns || 0 }; });
    const gj = await (await fetch(GEOJSON_URL)).json();
    if (_layer) { _mapaOK = true; return true; }
    _layer = L.geoJSON(gj, {
      style: f => {
        const nome = String(f.properties.name || '').trim();
        return estiloComarca(nome, ((dens[norm(nome)] || {}).total) || 0);
      },
      onEachFeature: (f, l) => {
        const nome = String(f.properties.name || '').trim();
        const info = dens[norm(nome)] || { total: 0, foruns: 0 };
        const n = info.total || 0;
        const nf = info.foruns || 0;
        l._total = n;
        const detalhe = n > 0
          ? `<small>${nf} ${nf === 1 ? 'Fórum' : 'Fóruns'} • ${n} ${n === 1 ? 'contato' : 'contatos'}</small>`
          : `<small>Sem contatos cadastrados</small>`;
        l.bindTooltip(
          `<div class="tooltip-premium">${nome}${detalhe}</div>`,
          { permanent: false, direction: 'auto', sticky: true });
        l.on({
          mouseover: e => {
            if (norm(_selecionado) !== norm(nome)) {
              e.target.setStyle({ fillColor: '#00adb5', fillOpacity: 0.78, weight: 2.2, color: '#0f172a' });
              e.target.bringToFront();
            }
          },
          mouseout: e => {
            if (norm(_selecionado) === norm(nome)) {
              e.target.setStyle({ fillColor: '#00adb5', fillOpacity: 0.85, weight: 2.4, color: '#0f172a' });
            } else _layer.resetStyle(e.target);
          },
          click: () => _onSelect && _onSelect(nome),
        });
      },
    }).addTo(_map);
    _layer.eachLayer(l => { if (l._total) l.bringToFront(); });
    enquadrarLayer();
    setTimeout(() => { try { _map.invalidateSize(); enquadrarLayer(); } catch (e) {} }, 220);
    if (typeof window !== 'undefined') {
      window.addEventListener('load', () => {
        try { _map.invalidateSize(); enquadrarLayer(); } catch (e) {}
      });
    }
    if (!_legenda) {
      _legenda = L.control({ position: 'bottomright' });
      _legenda.onAdd = () => {
        const div = L.DomUtil.create('div', 'fc-map-legenda');
        div.innerHTML = '<span class="tem-contato">● Comarcas com contatos</span>' +
          '<span class="sem-contato">● Sem contatos cadastrados</span>';
        return div;
      };
      _legenda.addTo(_map);
    }
    _mapaOK = true;
    if (msg) msg.textContent = '';
    return true;
  };
  if (!_map) {
    _map = L.map(mapId, { zoomControl: true, attributionControl: true, scrollWheelZoom: true, zoomSnap: 0.5 })
      .setView([-19.6, -40.35], 8);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',
      { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' }).addTo(_map);
  }
  if (_layer) {
    _mapaOK = true;
    invalidarMapa();
    return true;
  }
  // _mapaOK só depois do desenho: um fetch que falhou (GitHub fora do ar,
  // rate limit) pode ser tentado de novo na próxima chamada — antes a flag
  // ficava true e o mapa nunca voltava sem recarregar a página.
  if (_carregando) return true;
  _carregando = true;
  try {
    return await desenhar();
  } catch (e) {
    if (msg) msg.textContent = 'Mapa indisponível offline — use os menus do painel.';
    return false;
  } finally {
    _carregando = false;
  }
}
