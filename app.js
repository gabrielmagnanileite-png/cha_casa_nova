/**
 * Chá de Casa Nova - Lista de Presentes
 * --------------------------------------
 * - Convidados: visualizam presentes disponíveis e abrem o link para comprar.
 * - Anfitrião: cadastra/edita/remove presentes e marca como comprado.
 *
 * Armazenamento:
 * - Supabase (recomendado): quando SUPABASE_URL/KEY estão em config.js
 * - localStorage (fallback): modo local, funciona só neste navegador
 */
(() => {
  'use strict';

  // --------------------------------------------------
  // CONFIG / ESTADO
  // --------------------------------------------------
  const CFG = window.APP_CONFIG || {};
  const STORAGE_KEY = 'cha_casa_nova_presentes_v1';
  const ADMIN_SESSION_KEY = 'cha_casa_nova_admin_ok';

  // Aceita URL completa ou apenas o "Project Ref" (ex.: pfwsbufsymmpfswbitfn)
  function resolveSupabaseUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (/^https?:\/\//i.test(s)) return s.replace(/\/+$/, '');
    if (/^[a-z0-9-]+$/i.test(s)) return 'https://' + s.toLowerCase() + '.supabase.co';
    return s;
  }

  const supabaseUrl = resolveSupabaseUrl(CFG.SUPABASE_URL);
  const supabaseKey = String(CFG.SUPABASE_ANON_KEY || '').trim();

  let db = null;
  if (supabaseUrl && supabaseKey && window.supabase && typeof window.supabase.createClient === 'function') {
    try {
      db = window.supabase.createClient(supabaseUrl, supabaseKey);
    } catch (err) {
      console.warn('Supabase inválido; usando modo local:', err);
      db = null;
    }
  } else if (supabaseUrl || supabaseKey) {
    console.warn('Supabase incompleto (URL ou chave faltando) ou biblioteca não carregada; usando modo local.');
  }

  const hasSupabase = Boolean(db);

  const state = {
    products: [],
    isAdmin: false,
    loading: true,
    filterQ: '',
    filterCat: '',
    editingId: null,
    reservingId: null,
  };

  // --------------------------------------------------
  // HELPERS
  // --------------------------------------------------
  const $ = (id) => document.getElementById(id);

  function uid() {
    return 'p_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 9);
  }

  function normalizeStatus(p) {
    // compat: se veio do schema antigo só com comprado boolean
    const raw = String(p.status || '').trim().toLowerCase();
    if (raw === 'reservado' || raw === 'comprado' || raw === 'disponivel') return raw;
    return p.comprado ? 'comprado' : 'disponivel';
  }

  function normalizeProduct(p) {
    const status = normalizeStatus(p);
    return {
      id: p.id,
      nome: p.nome || '',
      descricao: p.descricao || '',
      preco: p.preco === null || p.preco === undefined || p.preco === '' ? null : Number(p.preco),
      url: p.url || '',
      imagem_url: p.imagem_url || '',
      categoria: p.categoria || '',
      comprado: status === 'comprado',
      ativo: p.ativo !== false,
      status: status,
      reservado_por: p.reservado_por || '',
      reservado_em: p.reservado_em || null,
      created_at: p.created_at || null,
    };
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function normalizeUrl(url) {
    const raw = String(url || '').trim();
    if (!raw) return '';
    if (/^https?:\/\//i.test(raw)) return raw;
    return 'https://' + raw;
  }

  function isValidUrl(url) {
    try {
      const u = new URL(url);
      return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
      return false;
    }
  }

  function domainFromUrl(url) {
    try {
      const u = new URL(url);
      return u.hostname.replace(/^www\./, '');
    } catch {
      return '';
    }
  }

  function formatPrice(value) {
    if (value === null || value === undefined || value === '') return '';
    const num = typeof value === 'number' ? value : parsePrice(value);
    if (num === null || Number.isNaN(num)) return '';
    return num.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  }

  function parsePrice(input) {
    if (input === null || input === undefined || input === '') return null;
    if (typeof input === 'number') return Number.isFinite(input) ? input : null;
    let s = String(input).trim();
    if (!s) return null;
    // aceita "R$ 1.234,56" ou "1234.56" ou "1234,56"
    s = s.replace(/[R$\s]/g, '');
    const hasComma = s.includes(',');
    const hasDot = s.includes('.');
    if (hasComma && hasDot) {
      // assume formato pt-BR: 1.234,56
      s = s.replace(/\./g, '').replace(',', '.');
    } else if (hasComma) {
      s = s.replace(',', '.');
    }
    const n = parseFloat(s);
    return Number.isFinite(n) ? n : null;
  }

  function toast(message, type) {
    const wrap = $('toastWrap');
    const el = document.createElement('div');
    el.className = 'toast' + (type === 'error' ? ' toast-error' : type === 'success' ? ' toast-success' : '');
    el.textContent = message;
    wrap.appendChild(el);
    setTimeout(() => { el.remove(); }, 3000);
  }

  function debounce(fn, ms) {
    let t;
    return (...args) => {
      clearTimeout(t);
      t = setTimeout(() => fn(...args), ms);
    };
  }

  function slugCat(s) {
    return String(s || '').trim();
  }
  // --------------------------------------------------
  // STORAGE - LOCAL
  // --------------------------------------------------
  function localLoad() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }

  function localSave(list) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function seedLocalIfEmpty() {
    const existing = localLoad();
    if (existing.length > 0) return;
    // Exemplos iniciais para o dono ver como funciona (somente modo local)
    const demo = [
      {
        id: uid(),
        nome: 'Jogo de panelas antiaderente',
        descricao: 'Conjunto básico para o dia a dia.',
        preco: 299.90,
        url: 'https://www.mercadolivre.com.br/',
        imagem_url: '',
        categoria: 'Cozinha',
        comprado: false,
        ativo: true,
        created_at: new Date().toISOString(),
      },
      {
        id: uid(),
        nome: 'Jogo de toalhas de banho',
        descricao: 'Toalhas macias, cor neutra.',
        preco: 129.90,
        url: 'https://www.amazon.com.br/',
        imagem_url: '',
        categoria: 'Banheiro',
        comprado: false,
        ativo: true,
        created_at: new Date().toISOString(),
      },
      {
        id: uid(),
        nome: 'Luminária de mesa',
        descricao: 'Para o cantinho de leitura.',
        preco: 89.90,
        url: 'https://www.magazineluiza.com.br/',
        imagem_url: '',
        categoria: 'Sala',
        comprado: false,
        ativo: true,
        created_at: new Date().toISOString(),
      },
    ];
    localSave(demo);
  }

  // --------------------------------------------------
  // STORAGE - SUPABASE
  // --------------------------------------------------
  function mapRow(row) {
    return normalizeProduct(row);
  }

  async function dbList() {
    const { data, error } = await db
      .from('cha_presentes')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;
    return (data || []).map(mapRow);
  }

  async function dbCreate(payload) {
    const { data, error } = await db
      .from('cha_presentes')
      .insert([payload])
      .select()
      .single();
    if (error) throw error;
    return mapRow(data);
  }

  async function dbUpdate(id, payload) {
    const { data, error } = await db
      .from('cha_presentes')
      .update(payload)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapRow(data);
  }

  async function dbDelete(id) {
    const { error } = await db
      .from('cha_presentes')
      .delete()
      .eq('id', id);
    if (error) throw error;
  }
  // --------------------------------------------------
  // API UNIFICADA
  // --------------------------------------------------
  async function loadProducts() {
    if (hasSupabase) {
      return await dbList();
    }
    return localLoad().map(normalizeProduct);
  }

  async function createProduct(payload) {
    if (hasSupabase) {
      return await dbCreate(payload);
    }
    const list = localLoad();
    const item = {
      id: uid(),
      ...payload,
      created_at: new Date().toISOString(),
    };
    list.unshift(item);
    localSave(list);
    return item;
  }

  async function updateProduct(id, payload) {
    if (hasSupabase) {
      return await dbUpdate(id, payload);
    }
    const list = localLoad();
    const idx = list.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Produto não encontrado.');
    list[idx] = { ...list[idx], ...payload };
    localSave(list);
    return list[idx];
  }

  async function deleteProduct(id) {
    if (hasSupabase) {
      return await dbDelete(id);
    }
    const list = localLoad().filter((p) => p.id !== id);
    localSave(list);
  }

  async function setProductStatus(id, status, reservadoPor) {
    const p = state.products.find((x) => x.id === id);
    if (!p) return;
    const st = status === 'reservado' || status === 'comprado' ? status : 'disponivel';
    const payload = {
      status: st,
      comprado: st === 'comprado',
      reservado_por: st === 'reservado' ? (reservadoPor || '') : (p.reservado_por || ''),
      reservado_em: st === 'reservado' ? new Date().toISOString() : (p.reservado_em || null),
    };
    const updated = await updateProduct(id, payload);
    const idx = state.products.findIndex((x) => x.id === id);
    if (idx !== -1) {
      state.products[idx] = normalizeProduct({ ...p, ...updated, ...payload });
    }
    renderAll();
  }
  // --------------------------------------------------
  // RENDER
  // --------------------------------------------------
  function getVisibleProducts() {
    return state.products.filter((p) => p.ativo !== false && normalizeStatus(p) === 'disponivel');
  }

  function getBoughtProducts() {
    // "já escolhidos" = reservado ou comprado
    return state.products.filter((p) => p.ativo !== false && normalizeStatus(p) !== 'disponivel');
  }

  function getFilteredProducts() {
    const q = state.filterQ.trim().toLowerCase();
    const cat = state.filterCat.trim().toLowerCase();
    return getVisibleProducts().filter((p) => {
      const matchQ = !q || [p.nome, p.descricao, p.categoria].some((v) => String(v || '').toLowerCase().includes(q));
      const matchCat = !cat || String(p.categoria || '').trim().toLowerCase() === cat;
      return matchQ && matchCat;
    });
  }

  function renderStats() {
    const disponiveis = state.products.filter((p) => p.ativo !== false && normalizeStatus(p) === 'disponivel').length;
    const reservados = state.products.filter((p) => p.ativo !== false && normalizeStatus(p) === 'reservado').length;
    const comprados = state.products.filter((p) => p.ativo !== false && normalizeStatus(p) === 'comprado').length;
    const garantidos = reservados + comprados;

    $('statDisponiveis').textContent = String(disponiveis);
    $('statComprados').textContent = String(garantidos);
    $('admTotal').textContent = String(state.products.length);
    $('admDisponiveis').textContent = String(disponiveis);
    $('admReservados').textContent = String(reservados);
    $('admComprados').textContent = String(comprados);
  }

  function renderCategoryFilter() {
    const select = $('filterCategoria');
    const current = state.filterCat;
    const cats = Array.from(
      new Set(
        getVisibleProducts()
          .map((p) => String(p.categoria || '').trim())
          .filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b, 'pt-BR'));

    select.innerHTML = '<option value="">Todas as categorias</option>' +
      cats.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    // preserva seleção se ainda existir
    if (current && cats.some((c) => c.toLowerCase() === current.toLowerCase())) {
      select.value = cats.find((c) => c.toLowerCase() === current.toLowerCase()) || '';
    } else {
      state.filterCat = '';
      select.value = '';
    }
  }

  function productCardHTML(p) {
    const img = p.imagem_url
      ? `<img src="${escapeHtml(p.imagem_url)}" alt="${escapeHtml(p.nome)}" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
         <div class="card-placeholder" style="display:none;" aria-hidden="true">
           <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="m15 22-3-3-3 3"/><path d="M2 12h20"/><path d="M12 2v10"/><path d="m8 6 4-4 4 4"/></svg>
           <span>Sem foto</span>
         </div>`
      : `<div class="card-placeholder" aria-hidden="true">
           <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="m15 22-3-3-3 3"/><path d="M2 12h20"/><path d="M12 2v10"/><path d="m8 6 4-4 4 4"/></svg>
           <span>Sem foto</span>
         </div>`;

    const domain = domainFromUrl(p.url);
    const badge = domain ? `<span class="card-badge">${escapeHtml(domain)}</span>` : '';
    const cat = p.categoria ? `<p class="card-category">${escapeHtml(p.categoria)}</p>` : '';
    const desc = p.descricao ? `<p class="card-desc">${escapeHtml(p.descricao)}</p>` : '';
    const price = (p.preco !== null && p.preco !== undefined && p.preco !== '')
      ? `<p class="card-price">${escapeHtml(formatPrice(p.preco))}</p>`
      : '';

    const safeUrl = escapeHtml(p.url);

    return `
      <article class="product-card">
        <div class="card-media">
          ${badge}
          ${img}
        </div>
        <div class="card-body">
          ${cat}
          <h3 class="card-title" title="${escapeHtml(p.nome)}">${escapeHtml(p.nome)}</h3>
          ${desc}
          ${price}
        </div>
        <div class="card-footer">
          <div class="card-actions">
            <a class="btn btn-ghost" href="${safeUrl}" target="_blank" rel="noopener noreferrer" title="Abrir link da loja">
              <span>Abrir link</span>
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><path d="M7 17 17 7M7 7h10v10"/></svg>
            </a>
            <button type="button" class="btn btn-reserve" data-action="reserve" data-id="${escapeHtml(p.id)}">
              Quero presentear
            </button>
          </div>
        </div>
      </article>
    `;
  }

  function renderGrid() {
    const grid = $('productsGrid');
    const empty = $('emptyState');
    const items = getFilteredProducts();

    if (items.length === 0) {
      grid.innerHTML = '';
      empty.classList.remove('hidden');
      const hasAny = getVisibleProducts().length > 0;
      $('emptyStateText').textContent = hasAny
        ? 'Nenhum presente encontrado com esse filtro. Tente outro termo ou categoria.'
        : 'Quando os presentes forem cadastrados, eles vão aparecer nesta lista.';
      return;
    }

    empty.classList.add('hidden');
    grid.innerHTML = items.map(productCardHTML).join('');
  }

  function renderBoughtSection() {
    const section = $('boughtSection');
    const list = $('boughtList');
    const count = $('boughtCount');
    const bought = getBoughtProducts();

    count.textContent = String(bought.length);
    if (bought.length === 0) {
      section.classList.add('hidden');
      list.innerHTML = '';
      return;
    }

    section.classList.remove('hidden');
    list.innerHTML = bought.map((p) => {
      const st = normalizeStatus(p);
      const label = st === 'reservado' ? 'Reservado' : 'Presenteado';
      return `
      <div class="bought-item">
        <span class="bought-item-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M20 6 9 17l-5-5"/></svg>
        </span>
        <div style="min-width:0;">
          <span class="bought-item-name" title="${escapeHtml(p.nome)}">${escapeHtml(p.nome)}</span>
          <span class="bought-item-meta">${label}</span>
        </div>
      </div>
    `;
    }).join('');
  }
  function renderAdminTable() {
    const tbody = $('adminTableBody');
    const empty = $('adminEmpty');
    const items = state.products.slice().sort((a, b) => {
      // reservados primeiro (precisam de atenção), depois disponíveis, depois comprados
      const order = { reservado: 0, disponivel: 1, comprado: 2 };
      const sa = order[normalizeStatus(a)] ?? 1;
      const sb = order[normalizeStatus(b)] ?? 1;
      if (sa !== sb) return sa - sb;
      const da = a.created_at ? new Date(a.created_at).getTime() : 0;
      const dbb = b.created_at ? new Date(b.created_at).getTime() : 0;
      return dbb - da;
    });

    if (items.length === 0) {
      tbody.innerHTML = '';
      empty.classList.remove('hidden');
      return;
    }

    empty.classList.add('hidden');
    tbody.innerHTML = items.map((p) => {
      const thumb = p.imagem_url
        ? `<img class="prod-thumb" src="${escapeHtml(p.imagem_url)}" alt="" loading="lazy" onerror="this.style.display='none';this.nextElementSibling.style.display='flex';" />
           <div class="prod-thumb-placeholder" style="display:none;" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="M2 12h20"/><path d="M12 2v10"/></svg></div>`
        : `<div class="prod-thumb-placeholder" aria-hidden="true"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M20 12v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-8"/><path d="M2 12h20"/><path d="M12 2v10"/></svg></div>`;

      const domain = domainFromUrl(p.url);
      const link = p.url
        ? `<a class="prod-link" href="${escapeHtml(p.url)}" target="_blank" rel="noopener noreferrer" title="${escapeHtml(p.url)}">${escapeHtml(domain || p.url)}</a>`
        : '';

      const st = normalizeStatus(p);
      const status = st === 'comprado'
        ? '<span class="badge badge-done">Comprado</span>'
        : st === 'reservado'
          ? '<span class="badge badge-warn">Reservado</span>'
          : '<span class="badge badge-ok">Disponível</span>';

      const reservadoPor = p.reservado_por
        ? escapeHtml(p.reservado_por)
        : (st === 'reservado' ? '<span style="color:#a0a8a4">Não informado</span>' : '<span style="color:#a0a8a4">—</span>');

      const price = (p.preco !== null && p.preco !== undefined && p.preco !== '') ? escapeHtml(formatPrice(p.preco)) : '<span style="color:#a0a8a4">—</span>';
      const cat = p.categoria ? escapeHtml(p.categoria) : '<span style="color:#a0a8a4">—</span>';

      let actions = '';
      if (st === 'reservado') {
        actions += `<button type="button" class="action-btn" data-action="mark-bought" data-id="${escapeHtml(p.id)}">Confirmar compra</button>`;
        actions += `<button type="button" class="action-btn" data-action="release" data-id="${escapeHtml(p.id)}">Liberar</button>`;
      } else if (st === 'comprado') {
        actions += `<button type="button" class="action-btn" data-action="release" data-id="${escapeHtml(p.id)}">Reabrir</button>`;
      } else {
        actions += `<button type="button" class="action-btn" data-action="mark-bought" data-id="${escapeHtml(p.id)}">Marcar comprado</button>`;
      }
      actions += `<button type="button" class="action-btn action-edit" data-action="edit" data-id="${escapeHtml(p.id)}">Editar</button>`;
      actions += `<button type="button" class="action-btn action-del" data-action="delete" data-id="${escapeHtml(p.id)}">Excluir</button>`;

      return `
        <tr data-id="${escapeHtml(p.id)}">
          <td>
            <div class="prod-cell">
              ${thumb}
              <div style="min-width:0;">
                <span class="prod-name">${escapeHtml(p.nome)}</span>
                ${link}
              </div>
            </div>
          </td>
          <td>${cat}</td>
          <td>${price}</td>
          <td>${status}</td>
          <td>${reservadoPor}</td>
          <td class="td-actions">
            <div class="table-actions">
              ${actions}
            </div>
          </td>
        </tr>
      `;
    }).join('');
  }

  // --------------------------------------------------
  // PIX (valor livre / copia e cola / QR Code)
  // --------------------------------------------------
  function emvField(id, value) {
    const v = String(value || '');
    const len = String(v.length).padStart(2, '0');
    return id + len + v;
  }

  function asciiClean(str, maxLen) {
    return String(str || '')
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/[^A-Za-z0-9 .,\-]/g, '')
      .trim()
      .toUpperCase()
      .slice(0, maxLen) || 'CHA DE CASA NOVA';
  }

  function crc16(payload) {
    let crc = 0xFFFF;
    for (let i = 0; i < payload.length; i++) {
      crc ^= payload.charCodeAt(i) << 8;
      for (let j = 0; j < 8; j++) {
        crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
      }
    }
    return crc.toString(16).toUpperCase().padStart(4, '0');
  }

  function buildPixPayload() {
    const key = String(CFG.PIX_KEY || '').trim();
    if (!key) return '';
    const name = asciiClean(CFG.PIX_NAME || CFG.HOSTS || CFG.EVENT_NAME || 'Cha de Casa Nova', 25);
    const city = asciiClean(CFG.PIX_CITY || 'Brasil', 15);
    const merchant = emvField('00', 'br.gov.bcb.pix') + emvField('01', key);

    // Sem campo 54 (valor) => valor livre (o pagador escolhe no app)
    let payload =
      emvField('00', '01') +
      emvField('26', merchant) +
      emvField('52', '0000') +
      emvField('53', '986') +
      emvField('58', 'BR') +
      emvField('59', name) +
      emvField('60', city) +
      emvField('62', emvField('05', '***')) +
      '6304';
    return payload + crc16(payload);
  }

  function renderPixSection() {
    const section = $('pixSection');
    const key = String(CFG.PIX_KEY || '').trim();
    if (!key) {
      section.classList.add('hidden');
      return;
    }
    section.classList.remove('hidden');
    $('pixKeyValue').textContent = key;
    $('pixMessage').textContent = CFG.PIX_MESSAGE || 'Se preferir, você também pode contribuir com um Pix no valor que desejar.';
    const nameParts = [CFG.PIX_NAME, CFG.PIX_CITY].filter(Boolean);
    $('pixNameDisplay').textContent = nameParts.length ? 'Beneficiário: ' + nameParts.join(' • ') : '';
  }

  async function copyText(text) {
    if (!text) return false;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch { /* fallback abaixo */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  }

  function renderAll() {
    renderStats();
    renderCategoryFilter();
    renderGrid();
    renderBoughtSection();
    renderAdminTable();
    renderPixSection();
  }
  // --------------------------------------------------
  // RESERVA (CONVIDADO)
  // --------------------------------------------------
  function openReserveModal(id) {
    const p = state.products.find((x) => x.id === id);
    if (!p || normalizeStatus(p) !== 'disponivel') {
      toast('Este presente já foi reservado. Atualize a página.', 'error');
      return;
    }
    state.reservingId = id;
    $('reserveError').classList.add('hidden');
    $('reserveName').value = '';
    const price = (p.preco !== null && p.preco !== undefined && p.preco !== '') ? ' • ' + formatPrice(p.preco) : '';
    const thumb = p.imagem_url
      ? `<img class="reserve-product-thumb" src="${escapeHtml(p.imagem_url)}" alt="" onerror="this.style.display='none';" />`
      : '';
    $('reserveProductInfo').innerHTML = `
      ${thumb}
      <div style="min-width:0;">
        <div class="reserve-product-name">${escapeHtml(p.nome)}</div>
        <div class="reserve-product-meta">${escapeHtml(p.categoria || '')}${price}</div>
      </div>
    `;
    openModal('reserveModal');
    setTimeout(() => $('reserveName').focus(), 60);
  }

  function closeReserveModal() {
    state.reservingId = null;
    closeModal('reserveModal');
  }

  async function confirmReserve() {
    const id = state.reservingId;
    if (!id) return;
    const p = state.products.find((x) => x.id === id);
    if (!p || normalizeStatus(p) !== 'disponivel') {
      toast('Alguém reservou antes. Atualize a lista.', 'error');
      closeReserveModal();
      return;
    }
    const nome = String($('reserveName').value || '').trim();
    const btn = $('btnConfirmReserve');
    const original = btn.textContent;
    btn.classList.add('is-loading');
    btn.disabled = true;
    btn.textContent = 'Reservando...';
    try {
      await setProductStatus(id, 'reservado', nome);
      closeReserveModal();
      toast('Presente reservado! Obrigado pelo carinho 💚', 'success');
    } catch (err) {
      console.error(err);
      const el = $('reserveError');
      el.textContent = 'Não foi possível reservar. ' + friendlyError(err);
      el.classList.remove('hidden');
    } finally {
      btn.classList.remove('is-loading');
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  // --------------------------------------------------
  // ADMIN (PIN)
  // --------------------------------------------------
  function getPin() {
    return String(CFG.ADMIN_PIN || '').trim();
  }

  function isAdminUnlocked() {
    return sessionStorage.getItem(ADMIN_SESSION_KEY) === '1';
  }

  function setAdminUnlocked(v) {
    state.isAdmin = Boolean(v);
    if (v) sessionStorage.setItem(ADMIN_SESSION_KEY, '1');
    else sessionStorage.removeItem(ADMIN_SESSION_KEY);
    syncAdminUI();
  }

  function syncAdminUI() {
    const panel = $('adminPanel');
    const btnLabel = $('btnAdminLabel');
    if (state.isAdmin) {
      panel.classList.remove('hidden');
      btnLabel.textContent = 'Administrador';
    } else {
      panel.classList.add('hidden');
      btnLabel.textContent = 'Administrador';
    }
  }

  function openPinModal() {
    $('pinError').classList.add('hidden');
    $('pinInput').value = '';
    openModal('pinModal');
    setTimeout(() => $('pinInput').focus(), 60);
  }

  function closePinModal() { closeModal('pinModal'); }

  function handlePinSubmit() {
    const pin = getPin();
    const typed = String($('pinInput').value || '').trim();
    if (!pin) {
      // sem PIN configurado: libera
      setAdminUnlocked(true);
      closePinModal();
      toast('Acesso de administrador liberado (nenhum PIN configurado).', 'success');
      scrollToAdmin();
      return;
    }
    if (typed && typed === pin) {
      setAdminUnlocked(true);
      closePinModal();
      toast('Bem-vindo! Acesso de administrador liberado.', 'success');
      scrollToAdmin();
    } else {
      $('pinError').classList.remove('hidden');
      $('pinInput').focus();
      $('pinInput').select();
    }
  }

  function scrollToAdmin() {
    const panel = $('adminPanel');
    if (panel && !panel.classList.contains('hidden')) {
      panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function handleAdminButton() {
    if (state.isAdmin) {
      scrollToAdmin();
    } else {
      openPinModal();
    }
  }

  function logoutAdmin() {
    setAdminUnlocked(false);
    toast('Você saiu do painel de administrador.');
  }
  // --------------------------------------------------
  // MODAIS
  // --------------------------------------------------
  function openModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.remove('hidden');
    document.body.style.overflow = 'hidden';
  }

  function closeModal(id) {
    const el = $(id);
    if (!el) return;
    el.classList.add('hidden');
    // só libera scroll se nenhum outro modal estiver aberto
    const anyOpen = Array.from(document.querySelectorAll('.modal-overlay')).some((m) => !m.classList.contains('hidden'));
    if (!anyOpen) document.body.style.overflow = '';
  }

  function setupModalBackdropClose() {
    document.querySelectorAll('.modal-overlay').forEach((overlay) => {
      overlay.addEventListener('click', (e) => {
        if (e.target === overlay) {
          const wasConfirm = overlay.id === 'confirmModal';
          overlay.classList.add('hidden');
          const anyOpen = Array.from(document.querySelectorAll('.modal-overlay')).some((m) => !m.classList.contains('hidden'));
          if (!anyOpen) document.body.style.overflow = '';
          if (wasConfirm) resolveConfirmIfOpen(false);
        }
      });
    });
  }
  // --------------------------------------------------
  // PRODUTO - FORM
  // --------------------------------------------------
  function openNewProductModal() {
    state.editingId = null;
    $('productModalEyebrow').textContent = 'Cadastro';
    $('productModalTitle').textContent = 'Novo presente';
    $('btnDeleteProduct').classList.add('hidden');
    $('productFormError').classList.add('hidden');
    clearProductForm();
    openModal('productModal');
    setTimeout(() => $('productUrl').focus(), 60);
  }

  function openEditProductModal(id) {
    const p = state.products.find((x) => x.id === id);
    if (!p) return;
    state.editingId = id;
    $('productModalEyebrow').textContent = 'Edição';
    $('productModalTitle').textContent = 'Editar presente';
    $('btnDeleteProduct').classList.remove('hidden');
    $('productFormError').classList.add('hidden');
    fillProductForm(p);
    openModal('productModal');
    setTimeout(() => $('productName').focus(), 60);
  }

  function clearProductForm() {
    $('productId').value = '';
    $('productUrl').value = '';
    $('productName').value = '';
    $('productPrice').value = '';
    $('productCategory').value = '';
    $('productImage').value = '';
    $('productDesc').value = '';
    updateImagePreview('');
  }

  function fillProductForm(p) {
    $('productId').value = p.id || '';
    $('productUrl').value = p.url || '';
    $('productName').value = p.nome || '';
    $('productPrice').value = (p.preco !== null && p.preco !== undefined && p.preco !== '') ? formatPrice(p.preco) : '';
    $('productCategory').value = p.categoria || '';
    $('productImage').value = p.imagem_url || '';
    $('productDesc').value = p.descricao || '';
    updateImagePreview(p.imagem_url || '');
  }

  function readProductForm() {
    const url = normalizeUrl($('productUrl').value);
    const nome = String($('productName').value || '').trim();
    const preco = parsePrice($('productPrice').value);
    const categoria = String($('productCategory').value || '').trim();
    const imagem_url = String($('productImage').value || '').trim();
    const descricao = String($('productDesc').value || '').trim();
    return { url, nome, preco, categoria, imagem_url, descricao };
  }

  function showFormError(msg) {
    const el = $('productFormError');
    el.textContent = msg;
    el.classList.remove('hidden');
  }

  function clearFormError() {
    $('productFormError').classList.add('hidden');
    $('productFormError').textContent = '';
  }

  function updateImagePreview(url) {
    const wrap = $('imagePreviewWrap');
    const img = $('imagePreview');
    const clean = String(url || '').trim();
    if (clean) {
      img.src = clean;
      img.onerror = () => {
        // se a imagem quebrar, esconde a prévia mas mantém a URL no campo
        wrap.classList.add('hidden');
      };
      img.onload = () => {
        wrap.classList.remove('hidden');
      };
      // se já estiver em cache, onload pode não disparar de forma confiável em alguns casos
      wrap.classList.remove('hidden');
    } else {
      img.removeAttribute('src');
      wrap.classList.add('hidden');
    }
  }
  // --------------------------------------------------
  // METADADOS DO LINK (imagem/nome automático)
  // --------------------------------------------------
  let _fetchingMeta = false;
  async function fetchLinkMetadata(opts) {
    const silent = Boolean(opts && opts.silent);
    if (_fetchingMeta) return;
    const rawUrl = normalizeUrl($('productUrl').value);
    if (!rawUrl || !isValidUrl(rawUrl)) {
      if (!silent) {
        showFormError('Cole um link válido antes de buscar os dados.');
        $('productUrl').focus();
      }
      return;
    }
    $('productUrl').value = rawUrl;
    if (!silent) clearFormError();

    const btn = $('btnFetchMeta');
    const label = btn.querySelector('.btn-fetch-label');
    const original = label.textContent;
    btn.classList.add('is-loading');
    btn.disabled = true;
    label.textContent = 'Buscando...';
    let spinner = btn.querySelector('.spinner');
    if (!spinner) {
      spinner = document.createElement('span');
      spinner.className = 'spinner';
      btn.prepend(spinner);
    }

    _fetchingMeta = true;
    try {
      const endpoint = 'https://api.microlink.io?url=' + encodeURIComponent(rawUrl);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 12000);
      const res = await fetch(endpoint, { signal: controller.signal });
      clearTimeout(timer);
      if (!res.ok) throw new Error('Falha ao buscar dados do link.');
      const json = await res.json();

      if (!json || json.status !== 'success' || !json.data) {
        throw new Error('Não foi possível ler os dados dessa página.');
      }

      const data = json.data;
      let filled = 0;

      // Nome (só preenche se estiver vazio)
      const title = cleanTitle(data.title || '');
      if (title && !$('productName').value.trim()) {
        $('productName').value = title;
        filled++;
      }

      // Imagem
      const imageUrl =
        (data.image && data.image.url) ||
        (data.logo && data.logo.url) ||
        '';
      if (imageUrl && !$('productImage').value.trim()) {
        $('productImage').value = imageUrl;
        updateImagePreview(imageUrl);
        filled++;
      }

      // Descrição (só se estiver vazia)
      const desc = String(data.description || '').trim();
      if (desc && !$('productDesc').value.trim()) {
        $('productDesc').value = desc.length > 180 ? desc.slice(0, 177) + '...' : desc;
        filled++;
      }

      if (filled > 0) {
        toast('Dados preenchidos a partir do link. Revise antes de salvar.', 'success');
      } else if (!silent) {
        toast('Não encontramos dados novos para preencher. Você pode preencher manualmente.', 'error');
      }
    } catch (err) {
      console.warn('Metadata fetch failed:', err);
      if (!silent) {
        const msg = err && err.name === 'AbortError'
          ? 'A busca demorou demais. Tente novamente ou preencha manualmente.'
          : 'Não consegui buscar os dados desse link. Você pode preencher manualmente (nome e imagem).';
        showFormError(msg);
      }
    } finally {
      _fetchingMeta = false;
      btn.classList.remove('is-loading');
      btn.disabled = false;
      label.textContent = original;
      const sp = btn.querySelector('.spinner');
      if (sp) sp.remove();
    }
  }

  function cleanTitle(title) {
    let t = String(title || '').trim();
    if (!t) return '';
    // remove sufixos comuns de loja
    t = t
      .replace(/\s*[-|–—]\s*(Mercado Livre|MercadoLibre|Amazon\.com\.br|Amazon|Magazine Luiza|Magalu|Shopee|Casas Bahia|Americanas|Ponto Frio|Extra|Havan|Leroy Merlin).*$/i, '')
      .replace(/\s*\|\s*.*$/,'')
      .trim();
    // limita tamanho
    if (t.length > 90) t = t.slice(0, 87).trim() + '...';
    return t;
  }
  // --------------------------------------------------
  // SALVAR / EXCLUIR
  // --------------------------------------------------
  async function handleSaveProduct(e) {
    e.preventDefault();
    clearFormError();

    const data = readProductForm();

    if (!data.url || !isValidUrl(data.url)) {
      showFormError('Informe um link válido do produto (ex.: https://...).');
      $('productUrl').focus();
      return;
    }
    if (!data.nome) {
      showFormError('Informe o nome do presente.');
      $('productName').focus();
      return;
    }
    if (data.preco !== null && (!Number.isFinite(data.preco) || data.preco < 0)) {
      showFormError('Preço inválido.');
      $('productPrice').focus();
      return;
    }
    if (data.imagem_url && !isValidUrl(normalizeUrl(data.imagem_url))) {
      // tenta normalizar
      const fixed = normalizeUrl(data.imagem_url);
      if (isValidUrl(fixed)) {
        data.imagem_url = fixed;
        $('productImage').value = fixed;
      } else {
        showFormError('A URL da imagem não parece válida.');
        $('productImage').focus();
        return;
      }
    } else if (data.imagem_url) {
      data.imagem_url = normalizeUrl(data.imagem_url);
    }

    const payload = {
      nome: data.nome,
      descricao: data.descricao || null,
      preco: data.preco,
      url: data.url,
      imagem_url: data.imagem_url || null,
      categoria: data.categoria || null,
    };

    const btn = $('btnSaveProduct');
    const original = btn.textContent;
    btn.classList.add('is-loading');
    btn.disabled = true;
    btn.textContent = 'Salvando...';

    try {
      if (state.editingId) {
        await updateProduct(state.editingId, payload);
        const idx = state.products.findIndex((p) => p.id === state.editingId);
        if (idx !== -1) state.products[idx] = { ...state.products[idx], ...payload };
        toast('Presente atualizado.', 'success');
      } else {
        const created = await createProduct({ ...payload, comprado: false, ativo: true, status: 'disponivel' });
        // garante shape local
        const item = normalizeProduct({
          id: created.id || uid(),
          ...payload,
          comprado: false,
          ativo: true,
          status: 'disponivel',
          reservado_por: '',
          reservado_em: null,
          created_at: created.created_at || new Date().toISOString(),
        });
        // se supabase retornou, usa o retornado
        const finalItem = created && created.id ? normalizeProduct({ ...item, ...created }) : item;
        state.products.unshift(finalItem);
        toast('Presente cadastrado.', 'success');
      }

      renderAll();
      closeModal('productModal');
    } catch (err) {
      console.error(err);
      showFormError('Não foi possível salvar. ' + friendlyError(err));
    } finally {
      btn.classList.remove('is-loading');
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  function friendlyError(err) {
    const msg = String((err && err.message) || err || '');
    if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) {
      return 'Verifique sua conexão ou a configuração do Supabase.';
    }
    if (/row-level security|permission|policy/i.test(msg)) {
      return 'Permissão negada no Supabase. Confira as policies (RLS) do schema.sql.';
    }
    return msg ? msg : 'Tente novamente.';
  }

  async function handleDeleteProduct() {
    const id = state.editingId;
    if (!id) return;
    const p = state.products.find((x) => x.id === id);
    const name = p ? p.nome : 'este presente';

    const ok = await confirmDialog({
      title: 'Excluir presente',
      message: `Tem certeza que deseja excluir "${name}"? Essa ação não pode ser desfeita.`,
      confirmLabel: 'Excluir',
      danger: true,
    });
    if (!ok) return;

    try {
      await deleteProduct(id);
      state.products = state.products.filter((x) => x.id !== id);
      renderAll();
      closeModal('productModal');
      toast('Presente excluído.');
    } catch (err) {
      console.error(err);
      toast('Não foi possível excluir. ' + friendlyError(err), 'error');
    }
  }
  // --------------------------------------------------
  // CONFIRM
  // --------------------------------------------------
  let _confirmResolver = null;
  function confirmDialog({ title, message, confirmLabel, danger }) {
    // se já houver um confirm aberto, resolve o anterior como false
    if (_confirmResolver) { _confirmResolver(false); _confirmResolver = null; }
    return new Promise((resolve) => {
      $('confirmTitle').textContent = title || 'Confirmar';
      $('confirmMessage').textContent = message || '';
      const yes = $('btnConfirmYes');
      const no = $('btnConfirmNo');
      yes.textContent = confirmLabel || 'Confirmar';
      yes.className = 'btn ' + (danger ? 'btn-danger' : 'btn-primary');

      const cleanup = (result) => {
        closeModal('confirmModal');
        yes.removeEventListener('click', onYes);
        no.removeEventListener('click', onNo);
        if (_confirmResolver === resolveWrap) _confirmResolver = null;
        resolve(result);
      };
      const resolveWrap = (v) => cleanup(v);
      _confirmResolver = resolveWrap;
      const onYes = () => cleanup(true);
      const onNo = () => cleanup(false);
      yes.addEventListener('click', onYes);
      no.addEventListener('click', onNo);
      openModal('confirmModal');
    });
  }

  function resolveConfirmIfOpen(result) {
    if (_confirmResolver) {
      const r = _confirmResolver;
      _confirmResolver = null;
      r(result);
    }
  }
  // --------------------------------------------------
  // EVENTOS
  // --------------------------------------------------
  function bindEvents() {
    // Admin
    $('btnAdmin').addEventListener('click', handleAdminButton);
    $('btnClosePin').addEventListener('click', closePinModal);
    $('btnCancelPin').addEventListener('click', closePinModal);
    $('btnConfirmPin').addEventListener('click', handlePinSubmit);
    $('pinInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); handlePinSubmit(); }
    });
    $('btnLogoutAdmin').addEventListener('click', logoutAdmin);

    // Produto
    $('btnNewProduct').addEventListener('click', openNewProductModal);
    $('btnCloseProduct').addEventListener('click', () => closeModal('productModal'));
    $('btnCancelProduct').addEventListener('click', () => closeModal('productModal'));
    $('productForm').addEventListener('submit', handleSaveProduct);
    $('btnDeleteProduct').addEventListener('click', handleDeleteProduct);
    $('btnFetchMeta').addEventListener('click', fetchLinkMetadata);

    // Imagem preview
    $('productImage').addEventListener('input', debounce((e) => {
      updateImagePreview(e.target.value.trim());
    }, 400));
    $('btnRemoveImage').addEventListener('click', () => {
      $('productImage').value = '';
      updateImagePreview('');
    });

    // Formata preço ao sair do campo
    $('productPrice').addEventListener('blur', () => {
      const v = $('productPrice').value;
      const n = parsePrice(v);
      if (n !== null && Number.isFinite(n) && n >= 0) {
        $('productPrice').value = formatPrice(n);
      }
    });

    // Quando colar URL e sair do campo, se nome estiver vazio, tenta buscar automaticamente
    $('productUrl').addEventListener('blur', () => {
      const url = normalizeUrl($('productUrl').value);
      const nome = $('productName').value.trim();
      if (url && isValidUrl(url) && !nome && !$('productImage').value.trim()) {
        // busca automática suave (silenciosa)
        fetchLinkMetadata({ silent: true });
      }
    });

    // Enter no campo de URL: busca dados em vez de submeter o formulário
    $('productUrl').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        fetchLinkMetadata();
      }
    });

    // Tabela admin (delegação)
    $('adminTableBody').addEventListener('click', async (e) => {
      const btn = e.target.closest('[data-action]');
      if (!btn) return;
      const id = btn.getAttribute('data-id');
      const action = btn.getAttribute('data-action');
      if (!id) return;

      if (action === 'edit') {
        openEditProductModal(id);
        return;
      }
      if (action === 'delete') {
        const p = state.products.find((x) => x.id === id);
        const name = p ? p.nome : 'este presente';
        const ok = await confirmDialog({
          title: 'Excluir presente',
          message: `Tem certeza que deseja excluir "${name}"? Essa ação não pode ser desfeita.`,
          confirmLabel: 'Excluir',
          danger: true,
        });
        if (!ok) return;
        try {
          await deleteProduct(id);
          state.products = state.products.filter((x) => x.id !== id);
          renderAll();
          toast('Presente excluído.');
        } catch (err) {
          console.error(err);
          toast('Não foi possível excluir. ' + friendlyError(err), 'error');
        }
        return;
      }
      if (action === 'mark-bought' || action === 'release') {
        btn.disabled = true;
        const st = action === 'mark-bought' ? 'comprado' : 'disponivel';
        try {
          await setProductStatus(id, st);
          toast(st === 'comprado' ? 'Compra confirmada.' : 'Presente liberado novamente.');
        } catch (err) {
          console.error(err);
          toast('Não foi possível atualizar. ' + friendlyError(err), 'error');
        } finally {
          btn.disabled = false;
        }
        return;
      }
    });

    // Reserva (delegação na lista de convidados)
    $('productsGrid').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-action="reserve"]');
      if (!btn) return;
      openReserveModal(btn.getAttribute('data-id'));
    });
    $('btnCloseReserve').addEventListener('click', closeReserveModal);
    $('btnCancelReserve').addEventListener('click', closeReserveModal);
    $('btnConfirmReserve').addEventListener('click', confirmReserve);
    $('reserveName').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); confirmReserve(); }
    });

    // Pix
    $('btnCopyPix').addEventListener('click', async () => {
      const payload = buildPixPayload();
      const ok = await copyText(payload || CFG.PIX_KEY);
      const label = $('btnCopyPixLabel');
      if (ok) {
        label.textContent = 'Copiado!';
        toast('Código Pix copiado!', 'success');
      } else {
        toast('Não foi possível copiar automaticamente. Selecione a chave e copie manualmente.', 'error');
      }
      setTimeout(() => { label.textContent = 'Copiar chave'; }, 2200);
    });

    $('btnShowPixQr').addEventListener('click', () => {
      const payload = buildPixPayload();
      if (!payload) return;
      $('pixQrImg').src = 'https://api.qrserver.com/v1/create-qr-code/?size=260x260&margin=8&data=' + encodeURIComponent(payload);
      $('pixQrName').textContent = CFG.PIX_NAME ? 'Beneficiário: ' + CFG.PIX_NAME : '';
      openModal('pixQrModal');
    });
    $('btnClosePixQr').addEventListener('click', () => closeModal('pixQrModal'));
    $('btnCancelPixQr').addEventListener('click', () => closeModal('pixQrModal'));
    $('btnCopyPixQr').addEventListener('click', async () => {
      const ok = await copyText(buildPixPayload());
      toast(ok ? 'Código Pix copiado!' : 'Não foi possível copiar automaticamente.', ok ? 'success' : 'error');
    });

    // Filtros
    $('searchInput').addEventListener('input', debounce((e) => {
      state.filterQ = e.target.value || '';
      renderGrid();
    }, 180));
    $('filterCategoria').addEventListener('change', (e) => {
      state.filterCat = e.target.value || '';
      renderGrid();
    });

    // Comprados toggle
    $('boughtToggle').addEventListener('click', () => {
      const list = $('boughtList');
      const expanded = $('boughtToggle').getAttribute('aria-expanded') === 'true';
      $('boughtToggle').setAttribute('aria-expanded', String(!expanded));
      list.classList.toggle('hidden', expanded);
    });

    // Modal backdrop
    setupModalBackdropClose();

    // Escape fecha modal
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      const overlays = Array.from(document.querySelectorAll('.modal-overlay')).filter((m) => !m.classList.contains('hidden'));
      const last = overlays[overlays.length - 1];
      if (last) {
        const wasConfirm = last.id === 'confirmModal';
        last.classList.add('hidden');
        const anyOpen = Array.from(document.querySelectorAll('.modal-overlay')).some((m) => !m.classList.contains('hidden'));
        if (!anyOpen) document.body.style.overflow = '';
        if (wasConfirm) resolveConfirmIfOpen(false);
      }
    });
  }
  // --------------------------------------------------
  // INIT
  // --------------------------------------------------
  function applyConfig() {
    const name = CFG.EVENT_NAME || 'Chá de Casa Nova';
    const subtitle = CFG.EVENT_SUBTITLE || 'Lista de presentes';
    const hosts = CFG.HOSTS || '';
    const message = CFG.WELCOME_MESSAGE || '';

    document.title = name + ' — Lista de Presentes';
    $('brandName').textContent = name;
    $('brandSub').textContent = 'Lista de presentes';
    $('heroTitle').innerHTML = formatHeroTitle(name);
    $('eyebrow').textContent = subtitle;

    const hostsEl = $('heroHosts');
    if (hosts) {
      hostsEl.textContent = hosts;
      hostsEl.style.display = '';
    } else {
      hostsEl.textContent = '';
      hostsEl.style.display = 'none';
    }

    const msgEl = $('heroMessage');
    if (message) {
      msgEl.textContent = message;
      msgEl.style.display = '';
    } else {
      msgEl.textContent = '';
      msgEl.style.display = 'none';
    }
  }

  function formatHeroTitle(name) {
    // Destaque a última palavra (ex: "Casa Nova") ou a segunda parte
    const safe = escapeHtml(name);
    // Se contiver "Casa Nova", destaca "Casa Nova"
    if (/casa nova/i.test(name)) {
      return safe.replace(/(casa nova)/i, '<span class="hero-highlight">$1</span>');
    }
    // senão destaca a última palavra
    const parts = safe.split(/\s+/);
    if (parts.length <= 1) return `<span class="hero-highlight">${safe}</span>`;
    const last = parts.pop();
    return parts.join(' ') + ' <span class="hero-highlight">' + last + '</span>';
  }

  function setSyncStatus() {
    const dot = $('syncDot');
    const label = $('syncLabel');
    const pill = $('syncPill');
    if (hasSupabase) {
      dot.className = 'sync-dot online';
      label.textContent = 'sincronizado';
      pill.title = 'Conectado ao Supabase (' + supabaseUrl + ') — lista compartilhada';
    } else {
      dot.className = 'sync-dot local';
      label.textContent = 'modo local';
      pill.title = (CFG.SUPABASE_URL || CFG.SUPABASE_ANON_KEY)
        ? 'Configuração do Supabase incompleta/inválida — usando modo local'
        : 'Modo local: os dados ficam salvos apenas neste navegador';
    }
  }

  async function init() {
    applyConfig();
    setSyncStatus();
    bindEvents();

    // restaura sessão admin
    if (isAdminUnlocked()) {
      state.isAdmin = true;
      syncAdminUI();
    } else {
      syncAdminUI();
    }

    // carrega produtos
    try {
      if (!hasSupabase) {
        seedLocalIfEmpty();
      }
      state.products = await loadProducts();
    } catch (err) {
      console.error('Erro ao carregar produtos:', err);
      state.products = [];
      toast('Não foi possível carregar a lista. ' + friendlyError(err), 'error');
      // fallback para local se supabase falhar? melhor não misturar; mostra vazio.
    }

    renderAll();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

})();
