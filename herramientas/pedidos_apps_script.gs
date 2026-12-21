/* Harmon & Click: pedidos de la web + pagos con Mercado Pago + correos automáticos al cliente (como Amazon).

QUÉ HACE
 1. La web le manda el pedido → se guarda en la hoja "Pedidos" y te llega un aviso por correo.
 2. Crea el pago en Mercado Pago para ese pedido (con el precio de data/products.json, no el del navegador).
    Al pagar, Mercado Pago regresa al cliente a harmonclick.com/gracias.html.
 3. Cuando Mercado Pago confirma el pago (tarjeta al momento; OXXO/transferencia cuando se acredita):
      - el Estado cambia solo a "Pagado"
      - al cliente le llega "¡Gracias por tu pedido!" con el logo y sus productos (cada uno lleva a su página)
      - a ti te llega "Pago confirmado" para que subas el pedido a Dropi
 4. Cuando eliges la Paquetería (lista) y escribes la Guía de Dropi → el Link de rastreo se llena solo
    y al cliente le llega "Tu pedido va en camino" con el botón para rastrear.
 5. Cuando pones Estado = Entregado → al cliente le llega "Tu pedido llegó".
 6. 10 días después de "Entregado" → al cliente le llega "¿Qué te pareció?" con el botón para dejar
    su recomendación en la página de Facebook (sale entre 10:00 y 14:00, hora de México).
 Cada correo sale una sola vez por pedido (columna "Correos enviados").
 Si algo falla, la web usa el Link de pago fijo de siempre: la venta no se pierde.

PASOS (una sola vez, dentro de tu hoja "Pedidos web" → Extensiones > Apps Script)
 1. Borra el código que hay y pega TODO este archivo. Guarda (ícono de disco).
 2. Token de Mercado Pago (es como una contraseña: no lo compartas ni lo pegues en el chat):
      - Entra a mercadopago.com.mx/developers/panel → "Tus integraciones" → crea una aplicación
        (tipo: Pagos en línea → Checkout Pro) → "Credenciales de producción" → copia el "Access Token" (empieza con APP_USR-).
      - En Apps Script: ícono de engrane "Configuración del proyecto" → abajo "Propiedades del script"
        → Agregar propiedad: nombre MP_ACCESS_TOKEN  ·  valor: el Access Token → Guardar.
 3. En la lista de funciones de arriba elige "instalarDisparador" → Ejecutar → acepta los permisos
    (Ver detalles > Ir a ... > Permitir).
 4. Elige "probarCorreos" → Ejecutar: te llegan los 4 correos de ejemplo a contacto.harmonclick@gmail.com.
 5. Implementar > Administrar implementaciones > lápiz > Versión: "Nueva versión" > Implementar.
    La URL /exec no cambia, así que la web no se toca.
*/

const CORREO_AVISOS = "contacto.harmonclick@gmail.com";
const WHATSAPP = "523353310072";
const WEB = "https://harmonclick.com";
const URL_SCRIPT = "https://script.google.com/macros/s/AKfycbxLsgg98QpxVK-HqhZXI7JyYhwlmqHdBsr_QNCckx7QSv5FZpntoila7KehPVPqWlRq_Q/exec";
const NOMBRE_HOJA = "Pedidos";
const COLUMNAS = ["Fecha", "Productos / paquetes", "Total", "Nombre", "WhatsApp", "Dirección completa", "Referencias", "Correo", "Método de pago", "Origen",
                  "Estado", "Paquetería", "Guía", "Link de rastreo", "Correos enviados", "ID pedido", "ID pago MP", "Fecha entregado"];
const ESTADOS = ["Por confirmar pago", "Pagado", "Enviado", "Entregado", "Cancelado"];
// Número de columna (1 = A)
const C = { productos: 2, total: 3, nombre: 4, whatsapp: 5, direccion: 6, correo: 8, pago: 9, estado: 11, paqueteria: 12, guia: 13, link: 14, enviados: 15, idPedido: 16, idPago: 17, entregado: 18 };
const TEXTO_ENTREGA = "Tu pedido llega en 3 a 7 días hábiles (en zonas más alejadas, hasta 9 días hábiles). En temporadas de alta demanda, la entrega puede tomar un poco más de tiempo; te agradecemos tu paciencia.";
const NOMBRES_PAQUETE = { uno: "1 frasco", duo: "Dúo Bienestar", trio: "Trío Bienestar" };
const FACEBOOK_RESENAS = "https://www.facebook.com/HarmonClickMx/reviews";
const DIAS_PARA_RESENA = 10; // estudios de e-commerce: ~10 días después de la entrega es cuando más responden
const CORREO_VALIDO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
// Paqueterías de Dropi y su página de rastreo (las mismas del bot: config/negocio.md, sección "Paqueterías")
const PAQUETERIAS = {
  "Quality Post": "https://wstracking.qualitypost.com.mx/portal_seguimiento",
  "Veloces": "https://tracking.veloces.app/",
  "Tiui": "https://tiuiamigo.tiui.mx/rastreo",
  "Ampm": "https://grupoampm.com/rastreador/",
  "Coordi": "https://coordi.com/rastreo/",
  "Afimex": "https://afimex.net/rastrea-envio"
};

/* ================= Entrada: todo lo que llega por POST ================= */

function doPost(e) {
  try {
    const params = (e && e.parameter) || {};
    let cuerpo = {};
    try { cuerpo = JSON.parse((e && e.postData && e.postData.contents) || "{}"); } catch (err) { cuerpo = {}; }

    // Aviso de Mercado Pago (webhook): trae un tipo y un id; el pago se revisa SIEMPRE con la API de Mercado Pago
    const tipo = params.topic || params.type || cuerpo.type || cuerpo.topic || "";
    if (tipo && !cuerpo.accion) {
      const id = String((cuerpo.data && cuerpo.data.id) || params["data.id"] || params.id || "").replace(/\D/g, "");
      if (id && /payment/.test(tipo)) procesarPago(id);
      else if (id && /merchant_order/.test(tipo)) pagosDeOrden(id).forEach(procesarPago);
      return respuesta({ ok: true });
    }

    if (cuerpo.accion === "verificar") {
      const id = String(cuerpo.payment_id || "").replace(/\D/g, "");
      if (id) procesarPago(id);
      return respuesta({ ok: true });
    }

    if (cuerpo.accion === "crear_pago") return respuesta(crearPago(cuerpo));

    return respuesta(guardarPedidoSimple(cuerpo)); // pedidos sin pago en línea (carrito con varios productos, etc.)
  } catch (err) {
    return respuesta({ ok: false, error: String(err) });
  }
}

function respuesta(objeto) {
  return ContentService.createTextOutput(JSON.stringify(objeto)).setMimeType(ContentService.MimeType.JSON);
}

/* ================= Pedidos ================= */

function datosBasicos(pedido) {
  if (pedido.web_extra) return null; // anti-spam: ese campo oculto solo lo llenan robots
  const nombre = String(pedido.nombre || "").trim();
  const whatsapp = String(pedido.whatsapp || "").replace(/\D/g, "");
  if (!nombre || whatsapp.length !== 10 || !pedido.direccion) return null;
  const correo = String(pedido.correo || "").trim();
  return { nombre, whatsapp, correo: CORREO_VALIDO.test(correo) ? correo : "" };
}

function guardarPedidoSimple(pedido) {
  const b = datosBasicos(pedido);
  if (!b || !pedido.productos) return { ok: false, error: "Faltan datos del pedido" };
  const fila = filaNueva(pedido, b, pedido.productos, Number(pedido.total) || 0, pedido.pago || "", "");
  agregarFila(fila);
  avisarPedido(fila);
  return { ok: true };
}

function crearPago(pedido) {
  const b = datosBasicos(pedido);
  if (!b) return { ok: false, error: "Faltan datos del pedido" };
  const idPedido = String(pedido.id || "").replace(/[^A-Z0-9-]/gi, "").slice(0, 40) || ("HC-" + Date.now());

  // Precio calculado aquí con data/products.json (nadie puede cambiarlo desde el navegador)
  const calc = calcularPrecio(String(pedido.productoId || ""), String(pedido.paquete || ""), Number(pedido.cantidad) || 0);
  const productos = calc ? calc.nombre + " (" + calc.etiqueta + ")" : String(pedido.productos || "");
  const total = calc ? calc.total : Number(pedido.total) || 0;
  if (!productos || !total) return { ok: false, error: "Faltan datos del pedido" };

  const fila = filaNueva(pedido, b, productos, total, "Mercado Pago", idPedido);
  agregarFila(fila);
  avisarPedido(fila);

  const token = PropertiesService.getScriptProperties().getProperty("MP_ACCESS_TOKEN");
  if (!token || !calc) return { ok: true }; // sin token: la web usa el Link de pago fijo

  const preferencia = {
    items: [{ id: calc.id, title: productos.slice(0, 250), quantity: 1, unit_price: total, currency_id: "MXN", picture_url: WEB + "/img/correo/" + calc.id + ".jpg" }],
    payer: b.correo ? { name: b.nombre, email: b.correo } : { name: b.nombre },
    external_reference: idPedido,
    back_urls: { success: WEB + "/gracias.html", pending: WEB + "/gracias.html", failure: WEB + "/gracias.html" },
    auto_return: "approved",
    notification_url: URL_SCRIPT + "?origen=mp",
    statement_descriptor: "HARMONCLICK"
  };
  const r = UrlFetchApp.fetch("https://api.mercadopago.com/checkout/preferences", {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
    payload: JSON.stringify(preferencia),
    muteHttpExceptions: true
  });
  if (r.getResponseCode() >= 300) return { ok: true }; // la web usa el Link de pago fijo
  const pref = JSON.parse(r.getContentText());
  return { ok: true, url: pref.init_point };
}

function filaNueva(pedido, b, productos, total, pago, idPedido) {
  return [
    Utilities.formatDate(new Date(), "America/Mexico_City", "yyyy-MM-dd HH:mm"),
    productos, total, b.nombre, b.whatsapp, String(pedido.direccion), String(pedido.referencias || ""),
    b.correo, pago, String(pedido.origen || "Web"),
    "Por confirmar pago", "", "", "", "", idPedido, "", ""
  ];
}

function agregarFila(fila) {
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(15000);
  try {
    obtenerHoja().appendRow(fila.map(textoSeguro));
  } finally {
    bloqueo.releaseLock();
  }
}

/* Si un texto empieza con = + - @, Sheets lo tomaría como fórmula. Le ponemos un apóstrofo delante para que se vea como texto. */
function textoSeguro(valor) {
  if (typeof valor === "string" && /^[=+\-@]/.test(valor)) return "'" + valor;
  return valor;
}

function obtenerHoja() {
  const libro = SpreadsheetApp.getActiveSpreadsheet();
  let hoja = libro.getSheetByName(NOMBRE_HOJA);
  if (!hoja) {
    hoja = libro.insertSheet(NOMBRE_HOJA);
    hoja.appendRow(COLUMNAS);
    hoja.setFrozenRows(1);
  }
  prepararColumnas(hoja);
  return hoja;
}

/* A una hoja vieja le agrega las columnas nuevas y la lista desplegable de Estado */
function prepararColumnas(hoja) {
  if (hoja.getMaxColumns() < COLUMNAS.length) hoja.insertColumnsAfter(hoja.getMaxColumns(), COLUMNAS.length - hoja.getMaxColumns());
  const encabezado = hoja.getRange(1, 1, 1, COLUMNAS.length);
  if (encabezado.getValues()[0][COLUMNAS.length - 1] !== COLUMNAS[COLUMNAS.length - 1]) {
    encabezado.setValues([COLUMNAS]);
    aplicarListas(hoja);
  }
}

/* Listas desplegables: Estado y Paquetería */
function aplicarListas(hoja) {
  hoja = hoja || obtenerHoja();
  const filas = Math.max(1, hoja.getMaxRows() - 1);
  const lista = (valores) => SpreadsheetApp.newDataValidation().requireValueInList(valores, true).setAllowInvalid(false).build();
  hoja.getRange(2, C.estado, filas, 1).setDataValidation(lista(ESTADOS));
  hoja.getRange(2, C.paqueteria, filas, 1).setDataValidation(lista(Object.keys(PAQUETERIAS)));
}

/* Aviso para ti cuando entra un pedido */
function avisarPedido(fila) {
  try {
    const cuerpo = [
      "Nuevo pedido desde la web" + (fila[C.idPedido - 1] ? " (" + fila[C.idPedido - 1] + ")" : "") + ":", "",
      "Productos: " + fila[C.productos - 1],
      "Total: $" + fila[C.total - 1] + " MXN",
      "Pago: " + fila[C.pago - 1],
      "",
      "Nombre: " + fila[C.nombre - 1],
      "WhatsApp: " + fila[C.whatsapp - 1],
      "Dirección: " + fila[C.direccion - 1],
      "Referencias: " + (fila[6] || "Sin referencias"),
      "Correo: " + (fila[C.correo - 1] || "No dio correo"),
      "",
      "Todavía NO está pagado. Cuando Mercado Pago lo confirme te llega otro correo: \"Pago confirmado\"."
    ].join("\n");
    MailApp.sendEmail(CORREO_AVISOS, "Nuevo pedido web: " + fila[C.nombre - 1] + " ($" + fila[C.total - 1] + ")", cuerpo);
  } catch (err) {
    // sin correo (por ejemplo, cuota diaria agotada): el pedido ya quedó en la hoja
  }
}

/* ================= Catálogo y precios (desde la web) ================= */

function catalogo() {
  const cache = CacheService.getScriptCache();
  const guardado = cache.get("catalogo");
  if (guardado) return JSON.parse(guardado);
  const datos = JSON.parse(UrlFetchApp.fetch(WEB + "/data/products.json?t=" + Date.now()).getContentText());
  const lista = datos.productos.map((p) => ({ id: p.id, nombre: p.nombreCorto, pagina: p.pagina, precios: p.precios }));
  cache.put("catalogo", JSON.stringify(lista), 600);
  return lista;
}

function calcularPrecio(productoId, paquete, cantidad) {
  const p = catalogo().find((x) => x.id === productoId);
  if (!p) return null;
  const pr = p.precios;
  let clave = NOMBRES_PAQUETE[paquete] ? paquete : ({ 1: "uno", 2: "duo", 3: "trio" })[cantidad] || "";
  if (clave && pr[clave]) return { id: p.id, nombre: p.nombre, pagina: p.pagina, etiqueta: NOMBRES_PAQUETE[clave], total: Number(pr[clave].precio) };
  if (cantidad >= 3 && pr.cuatroMas) {
    return { id: p.id, nombre: p.nombre, pagina: p.pagina, etiqueta: cantidad + " frascos", total: cantidad * Number(pr.cuatroMas.precio) };
  }
  return null;
}

/* ================= Pagos (Mercado Pago) ================= */

function consultarMP(ruta) {
  const token = PropertiesService.getScriptProperties().getProperty("MP_ACCESS_TOKEN");
  if (!token) return null;
  const r = UrlFetchApp.fetch("https://api.mercadopago.com" + ruta, { headers: { Authorization: "Bearer " + token }, muteHttpExceptions: true });
  return r.getResponseCode() < 300 ? JSON.parse(r.getContentText()) : null;
}

function pagosDeOrden(idOrden) {
  const orden = consultarMP("/merchant_orders/" + idOrden);
  return orden && orden.payments ? orden.payments.map((x) => String(x.id)) : [];
}

function procesarPago(idPago) {
  const pago = consultarMP("/v1/payments/" + idPago);
  if (!pago || !pago.external_reference) return;

  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(20000);
  try {
    const hoja = obtenerHoja();
    const ids = hoja.getRange(1, C.idPedido, hoja.getLastRow(), 1).getValues().map((r) => String(r[0]));
    const fila = ids.lastIndexOf(String(pago.external_reference)) + 1;
    if (fila < 2) return;

    const celda = (col) => hoja.getRange(fila, col);
    if (!String(celda(C.idPago).getValue())) celda(C.idPago).setValue(String(pago.id));
    if (pago.status !== "approved") return;

    // Revisa que lo pagado sea el total del pedido
    const total = Number(celda(C.total).getValue()) || 0;
    if (Number(pago.transaction_amount) + 1 < total) {
      anotarUnaVez(hoja, fila, "aviso monto", () =>
        MailApp.sendEmail(CORREO_AVISOS, "REVISAR: pago menor al pedido " + pago.external_reference,
          "El pago " + pago.id + " fue de $" + pago.transaction_amount + " pero el pedido es de $" + total + ". No se envió el correo de gracias."));
      return;
    }

    if (!CORREO_VALIDO.test(String(celda(C.correo).getValue())) && pago.payer && CORREO_VALIDO.test(pago.payer.email || "")) {
      celda(C.correo).setValue(pago.payer.email); // si no dejó correo en la web, usamos el de Mercado Pago
    }
    if (String(celda(C.estado).getValue()) === "Por confirmar pago") celda(C.estado).setValue("Pagado");

    const v = hoja.getRange(fila, 1, 1, COLUMNAS.length).getValues()[0];
    anotarUnaVez(hoja, fila, "aviso pago", () =>
      MailApp.sendEmail(CORREO_AVISOS, "Pago confirmado: " + v[C.nombre - 1] + " ($" + v[C.total - 1] + ") – súbelo a Dropi",
        ["Mercado Pago confirmó el pago " + pago.id + ".", "",
         "Pedido: " + v[C.idPedido - 1], "Productos: " + v[C.productos - 1], "Total: $" + v[C.total - 1] + " MXN", "",
         "Nombre: " + v[C.nombre - 1], "WhatsApp: " + v[C.whatsapp - 1], "Dirección: " + v[C.direccion - 1], "Referencias: " + (v[6] || "Sin referencias"), "",
         "Cuando Dropi genere la guía, cópiala en la hoja (Paquetería + Guía) y al cliente le llega su correo de envío."].join("\n")));

    revisarFila(hoja, fila); // manda el correo de gracias al cliente
  } finally {
    bloqueo.releaseLock();
  }
}

/* ================= Correos automáticos al cliente ================= */

/* Ejecutar UNA vez a mano: crea el disparador que revisa cada cambio que haces en la hoja */
function instalarDisparador() {
  ScriptApp.getProjectTriggers()
    .filter((t) => ["alEditar", "revisarResenas"].includes(t.getHandlerFunction()))
    .forEach((t) => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger("alEditar").forSpreadsheet(SpreadsheetApp.getActive()).onEdit().create();
  ScriptApp.newTrigger("revisarResenas").timeBased().everyHours(1).create(); // correo de opinión, 10 días después
  aplicarListas(obtenerHoja());
}

function alEditar(e) {
  const hoja = e.range.getSheet();
  if (hoja.getName() !== NOMBRE_HOJA) return;
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(15000);
  try {
    for (let fila = Math.max(2, e.range.getRow()); fila <= e.range.getLastRow(); fila++) revisarFila(hoja, fila);
  } finally {
    bloqueo.releaseLock();
  }
}

/* Revisa una fila y manda el correo que toque (cada uno una sola vez) */
function revisarFila(hoja, fila) {
  const v = hoja.getRange(fila, 1, 1, COLUMNAS.length).getValues()[0];
  // Al elegir la paquetería, el link de rastreo se llena solo (si está vacío)
  const linkPaqueteria = PAQUETERIAS[String(v[C.paqueteria - 1] || "").trim()];
  if (linkPaqueteria && !String(v[C.link - 1] || "").trim()) {
    hoja.getRange(fila, C.link).setValue(linkPaqueteria);
    v[C.link - 1] = linkPaqueteria;
  }
  const dato = (col) => String(v[col - 1] || "").trim();
  const correo = dato(C.correo);
  if (!CORREO_VALIDO.test(correo)) return;

  const pedido = {
    nombre: dato(C.nombre).split(/\s+/)[0],
    productos: dato(C.productos),
    total: dato(C.total),
    direccion: dato(C.direccion),
    id: dato(C.idPedido),
    paqueteria: dato(C.paqueteria),
    guia: dato(C.guia),
    link: dato(C.link)
  };
  const estado = dato(C.estado);
  const mandarA = (mensaje) => () => MailApp.sendEmail({ to: correo, subject: mensaje.asunto, htmlBody: mensaje.html, body: mensaje.texto, name: "Harmon & Click", replyTo: CORREO_AVISOS });

  if (["Pagado", "Enviado", "Entregado"].includes(estado)) anotarUnaVez(hoja, fila, "gracias", mandarA(correoGracias(pedido)));
  if (pedido.guia && pedido.paqueteria) {
    if (anotarUnaVez(hoja, fila, "en camino", mandarA(correoEnCamino(pedido))) && ["Por confirmar pago", "Pagado", ""].includes(estado)) {
      hoja.getRange(fila, C.estado).setValue("Enviado");
    }
  }
  if (estado === "Entregado") {
    if (!v[C.entregado - 1]) hoja.getRange(fila, C.entregado).setValue(new Date()); // para el correo de opinión
    anotarUnaVez(hoja, fila, "entregado", mandarA(correoEntregado(pedido)));
  }
}

/* Cada hora: manda "¿Qué te pareció?" a los pedidos entregados hace 10 días o más (solo de 10:00 a 14:00, hora de México) */
function revisarResenas() {
  const horaMx = Number(Utilities.formatDate(new Date(), "America/Mexico_City", "H"));
  if (horaMx < 10 || horaMx >= 14) return;
  const hoja = obtenerHoja();
  const ultima = hoja.getLastRow();
  if (ultima < 2) return;
  const datos = hoja.getRange(2, 1, ultima - 1, COLUMNAS.length).getValues();
  const limite = Date.now() - DIAS_PARA_RESENA * 24 * 60 * 60 * 1000;
  const bloqueo = LockService.getScriptLock();
  bloqueo.waitLock(20000);
  try {
    datos.forEach((v, i) => {
      const entregado = v[C.entregado - 1];
      const correo = String(v[C.correo - 1] || "").trim();
      if (String(v[C.estado - 1]) !== "Entregado" || !(entregado instanceof Date) || entregado.getTime() > limite) return;
      if (!CORREO_VALIDO.test(correo) || String(v[C.enviados - 1] || "").split(", ").includes("opinion")) return;
      const pedido = { nombre: String(v[C.nombre - 1] || "").trim().split(/\s+/)[0], productos: String(v[C.productos - 1] || "") };
      const m = correoResena(pedido);
      anotarUnaVez(hoja, i + 2, "opinion", () => MailApp.sendEmail({ to: correo, subject: m.asunto, htmlBody: m.html, body: m.texto, name: "Harmon & Click", replyTo: CORREO_AVISOS }));
    });
  } finally {
    bloqueo.releaseLock();
  }
}

/* Hace algo (mandar un correo) solo si no está anotado en "Correos enviados"; si sale bien, lo anota */
function anotarUnaVez(hoja, fila, marca, accion) {
  const celda = hoja.getRange(fila, C.enviados);
  const hechos = String(celda.getValue() || "");
  if (hechos.split(", ").includes(marca)) return false;
  try {
    accion();
  } catch (err) {
    return false; // por ejemplo, cuota diaria agotada: se intenta la próxima vez
  }
  celda.setValue(hechos ? hechos + ", " + marca : marca);
  return true;
}

/* ================= Textos de los correos ================= */

function correoGracias(p) {
  return armar(
    "¡Gracias por tu pedido, " + p.nombre + "!",
    "¡Gracias por tu compra, " + p.nombre + "!",
    [
      "Recibimos tu pago y ya estamos preparando tu pedido.",
      (p.id ? "<strong>Número de pedido:</strong> " + esc(p.id) + "<br>" : "") + "<strong>Total pagado:</strong> $" + esc(p.total) + " MXN",
      "<strong>Se enviará a:</strong> " + esc(p.direccion),
      TEXTO_ENTREGA,
      "En cuanto tu paquete salga, te enviaremos tu número de guía para que puedas seguir tu pedido en todo momento. 💚"
    ],
    tarjetasProductos(p.productos)
  );
}

function correoEnCamino(p) {
  const boton = p.link && /^https?:\/\//.test(p.link)
    ? '<p style="margin:8px 0 24px"><a href="' + esc(p.link) + '" style="background:#0a0a0a;color:#ffffff;padding:14px 26px;border-radius:999px;text-decoration:none;font-weight:600;display:inline-block;border-bottom:2px solid #c9a24b">Rastrear mi pedido</a></p>'
    : "";
  return armar(
    "Tu pedido va en camino 📦",
    p.nombre + ", tu pedido va en camino",
    [
      "Tu paquete ya salió y va rumbo a tu puerta.",
      "<strong>Paquetería:</strong> " + esc(p.paqueteria) + "<br><strong>Número de guía:</strong> " + esc(p.guia),
      boton ? "Con el botón de abajo entras a la página de la paquetería: escribe ahí tu número de guía para ver dónde va tu paquete." : "Puedes rastrearlo con tu número de guía en la página de la paquetería.",
      "Ten tu teléfono a la mano: la paquetería puede llamarte el día de la entrega."
    ],
    boton
  );
}

function correoEntregado(p) {
  return armar(
    "Tu pedido fue entregado",
    "¡Tu pedido llegó, " + p.nombre + "!",
    [
      "La paquetería marcó tu pedido como entregado. Esperamos que lo disfrutes.",
      "Si algo no llegó bien o tienes cualquier duda, escríbenos por WhatsApp y te ayudamos.",
      "Nos ayudaría mucho saber qué te pareció: puedes contestar este correo o mandarnos un mensaje."
    ],
    tarjetasProductos(p.productos)
  );
}

function correoResena(p) {
  const boton = '<p style="margin:8px 0 24px"><a href="' + FACEBOOK_RESENAS + '" style="background:#0a0a0a;color:#ffffff;padding:14px 26px;border-radius:999px;text-decoration:none;font-weight:600;display:inline-block;border-bottom:2px solid #c9a24b">Dejar mi opinión en Facebook</a></p>';
  return armar(
    p.nombre + ", ¿qué te pareció tu compra?",
    "¿Cómo te ha ido, " + p.nombre + "?",
    [
      "Ya pasaron unos días desde que recibiste tu pedido y nos encantaría saber cómo fue tu experiencia con nosotros.",
      "Cuéntanos qué te pareció la atención, la entrega y tu producto. Tu opinión nos ayuda a mejorar y a que otras personas compren con confianza.",
      "Te toma menos de un minuto:"
    ],
    tarjetasProductos(p.productos) + boton + '<p style="margin:0 0 16px;font-size:15px;line-height:1.55;color:#6b655c">¡Gracias por elegir Harmon &amp; Click!</p>'
  );
}

/* Una tarjeta por producto del pedido: foto + nombre + paquete; todo lleva a la página del producto */
function tarjetasProductos(texto) {
  let lista = [];
  try { lista = catalogo(); } catch (err) { return ""; }
  const filas = String(texto).split(/;\s*/).map((parte) => {
    const p = lista.find((x) => parte.indexOf(x.nombre) === 0);
    if (!p) return "";
    const paquete = (parte.match(/\(([^)]*)\)/) || [])[1] || "";
    const enlace = WEB + "/" + p.pagina;
    return '<tr>' +
      '<td width="96" style="padding:10px 14px 10px 0;vertical-align:middle"><a href="' + enlace + '"><img src="' + WEB + "/img/correo/" + p.id + '.jpg" width="84" alt="' + esc(p.nombre) + '" style="display:block;width:84px;height:auto;border-radius:10px;border:1px solid #eee6d8"></a></td>' +
      '<td style="padding:10px 0;vertical-align:middle;font-family:Helvetica,Arial,sans-serif">' +
        '<a href="' + enlace + '" style="color:#0a0a0a;font-size:16px;font-weight:600;text-decoration:none">' + esc(p.nombre) + "</a>" +
        (paquete ? '<div style="color:#6b655c;font-size:14px;margin-top:2px">' + esc(paquete) + "</div>" : "") +
        '<div style="margin-top:6px"><a href="' + enlace + '" style="color:#007a55;font-size:14px;font-weight:600">Ver producto</a></div>' +
      "</td></tr>";
  }).join("");
  return filas ? '<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-top:1px solid #eee6d8;border-bottom:1px solid #eee6d8;margin:4px 0 20px">' + filas + "</table>" : "";
}

/* Plantilla: cabecera negra con el logo, cuerpo claro (se lee bien en todos los correos), detalle dorado de la marca */
function armar(asunto, titulo, parrafos, extraHtml) {
  const wa = "https://wa.me/" + WHATSAPP;
  const cuerpo = parrafos.map((t) => '<p style="margin:0 0 16px;font-size:16px;line-height:1.55;color:#2b2b2b">' + t + "</p>").join("");
  const html =
    '<div style="background:#f6f3ee;padding:32px 12px;font-family:Helvetica,Arial,sans-serif">' +
      '<div style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e8e1d6">' +
        '<div style="background:#0a0a0a;padding:18px 28px;border-bottom:3px solid #c9a24b;text-align:center">' +
          '<a href="' + WEB + '"><img src="' + WEB + '/img/correo/logo-fondo-oscuro.png" width="120" alt="Harmon &amp; Click" style="display:inline-block;width:120px;height:auto;border:0"></a>' +
        "</div>" +
        '<div style="padding:28px">' +
          '<h1 style="margin:0 0 18px;font-size:24px;line-height:1.25;color:#0a0a0a;font-family:Georgia,serif;font-weight:normal">' + esc(titulo) + "</h1>" +
          cuerpo + (extraHtml || "") +
          '<p style="margin:8px 0 0;font-size:15px;color:#2b2b2b">¿Dudas? <a href="' + wa + '" style="color:#007a55;font-weight:600">Escríbenos por WhatsApp</a></p>' +
        "</div>" +
        '<div style="padding:18px 28px;background:#faf8f4;font-size:12px;line-height:1.5;color:#8a8378;text-align:center">' +
          "Harmon &amp; Click · Tienda 100% en línea · Zapopan, Jalisco, México<br>" +
          '<a href="' + WEB + '" style="color:#8a8378">harmonclick.com</a>' +
        "</div>" +
      "</div>" +
    "</div>";
  const texto = titulo + "\n\n" + parrafos.filter(Boolean).map((t) => t.replace(/<br>/g, "\n").replace(/<[^>]+>/g, "")).join("\n\n") +
    "\n\n¿Dudas? Escríbenos por WhatsApp: " + wa + "\n\nHarmon & Click · " + WEB;
  return { asunto: asunto, html: html, texto: texto };
}

function esc(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/* Ejecutar a mano para ver los 4 correos de ejemplo en tu bandeja */
function probarCorreos() {
  const ejemplo = { nombre: "Leslie", productos: "Probiótico Vaginal URO (1 frasco)", total: "479", id: "HC-261221-EJEMP",
                    direccion: "Av. Ejemplo 123, Col. Centro, Zapopan, Jalisco, C.P. 45030", paqueteria: "Quality Post", guia: "DPI1234567890", link: PAQUETERIAS["Quality Post"] };
  [correoGracias(ejemplo), correoEnCamino(ejemplo), correoEntregado(ejemplo), correoResena(ejemplo)].forEach((m) =>
    MailApp.sendEmail({ to: CORREO_AVISOS, subject: "[PRUEBA] " + m.asunto, htmlBody: m.html, body: m.texto, name: "Harmon & Click" }));
}
