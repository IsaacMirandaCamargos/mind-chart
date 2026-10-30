# Fluxo — referência

Tabelas completas. O `SKILL.md` traz o julgamento; aqui estão os valores.

## Parser (`app.js`, seção 1)

- Indentação: espaço = 1 coluna, Tab = 4 colunas (até o próximo múltiplo de 4).
- Linha vazia e linha `// …` são descartadas antes de tudo.
- Bullet inicial (`-`, `*`, `+`, `•`) é removido.
- Ordem de leitura dos marcadores, **fixa**:
  1. `?` (losango) **ou** `>` (cápsula)
  2. `( )` (todo) **ou** `(x)`/`(X)`/`(✓)` (feito)
  3. `!` (destaque)
  4. `::` corta a nota do resto da linha
  5. `#id` (o último ganha), `@id` (todos, acumulam), `~token`
- `~token` é cor se estiver em `COLORS`, forma se estiver em `FORMS`; token
  desconhecido é simplesmente removido do rótulo — cuidado com typos silenciosos.
- Rótulo vazio vira `(sem título)`.
- `@id` só cria aresta se existir um `#id` correspondente e não for o próprio nó.
- Um `#id` duplicado: vale o primeiro nó que o declarou.
- Ids aceitam `[\w-]` — sem acento, sem espaço.

## Cores (`COLORS`, matiz HSL)

| token | matiz |
|---|---|
| `~vermelho` | 12 |
| `~laranja` | 32 |
| `~lima` | 96 |
| `~verde` | 158 |
| `~ciano` | 190 |
| `~azul` | 222 |
| `~cinza` | 228 (dessaturado por `--node-gray`) |
| `~roxo` | 268 |
| `~rosa` | 330 |

Sem `~cor`, cada raiz e cada ramo de **primeiro nível** recebe um matiz da lista
`--hues` do estilo, e os descendentes herdam.

## Formas

`~retangulo` · `~arredondado` · `~losango` · `~hexagono`

Automático: `?` → losango, `>` → arredondado, resto → retângulo. O `~forma`
sobrepõe sem mexer no marcador (um `?` pode ser hexágono e continuar decisão).

## Medidas do nó (`app.js`, seção 2)

| Constante | Valor | Efeito |
|---|---|---|
| `MAX_W` | 190px | largura em que o rótulo e a nota quebram linha |
| `MIN_W` | 84px | largura mínima da caixa |
| `PAD_X` / `PAD_Y` | 14 / 11 | respiro interno |
| `LH` / `NOTE_LH` | 18 / 15 | altura de linha do rótulo / da nota |
| status | +18px | a caixinha de `( )`/`(x)` alarga o nó |
| losango | +26 / +12 | a forma pede folga |
| hexágono | +30 | idem, na horizontal |

Consequência prática: ~24–28 caracteres por linha no corpo padrão. A quebra é
por palavra — uma palavra sozinha maior que 190px estoura a caixa.

## Arranjos (`ARRANGES`)

| id | nome | forma |
|---|---|---|
| `v` | Árvore | de cima para baixo (padrão) |
| `h` | Mapa | da esquerda para a direita |
| `mind` | Mapa duplo | ramos divididos nos dois lados de cada raiz |
| `radial` | Radial | anéis concêntricos; fatia angular proporcional às folhas |

- **Mapa duplo**: divisão por metade da *contagem* de ramos, não por peso — um
  ramo novo empurra a fronteira em um, sem reembaralhar os lados.
- **Radial**: raiz única fica exatamente no centro; anel sem volta suficiente se
  afasta até caber. Curva e cotovelo dão no mesmo resultado.

## Arestas

`layout` do projeto: `{ arrange, edge, dash, arrow, width, gapCross, gapMain }`

| Campo | Valores | Padrão |
|---|---|---|
| `edge` | `auto` `curva` `cotovelo` `reta` | `auto` |
| `dash` | `solida` `tracejada` `pontilhada` `traco-ponto` | `solida` |
| `arrow` | `nenhuma` `seta` `cheia` `bolinha` `barra` | `nenhuma` |
| `width` | `fina` `media` `grossa` | `media` |
| `gapCross` | 8–90 (passo 2) — entre irmãos | 22 |
| `gapMain` | 24–200 (passo 4) — entre níveis (no radial, passo dos anéis) | 62 |

`edge: 'auto'` segue `--edge-style` do estilo de grafo. O tracejado é medido em
múltiplos da espessura. Cada aresta pode ter estilo próprio (clique nela), e é
endereçada pelo **caminho do filho**: sobrevive a renomear, não a reordenar
irmãos. `Aplicar a todas` promove a combinação a padrão e limpa as
personalizações.

Arestas `@` nascem tracejadas, ponta cheia, na cor de destaque; encostam na
borda pela tangente da curva. Painel próprio, com `Remover ligação` (apaga só o
`@id` da linha de origem).

## Estilos

Oito nomes, nos dois eixos independentes — página (`data-ui`) e grafo
(`data-graph`):

`grafite` · `papel` · `blueprint` · `nanquim` · `neon` · `botanico` · `manga` · `sumie`

Arquivos: `styles/ui/<id>.css` e `styles/graph/<id>.css`. Registro em
`UI_THEMES` / `GRAPH_THEMES` (`app.js`, seção 4) e `<link>` no `index.html`.

Seletores soltos de propósito (`[data-ui="x"]`, não `:root[...]`), para que um
pedaço da página possa ser pintado com outro estilo — é disso que a prévia do
seletor vive.

### Tokens de grafo mais usados

| Token | Papel |
|---|---|
| `--hues` | matizes dos ramos, em ordem |
| `--node-chroma` / `--node-gray` | multiplicadores de saturação |
| `--node-fill` `--node-stroke` `--node-text` `--node-soft` `--node-edge` | S/L de cada parte |
| `--node-radius` `--node-stroke-width` `--edge-width` | geometria do traço |
| `--edge-style` | traçado sugerido: `curva` `cotovelo` `reta` |
| `--graph-font` `--graph-size` `--graph-weight` (+ `-root`) | tipografia |
| `--graph-accent` | cor das arestas `@` e das setas |
| `--export-bg` | fundo do SVG/PNG exportados |
| `--stage-bg` `--grid` `--grid-size` | o palco (CSS comum) |

Traço à mão (opcionais, zero por padrão): `--stroke-rough`,
`--stroke-rough-step`, `--node-shape-set` (`manga`/`sumie`), `--node-wash`,
`--node-enso`, `--node-seal`, `--edge-dry`, `--edge-taper`, `--node-tone`
(+ `-band`, `-offset`), `--node-accent-invert`, `--node-speed-lines`.

O tremor é determinístico (semente = chave do nó/aresta). **Acima de 220 nós o
traço caro se desliga sozinho.**

## Esquema do projeto (`fluxo.projects`)

```js
{ current: 'p…', list: [ {
    id, name, auto,        // auto: o nome segue a 1ª linha do texto
    doc,                   // o texto indentado — fonte da verdade
    graph: 'grafite',      // estilo de grafo do fluxo
    layout: { … },         // ver Arestas
    edges: {},             // caminho do filho -> estilo parcial
    notes: {},             // #id do nó -> texto em Markdown
    collapsed: [],         // chaves de nós colapsados no grafo
    folds: [],             // caminhos de nós com o texto dobrado
    created, updated,
} ] }
```

Fora do projeto, só preferências de quem usa: `fluxo.ui` (estilo da página),
`fluxo.hubSort`, `fluxo.screen`.

Toda gravação passa por `touch(patch)` (`projects.js`), que escreve no projeto
aberto e em mais nenhum, e fica fechada durante o carregamento de um projeto.

## Funções úteis no console

| Chamada | Efeito |
|---|---|
| `createProject(nome, doc)` | cria e abre um fluxo novo |
| `setDoc(texto)` | troca o texto do fluxo aberto (entra no `Ctrl+Z`) |
| `setLayout({…})` | arranjo/arestas/espaçamento, com redesenho |
| `applyStyle({ ui, graph })` | troca os estilos |
| `fit()` | reenquadra |
| `EXAMPLES` | os quatro exemplos: `produto` `onboarding` `livro` `incidente` |

## Atalhos que valem mencionar ao usuário

Editor: `Tab`/`Shift+Tab` indenta · `Alt+↑`/`Alt+↓` move o nó com a subárvore ·
seta na régua dobra o bloco.
Palco: roda = zoom · arrastar o fundo = pan · `F` ajusta à tela · duplo clique no
nó edita · botão direito abre detalhes · `Ctrl+Z` desfaz.
Hub: `N` novo · `/` busca · `F2` renomeia · `Esc` volta.
