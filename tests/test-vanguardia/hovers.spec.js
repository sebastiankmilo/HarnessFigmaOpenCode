import { test, expect } from '@playwright/test';

/* Hovers, enlaces configurables y diálogo por card — especificación:
 *   Especificaciones/design specs/interactions.md §Hovers (capa `hovers`)
 *   frame `hovers` `4518:2148` (pares default ↔ hover) y nota `4649:2013`.
 *
 * La visión no puede evaluar esto: los baselines se capturan sin puntero, así
 * que un hover roto pasa desapercibido para el juez. Estos tests miden el
 * color renderizado real (se muestrea el PNG de la captura por canvas). */

const ACENTO = '255,69,32,255'; // #ff4520

// La capa `hovers` vive en el bloque de 1448 y el selector ES/PT se oculta
// por debajo de ese ancho: en mobile-375 no hay nada que comprobar.
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop-1448', 'hovers y ES/PT definidos a 1448');
});

/** Muestrea un elemento tras hacerle hover y devuelve el recuento de píxeles
 *  de cada color, ya descompuesto el PNG por canvas (sin dependencias). */
async function coloresEnHover(page, locator) {
  await locator.first().scrollIntoViewIfNeeded();
  await locator.first().hover();
  await page.waitForTimeout(500);
  const box = await locator.first().boundingBox();
  const png = await page.screenshot({
    clip: { x: box.x - 1, y: box.y - 1, width: box.width + 2, height: box.height + 2 },
  });
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const counts = {};
    for (let i = 0; i < data.length; i += 4) {
      const key = data[i] + ',' + data[i + 1] + ',' + data[i + 2] + ',' + data[i + 3];
      counts[key] = (counts[key] || 0) + 1;
    }
    return counts;
  }, png.toString('base64'));
}

test.describe('raya del enlace del nav (decisión 2026-11-14)', () => {
  /* Como en la variante editorial: la raya del color de acento crece desde la
   * izquierda al pasar el cursor, en 0,5 s y con la curva del sistema. Antes
   * era transparente y se pintaba de golpe — el `transition: all` del enlace
   * no llega a los pseudoelementos. */

  const raya = (page, texto) =>
    page.evaluate((texto) => {
      const enlace = [...document.querySelectorAll('.site-nav__link')].find(
        (a) => a.textContent.trim().toLowerCase() === texto
      );
      if (!enlace) return null;
      const s = getComputedStyle(enlace, '::after');
      return {
        transform: s.transform,
        fondo: s.backgroundColor,
        alto: s.height,
        propiedad: s.transitionProperty,
        duracion: s.transitionDuration,
        curva: s.transitionTimingFunction,
      };
    }, texto);

  test.beforeEach(async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await page.goto('/index.html');
    await page.evaluate(() => document.fonts.ready);
  });

  test('en reposo la raya mide cero y ya es del color de acento', async ({ page }) => {
    for (const texto of ['programa', 'decálogo', 'la materia prima']) {
      const estado = await raya(page, texto);
      expect(estado, `no existe el enlace ${texto}`).not.toBeNull();
      expect(estado.transform, `${texto} en reposo`).toMatch(/^matrix\(0,/);
      expect(estado.fondo).toBe('rgb(255, 69, 32)');
      // El grosor es el medido en Figma, no el del sistema editorial.
      expect(estado.alto).toBe('1.5px');
    }
  });

  test('la raya se anima con la curva del sistema, no de golpe', async ({ page }) => {
    const estado = await raya(page, 'programa');
    expect(estado.propiedad).toBe('transform');
    expect(estado.duracion).toBe('0.5s');
    expect(estado.curva).toBe('cubic-bezier(0.16, 1, 0.3, 1)');
  });

  test('al pasar el cursor la raya recorre el enlace', async ({ page }) => {
    await page.locator('.site-nav__link').first().hover();
    await page.waitForTimeout(120);
    const medio = await raya(page, 'programa');
    expect(medio.transform).not.toMatch(/^matrix\(0,/);
    expect(medio.transform).not.toBe('matrix(1, 0, 0, 1, 0, 0)');

    await page.waitForTimeout(600);
    const final = await raya(page, 'programa');
    expect(final.transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
  });

  test('el enlace de la página actual lleva la raya puesta', async ({ page }) => {
    await page.goto('/programa.html');
    const actual = await page.evaluate(() => {
      const enlace = document.querySelector('.site-nav__link.is-current');
      if (!enlace) return null;
      return {
        texto: enlace.textContent.trim(),
        transform: getComputedStyle(enlace, '::after').transform,
      };
    });
    expect(actual, 'el enlace de la página actual no está marcado').not.toBeNull();
    expect(actual.texto).toBe('Programa');
    expect(actual.transform).toBe('matrix(1, 0, 0, 1, 0, 0)');
  });
});

test.describe('hovers de la capa `hovers` (4518:2148)', () => {
  test('los iconos de redes se ponen #ff4520 (nav y footer)', async ({ page }) => {
    await page.goto('/index.html');

    const nav = await coloresEnHover(page, page.locator('.site-nav__platforms .is-desktop img'));
    expect(nav[ACENTO], 'icono del nav en rojo').toBeGreaterThan(100);

    await page.mouse.move(0, 0);
    const footer = await coloresEnHover(page, page.locator('.site-footer__platforms a img'));
    expect(footer[ACENTO], 'icono del footer en rojo').toBeGreaterThan(100);
  });

  test('el logo del footer es clicable y se pone rojo al hover', async ({ page }) => {
    await page.goto('/index.html');
    const link = page.locator('.site-footer__logo-link');
    await expect(link).toHaveAttribute('href', 'index.html');
    expect(await link.locator('img').count(), 'envuelve la imagen').toBe(1);

    const colores = await coloresEnHover(page, link);
    expect(colores[ACENTO]).toBeGreaterThan(1000);
  });

  test('los links del footer pasan a #ff4520 sin subrayado', async ({ page }) => {
    await page.goto('/index.html');
    const link = page.locator('.site-footer__links a').first();

    await page.mouse.move(0, 0);
    await link.hover();
    await page.waitForTimeout(500);
    await expect(link).toHaveCSS('color', 'rgb(255, 69, 32)');
    await expect(link).toHaveCSS('border-bottom-width', '0px');
  });

  test('la card de La Materia Prima crece al hover como las de objetivos', async ({ page }) => {
    await page.goto('/index.html');
    // Ajustes 2026-12: las tarjetas de artículo dejan el par de fondos del
    // frame `hovers` y adoptan el mismo gesto que las de objetivos (crecer un
    // 2 %). El fondo se queda en el de la tarjeta.
    const card = page.locator('.tarjeta-articulo').nth(1);
    await card.scrollIntoViewIfNeeded();
    const fondo = await card.evaluate((el) => getComputedStyle(el).backgroundColor);
    await card.hover();
    await page.waitForTimeout(500);
    const hover = await card.evaluate((el) => getComputedStyle(el).scale);
    expect(hover).not.toBe('none');
    expect(Number(hover.split(' ')[0])).toBeCloseTo(1.02, 2);
    await expect(card).toHaveCSS('background-color', fondo);
  });

  test('los puntos del carrusel se tiñen con el color del activo al hover', async ({ page }) => {
    await page.goto('/index.html');
    // Capa `hovers` `4518:2274`/`4518:2287`: el punto inactivo toma el color
    // del punto activo (ajustes 2026-12). En `lg` ese color es #65543a.
    const dot = page.locator('[data-carousel-controls="goals"] [data-carousel-dot="2"]');
    await dot.scrollIntoViewIfNeeded();
    const activo = await page
      .locator('[data-carousel-controls="goals"] .carousel__dot.is-active')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    expect(activo).toBe('rgb(101, 84, 58)');
    await expect(dot).toHaveCSS('background-color', 'rgb(215, 210, 202)');

    await dot.hover();
    await page.waitForTimeout(600);
    await expect(dot).toHaveCSS('background-color', activo);
  });

  test('los botones amarillos pasan a #ff4520 con rótulo #fdfcfa', async ({ page }) => {
    await page.goto('/index.html');
    // Par del frame `hovers` 4518:2148: relleno #ffcd00 → #ff4520 y
    // rótulo #30250f → #fdfcfa («Aporta» del nav y CTA `.btn--primary`).
    const aporta = page.locator('.site-nav__buttons .btn--dark');
    await aporta.hover();
    await page.waitForTimeout(500);
    await expect(aporta).toHaveCSS('background-color', 'rgb(255, 69, 32)');
    await expect(aporta).toHaveCSS('color', 'rgb(253, 252, 250)');

    await page.mouse.move(0, 0);
    const cta = page.locator('.btn--primary').first();
    await cta.scrollIntoViewIfNeeded();
    await cta.hover();
    await page.waitForTimeout(500);
    await expect(cta).toHaveCSS('background-color', 'rgb(255, 69, 32)');
    await expect(cta).toHaveCSS('color', 'rgb(253, 252, 250)');
  });

  test('el botón «Únete» del hero: stroke #ffcd00, rótulo #30250f y hover rojo', async ({ page }) => {
    await page.goto('/index.html');
    // Instancia Figma `2325:3817` (107×47): stroke #ffcd00 por dentro y
    // rótulo #30250f. El borde mide 3 px desde los ajustes 2026-12.
    const btn = page.locator('.btn--outline');
    await expect(btn).toHaveCSS('color', 'rgb(48, 37, 15)');
    await expect(btn).toHaveCSS('box-shadow', 'rgb(255, 205, 0) 0px 0px 0px 3px inset');
    await expect(btn).toHaveCSS('padding-left', '20px');
    await expect(btn).toHaveCSS('border-radius', '0px');
    const box = await btn.boundingBox();
    expect(Math.round(box.height)).toBe(47);
    expect(box.width).toBeGreaterThanOrEqual(105);
    expect(box.width).toBeLessThanOrEqual(110);

    // Hover: mismo par que los botones amarillos (`4518:2148`).
    await btn.hover();
    await page.waitForTimeout(500);
    await expect(btn).toHaveCSS('background-color', 'rgb(255, 69, 32)');
    await expect(btn).toHaveCSS('color', 'rgb(253, 252, 250)');
    await expect(btn).toHaveCSS('box-shadow', 'rgb(255, 69, 32) 0px 0px 0px 3px inset');
  });
});

test.describe('enlaces configurables (content/enlaces.json)', () => {
  test('«Aporta» es un enlace en nav, menú y footer', async ({ page }) => {
    await page.goto('/index.html');
    const aporta = page.locator('[data-enlace="aporta"]');
    await expect(aporta).toHaveCount(3);
    for (const tag of await aporta.evaluateAll((nodes) => nodes.map((n) => n.tagName))) {
      expect(tag).toBe('A');
    }
    await expect(aporta.first()).not.toHaveAttribute('href', '');
  });

  test('las 4 cards de La Materia Prima son enlaces etiquetados', async ({ page }) => {
    await page.goto('/index.html');
    const cards = page.locator('[data-enlace^="articulo-"]');
    await expect(cards).toHaveCount(4);

    // El destino sale del JSON: vacío → porDefecto.
    const cfg = await page.evaluate(() => fetch('content/enlaces.json').then((r) => r.json()));
    const claves = await cards.evaluateAll((nodes) =>
      nodes.map((n) => n.getAttribute('data-enlace'))
    );
    for (let i = 0; i < claves.length; i++) {
      const n = claves[i].replace('articulo-', '');
      const esperado = (cfg.articulos && cfg.articulos[n]) || cfg.porDefecto;
      expect(await cards.nth(i).getAttribute('href')).toBe(esperado);
    }

    // Sin texto propio: el nombre accesible lo da el <h3> de la card.
    for (let i = 0; i < 4; i++) {
      await expect(cards.nth(i)).toHaveAttribute('aria-labelledby', `article-${i + 1}-title`);
      await expect(page.locator(`#article-${i + 1}-title`)).toHaveCount(1);
    }
  });

  test('cambiar porDefecto en el JSON mueve todos los destinos', async ({ page }) => {
    await page.goto('/index.html');
    await page.route('**/content/enlaces.json', (route) =>
      route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ porDefecto: 'https://ejemplo.test/x', aporta: '', articulos: { 1: '', 2: '', 3: '', 4: '' } }),
      })
    );
    await page.reload();
    await expect(page.locator('[data-enlace="aporta"]').first()).toHaveAttribute('href', 'https://ejemplo.test/x');
    await expect(page.locator('[data-enlace="articulo-3"]')).toHaveAttribute('href', 'https://ejemplo.test/x');
  });
  test('el vídeo de YouTube está incrustado desde el inicio', async ({ page }) => {
    await page.goto('/index.html');
    const cfg = await page.evaluate(() => fetch('content/enlaces.json').then((r) => r.json()));
    const id = (String(cfg.video).match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/) || [])[1];
    test.skip(!id, 'sin `video` configurado en enlaces.json');

    // Sin fachada: el reproductor es el contenido desde el primer render.
    const iframe = page.locator('.media__iframe');
    await expect(iframe).toHaveCount(1);
    const src = await iframe.getAttribute('src');
    expect(src.startsWith(`https://www.youtube-nocookie.com/embed/${id}?`)).toBe(true);
    // El `t=1s` del enlace original llega al reproductor como `start=1`.
    expect(src).toContain('start=1');
    await expect(iframe).toHaveAttribute('allowfullscreen');
    await expect(iframe).toHaveAttribute('loading', 'lazy');
    // Ni portada ni botón de play superpuestos.
    await expect(page.locator('.media:has(> .media__iframe) > img')).toHaveCount(0);
    await expect(page.locator('.media__play')).toHaveCount(0);
    await expect(page.locator('[data-video]')).toHaveCount(0);
  });

  test('el vídeo de Únete se incrusta en su hueco y sustituye al play', async ({ page }) => {
    await page.goto('/unete.html');
    const cfg = await page.evaluate(() => fetch('content/enlaces.json').then((r) => r.json()));
    const id = (String(cfg['video-unete']).match(/(?:v=|youtu\.be\/|shorts\/)([A-Za-z0-9_-]{11})/) || [])[1];
    test.skip(!id, 'sin `video-unete` configurado en enlaces.json');

    const iframe = page.locator('.bloque-unete__media iframe');
    await expect(iframe).toHaveCount(1);
    expect((await iframe.getAttribute('src')).startsWith(
      `https://www.youtube-nocookie.com/embed/${id}?`
    )).toBe(true);
    await expect(iframe).toHaveAttribute('title', 'Vídeo: únete a Vanguardia Colombiana');
    // La imagen de reserva y el play decorativo desaparecen del hueco.
    await expect(page.locator('.bloque-unete__media .media__img')).toHaveCount(0);
    await expect(page.locator('.bloque-unete__media .media__play')).toHaveCount(0);

    await page.goto('/pt/unete.html');
    await expect(page.locator('.bloque-unete__media iframe')).toHaveAttribute(
      'title',
      'Vídeo: junte-se à Vanguardia Colombiana'
    );
  });

  test('el nombre accesible del reproductor está traducido', async ({ page }) => {
    await page.goto('/index.html');
    await expect(page.locator('.media__iframe')).toHaveAttribute(
      'title',
      'Vídeo de Vanguardia Colombiana'
    );
    await page.goto('/pt/index.html');
    await expect(page.locator('.media__iframe')).toHaveAttribute(
      'title',
      'Vídeo da Vanguardia Colombiana'
    );
  });
});

test.describe('diálogo de objetivos: texto por card', () => {
  test('cada card abre su diálogo con el título y los cuerpos de body-complete', async ({ page }) => {
    await page.goto('/index.html');
    // El diálogo lee `content/es.json` en runtime (window.VCI18n.getData).
    await page.waitForFunction(() => window.VCI18n && !!window.VCI18n.getData());
    const cards = page.locator('.tarjeta-objetivo');

    // Objetivo 1 → `inicio.goals.card-1` (título y body-complete).
    await cards.nth(0).click();
    await expect(page.locator('.dialog')).toHaveClass(/uk-open/);
    await expect(page.locator('.dialog__title')).toHaveAttribute('data-i18n', 'inicio.goals.card-1.title');
    await expect(page.locator('.dialog__title')).toHaveText(await cards.nth(0).locator('h3').textContent());
    await expect(page.locator('.dialog__body')).toHaveCount(2);
    await expect(page.locator('.dialog__body').first()).toHaveAttribute('data-i18n', 'inicio.goals.card-1.body-complete.0');
    // Card y diálogo arrancan con el mismo texto largo: la card lo recorta por
    // líneas y el diálogo lo despliega entero (todos los párrafos).
    expect(await page.locator('.dialog__body').first().textContent()).toBe(
      await cards.nth(0).locator('p').textContent()
    );
    await page.keyboard.press('Escape');
    await expect(page.locator('.dialog')).not.toHaveClass(/uk-open/);

    // Objetivo 3 → `inicio.goals.card-3`. El número de párrafos lo manda el
    // catálogo (`body-complete` es un array): se compara contra el JSON y no
    // contra un número fijo, que envejece cada vez que se amplía el texto.
    const card3Bodies = await page.evaluate(
      () => window.VCI18n.getData().inicio.goals['card-3']['body-complete'].length
    );
    expect(card3Bodies).toBeGreaterThanOrEqual(2);
    await cards.nth(2).click();
    await expect(page.locator('.dialog__title')).toHaveAttribute('data-i18n', 'inicio.goals.card-3.title');
    await expect(page.locator('.dialog__body')).toHaveCount(card3Bodies);
    await expect(page.locator('.dialog__body').first()).toHaveAttribute('data-i18n', 'inicio.goals.card-3.body-complete.0');
    await expect(page.locator('.dialog__title')).toHaveText(await cards.nth(2).locator('h3').textContent());

    // El panel conserva el ancho de Figma (1024) y crece con el texto hasta el
    // 90 % del alto; a partir de ahí se desplaza la modal entera, no el cuerpo
    // (ajustes 2026-12).
    const panel = await page.locator('.dialog__panel').boundingBox();
    expect(panel.width).toBeGreaterThanOrEqual(1020);
    const alto = page.viewportSize().height;
    expect(panel.height).toBeLessThanOrEqual(alto * 0.9 + 1);
    const cuerpos = await page.evaluate(() => {
      const panel = document.querySelector('.dialog__panel');
      const content = document.querySelector('.dialog__content');
      return {
        panelDesborda: panel.scrollHeight >= panel.clientHeight,
        cuerpoDesborda: content.scrollHeight - content.clientHeight,
      };
    });
    expect(cuerpos.panelDesborda).toBe(true);
    expect(cuerpos.cuerpoDesborda).toBeLessThanOrEqual(1);
  });
});

test.describe('conmutador ES/PT', () => {
  // Hay dos conmutadores (barra de 1448 y overlay de sm): estos casos prueban
  // el de la barra, que es el visible en el proyecto desktop-1448.
  //
  // Cambiar de idioma es NAVEGAR a la URL del otro idioma, no intercambiar
  // texto en memoria: cada idioma necesita su propia URL para poder indexarse
  // (canonical + hreflang son distintos por idioma). Por eso el selector son
  // enlaces y el estado activo se marca en el HTML generado, no por JS.
  const topLang = (lang) => `header .site-nav__lang [data-lang="${lang}"]`;

  test('las dos opciones son enlaces con hreflang y la activa va marcada', async ({ page }) => {
    await page.goto('/index.html');

    await expect(page.locator(topLang('es'))).toHaveClass(/is-active/);
    await expect(page.locator(topLang('es'))).toHaveAttribute('aria-current', 'true');
    await expect(page.locator(topLang('es'))).toHaveAttribute('hreflang', 'es');

    await expect(page.locator(topLang('pt'))).not.toHaveClass(/is-active/);
    await expect(page.locator(topLang('pt'))).not.toHaveAttribute('aria-current', 'true');
    await expect(page.locator(topLang('pt'))).toHaveAttribute('hreflang', 'pt');
    await expect(page.locator(topLang('pt'))).toHaveAttribute('href', 'pt/index.html');
  });

  test('al apuntar al selector se precarga el catálogo del otro idioma', async ({ page }) => {
    // El primer cambio de idioma no debe depender de una descarga a mitad de
    // clic: el catálogo se pide al apuntar (o al enfocar con teclado). Vale
    // también lo que pida el prerender de la página hermana.
    const requested = [];
    page.on('request', (req) => {
      if (req.url().includes('pt.json')) requested.push(req.url());
    });
    await page.goto('/index.html');
    await page.hover(topLang('pt'));
    await expect.poll(() => requested.length).toBeGreaterThan(0);
  });

  test('cambiar a portugués no recarga la página y actualiza la URL', async ({ page }) => {    await page.goto('/index.html');
    // Marca en memoria: si la página se recargara, desaparecería.
    await page.evaluate(() => {
      window.__sinRecarga = true;
      window.scrollTo(0, 600);
    });
    const scrollBefore = await page.evaluate(() => window.scrollY);
    expect(scrollBefore).toBeGreaterThan(500);

    await page.click(topLang('pt'));
    await page.waitForURL('**/pt/index.html');

    // Sin recarga: la marca y la posición del scroll sobreviven al cambio.
    expect(await page.evaluate(() => window.__sinRecarga)).toBe(true);
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(scrollBefore - 2);

    await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
    await expect(page.locator(topLang('pt'))).toHaveClass(/is-active/);
    await expect(page.locator(topLang('pt'))).toHaveAttribute('aria-current', 'true');
    await expect(page.locator(topLang('es'))).not.toHaveClass(/is-active/);
    // Colores del diseño para el idioma activo e inactivo.
    await expect(page.locator(topLang('pt'))).toHaveCSS('color', 'rgb(48, 37, 15)');
    await expect(page.locator(topLang('es'))).toHaveCSS('color', 'rgb(158, 147, 130)');
    // El texto se sustituyó en su sitio, sin pedir la página otra vez.
    await expect(page.locator('[data-i18n="inicio.goals.title"]')).toHaveText('Nossos objetivos');

    // Volver: el enlace apunta ya a la URL absoluta del español.
    expect((await page.locator(topLang('es')).getAttribute('href')).endsWith('/index.html')).toBe(true);
    await page.click(topLang('es'));
    await page.waitForURL((url) => url.pathname === '/index.html');
    await expect(page.locator('html')).toHaveAttribute('lang', 'es');
    await expect(page.locator('[data-i18n="inicio.goals.title"]')).toHaveText('Nuestros objetivos');
    expect(await page.evaluate(() => window.__sinRecarga)).toBe(true);
  });

  test('si el diccionario falla, el enlace navega a la versión traducida', async ({ page }) => {
    // Sin catálogo a mano el cambio en sitio no puede completarse: el enlace
    // debe navegar y aterrizar en el HTML del otro idioma, que ya viene escrito.
    await page.route('**/content/pt.json', (route) => route.abort());
    await page.goto('/index.html');
    await page.evaluate(() => {
      window.__sinRecarga = true;
      window.scrollTo(0, 800);
    });
    const scrollBefore = await page.evaluate(() => window.scrollY);
    expect(scrollBefore).toBeGreaterThan(700);

    await page.click(topLang('pt'));
    await page.waitForURL('**/pt/index.html');
    await page.waitForLoadState('load');

    // Hubo navegación real: la marca en memoria se perdió.
    expect(await page.evaluate(() => window.__sinRecarga)).toBeUndefined();
    // Pero la posición se repone: este es el caso de abrir el sitio con file://.
    expect(await page.evaluate(() => window.scrollY)).toBeGreaterThanOrEqual(scrollBefore - 2);
    await expect(page.locator('[data-i18n="inicio.goals.title"]')).toHaveText('Nossos objetivos');
  });

  test('el texto portugués no depende del JSON en runtime', async ({ page }) => {
    // La propiedad que da el SEO: cada idioma llega ya escrito en el HTML.
    // Aunque falle el fetch del catálogo, /pt/ se lee en portugués.
    await page.route('**/content/pt.json', (route) => route.abort());
    await page.goto('/pt/index.html');

    await expect(page.locator('html')).toHaveAttribute('lang', 'pt');
    await expect(page.locator('[data-i18n="inicio.goals.title"]')).toHaveText('Nossos objetivos');
    await expect(page.locator('[data-i18n="common.footer.copyright"]')).toHaveText(
      '© 2026 Vanguardia Colombiana. Todos os direitos reservados.'
    );
  });
});
