# Fluxo

Plataforma interativa para criar grafos e workflows escrevendo texto indentado.
Cada nível de indentação vira um nó filho. Sem build, sem dependências:
abra `index.html` no navegador.

```bash
xdg-open index.html      # ou: python3 -m http.server 8000
```

![Editor de texto à esquerda e grafo à direita](docs/editor.png)

## Fluxos

A tela de entrada é o **hub**: uma grade com todos os seus fluxos, cada um com a
miniatura do próprio grafo. Cada fluxo guarda o seu texto, arranjo e estilo.

![Hub com os fluxos em miniatura](docs/hub.png)

| Ação | Como |
|---|---|
| Abrir | clique no cartão (ou `←` `→` e `Enter`) |
| Criar | `＋ Novo fluxo` ou a tecla `N` |
| Renomear | botão `✎`, duplo clique no nome ou `F2` |
| Duplicar | botão `⧉` |
| Baixar o texto | botão `↓` |
| Excluir | botão `✕`, com **Desfazer** por sete segundos |
| Buscar | `/`, por nome ou conteúdo |
| Ordenar | recentes, nome, tamanho ou *minha ordem* |
| Reordenar | arraste pelo `⠿` |

## Sintaxe

A hierarquia vem só da indentação (2 espaços ou Tab). O resto é opcional:

| Marca | Efeito |
|---|---|
| `#id` | dá um nome ao nó |
| `@id` | cria uma aresta extra até o nó `#id` (linha tracejada; também dá para puxar essa seta no grafo) |
| `?` | nó de decisão (losango) |
| `>` | nó de ação (cápsula) |
| `( )` / `(x)` | tarefa pendente / concluída |
| `!` | destaque (borda mais forte, outro matiz) |
| `~cor` | cor fixa: `azul` `roxo` `rosa` `vermelho` `laranja` `verde` `ciano` `lima` `cinza` |
| `~forma` | forma fixa: `retangulo` `arredondado` `losango` `hexagono` |
| `:: texto` | nota em letra menor dentro do nó |
| `// texto` | comentário, ignorado no grafo |
| `-` `*` `+` | bullets são ignorados (cola de Markdown funciona) |

```
Roadmap 2026 #roadmap
  Descoberta
    Entrevistas com clientes :: 12 sessões
    ! Definir problema central
  Entrega
    > Protótipo navegável
    ? Validação aprovada
      (x) Ajustes de escopo
      ( ) Lançamento público @roadmap
```

## Editor de texto

- `Tab` / `Shift+Tab` indenta e desindenta (linha ou seleção)
- `Enter` mantém o nível atual
- `Alt+↑` / `Alt+↓` trocam o nó de lugar com o irmão anterior ou seguinte,
  levando a subárvore junto — no fim do nível, não acontece nada
- o cursor no texto destaca o nó correspondente no grafo

### Navegar em textos longos

- **Trilha** acima do editor com o caminho do nó sob o cursor
- **Linha ativa** destacada e **guias de indentação**
- **A câmera segue o cursor**, enquadrando o nó atual e os filhos
- **Dobrar**: a seta na régua recolhe os filhos em `⋯ N linhas` (clique para
  abrir). Dobrar afeta só o texto; para esconder ramos no grafo, use o `−` do nó

## Nós interativos

O grafo não é só uma saída: cada ação nele reescreve o texto, que continua sendo
a fonte da verdade. Os nós se movem com transição animada em vez de saltar.

| Ação | Como |
|---|---|
| Editar o rótulo | duplo clique no nó (`Enter` salva e cria irmão, `Tab` salva e cria filho, `Esc` cancela) |
| Criar filho | botão `+` que aparece ao passar o mouse |
| Excluir nó e descendentes | botão `×` ao lado |
| Trocar de pai | arraste o nó sobre outro; soltar no vazio o transforma em raiz |
| Ligar dois nós | puxe a seta `→` do nó até o outro; solte fora para desistir (`Esc` também) |
| Marcar tarefa | clique na caixinha de `( )` / `(x)` |
| Colapsar ramo | botão `−` na saída do nó (mostra `+n` do que ficou escondido) |
| Ver e mudar detalhes | **botão direito** no nó (ou o botão `⋯`) abre o painel |
| Escrever um texto longo | no painel de detalhes, **Texto** → abre o painel de Markdown à direita; depois, a marca `≡` no canto do nó reabre |
| Selecionar e navegar | clique no nó; setas andam entre pai, filhos e irmãos, seguindo a direção do arranjo (no mapa duplo, os ramos da esquerda espelham) |
| `Enter` / `Delete` | edita ou exclui o nó selecionado |
| `Ctrl+Z` | desfaz a última alteração feita pelo grafo |

Um nó criado ou selecionado fora da área visível traz a tela junto.

## Texto do nó

A nota `::` cabe em uma linha. Para textos longos, o nó ganha um **texto em
Markdown** num painel à direita.

Abra pelo painel de detalhes (**Texto** → *Escrever um texto*) ou pela marca `≡`
no canto do nó. `Ctrl+Enter` alterna entre `Escrever` e `Ler`; `Esc` fecha. O
texto é salvo sozinho e fica ligado ao `#id` do nó, então sobrevive a renomear e
reordenar.

## Forma e cor: auto ou manual

Por padrão os dois são **automáticos**: a forma vem do marcador da linha (`?`
vira losango, `>` vira cápsula, o resto é retângulo) e a cor vem do ramo — cada
ramo de primeiro nível recebe um matiz próprio, e os filhos herdam.

O painel do botão direito troca qualquer um dos dois no nó, sem sair do
automático nos demais:

- **Forma** — Auto, retângulo, cápsula, losango ou hexágono
- **Cor** — Auto ou uma das nove cores fixas
- **Marcas** — destaque, tarefa pendente/concluída, decisão, ação
- **Nota** — a linha menor dentro do nó
- **Ações** — filho, irmão, renomear, excluir

Cada escolha vira um token no texto (`~verde`, `~hexagono`), então continua
visível, editável à mão e versionável. Voltar para `Auto` apaga o token.

## Arranjo

O botão **Arranjo**, no canto do palco, define a forma do desenho.

| Arranjo | Forma |
|---|---|
| **Árvore** `↓` | de cima para baixo, o padrão |
| **Mapa** `→` | da esquerda para a direita |
| **Mapa duplo** `↔` | cada raiz no centro, ramos dos dois lados |
| **Radial** `✳` | anéis concêntricos em volta da raiz |

As arestas podem ser **Auto**, **Curva**, **Cotovelo** ou **Reta**, com escolha
de traço, ponta e espessura. Clique numa aresta para estilizar só ela;
`Aplicar a todas` torna a combinação padrão. Há também controles de
**espaçamento** entre irmãos e entre níveis.

Para **ligar dois nós**, puxe a seta `→` de um até o outro: o `#id` e o `@id`
são escritos no texto.

## Grafo

Os controles moram **dentro do palco**, não na barra do topo: quem mexe no
desenho fica junto do desenho, e se veste com os tokens do estilo do grafo. No
canto inferior esquerdo, o que mexe na vista — `− Ajustar +`, `↺ Desfazer` e
`⊟ Colapsar` (que vira `⊞ Expandir`); no direito, o que mexe na forma —
`Arranjo` e `Estilo do grafo`; no alto à direita, `⤓ Exportar`. A barra de cima
ficou só com o que é do documento: o fluxo aberto, os exemplos e o estilo da
página.

- roda do mouse: zoom; arrastar o fundo: pan; `F`: ajustar à tela
- botão direito no vazio não faz nada: o palco é uma tela, não um documento —
  não há menu do navegador nem seleção dos rótulos
- `⤓ Exportar`, no alto à direita do palco, abre três saídas: **SVG** (vetor),
  **PNG** (2×) e **HTML** (a página de leitura, abaixo). As duas primeiras saem
  com o fundo do estilo de grafo em vigor. O arquivo leva o nome do fluxo, sem
  acento nem espaço
- tudo fica no `localStorage`: os fluxos em `fluxo.projects` (texto, colapsos,
  dobras, arranjo, arestas, textos dos nós e estilo do grafo de cada um), e à
  parte só o estilo da página (`fluxo.ui`), a ordenação do hub e qual foi a
  última tela

### Página de leitura (HTML)

O SVG e o PNG são imagens: quem recebe, olha. O HTML é a terceira saída — **um
arquivo só**, com estilo, script e desenho dentro, que se abre no navegador e
ainda responde:

- navegar no grafo (roda para zoom, arrastar para mover, `Ajustar` ou `F`)
- **no celular**: um dedo arrasta, dois dedos beliscam para ampliar em torno do
  ponto entre eles, toque duplo amplia no ponto tocado, e os botões `− +` do
  cabeçalho dão um alvo para o dedo quando a pinça é desconfortável. O gesto é
  lido pelos eventos de toque crus (e pelo `gesturechange`, no Safari), porque
  só assim o navegador larga o pinch da própria página e deixa o desenho ampliar
- clicar num nó para ler o que ele guarda: a nota e o texto em Markdown já
  convertido, no painel da direita
- uma lista lateral com a árvore inteira, que acompanha a seleção
- **marcar tarefa como concluída**, no desenho ou na lista, com barra de
  progresso — e `Reiniciar` para desmarcar tudo
- buscar por nome ou nota: a lista filtra e o desenho apaga quem não casa

O que ela **não** faz é editar: não dá para renomear, criar, mover ou reindentar
nada. É um documento de leitura, e o texto-fonte não vai junto. As marcações de
quem lê ficam no `localStorage` do navegador dela, presas a uma assinatura do
desenho — trocar o fluxo e reexportar começa uma contagem nova, em vez de
herdar marcas de outro documento.

Ela exporta **o que está desenhado**: um ramo colapsado não aparece, do mesmo
jeito que não aparece no SVG. Expanda tudo antes se quiser tudo.

O estilo da página exportada é o estilo em vigor na hora de exportar: os tokens
de cor são copiados para dentro do arquivo. Abaixo de 860 px a página vira uma
coluna: o desenho em cima, o painel e a lista embaixo.

## Estilos

| Mangá | Sumi-ê |
|---|---|
| ![Estilo Mangá](docs/estilo-manga.png) | ![Estilo Sumi-ê](docs/estilo-sumie.png) |
| **Blueprint** | **Neon** |
| ![Estilo Blueprint](docs/estilo-blueprint.png) | ![Estilo Neon](docs/estilo-neon.png) |

O estilo tem **dois eixos independentes**, e cada seletor mora junto do que ele
muda:

- **Página** — no canto superior direito da barra: topbar, editor, painéis, o
  realce do texto.
- **Grafo** — no cantinho do próprio palco, embaixo à direita: fundo, nós,
  arestas, tipografia, fundo do SVG e do PNG.

Os mesmos nove nomes existem nos dois eixos:

| Estilo | Como página | Como grafo |
|---|---|---|
| **Grafite** | escuro e neutro (o padrão) | nós escuros de traço claro |
| **Papel** | claro e sóbrio | o que melhor imprime |
| **Blueprint** | azul de cianotipia | monoespaçado, canto vivo, arestas em cotovelo |
| **Nanquim** | papel de algodão | tinta e serifa, quase sem cor |
| **Neon** | quase preto arroxeado | traço saturado com halo |
| **Botânico** | claro e terroso | matiz vegetal, cantos largos |
| **Mangá** | papel de revista, tinta e um vermelho | preto e branco: nanquim, retícula e balão de impacto |
| **Sumi-ê** | washi, tinta e o vermelho do carimbo | mancha, pincel seco, enso e carimbo |
| **Pergaminho** | folhas envelhecidas e tinta sépia | mapa de RPG: papel rasgado, pena e lacre de cera |

Para criar um estilo novo, veja [docs/estilos.md](docs/estilos.md).

## Arquivos

| Arquivo | Papel |
|---|---|
| `index.html` | estrutura, barra do topo, controles do palco e o hub |
| `styles/base.css` | estrutura, editor, palco — e os tokens com valor de partida |
| `styles/ui/<id>.css` | um arquivo por estilo de página, só tokens |
| `styles/graph/<id>.css` | um arquivo por estilo de grafo, tokens (+ o fundo do palco) |
| `projects.js` | os projetos e o hub: guarda, miniaturas, grade e transições |
| `app.js` | parser → layout → SVG animado → interações → documento/vista → editor |
| `styles/hub.css` | a tela de entrada |
| `styles/notes.css` | o painel de texto e a tipografia do Markdown |

O `app.js` está dividido em seções numeradas (parser, medidas, layout, cores,
render, viewport, nós interativos, documento/vista/dobras, painel de detalhes,
editor, texto do nó, exportação, UI, exemplos) para facilitar a iteração.

O `projects.js` carrega antes e só toca no app dentro de funções, chamadas
quando tudo já existe. Ele é dono de uma única porta de gravação: `touch(patch)`
escreve no projeto aberto e em mais nenhum. Toda gravação do app passa por ela —
salvar o texto, colapsar, dobrar, mudar o arranjo, estilizar uma aresta — e é
por isso que trocar de fluxo não vaza estado de um para o outro. Durante o
carregamento de um projeto a porta fica fechada, para que o próprio ato de abrir
não conte como edição.
