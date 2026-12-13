# Escrever um estilo novo

Um estilo é **um arquivo de tokens**, sem uma linha de JavaScript. Copie o
vizinho mais parecido, troque os valores, ligue o arquivo no `index.html` e
acrescente uma entrada em `UI_THEMES` ou `GRAPH_THEMES` (`app.js`).

Os seletores são `[data-ui="<id>"]` e `[data-graph="<id>"]`, soltos de propósito
— não `:root[...]` — para que um pedaço da página possa ser pintado com outro
estilo. É disso que a prévia do seletor vive.

**`styles/ui/<id>.css`** — página: `--bg` `--panel` `--panel-2` `--ink`
`--ink-soft` `--ink-faint` `--line` `--line-strong` `--accent` `--accent-soft`
`--shadow` `--radius`, o realce do texto (`--syn-id` `--syn-ref` `--syn-mod`) e
`--usw1..3`, as três cores que representam o estilo na lista.

**`styles/graph/<id>.css`** — desenho. O fundo (`--stage-bg`, `--stage-ink`,
`--grid`, `--grid-size`) é CSS comum; o resto o `app.js` lê com
`getComputedStyle`:

| Token | Papel |
|---|---|
| `--hues` | os matizes que os ramos recebem, em ordem |
| `--node-chroma` / `--node-gray` | multiplicam a saturação (de tudo / só do `~cinza`) |
| `--node-fill` `--node-stroke` `--node-text` `--node-soft` `--node-edge` | saturação e luminosidade de cada parte, em HSL |
| `--node-radius` `--node-stroke-width` `--node-accent-width` `--edge-width` | a geometria do traço |
| `--edge-style` | traçado sugerido: `curva`, `cotovelo` ou `reta` — o painel de arranjo pode sobrepor |
| `--graph-font` `--graph-size` `--graph-weight` `--graph-weight-root` | tipografia dos nós |
| `--graph-font-root` `--graph-size-root` | família e corpo só da raiz, quando ela pede um display próprio — uma script de pincel rende bem menor que uma serifa no mesmo corpo |
| `--text-halo` | contorno do papel atrás da letra, para ela não sumir sobre uma textura |
| `--graph-accent` | cor das arestas `@ref` e das setas |
| `--export-bg` | fundo do SVG e do PNG exportados |
| `--gsw1..3` | as cores do estilo na lista |

## Traço à mão

Cinco tokens a mais tiram o desenho do compasso. Todos são opcionais e valem
zero por padrão: um estilo geométrico não paga nada por eles.

| Token | Papel |
|---|---|
| `--stroke-rough` | amplitude do tremor do contorno, em px (`0` desliga) |
| `--stroke-rough-step` | de quantos em quantos px o traçado é amostrado — passo maior, linha mais solta |
| `--node-shape-set` | conjunto de formas próprias: `manga` troca o losango do `?` por um balão de impacto; `sumie` abandona a caixa e faz de todo nó uma mancha de tinta |
| `--node-wash` | valor por diluição: o nível se lê na carga da tinta, e nos dois mais carregados a letra passa para o papel. O `!` recebe dois níveis a mais — a ênfase é mais tinta, não outra cor |
| `--node-enso` | círculo de pincel em volta da decisão: começa carregado e termina seco, e a abertura é onde o pincel deixou o papel |
| `--node-seal` | carimbo no destaque, na cor do `--graph-accent` — numa pintura de tinta a ênfase é o selo do autor, o único vermelho do desenho |
| `--edge-dry` | *kasure*: o pincel que vai secando deixa o papel aparecer dentro do traço |
| `--edge-taper` | a aresta vira pincel: forma preenchida, cheia na saída e fina na chegada. Quem escolheu tracejado mantém o tracejado |
| `--node-tone` | retícula de meio-tom, uma densidade por nível — é o que substitui o matiz num desenho sem cor (`--tone-ink`, `--tone-paper` afinam o ponto) |
| `--node-tone-band` | tira a retícula de dentro do nó e a põe atrás, numa faixa desta largura. A caixa volta a ser papel limpo e a letra deixa de disputar com o ponto — é o arranjo do quadrinho impresso, em que o texto sempre mora numa área branca |
| `--node-tone-offset` | desloca essa faixa. Em `0` ela sai pareja dos quatro lados e vira auréola; acima disso, vira sombra |
| `--node-accent-invert` | o `!` vira caixa cheia de tinta com a letra no papel |
| `--node-speed-lines` | e ganha linhas de impacto em volta |

O tremor é **determinístico**: a semente vem da chave do nó ou da aresta, então
o mesmo nó treme sempre igual e o desenho fica parado. Acima de 220 nós o traço
caro se desliga sozinho — o estilo continua, o custo por quadro não.

O que o CSS resolve sozinho fica só no arquivo do estilo: a grade milimetrada do
Blueprint, a fibra do papel do Nanquim, o halo do Neon, a retícula do Mangá e o
washi do Sumi-ê são regras comuns, escopadas em `:root[data-graph="<id>"]`.

O Sumi-ê custou o que o Mangá custou, e pela mesma razão: **um estilo só de
tokens acaba parecendo os outros**, porque herda o vocabulário deles — a caixa
arredondada, o contorno, a cor por ramo. Trocar valores muda o tom; trocar
mecanismo muda o desenho. Cada estilo forte trouxe os seus:

| | Mangá | Sumi-ê |
|---|---|---|
| o nó | caixa de contorno grosso | mancha de tinta, sem contorno |
| a hierarquia | densidade da retícula | diluição da aguada |
| a decisão `?` | balão de impacto | enso em volta |
| o destaque `!` | negativo + linhas de impacto | mais tinta + carimbo |
| a aresta | pincelada limpa | pincelada com falha de pincel seco |
