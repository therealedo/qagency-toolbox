/* Q Agency Toolbox: la vista Cotizar.

   El agente llena el formulario; cada cambio vuelve a armar la cotización
   con js/quote.js (las mismas funciones que prueban los tests) y muestra las
   dos páginas, la lista de revisión y el email. «Exportar PDF» imprime solo
   las páginas en hojas carta sin márgenes: en la ventana de imprimir se
   elige «Guardar como PDF».

   Los datos del cliente viven solo en la memoria de esta página: no se
   guardan en ningún lado. */
(function (root) {
  "use strict";

  var Q = root.QA.quote, C = root.QA.config, U = root.QA.util;
  var host = { toast: function () {}, copyText: function () {}, flashButton: function () {}, agente: function () { return ""; } };
  var q = null, built = false, timer = 0, dirty = false;

  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) { n.className = cls; }
    if (text != null) { n.textContent = text; }
    return n;
  }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* ---------------------------------------------------------- el estado */

  function getPath(path) {
    return path.split(".").reduce(function (o, k) { return o == null ? undefined : o[k]; }, q);
  }
  function setPath(path, value) {
    var keys = path.split("."), o = q;
    keys.slice(0, -1).forEach(function (k, i) {
      if (o[k] == null) { o[k] = /^\d+$/.test(keys[i + 1]) ? [] : {}; }
      o = o[k];
    });
    o[keys[keys.length - 1]] = value;
  }

  /* Cambiar los productos conserva lo escrito de los que siguen */
  function setProducts(ids) {
    var fresh = Q.blankInput(ids);
    q.productos = fresh.productos;
    q.opciones.forEach(function (o) {
      o.componentes = q.productos.map(function (id) {
        return (o.componentes || []).filter(function (c) { return c.producto === id; })[0] || { producto: id, plan: "", prima: "" };
      });
    });
    q.filas = fresh.filas;
    var custom = (q.avisos || []).filter(function (a) { return /^custom/.test(a.k || ""); });
    q.avisos = fresh.avisos.concat(custom);
    q.duo = {};
  }

  /* ------------------------------------------------------- el formulario */

  function field(label, path, opts) {
    opts = opts || {};
    var w = el("label", "mini" + (opts.wide ? " qt-wide" : ""));
    w.appendChild(el("span", null, label));
    var input;
    if (opts.area) { input = el("textarea"); input.rows = opts.rows || 2; }
    else if (opts.options) {
      input = el("select");
      opts.options.forEach(function (o) { var op = el("option", null, o[1]); op.value = o[0]; input.appendChild(op); });
    } else { input = el("input"); input.type = "text"; }
    if (opts.money) { input.inputMode = "decimal"; }
    if (opts.placeholder) { input.placeholder = opts.placeholder; }
    input.dataset.path = path;
    var v = getPath(path);
    input.value = v == null ? "" : String(v);
    if (opts.hint) { w.appendChild(input); w.appendChild(el("span", "qt-hint", opts.hint)); return w; }
    w.appendChild(input);
    return w;
  }
  function check(label, path, cls) {
    var w = el("label", cls || null);
    var input = el("input"); input.type = "checkbox"; input.dataset.path = path; input.checked = !!getPath(path);
    w.appendChild(input); w.appendChild(document.createTextNode(" " + label));
    return w;
  }
  function button(text, act, cls, title) {
    var b = el("button", cls || "btn small", text);
    b.type = "button"; b.dataset.act = act;
    if (title) { b.title = title; b.setAttribute("aria-label", title); }
    return b;
  }
  function card(title, intro) {
    var c = el("section", "card");
    c.appendChild(el("h3", null, title));
    if (intro) { c.appendChild(el("p", "qt-hint", intro)); }
    return c;
  }

  function renderForm() {
    var form = $("qtForm");
    var scroll = window.scrollY;
    form.textContent = "";
    var defs = Q.productDefs(q.productos);
    var model = Q.buildQuote(q);

    /* cliente */
    var c1 = card("Cliente", "En la presentación van la edad y el ZIP, nunca la fecha de nacimiento.");
    var g1 = el("div", "qt-grid");
    g1.appendChild(field("Nombre (para el email)", "cliente.nombre"));
    g1.appendChild(field("Edad", "cliente.edad"));
    g1.appendChild(field("ZIP", "cliente.zip"));
    g1.appendChild(field("Fecha de la cotización", "fecha", { placeholder: "MM/DD/AAAA" }));
    g1.appendChild(field("Año del plan", "anio"));
    g1.appendChild(field("Qué necesita el cliente", "cliente.necesidad", { wide: true, area: true, placeholder: "Una protección económica para lo grande y su chequeo anual" }));
    c1.appendChild(g1);
    form.appendChild(c1);

    /* productos */
    var c2 = card("Productos", "Hasta " + Q.MAX_PRODUCTS + ", para combinarlos (por ejemplo Short term + HPG, o dental + visión).");
    var pl = el("div", "qt-products");
    C.QUOTE_PRODUCTS.forEach(function (p) {
      var on = q.productos.indexOf(p.id) >= 0;
      var w = el("label", on ? "on" : null);
      var input = el("input"); input.type = "checkbox"; input.checked = on; input.dataset.product = p.id;
      input.disabled = !on && q.productos.length >= Q.MAX_PRODUCTS;
      w.appendChild(input); w.appendChild(document.createTextNode(p.nombre));
      pl.appendChild(w);
    });
    c2.appendChild(pl);
    form.appendChild(c2);
    if (!defs.length) { renderSide(); return; }

    /* portada */
    var c3 = card("Portada");
    var g3 = el("div", "qt-grid");
    g3.appendChild(field("Título del encabezado", "titulo", { wide: true, placeholder: model.cabeza.titulo }));
    g3.appendChild(field("Titular", "hero.titulo", { wide: true, placeholder: model.hero ? model.hero.titulo : "" }));
    g3.appendChild(field("Texto bajo el titular", "hero.texto", { wide: true, area: true, placeholder: "Para quién es y qué resuelve, en una o dos líneas" }));
    c3.appendChild(g3);
    form.appendChild(c3);

    /* filas de beneficios: las mismas etiquetas en todas las opciones */
    var c4 = card("Opciones", "De 1 a 3. Una es la preferida. El total mensual suma las primas y los cargos mensuales; los cargos únicos van aparte.");
    c4.appendChild(el("h4", null, "Beneficios que compara cada tarjeta (3 o 4)"));
    q.filas.forEach(function (f, j) {
      var r = el("div", "qt-row");
      r.style.gridTemplateColumns = "1fr 28px";
      r.appendChild(field("Fila " + (j + 1), "filas." + j + ".l"));
      r.appendChild(button("✕", "delRow:" + j, "icon-btn tiny", "Quitar la fila"));
      c4.appendChild(r);
    });
    var addRow = el("div", "qt-actions qt-add");
    var sel = el("select"); sel.id = "qtRowPick"; sel.setAttribute("aria-label", "Fila para agregar");
    var o0 = el("option", null, "Agregar fila…"); o0.value = ""; sel.appendChild(o0);
    defs.forEach(function (p) {
      p.filas.forEach(function (f) {
        if (q.filas.some(function (x) { return x.k === f.k; })) { return; }
        var o = el("option", null, f.l + " (" + p.label + ")"); o.value = f.k; sel.appendChild(o);
      });
    });
    var oc = el("option", null, "Otra (escribo la etiqueta)"); oc.value = "custom"; sel.appendChild(oc);
    addRow.appendChild(sel);
    c4.appendChild(addRow);

    q.opciones.forEach(function (o, i) {
      var box = el("div", "qt-option" + (o.preferida ? " pref" : ""));
      var head = el("div", "qt-option-head");
      head.appendChild(el("strong", null, "Opción " + (i + 1)));
      var radio = el("label");
      var r = el("input"); r.type = "radio"; r.name = "qtPref"; r.checked = !!o.preferida; r.dataset.act = "pref:" + i;
      radio.appendChild(r); radio.appendChild(document.createTextNode(" Preferida"));
      head.appendChild(radio);
      if (q.opciones.length > 1) { head.appendChild(button("Quitar", "delOption:" + i, "link-btn")); }
      box.appendChild(head);
      var g = el("div", "qt-grid");
      g.appendChild(field("Nivel", "opciones." + i + ".nivel", { placeholder: Q.LEVELS[i] || "" }));
      g.appendChild(field("Título de la tarjeta", "opciones." + i + ".nombre", { placeholder: "Balance ideal" }));
      box.appendChild(g);
      defs.forEach(function (p, k) {
        var row = el("div", "qt-row");
        row.style.gridTemplateColumns = "1fr 110px";
        row.appendChild(field(p.label + ": plan", "opciones." + i + ".componentes." + k + ".plan"));
        row.appendChild(field("Prima al mes", "opciones." + i + ".componentes." + k + ".prima", { money: true, placeholder: "0.00" }));
        box.appendChild(row);
      });
      [["cargosMensuales", "Cargos mensuales obligatorios (membresías)"], ["cargosUnicos", "Cargos únicos (solicitud, activación)"]].forEach(function (pair) {
        box.appendChild(el("h4", null, pair[1]));
        (o[pair[0]] || []).forEach(function (f, j) {
          var row = el("div", "qt-row");
          row.appendChild(field("Nombre", "opciones." + i + "." + pair[0] + "." + j + ".nombre", { placeholder: pair[0] === "cargosUnicos" ? "solicitud" : "membresía" }));
          row.appendChild(field("Monto", "opciones." + i + "." + pair[0] + "." + j + ".monto", { money: true }));
          row.appendChild(button("✕", "delFee:" + i + ":" + pair[0] + ":" + j, "icon-btn tiny", "Quitar el cargo"));
          box.appendChild(row);
        });
        box.appendChild(button("+ Cargo", "addFee:" + i + ":" + pair[0], "link-btn qt-add"));
      });
      if (q.filas.length) {
        box.appendChild(el("h4", null, "Beneficios"));
        var gb = el("div", "qt-grid");
        q.filas.forEach(function (f) {
          var calc = f.k === "parteMaxima";
          gb.appendChild(field(f.l || "Fila", "opciones." + i + ".valores." + f.k, { placeholder: calc ? "se calcula" : "" }));
        });
        if (q.filas.some(function (f) { return f.k === "parteMaxima"; })) {
          gb.appendChild(field("Coaseguro máximo", "opciones." + i + ".coaseguroMax", { money: true, hint: "Parte máxima = deducible + coaseguro máximo, en la red." }));
        }
        box.appendChild(gb);
      }
      box.appendChild(el("p", "qt-total", "")).id = "qtTotal" + i;
      c4.appendChild(box);
    });
    if (q.opciones.length < Q.MAX_OPTIONS) { c4.appendChild(button("+ Opción", "addOption", "btn small qt-add")); }
    form.appendChild(c4);

    /* cómo funciona */
    var c5 = card("Cómo funciona", "Se puede usar {deducible}, {parteMaxima}… para poner el valor de la opción preferida.");
    (model.duo ? model.duo.bloques : []).forEach(function (b, j) {
      var key = model.combo ? b.producto : (j ? "paga" : "cubre");
      var g = el("div", "qt-grid");
      var p = Q.productDefs([b.producto])[0];
      var def = model.combo ? p.duo : p[key];
      g.appendChild(field("Título", "duo." + key + ".titulo", { wide: true, placeholder: def.titulo }));
      g.appendChild(field("Texto", "duo." + key + ".texto", { wide: true, area: true, placeholder: def.texto }));
      c5.appendChild(g);
    });
    form.appendChild(c5);

    /* alternativas */
    var c6 = card("Lo que tiene o compara hoy", "Solo alternativas reales con precio. Sin ninguna, la comparación de costos no sale.");
    (q.alternativas || []).forEach(function (a, j) {
      var g = el("div", "qt-grid qt-option");
      g.appendChild(field("Nombre", "alternativas." + j + ".nombre", { placeholder: "Plan de su trabajo" }));
      g.appendChild(field("En la frase", "alternativas." + j + ".frase", { placeholder: "el plan de su trabajo" }));
      g.appendChild(field("Costo", "alternativas." + j + ".costo", { money: true }));
      g.appendChild(field("Frecuencia", "alternativas." + j + ".frecuencia", { options: [["mensual", "Al mes"], ["cada_dos_semanas", "Cada dos semanas (biweekly)"], ["quincenal", "Quincenal (2 veces al mes)"]] }));
      var row = el("div", "qt-actions qt-wide");
      row.appendChild(check("Precio «desde»", "alternativas." + j + ".desde"));
      var hint = el("span", "qt-hint"); hint.id = "qtAlt" + j; row.appendChild(hint);
      row.appendChild(button("Quitar", "delAlt:" + j, "link-btn"));
      g.appendChild(row);
      c6.appendChild(g);
    });
    c6.appendChild(button("+ Alternativa", "addAlt", "btn small qt-add"));
    form.appendChild(c6);

    /* razones */
    var c7 = card("Por qué la preferimos", "Exactamente 3 razones cortas.");
    q.razones.forEach(function (r, j) {
      var g = el("div", "qt-grid");
      g.appendChild(field("Razón " + (j + 1), "razones." + j + ".titulo", { wide: true }));
      g.appendChild(field("Texto", "razones." + j + ".texto", { wide: true, area: true }));
      c7.appendChild(g);
    });
    form.appendChild(c7);

    /* bueno saber */
    var c8 = card("Bueno saber", "Los que más afectan la decisión, 4 idealmente. Los del producto no pueden faltar: ajuste el texto con el folleto del plan y el estado.");
    var required = Q.requiredWarnings(q.productos).map(function (a) { return a.k; });
    q.avisos.forEach(function (a, j) {
      var box = el("div", "qt-option");
      var head = el("div", "qt-option-head");
      head.appendChild(check("Incluir", "avisos." + j + ".incluir"));
      head.appendChild(el("strong", null, required.indexOf(a.k) >= 0 ? "Del producto" : "Agregado"));
      if (/^custom/.test(a.k || "")) { head.appendChild(button("Quitar", "delAviso:" + j, "link-btn")); }
      box.appendChild(head);
      var g = el("div", "qt-grid");
      g.appendChild(field("Título", "avisos." + j + ".titulo", { wide: true }));
      g.appendChild(field("Texto", "avisos." + j + ".texto", { wide: true, area: true }));
      box.appendChild(g);
      c8.appendChild(box);
    });
    c8.appendChild(button("+ Aviso", "addAviso", "btn small qt-add"));
    form.appendChild(c8);

    /* pie y email */
    var c9 = card("Aseguradora, notas y email");
    var g9 = el("div", "qt-grid");
    g9.appendChild(field("Aseguradora (texto legal)", "aseguradora", { wide: true, placeholder: "Golden Rule Insurance Company, una compañía de UnitedHealthcare" }));
    g9.appendChild(field("Nota bajo las opciones (opcional)", "notaOpciones", { wide: true, area: true }));
    var adj = field("Adjuntos del email (uno por línea)", "adjuntosTexto", { wide: true, area: true, rows: 3 });
    adj.querySelector("textarea").value = (q.adjuntos || []).join("\n");
    g9.appendChild(adj);
    g9.appendChild(field("Próximo paso (email)", "proximoPaso", { wide: true, placeholder: "respóndame este correo o llámeme al " + C.QUOTE_CONTACT.tel + " y preparamos su solicitud" }));
    c9.appendChild(g9);
    form.appendChild(c9);

    window.scrollTo(0, scroll);
    renderSide();
  }

  /* ----------------------------------------- revisión, vista previa, email */

  function renderSide() {
    var model = Q.buildQuote(q);
    var mail = Q.quoteEmail(model, { agente: host.agente() });
    /* totales de cada opción y equivalentes mensuales */
    model.opciones.forEach(function (o, i) {
      var t = $("qtTotal" + i);
      if (!t) { return; }
      t.textContent = "";
      t.appendChild(document.createTextNode("Total mensual: "));
      t.appendChild(el("b", null, o.totalTexto));
      if (o.unico) { t.appendChild(document.createTextNode(" · cargos únicos aparte: " + Q.moneyShort(o.unico))); }
    });
    (q.alternativas || []).forEach(function (a, j) {
      var h = $("qtAlt" + j);
      if (!h) { return; }
      var m = Q.toMonthly(a.costo, a.frecuencia);
      h.textContent = m !== null && a.frecuencia && a.frecuencia !== "mensual" ? "= " + Q.money(m) + " al mes" : "";
    });

    var list = $("qtCheck");
    list.textContent = "";
    if (!model.revision.length) { list.appendChild(el("li", "ok", "Todo listo. Revise las dos páginas antes de exportar.")); }
    model.revision.forEach(function (r) { list.appendChild(el("li", r.nivel === "error" ? "error" : null, r.texto)); });
    $("qtExport").disabled = model.bloqueos > 0 || !model.productos.length;
    $("qtExport").title = model.bloqueos ? "Corrija lo marcado en la revisión para exportar." : "";

    var html = model.productos.length ? Q.quoteHtml(model) : "";
    $("qtScale").innerHTML = html;
    $("qtSubject").value = mail.asunto;
    $("qtBody").value = mail.cuerpo;
    fit();
    if (document.fonts && document.fonts.ready) { document.fonts.ready.then(fit); }
  }

  /* Cada página debe caber en una hoja carta: si se pasa, se achica (la
     misma función ajustar() de la cotización aprobada). Después, la vista
     previa entera se achica al ancho del panel. */
  function fitPages(box) {
    var zooms = [];
    Array.prototype.forEach.call(box.querySelectorAll(".qt-page"), function (p) {
      p.style.zoom = ""; p.style.width = ""; p.style.minHeight = "";
      var alto = p.offsetHeight, z = "";
      if (alto > 1050) {
        z = 1046 / alto;
        p.style.zoom = z; p.style.width = (816 / z) + "px"; p.style.minHeight = (1046 / z) + "px";
      }
      zooms.push(z);
    });
    return zooms;
  }
  function fit() {
    var frame = $("qtFrame"), scale = $("qtScale");
    if (!frame.clientWidth) { return; }
    fitPages(scale);
    var s = Math.min(1, (frame.clientWidth - 24) / 816);
    scale.style.width = "816px";
    scale.style.transform = "scale(" + s + ")";
    $("qtScaleBox").style.height = Math.ceil(scale.offsetHeight * s) + "px";
  }

  function schedule() {
    dirty = true;
    clearTimeout(timer);
    timer = setTimeout(renderSide, 120);
  }

  function exportPdf() {
    var model = Q.buildQuote(q);
    if (model.bloqueos) { host.toast("Corrija lo marcado en la revisión antes de exportar."); return; }
    var box = $("printQuote"), title = document.title;
    box.innerHTML = Q.quoteHtml(model);
    /* el mismo ajuste que la vista previa: se mide allí, a tamaño real */
    var zooms = fitPages($("qtScale"));
    Array.prototype.forEach.call(box.querySelectorAll(".qt-page"), function (p, i) {
      var z = zooms[i];
      if (z) { p.style.zoom = z; p.style.width = (816 / z) + "px"; p.style.minHeight = (1046 / z) + "px"; }
    });
    document.title = model.archivo;
    document.body.classList.add("printing-quote");
    var done = function () {
      document.title = title;
      document.body.classList.remove("printing-quote");
      box.textContent = "";
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    (document.fonts && document.fonts.ready ? document.fonts.ready : Promise.resolve()).then(function () { window.print(); });
  }

  /* ------------------------------------------------------------- eventos */

  function act(name, btn) {
    var p = name.split(":"), i = +p[1];
    if (p[0] === "pref") { q.opciones.forEach(function (o, j) { o.preferida = j === i; }); }
    else if (p[0] === "addOption") {
      var base = clone(q.opciones[q.opciones.length - 1] || Q.blankInput(q.productos).opciones[0]);
      base.preferida = false; base.nivel = Q.LEVELS[q.opciones.length] || ""; base.nombre = base.nivel;
      q.opciones.push(base);
    } else if (p[0] === "delOption") {
      var wasPref = q.opciones[i].preferida;
      q.opciones.splice(i, 1);
      if (wasPref && q.opciones.length) { q.opciones[Math.min(i, q.opciones.length - 1)].preferida = true; }
    } else if (p[0] === "addFee") { (q.opciones[i][p[2]] = q.opciones[i][p[2]] || []).push({ nombre: "", monto: "" }); }
    else if (p[0] === "delFee") { q.opciones[i][p[2]].splice(+p[3], 1); }
    else if (p[0] === "addAlt") { q.alternativas.push({ nombre: "", frase: "", costo: "", frecuencia: "mensual", desde: false }); }
    else if (p[0] === "delAlt") { q.alternativas.splice(i, 1); }
    else if (p[0] === "addAviso") { q.avisos.push({ k: "custom" + Date.now(), titulo: "", texto: "", incluir: true }); }
    else if (p[0] === "delAviso") { q.avisos.splice(i, 1); }
    else if (p[0] === "delRow") { q.filas.splice(i, 1); }
    else if (p[0] === "example") {
      if (dirty && !window.confirm("Se reemplaza lo escrito por la cotización de ejemplo. ¿Seguir?")) { return; }
      q = Q.exampleInput(); dirty = false;
    } else if (p[0] === "reset") {
      if (dirty && !window.confirm("Se borra todo lo escrito en la cotización. ¿Seguir?")) { return; }
      q = Q.blankInput([]); dirty = false;
    } else if (p[0] === "export") { exportPdf(); return; }
    else if (p[0] === "copySubject" || p[0] === "copyBody") {
      var text = $(p[0] === "copySubject" ? "qtSubject" : "qtBody").value;
      host.copyText(text, function () { host.flashButton(btn); });
      return;
    }
    if (p[0] !== "example" && p[0] !== "reset") { dirty = true; }
    renderForm();
  }

  function bind() {
    var view = $("view-cotizar");
    view.addEventListener("input", function (e) {
      var t = e.target;
      if (t.dataset.path === "adjuntosTexto") { q.adjuntos = t.value.split("\n").map(U.collapse).filter(Boolean); schedule(); return; }
      if (!t.dataset.path || t.type === "checkbox") { return; }
      setPath(t.dataset.path, t.value);
      /* una etiqueta de fila cambia también los campos de las opciones */
      if (/^filas\.\d+\.l$/.test(t.dataset.path)) { clearTimeout(timer); timer = setTimeout(renderForm, 400); dirty = true; return; }
      schedule();
    });
    view.addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset.product) {
        var ids = q.productos.filter(function (id) { return id !== t.dataset.product; });
        if (t.checked) { ids.push(t.dataset.product); }
        /* en el orden de la configuración: el producto principal primero */
        ids = C.QUOTE_PRODUCTS.map(function (p) { return p.id; }).filter(function (id) { return ids.indexOf(id) >= 0; });
        if (!q.opciones.length) { q.opciones = Q.blankInput(ids).opciones; }
        setProducts(ids); dirty = true; renderForm(); return;
      }
      if (t.id === "qtRowPick" && t.value) {
        var k = t.value === "custom" ? "custom" + Date.now() : t.value;
        var def = null;
        C.QUOTE_PRODUCTS.forEach(function (p) { p.filas.forEach(function (f) { if (f.k === k && !def) { def = f; } }); });
        q.filas.push({ k: k, l: def ? def.l : "" });
        dirty = true; renderForm(); return;
      }
      if (t.dataset.act) { act(t.dataset.act, t); return; }
      if (t.dataset.path && t.type === "checkbox") { setPath(t.dataset.path, t.checked); schedule(); return; }
      if (t.tagName === "SELECT" && t.dataset.path) { setPath(t.dataset.path, t.value); schedule(); }
    });
    view.addEventListener("click", function (e) {
      var b = e.target.closest("button[data-act]");
      if (b) { act(b.dataset.act, b); }
    });
    window.addEventListener("resize", function () { if (!$("view-cotizar").hidden) { fit(); } });
  }

  function init(h) {
    Object.keys(h || {}).forEach(function (k) { host[k] = h[k]; });
    q = Q.blankInput([]);
  }
  function show() {
    if (!built) { bind(); built = true; renderForm(); return; }
    renderSide();
  }
  function hasData() { return dirty; }

  root.QA.quoteView = { init: init, show: show, hasData: hasData };
})(window);
