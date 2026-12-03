/* Diccionario y conmutador de idioma (sin dependencias).
 *
 * El texto de cada idioma llega ya escrito en el HTML desde el build
 * (scripts/inject-content.mjs): aquí no se traduce nada al cargar. El módulo
 * hace dos cosas:
 *
 *  1. Publica el diccionario del idioma de la página para los componentes que
 *     generan markup en runtime (el diálogo de objetivos de inicio).
 *  2. Hace que el cambio de idioma NO recargue la página: el selector son
 *     enlaces reales (con href y hreflang, para que cada idioma tenga su URL e
 *     índice), pero el clic se intercepta para sustituir el texto en su sitio y
 *     actualizar la URL con history.pushState. Se conserva la posición del
 *     scroll y la tecla Atrás funciona.
 *
 * Degradación: sin JavaScript, o si el diccionario no se puede leer, el enlace
 * navega a la URL del otro idioma, que ya viene traducida desde el build.
 *
 * API: window.VCI18n.getLocale() / getData() / load(locale).
 */
(function () {
  var BASE_LOCALE = "es";

  // Absoluta a propósito: tras `pushState` cambia la URL del documento y una
  // ruta relativa dejaría de resolver contra el mismo sitio.
  var contentBase = new URL(
    document.documentElement.getAttribute("data-content-base") || "content/",
    window.location.href
  ).href;

  var locale = document.documentElement.lang || BASE_LOCALE;
  var currentData = null;
  var cache = {};
  // URL absoluta de cada idioma, leída de los enlaces que genera el build.
  var targets = {};

  function getLocale() {
    return locale;
  }

  function getData() {
    return currentData;
  }

  function lookup(data, key) {
    var node = data;
    var parts = key.split(".");
    for (var i = 0; i < parts.length; i++) {
      if (node === null || typeof node !== "object") return undefined;
      node = node[parts[i]];
    }
    return typeof node === "string" ? node : undefined;
  }

  /**
   * Énfasis y enlaces en línea del copy: `**texto**` → `<strong>`, `*texto*`
   * → `<em>` y `[texto](mailto:correo)` → `<a class="enlace-texto">`.
   *
   * Misma regla que el build (`scripts/build/pages.mjs`): el HTML servido ya
   * trae la etiqueta puesta, y esto la repone cuando el texto se reescribe en
   * runtime (cambio de idioma, diálogo de objetivos). Se escapa el resto para
   * que un `&` o un `<` del catálogo no se convierta en markup. En los enlaces
   * solo se aceptan `mailto:` y `http(s):`.
   */
  function conEnfasis(texto) {
    return String(texto)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(
        /\[([^\]\n]+)\]\((mailto:|https?:\/\/)([^)\s]+)\)/g,
        function (marcador, texto, esquema, resto) {
          return (
            '<a class="enlace-texto" href="' + esquema + resto + '">' + texto + "</a>"
          );
        }
      )
      .replace(
        /\*\*([^\s*](?:[^*\n]*[^\s*])?)\*\*|\*([^\s*](?:[^*\n]*[^\s*])?)\*/g,
        function (marcador, negrita, cursiva) {
          return negrita !== undefined
            ? "<strong>" + negrita + "</strong>"
            : "<em>" + cursiva + "</em>";
        }
      );
  }

  /** Pinta un texto del catálogo: plano, o con énfasis/enlaces si lleva `*` o `[`. */
  function ponerTexto(nodo, valor) {
    var texto = String(valor);
    if (texto.indexOf("*") === -1 && texto.indexOf("[") === -1) {
      nodo.textContent = valor;
    } else {
      nodo.innerHTML = conEnfasis(valor);
    }
  }

  function load(targetLocale) {
    if (cache[targetLocale]) return Promise.resolve(cache[targetLocale]);
    return fetch(contentBase + targetLocale + ".json")
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      })
      .then(function (data) {
        cache[targetLocale] = data;
        return data;
      });
  }

  function langLinks() {
    return document.querySelectorAll("[data-lang]");
  }

  // Memoriza a dónde apunta cada idioma antes de tocar nada.
  function readTargets() {
    var links = langLinks();
    for (var i = 0; i < links.length; i++) {
      var key = links[i].getAttribute("data-lang");
      if (key && !targets[key]) {
        targets[key] = new URL(links[i].getAttribute("href"), window.location.href).href;
      }
    }
  }

  function syncSwitcher() {
    var links = langLinks();
    for (var i = 0; i < links.length; i++) {
      var key = links[i].getAttribute("data-lang");
      var active = key === locale;
      links[i].classList.toggle("is-active", active);
      if (active) {
        links[i].setAttribute("aria-current", "true");
      } else {
        links[i].removeAttribute("aria-current");
      }
      // Tras cambiar de idioma, el href relativo del build ya no sirve para el
      // idioma de origen: se reescribe siempre en absoluto.
      if (targets[key]) links[i].setAttribute("href", targets[key]);
    }
  }

  // El <title> también lleva data-i18n, así que se actualiza con el resto.
  function applyTexts(data) {
    var nodes = document.querySelectorAll("[data-i18n]");
    for (var i = 0; i < nodes.length; i++) {
      var value = lookup(data, nodes[i].getAttribute("data-i18n"));
      // Clave ausente: se conserva el texto actual (el build garantiza paridad).
      if (value !== undefined) ponerTexto(nodes[i], value);
    }
  }

  function localeForUrl(url) {
    var found = BASE_LOCALE;
    for (var key in targets) {
      if (targets[key] === url) found = key;
    }
    return found;
  }

  /** Salta sin animación, aunque la página tenga `scroll-behavior: smooth`. */
  function jumpTo(y) {
    var root = document.documentElement;
    var previous = root.style.scrollBehavior;
    root.style.scrollBehavior = "auto";
    window.scrollTo(0, y);
    root.style.scrollBehavior = previous;
  }

  /**
   * Identifica la página con independencia del idioma y del subdirectorio donde
   * esté montado el sitio (aquí se sirve en `/HarnessFigmaOpenCode/site/…`), así
   * que basta con el nombre del archivo: `decalogo.html` ↔ `pt/decalogo.html`.
   */
  function pageKey(href) {
    var path = new URL(href, window.location.href).pathname;
    var last = path.split("/").pop();
    return last || "index.html";
  }

  /**
   * Cambia el idioma sin recargar. `url` es la URL canónica del idioma destino;
   * `push` queda en false al responder a Atrás/Adelante, que ya movieron la URL.
   */
  /**
   * Punto de lectura: el bloque de texto que ocupa el borde superior del
   * viewport, y **qué parte de ese bloque se estaba leyendo** (0 = su primera
   * línea, 1 = su última).
   *
   * Se guarda la clave del copy y una proporción, no un píxel: al cambiar de
   * idioma los textos tienen otro largo —en Programa el portugués mide la mitad
   * que el español— y el mismo píxel cae en otro párrafo, así que la página
   * parecía volver a empezar. Solo se mira dentro de `main`: la barra y el pie
   * tienen su propio `data-i18n` fijo arriba y siempre ganarían.
   */
  function captureReadingPoint() {
    var nodos = document.querySelectorAll("main [data-i18n]");
    var elegido = null;
    var altoVentana = window.innerHeight;
    for (var i = 0; i < nodos.length; i++) {
      var caja = nodos[i].getBoundingClientRect();
      // Fuera de juego: oculto (menú, diálogo cerrado), ya pasado por arriba o
      // todavía por debajo del todo.
      if (caja.height === 0 || caja.bottom <= 0 || caja.top >= altoVentana) continue;
      if (!elegido || caja.top < elegido.caja.top) elegido = { nodo: nodos[i], caja: caja };
    }
    if (!elegido) return null;
    var alto = elegido.caja.height || 1;
    var top = elegido.caja.top;
    return {
      clave: elegido.nodo.getAttribute("data-i18n"),
      etiqueta: elegido.nodo.tagName,
      // Su borde superior, si se ve, se repone tal cual: es el caso de la
      // cabecera de la página o de cualquier bloque que empiece en pantalla.
      top: top,
      // Si el bloque empezó más arriba, se guarda qué parte se estaba leyendo.
      razon: top >= 0 ? 0 : Math.min(1, -top / alto),
    };
  }

  /** Devuelve la lectura a la misma altura proporcional de ese mismo bloque. */
  function restoreReadingPoint(punto) {
    if (!punto) return;
    var nodos = document.querySelectorAll("main [data-i18n]");
    for (var i = 0; i < nodos.length; i++) {
      if (nodos[i].getAttribute("data-i18n") !== punto.clave) continue;
      if (punto.etiqueta && nodos[i].tagName !== punto.etiqueta) continue;
      var caja = nodos[i].getBoundingClientRect();
      if (caja.height === 0) continue;
      var top = caja.top + window.scrollY;
      var destino =
        punto.top >= 0
          ? top - punto.top
          : top + caja.height * punto.razon;
      jumpTo(Math.max(0, destino));
      return;
    }
  }

  function switchTo(targetLocale, url, push) {
    if (targetLocale === locale) return Promise.resolve();
    // Posición de partida, en píxeles: la usa el plan B (navegar al otro
    // idioma cuando el catálogo no llega), donde no hay DOM que recolocar.
    var anchorY = window.scrollY;
    var punto = captureReadingPoint();
    // Última red de seguridad: si al final el navegador se ha ido muy lejos del
    // párrafo anclado (por ejemplo porque las fuentes recompusieron el texto
    // después), se vuelve a anclar.
    var keepScroll = function () {
      restoreReadingPoint(punto);
    };
    return load(targetLocale)
      .then(function (data) {
        var swap = function () {
          locale = targetLocale;
          currentData = data;
          document.documentElement.lang = targetLocale;
          applyTexts(data);
          // Se fuerza el reflujo y se recoloca antes de que el navegador tome
          // la instantánea del idioma nuevo: así el cruce no se ve saltar.
          void document.documentElement.offsetHeight;
          restoreReadingPoint(punto);
          syncSwitcher();
          if (push && url && window.location.href !== url) {
            window.history.pushState({ locale: targetLocale }, "", url);
          }
        };
        // Mismo fundido que entre páginas (`@view-transition` en main.css) para
        // que el cambio de idioma no se sienta distinto a navegar.
        var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (!reduced && document.startViewTransition) {
          var transition = document.startViewTransition(swap);
          if (transition && transition.finished) {
            transition.finished.then(keepScroll, keepScroll);
          }
        } else {
          swap();
          window.requestAnimationFrame(keepScroll);
        }
      })
      .catch(function (error) {
        // Sin diccionario a mano se navega: el HTML del otro idioma ya está
        // traducido, así que el usuario no se queda a medias. Se guarda la
        // posición del scroll para reponerla al llegar (si no, aterrizaría
        // arriba del todo).
        console.warn(
          "[i18n] no pude cambiar a \"" + targetLocale + "\" en sitio: " + error +
            " — se navega a la versión del otro idioma."
        );
        if (url) {
          try {
            sessionStorage.setItem(
              "vc-scroll",
              JSON.stringify({ page: pageKey(url), y: anchorY })
            );
          } catch (storageError) {
            /* almacenamiento no disponible: se navega sin reponer scroll */
          }
          window.location.href = url;
        }
      });
  }

  function onClick(event) {
    // Clic con modificador o botón distinto: que lo maneje el navegador
    // (pestaña nueva, descarga…), que para eso el enlace tiene href real.
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;

    var key = event.currentTarget.getAttribute("data-lang");
    if (!key || key === locale || !targets[key]) return;
    event.preventDefault();
    switchTo(key, targets[key], true);
  }

  function bindSwitcher() {
    readTargets();
    var links = langLinks();
    for (var i = 0; i < links.length; i++) {
      links[i].addEventListener("click", onClick);
      // Precarga del catálogo del otro idioma en cuanto se apunta al selector:
      // así el primer cambio no depende de una descarga a mitad de clic (era
      // el caso en el que el navegador acababa navegando y yéndose arriba).
      var key = links[i].getAttribute("data-lang");
      if (!key || key === locale) continue;
      (function (target) {
        var warm = function () {
          load(target).catch(function () {
            /* si falla, el clic ya tiene su propia ruta de reserva */
          });
        };
        links[i].addEventListener("pointerenter", warm, { once: true });
        links[i].addEventListener("focus", warm, { once: true });
        links[i].addEventListener("touchstart", warm, { once: true, passive: true });
      })(key);
    }
    // Atrás/Adelante devuelven la URL de otro idioma: se reaplica el texto.
    window.addEventListener("popstate", function () {
      var target = localeForUrl(window.location.href);
      if (target !== locale) switchTo(target, null, false);
    });
  }

  window.VCI18n = {
    getLocale: getLocale,
    getData: getData,
    load: load,
    // `ponerTexto` lo usan los componentes que pintan texto del catálogo en
    // runtime (el diálogo de objetivos): así el `**` se resuelve igual que en
    // el build y que en un cambio de idioma.
    ponerTexto: ponerTexto,
  };

  /**
   * Repone el scroll tras la navegación de reserva. Con `file://` el navegador
   * bloquea el fetch y el cambio de idioma no puede hacerse en sitio: se navega
   * a la página hermana, y sin esto el usuario aterrizaría al principio.
   * La marca se empareja por página (sin el prefijo de idioma), así vale también
   * si el servidor redirige o añade una barra.
   */
  function restoreScrollAfterFallback() {
    var saved = null;
    try {
      saved = JSON.parse(sessionStorage.getItem("vc-scroll") || "null");
      if (saved && saved.page) {
        sessionStorage.removeItem("vc-scroll");
        if (saved.page !== pageKey(window.location.href)) saved = null;
      } else {
        saved = null;
      }
    } catch (error) {
      saved = null;
    }
    if (!saved) return;
    // Al `load` las fuentes e imágenes ya ocupan su sitio y la altura es la real.
    var restore = function () {
      jumpTo(saved.y);
    };
    if (document.readyState === "complete") restore();
    else window.addEventListener("load", restore, { once: true });
  }

  restoreScrollAfterFallback();

  // El enlace se intercepta siempre que el DOM esté listo: si luego falta el
  // diccionario, `switchTo` cae en la navegación normal.
  function start() {
    bindSwitcher();
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", start);
  } else {
    start();
  }

  // Carga de mejor esfuerzo del idioma de la página: si falla (p. ej. abierta
  // con file://, donde el navegador bloquea el fetch), `getData()` devuelve
  // null y los componentes se quedan con el texto ya inyectado en el HTML.
  load(locale)
    .then(function (data) {
      currentData = data;
    })
    .catch(function (error) {
      console.warn(
        "[i18n] no pude cargar " + contentBase + locale + ".json: " + error +
          " — si abriste la página con file://, sírvela con un servidor local."
      );
    });
})();
