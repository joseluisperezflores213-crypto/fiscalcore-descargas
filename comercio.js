(() => {
  const plans = {
    prueba: { name: "Prueba gratuita · 3 meses", price: "$0 MXN" },
    mensual: { name: "Licencia mensual · 1 mes", price: "$41.67 MXN" },
    trimestral: { name: "Licencia trimestral · 3 meses", price: "$125 MXN" },
    semestral: { name: "Licencia semestral · 6 meses", price: "$250 MXN" },
    anual: { name: "Licencia anual · 1 año", price: "$500 MXN" },
  };
  const buttons = [...document.querySelectorAll("button[data-plan]")];
  const availability = document.getElementById("commerce-availability");
  const panel = document.getElementById("commerce-panel");
  const form = document.getElementById("commerce-form");
  const emailInput = document.getElementById("commerce-email");
  const submitButton = document.getElementById("commerce-submit");
  const verificationForm = document.getElementById("trial-confirm-form");
  const codeInput = document.getElementById("trial-code");
  const message = document.getElementById("commerce-message");
  const results = document.getElementById("commerce-results");
  const resultsList = document.getElementById("commerce-results-list");
  const storageKey = "fiscalcore.comercio.sesion.v1";
  const requestedPlan = new URLSearchParams(window.location.search).get("plan");
  const recognizedPlan = plan => Object.hasOwn(plans, plan);

  let selectedPlan = null;
  let trialEmail = null;
  let checkoutAttempt = null;
  let state = { orders: [], trials: [] };
  const checkingOrders = new Set();
  const orderMessages = new Map();

  function configuredService() {
    try {
      const url = new URL(window.FISCALCORE_COMERCIO_URL);
      const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
      if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
      if (url.username || url.password || url.search || url.hash) return null;
      return url.href.replace(/\/$/, "");
    } catch {
      return null;
    }
  }

  const service = configuredService();

  function indicatePlan(plan) {
    buttons.forEach(button => {
      const chosen = button.dataset.plan === plan;
      button.setAttribute("aria-pressed", String(chosen));
      button.closest("[data-plan-card]").classList.toggle("is-selected", chosen);
    });
  }

  if (!service) {
    if (recognizedPlan(requestedPlan)) {
      indicatePlan(requestedPlan);
      availability.textContent = `${plans[requestedPlan].name} · ${plans[requestedPlan].price}. Este plan aún no está disponible para activación o compra.`;
    }
    return;
  }

  function saveState() {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  }

  try {
    const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
    if (saved && Array.isArray(saved.orders) && Array.isArray(saved.trials)) state = saved;
    if (!saveState()) throw new Error("No se puede guardar la sesión");
  } catch {
    availability.textContent = "Tu navegador no permite conservar la sesión de compra. Habilita el almacenamiento de sesión para continuar.";
    return;
  }

  availability.textContent = "Selecciona un plan y continúa con tu correo para obtener tu código de licencia.";
  buttons.forEach(button => { button.disabled = false; });

  function setMessage(element, text = "", error = false) {
    element.textContent = text;
    element.dataset.error = String(error);
  }

  function selectPlan(plan, focusEmail = false) {
    if (!recognizedPlan(plan)) return;
    if (selectedPlan !== plan) checkoutAttempt = null;
    selectedPlan = plan;
    indicatePlan(plan);
    panel.hidden = false;
    document.getElementById("commerce-title").textContent = plans[plan].name;
    const description = plan === "prueba"
      ? "Te enviaremos un código de verificación para activar el acceso de 3 meses."
      : `${plans[plan].price} · Se abrirá la página de pago. Tu código estará disponible aquí después de que se acredite.`;
    document.getElementById("commerce-description").textContent = description;
    submitButton.textContent = plan === "prueba" ? "Enviar código de verificación" : "Continuar al pago";
    trialEmail = null;
    verificationForm.hidden = true;
    emailInput.readOnly = false;
    codeInput.value = "";
    setMessage(message);
    if (focusEmail) {
      panel.scrollIntoView({ block: "nearest" });
      emailInput.focus({ preventScroll: true });
    }
  }

  function lockForm(locked) {
    buttons.forEach(button => { button.disabled = locked; });
    [...form.elements, ...verificationForm.elements].forEach(element => { element.disabled = locked; });
  }

  async function request(path, body, extraHeaders = {}) {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    let response;
    let data;
    try {
      response = await fetch(service + path, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json", ...extraHeaders },
        body: JSON.stringify(body),
        credentials: "omit",
        cache: "no-store",
        signal: controller.signal,
      });
      data = await response.json();
    } catch {
      throw new Error("No pudimos conectar con el servicio. Vuelve a intentarlo.");
    } finally {
      window.clearTimeout(timeout);
    }
    if (!response.ok) {
      const detail = data?.mensaje || data?.error;
      throw new Error(typeof detail === "string" ? detail : "No se pudo completar la solicitud. Vuelve a intentarlo.");
    }
    if (!data || typeof data !== "object") throw new Error("El servicio devolvió una respuesta inesperada.");
    return data;
  }

  function checkoutUrl(value) {
    try {
      const url = new URL(value);
      if (url.protocol === "https:" && url.hostname === "www.mercadopago.com.mx" && !url.username && !url.password && !url.port) return url.href;
    } catch {
      return null;
    }
    return null;
  }

  async function startCheckout(plan, email) {
    if (!checkoutAttempt || checkoutAttempt.plan !== plan || checkoutAttempt.email !== email) {
      checkoutAttempt = { plan, email, key: window.crypto?.randomUUID?.() };
    }
    const headers = checkoutAttempt.key ? { "X-Idempotency-Key": checkoutAttempt.key } : {};
    const data = await request("/api/checkout", { plan, correo: email }, headers);
    const orderId = typeof data.orden === "number" ? String(data.orden) : data.orden;
    const url = checkoutUrl(data.checkout_url);
    if (typeof orderId !== "string" || !orderId || typeof data.token !== "string" || !data.token || !url) {
      throw new Error("El servicio no pudo preparar el pago. Intenta de nuevo.");
    }
    const existing = state.orders.find(order => order.orden === orderId);
    if (!existing) state.orders.push({ orden: orderId, token: data.token, checkout_url: url, plan, estado: "pendiente" });
    if (!saveState()) throw new Error("No pudimos guardar tu pedido en esta pestaña. Habilita el almacenamiento antes de pagar.");
    checkoutAttempt = null;
    renderResults();
    window.location.hash = "planes";
    window.location.assign(url);
  }

  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!selectedPlan || !form.reportValidity()) return;
    const plan = selectedPlan;
    const email = emailInput.value.trim();
    lockForm(true);
    setMessage(message, plan === "prueba" ? "Enviando código a tu correo…" : "Preparando la página de pago…");
    try {
      if (plan === "prueba") {
        const data = await request("/api/prueba", { correo: email });
        trialEmail = email;
        verificationForm.hidden = false;
        emailInput.readOnly = true;
        submitButton.textContent = "Reenviar código";
        setMessage(message, typeof data.mensaje === "string" ? data.mensaje : "Revisa tu correo e introduce el código de verificación.");
      } else {
        await startCheckout(plan, email);
      }
    } catch (error) {
      setMessage(message, error.message, true);
    } finally {
      lockForm(false);
    }
    if (trialEmail) codeInput.focus();
  });

  document.getElementById("trial-change-email").addEventListener("click", () => {
    selectPlan("prueba", true);
  });

  verificationForm.addEventListener("submit", async event => {
    event.preventDefault();
    if (!trialEmail || !verificationForm.reportValidity()) return;
    const code = codeInput.value.trim();
    lockForm(true);
    setMessage(message, "Verificando tu correo…");
    try {
      const data = await request("/api/prueba/confirmar", { correo: trialEmail, codigo: code });
      if (typeof data.licencia !== "string" || !data.licencia) throw new Error("El código de licencia aún no está disponible. Intenta de nuevo.");
      if (!state.trials.some(trial => trial.licencia === data.licencia)) state.trials.push({ licencia: data.licencia, vence: data.vence });
      const stored = saveState();
      selectPlan("prueba");
      renderResults();
      const successMessage = data.mensaje || "Tu prueba está lista. Copia el código que aparece debajo.";
      setMessage(message, stored ? successMessage : `${successMessage} Copia el código ahora porque el navegador no pudo guardarlo.`);
      results.scrollIntoView({ block: "nearest" });
    } catch (error) {
      setMessage(message, error.message, true);
    } finally {
      lockForm(false);
    }
  });

  function formatExpiry(value) {
    if (typeof value !== "string" || !value) return "";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat("es-MX", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(date);
  }

  function makeButton(label, action) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-outline";
    button.textContent = label;
    button.addEventListener("click", action);
    return button;
  }

  function resultCard(title, status) {
    const card = document.createElement("article");
    card.className = "commerce-result";
    const heading = document.createElement("h4");
    heading.textContent = title;
    const detail = document.createElement("p");
    detail.className = "order-status";
    detail.textContent = status;
    const actions = document.createElement("div");
    actions.className = "order-actions";
    const notice = document.createElement("p");
    notice.className = "order-message";
    notice.setAttribute("role", "status");
    card.append(heading, detail, actions, notice);
    resultsList.append(card);
    return { card, actions, notice };
  }

  function appendLicense(result, license) {
    const code = document.createElement("textarea");
    code.className = "license-code";
    code.readOnly = true;
    code.value = license;
    code.setAttribute("aria-label", "Código de licencia");
    result.card.insertBefore(code, result.actions);
    result.actions.append(makeButton("Copiar código", async () => {
      try {
        await navigator.clipboard.writeText(license);
        setMessage(result.notice, "Código copiado.");
      } catch {
        code.focus();
        code.select();
        setMessage(result.notice, "Seleccionamos el código. Pulsa copiar en tu dispositivo.");
      }
    }));
  }

  async function checkOrder(order) {
    if (checkingOrders.has(order.orden)) return;
    checkingOrders.add(order.orden);
    orderMessages.set(order.orden, { text: "Consultando pago…" });
    renderResults();
    try {
      const data = await request("/api/estado", { orden: order.orden, token: order.token });
      if (!["pendiente", "acreditado", "rechazado"].includes(data.estado)) throw new Error("El servicio devolvió un estado de pago desconocido.");
      order.estado = data.estado;
      if (data.estado === "acreditado" && typeof data.licencia === "string" && data.licencia) {
        order.licencia = data.licencia;
        order.vence = data.vence;
      }
      if (!saveState()) orderMessages.set(order.orden, { text: "El navegador no pudo guardar el resultado. Copia tu código antes de salir.", error: true });
      else orderMessages.delete(order.orden);
    } catch (error) {
      orderMessages.set(order.orden, { text: error.message, error: true });
    } finally {
      checkingOrders.delete(order.orden);
      renderResults();
    }
  }

  function renderResults() {
    resultsList.replaceChildren();
    results.hidden = state.orders.length === 0 && state.trials.length === 0;
    for (const order of [...state.orders].reverse()) {
      const title = recognizedPlan(order.plan) ? plans[order.plan].name : "Licencia FiscalCore";
      let status = "Pago pendiente de confirmación.";
      if (order.estado === "rechazado") status = "El pago fue rechazado. Puedes iniciar un pedido nuevo.";
      if (order.estado === "acreditado") {
        status = order.licencia ? "Pago acreditado." : "Pago acreditado. Código de licencia pendiente.";
        const expiry = formatExpiry(order.vence);
        if (expiry) status += ` Vigencia hasta el ${expiry}.`;
      }
      const result = resultCard(title, status);
      if (order.estado === "acreditado" && order.licencia) {
        appendLicense(result, order.licencia);
      } else {
        const checkButton = makeButton("Consultar estado del pago", () => checkOrder(order));
        checkButton.disabled = checkingOrders.has(order.orden);
        result.actions.append(checkButton);
        const url = checkoutUrl(order.checkout_url);
        if (order.estado === "pendiente" && url) {
          const link = document.createElement("a");
          link.className = "button";
          link.href = url;
          link.textContent = "Abrir página de pago";
          result.actions.append(link);
        }
      }
      const savedMessage = orderMessages.get(order.orden);
      if (savedMessage) setMessage(result.notice, savedMessage.text, savedMessage.error);
    }
    for (const trial of [...state.trials].reverse()) {
      const expiry = formatExpiry(trial.vence);
      const result = resultCard("Prueba gratuita · 3 meses", expiry ? `Vigencia hasta el ${expiry}.` : "Código de prueba disponible.");
      appendLicense(result, trial.licencia);
    }
  }

  buttons.forEach(button => button.addEventListener("click", () => selectPlan(button.dataset.plan, true)));
  if (recognizedPlan(requestedPlan)) selectPlan(requestedPlan);
  renderResults();
  const pendingOrder = [...state.orders].reverse().find(order => !order.licencia && order.estado !== "rechazado");
  if (pendingOrder) checkOrder(pendingOrder);
  // Volver desde el proveedor mediante el historial puede restaurar la página sin recargarla.
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    const order = [...state.orders].reverse().find(item => !item.licencia && item.estado !== "rechazado");
    if (order) checkOrder(order);
  });
})();
