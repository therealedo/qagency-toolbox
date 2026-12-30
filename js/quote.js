/* Q Agency Toolbox: la presentación de una cotización para el cliente (dos
   páginas carta, lista para guardar como PDF) y el email que la acompaña.

   Todo es código, sin inteligencia artificial: el agente llena el formulario
   y estas funciones, sin DOM, arman el resultado:

     buildQuote(input)   calcula y decide qué módulos van -> modelo
     quoteHtml(model)    el modelo en HTML, con el estilo fijo (css/quote.css)
     quoteEmail(model)   el asunto y el cuerpo del email, con los mismos precios

   Los productos (filas, avisos, íconos, textos) están en config.js
   (QUOTE_PRODUCTS): agregar uno no cambia este archivo. Un módulo que no
   aplica se quita; no se rellena. */
(function (root) {
  "use strict";

  var C = (root.QA && root.QA.config) || require("./config.js");
  var U = (root.QA && root.QA.util) || require("./util.js");

  var MAX_OPTIONS = 3, MAX_PRODUCTS = 3;
  var LEVELS = ["Económica", "Preferida", "Amplia"];
  var FREQ = { mensual: 1, quincenal: 2, cada_dos_semanas: 26 / 12 };
  var MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

  /* ------------------------------------------------------------ cálculos */

  function round2(n) { return Math.round((n + (n >= 0 ? 1 : -1) * 1e-9) * 100) / 100; }
  function num(v) {
    if (typeof v === "number") { return isFinite(v) ? v : null; }
    return U.moneyNumber(v);
  }
  function sum(list, key) {
    return round2((list || []).reduce(function (a, x) { return a + (num(x && x[key]) || 0); }, 0));
  }

  /* "Cada dos semanas: costo × 26 ÷ 12. Quincenal, dos veces al mes: costo × 2." */
  function toMonthly(cost, freq) {
    var n = num(cost);
    if (n === null) { return null; }
    return round2(n * (FREQ[freq] || 1));
  }
  /* primas + cargos mensuales obligatorios; los cargos únicos van aparte */
  function optionTotal(op) { return round2(sum(op.componentes, "prima") + sum(op.cargosMensuales, "monto")); }
  function oneTimeTotal(op) { return sum(op.cargosUnicos, "monto"); }
  function monthlyDiff(altMonthly, preferredTotal) { return round2(altMonthly - preferredTotal); }
  /* deducible + coaseguro máximo, solo gastos cubiertos en la red */
  function maxOutOfPocket(deductible, coinsuranceMax) {
    var d = num(deductible), c = num(coinsuranceMax);
    return d === null || c === null ? null : round2(d + c);
  }
  /* costo ÷ costo mayor × 80%, siempre desde cero */
  function barWidth(cost, max) { return max > 0 ? Math.round(cost / max * 800) / 10 : 0; }
  /* lo que pagaría una indemnización por una estadía: ingreso + días × diario */
  function hospitalStay(admission, perDay, days) { return round2((num(admission) || 0) + (num(perDay) || 0) * days); }

  /* $382.98 · $15 (sin centavos si es entero) · $383 (redondeado) */
  function money(n) { return U.parseMoney(round2(n).toFixed(2)); }
  function moneyShort(n) { var s = money(n); return /\.00$/.test(s) ? s.slice(0, -3) : s; }
  function moneyWhole(n) { return moneyShort(Math.round(n)); }
  /* un valor de fila: "7500" -> "$7,500"; un texto ("Copago $25") queda igual */
  function cellValue(v) {
    var t = U.collapse(v);
    if (/^\$?\s*\d[\d,]*(\.\d+)?$/.test(t)) { return moneyShort(num(t)); }
    return t;
  }

  /* "12/29/2026" -> "29 de diciembre de 2026" */
  function longDate(mdy) {
    var m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(U.collapse(mdy));
    if (!m || +m[1] < 1 || +m[1] > 12) { return U.collapse(mdy); }
    return +m[2] + " de " + MESES[+m[1] - 1] + " de " + m[3];
  }

  /* ----------------------------------------------------------- productos */

  function productDefs(ids) {
    var seen = {};
    return (ids || []).map(function (id) {
      return C.QUOTE_PRODUCTS.filter(function (p) { return p.id === id; })[0];
    }).filter(function (p) {
      if (!p || seen[p.id]) { return false; }
      seen[p.id] = true;
      return true;
    }).slice(0, MAX_PRODUCTS);
  }

  /* De 3 a 4 filas, repartidas entre los productos en turnos y agrupadas
     por producto: Short term + HPG -> Deducible, Parte máxima, Examen
     anual, Hospital por día. */
  function suggestedRows(ids) {
    var defs = productDefs(ids), picked = [], keys = {};
    for (var turn = 0; picked.length < 4 && turn < 4; turn++) {
      defs.forEach(function (p, i) {
        var f = p.filas[turn];
        if (f && picked.length < 4 && !keys[f.k]) { keys[f.k] = true; picked.push({ f: f, i: i, turn: turn }); }
      });
    }
    picked.sort(function (a, b) { return a.i - b.i || a.turn - b.turn; });
    return picked.map(function (x) { return { k: x.f.k, l: x.f.l }; });
  }

  /* Los avisos que no pueden faltar, sin repetir los que comparten clave */
  function requiredWarnings(ids) {
    var out = [], keys = {};
    productDefs(ids).forEach(function (p) {
      p.avisos.forEach(function (a) {
        if (keys[a.k]) { return; }
        keys[a.k] = true;
        out.push({ k: a.k, titulo: a.titulo, texto: a.texto, producto: p.id });
      });
    });
    return out;
  }

  function rowDef(k) {
    var found = null;
    C.QUOTE_PRODUCTS.forEach(function (p) { p.filas.forEach(function (f) { if (f.k === k && !found) { found = f; } }); });
    return found;
  }

  /* Un formulario en blanco para estos productos, con las 3 opciones */
  function blankInput(ids) {
    var defs = productDefs(ids);
    return {
      cliente: { nombre: "", edad: "", zip: "", necesidad: "" },
      fecha: U.today(), anio: String(new Date().getFullYear() + 1),
      productos: defs.map(function (p) { return p.id; }),
      titulo: "", hero: { titulo: "", texto: "" }, duo: {},
      alternativas: [],
      filas: suggestedRows(ids),
      opciones: LEVELS.map(function (nivel, i) {
        return { nivel: nivel, nombre: i === 1 ? "Balance ideal" : nivel, preferida: i === 1,
          componentes: defs.map(function (p) { return { producto: p.id, plan: "", prima: "" }; }),
          cargosMensuales: [], cargosUnicos: [], valores: {}, coaseguroMax: "" };
      }),
      razones: [{ titulo: "", texto: "" }, { titulo: "", texto: "" }, { titulo: "", texto: "" }],
      avisos: requiredWarnings(ids).map(function (a) { return { k: a.k, titulo: a.titulo, texto: a.texto, incluir: true }; }),
      aseguradora: "", adjuntos: ["La presentación de esta cotización (PDF)"], proximoPaso: "", notaOpciones: ""
    };
  }

  /* Cambiar los productos de una cotización ya empezada, sin perder lo
     escrito: las primas y planes de los productos que siguen, las etiquetas
     y los avisos que el agente cambió o apagó, y los que agregó. */
  function changeProducts(input, ids) {
    var q = JSON.parse(JSON.stringify(input || blankInput([])));
    var fresh = blankInput(ids);
    q.productos = fresh.productos;
    if (!(q.opciones || []).length) { q.opciones = fresh.opciones; }
    q.opciones.forEach(function (o) {
      o.componentes = q.productos.map(function (id) {
        return (o.componentes || []).filter(function (c) { return c.producto === id; })[0] || { producto: id, plan: "", prima: "" };
      });
    });
    var oldRows = q.filas || [];
    q.filas = fresh.filas.map(function (f) {
      return oldRows.filter(function (x) { return x.k === f.k; })[0] || f;
    }).concat(oldRows.filter(function (x) { return /^custom/.test(x.k || ""); }));
    var oldAv = q.avisos || [];
    q.avisos = fresh.avisos.map(function (a) {
      return oldAv.filter(function (x) { return x.k === a.k; })[0] || a;
    }).concat(oldAv.filter(function (x) { return /^custom/.test(x.k || ""); }));
    var duo = q.duo || {};
    q.duo = {};
    q.productos.forEach(function (id) { if (duo[id]) { q.duo[id] = duo[id]; } });
    return q;
  }

  /* -------------------------------------------------------------- modelo */

  function text(v) { return U.collapse(v); }

  function buildQuote(input) {
    input = input || {};
    var cliente = input.cliente || {};
    var defs = productDefs(input.productos);
    var rows = (input.filas || []).filter(function (f) { return f && text(f.l); }).map(function (f) {
      var d = rowDef(f.k);
      return { k: f.k, l: text(f.l), calc: !!(d && d.calc), nota: d && d.nota ? d.nota : "" };
    });
    var revision = [];
    function err(t) { revision.push({ nivel: "error", texto: t }); }
    function warn(t) { revision.push({ nivel: "aviso", texto: t }); }

    if (!defs.length) { err("Elija al menos un producto."); }

    /* opciones: total, componentes en el orden de los productos y filas */
    var rawOps = (input.opciones || []).slice(0, MAX_OPTIONS);
    if ((input.opciones || []).length > MAX_OPTIONS) { err("Son 3 opciones como máximo."); }
    var ops = rawOps.map(function (op, i) {
      var comps = defs.map(function (p) {
        var c = (op.componentes || []).filter(function (x) { return x && x.producto === p.id; })[0] || {};
        var prima = num(c.prima);
        return { producto: p.id, label: p.label, tono: p.tono, plan: text(c.plan), prima: prima, primaTexto: prima === null ? "" : money(prima) };
      });
      var calcOp = { componentes: comps, cargosMensuales: op.cargosMensuales };
      var total = optionTotal(calcOp);
      var valores = op.valores || {};
      var filas = rows.map(function (r) {
        var v = cellValue(valores[r.k]);
        if (!v && r.calc) {
          var mo = maxOutOfPocket(valores.deducible, op.coaseguroMax);
          v = mo === null ? "" : moneyShort(mo);
        }
        return { k: r.k, etiqueta: r.l, valor: v };
      });
      return {
        indice: i, nivel: text(op.nivel) || LEVELS[i] || "Opción " + (i + 1),
        titulo: text(op.nombre) || text(op.nivel) || LEVELS[i] || "Opción " + (i + 1),
        preferida: !!op.preferida, componentes: comps, filas: filas,
        total: total, totalTexto: money(total),
        cargosMensuales: (op.cargosMensuales || []).filter(function (c) { return num(c.monto); }),
        cargosUnicos: (op.cargosUnicos || []).filter(function (c) { return num(c.monto); }),
        unico: oneTimeTotal(op)
      };
    });

    if (!ops.length) { err("Agregue al menos una opción."); }
    var prefs = ops.filter(function (o) { return o.preferida; });
    if (ops.length && !prefs.length) { err("Marque una opción como preferida."); }
    if (prefs.length > 1) { err("Solo una opción puede ser la preferida."); }
    ops.forEach(function (o) {
      o.componentes.forEach(function (c) {
        if (c.prima === null) { err("Falta la prima de " + c.label + " en la opción " + o.titulo + "."); }
        if (!c.plan) { warn("Falta el nombre del plan de " + c.label + " en la opción " + o.titulo + "."); }
      });
      o.filas.forEach(function (f) { if (!f.valor) { warn("Falta «" + f.etiqueta + "» en la opción " + o.titulo + "."); } });
    });
    if (rows.length && (rows.length < 3 || rows.length > 4)) { warn("Cada opción lleva de 3 a 4 filas de beneficios."); }
    var pref = prefs[0] || ops[0] || null;

    /* {clave} en los textos -> el valor de esa fila en la preferida */
    function fill(t, where) {
      return text(t).replace(/\{(\w+)\}/g, function (m, k) {
        var f = pref && pref.filas.filter(function (x) { return x.k === k; })[0];
        if (f && f.valor) { return f.valor; }
        var d = rowDef(k);
        err("El texto de «" + where + "» usa " + (d ? "«" + d.l.replace(/\*$/, "") + "»" : m) + ", que falta en la opción preferida.");
        return "…";
      });
    }

    /* alternativas actuales: costo mensual, diferencia y barras */
    var alts = (input.alternativas || []).map(function (a) {
      var m = toMonthly(a.costo, a.frecuencia);
      return { nombre: text(a.nombre), frase: text(a.frase) || text(a.nombre), desde: !!a.desde, mensual: m, frecuencia: a.frecuencia || "mensual" };
    }).filter(function (a) { return a.nombre && a.mensual !== null && a.mensual > 0; });

    var avisos = (input.avisos ? input.avisos : requiredWarnings(input.productos)).filter(function (a) {
      return a && a.incluir !== false && text(a.titulo);
    }).map(function (a) { return { k: a.k || "", titulo: text(a.titulo), texto: fill(a.texto, a.titulo) }; });
    requiredWarnings(input.productos).forEach(function (r) {
      var p = productDefs([r.producto])[0];
      if ((p.legalCubre || []).indexOf(r.k) >= 0) { return; }
      if (!avisos.some(function (a) { return a.k === r.k; })) {
        warn("Falta el aviso «" + r.titulo + "» (" + p.label + "): es de los que no pueden faltar.");
      }
    });
    if (avisos.length > 4) { warn("«Bueno saber» lleva 4 avisos; con " + avisos.length + " la página se achica para caber."); }

    var razones = (input.razones || []).filter(function (r) { return r && text(r.titulo); })
      .map(function (r) { return { titulo: text(r.titulo), texto: fill(r.texto, r.titulo) }; });
    if (razones.length !== 3) { warn("«Por qué preferimos» lleva exactamente 3 razones (hay " + razones.length + ")."); }

    if (defs.some(function (p) { return p.revision; })) {
      warn("Medicare tiene reglas propias de publicidad: no envíe este material sin la revisión de cumplimiento de la agencia o la aseguradora.");
    }
    if (!text(input.aseguradora)) { warn("Falta la aseguradora para el texto legal."); }
    if (!text(cliente.nombre)) { warn("Falta el nombre del cliente para el email."); }
    if (alts.some(function (a) { return a.frecuencia === "cada_dos_semanas"; })) {
      warn("Una alternativa se paga cada dos semanas: confirme la frecuencia ($400 cada dos semanas son $866.67 al mes, no $800).");
    }

    var combo = defs.length > 1;
    var model = {
      productos: defs.map(function (p) { return p.id; }),
      combo: combo,
      cabeza: {
        titulo: text(input.titulo) || ("Su cotización de " + categoryOf(defs) + (text(input.anio) ? " " + text(input.anio) : "")),
        linea: [longDate(input.fecha), text(cliente.zip) ? "ZIP " + text(cliente.zip) : ""].filter(Boolean).join(" · ")
      },
      cliente: { nombre: text(cliente.nombre), necesidad: text(cliente.necesidad).replace(/[.\s]+$/, "") },
      fecha: longDate(input.fecha),
      revision: revision,
      bloqueos: revision.filter(function (r) { return r.nivel === "error"; }).length,
      preferida: pref, opciones: ops,
      modulos: {}
    };

    /* portada */
    var ahorros = alts.filter(function (a) { return pref && a.mensual > pref.total; }).map(function (a) {
      var d = monthlyDiff(a.mensual, pref.total);
      return { diferencia: d, monto: moneyWhole(d), texto: "menos al mes que " + a.frase + (a.desde ? " desde " + moneyWhole(a.mensual) : "") };
    }).sort(function (a, b) { return a.diferencia - b.diferencia; }).slice(0, 2);
    var comboTitle = C.QUOTE_COMBOS.filter(function (c) {
      return c.productos.length === defs.length && c.productos.every(function (id) { return model.productos.indexOf(id) >= 0; });
    })[0];
    model.hero = pref ? {
      titulo: text(input.hero && input.hero.titulo) || (comboTitle ? comboTitle.titulo : "Protección pensada para usted"),
      texto: text(input.hero && input.hero.texto),
      etiqueta: ops.length > 1 ? "★ Opción preferida" : "Total mensual",
      precio: pref.totalTexto, ahorros: ahorros
    } : null;
    model.modulos.hero = !!model.hero;

    /* cómo funciona: un bloque por producto; con uno solo, qué cubre y qué paga */
    var duo = input.duo || {};
    var blocks = combo ? defs.map(function (p) {
      var o = duo[p.id] || {};
      return { titulo: text(o.titulo) || p.duo.titulo, texto: fill(text(o.texto) || p.duo.texto, p.label), tono: p.tono, icono: p.icono, producto: p.id };
    }) : defs.length ? ["cubre", "paga"].map(function (k, i) {
      var p = defs[0], o = duo[k] || {};
      return { titulo: text(o.titulo) || p[k].titulo, texto: fill(text(o.texto) || p[k].texto, p.label),
        tono: i ? "oro" : "marca", icono: i ? "billete" : p.icono, producto: p.id };
    }) : [];
    model.duo = blocks.length ? {
      titulo: combo ? (defs.length === 2 ? "Dos planes que trabajan juntos" : "Tres planes que trabajan juntos") : "Cómo funciona",
      bloques: blocks, signo: combo
    } : null;
    model.modulos.duo = !!model.duo;

    /* comparación: solo con alternativas reales con precio */
    if (alts.length && pref) {
      var bars = alts.slice().sort(function (a, b) { return b.mensual - a.mensual; }).map(function (a) {
        return { etiqueta: a.nombre, valor: (a.desde ? "desde " : "") + moneyWhole(a.mensual), costo: a.mensual, si: false };
      });
      bars.push({ etiqueta: "★ " + (combo ? "Su combinación" : "Su plan"), valor: moneyWhole(pref.total), costo: pref.total, si: true });
      var max = Math.max.apply(null, bars.map(function (b) { return b.costo; }));
      bars.forEach(function (b) { b.ancho = barWidth(b.costo, max); });
      model.barras = { titulo: "Compare el costo mensual", barras: bars,
        nota: "Las coberturas no son equivalentes." + (avisos.length ? " Vea \"Bueno saber\" en la próxima página." : "") };
    } else { model.barras = null; }
    model.modulos.barras = !!model.barras;

    /* opciones y su nota al pie */
    var notas = [];
    rows.forEach(function (r) { if (r.nota && notas.indexOf(r.nota) < 0) { notas.push(r.nota); } });
    var cargos = feeSentences(ops);
    model.cargosTexto = cargos.join(" ");
    model.opcionesMod = ops.length ? {
      titulo: ops.length > 1 ? "Elija su nivel de protección" : "Lo que incluye",
      nota: notas.concat(cargos, text(input.notaOpciones) ? [text(input.notaOpciones)] : []).join(" ")
    } : null;
    model.modulos.opciones = !!model.opcionesMod;

    model.razones = razones.length ? { titulo: combo ? "Por qué preferimos esta combinación" : "Por qué preferimos este plan", items: razones } : null;
    model.modulos.razones = !!model.razones;
    model.saber = avisos.length ? { titulo: "Bueno saber", items: avisos } : null;
    model.modulos.saber = !!model.saber;

    var legal = defs.map(function (p) { return p.legal; }).filter(Boolean);
    model.legal = ["Primas estimadas al " + model.fecha + ".",
      text(input.aseguradora) ? "Planes de " + text(input.aseguradora).replace(/\.$/, "") + "." : ""]
      .concat(legal, ["Este resumen no es un contrato: los términos, límites y exclusiones están en los documentos oficiales adjuntos."])
      .filter(Boolean).join(" ");
    model.contacto = C.QUOTE_CONTACT;
    model.adjuntos = (input.adjuntos || []).map(text).filter(Boolean);
    model.proximoPaso = text(input.proximoPaso);
    model.archivo = U.stripAccents(model.cabeza.titulo + (model.cliente.nombre ? " - " + model.cliente.nombre : "") + " - Q Agency").replace(/[\\/:*?"<>|]+/g, "");
    return model;
  }

  function categoryOf(defs) {
    var cats = [];
    defs.forEach(function (p) { if (cats.indexOf(p.categoria) < 0) { cats.push(p.categoria); } });
    return cats.length ? (cats.length === 1 ? cats[0] : cats.slice(0, -1).join(", ") + " y " + cats[cats.length - 1]) : "seguro";
  }

  /* "El total incluye $15 al mes de membresía FACT." "Cargo único de solicitud: $40." */
  function feeSentences(ops) {
    function collect(key) {
      var by = {}, order = [];
      ops.forEach(function (o) {
        o[key].forEach(function (c) {
          var name = text(c.nombre) || "cargo";
          if (!by[name]) { by[name] = []; order.push(name); }
          by[name].push(num(c.monto));
        });
      });
      return order.map(function (n) {
        var v = by[n], lo = Math.min.apply(null, v), hi = Math.max.apply(null, v);
        return { nombre: n, monto: lo === hi ? moneyShort(lo) : moneyShort(lo) + " a " + moneyShort(hi), todas: v.length === ops.length && lo === hi };
      });
    }
    var out = [];
    collect("cargosMensuales").forEach(function (c) {
      out.push("El total incluye " + c.monto + " al mes de " + c.nombre + (c.todas ? "" : ", según la opción") + ".");
    });
    collect("cargosUnicos").forEach(function (c) {
      out.push("Cargo único de " + c.nombre + ": " + c.monto + (c.todas ? "" : ", según la opción") + ".");
    });
    return out;
  }

  /* ---------------------------------------------------------------- HTML */

  var esc = U.escapeHtml;

  /* el escudo de assets/mark.svg y el nombre del logo, en vector */
  var SHIELD_OUT = "M64 2 L125 15 L123 68 C121 100 97 124 64 138 C31 124 7 100 5 68 L3 15 Z";
  var DEFS = '<svg class="qt-defs" width="0" height="0" aria-hidden="true"><defs>' +
    '<linearGradient id="qtRim" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#1A5BD6"/><stop offset="1" stop-color="#0A2D7C"/></linearGradient>' +
    '<linearGradient id="qtField" x1="0.05" y1="0.05" x2="0.95" y2="0.95"><stop offset="0" stop-color="#0B3A9E"/><stop offset="0.38" stop-color="#1655C9"/><stop offset="0.5" stop-color="#3D8BF2"/><stop offset="0.62" stop-color="#1655C9"/><stop offset="1" stop-color="#0A2F86"/></linearGradient>' +
    '<linearGradient id="qtOro" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#B98A2C"/><stop offset=".6" stop-color="#E3C465"/><stop offset="1" stop-color="#F7E9A6"/></linearGradient>' +
    '<symbol id="qtEscudo" viewBox="0 0 128 140">' +
    '<path d="' + SHIELD_OUT + '" fill="url(#qtRim)"/>' +
    '<path d="M64 11 L116 22 L114.5 68 C113 95 92 116 64 128.5 C36 116 15 95 13.5 68 L12 22 Z" fill="#FFFFFF"/>' +
    '<path d="M64 15 L112 25.2 L110.6 68 C109.2 93 89.6 112.6 64 124.2 C38.4 112.6 18.8 93 17.4 68 L16 25.2 Z" fill="url(#qtField)"/>' +
    '<text x="64" y="99" text-anchor="middle" font-family="\'Times New Roman\', Times, serif" font-weight="700" font-size="92" fill="#FFFFFF">Q</text>' +
    '</symbol>' +
    '<symbol id="qtNombre" viewBox="-4 264 412 126"><g fill="none" stroke="currentColor" stroke-width="6.5">' +
    '<circle cx="23" cy="295" r="21.5"/><path d="M27 301L43 320"/><path d="M91 319L115 274L139 319"/>' +
    '<path d="M196 279A22.5 22.5 0 1 0 202.5 296H183"/><path d="M254 274H228V316H254M228 295H251"/>' +
    '<path d="M276 319V277L310 313V271"/><path d="M362 279A22.5 22.5 0 1 0 362 311"/><path d="M370 271L386 296L402 271M386 295V319"/></g>' +
    '<rect x="118" y="341" width="166" height="5" fill="url(#qtOro)"/>' +
    '<text x="201" y="384" text-anchor="middle" textLength="396" font-family="Georgia,\'Times New Roman\',serif" font-weight="700" font-size="22" fill="currentColor">INSURANCE &amp; RETIREMENT</text>' +
    '</symbol></defs></svg>';

  /* dibujos de "Cómo funciona" (48×48, trazo) */
  var ICONS = {
    escudo: '<path d="M24 5l16 6v12c0 10-7 17-16 20C15 40 8 33 8 23V11z"/><path d="M24 16v14M17 23h14"/>',
    billete: '<rect x="5" y="12" width="38" height="25" rx="4"/><circle cx="24" cy="24.5" r="5.5"/><path d="M12 24.5h.1M36 24.5h.1"/>',
    diente: '<path d="M16 7c-5 0-8 4-8 9 0 6 3 8 4 14 1 7 2 12 5 12s3-9 7-9 4 9 7 9 4-5 5-12c1-6 4-8 4-14 0-5-3-9-8-9-3 0-5 2-8 2s-5-2-8-2z"/>',
    ojo: '<path d="M4 24s7-12 20-12 20 12 20 12-7 12-20 12S4 24 4 24z"/><circle cx="24" cy="24" r="6"/>',
    corazon: '<path d="M24 41S6 30 6 18a9 9 0 0 1 18-3 9 9 0 0 1 18 3c0 12-18 23-18 23z"/>',
    curita: '<rect x="4" y="17" width="40" height="14" rx="7" transform="rotate(-45 24 24)"/><path d="M22 22h.1M26 26h.1M22 26h.1M26 22h.1"/>',
    hospital: '<rect x="9" y="7" width="30" height="35" rx="3"/><path d="M24 14v12M18 20h12M20 42v-8h8v8"/>',
    lazo: '<path d="M24 26s-7-6-7-12a7 7 0 0 1 14 0c0 6-7 12-7 12z"/><path d="M20 22L11 42l6-2 3 5 4-11M28 22l9 20-6-2-3 5-4-11"/>',
    globo: '<circle cx="24" cy="24" r="18"/><path d="M6 24h36M24 6c-6 6-6 30 0 36M24 6c6 6 6 30 0 36"/>',
    tarjeta: '<rect x="5" y="10" width="38" height="28" rx="4"/><path d="M5 18h38M11 30h12"/>'
  };
  /* dibujos de "Bueno saber" (36×36) */
  var NOTICE_ICONS = {
    info: '<circle cx="18" cy="18" r="14"/><path d="M18 16v9M18 11h.1"/>',
    reloj: '<circle cx="18" cy="18" r="14"/><path d="M18 10v8l6 4"/>',
    red: '<path d="M18 33s11-10 11-18a11 11 0 0 0-22 0c0 8 11 18 11 18z"/><circle cx="18" cy="15" r="4"/>',
    ok: '<circle cx="18" cy="18" r="14"/><path d="M11 18l5 5 9-10"/>'
  };
  var NOTICE_OF = { preexistentes: "reloj", espera: "reloj", finPlazo: "reloj", fechas: "reloj", red: "red", redMedicare: "red",
    exclusionesPais: "red", aprobacion: "ok", recetasMedicare: "ok" };

  function icon(name, tono) {
    return '<svg viewBox="0 0 48 48" fill="none" stroke="' + (tono === "oro" ? "#A67C1E" : "#0F4FBF") + '" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      (ICONS[name] || ICONS.escudo) + "</svg>";
  }
  function noticeIcon(k) {
    return '<svg viewBox="0 0 36 36" fill="none" stroke="#0F4FBF" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      NOTICE_ICONS[NOTICE_OF[k] || "info"] + "</svg>";
  }
  function logo(w, h) { return '<svg width="' + w + '" height="' + h + '" aria-hidden="true"><use href="#qtEscudo"/></svg>'; }

  function heroHtml(m) {
    var h = m.hero;
    return '<div class="qt-hero"><svg class="qt-fondo" viewBox="0 0 128 140" aria-hidden="true"><path d="' + SHIELD_OUT + '" fill="#fff"/></svg>' +
      "<h1>" + esc(h.titulo) + "</h1>" + (h.texto ? '<p class="qt-sub">' + esc(h.texto) + "</p>" : "") +
      '<div class="qt-oferta"><div class="qt-precio"><small>' + esc(h.etiqueta) + "</small><strong>" + esc(h.precio) + "</strong> <em>al mes</em></div>" +
      h.ahorros.map(function (a) { return '<div class="qt-menos"><b>' + esc(a.monto) + "</b><span>" + esc(a.texto) + "</span></div>"; }).join("") +
      "</div></div>";
  }

  function duoHtml(m) {
    var d = m.duo, cols = [];
    d.bloques.forEach(function (b, i) {
      if (i) { cols.push(d.signo ? "30px" : "0"); }
      cols.push("1fr");
    });
    return "<div><h2>" + esc(d.titulo) + '</h2><div class="qt-duo" style="grid-template-columns:' + cols.join(" ") + '">' +
      d.bloques.map(function (b, i) {
        return (i ? '<div class="qt-signo">' + (d.signo ? "+" : "") + "</div>" : "") +
          '<div class="qt-plan' + (b.tono === "oro" ? " qt-fijo" : "") + '">' + icon(b.icono, b.tono) + "<h3>" + esc(b.titulo) + "</h3><p>" + esc(b.texto) + "</p></div>";
      }).join("") + "</div></div>";
  }

  function barsHtml(m) {
    var b = m.barras;
    return "<div><h2>" + esc(b.titulo) + "</h2>" + b.barras.map(function (x) {
      return '<div class="qt-barra' + (x.si ? " qt-si" : "") + '"><span>' + esc(x.etiqueta) + '</span><div class="qt-pista"><i style="width:' + x.ancho + '%"></i>' + esc(x.valor) + "</div></div>";
    }).join("") + '<p class="qt-nota">' + esc(b.nota) + "</p></div>";
  }

  function optionsHtml(m) {
    var ops = m.opciones, pref = m.preferida;
    var cols = ops.map(function (o) { return o === pref && ops.length > 1 ? "1.14fr" : "1fr"; }).join(" ");
    return "<div><h2>" + esc(m.opcionesMod.titulo) + '</h2><div class="qt-opciones' + (ops.length === 1 ? " qt-una" : "") + '" style="grid-template-columns:' + cols + '">' +
      ops.map(function (o) {
        var top = o === pref && ops.length > 1;
        return '<div class="qt-op' + (top ? " qt-top" : "") + '">' + (top ? '<span class="qt-sello">★ Preferida</span>' : "") +
          "<h3>" + esc(o.titulo) + '</h3><div class="qt-p">' + esc(o.totalTexto) + " <small>al mes</small></div>" +
          o.componentes.map(function (c) {
            return '<div class="qt-chip' + (c.tono === "oro" && !top ? " qt-fijo" : "") + '"><span>' + esc(c.label) + " <span>" + esc(c.primaTexto) + "</span></span><b>" + esc(c.plan) + "</b></div>";
          }).join("") +
          (o.filas.length ? '<div class="qt-filas">' + o.filas.map(function (f) {
            return "<div>" + esc(f.etiqueta) + " <b>" + esc(f.valor || "—") + "</b></div>";
          }).join("") + "</div>" : "") + "</div>";
      }).join("") + "</div>" + (m.opcionesMod.nota ? '<p class="qt-nota">' + esc(m.opcionesMod.nota) + "</p>" : "") + "</div>";
  }

  function reasonsHtml(m) {
    return "<div><h2>" + esc(m.razones.titulo) + '</h2><div class="qt-razones" style="grid-template-columns:repeat(' + m.razones.items.length + ',1fr)">' +
      m.razones.items.map(function (r) { return "<div><b>" + esc(r.titulo) + "</b><p>" + esc(r.texto) + "</p></div>"; }).join("") + "</div></div>";
  }

  function noticesHtml(m) {
    return "<div><h2>" + esc(m.saber.titulo) + '</h2><div class="qt-saber">' + m.saber.items.map(function (a) {
      return "<div>" + noticeIcon(a.k) + "<span><b>" + esc(a.titulo) + "</b><p>" + esc(a.texto) + "</p></span></div>";
    }).join("") + "</div></div>";
  }

  /* Las dos páginas. Página 1: encabezado, portada, cómo funciona y
     comparación. Página 2: opciones, razones, bueno saber, contacto y legal. */
  function quoteHtml(m) {
    var c = m.contacto;
    var p1 = '<section class="qt-page">' +
      '<div class="qt-cabeza"><div class="qt-logo">' + logo(68, 74) + '<svg width="190" height="58" aria-label="Q Agency"><use href="#qtNombre"/></svg></div>' +
      "<p><b>" + esc(m.cabeza.titulo) + "</b>" + esc(m.cabeza.linea) + "</p></div>" +
      '<div class="qt-filete"></div>' +
      (m.modulos.hero ? heroHtml(m) : "") +
      '<div class="qt-cuerpo">' + (m.modulos.duo ? duoHtml(m) : "") + (m.modulos.barras ? barsHtml(m) : "") + "</div>" +
      "</section>";
    var p2 = '<section class="qt-page"><div class="qt-filete"></div><div class="qt-cuerpo">' +
      (m.modulos.opciones ? optionsHtml(m) : "") + (m.modulos.razones ? reasonsHtml(m) : "") + (m.modulos.saber ? noticesHtml(m) : "") +
      '</div><div class="qt-filete"></div>' +
      '<div class="qt-contacto">' + logo(50, 54) + '<div class="qt-txt"><b>¿Listo para empezar?</b><span>' + esc(c.web) + " · " + esc(c.direccion) + "</span></div>" +
      '<div class="qt-tel">' + esc(c.tel) + "</div></div>" +
      '<p class="qt-legal">' + esc(m.legal) + "</p></section>";
    return '<div class="qt-doc">' + DEFS + p1 + p2 + "</div>";
  }

  /* --------------------------------------------------------------- email */

  /* Asunto con el precio preferido. Cuerpo: saludo y necesidad, la opción
     preferida (total y qué hace cada plan), las limitaciones y cuándo le
     convendría otra opción, los adjuntos y el próximo paso con el teléfono.
     Los precios salen del mismo modelo que la presentación. */
  function quoteEmail(m, opts) {
    opts = opts || {};
    var pref = m.preferida, L = [];
    var subject = m.cabeza.titulo + (pref ? ": " + pref.totalTexto + " al mes" : "");
    L.push(m.cliente.nombre ? "Hola, " + m.cliente.nombre + ":" : "Hola:");
    L.push("");
    L.push("Gracias por confiar en Q Agency." + (m.cliente.necesidad ? " Según lo que hablamos, usted busca " + lowerFirst(m.cliente.necesidad) + "." : ""));
    if (pref) {
      L.push("");
      L.push(m.opciones.length > 1 ? "Nuestra opción preferida es " + pref.titulo + ", por " + pref.totalTexto + " al mes:" : "Le propongo este plan, por " + pref.totalTexto + " al mes:");
      pref.componentes.forEach(function (c) {
        var b = m.duo && m.duo.signo ? m.duo.bloques.filter(function (x) { return x.producto === c.producto; })[0] : m.duo && m.duo.bloques[0];
        L.push("- " + c.label + (c.plan ? ", " + c.plan : "") + ": " + c.primaTexto + " al mes." + (b ? " " + b.texto : ""));
      });
      if (m.cargosTexto) { L.push(m.cargosTexto); }
    }
    var other = pref ? m.opciones.filter(function (o) { return o !== pref; }) : [];
    var limits = (m.saber ? m.saber.items : []).map(function (a) { return "- " + a.titulo + ": " + a.texto; });
    other.forEach(function (o) {
      var d = round2(o.total - pref.total);
      if (d < 0) { limits.push("- Si prefiere pagar menos: la opción " + o.titulo + " cuesta " + o.totalTexto + " al mes (" + money(-d) + " menos), con menos protección."); }
      else if (d > 0) { limits.push("- Si busca más protección: la opción " + o.titulo + " cuesta " + o.totalTexto + " al mes (" + money(d) + " más)."); }
    });
    if (limits.length) { L.push(""); L.push("Antes de decidir, tenga en cuenta:"); L.push.apply(L, limits); }
    if (m.hero && m.hero.ahorros.length) {
      L.push("");
      L.push("Comparado con lo que tiene hoy: " + m.hero.ahorros.map(function (a) { return a.monto + " " + a.texto; }).join("; ") + ". Las coberturas no son equivalentes.");
    }
    if (m.adjuntos.length) { L.push(""); L.push("Le adjunto:"); m.adjuntos.forEach(function (a) { L.push("- " + a); }); }
    L.push("");
    L.push("Próximo paso: " + (m.proximoPaso ? m.proximoPaso.replace(/\.?$/, ".") : "respóndame este correo o llámeme al " + m.contacto.tel + " y preparamos su solicitud."));
    L.push("");
    L.push("Saludos,");
    if (text(opts.agente)) { L.push(text(opts.agente)); }
    L.push("Q Agency · " + m.contacto.tel + " · " + m.contacto.web);
    return { asunto: subject, cuerpo: L.join("\n") };
  }
  function lowerFirst(s) { return s ? s.charAt(0).toLowerCase() + s.slice(1) : s; }

  /* ------------------------------------------------------------- ejemplo */

  /* Datos inventados para conocer la herramienta: el caso de prueba de Short
     term + HPG (Florida, 30 años). Ningún dato es de un cliente real. */
  function exampleInput() {
    var q = blankInput(["st", "hpg"]);
    q.cliente = { nombre: "Ana Ejemplo", edad: "30", zip: "33991", necesidad: "Una protección económica para lo grande y su chequeo anual" };
    q.fecha = "12/29/2026"; q.anio = "2027";
    q.hero.texto = "Dos planes combinados, pensados para una persona sana de 30 años que va al médico casi solo para su chequeo.";
    q.alternativas = [
      { nombre: "Plan de su trabajo", frase: "el plan de su trabajo", costo: "800", frecuencia: "mensual", desde: false },
      { nombre: "Bronze del Marketplace", frase: "el Bronze", costo: "592", frecuencia: "mensual", desde: true }
    ];
    var plans = [["TriTerm Value", "153.52", "Select 2000", "78.97", { deducible: "12500", examen: "100", hospitalDia: "2000" }, "10000"],
      ["TriTerm Plan 100 Max", "244.62", "Preferred 4000", "123.36", { deducible: "7500", examen: "125", hospitalDia: "4000" }, "0"],
      ["TriTerm Plan 100 Max", "285.59", "Premier 5000", "170.21", { deducible: "5000", examen: "150", hospitalDia: "5000" }, "0"]];
    q.opciones.forEach(function (o, i) {
      var p = plans[i];
      o.componentes = [{ producto: "st", plan: p[0], prima: p[1] }, { producto: "hpg", plan: p[2], prima: p[3] }];
      o.cargosMensuales = [{ nombre: "membresía FACT", monto: "15" }];
      o.cargosUnicos = [{ nombre: "solicitud", monto: "40" }];
      o.valores = p[4]; o.coaseguroMax = p[5];
    });
    q.razones = [
      { titulo: "Un tope claro", texto: "Después de {parteMaxima} no paga coaseguro en gastos cubiertos de la red." },
      { titulo: "Su chequeo, desde el día 1", texto: "HPG paga por el examen anual y hasta dos análisis preventivos." },
      { titulo: "Un plan apoya al otro", texto: "Por 3 días de hospital cubiertos, HPG pagaría $15,000: el doble de su deducible." }
    ];
    /* el texto legal de HPG ya dice que es un suplemento de montos fijos */
    q.avisos.forEach(function (a) { a.incluir = ["noAca", "preexistentes", "red", "aprobacion"].indexOf(a.k) >= 0; });
    q.aseguradora = "Golden Rule Insurance Company, una compañía de UnitedHealthcare";
    q.adjuntos = ["La presentación de esta cotización (PDF)", "Los folletos de TriTerm y de HPG"];
    return q;
  }

  var api = {
    MAX_OPTIONS: MAX_OPTIONS, MAX_PRODUCTS: MAX_PRODUCTS, LEVELS: LEVELS, ICONS: ICONS,
    toMonthly: toMonthly, optionTotal: optionTotal, oneTimeTotal: oneTimeTotal, monthlyDiff: monthlyDiff,
    maxOutOfPocket: maxOutOfPocket, barWidth: barWidth, hospitalStay: hospitalStay,
    money: money, moneyShort: moneyShort, moneyWhole: moneyWhole, longDate: longDate,
    productDefs: productDefs, suggestedRows: suggestedRows, requiredWarnings: requiredWarnings, blankInput: blankInput, changeProducts: changeProducts,
    buildQuote: buildQuote, quoteHtml: quoteHtml, quoteEmail: quoteEmail, exampleInput: exampleInput
  };
  root.QA = root.QA || {};
  root.QA.quote = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
})(typeof window !== "undefined" ? window : globalThis);
