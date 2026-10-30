/* Fluxo — projetos.

   Cada fluxograma é um projeto guardado à parte (texto, dobras, colapsos,
   arranjo, estilo do grafo e traçado das arestas). O hub é a tela inicial:
   uma grade de cartões com a miniatura real de cada fluxo, onde eles são
   criados, buscados, reordenados, duplicados e abertos.

   Este arquivo carrega antes do app.js. Ele só toca nas coisas do app dentro
   de funções, chamadas depois que tudo já existe. */

/* ============================ A. GUARDA ============================ */
const PKEY = 'fluxo.projects';
const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const store = { current: null, list: [] };
let loadingProject = false;   // enquanto abre um projeto, nada é gravado

const project = () => store.list.find((p) => p.id === store.current) || null;
const writeStore = () => localStorage.setItem(PKEY, JSON.stringify(store));

// Toda gravação do app passa por aqui: grava no projeto aberto, e só nele.
function touch(patch) {
  const p = project();
  if (!p || loadingProject) return;
  Object.assign(p, patch);
  if (patch.doc !== undefined && p.auto) p.name = titleOf(p.doc);
  p.updated = Date.now();
  writeStore();
  labelProject();
}

function titleOf(doc) {
  const first = (doc || '').split('\n').find((l) => l.trim() && !/^\s*\/\//.test(l));
  if (!first) return 'Fluxo sem título';
  const { root } = parse(first);
  return root.children[0]?.label || 'Fluxo sem título';
}

function blankProject(name, doc = '') {
  return {
    id: uid(),
    name: name || titleOf(doc),
    auto: !name,                    // enquanto ninguém renomeia, o nome segue o texto
    doc,
    graph: state.graph,
    layout: { ...LAYOUT_DEFAULT },
    edges: {}, notes: {}, collapsed: [], folds: [],
    created: Date.now(), updated: Date.now(),
  };
}

// Versões antigas guardavam um fluxo só, solto no localStorage: ele vira o
// primeiro projeto, com tudo o que tinha.
function migrate() {
  const doc = localStorage.getItem('fluxo.text');
  const p = blankProject(null, doc ?? EXAMPLES.produto);
  p.layout = { ...state.layout };
  p.edges = Object.fromEntries(state.edges);
  p.notes = Object.fromEntries(state.notes);
  p.collapsed = [...state.collapsed];
  p.folds = [...state.folded];
  p.graph = state.graph;
  store.list = [p];
  store.current = p.id;
  writeStore();
}

function readStore() {
  let raw = null;
  try { raw = JSON.parse(localStorage.getItem(PKEY) || 'null'); } catch { /* ignora */ }
  if (!raw || !Array.isArray(raw.list) || !raw.list.length) return false;
  store.list = raw.list.filter((p) => p && p.id);
  store.current = raw.current;
  if (!project()) store.current = store.list[0]?.id || null;
  return store.list.length > 0;
}

/* ============================ B. ABRIR E CRIAR ============================ */
// Carrega um projeto para dentro do estado do app. É o único lugar que troca
// o documento inteiro: por isso limpa o histórico e a seleção junto.
function useProject(p, { draw = true } = {}) {
  if (!p) return;
  loadingProject = true;
  store.current = p.id;
  state.doc = p.doc || '';
  state.collapsed = new Set(p.collapsed || []);
  state.folded = new Set(p.folds || []);
  state.edges = new Map(Object.entries(p.edges || {}));
  state.notes = new Map(Object.entries(p.notes || {}));
  state.layout = { ...LAYOUT_DEFAULT, ...(p.layout || {}) };
  state.selected = null;
  state.hotEdge = null;
  closeNotes();
  state.landing = null;
  state.caretRow = 0;
  history.length = 0;
  $('#undo').disabled = true;
  applyStyle({ graph: p.graph });
  labelArrange();
  labelToggleAll(!(p.collapsed || []).length);
  labelProject();
  viewFromDoc();
  paint();
  loadingProject = false;
  writeStore();
  if (draw) { render(); fit(); }
}

function createProject(name, doc, { open = true, from = null } = {}) {
  const p = blankProject(name, doc);
  store.list.unshift(p);
  writeStore();
  if (open) { useProject(p); showBoard(from); }
  return p;
}

function duplicateProject(p) {
  const copy = { ...p, id: uid(), name: p.name + ' (cópia)', auto: false,
                 created: Date.now(), updated: Date.now(),
                 edges: { ...p.edges }, notes: { ...p.notes }, layout: { ...p.layout },
                 collapsed: [...(p.collapsed || [])], folds: [...(p.folds || [])] };
  store.list.splice(store.list.indexOf(p) + 1, 0, copy);
  writeStore();
  return copy;
}

function deleteProject(p) {
  const i = store.list.indexOf(p);
  if (i < 0) return;
  store.list.splice(i, 1);
  if (store.current === p.id) {
    // o aberto sumiu: assume o vizinho, ou um em branco se não sobrou nenhum
    let next = store.list[Math.min(i, store.list.length - 1)];
    if (!next) { next = blankProject('Fluxo novo', ''); store.list.push(next); }
    useProject(next, { draw: false });
  }
  writeStore();
}

function labelProject() {
  const p = project();
  const el = $('#projName');
  if (el) el.textContent = p ? p.name : 'Fluxos';
}

/* ============================ C. MINIATURA ============================ */
// A miniatura é o grafo de verdade: mesmo parser, mesmo arranjo, só com
// caixas de tamanho fixo. Um fluxo em leque continua parecendo um leque.
function thumbSVG(p, W = 268, H = 132) {
  const keepC = state.collapsed, keepL = state.layout;
  let nodes = [];
  try {
    const { root } = parse(p.doc || '');
    if (!root.children.length) throw 0;
    state.collapsed = new Set(p.collapsed || []);
    state.layout = { ...LAYOUT_DEFAULT, ...(p.layout || {}) };
    (function w(n) {
      n.w = Math.max(20, Math.min(70, 18 + n.label.length * 2.6));
      n.h = 13;
      n.children.forEach(w);
    })(root);
    nodes = layout(root, state.layout.arrange).nodes;
  } catch { nodes = []; }
  finally { state.collapsed = keepC; state.layout = keepL; }

  if (!nodes.length) return '<div class="thumb-empty">fluxo vazio</div>';

  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of nodes) {
    x0 = Math.min(x0, n.x); y0 = Math.min(y0, n.y);
    x1 = Math.max(x1, n.x + n.w); y1 = Math.max(y1, n.y + n.h);
  }
  const pad = 9;
  const k = Math.min((W - pad * 2) / Math.max(1, x1 - x0), (H - pad * 2) / Math.max(1, y1 - y0), 1.15);
  const ox = (W - (x1 - x0) * k) / 2 - x0 * k, oy = (H - (y1 - y0) * k) / 2 - y0 * k;
  const X = (v) => (v * k + ox).toFixed(1), Y = (v) => (v * k + oy).toFixed(1);

  const lines = [], boxes = [];
  for (const n of nodes) {
    const pal = palette(n.branch, n.accent, n.color);
    if (n.parent && n.parent.depth >= 0) {
      const a = n.parent;
      lines.push(`<path d="M${X(a.x + a.w / 2)},${Y(a.y + a.h / 2)} L${X(n.x + n.w / 2)},${Y(n.y + n.h / 2)}" stroke="${pal.edge}" stroke-width="1" fill="none" opacity=".7"/>`);
    }
    const w = n.w * k, h = n.h * k, x = n.x * k + ox, y = n.y * k + oy;
    boxes.push(n.form === 'losango'
      ? `<path d="M${(x + w / 2).toFixed(1)},${y.toFixed(1)} L${(x + w).toFixed(1)},${(y + h / 2).toFixed(1)} L${(x + w / 2).toFixed(1)},${(y + h).toFixed(1)} L${x.toFixed(1)},${(y + h / 2).toFixed(1)} Z" fill="${pal.fill}" stroke="${pal.stroke}" stroke-width=".9"/>`
      : `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(n.form === 'arredondado' ? h / 2 : 2.5).toFixed(1)}" fill="${pal.fill}" stroke="${pal.stroke}" stroke-width=".9"/>`);
  }
  return `<svg viewBox="0 0 ${W} ${H}" width="100%" height="100%" aria-hidden="true">${lines.join('')}${boxes.join('')}</svg>`;
}

/* ============================ D. HUB ============================ */
const hub = () => $('#hub');
let screen = 'hub';
let hubSort = localStorage.getItem('fluxo.hubSort') || 'recentes';
let hubQuery = '';
let dragCard = null;

const motion = () => !REDUCED.matches;
const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

function since(ts) {
  const m = Math.floor((Date.now() - ts) / 60000);
  if (m < 1) return 'agora mesmo';
  if (m < 60) return `há ${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `há ${h} h`;
  const d = Math.floor(h / 24);
  if (d === 1) return 'ontem';
  if (d < 30) return `há ${d} dias`;
  return new Date(ts).toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' });
}

const countNodes = (doc) => parse(doc || '').count;

function visibleProjects() {
  let list = [...store.list];
  if (hubQuery) {
    const q = norm(hubQuery);
    list = list.filter((p) => norm(p.name).includes(q) || norm(p.doc).includes(q));
  }
  if (hubSort === 'recentes') list.sort((a, b) => b.updated - a.updated);
  else if (hubSort === 'nome') list.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  else if (hubSort === 'tamanho') list.sort((a, b) => countNodes(b.doc) - countNodes(a.doc));
  return list;
}

// FLIP: mede antes, deixa mexer, e desliza cada cartão da posição velha para
// a nova. Serve à busca, à ordenação, ao arrastar e ao excluir.
function flip(box, mutate, skip = null) {
  if (!motion()) return mutate();
  const before = new Map([...box.children].map((c) => [c, c.getBoundingClientRect()]));
  mutate();
  for (const c of box.children) {
    const b = before.get(c);
    if (!b || c === skip) continue;
    const a = c.getBoundingClientRect();
    const dx = b.left - a.left, dy = b.top - a.top;
    if (!dx && !dy) continue;
    c.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }],
      { duration: 300, easing: 'cubic-bezier(.2,.9,.25,1)' });
  }
}

function cardHTML(p, i) {
  const n = countNodes(p.doc);
  const open = p.id === store.current;
  return `<article class="card${open ? ' open' : ''}" data-id="${p.id}" tabindex="0" style="--i:${i}"
    aria-label="Abrir ${ESC(p.name)}">
    <div class="card-thumb" data-graph="${ESC(p.graph || 'grafite')}">${thumbSVG(p)}</div>
    <div class="card-body">
      <h3 class="card-name">${ESC(p.name)}</h3>
      <p class="card-meta"><span>${n} ${n === 1 ? 'nó' : 'nós'}</span><i>·</i><span>${since(p.updated)}</span>${open ? '<i>·</i><b>aberto</b>' : ''}</p>
    </div>
    <div class="card-acts">
      <button data-act="rename" title="Renomear">✎</button>
      <button data-act="dup" title="Duplicar">⧉</button>
      <button data-act="txt" title="Baixar o texto">↓</button>
      <button data-act="del" title="Excluir">✕</button>
    </div>
    <span class="card-grip" title="Arraste para reordenar" aria-hidden="true">⠿</span>
  </article>`;
}

function paintHub({ stagger = false } = {}) {
  const grid = $('#hubGrid');
  const list = visibleProjects();
  grid.classList.toggle('stagger', stagger && motion());
  grid.innerHTML = list.map(cardHTML).join('');
  $('#hubEmpty').hidden = list.length > 0;
  $('#hubEmpty').textContent = hubQuery ? 'Nenhum fluxo com esse nome.' : 'Nenhum fluxo ainda.';
  const total = store.list.reduce((a, p) => a + countNodes(p.doc), 0);
  $('#hubCount').textContent = `${store.list.length} ${store.list.length === 1 ? 'fluxo' : 'fluxos'} · ${total} nós no total`;
  $('#hubBack').hidden = !project();
  labelProject();
}

function refreshHub() {
  if (screen !== 'hub') return;
  flip($('#hubGrid'), () => paintHub());
}

/* ---------- troca de tela ---------- */
function showBoard(from) {
  if (screen === 'board') return;
  screen = 'board';
  document.body.dataset.screen = 'board';
  localStorage.setItem('fluxo.screen', 'board');
  closeToast();
  const h = hub();
  const done = () => { h.hidden = true; };
  if (!motion()) return done();

  const r = from?.getBoundingClientRect();
  h.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.03)' }],
    { duration: 240, easing: 'ease-in' }).onfinish = done;

  const main = $('.workspace'), box = main.getBoundingClientRect();
  if (r && r.width) {
    main.animate([
      { transformOrigin: '0 0', transform: `translate(${r.left - box.left}px,${r.top - box.top}px) scale(${r.width / box.width},${r.height / box.height})`, opacity: .25, filter: 'blur(1px)' },
      { transformOrigin: '0 0', transform: 'none', opacity: 1, filter: 'none' },
    ], { duration: 430, easing: 'cubic-bezier(.2,.9,.25,1)' });
  }
  $('.topbar').animate([{ opacity: 0, transform: 'translateY(-100%)' }, { opacity: 1, transform: 'none' }],
    { duration: 320, easing: 'cubic-bezier(.2,.9,.25,1)' });
}

function showHub() {
  if (screen === 'hub') return;
  screen = 'hub';
  document.body.dataset.screen = 'hub';
  localStorage.setItem('fluxo.screen', 'hub');
  commitEdit();
  closePop();
  closeMenu();
  const h = hub();
  h.hidden = false;
  paintHub({ stagger: true });
  if (!motion()) return;

  const card = $(`.card[data-id="${store.current}"]`);
  const r = card?.getBoundingClientRect();
  const main = $('.workspace'), box = main.getBoundingClientRect();
  if (r && r.width) {
    main.animate([
      { transformOrigin: '0 0', transform: 'none', opacity: 1 },
      { transformOrigin: '0 0', transform: `translate(${r.left - box.left}px,${r.top - box.top}px) scale(${r.width / box.width},${r.height / box.height})`, opacity: 0 },
    ], { duration: 300, easing: 'cubic-bezier(.5,0,.75,.3)' });
  }
  h.animate([{ opacity: 0, transform: 'scale(1.02)' }, { opacity: 1, transform: 'none' }],
    { duration: 280, easing: 'cubic-bezier(.2,.9,.25,1)' });
}

/* ---------- aviso com desfazer ---------- */
let toastTimer = null;
function closeToast() {
  clearTimeout(toastTimer);
  const t = $('#hubToast');
  if (!t || t.hidden) return;
  if (!motion()) return void (t.hidden = true);
  t.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(12px)' }],
    { duration: 180, easing: 'ease-in' }).onfinish = () => { t.hidden = true; };
}
function toast(msg, label, fn) {
  const t = $('#hubToast');
  t.innerHTML = `<span>${ESC(msg)}</span>${label ? `<button id="toastAct">${ESC(label)}</button>` : ''}`;
  t.hidden = false;
  if (motion()) t.animate([{ opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'none' }],
    { duration: 220, easing: 'cubic-bezier(.2,.9,.25,1)' });
  if (label) $('#toastAct').onclick = () => { closeToast(); fn(); };
  clearTimeout(toastTimer);
  toastTimer = setTimeout(closeToast, 7000);
}

/* ---------- ações dos cartões ---------- */
function openCard(card) {
  const p = store.list.find((x) => x.id === card.dataset.id);
  if (!p) return;
  if (p.id !== store.current) useProject(p);
  else { render(); fit(); }
  showBoard(card);
}

function renameCard(card, p) {
  const h = card.querySelector('.card-name');
  if (h.querySelector('input')) return;
  const inp = document.createElement('input');
  inp.className = 'name-edit';
  inp.value = p.name;
  h.textContent = '';
  h.appendChild(inp);
  inp.focus();
  inp.select();
  const done = (ok) => {
    if (inp.dataset.done) return;
    inp.dataset.done = '1';
    const v = inp.value.trim();
    if (ok && v && v !== p.name) {
      p.name = v;
      p.auto = false;
      p.updated = Date.now();
      writeStore();
    }
    refreshHub();
  };
  inp.onblur = () => done(true);
  inp.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); done(true); }
    if (e.key === 'Escape') { e.preventDefault(); done(false); }
  };
}

function removeCard(card, p) {
  const i = store.list.indexOf(p);
  const grid = $('#hubGrid');
  const shrink = () => {
    deleteProject(p);
    flip(grid, () => paintHub(), null);
    toast(`"${p.name}" foi excluído.`, 'Desfazer', () => {
      store.list.splice(Math.min(i, store.list.length), 0, p);
      writeStore();
      flip(grid, () => paintHub());
    });
  };
  if (!motion()) return shrink();
  card.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(.86)' }],
    { duration: 180, easing: 'ease-in' }).onfinish = shrink;
}

/* ---------- arrastar para reordenar ---------- */
function startCardDrag(card, ev) {
  const grid = $('#hubGrid');
  if (hubSort !== 'manual') { setSort('manual'); }
  const start = { x: ev.clientX, y: ev.clientY };
  dragCard = grid.querySelector(`.card[data-id="${card.dataset.id}"]`) || card;
  dragCard.classList.add('dragging');
  dragCard.setPointerCapture(ev.pointerId);

  const move = (e) => {
    dragCard.style.transform = `translate(${e.clientX - start.x}px,${e.clientY - start.y}px)`;
    const over = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.card');
    if (!over || over === dragCard || over.parentElement !== grid) return;
    const b = over.getBoundingClientRect();
    const after = e.clientX > b.left + b.width / 2;
    flip(grid, () => grid.insertBefore(dragCard, after ? over.nextSibling : over), dragCard);
  };
  const up = () => {
    dragCard.releasePointerCapture?.(ev.pointerId);
    dragCard.style.transform = '';
    dragCard.classList.remove('dragging');
    dragCard.removeEventListener('pointermove', move);
    dragCard.removeEventListener('pointerup', up);
    dragCard.removeEventListener('pointercancel', up);
    // a ordem da tela vira a ordem guardada
    const order = [...grid.children].map((c) => c.dataset.id);
    store.list.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
    writeStore();
    dragCard = null;
  };
  dragCard.addEventListener('pointermove', move);
  dragCard.addEventListener('pointerup', up);
  dragCard.addEventListener('pointercancel', up);
}

function setSort(v) {
  hubSort = v;
  localStorage.setItem('fluxo.hubSort', v);
  $('#hubSort').value = v;
  refreshHub();
}

/* ---------- modelos ---------- */
const TEMPLATES = [
  { id: '', name: 'Em branco', desc: 'começar do zero' },
  { id: 'produto', name: 'Roadmap de produto', desc: 'descoberta, entrega, métricas' },
  { id: 'onboarding', name: 'Fluxo de onboarding', desc: 'cadastro e primeira ação' },
  { id: 'livro', name: 'Estrutura de livro', desc: 'partes e capítulos' },
  { id: 'incidente', name: 'Runbook de incidente', desc: 'detecção até post-mortem' },
];

function toggleTemplates(force) {
  const box = $('#hubTemplates');
  const show = force !== undefined ? force : box.hidden;
  if (show === !box.hidden) return;
  if (show) {
    box.innerHTML = TEMPLATES.map((t, i) => `
      <button class="tpl" data-tpl="${t.id}" style="--i:${i}">
        <span class="tpl-mini">${t.id ? thumbSVG({ doc: EXAMPLES[t.id] }, 150, 74) : '<div class="thumb-empty">＋</div>'}</span>
        <b>${t.name}</b><em>${t.desc}</em>
      </button>`).join('');
    box.hidden = false;
    if (motion()) box.animate([{ opacity: 0, transform: 'translateY(-8px)' }, { opacity: 1, transform: 'none' }],
      { duration: 260, easing: 'cubic-bezier(.2,.9,.25,1)' });
    box.querySelectorAll('[data-tpl]').forEach((b) => {
      b.onclick = () => {
        const k = b.dataset.tpl;
        toggleTemplates(false);
        createProject(null, k ? EXAMPLES[k] : 'Novo fluxo\n  Primeira ideia\n  Segunda ideia', { from: b });
      };
    });
  } else if (motion()) {
    box.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-8px)' }],
      { duration: 160, easing: 'ease-in' }).onfinish = () => { box.hidden = true; };
  } else box.hidden = true;
  $('#hubNew').classList.toggle('on', show);
}

/* ============================ E. LIGAÇÕES ============================ */
function wireHub() {
  const grid = $('#hubGrid');

  grid.addEventListener('click', (e) => {
    const card = e.target.closest('.card');
    if (!card || e.target.closest('.name-edit')) return;
    const p = store.list.find((x) => x.id === card.dataset.id);
    if (!p) return;
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (!act) return openCard(card);
    e.stopPropagation();
    if (act === 'rename') renameCard(card, p);
    if (act === 'dup') { const c = duplicateProject(p); flip(grid, () => paintHub()); toast(`"${c.name}" criado.`); }
    if (act === 'txt') download(new Blob([p.doc], { type: 'text/plain' }), `${p.name.replace(/[^\w-]+/g, '-').toLowerCase() || 'fluxo'}.txt`);
    if (act === 'del') removeCard(card, p);
  });

  grid.addEventListener('dblclick', (e) => {
    const card = e.target.closest('.card');
    if (card && e.target.closest('.card-name')) {
      e.stopPropagation();
      renameCard(card, store.list.find((x) => x.id === card.dataset.id));
    }
  });

  grid.addEventListener('keydown', (e) => {
    const card = e.target.closest?.('.card');
    if (!card || e.target.closest('.name-edit')) return;
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCard(card); }
    if (e.key === 'F2') { e.preventDefault(); renameCard(card, store.list.find((x) => x.id === card.dataset.id)); }
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (dir) {
      e.preventDefault();
      const all = [...grid.children];
      all[all.indexOf(card) + dir]?.focus();
    }
  });

  grid.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.card-grip');
    if (grip) { e.preventDefault(); startCardDrag(grip.closest('.card'), e); }
  });

  $('#hubNew').onclick = () => toggleTemplates();
  // o mesmo seletor da barra, ancorado no botão do hub
  $('#hubTheme').onclick = () => togglePop('style-ui', $('#hubTheme'), () => openPicker('ui', $('#hubTheme')));
  $('#hubBack').onclick = () => showBoard($(`.card[data-id="${store.current}"]`));
  $('#hubSort').onchange = (e) => setSort(e.target.value);
  $('#hubSearch').addEventListener('input', (e) => { hubQuery = e.target.value; refreshHub(); });
  const back = () => (screen === 'hub' ? showBoard($(`.card[data-id="${store.current}"]`)) : showHub());
  $('#hubBtn').onclick = back;
  $('#brandHome').onclick = () => showHub();   // a marca só vai, nunca volta

  window.addEventListener('keydown', (e) => {
    if (screen !== 'hub') return;
    const typing = /^(INPUT|TEXTAREA)$/.test(e.target.tagName);
    if (e.key === 'Escape') {
      if (pop) return;                     // um seletor aberto fecha primeiro
      if (!$('#hubTemplates').hidden) return toggleTemplates(false);
      if (hubQuery) { hubQuery = ''; $('#hubSearch').value = ''; return refreshHub(); }
      if (project()) showBoard($(`.card[data-id="${store.current}"]`));
    }
    if (!typing && (e.key === '/' || (e.key === 'n' && !e.metaKey && !e.ctrlKey))) {
      e.preventDefault();
      if (e.key === '/') $('#hubSearch').focus();
      else toggleTemplates();
    }
  }, true);
}

/* ============================ F. BOOT ============================ */
// Chamado pelo app.js depois que tudo está definido.
function bootProjects() {
  if (!readStore()) migrate();
  $('#hubSort').value = hubSort;
  wireHub();
  const p = project();
  useProject(p, { draw: false });
  const wantBoard = localStorage.getItem('fluxo.screen') === 'board';
  document.body.dataset.screen = screen = wantBoard ? 'board' : 'hub';
  hub().hidden = wantBoard;
  if (!wantBoard) paintHub({ stagger: true });
  render();
  fit();
}
