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
    $('pixMessage').textContent = CFG.PIX_MESSAGE || 'Se preferir, você também pode contribuir com um Pix no valor que desejar!';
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
    resetAutoFilled();
    $('productId').value = '';
    $('productUrl').value = '';
    $('productName').value = '';
    $('productPrice').value = '';
    $('productCategory').value = '';
    $('productImage').value = '';
    const file = $('productImageFile');
    if (file) file.value = '';
    $('productDesc').value = '';
    updateImagePreview('');
  }

  function fillProductForm(p) {
    resetAutoFilled();
    $('productId').value = p.id || '';
    $('productUrl').value = p.url || '';
    $('productName').value = p.nome || '';
    $('productPrice').value = (p.preco !== null && p.preco !== undefined && p.preco !== '') ? formatPrice(p.preco) : '';
    $('productCategory').value = p.categoria || '';
    $('productImage').value = p.imagem_url || '';
    const file = $('productImageFile');
    if (file) file.value = '';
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

  function readFileAsDataURL(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(reader.error || new Error('Falha ao ler arquivo'));
      reader.readAsDataURL(file);
    });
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
  // METADADOS DO LINK (nome / imagem / preço automáticos)
  // --------------------------------------------------
  // Estratégia: várias fontes + validação rígida para nunca preencher
  // o nome da loja ou o logo no lugar do produto (lojas bloqueiam scrapers
  // e devolvem páginas de verificação com título/imagem genéricos).
  let _fetchingMeta = false;
  const autoFilled = { name: false, price: false, image: false, desc: false };
  const AUTO_FIELD_IDS = { name: 'productName', price: 'productPrice', image: 'productImage', desc: 'productDesc' };

  function resetAutoFilled() {
    autoFilled.name = autoFilled.price = autoFilled.image = autoFilled.desc = false;
  }

  const STORE_ONLY_TITLE = /^(mercado\s*livre|mercadolivre|magazine\s*luiza|magalu|amazon(\.com\.br)?|amazon\.com|shopee|casas\s*bahia|americanas|ponto\s*frio|extra|havan|leroy\s*merlin|google|facebook|instagram|youtube|wikipedia|página inicial|home)$/i;
  const BAD_TITLE_TEXT = /(não é possível acessar|account[- ]verification|verificação de conta|acesso bloqueado|acesso negado|página não encontrada|page not found|produto indisponível|item indisponível|erro\s*\d{3}|captcha|cloudflare|just a moment|attention required|suas preferências foram salvas|houve um problema|tente novamente em|confirmar sua identidade|robot check|forbidden|not found|desculpe|protegido|bloquead)/i;
  const BAD_IMAGE_TEXT = /(logo|favicon|icon|sprite|pixel|beacon|analytic|banner|placeholder|no[-_]?image|not[-_]?found|1x1|spacer|loader|loading|tracking|fls-na\.amazon|\/gno\/|\.svg(\?|$))/i;
  const BAD_REDIRECT = /(account-verification|login|signin|captcha|verify|blocked|access-denied|forbidden|not-found|indisponivel|indisponível)/i;

  function cleanTitle(title) {
    let t = String(title || '').replace(/\s+/g, ' ').trim();
    if (!t) return '';
    // remove sufixos comuns de loja/SEO
    t = t
      .replace(/\s*[-|–—:]\s*(Mercado Livre.*|MercadoLibre.*|Amazon\.com\.br.*|Amazon\.com.*|Amazon.*|Magazine Luiza.*|Magalu.*|Shopee.*|Casas Bahia.*|Americanas.*|Ponto Frio.*|Extra.*|Havan.*|Leroy Merlin.*|Kabum.*|KaBuM!.*|AliExpress.*)$/i, '')
      .replace(/\s+no\s+Mercado\s+Livre.*$/i, '')
      .replace(/\s+\|\s+.*$/i, '')
      .trim();
    if (t.length > 120) t = t.slice(0, 117).trim() + '...';
    return t;
  }

  function nameFromUrl(url) {
    try {
      const u = new URL(url);
      // Mercado Livre: /NOME-DO-PRODUTO/p/MLB... ou /MLB-...-NOME or /nome-do-produto-...
      let slug = '';
      const parts = u.pathname.split('/').filter(Boolean);
      for (const p of parts) {
        if (/^(p|dp|produto|product|item|MLB-?\d+)$/i.test(p)) continue;
        if (/^MLB\d+$/i.test(p)) continue;
        if (/^[A-Z0-9]{8,}$/.test(p) && !/[a-z]/.test(p)) continue; // ASIN/id
        if (p.length > slug.length && /[a-zA-Z]/.test(p)) slug = p;
      }
      if (!slug) return '';
      // remove IDs do final tipo -MLB123, _123, etc
      slug = slug
        .replace(/-?MLB\d+.*$/i, '')
        .replace(/-\d{6,}.*$/, '')
        .replace(/[_]+/g, '-')
        .replace(/\.html?$/i, '')
        .trim('-');
      const words = slug.split('-').filter((w) => w && !/^\d+$/.test(w) && w.length < 40);
      if (words.length < 2) return '';
      const name = words.slice(0, 14).map((w) => w.length <= 3 ? w.toLowerCase() : (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())).join(' ').trim();
      return name.length >= 6 ? name : '';
    } catch {
      return '';
    }
  }

  function isValidProductName(name, url) {
    const t = cleanTitle(name);
    if (t.length < 4) return false;
    if (BAD_TITLE_TEXT.test(t)) return false;
    if (STORE_ONLY_TITLE.test(t)) return false;
    // rejeita se o "nome" for basicamente só o domínio/loja
    try {
      const host = domainFromUrl(url || '').replace(/\.(com|com\.br|br|net)$/g, '').replace(/[^a-z0-9]/gi, '');
      const plain = t.toLowerCase().replace(/[^a-z0-9]/g, '');
      if (host && (plain === host || plain === host + 'br' || plain === host + 'combr')) return false;
    } catch {}
    // rejeita nomes genéricos tipo "Produto - Loja" muito curtos
    if (t.split(/\s+/).length < 2 && t.length < 18) return false;
    return true;
  }

  function cleanImageUrl(raw, baseUrl) {
    const s = String(raw || '').trim();
    if (!s || s.startsWith('data:')) return '';
    try {
      const u = new URL(s, baseUrl || undefined);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      if (BAD_IMAGE_TEXT.test(u.href)) return '';
      return u.href;
    } catch { return ''; }
  }

  function isValidProductImage(url, logoUrl, asset) {
    const s = cleanImageUrl(url);
    if (!s) return false;
    if (logoUrl && s === cleanImageUrl(logoUrl)) return false;
    if (asset && asset.width && asset.height) {
      if (asset.width < 120 || asset.height < 120) return false;
      const ratio = asset.width / asset.height;
      if (ratio > 4 || ratio < 0.25) return false;
    }
    return true;
  }

  function parseProductPrice(raw) {
    const n = parsePrice(raw);
    if (n === null || !Number.isFinite(n) || n <= 0 || n > 1000000) return null;
    return Math.round(n * 100) / 100;
  }

  function fetchWithTimeout(url, options, ms) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), ms);
    return fetch(url, Object.assign({}, options, { signal: controller.signal }))
      .finally(() => clearTimeout(timer));
  }

  function makeCandidate() { return { name: null, image: null, price: null, desc: null }; }
  function putCandidate(cand, field, value, score) {
    if (value === null || value === undefined || value === '') return;
    if (!cand[field] || score > cand[field].score) cand[field] = { value, score };
  }
  function mergeCandidates(into, from) {
    for (const k of ['name', 'image', 'price', 'desc']) {
      if (from[k] && (!into[k] || from[k].score > into[k].score)) into[k] = from[k];
    }
  }

  function extractFromJsonLd(raw) {
    const items = Array.isArray(raw) ? raw : [raw];
    for (const item of items) {
      if (!item) continue;
      let obj;
      try { obj = JSON.parse(typeof item === 'string' ? item : JSON.stringify(item)); } catch { continue; }
      const nodes = Array.isArray(obj) ? obj : (obj && Array.isArray(obj['@graph']) ? obj['@graph'] : [obj]);
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue;
        const types = [].concat(node['@type'] || []).map(String);
        if (types.length && !types.some((t) => /product|offer|individualproduct/i.test(t))) continue;
        const name = isValidProductName(node.name) ? cleanTitle(node.name) : '';
        let img = node.image;
        if (Array.isArray(img)) img = img[0];
        if (img && typeof img === 'object') img = img.url || img['@id'] || '';
        img = cleanImageUrl(img);
        const offers = [].concat(node.offers || []);
        let price = null;
        for (const o of offers) {
          if (!o) continue;
          const p = parseProductPrice(o.price !== undefined ? o.price : (o.priceSpecification && o.priceSpecification.value));
          if (p !== null) { price = p; break; }
        }
        const desc = String(node.description || '').trim();
        if (name || img || price !== null || desc) return { name, image: img, price, desc };
      }
    }
    return null;
  }

  function parseProductHtml(html, pageUrl) {
    const cand = makeCandidate();
    if (!html || html.length < 200) return { cand, blocked: false };
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const textOf = (el) => (el ? (el.getAttribute('content') || el.getAttribute('data-price') || el.textContent || '') : '').trim();
    const meta = (sel) => textOf(doc.querySelector(sel));
    const pageTitle = meta('title');
    const blocked = BAD_TITLE_TEXT.test(pageTitle) || BAD_TITLE_TEXT.test(meta('meta[property="og:title"]'));

    // 1) JSON-LD Product (mais confiável: nome, imagem e preço estruturados)
    const ld = Array.from(doc.querySelectorAll('script[type="application/ld+json"]')).map((s) => s.textContent);
    const structured = extractFromJsonLd(ld);
    if (structured) {
      if (structured.name) putCandidate(cand, 'name', structured.name, 4);
      if (structured.image) putCandidate(cand, 'image', structured.image, 4);
      if (structured.price !== null) putCandidate(cand, 'price', structured.price, 4);
      if (structured.desc) putCandidate(cand, 'desc', structured.desc.slice(0, 180), 3);
    }

    // 2) Meta tags (Open Graph / Twitter / itemprop / product)
    if (!blocked) {
      const metaName = cleanTitle(
        meta('meta[property="og:title"]') || meta('meta[name="twitter:title"]') ||
        meta('meta[itemprop="name"]') || textOf(doc.querySelector('h1')) || pageTitle
      );
      if (isValidProductName(metaName, pageUrl)) putCandidate(cand, 'name', metaName, 3);

      const metaImg = cleanImageUrl(
        meta('meta[property="og:image:secure_url"]') || meta('meta[property="og:image"]') ||
        meta('meta[name="twitter:image"]') || meta('meta[itemprop="image"]'), pageUrl
      );
      if (metaImg) putCandidate(cand, 'image', metaImg, 3);

      const metaPrice = parseProductPrice(
        meta('meta[property="product:price:amount"]') || meta('meta[property="og:price:amount"]') ||
        meta('meta[itemprop="price"]') || textOf(doc.querySelector('[itemprop="price"]'))
      );
      if (metaPrice !== null) putCandidate(cand, 'price', metaPrice, 3);

      const metaDesc = meta('meta[property="og:description"]') || meta('meta[name="description"]');
      if (metaDesc && !BAD_TITLE_TEXT.test(metaDesc)) putCandidate(cand, 'desc', metaDesc.slice(0, 180), 1);
      if (!cand.name) {
        const fromUrl = nameFromUrl(pageUrl);
        if (fromUrl && isValidProductName(fromUrl, pageUrl)) putCandidate(cand, 'name', fromUrl, 1);
      }
    }

    // 3) Seletores do DOM (quando as tags não trazem preço/imagem)
    if (!cand.price) {
      const priceSelectors = [
        '[data-price]', '[itemprop="price"]', '#priceblock_ourprice', '#priceblock_dealprice',
        '.product-price', '.product__price', '.price-tag', '.andes-money-amount__fraction',
        '#corePrice_feature_div .a-price .a-offscreen', '.a-price .a-offscreen',
        '.price', '[class*="price-value"]'
      ];
      for (const sel of priceSelectors) {
        const el = doc.querySelector(sel);
        if (!el) continue;
        const p = parseProductPrice(textOf(el));
        if (p !== null) { putCandidate(cand, 'price', p, 2); break; }
      }
    }
    if (!cand.image) {
      const imgSelectors = [
        '#landingImage', '#imgBlkFront', '[data-old-hires]', 'img[itemprop="image"]',
        '.product-image img', '.product__image img', '.product-main__image img', '#main-image img'
      ];
      for (const sel of imgSelectors) {
        const el = doc.querySelector(sel);
        if (!el) continue;
        const u = cleanImageUrl(el.getAttribute('data-old-hires') || el.getAttribute('data-zoom-image') || el.getAttribute('src') || el.getAttribute('data-src'), pageUrl);
        if (u) { putCandidate(cand, 'image', u, 2); break; }
      }
    }
    return { cand, blocked };
  }

  async function extractFromMicrolink(url) {
    const p = new URLSearchParams({ url, prerender: 'true' });
    p.set('data.priceMeta.selector', 'meta[property="product:price:amount"]');
    p.set('data.priceMeta.attr', 'content');
    p.set('data.priceItem.selector', '[itemprop="price"]');
    p.set('data.priceItem.attr', 'content');
    p.set('data.jsonld.selectorAll', 'script[type="application/ld+json"]');
    p.set('data.jsonld.attr', 'text');
    const res = await fetchWithTimeout('https://api.microlink.io/?' + p.toString(), {}, 10000);
    const json = await res.json();
    if (!res.ok || !json || json.status !== 'success' || !json.data) return { cand: makeCandidate(), blocked: true };
    const d = json.data;
    const cand = makeCandidate();
    const blocked = (d.statusCode && d.statusCode >= 400) ||
      BAD_REDIRECT.test(String(d.url || '')) ||
      BAD_TITLE_TEXT.test(String(d.title || '')) ||
      BAD_TITLE_TEXT.test(String(d.description || ''));

    if (!blocked) {
      const logoUrl = d.logo && d.logo.url;
      const imgUrl = d.image && d.image.url;
      if (isValidProductImage(imgUrl, logoUrl, d.image)) putCandidate(cand, 'image', cleanImageUrl(imgUrl), 2);

      const structured = extractFromJsonLd(d.jsonld);
      if (structured) {
        if (structured.name && isValidProductName(structured.name, url)) putCandidate(cand, 'name', structured.name, 4);
        if (structured.image && isValidProductImage(structured.image, logoUrl, null)) putCandidate(cand, 'image', structured.image, 4);
        if (structured.price !== null) putCandidate(cand, 'price', structured.price, 4);
        if (structured.desc) putCandidate(cand, 'desc', structured.desc.slice(0, 180), 2);
      }

      if (isValidProductName(d.title, url)) putCandidate(cand, 'name', cleanTitle(d.title), 2);

      const price = parseProductPrice(d.priceMeta || d.priceItem || (structured && structured.price));
      if (price !== null) putCandidate(cand, 'price', price, 3);

      const desc = String(d.description || '').trim();
      if (desc && !BAD_TITLE_TEXT.test(desc) && !cand.desc) putCandidate(cand, 'desc', desc.slice(0, 180), 1);

      // fallback: deriva nome do slug da URL quando o título é inútil
      if (!cand.name) {
        const fromUrl = nameFromUrl(d.url || url);
        if (fromUrl && isValidProductName(fromUrl, url)) putCandidate(cand, 'name', fromUrl, 1);
      }
    }
    return { cand, blocked };
  }

  async function extractFromJinaHtml(url) {
    const res = await fetchWithTimeout('https://r.jina.ai/' + url, {
      headers: { 'x-return-format': 'html', 'x-no-cache': 'true' }
    }, 11000);
    if (!res.ok) return { cand: makeCandidate(), blocked: false };
    return parseProductHtml(await res.text(), url);
  }

  async function extractFromCorsProxies(url) {
    const proxies = [
      (u) => 'https://api.allorigins.win/raw?url=' + encodeURIComponent(u),
      (u) => 'https://api.codetabs.com/v1/proxy?quest=' + encodeURIComponent(u),
      (u) => 'https://corsproxy.io/?' + encodeURIComponent(u)
    ];
    const results = await Promise.allSettled(
      proxies.map((fn) => fetchWithTimeout(fn(url), {}, 6500).then(async (r) => r.ok ? await r.text() : ''))
    );
    for (const r of results) {
      if (r.status !== 'fulfilled' || !r.value || r.value.length < 200) continue;
      let html = r.value;
      if (html.trim().startsWith('{')) {
        try { html = JSON.parse(html).contents || html; } catch { /* segue como_html */ }
      }
      const parsed = parseProductHtml(html, url);
      if (!parsed.blocked && (parsed.cand.name || parsed.cand.image || parsed.cand.price)) return parsed;
    }
    return { cand: makeCandidate(), blocked: false };
  }

  async function extractFromJinaMarkdown(url) {
    const res = await fetchWithTimeout('https://r.jina.ai/' + url, {}, 11000);
    const text = await res.text();
    const cand = makeCandidate();
    const finalUrl = (text.match(/^Final URL:\s*(.+)$/m) || [])[1] || '';
    const blocked = /Warning: Target URL returned error/i.test(text) ||
      BAD_REDIRECT.test(finalUrl) || BAD_TITLE_TEXT.test(text.slice(0, 600));

    if (!blocked) {
      const titleMatch = text.match(/^Title:\s*(.+)$/m);
      if (titleMatch && isValidProductName(titleMatch[1], url)) putCandidate(cand, 'name', cleanTitle(titleMatch[1]), 1);
      if (!cand.name) {
        const fromUrl = nameFromUrl(url);
        if (fromUrl && isValidProductName(fromUrl, url)) putCandidate(cand, 'name', fromUrl, 1);
      }
      const body = text.split('Markdown Content:')[1] || '';
      const mdImages = body.match(/!\[[^\]]*\]\((https?:\/\/[^)\s]+)\)/g) || [];
      for (const raw of mdImages) {
        const u = cleanImageUrl(raw.replace(/^!\[[^\]]*\]\(/, '').replace(/\)$/, ''));
        if (u) { putCandidate(cand, 'image', u, 1); break; }
      }
    }
    return { cand, blocked };
  }

  function extractMercadoLivreId(url) {
    try {
      const m = String(url).match(/MLB-?(d{6,})/i);
      if (m) return 'MLB' + m[1];
      const u = new URL(url);
      const parts = u.pathname.split('/').filter(Boolean);
      for (const part of parts) {
        const mm = part.match(/^(MLBd{6,})$/i);
        if (mm) return mm[1].toUpperCase();
      }
    } catch {}
    return '';
  }

  async function extractFromMercadoLivre(url) {
    const id = extractMercadoLivreId(url);
    if (!id) return { cand: makeCandidate(), blocked: false };
    const res = await fetchWithTimeout('https://api.mercadolibre.com/items/' + encodeURIComponent(id), {}, 8000);
    if (!res.ok) return { cand: makeCandidate(), blocked: false };
    const item = await res.json();
    const cand = makeCandidate();
    if (item && typeof item === 'object') {
      const name = cleanTitle(item.title || '');
      if (name && isValidProductName(name, url)) putCandidate(cand, 'name', name, 5);
      const price = parseProductPrice(item.price);
      if (price !== null) putCandidate(cand, 'price', price, 5);
      const pics = Array.isArray(item.pictures) ? item.pictures : [];
      const pic = pics.find((p) => p && (p.secure_url || p.url)) || null;
      const img = cleanImageUrl((pic && (pic.secure_url || pic.url)) || item.thumbnail || '', url);
      if (img) putCandidate(cand, 'image', img, 5);
    }
    return { cand, blocked: false };
  }

  async function collectMetadata(url, silent) {
    const merged = makeCandidate();
    let blocked = false;

    // Fonte específica (Mercado Livre API) - rápida e confiável quando aplicável
    const specific = await Promise.allSettled([extractFromMercadoLivre(url)]);
    specific.forEach((r) => {
      if (r.status === 'fulfilled') { mergeCandidates(merged, r.value.cand); blocked = blocked || r.value.blocked; }
    });
    if (merged.name && merged.image && merged.price) return { merged, blocked };

    const first = await Promise.allSettled([extractFromMicrolink(url), extractFromJinaHtml(url)]);
    first.forEach((r) => {
      if (r.status === 'fulfilled') { mergeCandidates(merged, r.value.cand); blocked = blocked || r.value.blocked; }
    });
    if (!(merged.name && merged.image && merged.price)) {
      const extra = await Promise.allSettled([extractFromCorsProxies(url), extractFromJinaMarkdown(url)]);
      extra.forEach((r) => {
        if (r.status === 'fulfilled') { mergeCandidates(merged, r.value.cand); blocked = blocked || r.value.blocked; }
      });
    }
    return { merged, blocked };
  }

  function applyMetadata(merged, silent, blocked, sourceUrl) {
    const filled = [];
    const setField = (key, value) => {
      const el = $(AUTO_FIELD_IDS[key]);
      if (silent ? el.value.trim() : (!el.value.trim() || autoFilled[key])) {
        el.value = value;
        autoFilled[key] = true;
        filled.push(key === 'name' ? 'nome' : key === 'price' ? 'preço' : key === 'image' ? 'imagem' : 'observação');
        if (key === 'image') updateImagePreview(value);
      }
    };

    if (merged.name) setField('name', merged.name.value);
    if (!merged.name && sourceUrl) {
      const fromUrl = nameFromUrl(sourceUrl);
      if (fromUrl && isValidProductName(fromUrl, sourceUrl)) setField('name', fromUrl);
    }
    if (merged.price) setField('price', formatPrice(merged.price.value));
    if (merged.image) setField('image', merged.image.value);
    if (merged.desc) setField('desc', merged.desc.value);

    // Se a loja bloqueou a leitura, limpa dados automáticos antigos (não manuais)
    if (!silent && blocked && filled.length === 0) {
      for (const key of Object.keys(AUTO_FIELD_IDS)) {
        if (autoFilled[key]) {
          $(AUTO_FIELD_IDS[key]).value = '';
          autoFilled[key] = false;
          if (key === 'image') updateImagePreview('');
        }
      }
    }
    return filled;
  }

  async function fetchLinkMetadata(opts) {
    const silent = Boolean(opts && opts.silent && !opts.preventDefault);
    if (_fetchingMeta) {
      if (!silent) toast('A busca já está em andamento. Aguarde alguns segundos...', 'error');
      return;
    }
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
    const label = btn ? btn.querySelector('.btn-fetch-label') : null;
    const original = label ? label.textContent : 'Buscar dados';
    if (btn) { btn.classList.add('is-loading'); btn.disabled = true; }
    if (label) label.textContent = 'Buscando...';
    let spinner = btn ? btn.querySelector('.spinner') : null;
    if (btn && !spinner) {
      spinner = document.createElement('span');
      spinner.className = 'spinner';
      btn.prepend(spinner);
    }

    _fetchingMeta = true;
    try {
      const { merged, blocked } = await collectMetadata(rawUrl, silent);
      const filled = applyMetadata(merged, silent, blocked, rawUrl);
      if (silent) return;

      if (filled.length > 0) {
        const missing = [];
        if (!merged.name && !filled.includes('nome')) missing.push('nome');
        if (!merged.image && !filled.includes('imagem')) missing.push('imagem');
        if (!merged.price && !filled.includes('preço')) missing.push('preço');
        clearFormError();
        if (missing.length) {
          toast('Preenchido: ' + filled.join(', ') + '. ' +
            missing.map((m) => m.charAt(0).toUpperCase() + m.slice(1)).join(' e ') +
            ' não encontrado(s) — confira e complete manualmente.', 'success');
        } else {
          toast('Nome, imagem e preço preenchidos a partir do link. Revise antes de salvar.', 'success');
        }
        return;
      }

      // Último fallback: tenta pelo menos preencher o nome a partir do link
      const fromUrl = nameFromUrl(rawUrl);
      const nameEl = $('productName');
      if (fromUrl && isValidProductName(fromUrl, rawUrl) && nameEl && !nameEl.value.trim()) {
        nameEl.value = fromUrl;
        autoFilled.name = true;
        clearFormError();
        toast('Preenchi o nome pelo link. A loja bloqueou a leitura automática da imagem/preço — complete manualmente ou anexe uma foto.', 'success');
        return;
      }

      if (blocked) {
        const msg = 'A loja bloqueou a leitura automática do link. Preencha nome, preço e imagem manualmente (você pode anexar uma foto).';
        showFormError(msg);
        toast('Não foi possível ler os dados automaticamente. Preencha manualmente.', 'error');
      } else {
        const msg = 'Não encontrei dados automáticos desse link. Preencha nome, preço e imagem manualmente (você pode anexar uma foto).';
        showFormError(msg);
        toast('Não encontrei dados automáticos para este link.', 'error');
      }
    } catch (err) {
      console.warn('Metadata fetch failed:', err);
      if (!silent) {
        const fromUrl = nameFromUrl(rawUrl);
        const nameEl = $('productName');
        if (fromUrl && isValidProductName(fromUrl, rawUrl) && nameEl && !nameEl.value.trim()) {
          nameEl.value = fromUrl;
          autoFilled.name = true;
          clearFormError();
          toast('Preenchi o nome pelo link. Não foi possível ler imagem/preço automaticamente.', 'success');
        } else {
          const msg = err && err.name === 'AbortError'
            ? 'A busca demorou demais. Tente novamente ou preencha manualmente.'
            : 'Não consegui buscar os dados desse link. Você pode preencher manualmente (nome, preço e imagem).';
          showFormError(msg);
        }
      }
    } finally {
      _fetchingMeta = false;
      if (btn) { btn.classList.remove('is-loading'); btn.disabled = false; }
      if (label) label.textContent = original;
      const sp = btn ? btn.querySelector('.spinner') : null;
      if (sp) sp.remove();
    }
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
    if (data.imagem_url) {
      const rawImg = String(data.imagem_url).trim();
      if (/^data:image\//i.test(rawImg)) {
        // imagem anexada localmente (data URL) - aceita como está
        data.imagem_url = rawImg;
      } else {
        const fixed = normalizeUrl(rawImg);
        if (isValidUrl(fixed)) {
          data.imagem_url = fixed;
          $('productImage').value = fixed;
        } else {
          showFormError('A URL da imagem não parece válida.');
          $('productImage').focus();
          return;
        }
      }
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
    $('btnFetchMeta').addEventListener('click', () => fetchLinkMetadata());

    // Campos editados manualmente não são sobrescritos por buscas automáticas
    ['name', 'price', 'image', 'desc'].forEach((key) => {
      $(AUTO_FIELD_IDS[key]).addEventListener('input', () => { autoFilled[key] = false; });
    });

    // Imagem preview
    $('productImage').addEventListener('input', debounce((e) => {
      updateImagePreview(e.target.value.trim());
    }, 400));
    $('btnRemoveImage').addEventListener('click', () => {
      $('productImage').value = '';
      const file = $('productImageFile');
      if (file) file.value = '';
      autoFilled.image = false;
      updateImagePreview('');
    });

    // Upload de imagem local (anexo) -> converte para dataURL e usa como imagem
    const imageFileInput = $('productImageFile');
    if (imageFileInput) {
      imageFileInput.addEventListener('change', async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        if (!file.type || !file.type.startsWith('image/')) {
          toast('Selecione um arquivo de imagem válido.', 'error');
          imageFileInput.value = '';
          return;
        }
        const maxBytes = 1.5 * 1024 * 1024;
        if (file.size > maxBytes) {
          toast('Imagem muito grande (máx. 1,5 MB). Escolha uma menor ou use a URL.', 'error');
          imageFileInput.value = '';
          return;
        }
        try {
          const dataUrl = await readFileAsDataURL(file);
          $('productImage').value = dataUrl;
          autoFilled.image = false;
          updateImagePreview(dataUrl);
          toast('Imagem anexada.', 'success');
        } catch (err) {
          console.error(err);
          toast('Não foi possível ler a imagem anexada.', 'error');
        }
      });
    }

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
