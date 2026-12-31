# Okio

Launcher de escritorio estilo Stremio para juegos de Nintendo Switch con el emulador **Eden** (Windows).

Secciones, inspiradas en las de Stremio:

- **Inicio:** tus juegos en una fila de fichas grandes (los últimos jugados primero), con Jugar, Ver ficha y Eliminar debajo. Abajo, una bandeja con pestañas muestra una fila cada vez: Novedades, Ofertas en la eShop, Más vendidos, "Si te gusta X", Próximamente, Tu lista de deseos, Añadidos y una por cada catálogo de tus addons. Recuerda la última pestaña elegida y cada una lleva "Ver todo" a Descubrir cuando tiene sentido.
- **Buscar** (Ctrl+K; Ctrl+F lleva al buscador de la página si lo hay): busca a la vez en tu biblioteca, el catálogo de la eShop y los catálogos de los addons.
- **Descubrir:** unos 19.000 juegos de la eShop (datos de [titledb](https://github.com/blawar/titledb), en el idioma de la app). Se puede filtrar por género, año, número de jugadores, lista de deseos, editora y "ocultar los que tengo", y ordenar por recientes, próximos, A–Z o tamaño. Las tarjetas muestran la nota de la crítica (Metacritic) cuando se conoce. Los catálogos de los addons aparecen como pestañas.
- **Biblioteca:** lee las carpetas de juegos de Eden e identifica cada NSP/XCI por su Title ID. Agrupa el juego base con sus actualizaciones y DLC. Muestra horas jugadas y última partida (datos que ya registra Eden). Se puede filtrar (Switch, Homebrew, Empezados, Sin empezar, Lista de deseos, Favoritos y tus colecciones) y ordenar (jugado recientemente, más horas, A–Z, añadido). El filtro Lista de deseos es propio: no se mezcla con Todos ni cambia los contadores de tus juegos instalados; se puede buscar y ordenar por añadido recientemente, lanzamiento o nombre. «Al azar» (o L3 en el mando) abre un juego cualquiera —en Lista de deseos, uno de los visibles— y «Estadísticas» muestra tu tiempo de esta semana, tu racha de días seguidos jugando y lo más jugado del mes, a partir de las partidas abiertas desde Okio. Clic derecho sobre un juego (aquí, en Inicio o en Buscar): Jugar, Ver ficha, Mostrar en el Explorador y, si hay ficheros instalados, Eliminar. Para añadir juegos, pulsa «+ Añadir juegos» o suelta los `.nsp`, `.nsz`, `.xci` o `.xcz` en la ventana: Okio los copia a `%USERPROFILE%\Okio\` (los originales no se tocan) y los busca. Si ya están en una carpeta que Okio escanea, no se copian.
- **Eliminar:** está disponible donde puedas jugar a un juego instalado: en Inicio, en su menú contextual, en la ficha del juego, en la ficha de un homebrew y en las tarjetas terminadas de Descargas. "Eliminar juego" quita el juego con sus actualizaciones y DLC; cada actualización o DLC se puede quitar sola desde la lista de ficheros de su ficha. Los ficheros van a la Papelera de reciclaje (se pueden recuperar), y las horas y partidas guardadas de Eden no se tocan. Si el juego ya no tenía ficheros, se indica en lugar de dar el borrado por bueno. Las entradas del catálogo sin instalar no ofrecen Eliminar.
- **Calendario:** lanzamientos mes a mes y día a día, con la opción de ver solo los de tu lista de deseos.
- **Favoritos y colecciones:** marca un juego como ★ Favorito o mételo en colecciones propias («Para jugar en pareja», «Pendientes»…). Salen como filas en Inicio y como filtros en Biblioteca, donde también se renombran o borran.
- **Ficha de juego:** tu progreso, resumen de la crítica (nota de Metacritic, veredicto, cuántas reseñas son positivas, mixtas o negativas y citas destacadas de medios, con enlace a todas sus críticas), precio actual y ofertas, lista de deseos, tráiler, capturas (se amplían a pantalla completa), ficheros, Similares y "Más de la editora". En tus juegos, además: **Tus capturas** (las que haces en Eden), **Partida guardada** (Okio copia la partida cada vez que cierras el juego y guarda las 10 últimas; puedes hacer copias a mano y restaurar cualquiera, y antes de restaurar se guarda la actual), **Mods** (los de `load\<TitleID>` de Eden, que se activan y desactivan sin borrarlos) y **Editar** (otro nombre u otra portada: una imagen tuya o tu última captura). Los géneros y la editora llevan a Descubrir con ese filtro. Esc o el botón Atrás del ratón vuelven a la pantalla anterior.
- **Ajustes:** actualización de Okio (comprueba las releases de GitHub al arrancar y permite instalarlas con el instalador de Windows), Eden, pantalla completa, filtro de contenido sexual en las recomendaciones, carpetas de juegos extra, descargas, catálogo, addons y móvil.
- **Interfaz:** pensada como una consola de escritorio, para ratón y mando. Sigue el tema claro u oscuro de Windows (o uno fijo, con el botón de tema de la barra superior), tiene sonidos propios (se pueden apagar), un botón de pantalla completa siempre visible (o F11) y se abre al iniciar sesión en Windows (se puede desactivar en Ajustes). Con mando: cruceta o stick para moverse, A aceptar, B atrás, X ficha, Y buscar, L/R cambiar de sección, L3 un juego al azar, stick derecho para desplazar la página. Con A sobre un campo de texto se abre un teclado en pantalla (X borra, Y espacio, B cierra). En **Ajustes → Mandos** se ven los mandos conectados con sus botones y sticks en vivo, se puede probar la vibración, cambiar qué hace cada botón en Okio y elegir el combo que cierra el juego. La app está en inglés por defecto; el español se elige en **Ajustes → Interfaz → Idioma** (Settings → Interface → Language). El botón de energía de la barra superior suspende, reinicia o apaga el PC (reiniciar y apagar piden confirmación). Tras 3 minutos sin tocar nada sale un salvapantallas con imágenes de tus juegos (se puede desactivar en Ajustes). Al abrirse muestra una pantalla de arranque hasta que tus juegos están listos, y la ventana vuelve con el tamaño y la posición en que la dejaste.
- **Eden:** si no lo tienes, Okio lo instala desde las releases oficiales (`stable.eden-emu.dev`) en `%LOCALAPPDATA%\Okio\eden\<versión>`. Al arrancar comprueba si hay versión nueva y la instala desde Ajustes (la configuración y las partidas de `%APPDATA%\eden` se conservan; un Eden portable no se toca). Si borras o mueves Eden, Okio lo detecta y ofrece «Restaurar Eden»: usa el que encuentre en otra carpeta o baja la última versión, con tus datos de siempre. Eden se abre en la pantalla donde está Okio y, al empezar, un aviso abajo recuerda durante unos segundos cómo salir: mantén Back + Start (1,5 s, se cambia en Ajustes → Mandos) en el mando o pulsa Ctrl+Alt+Q. Sale en el centro un «¿Cerrar el juego?» que se responde con lo mismo que estés usando (A/B en el mando, Enter/Esc en el teclado o el ratón). Mientras juegas, una barra muestra el juego abierto con «Volver al juego». Al cerrarlo, Okio vuelve al frente, con el foco y el mando listos y las horas actualizadas, y no deja abrir un segundo juego a la vez.
- **Optimizar Eden** (Ajustes → General): propone la configuración recomendada para tu gráfica y tu pantalla (resolución, modo portátil o TV, ajuste a la pantalla, precisión, efectos en segundo plano y sincronización), con la fluidez por delante. Enseña qué cambia antes de aplicarlo y se puede deshacer. Se ofrece solo una vez al instalar Eden o si cambias de gráfica. No toca los ajustes propios de cada juego, y necesita Eden cerrado.
- **Descargas:** cola de descargas de los addons. Bajan dos a la vez y se pueden pausar, reanudar, reintentar o cancelar. Las descargas HTTP siguen donde se quedaron (con `Range`) aunque cierres la app; la cola se guarda en `%USERPROFILE%\Okio\okio-queue.json`. Si una descarga termina con Okio en segundo plano, Windows lo avisa con una notificación, y las de homebrew terminadas se pueden jugar desde ahí mismo.
- **Addons:** catálogos y fuentes de descarga externos, con un protocolo HTTP calcado del de Stremio. Trae integrado un addon de **homebrew libre** (Homebrew App Store / fortheusers) que descarga `.nro` y los ejecuta en Eden, con tres catálogos: Juegos, Emuladores, y Demos y curiosidades. Las herramientas para la consola de verdad (volcados, módulos del sistema) no se muestran porque en Eden no sirven.
- **Jugar en el móvil:** con Sunshine en el PC y Moonlight en el móvil, Okio se abre en modo móvil (pantalla completa y botones grandes) desde la app «Okio» de Moonlight. Ahí tocas una portada y lanza el juego en Eden. Se cierra con un botón flotante «Volver a Okio», con Ctrl+Alt+Q en el PC o manteniendo Back + Start en el mando. Todo se configura en **Ajustes → Móvil**.

No hace falta ninguna cuenta ni clave de API.

## Instalación

Descarga el instalador `Okio-Setup-0.1.0-alpha.3-x64.exe` desde [Releases](https://github.com/jeffersonRBatistaV/okio-launcher/releases) y ejecútalo. Se instala por usuario (sin permisos de administrador).

## Uso

```bash
npm install
node node_modules/electron/install.js   # solo si npm no descargó el binario de Electron
npm run start                            # compila y abre la app
```

- `npm run dev`: modo desarrollo con recarga en caliente.
- `npm test`: tests unitarios (Node 22.6+ ejecuta TypeScript directamente).
- `npm run typecheck`: comprobación de tipos.

### Dónde guarda las cosas

| Qué | Dónde |
|---|---|
| Ajustes (ruta de Eden, lista de deseos, addons, diario de juegos) | `%APPDATA%\Okio\settings.json` |
| Partidas lanzadas desde Okio (estadísticas e historial de cada juego) | `%APPDATA%\Okio\sessions.json` |
| Copias de las partidas | `%APPDATA%\Okio\saves\`, o `<OneDrive o Google Drive>\Okio\saves\` si eliges una nube en Ajustes |
| Catálogo (índice de titledb, unos 47 MB; se actualiza cada 7 días) | `%APPDATA%\Okio\titledb\index.json` |
| Lista de más vendidos (Wikipedia, se renueva cada 7 días) | `%APPDATA%\Okio\bestsellers\` |
| Notas de la crítica (Metacritic, caché) | `%APPDATA%\Okio\critics\ratings.json` |
| Miniaturas de portadas (redimensionadas y cacheadas) | `%APPDATA%\Okio\thumbs\` |
| Descargas de addons y juegos añadidos con «+ Añadir juegos» | `%USERPROFILE%\Okio\` (fuera de Documentos para que OneDrive no las sincronice) |
| Horas jugadas / última partida (solo lectura) | `%APPDATA%\eden\play_time\playtime.bin` y `%APPDATA%\eden\nand\user\save\` |
| Instaladores descargados de Sunshine y ViGEmBus | `%LOCALAPPDATA%\Okio\sunshine\` |

### Diario, historial y espacio

- **Tu diario** (en la ficha de cada juego): marca en qué punto vas (Pendiente, Jugando, Terminado, Completado al 100 %, Abandonado) y escribe una nota; se guarda sola. Al abrir un juego sin estado o pendiente pasa a «Jugando». En la Biblioteca puedes filtrar por estado, y los terminados llevan su etiqueta en la portada.
- **Tus partidas** (en la ficha): número de partidas, tiempo total, media, la más larga y las últimas sesiones abiertas desde Okio.
- **Espacio en disco** (botón de la Biblioteca): cuánto ocupa la biblioteca, los juegos que más pesan y las actualizaciones antiguas que sobran (Eden solo usa la más nueva). «Liberar» las manda a la Papelera de reciclaje. La Biblioteca también se puede ordenar por «Más espacio».

### Partidas en la nube

En Ajustes → General → **Partidas en la nube**, elige OneDrive, Google Drive u otra carpeta sincronizada. Necesitas la aplicación de escritorio de esa nube; Okio no pide tu cuenta, solo usa su carpeta.

- Las copias de tus partidas (la automática al cerrar el juego y las que hagas tú) van a `<nube>\Okio\saves\` con el nombre del PC.
- La partida de Eden se queda en el PC: Okio la copia solo con Eden cerrado, para que la nube no suba una partida a medio escribir.
- En otro PC con Okio y la misma nube, al pulsar Jugar te avisa si hay una partida más nueva de otro equipo: **Usar la de la nube** la baja y la pone (la de este PC queda como copia) o **Jugar con la de este PC**.
- Si la carpeta no está disponible (la nube está cerrada), las copias se guardan en este PC hasta que vuelva.
- **Mover copias de este PC** sube las copias que ya tenías.

Para abrir un juego, la app ejecuta `eden.exe -f -g "<ruta>"`. Encuentra `eden.exe` sola en Descargas, Escritorio, Documentos, Archivos de programa o `C:\Games`. Si no lo encuentra, puedes elegirlo a mano desde la Biblioteca.

## Jugar en el móvil (streaming)

Hace falta [Sunshine](https://github.com/SunshineStream/Sunshine) en el PC (se instala y actualiza desde **Ajustes → Móvil**; es libre y necesita su propio usuario de administración) y [Moonlight](https://moonlight-stream.org/) en el móvil. Para que Sunshine reciba mandos del móvil (un mando enlazado al móvil o los controles en pantalla de Moonlight) también hace falta el driver [ViGEmBus](https://github.com/nefarius/ViGEmBus). Okio lo detecta y lo instala automáticamente (con un aviso de permisos de Windows) al instalar Sunshine o al abrirse si falta, y también puede instalarse a mano desde **Ajustes → Móvil**; sin él Sunshine los descarta y solo funciona el mando conectado al PC. Además, al lanzar un juego en modo móvil Okio quita el `guid:` fijado en las asignaciones SDL de Eden (los jugadores conectados) para que acepte el mando virtual Xbox 360 de Sunshine sin tener que reasignar los controles a mano; la primera vez guarda una copia de `qt-config.ini` como `.okio.bak`.

1. En **Ajustes → Móvil**, instala Sunshine y ábrelo para crear tu usuario. La pantalla te muestra la dirección de este PC en la red local.
2. Añade el PC en Moonlight con esa dirección y acepta el PIN en el panel de Sunshine (`https://localhost:47990`).
3. Okio registra en `apps.json` de Sunshine una entrada llamada exactamente **Okio** que ejecuta `Okio.exe --stream` (en desarrollo, `electron.exe <carpeta> --stream`). El resto de apps y claves se conservan, y antes de escribir se guarda una copia en `apps.json.okio.bak`. Si Sunshine estaba abierto, hay que reiniciarlo para que Moonlight vea la entrada.
4. Abre **Okio** en Moonlight: el launcher arranca a pantalla completa con botones táctiles y cada portada de Inicio lanza el juego al tocarla. Okio adapta sola la configuración de controles de Eden para el mando que envía Moonlight (con o sin Bluetooth) o los controles en pantalla.
5. Si en Moonlight quieres usar los controles en pantalla, actívalos en sus ajustes (Ajustes → Controls → Show on-screen controls). Si Okio acaba de instalar ViGEmBus, reinicia Sunshine para que lo use.
6. Para salir de un juego: botón flotante «Volver a Okio» (esquina superior derecha), Ctrl+Alt+Q en el PC, o mantén Back + Start (1,5 s) en el mando. Desde Ajustes → Móvil también se cierra. El botón «Salir del modo móvil» de la cabecera vuelve al modo escritorio.

En Okio se puede desactivar el registro automático de la entrada (se revisa al abrir) y el atajo para cerrar juegos. Si el móvil está fuera de casa, hace falta acceso remoto en Sunshine (UPnP o puertos) o una VPN como Tailscale.

## Protocolo de addons

Un addon es un servicio HTTP. En la app, se instala pegando la URL de su `manifest.json` en **Addons**. Solo se aceptan addons y descargas directas por `https`, salvo hacia `localhost`, que se permite para addons locales. Las fuentes BitTorrent pueden indicarse con `infoHash` o con un enlace `magnet:`.

| Ruta | Respuesta |
|---|---|
| `GET /manifest.json` | `{ id, name, version, description?, logo?, resources, catalogs, idPrefixes? }` |
| `GET /catalog/{type}/{catalogId}.json?search=texto` | `{ metas: Meta[] }` |
| `GET /meta/{type}/{id}.json` | `{ meta: Meta }` |
| `GET /source/{id}.json` | `{ sources: Source[] }` |
| `GET /stream/{type}/{id}.json` | `{ streams: Stream[] }` |

- `resources`: subconjunto de `["catalog", "meta", "source"]` o de Stremio (`"stream"` se trata como `"source"`).
- `catalogs`: `[{ id, name, type?, extra? }]`. Cada catálogo aparece como una pestaña en **Catálogo**.
- `idPrefixes`: prefijos de id para los que el addon ofrece fuentes. Un addon que declare `"01"` recibirá peticiones `/source/{TitleID}.json`, y sus fuentes aparecerán en la ficha de un juego de Switch que no tengas.
- `Meta`: `{ id, name, type?, poster?, background?, description?, author?, genres?, releaseDate?, screenshots?, license?, version? }`. Las imágenes deben ser `https`.
- `Source`: `{ name, url, fileName, size?, extract?, infoHash?, fileIdx?, trackers?, description? }`.
  - Descarga directa: `url` https (o localhost). Si apunta a un `.zip`, `extract` indica la ruta dentro del zip (por ejemplo `switch/juego/juego.nro`).
  - Torrent: `infoHash` (40 hex o 32 base32) o `url` con un `magnet:`. Opcionalmente `fileIdx` elige el fichero dentro del torrent; si no, se busca uno con extensión de juego. `trackers` y `sources` aceptan trackers http/udp (también con prefijo `tracker:` de Torrentio). Si no hay trackers se usan unos públicos por defecto.
  - Un `stream` de Stremio con `infoHash`, `fileIdx`, `behaviorHints.filename` y `sources` se convierte automáticamente en una fuente torrent.

La app valida y limpia todo lo que devuelve un addon, porque es contenido de terceros. Los nombres de fichero se sanean para que una descarga no pueda escribir fuera de su carpeta. La descarga de torrents usa un motor propio: obtiene los metadatos por BEP 9, descarga solo las piezas del fichero elegido, verifica cada pieza con SHA-1 y escribe el `.part` en `%USERPROFILE%\Okio\` antes de renombrarlo. Los torrents tienen su propia cola (dos a la vez, aparte de las dos descargas HTTP) y se pueden pausar, reanudar y cancelar como cualquier descarga. Junto al `.part` se guarda un `.part.state.json` con los metadatos y las piezas ya escritas, así que reanudar (también tras cerrar Okio) sigue donde se quedó sin volver a pedir esas piezas; si falta ese fichero, se comprueba el `.part` pieza a pieza por SHA-1 antes de seguir. Mientras descarga se vuelve a preguntar a los trackers cada minuto por peers nuevos, y si pasan tres minutos sin recibir nada pasa a error (se puede reintentar sin perder lo bajado). Okio no sube datos a otros peers (no hace de seeder).

### Addons de ejemplo

`examples/local-folder-addon.ts` publica una carpeta local, por ejemplo tus volcados o tu homebrew en otro disco:

```bash
node examples/local-folder-addon.ts "D:\MisVolcados" 7000
# En Okio → Addons: http://localhost:7000/manifest.json
```

## Estructura

```
src/main/        proceso principal (Node): escaneo, titledb, addons, descargas, IPC
  eden.ts        lee qt-config.ini, horas jugadas y guardados de Eden; busca eden.exe
  eden-tune.ts   configuración recomendada de Eden: detecta la gráfica, aplica y deshace
  nsp.ts         Title ID desde la cabecera PFS0 (ticket) o desde el nombre del fichero
  titleid.ts     base / update (+0x800) / DLC (+0x1000+n)
  library.ts     agrupa ficheros en juegos
  titledb.ts     descarga titledb y genera el índice
  catalog.ts     búsqueda, filtros, orden, similares y calendario
  bestsellers.ts más vendidos (Wikipedia) emparejados con titledb
  thumbs.ts      protocolo zthumb://: miniaturas redimensionadas y cacheadas
  prices.ts      precio de la eShop (endpoint público y no documentado de Nintendo)
  critics.ts     notas de la crítica (búsqueda pública de Metacritic y caché en disco)
  app-update.ts  actualizaciones de Okio desde GitHub Releases (zip portable)
  addons.ts      cliente HTTP del protocolo (Okio/Stremio) y validación
  magnet.ts      enlaces magnet, info hashes y trackers
  torrent.ts     motor BitTorrent (BEP 9, piezas, SHA-1, trackers)
  homebrew.ts    addon integrado de homebrew (fortheusers)
  downloads.ts   descargas HTTP(S)/torrent + extracción de zip
  zip.ts         lector de zip mínimo (store/deflate)
  streaming.ts   helpers puros del streaming: argumento --stream, entrada de Sunshine, versiones, IPs
  sunshine.ts    Sunshine: instalación, actualización, registro en apps.json y estado
src/preload/     puente seguro (contextIsolation) entre la interfaz y el proceso principal
src/renderer/    interfaz en React
  src/chord.ts   detector puro del combo Back + Start
  overlay.html   ventana flotante «Volver a Okio» sobre el juego
  src/MobileSettings.tsx  Ajustes → Móvil
examples/        addon de ejemplo
test/            tests unitarios
```

## Limitaciones conocidas

- titledb no tiene tráileres. El botón de tráiler abre una búsqueda en YouTube. Las notas de la crítica se consultan a Metacritic al abrir cada juego o tarjeta y se guardan en caché; con la app en español, algún juego con un título muy distinto en inglés puede quedarse sin nota.
- "Lo más vendido" (fila de Inicio y orden en Descubrir) usa la [lista de Wikipedia de juegos de Switch más vendidos](https://en.wikipedia.org/wiki/List_of_best-selling_Nintendo_Switch_video_games) (CC BY-SA). Son ventas totales, unos 100 juegos y sobre todo de Nintendo, porque casi solo Nintendo publica cifras. La eShop no ofrece un ranking consultable sin cuenta. La lista está en inglés y se empareja con titledb por fecha de lanzamiento y palabras en común; algún juego puede quedarse fuera.
- El Calendario solo conoce los lanzamientos que ya están en titledb, que tiene pocos anuncios a futuro.
- Los juegos más recientes que la última actualización de titledb salen sin ficha y se muestran con el nombre del fichero.
- Los XCI se identifican solo por el nombre del fichero, porque su contenedor es HFS0 y no se lee.
- El endpoint de precios de Nintendo no está documentado. Si cambia, la ficha deja de mostrar el precio y lo demás sigue funcionando.
- El streaming depende de Sunshine (no se puede arrancar ni configurar del todo desde Okio) y del escritorio del PC; el límite es la latencia de la red local y la pantalla del PC.
