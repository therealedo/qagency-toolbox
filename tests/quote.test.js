"use strict";
/* La cotización para el cliente (js/quote.js): los cálculos, los módulos
   que van según el producto, una sola opción preferida y los mismos precios
   en la presentación y en el email. Los datos son inventados. */
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../js/config.js");
const Q = require("../js/quote.js");

const example = () => Q.exampleInput();
const errors = (m) => m.revision.filter((r) => r.nivel === "error").map((r) => r.texto);
const notices = (m) => m.revision.filter((r) => r.nivel === "aviso").map((r) => r.texto);
const stripTags = (html) => html.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, "\"").replace(/\s+/g, " ");

test("caso de prueba de la skill: totales de Short term + HPG con la membresía", () => {
  const m = Q.buildQuote(example());
  assert.deepEqual(m.opciones.map((o) => o.total), [247.49, 382.98, 470.80]);
  assert.deepEqual(m.opciones.map((o) => o.totalTexto), ["$247.49", "$382.98", "$470.80"]);
  assert.equal(Q.optionTotal({ componentes: [{ prima: "153.52" }, { prima: "78.97" }], cargosMensuales: [{ monto: "15" }] }), 247.49);
});

test("parte máxima = deducible + coaseguro máximo, y se calcula si la fila está vacía", () => {
  assert.equal(Q.maxOutOfPocket(12500, 10000), 22500);
  assert.equal(Q.maxOutOfPocket("$7,500", "0"), 7500);
  assert.equal(Q.maxOutOfPocket("", "0"), null);
  const m = Q.buildQuote(example());
  assert.deepEqual(m.opciones.map((o) => o.filas.find((f) => f.k === "parteMaxima").valor), ["$22,500", "$7,500", "$5,000"]);
  /* lo que escribe el agente manda sobre el cálculo */
  const q = example();
  q.opciones[1].valores.parteMaxima = "$8,000";
  assert.equal(Q.buildQuote(q).preferida.filas.find((f) => f.k === "parteMaxima").valor, "$8,000");
});

test("diferencias contra las alternativas: 209.02 y 417.02; en la portada, redondeadas", () => {
  assert.equal(Q.monthlyDiff(592, 382.98), 209.02);
  assert.equal(Q.monthlyDiff(800, 382.98), 417.02);
  const m = Q.buildQuote(example());
  assert.deepEqual(m.hero.ahorros.map((a) => a.diferencia), [209.02, 417.02]);
  assert.deepEqual(m.hero.ahorros.map((a) => a.monto), ["$209", "$417"]);
  assert.equal(m.hero.ahorros[0].texto, "menos al mes que el Bronze desde $592");
  /* una alternativa más barata no es un ahorro */
  const q = example();
  q.alternativas.push({ nombre: "Plan barato", costo: "100", frecuencia: "mensual" });
  assert.equal(Q.buildQuote(q).hero.ahorros.length, 2);
});

test("frecuencias: cada dos semanas × 26 ÷ 12 (no × 2); quincenal × 2", () => {
  assert.equal(Q.toMonthly(400, "cada_dos_semanas"), 866.67);
  assert.equal(Q.toMonthly(400, "quincenal"), 800);
  assert.equal(Q.toMonthly("$400", "mensual"), 400);
  assert.equal(Q.toMonthly("", "mensual"), null);
  const q = example();
  q.alternativas = [{ nombre: "Plan de su trabajo", costo: "400", frecuencia: "cada_dos_semanas" }];
  const m = Q.buildQuote(q);
  assert.equal(m.barras.barras[0].valor, "$867");
  assert.equal(m.hero.ahorros[0].diferencia, 483.69);
  assert.ok(notices(m).some((t) => /cada dos semanas/.test(t)));
});

test("barras: costo ÷ mayor × 80%, desde cero, la preferida al final", () => {
  assert.equal(Q.barWidth(800, 800), 80);
  assert.equal(Q.barWidth(592, 800), 59.2);
  assert.equal(Q.barWidth(382.98, 800), 38.3);
  assert.equal(Q.barWidth(10, 0), 0);
  const m = Q.buildQuote(example());
  assert.deepEqual(m.barras.barras.map((b) => [b.etiqueta, b.valor, b.ancho]), [
    ["Plan de su trabajo", "$800", 80], ["Bronze del Marketplace", "desde $592", 59.2], ["★ Su combinación", "$383", 38.3]]);
  assert.match(m.barras.nota, /no son equivalentes/);
});

test("los cargos únicos van aparte: no suman al total mensual", () => {
  const q = example();
  q.opciones[1].cargosUnicos = [{ nombre: "solicitud", monto: "40" }, { nombre: "activación", monto: "25" }];
  const m = Q.buildQuote(q);
  assert.equal(m.preferida.total, 382.98);
  assert.equal(m.preferida.unico, 65);
  assert.match(m.opcionesMod.nota, /El total incluye \$15 al mes de membresía FACT\./);
  assert.match(m.opcionesMod.nota, /Cargo único de solicitud: \$40\./);
});

test("estadía en el hospital con HPG Preferred 4000: 3,000 + 3 × 4,000 = 15,000", () => {
  assert.equal(Q.hospitalStay(3000, 4000, 3), 15000);
});

test("una sola opción preferida: ninguna o dos son un error que bloquea", () => {
  assert.deepEqual(errors(Q.buildQuote(example())), []);
  const none = example();
  none.opciones.forEach((o) => { o.preferida = false; });
  assert.ok(errors(Q.buildQuote(none)).includes("Marque una opción como preferida."));
  const two = example();
  two.opciones[0].preferida = true;
  const m = Q.buildQuote(two);
  assert.ok(errors(m).includes("Solo una opción puede ser la preferida."));
  assert.ok(m.bloqueos > 0);
  const four = example();
  four.opciones.push(JSON.parse(JSON.stringify(four.opciones[0])));
  assert.ok(errors(Q.buildQuote(four)).includes("Son 3 opciones como máximo."));
});

test("la preferida resalta su tarjeta y lleva el sello; con 3, va con la columna más ancha", () => {
  const html = Q.quoteHtml(Q.buildQuote(example()));
  assert.equal((html.match(/qt-op qt-top/g) || []).length, 1);
  assert.equal((html.match(/★ Preferida/g) || []).length, 1);
  assert.match(html, /grid-template-columns:1fr 1\.14fr 1fr/);
});

test("filas sugeridas por producto, de 3 a 4 y con las mismas etiquetas en todas las opciones", () => {
  assert.deepEqual(Q.suggestedRows(["st", "hpg"]).map((f) => f.l), ["Deducible", "Parte máxima*", "Examen anual", "Hospital, por día"]);
  assert.deepEqual(Q.suggestedRows(["st"]).map((f) => f.l), ["Deducible", "Parte máxima*", "Visitas al médico", "Recetas"]);
  assert.deepEqual(Q.suggestedRows(["dental"]).map((f) => f.l), ["Máximo anual", "Preventivo", "Básico", "Mayor"]);
  assert.deepEqual(Q.suggestedRows(["dental", "vision"]).map((f) => f.l), ["Máximo anual", "Preventivo", "Examen de la vista", "Lentes"]);
  assert.deepEqual(Q.suggestedRows(["vida"]).map((f) => f.l), ["Beneficio", "Plazo", "Valor en efectivo"]);
  C.QUOTE_PRODUCTS.forEach((p) => {
    const n = Q.suggestedRows([p.id]).length;
    assert.ok(n >= 3 && n <= 4, p.id);
  });
  const m = Q.buildQuote(example());
  const labels = m.opciones.map((o) => o.filas.map((f) => f.etiqueta).join("|"));
  assert.equal(new Set(labels).size, 1);
});

test("avisos que no pueden faltar, por producto y sin repetir los compartidos", () => {
  assert.deepEqual(Q.requiredWarnings(["st"]).map((a) => a.k), ["noAca", "preexistentes", "red", "aprobacion"]);
  assert.deepEqual(Q.requiredWarnings(["st", "hpg"]).map((a) => a.k), ["noAca", "preexistentes", "red", "aprobacion", "suplemento", "montosFijos"]);
  assert.deepEqual(Q.requiredWarnings(["aca"]).map((a) => a.k), ["subsidio", "red", "fechas"]);
  assert.deepEqual(Q.requiredWarnings(["dental", "vision"]).map((a) => a.k), ["espera", "red"]);
  assert.deepEqual(Q.requiredWarnings(["vida"]).map((a) => a.k), ["aprobacion", "finPlazo", "noGarantizados"]);
  assert.deepEqual(Q.requiredWarnings(["accidente"]).map((a) => a.k), ["noSustituye"]);
  assert.deepEqual(Q.requiredWarnings(["intl"]).map((a) => a.k), ["preexistentes", "exclusionesPais"]);
  /* quitar uno de los que no pueden faltar deja un aviso en la revisión */
  const q = example();
  q.avisos = q.avisos.filter((a) => a.k !== "aprobacion");
  assert.ok(notices(Q.buildQuote(q)).some((t) => /Requiere aprobación médica/.test(t)));
  /* el texto legal de HPG ya dice que es un suplemento de montos fijos */
  assert.ok(!notices(Q.buildQuote(example())).some((t) => /HPG/.test(t)));
});

test("módulos: se quitan los que no aplican, no se rellenan", () => {
  const full = Q.buildQuote(example());
  assert.deepEqual(full.modulos, { hero: true, duo: true, barras: true, opciones: true, razones: true, saber: true });
  const q = example();
  q.alternativas = []; q.razones = []; q.avisos = [];
  const m = Q.buildQuote(q);
  assert.equal(m.modulos.barras, false);
  assert.equal(m.modulos.razones, false);
  assert.equal(m.modulos.saber, false);
  const html = Q.quoteHtml(m);
  assert.doesNotMatch(html, /qt-barra|qt-razones|qt-saber|Compare el costo/);
  assert.equal(m.hero.ahorros.length, 0);
});

test("cómo funciona: un bloque por producto combinado; con uno solo, qué cubre y qué paga", () => {
  const combo = Q.buildQuote(example());
  assert.equal(combo.duo.titulo, "Dos planes que trabajan juntos");
  assert.deepEqual(combo.duo.bloques.map((b) => b.titulo), ["Short term: para lo grande", "HPG: para el día a día"]);
  assert.equal(combo.duo.signo, true);
  assert.match(combo.duo.bloques[0].texto, /Su parte máxima es \$7,500;.*gastos cubiertos en la red/);

  const dental = Q.blankInput(["dental"]);
  dental.opciones = [dental.opciones[1]];
  dental.opciones[0].componentes[0] = { producto: "dental", plan: "Dental Plus", prima: "32.50" };
  dental.opciones[0].valores = { maxAnual: "1500", preventivo: "100%", basico: "80%", mayor: "50%" };
  const m = Q.buildQuote(dental);
  assert.equal(m.duo.titulo, "Cómo funciona");
  assert.deepEqual(m.duo.bloques.map((b) => b.titulo), ["Qué cubre", "Qué paga usted"]);
  assert.match(m.duo.bloques[1].texto, /\$1,500 al año/);
  assert.equal(m.cabeza.titulo.startsWith("Su cotización de dental"), true);
  assert.equal(m.hero.etiqueta, "Total mensual");
  assert.equal(m.opcionesMod.titulo, "Lo que incluye");
  assert.deepEqual(errors(m), []);
  /* una sola tarjeta: sin sello de preferida */
  assert.doesNotMatch(Q.quoteHtml(m), /qt-top/);
});

test("dental + visión y vida: productos distintos sin tocar el código", () => {
  const dv = Q.blankInput(["dental", "vision"]);
  assert.equal(Q.buildQuote(dv).cabeza.titulo.startsWith("Su cotización de dental y visión"), true);
  assert.equal(Q.buildQuote(dv).hero.titulo, "Su sonrisa y su vista, en buenas manos");
  const vida = Q.buildQuote(Q.blankInput(["vida"]));
  assert.deepEqual(vida.duo.bloques.map((b) => b.producto), ["vida", "vida"]);
  /* cada producto de la configuración tiene lo que la presentación usa */
  C.QUOTE_PRODUCTS.forEach((p) => {
    ["id", "label", "nombre", "categoria", "tono", "icono"].forEach((k) => assert.ok(p[k], p.id + "." + k));
    ["duo", "cubre", "paga"].forEach((k) => assert.ok(p[k].titulo && p[k].texto, p.id + "." + k));
    assert.ok(Q.ICONS[p.icono], p.id + " icono");
    assert.ok(p.avisos.length >= 1, p.id + " avisos");
  });
});

test("Medicare pide la revisión de cumplimiento antes de enviar", () => {
  const m = Q.buildQuote(Q.blankInput(["medicare"]));
  assert.ok(notices(m).some((t) => /Medicare tiene reglas propias de publicidad/.test(t)));
  assert.ok(!notices(Q.buildQuote(example())).some((t) => /Medicare/.test(t)));
});

test("un {dato} de un texto que falta en la preferida bloquea, para no imprimir llaves", () => {
  const q = example();
  q.opciones[1].valores = {};
  q.opciones[1].coaseguroMax = "";
  const m = Q.buildQuote(q);
  assert.ok(errors(m).some((t) => /usa «Parte máxima»/.test(t)));
  assert.doesNotMatch(Q.quoteHtml(m), /\{parteMaxima\}/);
});

test("el texto del cliente se escapa en el HTML", () => {
  const q = example();
  q.cliente.nombre = "<script>x</script>";
  q.hero.titulo = "Precio <b>bajo</b> & claro";
  const html = Q.quoteHtml(Q.buildQuote(q));
  assert.doesNotMatch(html, /<b>bajo<\/b>/);
  assert.match(html, /Precio &lt;b&gt;bajo&lt;\/b&gt; &amp; claro/);
});

test("presentación: dos páginas con el encabezado, el contacto y el texto legal", () => {
  const m = Q.buildQuote(example());
  const html = Q.quoteHtml(m);
  assert.equal((html.match(/<section class="qt-page">/g) || []).length, 2);
  const t = stripTags(html);
  ["Su cotización de salud 2027", "29 de diciembre de 2026 · ZIP 33991", "Protección para lo grande y ayuda para lo diario",
    "¿Listo para empezar?", "(239) 205-2047", "qagency.org · 2125 Santa Barbara Blvd, Cape Coral, FL 33991",
    "Planes de Golden Rule Insurance Company, una compañía de UnitedHealthcare.", "Elija su nivel de protección",
    "Por qué preferimos esta combinación", "Bueno saber", "gastos cubiertos en la red"].forEach((s) => assert.ok(t.includes(s), s));
  /* "equivalente" solo aparece para decir que no lo son */
  assert.equal((t.match(/equivalente/g) || []).length, (t.match(/no son equivalentes/g) || []).length);
});

test("el email lleva los mismos precios que la presentación", () => {
  const m = Q.buildQuote(example());
  const t = stripTags(Q.quoteHtml(m));
  const mail = Q.quoteEmail(m, { agente: "Agente Prueba" });
  assert.equal(mail.asunto, "Su cotización de salud 2027: $382.98 al mes");
  const prices = (mail.asunto + "\n" + mail.cuerpo).match(/\$[\d,]+(?:\.\d\d)?/g);
  assert.ok(prices.length > 8);
  /* las diferencias entre opciones son del email; todo lo demás sale en las páginas */
  const between = [Q.money(382.98 - 247.49), Q.money(470.80 - 382.98)];
  prices.filter((p) => !between.includes(p)).forEach((p) => assert.ok(t.includes(p), p + " no está en la presentación"));
  ["$382.98", "$244.62", "$123.36", "$247.49", "$470.80", "$209", "$417", "$15", "$40"].forEach((p) => assert.ok(mail.cuerpo.includes(p) || mail.asunto.includes(p), p));
  assert.ok(mail.cuerpo.includes("($135.49 menos)"));
  assert.ok(mail.cuerpo.includes("($87.82 más)"));
});

test("el email sigue el orden: saludo, preferida, limitaciones, adjuntos, próximo paso y teléfono", () => {
  const mail = Q.quoteEmail(Q.buildQuote(example()), { agente: "Agente Prueba" }).cuerpo;
  const order = ["Hola, Ana Ejemplo:", "usted busca una protección", "Nuestra opción preferida es Balance ideal, por $382.98 al mes:",
    "Antes de decidir", "No cancele su cobertura actual hasta recibir la aprobación por escrito.", "Le adjunto:", "Próximo paso:",
    "(239) 205-2047", "Agente Prueba"];
  let at = -1;
  order.forEach((s) => { const i = mail.indexOf(s, at + 1); assert.ok(i > at, s); at = i; });
  assert.match(mail, /Las coberturas no son equivalentes\./);
});

test("cambiar los productos conserva lo escrito de los que siguen", () => {
  const q = example();
  q.filas[2].l = "Chequeo anual";
  q.avisos.find((a) => a.k === "red").texto = "Fuera de la red UnitedHealthcare, solo cubre emergencias.";
  q.avisos.push({ k: "custom1", titulo: "Visitas virtuales", texto: "A $0 con HPG.", incluir: true });
  const withDental = Q.changeProducts(q, ["st", "hpg", "dental"]);
  assert.deepEqual(withDental.productos, ["st", "hpg", "dental"]);
  assert.deepEqual(withDental.opciones[1].componentes.map((c) => [c.producto, c.plan, c.prima]),
    [["st", "TriTerm Plan 100 Max", "244.62"], ["hpg", "Preferred 4000", "123.36"], ["dental", "", ""]]);
  assert.ok(withDental.avisos.some((a) => a.k === "espera"));
  const back = Q.changeProducts(withDental, ["st", "hpg"]);
  assert.equal(back.filas.find((f) => f.k === "examen").l, "Chequeo anual");
  assert.equal(back.avisos.find((a) => a.k === "red").texto, "Fuera de la red UnitedHealthcare, solo cubre emergencias.");
  assert.ok(back.avisos.some((a) => a.k === "custom1"));
  assert.ok(!back.avisos.some((a) => a.k === "espera"));
  /* lo que el agente apagó sigue apagado */
  assert.equal(back.avisos.find((a) => a.k === "suplemento").incluir, false);
  assert.equal(Q.buildQuote(back).preferida.total, 382.98);
  /* el original no cambia */
  assert.equal(q.productos.length, 2);
});
