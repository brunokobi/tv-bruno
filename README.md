# Bruno Kobi · TV

Player pessoal de **listas M3U/M3U8** para assistir TV em casa, com a identidade visual de
[brunokobi.tech](https://brunokobi.tech) (preto + verde `#42c920`, Poppins, HUD monoespaçado).
É genérico: exibe os canais de **qualquer lista que você cadastrar** (por URL ou enviando o arquivo),
como VLC/TiviMate. Na primeira execução já vem com a lista pública do [iptv-org](https://github.com/iptv-org/iptv).

> O conteúdo exibido é o das listas que você cadastra — use listas que você tem direito de assistir.

## Stack

- **web/** — React 18 + Vite + TypeScript + Chakra UI v2 + Framer Motion + hls.js (mesma base do portfólio)
- **server/** — Node 20 + Express + TypeScript:
  - **listas**: cadastro por URL ou upload, ativar/desativar, renomear, reordenar, atualizar, remover —
    salvas em `data/lists.json` (+ `data/uploads/`). A ordem das listas define a numeração dos canais.
  - **catálogo**: junta as listas ativas; entradas com o mesmo `tvg-id` viram fontes alternativas do
    mesmo canal; busca, categorias e paginação no servidor (testado com 300 mil itens: busca em ~70 ms).
  - **status**: testa cada stream periodicamente (listas acima de `PROBE_MAX` itens não são testadas).
  - **proxy HLS** (`/api/hls`): toca streams `http` dentro de página `https`, contorna CORS e injeta
    User-Agent/Referer. Só alcança hosts das listas; endereços internos/privados são bloqueados
    (inclusive via redirect e no cadastro de listas por URL).
  - Formatos: HLS (`.m3u8`) via hls.js; MP4/WebM pelo player nativo. MKV/AVI e MPEG-TS cru
    dependem do navegador (em geral não tocam).

## Rodando

```bash
npm install
npm run build && npm start          # http://localhost:8787 (front + API)

# desenvolvimento (2 terminais)
npm run dev:server                   # API em :8787
npm run dev:web                      # Vite em :5173 com proxy /api
```

`npm test` (parser, catálogo, reescrita de playlist, guarda SSRF) · `npm run typecheck`.

## Configuração (env)

| Variável | Padrão | O que faz |
|---|---|---|
| `PORT` | `8787` | Porta HTTP |
| `DATA_DIR` | `./data` | Onde ficam `lists.json` e os uploads |
| `ADMIN_TOKEN` | — | Se definido, exige essa senha para cadastrar/alterar listas (obrigatório se exposto na internet) |
| `COUNTRIES` | `br` | Só na 1ª execução: países do iptv-org cadastrados como listas iniciais |
| `EXTRA_PLAYLISTS` | — | Só na 1ª execução: URLs extras cadastradas como listas |
| `REFRESH_HOURS` | `6` | Recarrega as listas por URL |
| `HEALTH_MINUTES` | `120` | Re-testa os streams |
| `PROBE_CONCURRENCY` | `16` | Testes em paralelo |
| `PROBE_MAX` | `3000` | Listas maiores que isso não são testadas (status "não verificado") |
| `MAX_LIST_MB` | `300` | Tamanho máximo de uma lista (download ou envio) |

Memória: as listas ficam em disco (`data/uploads`, `data/cache`) e são lidas em streaming; na memória fica só o catálogo (~1 KB por item; testado com 900 mil itens em 3 listas, heap ~1,3 GB). O `npm start` limita o heap em 2 GB.

O status online/offline é medido **de onde o servidor roda**: numa VPS fora do Brasil, canais
com bloqueio geográfico aparecem offline (use "Offline: visíveis" pra tentar mesmo assim).

## TV Aberta · Vitória-ES

`npm run preset:vitoria` gera `presets/tv-aberta-vitoria-es.m3u` com os canais abertos de
Vitória-ES numerados como na TV digital (`tvg-chno`: 2.1, 4.1, 6.1…), usando transmissões
públicas do iptv-org. Envie o arquivo em **Listas → Arquivo** e suba a lista para o topo.
Afiliadas sem stream próprio usam o sinal da rede (indicado no nome); vários desses sinais
bloqueiam acesso de fora (403). Para a programação local de verdade, o caminho é antena +
sintonizador ISDB-T (Tvheadend), cadastrado aqui como mais uma lista.

Qualquer lista com `tvg-chno` mostra esse número nos cards e aceita discagem `4.1`
(tecla `.` ou `-` do controle como separador).

## Controles (teclado / controle remoto)

`← ↑ → ↓` navegar · `Enter` assistir · `PgUp/PgDn` (ou Channel±) trocar canal · `0–9` ir pelo número (`4.1` para sub-canal) ·
`F` tela cheia · `I` info · `/` buscar · `Esc` limpar busca.
Favoritos, recentes e categoria ficam no `localStorage`.

## Deploy

`docker compose up -d --build` — o `docker-compose.yml` traz labels do Traefik pra
`tv.brunokobi.tech` na rede `coolify` (vpsrafa), volume `tv-bk-data` para as listas e exige
`ADMIN_TOKEN` no `.env`. Precisa do registro DNS antes.

## Guia de programação (EPG)

- Fontes XMLTV (`.xml` ou `.xml.gz`) em **Listas → Guia de programação**. No primeiro start são cadastrados os guias Brasil do epgshare01 (`EPG_URLS`, separados por vírgula, troca esse padrão).
- Atualiza junto com as listas (`REFRESH_HOURS`) e guarda em memória só a janela de 2h atrás até 48h à frente.
- Casamento com os canais: `tvg-epg` → `tvg-id` → nome normalizado ("Rede Globo (1080p)" ≈ "São Paulo/SP  Globo").
- Aparece como "agora / a seguir" no player, como "▶ programa" nos cards e na visão **Guia** (botão Grade/Guia).
- API: `GET /api/epg/now?ids=a,b&n=4`, `GET /api/epg/channel/:id`, `GET|POST /api/epg/sources`, `PATCH|DELETE /api/epg/sources/:id`, `POST /api/epg/sources/:id/refresh` (mutações exigem `ADMIN_TOKEN`).

## Antena (Tvheadend) · canais locais dentro do app

Para Gazeta/Tribuna/TV Vitória locais, o caminho legal é um sintonizador ISDB-T USB (compatível com DVB no Linux) + [Tvheadend](https://tvheadend.org) na rede de casa:

1. Escaneie os canais no Tvheadend (frequências UHF da tabela de Vitória-ES).
2. Libere o host: `LAN_SOURCES=192.168.0.50` (IPs, CIDRs como `192.168.0.0/24` ou hostnames). Fora dessa lista, IPs privados continuam bloqueados pelo filtro anti-SSRF.
3. Adicione a lista `http://<tvheadend>:9981/playlist/channels` em **Listas**.

O app toca o MPEG-TS cru do Tvheadend via mpegts.js (sempre pelo proxy). Se o áudio não sair (HE-AAC/LATM do ISDB-T), use um perfil de transcodificação do Tvheadend com áudio AAC-LC.

## YouTube ao vivo

- Links do YouTube numa lista tocam no **player oficial incorporado** (youtube-nocookie): `https://www.youtube.com/channel/<ID>/live`, `https://www.youtube.com/@handle/live`, `watch?v=`, `youtu.be/`, `/live/<id>`.
- Para canais (`/live`), o servidor descobre o vídeo que está no ar (`GET /api/youtube?u=`); canal fora do ar fica *offline* e some da grade até entrar ao vivo — os canais do YouTube são verificados a cada 3 min.
- Lista pronta: `npm run preset:youtube` gera `presets/youtube-ao-vivo.m3u` (CNN Brasil, Jovem Pan News, SBT News, Record News, Band Jornalismo, UOL, CanalGov, TV Brasil, TV Senado, Canal Rural, Balanço Geral ES). Para incluir outro canal, acrescente o @ em `server/scripts/youtube-ao-vivo.ts`.

## Séries e capítulos

Itens da **mesma lista** com o mesmo nome e marcação de episódio viram um card de série com submenu de temporadas/episódios (vale para qualquer lista: webséries, novelas, podcasts):

`Nome S01E02` · `Nome s1e2` · `Nome T1 E2` / `Temporada 1 Episódio 2` · `Nome 1x02` · `Nome - Ep. 3` / `Episódio 3` · `Nome - Capítulo 12` / `Cap. 12` · `Nome Parte 2`

Só agrupa quando há 2+ episódios. API: `GET /api/channels?collapse=1` (um card por série, com `episodes`) e `GET /api/series?key=`.

## Meus links (um canal por vez)

Em **Listas → Link**: nome + link (YouTube `@canal`, `/channel/…`, `/c/…`, `/live`, vídeo; ou transmissão direta `.m3u8`/`.mp4`) + categoria opcional. Os canais ficam na lista editável "Meus links" (`GET/POST /api/links`, `DELETE /api/links/:index`). Um link de *lista* de canais é recusado com aviso para usar a aba URL.

## Versão web (Netlify, sem servidor)

`npm run build:netlify` gera `web/dist` no **modo estático**: não há servidor; o "backend" roda no navegador (`web/src/local/engine.ts`), reaproveitando os módulos puros de `server/src` (`catalog`, `m3u-core`, `sections`, `series`, `epg-core`, `youtube-core`, `text`). O `netlify.toml` configura build, publicação e o repasse do guia (`/xmltv/*` → epgshare01, que não libera CORS).

- As listas ficam **só no navegador** de cada pessoa (IndexedDB); nada é enviado para servidor.
- Sem proxy: tocam os canais cujo servidor libera acesso pelo navegador (CORS) e usam `https`. Os outros mostram o aviso e funcionam na versão local (ou no app de TV).
- YouTube: links `youtube.com/channel/UC…` tocam o ao vivo do canal pelo embed oficial.
- A versão local (servidor Node, `npm run build` + `npm start`) continua igual.

### Lista pronta na vpsrafa

`npm run lista:exportar` junta as listas da versão local em `presets/tv-bk.m3u` (sem as listas em `EXCLUIR` nem hosts não oficiais). Ela é servida em **https://tv-listas.brunokobi.tech/tv-bk.m3u** (nginx `tv-listas-web` em `~/apps/tv-listas`, arquivos em `/var/www/tv-listas`, CORS liberado). Para atualizar, copie o arquivo para `/var/www/tv-listas/` na vpsrafa. A versão web oferece essa lista na tela inicial vazia (`VITE_DEFAULT_LIST_URL` no `netlify.toml`).

**YouTube na versão web:** a função `netlify/functions/yt-live.mts` (rota `/api/yt-live?c=UC…,@handle`) consulta no YouTube qual vídeo está ao vivo em cada canal; o player abre esse vídeo e o app marca quem está no ar (a cada 3 min). Ela só aceita ids de canal e @handles do YouTube; nenhum vídeo passa por ela.

**Ordem em Filmes/Séries:** dentro de uma categoria, o padrão é **Lançamentos** (ano lido do título, como "Filme (2024)"; mais novo primeiro, sem ano no fim) e há **A–Z**. O campo "Buscar em …" filtra pelo nome sem sair da categoria. API: `sort=release|az` em `/api/channels`.

**Ordem das categorias:** o menu e as fileiras da tela inicial seguem "mais assistido primeiro" (TV Aberta, Filmes, Séries, Esportes, Notícias…). As subcategorias usam a lista `POPULAR` de `server/src/sections.ts` (Lançamentos, plataformas, gêneros…); as que não estão nela vêm depois, pela quantidade de itens.

## Player: vídeo sob demanda e qualidade

- **Vídeo sob demanda** (filme, episódio, gravação; detectado pela duração ou pela playlist HLS finalizada): barra de posição, voltar/adiantar 10 s e pausar. Teclado e controle: `J` / `L` / `K` e as teclas de mídia (retroceder, avançar, play/pause).
- **Indicador de qualidade** sempre visível: resolução, taxa do vídeo e uma avaliação (Ótimo / Instável / Fraco) a partir de travadas no último minuto, quanto já está carregado à frente e quadros perdidos nos últimos 10 s. Os detalhes aparecem ao passar o mouse. No YouTube, a qualidade é a do próprio player do YouTube.

## Versão de PC (Windows)

`desktop/` empacota o TV BK como app de Windows (Electron): o mesmo servidor e a mesma tela da versão local, numa janela própria, **sem navegador nem WSL**. Listas e configurações ficam em `%APPDATA%\TV BK\data`. O app começa **sem lista**: na primeira abertura aparece o botão "Adicionar lista" (por URL ou arquivo).

- Testar no WSL: `npm run desktop:dev`
- Gerar o instalador: `npm run desktop:win` → `Downloads\TV-BK-Setup-<versão>.exe` (o build do instalador roda no Node do Windows; o script cuida disso).
- O app usa a porta 38787 (a versão local de dev continua na 8787). F11 = tela cheia.
- Sem as travas de navegador da versão web: `http://` e CORS funcionam como na versão local.
- **Player avançado (mpv):** o instalador traz o mpv (build oficial para Windows, versão e hash fixos em `desktop/scripts/fetch-mpv.mjs`, baixado para `desktop/vendor/mpv` no `bundle`). Ele toca o que o player interno não abre: áudio AC3/E-AC3/DTS, MPEG-2, `.avi`/`.wmv`/`.flv`, `rtmp://`, `rtsp://`, `udp://` e H.265 sem decodificação por hardware.
  - Automático: endereços que o Chromium não abre vão direto para o mpv; quando o player interno desiste (sem sinal ou formato incompatível) ou um vídeo toca sem som, o app tenta o mpv uma vez.
  - Manual: botão "Abrir no player avançado (mpv)" na barra do player.
  - O mpv abre por cima da janela do TV BK; Esc ou Backspace fecham e voltam.
- `TVBK_PORT` muda a porta (para rodar uma segunda cópia em testes).

**Variante "Estáveis":** `VARIANT=estaveis npm run desktop:win` gera `TV-BK-Estaveis-Setup-<versão>.exe`, que instala como "TV BK Estáveis" (pasta de dados e porta 38797 próprias, convive com o TV BK normal) e já vem com a lista `desktop/variants/estaveis/canais-estaveis.m3u` (fora do git). Para uma lista inicial a partir de arquivo local no servidor, use `EXTRA_PLAYLISTS="Nome|file:/caminho/lista.m3u"`.
