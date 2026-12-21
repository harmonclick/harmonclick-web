/* Página de gracias: aquí regresa Mercado Pago después del pago.
   - Si el pago fue aprobado: avisa a Meta (Purchase) y a Google Analytics (purchase) una sola vez por pago.
   - Pide a Apps Script que revise el pago con Mercado Pago y mande el correo de gracias (si ya salió, no se repite).
   - Si quedó pendiente (OXXO / transferencia) o no se completó, muestra el mensaje que corresponde. */
(function () {
  "use strict";
  const q = new URLSearchParams(location.search);
  const estadoMP = (q.get("collection_status") || q.get("status") || "").toLowerCase();
  const pagoId = (q.get("payment_id") || q.get("collection_id") || "").replace(/[^0-9]/g, "");
  const referencia = q.get("external_reference") || "";
  const $ = (s) => document.querySelector(s);
  const leer = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
  const escribir = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* nada */ } };

  const pendiente = leer("hc_pedido_pendiente_v1");
  const pedido = pendiente && (!referencia || pendiente.id === referencia) ? pendiente : null;
  const aprobado = estadoMP === "approved";
  const enEspera = estadoMP === "pending" || estadoMP === "in_process";
  const fallo = estadoMP === "rejected" || estadoMP === "failure" || estadoMP === "null" || estadoMP === "cancelled";

  /* Textos según el estado */
  if (enEspera) {
    $("[data-g-titulo]").textContent = "¡Gracias! Tu pago está pendiente";
    $("[data-g-sub]").textContent = "Si pagaste en OXXO o por transferencia, Mercado Pago puede tardar un poco en confirmarlo.";
    $("[data-g-pasos]").innerHTML =
      "<li>En cuanto se acredite tu pago te llega un correo de confirmación.</li>" +
      "<li>Una vez confirmado el pago, tu pedido llega en 3 a 7 días hábiles (en zonas más alejadas, hasta 9 días hábiles). En temporadas de alta demanda, la entrega puede tomar un poco más de tiempo; te agradecemos tu paciencia. En cuanto tu paquete salga, te enviaremos tu número de guía para que puedas seguir tu pedido en todo momento. 💚</li>" +
      "<li>Si tienes tu comprobante y quieres que lo revisemos, mándanoslo por WhatsApp.</li>";
  } else if (fallo) {
    $("[data-g-titulo]").textContent = "Tu pago no se completó";
    $("[data-g-sub]").textContent = "No se hizo ningún cargo. Puedes intentarlo de nuevo o escribirnos para ayudarte.";
    $("[data-g-h2]").textContent = "Qué puedes hacer";
    $("[data-g-pasos]").innerHTML =
      "<li>Revisa que los datos de tu tarjeta sean correctos o prueba con otro método (OXXO o transferencia).</li>" +
      "<li>Si el problema sigue, escríbenos por WhatsApp y te ayudamos a terminar tu compra.</li>";
    const otro = $("[data-g-otro]");
    otro.textContent = "Intentar de nuevo";
    if (pedido && pedido.productoId) otro.href = pedido.productoId + ".html";
  }

  if (pedido && pedido.id && (aprobado || enEspera)) {
    const p = $("[data-g-pedido]");
    p.textContent = "Número de pedido: " + pedido.id;
    p.hidden = false;
  }

  /* Purchase: solo con pago aprobado y una sola vez por pago (recargar la página no lo repite) */
  if (aprobado && pagoId) {
    const registrados = leer("hc_compras_registradas_v1") || [];
    if (!registrados.includes(pagoId)) {
      const valor = pedido && Number(pedido.valor) > 0 ? Number(pedido.valor) : undefined;
      const datos = { currency: "MXN", content_type: "product" };
      if (valor) datos.value = valor;
      if (pedido && pedido.productoId) datos.content_ids = [pedido.productoId];
      if (pedido && pedido.producto) datos.content_name = pedido.producto;
      try { if (typeof window.fbq === "function") window.fbq("track", "Purchase", datos, { eventID: "mp-" + pagoId }); } catch (e) { /* nada */ }
      try {
        if (typeof window.gtag === "function") window.gtag("event", "purchase", { transaction_id: pagoId, currency: "MXN", value: valor, items: pedido ? [{ item_id: pedido.productoId, item_name: pedido.producto }] : [] });
      } catch (e) { /* nada */ }
      registrados.push(pagoId);
      escribir("hc_compras_registradas_v1", registrados.slice(-20));
    }
  }

  /* Que Apps Script revise el pago con Mercado Pago y mande el correo de gracias */
  if (pagoId && (aprobado || enEspera)) {
    const mandar = (datos) => {
      const url = datos && datos.sitio && datos.sitio.pedidosUrl;
      if (!url) return;
      fetch(url, { method: "POST", keepalive: true, headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ accion: "verificar", payment_id: pagoId }) }).catch(() => {});
    };
    if (window.HC && HC.listo) HC.listo.then(mandar).catch(() => {});
  }

  if (aprobado && pedido) { try { localStorage.removeItem("hc_pedido_pendiente_v1"); } catch (e) { /* nada */ } }
})();
