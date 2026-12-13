/* Fluxo — grafos e workflows a partir de texto indentado.
   Sem dependências: parser -> layout (árvore arrumada) -> SVG animado.
   O grafo é editável: o que você faz nos nós reescreve o texto, e vice-versa. */

const $ = (s) => document.querySelector(s);
const ESC = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const SVGNS = 'http://www.w3.org/2000/svg';

const input     = $('#input');
const highlight = $('#highlight');
const gutter    = $('#gutter');
const svg       = $('#svg');
const stage     = $('#stage');
const statsEl   = $('#stats');
const emptyEl   = $('#empty');

const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');

// arranjo: como os nós se distribuem e como as arestas os ligam. Fica separado
// do estilo — um é a forma do desenho, o outro é a pele dele.
const LAYOUT_DEFAULT = {
  arrange: 'v',
  edge: 'auto', dash: 'solida', arrow: 'nenhuma', width: 'media',
  gapCross: 22, gapMain: 62,
};

function loadLayout() {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem('fluxo.layout') || '{}'); } catch { /* ignora */ }
  // antes disso só existia a orientação, guardada sozinha
  const old = localStorage.getItem('fluxo.orient');
  const L = { ...LAYOUT_DEFAULT, ...(old ? { arrange: old } : {}), ...saved };
  // a ponta da seta já foi um liga/desliga; agora é o tipo da ponta
  if (saved.arrows && !saved.arrow) L.arrow = 'seta';
  delete L.arrows;
  return L;
}

// Cada aresta pode ter o seu próprio traçado, guardado pelo caminho do filho
// (o mesmo endereço das dobras: sobrevive a renomear, não a reordenar).
function loadEdges() {
  try { return new Map(Object.entries(JSON.parse(localStorage.getItem('fluxo.edges') || '{}'))); }
  catch { return new Map(); }
}
const saveEdges = () => touch({ edges: Object.fromEntries(state.edges) });

const state = {
  layout: loadLayout(),
  edges: loadEdges(),   // caminho do filho -> { edge, dash, arrow, width } parciais
  ui: 'grafite', graph: 'grafite',
  scale: 1, tx: 0, ty: 0,
  collapsed: new Set(JSON.parse(localStorage.getItem('fluxo.collapsed') || '[]')),
  folded: new Set(JSON.parse(localStorage.getItem('fluxo.folds') || '[]')),
  doc: '', folds: [], rows: [],
  selected: null,
  nodes: [], bounds: null,
  drag: null, editing: null, pendingEdit: null,
  notes: new Map(),   // #id do nó -> texto em Markdown
  noteId: null,       // nó com o painel de texto aberto
  noteMode: 'write',
  hotEdge: null,   // aresta com o painel aberto
  landing: null,   // linha que acabou de ser solta, para o pouso piscar
  wantFollow: false,
};

/* ============================ 1. PARSER ============================ */
// A indentação define a hierarquia. Tab conta como 4 colunas.
function indentOf(line) {
  let n = 0;
  for (const ch of line) {
    if (ch === ' ') n += 1;
    else if (ch === '\t') n += 4 - (n % 4);
    else break;
  }
  return n;
}

function parse(text) {
  const root = { id: '__root', label: '', children: [], depth: -1, line: -1, key: '', path: '' };
  const stack = [{ indent: -1, node: root }];
  const byId = new Map();
  const pendingRefs = [];
  let count = 0;

  text.split('\n').forEach((raw, line) => {
    if (!raw.trim() || /^\s*\/\//.test(raw)) return;

    const indent = indentOf(raw);
    while (stack.length > 1 && stack[stack.length - 1].indent >= indent) stack.pop();
    const parent = stack[stack.length - 1].node;

    let s = raw.trim().replace(/^[-*+•]\s+/, '');

    let shape = 'rect', status = null, accent = false;
    if (/^\?\s*/.test(s))               { shape = 'diamond'; s = s.replace(/^\?\s*/, ''); }
    else if (/^>\s*/.test(s))           { shape = 'round';   s = s.replace(/^>\s*/, ''); }
    if (/^\(\s*\)\s*/.test(s))          { status = 'todo';   s = s.replace(/^\(\s*\)\s*/, ''); }
    else if (/^\((x|X|✓)\)\s*/.test(s)) { status = 'done';   s = s.replace(/^\((x|X|✓)\)\s*/, ''); }
    if (/^!\s*/.test(s))                { accent = true;     s = s.replace(/^!\s*/, ''); }

    let note = null;
    const noteAt = s.indexOf('::');
    if (noteAt >= 0) { note = s.slice(noteAt + 2).trim() || null; s = s.slice(0, noteAt); }

    let id = null;
    s = s.replace(/#([\w-]+)/g, (_, v) => { id = v; return ''; });

    const refs = [];
    s = s.replace(/@([\w-]+)/g, (_, v) => { refs.push(v); return ''; });

    // ~token: sobrepõe a cor ou a forma que sairiam automaticamente
    let color = null, formMod = null;
    s = s.replace(/~([\wáâãéêíóôõúç-]+)/gi, (_, v) => {
      const t = v.toLowerCase();
      if (t in COLORS) color = t;
      else if (FORMS.includes(t)) formMod = t;
      return '';
    });

    const label = s.trim().replace(/\s+/g, ' ') || '(sem título)';
    const idx = parent.children.length;
    const node = {
      id: id || `n${count}`, hasId: !!id, label, note, shape, status, accent, refs,
      color, formMod,
      form: formMod || (shape === 'diamond' ? 'losango' : shape === 'round' ? 'arredondado' : 'retangulo'),
      line, depth: parent.depth + 1, children: [], parent,
      path: `${parent.path}/${idx}`,
      key: `${parent.key}/${idx}:${label.slice(0, 24)}`,
    };
    count++;

    parent.children.push(node);
    if (id && !byId.has(id)) byId.set(id, node);
    if (refs.length) pendingRefs.push(node);
    stack.push({ indent, node });
  });

  const crossLinks = [];
  for (const n of pendingRefs)
    for (const r of n.refs)
      if (byId.has(r) && byId.get(r) !== n) crossLinks.push({ from: n, to: byId.get(r) });

  return { root, crossLinks, count };
}

/* ============================ 2. MEDIDAS ============================ */
const PAD_X = 14, PAD_Y = 11, LH = 18, NOTE_LH = 15, MAX_W = 190, MIN_W = 84;
const measureCtx = document.createElement('canvas').getContext('2d');

function wrap(text, font, maxWidth) {
  measureCtx.font = font;
  const lines = [];
  let cur = '';
  for (const w of text.split(' ')) {
    const t = cur ? cur + ' ' + w : w;
    if (measureCtx.measureText(t).width > maxWidth && cur) { lines.push(cur); cur = w; }
    else cur = t;
  }
  if (cur) lines.push(cur);
  return lines.map((l) => ({ text: l, w: measureCtx.measureText(l).width }));
}

function measure(node) {
  const font = nodeFont(node.depth === 0);
  node.lines = wrap(node.label, font, MAX_W);
  let w = Math.max(...node.lines.map((l) => l.w), 0);
  node.noteLines = null;
  if (node.note) {
    node.noteLines = wrap(node.note, `400 11.5px ${TH.font}`, MAX_W);
    w = Math.max(w, ...node.noteLines.map((l) => l.w));
  }
  node.w = Math.max(MIN_W, Math.round(w + PAD_X * 2 + (node.status ? 18 : 0)));
  node.h = Math.round(PAD_Y * 2 + node.lines.length * LH + (node.noteLines ? node.noteLines.length * NOTE_LH + 3 : 0));
  if (node.form === 'losango') { node.w += 26; node.h += 12; }
  else if (node.form === 'hexagono') { node.w += 30; }
  node.children.forEach(measure);
}

/* ============================ 3. LAYOUT ============================ */
// Quatro arranjos sobre a mesma árvore. Todos terminam devolvendo os nós com
// x/y absolutos; quem desenha não precisa saber qual deles rodou.

function isCollapsed(n) { return state.collapsed.has(n.key) && n.children.length > 0; }
const saveCollapsed = () => touch({ collapsed: [...state.collapsed] });
function kids(n) { return isCollapsed(n) ? [] : n.children; }

const flatTree = (root) => { const out = []; (function w(n) { if (n.depth >= 0) out.push(n); kids(n).forEach(w); })(root); return out; };

// cor: cada raiz e cada ramo de primeiro nível ganham um matiz próprio
function tint(root) {
  let seed = 0;
  (function w(n) {
    for (const k of kids(n)) { k.branch = k.depth <= 1 ? seed++ : n.branch; w(k); }
  })(root);
}

// --- árvore arrumada, em duas passadas: mede o vão de cada subárvore, depois
// centra cada nó sobre os filhos. Serve aos arranjos em árvore e ao mapa duplo.
function spanOf(n, cross, gap) {
  const ch = kids(n);
  if (!ch.length) return (n.span = n.depth < 0 ? 0 : cross(n));
  const inner = ch.map((c) => spanOf(c, cross, gap)).reduce((a, b) => a + b, 0) + gap * (ch.length - 1);
  return (n.span = Math.max(n.depth < 0 ? 0 : cross(n), inner));
}

function placeSpan(n, start, gap) {
  n.crossPos = start + n.span / 2;
  const ch = kids(n);
  if (!ch.length) return;
  const inner = ch.reduce((a, c) => a + c.span, 0) + gap * (ch.length - 1);
  let c = start + (n.span - inner) / 2;
  for (const k of ch) { placeSpan(k, c, gap); c += k.span + gap; }
}

// largura (ou altura) da faixa de cada nível
function bandsOf(flat, main) {
  const rows = [];
  for (const n of flat) rows[n.depth] = Math.max(rows[n.depth] || 0, main(n));
  return rows;
}

/* --- 3.1 árvore: de cima para baixo (v) ou da esquerda para a direita (h) --- */
function layoutTree(root, vertical) {
  const { gapCross: GC, gapMain: GM } = state.layout;
  const cross = (n) => (vertical ? n.w : n.h);
  const main  = (n) => (vertical ? n.h : n.w);

  spanOf(root, cross, GC);
  placeSpan(root, 0, GC);

  const flat = flatTree(root);
  const rows = bandsOf(flat, main);
  const offset = [];
  let acc = 0;
  rows.forEach((h, d) => { offset[d] = acc; acc += h + GM; });

  for (const n of flat) {
    const m = offset[n.depth] + (rows[n.depth] - main(n)) / 2;
    n.side = vertical ? 0 : 1;
    if (vertical) { n.x = n.crossPos - n.w / 2; n.y = m; }
    else          { n.y = n.crossPos - n.h / 2; n.x = m; }
  }
  return flat;
}

/* --- 3.2 mapa duplo: cada raiz é um centro e seus ramos se dividem entre os
   dois lados. A divisão é por metade da contagem, não por peso: assim entrar
   um ramo novo só empurra a fronteira em um, em vez de reembaralhar tudo. --- */
function layoutMind(root) {
  const { gapCross: GC, gapMain: GM } = state.layout;
  const cross = (n) => n.h, main = (n) => n.w;
  const markSide = (n, s) => { n.side = s; for (const k of kids(n)) markSide(k, s); };

  spanOf(root, cross, GC);
  const roots = kids(root);
  const total = (g) => g.reduce((a, c) => a + c.span, 0) + GC * Math.max(0, g.length - 1);

  let y = 0;
  for (const r of roots) {
    const ch = kids(r);
    const cut = Math.ceil(ch.length / 2);
    const right = ch.slice(0, cut), left = ch.slice(cut);
    const sR = total(right), sL = total(left);
    r.span = Math.max(cross(r), sR, sL);
    r.crossPos = y + r.span / 2;
    r.side = 0;

    let yr = r.crossPos - sR / 2;
    for (const c of right) { placeSpan(c, yr, GC); markSide(c, 1); yr += c.span + GC; }
    let yl = r.crossPos - sL / 2;
    for (const c of left)  { placeSpan(c, yl, GC); markSide(c, -1); yl += c.span + GC; }
    y += r.span + GC;
  }

  const flat = flatTree(root);
  const rows = bandsOf(flat, main);
  // distância do eixo central até o começo da faixa de cada nível
  const off = [];
  let acc = (rows[0] || 0) / 2 + GM;
  for (let d = 1; d < rows.length; d++) { off[d] = acc; acc += rows[d] + GM; }

  for (const n of flat) {
    n.y = n.crossPos - n.h / 2;
    const pad = (rows[n.depth] - main(n)) / 2;
    if (n.depth === 0)   n.x = -n.w / 2;
    else if (n.side > 0) n.x = off[n.depth] + pad;
    else                 n.x = -off[n.depth] - pad - n.w;
  }
  return flat;
}

/* --- 3.3 radial: anéis concêntricos, com a fatia angular de cada nó
   proporcional ao que ele e os filhos dele precisam --- */
function layoutRadial(root) {
  const { gapMain: GM, gapCross: GC } = state.layout;

  const flat = flatTree(root);
  if (!flat.length) return flat;

  // Um nó é uma caixa de pé, não um tijolinho colado ao anel: o quanto ele
  // ocupa *ao longo* do anel depende de onde ele está. Em cima, o que atravessa
  // o caminho é a largura do rótulo; na lateral, a altura. Medir isso é o que
  // separa os nós de verdade — a conta antiga só olhava a altura, e por isso os
  // rótulos largos do topo e da base se atropelavam.
  const across = (n, a) => Math.abs(n.w * Math.sin(a)) + Math.abs(n.h * Math.cos(a));
  const along  = (n, a) => Math.abs(n.w * Math.cos(a)) + Math.abs(n.h * Math.sin(a));
  const reach  = (n) => Math.hypot(n.w, n.h) / 2;      // raio do círculo que contém a caixa

  // vizinhos de anel se afastam pela corda, não pelo arco: é ela que diz qual
  // ângulo uma distância exige, e qual raio um ângulo exige
  const arcFor = (d, r) => (r > 0 ? 2 * Math.asin(Math.min(1, d / (2 * r))) : Math.PI * 2);

  const single = kids(root).length === 1;   // uma raiz sozinha fica no centro
  const deep = flat.reduce((m, n) => Math.max(m, n.depth), 0);
  const level = [];
  for (const n of flat) (level[n.depth] = level[n.depth] || []).push(n);

  // reparte a volta entre os filhos segundo um peso, guardando a fatia de cada um
  const spread = (weight) => (function walk(n, a0, a1) {
    n.a0 = a0; n.a1 = a1;
    n.angle = (a0 + a1) / 2;
    const ch = kids(n);
    if (!ch.length) return;
    const w = ch.map((c) => Math.max(weight(c), 1e-6));
    const sum = w.reduce((a, b) => a + b, 0);
    let a = a0;
    ch.forEach((c, i) => { const s = (a1 - a0) * (w[i] / sum); walk(c, a, a + s); a += s; });
  })(root, -Math.PI / 2, Math.PI * 1.5);

  /* A palavra final é do desenho, não da fórmula. Toda conta de anel decompõe o
     nó em "ao longo" e "através", e essa aproximação erra quando os ângulos
     entre vizinhos são grandes. Então quem decide se um anel pode parar de
     crescer são as caixas mesmo, comparadas duas a duas. É isso que permite
     apertar os anéis: sem esta conferência, a única saída segura seria afastar
     todo mundo pela diagonal da caixa mais larga do nível — e era daí que vinham
     as arestas compridas. */
  const bx = (n) => Math.cos(n.angle) * n.r - n.w / 2;
  const by = (n) => Math.sin(n.angle) * n.r - n.h / 2;
  const clash = (a, b) => Math.min(bx(a) + a.w, bx(b) + b.w) - Math.max(bx(a), bx(b)) > -GC
                       && Math.min(by(a) + a.h, by(b) + b.h) - Math.max(by(a), by(b)) > -GC;
  // Num anel ordenado por ângulo, um nó só pode esbarrar em quem está por perto
  // na volta: olhar os doze vizinhos seguintes basta e evita comparar todo mundo
  // com todo mundo, que é o que faria o desenho engasgar em grafos grandes.
  const selfClash = (A) => {
    const W = Math.min(A.length - 1, 12);
    for (let i = 0; i < A.length; i++)
      for (let k = 1; k <= W; k++) if (clash(A[i], A[(i + k) % A.length])) return true;
    return false;
  };
  const hits = (A, B) => {
    for (const a of A) for (const b of B) {
      const d = a.r * a.r + b.r * b.r - 2 * a.r * b.r * Math.cos(a.angle - b.angle);
      const t = reach(a) + reach(b);
      if (d <= t * t && clash(a, b)) return true;      // longe demais nem vira conta de caixa
    }
    return false;
  };

  /* Um anel pode ter mais de uma pista. Intercalando os vizinhos — um para
     dentro, o outro para fora — cada nó só precisa de espaço em relação ao
     segundo vizinho, não ao primeiro: o ângulo necessário cai pela metade, e o
     anel não precisa fugir para longe. */
  const park = (lvl, L, base, step) => lvl.forEach((n, i) => { n.lane = i % L; n.r = base + n.lane * step; });

  // conta barata de anel, para as voltas em que só o ângulo está sendo acertado:
  // cada nó precisa caber na fatia que recebeu, e os níveis se empilham pela
  // diagonal da caixa — cauteloso, mas serve de estimativa
  const roughRing = (lvl, floor) => {
    let r = floor;
    for (const n of lvl) {
      const room = 2 * Math.sin(Math.min(n.a1 - n.a0, Math.PI) / 2);
      if (room > 1e-6) r = Math.max(r, (across(n, n.angle) + GC) / room);
    }
    lvl.forEach((n) => { n.lane = 0; n.r = r; });
    return r;
  };

  // encaixa um anel: escolhe as pistas e o menor raio que não encosta em nada.
  // Nenhuma fórmula decide isso — a busca dobra o raio até caber e depois
  // aperta por bisseção, então o anel para exatamente onde a geometria permite,
  // e não onde a conta mais cautelosa mandaria.
  const fitRing = (lvl, floor, done, thick, beyond) => {
    lvl.sort((a, b) => a.angle - b.angle);
    const step = thick + GC;
    const far = lvl.reduce((m, n) => Math.max(m, reach(n)), 0);
    let best = null;

    // quantas pistas? Vai somando enquanto uma a mais aproximar o anel do
    // centro; o ganho seca sozinho, porque cada pista nova custa a espessura de
    // um nó para fora
    for (let L = 1; L <= 5; L++) {
      if (L > 1 && lvl.length < L * 2) break;
      const fits = (r) => {
        park(lvl, L, r, step);
        if (selfClash(lvl)) return false;
        // só quem alcança este anel precisa ser conferido
        return !hits(lvl, done.filter((p) => p.r + reach(p) >= r - far));
      };
      let lo = Math.max(floor, 1), hi = lo, g = 0;
      while (!fits(hi) && g++ < 40) { lo = hi; hi *= 1.5; }
      if (g) for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; if (fits(m)) hi = m; else lo = m; }
      // O que encurta a aresta é o raio *médio* do anel — é dele que sai o
      // comprimento típico da ligação com o nível de dentro. Mas uma pista a
      // mais engorda o anel, e todo mundo que vem depois é empurrado junto:
      // por isso o preço de cada opção pesa os dois, na proporção de quantos
      // nós sentem cada efeito. Sem essa segunda metade, um anel do meio se
      // aproxima do centro e joga os netos para longe.
      const outer = hi + (L - 1) * step, mid = hi + (L - 1) * step / 2;
      const cost = mid * lvl.length + outer * beyond;
      if (best && cost >= best.cost * .95) break;
      best = { L, base: hi, step, outer, cost };
    }
    park(lvl, best.L, best.base, best.step);
    return best.outer;
  };

  // os anéis, de dentro para fora
  const rings = (exact) => {
    const done = [];
    let prev = 0, prevThick = 0;
    for (let d = 0; d <= deep; d++) {
      const lvl = level[d];
      const thick = lvl.reduce((m, n) => Math.max(m, along(n, n.angle)), 0);
      if (d === 0 && single) {
        lvl[0].r = 0; lvl[0].lane = 0;
        done.push(lvl[0]); prevThick = thick;
        continue;
      }
      // sem a conferência caixa a caixa, o caminho barato precisa de folga: a
      // diagonal da caixa mais larga do nível é a única separação sempre segura
      const big = exact ? 0 : lvl.reduce((m, n) => Math.max(m, reach(n)), 0);
      const floor = prev + (prev ? (prevThick + thick) / 2 + GM * .8 : thick / 2 + GC) + big;
      const beyond = flat.length - done.length - lvl.length;   // quem ainda vem por fora
      prev = exact ? fitRing(lvl, floor, done, thick, beyond) : roughRing(lvl, floor);
      prevThick = thick;
      for (const n of lvl) done.push(n);
    }
  };

  /* Os anéis deixam todo mundo de um nível no mesmo raio, e esse raio é o que o
     pior pedaço da volta exigiu: um nó fino no alto paga o preço do rótulo
     largo que estava do outro lado. Terminado o encaixe, cada nó desce sozinho
     em direção ao pai até encostar em alguém — a configuração é conferida a
     cada passo, então ela nunca piora nem deixa de ser válida. É o que enfia os
     nós uns entre os outros de verdade: quem cabe entre dois vizinhos do anel
     de dentro vai para lá, e a aresta encurta. */
  const dAng = (a, b) => { const d = Math.abs(a - b) % (Math.PI * 2); return d > Math.PI ? Math.PI * 2 - d : d; };
  const settle = () => {
    const order = [...flat].sort((a, b) => a.depth - b.depth || a.r - b.r);
    // um índice por ângulo, para não varrer o grafo inteiro a cada descida
    const byAng = [...flat].sort((a, b) => a.angle - b.angle);
    const angs = byAng.map((n) => n.angle);
    const most = flat.reduce((m, n) => Math.max(m, reach(n)), 0);
    const lower = (x) => { let lo = 0, hi = angs.length; while (lo < hi) { const m = (lo + hi) >> 1; if (angs[m] < x) lo = m + 1; else hi = m; } return lo; };

    for (const n of order) {
      if (n.parent.depth < 0) continue;                 // o primeiro anel fica onde está
      const floor = n.parent.r + (along(n.parent, n.parent.angle) + along(n, n.angle)) / 2 + GM * .5;
      if (n.r <= floor + 1) continue;
      /* Quem pode atrapalhar: dois nós a raios r1 e r2 nunca chegam a menos de
         min(r1,r2)·sen Δ um do outro, então basta olhar quem está dentro dessa
         janela — medida no raio mais fundo que a descida pode alcançar, senão a
         janela mente, e com a folga somada, porque é com folga que as caixas se
         conferem. Perto do centro ela se abre de vez: ali ângulo nenhum garante
         distância. */
      const span = (m) => (reach(n) + reach(m) + GC * 2) / Math.max(1, Math.min(floor, m.r));
      const wide = Math.min(1, (reach(n) + most + GC * 2) / Math.max(1, floor));
      let near;
      if (wide >= 1) near = flat;
      else {
        const W = Math.asin(wide) + .02;
        near = [];
        for (let k = lower(n.angle - W); k < angs.length && angs[k] <= n.angle + W; k++) near.push(byAng[k]);
        // a volta é fechada: o que sobra de um lado reaparece do outro
        if (n.angle - W < angs[0]) for (let k = lower(n.angle - W + Math.PI * 2); k < angs.length; k++) near.push(byAng[k]);
        if (n.angle + W > angs[angs.length - 1]) for (let k = 0; k < angs.length && angs[k] <= n.angle + W - Math.PI * 2; k++) near.push(byAng[k]);
      }
      near = near.filter((m) => {
        if (m === n || m.parent === n || m.depth < 0) return false;
        const t = span(m);
        return t >= 1 || dAng(m.angle, n.angle) <= Math.asin(t) + .02;
      });
      const free = (r) => { const s = n.r; n.r = r; const bad = near.some((m) => clash(m, n)); n.r = s; return !bad; };
      let lo = floor, hi = n.r;
      if (free(lo)) { n.r = lo; continue; }
      for (let i = 0; i < 10; i++) { const m = (lo + hi) / 2; if (free(m)) hi = m; else lo = m; }
      n.r = hi;
    }
  };

  /* Quanto ângulo um ramo pede: o que o próprio nó precisa no raio em que está,
     ou o que a soma dos filhos precisa — o que for maior. Repartir por isso, e
     não por número de folhas, é o que impede um único rótulo comprido de
     empurrar o anel inteiro para longe só para caber numa fatia estreita. */
  const claim = () => (function walk(n) {
    const inner = kids(n).reduce((a, c) => a + walk(c), 0);
    const own = n.depth < 0 ? 0 : arcFor(across(n, n.angle) + GC, n.r || 0);
    return (n.claim = Math.max(own, inner));
  })(root);

  // o começo é a repartição por folhas; daí ângulo e raio se acertam em poucas voltas
  (function leaves(n) {
    const ch = kids(n);
    return (n.leaves = ch.length ? ch.reduce((a, c) => a + leaves(c), 0) : 1);
  })(root);
  /* Quatro finais possíveis: o cauteloso das voltas de ajuste, o exato, o exato
     com os ângulos reajustados ao raio novo, e o melhor dos três depois da
     descida. Nenhum dos primeiros ganha sempre — o que aperta um anel às vezes
     empurra os netos — então todos são medidos pelo comprimento total das
     arestas, que é o que se quer curto, e fica o melhor. Um candidato só
     concorre se as caixas realmente não se tocarem. */
  const wire = (n) => Math.hypot(Math.cos(n.angle) * n.r - Math.cos(n.parent.angle) * n.parent.r,
                                 Math.sin(n.angle) * n.r - Math.sin(n.parent.angle) * n.parent.r);
  // soma das arestas, mais o tamanho do desenho para desempatar (num grafo sem
  // aresta nenhuma — só raízes soltas — é ele quem decide)
  const wires = () => flat.reduce((t, n) => t + (n.parent.depth >= 0 ? wire(n) : 0), 0)
                    + flat.reduce((m, n) => Math.max(m, n.r + reach(n)), 0);
  const clean = () => {
    for (let d = 0; d <= deep; d++) {
      level[d].sort((a, b) => a.angle - b.angle);
      if (selfClash(level[d])) return false;
      for (let e = 0; e < d; e++) if (hits(level[d], level[e])) return false;
    }
    return true;
  };
  let win = null;
  const judge = () => {
    if (!clean()) return;
    const t = wires();
    if (!win || t < win.t) win = { t, at: flat.map((n) => [n.r, n.angle, n.lane]) };
  };

  spread((c) => c.leaves);
  rings(false);
  for (let i = 0; i < 5; i++) { claim(); spread((c) => c.claim); rings(false); }
  judge();
  rings(true);                       // agora sim, o raio que a geometria permite
  judge();
  claim(); spread((c) => c.claim); rings(true);
  judge();
  // a descida parte do melhor arranjo de anéis: ela só encurta o que já é válido
  if (win) flat.forEach((n, i) => { [n.r, n.angle, n.lane] = win.at[i]; });
  settle();
  judge();
  if (win) flat.forEach((n, i) => { [n.r, n.angle, n.lane] = win.at[i]; });

  for (const n of flat) {
    n.x = bx(n);
    n.y = by(n);
    n.side = Math.cos(n.angle) >= 0 ? 1 : -1;
  }
  return flat;
}

function layout(root, arrange) {
  const flat = arrange === 'mind'   ? layoutMind(root)
             : arrange === 'radial' ? layoutRadial(root)
             : layoutTree(root, arrange === 'v');
  tint(root);
  return { nodes: flat };
}

// para onde sai a aresta de um nó: decide o lado do botão de colapsar e a
// direção da ponta da seta
function outDir(n) {
  if (mode === 'v') return 'down';
  return n.side < 0 ? 'left' : 'right';
}

/* ============================ 4. CORES E TEMA ============================ */
// O estilo mora no CSS (styles/<id>.css) e é lido daqui: assim um tema novo é
// um arquivo de tokens, sem uma linha de JavaScript.
const COLORS = { azul: 222, roxo: 268, rosa: 330, vermelho: 12, laranja: 32, verde: 158, ciano: 190, lima: 96, cinza: 228 };
const FORMS = ['retangulo', 'arredondado', 'losango', 'hexagono'];

// Dois eixos independentes: a página em que se trabalha e o desenho que se
// exporta. Mesmos nomes nos dois lados, porque combiná-los é o ponto —
// Nanquim no grafo com Grafite na página é uma escolha legítima.
const UI_THEMES = [
  { id: 'grafite',   name: 'Grafite',   desc: 'escuro e neutro' },
  { id: 'papel',     name: 'Papel',     desc: 'claro e sóbrio' },
  { id: 'blueprint', name: 'Blueprint', desc: 'azul de cianotipia' },
  { id: 'nanquim',   name: 'Nanquim',   desc: 'papel de algodão' },
  { id: 'neon',      name: 'Neon',      desc: 'quase preto, roxo' },
  { id: 'botanico',  name: 'Botânico',  desc: 'claro e terroso' },
  { id: 'manga',     name: 'Mangá',     desc: 'preto e branco, alto contraste' },
  { id: 'sumie',     name: 'Sumi-ê',    desc: 'washi, tinta e carimbo' },
  { id: 'pergaminho', name: 'Pergaminho', desc: 'papel medieval desgastado' },
];
const GRAPH_THEMES = [
  { id: 'grafite',   name: 'Grafite',   desc: 'nós escuros, traço claro' },
  { id: 'papel',     name: 'Papel',     desc: 'o que melhor imprime' },
  { id: 'blueprint', name: 'Blueprint', desc: 'mono, canto vivo, cotovelos' },
  { id: 'nanquim',   name: 'Nanquim',   desc: 'tinta e serifa, quase sem cor' },
  { id: 'neon',      name: 'Neon',      desc: 'traço saturado com halo' },
  { id: 'botanico',  name: 'Botânico',  desc: 'matiz vegetal, canto largo' },
  { id: 'manga',     name: 'Mangá',     desc: 'nanquim, retícula e balão de impacto' },
  { id: 'sumie',     name: 'Sumi-ê',    desc: 'pincelada, quase sem cor' },
  { id: 'pergaminho', name: 'Pergaminho', desc: 'mapa de RPG, lacre de cera' },
];

let TH = null;   // tokens do tema em vigor

function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const raw = (k) => cs.getPropertyValue(k).trim();
  const num = (k, d) => { const v = parseFloat(raw(k)); return Number.isFinite(v) ? v : d; };
  const sl  = (k, ds, dl) => { const v = raw(k).split(/\s+/).map(parseFloat); return v.length >= 2 && v.every(Number.isFinite) ? v : [ds, dl]; };
  const hues = raw('--hues').split(/\s+/).map(Number).filter(Number.isFinite);
  return {
    hues: hues.length ? hues : [222],
    chroma: num('--node-chroma', 1),
    gray:   num('--node-gray', .2),
    fill:   sl('--node-fill', 92, 97),
    stroke: sl('--node-stroke', 68, 62),
    text:   sl('--node-text', 52, 26),
    soft:   sl('--node-soft', 22, 48),
    edge:   sl('--node-edge', 55, 72),
    radius: num('--node-radius', 10),
    strokeW: num('--node-stroke-width', 1.5),
    accentW: num('--node-accent-width', 2.2),
    edgeW:  num('--edge-width', 1.8),
    edgeKind: raw('--edge-style') || 'curva',   // traçado; `edge` acima é a cor
    font:   raw('--graph-font') || 'Inter, system-ui, sans-serif',
    fontRoot: raw('--graph-font-root') || raw('--graph-font') || 'Inter, system-ui, sans-serif',
    size:   num('--graph-size', 13.5),
    // uma script de pincel rende muito menor que uma serifa no mesmo corpo:
    // sem um tamanho próprio, a raiz sairia menor que os filhos
    sizeRoot: num('--graph-size-root', num('--graph-size', 13.5)),
    weight: num('--graph-weight', 500),
    weightRoot: num('--graph-weight-root', 600),
    accent: raw('--graph-accent') || raw('--accent') || '#4f6bff',
    exportBg: raw('--export-bg') || '#ffffff',

    // --- desenho à mão: o traço deixa de ser geométrico ---
    rough:   num('--stroke-rough', 0),        // amplitude do tremor, em px (0 desliga)
    roughStep: num('--stroke-rough-step', 11),// distância entre os pontos amostrados
    shapes:  raw('--node-shape-set') || 'padrao',
    taper:   num('--edge-taper', 0),          // >0: aresta virada pincel (largura variável)
    tone:    num('--node-tone', 0),           // >0: preenchimento por retícula
    toneOff: num('--node-tone-offset', 0),    // >0: a retícula sai de dentro do nó
                                              // e vira o bloco deslocado atrás dele
    toneBand: num('--node-tone-band', 0),     // e o quanto esse bloco engorda, para a
                                              // faixa ter largura de retícula de verdade
    toneInk: raw('--tone-ink') || '#141414',
    tonePaper: raw('--tone-paper') || '#ffffff',
    invert:  num('--node-accent-invert', 0),  // !destaque com a tinta invertida
    wash:    num('--node-wash', 0),           // valor por diluição: o nível se lê na
                                              // carga da tinta, não no matiz nem no ponto
    enso:    num('--node-enso', 0),           // círculo de pincel em volta da decisão
    seal:    num('--node-seal', 0),           // carimbo vermelho no destaque
    dry:     num('--edge-dry', 0),            // kasure: o pincel seco deixa o papel passar
    halo:    num('--text-halo', 0),           // contorno do papel atrás da letra
    speed:   num('--node-speed-lines', 0),    // linhas de impacto atrás do destaque
  };
}

// sem ~cor, o matiz vem do ramo; com ~cor, é o que o nó pediu
function palette(branch, accent, color) {
  const t = TH;
  const h = COLORS[color] ?? t.hues[((branch || 0) + (accent ? 3 : 0)) % t.hues.length];
  const k = (color === 'cinza' ? t.gray : 1) * t.chroma;
  const c = ([sat, lum]) => `hsl(${h} ${Math.min(100, Math.round(sat * k))}% ${lum}%)`;
  return { fill: c(t.fill), stroke: c(t.stroke), text: c(t.text), soft: c(t.soft), edge: c(t.edge) };
}

// a raiz pode pedir outra família (um tema de quadrinhos quer um display
// na raiz e uma letra legível nos filhos); sem o token, é a mesma de sempre
const nodeFont = (root) => `${root ? TH.weightRoot : TH.weight} ${root ? TH.sizeRoot : TH.size}px ${root ? TH.fontRoot : TH.font}`;

const validId = (list, id) => (list.some((t) => t.id === id) ? id : list[0].id);

// Só o eixo do grafo muda o desenho; o da página é CSS puro e não exige
// remedir nada. Mesmo assim os dois passam por aqui, para os rótulos dos
// botões e o localStorage ficarem num lugar só.
function applyStyle({ ui, graph }, { first = false } = {}) {
  const root = document.documentElement;
  if (ui !== undefined) {
    state.ui = validId(UI_THEMES, ui);
    root.dataset.ui = state.ui;
  }
  const redraw = graph !== undefined && validId(GRAPH_THEMES, graph) !== state.graph;
  if (graph !== undefined) {
    state.graph = validId(GRAPH_THEMES, graph);
    root.dataset.graph = state.graph;
  }
  TH = readTheme();
  buildDefs();

  const name = (list, id) => list.find((t) => t.id === id).name;
  // o estilo da página tem botão na barra e no hub: os dois mostram o mesmo
  for (const sel of ['#themeName', '#hubThemeName'])
    if ($(sel)) $(sel).textContent = name(UI_THEMES, state.ui);
  $('#graphStyleName').textContent = name(GRAPH_THEMES, state.graph);
  if (first) return;

  localStorage.setItem('fluxo.ui', state.ui);
  touch({ graph: state.graph });
  if (redraw) {
    render();
    afterFonts(() => render({ animate: true }));
  }
}

// medir texto exige a fonte já carregada; se ainda não estava, refaz uma vez
function afterFonts(fn) { document.fonts?.ready.then(fn); }

function shapePath(form, w, h) {
  if (form === 'losango') return `M${w / 2},0 L${w},${h / 2} L${w / 2},${h} L0,${h / 2} Z`;
  if (form === 'hexagono') { const c = Math.min(18, w / 4); return `M${c},0 H${w - c} L${w},${h / 2} L${w - c},${h} H${c} L0,${h / 2} Z`; }
  return null;  // retângulo e cápsula usam <rect>
}

/* ============================ 5. RENDER ============================ */
function el(tag, attrs = {}, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v);
  if (parent) parent.appendChild(e);
  return e;
}

// camadas fixas: só o conteúdo muda, nunca a estrutura
const defs   = el('defs', {}, svg);   // padrões e texturas do estilo em vigor
const gRoot  = el('g', { id: 'viewport' }, svg);
const gEdges = el('g', {}, gRoot);
const gLinks = el('g', {}, gRoot);
const gHits  = el('g', {}, gRoot);   // faixas invisíveis para clicar nas arestas
const gNodes = el('g', {}, gRoot);

const dom = new Map();   // rec.id -> { g, node, cx, cy, label, key, path }
let recSeq = 0, edges = [], anim = null, mode = 'v';

/* ==================== 5b. TRAÇO À MÃO ====================
   Quatro peças, todas dirigidas por token e todas desligadas quando o tema não
   pede nada — os estilos geométricos não pagam por elas:

     --stroke-rough      o contorno vira uma lista de pontos e ganha tremor
     --node-shape-set    formas próprias (o balão de impacto do Mangá)
     --edge-taper        a aresta vira pincel: forma preenchida, largura variável
     --node-tone         preenchimento por retícula, no lugar do matiz

   O tremor é determinístico: a mesma semente devolve sempre o mesmo desvio.
   Sem isso o desenho ferveria a cada quadro da animação em vez de ficar
   parado, e um grafo que se mexe sozinho cansa em dez segundos. */

function wobble(seed) {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}
// a semente vem da chave do nó ou da aresta: o mesmo nó treme igual enquanto
// existir, e dois nós vizinhos não tremem juntos
function seedOf(s) {
  let h = 2166136261;
  for (let i = 0; i < (s || '').length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 9973;
}

let heavyOk = true;      // grafos grandes desligam o traço caro, não o estilo

// --- pontos ao longo de um segmento e de um arco, no passo do tema
function walkLine(out, x1, y1, x2, y2, step) {
  const k = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / step));
  for (let i = 0; i < k; i++) out.push([x1 + (x2 - x1) * i / k, y1 + (y2 - y1) * i / k]);
}
function walkArc(out, cx, cy, r, a0, a1, step) {
  const k = Math.max(2, Math.round(Math.abs(a1 - a0) * r / step));
  for (let i = 0; i < k; i++) { const a = a0 + (a1 - a0) * i / k; out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
}

// o balão de impacto: uma elipse com espinhos alternados. É o losango do
// Mangá — uma decisão desenhada como explosão, não como diamante.
function burstPoints(w, h, seed) {
  const cx = w / 2, cy = h / 2, rx = w / 2, ry = h / 2;
  const spikes = Math.max(9, Math.round(w / 13));
  const pts = [];
  for (let i = 0; i < spikes * 2; i++) {
    const a = (i / (spikes * 2)) * Math.PI * 2;
    const out = i % 2 === 0 ? 1 + .14 * (1 + wobble(seed + i) * .5) : .8 + wobble(seed + i * 3) * .04;
    pts.push([cx + Math.cos(a) * rx * out, cy + Math.sin(a) * ry * out]);
  }
  return pts;
}

// A mancha de tinta. Duas ondas de períodos diferentes deformam a elipse: o
// contorno sai irregular sem virar estrela, e cada nó recebe a sua. É maior que
// a caixa do texto porque uma elipse inscrita cortaria as palavras nos cantos —
// e o transbordo é bem-vindo: aguadas que se tocam são o normal da tinta.
function blobPoints(w, h, seed) {
  const cx = w / 2, cy = h / 2;
  const N = Math.max(18, Math.round((w + h) / 11));
  const pts = [];
  for (let i = 0; i < N; i++) {
    const a = i / N * Math.PI * 2;
    const k = 1 + .085 * Math.sin(a * 3 + seed * .7)
                + .055 * Math.sin(a * 5 - seed * .31)
                + .035 * wobble(seed + i);
    pts.push([cx + Math.cos(a) * (w / 2) * 1.12 * k, cy + Math.sin(a) * (h / 2) * 1.24 * k]);
  }
  return pts;
}

// contorno do nó como lista de pontos — null quando o tema desenha reto e as
// primitivas de SVG (rect, path do losango) dão conta sozinhas
function inkOutline(n) {
  const manga = TH.shapes === 'manga';
  if (!(TH.rough > 0 || manga) || !heavyOk) return null;
  const step = TH.roughStep, w = n.w, h = n.h, pts = [];
  const seed = seedOf(n.key || n.label);

  // na tinta não há caixa: toda forma é mancha, inclusive a decisão — o que
  // marca a decisão é o enso desenhado em volta, não um contorno diferente
  if (TH.shapes === 'sumie') return inkPath(blobPoints(w, h, seed), true, seed, TH.rough * .5);

  // no pergaminho a raiz é uma faixa de pontas fendidas e os retângulos são
  // retalhos rasgados à mão
  if (TH.shapes === 'rpg' && n.form === 'retangulo') {
    if (n.depth === 0) {
      walkLine(pts, -16, 0, w + 16, 0, step); walkLine(pts, w + 16, 0, w + 7, h / 2, step);
      walkLine(pts, w + 7, h / 2, w + 16, h, step); walkLine(pts, w + 16, h, -16, h, step);
      walkLine(pts, -16, h, -7, h / 2, step); walkLine(pts, -7, h / 2, -16, 0, step);
      return inkPath(pts, true, seed);
    }
    walkLine(pts, 0, 0, w, 0, step); walkLine(pts, w, 0, w, h, step);
    walkLine(pts, w, h, 0, h, step); walkLine(pts, 0, h, 0, 0, step);
    return inkPath(pts, true, seed, TH.rough * 1.9);
  }

  if (n.form === 'losango') {
    if (manga) return inkPath(burstPoints(w, h, seed), true, seed, TH.rough * .5);
    walkLine(pts, w / 2, 0, w, h / 2, step); walkLine(pts, w, h / 2, w / 2, h, step);
    walkLine(pts, w / 2, h, 0, h / 2, step); walkLine(pts, 0, h / 2, w / 2, 0, step);
  } else if (n.form === 'hexagono') {
    const c = Math.min(18, w / 4);
    walkLine(pts, c, 0, w - c, 0, step); walkLine(pts, w - c, 0, w, h / 2, step);
    walkLine(pts, w, h / 2, w - c, h, step); walkLine(pts, w - c, h, c, h, step);
    walkLine(pts, c, h, 0, h / 2, step); walkLine(pts, 0, h / 2, c, 0, step);
  } else {
    const r = Math.min(n.form === 'arredondado' ? h / 2 : TH.radius, w / 2, h / 2);
    const P = Math.PI;
    walkLine(pts, r, 0, w - r, 0, step);            walkArc(pts, w - r, r, r, -P / 2, 0, step);
    walkLine(pts, w, r, w, h - r, step);            walkArc(pts, w - r, h - r, r, 0, P / 2, step);
    walkLine(pts, w - r, h, r, h, step);            walkArc(pts, r, h - r, r, P / 2, P, step);
    walkLine(pts, 0, h - r, 0, r, step);            walkArc(pts, r, r, r, P, P * 1.5, step);
  }
  return inkPath(pts, true, seed);
}

// Catmull-Rom em bézier: a lista de pontos vira uma curva contínua. Uma
// poligonal denunciaria a amostragem; a curva parece um traço só.
function smoothPath(p, closed) {
  const n = p.length;
  if (n < 2) return '';
  const at = (i) => (closed ? p[(i % n + n) % n] : p[Math.max(0, Math.min(n - 1, i))]);
  const f = (v) => `${v[0].toFixed(2)},${v[1].toFixed(2)}`;
  let d = `M${f(p[0])}`;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    d += ` C${f([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6])}`
       + ` ${f([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6])} ${f(p2)}`;
  }
  return d + (closed ? ' Z' : '');
}

function inkPath(pts, closed, seed, amp = TH.rough) {
  const p = amp
    ? pts.map(([x, y], i) => [x + wobble(seed + i * 2.7) * amp, y + wobble(seed + i * 2.7 + 91.3) * amp])
    : pts;
  return smoothPath(p, closed);
}

// A aresta como pincelada: cheia na saída, fina na chegada, com um leve inchaço
// no meio. Vira forma preenchida — é a única maneira de a largura variar ao
// longo do traço, porque `stroke-width` é constante por definição.
function brushPath(pts, w, seed) {
  const n = pts.length;
  if (n < 2) return '';
  const nx = [], ny = [], half = [];
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1;
    nx.push(-dy / L); ny.push(dx / L);
    const t = i / (n - 1);
    const k = 1.1 - .95 * t * t + .28 * Math.sin(Math.PI * t);
    half.push(w / 2 * Math.max(.08, k) * (1 + wobble(seed + i) * .1));
  }
  const A = pts.map((p, i) => [p[0] + nx[i] * half[i], p[1] + ny[i] * half[i]]);
  const B = pts.map((p, i) => [p[0] - nx[i] * half[i], p[1] - ny[i] * half[i]]).reverse();
  return smoothPath(A.concat(B), true);
}

// amostrar um `d` já pronto é mais barato do que reescrever cada gerador de
// aresta (curva, cotovelo, radial) numa versão que devolva pontos
let scratch = null;
function samplePath(d, step) {
  scratch ||= el('path', { fill: 'none' }, defs);
  scratch.setAttribute('d', d);
  const L = scratch.getTotalLength();
  if (!L || !Number.isFinite(L)) return null;
  const k = Math.max(3, Math.min(72, Math.round(L / step)));
  const out = [];
  for (let i = 0; i <= k; i++) { const p = scratch.getPointAtLength(L * i / k); out.push([p.x, p.y]); }
  return out;
}

// o que sai daqui é o `d` final da aresta: o mesmo traçado, com tinta
function inkEdge(e, d) {
  if (!heavyOk || (!e.taper && !(TH.rough > 0))) return d;
  const pts = samplePath(d, TH.roughStep);
  if (!pts) return d;
  const s = e.seed ?? (e.seed = seedOf(e.key));
  if (TH.rough > 0)
    for (let i = 1; i < pts.length - 1; i++) {   // as pontas ficam, senão a aresta descola do nó
      pts[i][0] += wobble(s + i * 2.3) * TH.rough;
      pts[i][1] += wobble(s + i * 2.3 + 47.1) * TH.rough;
    }
  if (!e.taper) return smoothPath(pts, false);
  if (e.dryPath) e.dryPath.setAttribute('d', smoothPath(pts, false));   // a linha do meio
  return brushPath(pts, e.w * TH.taper, s);
}

// retículas de meio-tom, uma por nível de hierarquia. Substituem o matiz: num
// desenho em preto e branco, a profundidade se lê pela densidade do ponto.
const TONES = [1.5, 1.16, .86, .58];
function buildDefs() {
  defs.textContent = '';
  scratch = null;
  if (!(TH.tone > 0)) return;
  TONES.forEach((r, i) => {
    const p = el('pattern', {
      id: `tone${i}`, width: 6, height: 6,
      patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)',
    }, defs);
    el('rect', { width: 6, height: 6, fill: TH.tonePaper }, p);
    el('circle', { cx: 3, cy: 3, r: (r * TH.tone).toFixed(2), fill: TH.toneInk }, p);
  });
}

function render({ animate = false, spring = false } = {}) {
  const { root, crossLinks, count } = parse(state.doc);
  root.children.forEach(measure);
  mode = state.layout.arrange;
  const laid = layout(root, mode);
  state.nodes = laid.nodes;
  // o traço à mão custa uma amostragem por nó e por aresta; num grafo enorme
  // isso apareceria no arrasto, então acima deste tamanho o tema volta ao reto
  heavyOk = laid.nodes.length <= 220;

  emptyEl.classList.toggle('on', count === 0);
  const depth = laid.nodes.reduce((a, n) => Math.max(a, n.depth), -1) + 1;
  statsEl.textContent = count ? `${count} nós · ${depth} níveis` : '';

  // --- casamento nó <-> elemento, para que a mudança seja animada e não um salto
  const free = [...dom.values()];
  const take = (pred) => {
    const i = free.findIndex(pred);
    return i < 0 ? null : free.splice(i, 1)[0];
  };
  const used = new Map();
  for (const n of laid.nodes) {
    const rec = take((r) => r.key === n.key)          // mesmo nó, mesmo lugar
             || take((r) => r.label === n.label)      // mesmo rótulo movido de lugar
             || take((r) => r.path === n.path);       // mesmo lugar, rótulo reescrito
    used.set(n, rec);
  }

  for (const rec of free) fadeOut(rec);

  const live = new Map();
  for (const n of laid.nodes) {
    let rec = used.get(n);
    if (!rec) {
      const p = n.parent.depth >= 0 ? live.get(n.parent.key) : null;
      rec = { id: ++recSeq, g: el('g', { class: 'node' }, gNodes), cx: p ? p.cx : n.x, cy: p ? p.cy : n.y, fresh: true };
      dom.set(rec.id, rec);
    }
    rec.node = n; rec.key = n.key; rec.path = n.path; rec.label = n.label;
    live.set(n.key, rec);
    drawNode(rec, n);
  }

  // as arestas são baratas: refaz todas, senão sobram traços de layouts antigos
  edges = [];
  gEdges.textContent = '';
  gLinks.textContent = '';
  gHits.textContent = '';
  for (const n of laid.nodes)
    for (const k of kids(n)) {
      const e = { a: live.get(n.key), b: live.get(k.key), key: k.path,
                  title: `${n.depth >= 0 ? n.label : 'raiz'} → ${k.label}` };
      makeEdge(e, palette(k.branch, false, k.color).edge, null, gEdges);
      edges.push(e);
    }

  for (const l of crossLinks) {
    const a = live.get(l.from.key), b = live.get(l.to.key);
    if (!a || !b) continue;
    const e = { a, b, cross: true, from: l.from.path, ref: l.to.id,
                key: `${l.from.path}@${l.to.id}`, title: `${l.from.label} → ${l.to.label}` };
    makeEdge(e, TH.accent, CROSS_STYLE, gLinks);
    e.path.setAttribute('opacity', .85);
    e.head?.setAttribute('opacity', .85);
    edges.push(e);
  }

  const xs = laid.nodes.map((n) => n.x), ys = laid.nodes.map((n) => n.y), pad = 40;
  state.bounds = laid.nodes.length ? {
    x: Math.min(...xs) - pad, y: Math.min(...ys) - pad,
    w: Math.max(...laid.nodes.map((n) => n.x + n.w)) - Math.min(...xs) + pad * 2,
    h: Math.max(...laid.nodes.map((n) => n.y + n.h)) - Math.min(...ys) + pad * 2,
  } : null;

  // o nó que acabou de ser solto pisca ao chegar: sem isso o arrasto termina
  // num salto mudo e não dá para saber onde ele foi parar
  if (state.landing != null) {
    const n = laid.nodes.find((x) => x.line === state.landing);
    const rec = n && live.get(n.key);
    state.landing = null;
    if (rec && !REDUCED.matches) {
      rec.g.classList.remove('landed');
      void rec.g.getBBox();                       // reinicia a animação
      rec.g.classList.add('landed');
      setTimeout(() => rec.g.classList.remove('landed'), 700);
    }
  }

  tween(animate && !REDUCED.matches ? (spring ? 420 : 260) : 0, spring);
  if (animate && !REDUCED.matches) inkFlow();
  applyTransform();
  updateCrumbs();
  if (state.wantFollow) { state.wantFollow = false; followCaret(); }
  if (state.pendingEdit != null) {
    const n = state.nodes.find((x) => x.line === state.pendingEdit);
    state.pendingEdit = null;
    if (n) startEdit(n);
  }
}

// A tinta corre da raiz para as folhas quando o desenho muda de forma: as
// arestas entram escalonadas, na ordem em que foram criadas (que é a ordem da
// árvore). Um estilo pede isso pelo CSS; os outros não têm regra e nada
// acontece. Some sozinho, e nunca durante a digitação — só em mudanças de
// estrutura, senão viraria pisca-pisca.
let flowTimer = null;
function inkFlow() {
  clearTimeout(flowTimer);
  edges.forEach((e, i) => { e.path.style.animationDelay = `${Math.min(280, i * 7)}ms`; });
  svg.classList.add('drawing');
  flowTimer = setTimeout(() => {
    svg.classList.remove('drawing');
    for (const e of edges) e.path.style.animationDelay = '';
  }, 900);
}

function fadeOut(rec) {
  dom.delete(rec.id);
  rec.g.style.opacity = '0';
  rec.g.style.pointerEvents = 'none';
  setTimeout(() => rec.g.remove(), REDUCED.matches ? 0 : 200);
}

function tween(duration, spring = false) {
  cancelAnimationFrame(anim);
  const items = [...dom.values()].map((r) => ({ r, x0: r.cx, y0: r.cy, x1: r.node.x, y1: r.node.y }));
  const t0 = performance.now();
  const frame = (t) => {
    const k = duration ? Math.min(1, (t - t0) / duration) : 1;
    // a mola passa uns 5% do alvo e volta: é o que dá peso ao nó que foi solto
    const e = spring
      ? 1 + 2.05 * Math.pow(k - 1, 3) + 1.05 * Math.pow(k - 1, 2)
      : 1 - Math.pow(1 - k, 3);
    for (const it of items) {
      if (it.r.dragging) continue;
      it.r.cx = it.x0 + (it.x1 - it.x0) * e;
      it.r.cy = it.y0 + (it.y1 - it.y0) * e;
      place(it.r);
    }
    drawEdges();
    if (k < 1) anim = requestAnimationFrame(frame);
  };
  anim = requestAnimationFrame(frame);
}

// O nó levantado cresce um pouco em torno do próprio centro. A escala entra na
// mesma transformação da posição: um `transform` de CSS aqui sobrescreveria o
// atributo e o nó voltaria para a origem do palco.
function place(rec) {
  const k = rec.lift ? 1 + .07 * rec.lift : 1;
  rec.g.setAttribute('transform', k === 1
    ? `translate(${rec.cx.toFixed(2)},${rec.cy.toFixed(2)})`
    : `translate(${(rec.cx + (1 - k) * rec.node.w / 2).toFixed(2)},${(rec.cy + (1 - k) * rec.node.h / 2).toFixed(2)}) scale(${k.toFixed(3)})`);
  if (rec.fresh) { rec.fresh = false; requestAnimationFrame(() => rec.g.classList.add('in')); }
}

// Onde a aresta sai e onde ela entra, por arranjo. Devolve também o ângulo de
// chegada, que é o que a ponta da seta precisa saber.
// ---- estilo de cada aresta: o painel de arranjo dá o padrão, o clique na
// própria aresta sobrepõe. Os traços são medidos em múltiplos da espessura,
// para que uma linha grossa não fique com um tracejado de linha fina.
const DASHES = { solida: null, tracejada: [4, 3.2], pontilhada: [0.1, 2.6], 'traco-ponto': [6, 2.6, 0.1, 2.6] };
const WIDTHS = { fina: .65, media: 1, grossa: 1.9 };
const DASH_STYLES = [
  { id: 'solida',      name: 'Sólida' },
  { id: 'tracejada',   name: 'Tracejada' },
  { id: 'pontilhada',  name: 'Pontilhada' },
  { id: 'traco-ponto', name: 'Traço-ponto' },
];
const ARROW_KINDS = [
  { id: 'nenhuma', name: 'Nenhuma' },
  { id: 'seta',    name: 'Seta',    title: 'V aberto' },
  { id: 'cheia',   name: 'Cheia',   title: 'Triângulo preenchido' },
  { id: 'bolinha', name: 'Bolinha', title: 'Ponto na chegada' },
  { id: 'barra',   name: 'Barra',   title: 'Traço perpendicular' },
];
const WIDTH_KINDS = [
  { id: 'fina',   name: 'Fina' },
  { id: 'media',  name: 'Média' },
  { id: 'grossa', name: 'Grossa' },
];
const ARROWS = {
  nenhuma:  null,
  seta:     { tag: 'path',   attrs: { d: 'M-7,-4 L0,0 L-7,4' } },
  cheia:    { tag: 'path',   attrs: { d: 'M-8.5,-4.6 L0.5,0 L-8.5,4.6 Z' }, fill: true },
  bolinha:  { tag: 'circle', attrs: { r: 3.4 }, fill: true },
  barra:    { tag: 'path',   attrs: { d: 'M-1,-5 L-1,5' } },
};

// A ligação @id não segue o padrão das arestas de árvore: ela precisa parecer
// outra coisa, senão some no meio do desenho.
const CROSS_STYLE = { edge: 'curva', dash: 'tracejada', arrow: 'cheia', width: 'media' };

// o que vale para esta aresta: sobreposição guardada sobre o padrão de base
function edgeOpts(key, base) {
  const over = state.edges.get(key) || {};
  const b = base || state.layout;
  return {
    edge:  over.edge  || b.edge,
    dash:  over.dash  || b.dash,
    arrow: over.arrow || b.arrow,
    width: over.width || b.width,
  };
}

// o traço, a ponta e a faixa de clique de uma aresta, montados de uma vez só
function makeEdge(e, stroke, base, parent) {
  e.base = base;
  const o = e.o = edgeOpts(e.key, base);
  const w = e.w = TH.edgeW * WIDTHS[o.width] * (base ? .9 : 1);
  const dash = DASHES[o.dash];
  // pincel: a aresta vira forma preenchida para poder afinar na chegada. Um
  // tracejado não sobreviveria a isso, então quem pediu traço mantém o traço.
  e.taper = TH.taper > 0 && !dash && heavyOk;
  e.path = e.taper
    ? el('path', { fill: stroke, stroke: 'none', class: 'edge' }, parent)
    : el('path', { fill: 'none', 'stroke-width': w.toFixed(2), 'stroke-linecap': 'round', 'stroke-linejoin': 'round', stroke, class: 'edge' }, parent);
  if (dash) e.path.setAttribute('stroke-dasharray', dash.map((v) => (v * w).toFixed(2)).join(' '));
  // `pathLength=1` deixa o traço se desenhar sem que o CSS precise saber o
  // comprimento real de cada aresta; só vale onde não há tracejado disputando
  // o `stroke-dasharray`
  else if (!e.taper) { e.path.setAttribute('pathLength', 1); e.path.classList.add('draw'); }
  // kasure: o pincel que vai secando deixa o papel aparecer dentro do traço.
  // São falhas por cima da pincelada, não buracos nela — por isso um caminho
  // separado, na cor do papel, seguindo a mesma linha do meio.
  if (TH.dry > 0 && e.taper)
    e.dryPath = el('path', {
      fill: 'none', stroke: TH.exportBg, 'stroke-width': (w * .42).toFixed(2),
      'stroke-linecap': 'round', opacity: (.8 * TH.dry).toFixed(2),
      'stroke-dasharray': [.1, 5, 2.2, 11, .1, 17].map((v) => (v * w).toFixed(2)).join(' '),
    }, parent);
  // a ponta é um caminho próprio, e não um <marker>: assim ela herda a cor do
  // ramo sem precisar de um marcador por cor, e o tracejado não a corta
  const head = ARROWS[o.arrow];
  if (head) e.head = el(head.tag, { ...head.attrs, ...(head.fill
    ? { fill: stroke, stroke: 'none' }
    : { fill: 'none', stroke, 'stroke-width': w.toFixed(2), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }) }, parent);
  // a faixa de clique é bem mais larga que o traço, senão acertar uma aresta
  // fina vira pontaria; fica abaixo dos nós, que continuam ganhando
  e.hit = el('path', { class: 'edge-hit' + (state.hotEdge === e.key ? ' on' : ''), fill: 'none', 'stroke-width': 16 }, gHits);
  return e;
}

// levanta ou pousa o nó arrastado, de 0 a 1, num rAF próprio
let liftAnim = null;
function animLift(rec, to, ms = 130) {
  if ((rec.lift || 0) === to) return;
  cancelAnimationFrame(liftAnim);
  if (REDUCED.matches) { rec.lift = to; place(rec); return; }
  const from = rec.lift || 0;
  const t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms);
    rec.lift = from + (to - from) * (1 - Math.pow(1 - k, 3));
    place(rec);
    drawEdges();
    if (k < 1) liftAnim = requestAnimationFrame(step);
  };
  liftAnim = requestAnimationFrame(step);
}

// Ponto da borda do nó na direção `ang` (radianos), a partir do centro. Segue a
// forma desenhada, e não a caixa que a contém: no losango e no hexágono a
// silhueta é bem mais estreita que a caixa, e a aresta parava no ar; nas de
// canto arredondado ela entrava um fio pelo vinco.
function formEdge(cx, cy, n, ang) {
  const c = Math.cos(ang), sn = Math.sin(ang);
  const ac = Math.abs(c), as = Math.abs(sn);
  const hx = n.w / 2, hy = n.h / 2;
  const lim = (d, half) => (d < 1e-6 ? Infinity : half / d);
  let t = Math.min(lim(ac, hx), lim(as, hy));          // a caixa envolvente

  if (n.form === 'losango') {
    // |x|/hx + |y|/hy = 1
    t = 1 / (ac / hx + as / hy);
  } else if (n.form === 'hexagono') {
    // os dois cortes das pontas: |x| <= hx - corte*|y|/hy
    const cut = Math.min(18, n.w / 4);                 // o mesmo de shapePath
    const den = ac + cut * as / hy;
    if (den > 1e-6) t = Math.min(t, hx / den);
  } else {
    // retângulo e cápsula: o canto é um arco de raio r
    const r = Math.min(n.form === 'arredondado' ? hy : TH.radius, hx, hy);
    const kx = hx - r, ky = hy - r;
    if (ac * t > kx && as * t > ky) {                  // o ponto caiu no arco
      const b = ac * kx + as * ky;
      const disc = b * b - (kx * kx + ky * ky - r * r);
      t = b + Math.sqrt(Math.max(0, disc));
    }
  }
  return [cx + c * t, cy + sn * t];
}

function edgeGeom(a, b, ax, ay, bx, by) {
  if (mode === 'radial') {
    const acx = ax + a.w / 2, acy = ay + a.h / 2, bcx = bx + b.w / 2, bcy = by + b.h / 2;
    const ang = Math.atan2(bcy - acy, bcx - acx);
    // no radial não há um lado fixo por onde sair: a aresta encosta na borda
    // que estiver de frente para o outro nó, senão a ponta da seta some
    // debaixo da caixa
    const [x1, y1] = formEdge(acx, acy, a, ang);
    const [x2, y2] = formEdge(bcx, bcy, b, ang + Math.PI);
    return { x1, y1, x2, y2, ang: ang * 180 / Math.PI, axis: 'r' };
  }
  if (mode === 'v')
    return { x1: ax + a.w / 2, y1: ay + a.h, x2: bx + b.w / 2, y2: by, ang: 90, axis: 'y' };
  // horizontal e mapa duplo: o lado do filho manda
  const left = b.side < 0;
  return {
    x1: left ? ax : ax + a.w, y1: ay + a.h / 2,
    x2: left ? bx + b.w : bx, y2: by + b.h / 2,
    ang: left ? 180 : 0, axis: 'x',
  };
}

// 'auto' segue o estilo do grafo; qualquer outro valor é escolha do usuário
const edgeStyle = (kind) => ((kind || state.layout.edge) === 'auto' ? TH.edgeKind : kind || state.layout.edge);

function edgePath(g, kind) {
  const style = edgeStyle(kind);
  if (style === 'reta') return `M${g.x1},${g.y1} L${g.x2},${g.y2}`;

  if (g.axis === 'r') {
    // curva radial: os pontos de controle ficam no raio médio, cada um sobre a
    // direção do seu nó — é o que faz o traçado abrir em pétala
    const ra = Math.hypot(g.x1, g.y1), rb = Math.hypot(g.x2, g.y2), rm = (ra + rb) / 2;
    const c = (x, y, r) => (r ? `${(x / r * rm).toFixed(2)},${(y / r * rm).toFixed(2)}` : `${x},${y}`);
    return `M${g.x1},${g.y1} C${c(g.x1, g.y1, ra)} ${c(g.x2, g.y2, rb)} ${g.x2},${g.y2}`;
  }

  const vert = g.axis === 'y';
  const m = vert ? (g.y1 + g.y2) / 2 : (g.x1 + g.x2) / 2;
  if (style === 'cotovelo') return elbow(g.x1, g.y1, g.x2, g.y2, m, vert);
  return vert
    ? `M${g.x1},${g.y1} C${g.x1},${m} ${g.x2},${m} ${g.x2},${g.y2}`
    : `M${g.x1},${g.y1} C${m},${g.y1} ${m},${g.y2} ${g.x2},${g.y2}`;
}

function drawEdges() {
  for (const e of edges) {
    if (!e.a || !e.b) continue;
    const a = e.a.node, b = e.b.node;
    const ax = e.a.cx, ay = e.a.cy, bx = e.b.cx, by = e.b.cy;
    if (e.cross) {
      // a curva sai de lado, então o ponto de encosto segue a tangente (a
      // direção do ponto de controle) e não a reta entre os centros
      const acx = ax + a.w / 2, acy = ay + a.h / 2, bcx = bx + b.w / 2, bcy = by + b.h / 2;
      const dx = (bcx - acx) * .35, dy = (bcy - acy) * .35;
      const c1x = acx + dy, c1y = acy - dx, c2x = bcx + dy, c2y = bcy - dx;
      const [x1, y1] = formEdge(acx, acy, a, Math.atan2(c1y - acy, c1x - acx));
      const [x2, y2] = formEdge(bcx, bcy, b, Math.atan2(c2y - bcy, c2x - bcx));
      const d = `M${x1},${y1} C${c1x},${c1y} ${c2x},${c2y} ${x2},${y2}`;
      e.path.setAttribute('d', inkEdge(e, d));
      e.hit.setAttribute('d', d);
      if (e.head) {
        const ang = Math.atan2(y2 - c2y, x2 - c2x) * 180 / Math.PI;
        e.head.setAttribute('transform', `translate(${x2.toFixed(2)},${y2.toFixed(2)}) rotate(${ang.toFixed(1)}) scale(${(0.7 + e.w / TH.edgeW * .3).toFixed(2)})`);
      }
      continue;
    }
    const g = edgeGeom(a, b, ax, ay, bx, by);
    const d = edgePath(g, e.o.edge);
    e.path.setAttribute('d', inkEdge(e, d));
    e.hit?.setAttribute('d', d);
    if (e.head) {
      const k = (0.7 + e.w / TH.edgeW * .3).toFixed(2);   // a ponta cresce menos que o traço
      e.head.setAttribute('transform', `translate(${g.x2.toFixed(2)},${g.y2.toFixed(2)}) rotate(${g.ang.toFixed(1)}) scale(${k})`);
    }
  }
}

// dois segmentos retos com o canto arredondado, no eixo principal do layout
function elbow(x1, y1, x2, y2, mid, vert) {
  const d = vert ? y2 - y1 : x2 - x1;
  const off = vert ? x2 - x1 : y2 - y1;
  const r = Math.min(10, Math.abs(off) / 2, Math.abs(d) / 2);
  if (r < 1) return `M${x1},${y1} L${x2},${y2}`;
  const sx = Math.sign(off) || 1, sy = Math.sign(d) || 1;
  return vert
    ? `M${x1},${y1} L${x1},${mid - r * sy} Q${x1},${mid} ${x1 + r * sx},${mid} L${x2 - r * sx},${mid} Q${x2},${mid} ${x2},${mid + r * sy} L${x2},${y2}`
    : `M${x1},${y1} L${mid - r * sy},${y1} Q${mid},${y1} ${mid},${y1 + r * sx} L${mid},${y2 - r * sx} Q${mid},${y2} ${mid + r * sy},${y2} L${x2},${y2}`;
}

/* ---------- desenho de um nó (coordenadas locais, 0,0 = canto do nó) ---------- */
function drawNode(rec, n) {
  const g = rec.g;
  g.textContent = '';
  g.dataset.line = n.line;
  g.classList.toggle('sel', state.selected === n.key);
  g.classList.toggle('noted', hasNote(n));
  g.classList.toggle('reading', !!state.noteId && n.hasId && n.id === state.noteId);
  const c = palette(n.branch, n.accent, n.color);
  const ring = c.stroke;                     // o anel de seleção fica com a cor original
  const softOut = c.soft;                    // rótulos que caem fora do nó nunca invertem
  // destaque em negativo: caixa cheia de tinta, letra no papel. É o recurso
  // que dá ênfase num desenho que não tem cor para gastar.
  const inv = TH.invert > 0 && n.accent;
  if (inv) { const paper = c.fill; c.fill = c.stroke; c.stroke = paper; c.text = paper; c.soft = paper; }

  // no pergaminho todo retalho é do mesmo papel: a cor do ramo fica só na tinta
  if (TH.shapes === 'rpg') c.fill = '#eddcb0';

  const d = inkOutline(n) || shapePath(n.form, n.w, n.h);

  const shape = (attrs, parent = g) => d
    ? el('path', { d, ...attrs }, parent)
    : el('rect', { x: 0, y: 0, width: n.w, height: n.h, rx: n.form === 'arredondado' ? n.h / 2 : TH.radius, ...attrs }, parent);

  shape({ fill: 'none', stroke: ring, 'stroke-width': 7, class: 'ring' });
  if (TH.speed > 0 && n.accent) drawSpeedLines(g, n, ring);
  if (TH.enso > 0 && n.form === 'losango') drawEnso(g, n, ring);

  const lv = Math.min(TONES.length - 1, Math.max(0, n.depth));
  const boxW = n.accent ? TH.accentW : TH.strokeW;

  if (TH.wash > 0 && !inv) {
    // Aguada: o nível se lê na carga da tinta. Não há contorno nenhum — numa
    // pintura de tinta a mancha é a forma, e a borda é onde a tinta acabou.
    // Nos dois níveis mais carregados a letra passa para o papel, senão
    // afundaria na própria aguada.
    // o destaque não muda de cor nem de traço: ele recebe mais tinta. Dois
    // níveis acima é o suficiente para o olho ir nele antes dos irmãos.
    const wl = Math.max(0, Math.min(WASH.length - 1, n.depth) - (n.accent ? 2 : 0));
    c.soft = c.text;                       // a nota sobre aguada não sobrevive em cinza claro
    if (wl <= 1) { c.text = c.fill; c.soft = c.fill; }
    shape({ fill: c.stroke, 'fill-opacity': WASH[wl] * TH.wash, stroke: 'none', class: 'box' });
  } else if (TH.tone > 0 && !inv && (TH.toneBand > 0 || TH.toneOff > 0)) {
    // A retícula fica atrás do nó — nunca sob a letra. Continua marcando a
    // hierarquia pela densidade do ponto, e a caixa em si volta a ser papel
    // limpo: é o arranjo do quadrinho impresso, em que o texto sempre mora
    // numa área branca.
    //
    // A forma de trás engorda pelo próprio traço — um `stroke` da mesma
    // retícula alarga o contorno para fora sem que seja preciso recalculá-lo
    // num tamanho maior. Sem deslocamento ela sai igual dos quatro lados e vira
    // uma auréola; com deslocamento, uma sombra.
    const gb = el('g', { class: 'toneback' }, g);
    if (TH.toneOff) gb.setAttribute('transform', `translate(${TH.toneOff},${TH.toneOff})`);
    shape({ fill: `url(#tone${lv})`, stroke: `url(#tone${lv})`, 'stroke-width': TH.toneBand,
            'stroke-linejoin': 'round' }, gb);
    shape({ fill: c.fill, stroke: c.stroke, 'stroke-width': boxW, class: 'box' });
  } else if (TH.tone > 0 && !inv) {
    // sem deslocamento, a retícula preenche o nó: papel, retícula, contorno
    shape({ fill: c.fill, stroke: 'none' });
    shape({ fill: `url(#tone${lv})`, stroke: 'none', class: 'tone' });
    shape({ fill: 'none', stroke: c.stroke, 'stroke-width': boxW, class: 'box' });
  } else {
    shape({ fill: c.fill, stroke: c.stroke, 'stroke-width': boxW, class: 'box' });
  }

  const inset = n.form === 'losango' ? 13 : n.form === 'hexagono' ? 15 : 0;
  const left = PAD_X + inset + (n.status ? 18 : 0);
  const ty = PAD_Y + 13;

  if (n.status) {
    const bx = PAD_X + inset;
    const done = n.status === 'done';
    // os dois estados ficam desenhados; o que muda é qual deles aparece. É o
    // que deixa a página exportada marcar uma tarefa sem redesenhar o grafo.
    const box = el('g', { class: 'check', style: `--ck:${c.stroke};--cp:${c.fill}` }, g);
    el('rect', { class: 'cbox', x: bx, y: ty - 10, width: 12, height: 12, rx: 3.5, fill: done ? c.stroke : 'transparent', stroke: c.stroke, 'stroke-width': 1.4 }, box);
    el('path', { class: 'ctick', d: `M${bx + 3},${ty - 4.2} l2.4,2.4 l4-4.6`, fill: 'none', stroke: c.fill,
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...(done ? {} : { display: 'none' }) }, box);
  }

  // Sobre uma retícula, letra sem defesa some. O halo é o mesmo recurso da
  // página impressa: abre-se um vazio do tamanho da palavra e a letra entra
  // nele. `paint-order` pinta o contorno antes do preenchimento — é o que
  // torna o contorno um fundo, e não uma borda.
  const halo = TH.halo > 0 ? { stroke: c.fill, 'stroke-width': TH.halo, 'paint-order': 'stroke' } : null;

  const t = el('text', {
    class: 'lbl', x: left, y: ty, fill: c.text,
    'font-size': n.depth === 0 ? TH.sizeRoot : TH.size,
    'font-family': n.depth === 0 ? TH.fontRoot : TH.font,
    'font-weight': n.depth === 0 ? TH.weightRoot : TH.weight,
    // com halo, o `line-through` sairia riscado de branco por cima da letra:
    // o contorno do papel também vale para a decoração. O risco então é
    // desenhado à parte, depois do texto, com a espessura do traço do tema.
    'text-decoration': n.status === 'done' && !halo ? 'line-through' : 'none',
    ...halo,
  }, g);
  n.lines.forEach((l, i) => { el('tspan', { x: left, y: ty + i * LH }, t).textContent = l.text; });
  if (n.status === 'done' && halo)
    n.lines.forEach((l, i) => el('path', {
      d: `M${left},${(ty + i * LH - 4).toFixed(1)} h${l.w.toFixed(1)}`,
      stroke: c.text, 'stroke-width': 1.5, 'stroke-linecap': 'round',
    }, g));

  if (n.noteLines) {
    const ny = ty + n.lines.length * LH + 1;
    const nt = el('text', { x: left, y: ny, fill: c.soft, 'font-family': TH.font, 'font-size': 11.5, ...halo }, g);
    n.noteLines.forEach((l, i) => { el('tspan', { x: left, y: ny + i * NOTE_LH }, nt).textContent = l.text; });
  }

  if (n.children.length) {
    const dir = outDir(n);
    const down = dir === 'down', back = dir === 'left';
    const tx = down ? n.w / 2 : back ? 0 : n.w;
    const tyy = down ? n.h : n.h / 2;
    const gt = el('g', { class: 'toggle' }, g);
    el('circle', { cx: tx, cy: tyy, r: 8, fill: c.fill, stroke: c.stroke, 'stroke-width': 1.5 }, gt);
    el('path', { d: `M${tx - 3.5},${tyy} h7` + (isCollapsed(n) ? ` M${tx},${tyy - 3.5} v7` : ''), stroke: c.stroke, 'stroke-width': 1.6, 'stroke-linecap': 'round' }, gt);
    if (isCollapsed(n)) {
      const lt = el('text', {
        x: down ? tx : tx + (back ? -14 : 14), y: down ? tyy + 24 : tyy + 4,
        fill: softOut, 'font-size': 11, 'font-family': TH.font,
        'text-anchor': down ? 'middle' : back ? 'end' : 'start',
        ...(TH.halo > 0 ? { stroke: TH.exportBg, 'stroke-width': TH.halo, 'paint-order': 'stroke' } : null),
      }, g);
      lt.textContent = `+${countDescendants(n)}`;
    }
  }

  // quem tem texto guardado mostra a marca; clicar nela abre o painel
  if (hasNote(n)) {
    const gm = el('g', { class: 'note-mark' }, g);
    el('title', {}, gm).textContent = 'Texto do nó — clique para abrir';
    el('circle', { cx: 11, cy: n.h, r: 7.5, fill: c.fill, stroke: c.stroke, 'stroke-width': 1.4 }, gm);
    el('path', { d: `M7.5,${n.h - 2.7} h7 M7.5,${n.h} h7 M7.5,${n.h + 2.7} h4.5`,
      fill: 'none', stroke: c.stroke, 'stroke-width': 1.3, 'stroke-linecap': 'round' }, gm);
  }

  if (TH.seal > 0 && n.accent) drawSeal(g, n);

  // ações que aparecem ao passar o mouse
  const acts = el('g', { class: 'actions' }, g);
  const btn = (dx, title, d, cls) => {
    const b = el('g', { class: `act ${cls}` }, acts);
    el('title', {}, b).textContent = title;
    el('circle', { cx: n.w - dx, cy: 0, r: 9.5, fill: c.fill, stroke: c.stroke, 'stroke-width': 1.4 }, b);
    el('path', { d, transform: `translate(${n.w - dx},0)`, stroke: c.stroke, 'stroke-width': 1.7, 'stroke-linecap': 'round', fill: 'none' }, b);
    return b;
  };
  btn(72, 'Puxar uma ligação até outro nó', 'M-4.5,0 h7.5 M1.2,-3.2 L4.5,0 L1.2,3.2', 'link');
  btn(50, 'Detalhes (botão direito)', 'M-4.5,0 h.1 M0,0 h.1 M4.5,0 h.1', 'more');
  btn(28, 'Adicionar filho', 'M-4,0 h8 M0,-4 v8', 'add');
  btn(6, 'Excluir nó e filhos', 'M-3.5,-3.5 L3.5,3.5 M3.5,-3.5 L-3.5,3.5', 'del');
}

// linhas de impacto: o recurso de quadrinho para dizer "olhe aqui" sem mudar
// de cor. Saem da borda do nó, não do centro — por isso passam pelo `formEdge`,
// que já sabe onde é a borda de cada forma.
function drawSpeedLines(g, n, col) {
  const gs = el('g', { class: 'speed' }, g);
  const cx = n.w / 2, cy = n.h / 2, s = seedOf(n.key || n.label);
  const N = 24;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + wobble(s + i) * .07;
    const [bx, by] = formEdge(cx, cy, n, a);
    const ux = Math.cos(a), uy = Math.sin(a), px = -uy, py = ux;
    const gap = 3.5 + (wobble(s + i * 3) * .5 + .5) * 3;
    const len = 9 + (wobble(s + i * 7) * .5 + .5) * 14;
    const hw = .9 + (wobble(s + i * 11) * .5 + .5) * 1.4;
    const ax = bx + ux * gap, ay = by + uy * gap;
    const ex = bx + ux * (gap + len), ey = by + uy * (gap + len);
    el('path', { d: `M${ax.toFixed(1)},${ay.toFixed(1)} L${(ex + px * hw).toFixed(1)},${(ey + py * hw).toFixed(1)} L${(ex - px * hw).toFixed(1)},${(ey - py * hw).toFixed(1)} Z`, fill: col }, gs);
  }
}

// Enso: o círculo de pincel, aberto. Começa carregado e termina seco — que é
// exatamente o que o `brushPath` já faz — então a abertura não é um enfeite,
// é onde o pincel deixou o papel. Marca a decisão sem precisar de outra forma.
const WASH = [.8, .54, .32, .17];
function drawEnso(g, n, col) {
  const cx = n.w / 2, cy = n.h / 2;
  const rx = n.w / 2 * 1.3, ry = n.h / 2 * 1.42;
  const s = seedOf(n.key || n.label);
  const a0 = -Math.PI * .58 + wobble(s) * .7;
  const span = Math.PI * 1.82;               // o que falta para fechar é a abertura
  const N = 44, pts = [];
  for (let i = 0; i <= N; i++) {
    const a = a0 + span * i / N;
    const k = 1 + .035 * Math.sin(a * 3 + s) + .022 * wobble(s + i);
    pts.push([cx + Math.cos(a) * rx * k, cy + Math.sin(a) * ry * k]);
  }
  el('path', { d: brushPath(pts, TH.edgeW * 2.6, s), fill: col, 'fill-opacity': .74, class: 'enso' }, g);
}

// O carimbo. Numa pintura de tinta a ênfase não é uma cor mais forte nem um
// traço mais grosso: é o selo vermelho que o autor apoia no canto — o único
// vermelho do desenho inteiro, e por isso o olho vai nele.
function drawSeal(g, n) {
  const s = seedOf(n.key || n.label), sz = 15;
  if (TH.shapes === 'rpg') return drawWaxSeal(g, n, s);
  const gs = el('g', {
    class: 'seal',
    transform: `translate(${(n.w - sz - 3).toFixed(1)},${(n.h - sz * .58).toFixed(1)}) rotate(${(wobble(s) * 5).toFixed(1)},${sz / 2},${sz / 2})`,
  }, g);
  el('rect', { width: sz, height: sz, rx: 1.4, fill: TH.accent }, gs);
  el('path', {                                // o entalhe: papel deixado à vista
    d: 'M3.6,4.4 h7.8 M3.6,7.6 h7.8 M7.5,3.6 v7.8 M3.6,10.8 h7.8',
    stroke: TH.exportBg, 'stroke-width': 1.25, fill: 'none', 'stroke-linecap': 'round',
  }, gs);
}

// lacre: a cera escorre irregular em volta do sinete, que leva uma estrela
function drawWaxSeal(g, n, s) {
  const gs = el('g', { class: 'seal', transform: `translate(${n.w - 3},${n.h - 2}) rotate(${(wobble(s) * 20).toFixed(1)})` }, g);
  const blob = Array.from({ length: 14 }, (_, i) => {
    const a = i / 14 * Math.PI * 2, r = 10 + wobble(s + i * 3.7) * 1.8;
    return [Math.cos(a) * r, Math.sin(a) * r];
  });
  el('path', { d: smoothPath(blob, true), fill: TH.accent }, gs);
  el('circle', { r: 6.4, fill: 'none', stroke: '#c8604a', 'stroke-width': 1 }, gs);
  el('path', { d: 'M0,-4.6 L1.3,-1.4 L4.6,-1.4 L2,.8 L3,4.2 L0,2.2 L-3,4.2 L-2,.8 L-4.6,-1.4 L-1.3,-1.4 Z', fill: '#e2a084' }, gs);
}

function countDescendants(n) {
  let c = 0;
  (function w(x) { for (const k of x.children) { c++; w(k); } })(n);
  return c;
}

/* ============================ 6. VIEWPORT ============================ */
function applyTransform() {
  gRoot.setAttribute('transform', `translate(${state.tx},${state.ty}) scale(${state.scale})`);
  if (state.editing) positionEditor();
}

// --- câmera: um único caminho para mover a vista, sempre interpolado
let camAnim = null;
function stopCam() { cancelAnimationFrame(camAnim); camAnim = null; }

function moveCam(tx, ty, scale, ms) {
  stopCam();
  if (!ms || REDUCED.matches) {
    state.tx = tx; state.ty = ty; state.scale = scale;
    return applyTransform();
  }
  const x0 = state.tx, y0 = state.ty, s0 = state.scale, t0 = performance.now();
  const step = (t) => {
    const k = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - k, 3);
    state.tx = x0 + (tx - x0) * e;
    state.ty = y0 + (ty - y0) * e;
    state.scale = s0 + (scale - s0) * e;
    applyTransform();
    if (k < 1) camAnim = requestAnimationFrame(step);
  };
  camAnim = requestAnimationFrame(step);
}

// enquadra uma caixa do grafo na área visível
function frameBox(b, { animate = true, maxScale = 1.4, ms = 320 } = {}) {
  const r = stage.getBoundingClientRect();
  if (!b || !r.width || !r.height) return;
  const s = Math.min(r.width / b.w, r.height / b.h, maxScale);
  moveCam((r.width - b.w * s) / 2 - b.x * s, (r.height - b.h * s) / 2 - b.y * s, s, animate ? ms : 0);
}

function fit(animate = false) {
  if (!state.bounds) return moveCam(0, 0, 1, 0);
  frameBox(state.bounds, { animate });
}

// caixa do nó com toda a subárvore visível (nós colapsados não contam)
function subtreeBounds(n, pad = 56) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  (function w(m) {
    x0 = Math.min(x0, m.x); y0 = Math.min(y0, m.y);
    x1 = Math.max(x1, m.x + m.w); y1 = Math.max(y1, m.y + m.h);
    kids(m).forEach(w);
  })(n);
  return { x: x0 - pad, y: y0 - pad, w: x1 - x0 + pad * 2, h: y1 - y0 + pad * 2 };
}

function boxVisible(b, margin = 0) {
  const r = stage.getBoundingClientRect();
  const x1 = state.tx + b.x * state.scale, y1 = state.ty + b.y * state.scale;
  return x1 >= margin && y1 >= margin
      && x1 + b.w * state.scale <= r.width - margin
      && y1 + b.h * state.scale <= r.height - margin;
}

// Segue o que está sendo escrito: enquadra o nó do cursor com os filhos dele.
// Numa folha, sobe um nível — o que interessa é o contexto da indentação atual.
const FOCUS_MAX_SCALE = 1.25;
function focusNode(n, { animate = true } = {}) {
  if (!n || pointer || state.editing) return;
  const target = kids(n).length ? n : (n.parent && n.parent.depth >= 0 ? n.parent : n);
  const b = subtreeBounds(target);
  const r = stage.getBoundingClientRect();
  if (!r.width || !r.height) return;
  const s = Math.min(r.width / b.w, r.height / b.h, FOCUS_MAX_SCALE);
  // já dá para ver tudo e o zoom mal mudaria: não mexe a tela à toa
  if (boxVisible(b) && Math.abs(s - state.scale) / state.scale < 0.25) return;
  frameBox(b, { animate, maxScale: FOCUS_MAX_SCALE });
}

// linha do documento sob o cursor (numa linha dobrada, a do nó que a contém)
function caretDocLine() {
  const r = state.rows[state.caretRow];
  if (!r) return -1;
  return r.doc >= 0 ? r.doc : (state.rows[state.caretRow - 1]?.doc ?? -1);
}

const caretNode = () => { const l = caretDocLine(); return l < 0 ? null : state.nodes.find((x) => x.line === l); };

// Escrever dentro de um ramo colapsado é escrever no escuro: o nó nem entra no
// layout, então não há o que destacar nem para onde levar a câmera. Abre o
// caminho do cursor até ele — só os ancestrais, porque um colapso no próprio
// nó em que se digita foi uma decisão explícita e continua valendo.
// Devolve se mexeu em algo; quem chama decide quando redesenhar.
function revealCaretBranch() {
  if (!state.collapsed.size) return false;      // o caso comum não custa nada
  const line = caretDocLine();
  if (line < 0) return false;
  const n = nodeAtLine(parse(state.doc).root, line);
  if (!n) return false;
  let changed = false;
  for (let p = n.parent; p && p.depth >= 0; p = p.parent)
    if (state.collapsed.delete(p.key)) changed = true;
  if (changed) saveCollapsed();
  return changed;
}

function followCaret() { focusNode(caretNode()); }

function zoomAt(factor, px, py) {
  stopCam();
  const s = Math.min(3, Math.max(0.15, state.scale * factor));
  const k = s / state.scale;
  state.tx = px - (px - state.tx) * k;
  state.ty = py - (py - state.ty) * k;
  state.scale = s;
  applyTransform();
}

function ensureVisible(n, margin = 70) {
  const r = stage.getBoundingClientRect();
  const x1 = state.tx + n.x * state.scale, x2 = x1 + n.w * state.scale;
  const y1 = state.ty + n.y * state.scale, y2 = y1 + n.h * state.scale;
  let dx = 0, dy = 0;
  if (x1 < margin) dx = margin - x1; else if (x2 > r.width - margin) dx = r.width - margin - x2;
  if (y1 < margin) dy = margin - y1; else if (y2 > r.height - margin) dy = r.height - margin - y2;
  if (dx || dy) { stopCam(); state.tx += dx; state.ty += dy; applyTransform(); }
}

function toGraph(ev) {
  const r = stage.getBoundingClientRect();
  return { x: (ev.clientX - r.left - state.tx) / state.scale, y: (ev.clientY - r.top - state.ty) / state.scale };
}

stage.addEventListener('wheel', (ev) => {
  ev.preventDefault();
  const r = stage.getBoundingClientRect();
  if (ev.ctrlKey || Math.abs(ev.deltaY) > 40 || ev.deltaMode === 1) zoomAt(ev.deltaY < 0 ? 1.12 : 1 / 1.12, ev.clientX - r.left, ev.clientY - r.top);
  else { stopCam(); state.tx -= ev.deltaX; state.ty -= ev.deltaY; applyTransform(); }
}, { passive: false });

/* ============================ 7. NÓS INTERATIVOS ============================ */
function recOf(node) { return [...dom.values()].find((r) => r.node === node); }
function nodeAt(p, skip) {
  for (let i = state.nodes.length - 1; i >= 0; i--) {
    const n = state.nodes[i];
    if (n === skip || inSubtree(n, skip)) continue;
    if (p.x >= n.x && p.x <= n.x + n.w && p.y >= n.y && p.y <= n.y + n.h) return n;
  }
  return null;
}
// a aresta sob o ponteiro, pela faixa larga de clique
function edgeUnder(ev) {
  const h = ev.target.closest?.('.edge-hit');
  return h ? edges.find((e) => e.hit === h) : null;
}

function inSubtree(n, root) {
  for (let p = n; p; p = p.parent) if (p === root) return true;
  return false;
}

let pointer = null;
stage.addEventListener('pointerdown', (ev) => {
  if (ev.button !== 0 || ev.target.closest('.stage-ui')) return;
  const g = ev.target.closest('.node');
  const rec = g && [...dom.values()].find((r) => r.g === g);
  const act = ev.target.closest('.act');

  if (rec && act) {
    ev.stopPropagation();
    if (act.classList.contains('link')) return startLink(rec, ev);
    if (act.classList.contains('add')) addChild(rec.node);
    else if (act.classList.contains('more')) { selectNode(rec.node, true); openMenu(rec.node, ev.clientX, ev.clientY); }
    else removeNode(rec.node);
    return;
  }
  if (rec && ev.target.closest('.toggle')) {
    const k = rec.node.key;
    state.collapsed.has(k) ? state.collapsed.delete(k) : state.collapsed.add(k);
    saveCollapsed();
    render({ animate: true });
    return;
  }
  if (rec && ev.target.closest('.note-mark')) { ev.stopPropagation(); openNotes(rec.node); return; }
  if (rec && ev.target.closest('.check')) { cycleStatus(rec.node); return; }

  commitEdit();
  stage.setPointerCapture(ev.pointerId);
  // a aresta sob o clique só abre o painel se o gesto não virar arrasto: assim
  // ainda dá para empurrar o palco a partir de cima de uma aresta
  pointer = rec
    ? { kind: 'node', rec, sx: ev.clientX, sy: ev.clientY, ox: 0, oy: 0, moved: false }
    : { kind: 'pan', edge: edgeUnder(ev), sx: ev.clientX - state.tx, sy: ev.clientY - state.ty, moved: false };
  if (pointer.kind === 'node') {
    const p = toGraph(ev);
    pointer.ox = p.x - rec.cx; pointer.oy = p.y - rec.cy;
  } else stage.classList.add('panning');
});

// Puxar a ligação: um traço solto acompanha o ponteiro até um nó aceitá-lo.
function startLink(rec, ev) {
  commitEdit();
  closeMenu();
  stage.setPointerCapture(ev.pointerId);
  pointer = {
    kind: 'link', rec, target: null,
    draft: el('path', { class: 'link-draft', fill: 'none', stroke: TH.accent,
      'stroke-width': 1.8, 'stroke-dasharray': '5 4', 'stroke-linecap': 'round' }, gLinks),
  };
  drawDraft(ev);
}

function drawDraft(ev) {
  const rec = pointer.rec, a = rec.node;
  const p = toGraph(ev);
  const acx = rec.cx + a.w / 2, acy = rec.cy + a.h / 2;
  const [x1, y1] = formEdge(acx, acy, a, Math.atan2(p.y - acy, p.x - acx));
  pointer.draft.setAttribute('d', `M${x1},${y1} L${p.x.toFixed(2)},${p.y.toFixed(2)}`);

  const t = nodeAt(p, null);
  const target = t === a ? null : t;
  if (pointer.target !== target) {
    if (pointer.target) recOf(pointer.target)?.g.classList.remove('drop');
    pointer.target = target;
    if (target) recOf(target)?.g.classList.add('drop');
  }
}

function endLink(p) {
  p.draft.remove();
  if (p.target) recOf(p.target)?.g.classList.remove('drop');
}

stage.addEventListener('pointermove', (ev) => {
  if (!pointer) return;
  if (pointer.kind === 'link') return drawDraft(ev);
  if (pointer.kind === 'pan') {
    stopCam();
    state.tx = ev.clientX - pointer.sx; state.ty = ev.clientY - pointer.sy;
    pointer.moved = true;
    applyTransform();
    return;
  }
  if (!pointer.moved && Math.hypot(ev.clientX - pointer.sx, ev.clientY - pointer.sy) < 5) return;
  const rec = pointer.rec;

  if (!pointer.moved) {          // o gesto virou arrasto: levanta o nó
    pointer.moved = true;
    rec.dragging = true;
    rec.g.classList.add('dragging');
    gNodes.appendChild(rec.g);   // e passa a ficar por cima dos outros
    // a subárvore vai junto, apagada: parada no lugar, ela faz as arestas
    // esticarem sozinhas até o outro canto do palco
    pointer.crew = [...dom.values()]
      .filter((r) => r !== rec && r.node && inSubtree(r.node, rec.node))
      .map((r) => {
        r.dragging = true;
        r.g.classList.add('trailing');
        return { r, dx: r.cx - rec.cx, dy: r.cy - rec.cy };
      });
    animLift(rec, 1);
  }

  const p = toGraph(ev);
  rec.cx = p.x - pointer.ox; rec.cy = p.y - pointer.oy;
  place(rec);
  for (const c of pointer.crew) { c.r.cx = rec.cx + c.dx; c.r.cy = rec.cy + c.dy; place(c.r); }
  drawEdges();

  const target = nodeAt(p, rec.node);
  if (pointer.target !== target) {
    if (pointer.target) recOf(pointer.target)?.g.classList.remove('drop');
    pointer.target = target;
    if (target) recOf(target)?.g.classList.add('drop');
  }
});

stage.addEventListener('pointerup', (ev) => {
  stage.classList.remove('panning');
  if (stage.hasPointerCapture(ev.pointerId)) stage.releasePointerCapture(ev.pointerId);
  const p = pointer; pointer = null;
  if (!p) return;
  if (p.kind === 'link') {
    endLink(p);
    if (p.target) linkNodes(p.rec.node, p.target);
    return;
  }
  if (p.kind === 'pan') {
    if (!p.moved && p.edge) openEdgeMenu(p.edge, ev.clientX, ev.clientY);
    return;
  }

  releaseDrag(p);
  if (p.target) recOf(p.target)?.g.classList.remove('drop');

  if (!p.moved) { selectNode(p.rec.node, true); return; }
  reparent(p.rec.node, p.target);
});

// devolve o nó e a subárvore ao estado normal — o tween só mexe em quem não
// está sendo arrastado, então isto precisa vir antes de qualquer render
function releaseDrag(p) {
  p.rec.dragging = false;
  p.rec.g.classList.remove('dragging');
  for (const c of (p.crew || [])) { c.r.dragging = false; c.r.g.classList.remove('trailing'); }
  animLift(p.rec, 0);
}
stage.addEventListener('pointercancel', (ev) => {
  stage.classList.remove('panning');
  if (stage.hasPointerCapture(ev.pointerId)) stage.releasePointerCapture(ev.pointerId);
  const p = pointer; pointer = null;
  if (p && p.kind === 'link') return endLink(p);
  if (!p || p.kind !== 'node') return;
  if (p.target) recOf(p.target)?.g.classList.remove('drop');
  releaseDrag(p);
  render({ animate: true, spring: true });   // volta para o lugar de origem
});

stage.addEventListener('dblclick', (ev) => {
  if (ev.target.closest('.stage-tools')) return;
  const n = nodeAt(toGraph(ev), null);
  if (n) startEdit(n);
});

// selecionar não rouba o foco para o textarea: o teclado continua servindo ao grafo
function selectNode(n, reveal) {
  state.selected = n.key;
  ensureVisible(n);
  if (reveal && n.line >= 0) {
    revealLine(n.line);                 // se estiver dobrado, abre para mostrar
    const row = rowOfDoc(n.line);
    if (row >= 0) {
      input.scrollTop = Math.max(0, row * ROW_H - input.clientHeight / 2);
      syncScroll();
      markRow(row);
      updateCrumbs();
    }
  }
  for (const r of dom.values()) r.g.classList.toggle('sel', r.key === state.selected);
}

/* ---------- edição no próprio nó ---------- */
function startEdit(n) {
  commitEdit();
  const rec = recOf(n);
  if (!rec) return;
  ensureVisible(n);
  const box = document.createElement('input');
  box.className = 'node-edit';
  box.value = n.label;
  stage.appendChild(box);
  state.editing = { node: n, rec, box };
  positionEditor();
  box.focus();
  box.select();
  box.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); const node = state.editing.node; commitEdit(); addSibling(node); }
    else if (e.key === 'Escape') {
      e.preventDefault();
      const b = state.editing.box;
      state.editing = null;   // zera antes de remover: o blur dispararia o commit
      b.remove();
    }
    else if (e.key === 'Tab') { e.preventDefault(); const node = state.editing.node; commitEdit(); addChild(node); }
  });
  // o clique que abriu o editor ainda vai terminar e roubaria o foco:
  // só aceita o blur depois que o campo estiver de fato assentado
  let armed = false;
  setTimeout(() => { armed = true; }, 200);
  box.addEventListener('blur', () => { armed ? commitEdit() : box.focus(); });
}

function positionEditor() {
  const { rec, node, box } = state.editing;
  const s = state.scale;
  box.style.left   = (state.tx + rec.cx * s) + 'px';
  box.style.top    = (state.ty + (rec.cy + node.h / 2 - 15) * s) + 'px';
  box.style.width  = (node.w * s) + 'px';
  box.style.fontSize = (13.5 * s) + 'px';
  box.style.height = (30 * s) + 'px';
}

function commitEdit() {
  if (!state.editing) return;
  const { node, box } = state.editing;
  state.editing = null;
  const label = box.value.trim();
  box.remove();
  if (label && label !== node.label) rewriteLine(node, { label });
}

/* ============================ 8. DOCUMENTO, VISTA E DOBRAS ============================ */
// state.doc é o texto inteiro — a fonte da verdade. A caixa de texto mostra uma
// *vista* dele: com um nó dobrado, seus filhos saem da tela e viram "⋯ N linhas".
const history = [];
const FOLD_RE = /^\s*⋯ \d+ linhas?$/;

// vista -> documento: cada marcador devolve o bloco guardado, na ordem
function expand(view) {
  if (!state.folds.length) return view;
  const out = [];
  let f = 0;
  for (const l of view.split('\n')) {
    if (FOLD_RE.test(l)) { const b = state.folds[f++]; if (b) out.push(...b.lines); }
    else out.push(l);
  }
  return out.join('\n');
}

// documento -> vista: refeita só em ações explícitas, nunca enquanto se digita
function viewFromDoc() {
  const doc = state.doc.split('\n');
  const { root } = parse(state.doc);
  const foldAt = new Map();
  (function w(n) {
    for (const k of n.children) {
      if (k.children.length && state.folded.has(k.path)) foldAt.set(k.line, blockEnd(k));
      w(k);
    }
  })(root);

  const view = [];
  state.folds = [];
  for (let i = 0; i < doc.length;) {
    view.push(doc[i]);
    if (foldAt.has(i)) {
      const lines = doc.slice(i + 1, foldAt.get(i) + 1);
      state.folds.push({ lines });
      view.push(' '.repeat(indentOf(doc[i]) + 2) + `⋯ ${lines.length} ${lines.length === 1 ? 'linha' : 'linhas'}`);
      i = foldAt.get(i) + 1;
    } else i++;
  }
  input.value = view.join('\n');
}

// metadados por linha visível: número real da linha, se pode dobrar, se está dobrada
function computeRows() {
  const { root } = parse(state.doc);
  const withKids = new Map();
  (function w(n) { for (const k of n.children) { if (k.children.length) withKids.set(k.line, k.path); w(k); } })(root);

  const rows = [];
  let d = 0, f = 0;
  for (const l of input.value.split('\n')) {
    if (FOLD_RE.test(l)) {
      const b = state.folds[f++];
      rows.push({ doc: -1, hidden: b ? b.lines.length : 0 });
      d += b ? b.lines.length : 0;
    } else {
      rows.push({ doc: d, path: withKids.get(d) || null, folded: false });
      d++;
    }
  }
  for (let i = 0; i < rows.length; i++) if (rows[i + 1] && rows[i + 1].doc === -1) rows[i].folded = true;
  return rows;
}

const flatten = (root) => { const out = []; (function w(n) { for (const k of n.children) { out.push(k); w(k); } })(root); return out; };
const nodeAtLine = (root, line) => flatten(root).find((n) => n.line === line) || null;

// depois de reordenar linhas, reancora as dobras nos nós que se moveram
function remapFolds(newText, mapLine) {
  if (!state.folded.size) return;
  const before = flatten(parse(state.doc).root);
  const after = parse(newText).root;
  const next = new Set();
  for (const n of before) {
    if (!state.folded.has(n.path)) continue;
    const m = nodeAtLine(after, mapLine(n.line));
    if (m) next.add(m.path);
  }
  state.folded = next;
  saveFolds();
}

function toggleFold(path) {
  state.folded.has(path) ? state.folded.delete(path) : state.folded.add(path);
  saveFolds();
  viewFromDoc();
  paint();
}

const saveFolds = () => touch({ folds: [...state.folded] });
const rowOfDoc = (docLine) => state.rows.findIndex((r) => r.doc === docLine);

// abre as dobras necessárias para que uma linha do documento volte a aparecer
function revealLine(docLine) {
  if (!state.folded.size || rowOfDoc(docLine) >= 0) return false;
  const { root } = parse(state.doc);
  let changed = false;
  (function w(n) {
    for (const k of n.children) {
      if (k.children.length && state.folded.has(k.path) && docLine > k.line && docLine <= blockEnd(k)) {
        state.folded.delete(k.path); changed = true;
      }
      w(k);
    }
  })(root);
  if (changed) { saveFolds(); viewFromDoc(); paint(); }
  return changed;
}

// Toda ação no grafo termina aqui: escreve no documento e refaz a vista.
function setDoc(text, { animate = true, record = true, spring = false } = {}) {
  if (record && text !== state.doc) {
    history.push(state.doc);
    if (history.length > 60) history.shift();
    $('#undo').disabled = false;
  }
  state.doc = text;
  viewFromDoc();
  paint();
  touch({ doc: state.doc });
  render({ animate, spring });
}

// o usuário digitou: a vista manda, o documento é reconstruído a partir dela
function syncFromView() {
  state.doc = expand(input.value);
  state.wantFollow = true;
  paint();
  revealCaretBranch();   // antes do render: assim o grafo é desenhado já aberto
  save();
  rerender();
}

function blockEnd(n) {
  let last = n.line;
  (function w(x) { for (const k of x.children) { last = Math.max(last, k.line); w(k); } })(n);
  return last;
}

function lineFor(n, over = {}) {
  const v = {
    label: n.label, status: n.status, note: n.note, accent: n.accent,
    shape: n.shape, color: n.color, formMod: n.formMod, ...over,
  };
  let s = '';
  if (v.shape === 'diamond') s += '? ';
  else if (v.shape === 'round') s += '> ';
  if (v.status === 'todo') s += '( ) ';
  else if (v.status === 'done') s += '(x) ';
  if (v.accent) s += '! ';
  s += v.label;
  if (n.hasId) s += ' #' + n.id;
  for (const r of n.refs) s += ' @' + r;
  if (v.color) s += ' ~' + v.color;
  if (v.formMod) s += ' ~' + v.formMod;
  if (v.note) s += ' :: ' + v.note;
  return s;
}

function rewriteLine(n, over) {
  const lines = state.doc.split('\n');
  lines[n.line] = ' '.repeat(indentOf(lines[n.line])) + lineFor(n, over);
  setDoc(lines.join('\n'), { animate: false });
}

function cycleStatus(n) {
  rewriteLine(n, { status: n.status === 'done' ? 'todo' : 'done' });
}

function addChild(n) {
  const lines = state.doc.split('\n');
  const at = n.children.length ? blockEnd(n) + 1 : n.line + 1;
  lines.splice(at, 0, ' '.repeat(indentOf(lines[n.line]) + 2) + 'Novo nó');
  state.collapsed.delete(n.key);
  state.pendingEdit = at;
  setDoc(lines.join('\n'));
}

function addSibling(n) {
  if (!n.parent || n.parent.depth < 0) {
    const lines = state.doc.split('\n');
    const at = blockEnd(n) + 1;
    lines.splice(at, 0, 'Novo nó');
    state.pendingEdit = at;
    return setDoc(lines.join('\n'));
  }
  const lines = state.doc.split('\n');
  const at = blockEnd(n) + 1;
  lines.splice(at, 0, ' '.repeat(indentOf(lines[n.line])) + 'Novo nó');
  state.pendingEdit = at;
  setDoc(lines.join('\n'));
}

function removeNode(n) {
  const lines = state.doc.split('\n');
  const s = n.line, e = blockEnd(n);
  lines.splice(s, e - s + 1);
  if (state.selected === n.key) state.selected = null;
  setDoc(lines.join('\n'));
}

// arrastar e soltar: o bloco inteiro (nó + descendentes) muda de pai
function reparent(n, target) {
  // solto onde não vale (dentro da própria subárvore, ou de volta no mesmo pai):
  // não muda nada, mas o nó volta para o lugar com a mesma mola do acerto
  if (target && inSubtree(target, n)) return render({ animate: true, spring: true });
  if (target === n.parent && n.parent.depth >= 0) return render({ animate: true, spring: true });

  const lines = state.doc.split('\n');
  const s = n.line, e = blockEnd(n);
  const block = lines.slice(s, e + 1);
  const base = indentOf(block[0]);
  const newIndent = target ? indentOf(lines[target.line]) + 2 : 0;
  const delta = newIndent - base;
  const moved = block.map((l) => (l.trim() ? ' '.repeat(Math.max(0, indentOf(l) + delta)) + l.trimStart() : l));

  const rest = [...lines.slice(0, s), ...lines.slice(e + 1)];
  let at = target ? blockEnd(target) + 1 : lines.length;
  if (at > e) at -= block.length;
  rest.splice(at, 0, ...moved);
  if (target) state.collapsed.delete(target.key);
  state.landing = at;                 // onde o bloco caiu, para o pouso piscar lá
  setDoc(rest.join('\n'), { spring: true });
}

// desfazer só cobre o que veio do grafo: digitar no texto mantém o desfazer do navegador
// ---- ligações @id ----------------------------------------------------------
// Puxar a seta de um nó até outro escreve duas coisas no texto: um `#id` no
// destino (se ele ainda não tiver nome) e um `@id` na origem. O grafo continua
// sendo só uma vista do texto — a ligação nova aparece porque o texto mudou.
function addToken(line, tok) {
  const i = line.indexOf('::');              // a nota fica sempre por último
  return i < 0 ? line.trimEnd() + ' ' + tok
               : line.slice(0, i).trimEnd() + ' ' + tok + ' ' + line.slice(i);
}

function slugId(label, taken) {
  const base = label.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 16) || 'no';
  let id = base;
  for (let i = 2; taken.has(id); i++) id = `${base}-${i}`;
  return id;
}

function linkNodes(from, to) {
  if (from === to) return;
  const lines = state.doc.split('\n');
  let id = to.hasId ? to.id : null;
  if (!id) {
    id = slugId(to.label, new Set([...state.doc.matchAll(/#([\w-]+)/g)].map((m) => m[1])));
    lines[to.line] = addToken(lines[to.line], '#' + id);
  }
  if (from.refs.includes(id)) return;        // essa ligação já existe
  lines[from.line] = addToken(lines[from.line], '@' + id);
  state.landing = to.line;      // o pouso pisca em quem acabou de receber a ligação
  setDoc(lines.join('\n'), { spring: true });
}

function removeLink(e) {
  const n = flatten(parse(state.doc).root).find((x) => x.path === e.from);
  if (!n) return;
  const lines = state.doc.split('\n');
  lines[n.line] = lines[n.line].replace(new RegExp(`\\s*@${e.ref}(?![\\w-])`), '');
  setDoc(lines.join('\n'));
}

function undo() {
  const prev = history.pop();
  if (prev == null) return;
  $('#undo').disabled = history.length === 0;
  setDoc(prev, { record: false });
}

/* ============================ 9. PAINEL DE DETALHES ============================ */
// Botão direito (ou o botão "⋯") abre o painel: mostra o que o nó é e deixa
// trocar forma, cor e marcas. Tudo continua sendo escrito de volta no texto.
const FORM_ICONS = {
  retangulo:   '<rect x="2.5" y="5" width="15" height="10" rx="2.5"/>',
  arredondado: '<rect x="2.5" y="5" width="15" height="10" rx="5"/>',
  losango:     '<path d="M10,4 L17,10 L10,16 L3,10 Z"/>',
  hexagono:    '<path d="M6,5 H14 L17.5,10 L14,15 H6 L2.5,10 Z"/>',
};
const FORM_NAMES = { retangulo: 'Retângulo', arredondado: 'Cápsula', losango: 'Losango', hexagono: 'Hexágono' };

let menu = null;

function closeMenu() {
  if (!menu) return;
  menu.el.remove();
  menu = null;
  if (state.hotEdge) {
    state.hotEdge = null;
    gHits.querySelectorAll('.on').forEach((h) => h.classList.remove('on'));
  }
  document.removeEventListener('pointerdown', onOutside, true);
  window.removeEventListener('keydown', onMenuKey, true);
}

function onOutside(e) { if (menu && !menu.el.contains(e.target)) closeMenu(); }
function onMenuKey(e) { if (e.key === 'Escape' && menu) { e.stopPropagation(); closeMenu(); } }

// a casca do painel flutuante: quem chama só preenche o conteúdo
function menuShell(x, y) {
  if (!menu) {
    const el = document.createElement('div');
    el.className = 'menu';
    document.body.appendChild(el);
    menu = { el };
    document.addEventListener('pointerdown', onOutside, true);
    window.addEventListener('keydown', onMenuKey, true);
  }
  menu.x = x; menu.y = y;
  return menu.el;
}

function menuPlace() {
  const r = menu.el.getBoundingClientRect();
  menu.el.style.left = Math.min(menu.x, innerWidth - r.width - 12) + 'px';
  menu.el.style.top = Math.min(menu.y, innerHeight - r.height - 12) + 'px';
}

function openMenu(n, x, y) {
  menuShell(x, y);
  menu.line = n.line;
  buildMenu(n);
  menuPlace();
}

// cada mudança reescreve a linha e recarrega o painel com o nó já atualizado
function menuApply(over) {
  const n = state.nodes.find((x) => x.line === menu.line);
  if (!n) return closeMenu();
  rewriteLine(n, over);
  const after = state.nodes.find((x) => x.line === menu.line);
  after ? buildMenu(after) : closeMenu();
}

function buildMenu(n) {
  const total = countDescendants(n);
  const chip = (on, label, title) => `<button class="chip${on ? ' on' : ''}" data-mark="${label}" title="${title}">${label}</button>`;

  menu.el.innerHTML = `
    <div class="menu-head">
      <b>${ESC(n.label)}</b>
      <span>nível ${n.depth + 1} · ${n.children.length} ${n.children.length === 1 ? 'filho' : 'filhos'}${total > n.children.length ? ` (${total} na subárvore)` : ''} · linha ${n.line + 1}</span>
    </div>

    <div class="menu-sec">
      <h4>Forma</h4>
      <div class="menu-row">
        <button class="chip${n.formMod ? '' : ' on'}" data-form="" title="Segue o marcador da linha">Auto</button>
        ${FORMS.map((f) => `<button class="ico${n.formMod === f ? ' on' : ''}" data-form="${f}" title="${FORM_NAMES[f]}">
          <svg viewBox="0 0 20 20" width="20" height="20">${FORM_ICONS[f]}</svg></button>`).join('')}
      </div>
    </div>

    <div class="menu-sec">
      <h4>Cor</h4>
      <div class="menu-row">
        <button class="chip${n.color ? '' : ' on'}" data-color="" title="Segue o ramo">Auto</button>
        ${Object.keys(COLORS).map((c) => {
          const pal = palette(0, false, c);
          return `<button class="sw${n.color === c ? ' on' : ''}" data-color="${c}" title="${c[0].toUpperCase() + c.slice(1)}"
            style="--sw-fill:${pal.fill};--sw-line:${pal.stroke}"></button>`;
        }).join('')}
      </div>
    </div>

    <div class="menu-sec">
      <h4>Marcas</h4>
      <div class="menu-row">
        ${chip(n.accent, 'Destaque', 'Marcador ! — borda forte e outro matiz')}
        ${chip(n.status === 'todo', 'Pendente', 'Marcador ( )')}
        ${chip(n.status === 'done', 'Concluída', 'Marcador (x)')}
        ${chip(n.shape === 'diamond', 'Decisão', 'Marcador ?')}
        ${chip(n.shape === 'round', 'Ação', 'Marcador >')}
      </div>
    </div>

    <div class="menu-sec">
      <h4>Nota <em>uma linha, dentro do nó</em></h4>
      <input class="menu-note" value="${ESC(n.note || '')}" placeholder="linha menor dentro do nó">
    </div>

    <div class="menu-sec">
      <h4>Texto <em>Markdown, no painel da direita</em></h4>
      <div class="menu-row">
        <button class="chip${hasNote(n) ? ' on' : ''}" data-notes>${hasNote(n) ? 'Abrir texto' : 'Escrever um texto'}</button>
      </div>
    </div>

    <div class="menu-foot">
      <button data-do="child">+ Filho</button>
      <button data-do="sibling">+ Irmão</button>
      <button data-do="rename">Renomear</button>
      <button data-do="delete" class="danger">Excluir</button>
    </div>`;

  menu.el.querySelectorAll('[data-form]').forEach((b) => {
    b.onclick = () => menuApply({ formMod: b.dataset.form || null });
  });
  menu.el.querySelectorAll('[data-color]').forEach((b) => {
    b.onclick = () => menuApply({ color: b.dataset.color || null });
  });
  menu.el.querySelectorAll('[data-mark]').forEach((b) => {
    b.onclick = () => menuApply({
      Destaque:  { accent: !n.accent },
      Pendente:  { status: n.status === 'todo' ? null : 'todo' },
      Concluída: { status: n.status === 'done' ? null : 'done' },
      Decisão:   { shape: n.shape === 'diamond' ? 'rect' : 'diamond' },
      Ação:      { shape: n.shape === 'round' ? 'rect' : 'round' },
    }[b.dataset.mark]);
  });

  const note = menu.el.querySelector('.menu-note');
  const commitNote = () => { if (note.value.trim() !== (n.note || '')) menuApply({ note: note.value.trim() || null }); };
  note.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); commitNote(); } };
  note.onblur = commitNote;

  menu.el.querySelector('[data-notes]').onclick = () => { closeMenu(); openNotes(n); };

  menu.el.querySelectorAll('[data-do]').forEach((b) => {
    b.onclick = () => {
      const act = b.dataset.do;
      closeMenu();
      if (act === 'child') addChild(n);
      else if (act === 'sibling') addSibling(n);
      else if (act === 'rename') startEdit(n);
      else removeNode(n);
    };
  });
}

/* ---------- painel de uma aresta ---------- */
// Clicar na aresta abre isto. O que se escolhe aqui vale só para ela; o painel
// de arranjo continua sendo o padrão de todas as outras.
function markHotEdge() {
  for (const e of edges) e.hit?.classList.toggle('on', e.key === state.hotEdge);
}

function openEdgeMenu(e, x, y) {
  state.hotEdge = e.key;
  markHotEdge();
  menuShell(x, y);
  menu.line = null;
  buildEdgeMenu(e);
  menuPlace();
}

function setEdge(e, patch) {
  state.edges.set(e.key, { ...(state.edges.get(e.key) || {}), ...patch });
  saveEdges();
  render();
  markHotEdge();
  buildEdgeMenu(e);
}

function buildEdgeMenu(e) {
  const o = edgeOpts(e.key, e.base);
  const own = state.edges.has(e.key);
  const row = (attr, list, cur) => list.map((i) =>
    `<button class="chip${i.id === cur ? ' on' : ''}" data-${attr}="${i.id}" title="${i.title || i.name}">${i.name}</button>`).join('');

  menu.el.innerHTML = `
    <div class="menu-head">
      <b>${ESC(e.title)}</b>
      <span>${e.cross ? `ligação @${ESC(e.ref)}` : 'aresta'} · ${own ? 'estilo próprio' : 'seguindo o padrão'}</span>
    </div>

    ${e.cross ? '' : `<div class="menu-sec"><h4>Traçado</h4><div class="menu-row">${row('ekind', EDGE_STYLES, o.edge)}</div></div>`}
    <div class="menu-sec"><h4>Traço</h4><div class="menu-row">${row('edash', DASH_STYLES, o.dash)}</div></div>
    <div class="menu-sec"><h4>Ponta</h4><div class="menu-row">${row('earrow', ARROW_KINDS, o.arrow)}</div></div>
    <div class="menu-sec"><h4>Espessura</h4><div class="menu-row">${row('ewidth', WIDTH_KINDS, o.width)}</div></div>

    <div class="menu-foot">
      ${e.cross
        ? `<button data-eclear${own ? '' : ' disabled'}>Voltar ao padrão</button>
           <button class="danger" data-eunlink>Remover ligação</button>`
        : `<button data-eall title="Usa este estilo como padrão e limpa as personalizações">Aplicar a todas</button>
           <button data-eclear${own ? '' : ' disabled'}>Voltar ao padrão</button>`}
    </div>`;

  for (const [attr, prop] of [['ekind', 'edge'], ['edash', 'dash'], ['earrow', 'arrow'], ['ewidth', 'width']])
    menu.el.querySelectorAll(`[data-${attr}]`).forEach((b) => {
      b.onclick = () => setEdge(e, { [prop]: b.dataset[attr] });
    });

  menu.el.querySelector('[data-eall]')?.addEventListener('click', () => {
    state.edges.clear();
    saveEdges();
    setLayout({ edge: o.edge, dash: o.dash, arrow: o.arrow, width: o.width }, { refit: false });
    markHotEdge();
    buildEdgeMenu(e);
  });
  menu.el.querySelector('[data-eclear]').onclick = () => {
    state.edges.delete(e.key);
    saveEdges();
    render();
    markHotEdge();
    buildEdgeMenu(e);
  };
  menu.el.querySelector('[data-eunlink]')?.addEventListener('click', () => {
    closeMenu();
    removeLink(e);
  });
}

// O palco é uma tela: o botão direito abre o painel do nó e, no vazio, não faz
// nada — nunca o menu do navegador nem a seleção dos rótulos.
stage.addEventListener('contextmenu', (ev) => {
  if (ev.target.closest('.stage-ui')) return;
  ev.preventDefault();
  const e = edgeUnder(ev);
  if (e) return openEdgeMenu(e, ev.clientX, ev.clientY);
  const n = nodeAt(toGraph(ev), null);
  if (!n) return closeMenu();
  selectNode(n, true);
  openMenu(n, ev.clientX, ev.clientY);
});
// um clique com o botão direito não deve deixar seleção para trás
stage.addEventListener('pointerdown', (ev) => {
  if (ev.button === 2) getSelection()?.removeAllRanges();
});
stage.addEventListener('wheel', () => { closeMenu(); closePop(); }, { passive: true });

/* ============================ 10. EDITOR DE TEXTO ============================ */
const ROW_H = 22;

const guides = (lead) => {
  let out = '';
  for (let i = 0; i < lead.length; i += 2) out += `<span class="ind">${lead.slice(i, i + 2)}</span>`;
  return out;
};

function paint() {
  state.rows = computeRows();
  const lines = input.value.split('\n');

  highlight.innerHTML = lines.map((raw, i) => {
    if (state.rows[i] && state.rows[i].doc === -1) {
      const lead = raw.match(/^\s*/)[0];
      return guides(lead) + `<span class="fx">${ESC(raw.trim())}</span>`;
    }
    if (/^\s*\/\//.test(raw)) return `<span class="cm">${ESC(raw) || ' '}</span>`;
    const lead = raw.match(/^\s*/)[0];
    const body = ESC(raw.slice(lead.length))
      .replace(/(::.*)$/, '<span class="nt">$1</span>')
      .replace(/#([\w-]+)/g, '<span class="id">#$1</span>')
      .replace(/@([\w-]+)/g, '<span class="rf">@$1</span>')
      .replace(/~([\wáâãéêíóôõúç-]+)/gi, '<span class="mo">~$1</span>')
      .replace(/^([-*+•]\s|\?\s*|&gt;\s*|!\s*|\(\s*\)\s*|\((x|X)\)\s*)/, '<span class="mk">$1</span>');
    return guides(lead) + body || ' ';
  }).join('\n');

  gutter.innerHTML = state.rows.map((r, i) => {
    if (r.doc === -1) return '<div class="gl"><i></i><span class="fold"></span></div>';
    const arrow = r.path
      ? `<button class="fold${r.folded ? ' on' : ''}" data-row="${i}" tabindex="-1" title="${r.folded ? 'Desdobrar' : 'Dobrar'} este nó"></button>`
      : '<span class="fold"></span>';
    return `<div class="gl"><i>${r.doc + 1}</i>${arrow}</div>`;
  }).join('');

  syncScroll();
  updateCaret();
}

gutter.addEventListener('click', (e) => {
  const b = e.target.closest('.fold[data-row]');
  if (!b) return;
  const r = state.rows[+b.dataset.row];
  if (r && r.path) toggleFold(r.path);
});

// O "⋯ N linhas" é a tampa do trecho, não uma linha de texto: clicar nele abre
// o que estava embaixo e deixa o cursor na primeira linha revelada.
const foldRowAt = (row) => {
  if (state.rows[row]?.doc !== -1) return null;   // não é um marcador
  const head = state.rows[row - 1];               // a linha do nó dobrado
  return head?.path ? head : null;
};

input.addEventListener('click', () => {
  const head = foldRowAt(caretRow());
  if (!head) return;
  toggleFold(head.path);
  goToLine(head.doc + 1);
});

// sem isso não há como saber que dá para clicar: o realce fica atrás da caixa
// de texto e não recebe o mouse, então o cursor é a única pista possível
input.addEventListener('mousemove', (e) => {
  const row = Math.floor((e.offsetY + input.scrollTop - 14) / ROW_H);
  input.style.cursor = foldRowAt(row) ? 'pointer' : '';
});
input.addEventListener('mouseleave', () => { input.style.cursor = ''; });

function syncScroll() {
  highlight.scrollTop = input.scrollTop;
  highlight.scrollLeft = input.scrollLeft;
  gutter.style.transform = `translateY(${-input.scrollTop}px)`;
  positionActiveLine();
}
input.addEventListener('scroll', syncScroll);

const caretRow = () => input.value.slice(0, input.selectionStart).split('\n').length - 1;

function positionActiveLine() {
  const band = $('#activeLine');
  band.style.transform = `translateY(${state.caretRow * ROW_H - input.scrollTop}px)`;
}

function markRow(row) {
  state.caretRow = Math.max(0, row);
  for (const [k, d] of [...gutter.children].entries()) d.classList.toggle('cur', k === state.caretRow);
  positionActiveLine();
}

// onde estou: destaca a linha, a numeração e monta a trilha até a raiz
function updateCaret() {
  markRow(caretRow());
  updateCrumbs();
}

function updateCrumbs() {
  const bar = $('#crumbs');
  const r = state.rows[state.caretRow];
  const docLine = !r ? -1 : r.doc >= 0 ? r.doc : (state.rows[state.caretRow - 1]?.doc ?? -1);
  const n = docLine >= 0 && state.nodes.find((x) => x.line === docLine);
  if (!n) { bar.innerHTML = '<span class="crumb-empty">sem nó nesta linha</span>'; return; }
  const chain = [];
  for (let c = n; c && c.depth >= 0; c = c.parent) chain.unshift(c);
  bar.innerHTML = chain.map((c, i) =>
    `<button class="crumb${i === chain.length - 1 ? ' on' : ''}" data-line="${c.line}">${ESC(c.label)}</button>`
  ).join('<span class="crumb-sep">›</span>');
  bar.scrollLeft = bar.scrollWidth;   // o nó atual fica sempre à vista
}

$('#crumbs').addEventListener('click', (e) => {
  const b = e.target.closest('.crumb');
  if (!b) return;
  goToLine(+b.dataset.line);
});

// leva o cursor até uma linha do documento, abrindo as dobras necessárias
function goToLine(docLine) {
  revealLine(docLine);
  const row = rowOfDoc(docLine);
  if (row < 0) return;
  const lines = input.value.split('\n');
  const at = lines.slice(0, row).reduce((a, l) => a + l.length + 1, 0);
  input.focus({ preventScroll: true });
  input.setSelectionRange(at + indentOf(lines[row]), at + lines[row].length);
  input.scrollTop = Math.max(0, row * ROW_H - input.clientHeight / 2);
  syncScroll();
  updateCaret();
  if (revealCaretBranch()) render({ animate: true });
  followCaret();
}

const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
const save = debounce(() => touch({ doc: state.doc }), 400);
const rerender = debounce(() => render(), 90);
input.addEventListener('input', syncFromView);

input.addEventListener('keydown', (e) => {
  const v = input.value;
  const a = input.selectionStart, b = input.selectionEnd;
  const lineStart = v.lastIndexOf('\n', a - 1) + 1;

  if (e.key === 'Tab') {
    e.preventDefault();
    const endLine = v.indexOf('\n', b) === -1 ? v.length : v.indexOf('\n', b);
    const block = v.slice(lineStart, endLine);
    if (block.includes('\n') || e.shiftKey) {
      const out = block.split('\n').map((l) => (e.shiftKey ? l.replace(/^( {1,2}|\t)/, '') : '  ' + l)).join('\n');
      input.value = v.slice(0, lineStart) + out + v.slice(endLine);
      input.setSelectionRange(lineStart, lineStart + out.length);
    } else {
      input.value = v.slice(0, a) + '  ' + v.slice(b);
      input.setSelectionRange(a + 2, a + 2);
    }
    return syncFromView();
  }

  if (e.key === 'Enter') {
    e.preventDefault();
    const ins = '\n' + v.slice(lineStart, a).match(/^\s*/)[0];
    input.value = v.slice(0, a) + ins + v.slice(b);
    input.setSelectionRange(a + ins.length, a + ins.length);
    return syncFromView();
  }

  // Alt+setas trocam o nó de lugar com o irmão, levando a subárvore junto
  if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    const cur = state.rows[caretRow()];
    if (!cur) return;
    const docLine = cur.doc >= 0 ? cur.doc : (state.rows[caretRow() - 1]?.doc ?? -1);
    if (docLine < 0) return;

    const lines = state.doc.split('\n');
    const { root } = parse(state.doc);
    const node = nodeAtLine(root, docLine);
    if (!node) return;

    const sibs = node.parent.children;
    const other = sibs[sibs.indexOf(node) + (e.key === 'ArrowUp' ? -1 : 1)];
    if (!other) return;   // primeiro ou último do nível: nada a trocar

    const up = e.key === 'ArrowUp';
    const a0 = node.line, a1 = blockEnd(node);
    const b0 = other.line, b1 = blockEnd(other);
    const A = lines.slice(a0, a1 + 1);
    const out = up
      ? [...lines.slice(0, b0), ...A, ...lines.slice(b0, a0), ...lines.slice(a1 + 1)]
      : [...lines.slice(0, a0), ...lines.slice(a1 + 1, b1 + 1), ...A, ...lines.slice(b1 + 1)];

    const shift = up ? b0 - a0 : b1 - a1;
    remapFolds(out.join('\n'), (l) => {
      if (l >= a0 && l <= a1) return l + shift;
      if (up && l >= b0 && l < a0) return l + A.length;
      if (!up && l > a1 && l <= b1) return l - A.length;
      return l;
    });
    setDoc(out.join('\n'), { animate: true });
    goToLine(docLine + shift);
  }
});

const syncSel = debounce(() => {
  updateCaret();
  if (revealCaretBranch()) render({ animate: true });
  const n = caretNode();
  if (!n) return;
  if (state.selected !== n.key) {
    state.selected = n.key;
    for (const rec of dom.values()) rec.g.classList.toggle('sel', rec.key === n.key);
  }
  focusNode(n);
}, 90);
input.addEventListener('click', syncSel);
input.addEventListener('keyup', syncSel);

$('#foldAll').onclick = () => {
  const { root } = parse(state.doc);
  const all = flatten(root).filter((n) => n.children.length);
  const anyOpen = all.some((n) => !state.folded.has(n.path));
  state.folded = anyOpen ? new Set(all.map((n) => n.path)) : new Set();
  saveFolds();
  viewFromDoc();
  paint();
  $('#foldAll').textContent = anyOpen ? 'Desdobrar' : 'Dobrar tudo';
};

/* ============================ 10b. TEXTO DO NÓ ============================ */
// A nota `::` é uma linha e cabe dentro do nó. O texto longo não cabe em
// desenho nenhum: mora no painel da direita, escrito em Markdown.
//
// Ele é guardado pelo `#id` do nó, não pela posição — por isso abrir o painel
// pela primeira vez batiza o nó, escrevendo o `#id` na linha dele. Assim o
// texto sobrevive a renomear, reordenar e reindentar, e o documento continua
// dizendo, sozinho, quem é dono do quê.

/* ---------- o tradutor de Markdown ----------
   Feito à mão, como o resto: escapa tudo primeiro e só depois insere as tags,
   então nada do que se escreve pode virar HTML por acidente. */
const MD_URL = /^(https?:\/\/|mailto:|#|\/)/i;
const MD_IMG = /^(https?:\/\/|data:image\/)/i;
const MD_BREAK = /^\s*(#{1,4}\s|>|```|([-*+]|\d+[.)])\s)/;
const MD_RULE = /^\s*([-*_])(\s*\1){2,}\s*$/;

function mdInline(s) {
  // o código literal sai de cena primeiro: dentro dele, nada mais é marcação
  const code = [];
  let t = ESC(s).replace(/`([^`]+)`/g, (_, c) => `@@C${code.push(`<code>${c}</code>`) - 1}@@`);
  t = t
    .replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (m, alt, src) => (MD_IMG.test(src) ? `<img src="${src}" alt="${alt}">` : m))
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (m, txt, href) =>
      (MD_URL.test(href) ? `<a href="${href}" target="_blank" rel="noopener noreferrer">${txt}</a>` : m))
    .replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, (_, p, u) => `${p}<a href="${u}" target="_blank" rel="noopener noreferrer">${u}</a>`)
    // a marca precisa colar no texto: `2 * 3 * 4` é multiplicação, não itálico
    .replace(/\*\*(\S([^*]*\S)?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(\S([^_]*\S)?)__/g, '<strong>$1</strong>')
    .replace(/(^|[^*\w])\*(\S([^*\n]*\S)?)\*/g, '$1<em>$2</em>')
    .replace(/(^|[^_\w])_(\S([^_\n]*\S)?)_(?!\w)/g, '$1<em>$2</em>')
    .replace(/~~(\S([^~]*\S)?)~~/g, '<del>$1</del>');
  return t.replace(/@@C(\d+)@@/g, (m, i) => code[+i] ?? m);
}

// listas com aninhamento por indentação: uma pilha de níveis abertos
function mdList(L, i, out) {
  const stack = [];                       // { indent, tag, item }
  const html = [];
  const closeTo = (indent) => {
    while (stack.length && indent < stack[stack.length - 1].indent) {
      const s = stack.pop();
      html.push(`${s.item ? '</li>' : ''}</${s.tag}>`);
      if (stack.length) stack[stack.length - 1].item = true;
    }
  };

  while (i < L.length) {
    const m = L[i].match(/^([ \t]*)([-*+]|\d+[.)])[ \t]+(.*)$/);
    if (!m) {
      // linha indentada logo abaixo continua o item anterior
      if (stack.length && L[i].trim() && /^[ \t]{2,}/.test(L[i])) { html.push(' ' + mdInline(L[i].trim())); i++; continue; }
      break;
    }
    const indent = m[1].replace(/\t/g, '  ').length;
    const tag = /^\d/.test(m[2]) ? 'ol' : 'ul';
    const top = stack[stack.length - 1];

    if (!top || indent > top.indent) { html.push(`<${tag}>`); stack.push({ indent, tag, item: false }); }
    else {
      closeTo(indent);
      const cur = stack[stack.length - 1];
      if (cur.item) { html.push('</li>'); cur.item = false; }
      if (cur.tag !== tag) { html.push(`</${cur.tag}><${tag}>`); cur.tag = tag; }
    }

    // tarefa: `- [ ]` e `- [x]` viram caixinha, como no resto do Fluxo
    const task = m[3].match(/^\[([ xX])\]\s+(.*)$/);
    const cls = task ? ` class="task${task[1] === ' ' ? '' : ' done'}"` : '';
    const body = task
      ? `<input type="checkbox" disabled${task[1] === ' ' ? '' : ' checked'}><span>${mdInline(task[2])}</span>`
      : mdInline(m[3]);
    html.push(`<li${cls}>${body}`);
    stack[stack.length - 1].item = true;
    i++;
  }
  while (stack.length) { const s = stack.pop(); html.push(`${s.item ? '</li>' : ''}</${s.tag}>`); }
  out.push(html.join(''));
  return i;
}

function mdToHtml(src) {
  const L = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < L.length) {
    const line = L[i];
    if (!line.trim()) { i++; continue; }

    if (/^\s*```/.test(line)) {                        // bloco de código cercado
      const body = [];
      i++;
      while (i < L.length && !/^\s*```/.test(L[i])) body.push(L[i++]);
      i++;
      out.push(`<pre><code>${ESC(body.join('\n'))}</code></pre>`);
      continue;
    }
    if (MD_RULE.test(line)) { out.push('<hr>'); i++; continue; }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(`<h${h[1].length}>${mdInline(h[2].trim())}</h${h[1].length}>`); i++; continue; }

    if (/^\s*>/.test(line)) {                          // citação, que pode ter tudo dentro
      const body = [];
      while (i < L.length && /^\s*>/.test(L[i])) body.push(L[i++].replace(/^\s*>\s?/, ''));
      out.push(`<blockquote>${mdToHtml(body.join('\n'))}</blockquote>`);
      continue;
    }

    // tabela: a linha de traços logo abaixo é o que a define
    if (line.includes('|') && (L[i + 1] || '').includes('|') && /^\s*\|?[\s:|-]*-[\s:|-]*$/.test(L[i + 1] || '')) {
      const cells = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim());
      const head = cells(line);
      i += 2;
      const rows = [];
      while (i < L.length && L[i].trim() && L[i].includes('|')) rows.push(cells(L[i++]));
      out.push(`<table><thead><tr>${head.map((c) => `<th>${mdInline(c)}</th>`).join('')}</tr></thead>`
        + `<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${mdInline(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`);
      continue;
    }

    if (/^[ \t]*([-*+]|\d+[.)])[ \t]+/.test(line)) { i = mdList(L, i, out); continue; }

    const p = [];
    while (i < L.length && L[i].trim() && !MD_BREAK.test(L[i]) && !MD_RULE.test(L[i])) p.push(L[i++]);
    // numa anotação, quebrar a linha quer dizer quebrar a linha
    out.push(`<p>${p.map((x) => mdInline(x.trim())).join('<br>')}</p>`);
  }
  return out.join('\n');
}

/* ---------- o painel ---------- */
const noteOf = (n) => (n && n.hasId ? state.notes.get(n.id) || '' : '');
const hasNote = (n) => !!noteOf(n).trim();
const saveNotes = () => touch({ notes: Object.fromEntries(state.notes) });

// Abrir o painel batiza o nó: sem `#id` não há onde pendurar o texto.
function openNotes(node) {
  let n = node;
  if (!n.hasId) {
    const taken = new Set([...state.doc.matchAll(/#([\w-]+)/g)].map((m) => m[1]));
    const lines = state.doc.split('\n');
    const at = n.line;
    lines[at] = addToken(lines[at], '#' + slugId(n.label, taken));
    setDoc(lines.join('\n'));
    n = state.nodes.find((x) => x.line === at);
    if (!n || !n.hasId) return;
  }
  state.noteId = n.id;
  closeMenu();
  $('#notesName').textContent = n.label;
  $('#notesId').textContent = '#' + n.id;
  $('#notesText').value = noteOf(n);
  drawNoteView();
  notesMode(hasNote(n) ? 'read' : 'write');
  showNotes(true);
  render();
}

function closeNotes() {
  if (!state.noteId) return;
  state.noteId = null;
  showNotes(false);
  render();
}

function notesMode(m) {
  state.noteMode = m;
  $('#notesText').hidden = m !== 'write';
  $('#notesView').hidden = m !== 'read';
  $('#notesWrite').classList.toggle('on', m === 'write');
  $('#notesRead').classList.toggle('on', m === 'read');
  if (m === 'write') $('#notesText').focus();
}

function drawNoteView() {
  const src = $('#notesText').value;
  $('#notesView').innerHTML = src.trim() ? mdToHtml(src) : '<p class="md-empty">Nada escrito ainda.</p>';
  const words = (src.trim().match(/\S+/g) || []).length;
  $('#notesStat').textContent = words
    ? `${words} ${words === 1 ? 'palavra' : 'palavras'} · ${src.split('\n').length} linhas`
    : 'Markdown: títulos, listas, tabelas, código, citações e links.';
}

// o painel empurra o palco: a largura é animada, e o grafo se reenquadra no fim
function showNotes(on) {
  const p = $('#notes');
  if (on === !p.hidden) return;
  if (REDUCED.matches) { p.hidden = !on; return fit(true); }
  if (on) p.hidden = false;
  const open = { width: (p.offsetWidth || 380) + 'px', opacity: 1 };
  const shut = { width: '0px', opacity: 0 };
  const a = p.animate(on ? [shut, open] : [open, shut], { duration: 260, easing: 'cubic-bezier(.2,.9,.25,1)' });
  a.onfinish = () => { p.hidden = !on; fit(true); };
}

$('#notesWrite').onclick = () => notesMode('write');
$('#notesRead').onclick  = () => { drawNoteView(); notesMode('read'); };
$('#notesClose').onclick = () => closeNotes();

const notesSave = debounce(() => { saveNotes(); render(); }, 350);
$('#notesText').addEventListener('input', () => {
  if (!state.noteId) return;
  const v = $('#notesText').value;
  v.trim() ? state.notes.set(state.noteId, v) : state.notes.delete(state.noteId);
  drawNoteView();
  notesSave();
});
$('#notesText').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); drawNoteView(); notesMode('read'); }
  if (e.key === 'Escape') { e.preventDefault(); closeNotes(); }
});
$('#notesDel').onclick = () => {
  if (!state.noteId) return;
  state.notes.delete(state.noteId);   // o #id fica na linha: ele pode estar ligando alguém
  $('#notesText').value = '';
  saveNotes();
  drawNoteView();
  notesMode('write');
  render();
};

/* ============================ 11. EXPORTAÇÃO ============================ */
function serialize({ rings = false } = {}) {
  const b = state.bounds || { x: 0, y: 0, w: 400, h: 200 };
  const clone = svg.cloneNode(true);
  clone.setAttribute('width', Math.round(b.w));
  clone.setAttribute('height', Math.round(b.h));
  clone.setAttribute('viewBox', `${b.x} ${b.y} ${b.w} ${b.h}`);
  clone.querySelector('#viewport')?.removeAttribute('transform');
  clone.querySelectorAll(rings ? '.actions, .edge-hit' : '.actions, .edge-hit, .ring').forEach((a) => a.remove());
  const bg = document.createElementNS(SVGNS, 'rect');
  bg.setAttribute('x', b.x); bg.setAttribute('y', b.y);
  bg.setAttribute('width', b.w); bg.setAttribute('height', b.h);
  bg.setAttribute('fill', TH.exportBg);
  clone.insertBefore(bg, clone.firstChild);
  return new XMLSerializer().serializeToString(clone);
}

/* ---------- página de leitura ----------
   O SVG e o PNG são imagens: quem recebe, olha. Esta é a terceira saída — um
   arquivo só, que se abre no navegador e ainda responde: dá para navegar,
   procurar, ler o texto de cada nó e marcar tarefa concluída (guardada no
   próprio navegador de quem lê). O que não dá é editar: nada ali reescreve o
   documento, porque o documento não vai junto.

   Tudo mora dentro do arquivo — estilo, script e desenho. */
const READ_VARS = ['--bg', '--panel', '--panel-2', '--ink', '--ink-soft', '--ink-faint',
  '--line', '--line-strong', '--accent', '--accent-soft', '--stage-bg', '--sans', '--mono'];

const READ_CSS = `
*{box-sizing:border-box}html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;font:14px/1.5 var(--sans);background:var(--bg);color:var(--ink);-webkit-font-smoothing:antialiased}
header{display:flex;align-items:center;gap:12px;flex-wrap:wrap;padding:10px 16px;background:var(--panel);border-bottom:1px solid var(--line);flex:0 0 auto}
h1{margin:0;font-size:15px;letter-spacing:-.02em}
.sub{font-size:11.5px;color:var(--ink-faint)}
.grow{flex:1}
.prog{display:flex;align-items:center;gap:8px;font-size:11.5px;color:var(--ink-faint)}
.bar{width:110px;height:6px;border-radius:99px;background:var(--line);overflow:hidden}
.bar i{display:block;height:100%;width:0;background:var(--accent);transition:width .3s}
input,button{font:500 12.5px var(--sans);color:var(--ink-soft);background:var(--panel-2);border:1px solid var(--line);border-radius:9px;padding:6px 10px}
input{color:var(--ink);min-width:150px}
input:focus{outline:none;border-color:var(--accent)}
button{cursor:pointer;transition:color .15s,border-color .15s}
button:hover{color:var(--ink);border-color:var(--line-strong)}
main{flex:1;display:flex;min-height:0}
#stage{flex:1;position:relative;overflow:hidden;background:var(--stage-bg);cursor:grab;touch-action:none}
#stage.grabbing{cursor:grabbing}
#stage svg,#stage svg *{touch-action:none}
#stage svg{position:absolute;left:0;top:0;transform-origin:0 0;-webkit-user-select:none;user-select:none}
aside{width:340px;flex:0 0 auto;display:flex;flex-direction:column;background:var(--panel);border-left:1px solid var(--line);min-height:0}
#detail{padding:14px 16px;border-bottom:1px solid var(--line);overflow:auto;max-height:55%}
#detail h2{margin:0 0 2px;font-size:15px;letter-spacing:-.02em}
#detail .nid{font:400 11px var(--mono);color:var(--ink-faint)}
#detail .note{margin:8px 0 0;font-size:12.5px;color:var(--ink-soft)}
#detail .task{display:flex;align-items:center;gap:7px;margin-top:10px;font-size:12.5px;color:var(--ink-soft);cursor:pointer}
#detail .hint{color:var(--ink-faint);font-size:12.5px;font-style:italic}
#outline{flex:1;overflow:auto;margin:0;padding:8px 8px 24px;list-style:none;min-height:0}
.oi{display:flex;align-items:flex-start;gap:7px;padding:4px 8px;border-radius:8px;cursor:pointer;font-size:12.5px;line-height:1.45}
.oi:hover{background:var(--accent-soft)}
.oi.on{background:var(--accent-soft);color:var(--accent)}
.oi.done .lb{text-decoration:line-through;color:var(--ink-faint)}
.oi .dot{width:5px;height:5px;margin-top:7px;border-radius:50%;background:var(--line-strong);flex:0 0 auto}
.oi .mk{margin-left:auto;font-weight:400;color:var(--ink-faint)}
.oi input{min-width:0;margin:3px 0 0;accent-color:var(--accent)}
.node{opacity:1}
.node .ring{opacity:0}
.node.on .ring{opacity:.3}
.node.dim{opacity:.22}
.node .check{cursor:pointer}
.node.done .cbox{fill:var(--ck)}
.node.done .ctick{display:inline}
.node:not(.done) .cbox{fill:transparent}
.node:not(.done) .ctick{display:none}
.node.done .lbl{text-decoration:line-through;opacity:.65}
.zoom{display:flex;gap:4px}
.zoom button{width:32px;padding:6px 0;text-align:center;font-size:15px;line-height:1}
@media (max-width:860px){main{flex-direction:column}#stage{flex:1;min-height:52vh}
aside{width:auto;border-left:0;border-top:1px solid var(--line);max-height:48%}
header{gap:8px;padding:9px 12px}#q{flex:1;min-width:110px}
button{padding:8px 12px}.oi{padding:7px 8px}#detail .task{padding:4px 0}}
@media print{header button,header input,.prog,.zoom{display:none}main{display:block}#stage{height:70vh}aside{width:auto;border:0}#detail{max-height:none}}
`;

const READ_MD_CSS = `
.md{font-size:13px;line-height:1.7;margin-top:12px;word-wrap:break-word}
.md>:first-child{margin-top:0}
.md h1,.md h2,.md h3,.md h4{margin:1.5em 0 .5em;line-height:1.25;letter-spacing:-.015em}
.md h1{font-size:17px}.md h2{font-size:15px}.md h3{font-size:13.5px}.md h4{font-size:13px;color:var(--ink-soft)}
.md h1,.md h2{padding-bottom:.3em;border-bottom:1px solid var(--line)}
.md p{margin:.75em 0}
.md a{color:var(--accent);text-decoration:none;border-bottom:1px solid var(--line-strong)}
.md ul,.md ol{margin:.7em 0;padding-left:1.35em}
.md li{margin:.25em 0}
.md li.task{list-style:none;margin-left:-1.2em;display:flex;gap:.5em;align-items:baseline}
.md li.task.done{color:var(--ink-faint);text-decoration:line-through}
.md blockquote{margin:.9em 0;padding-left:12px;border-left:3px solid var(--line-strong);color:var(--ink-soft)}
.md code{font:400 11.5px var(--mono);background:var(--panel-2);border:1px solid var(--line);border-radius:5px;padding:.08em .34em}
.md pre{margin:.9em 0;padding:10px 12px;overflow-x:auto;background:var(--panel-2);border:1px solid var(--line);border-radius:10px}
.md pre code{background:none;border:0;padding:0}
.md hr{margin:1.3em 0;border:0;border-top:1px solid var(--line)}
.md img{max-width:100%;border-radius:8px;display:block;margin:.8em 0}
.md table{border-collapse:collapse;margin:.9em 0;font-size:12px;display:block;overflow-x:auto}
.md th,.md td{border:1px solid var(--line);padding:4px 8px;text-align:left}
.md th{background:var(--panel-2)}
`;

// O script da página exportada. Vive aqui como texto simples de propósito:
// escrito sem crase e sem interpolação, ele atravessa este arquivo sem escapes.
const READ_JS = [
  '(function(){',
  'var stage=document.getElementById("stage"),svg=stage.querySelector("svg");',
  'var out=document.getElementById("outline"),det=document.getElementById("detail");',
  'var done=new Set();try{done=new Set(JSON.parse(localStorage.getItem(KEY)||"[]"))}catch(e){}',
  'var tasks=D.filter(function(n){return n.s});',
  'var k=1,tx=0,ty=0,moved=false;',
  'function nd(l){return svg.querySelector(\'.node[data-line="\'+l+\'"]\')}',
  'function oi(l){return out.querySelector(\'.oi[data-line="\'+l+\'"]\')}',
  'function save(){try{localStorage.setItem(KEY,JSON.stringify(Array.from(done)))}catch(e){}}',
  // --- lista lateral
  'D.forEach(function(n){',
  ' var li=document.createElement("li");li.className="oi";li.dataset.line=n.l;',
  ' li.style.paddingLeft=(6+n.d*13)+"px";',
  ' if(n.s){var c=document.createElement("input");c.type="checkbox";c.className="ck";li.appendChild(c)}',
  ' else{var d=document.createElement("span");d.className="dot";li.appendChild(d)}',
  ' var lb=document.createElement("span");lb.className="lb";lb.textContent=n.t;li.appendChild(lb);',
  ' if(n.x){var m=document.createElement("span");m.className="mk";m.textContent="\\u2261";m.title="tem texto";li.appendChild(m)}',
  ' out.appendChild(li)});',
  // --- marcações
  'function paint(){',
  ' D.forEach(function(n){var on=n.s?done.has(n.l):false,g=nd(n.l),li=oi(n.l);',
  '  if(g)g.classList.toggle("done",on);',
  '  if(li){li.classList.toggle("done",on);var c=li.querySelector(".ck");if(c)c.checked=on}});',
  ' if(tasks.length){var f=tasks.filter(function(n){return done.has(n.l)}).length;',
  '  document.getElementById("bar").style.width=Math.round(f/tasks.length*100)+"%";',
  '  document.getElementById("plab").textContent=f+" de "+tasks.length+" concluídas"}}',
  'function toggle(l){if(done.has(l))done.delete(l);else done.add(l);save();paint();if(sel===l)show(l)}',
  // --- detalhe
  'var sel=null;',
  'function show(l){sel=l;var n=D.filter(function(x){return x.l===l})[0];',
  ' Array.prototype.forEach.call(svg.querySelectorAll(".node"),function(g){g.classList.toggle("on",+g.dataset.line===l)});',
  ' Array.prototype.forEach.call(out.children,function(li){li.classList.toggle("on",+li.dataset.line===l)});',
  ' det.textContent="";if(!n)return;',
  ' var h=document.createElement("h2");h.textContent=n.t;det.appendChild(h);',
  ' if(n.i){var id=document.createElement("div");id.className="nid";id.textContent="#"+n.i;det.appendChild(id)}',
  ' if(n.n){var p=document.createElement("p");p.className="note";p.textContent=n.n;det.appendChild(p)}',
  ' if(n.s){var lab=document.createElement("label");lab.className="task";',
  '  var c=document.createElement("input");c.type="checkbox";c.checked=done.has(n.l);',
  '  c.addEventListener("change",function(){toggle(n.l)});',
  '  lab.appendChild(c);lab.appendChild(document.createTextNode(" concluída"));det.appendChild(lab)}',
  ' if(n.x){var md=document.createElement("div");md.className="md";md.innerHTML=n.x;det.appendChild(md)}',
  ' else if(!n.n){var e=document.createElement("p");e.className="hint";e.textContent="Sem texto neste nó.";det.appendChild(e)}}',
  'function nothing(){det.textContent="";var p=document.createElement("p");p.className="hint";',
  ' p.textContent="Clique num nó para ler o que ele guarda.";det.appendChild(p)}',
  // --- camera
  'function apply(){svg.style.transform="translate("+tx+"px,"+ty+"px) scale("+k+")"}',
  'function fit(){var r=stage.getBoundingClientRect(),w=svg.width.baseVal.value,h=svg.height.baseVal.value;',
  ' k=Math.min((r.width-48)/w,(r.height-48)/h,1.5);tx=(r.width-w*k)/2;ty=(r.height-h*k)/2;apply()}',
  'function focus(l){var g=nd(l);if(!g)return;var m=/translate\\(([-0-9.]+),([-0-9.]+)\\)/.exec(g.getAttribute("transform")||"");',
  ' if(!m)return;var vb=svg.viewBox.baseVal,r=stage.getBoundingClientRect();',
  ' tx=r.width/2-(+m[1]-vb.x)*k;ty=r.height/2-(+m[2]-vb.y)*k;apply()}',
  'stage.addEventListener("wheel",function(e){e.preventDefault();var r=stage.getBoundingClientRect();',
  ' var px=e.clientX-r.left,py=e.clientY-r.top,nk=Math.max(.15,Math.min(4,k*Math.exp(-e.deltaY*.0016)));',
  ' tx=px-(px-tx)*(nk/k);ty=py-(py-ty)*(nk/k);k=nk;apply()},{passive:false});',
  // --- gestos. O celular precisa dos dois caminhos: o Pointer Events, que o
  // mouse e a caneta usam, e o Touch Events cru, porque no Safari o pinch da
  // página só morre com preventDefault no touchmove — e sem isso o navegador
  // engole o segundo dedo antes de ele chegar aqui.
  'var pts=new Map(),base=null,gk=1,tapAt=0,tapX=0,tapY=0;',
  'var TOUCH=("ontouchstart" in window)||(typeof navigator!=="undefined"&&navigator.maxTouchPoints>0);',
  'function gest(){var a=[];pts.forEach(function(p){a.push(p)});var n=Math.min(a.length,2),cx=0,cy=0;',
  ' for(var i=0;i<n;i++){cx+=a[i].x;cy+=a[i].y}',
  ' return{n:n,cx:cx/(n||1),cy:cy/(n||1),d:n>1?Math.hypot(a[0].x-a[1].x,a[0].y-a[1].y):0}}',
  'function rebase(){base={g:gest(),tx:tx,ty:ty,k:k}}',
  'function down(id,x,y){pts.set(id,{x:x,y:y});moved=false;rebase();stage.classList.add("grabbing")}',
  'function drag(id,x,y){var p=pts.get(id);if(!p)return false;p.x=x;p.y=y;return true}',
  'function up(id){if(!pts.delete(id))return;',
  ' if(pts.size)rebase();else{base=null;stage.classList.remove("grabbing")}}',
  'function move(){var g=gest();if(!base||g.n!==base.g.n){rebase();return}',
  ' var r=stage.getBoundingClientRect(),nk=base.k;',
  ' if(g.n>1&&base.g.d>0)nk=Math.max(.15,Math.min(4,base.k*g.d/base.g.d));',
  ' var px=base.g.cx-r.left,py=base.g.cy-r.top;',
  ' tx=(g.cx-r.left)-(px-base.tx)*(nk/base.k);ty=(g.cy-r.top)-(py-base.ty)*(nk/base.k);k=nk;apply();',
  ' if(Math.abs(g.cx-base.g.cx)+Math.abs(g.cy-base.g.cy)>8||Math.abs(nk/base.k-1)>.02)moved=true}',
  // mouse e caneta
  'stage.addEventListener("pointerdown",function(e){if(TOUCH&&e.pointerType==="touch")return;',
  ' if(e.button)return;stage.setPointerCapture(e.pointerId);down(e.pointerId,e.clientX,e.clientY)});',
  'stage.addEventListener("pointermove",function(e){if(TOUCH&&e.pointerType==="touch")return;',
  ' if(drag(e.pointerId,e.clientX,e.clientY))move()});',
  'stage.addEventListener("pointerup",function(e){up(e.pointerId)});',
  'stage.addEventListener("pointercancel",function(e){up(e.pointerId)});',
  // dedo. Sem preventDefault no touchstart: é ele que vira o clique do toque.
  'stage.addEventListener("touchstart",function(e){',
  ' for(var i=0;i<e.changedTouches.length;i++){var t=e.changedTouches[i];',
  '  pts.set(t.identifier,{x:t.clientX,y:t.clientY})}',
  ' moved=false;rebase();stage.classList.add("grabbing")},{passive:true});',
  'stage.addEventListener("touchmove",function(e){if(!pts.size)return;e.preventDefault();',
  ' for(var i=0;i<e.changedTouches.length;i++){var t=e.changedTouches[i];',
  '  drag(t.identifier,t.clientX,t.clientY)}move()},{passive:false});',
  'function tend(e){for(var i=0;i<e.changedTouches.length;i++)up(e.changedTouches[i].identifier)}',
  'stage.addEventListener("touchend",tend);stage.addEventListener("touchcancel",tend);',
  // o pinch do Safari é um evento à parte: ampliamos por ele e calamos o da página
  'stage.addEventListener("gesturestart",function(e){e.preventDefault();rebase();gk=base.k},{passive:false});',
  'stage.addEventListener("gesturechange",function(e){e.preventDefault();if(pts.size>1)return;',
  ' var r=stage.getBoundingClientRect(),px=(e.clientX||r.width/2)-r.left,py=(e.clientY||r.height/2)-r.top;',
  ' var nk=Math.max(.15,Math.min(4,gk*e.scale));tx=px-(px-tx)*(nk/k);ty=py-(py-ty)*(nk/k);k=nk;moved=true;apply()},{passive:false});',
  'stage.addEventListener("gestureend",function(e){e.preventDefault()},{passive:false});',
  // toque duplo amplia, como em qualquer mapa
  'stage.addEventListener("touchend",function(e){if(e.touches.length||pts.size)return;',
  ' var t=e.changedTouches[0];if(!t)return;var now=Date.now();',
  ' if(now-tapAt<320&&Math.abs(t.clientX-tapX)+Math.abs(t.clientY-tapY)<28&&!moved){',
  '  var r=stage.getBoundingClientRect();zoomAt(t.clientX-r.left,t.clientY-r.top,1.8);moved=true;tapAt=0;return}',
  ' tapAt=now;tapX=t.clientX;tapY=t.clientY});',
  // --- zoom por botão: quem está no celular precisa de um alvo para o dedo
  'function zoomAt(px,py,f){var nk=Math.max(.15,Math.min(4,k*f));',
  ' tx=px-(px-tx)*(nk/k);ty=py-(py-ty)*(nk/k);k=nk;apply()}',
  'function zoom(f){var r=stage.getBoundingClientRect();zoomAt(r.width/2,r.height/2,f)}',
  'document.getElementById("zo").addEventListener("click",function(){zoom(1/1.25)});',
  'document.getElementById("zi").addEventListener("click",function(){zoom(1.25)});',
  // --- cliques
  'svg.addEventListener("click",function(e){if(moved)return;var g=e.target.closest(".node");if(!g)return;',
  ' var l=+g.dataset.line;if(e.target.closest(".check")){toggle(l);return}',
  ' show(l);var li=oi(l);if(li)li.scrollIntoView({block:"nearest"})});',
  'out.addEventListener("click",function(e){var li=e.target.closest(".oi");if(!li)return;var l=+li.dataset.line;',
  ' if(e.target.classList.contains("ck")){toggle(l);return}show(l);focus(l)});',
  // --- busca
  'document.getElementById("q").addEventListener("input",function(e){var v=e.target.value.trim().toLowerCase();',
  ' D.forEach(function(n){var hit=!v||(n.t+" "+n.n).toLowerCase().indexOf(v)>=0;',
  '  var li=oi(n.l);if(li)li.hidden=!hit;var g=nd(n.l);if(g)g.classList.toggle("dim",!!v&&!hit)})});',
  'document.getElementById("fit").addEventListener("click",fit);',
  'document.getElementById("reset").addEventListener("click",function(){',
  ' if(!done.size||confirm("Desmarcar todas as tarefas?")){done.clear();save();paint()}});',
  'window.addEventListener("keydown",function(e){if(e.target.tagName==="INPUT")return;if(e.key==="f")fit()});',
  'nothing();paint();fit();',
  '})();',
].join('\n');

function exportHTML() {
  const cs = getComputedStyle(document.documentElement);
  const vars = READ_VARS.map((v) => `${v}:${cs.getPropertyValue(v).trim()}`).join(';');

  // só o que está desenhado entra: o que está colapsado não saiu no SVG
  const data = state.nodes.map((n) => ({
    l: n.line, d: n.depth, t: n.label, n: n.note || '', s: n.status || '',
    i: n.hasId ? n.id : '', x: hasNote(n) ? mdToHtml(noteOf(n)) : '',
  }));
  const tasks = data.filter((n) => n.s).length;

  let h = 0;                       // as marcações de quem lê ficam presas a este desenho
  for (const ch of state.doc) h = (Math.imul(h, 31) + ch.charCodeAt(0)) | 0;

  const name = (typeof project === 'function' && project()?.name) || 'Fluxo';
  const json = JSON.stringify(data).replace(/</g, '\\u003c');

  return `<!doctype html>
<html lang="pt-BR">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${ESC(name)}</title>
<style>:root{${vars}}
${READ_CSS}${READ_MD_CSS}</style>
</head>
<body>
<header>
  <div>
    <h1>${ESC(name)}</h1>
    <div class="sub">${data.length} ${data.length === 1 ? 'nó' : 'nós'}${tasks ? ` · ${tasks} ${tasks === 1 ? 'tarefa' : 'tarefas'}` : ''} · página de leitura</div>
  </div>
  <div class="grow"></div>
  ${tasks ? '<div class="prog"><div class="bar"><i id="bar"></i></div><span id="plab"></span></div>' : ''}
  <input id="q" type="search" placeholder="Buscar">
  <div class="zoom"><button id="zo" title="Diminuir">−</button><button id="zi" title="Aumentar">+</button></div>
  <button id="fit" title="Ajustar à tela (F)">Ajustar</button>
  <button id="reset" title="Desmarcar tudo">Reiniciar</button>
</header>
<main>
  <div id="stage">${serialize({ rings: true })}</div>
  <aside>
    <div id="detail"></div>
    <ul id="outline"></ul>
  </aside>
</main>
<script>
var D=${json},KEY="fluxo.leitura.${h}";
${READ_JS}
<\/script>
</body>
</html>`;
}

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

const FILE = () => (project()?.name || 'fluxo').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^\w]+/g, '-').replace(/^-+|-+$/g, '').toLowerCase() || 'fluxo';

const exportSVG = () => download(new Blob([serialize()], { type: 'image/svg+xml' }), FILE() + '.svg');

function exportPNG() {
  const b = state.bounds; if (!b) return;
  const img = new Image();
  img.onload = () => {
    const cv = document.createElement('canvas');
    cv.width = b.w * 2; cv.height = b.h * 2;
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    cv.toBlob((blob) => download(blob, FILE() + '.png'), 'image/png');
  };
  img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(serialize())));
}

/* ============================ 12. UI ============================ */
$('#zoomIn').onclick  = () => zoomAt(1.2, stage.clientWidth / 2, stage.clientHeight / 2);
$('#zoomOut').onclick = () => zoomAt(1 / 1.2, stage.clientWidth / 2, stage.clientHeight / 2);
$('#zoomFit').onclick = () => fit(true);
$('#undo').onclick = () => undo();

// o botão diz o que vai fazer, não em que estado está
function labelToggleAll(collapsing) {
  $('#toggleAllName').textContent = collapsing ? 'Colapsar' : 'Expandir';
  $('#toggleAll').querySelector('.glyph').textContent = collapsing ? '⊟' : '⊞';
}

$('#toggleAll').onclick = () => {
  const anyOpen = state.nodes.some((n) => n.children.length && !isCollapsed(n));
  if (anyOpen) for (const n of state.nodes) { if (n.children.length) state.collapsed.add(n.key); }
  else state.collapsed.clear();
  labelToggleAll(!anyOpen);
  saveCollapsed();
  render({ animate: true });
  fit(true);
};

// seletor de estilo: cada linha carrega o próprio data-ui ou data-graph, então
// a lista é uma prévia de verdade — o CSS daquele estilo se aplica ali dentro
// Um popover ancorado num botão, usado pelo seletor de estilo e pelo painel de
// arranjo: criar, posicionar, fechar por Esc ou clique fora — tudo num lugar.
let pop = null, popAnchor = null, popId = null;

function closePop() {
  if (!pop) return;
  pop.remove();
  pop = null;
  popAnchor.setAttribute('aria-expanded', 'false');
  popAnchor = null;
  popId = null;
  document.removeEventListener('pointerdown', onPopOutside, true);
  window.removeEventListener('keydown', onPopKey, true);
}
function onPopOutside(e) {
  if (pop && !pop.contains(e.target) && !popAnchor.contains(e.target)) closePop();
}
function onPopKey(e) { if (e.key === 'Escape' && pop) { e.stopPropagation(); closePop(); } }

function openPop(id, anchor, cls, html, wire) {
  closePop();
  pop = document.createElement('div');
  pop.className = cls;
  pop.innerHTML = html;
  document.body.appendChild(pop);

  // abre para baixo se couber, senão para cima — os botões do palco ficam no rodapé
  const b = anchor.getBoundingClientRect();
  const r = pop.getBoundingClientRect();
  const below = b.bottom + 8 + r.height <= innerHeight - 12;
  pop.style.left = Math.max(12, Math.min(b.right - r.width, innerWidth - r.width - 12)) + 'px';
  pop.style.top = (below ? b.bottom + 8 : Math.max(12, b.top - 8 - r.height)) + 'px';

  popAnchor = anchor;
  popId = id;
  anchor.setAttribute('aria-expanded', 'true');
  wire(pop);
  document.addEventListener('pointerdown', onPopOutside, true);
  window.addEventListener('keydown', onPopKey, true);
}

// clicar de novo no mesmo botão fecha; noutro, troca
const togglePop = (id, anchor, open) => (popId === id ? closePop() : open());

const AXES = {
  ui:    { cls: 'pick-ui',    attr: 'data-ui',    title: 'Página', note: 'a janela',  list: UI_THEMES },
  graph: { cls: 'pick-graph', attr: 'data-graph', title: 'Grafo',  note: 'o desenho', list: GRAPH_THEMES },
};

function openPicker(axis, anchor) {
  const a = AXES[axis];
  const html = `
    <div class="pick-col ${a.cls}">
      <h4>${a.title} <em>${a.note}</em></h4>
      ${a.list.map((t) => `
        <button class="theme-row${t.id === state[axis] ? ' on' : ''}" ${a.attr}="${t.id}" data-pick="${t.id}">
          <span class="tsw"><i></i></span>
          <span class="tname">${t.name}<em>${t.desc}</em></span>
        </button>`).join('')}
    </div>`;

  // escolher não fecha o painel: a graça é experimentar
  openPop('style-' + axis, anchor, 'picker', html, (el) => {
    el.querySelectorAll('[data-pick]').forEach((btn) => {
      btn.onclick = () => {
        applyStyle({ [axis]: btn.dataset.pick });
        el.querySelectorAll('.theme-row').forEach((o) => o.classList.toggle('on', o === btn));
      };
    });
  });
}

// um botão por eixo, cada um junto do que ele muda
for (const [axis, id] of [['ui', '#theme'], ['graph', '#graphStyle']]) {
  $(id).onclick = () => togglePop('style-' + axis, $(id), () => openPicker(axis, $(id)));
}

/* ---------- painel de arranjo ---------- */
const ARRANGES = [
  { id: 'v',      glyph: '↓', name: 'Árvore',     desc: 'de cima para baixo',
    icon: '<rect x="7" y="2" width="6" height="4.5" rx="1.5"/><rect x="1" y="13.5" width="6" height="4.5" rx="1.5"/><rect x="13" y="13.5" width="6" height="4.5" rx="1.5"/><path d="M10 6.5v3.5M4 13.5V10h12v3.5"/>' },
  { id: 'h',      glyph: '→', name: 'Mapa',       desc: 'da esquerda para a direita',
    icon: '<rect x="1" y="7.5" width="5" height="5" rx="1.5"/><rect x="13.5" y="1.5" width="5.5" height="4.5" rx="1.5"/><rect x="13.5" y="14" width="5.5" height="4.5" rx="1.5"/><path d="M6 10h4M10 3.75v12.5M10 3.75h3.5M10 16.25h3.5"/>' },
  { id: 'mind',   glyph: '↔', name: 'Mapa duplo', desc: 'ramos dos dois lados',
    icon: '<rect x="7" y="7.5" width="6" height="5" rx="1.5"/><rect x="0.5" y="2" width="4.5" height="4" rx="1.5"/><rect x="0.5" y="14" width="4.5" height="4" rx="1.5"/><rect x="15" y="2" width="4.5" height="4" rx="1.5"/><rect x="15" y="14" width="4.5" height="4" rx="1.5"/><path d="M7 10H4.75V6M7 10H4.75v4M13 10h2.25V6M13 10h2.25v4"/>' },
  { id: 'radial', glyph: '✳', name: 'Radial',     desc: 'anéis em volta da raiz',
    icon: '<circle cx="10" cy="10" r="2.6"/><circle cx="10" cy="2.6" r="1.9"/><circle cx="17.4" cy="10" r="1.9"/><circle cx="10" cy="17.4" r="1.9"/><circle cx="2.6" cy="10" r="1.9"/><path d="M10 4.5v2.9M12.6 10h2.9M10 12.6v2.9M4.5 10h2.9"/>' },
];

const EDGE_STYLES = [
  { id: 'auto',     name: 'Auto',     title: 'Segue o estilo do grafo' },
  { id: 'curva',    name: 'Curva',    title: 'Bézier suave' },
  { id: 'cotovelo', name: 'Cotovelo', title: 'Dois segmentos retos, canto arredondado' },
  { id: 'reta',     name: 'Reta',     title: 'Linha direta entre os nós' },
];

// Toda mudança de arranjo passa por aqui: grava, redesenha e reenquadra.
// Só o reenquadramento é opcional — mexer no espaçamento não deve dar um pulo
// de câmera a cada passo do controle deslizante.
function labelArrange() {
  const cur = ARRANGES.find((a) => a.id === state.layout.arrange) || ARRANGES[0];
  $('#arrangeGlyph').textContent = cur.glyph;
  $('#arrangeName').textContent = cur.name;
}

function setLayout(patch, { refit = true } = {}) {
  Object.assign(state.layout, patch);
  touch({ layout: { ...state.layout } });
  labelArrange();
  render({ animate: true });
  if (refit) fit(true);
}

function openArrange(anchor) {
  const L = state.layout;
  const html = `
    <div class="menu-sec">
      <h4>Arranjo</h4>
      <div class="menu-row">
        ${ARRANGES.map((a) => `
          <button class="ico${L.arrange === a.id ? ' on' : ''}" data-arrange="${a.id}" title="${a.name} — ${a.desc}">
            <svg viewBox="0 0 20 20" width="20" height="20">${a.icon}</svg>
          </button>`).join('')}
      </div>
    </div>

    <div class="menu-sec">
      <h4>Arestas <em>clique numa aresta para mudar só ela</em></h4>
      <div class="menu-row">
        ${EDGE_STYLES.map((e) => `
          <button class="chip${L.edge === e.id ? ' on' : ''}" data-edge="${e.id}" title="${e.title}">${e.name}</button>`).join('')}
      </div>
      <div class="menu-row">
        ${DASH_STYLES.map((d) => `
          <button class="chip${L.dash === d.id ? ' on' : ''}" data-dash="${d.id}">${d.name}</button>`).join('')}
      </div>
      <div class="menu-row">
        ${ARROW_KINDS.map((a) => `
          <button class="chip${L.arrow === a.id ? ' on' : ''}" data-arrow="${a.id}" title="${a.title || 'Sem ponta na chegada'}">${a.name}</button>`).join('')}
      </div>
      <div class="menu-row">
        ${WIDTH_KINDS.map((w) => `
          <button class="chip${L.width === w.id ? ' on' : ''}" data-width="${w.id}">${w.name}</button>`).join('')}
      </div>
      ${state.edges.size ? `<div class="menu-row">
        <button class="chip warn" data-eforget>Limpar ${state.edges.size} aresta${state.edges.size > 1 ? 's' : ''} personalizada${state.edges.size > 1 ? 's' : ''}</button>
      </div>` : ''}
    </div>

    <div class="menu-sec">
      <h4>Espaçamento</h4>
      <label class="menu-slider">Entre irmãos
        <input type="range" min="8" max="90" step="2" value="${L.gapCross}" data-gap="gapCross">
        <b>${L.gapCross}</b></label>
      <label class="menu-slider">Entre níveis
        <input type="range" min="24" max="200" step="4" value="${L.gapMain}" data-gap="gapMain">
        <b>${L.gapMain}</b></label>
    </div>

    <div class="menu-foot one">
      <button data-reset>Restaurar padrão</button>
    </div>`;

  openPop('arrange', anchor, 'menu arrange', html, (el) => {
    const only = (sel, btn) => el.querySelectorAll(sel).forEach((o) => o.classList.toggle('on', o === btn));

    el.querySelectorAll('[data-arrange]').forEach((b) => {
      b.onclick = () => { setLayout({ arrange: b.dataset.arrange }); only('[data-arrange]', b); };
    });
    for (const prop of ['edge', 'dash', 'arrow', 'width'])
      el.querySelectorAll(`[data-${prop}]`).forEach((b) => {
        b.onclick = () => { setLayout({ [prop]: b.dataset[prop] }, { refit: false }); only(`[data-${prop}]`, b); };
      });
    el.querySelector('[data-eforget]')?.addEventListener('click', () => {
      state.edges.clear();
      saveEdges();
      render();
      closePop();
      openArrange(anchor);
    });
    el.querySelectorAll('[data-gap]').forEach((r) => {
      r.oninput = () => {
        setLayout({ [r.dataset.gap]: +r.value }, { refit: false });
        r.nextElementSibling.textContent = r.value;
      };
    });
    el.querySelector('[data-reset]').onclick = () => {
      setLayout({ ...LAYOUT_DEFAULT });
      closePop();
      openArrange(anchor);
    };
  });
}

$('#arrange').onclick = () => togglePop('arrange', $('#arrange'), () => openArrange($('#arrange')));

/* ---------- exportar ---------- */
const EXPORTS = [
  { id: 'svg', name: 'SVG', desc: 'vetor, abre em qualquer editor', run: exportSVG },
  { id: 'png', name: 'PNG', desc: 'imagem em 2×, pronta para colar', run: exportPNG },
  { id: 'html', name: 'HTML', desc: 'página para ler e marcar, sem editar',
    run: () => download(new Blob([exportHTML()], { type: 'text/html' }), FILE() + '.html') },
];

function openExport(anchor) {
  const html = `
    <div class="pick-col">
      <h4>Exportar <em>o grafo todo, com o fundo do estilo</em></h4>
      ${EXPORTS.map((e) => `
        <button class="theme-row" data-exp="${e.id}">
          <span class="tname">${e.name}<em>${e.desc}</em></span>
        </button>`).join('')}
    </div>`;
  openPop('export', anchor, 'picker', html, (el) => {
    el.querySelectorAll('[data-exp]').forEach((b) => {
      b.onclick = () => { closePop(); EXPORTS.find((e) => e.id === b.dataset.exp).run(); };
    });
  });
}

$('#export').onclick = () => togglePop('export', $('#export'), () => openExport($('#export')));

window.addEventListener('resize', closePop);

(() => {
  const sp = $('#splitter'), pane = $('#editorPane');
  let drag = false;
  sp.addEventListener('pointerdown', (e) => { drag = true; sp.setPointerCapture(e.pointerId); });
  sp.addEventListener('pointermove', (e) => {
    if (!drag) return;
    pane.style.width = Math.min(Math.max(280, e.clientX), window.innerWidth - 320) + 'px';
  });
  sp.addEventListener('pointerup', () => { drag = false; fit(); });
})();

window.addEventListener('resize', debounce(() => fit(), 150));

// teclado sobre o grafo: navegar e editar sem sair do canvas
document.addEventListener('keydown', (e) => {
  if (screen === 'hub') return;   // no hub o teclado é dele
  if (e.key === 'Escape' && pointer?.kind === 'link') { endLink(pointer); pointer = null; return; }
  // qualquer campo de texto manda no próprio Enter: o do editor, o do painel de
  // detalhes e o do texto em Markdown. Sem isto, digitar ali dispararia os
  // atalhos do grafo (Enter renomeia, Delete exclui, Ctrl+Z desfaz o documento)
  const t = e.target;
  if (state.editing || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
  if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); return undo(); }
  const sel = state.nodes.find((n) => n.key === state.selected);

  if (sel) {
    if (e.key === 'Enter')  { e.preventDefault(); return startEdit(sel); }
    if (e.key === 'Delete') { e.preventDefault(); return removeNode(sel); }
    if (e.key.startsWith('Arrow')) {
      const sibs = sel.parent.children;
      const i = sibs.indexOf(sel);
      const up = sel.parent.depth >= 0 ? sel.parent : null;
      const down = kids(sel)[0];
      const flip = sel.side < 0 ? -1 : 1;   // à esquerda do centro, tudo espelha
      const next = mode === 'v'
        ? { ArrowUp: up, ArrowDown: down, ArrowLeft: sibs[i - 1], ArrowRight: sibs[i + 1] }[e.key]
        : { ArrowUp: sibs[i - 1], ArrowDown: sibs[i + 1],
            ArrowLeft: flip > 0 ? up : down, ArrowRight: flip > 0 ? down : up }[e.key];
      if (next) { e.preventDefault(); selectNode(next, true); }
      return;
    }
  }
  if (e.key === 'f') fit(true);
  if (e.key === '+' || e.key === '=') zoomAt(1.2, stage.clientWidth / 2, stage.clientHeight / 2);
  if (e.key === '-') zoomAt(1 / 1.2, stage.clientWidth / 2, stage.clientHeight / 2);
});

/* ============================ 13. EXEMPLOS ============================ */
const EXAMPLES = {
  produto: `Roadmap 2026 #roadmap
  Descoberta
    Entrevistas com clientes :: 12 sessões
    Análise de concorrentes
    ! Definir problema central
  Entrega
    > Protótipo navegável
    ? Validação aprovada
      (x) Ajustes de escopo
      ( ) Beta fechado
      ( ) Lançamento público @roadmap
  Métricas
    Ativação D7
    Retenção M1 :: meta 42%`,

  onboarding: `Novo usuário #inicio
  > Cadastro
    E-mail e senha
    ? E-mail confirmado
      (x) Sim: seguir
      ( ) Não: reenviar link @inicio
  > Configuração inicial
    Escolher time
    Importar dados :: opcional
  ! Primeira ação de valor
    Criar primeiro projeto
    Convidar colega`,

  livro: `Livro: Sistemas Vivos
  Parte I — Fundamentos
    Cap 1. O que é um sistema
      Fronteiras
      Fluxos e estoques
    Cap 2. Feedback
      Alças de reforço
      Alças de equilíbrio :: exemplos práticos
  Parte II — Prática
    Cap 3. Modelagem
    Cap 4. Intervenção
      ! Pontos de alavancagem
  Apêndices
    Glossário
    Referências`,

  incidente: `Alerta disparado #alerta ~vermelho ~hexagono
  > Triagem (5 min)
    ? Impacto em produção
      ! Sim: abrir war room #warroom ~vermelho
      Não: agendar investigação ~cinza
  > Mitigação
    Rollback da última release
    Escalar réplicas
    ? Resolveu
      (x) Monitorar 30 min
      ( ) Escalar para on-call sênior @warroom
  > Pós-incidente
    Timeline dos fatos
    Ações preventivas :: com dono e prazo`,
};

$('#examples').onchange = (e) => {
  const k = e.target.value;
  if (!k) return;
  state.collapsed.clear();
  state.selected = null;
  setDoc(EXAMPLES[k]);
  fit();
  e.target.value = '';
};

/* ============================ 14. BOOT ============================ */
// versões antigas guardavam um estilo só (antes disso, 'dark'/'light'):
// vira o mesmo nos dois eixos
const OLD_NAMES = { dark: 'grafite', light: 'papel' };
const old = localStorage.getItem('fluxo.theme');
const legacy = OLD_NAMES[old] || old || 'grafite';
applyStyle({
  ui: localStorage.getItem('fluxo.ui') || legacy,
  graph: localStorage.getItem('fluxo.graph') || legacy,
}, { first: true });
labelArrange();
bootProjects();
afterFonts(() => { render(); fit(); });
