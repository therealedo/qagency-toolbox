/* Comprueba que la nota, el task, el reporte, el SMS y los nombres de archivo
   salgan como en los documentos de la agencia: PROCESS TEMPLATES, TASK Q
   AGENCY, STANDARD FORMs - REPORT y NOMBRE DE ARCHIVOS. */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../js/notes.js");
const C = require("../js/config.js");
const X = require("../js/extract.js");

const base = { ini: "LI", agenteIni: "LI", fecha: "02/01/2026", hora: "09:00", canal: "Call", nombres: "BEATRIZ", apellidos: "DIAZ", anio: "2026", codigoTipo: "Q" };
const make = (extra) => Object.assign({}, base, extra);
const familia = [
  { titular: true, taxes: true, cobertura: true, ingreso: "25000" },
  { nombre: "JUAN CARLOS DIAZ", taxes: true, cobertura: true, ingreso: "7000" },
  { nombre: "ANA DIAZ", taxes: true, cobertura: false }
];

/* ------------------------------------------------------------- reporte -- */

test("reporte: casos nuevos", () => {
  assert.equal(N.buildReport(make({ line: "mc", outcome: "enviada", gestion: "nueva", codigoTipo: "New", compania: "Humana" })),
    "New - Diaz, Beatriz - App MC Humana 2026 - Call (LI)");
  assert.equal(N.buildReport(make({ line: "mc", outcome: "enviada", gestion: "nueva", compania: "AETNA", agenteIni: "FV", ini: "FV" })),
    "QXXXX - Diaz, Beatriz - App MC Aetna 2026 - Call (FV)");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "nueva", codigoTipo: "New", compania: "Florida Blue" })),
    "New - Diaz, Beatriz - App OC FB 2026 - Call (LI)");
  const tres = familia.map((p) => Object.assign({}, p, { cobertura: true }));
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "1234", compania: "FLORIDA BLUE", personas: tres })),
    "Q1234 - Diaz, Beatriz - App OC FB 2026 - Call (LI) +2");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "nueva", codigoTipo: "Sin Code", compania: "FB", canal: "Walk In" })),
    "Sin Code - Diaz, Beatriz - App OC FB 2026 - Walk In (LI)");
});

test("reporte: recuperados, renovaciones y cambios", () => {
  assert.equal(N.buildReport(make({ line: "mc", outcome: "enviada", gestion: "nueva", compania: "Aetna", recuperado: true })),
    "QXXXX - Diaz, Beatriz - App MC Aetna 2026_Recovered - Call (LI)");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "renovacion", compania: "UnitedHealthcare", recuperado: true })),
    "QXXXX - Diaz, Beatriz - Renew OC UHC 2026_Recovered - Call (LI)");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "renovacion", compania: "Ambetter", codigoTipo: "Sin Code", adicionales: "1" })),
    "Sin Code - Diaz, Beatriz - Renew OC Ambetter 2026 - Call (LI) +1");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "cambio", compania: "UHC", adicionales: "-2" })),
    "QXXXX - Diaz, Beatriz - OC Life Change UHC 2026 - Call (LI) -2");
  assert.equal(N.buildReport(make({ line: "mc", outcome: "enviada", gestion: "cambio", compania: "UHC" })),
    "QXXXX - Diaz, Beatriz - App MC UHC 2026_Change - Call (LI)");
});

test("reporte: supplemental y cancelados", () => {
  assert.equal(N.buildReport(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "UHC" })),
    "QXXXX - Diaz, Beatriz - App Dental UHC 2026 - Call (LI)");
  assert.equal(N.buildReport(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Vision", compania: "UHC", codigoTipo: "Sin Code" })),
    "Sin Code - Diaz, Beatriz - App Vision UHC 2026 - Call (LI)");
  assert.equal(N.buildReport(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental + Vision", compania: "Cigna" })),
    "QXXXX - Diaz, Beatriz - App Dental Cigna 2026 - Call (LI)");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "cancelada", gestion: "renovacion", compania: "UHC", adicionales: "+3" })),
    "QXXXX - Diaz, Beatriz - Renew OC UHC 2026_Cancelled - Call (LI) +3");
  /* los miembros con cobertura además del titular */
  assert.equal(N.buildReport(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "UHC",
    personas: [{ titular: true, cobertura: true }, { nombre: "JUAN DIAZ", cobertura: true }, { nombre: "ANA DIAZ", cobertura: false }] })),
    "QXXXX - Diaz, Beatriz - App Dental UHC 2026 - Call (LI) +1");
});

test("reporte: colaborador delante y situaciones que no se reportan", () => {
  /* Ana firma las notas como DI y figura como agente LI; sin prefijo */
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "renovacion", compania: "UHC", ini: "DI", agenteIni: "LI" })),
    "QXXXX - Diaz, Beatriz - Renew OC UHC 2026 - Call (LI)");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "enviada", gestion: "nueva", compania: "UHC", adicionales: "3", ini: "MA", agenteIni: "LI", reportPrefix: "ma" })),
    "MA: QXXXX - Diaz, Beatriz - App OC UHC 2026 - Call (LI) +3");
  assert.equal(N.buildReport(make({ line: "oc", outcome: "pendiente", gestion: "nueva", compania: "UHC" })), "");
});

test("reporte: Medicare sin cambios va al canal NO CHANGE", () => {
  assert.equal(N.buildReport(make({ line: "mc", outcome: "sincambio", plan: "Humana Gold Plus H1036-077 (HMO)", reportPrefix: "FV" })),
    "Diaz, Beatriz se quedara en su mismo plan Humana Gold Plus H1036-077 (HMO)");
});

/* --------------------------------------------------------------- tasks -- */

test("task: formato estándar por situación", () => {
  const t = (extra) => N.buildTask(make(Object.assign({ ini: "DI" }, extra)));
  assert.equal(N.buildTask(make({ ini: "FV", line: "mc", outcome: "enviada" })), "FV: MC MANTENIMIENTO - VER NOTA 02/01/2026 (09:00)");
  assert.equal(N.buildTask(make({ ini: "FV", line: "mc", outcome: "enviada", cmd: true })), "FV: MC MANTENIMIENTO CMD - VER NOTA 02/01/2026 (09:00)");
  assert.equal(N.buildTask(make({ ini: "FV", line: "mc", outcome: "sincambio" })), "FV: MC MANTENIMIENTO - VER NOTA 02/01/2026 (09:00)");
  /* Es cliente apagado: ya no es cliente de la agencia */
  assert.equal(N.buildTask(make({ ini: "FV", line: "mc", outcome: "sincambio", esCliente: false })),
    "FV: FOLLOW UP LEAD_INACTIVE CLIENT MC - VER NOTA 02/01/2026 (09:00)");
  assert.deepEqual(C.LINES.mc.outcomes.map((o) => o.id), ["enviada", "sincambio"], "Medicare solo tiene App enviada y Sin cambios");
  assert.equal(C.LINES.mc.label, "Medicare Advantage");
  assert.equal(C.LINES.mc.code, "MC");
  assert.deepEqual(C.LINES.supp.outcomes.map((o) => o.id), ["enviada", "cotizacion"], "Suplementario solo tiene App enviada y Cotización");
  assert.deepEqual(C.LINES.supp.gestiones.map((g) => g.v), ["nueva", "renovacion"], "sin cambio de plan");
  assert.deepEqual(C.LINES.supp.pagos, ["PAYMENT", "NO PAYMENT"], "solo Pago confirmado y Pendiente de pago");
  assert.equal(t({ line: "supp", outcome: "cotizacion" }), "DI: FOLLOW UP QUOTE SUPP - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t({ line: "supp", outcome: "enviada", producto: "Life" }), "DI: LIFE INSURANCE REVIEW - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t({ line: "supp", outcome: "cotizacion", producto: "Life" }), "DI: LIFE INSURANCE PENDING - VER NOTA 02/01/2026 (09:00)");
});

test("task Obamacare: pendiente según el consent y si revisará los planes", () => {
  const t = (extra) => N.buildTask(make(Object.assign({ ini: "DI", line: "oc", outcome: "pendiente" }, extra)));
  assert.equal(t({ net: {} }), "DI: FOLLOW UP CONSENT - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t({ net: { consent: true } }), "DI: MKPL APP PENDING - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t({ net: { consent: true }, revisaPlanes: true }), "DI: FOLLOW UP OPEN ENROLLMENT OC - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t({ outcome: "cancelada" }), "DI: FOLLOW UP LEAD_INACTIVE CLIENT OC - VER NOTA 02/01/2026 (09:00)");
});

test("task Obamacare: mientras el Mercado pida documentos, FOLLOW UP DOCS BY la fecha más próxima de todos", () => {
  const t = (docs) => N.buildTask(make({ ini: "DI", line: "oc", outcome: "enviada", docs }));
  assert.equal(t([{ cat: "income", fecha: "03/01/2027" }, { cat: "immigration", fecha: "02/12/2027" }]),
    "DI: FOLLOW UP DOCS BY FEB/12/2027 - VER NOTA 02/01/2026 (09:00)");
  /* ya enviados siguen necesitando seguimiento */
  assert.equal(t([{ cat: "income", fecha: "03/01/2027", enviado: true }]), "DI: FOLLOW UP DOCS BY MAR/01/2027 - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t([{ cat: "income", fecha: "02/12/2027", enviado: true }, { cat: "immigration", fecha: "03/01/2027" }]),
    "DI: FOLLOW UP DOCS BY FEB/12/2027 - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t([]), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00)");
});

test("task FOLLOW UP DOCS: lleva la referencia de pago y las etiquetas al final, como Customer Service", () => {
  const docs = [{ cat: "income", fecha: "03/01/2027" }];
  ["PAYMENT", "NO PAYMENT", "PAYMENT NOT VERIFIED", "NO PREMIUM"].forEach((estado) => {
    assert.equal(N.buildTask(make({ ini: "DI", line: "oc", outcome: "enviada", docs, pagoEstado: estado, obsTags: ["URGENT", "CRONIC"] })),
      "DI: FOLLOW UP DOCS BY MAR/01/2027 - VER NOTA 02/01/2026 (09:00) " + estado + " CRONIC URGENT");
  });
  const w = N.warnings(make({ ini: "DI", line: "oc", outcome: "enviada", docs, prima: "25" }));
  assert.ok(w.some((x) => /Task: falta la referencia de pago/.test(x)));
});

test("task: referencia de pago, dependiente y etiquetas al final", () => {
  const t = (extra) => N.buildTask(make(Object.assign({ ini: "DI", line: "oc", outcome: "enviada" }, extra)));
  assert.equal(t({}), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00)");
  assert.equal(t({ pagoEstado: "PAYMENT" }), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) PAYMENT");
  assert.equal(t({ pagoEstado: "PAYMENT NOT VERIFIED" }), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) PAYMENT NOT VERIFIED");
  assert.equal(t({ pagoEstado: "NO PREMIUM", obsTask: "urgent" }), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) NO PREMIUM URGENT");
  /* etiquetas finales de selección múltiple, siempre en el mismo orden */
  assert.equal(t({ pagoEstado: "PAYMENT", obsTags: ["URGENT", "CRONIC"] }), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) PAYMENT CRONIC URGENT");
  assert.equal(N.buildTask(make({ ini: "FV", line: "mc", outcome: "enviada", obsTags: ["CRONIC"] })), "FV: MC MANTENIMIENTO - VER NOTA 02/01/2026 (09:00) CRONIC");
  assert.deepEqual(C.OBS_TAGS, ["CRONIC", "URGENT"]);
  assert.ok(C.TASK_TAGS.some((x) => x.v === "CRONIC"), "también en la pestaña Tasks");
  /* ya no hay casilla de dependiente: la nota va siempre en el perfil del principal */
  assert.equal(t({ dep: true, pagoEstado: "PAYMENT" }), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) PAYMENT");
  assert.equal(t({ taskId: "oc_cs_dep" }), "DI: FOLLOW UP CUSTOMER SERVICE DEP - VER NOTA 02/01/2026 (09:00)", "sigue disponible a mano");
  /* en 12 horas, como en los templates: 2:30 PM sale (02:30) */
  assert.equal(t({ hora: "14:30" }), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (02:30)");
});

test("task: elegido a mano del catálogo", () => {
  assert.equal(N.buildTask(make({ ini: "MA", line: "oc", outcome: "enviada", taskId: "md_fu", review: true })),
    "MA: FOLLOW UP MEDICAID - VER NOTA 02/01/2026 (09:00) REVIEW");
  assert.equal(N.buildTask(make({ ini: "PD", line: "oc", outcome: "enviada", taskId: "tx_oe", taxYear: "2026", fecha: "01/01/2026", hora: "11:00" })),
    "PD: FOLLOW UP OPEN ENROLLMENT TAX 2026 - VER NOTA 01/01/2026 (11:00)");
  assert.equal(N.buildTask(make({ ini: "FV", line: "mc", outcome: "enviada", taskId: "in_home" })), "FV: HOME VISIT");
  assert.equal(N.buildTask(make({ ini: "ER", taskOwner: "DI", line: "oc", outcome: "pendiente", net: {} })), "DI: FOLLOW UP CONSENT - VER NOTA 02/01/2026 (09:00)");
});

test("catálogo de tasks: iniciales, fecha, hora y etiquetas personalizables", () => {
  const f = (id, o) => N.formatTask(N.taskById(id), o);
  assert.equal(f("oc_cs", { owner: "di", fecha: "2/1/26", hora: "9", tags: ["NO PREMIUM", "urgent"] }),
    "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) NO PREMIUM URGENT");
  assert.equal(f("md_fu", { owner: "MA", fecha: "02/01/2026", tags: ["REVIEW"] }), "MA: FOLLOW UP MEDICAID - VER NOTA 02/01/2026 (09:00) REVIEW");
  assert.equal(f("mc_lost", { owner: "FV", fecha: "02/01/2026", metodo: "LETTER", intento: "3" }), "FV: FOLLOW UP LETTER MC 3 - VER NOTA 02/01/2026 (09:00)");
  assert.equal(f("tx_pay", { owner: "PD", fecha: "01/01/2026", hora: "11:00", taxYear: "2026" }), "PD: FOLLOW UP PAY PENDING TAX 2026 - VER NOTA 01/01/2026 (11:00)");
  assert.equal(f("in_home", { owner: "FV", tags: ["URGENT"] }), "FV: HOME VISIT");
  assert.equal(f("ad_deceased", { owner: "JI" }), "DECEASED");
  /* las nueve secciones del documento, en su orden */
  assert.deepEqual([...new Set(C.TASKS.map((t) => t.cat))], ["Medicare (MC)", "Medicaid (MC)", "Medicaid (OC)", "Supp",
    "Life Insurance", "Marketplace (OC)", "Taxes", "Independientes", "Admin (solo JI)"]);
  assert.equal(new Set(C.TASKS.map((t) => t.id)).size, C.TASKS.length, "ids únicos");
});

/* ---------------------------------------------------------------- nota -- */

test("nota: Obamacare enviada como el template OBAMACARE APP", () => {
  const note = N.buildNote(make({
    ini: "ER", fecha: "05/22/2025", line: "oc", outcome: "enviada", gestion: "cambio", anio: "2026", genero: "a",
    nombres: "JANNEL", apellidos: "BLANCO",
    personas: [{ titular: true, taxes: true, cobertura: true, ingreso: "40000" },
               { nombre: "PEDRO BLANCO", taxes: true, cobertura: false }, { nombre: "ANA BLANCO", taxes: true, cobertura: false }],
    appId: "7562778005", estado: "Active", compania: "UnitedHealthcare", plan: "UHC Silver-D Value", efectiva: "08/01/2026",
    prima: "139.08", periodo: "None", agente: "Ana Torres", agenteIni: "LI", plataforma: "HealthSherpa", cuentaMkpl: "no",
    net: { eligibility: true }
  }));
  assert.equal(note, [
    "ER_05/22/2025: Se actualiza app OC 2026 con UHC.",
    "Sus ingresos anuales son $40,000. Son 3 en los taxes (Jannel, Pedro, Ana) y 1 pidiendo cobertura (Jannel).",
    "ID#: 7562778005   Status: Active",
    "Se inscribe en plan: UHC Silver-D Value",
    "Inicia cobertura: 08/01/2026",
    "Premium: $139.08",
    "Enrollment Period: None",
    "NPN: LI",
    "MKPL no pide docs.",
    "No hay cuenta MKPL creada. La app se hizo con HealthSherpa.",
    "Docs en mi folder del NETW: Eligibility Letter."
  ].join("\n"));
});

test("nota: quien el MKPL envió a Medicaid o CHIP no pide cobertura, y la nota dice a qué programa va", () => {
  const personas = [{ titular: true, taxes: true, cobertura: true },
    { nombre: "ROSA DIAZ", taxes: true, cobertura: true },
    { nombre: "LEO DIAZ", taxes: true, cobertura: false, referido: "Medicaid" },
    { nombre: "IVAN DIAZ", taxes: true, cobertura: false, referido: "Medicaid" },
    { nombre: "NOA DIAZ", taxes: true, cobertura: false, referido: "CHIP" }];
  assert.match(N.buildNote(make({ line: "oc", outcome: "enviada", gestion: "nueva", personas })),
    /\nSon 5 en los taxes \(Beatriz, Rosa, Leo, Ivan, Noa\) y 2 pidiendo cobertura \(Beatriz, Rosa\)\. El MKPL envió a Leo e Ivan a Medicaid y a Noa a CHIP\.\n/);
  assert.match(N.buildNote(make({ line: "oc", outcome: "pendiente", gestion: "nueva", personas })),
    /\nSolicitan cobertura: 2 \(Beatriz, Rosa\)\.\nEl MKPL envió a Leo e Ivan a Medicaid y a Noa a CHIP\.(\n|$)/);
  /* si el agente le vuelve a pedir cobertura, la nota ya no lo manda a Medicaid */
  const leoPide = personas.map((p) => p.nombre === "LEO DIAZ" ? Object.assign({}, p, { cobertura: true }) : p);
  assert.match(N.buildNote(make({ line: "oc", outcome: "enviada", gestion: "nueva", personas: leoPide })),
    / y 3 pidiendo cobertura \(Beatriz, Rosa, Leo\)\. El MKPL envió a Ivan a Medicaid y a Noa a CHIP\.\n/);
  /* nadie enviado: la nota queda como siempre */
  assert.doesNotMatch(N.buildNote(make({ line: "oc", outcome: "enviada", gestion: "nueva", personas: personas.slice(0, 2) })), /Medicaid|CHIP/);
});

test("nota: ingresos por persona, documentos pedidos y pago", () => {
  const note = N.buildNote(make({
    line: "oc", outcome: "enviada", gestion: "renovacion", personas: familia, plataforma: "MKPL", prima: "25.4",
    docs: [{ cat: "income", persona: "BEATRIZ DIAZ", fecha: "2/12/27", enviado: true, doc: "Pay stub" },
           { cat: "immigration", persona: "JUAN CARLOS DIAZ", fecha: "03/01/2027" }],
    pagoEstado: "PAYMENT", pagoMetodo: "Tarjeta CC", autopay: "On"
  }));
  assert.match(note, /\nSus ingresos anuales son \$32,000 \(Beatriz \$25,000, Juan \$7,000\)\. Son 3 en los taxes \(Beatriz, Juan, Ana\) y 2 pidiendo cobertura \(Beatriz, Juan\)\.\n/);
  assert.match(note, /\nMKPL pide docs:\n- Ingresos \(Beatriz\) - fecha límite 02\/12\/2027 - Enviado: Pay stub\n- Estatus migratorio \(Juan\) - fecha límite 03\/01\/2027 - Pendiente\n/);
  assert.match(note, /\nLa app se hizo en el MKPL\.\nPago: Realizado - \$25\.40 el 02\/01\/2026 - Tarjeta CC\nAutoPay: On/);
});

test("nota: solo Pago confirmado escribe en la nota; los demás estados van solo en el task", () => {
  ["NO PAYMENT", "PAYMENT NOT VERIFIED", "NO PREMIUM"].forEach((estado) => {
    const d = make({ ini: "DI", line: "oc", outcome: "enviada", plataforma: "MKPL", prima: "25.4",
      pagoEstado: estado, pagoMonto: "25.4", pagoFecha: "02/10/2026", autopay: "On" });
    const note = N.buildNote(d);
    assert.doesNotMatch(note, /\nPago:/, estado);
    assert.doesNotMatch(note, /\nAutoPay:/, estado);
    assert.equal(N.buildTask(d), "DI: FOLLOW UP CUSTOMER SERVICE - VER NOTA 02/01/2026 (09:00) " + estado);
  });
  const supp = (estado) => N.buildNote(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Accident",
    compania: "Allstate", prima: "12.89", pagoEstado: estado, pagoMetodo: "CC", autopay: "On" }));
  assert.doesNotMatch(supp("NO PAYMENT"), /\nPago:|\nAutoPay:/);
  assert.match(supp("PAYMENT"), /\nPago: Realizado - \$12\.89 el 02\/01\/2026 - CC\nAutoPay: On/);
  /* sin fecha del pago va la de la nota; con fecha, la suya */
  assert.match(N.buildNote(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Accident", compania: "Allstate",
    prima: "12.89", pagoEstado: "PAYMENT", pagoMetodo: "CC", pagoFecha: "02/03/2026" })), /\nPago: Realizado - \$12\.89 el 02\/03\/2026 - CC/);
});

test("nota: Cambios lista lo que quedó distinto de los PDF", () => {
  const note = N.buildNote(make({
    line: "oc", outcome: "enviada", gestion: "renovacion", appId: "4412345678", hogarPdf: true,
    personas: [
      { titular: true, taxes: true, cobertura: true, ingreso: "$25,000.00", estatus: "residente", dob: "03/14/1985",
        orig: { taxes: true, cobertura: true, ingreso: "$32,000.00", dob: "03/14/1985" } },
      { nombre: "JUAN CARLOS DIAZ", taxes: true, cobertura: false, ingreso: "", orig: { nombre: "JUAN CARLOS DIAZ", taxes: true, cobertura: true } },
      { nombre: "ANA DIAZ", parentesco: "Hijo/a", taxes: true, cobertura: true, dob: "5/2/2020", estatus: "ciudadano" }
    ],
    quitados: ["PEDRO DIAZ"],
    direccion: "456 Oak Ave, Miami, FL 33125", base: { direccion: "123 Main St, Miami, FL 33101" },
    clienteTel: "(305) 555-0199", clienteEmail: ""
  }));
  assert.ok(note.includes([
    "Son 3 en los taxes (Beatriz, Juan, Ana) y 2 pidiendo cobertura (Beatriz, Ana).",
    "Cambios:",
    "- Beatriz: ingreso anual $25,000 (antes $32,000), estatus Residente",
    "- Juan: no pide cobertura",
    "- Se agrega a ANA DIAZ (Hijo/a), DOB 05/02/2020, estatus Ciudadano",
    "- Se quita a PEDRO DIAZ",
    "- Dirección: 456 Oak Ave, Miami, FL 33125 (antes 123 Main St, Miami, FL 33101)",
    "- Teléfono: (305) 555-0199",
    "ID#: 4412345678"
  ].join("\n")), note);
  /* sin datos de un PDF solo cuentan dirección, teléfono, email, estatus y DOB */
  const manual = N.buildNote(make({ line: "oc", outcome: "enviada", personas: familia, clienteEmail: "bea@example.com" }));
  assert.match(manual, /\nCambios:\n- Email: bea@example\.com\n/);
  assert.doesNotMatch(manual, /Se agrega/);
  const otro = N.buildNote(make({ line: "oc", outcome: "enviada", personas: [{ titular: true, taxes: true, cobertura: true, estatus: "otro", estatusOtro: "TPS" }] }));
  assert.match(otro, /\nCambios:\n- Beatriz: estatus TPS\n/);
  assert.doesNotMatch(N.buildNote(make({ line: "oc", outcome: "enviada", personas: familia })), /Cambios/);
  assert.doesNotMatch(N.buildNote(make({ line: "oc", outcome: "cancelada", clienteTel: "(305) 555-0199" })), /Cambios/);
  const pend = N.buildNote(make({ line: "oc", outcome: "pendiente", personas: familia, clienteTel: "(305) 555-0199" }));
  assert.match(pend, /\nSolicitan cobertura: 2 \(Beatriz, Juan\)\.\nCambios:\n- Teléfono: \(305\) 555-0199\n/);
});

test("nota: pendiente como el template de cotización, con varios planes", () => {
  const d = make({
    ini: "ER", fecha: "11/09/2026", line: "oc", outcome: "pendiente", gestion: "nueva", genero: "a", hora: "14:30",
    nombres: "DAMARYS", apellidos: "BLANCO", personas: [{ titular: true, taxes: true, cobertura: true, ingreso: "22590" }],
    plataforma: "MKPL", efectiva: "01/01/2027", agenteIni: "", agente: "",
    planes: [{ compania: "Ambetter", plan: "Everyday Bronze", prima: "0" }, { compania: "Oscar", plan: "Silver Simple", prima: "45" }],
    net: {}
  });
  assert.equal(N.buildNote(d), [
    "ER_11/09/2026: Se conversa con la cliente (02:30), nos indicó que desea cotizar con los siguientes datos:",
    "PROCESAR POR EL PORTAL: MARKETPLACE.",
    "Income: $22,590.",
    "En taxes: 1 (Damarys).",
    "Solicitan cobertura: 1 (Damarys).",
    "Se explica y da detalles de los planes cotizados:",
    "Compañía_Plan: Ambetter_Everyday Bronze - $0",
    "Compañía_Plan: Oscar_Silver Simple - $45",
    "Inicia cobertura: 01/01/2027",
    "Carta de consentimiento enviada."
  ].join("\n"));
  /* plan elegido y consent firmado en una llamada */
  const sel = Object.assign({}, d, { planes: [Object.assign({}, d.planes[0], { sel: true }), d.planes[1]], net: { consent: true } });
  const note = N.buildNote(sel);
  assert.match(note, /desea aplicar con los siguientes datos:/);
  assert.match(note, /Compañía_Plan: Ambetter_Everyday Bronze - \$0 \(SELECCIONADO\)/);
  assert.match(note, /\nSe firmó la carta de consentimiento en línea, app pendiente\.$/);
  assert.match(N.buildNote(Object.assign({}, sel, { canal: "Walk In" })), /\nSe firmó la carta de consentimiento en la oficina, app pendiente\.$/);
  /* revisará los planes: la cotización cierra la nota; el consent todavía no se envía ni se firma */
  const ofi = N.buildNote(Object.assign({}, sel, { canal: "Walk In", revisaPlanes: true }));
  assert.match(ofi, /desea cotizar/);
  assert.match(ofi, /\nSe le entrega la cotización para que revise los planes\.$/);
  assert.doesNotMatch(ofi, /consentimiento/);
  const envia = N.buildNote(Object.assign({}, d, { revisaPlanes: true }));
  assert.match(envia, /\nInicia cobertura: 01\/01\/2027\nSe le envía la cotización para que revise los planes\.$/);
  assert.doesNotMatch(envia, /consentimiento/);
  /* con un solo plan cotizado, la cotización es para que revise el plan */
  const uno = N.buildNote(Object.assign({}, d, { planes: [d.planes[0]], revisaPlanes: true }));
  assert.match(uno, /\nSe le envía la cotización para que revise el plan\.$/);
  const unoOfi = N.buildNote(Object.assign({}, d, { planes: [d.planes[0], { compania: "", plan: "" }], canal: "Walk In", revisaPlanes: true }));
  assert.match(unoOfi, /\nSe le entrega la cotización para que revise el plan\.$/);
  assert.equal(N.buildSms(sel), "", "Pendiente no lleva SMS");
});

test("nota: cancelación con motivo y My Plans & Programs (CANCELLED)", () => {
  const d = make({ ini: "ER", line: "oc", outcome: "cancelada", gestion: "renovacion", genero: "a", compania: "UHC",
    personas: familia, motivoCancel: "Otro", motivoOtro: "Se mudó de estado", net: { plans: true } });
  assert.equal(N.buildNote(d), [
    "ER_02/01/2026: Se cancela la renovación OC 2026 con UHC a solicitud de la cliente.",
    "Motivo: Se mudó de estado",
    "Miembros en la cancelación: 2 (Beatriz, Juan).",
    "NPN: LI",
    "Docs en mi folder del NETW: My Plans & Programs (CANCELLED)."
  ].join("\n"));
  assert.equal(N.buildReport(d), "QXXXX - Diaz, Beatriz - Renew OC UHC 2026_Cancelled - Call (LI) +1");
  assert.equal(N.buildFileNames(d)[0].name, "Diaz, Beatriz - OC_My Plans & Programs UHC 2026 FEB CANCELLED");
  assert.match(N.buildNote(Object.assign({}, d, { motivoCancel: "Demasiado caro" })), /\nMotivo: Demasiado caro\n/);
});

test("Reporte de una cancelación TERMINATED: _Terminated; la CANCELLED sigue con _Cancelled", () => {
  const base = { ini: "ER", line: "oc", outcome: "cancelada", gestion: "renovacion", genero: "a", compania: "UHC",
    personas: familia, motivoCancel: "Otro", motivoOtro: "Se mudó de estado" };
  const term = make(Object.assign({}, base, { tipoCancel: "terminated", fechaTermino: "03/31/2026" }));
  assert.equal(N.buildReport(term), "QXXXX - Diaz, Beatriz - Renew OC UHC 2026_Terminated - Call (LI) +1");
  const canc = make(Object.assign({}, base, { tipoCancel: "cancelled" }));
  assert.equal(N.buildReport(canc), "QXXXX - Diaz, Beatriz - Renew OC UHC 2026_Cancelled - Call (LI) +1");
  /* recuperada y terminada: las dos marcas, en el mismo orden de siempre */
  assert.equal(N.buildReport(Object.assign({}, term, { recuperado: true })), "QXXXX - Diaz, Beatriz - Renew OC UHC 2026_Recovered_Terminated - Call (LI) +1");
});

test("nota: Medicare enviada como el template MEDICARE", () => {
  const note = N.buildNote(make({
    ini: "ER", line: "mc", outcome: "enviada", gestion: "nueva", nombres: "ANGEL", apellidos: "CASO",
    mbi: "6cx0x98vt11", parteA: "04/01/2025", parteB: "11/01/2025", compania: "Humana", medicaid: "12345678",
    plan: "Humana Gold Plus H1036-217-000 (HMO)", confirmacion: "0G3VPC082Z", soaFecha: "02/01/2026",
    periodoMC: "SEP", motivoSepMC: "DST - Disaster", efectiva: "10/01/2026", pcp: "Carmen M Fernandez (Millennium)",
    agente: "Ana Torres", agenteIni: "LI", net: { soa: true, appsummary: true }
  }));
  assert.equal(note, [
    "ER_02/01/2026: Se conversa con el cliente (09:00), se procesa app de MC con Humana.",
    "Name: Caso, Angel",
    "MC #: 6CX0X98VT11",
    "PART A: 04/01/2025",
    "PART B: 11/01/2025",
    "Plan: Humana Gold Plus H1036-217-000 (HMO)",
    "App ID: 0G3VPC082Z",
    "Election Period: SEP (DST - Disaster)",
    "Fecha de efectividad: 10/01/2026",
    "Medicaid ID: 12345678",
    "PCP: Carmen M Fernandez (Millennium)",
    "Premium: $0.00",
    "SOA firmado: 02/01/2026",
    "NPN: LI",
    "Docs en mi folder del NETW: SOA, App."
  ].join("\n"));
  /* la prima solo se escribe cuando el plan tiene prima */
  const conPrima = N.buildNote(make({ line: "mc", outcome: "enviada", tienePrima: true, prima: "45" }));
  assert.match(conPrima, /\nPremium: \$45\.00\n/);
  assert.doesNotMatch(N.buildNote(make({ line: "mc", outcome: "enviada", tienePrima: false, prima: "45" })), /\$45/);
  /* sin colaborador ni pendiente en Medicare */
  assert.doesNotMatch(N.buildNote(make({ line: "mc", outcome: "enviada", pendiente: "algo", fechaSeg: "02/03/2026", colaboradorNombre: "MY ACCESS" })),
    /Pendiente:|Seguimiento:|Colaborador:/);
});

test("nota: Medicare sin cambios con el plan al final y solo el SOA", () => {
  const d = make({ ini: "ER", fecha: "11/14/2026", line: "mc", outcome: "sincambio", anio: "2027", canal: "Appointment", modalidad: "telefónica",
    hora: "09:00", plan: "Humana Gold Plus H1036-077 (HMO)", mbi: "1EG4TE5MK73", medicaid: "123", compania: "Humana", efectiva: "01/01/2027",
    pcp: "Dr. X", pendiente: "algo", net: { soa: true, appsummary: true } });
  assert.equal(N.buildNote(d), [
    "ER_11/14/2026: Se atiende al cliente en cita telefónica (09:00), se revisan los beneficios de su plan para 2027 y decide mantenerse en su plan actual - Humana Gold Plus H1036-077 (HMO)",
    "Docs en mi folder del NETW: SOA."
  ].join("\n"));
  assert.deepEqual(N.networkOf(d).map((n) => n.k), ["soa"]);
  assert.equal(N.buildSms(d), "", "sin SMS");
  const w = N.warnings(make({ line: "mc", outcome: "sincambio", codigoQ: "" }), "");
  assert.ok(w.some((x) => /nombre del plan/.test(x)));
  assert.ok(!w.some((x) => /código Q|compañía|año del plan/.test(x)));
});

/* sin el teléfono de la agencia en Ajustes, el SMS sale sin la línea Oficina */
test("avisos: falta el teléfono de la oficina de la agencia del caso", () => {
  const re = /Falta el teléfono de la oficina de ATH Insurance en Ajustes/;
  const d = make({ line: "oc", outcome: "enviada", oficina: "ATH Insurance", telefono: "", firmaNombre: "Laura Ibarra", firmaTel: "(239) 555-0100" });
  assert.ok(N.warnings(d, "").some((x) => re.test(x)));
  assert.ok(!/Oficina:/.test(N.buildSms(d)));
  assert.ok(!N.warnings(Object.assign({}, d, { telefono: "(239) 555-0199" }), "").some((x) => /teléfono de la oficina/.test(x)));
  /* una gestión sin SMS no lo necesita */
  assert.ok(!N.warnings(make({ line: "mc", outcome: "sincambio", oficina: "ATH Insurance", telefono: "" }), "").some((x) => /teléfono de la oficina/.test(x)));
});

test("nota: suplementario como el template ACCIDENTE", () => {
  const note = N.buildNote(make({
    ini: "ER", line: "supp", outcome: "enviada", gestion: "nueva", producto: "Accident", genero: "a",
    compania: "Allstate", plan: "Enhancer AME 17500", poliza: "2037288957", efectiva: "08/21/2026", prima: "12.89",
    beneficiario: "Sparling, Bryan (father)", pagoEstado: "PAYMENT", pagoMetodo: "CC", autopay: "On",
    agente: "Daniel Rivas", agenteIni: "ER",
    /* ya no van en Suplementario */
    appId: "APP-998877", tipoPlan: "DPPO", colaboradorNombre: "My Access", notas: "Llamar el lunes", fechaSeg: "02/03/2026", pendiente: "Firma"
  }));
  assert.equal(note, [
    "ER_02/01/2026: Se procesa app de Accidente de Allstate, plan Enhancer AME 17500, para la cliente.",
    "Effective Date: 08/21/2026",
    "Monthly Premium: $12.89",
    "Policy #: 2037288957",
    "Beneficiario: Sparling, Bryan (father)",
    "Pago: Realizado - $12.89 el 02/01/2026 - CC",
    "AutoPay: On",
    "NPN: ER"
  ].join("\n"));
  /* Members: solo los nombres de pila de quienes tienen cobertura */
  const family = N.buildNote(make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Hospital", nombres: "RAUL", apellidos: "GAVELA",
    compania: "Golden Rule", personas: [{ titular: true, cobertura: true, dob: "01/02/1980" }, { nombre: "MARIA GAVELA", cobertura: true },
      { nombre: "LUIS GAVELA", cobertura: true }, { nombre: "ANA GAVELA", cobertura: false }] }));
  assert.match(family, /^LI_02\/01\/2026: Se procesa app de Hospital de GR para el cliente, Maria y Luis\.$/m);
  const kids = N.buildNote(make({ line: "supp", outcome: "enviada", gestion: "renovacion", producto: "Dental", compania: "Cigna",
    personas: [{ titular: true, cobertura: false }, { nombre: "MARIA DIAZ", cobertura: true }] }));
  assert.match(kids, /^LI_02\/01\/2026: Se renueva app de Dental de Cigna para Maria\.$/m);
});

test("nota: el HRA hecho agrega su línea en Medicare, con el cliente en español o en inglés", () => {
  const extra = { gestion: "nueva", compania: "Humana", net: { soa: true }, botonRojo: false, hra: true };
  ["enviada", "sincambio"].forEach((outcome) => {
    ["es", "en"].forEach((idioma) => {
      const note = N.buildNote(make(Object.assign({ line: "mc", outcome, idioma }, extra)));
      assert.match(note, /\nSe completó el HRA \(Health Risk Assessment\)\.\nDocs en mi folder del NETW: SOA\.$/, outcome + "/" + idioma);
    });
  });
  /* sin la casilla no hay línea, y en Obamacare o Suplementario tampoco */
  assert.doesNotMatch(N.buildNote(make(Object.assign({ line: "mc", outcome: "enviada" }, extra, { hra: false }))), /HRA/);
  ["oc", "supp"].forEach((line) => {
    assert.doesNotMatch(N.buildNote(make(Object.assign({ line, outcome: "enviada" }, extra))), /HRA/, line);
  });
});

test("nota: el botón rojo solo cierra una aplicación enviada y el task nunca va en la nota", () => {
  const extra = { gestion: "nueva", compania: "UHC", net: {}, botonRojo: true };
  ["oc", "mc", "supp"].forEach((line) => {
    const sent = N.buildNote(make(Object.assign({ line, outcome: "enviada" }, extra)));
    assert.match(sent, /Se reporta en el botón rojo\.$/, line);
    assert.doesNotMatch(sent, /Task:/, line);
  });
  [["oc", "pendiente"], ["oc", "cancelada"], ["mc", "sincambio"], ["supp", "cotizacion"]].forEach(([line, outcome]) => {
    assert.doesNotMatch(N.buildNote(make(Object.assign({ line, outcome }, extra))), /botón rojo|Task:/, line + "/" + outcome);
  });
  assert.doesNotMatch(N.buildNote(make(Object.assign({ line: "oc", outcome: "enviada" }, extra, { botonRojo: false }))), /botón rojo/);
});

test("nota: NPN con las iniciales del agente; quién habló y quién procesó si no es quien escribe", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", agente: "Ana Torres", agenteIni: "LI", net: {} });
  assert.match(N.buildNote(d), /\nNPN: LI(\n|$)/);
  assert.doesNotMatch(N.buildNote(d), /Habló|Colaborador/);
  assert.match(N.buildNote(Object.assign({}, d, { talkerNombre: "Rosa Mendez", colaboradorNombre: "My Access" })),
    /\nNPN: LI\nHabló con el cliente: ROSA MENDEZ\nColaborador: MY ACCESS/);
});

test("nota: todas empiezan igual", () => {
  Object.keys(C.LINES).forEach((line) => C.LINES[line].outcomes.forEach((o) => {
    const note = N.buildNote(make({ line, outcome: o.id, gestion: C.LINES[line].gestiones[0].v, net: {} }));
    assert.match(note.split("\n")[0], /^LI_02\/01\/2026: Se [a-záéíóú]+ /, line + "/" + o.id);
  }));
  /* Obamacare ya no lleva pendiente ni seguimiento */
  assert.doesNotMatch(N.buildNote(make({ line: "oc", outcome: "pendiente", gestion: "nueva", pendiente: "algo", fechaSeg: "02/03/2026", net: {} })), /Pendiente:|Seguimiento:/);
});

test("nota: al cliente / del cliente según el género", () => {
  const walk = (genero) => N.buildNote(make({ line: "oc", outcome: "pendiente", canal: "Walk In", genero, net: {} })).split("\n")[0];
  assert.match(walk("o"), /Se atiende al cliente en la oficina \(09:00\)/);
  assert.match(walk("a"), /Se atiende a la cliente en la oficina \(09:00\)/);
  const cancel = (genero) => N.buildNote(make({ line: "oc", outcome: "cancelada", compania: "UHC", genero })).split("\n")[0];
  assert.match(cancel("o"), /a solicitud del cliente\.$/);
  assert.match(cancel("a"), /a solicitud de la cliente\.$/);
});

test("hora exacta en la nota y en punto o y media de antes en el task", () => {
  const d = make({ line: "oc", outcome: "pendiente", hora: "09:34" });
  assert.match(N.buildNote(d), /\(09:34\)/);
  assert.match(N.buildTask(d), /VER NOTA 02\/01\/2026 \(09:30\)$/);
  const d2 = make({ line: "oc", outcome: "pendiente", hora: "14:13" });
  assert.match(N.buildNote(d2), /\(02:13\)/);
  assert.match(N.buildTask(d2), /VER NOTA 02\/01\/2026 \(02:00\)$/);
});

test("nota: hora de revisión en 12 horas; Suplementario ya no lleva seguimiento", () => {
  const tarde = N.buildNote(make({ line: "supp", outcome: "cotizacion", producto: "Dental", hora: "15:00" }));
  assert.match(tarde, /^LI_02\/01\/2026: Se conversa con el cliente \(03:00\), desea cotizar /);
  assert.doesNotMatch(tarde, /Seguimiento/);
  assert.match(N.buildTask(make({ line: "supp", outcome: "cotizacion", hora: "15:00" })), /VER NOTA 02\/01\/2026 \(03:00\)$/);
  const seg = N.buildNote(make({ line: "supp", outcome: "cotizacion", producto: "Dental", fechaSeg: "02/03/2026" }));
  assert.doesNotMatch(seg, /Seguimiento|Pendiente/);
});

test("nota: cotización de suplementario con los miembros y la fecha efectiva estimada", () => {
  const d = make({ line: "supp", outcome: "cotizacion", gestion: "nueva", producto: "Dental", compania: "Cigna", plan: "Dental Plus",
    prima: "30", efectiva: "03/01/2026", appId: "APP-1", poliza: "POL-1", tipoPlan: "DHMO",
    personas: [{ titular: true, cobertura: true }, { nombre: "MARIA DIAZ", cobertura: true }] });
  assert.equal(N.buildNote(d), [
    "LI_02/01/2026: Se conversa con el cliente (09:00), desea cotizar seguro dental para el cliente y Maria.",
    "Se explica y da detalles del plan cotizado:",
    "Compañía_Plan: Cigna_Dental Plus - $30.00",
    "Fecha efectiva estimada: 03/01/2026"
  ].join("\n"));
  /* solo el titular: no hace falta nombrarlo */
  assert.match(N.buildNote(make({ line: "supp", outcome: "cotizacion", producto: "Dental" })), /desea cotizar seguro dental\.$/m);
});

test("nota: sin acentos cuando se pide", () => {
  const note = N.buildNote(make({ line: "oc", outcome: "pendiente", gestion: "nueva", planes: [{ compania: "Ambetter", plan: "Bronze" }], net: {} }), { sinAcentos: true });
  assert.doesNotMatch(note, /[áéíóúñÁÉÍÓÚÑ]/);
  assert.match(note, /Compania_Plan: Ambetter/);
});

/* ----------------------------------------------------------------- SMS -- */

test("SMS: lleva la oficina, el nombre del cliente y el teléfono", () => {
  const sms = N.buildSms(make({ line: "oc", outcome: "cancelada", gestion: "nueva", anio: "2027", compania: "UHC", oficina: "ATH Insurance" }));
  assert.equal(sms, "Hola Beatriz, le saluda el equipo de ATH Insurance. Su seguro de Obamacare 2027 con UHC quedó cancelado según lo solicitado. Cualquier duda, estamos a la orden.");
  const tel = N.buildSms(make({ line: "supp", outcome: "cotizacion", gestion: "nueva", producto: "Dental", oficina: "QAgency", telefono: "(305) 555-0100" }));
  assert.match(tel, /^Hola Beatriz, le saluda el equipo de QAgency\. .* Cualquier duda, llámenos al \(305\) 555-0100\.$/);
  Object.keys(C.LINES).forEach((line) => C.LINES[line].outcomes.forEach((o) => {
    const s = N.buildSms(make({ line, outcome: o.id, oficina: "QAgency" }));
    if (o.noSms) { assert.equal(s, "", line + "/" + o.id); return; }
    if (line === "oc" && o.id === "enviada") { assert.match(s, /^Estimado Beatriz: Somos QAgency Insurance\. /); return; }
    if (o.id === "enviada") { assert.match(s, /^Estimado Beatriz:\nSomos QAgency Insurance\. /, line + "/" + o.id); return; }
    assert.match(s, /^Hola Beatriz, le saluda el equipo de QAgency\. \S/, line + "/" + o.id);
    assert.doesNotMatch(s, /undefined|null|NaN/, line + "/" + o.id);
  }));
});

test("SMS Obamacare enviada: formato de la agencia en español e inglés", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "renovacion", anio: "2027", nombres: "MIGUEL", genero: "o", oficina: "QAgency",
    compania: "FLORIDA BLUE", plan: "myBlue Essentials Silver 27M07-01C", efectiva: "1/1/2027", prima: "85.4",
    firmaNombre: "DANIEL RIVAS", firmaTel: "(239) 282-4226", telefono: "(239) 205-2047" });
  assert.equal(N.buildSms(d), [
    "Estimado Miguel: Somos QAgency Insurance. Hemos renovado su seguro de salud 2027 con Florida Blue.",
    "Plan: myBlue Essentials Silver 27M07-01C",
    "Inicio: 01/01/2027",
    "Premium: $85.40/mes",
    "Revise su email y para cualquier duda, comuníquese de inmediato con nosotros. Saludos Daniel Rivas",
    "Directo: (239) 282-4226",
    "Oficina: (239) 205-2047",
    "🎁 ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!"
  ].join("\n"));
  assert.equal(N.buildSms(Object.assign({}, d, { idioma: "en", oficina: "ATH Insurance", plan: "myBlue Bronze 2129", prima: "850.58" })), [
    "Dear Miguel:",
    "We are ATH Insurance. We have renewed your 2027 health insurance with Florida Blue.",
    "Plan: myBlue Bronze 2129",
    "Start: 01/01/2027",
    "Premium: $850.58/month",
    "Please check your email and, if you have any questions, contact us right away. Best regards",
    "Daniel Rivas",
    "Direct: (239) 282-4226",
    "Office: (239) 205-2047",
    "🎁 For every 4 people you refer to us, you get a GIFT CARD!"
  ].join("\n"));
  /* aplicación nueva para una cliente, sin plan, fecha, prima, firma ni teléfonos */
  assert.equal(N.buildSms(make({ line: "oc", outcome: "enviada", gestion: "nueva", genero: "a", oficina: "QAgency", compania: "Ambetter", anio: "2027" })), [
    "Estimada Beatriz: Somos QAgency Insurance. Hemos completado su inscripción al seguro de salud 2027 con Ambetter.",
    "Revise su email y para cualquier duda, comuníquese de inmediato con nosotros. Saludos",
    "🎁 ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!"
  ].join("\n"));
  assert.match(N.buildSms(make({ line: "oc", outcome: "enviada", gestion: "nueva", idioma: "en", compania: "Ambetter", anio: "2027" })),
    /^Dear Beatriz:\nWe are QAgency Insurance\. We have completed your 2027 health insurance enrollment with Ambetter\.\n/);
  assert.match(N.buildSms(make({ line: "oc", outcome: "enviada", gestion: "cambio", idioma: "en", compania: "UHC", anio: "2027" })),
    /^Dear Beatriz:\nWe are QAgency Insurance\. We have updated your 2027 health insurance with UnitedHealthcare\.\n/);
  assert.match(N.buildSms(make({ line: "oc", outcome: "enviada", gestion: "cambio", compania: "UHC", anio: "2027" })),
    /^Estimado Beatriz: Somos QAgency Insurance\. Hemos actualizado su seguro de salud 2027 con UnitedHealthcare\.\n/);
});

test("SMS Medicare enviada: formato oficial de la agencia en español e inglés", () => {
  const d = make({ line: "mc", outcome: "enviada", gestion: "nueva", anio: "2027", nombres: "MIGUEL ANGEL", genero: "o", oficina: "ATH Insurance",
    compania: "HUMANA", plan: "Gold Plus - Diabetes and Heart (HMO C-SNP) H1036-311-000", efectiva: "1/1/2027", prima: "0",
    firmaNombre: "ANA RUIZ", firmaTel: "(305) 555-0101", telefono: "(305) 555-0100" });
  assert.equal(N.buildSms(d), [
    "Estimado Miguel:",
    "Somos ATH Insurance. Le confirmamos que su inscripción en Medicare para el 2027 se ha completado con éxito.",
    "Compañía: Humana",
    "Plan: Gold Plus - Diabetes and Heart (HMO C-SNP) H1036-311-000",
    "Fecha de efectividad: 01/01/2027",
    "Para cualquier duda, comuníquese de inmediato con nosotros. Saludos",
    "Ana Ruiz",
    "Directo: (305) 555-0101",
    "Oficina: (305) 555-0100",
    "🎁 ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!"
  ].join("\n"));
  /* la agencia sale de la oficina elegida en Ajustes */
  assert.equal(N.buildSms(Object.assign({}, d, { idioma: "en", oficina: "QAgency" })), [
    "Dear Miguel:",
    "We are QAgency Insurance. We confirm that your 2027 Medicare enrollment has been completed successfully.",
    "Company: Humana",
    "Plan: Gold Plus - Diabetes and Heart (HMO C-SNP) H1036-311-000",
    "Effective date: 01/01/2027",
    "If you have any questions, contact us right away. Regards",
    "Ana Ruiz",
    "Direct: (305) 555-0101",
    "Office: (305) 555-0100",
    "🎁 For every 4 people you refer to us, you get a GIFT CARD!"
  ].join("\n"));
  /* sin año del plan, el de la fecha efectiva; sin ninguno de los dos, sin año */
  assert.match(N.buildSms(Object.assign({}, d, { anio: "", efectiva: "2/1/2027" })), /su inscripción en Medicare para el 2027 se ha completado/);
  assert.match(N.buildSms(Object.assign({}, d, { anio: "", efectiva: "", idioma: "en" })), /We confirm that your Medicare enrollment has been completed successfully\./);
  /* una cliente, sin compañía, plan, fecha, firma ni teléfonos */
  assert.equal(N.buildSms(make({ line: "mc", outcome: "enviada", gestion: "cambio", anio: "2027", genero: "a", oficina: "QAgency" })), [
    "Estimada Beatriz:",
    "Somos QAgency Insurance. Le confirmamos que su inscripción en Medicare para el 2027 se ha completado con éxito.",
    "Para cualquier duda, comuníquese de inmediato con nosotros. Saludos",
    "🎁 ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!"
  ].join("\n"));
});

test("Medicare enviada: el canal abre la nota como en OC", () => {
  const d = make({ line: "mc", outcome: "enviada", gestion: "nueva", compania: "Humana", genero: "a", hora: "14:30" });
  const first = (x) => N.buildNote(Object.assign({}, d, x)).split("\n")[0];
  assert.equal(first({ canal: "Call" }), "LI_02/01/2026: Se conversa con la cliente (02:30), se procesa app de MC con Humana.");
  assert.equal(first({ canal: "Walk In" }), "LI_02/01/2026: Se atiende a la cliente en la oficina (02:30), se procesa app de MC con Humana.");
  assert.equal(first({ canal: "Appointment", modalidad: "Zoom" }), "LI_02/01/2026: Se atiende a la cliente en cita por Zoom (02:30), se procesa app de MC con Humana.");
  assert.equal(first({ canal: "Walk In", gestion: "cambio" }), "LI_02/01/2026: Se atiende a la cliente en la oficina (02:30), se procesa cambio de plan de MC a Humana.");
  /* OC enviada sigue igual */
  assert.equal(N.buildNote(make({ line: "oc", outcome: "enviada", gestion: "nueva", compania: "UHC", canal: "Walk In" })).split("\n")[0], "LI_02/01/2026: Se procesa app OC 2026 con UHC.");
});

test("SMS Medicare enviada: cierra con la gift card de los referidos", () => {
  const d = make({ line: "mc", outcome: "enviada", gestion: "nueva", anio: "2027", oficina: "QAgency", firmaNombre: "ANA RUIZ" });
  assert.match(N.buildSms(d), /\nAna Ruiz\n🎁 ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!$/);
  assert.match(N.buildSms(Object.assign({}, d, { idioma: "en" })), /\nAna Ruiz\n🎁 For every 4 people you refer to us, you get a GIFT CARD!$/);
});

test("SMS Suplementario enviada: formato oficial de la agencia en español e inglés", () => {
  const d = make({ line: "supp", outcome: "enviada", gestion: "nueva", nombres: "ALEIDA", genero: "a", oficina: "ATH Insurance",
    producto: "Hospital", compania: "Golden Rule", plan: "AdvantageGuard Hospital", efectiva: "1/1/2027", prima: "78.03", poliza: "900000123",
    firmaNombre: "ANA RUIZ", firmaTel: "(305) 555-0101", telefono: "(305) 555-0100" });
  assert.equal(N.buildSms(d), [
    "Estimada Aleida:",
    "Somos ATH Insurance. Hemos completado la solicitud de su seguro de hospital con Golden Rule",
    "Plan: AdvantageGuard Hospital",
    "Inicio: 01/01/2027",
    "Premium: $78.03/mes",
    "Policy #: 900000123",
    "Detalles en su email. Si tiene dudas, llámeme de inmediato. Saludos",
    "Ana Ruiz",
    "Directo: (305) 555-0101",
    "Oficina: (305) 555-0100"
  ].join("\n"));
  assert.equal(N.buildSms(Object.assign({}, d, { idioma: "en", oficina: "QAgency" })), [
    "Dear Aleida:",
    "We are QAgency Insurance. We have completed the application for your hospital insurance with Golden Rule",
    "Plan: AdvantageGuard Hospital",
    "Start: 01/01/2027",
    "Premium: $78.03/month",
    "Policy #: 900000123",
    "Details in your email. If you have any questions, call me right away. Regards",
    "Ana Ruiz",
    "Direct: (305) 555-0101",
    "Office: (305) 555-0100"
  ].join("\n"));
  /* cada producto se nombra en los dos idiomas */
  C.LINES.supp.productos.forEach((p) => {
    const es = N.buildSms(make({ line: "supp", outcome: "enviada", producto: p.v, compania: "Allstate" }));
    const en = N.buildSms(make({ line: "supp", outcome: "enviada", producto: p.v, compania: "Allstate", idioma: "en" }));
    assert.match(es, new RegExp("la solicitud de su " + p.sms + " con Allstate\\n"), p.v);
    assert.ok(p.smsEn, p.v + " sin nombre en inglés");
    assert.match(en, new RegExp("the application for your " + p.smsEn + " with Allstate\\n"), p.v);
  });
  /* sin compañía, plan, fecha, prima, póliza, firma ni teléfonos */
  assert.equal(N.buildSms(make({ line: "supp", outcome: "enviada", producto: "Dental", oficina: "QAgency" })), [
    "Estimado Beatriz:",
    "Somos QAgency Insurance. Hemos completado la solicitud de su seguro dental",
    "Detalles en su email. Si tiene dudas, llámeme de inmediato. Saludos"
  ].join("\n"));
});

test("email Obamacare: parte 1 con la póliza y parte 2 con lo que pide el Mercado", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", anio: "2027", compania: "Florida Blue", plan: "myBlue Essentials Silver",
    efectiva: "01/01/2027", prima: "85.4", firmaNombre: "Daniel Rivas", personas: familia,
    docs: [{ cat: "immigration", persona: "JUAN CARLOS DIAZ", fecha: "03/01/2027", enviado: true },
           { cat: "income", persona: "BEATRIZ DIAZ", fecha: "02/12/2027" }] });
  assert.equal(N.buildEmail(d, 1), [
    "Estimado Beatriz:",
    "Adjunto documentos por su póliza del 2027 con Florida Blue, ya la aplicación fue completada.",
    "Cobertura a partir del 01/01/2027",
    "PLAN: myBlue Essentials Silver",
    "Adjuntamos detalles de beneficios del plan",
    "Prima Mensual: $85.40"
  ].join("\n"));
  assert.equal(N.buildEmail(d, 2), [
    "MARKETPLACE SOLICITA:",
    "Pruebas de Estatus Migratorio (Juan), fecha límite 03/01/2027",
    "Pruebas de Ingresos (Beatriz), fecha límite 02/12/2027",
    "",
    "Por favor comuníquese con nosotros por cualquier duda.",
    "",
    "Saludos",
    "Daniel Rivas"
  ].join("\n"));
  const en = Object.assign({}, d, { idioma: "en" });
  assert.equal(N.buildEmail(en, 1), [
    "Dear Beatriz:",
    "Attached are documents for your 2027 policy with Florida Blue, your application is complete.",
    "Effective date: 01/01/2027",
    "PLAN: myBlue Essentials Silver",
    "Attached is a detailed description of your benefits with this plan.",
    "Premium Monthly Payment: $85.40"
  ].join("\n"));
  assert.equal(N.buildEmail(en, 2), [
    "MARKETPLACE IS REQUESTING:",
    "Proof of Immigration Status (Juan), Due Date 03/01/2027",
    "Proof of Income (Beatriz), Due Date 02/12/2027",
    "",
    "Please feel free to contact us, if you have any questions or concerns.",
    "",
    "Best Regards,",
    "Daniel Rivas"
  ].join("\n"));
  /* una sola persona también lleva su nombre; sin persona elegida, no; sin
     documentos pedidos la parte 2 es solo el cierre */
  const one = Object.assign({}, d, { docs: [{ cat: "income", persona: "BEATRIZ DIAZ", fecha: "02/12/2027" }] });
  assert.match(N.buildEmail(one, 2), /^MARKETPLACE SOLICITA:\nPruebas de Ingresos \(Beatriz\), fecha límite 02\/12\/2027\n\n/);
  assert.match(N.buildEmail(Object.assign({}, one, { idioma: "en" }), 2),
    /^MARKETPLACE IS REQUESTING:\nProof of Income \(Beatriz\), Due Date 02\/12\/2027\n\n/);
  assert.match(N.buildEmail(Object.assign({}, d, { docs: [{ cat: "income", persona: "", fecha: "02/12/2027" }] }), 2),
    /^MARKETPLACE SOLICITA:\nPruebas de Ingresos, fecha límite 02\/12\/2027\n\n/);
  assert.equal(N.buildEmail(Object.assign({}, d, { docs: [] }), 2), "Por favor comuníquese con nosotros por cualquier duda.\n\nSaludos\nDaniel Rivas");
  assert.match(N.buildEmail(Object.assign({}, d, { genero: "a" }), 1), /^Estimada Beatriz:\n/);
  assert.equal(N.buildEmail(make({ line: "oc", outcome: "pendiente" }), 1), "", "solo para una app enviada");
  assert.equal(N.buildEmail(make({ line: "mc", outcome: "enviada" }), 2), "");
  assert.ok(C.MKPL_DOCS.every((c) => /^Pruebas de /.test(c.es) && /^Proof of /.test(c.en)), "las 11 en los dos idiomas");
});

test("email Obamacare: asunto, las dos líneas de Tener en cuenta y el teléfono de Customer Service", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", anio: "2027", compania: "Florida Blue", efectiva: "01/01/2027", prima: "85.4", talkerIni: "ER" });
  const en = Object.assign({}, d, { idioma: "en" });
  assert.equal(N.buildEmail(d, "subject"), "ER: APLICACION - OBAMACARE 2027");
  assert.equal(N.buildEmail(en, "subject"), "ER: APPLICATION - OBAMACARE 2027");
  assert.equal(N.buildEmail(Object.assign({}, d, { gestion: "renovacion" }), "subject"), "ER: APLICACION - OBAMACARE 2027");
  assert.equal(N.buildEmail(Object.assign({}, d, { gestion: "cambio" }), "subject"), "ER: ACTUALIZACION - OBAMACARE 2027");
  assert.equal(N.buildEmail(Object.assign({}, en, { gestion: "cambio" }), "subject"), "ER: UPDATE - OBAMACARE 2027");
  /* las iniciales de quien habló con el cliente; sin nadie elegido, XX */
  assert.equal(N.buildEmail(Object.assign({}, d, { talkerIni: "di" }), "subject"), "DI: APLICACION - OBAMACARE 2027");
  assert.equal(N.buildEmail(Object.assign({}, d, { talkerIni: "" }), "subject"), "XX: APLICACION - OBAMACARE 2027");
  /* sin año, el de la cobertura */
  assert.equal(N.buildEmail(Object.assign({}, d, { anio: "" }), "subject"), "ER: APLICACION - OBAMACARE 2027");
  assert.equal(N.buildEmail(d, "keep"), [
    "Si su plan tiene prima a pagar, favor hacer el pago de la prima antes del 01/01/2027 llamando a (800) 352-2583",
    "En caso de no recibir sus tarjetas a la fecha de inicio de la cobertura, debera comunicarse con FLORIDA BLUE para revisar el estatus del envío."
  ].join("\n"));
  assert.equal(N.buildEmail(en, "keep"), [
    "If you have a monthly premium payment, please make sure you make your first payment before 01/01/2027 by calling (800) 352-2583",
    "In case you have not received your Insurance cards by your effective date, you need to contact FLORIDA BLUE to verify your card's delivery status."
  ].join("\n"));
  assert.equal(N.buildEmail(d, "cs"), "(800) 352-2583");
  const tel = (compania) => N.buildEmail(Object.assign({}, d, { compania }), "cs");
  assert.equal(tel("Ambetter"), "(877) 687-1169");
  assert.equal(tel("UnitedHealthcare"), "(888) 200-0405");
  assert.equal(tel("Cigna"), "(866) 494-2111");
  assert.equal(tel("Oscar"), "(855) OSCAR-55");
  assert.match(N.buildEmail(Object.assign({}, d, { compania: "Ambetter" }), "keep"), /debera comunicarse con AMBETTER para revisar/);
  /* sin teléfono conocido: Wellpoint, y Florida Blue fuera de Florida */
  const falta = (extra) => N.warnings(Object.assign({}, d, extra), "").filter((x) => /falta el teléfono de la compañía/i.test(x));
  assert.equal(tel("Wellpoint"), "");
  assert.match(N.buildEmail(Object.assign({}, d, { compania: "Wellpoint" }), "keep"), /llamando a \.\.\.\.\.\.\.\.\.\.\.\n/);
  assert.equal(falta({ compania: "Wellpoint" }).length, 1);
  const ga = { direccion: "100 Peachtree St, Atlanta, GA 30301" };
  assert.equal(N.buildEmail(Object.assign({}, d, ga), "cs"), "");
  assert.equal(falta(ga).length, 1);
  assert.equal(N.buildEmail(Object.assign({}, d, { direccion: "123 Main St, Miami, FL 33101" }), "cs"), "(800) 352-2583");
  assert.equal(falta({}).length, 0);
  assert.equal(falta({ compania: "" }).length, 0, "sin compañía no se avisa del teléfono");
  /* solo en una app de Obamacare enviada */
  ["subject", "keep", "cs"].forEach((p) => {
    assert.equal(N.buildEmail(make({ line: "oc", outcome: "pendiente", compania: "Florida Blue" }), p), "", p);
    assert.equal(N.buildEmail(make({ line: "supp", outcome: "enviada", compania: "Florida Blue" }), p), "", p);
  });
  assert.equal(falta({ outcome: "pendiente" }).length + falta({ outcome: "pendiente", compania: "Wellpoint" }).length, 0);
});

test("email de cotización: Obamacare pendiente que revisará los planes", () => {
  const blue = { compania: "Florida Blue", plan: "Blue Care Silver 1477C", prima: "0" };
  const d = make({ line: "oc", outcome: "pendiente", revisaPlanes: true, efectiva: "01/01/2027", planes: [blue] });
  assert.equal(N.buildEmail(d, 1), [
    "Estimado Beatriz",
    "Adjunto cotizaciones para su plan médico a través de la compañía: FLORIDA BLUE",
    "NOMBRE DEL PLAN: BLUE CARE SILVER 1477C",
    "Prima Mensual: $0.00",
    "Cobertura a partir del 01/01/2027"
  ].join("\n"));
  assert.equal(N.buildEmail(d, 2), "", "una sola parte");
  assert.equal(N.buildEmail(Object.assign({}, d, { idioma: "en" }), 1), [
    "Dear Beatriz",
    "Attached is a quote for an Insurance Health Plan",
    "with the following company: FLORIDA BLUE",
    "Name of the plan: BLUE CARE SILVER 1477C",
    "Monthly Premium Payment: $0.00",
    "Effective Date: 01/01/2027"
  ].join("\n"));
  assert.match(N.buildEmail(Object.assign({}, d, { genero: "a" }), 1), /^Estimada Beatriz\n/);
  /* varios planes de la misma compañía: la compañía una vez y cada plan con su prima */
  const otro = { compania: "Florida Blue", plan: "myBlue Essentials Silver", prima: "45" };
  const dos = Object.assign({}, d, { planes: [blue, otro, { compania: "", plan: "" }] });
  assert.equal(N.buildEmail(dos, 1), [
    "Estimado Beatriz",
    "Adjunto cotizaciones para su plan médico a través de la compañía: FLORIDA BLUE",
    "",
    "NOMBRE DEL PLAN: BLUE CARE SILVER 1477C",
    "Prima Mensual: $0.00",
    "",
    "NOMBRE DEL PLAN: MYBLUE ESSENTIALS SILVER",
    "Prima Mensual: $45.00",
    "",
    "Cobertura a partir del 01/01/2027"
  ].join("\n"));
  assert.equal(N.buildEmail(Object.assign({}, dos, { idioma: "en" }), 1), [
    "Dear Beatriz",
    "Attached are quotes for Insurance Health Plans",
    "with the following company: FLORIDA BLUE",
    "",
    "Name of the plan: BLUE CARE SILVER 1477C",
    "Monthly Premium Payment: $0.00",
    "",
    "Name of the plan: MYBLUE ESSENTIALS SILVER",
    "Monthly Premium Payment: $45.00",
    "",
    "Effective Date: 01/01/2027"
  ].join("\n"));
  /* varias compañías: cada una con sus planes */
  const amb = { compania: "Ambetter", plan: "Everyday Bronze", prima: "12.5" };
  const tres = Object.assign({}, d, { planes: [blue, amb, otro] });
  assert.equal(N.buildEmail(tres, 1), [
    "Estimado Beatriz",
    "Adjunto cotizaciones para su plan médico a través de las compañías:",
    "",
    "Compañía: FLORIDA BLUE",
    "NOMBRE DEL PLAN: BLUE CARE SILVER 1477C",
    "Prima Mensual: $0.00",
    "NOMBRE DEL PLAN: MYBLUE ESSENTIALS SILVER",
    "Prima Mensual: $45.00",
    "",
    "Compañía: AMBETTER",
    "NOMBRE DEL PLAN: EVERYDAY BRONZE",
    "Prima Mensual: $12.50",
    "",
    "Cobertura a partir del 01/01/2027"
  ].join("\n"));
  assert.equal(N.buildEmail(Object.assign({}, tres, { idioma: "en" }), 1), [
    "Dear Beatriz",
    "Attached are quotes for Insurance Health Plans",
    "with the following companies:",
    "",
    "Company: FLORIDA BLUE",
    "Name of the plan: BLUE CARE SILVER 1477C",
    "Monthly Premium Payment: $0.00",
    "Name of the plan: MYBLUE ESSENTIALS SILVER",
    "Monthly Premium Payment: $45.00",
    "",
    "Company: AMBETTER",
    "Name of the plan: EVERYDAY BRONZE",
    "Monthly Premium Payment: $12.50",
    "",
    "Effective Date: 01/01/2027"
  ].join("\n"));
  /* sin marcar «Revisará los planes» o sin planes no hay email; entra en Copiar siguiente */
  assert.equal(N.buildEmail(Object.assign({}, d, { revisaPlanes: false }), 1), "");
  assert.equal(N.buildEmail(Object.assign({}, d, { planes: [] }), 1), "");
  assert.deepEqual(N.copyOrder(d).slice(-1), ["email1"]);
  assert.ok(!N.copyOrder(Object.assign({}, d, { revisaPlanes: false })).includes("email1"));
});

test("email Suplementario: aplicación enviada en español e inglés", () => {
  const d = make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "FLORIDA BLUE (FCL)",
    poliza: "FB123456", efectiva: "12/01/2026", prima: "38.5", firmaNombre: "DANIEL RIVAS" });
  assert.equal(N.buildEmail(d, 1), [
    "Estimado Beatriz",
    "",
    "Se adjunta Aplicación al Plan:",
    "Compañía Florida Blue",
    "ID # FB123456",
    "Cobertura a partir del 12/01/2026",
    "Prima Mensual: $38.50",
    "Le llegará por correo postal la póliza, beneficios.",
    "Cualquier duda u observación se puede comunicar con nosotros.",
    "",
    "Saludos,",
    "Daniel Rivas"
  ].join("\n"));
  assert.equal(N.buildEmail(Object.assign({}, d, { idioma: "en" }), 1), [
    "Dear Beatriz",
    "",
    "We attached the application for:",
    "Company Florida Blue",
    "ID # FB123456",
    "Effective date: 12/01/2026",
    "Monthly Premium: $38.50",
    "Please feel free to contact us, if you have any questions or concerns.",
    "",
    "Best regards,",
    "Daniel Rivas"
  ].join("\n"));
  assert.match(N.buildEmail(Object.assign({}, d, { genero: "a" }), 1), /^Estimada Beatriz\n/);
  /* una sola parte; sin póliza no hay línea de ID */
  assert.equal(N.buildEmail(d, 2), "");
  assert.doesNotMatch(N.buildEmail(Object.assign({}, d, { poliza: "" }), 1), /ID #/);
  assert.match(N.buildEmail(Object.assign({}, d, { compania: "UHC" }), 1), /\nCompañía UnitedHealthcare\n/);
  /* la cotización tiene su propio email (abajo) */
  assert.match(N.buildEmail(make({ line: "supp", outcome: "cotizacion" }), 1), /^Estimado Beatriz\n\nSe envía cotización/);
});

test("SMS: cuenta caracteres y mensajes", () => {
  assert.deepEqual(N.smsInfo("Hola"), { length: 4, parts: 1, unicode: false });
  assert.deepEqual(N.smsInfo("Señor ¿listo?"), { length: 13, parts: 1, unicode: false });
  assert.equal(N.smsInfo("aplicación").unicode, true);
  assert.equal(N.smsInfo("a".repeat(161)).parts, 2);
  assert.equal(N.smsInfo("á".repeat(71)).parts, 2);
});

/* --------------------------------------------------- nombres de archivo -- */

test("nombres de archivo que no cambian: My Plans & Programs, SOA sin cambios y Suplementario", () => {
  const names = (d) => Object.fromEntries(N.buildFileNames(d).map((f) => [f.k, f.name]));
  const oc = names(make({ line: "oc", nombres: "KARLA ALEJANDRA", apellidos: "AGUILAR", fecha: "03/20/2026", compania: "Ambetter", efectiva: "04/01/2026", pagoFecha: "09/01/2026" }));
  assert.equal(oc.plans, "Aguilar, Karla Alejandra - OC_My Plans & Programs Ambetter 2026 APR");

  /* SOA de Medicare sin cambios: sin la compañía */
  const mc = names(make({ line: "mc", outcome: "sincambio", nombres: "ANGEL", apellidos: "CASO", fecha: "09/15/2026", soaFecha: "09/10/2026", compania: "Humana", efectiva: "10/01/2026" }));
  assert.deepEqual(mc, { soa: "Caso, Angel - Medicare_SOA 2026 SEP" });

  const accident = names(make({ line: "supp", producto: "Accident", nombres: "BEATRIZ ELENA", apellidos: "DIAZ", compania: "ALLSTATE", efectiva: "01/01/2027" }));
  assert.equal(accident.appsummary, "Diaz, Beatriz Elena - Accident_Allstate 2027 JAN");

  const dental = names(make({ line: "supp", producto: "Dental", nombres: "ADNIE VIRGEN", apellidos: "TELLEZ ARMAS", compania: "Florida Blue", pagoFecha: "07/02/2026", efectiva: "07/01/2026" }));
  assert.equal(dental.payment, "Tellez Armas, Adnie Virgen - Payment Confirmation - Dental_FB 2026 JUL");
  assert.equal(dental.card, "Tellez Armas, Adnie Virgen - Dental_FB - CARD 2026 JUL");

  const st = names(make({ line: "supp", producto: "Short Term", nombres: "FLORINDA", apellidos: "VARONA DE LA PEÑA", compania: "Golden Rule", efectiva: "12/31/2026" }));
  assert.equal(st.appsummary, "Varona De La Pena, Florinda - Short Term_GR 2026 DEC");
  const life = names(make({ line: "supp", producto: "Life", nombres: "KATHERINA", apellidos: "COLLANTES VASQUEZ", compania: "Occidental", efectiva: "05/15/2026" }));
  assert.equal(life.appsummary, "Collantes Vasquez, Katherina - Life_Occidental 2026 MAY");
});

/* Formatos oficiales de la agencia (Lastname, Firstname OptionalMiddleName - …). */
const cliente = { nombres: "BEATRIZ ELENA", apellidos: "DIAZ", fecha: "11/15/2026" };
const conCliente = (extra) => make(Object.assign({}, cliente, extra));
const fileOf = (extra, k) => (N.buildFileNames(conCliente(extra)).find((f) => f.k === k) || {}).name;

/* En el Open Enrollment (una nota del 1 de noviembre al 15 de enero) el App
   Summary y la carta de elegibilidad llevan solo el año del plan; fuera de
   él, el año y el mes en que se hicieron. */
test("archivo oficial: App Summary (OC) en el Open Enrollment, con el año del plan", () => {
  /* la nota es del 15 de noviembre: aunque la página se imprimiera en octubre */
  assert.equal(fileOf({ line: "oc", anio: "2027", efectiva: "01/01/2027", fechaApp: "10/31/2026" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2027");
  /* sin año del plan: el de la cobertura y, si tampoco hay, el de la nota */
  assert.equal(fileOf({ line: "oc", anio: "", efectiva: "01/01/2027" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2027");
  assert.equal(fileOf({ line: "oc", anio: "", efectiva: "" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2026");
  /* el Open Enrollment empieza el 1 de noviembre y llega hasta el 15 de enero */
  assert.equal(fileOf({ line: "oc", fecha: "11/01/2026", anio: "2027", fechaApp: "11/01/2026" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2027");
  assert.equal(fileOf({ line: "oc", fecha: "01/15/2027", anio: "2027", fechaApp: "01/15/2027" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2027");
  assert.equal(fileOf({ line: "oc", fecha: "01/16/2027", anio: "2027", fechaApp: "01/16/2027" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2027 JAN");
  assert.equal(fileOf({ line: "oc", fecha: "10/31/2026", anio: "2027", fechaApp: "10/31/2026" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2026 OCT");
});

test("archivo oficial: App Summary (OC) fuera del Open Enrollment, con el mes en que se hizo", () => {
  /* el día en que se imprimió la página; sin él, el de la nota */
  assert.equal(fileOf({ line: "oc", fecha: "06/20/2026", anio: "2026", efectiva: "07/01/2026", fechaApp: "06/18/2026" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2026 JUN");
  assert.equal(fileOf({ line: "oc", fecha: "07/02/2026", anio: "2026", efectiva: "08/01/2026", fechaApp: "06/30/2026" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2026 JUN");
  assert.equal(fileOf({ line: "oc", fecha: "06/20/2026", anio: "2026", efectiva: "07/01/2026" }, "appsummary"), "Diaz, Beatriz Elena - OC_App Summary 2026 JUN");
  /* el App de Medicare sigue con el mes en que empieza la cobertura */
  assert.equal(fileOf({ line: "mc", compania: "HUMANA", efectiva: "01/01/2027", fechaApp: "10/31/2026" }, "appsummary"), "Diaz, Beatriz Elena - Medicare_Humana_App 2027 JAN");
});

test("archivo oficial: Consent (OC) con la compañía y el mes de la nota", () => {
  assert.equal(fileOf({ line: "oc", compania: "AMBETTER" }, "consent"), "Diaz, Beatriz Elena - OC_Consent Ambetter 2026 NOV");
  assert.equal(fileOf({ line: "oc", outcome: "pendiente", compania: "AMBETTER" }, "consent"), "Diaz, Beatriz Elena - OC_Consent Ambetter 2026 NOV");
});

test("guardar: fuera del Open Enrollment, cada carta y App Summary con su propia fecha; dos iguales llevan (2)", () => {
  const d = conCliente({ line: "oc", fecha: "06/20/2026", compania: "AMBETTER", anio: "2026", efectiva: "07/01/2026", fechaElig: "06/02/2026" });
  const file = (fields) => ({ res: { fields: fields } });
  assert.deepEqual(N.saveNames(d, "eligibility", [file({ fechaElig: "05/14/2026" }), file({ fechaElig: "06/02/2026" }), file({})]), [
    "Diaz, Beatriz Elena - OC_EligibilityNotice 2026 MAY", "Diaz, Beatriz Elena - OC_EligibilityNotice 2026 JUN",
    /* sin fecha propia, la de la nota (no la de otra carta) */
    "Diaz, Beatriz Elena - OC_EligibilityNotice 2026 JUN (2)"
  ]);
  /* los demás documentos, como siempre: el mismo nombre y (2), (3) */
  assert.deepEqual(N.saveNames(d, "plans", [file({}), file({})]), [
    "Diaz, Beatriz Elena - OC_My Plans & Programs Ambetter 2026 JUL", "Diaz, Beatriz Elena - OC_My Plans & Programs Ambetter 2026 JUL (2)"
  ]);
  assert.deepEqual(N.saveNames(d, "appsummary", [file({ fechaApp: "05/30/2026" })]), ["Diaz, Beatriz Elena - OC_App Summary 2026 MAY"]);
});

test("guardar: en el Open Enrollment, todas las cartas con el año del plan; dos llevan (2)", () => {
  const d = conCliente({ line: "oc", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027", fechaElig: "12/02/2026" });
  const file = (fields) => ({ res: { fields: fields } });
  assert.deepEqual(N.saveNames(d, "eligibility", [file({ fechaElig: "11/14/2026" }), file({ fechaElig: "12/02/2026" }), file({})]), [
    "Diaz, Beatriz Elena - OC_EligibilityNotice 2027", "Diaz, Beatriz Elena - OC_EligibilityNotice 2027 (2)", "Diaz, Beatriz Elena - OC_EligibilityNotice 2027 (3)"
  ]);
  assert.deepEqual(N.saveNames(d, "appsummary", [file({ fechaApp: "10/30/2026" })]), ["Diaz, Beatriz Elena - OC_App Summary 2027"]);
});

test("archivo oficial: Eligibility letter (OC): en el Open Enrollment el año del plan; fuera, el mes de la carta", () => {
  assert.equal(fileOf({ line: "oc", anio: "2027", efectiva: "01/01/2027", fechaElig: "12/02/2026" }, "eligibility"), "Diaz, Beatriz Elena - OC_EligibilityNotice 2027");
  assert.equal(fileOf({ line: "oc", anio: "2027", efectiva: "01/01/2027" }, "eligibility"), "Diaz, Beatriz Elena - OC_EligibilityNotice 2027");
  /* fuera: la fecha de la carta; sin ella, la de la nota */
  assert.equal(fileOf({ line: "oc", fecha: "06/20/2026", anio: "2026", efectiva: "07/01/2026", fechaElig: "06/02/2026" }, "eligibility"), "Diaz, Beatriz Elena - OC_EligibilityNotice 2026 JUN");
  assert.equal(fileOf({ line: "oc", fecha: "08/03/2026", anio: "2026", efectiva: "09/01/2026" }, "eligibility"), "Diaz, Beatriz Elena - OC_EligibilityNotice 2026 AUG");
  /* My Plans & Programs sigue con el mes en que empieza la cobertura */
  assert.equal(fileOf({ line: "oc", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027", fechaElig: "12/02/2026", fechaApp: "12/02/2026" }, "plans"),
    "Diaz, Beatriz Elena - OC_My Plans & Programs Ambetter 2027 JAN");
});

test("archivo oficial: Cancelled OC con el mes en que iba a empezar la cobertura", () => {
  assert.equal(fileOf({ line: "oc", outcome: "cancelada", compania: "AMBETTER", efectiva: "01/01/2027" }, "plans"),
    "Diaz, Beatriz Elena - OC_My Plans & Programs Ambetter 2027 JAN CANCELLED");
});

test("archivo oficial: Terminated OC con el mes en que termina la cobertura", () => {
  const d = conCliente({ line: "oc", outcome: "cancelada", gestion: "cambio", tipoCancel: "terminated", compania: "AMBETTER",
    efectiva: "01/01/2026", fechaTermino: "01/31/2027", motivoCancel: "Seguro por el trabajo", net: { plans: true } });
  assert.deepEqual(N.buildFileNames(d).map((f) => [f.k, f.label, f.name]),
    [["plans", "My Plans & Programs (TERMINATED)", "Diaz, Beatriz Elena - OC_My Plans & Programs Ambetter 2027 JAN TERMINATED"]]);
  assert.match(N.buildNote(d), /\nDocs en mi folder del NETW: My Plans & Programs \(TERMINATED\)\.$/);
  /* sin la fecha de terminación, se avisa */
  assert.ok(N.warnings(Object.assign({}, d, { fechaTermino: "" }), "").some((x) => /fecha de terminación/.test(x)));
  assert.ok(!N.warnings(d, "").some((x) => /fecha de terminación/.test(x)));
});

test("archivo oficial: App MC con la compañía", () => {
  assert.equal(fileOf({ line: "mc", compania: "HUMANA", efectiva: "01/01/2027" }, "appsummary"), "Diaz, Beatriz Elena - Medicare_Humana_App 2027 JAN");
});

test("archivo oficial: SOA de MC con app o cambio lleva la compañía", () => {
  assert.equal(fileOf({ line: "mc", outcome: "enviada", gestion: "nueva", compania: "HUMANA", soaFecha: "11/10/2026" }, "soa"),
    "Diaz, Beatriz Elena - Medicare_Humana_SOA 2026 NOV");
  assert.equal(fileOf({ line: "mc", outcome: "enviada", gestion: "cambio", compania: "HUMANA", soaFecha: "11/10/2026" }, "soa"),
    "Diaz, Beatriz Elena - Medicare_Humana_SOA 2026 NOV");
});

test("archivo oficial: Payment confirmation (OC)", () => {
  assert.equal(fileOf({ line: "oc", compania: "FLORIDA BLUE", pagoFecha: "07/02/2026" }, "payment"),
    "Diaz, Beatriz Elena - Payment Confirmation - OC_FB 2026 JUL");
});

/* Docs Submitted: un archivo por documento enviado, con el mes de la nota. */
const rosa = { line: "oc", outcome: "enviada", nombres: "ROSA", apellidos: "PEREZ LIMA", fecha: "11/15/2026" };
const docsub = (docs, extra) => N.buildFileNames(make(Object.assign({}, rosa, { docs }, extra))).filter((f) => /^docsub/.test(f.k));

test("archivo oficial: Docs submitted (OC) del titular", () => {
  const doc = { cat: "immigration", persona: "ROSA PEREZ LIMA", enviado: true, doc: "Permanent Resident Card, Green Card (I-551)" };
  assert.deepEqual(docsub([doc]).map((f) => [f.k, f.label, f.name]), [[N.docKey(doc), "Docs Submitted: Estatus migratorio",
    "Perez Lima, Rosa - OC_Docs Submitted_Immigration status 2026 NOV"]]);
  /* sin persona, o con solo el nombre de pila del titular, también es del titular */
  assert.equal(docsub([{ cat: "immigration", persona: "", enviado: true }])[0].name, "Perez Lima, Rosa - OC_Docs Submitted_Immigration status 2026 NOV");
  assert.equal(docsub([{ cat: "immigration", persona: "ROSA", enviado: true }])[0].name, "Perez Lima, Rosa - OC_Docs Submitted_Immigration status 2026 NOV");
});

test("archivo oficial: Docs submitted (OC) de un dependiente o cónyuge, con su nombre", () => {
  const doc = { cat: "immigration", persona: "YANET SOTO MESA", enviado: true, doc: "Employment Authorization Card (I-766)" };
  assert.deepEqual(docsub([doc]).map((f) => [f.k, f.label, f.name]), [[N.docKey(doc), "Docs Submitted: Estatus migratorio (Yanet)",
    "Perez Lima, Rosa - OC_Docs Submitted_Yanet_Immigration status 2026 NOV"]]);
});

test("Docs submitted: el documento del titular sigue siendo suyo aunque se corrija el nombre", () => {
  const principal = /- OC_Docs Submitted_Immigration status 2026 NOV$/;
  const leido = { cat: "immigration", persona: "ROSA PEREZ LIMA", enviado: true, titular: true };
  /* con acento o con segundo nombre después de leer el documento */
  assert.match(docsub([leido], { apellidos: "PÉREZ LIMA" })[0].name, principal);
  assert.match(docsub([leido], { nombres: "ROSA MARIA" })[0].name, principal);
  /* leído antes de escribir el nombre del cliente */
  assert.match(docsub([Object.assign({}, leido, { persona: "" })])[0].name, principal);
  /* sin la marca, el nombre se compara sin acentos */
  assert.match(docsub([{ cat: "immigration", persona: "ROSA PÉREZ LIMA", enviado: true }])[0].name, principal);
  /* el de un dependiente sigue siendo suyo */
  assert.match(docsub([{ cat: "immigration", persona: "YANET SOTO MESA", enviado: true, titular: false }])[0].name, /_Yanet_Immigration status/);
});

test("Docs submitted: solo lo enviado, uno por documento, y va a la nota si se marca", () => {
  const titular = { cat: "immigration", persona: "ROSA PEREZ LIMA", enviado: true };
  const dep = { cat: "immigration", persona: "YANET SOTO MESA", enviado: true };
  const pend = { cat: "income", persona: "ROSA PEREZ LIMA", fecha: "02/12/2027" };
  assert.deepEqual(docsub([titular, pend, dep]).map((f) => f.name), [
    "Perez Lima, Rosa - OC_Docs Submitted_Immigration status 2026 NOV",
    "Perez Lima, Rosa - OC_Docs Submitted_Yanet_Immigration status 2026 NOV"]);
  assert.notEqual(N.docKey(titular), N.docKey(dep));
  assert.deepEqual(docsub([pend]), []);
  const d = make(Object.assign({}, rosa, { docs: [dep], net: { [N.docKey(dep)]: true } }));
  assert.match(N.buildNote(d), /\nDocs en mi folder del NETW: Docs Submitted: Estatus migratorio \(Yanet\)\.$/);
});

test("Docs submitted: sin documentos enviados, los archivos de Obamacare no cambian", () => {
  const d = make(Object.assign({}, rosa, { docs: [{ cat: "income", persona: "ROSA PEREZ LIMA" }] }));
  assert.deepEqual(N.buildFileNames(d).map((f) => f.k), ["appsummary", "eligibility", "plans", "payment", "consent"]);
  assert.deepEqual(N.networkOf(d).map((n) => n.k), ["appsummary", "eligibility", "plans", "payment", "consent"]);
});

/* ----------------------------------------------------------- compañías -- */

test("compañías oficiales de Obamacare y Medicare, en el orden de la agencia", () => {
  assert.deepEqual(N.carrierOptions("oc").map((o) => o.l), ["Florida Blue", "BCBS of", "Ambetter", "Wellpoint", "UHC", "Oscar", "Cigna"]);
  assert.deepEqual(N.carrierOptions("mc").map((o) => o.l),
    ["Humana", "UHC", "Aetna", "Florida Blue", "BCBS of", "Healthspring", "Devoted", "Freedom", "Simply"]);
});

test("compañía leída de un documento: su opción oficial, o Otra con el nombre", () => {
  const sel = (line, name) => N.carrierChoice(line, name).sel;
  ["FLORIDA BLUE", "AMBETTER", "WELLPOINT", "UNITED HEALTHCARE", "OSCAR", "CIGNA"].forEach((n) => assert.equal(sel("oc", n), n, n));
  ["HUMANA", "UNITED HEALTHCARE", "AETNA", "FLORIDA BLUE", "HEALTHSPRING", "DEVOTED HEALTH", "FREEDOM HEALTH", "SIMPLY HEALTHCARE"]
    .forEach((n) => assert.equal(sel("mc", n), n, n));
  /* Healthspring ya no es Cigna */
  assert.equal(sel("mc", "CIGNA HEALTHSPRING"), "HEALTHSPRING");
  ["MOLINA", "AVMED", "AETNA CVS HEALTH", "HUMANA"].forEach((n) => assert.equal(sel("oc", n), N.CARRIER_OTHER, n));
  ["WELLCARE", "MOLINA", "CIGNA"].forEach((n) => assert.equal(sel("mc", n), N.CARRIER_OTHER, n));
  assert.deepEqual(N.carrierChoice("mc", "BCBS OF GA"), { sel: "BCBS OF", state: "GA" });
  assert.deepEqual(N.carrierChoice("oc", ""), { sel: "", state: "" });
  /* lo elegido vuelve a ser el nombre que usan la nota, el reporte y los archivos */
  assert.equal(N.carrierFromChoice("mc", "BCBS OF", "ga"), "BCBS OF GA");
  assert.equal(N.carrierFromChoice("mc", "BCBS OF", ""), "BCBS OF");
  assert.equal(N.carrierFromChoice("oc", "AMBETTER", "GA"), "AMBETTER");
});

test("Obamacare fuera de Florida: Blue Cross Blue Shield de otro estado es BCBS of con su estado", () => {
  assert.deepEqual(N.carrierChoice("oc", "BCBS OF NC"), { sel: "BCBS OF", state: "NC" });
  assert.equal(N.carrierFromChoice("oc", "BCBS OF", "nc"), "BCBS OF NC");
  assert.equal(N.carrierShort("oc", "BCBS OF NC"), "BCBS of NC");
  assert.equal(N.carrierName("oc", "BCBS OF NC"), "BCBS of NC");
  assert.equal(fileOf({ line: "oc", compania: "BCBS OF NC", efectiva: "01/01/2027" }, "plans"), "Diaz, Beatriz Elena - OC_My Plans & Programs BCBS of NC 2027 JAN");
  /* leída de un documento */
  const leida = (t) => X.extract("My plans & programs\nPlan ID: 11512NC0400099\n" + t + "\nYou pay $10.00/month", "document.pdf", "oc").fields.compania;
  assert.equal(leida("Blue Cross and Blue Shield of NC"), "BCBS OF NC");
  assert.equal(leida("Blue Cross Blue Shield of Texas"), "BCBS OF TX");
  assert.equal(leida("BlueCross BlueShield of North Carolina"), "BCBS OF NC");
  assert.equal(leida("Blue Cross and Blue Shield of Florida"), "FLORIDA BLUE", "la de Florida es Florida Blue");
  assert.equal(leida("Florida Blue"), "FLORIDA BLUE");
  /* el teléfono de la compañía que trae el documento va en el email, antes que el de la lista */
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", anio: "2027", compania: "BCBS OF NC", efectiva: "01/01/2027" });
  assert.equal(N.buildEmail(d, "cs"), "");
  assert.ok(N.warnings(d, "").some((x) => /falta el teléfono de la compañía \(BCBS of NC\)/.test(x)));
  const conTel = Object.assign({}, d, { telCompania: "1-800-324-4973" });
  assert.equal(N.buildEmail(conTel, "cs"), "(800) 324-4973");
  assert.match(N.buildEmail(conTel, "keep"), /llamando a \(800\) 324-4973\nEn caso .* comunicarse con BCBS OF NC para/);
  assert.ok(!N.warnings(conTel, "").some((x) => /teléfono de la compañía/.test(x)));
  assert.equal(N.buildEmail(Object.assign({}, conTel, { compania: "Florida Blue", direccion: "1 Main St, Atlanta, GA 30301" }), "cs"), "(800) 324-4973");
});

test("BCBS of, Healthspring y Otra en la nota, el reporte y los archivos", () => {
  const d = conCliente({ line: "mc", outcome: "enviada", gestion: "nueva", codigoQ: "1234", compania: "BCBS OF GA",
    efectiva: "01/01/2027", soaFecha: "11/10/2026" });
  assert.match(N.buildNote(d), /^LI_11\/15\/2026: Se conversa con .+, se procesa app de MC con BCBS of GA\.\n/);
  assert.equal(N.buildReport(d), "Q1234 - Diaz, Beatriz Elena - App MC BCBS of GA 2026 - Call (LI)");
  assert.deepEqual(N.buildFileNames(d).map((f) => f.name), [
    "Diaz, Beatriz Elena - Medicare_BCBS of GA_SOA 2026 NOV",
    "Diaz, Beatriz Elena - Medicare_BCBS of GA_App 2027 JAN"
  ]);
  assert.equal(N.carrierShort("mc", "HEALTHSPRING"), "Healthspring");
  assert.equal(N.buildReport(Object.assign({}, d, { compania: "HEALTHSPRING" })), "Q1234 - Diaz, Beatriz Elena - App MC Healthspring 2026 - Call (LI)");
  /* una compañía fuera de la lista va con su nombre */
  assert.equal(fileOf({ line: "oc", compania: "MOLINA", efectiva: "01/01/2027" }, "plans"), "Diaz, Beatriz Elena - OC_My Plans & Programs Molina 2027 JAN");
  assert.equal(fileOf({ line: "mc", compania: "SUNRISE HEALTH", efectiva: "01/01/2027" }, "appsummary"), "Diaz, Beatriz Elena - Medicare_Sunrise Health_App 2027 JAN");
  /* las formas cortas de siempre */
  assert.equal(N.carrierShort("oc", "FLORIDA BLUE"), "FB");
  assert.equal(N.carrierShort("mc", "UNITED HEALTHCARE"), "UHC");
  assert.equal(N.carrierShort("mc", "CIGNA"), "Cigna");
  assert.equal(N.carrierShort("supp", "GOLDEN RULE"), "GR");
});

test("nota de Medicare: NPN y sin Writing ID", () => {
  const note = N.buildNote(make({ line: "mc", outcome: "enviada", gestion: "nueva", agente: "Ana Torres", agenteIni: "LI", escritura: "1234567" }));
  assert.match(note, /\nNPN: LI(\n|$)/);
  assert.doesNotMatch(note, /Writing ID|1234567/);
});

/* -------------------------------------------------------------- avisos -- */

test("documentos del Mercado: las 11 inconsistencias de healthcare.gov", () => {
  assert.deepEqual(C.MKPL_DOCS.map((c) => c.v), ["income", "immigration", "citizenship", "ssn", "esi", "medicaid", "medicare", "aian", "tricare", "va", "peace"]);
  assert.ok(C.MKPL_DOCS.find((c) => c.v === "income").docs.includes("Pay stub"));
  assert.ok(C.MKPL_DOCS.find((c) => c.v === "immigration").docs.includes("Employment Authorization Card (I-766)"));
  assert.ok(C.MKPL_DOCS.every((c) => c.docs.length >= 2));
});

test("avisos de Obamacare: fecha límite, cobertura, conteo de taxes y motivo de cancelación", () => {
  const w = N.warnings(make({ line: "oc", outcome: "enviada", codigoQ: "1", compania: "UHC", pagoEstado: "PAYMENT", hogarDoc: "4",
    personas: [{ titular: true, taxes: true, cobertura: false }], docs: [{ cat: "income", persona: "BEATRIZ DIAZ" }] }), "");
  assert.ok(w.some((x) => /fecha límite de ingresos \(Beatriz\)/.test(x)));
  const sent = N.warnings(make({ line: "oc", outcome: "enviada", docs: [{ cat: "immigration", persona: "BEATRIZ DIAZ", enviado: true }] }), "");
  assert.ok(sent.some((x) => /fecha límite de estatus migratorio/.test(x)), "también si ya se envió");
  assert.ok(w.some((x) => /quién pide cobertura/.test(x)));
  assert.ok(w.some((x) => /indica 4 en los taxes y la lista tiene 1/.test(x)));
  assert.ok(N.warnings(make({ line: "oc", outcome: "cancelada", compania: "UHC" }), "").some((x) => /motivo de la cancelación/.test(x)));
});

test("avisos: faltantes y Seguro Social en la nota", () => {
  const w = N.warnings(make({ line: "oc", outcome: "enviada", ini: "", nombres: "", apellidos: "" }), "SSN 123-45-6789");
  assert.ok(w.some((x) => /quién hace la nota/.test(x)));
  assert.ok(w.some((x) => /nombre del cliente/.test(x)));
  assert.ok(w.some((x) => /código Q/.test(x)));
  assert.ok(w.some((x) => /referencia de pago/.test(x)));
  assert.ok(w.some((x) => /Seguro Social/.test(x)));
  assert.deepEqual(N.warnings(make({ line: "oc", outcome: "pendiente" }), "todo bien"), []);
});

/* ------------------------------------------------------------- fase 1 -- */

test("copiar siguiente: el orden salta lo que la situación no muestra", () => {
  const order = (extra) => N.copyOrder(make(extra));
  assert.deepEqual(order({ line: "oc", outcome: "enviada", gestion: "nueva", compania: "Florida Blue" }),
    ["note", "task", "report", "emailSubject", "email1", "emailKeep", "emailCs", "email2", "sms"]);
  /* sin teléfono de la compañía no hay Customer Service que copiar */
  assert.deepEqual(order({ line: "oc", outcome: "enviada", gestion: "nueva", compania: "Wellpoint" }),
    ["note", "task", "report", "emailSubject", "email1", "emailKeep", "email2", "sms"]);
  assert.deepEqual(order({ line: "supp", outcome: "enviada", gestion: "nueva" }), ["note", "task", "report", "email1", "sms"]);
  assert.deepEqual(order({ line: "supp", outcome: "cotizacion" }), ["note", "task", "email1", "sms"]);
  /* el SMS le dice al cliente que revise el email: va después del email (en Medicare no hay email) */
  assert.deepEqual(order({ line: "mc", outcome: "enviada", gestion: "nueva" }).slice(-1), ["sms"]);
  assert.deepEqual(order({ line: "mc", outcome: "sincambio" }), ["note", "task", "report"]);
  assert.deepEqual(order({ line: "oc", outcome: "pendiente" }), ["note", "task"]);
});

test("enlaces para abrir el SMS y el email con el texto listo", () => {
  assert.equal(N.smsLink("(305) 555-0100", "Hola á"), "sms:+13055550100?body=Hola%20%C3%A1");
  assert.equal(N.smsLink("1 305 555 0100", "x"), "sms:+13055550100?body=x");
  assert.equal(N.smsLink("555-0100", "x"), "", "sin un número completo no hay enlace");
  assert.equal(N.mailtoLink("cliente@example.com", "Línea 1\nLínea 2"), "mailto:cliente@example.com?body=L%C3%ADnea%201%0D%0AL%C3%ADnea%202");
  assert.equal(N.mailtoLink("no es un email", "x"), "");
});

test("nombre de archivo válido en Windows", () => {
  assert.equal(N.safeFileName("Diaz, Beatriz - OC_My Plans & Programs FB 2026 NOV"), "Diaz, Beatriz - OC_My Plans & Programs FB 2026 NOV");
  assert.equal(N.safeFileName('Diaz, Beatriz - Dental_A/B: "Plus"?'), "Diaz, Beatriz - Dental_A-B- -Plus--");
  assert.equal(N.safeFileName("  Diaz.  "), "Diaz");
});

test("carpeta del Network: cada línea usa la suya y, si no tiene, la general", () => {
  assert.deepEqual(N.NET_DIRS, ["general", "oc", "mc", "supp"]);
  const general = { name: "NETW" }, oc = { name: "OC" };
  const own = N.netDirFor({ general: general, oc: oc }, "oc");
  assert.equal(own.key, "oc");
  assert.equal(own.dir, oc);
  const shared = N.netDirFor({ general: general, oc: oc }, "mc");
  assert.equal(shared.key, "general");
  assert.equal(shared.dir, general);
  assert.deepEqual(N.netDirFor({ oc: oc }, "supp"), { key: "general", dir: null });
  assert.deepEqual(N.netDirFor({}, "mc"), { key: "general", dir: null });
});

test("carpeta por documento: la de su clase, si no la de la línea, si no la general", () => {
  assert.deepEqual(N.docKinds("oc").map((k) => k.k), ["appsummary", "eligibility", "plans", "payment", "consent", "docsub", "hoja"]);
  assert.equal(N.docKinds("oc").find((k) => k.k === "hoja").label, "Hoja de cambios");
  assert.deepEqual(N.docKinds("mc").map((k) => k.k), ["soa", "appsummary"]);
  const general = { name: "NETW" }, oc = { name: "OC" }, hoja = { name: "OEP - Hoja de Cambios" }, docs = { name: "Docs" };
  const dirs = { general, oc, "oc:hoja": hoja, "oc:docsub": docs };
  assert.deepEqual(N.netDirFor(dirs, "oc", "hoja"), { key: "oc:hoja", dir: hoja });
  assert.deepEqual(N.netDirFor(dirs, "oc", "docsub:income:ANA-DIAZ"), { key: "oc:docsub", dir: docs }, "un Docs Submitted usa la de su clase");
  assert.deepEqual(N.netDirFor(dirs, "oc", "eligibility"), { key: "oc", dir: oc }, "sin carpeta propia, la de OC");
  assert.deepEqual(N.netDirFor(dirs, "mc", "soa"), { key: "general", dir: general });
  assert.deepEqual(N.netDirFor({ general }, "oc", "hoja"), { key: "general", dir: general });
});

test("ventana flotante: iniciales del cliente, nombre y apellido", () => {
  assert.equal(N.clientInitials({ nombres: "beatriz elena", apellidos: "diaz lopez" }), "BD");
  assert.equal(N.clientInitials({ nombres: "  ángel ", apellidos: "ortiz" }), "ÁO");
  assert.equal(N.clientInitials({ nombres: "Beatriz" }), "B");
  assert.equal(N.clientInitials({ apellidos: "Diaz" }), "D");
  assert.equal(N.clientInitials({}), "");
});

test("Medicare: el teléfono y el email del cliente (para el SOA) no cambian la nota, el SMS ni el reporte", () => {
  ["enviada", "sincambio"].forEach((outcome) => {
    const d = make({ line: "mc", outcome: outcome, gestion: "nueva", compania: "Humana", plan: "Gold Plus", efectiva: "01/01/2027", oficina: "ATH Insurance" });
    const con = Object.assign({}, d, { clienteTel: "(305) 555-0100", clienteEmail: "bea@example.com" });
    assert.equal(N.buildNote(con), N.buildNote(d));
    assert.equal(N.buildSms(con), N.buildSms(d));
    assert.equal(N.buildReport(con), N.buildReport(d));
    assert.deepEqual(N.warnings(con, ""), N.warnings(d, ""));
  });
});

/* Documentos leídos de una carta o de Docs Submitted que entran a la lista
   de documentos (antes en app.js, sin pruebas). */
const hogar = (extra) => Object.assign({
  nombres: "ROSA", apellidos: "PEREZ LIMA", docs: [],
  personas: [{ titular: true, taxes: true, cobertura: true }, { nombre: "YANET SOTO MESA", taxes: true, cobertura: true }]
}, extra);

test("mergeDocs: el documento del titular lleva su nombre y queda marcado como suyo", () => {
  const f = hogar(), sent = [];
  assert.equal(N.mergeDocs(f, [{ cat: "immigration", persona: "ROSA PEREZ LIMA", titular: true, enviado: true, doc: "Permanent Resident Card, Green Card (I-551)" }], sent), 1);
  assert.deepEqual(f.docs, [{ cat: "immigration", persona: "ROSA PEREZ LIMA", fecha: "", enviado: true, doc: "Permanent Resident Card, Green Card (I-551)", auto: true, titular: true, src: "doc:IMMIGRATION|ROSAPEREZLIMA" }]);
  assert.deepEqual(sent, f.docs);
});

test("mergeDocs: sin el nombre del titular la persona queda vacía, no «Sin nombre»", () => {
  const f = hogar({ nombres: "", apellidos: "" }), sent = [];
  N.mergeDocs(f, [{ cat: "income", persona: "", fecha: "02/15/2027" }], sent);
  assert.deepEqual(f.docs, [{ cat: "income", persona: "", fecha: "02/15/2027", enviado: false, doc: "", auto: true, titular: true, src: "doc:INCOME|" }]);
  assert.deepEqual(sent, []);
});

test("mergeDocs: un nombre de pila es de la persona del hogar que empieza así", () => {
  const f = hogar(), sent = [];
  N.mergeDocs(f, [{ cat: "immigration", persona: "YANET", fecha: "01/31/2027" }], sent);
  assert.equal(f.docs[0].persona, "YANET SOTO MESA");
  assert.equal(f.docs[0].titular, false);
});

test("mergeDocs: alguien fuera del hogar entra con su nombre, sin ser el titular", () => {
  const f = hogar(), sent = [];
  N.mergeDocs(f, [{ cat: "ssn", persona: "Diego Ramos" }], sent);
  assert.equal(f.docs[0].persona, "DIEGO RAMOS");
  assert.equal(f.docs[0].titular, false);
});

test("mergeDocs: el documento enviado marca como enviado al que ya estaba pedido, sin repetirlo", () => {
  const f = hogar(), sent = [];
  N.mergeDocs(f, [{ cat: "immigration", persona: "YANET SOTO MESA", fecha: "01/31/2027" }], sent);
  assert.equal(N.mergeDocs(f, [{ cat: "immigration", persona: "YANET SOTO MESA", enviado: true, doc: "Employment Authorization Card (I-766)" }], sent), 1);
  assert.equal(f.docs.length, 1);
  assert.deepEqual(f.docs[0], { cat: "immigration", persona: "YANET SOTO MESA", fecha: "01/31/2027", enviado: true, doc: "Employment Authorization Card (I-766)", auto: true, titular: false, src: "doc:IMMIGRATION|YANETSOTOMESA", from: "YANET SOTO MESA" });
  assert.deepEqual(sent, [f.docs[0]]);
  /* la misma carta otra vez no agrega nada */
  assert.equal(N.mergeDocs(f, [{ cat: "immigration", persona: "YANET SOTO MESA", enviado: true }], []), 0);
  assert.equal(f.docs.length, 1);
});

/* "Upload documents" leído antes que la carta: aún no se sabe el nombre del
   titular, así que su fila queda sin persona; la carta después pide lo mismo
   con fecha y es la misma fila, ya con el nombre. */
test("mergeDocs: el enviado sin nombre del titular y el pedido con fecha son una sola fila", () => {
  const f = hogar({ nombres: "", apellidos: "", net: {} }), sent = [];
  N.mergeDocs(f, [{ cat: "immigration", persona: "ROSA", titular: true, enviado: true, doc: "Permanent Resident Card, Green Card (I-551)" }], sent);
  assert.equal(f.docs[0].persona, "");
  const keyBefore = N.docKey(f.docs[0]);
  f.net[keyBefore] = true;
  const files = [{ res: { net: keyBefore } }];
  f.nombres = "ROSA"; f.apellidos = "PEREZ LIMA";
  assert.equal(N.mergeDocs(f, [{ cat: "immigration", persona: "", fecha: "02/24/2027" }], [], files), 2);
  assert.equal(f.docs.length, 1);
  assert.deepEqual(f.docs[0], { cat: "immigration", persona: "ROSA PEREZ LIMA", fecha: "02/24/2027", enviado: true, doc: "Permanent Resident Card, Green Card (I-551)",
    auto: true, titular: true, src: "doc:IMMIGRATION|" });
  /* su casilla y su archivo de Docs Submitted siguen a la fila */
  assert.deepEqual(f.net, { [N.docKey(f.docs[0])]: true });
  assert.equal(files[0].res.net, N.docKey(f.docs[0]));
  /* al revés: la carta sin nombre primero y el enviado después */
  const g = hogar({ nombres: "", apellidos: "" });
  N.mergeDocs(g, [{ cat: "immigration", persona: "", fecha: "02/24/2027" }], []);
  g.nombres = "ROSA"; g.apellidos = "PEREZ LIMA";
  const sent2 = [];
  N.mergeDocs(g, [{ cat: "immigration", persona: "ROSA", titular: true, enviado: true, doc: "Permanent Resident Card, Green Card (I-551)" }], sent2);
  assert.equal(g.docs.length, 1);
  assert.deepEqual([g.docs[0].persona, g.docs[0].fecha, g.docs[0].enviado], ["ROSA PEREZ LIMA", "02/24/2027", true]);
  assert.deepEqual(sent2, [g.docs[0]]);
});

test("mergeDocs: el documento del titular y el de otra persona del hogar siguen siendo dos filas", () => {
  const f = hogar(), sent = [];
  N.mergeDocs(f, [{ cat: "immigration", persona: "", fecha: "02/24/2027" }], sent);
  N.mergeDocs(f, [{ cat: "immigration", persona: "YANET", enviado: true }], sent);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.titular, x.enviado]), [["ROSA PEREZ LIMA", true, false], ["YANET SOTO MESA", false, true]]);
});

test("mergeDocs: los acentos no cuentan al buscar a la persona", () => {
  const f = hogar({ nombres: "JOSÉ", apellidos: "NÚÑEZ", personas: [{ titular: true }] }), sent = [];
  N.mergeDocs(f, [{ cat: "income", persona: "JOSE NUNEZ" }], sent);
  assert.equal(f.docs[0].persona, "JOSÉ NÚÑEZ");
  assert.equal(f.docs[0].titular, true);
});

/* El aviso de elegibilidad corta los nombres de su tabla (11 letras) y a
   veces trae el apellido entero: "PAOLA SOTO", "LUCIA MARIA", "VALERIA DE". */
const largo = (extra) => Object.assign({
  nombres: "HECTOR", apellidos: "RUIZ MENA", docs: [], net: {},
  personas: [{ titular: true }, { nombre: "LUCIA MARIA RUIZ SOTO" }, { nombre: "PAOLA SOTO LARA" }, { nombre: "VALERIA DE LA PAZ RUIZ SOTO" }]
}, extra);
const cortados = () => [{ cat: "immigration", persona: "PAOLA SOTO", fecha: "03/06/2027" },
  { cat: "immigration", persona: "LUCIA MARIA", fecha: "03/06/2027" }, { cat: "immigration", persona: "VALERIA DE", fecha: "03/06/2027" }];

test("mergeDocs: el nombre cortado del aviso es de la única persona del hogar cuyo nombre empieza así", () => {
  const f = largo(), sent = [];
  N.mergeDocs(f, cortados(), sent);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.titular]),
    [["PAOLA SOTO LARA", false], ["LUCIA MARIA RUIZ SOTO", false], ["VALERIA DE LA PAZ RUIZ SOTO", false]]);
  /* Docs Submitted con el nombre entero marca la misma fila */
  assert.equal(N.mergeDocs(f, [{ cat: "immigration", persona: "LUCIA MARIA RUIZ SOTO", enviado: true, doc: "Passport" }], sent), 1);
  assert.equal(f.docs.length, 3);
  assert.deepEqual([f.docs[1].enviado, f.docs[1].doc], [true, "Passport"]);
  assert.deepEqual(sent, [f.docs[1]]);
  /* el titular con su nombre cortado sigue siendo el titular */
  const g = largo({ nombres: "MARIA JOSEFA", apellidos: "LIMA" });
  N.mergeDocs(g, [{ cat: "income", persona: "MARIA JOSEF", fecha: "03/06/2027" }], []);
  assert.deepEqual([g.docs[0].persona, g.docs[0].titular], ["MARIA JOSEFA LIMA", true]);
});

test("mergeDocs: el nombre cortado no se adivina si dos personas empiezan igual, ni con otro primer nombre", () => {
  const f = largo({ personas: [{ titular: true }, { nombre: "LUCIA MARIA RUIZ SOTO" }, { nombre: "LUCIA MARIANA SOTO" }, { nombre: "VALERIANO DE LEON" }] });
  N.mergeDocs(f, [{ cat: "immigration", persona: "LUCIA MARIA" }, { cat: "immigration", persona: "VALERIA DE" }], []);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.titular]), [["LUCIA MARIA", false], ["VALERIA DE", false]]);
});

/* La carta leída antes del App Summary: todavía no hay hogar, así que las
   filas quedan con el nombre del aviso; cuando llega el hogar pasan a ser de
   cada persona, con su casilla y su archivo de Docs Submitted. */
test("relinkDocs: las filas del aviso leído antes del hogar pasan a la persona del hogar", () => {
  const f = largo({ personas: [{ titular: true }] }), sent = [];
  N.mergeDocs(f, cortados(), sent);
  assert.deepEqual(f.docs.map((x) => x.persona), ["PAOLA SOTO", "LUCIA MARIA", "VALERIA DE"]);
  const keyBefore = N.docKey(f.docs[1]);
  f.net[keyBefore] = true;
  const files = [{ res: { net: keyBefore } }];
  /* sin hogar no hay a quién pasarlas */
  assert.equal(N.relinkDocs(f, files), 0);
  f.personas = largo().personas;
  assert.equal(N.relinkDocs(f, files), 3);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.titular]),
    [["PAOLA SOTO LARA", false], ["LUCIA MARIA RUIZ SOTO", false], ["VALERIA DE LA PAZ RUIZ SOTO", false]]);
  assert.deepEqual(f.net, { [N.docKey(f.docs[1])]: true });
  assert.equal(files[0].res.net, N.docKey(f.docs[1]));
  /* la fila sigue siendo del documento: su origen no cambia */
  assert.equal(f.docs[1].src, N.rowSource("doc", "immigration|LUCIA MARIA"));
  assert.equal(N.relinkDocs(f, files), 0);
  /* el aviso otra vez no repite filas */
  assert.equal(N.mergeDocs(f, cortados(), []), 0);
  assert.equal(f.docs.length, 3);
  /* la fila que el agente borró no vuelve, ni la borrada antes de llegar el hogar */
  N.discardRow(f, f.docs[1]); f.docs.splice(1, 1);
  const h = largo({ personas: [{ titular: true }] });
  N.mergeDocs(h, cortados(), []);
  N.discardRow(h, h.docs[2]); h.docs.splice(2, 1);
  h.personas = largo().personas;
  N.relinkDocs(h, []);
  N.mergeDocs(f, cortados(), []);
  N.mergeDocs(h, cortados(), []);
  assert.deepEqual(f.docs.map((x) => x.persona), ["PAOLA SOTO LARA", "VALERIA DE LA PAZ RUIZ SOTO"]);
  assert.deepEqual(h.docs.map((x) => x.persona), ["PAOLA SOTO LARA", "LUCIA MARIA RUIZ SOTO"]);
});

test("relinkDocs: no toca las filas a mano, las del titular, las que ya son del hogar ni las dudosas", () => {
  const f = largo({ personas: [{ titular: true }, { nombre: "LUCIA MARIA RUIZ SOTO" }, { nombre: "LUCIA MARIANA SOTO" }] });
  f.docs = [
    { cat: "ssn", persona: "PAOLA SOTO", auto: false, titular: false },
    { cat: "income", persona: "", auto: true, titular: true },
    { cat: "immigration", persona: "LUCIA MARIA RUIZ SOTO", auto: true, titular: false },
    { cat: "citizenship", persona: "LUCIA MARIA", auto: true, titular: false }
  ];
  const before = JSON.stringify(f.docs);
  f.personas.push({ nombre: "PAOLA SOTO LARA" });
  assert.equal(N.relinkDocs(f, []), 0);
  assert.equal(JSON.stringify(f.docs), before);
});

test("mergeDocs: una palabra entera del aviso no es el corte de otra más larga", () => {
  /* "MARIA JOSE" tiene 10 letras: no está cortado, así que no es MARIA JOSEFA
     (el aviso la escribe "MARIA JOSEF"); "CARMEN DEL" no es CARMEN DELIA */
  const f = largo({ nombres: "PEDRO", apellidos: "GOMEZ DIAZ",
    personas: [{ titular: true }, { nombre: "MARIA JOSEFA LIMA" }, { nombre: "MARIA GOMEZ" }, { nombre: "CARMEN DELIA SOTO" }] });
  N.mergeDocs(f, [{ cat: "immigration", persona: "MARIA JOSE" }, { cat: "immigration", persona: "CARMEN DEL" }], []);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.titular]), [["MARIA JOSE", false], ["CARMEN DEL", false]]);
  /* el corte de una sola palabra larga, y el nombre cortado con el apellido entero */
  const g = largo({ personas: [{ titular: true }, { nombre: "FRANCISQUITA ROSA LEON" }, { nombre: "VALERIA DE LA PAZ RUIZ SOTO" }] });
  N.mergeDocs(g, [{ cat: "ssn", persona: "FRANCISQUIT" }, { cat: "ssn", persona: "VALERIA DE RUIZ" }], []);
  assert.deepEqual(g.docs.map((x) => x.persona), ["FRANCISQUITA ROSA LEON", "VALERIA DE LA PAZ RUIZ SOTO"]);
});

/* Antes del App Summary el hogar es solo el titular: el documento de la hija
   no puede quedar en el titular por parecerse a su nombre. */
test("mergeDocs: con el hogar sin llegar, el documento de otra persona no pasa al titular", () => {
  const a = largo({ nombres: "MARIA JOSEFA", apellidos: "LIMA", personas: [{ titular: true }] });
  N.mergeDocs(a, [{ cat: "citizenship", persona: "MARIA JOSE" }, { cat: "citizenship", persona: "MARIA JOSEF" }], []);
  assert.deepEqual(a.docs.map((x) => [x.persona, x.titular]), [["MARIA JOSE", false], ["MARIA JOSEFA LIMA", true]]);
  a.personas.push({ nombre: "MARIA JOSE LIMA PEREZ" });
  assert.equal(N.relinkDocs(a, []), 1);
  assert.deepEqual(a.docs.map((x) => [x.persona, x.titular]), [["MARIA JOSE LIMA PEREZ", false], ["MARIA JOSEFA LIMA", true]]);
  /* la letra cortada ("J") es de un nombre de pila, no del apellido del titular */
  const b = largo({ nombres: "ANA MARIA", apellidos: "JIMENEZ", personas: [{ titular: true }] });
  N.mergeDocs(b, [{ cat: "immigration", persona: "ANA MARIA J" }], []);
  assert.deepEqual(b.docs.map((x) => [x.persona, x.titular]), [["ANA MARIA J", false]]);
  b.personas.push({ nombre: "ANA MARIA JOSEFINA PEREZ" });
  N.relinkDocs(b, []);
  assert.deepEqual(b.docs.map((x) => [x.persona, x.titular]), [["ANA MARIA JOSEFINA PEREZ", false]]);
});

/* Los documentos se vuelven a usar al quitar uno (redoDocs): se van las filas
   automáticas y vuelven en el mismo orden. */
const rehacer = (f, pasos) => { f.docs = f.docs.filter((x) => !x.auto); pasos.forEach((p) => p()); };
test("relinkDocs: la fila borrada o marcada como enviada no vuelve repetida al usar los documentos otra vez", () => {
  const f = largo({ personas: [{ titular: true }] }), hogar = largo().personas;
  const aviso = () => N.mergeDocs(f, cortados(), []);
  const resumen = () => { f.personas = hogar; N.relinkDocs(f, []); };
  aviso(); resumen();
  /* el agente marca la de Lucia como enviada y borra la de Valeria */
  f.docs[1].enviado = true; delete f.docs[1].auto;
  N.discardRow(f, f.docs[2]); f.docs.splice(2, 1);
  /* se quita otro documento: el aviso y el App Summary se vuelven a usar */
  f.personas = [{ titular: true }];
  rehacer(f, [aviso, resumen]);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.enviado]), [["LUCIA MARIA RUIZ SOTO", true], ["PAOLA SOTO LARA", false]]);
  /* en el otro orden tampoco */
  rehacer(f, [resumen, aviso]);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.enviado]), [["LUCIA MARIA RUIZ SOTO", true], ["PAOLA SOTO LARA", false]]);
});

test("relinkDocs: un Docs Submitted leído antes del hogar y el aviso son una sola fila", () => {
  const f = largo({ personas: [{ titular: true }] }), sent = [];
  N.mergeDocs(f, [{ cat: "immigration", persona: "LUCIA MARIA RUIZ SOTO", enviado: true, doc: "Passport" }], sent);
  const key = N.docKey(f.docs[0]); f.net[key] = true;
  const files = [{ res: { net: key } }];
  N.mergeDocs(f, cortados(), []);
  assert.equal(f.docs.length, 4);
  f.personas = largo().personas;
  assert.equal(N.relinkDocs(f, files), 3);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.fecha, x.enviado]),
    [["LUCIA MARIA RUIZ SOTO", "03/06/2027", true], ["PAOLA SOTO LARA", "03/06/2027", false], ["VALERIA DE LA PAZ RUIZ SOTO", "03/06/2027", false]]);
  assert.deepEqual(f.net, { [key]: true });
  assert.equal(files[0].res.net, key);
});

test("relinkDocs: la fila revisada sigue pasando a la persona; la que el agente cambió de persona no", () => {
  const f = largo({ personas: [{ titular: true }] });
  N.mergeDocs(f, cortados(), []);
  /* «Están bien» quita auto; el agente eligió a otra persona en la de Valeria */
  f.docs.forEach((x) => { delete x.auto; });
  f.docs[2].persona = "HECTOR RUIZ MENA"; f.docs[2].titular = true;
  f.personas = largo().personas;
  assert.equal(N.relinkDocs(f, []), 2);
  assert.deepEqual(f.docs.map((x) => [x.persona, x.titular]), [["PAOLA SOTO LARA", false], ["LUCIA MARIA RUIZ SOTO", false], ["HECTOR RUIZ MENA", true]]);
});

test("moveDocKey: cambiar la persona de un documento enviado conserva su casilla y su archivo", () => {
  const f = hogar({ net: { "docsub:immigration:YANET": true, plans: true } });
  const files = [{ res: { net: "docsub:immigration:YANET" } }, { res: { net: "plans" } }, { res: null }];
  N.moveDocKey(f, files, "docsub:immigration:YANET", "docsub:immigration:YANET-SOTO-MESA");
  assert.deepEqual(f.net, { plans: true, "docsub:immigration:YANET-SOTO-MESA": true });
  assert.deepEqual(files.map((x) => x.res && x.res.net), ["docsub:immigration:YANET-SOTO-MESA", "plans", null]);
  /* la misma clave no cambia nada */
  N.moveDocKey(f, files, "plans", "plans");
  assert.equal(f.net.plans, true);
});

test("documento que no coincide con el caso: otro cliente, otra compañía u otro número", () => {
  const caso = { nombres: "BEATRIZ", apellidos: "DIAZ", compania: "UHC", confirmacion: "U1234567", appId: "", poliza: "" };
  const humana = { line: "mc", type: "mc_app", fields: { nombres: "Beatriz", apellidos: "Diaz", compania: "Humana", confirmacion: "H7654321" } };
  assert.deepEqual(N.docConflicts(caso, "mc", humana), ["otra compañía (Humana, el caso es de UHC)", "otro App ID (H7654321, el caso tiene U1234567)"]);
  /* la misma compañía escrita de otra forma y el mismo número: coincide */
  assert.deepEqual(N.docConflicts(caso, "mc", { line: "mc", type: "mc_app", fields: { compania: "UnitedHealthcare", confirmacion: "U1234567" } }), []);
  /* otro cliente */
  assert.deepEqual(N.docConflicts(caso, "mc", { line: "mc", type: "mc_soa", fields: { nombres: "Juan", apellidos: "Perez Gil" } }),
    ["otro cliente (JUAN PEREZ GIL, el caso es de BEATRIZ DIAZ)"]);
  /* un apellido de más no es otro cliente */
  assert.deepEqual(N.docConflicts(caso, "mc", { line: "mc", type: "mc_soa", fields: { nombres: "Beatriz Maria", apellidos: "Diaz Lopez" } }), []);
  /* caso vacío: nada que comparar */
  assert.deepEqual(N.docConflicts({}, "mc", humana), []);
  /* otra línea (un dental después de Obamacare): solo se compara el cliente */
  const oc = { nombres: "BEATRIZ", apellidos: "DIAZ", compania: "Ambetter", appId: "1234567890" };
  assert.deepEqual(N.docConflicts(oc, "oc", { line: "supp", type: "supp_app", fields: { nombres: "Beatriz", apellidos: "Diaz", compania: "Ameritas" } }), []);
  /* Obamacare: otro número de aplicación */
  assert.deepEqual(N.docConflicts(oc, "oc", { line: "oc", type: "oc_elig", fields: { appId: "9999999999" } }), ["otro número de aplicación (9999999999, el caso tiene 1234567890)"]);
  /* un comprobante de pago no tiene línea: se compara con la compañía del caso */
  assert.deepEqual(N.docConflicts(oc, "oc", { line: "", type: "pay", fields: { compania: "Oscar" } }), ["otra compañía (Oscar, el caso es de Ambetter)"]);
});

test("Cambios: el teléfono y el email que trajo el App Summary no son un cambio; uno distinto sí", () => {
  const base = { clienteTel: "(305) 555-0147", clienteEmail: "beatriz.diaz@example.com" };
  const same = N.cambios({ line: "oc", base, clienteTel: "305-555-0147", clienteEmail: "Beatriz.Diaz@example.com", personas: [] });
  assert.ok(!same.some((x) => /Teléfono|Email/.test(x)), same.join(" / "));
  const changed = N.cambios({ line: "oc", base, clienteTel: "(786) 555-0199", clienteEmail: "beatriz.diaz@example.com", personas: [] });
  assert.ok(changed.some((x) => /^- Teléfono: \(786\) 555-0199/.test(x)), changed.join(" / "));
});

/* Las personas que trae un App Summary llenan su parentesco, estatus,
   ingreso anual y DOB; lo que el documento dice queda como base, así que lo
   que el agente cambie después sale en Cambios. */
const DOC_HOGAR = [
  { nombre: "ANA TORRES", titular: true, dob: "05/02/1980", estatus: "ciudadano", ingreso: "$42,000.00" },
  { nombre: "LUIS TORRES", dob: "08/21/1978", parentesco: "Cónyuge", estatus: "residente", ingreso: "$22,500.00" },
  { nombre: "SOFIA TORRES", dob: "03/09/2012", parentesco: "Hijo/a", estatus: "ciudadano", ingreso: "$0.00" }
];
const casa = (personas) => ({ nombres: "ANA", apellidos: "TORRES", quitados: [], personas });

test("mergeHousehold: llena los datos de quien ya está y agrega a quien falta", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" },
    { nombre: "LUIS", parentesco: "", taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }]);
  assert.equal(N.mergeHousehold(f, DOC_HOGAR), 3 + 4 + 1);
  const [tit, luis, sofia] = f.personas;
  assert.deepEqual([tit.estatus, tit.ingreso, tit.dob], ["ciudadano", "$42,000.00", "05/02/1980"]);
  assert.deepEqual([luis.nombre, luis.parentesco, luis.estatus, luis.ingreso, luis.dob], ["LUIS", "Cónyuge", "residente", "$22,500.00", "08/21/1978"]);
  assert.equal(luis.auto, undefined);
  assert.deepEqual(luis.filled, { parentesco: 1, estatus: 1, ingreso: 1, dob: 1 });
  assert.deepEqual(sofia, { nombre: "SOFIA TORRES", parentesco: "Hijo/a", taxes: true, cobertura: true, ingreso: "$0.00", estatus: "ciudadano",
    dob: "03/09/2012", auto: true, orig: { nombre: "SOFIA TORRES", taxes: true, cobertura: true, parentesco: "Hijo/a", estatus: "ciudadano", ingreso: "$0.00", dob: "03/09/2012" } });
  assert.equal(f.hogarPdf, true);
  assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), []);
});

test("mergeHousehold: lo que el agente ya escribió se queda, y la diferencia con el documento es un Cambio", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true, ingreso: "$45,000.00", estatus: "", dob: "" },
    { nombre: "LUIS TORRES", parentesco: "Cónyuge", taxes: true, cobertura: true, ingreso: "", estatus: "ciudadano", dob: "" },
    { nombre: "SOFIA TORRES", parentesco: "Hijo/a", taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }]);
  N.mergeHousehold(f, DOC_HOGAR);
  assert.equal(f.personas[0].ingreso, "$45,000.00");
  assert.equal(f.personas[1].estatus, "ciudadano");
  assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), [
    "- Ana: ingreso anual $45,000 (antes $42,000)",
    "- Luis: estatus Ciudadano (antes Residente)"
  ]);
});

/* Quien el MKPL envía a Medicaid o CHIP (la carta de elegibilidad, My Plans &
   Programs) no pide cobertura del Mercado, aunque el App Summary diga que la
   pidió: esos documentos mandan más. */
const leoHijo = { nombre: "LEO TORRES", parentesco: "Hijo/a", cobertura: true };
test("mergeReferidos: quien el MKPL envía a Medicaid no pide cobertura, y el App Summary no se la vuelve a pedir", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }]);
  N.mergeHousehold(f, DOC_HOGAR.concat([leoHijo]), 1);
  assert.equal(N.mergeReferidos(f, [{ nombre: "LEO", programa: "Medicaid" }], 2), 2);
  const leo = f.personas.find((p) => p.nombre === "LEO TORRES");
  assert.deepEqual([leo.taxes, leo.cobertura, leo.referido], [true, false, "Medicaid"]);
  assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), []);
  N.mergeHousehold(f, [leoHijo], 1);
  assert.equal(leo.cobertura, false);
  /* lo que el agente cambia a mano se queda */
  leo.cobertura = true; leo.hand = { cobertura: true };
  N.mergeReferidos(f, [{ nombre: "LEO", programa: "Medicaid" }], 2);
  assert.equal(leo.cobertura, true);
});

test("mergeReferidos: con la carta antes que el App Summary, la persona entra sin cobertura y así se queda", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }]);
  N.mergeReferidos(f, [{ nombre: "LEO", programa: "CHIP" }], 2);
  assert.deepEqual(f.personas.slice(1).map((p) => [p.nombre, p.taxes, p.cobertura, p.referido]), [["LEO", true, false, "CHIP"]]);
  N.mergeHousehold(f, DOC_HOGAR.concat([leoHijo]), 1);
  /* entró solo con el nombre de pila: toma el nombre completo del App Summary */
  assert.deepEqual(f.personas.slice(1).map((p) => [p.nombre, p.cobertura, p.parentesco]),
    [["LEO TORRES", false, "Hijo/a"], ["LUIS TORRES", true, "Cónyuge"], ["SOFIA TORRES", true, "Hijo/a"]]);
});

test("mergeReferidos: solo el nombre de pila vale si una sola persona del hogar, el titular incluido, se llama así", () => {
  const tit = { titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" };
  const dos = casa([tit, { nombre: "LUIS TORRES", taxes: true, cobertura: true }, { nombre: "LUIS PEREZ", taxes: true, cobertura: true }]);
  N.mergeReferidos(dos, [{ nombre: "LUIS", programa: "Medicaid" }], 2);
  assert.deepEqual(dos.personas.map((p) => [p.nombre, p.cobertura, p.referido]),
    [[undefined, true, undefined], ["LUIS TORRES", true, undefined], ["LUIS PEREZ", true, undefined]]);
  /* el titular y su hijo JR se llaman igual: no se sabe cuál es */
  const jr = { nombres: "LUIS", apellidos: "TORRES", quitados: [], personas: [Object.assign({}, tit), { nombre: "LUIS TORRES JR", taxes: true, cobertura: true }] };
  N.mergeReferidos(jr, [{ nombre: "LUIS", programa: "Medicaid" }], 2);
  assert.deepEqual(jr.personas.map((p) => [p.cobertura, p.referido]), [[true, undefined], [true, undefined]]);
  /* el único que se llama así es el titular */
  const solo = { nombres: "LUIS", apellidos: "TORRES", quitados: [], personas: [Object.assign({}, tit), { nombre: "ANA TORRES", taxes: true, cobertura: true }] };
  N.mergeReferidos(solo, [{ nombre: "LUIS", programa: "Medicaid" }], 2);
  assert.deepEqual(solo.personas.map((p) => [p.cobertura, p.referido || ""]), [[false, "Medicaid"], [true, ""]]);
});

test("mergeReferidos: la lista no es el hogar entero, así que no convierte en «Se agrega» a quien se escribió a mano", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" },
    { nombre: "ROSA TORRES", taxes: true, cobertura: true }, { nombre: "LUIS TORRES", taxes: true, cobertura: true }]);
  N.mergeReferidos(f, [{ nombre: "LUIS", programa: "Medicaid" }], 2);
  assert.equal(f.personas[2].cobertura, false);
  assert.ok(!f.hogarPdf);
  assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), []);
});

/* La tabla de asegurados de una aplicación suplementaria (`distintas`): cada
   fila es otra persona, y una fila que no es la del titular nunca es él. */
const hijas = [
  { nombre: "JULIO MENA DUARTE", titular: true, dob: "05/09/1993" },
  { nombre: "MARIA JOSE MENA OCHOA", dob: "03/04/2015" },
  { nombre: "MARIA FERNANDA MENA OCHOA", dob: "08/09/2019" }
];
const julio = (personas, quitados) => ({ nombres: "JULIO", apellidos: "MENA DUARTE", quitados: quitados || [],
  personas: [{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }].concat(personas || []) });
const nombres = (f) => f.personas.slice(1).map((p) => [p.nombre, p.dob]);
const dos = [["MARIA JOSE MENA OCHOA", "03/04/2015"], ["MARIA FERNANDA MENA OCHOA", "08/09/2019"]];

test("mergeHousehold suplementario: dos hermanas con el mismo primer nombre son dos personas", () => {
  const f = julio();
  N.mergeHousehold(f, hijas, 3, false, true);
  N.mergeHousehold(f, hijas, 3, false, true);
  assert.deepEqual(nombres(f), dos);
  assert.deepEqual(f.personas.slice(1).map((p) => p.orig.dob), ["03/04/2015", "08/09/2019"]);
  /* la que ya estaba es la suya, no la de la fila anterior */
  const g = julio([{ nombre: "MARIA FERNANDA MENA OCHOA", taxes: true, cobertura: true, dob: "" }]);
  N.mergeHousehold(g, hijas, 3, false, true);
  assert.deepEqual(nombres(g), [dos[1], dos[0]]);
});

test("mergeHousehold suplementario: es la misma persona solo si las palabras del nombre corto están en el largo", () => {
  /* dos aplicaciones, una por hermana */
  const f = julio();
  N.mergeHousehold(f, [hijas[0], hijas[1]], 3, false, true);
  N.mergeHousehold(f, [hijas[0], hijas[2]], 3, false, true);
  assert.deepEqual(nombres(f), dos);
  /* con iniciales en otra aplicación siguen siendo las dos */
  N.mergeHousehold(f, [{ nombre: "MARIA J MENA OCHOA" }, { nombre: "MARIA F MENA OCHOA" }], 3, false, true);
  assert.equal(f.personas.length, 3);
  /* la escrita a mano es la suya aunque otra fila venga antes */
  const g = julio([{ nombre: "MARIA FERNANDA", taxes: true, cobertura: true, dob: "" }]);
  N.mergeHousehold(g, hijas, 3, false, true);
  assert.deepEqual(nombres(g), [["MARIA FERNANDA", "08/09/2019"], dos[0]]);
  /* quitada con su nombre largo, no vuelve escrita más corta */
  const h = julio([], ["ALBA ROSA MENA OCHOA"]);
  N.mergeHousehold(h, [{ nombre: "ALBA MENA OCHOA" }, { nombre: "ALBA R MENA OCHOA" }], 3, false, true);
  assert.deepEqual(nombres(h), []);
});

test("mergeHousehold suplementario: un hijo llamado como el titular no es el titular", () => {
  const f = julio();
  N.mergeHousehold(f, [{ nombre: "JULIO MENA DUARTE", dob: "03/04/2015", sexo: "o" }], 3, false, true);
  assert.equal(f.personas[0].dob, "");
  assert.deepEqual(nombres(f), [["JULIO MENA DUARTE", "03/04/2015"]]);
});

test("mergeHousehold suplementario: quien está escrito distinto sigue siendo uno, y quitar a una hermana no quita a la otra", () => {
  const f = julio([{ nombre: "MARIA MENA", taxes: true, cobertura: true, dob: "" }]);
  N.mergeHousehold(f, hijas.slice(0, 2), 3, false, true);
  assert.deepEqual(nombres(f), [["MARIA MENA", "03/04/2015"]]);
  const g = julio([], ["MARIA JOSE MENA OCHOA"]);
  N.mergeHousehold(g, hijas, 3, false, true);
  assert.deepEqual(nombres(g), [dos[1]]);
});

test("mergeHousehold: una persona ya confirmada vuelve a revisión solo si el documento trae un dato nuevo", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }]);
  N.mergeHousehold(f, DOC_HOGAR);
  f.personas.forEach((p) => { p.ok = true; });
  /* el mismo documento otra vez: nada nuevo, sigue confirmada */
  N.mergeHousehold(f, DOC_HOGAR);
  assert.ok(f.personas.every((p) => p.ok));
  /* otro documento con otro ingreso para el titular: vuelve a revisión */
  N.mergeHousehold(f, DOC_HOGAR.map((x) => (x.titular ? Object.assign({}, x, { ingreso: "$50,000.00" }) : x)), 2);
  assert.equal(f.personas[0].ingreso, "$50,000.00");
  assert.equal(f.personas[0].ok, undefined);
  assert.ok(f.personas.slice(1).every((p) => p.ok));
});

test("mergeHousehold: a quien el agente quitó no se le vuelve a agregar", () => {
  const f = casa([{ titular: true, taxes: true, cobertura: true }]);
  f.quitados = ["SOFIA TORRES"];
  N.mergeHousehold(f, DOC_HOGAR);
  assert.deepEqual(f.personas.map((p) => p.nombre || "TIT"), ["TIT", "LUIS TORRES"]);
});

const titOnly = () => casa([{ titular: true, taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }]);
const LETTER = [{ titular: true, ingreso: "$64,500.00" }];

test("mergeHousehold: el ingreso del hogar de la carta no se suma al de cada persona del App Summary, en cualquier orden", () => {
  for (const order of [["letter", "app"], ["app", "letter"]]) {
    const f = titOnly();
    order.forEach((d) => d === "letter" ? N.mergeHousehold(f, LETTER, 2, true) : N.mergeHousehold(f, DOC_HOGAR, 1));
    assert.deepEqual(f.personas.map((p) => p.ingreso), ["$42,000.00", "$22,500.00", "$0.00"], order.join(" → "));
    assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), [], order.join(" → "));
  }
});

test("mergeHousehold: con dos aplicaciones gana la última soltada, y lo escrito a mano se queda", () => {
  const f = titOnly();
  N.mergeHousehold(f, [{ titular: true, ingreso: "$30,000.00", dob: "05/02/1980" }], 1);
  f.personas[0].dob = "05/03/1980";
  N.mergeHousehold(f, [{ titular: true, ingreso: "$42,000.00", dob: "05/02/1980" }], 1);
  assert.equal(f.personas[0].ingreso, "$42,000.00");
  assert.equal(f.personas[0].dob, "05/03/1980");
  assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), ["- Ana: DOB 05/03/1980 (antes 05/02/1980)"]);
});

test("mergeHousehold: una aplicación solo del titular deja como cambio a quien se agregue a mano", () => {
  const f = titOnly();
  N.mergeHousehold(f, [DOC_HOGAR[0]], 1);
  f.personas.push({ nombre: "LUIS TORRES", parentesco: "Cónyuge", taxes: true, cobertura: true });
  assert.deepEqual(N.cambios(Object.assign(f, { base: {} })), ["- Se agrega a LUIS TORRES (Cónyuge)"]);
});

test("mergeMembers: la misma persona escrita de otra manera no se repite", () => {
  const f = { nombres: "BEATRIZ MARIA", apellidos: "DIAZ", quitados: [], personas: [{ titular: true, taxes: true, cobertura: true }] };
  N.mergeMembers(f, ["BEATRIZ DIAZ", "JUAN CARLOS DIAZ", "ANA DIAZ"]);
  assert.deepEqual(f.personas.map((p) => p.nombre || "TIT"), ["TIT", "JUAN CARLOS DIAZ", "ANA DIAZ"]);
  const g = { nombres: "LAURA", apellidos: "RAMOS", quitados: [], personas: [{ titular: true, taxes: true, cobertura: true }] };
  N.mergeHousehold(g, [{ nombre: "LAURA RAMOS", titular: true }, { nombre: "DIEGO", parentesco: "Hijo/a" }], 1);
  N.mergeMembers(g, ["LAURA RAMOS", "DIEGO RAMOS"]);
  assert.deepEqual(g.personas.map((p) => p.nombre || "TIT"), ["TIT", "DIEGO"]);
  g.personas[1].nombre = "DIEGO RAMIREZ";
  N.mergeMembers(g, ["LAURA RAMOS", "DIEGO RAMOS"]);
  assert.equal(g.personas.length, 2);
});

test("mergeHousehold: al volver a usar el documento (después de quitar otro) los Cambios siguen", () => {
  const f = titOnly();
  N.mergeHousehold(f, DOC_HOGAR, 1);
  f.personas[1].cobertura = false; delete f.personas[1].auto;
  f.personas[2].nombre = "SOFIA TORREZ"; delete f.personas[2].auto;
  const before = N.cambios(Object.assign(f, { base: {} }));
  assert.deepEqual(before, ["- Luis: no pide cobertura", "- Sofia: nombre SOFIA TORREZ (antes SOFIA TORRES)"]);
  /* lo que hace removeFile con quien queda: sin orig ni filled */
  f.personas.forEach((p) => { delete p.orig; delete p.filled; });
  N.mergeHousehold(f, DOC_HOGAR, 1);
  assert.deepEqual(N.cambios(f), before);
});

test("cambios: el teléfono con o sin el +1 del país es el mismo", () => {
  const d = { line: "oc", base: { clienteTel: "(305) 555-0123" }, personas: [] };
  assert.deepEqual(N.cambios(Object.assign({ clienteTel: "+1 305 555 0123" }, d)), []);
  assert.deepEqual(N.cambios(Object.assign({ clienteTel: "1-305-555-0123" }, d)), []);
  assert.deepEqual(N.cambios(Object.assign({ clienteTel: "(786) 555-0123" }, d)), ["- Teléfono: (786) 555-0123 (antes (305) 555-0123)"]);
});

test("mergeDocs: un documento que el agente borró o cambió de tipo no vuelve al usar los documentos de nuevo", () => {
  const f = hogar(), pedidos = [{ cat: "income", titular: true, fecha: "02/15/2027" }, { cat: "ssn", titular: true, fecha: "02/15/2027" }];
  N.mergeDocs(f, pedidos, []);
  N.discardRow(f, f.docs[1]); f.docs.splice(1, 1);
  f.docs[0].cat = "citizenship"; delete f.docs[0].auto;
  /* lo que hace removeFile: quedan las filas que el agente tocó */
  f.docs = f.docs.filter((x) => !x.auto);
  assert.equal(N.mergeDocs(f, pedidos, []), 0);
  assert.deepEqual(f.docs.map((x) => x.cat), ["citizenship"]);
});

test("NPN: un agente del documento que solo trae el número se anota con el número", () => {
  const d = { line: "mc", outcome: "enviada", agente: "", agenteIni: "", npn: "18765432" };
  assert.match(N.buildNote(d), /^NPN: 18765432$/m);
  assert.match(N.buildNote(Object.assign({}, d, { agente: "LUCIA FERRER CAMPOS" })), /^NPN: LF$/m);
});

/* ---------------------------------------------------- hoja de cambios -- */

const hojaBase = () => make({
  line: "oc", outcome: "pendiente", anio: "2027", codigoQ: "5393", genero: "a", periodo: "OEP", plataforma: "MKPL",
  sheetAgente: "EDUARDO CHINEA", sheetColaborador: "", npnAnterior: "20586009 (FV)", npnSeleccionado: "20586009 (FV)",
  direccion: "910 Apple Ave, Lehigh Acres, FL 33971-6441", clienteTel: "(305) 784-5644", clienteEmail: "mary@example.com", idioma: "es",
  base: { direccion: "910 Apple Ave, Lehigh Acres, FL 33971-6441", clienteTel: "305-784-5644", clienteEmail: "mary@example.com" },
  hogarPdf: true, net: {},
  planes: [{ compania: "AMBETTER", plan: "Clarity Silver", prima: "27.43", sel: true }],
  personas: [
    { titular: true, taxes: true, cobertura: true, ingreso: "$35,000.00", dob: "12/02/1977", estatus: "residente",
      orig: { ingreso: "$35,000.00", dob: "12/02/1977", estatus: "ciudadano" } },
    { nombre: "KATHERINA SERRANO", taxes: true, cobertura: false, dob: "06/02/2006", sexo: "a",
      orig: { nombre: "KATHERINA SERRANO", taxes: true, cobertura: true, dob: "06/02/2006" } }
  ]
});

test("hoja de cambios: los datos del caso como en la hoja de la agencia", () => {
  const s = N.changeSheet(hojaBase());
  assert.equal(s.titulo, "Hoja de cambios · Verificación previa");
  assert.equal(s.anio, "2027");
  assert.equal(s.anioAnterior, "2026");
  assert.equal(s.portal, "MARKETPLACE");
  assert.equal(s.cliente, "Diaz, Beatriz");
  assert.equal(s.codigo, "Q5393");
  assert.equal(s.agente, "Eduardo Chinea");
  assert.equal(s.colaborador, "");
  assert.equal(s.npnAnterior, "20586009 (FV)");
  assert.equal(s.npnSeleccionado, "20586009 (FV)");
  assert.equal(s.consent, "Enviada");
  assert.deepEqual(s.plan, { nombre: "Ambetter · Clarity Silver", prima: "$27.43", inicio: "01/01/2027" });
  assert.equal(s.total, "$35,000.00");
  assert.equal(s.archivo, "Diaz, Beatriz - OC_Change Sheet 2027");
});

test("hoja de cambios: lo resaltado es lo que cambió respecto a los documentos", () => {
  const s = N.changeSheet(hojaBase());
  const [tit, hija] = s.personas;
  assert.equal(tit.sexo, "Femenino");
  assert.equal(tit.estatus, "Residente");
  assert.equal(tit.cambio.estatus, true);
  assert.equal(tit.cambio.ingreso, false);
  assert.equal(tit.cambio.dob, false);
  assert.equal(hija.nombre, "Katherina Serrano");
  assert.equal(hija.sexo, "Femenino");
  assert.equal(hija.cobertura, false);
  assert.equal(hija.cambio.cobertura, true);
  assert.equal(hija.cambio.taxes, false);
  /* el teléfono con otro formato no es un cambio; el email distinto sí */
  const d = hojaBase();
  d.clienteEmail = "otra@example.com";
  const c = N.changeSheet(d).contacto;
  assert.deepEqual(c.map((x) => [x.label, x.cambio]), [["Dirección postal", false], ["Teléfono", false], ["Email", true], ["Idioma", false]]);
});

test("hoja de cambios: persona agregada, quitada, consent recibido y sin plan elegido", () => {
  const d = hojaBase();
  d.personas.push({ nombre: "ELIJAH ORELLANA", taxes: true, cobertura: false, auto: false });
  d.quitados = ["LUIS DIAZ"];
  d.net = { consent: true };
  d.planes = [{ compania: "AMBETTER", plan: "Clarity Silver", prima: "27.43" }, { compania: "OSCAR", plan: "Silver Simple", prima: "30" }];
  d.codigoQ = "";
  d.periodo = "SEP";
  const s = N.changeSheet(d);
  assert.equal(s.personas[2].nuevo, true);
  assert.equal(s.personas[2].cambio.estatus, true);
  assert.deepEqual(s.quitados, ["Luis Diaz"]);
  assert.equal(s.consent, "Recibida");
  assert.equal(s.plan, null);
  assert.equal(s.codigo, "");
  /* un solo plan cotizado es el elegido; fuera de OEP la cobertura no se supone */
  d.planes = d.planes.slice(0, 1);
  assert.equal(N.changeSheet(d).plan.inicio, "");
  assert.equal(N.changeSheet(Object.assign(hojaBase(), { revisaPlanes: true })).consent, "No enviada (revisará los planes)");
});

test("avisos: lo que el agente todavía no eligió ni confirmó (Canal, Código en Zoho, Enrollment Period)", () => {
  const w = N.warnings(make({ line: "oc", outcome: "pendiente", porElegir: ["Canal", "Enrollment Period"] }), "");
  assert.ok(w.includes("Elige o confirma: Canal, Enrollment Period."));
  assert.ok(!N.warnings(make({ line: "oc", outcome: "pendiente", porElegir: [] }), "").some((x) => /Elige o confirma/.test(x)));
});

/* El ingreso de un dependiente solo cuenta si tiene que declarar impuestos
   (healthcare.gov): más que la deducción estándar del año del plan (IRS:
   $16,100 en 2026, $16,600 en 2027). */
test("ingreso del hogar: un dependiente que no tiene que declarar no suma; el cónyuge siempre", () => {
  const casa = (hijo, anio) => make({ line: "oc", outcome: "pendiente", anio, personas: [
    { titular: true, taxes: true, cobertura: true, ingreso: "30000" },
    { nombre: "LUIS PEREZ", parentesco: "Cónyuge", taxes: true, cobertura: true, ingreso: "9000" },
    { nombre: "SOFIA PEREZ", parentesco: "Hijo/a", taxes: true, cobertura: true, ingreso: hijo }] });
  assert.equal(N.ingresoHogar(casa("12000", "2027")), 39000, "hija con $12,000: no declara");
  assert.equal(N.ingresoHogar(casa("16600", "2027")), 39000, "justo en el límite: no declara");
  assert.equal(N.ingresoHogar(casa("16601", "2027")), 55601, "más del límite: declara y suma");
  assert.equal(N.ingresoHogar(casa("16500", "2026")), 55500, "en 2026 el límite es $16,100");
  assert.equal(N.limiteDeclarar({ anio: "2030" }), 16600, "un año sin dato usa el último conocido");
  const d = casa("12000", "2027");
  assert.match(N.buildNote(d), /\nIncome: \$39,000\.\n/);
  assert.ok(N.warnings(d, "").some((x) => /El ingreso de Sofia \(\$12,000\) no suma al hogar/.test(x)));
  assert.ok(!N.warnings(casa("20000", "2027"), "").some((x) => /no suma al hogar/.test(x)));
  /* en la nota de app enviada, el desglose solo lleva lo que suma */
  const env = N.buildNote(Object.assign({}, d, { outcome: "enviada" }));
  assert.match(env, /Sus ingresos anuales son \$39,000 \([^)]*Luis \$9,000\)\./);
  assert.doesNotMatch(env, /Sofia \$12,000/);
});


test("OEP: la cobertura empieza el 01/01 si se procesa hasta el 15 de diciembre, y el 02/01 hasta el 15 de enero", () => {
  assert.equal(N.oepStart("11/01/2026"), "01/01/2027");
  assert.equal(N.oepStart("12/15/2026"), "01/01/2027");
  assert.equal(N.oepStart("12/16/2026"), "02/01/2027");
  assert.equal(N.oepStart("01/10/2027"), "02/01/2027");
  assert.equal(N.oepStart("01/15/2027"), "02/01/2027");
  /* fuera del Open Enrollment no hay fecha que poner */
  assert.equal(N.oepStart("01/16/2027"), "");
  assert.equal(N.oepStart("10/31/2026"), "");
  assert.equal(N.oepStart(""), "");
});

test("Hoja de cambios: solo en Obamacare Pendiente, y no si revisará los planes", () => {
  assert.equal(N.needsSheet({ line: "oc", outcome: "pendiente" }), true);
  assert.equal(N.needsSheet({ line: "oc", outcome: "pendiente", revisaPlanes: true }), false);
  assert.equal(N.needsSheet({ line: "oc", outcome: "enviada" }), false);
  assert.equal(N.needsSheet({ line: "mc", outcome: "enviada" }), false);
});

test("Network: si revisará los planes no hay carta de consentimiento que guardar", () => {
  const d = { line: "oc", outcome: "pendiente", docs: [], net: {} };
  assert.deepEqual(N.networkOf(d).map((n) => n.k), ["consent"]);
  assert.deepEqual(N.networkOf(Object.assign({}, d, { revisaPlanes: true })), []);
  assert.deepEqual(N.buildFileNames(Object.assign({}, d, { revisaPlanes: true })), []);
  /* las demás situaciones siguen igual */
  assert.ok(N.networkOf({ line: "oc", outcome: "enviada", docs: [], net: {}, revisaPlanes: true }).length > 0);
});

test("2027: aviso para revisar el subsidio de quien pide cobertura sin ser ciudadano ni residente", () => {
  const d = { line: "oc", outcome: "pendiente", anio: "2027", nombres: "Ana", apellidos: "Ruiz", ini: "TA", net: {}, docs: [], planes: [],
    personas: [
      { titular: true, taxes: true, cobertura: true, estatus: "permiso" },
      { nombre: "LUIS RUIZ", taxes: true, cobertura: true, estatus: "otro", estatusOtro: "TPS" },
      { nombre: "ROSA RUIZ", taxes: true, cobertura: true, estatus: "residente" },
      { nombre: "PEDRO RUIZ", taxes: true, cobertura: false, estatus: "permiso" },
      { nombre: "EVA RUIZ", taxes: true, cobertura: true, estatus: "ciudadano" },
      { nombre: "JUAN RUIZ", taxes: true, cobertura: true, estatus: "" }
    ] };
  const alert = (x) => N.warnings(x, "").filter((t) => /2027/.test(t));
  assert.deepEqual(alert(d), [
    "Revisa el subsidio de Ana (Permiso de trabajo) y Luis (TPS): desde 2027 solo lo tienen los ciudadanos, los residentes permanentes, los Cuban/Haitian entrants y los migrantes de COFA."
  ]);
  /* un año antes de 2027, otra línea o una cancelación no llevan el aviso */
  assert.deepEqual(alert(Object.assign({}, d, { anio: "2026" })), []);
  assert.deepEqual(alert(Object.assign({}, d, { outcome: "cancelada" })), []);
  assert.deepEqual(alert(Object.assign({}, d, { line: "mc" })), []);
  /* sin año todavía, se avisa igual */
  assert.equal(alert(Object.assign({}, d, { anio: "" })).length, 1);
  /* una sola persona */
  assert.match(alert(Object.assign({}, d, { personas: [d.personas[0]] }))[0], /^Revisa el subsidio de Ana \(Permiso de trabajo\): /);
});

test("agencia: la del agente cuyo NPN se usa; si no tiene, la elegida arriba", () => {
  const ath = { name: "Laura Gomez", npn: "12345678", oficina: "ATH Insurance" };
  assert.equal(N.officeFor(ath, "QAgency"), "ATH Insurance");
  assert.equal(N.officeFor({ name: "Rosa Mendez", npn: "87654321" }, "ATH Insurance"), "ATH Insurance");
  assert.equal(N.officeFor(null, "ATH Insurance"), "ATH Insurance");
  /* sin NPN o con una agencia que no existe, manda la de arriba */
  assert.equal(N.officeFor({ name: "X", npn: "", oficina: "ATH Insurance" }, "QAgency"), "QAgency");
  assert.equal(N.officeFor({ name: "X", npn: "1", oficina: "Otra" }, "QAgency"), "QAgency");
  assert.equal(N.officeFor(null, ""), C.OFFICES[0]);
  /* el SMS se presenta con esa agencia */
  const sms = (oficina) => N.buildSms({ line: "oc", outcome: "enviada", nombres: "Ana", apellidos: "Ruiz", oficina: oficina, net: {}, docs: [] });
  assert.notEqual(sms(N.officeFor(ath, "QAgency")), sms("QAgency"));
});

test("Medicare: la dirección es solo para confirmar, no sale en la nota, el task, el reporte ni los mensajes", () => {
  const dir = "1200 SAMPLE BLVD, NAPLES, FL 34100";
  ["enviada", "pendiente", "sin"].forEach((outcome) => {
    const d = make({ line: "mc", outcome: outcome, gestion: "nueva", compania: "Aetna", direccion: dir });
    const out = [N.buildNote(d), N.buildTask(d), N.buildReport(d), N.buildSms(d), N.buildEmail(d, 1), N.buildEmail(d, 2)];
    out.forEach((t) => assert.doesNotMatch(String(t || ""), /SAMPLE BLVD/i, outcome));
  });
});

test("email: el saludo lleva el primer nombre del titular, o Cliente si no hay nombre", () => {
  const oc = make({ line: "oc", outcome: "enviada", nombres: "MARIA ELENA", genero: "a" });
  assert.match(N.buildEmail(oc, 1), /^Estimada Maria:\n/);
  assert.match(N.buildEmail(Object.assign({}, oc, { idioma: "en" }), 1), /^Dear Maria:\n/);
  assert.match(N.buildEmail(Object.assign({}, oc, { nombres: "" }), 1), /^Estimada Cliente:\n/);
  assert.match(N.buildEmail(Object.assign({}, oc, { nombres: "", idioma: "en" }), 1), /^Dear Client:\n/);
  const supp = make({ line: "supp", outcome: "enviada", nombres: "" });
  assert.match(N.buildEmail(supp, 1), /^Estimado Cliente\n/);
  const cot = make({ line: "oc", outcome: "pendiente", revisaPlanes: true, nombres: "LUIS", planes: [{ compania: "Ambetter", plan: "Silver", prima: "10" }] });
  assert.match(N.buildEmail(cot, 1), /^Estimado Luis\n/);
});

/* El email de la cotización de Suplementario, como las plantillas de la
   agencia de Accidente y de Hospital, en español y en inglés: solo el texto,
   para pegarlo. */
test("email Suplementario: cotización de Accidente y de Hospital, en español e inglés", () => {
  const d = make({ line: "supp", outcome: "cotizacion", producto: "Accident", genero: "a", compania: "UHC",
    plan: "Accident Protection Plus", prima: "24.5", firmaNombre: "IRMA MORA" });
  assert.equal(N.buildEmail(d, 1), [
    "Estimada Beatriz",
    "",
    "Se envía cotización del Plan de Accidente Accident Protection Plus de la compañía UnitedHealthcare",
    "Prima Mensual Estimada: $24.50",
    "Envío Brochure con los detalles y beneficios del plan (Ver adjunto)",
    "",
    "¡Los mejores ahorros son nuestras mejores opciones!",
    "",
    "Cualquier duda u observación se puede comunicar con nosotros de inmediato y hacer su aplicación.",
    "",
    "Saludos,",
    "Irma Mora"
  ].join("\n"));
  assert.equal(N.buildEmail(Object.assign({}, d, { idioma: "en" }), 1), [
    "Dear Beatriz",
    "",
    "Here is your quote for the Accident Plan Accident Protection Plus from UnitedHealthcare",
    "Estimated Monthly Premium: $24.50",
    "Attached is a brochure with the plan's details and benefits (see attachment)",
    "",
    "The best savings are our best options!",
    "",
    "If you have any questions or comments, contact us right away to start your application.",
    "",
    "Best regards,",
    "Irma Mora"
  ].join("\n"));
  const h = make({ line: "supp", outcome: "cotizacion", producto: "Hospital", compania: "UHC", firmaNombre: "IRMA MORA" });
  assert.equal(N.buildEmail(h, 1).split("\n")[2], "Se envía cotización del Plan de Hospital de la compañía UnitedHealthcare");
  assert.equal(N.buildEmail(Object.assign({}, h, { idioma: "en" }), 1).split("\n")[2],
    "Here is your quote for the Hospital Plan from UnitedHealthcare");
  /* sin prima no va la línea de la prima; otro producto se nombra como en el SMS */
  assert.ok(!/Prima Mensual/.test(N.buildEmail(h, 1)));
  assert.equal(N.buildEmail(make({ line: "supp", outcome: "cotizacion", producto: "Dental", compania: "Cigna", plan: "Dental Plus" }), 1).split("\n")[2],
    "Se envía cotización del seguro dental Dental Plus de la compañía Cigna");
  assert.equal(N.buildEmail(make({ line: "supp", outcome: "cotizacion", producto: "Dental", idioma: "en", compania: "Cigna", plan: "Dental Plus" }), 1).split("\n")[2],
    "Here is your quote for the dental insurance Dental Plus from Cigna");
  /* una sola parte */
  assert.equal(N.buildEmail(d, 2), "");
});

/* ---------------------------------------------- adjuntos y Summary of Benefits -- */

test("Copiar adjuntos: solo My Plans & Programs, Eligibility, Docs Submitted y el pago, y solo los marcados", () => {
  const d = make({ line: "oc", outcome: "enviada", compania: "Ambetter", efectiva: "01/01/2027", anio: "2027", fecha: "11/20/2026",
    docs: [{ cat: "income", persona: "BEATRIZ DIAZ", fecha: "02/12/2027", enviado: true }],
    net: { appsummary: true, consent: true, eligibility: true, plans: true, "docsub:income:BEATRIZ-DIAZ": true } });
  const files = N.attachmentFiles(d);
  assert.deepEqual(files.map((f) => f.k), ["eligibility", "plans", "docsub:income:BEATRIZ-DIAZ"]);
  assert.ok(files.every((f) => /^Diaz, Beatriz - OC_.*\.pdf$/.test(f.name)), files.map((f) => f.name).join(" | "));
  assert.equal(N.quotedNames(["a b.pdf", "c.pdf"]), "\"a b.pdf\" \"c.pdf\"");
  /* el pago, si se guardó */
  assert.ok(N.attachmentFiles(Object.assign({}, d, { net: { payment: true } }))[0].name.startsWith("Diaz, Beatriz - Payment Confirmation - OC_"));
  /* nada fuera de App enviada de Obamacare */
  assert.deepEqual(N.attachmentFiles(Object.assign({}, d, { outcome: "pendiente" })), []);
  assert.deepEqual(N.attachmentFiles(Object.assign({}, d, { line: "mc" })), []);
});

test("SoB: nivel de costos compartidos sugerido por el ingreso y la línea de pobreza del año anterior", () => {
  /* 2027 usa la de 2026: $15,960 por una persona, $5,680 por cada otra */
  const csr = (ingreso, extra) => N.csrSuggest(make(Object.assign({ line: "oc", plan: "Clarity Silver", anio: "2027",
    personas: [{ titular: true, taxes: true, cobertura: true, ingreso: String(ingreso) }] }, extra)));
  assert.equal(N.fplFor(1, 2027, "FL"), 15960);
  assert.equal(N.fplFor(3, 2027, ""), 15960 + 2 * 5680);
  assert.equal(N.fplFor(1, 2026, "AK"), 19550);
  assert.equal(csr(23940), "06");
  assert.equal(csr(23941), "05");
  assert.equal(csr(31920), "05");
  assert.equal(csr(39900), "04");
  assert.equal(csr(39901), "01");
  assert.equal(csr(20000, { plan: "Clarity Bronze" }), "01");
  assert.equal(N.csrSuggest(make({ line: "oc", plan: "Clarity Silver", anio: "2027" })), "");
});

test("SoB: el archivo se busca por el HIOS ID y el nivel, no por el nombre del plan", () => {
  const names = ["SBC-49004FL0010031-01-2027.pdf", "SBC-49004FL0010031-05-2027.pdf", "SBC-49004FL0010031-06-2027.pdf",
    "SBC-49004FL0010031-06-2026.pdf", "SBC-49004FL0010032-06-2027.pdf", "Clarity Silver.pdf"];
  const d = make({ line: "oc", plan: "Clarity Silver", planId: "49004FL0010031", anio: "2027",
    personas: [{ titular: true, taxes: true, cobertura: true, ingreso: "30000" }] });
  const m = N.sobMatches(names, d);
  assert.deepEqual(m.map((x) => x.name), ["SBC-49004FL0010031-01-2027.pdf", "SBC-49004FL0010031-05-2027.pdf", "SBC-49004FL0010031-06-2027.pdf"]);
  assert.deepEqual(m.map((x) => x.label), ["Estándar", "CSR 87% AV", "CSR 94% AV"]);
  /* $30,000 para uno es el 188%: -05 */
  assert.equal(N.sobPick(m, d), "SBC-49004FL0010031-05-2027.pdf");
  /* sin ingreso no se adivina */
  assert.equal(N.sobPick(m, Object.assign({}, d, { personas: [] })), "");
  /* si el documento traía el nivel, solo ese */
  assert.deepEqual(N.sobMatches(names, Object.assign({}, d, { planId: "49004FL0010031-06" })).map((x) => x.name), ["SBC-49004FL0010031-06-2027.pdf"]);
  /* un solo archivo del plan: ese */
  assert.equal(N.sobPick(N.sobMatches(["49004FL0010032-06 2027.pdf"], Object.assign({}, d, { planId: "49004FL0010032" })), d), "49004FL0010032-06 2027.pdf");
  assert.deepEqual(N.sobMatches(names, Object.assign({}, d, { planId: "" })), []);
});

test("SoB: el Plan ID se lee dentro del PDF cuando el archivo se llama como el plan (Ambetter/2027/Clarity Silver.pdf)", () => {
  assert.deepEqual(N.sobIdsIn("Summary of Benefits and Coverage  SBC-49004FL0010031-05-2027\n87% AV  Clarity Silver"), ["49004FL0010031-05-2027"]);
  const items = [
    { name: "Clarity Silver.pdf", path: "Ambetter/2027", ids: ["49004FL0010031-01-2027"] },
    { name: "Clarity Silver 87.pdf", path: "Ambetter/2027", ids: ["49004FL0010031-05-2027"] },
    { name: "Clarity Silver 94.pdf", path: "Ambetter/2027", ids: ["49004FL0010031-06"] },
    { name: "Clarity Silver 94.pdf", path: "Ambetter/2026", ids: ["49004FL0010031-06"] },
    { name: "Clarity Gold.pdf", path: "Ambetter/2027", ids: ["49004FL0010040-01-2027"] }
  ];
  const d = make({ line: "oc", plan: "Clarity Silver", planId: "49004FL0010031", anio: "2027",
    personas: [{ titular: true, taxes: true, cobertura: true, ingreso: "20000" }] });
  const m = N.sobMatches(items, d);
  assert.deepEqual(m.map((x) => x.key), ["Ambetter/2027/Clarity Silver.pdf", "Ambetter/2027/Clarity Silver 87.pdf", "Ambetter/2027/Clarity Silver 94.pdf"]);
  assert.deepEqual(m.map((x) => x.variant), ["01", "05", "06"]);
  /* el año sale de la subcarpeta cuando el Plan ID no lo trae */
  assert.equal(m[2].year, "2027");
  /* $20,000 para uno es el 125%: -06 */
  assert.equal(N.sobPick(m, d), "Ambetter/2027/Clarity Silver 94.pdf");
});

test("SoB: sin Plan ID en ningún archivo, los que se llaman como el plan, marcados y sin elegir solos en una Plata", () => {
  const items = [{ name: "Clarity Silver.pdf", path: "Ambetter/2027", ids: [] }, { name: "Clarity Gold.pdf", path: "Ambetter/2027", ids: [] }];
  const d = make({ line: "oc", plan: "Clarity Silver", planId: "49004FL0010031", anio: "2027" });
  const m = N.sobMatches(items, d);
  assert.deepEqual(m.map((x) => [x.key, x.label, x.byName]), [["Ambetter/2027/Clarity Silver.pdf", "Por el nombre del plan", true]]);
  assert.equal(N.sobPick(m, d), "", "una Plata por nombre puede ser de otro nivel: se elige a mano");
  const gold = Object.assign({}, d, { plan: "Clarity Gold" });
  assert.equal(N.sobPick(N.sobMatches(items, gold), gold), "Ambetter/2027/Clarity Gold.pdf");
});

test("SoB: sin Plan ID, también el archivo que se llama como el código del plan (FB/2027/HMO/2129.pdf)", () => {
  const items = [{ name: "2129.pdf", path: "FB/2027/HMO", ids: [] }, { name: "2130.pdf", path: "FB/2027/HMO", ids: [] },
    { name: "2129.pdf", path: "FB/2026/HMO", ids: [] }];
  const d = make({ line: "oc", plan: "myBlue Bronze (HSA) 2129", planId: "30252FL0070031", anio: "2027" });
  const m = N.sobMatches(items, d);
  assert.deepEqual(m.map((x) => [x.key, x.byName]), [["FB/2027/HMO/2129.pdf", true]]);
  assert.equal(N.sobPick(m, d), "FB/2027/HMO/2129.pdf");
  /* un código con letras también: "myBlue Essentials Silver 27M07-01C" */
  const s = make({ line: "oc", plan: "myBlue Essentials Silver 27M07-01C", planId: "30252FL0210001", anio: "2027" });
  const porCodigo = N.sobMatches([{ name: "27M07-01C.pdf", path: "FB/2027", ids: [] }], s);
  assert.deepEqual(porCodigo.map((x) => [x.key, x.label]), [["FB/2027/27M07-01C.pdf", "Por el código del plan"]]);
  /* el código es ese plan, también en una Plata: se elige solo */
  assert.equal(N.sobPick(porCodigo, s), "FB/2027/27M07-01C.pdf");
  /* una palabra sin números no es un código */
  assert.deepEqual(N.sobMatches([{ name: "Silver.pdf", path: "", ids: [] }], make({ line: "oc", plan: "Clarity Silver", planId: "49004FL0010031" })), []);
});

/* ------------------------------------------- permiso de las carpetas -- */

function fakeDir(name, state, answer) {
  const calls = [];
  return {
    name, calls,
    queryPermission() { calls.push("query"); return Promise.resolve(state); },
    requestPermission() {
      calls.push("request");
      if (answer instanceof Error) { return Promise.reject(answer); }
      state = answer; return Promise.resolve(answer);
    }
  };
}

test("grantDirs: una carpeta sin permiso lo pide mientras dura el clic", async () => {
  const a = fakeDir("Network OC", "prompt", "granted");
  await N.grantDirs([a], () => true);
  assert.deepEqual(a.calls, ["query", "request"]);
});

test("grantDirs: la segunda carpeta sin permiso pide otro clic en vez de fallar callada", async () => {
  const a = fakeDir("Network OC", "prompt", "granted"), b = fakeDir("Hoja de cambios", "prompt", "granted");
  let active = true;
  a.requestPermission = function () { this.calls.push("request"); active = false; return Promise.resolve("granted"); };
  await assert.rejects(N.grantDirs([a, b], () => active), (e) => e.needsClick === true && e.dirName === "Hoja de cambios");
  assert.deepEqual(b.calls, ["query"]);
});

test("grantDirs: las carpetas que ya tienen permiso no gastan el clic", async () => {
  const a = fakeDir("Network OC", "granted"), b = fakeDir("Hoja de cambios", "prompt", "granted");
  await N.grantDirs([a, b], () => true);
  assert.deepEqual(a.calls, ["query"]);
  assert.deepEqual(b.calls, ["query", "request"]);
});

test("grantDirs: si el navegador rechaza el pedido por falta de clic, se pide otro clic", async () => {
  const err = new Error("User activation is required"); err.name = "SecurityError";
  const a = fakeDir("Network OC", "prompt", err);
  await assert.rejects(N.grantDirs([a], () => true), (e) => e.needsClick === true && e.dirName === "Network OC");
});

test("grantDirs: un permiso negado no se confunde con falta de clic", async () => {
  const a = fakeDir("Network OC", "prompt", "denied");
  await assert.rejects(N.grantDirs([a], () => true), (e) => e.message === "permiso" && !e.needsClick);
});

/* ------------------------------------------------ grupos de cobertura -- */

/* Hijos sin sus padres: cada hijo es un grupo aparte del Mercado y la
   titular de la cuenta (Rosalba) no aplica. */
const hijos = (extra) => make(Object.assign({
  line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "1234", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
  nombres: "ROSALBA", apellidos: "MENDEZ RIVAS", plan: "Everyday Bronze", prima: "$45.10", fecha: "11/27/2026",
  personas: [
    { titular: true, taxes: true, cobertura: false },
    { nombre: "LUCIA MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true },
    { nombre: "TOMAS ANDRES MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true },
    { nombre: "PEDRO MENDEZ RIVAS JR", parentesco: "Hijo/a", taxes: true, cobertura: true },
    { nombre: "INES MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true },
    { nombre: "PEDRO MENDEZ RIVAS", parentesco: "Cónyuge", taxes: true, cobertura: false }
  ],
  grupos: [
    { plan: "Everyday Bronze", planId: "49004FL0010002", prima: "$0.00", compania: "AMBETTER", miembros: ["LUCIA MENDEZ RIVAS"] },
    { plan: "Everyday Bronze", planId: "49004FL0010002", prima: "$0.00", compania: "AMBETTER", miembros: ["TOMAS MENDEZ RIVAS"] },
    { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$45.10", compania: "AMBETTER", miembros: ["PEDRO MENDEZ RIVAS JR"] },
    { plan: "Everyday Bronze", planId: "49004FL0010002", prima: "$0.00", compania: "AMBETTER", miembros: ["INES MENDEZ RIVAS"] }
  ]
}, extra));
/* Un hijo adulto en los taxes de su madre: la madre en su propio grupo. */
const madre = (extra) => make(Object.assign({
  line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "5678", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
  nombres: "MARISOL", apellidos: "LUNA PAZ", plan: "Clarity Silver", prima: "$78.37", fecha: "11/27/2026",
  personas: [
    { titular: true, taxes: true, cobertura: true },
    { nombre: "ANDRES VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: true }
  ],
  grupos: [
    { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$22.50", compania: "AMBETTER", miembros: ["ANDRES VEGA LUNA"] },
    { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$55.87", compania: "AMBETTER", miembros: ["MARISOL LUNA PAZ"] }
  ]
}, extra));
const nameOf = (d, k) => N.buildFileNames(d).find((f) => f.k === k).name;

test("grupos: My Plans & Programs lleva al titular y el nombre de pila de cada miembro; los demás archivos, solo el titular", () => {
  assert.equal(nameOf(hijos(), "plans"), "Mendez Rivas, Rosalba_Lucia_Tomas_Pedro_Ines - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(nameOf(hijos(), "appsummary"), "Mendez Rivas, Rosalba - OC_App Summary 2027");
  assert.equal(nameOf(hijos(), "eligibility"), "Mendez Rivas, Rosalba - OC_EligibilityNotice 2027");
  /* la titular en su propio grupo va primero y no se repite */
  assert.equal(nameOf(madre(), "plans"), "Luna Paz, Marisol_Andres - OC_My Plans & Programs Ambetter 2027 JAN");
  /* un solo grupo (una familia junta): el nombre de siempre */
  assert.equal(nameOf(madre({ grupos: [madre().grupos[0]] }), "plans"), "Luna Paz, Marisol - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(nameOf(madre({ grupos: [] }), "plans"), "Luna Paz, Marisol - OC_My Plans & Programs Ambetter 2027 JAN");
});

test("grupos: una línea del reporte por grupo, con la persona de cada grupo", () => {
  /* los hijos solos tienen su propio código: sin él, QXXXX y no el de la titular */
  assert.equal(N.buildReport(hijos()), [
    "QXXXX - Mendez Rivas, Lucia - App OC Ambetter 2027 - Call (LI)",
    "QXXXX - Mendez Rivas, Tomas Andres - App OC Ambetter 2027 - Call (LI)",
    "QXXXX - Mendez Rivas Jr, Pedro - App OC Ambetter 2027 - Call (LI)",
    "QXXXX - Mendez Rivas, Ines - App OC Ambetter 2027 - Call (LI)"
  ].join("\n"));
  assert.equal(N.buildReport(madre({ reportPrefix: "DI" })), [
    "DI: Q5678 - Vega Luna, Andres - App OC Ambetter 2027 - Call (LI)",
    "DI: Q5678 - Luna Paz, Marisol - App OC Ambetter 2027 - Call (LI)"
  ].join("\n"));
  /* +N cuenta a los demás del mismo grupo, no a todo el hogar */
  const dos = madre({ grupos: [{ plan: "Clarity Silver", prima: "$0.00", miembros: ["ANDRES VEGA LUNA", "ANA VEGA LUNA"] }, madre().grupos[1]] });
  assert.equal(N.buildReport(dos).split("\n")[0], "Q5678 - Vega Luna, Andres - App OC Ambetter 2027 - Call (LI) +1");
  /* un solo grupo: la línea de siempre */
  assert.equal(N.buildReport(madre({ grupos: [] })), "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027 - Call (LI) +1");
});

test("grupos: la nota, el SMS y el email dicen lo que paga cada grupo y el plan de cada uno", () => {
  const note = N.buildNote(hijos());
  assert.match(note, /\nEl MKPL separa la aplicación en 4 grupos de cobertura: Lucia; Tomas; Pedro; Ines\.\n/);
  assert.match(note, /\nSe inscribe en planes: Everyday Bronze \(Lucia, Tomas y Ines\), Clarity Silver \(Pedro\)\n/);
  assert.match(note, /\nPremium: \$45\.10 \(Lucia \$0\.00, Tomas \$0\.00, Pedro \$45\.10, Ines \$0\.00\)\n/);
  const m = N.buildNote(madre());
  assert.match(m, /\nSe inscribe en plan: Clarity Silver\n/);
  assert.match(m, /\nPremium: \$78\.37 \(Andres \$22\.50, Marisol \$55\.87\)\n/);
  assert.match(N.buildSms(madre()), /\nPremium: \$78\.37\/mes \(Andres \$22\.50, Marisol \$55\.87\)\n/);
  assert.match(N.buildSms(madre({ idioma: "en" })), /\nPremium: \$78\.37\/month \(Andres \$22\.50, Marisol \$55\.87\)\n/);
  assert.match(N.buildEmail(madre(), 1), /\nPrima Mensual: \$78\.37 \(Andres \$22\.50, Marisol \$55\.87\)$/);
  const e = N.buildEmail(hijos(), 1);
  assert.match(e, /\nPLANES: Everyday Bronze \(Lucia, Tomas y Ines\), Clarity Silver \(Pedro\)\n/);
  assert.match(e, /\nAdjuntamos detalles de beneficios de los planes\n/);
  /* planes distintos: un Summary of Benefits por plan */
  assert.ok(N.warnings(hijos()).some((w) => /planes distintos \(Everyday Bronze, Clarity Silver\)/.test(w)));
  assert.ok(!N.warnings(madre()).some((w) => /planes distintos/.test(w)));
  /* sin grupos, como siempre */
  assert.match(N.buildNote(madre({ grupos: [] })), /\nPremium: \$78\.37\n/);
});

test("titular que no aplica con un solo hijo en un solo grupo: los archivos y el reporte, a nombre de quien tiene la póliza", () => {
  const uno = hijos({ grupos: [{ plan: "Everyday Bronze", prima: "$0.00", miembros: ["LUCIA MENDEZ RIVAS"] }],
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "LUCIA MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true }] });
  assert.equal(nameOf(uno, "plans"), "Mendez Rivas, Lucia - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(N.buildReport(uno), "QXXXX - Mendez Rivas, Lucia - App OC Ambetter 2027 - Call (LI)");
});

test("titular que no aplica con su cónyuge que sí: los documentos van a nombre del cónyuge", () => {
  const d = make({
    line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "4321", compania: "FLORIDA BLUE", anio: "2027", efectiva: "01/01/2027",
    nombres: "TOMAS R", apellidos: "ALVAREZ", fecha: "11/27/2026",
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "NORA LEE KENT", parentesco: "Cónyuge", taxes: true, cobertura: true }],
    grupos: [{ plan: "myBlue Bronze (HSA) 1601", prima: "$371.92", compania: "FLORIDA BLUE", miembros: ["NORA KENT"] }]
  });
  /* el apellido es el que sigue al nombre en My Plans & Programs: Kent, no "Lee Kent" */
  assert.equal(nameOf(d, "plans"), "Kent, Nora Lee - OC_My Plans & Programs FB 2027 JAN");
  assert.equal(nameOf(d, "appsummary"), "Kent, Nora Lee - OC_App Summary 2027");
  assert.equal(N.buildReport(d), "Q4321 - Kent, Nora Lee - App OC FB 2027 - Call (LI)");
  /* el cónyuge que tampoco aplica no cambia nada: siguen con el titular */
  const no = Object.assign({}, d, { personas: [d.personas[0], Object.assign({}, d.personas[1], { cobertura: false })] });
  assert.equal(nameOf(no, "appsummary"), "Alvarez, Tomas R - OC_App Summary 2027");
});

test("titular que no aplica con su cónyuge que sí: el SMS y el email saludan al cónyuge", () => {
  const base = {
    line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "4321", compania: "FLORIDA BLUE", anio: "2027", efectiva: "01/01/2027",
    nombres: "TOMAS R", apellidos: "ALVAREZ", genero: "o", fecha: "11/27/2026",
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "NORA LEE KENT", parentesco: "Cónyuge", sexo: "a", taxes: true, cobertura: true }],
    grupos: [{ plan: "myBlue Bronze (HSA) 1601", prima: "$371.92", compania: "FLORIDA BLUE", miembros: ["NORA KENT"] }]
  };
  const es = make(base), en = make(Object.assign({}, base, { idioma: "en" }));
  assert.match(N.buildSms(es), /^Estimada Nora: Somos /);
  assert.match(N.buildSms(en), /^Dear Nora:\n/);
  assert.match(N.buildEmail(es, 1), /^Estimada Nora/);
  assert.match(N.buildEmail(en, 1), /^Dear Nora/);
  /* con los hijos solos, el saludo sigue siendo para el titular */
  const hijo = make(Object.assign({}, base, { personas: [base.personas[0], Object.assign({}, base.personas[1], { parentesco: "Hijo/a" })] }));
  assert.match(N.buildSms(hijo), /^Estimado Tomas: Somos /);
});

/* el S6 de una app enviada: el titular TOMAS R ALVAREZ no aplica, su cónyuge sí */
const conyuge = (spouse, extra) => make(Object.assign({
  line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "4321", compania: "FLORIDA BLUE", anio: "2027", efectiva: "01/01/2027",
  nombres: "TOMAS R", apellidos: "ALVAREZ", fecha: "11/27/2026",
  personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: spouse, parentesco: "Cónyuge", sexo: "a", taxes: true, cobertura: true }]
}, extra));
const reportNames = (d) => N.buildReport(d).split("\n").map((l) => l.split(" - ")[1]);

test("cancelación: el titular que sigue en la póliza no cede el reporte ni los archivos", () => {
  /* en la cancelación el sí/no quiere decir «se cancela»: se cancela solo el cónyuge o el hijo */
  const base = { line: "oc", outcome: "cancelada", gestion: "nueva", codigoQ: "1234", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
    nombres: "CARLOS", apellidos: "PEREZ", fecha: "11/27/2026" };
  const sp = make(Object.assign({}, base, { personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "MARIA GOMEZ", parentesco: "Cónyuge", taxes: true, cobertura: true }] }));
  assert.deepEqual(reportNames(sp), ["Perez, Carlos"]);
  assert.ok(N.buildFileNames(sp).every((f) => /^Perez, Carlos - /.test(f.name)));
  const hijo = make(Object.assign({}, base, { personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "ANA PEREZ", parentesco: "Hijo/a", taxes: true, cobertura: true }] }));
  assert.deepEqual(reportNames(hijo), ["Perez, Carlos"]);
});

test("cotización y cancelación: los grupos no piden los Summary of Benefits; la cotización no separa el reporte", () => {
  ["pendiente", "cancelada"].forEach((outcome) => {
    const d = hijos({ outcome, personas: [{ titular: true, taxes: true, cobertura: true }].concat(hijos().personas.slice(1)) });
    assert.ok(!N.warnings(d).some((w) => /Summary of Benefits/.test(w)), outcome + ": sin el aviso");
  });
  const quote = hijos({ outcome: "pendiente", personas: [{ titular: true, taxes: true, cobertura: true }].concat(hijos().personas.slice(1)) });
  assert.ok(!/\n/.test(N.buildReport(quote)), "pendiente: una línea");
  assert.ok(N.warnings(hijos()).some((w) => /Summary of Benefits/.test(w)), "la app enviada sí lo pide");
});

test("cancelación con grupos: una línea del reporte por grupo; los archivos, solo el titular", () => {
  const d = madre({ outcome: "cancelada", motivoCancel: "Otro" });
  assert.equal(N.buildReport(d), [
    "Q5678 - Vega Luna, Andres - App OC Ambetter 2027_Cancelled - Call (LI)",
    "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI)"
  ].join("\n"));
  /* +N cuenta a los demás del mismo grupo */
  const dos = madre({ outcome: "cancelada", grupos: [{ plan: "Clarity Silver", miembros: ["ANDRES VEGA LUNA", "ANA VEGA LUNA"] }, madre().grupos[1]] });
  assert.equal(N.buildReport(dos).split("\n")[0], "Q5678 - Vega Luna, Andres - App OC Ambetter 2027_Cancelled - Call (LI) +1");
  /* el My Plans & Programs de la cancelación no suma los nombres de pila */
  assert.equal(nameOf(d, "plans"), "Luna Paz, Marisol - OC_My Plans & Programs Ambetter 2027 JAN CANCELLED");
  /* un solo grupo: la línea de siempre */
  assert.equal(N.buildReport(madre({ outcome: "cancelada", grupos: [] })), "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI) +1");
});

test("cancelación con grupos: el grupo que nadie cancela no lleva línea; +N cuenta solo a quien se cancela", () => {
  const titular = { titular: true, taxes: true, cobertura: true }, andres = { nombre: "ANDRES VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: true };
  const sigue = (p) => Object.assign({}, p, { cobertura: false });
  /* en la cancelación el sí/no de Cobertura quiere decir «se cancela» */
  assert.equal(N.buildReport(madre({ outcome: "cancelada", personas: [titular, sigue(andres)] })),
    "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI)");
  assert.equal(N.buildReport(madre({ outcome: "cancelada", personas: [sigue(titular), andres] })),
    "Q5678 - Vega Luna, Andres - App OC Ambetter 2027_Cancelled - Call (LI)");
  /* un grupo de dos donde uno sigue: la línea queda, sin contar al que sigue */
  const ana = { nombre: "ANA VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: true };
  const dos = (personas) => madre({ outcome: "cancelada", personas,
    grupos: [{ plan: "Clarity Silver", miembros: ["ANDRES VEGA LUNA", "ANA VEGA LUNA"] }, madre().grupos[1]] });
  assert.deepEqual(N.buildReport(dos([titular, andres, sigue(ana)])).split("\n"), [
    "Q5678 - Vega Luna, Andres - App OC Ambetter 2027_Cancelled - Call (LI)",
    "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI)"
  ]);
  assert.equal(N.buildReport(dos([titular, andres, ana])).split("\n")[0], "Q5678 - Vega Luna, Andres - App OC Ambetter 2027_Cancelled - Call (LI) +1");
  /* nadie marcado para cancelar: la línea de siempre, a nombre del titular */
  assert.equal(N.buildReport(madre({ outcome: "cancelada", personas: [sigue(titular), sigue(andres)] })),
    "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI)");
  /* la app enviada no cambia: cada grupo lleva su línea */
  assert.equal(N.buildReport(madre({ personas: [titular, sigue(andres)] })).split("\n").length, 2);
});

test("cancelación con grupos: cada miembro de My Plans es quien más se le parece en el hogar", () => {
  const sigue = (p) => Object.assign({}, p, { cobertura: false });
  const g = (miembros, compania) => ({ plan: "Clarity Silver", compania, miembros });
  /* el titular como lo escribe My Plans (otros apellidos que en Zoho) */
  const andres = { nombre: "ANDRES VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: true };
  const plan = (tc, ac) => madre({ outcome: "cancelada", apellidos: "LUNA PAZ", titularPlan: "MARISOL LUNA",
    personas: [{ titular: true, taxes: true, cobertura: tc }, ac ? andres : sigue(andres)],
    grupos: [g(["ANDRES VEGA LUNA"], "AMBETTER"), g(["MARISOL LUNA"], "OSCAR")] });
  assert.equal(N.buildReport(plan(false, true)), "Q5678 - Vega Luna, Andres - App OC Ambetter 2027_Cancelled - Call (LI)");
  assert.equal(N.buildReport(plan(false, false)), "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI)");
  /* la hija con el nombre de pila y el último apellido de su madre: cada una con su sí/no */
  const hija = (tc, hc) => make({ line: "oc", outcome: "cancelada", gestion: "nueva", codigoQ: "5678", compania: "AMBETTER", anio: "2027",
    nombres: "ANA", apellidos: "LUNA",
    personas: [{ titular: true, taxes: true, cobertura: tc }, { nombre: "ANA VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: hc }],
    grupos: [g(["ANA LUNA"], "AMBETTER"), g(["ANA VEGA LUNA"], "OSCAR")] });
  assert.equal(N.buildReport(hija(true, false)), "Q5678 - Luna, Ana - App OC Ambetter 2027_Cancelled - Call (LI)");
  assert.equal(N.buildReport(hija(false, true)), "Q5678 - Vega Luna, Ana - App OC Oscar 2027_Cancelled - Call (LI)");
  /* dos hermanas que My Plans escribe igual, las dos se quedan: el grupo no lleva línea */
  const hermanas = (a, b) => madre({ outcome: "cancelada",
    personas: [{ titular: true, taxes: true, cobertura: true },
      { nombre: "ANA MARIA VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: a },
      { nombre: "ANA SOFIA VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: b }],
    grupos: [g(["MARISOL LUNA PAZ"], "AMBETTER"), g(["ANA VEGA LUNA", "ANA VEGA LUNA"], "OSCAR")] });
  assert.equal(N.buildReport(hermanas(false, false)), "Q5678 - Luna Paz, Marisol - App OC Ambetter 2027_Cancelled - Call (LI)");
  /* si no se sabe cuál se cancela, el grupo queda */
  assert.equal(N.buildReport(hermanas(true, false)).split("\n").length, 2);
});

test("cancelación con grupos: una persona del hogar es un solo miembro de My Plans", () => {
  const g = (miembros, compania) => ({ plan: "Clarity Silver", compania, miembros });
  const caso = (titular, personas, grupos, extra) => make(Object.assign({ line: "oc", outcome: "cancelada", gestion: "nueva", codigoQ: "5678",
    compania: "AMBETTER", anio: "2027", nombres: titular[0], apellidos: titular[1], personas, grupos }, extra));
  const hijo = (nombre, cobertura) => ({ nombre, parentesco: "Hijo/a", taxes: true, cobertura });
  /* el padre ya es "LUIS GOMEZ": "LUIS GOMEZ RIVAS" es el hijo, que se queda */
  assert.equal(N.buildReport(caso(["LUIS", "GOMEZ"], [{ titular: true, taxes: true, cobertura: true }, hijo("LUIS ALBERTO GOMEZ", false)],
    [g(["LUIS GOMEZ"], "AMBETTER"), g(["LUIS GOMEZ RIVAS"], "OSCAR")])), "Q5678 - Gomez, Luis - App OC Ambetter 2027_Cancelled - Call (LI)");
  /* "CARLOS RUIZ" no está en el hogar (el titular ya es "CARLOS LOPEZ"): se cancela */
  const carlos = N.buildReport(caso(["CARLOS", "LOPEZ"], [{ titular: true, taxes: true, cobertura: false }, hijo("MIA LOPEZ", true)],
    [g(["CARLOS LOPEZ", "MIA LOPEZ"], "AMBETTER"), g(["CARLOS RUIZ"], "OSCAR")], { titularPlan: "CARLOS LOPEZ" })).split("\n");
  assert.deepEqual(carlos, ["Q5678 - Lopez, Carlos - App OC Ambetter 2027_Cancelled - Call (LI)", "Q5678 - Ruiz, Carlos - App OC Oscar 2027_Cancelled - Call (LI)"]);
  /* la hija que My Plans tomó por la titular (el mismo nombre de pila): con la titular que se queda y la hija que se cancela, el grupo queda */
  const hija = N.buildReport(caso(["MARISOL", "LUNA PAZ"], [{ titular: true, taxes: true, cobertura: false }, hijo("MARISOL ANDREA VEGA LUNA", true), hijo("ANDRES VEGA LUNA", true)],
    [g(["MARISOL VEGA LUNA"], "AMBETTER"), g(["ANDRES VEGA LUNA"], "OSCAR")], { titularPlan: "MARISOL VEGA LUNA" })).split("\n");
  assert.equal(hija.length, 2);
  assert.match(hija[0], /App OC Ambetter 2027_Cancelled/);
  /* la madre que My Plans escribe con otro apellido: su grupo queda, el de la hija que se queda no */
  /* la madre que My Plans escribe con otro apellido: su grupo queda, con su nombre de Zoho; el de la hija que se queda no */
  assert.equal(N.buildReport(caso(["ANA", "LUNA"], [{ titular: true, taxes: true, cobertura: true }, hijo("ANA VEGA LUNA", false)],
    [g(["ANA LUNA PAZ"], "AMBETTER"), g(["ANA VEGA LUNA"], "OSCAR")])), "Q5678 - Luna, Ana - App OC Ambetter 2027_Cancelled - Call (LI)");
});

test("grupos: la madre y la hija con el mismo nombre de pila no se cambian los nombres", () => {
  const g = (miembros, compania) => ({ plan: "Clarity Silver", compania, miembros });
  const app = (grupos) => make({ line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "5678", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
    fecha: "11/27/2026", nombres: "ANA", apellidos: "LUNA",
    personas: [{ titular: true, taxes: true, cobertura: true }, { nombre: "ANA VEGA LUNA", parentesco: "Hijo/a", taxes: true, cobertura: true }], grupos });
  /* cada una con su nombre exacto */
  const exacto = app([g(["ANA LUNA"], "AMBETTER"), g(["ANA VEGA LUNA"], "OSCAR")]);
  assert.equal(N.buildReport(exacto), [
    "Q5678 - Luna, Ana - App OC Ambetter 2027 - Call (LI)",
    "Q5678 - Vega Luna, Ana - App OC Oscar 2027 - Call (LI)"
  ].join("\n"));
  assert.equal(nameOf(exacto, "plans"), "Luna, Ana_Ana - OC_My Plans & Programs Ambetter 2027 JAN");
  /* My Plans escribe a la madre con otro apellido: la hija ya tiene su nombre exacto, así que la otra Ana es la titular */
  const otro = app([g(["ANA LUNA PAZ"], "AMBETTER"), g(["ANA VEGA LUNA"], "OSCAR")]);
  assert.equal(N.buildReport(otro), [
    "Q5678 - Luna, Ana - App OC Ambetter 2027 - Call (LI)",
    "Q5678 - Vega Luna, Ana - App OC Oscar 2027 - Call (LI)"
  ].join("\n"));
  assert.equal(nameOf(otro, "plans"), "Luna, Ana_Ana - OC_My Plans & Programs Ambetter 2027 JAN");
});

test("grupos: cada miembro es la persona del hogar que más se le parece, y cada persona un solo miembro", () => {
  const g = (miembros, compania) => ({ plan: "Clarity Silver", compania: compania || "AMBETTER", miembros });
  const tit = (cobertura) => ({ titular: true, taxes: true, cobertura });
  const p = (nombre, cobertura, parentesco) => ({ nombre, parentesco: parentesco || "Hijo/a", taxes: true, cobertura });
  const app = (nombres, apellidos, personas, grupos, extra) => make(Object.assign({ line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "5678",
    compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027", fecha: "11/27/2026", nombres, apellidos, personas, grupos }, extra));
  const quien = (d) => N.buildReport(d).split("\n").map((l) => l.split(" - ")[1]);
  const plans = (d) => nameOf(d, "plans").split(" - ")[0];
  /* la hija con su segundo nombre en el hogar; My Plans escribe a la madre con otro apellido */
  const ana = app("ANA", "LUNA", [tit(true), p("ANA MARIA VEGA LUNA", true)], [g(["ANA LUNA PAZ"]), g(["ANA VEGA LUNA"], "OSCAR")]);
  assert.deepEqual(quien(ana), ["Luna, Ana", "Vega Luna, Ana Maria"]);
  assert.deepEqual(quien(Object.assign({}, ana, { outcome: "cancelada", personas: [tit(false), p("ANA MARIA VEGA LUNA", true)] })), ["Vega Luna, Ana Maria"]);
  /* el padre y el hijo: el hijo es "CARLOS LOPEZ GARCIA", el padre el otro */
  const carlos = app("CARLOS", "LOPEZ", [tit(true), p("CARLOS ANDRES LOPEZ GARCIA", true)], [g(["CARLOS LOPEZ DIAZ"]), g(["CARLOS LOPEZ GARCIA"], "OSCAR")]);
  assert.deepEqual(quien(carlos), ["Lopez, Carlos", "Lopez Garcia, Carlos Andres"]);
  assert.equal(plans(carlos), "Lopez, Carlos_Carlos");
  /* dos hermanas que My Plans escribe igual: no son la madre, y van las dos */
  const hermanas = app("ANA", "LUNA", [tit(true), p("ANA MARIA VEGA LUNA", true), p("ANA SOFIA VEGA LUNA", true)], [g(["ANA LUNA"]), g(["ANA VEGA LUNA", "ANA VEGA LUNA"], "OSCAR")]);
  assert.deepEqual(quien(hermanas), ["Luna, Ana", "Vega Luna, Ana"]);
  assert.equal(plans(hermanas), "Luna, Ana_Ana_Ana");
  /* quien no pide cobertura no es el miembro si otro con su nombre sí la pide */
  const pedro = app("PEDRO", "MENDEZ", [tit(false), p("PEDRO ANTONIO MENDEZ", true), p("LUCIA MENDEZ", true)], [g(["PEDRO MENDEZ"]), g(["LUCIA MENDEZ"], "OSCAR")]);
  assert.deepEqual(quien(pedro), ["Mendez, Pedro Antonio", "Mendez, Lucia"]);
  assert.equal(plans(pedro), "Mendez, Pedro_Pedro_Lucia");
  /* ...pero sí cuando es el único que puede ser */
  const sola = app("MARISOL ELENA", "LUNA PAZ", [tit(false), p("ANDRES VEGA LUNA", true)], [g(["ANDRES VEGA LUNA"]), g(["MARISOL LUNA PAZ"])], { titularPlan: "MARISOL LUNA PAZ" });
  assert.deepEqual(quien(sola), ["Vega Luna, Andres", "Luna Paz, Marisol Elena"]);
  assert.equal(plans(sola), "Luna Paz, Marisol Elena_Andres");
  /* la cónyuge en lugar del titular, con su hija del mismo nombre de pila */
  const maria = app("TOMAS", "ALVAREZ", [tit(false), p("MARIA LUISA GOMEZ", true, "Cónyuge"), p("MARIA ELENA ALVAREZ GOMEZ", true)], [g(["MARIA GOMEZ"]), g(["MARIA ALVAREZ GOMEZ"], "OSCAR")]);
  assert.deepEqual(quien(maria), ["Gomez, Maria Luisa", "Alvarez Gomez, Maria Elena"]);
  /* en grupos distintos, los archivos van con el titular */
  assert.equal(plans(maria), "Alvarez, Tomas_Maria_Maria");
  /* la cónyuge y su hija escritas igual ("NORA KENT"): en grupos distintos, con el titular; en el mismo grupo,
     la forma de My Plans sigue diciendo el apellido de la cónyuge */
  const nora = app("TOMAS", "ALVAREZ", [tit(false), p("NORA LEE KENT", true, "Cónyuge"), p("NORA KENT", true)], [g(["NORA KENT"]), g(["NORA KENT"], "OSCAR")]);
  assert.equal(nameOf(nora, "appsummary").split(" - ")[0], "Alvarez, Tomas");
  assert.equal(plans(nora), "Alvarez, Tomas_Nora_Nora");
  const juntas = app("TOMAS", "ALVAREZ", [tit(false), p("NORA LEE KENT", true, "Cónyuge"), p("NORA KENT", true)], [g(["NORA KENT", "NORA KENT"])]);
  assert.equal(nameOf(juntas, "appsummary").split(" - ")[0], "Kent, Nora Lee");
  assert.equal(plans(juntas), "Kent, Nora Lee");
  /* la forma de la hija es suya aunque sea el nombre exacto de la titular que no aplica */
  const sofia = app("ANA", "LUNA", [tit(false), p("ANA SOFIA LUNA", true), p("LUIS LUNA", true)], [g(["ANA LUNA"]), g(["LUIS LUNA"])]);
  assert.equal(N.buildReport(sofia), "QXXXX - Luna, Ana Sofia - App OC Ambetter 2027 - Call (LI)\nQXXXX - Luna, Luis - App OC Ambetter 2027 - Call (LI)");
  /* quien solo tiene el nombre de pila en el hogar es el miembro aunque My Plans le ponga JR */
  const pedroJr = app("PEDRO", "", [tit(true), p("LUZ RUIZ", true)], [g(["PEDRO RUIZ JR"]), g(["LUZ RUIZ"], "OSCAR")]);
  assert.equal(plans(pedroJr), "Pedro_Luz");
  assert.deepEqual(quien(Object.assign({}, app("LEO", "GIL", [tit(true), p("PABLO", false)], [g(["LEO GIL"]), g(["PABLO GIL JR"], "OSCAR")]), { outcome: "cancelada" })), ["Gil, Leo"]);
  /* quien pide cobertura va antes que quien no; quien no la pide no entra solo por su nombre de pila */
  const mv = app("MARIA", "VEGA", [tit(false), p("MARIA LUISA VEGA", true), p("CARLOS VEGA LUNA", true)], [g(["MARIA VEGA LUNA"]), g(["CARLOS VEGA LUNA"], "OSCAR")]);
  assert.equal(plans(mv), "Vega, Maria_Maria_Carlos");
  const otro = app("MARIA", "LUNA", [tit(true), p("CARLOS LUNA", true), p("CARLOS RUIZ", false, "Otro")], [g(["MARIA LUNA", "CARLOS LUNA"]), g(["CARLOS VEGA LUNA"], "OSCAR")]);
  assert.deepEqual(quien(otro), ["Luna, Maria", "Vega Luna, Carlos"]);
  /* dos grupos escritos igual ("ANA LUNA"), la titular y su hija: la titular tiene un solo grupo, el otro es la hija */
  const dos = app("ANA MARIA", "LUNA", [tit(true), p("ANA SOFIA LUNA", true)], [g(["ANA LUNA"]), g(["ANA LUNA"], "OSCAR")]);
  assert.deepEqual(quien(dos), ["Luna, Ana Maria", "Luna, Ana Sofia"]);
  assert.equal(plans(dos), "Luna, Ana Maria_Ana");
  /* lo mismo con un hijo que My Plans escribe como el titular, entre otros Luis */
  const luis = app("LUIS", "GARCIA DIAZ", [tit(true), p("luis maria garcia", true), p("luis", true), p("LUIS DIAZ", true)],
    [g(["LUIS GARCIA"]), g(["LUIS"], "OSCAR"), g(["LUIS GARCIA"], "MOLINA")]);
  assert.deepEqual(quien(luis), ["Garcia Diaz, Luis", "Luis", "Garcia, Luis Maria"]);
  assert.equal(plans(luis), "Garcia Diaz, Luis_Luis_Luis");
  /* el hijo con el nombre exacto del titular que no aplica: la forma "ANDRES PAZ" es suya y dice su apellido */
  const andres = app("ANDRES", "LOPEZ PAZ", [tit(false), p("ANDRES LOPEZ PAZ", true)], [g(["ANDRES PAZ"])]);
  assert.deepEqual(quien(andres), ["Paz, Andres Lopez"]);
  /* la cónyuge con el apellido del titular: su forma en My Plans es más larga, así que vale la regla del apellido de casada */
  const casada = app("MARISOL", "PEREZ", [tit(false), p("MARISOL ALVAREZ PEREZ", true, "Cónyuge"), p("MARISOL ANTONIO PEREZ ALVAREZ", true),
    p("CARLOS DÍAZ CRUZ", true, "Hermano/a"), p("ivan perez", false, "Hermano/a")],
    [g(["MARISOL ALVAREZ PEREZ RIVAS", "MARISOL PEREZ", "CARLOS MÉNDEZ"], "AETNA"), g(["CARLOS MÉNDEZ"], "OSCAR")], { titularPlan: "MARISOL PEREZ" });
  /* en grupos distintos los archivos van con el titular; la línea de la cónyuge lleva el apellido de casada */
  assert.equal(nameOf(casada, "appsummary").split(" - ")[0], "Perez, Marisol");
  assert.equal(quien(casada)[0], "Perez, Marisol Alvarez");
  /* en un solo grupo, los archivos van con la cónyuge */
  assert.equal(nameOf(Object.assign({}, casada, { grupos: [casada.grupos[0]] }), "appsummary").split(" - ")[0], "Perez, Marisol Alvarez");
  /* la cónyuge y el hijo con el mismo nombre: el miembro es el hijo (aplica), que no lleva el apellido de casada */
  const jose = app("MARIA", "VEGA", [tit(true), p("JOSE MARIA RIVAS VEGA", false, "Cónyuge"), p("JOSE MARIA RIVAS VEGA", true)],
    [g(["MARIA VEGA"]), g(["JOSE RIVAS VEGA"], "OSCAR")]);
  assert.deepEqual(quien(jose), ["Vega, Maria", "Rivas Vega, Jose Maria"]);
  /* ...y si los dos aplican, el miembro puede ser cualquiera: el nombre se lee como cualquier nombre */
  const anas = app("ANA", "LUNA", [tit(true), p("ANA VEGA LUNA", true, "Cónyuge"), p("ANA VEGA LUNA", true)], [g(["ANA LUNA"]), g(["ANA VEGA LUNA"], "OSCAR")]);
  assert.deepEqual(quien(anas), ["Luna, Ana", "Vega Luna, Ana"]);
  /* la misma cónyuge escrita dos veces: las dos dan el apellido de casada */
  const dosVeces = app("TOMAS", "ALVAREZ", [tit(true), p("NORA KENT ALVAREZ", true, "Cónyuge"), p("NORA KENT ÁLVAREZ", true, "Cónyuge")],
    [g(["TOMAS ALVAREZ"]), g(["NORA KENT ALVAREZ"], "OSCAR")]);
  assert.deepEqual(quien(dosVeces), ["Alvarez, Tomas", "Alvarez, Nora Kent"]);
  /* el agente cambia el parentesco con la app abierta: la línea sigue al parentesco nuevo */
  const noraComo = (parentesco) => app("TOMAS", "ALVAREZ", [tit(true), p("NORA KENT ALVAREZ", true, parentesco)], [g(["TOMAS ALVAREZ"]), g(["NORA KENT ALVAREZ"], "OSCAR")]);
  assert.deepEqual(quien(noraComo("Hijo/a")), ["Alvarez, Tomas", "Kent Alvarez, Nora"]);
  assert.deepEqual(quien(noraComo("Cónyuge")), ["Alvarez, Tomas", "Alvarez, Nora Kent"]);
  assert.deepEqual(quien(noraComo("Hijo/a")), ["Alvarez, Tomas", "Kent Alvarez, Nora"]);
});

test("los grupos de Obamacare no pasan a otro producto", () => {
  const d = hijos({ line: "supp", outcome: "cotizacion", producto: "Dental", compania: "AMERITAS", plan: "PrimeStar Care Complete", prima: "$42.00" });
  assert.match(N.buildSms(d), /PrimeStar Care Complete/);
  assert.ok(!/Everyday Bronze/.test(N.buildSms(d)));
});

test("otro cliente: el My Plans & Programs de un titular que no aplica trae solo su nombre de pila", () => {
  const res = { line: "oc", type: "oc_plans", fields: { titularCuenta: "ROSALBA", miembros: "LUCIA MENDEZ RIVAS\nTOMAS MENDEZ RIVAS" } };
  assert.deepEqual(N.docConflicts({ nombres: "BEATRIZ", apellidos: "DIAZ" }, "oc", res), ["otro cliente (ROSALBA, el caso es de BEATRIZ DIAZ)"]);
  assert.deepEqual(N.docConflicts({ nombres: "ROSALBA", apellidos: "MENDEZ" }, "oc", res), []);
  /* el caso puede estar a nombre de alguien de la familia: los apellidos coinciden */
  assert.deepEqual(N.docConflicts({ nombres: "INES", apellidos: "MENDEZ RIVAS" }, "oc", res), []);
  assert.deepEqual(N.docConflicts({}, "oc", res), []);
});

test("sí/no de un documento: guarda lo de antes y no pisa lo cambiado a mano", () => {
  const f = { nombres: "BEATRIZ", apellidos: "DIAZ", personas: [{ titular: true, taxes: true, cobertura: true }] };
  N.mergeHousehold(f, [{ titular: true, cobertura: false }], 3);
  const p = f.personas[0];
  assert.equal(p.cobertura, false);
  assert.equal(p.prev.cobertura, true, "al quitar el documento vuelve a pedir cobertura");
  /* el agente lo vuelve a encender; al quitar otro documento se vuelven a aplicar los demás */
  p.cobertura = true; p.hand = { cobertura: true }; delete p.filled; delete p.orig; delete p.prev;
  N.mergeHousehold(f, [{ titular: true, cobertura: false }], 3);
  assert.equal(p.cobertura, true);
});

test("apellidos de otra persona: los de My Plans & Programs, no el único apellido del titular", () => {
  assert.deepEqual(reportNames(hijos({ apellidos: "RIVAS" })), ["Mendez Rivas, Lucia", "Mendez Rivas, Tomas Andres", "Mendez Rivas Jr, Pedro", "Mendez Rivas, Ines"]);
  assert.deepEqual(reportNames(hijos({ apellidos: "RIVAS", grupos: [] })), ["Mendez Rivas, Lucia", "Mendez Rivas, Tomas Andres", "Mendez Rivas Jr, Pedro", "Mendez Rivas, Ines"]);
  /* el titular en Zoho con un apellido y en My Plans & Programs con dos */
  const m = madre({ apellidos: "LUNA", titularPlan: "MARISOL LUNA PAZ" });
  assert.deepEqual(reportNames(m), ["Vega Luna, Andres", "Luna, Marisol"]);
  assert.equal(nameOf(m, "plans"), "Luna, Marisol_Andres - OC_My Plans & Programs Ambetter 2027 JAN");
});

test("cónyuge en lugar del titular: la inicial del segundo nombre va con el nombre; con un plan, la página dice el apellido", () => {
  const ini = conyuge("NORA L KENT");
  assert.equal(nameOf(ini, "appsummary"), "Kent, Nora L - OC_App Summary 2027");
  assert.deepEqual(reportNames(ini), ["Kent, Nora L"]);
  /* un solo plan: la app guarda solo cómo escribe la página a los miembros */
  const uno = conyuge("NORA LEE KENT", { grupos: [{ miembros: ["NORA KENT"] }] });
  assert.equal(nameOf(uno, "appsummary"), "Kent, Nora Lee - OC_App Summary 2027");
});

test("cónyuge en lugar del titular: Docs Submitted nombra al titular y no repite al cónyuge", () => {
  const d = conyuge("NORA LEE KENT", { grupos: [{ miembros: ["NORA KENT"] }], docs: [
    { cat: "immigration", persona: "NORA LEE KENT", enviado: true },
    { cat: "income", persona: "TOMAS R ALVAREZ", enviado: true, titular: true }
  ] });
  assert.deepEqual(N.buildFileNames(d).filter((f) => /Docs Submitted/.test(f.name)).map((f) => f.name),
    ["Kent, Nora Lee - OC_Docs Submitted_Immigration status 2026 NOV", "Kent, Nora Lee - OC_Docs Submitted_Tomas_Income 2026 NOV"]);
});

test("cónyuge en lugar del titular también en Pendiente: el consent y la hoja de cambios van a su nombre", () => {
  const d = conyuge("NORA LEE KENT", { outcome: "pendiente", grupos: [{ miembros: ["NORA KENT"] }] });
  assert.match(nameOf(d, "consent"), /^Kent, Nora Lee - OC_Consent /);
  assert.match(N.changeSheet(d).archivo, /^Kent, Nora Lee - OC_Change Sheet /);
  assert.match(N.buildSms(conyuge("NORA LEE KENT", { grupos: [{ miembros: ["NORA KENT"] }] })), /^Estimada Nora: /);
});

test("el titular que no aplica no es el hijo que se llama como él", () => {
  /* el encabezado de My Plans & Programs solo trae el nombre de pila: "Lucia" también es la hija */
  const d = hijos({ nombres: "LUCIA", apellidos: "RIVAS PAZ", titularPlan: "LUCIA MENDEZ RIVAS" });
  assert.equal(nameOf(d, "plans"), "Rivas Paz, Lucia_Lucia_Tomas_Pedro_Ines - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(reportNames(d)[0], "Mendez Rivas, Lucia");
  /* y al soltar My Plans & Programs el hijo no se confunde con el titular */
  const f = { nombres: "JOSE", apellidos: "PEREZ", titularPlan: "JOSE PEREZ GOMEZ", personas: [{ titular: true, taxes: true, cobertura: true }] };
  N.mergeMembers(f, ["JOSE PEREZ GOMEZ", "ANA PEREZ GOMEZ"], false);
  assert.deepEqual(f.personas.filter((p) => !p.titular).map((p) => p.nombre), ["JOSE PEREZ GOMEZ", "ANA PEREZ GOMEZ"]);
});

test("apellidos: si My Plans & Programs escribe el nombre completo, no dice dónde empiezan", () => {
  assert.deepEqual(reportNames(conyuge("ANA MARIA PEREZ", { nombres: "CARLOS", apellidos: "PEREZ", grupos: [{ miembros: ["ANA MARIA PEREZ"] }] })), ["Perez, Ana Maria"]);
  assert.deepEqual(reportNames(conyuge("MARIA JOSE GOMEZ RIVAS", { grupos: [{ miembros: ["MARIA JOSE GOMEZ RIVAS"] }] })), ["Gomez Rivas, Maria Jose"]);
  const dos = hijos({
    personas: [{ titular: true, taxes: true, cobertura: false },
      { nombre: "JUAN CARLOS MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true },
      { nombre: "JUAN PABLO MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true }],
    grupos: [{ plan: "Everyday Bronze", prima: "$0.00", miembros: ["JUAN CARLOS MENDEZ RIVAS"] },
             { plan: "Everyday Bronze", prima: "$0.00", miembros: ["JUAN PABLO MENDEZ RIVAS"] }]
  });
  assert.deepEqual(reportNames(dos), ["Mendez Rivas, Juan Carlos", "Mendez Rivas, Juan Pablo"]);
});

test("otro cliente: sin contar JR como apellido, y con el caso solo con el nombre", () => {
  const res = { line: "oc", type: "oc_plans", fields: { titularCuenta: "ROSALBA", miembros: "LUCIA MENDEZ RIVAS\nPEDRO MENDEZ RIVAS JR\nINES MENDEZ RIVAS" } };
  assert.deepEqual(N.docConflicts({ nombres: "CARLOS", apellidos: "DIAZ JR" }, "oc", res), ["otro cliente (ROSALBA, el caso es de CARLOS DIAZ JR)"]);
  assert.deepEqual(N.docConflicts({ nombres: "BEATRIZ" }, "oc", res), ["otro cliente (ROSALBA, el caso es de BEATRIZ)"]);
  /* alguien de la familia */
  assert.deepEqual(N.docConflicts({ nombres: "INES" }, "oc", res), []);
});

test("My Plans & Programs: dos hermanas con el mismo nombre de pila van las dos", () => {
  const d = hijos({
    personas: [{ titular: true, taxes: true, cobertura: false },
      { nombre: "MARIA JOSE MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true },
      { nombre: "MARIA FERNANDA MENDEZ RIVAS", parentesco: "Hijo/a", taxes: true, cobertura: true }],
    grupos: [{ plan: "Everyday Bronze", prima: "$0.00", miembros: ["MARIA JOSE MENDEZ RIVAS"] },
             { plan: "Everyday Bronze", prima: "$0.00", miembros: ["MARIA FERNANDA MENDEZ RIVAS"] }]
  });
  assert.equal(nameOf(d, "plans"), "Mendez Rivas, Rosalba_Maria_Maria - OC_My Plans & Programs Ambetter 2027 JAN");
});

test("el padre y el hijo con el mismo nombre (JR) son dos personas", () => {
  assert.equal(N.samePerson("PEDRO MENDEZ RIVAS JR", "PEDRO MENDEZ RIVAS"), false);
  assert.equal(N.samePerson("PEDRO MENDEZ RIVAS JR", "PEDRO RIVAS JR"), true);
  const f = { nombres: "ROSALBA", apellidos: "MENDEZ RIVAS", personas: [{ titular: true, taxes: true, cobertura: true }] };
  N.mergeHousehold(f, [{ nombre: "PEDRO MENDEZ RIVAS JR", parentesco: "Hijo/a", cobertura: true },
                       { nombre: "PEDRO MENDEZ RIVAS", parentesco: "Cónyuge", cobertura: false }], 1);
  assert.deepEqual(f.personas.filter((p) => !p.titular).map((p) => [p.nombre, p.parentesco, p.cobertura]),
                   [["PEDRO MENDEZ RIVAS JR", "Hijo/a", true], ["PEDRO MENDEZ RIVAS", "Cónyuge", false]]);
});

test("mergeMembers: con la titular fuera de los miembros, todos se agregan aunque falte su nombre", () => {
  const f = { nombres: "", apellidos: "", personas: [{ titular: true, taxes: true, cobertura: false }] };
  assert.equal(N.mergeMembers(f, ["LUCIA MENDEZ RIVAS", "TOMAS MENDEZ RIVAS"], true), 2);
  assert.deepEqual(f.personas.filter((p) => !p.titular).map((p) => p.nombre), ["LUCIA MENDEZ RIVAS", "TOMAS MENDEZ RIVAS"]);
  /* sin el aviso, el primero es el titular (como antes) */
  const g = { nombres: "", apellidos: "", personas: [{ titular: true, taxes: true, cobertura: true }] };
  assert.equal(N.mergeMembers(g, ["LUCIA MENDEZ RIVAS", "TOMAS MENDEZ RIVAS"]), 1);
});

/* My Plans & Programs con un apellido arriba ("Rivas     Menu"): no es el
   nombre de pila de ningún miembro, pero la titular del caso (como la
   escribe el App Summary o la carta de elegibilidad) es uno de ellos, así
   que está en el plan y pide cobertura. */
test("titularEnLista: la titular del caso entre los miembros del plan, aunque arriba diga otro nombre", () => {
  const f = { nombres: "CARLA", apellidos: "RIVAS", personas: [{ titular: true, taxes: true, cobertura: true }] };
  assert.equal(N.titularEnLista(f, ["BRUNO RIVAS", "CARLA RIVAS"], "RIVAS"), true);
  /* con la titular en el plan, sus miembros entran como siempre y ella sigue pidiendo cobertura */
  assert.equal(N.mergeMembers(f, ["BRUNO RIVAS", "CARLA RIVAS"], false), 1);
  assert.deepEqual(f.personas.map((p) => [p.titular ? "TITULAR" : p.nombre, p.cobertura]), [["TITULAR", true], ["BRUNO RIVAS", true]]);
  /* los hijos sin la madre: ella no está en el plan */
  const g = { nombres: "ROSALBA", apellidos: "MENDEZ", personas: [{ titular: true, taxes: true, cobertura: true }] };
  assert.equal(N.titularEnLista(g, ["LUCIA MENDEZ RIVAS", "TOMAS MENDEZ RIVAS"], "ROSALBA"), false);
  /* sin el nombre completo del titular no se sabe (My Plans & Programs soltado primero: como antes) */
  assert.equal(N.titularEnLista({ nombres: "", apellidos: "", personas: [{ titular: true }] }, ["CARLA RIVAS"], "RIVAS"), false);
  assert.equal(N.titularEnLista({ nombres: "RIVAS", apellidos: "", personas: [{ titular: true }] }, ["CARLA RIVAS"], "RIVAS"), false);
  /* escrito distinto (Zoho con los dos apellidos): no se da por el mismo, como antes */
  assert.equal(N.titularEnLista({ nombres: "CARLA", apellidos: "RIVAS PAZ", personas: [{ titular: true }] }, ["CARLA RIVAS"], "RIVAS"), false);
});

/* El padre, dueño de la cuenta, no está en el plan y su hijo se llama casi
   igual (Jose Perez, sin JR), o la madre y la hija (Maria Jose Garcia y
   Maria Perez Garcia). El titular sigue fuera del plan, sin cobertura. */
test("titularEnLista: un hijo que se llama casi como el titular fuera del plan no es el titular", () => {
  const kids = ["JOSE PEREZ", "ANA PEREZ"];
  const tit = (nombres, apellidos, extra) => ({ nombres, apellidos, personas: [{ titular: true, taxes: true, cobertura: true }].concat(extra || []) });
  /* arriba su nombre de pila; en el caso con y sin el segundo nombre */
  assert.equal(N.titularEnLista(tit("JOSE MIGUEL", "PEREZ"), kids, "JOSE MIGUEL"), false);
  assert.equal(N.titularEnLista(tit("JOSE", "PEREZ"), kids, "JOSE MIGUEL"), false);
  /* arriba el apellido: el nombre completo del padre no es el del hijo */
  assert.equal(N.titularEnLista(tit("JOSE MIGUEL", "PEREZ"), kids, "PEREZ"), false);
  /* el App Summary ya trajo al hijo con ese nombre: el miembro es él */
  assert.equal(N.titularEnLista(tit("JOSE", "PEREZ", [{ nombre: "JOSE PEREZ", parentesco: "Hijo/a", taxes: true, cobertura: true }]), kids, "PEREZ"), false);
  assert.equal(N.titularEnLista(tit("MARIA JOSE", "GARCIA"), ["MARIA PEREZ GARCIA", "LUIS PEREZ GARCIA"], "MARIA JOSE"), false);
  assert.equal(N.titularEnLista(tit("MARIA", "GARCIA"), ["MARIA PEREZ GARCIA", "LUIS PEREZ GARCIA"], "MARIA JOSE"), false);
  /* una página de cancelación solo trae los nombres de pila */
  assert.equal(N.titularEnLista(tit("MARIA", "PEREZ"), ["MARIA", "CELIA"], "MARIA JOSE"), false);
});

/* My Plans & Programs con un apellido arriba ("Ruiz     Menu") soltado
   primero en una nota vacía: el caso queda con ese nombre. El App Summary
   del titular (Hector Ruiz Mena, uno de los miembros) es del caso: el
   apellido de arriba es uno de los suyos y él, o alguien de su hogar, está
   en el plan. */
const plansFixture = (name) => require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", name + ".txt"), "utf8");
test("otro cliente: My Plans con un apellido arriba soltado primero; el App Summary del titular es del caso", () => {
  const plans = X.extract(plansFixture("OC My Plans & Programs Surname Header"), "document.pdf", "oc").fields;
  const app = X.extract(plansFixture("OC App Summary Long Name"), "document.pdf", "oc");
  const cuenta = { nombre: plans.titularCuenta, miembros: plans.miembros.split("\n") };
  const caso = (c) => ({ nombres: c.nombre, apellidos: "", personas: [{ titular: true }], cuenta: c });
  assert.deepEqual(N.docConflicts(caso(cuenta), "oc", app), []);
  /* sin saber que ese nombre es el de arriba de My Plans, como antes */
  assert.deepEqual(N.docConflicts({ nombres: "RUIZ", apellidos: "" }, "oc", app), ["otro cliente (HECTOR RUIZ MENA, el caso es de RUIZ)"]);
  /* el titular fuera del plan, con sus hijos en él (los trae en su hogar) */
  const hijos = { nombre: "RUIZ", miembros: ["LUCIA MARIA RUIZ SOTO", "VALERIA DE LA PAZ RUIZ SOTO"] };
  assert.deepEqual(N.docConflicts(caso(hijos), "oc", app), []);
  /* ni él ni nadie de su hogar está en el plan: otra familia RUIZ */
  const otra = { nombre: "RUIZ", miembros: ["ANA RUIZ PAZ", "LUIS RUIZ PAZ"] };
  assert.deepEqual(N.docConflicts(caso(otra), "oc", app), ["otro cliente (HECTOR RUIZ MENA, el caso es de RUIZ)"]);
  /* arriba un nombre de pila (Carla, fuera del plan): el App Summary de su hijo sigue apartado */
  const carla = { nombre: "CARLA", miembros: ["LEO RIVAS", "MIA RIVAS"] };
  const leo = { line: "oc", type: "oc_app", fields: { nombres: "LEO", apellidos: "RIVAS", personas: [{ nombre: "LEO RIVAS" }, { nombre: "MIA RIVAS" }] } };
  assert.deepEqual(N.docConflicts(caso(carla), "oc", leo), ["otro cliente (LEO RIVAS, el caso es de CARLA)"]);
  /* otra familia GARCIA: el apellido de arriba es suyo, pero nadie está en el plan */
  const garcia = { nombre: "GARCIA", miembros: ["ANA GARCIA PAZ", "LUIS GARCIA PAZ"] };
  const pedro = { line: "oc", type: "oc_app", fields: { nombres: "PEDRO", apellidos: "GARCIA LOPEZ", personas: [{ nombre: "PEDRO GARCIA LOPEZ" }, { nombre: "SOFIA GARCIA REY" }] } };
  assert.deepEqual(N.docConflicts(caso(garcia), "oc", pedro), ["otro cliente (PEDRO GARCIA LOPEZ, el caso es de GARCIA)"]);
  /* una página de cancelación solo trae nombres de pila: como antes */
  assert.deepEqual(N.docConflicts(caso(Object.assign({ soloPila: true }, cuenta)), "oc", app), ["otro cliente (HECTOR RUIZ MENA, el caso es de RUIZ)"]);
});

/* El mismo orden, ya con el App Summary usado: al volver a usar My Plans
   (primero, con el caso todavía sin nombre) el titular se reconoce por el
   nombre completo que trae el App Summary. */
test("titularEnLista: con el caso sin nombre, el titular de otro documento del caso es uno de los miembros", () => {
  const members = ["PAOLA SOTO LARA", "Hector Ruiz Mena", "LUCIA MARIA RUIZ SOTO"];
  const nadie = () => ({ nombres: "", apellidos: "", personas: [{ titular: true, taxes: true, cobertura: true }] });
  const app = (nombre, gente) => ({ nombre, personas: gente || [nombre, "LUCIA MARIA RUIZ SOTO", "PAOLA SOTO LARA"] });
  assert.equal(N.titularEnLista(nadie(), members, "RUIZ", [app("HECTOR RUIZ MENA")]), true);
  assert.equal(N.titularMiembro(nadie(), members, "RUIZ", [app("HECTOR RUIZ MENA")]), "Hector Ruiz Mena");
  /* con el nombre de arriba como único nombre del caso, igual */
  assert.equal(N.titularEnLista({ nombres: "RUIZ", apellidos: "", personas: [{ titular: true }] }, members, "RUIZ", [app("HECTOR RUIZ MENA")]), true);
  /* sin documentos con su nombre, como antes */
  assert.equal(N.titularEnLista(nadie(), members, "RUIZ", []), false);
  /* arriba su nombre de pila: el miembro es un hijo que se llama casi igual */
  assert.equal(N.titularEnLista(nadie(), ["JOSE PEREZ", "ANA PEREZ"], "JOSE MIGUEL", [app("JOSE PEREZ", ["JOSE PEREZ", "ANA PEREZ"])]), false);
  /* el App Summary trae a un hijo con el mismo nombre: el miembro es él */
  assert.equal(N.titularEnLista(nadie(), ["JOSE PEREZ", "ANA PEREZ"], "PEREZ", [app("JOSE PEREZ", ["JOSE PEREZ", "JOSE PEREZ", "ANA PEREZ"])]), false);
  /* dos documentos con dos titulares distintos que son miembros: no se sabe */
  assert.equal(N.titularEnLista(nadie(), members, "RUIZ", [app("HECTOR RUIZ MENA"), app("PAOLA SOTO LARA", ["PAOLA SOTO LARA", "HECTOR RUIZ MENA"])]), false);
  /* el titular fuera del plan y el App Summary propio de su esposa, que sí es
     miembro: no se sabe cuál es el titular, como antes */
  const ruiz = ["PAOLA RUIZ SOTO", "LUCIA RUIZ SOTO"];
  const suyo = app("HECTOR RUIZ MENA", ["HECTOR RUIZ MENA", "PAOLA RUIZ SOTO", "LUCIA RUIZ SOTO"]);
  const deElla = app("PAOLA RUIZ SOTO", ["PAOLA RUIZ SOTO", "HECTOR RUIZ MENA", "LUCIA RUIZ SOTO"]);
  assert.equal(N.titularEnLista(nadie(), ruiz, "RUIZ", [suyo, deElla]), false);
  assert.equal(N.titularEnLista(nadie(), ruiz, "RUIZ", [deElla, suyo]), false);
  /* el nombre del titular no es el de ningún miembro (la madre fuera del plan) */
  assert.equal(N.titularEnLista(nadie(), ["ANA MARIA LOPEZ"], "MARIA", [app("MARIA LOPEZ", ["MARIA LOPEZ", "ANA MARIA LOPEZ"])]), false);
  /* una página de cancelación solo trae nombres de pila */
  assert.equal(N.titularEnLista(nadie(), ["HECTOR", "LUCIA"], "RUIZ", [app("HECTOR RUIZ MENA")]), false);
  /* con el titular ya con nombre completo en el caso, vale ese (como antes) */
  assert.equal(N.titularEnLista({ nombres: "HECTOR", apellidos: "RUIZ PAZ", personas: [{ titular: true }] }, members, "RUIZ", [app("HECTOR RUIZ MENA")]), false);
});

/* Con el titular reconocido entre los miembros y el caso todavía sin
   nombre, ese miembro es el titular (no entra dos veces) y los demás entran
   todos, también el primero de la lista. Después el App Summary llena el
   hogar igual que si se hubiera soltado antes. */
test("mergeMembers: el titular reconocido entre los miembros con el caso sin nombre; mismo hogar en los dos órdenes", () => {
  const plans = X.extract(plansFixture("OC My Plans & Programs Surname Header"), "document.pdf", "oc").fields;
  const app = X.extract(plansFixture("OC App Summary Long Name"), "document.pdf", "oc").fields;
  const members = plans.miembros.split("\n");
  const fresh = () => ({ nombres: "", apellidos: "", personas: [{ titular: true, taxes: true, cobertura: true }], quitados: [] });
  const m = N.titularMiembro(fresh(), members, plans.titularCuenta, [{ nombre: app.nombres + " " + app.apellidos, personas: app.personas.map((p) => p.nombre) }]);
  const g = fresh();
  assert.equal(N.mergeMembers(g, members, false, m), 2);
  assert.deepEqual(g.personas.map((p) => [p.titular ? "TITULAR" : p.nombre, p.cobertura]), [["TITULAR", true], ["PAOLA SOTO LARA", true], ["LUCIA MARIA RUIZ SOTO", true]]);
  assert.equal(g.personas[0].orig.cobertura, true);
  Object.assign(g, { nombres: app.nombres, apellidos: app.apellidos });
  N.mergeHousehold(g, app.personas, 1);
  /* el orden de antes: el App Summary primero */
  const h = Object.assign(fresh(), { nombres: app.nombres, apellidos: app.apellidos });
  N.mergeHousehold(h, app.personas, 1);
  assert.equal(N.titularEnLista(h, members, plans.titularCuenta), true);
  N.mergeMembers(h, members, false);
  const hogar = (f) => f.personas.map((p) => [p.titular ? "TITULAR" : p.nombre, p.taxes, p.cobertura]).sort();
  assert.deepEqual(hogar(g), hogar(h));
  assert.equal(hogar(g).filter((p) => p[2]).length, 3);
  /* sin titular reconocido, como antes: el primero es el titular */
  const k = fresh();
  assert.equal(N.mergeMembers(k, members, false), 2);
  assert.deepEqual(k.personas.slice(1).map((p) => p.nombre), ["HECTOR RUIZ MENA", "LUCIA MARIA RUIZ SOTO"]);
});

/* Lo que app.js decide al usar un documento en ese orden: de qué My Plans es
   el nombre del caso (cuentaDelCaso), cuándo hay que volver a usar todos
   (pideRelectura) y qué titulares traen los otros documentos (titularesDocs).
   Encadenado con los documentos de prueba, como en la app. */
test("relectura: My Plans con un apellido arriba usado primero; el App Summary del titular pide volver a usar todos, una vez", () => {
  const plansRes = X.extract(plansFixture("OC My Plans & Programs Surname Header"), "document.pdf", "oc");
  const appRes = X.extract(plansFixture("OC App Summary Long Name"), "document.pdf", "oc");
  const page = { seq: 1, res: plansRes }, appEntry = { res: appRes };
  const files = [page, appEntry];
  const f = { nombres: plansRes.fields.titularCuenta, apellidos: "", personas: [{ titular: true }] };
  /* al usar el App Summary: el nombre del caso es el de arriba de My Plans */
  const cuenta = N.cuentaDelCaso(f, files, appEntry);
  assert.deepEqual(cuenta, { nombre: "RUIZ", miembros: ["PAOLA SOTO LARA", "HECTOR RUIZ MENA", "LUCIA MARIA RUIZ SOTO"], soloPila: false });
  assert.deepEqual(N.docConflicts(Object.assign({}, f, { cuenta }), "oc", appRes), []);
  const oc = { line: "oc", reapplying: false };
  /* antes de usarlo el nombre sigue siendo el de arriba: nada que volver a usar */
  assert.equal(N.pideRelectura(f, cuenta, oc), false);
  /* usado, el caso tiene el nombre del titular: hay que volver a usar todos */
  Object.assign(f, { nombres: appRes.fields.nombres, apellidos: appRes.fields.apellidos });
  assert.equal(N.pideRelectura(f, cuenta, oc), true);
  /* no mientras ya se vuelven a usar, ni en otra pestaña, ni sin My Plans */
  assert.equal(N.pideRelectura(f, cuenta, { line: "oc", reapplying: true }), false);
  assert.equal(N.pideRelectura(f, cuenta, { line: "mc", reapplying: false }), false);
  assert.equal(N.pideRelectura(f, null, oc), false);
  /* los acentos, los espacios y las mayúsculas no cuentan al comparar con el de arriba */
  assert.equal(N.pideRelectura({ nombres: " ruíz " }, { nombre: "RUIZ" }, oc), false);
  assert.equal(N.pideRelectura({ nombres: "Ruiz  Mena" }, { nombre: "RUIZ MENA" }, oc), false);
  assert.equal(N.pideRelectura({ nombres: "RUIZA" }, { nombre: "RUIZ" }, oc), true);
  /* un guion o un apóstrofo son parte del nombre, como antes */
  assert.equal(N.pideRelectura({ nombres: "ruiz-mena" }, { nombre: "RUIZ-MENA" }, oc), false);
  assert.equal(N.pideRelectura({ nombres: "RUIZ MENA" }, { nombre: "RUIZ-MENA" }, oc), true);
  assert.equal(N.pideRelectura({ nombres: "D'Angelo" }, { nombre: "D'ANGELO" }, oc), false);
  /* al volver a usarlos el caso ya tiene apellidos: no se pide otra vez */
  appEntry.seq = 2;
  assert.equal(N.cuentaDelCaso(f, files, null), null);
  /* y al volver a usar My Plans, el titular es el del App Summary */
  const otros = N.titularesDocs(files, page);
  assert.deepEqual(otros, [{ nombre: "HECTOR RUIZ MENA", personas: ["HECTOR RUIZ MENA", "LUCIA MARIA RUIZ SOTO", "PAOLA SOTO LARA", "VALERIA DE LA PAZ RUIZ SOTO"] }]);
  const fresh = { nombres: "RUIZ", apellidos: "", personas: [{ titular: true }] };
  assert.equal(N.titularMiembro(fresh, cuenta.miembros, plansRes.fields.titularCuenta, otros), "HECTOR RUIZ MENA");
});

test("cuentaDelCaso y titularesDocs: solo con documentos usados de la nota", () => {
  const plans = (extra, fields) => Object.assign({ seq: 1, res: { type: "oc_plans", fields: Object.assign({ titularCuenta: "Ruiz", miembros: "ANA RUIZ PAZ\nLUIS RUIZ PAZ" }, fields) } }, extra);
  const caso = { nombres: "RUIZ", apellidos: "", personas: [{ titular: true }] };
  assert.deepEqual(N.cuentaDelCaso(caso, [plans()], null), { nombre: "Ruiz", miembros: ["ANA RUIZ PAZ", "LUIS RUIZ PAZ"], soloPila: false });
  assert.equal(N.cuentaDelCaso(caso, [plans({}, { soloPila: true })], null).soloPila, true);
  /* apartado, usado con «Usar igual», sin usar todavía o el que se está usando: no */
  assert.equal(N.cuentaDelCaso(caso, [plans({ held: ["otro cliente"] })], null), null);
  assert.equal(N.cuentaDelCaso(caso, [plans({ force: true })], null), null);
  assert.equal(N.cuentaDelCaso(caso, [plans({ seq: 0 })], null), null);
  const p = plans();
  assert.equal(N.cuentaDelCaso(caso, [p], p), null);
  /* el nombre de arriba no es el del caso, o el caso ya tiene apellidos o no tiene nombre */
  assert.equal(N.cuentaDelCaso(caso, [plans({}, { titularCuenta: "CARLA" })], null), null);
  assert.equal(N.cuentaDelCaso({ nombres: "RUIZ", apellidos: "PAZ" }, [plans()], null), null);
  assert.equal(N.cuentaDelCaso({ nombres: "", apellidos: "" }, [plans()], null), null);
  /* los acentos y los espacios no cuentan */
  assert.ok(N.cuentaDelCaso({ nombres: " ruíz ", apellidos: "" }, [plans()], null));

  const app = (extra, fields) => Object.assign({ seq: 2, res: { type: "oc_app", fields: Object.assign({ nombres: "Ana", apellidos: "Ruiz  Paz", personas: [{ nombre: "ANA RUIZ PAZ" }] }, fields) } }, extra);
  assert.deepEqual(N.titularesDocs([app()], null), [{ nombre: "Ana Ruiz Paz", personas: ["ANA RUIZ PAZ"] }]);
  assert.deepEqual(N.titularesDocs([app({ res: { type: "oc_elig", fields: { nombres: "LUIS", apellidos: "RUIZ PAZ" } } })], null), [{ nombre: "LUIS RUIZ PAZ", personas: [] }]);
  const a = app();
  [app({ held: ["otro cliente"] }), app({ force: true }), app({ seq: 0 }), app({}, { apellidos: "" }), app({}, { nombres: " " }),app({ res: { type: "oc_plans", fields: { nombres: "ANA", apellidos: "RUIZ" } } }), app({ res: { type: "oc_app" } })]
    .forEach((x) => assert.deepEqual(N.titularesDocs([x], null), []));
  assert.deepEqual(N.titularesDocs([a], a), []);
});

/* app.js es la página y ninguna prueba lo ejecuta: aquí se fija cómo usa lo
   de arriba, para que volver al código de antes (volver a usar todo a la
   mitad de otro uso, o una sola vuelta) haga fallar las pruebas */
test("relectura en app.js: usar y volver a usar los documentos pasan por un mismo lote; el documento solo lo pide", () => {
  const app = require("node:fs").readFileSync(require("node:path").join(__dirname, "..", "js", "app.js"), "utf8").replace(/\r/g, "");
  const count = (s) => app.split(s).length - 1;
  const tope = app.match(/var relectura = U\.aplazable\(function \(\) \{ redoDocsOnce\(null\); \}, (\d+),/);
  assert.ok(tope && +tope[1] >= 2, "la vuelta aplazada vuelve a usar todo, más de una vez si se pide");
  assert.match(app, /function useFile\(entry\) \{ relectura\.lote\(function \(\) \{ useFileOnce\(entry\); \}\); \}/);
  assert.match(app, /function redoDocs\(entry\) \{ relectura\.lote\(function \(\) \{ redoDocsOnce\(entry\); \}\); \}/);
  /* nadie se salta el lote: los de adentro solo se llaman desde ahí */
  assert.equal(count("useFileOnce("), 2);
  assert.equal(count("redoDocsOnce("), 3);
  /* el documento pide volver a usar todo y termina ahí, sin revisar más */
  assert.match(app, /if \(N\.pideRelectura\(S\.f, who\.cuenta, \{ line: S\.line, reapplying: S\.reapplying \}\)\) \{ relectura\.pedir\(\); return; \}/);
  assert.match(app, /who\.cuenta = N\.cuentaDelCaso\(S\.f, S\.files, entry\)/);
  assert.match(app, /N\.titularMiembro\(S\.f, miembros, special\.titularCuenta, N\.titularesDocs\(S\.files, null\)\)/);
  /* el que repasa los apartados de Suplementario también es un solo uso */
  assert.match(app, /function retryWhichPolicy\(\) \{[^}]*relectura\.lote\(function \(\) \{\n\s*S\.files\.forEach/);
});

test("cobertura detenida: la madre, dueña de la cuenta, no se cancela; una línea por hijo y sus archivos", () => {
  const fields = X.extract(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "OC My Plans & Programs Stopped Coverage.txt"), "utf8"), "document.pdf", "oc").fields;
  const f = { nombres: fields.titularCuenta, apellidos: "", personas: [{ titular: true, taxes: true, cobertura: false }] };
  N.mergeMembers(f, fields.miembros.split("\n"), true);
  const d = make(Object.assign({ line: "oc", outcome: "cancelada", gestion: "renovacion", codigoQ: "5678", compania: fields.compania,
    anio: fields.anio, efectiva: fields.efectiva, tipoCancel: fields.cancelacion, grupos: fields.grupos }, f, { apellidos: "PARDO" }));
  assert.match(N.buildNote(d), /Se cancela la renovación OC 2027 con FB[\s\S]*Miembros en la cancelación: 3 \(Bruno Pardo QXXXX, Elian Pardo QXXXX, Dario Pardo QXXXX\)\./);
  assert.deepEqual(N.buildReport(d).split("\n").map((l) => l.split(" - ").slice(1, 3).join(" - ")),
    ["Pardo, Bruno - Renew OC FB 2027_Cancelled", "Pardo, Elian - Renew OC FB 2027_Cancelled", "Pardo, Dario - Renew OC FB 2027_Cancelled"]);
  assert.equal(nameOf(d, "plans"), "Pardo, Nadia_Bruno_Elian_Dario - OC_My Plans & Programs FB 2027 JAN CANCELLED");
});

test("cancelación sin la titular en ningún plan: con un solo plan, la línea va a quien tiene la póliza", () => {
  const caso = (kids, extra) => {
    const f = { nombres: "NADIA", apellidos: "PARDO", personas: [{ titular: true, taxes: true, cobertura: false }] };
    N.mergeMembers(f, kids, true);
    return make(Object.assign({ line: "oc", outcome: "cancelada", gestion: "renovacion", codigoQ: "5678", compania: "FLORIDA BLUE",
      anio: "2027", efectiva: "01/01/2027", grupos: kids.map((k) => ({ miembros: [k] })) }, f, extra));
  };
  const line = (d) => N.buildReport(d).split(" - ")[1] + (/ (\+\d+)$/.exec(N.buildReport(d)) || ["", ""])[0];
  const uno = caso(["BRUNO PARDO"]);
  assert.equal(line(uno), "Pardo, Bruno");
  assert.match(N.buildNote(uno), /Miembros en la cancelación: 1 \(Bruno Pardo QXXXX\)\./);
  /* con varios hijos, una línea cada uno */
  assert.deepEqual(reportNames(caso(["BRUNO PARDO", "ELIAN PARDO", "DARIO PARDO"])), ["Pardo, Bruno", "Pardo, Elian", "Pardo, Dario"]);
  /* uno solo: sus archivos, como en la app enviada */
  assert.equal(nameOf(uno, "plans"), "Pardo, Bruno - OC_My Plans & Programs FB 2027 JAN CANCELLED");
  /* la titular en el plan, aunque siga en la póliza, conserva su línea */
  const enPlan = make({ line: "oc", outcome: "cancelada", codigoQ: "5678", compania: "FLORIDA BLUE", anio: "2027", nombres: "NADIA", apellidos: "PARDO",
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "BRUNO PARDO", taxes: true, cobertura: true }], grupos: [{ miembros: ["NADIA PARDO", "BRUNO PARDO"] }] });
  assert.equal(line(enPlan), "Pardo, Nadia");
  /* sin el apellido de la titular, se avisa antes de copiar si va en los archivos */
  assert.ok(N.warnings(caso(["BRUNO PARDO", "ELIAN PARDO"], { apellidos: "" }), "").some((w) => /apellido del titular/.test(w)));
  assert.ok(!N.warnings(caso(["BRUNO PARDO"], { apellidos: "" }), "").some((w) => /apellido del titular/.test(w)));
  assert.ok(!N.warnings(uno, "").some((w) => /apellido del titular/.test(w)));
});

test("cancelación: si My Plans ya dice quién es el titular, conserva su línea; sin aviso de apellido cuando aplica el cónyuge", () => {
  const d = make({ line: "oc", outcome: "cancelada", codigoQ: "5678", compania: "FLORIDA BLUE", anio: "2027", nombres: "MARIA", apellidos: "LOPEZ GARCIA",
    titularPlan: "MARIA LOPEZ", grupos: [{ miembros: ["MARIA LOPEZ", "JOSE PEREZ"] }],
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "MARIA LOPEZ", taxes: true, cobertura: false }, { nombre: "JOSE PEREZ", taxes: true, cobertura: true }] });
  assert.equal(N.buildReport(d).split(" - ")[1], "Lopez Garcia, Maria");
  assert.ok(!/Miembros en la cancelación: 1/.test(N.buildNote(d)));
  const sp = make({ line: "oc", outcome: "enviada", nombres: "NADIA", apellidos: "",
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "CARLOS PARDO", parentesco: "Cónyuge", taxes: true, cobertura: true }] });
  assert.ok(!N.warnings(sp, "").some((w) => /apellido del titular/.test(w)));
});

test("cobertura terminada a mitad de año: Life Change, Terminated con el mes en que termina", () => {
  const fields = X.extract(require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "OC My Plans & Programs Terminated.txt"), "utf8"), "document.pdf", "oc").fields;
  const f = { nombres: fields.nombreCuenta, apellidos: "", personas: [{ titular: true, taxes: true, cobertura: true }] };
  N.mergeMembers(f, fields.miembros.split("\n"));
  assert.deepEqual(f.personas.filter((p) => !p.titular).map((p) => p.nombre), ["CELIA"]);
  const d = make(Object.assign({ line: "oc", outcome: "cancelada", gestion: fields.procesoCancel, codigoQ: "5678", compania: fields.compania,
    anio: fields.anio, efectiva: fields.efectiva, tipoCancel: fields.cancelacion, fechaTermino: fields.fechaTermino, grupos: [{ miembros: ["RAMIRO", "CELIA"] }] }, f, { apellidos: "SALAZAR" }));
  assert.match(N.buildNote(d), /Miembros en la cancelación: 2 \(Ramiro, Celia\)\./);
  assert.match(N.buildReport(d), /^Q5678 - Salazar, Ramiro - OC Life Change Ambetter 2026_Terminated - .* \+1$/);
  assert.equal(nameOf(d, "plans"), "Salazar, Ramiro - OC_My Plans & Programs Ambetter 2026 NOV TERMINATED");
  /* la página solo trae nombres de pila: sin apellido se avisa */
  assert.ok(N.warnings(Object.assign({}, d, { apellidos: "" }), "").some((w) => /apellido del titular/.test(w)));
});

test("otro cliente: la terminación trae solo nombres de pila", () => {
  const page = require("node:fs").readFileSync(require("node:path").join(__dirname, "fixtures", "OC My Plans & Programs Terminated.txt"), "utf8");
  const res = X.extract(page, "document.pdf", "oc");
  const held = (who, doc) => N.docConflicts(who, "oc", doc || res);
  assert.deepEqual(held({ nombres: "BEATRIZ", apellidos: "DIAZ" }), ["otro cliente (RAMIRO, el caso es de BEATRIZ DIAZ)"]);
  assert.deepEqual(held({ nombres: "RAMIRO", apellidos: "PEREZ" }), []);
  /* el caso puede estar a nombre de alguien de la póliza o de su hogar */
  assert.deepEqual(held({ nombres: "CELIA", apellidos: "PEREZ" }), []);
  assert.deepEqual(held({ nombres: "INES", apellidos: "PEREZ", personas: [{ titular: true }, { nombre: "Celia Perez" }] }), []);
  assert.deepEqual(held({}), []);
  /* el titular de la cuenta que no está en la póliza */
  const fuera = X.extract(page.replace("Ramiro     Menu", "Nadia     Menu"), "document.pdf", "oc");
  assert.deepEqual(held({ nombres: "BEATRIZ", apellidos: "DIAZ" }, fuera), ["otro cliente (NADIA, el caso es de BEATRIZ DIAZ)"]);
  assert.deepEqual(held({ nombres: "NADIA", apellidos: "DIAZ" }, fuera), []);
});

/* ------------------------------------ hijos sin cobertura de sus padres -- */

/* Ni la titular ni un cónyuge tienen la cobertura: cada hijo lleva su línea
   en el reporte, con su propio código Q, y el SMS los nombra. */
const soloHijos = (codes, extra) => {
  const kids = ["BRUNO PARDO", "ELIAN PARDO", "DARIO PARDO"];
  const f = { nombres: "NADIA", apellidos: "PARDO", personas: [{ titular: true, taxes: true, cobertura: false }] };
  N.mergeMembers(f, kids, true);
  f.personas.slice(1).forEach((p, i) => { if (codes[i] !== undefined) { p.codigoQ = codes[i]; } });
  return make(Object.assign({ line: "oc", outcome: "cancelada", gestion: "renovacion", codigoQ: "5678", compania: "FLORIDA BLUE",
    anio: "2027", efectiva: "01/01/2027", grupos: kids.map((k) => ({ miembros: [k] })) }, f, extra));
};
const codeWarnings = (d) => N.warnings(d, "").filter((w) => /código Q/.test(w));

test("hijos solos: una línea por hijo, cada uno con su código Q; el del titular no se usa", () => {
  const d = soloHijos(["111", "Q222", "q 333"]);
  assert.equal(N.buildReport(d), [
    "Q111 - Pardo, Bruno - Renew OC FB 2027_Cancelled - Call (LI)",
    "Q222 - Pardo, Elian - Renew OC FB 2027_Cancelled - Call (LI)",
    "Q333 - Pardo, Dario - Renew OC FB 2027_Cancelled - Call (LI)"
  ].join("\n"));
  assert.deepEqual(codeWarnings(d), []);
  /* sin el código del titular tampoco falta nada */
  assert.deepEqual(codeWarnings(soloHijos(["111", "222", "333"], { codigoQ: "" })), []);
});

test("hijos solos: al que le falta el código sale QXXXX y se avisa por su nombre", () => {
  const d = soloHijos(["111", "", undefined]);
  assert.deepEqual(N.buildReport(d).split("\n").map((l) => l.split(" - ")[0]), ["Q111", "QXXXX", "QXXXX"]);
  assert.deepEqual(codeWarnings(d), ["Reporte: falta el código Q de Elian.", "Reporte: falta el código Q de Dario."]);
});

test("hijos solos: New y Sin Code, del hijo o del caso", () => {
  const codes = (d) => N.buildReport(d).split("\n").map((l) => l.split(" - ")[0]);
  assert.deepEqual(codes(soloHijos(["new", "sin code", "333"])), ["New", "Sin Code", "Q333"]);
  const nuevo = soloHijos(["111"], { codigoTipo: "New", codigoQ: "" });
  assert.deepEqual(codes(nuevo), ["Q111", "New", "New"]);
  assert.deepEqual(codeWarnings(nuevo), []);
});

test("hijos solos en la app enviada: cada línea con el código de su hijo y la compañía de su grupo", () => {
  const personas = hijos().personas.map((p, i) => (i > 0 && i < 5 ? Object.assign({}, p, { codigoQ: String(100 + i) }) : p));
  assert.deepEqual(N.buildReport(hijos({ personas })).split("\n").map((l) => l.split(" - ").slice(0, 2).join(" ")),
    ["Q101 Mendez Rivas, Lucia", "Q102 Mendez Rivas, Tomas Andres", "Q103 Mendez Rivas Jr, Pedro", "Q104 Mendez Rivas, Ines"]);
  /* dos en el mismo grupo: una línea +1 por grupo, a nombre de quien tiene el código Q */
  const dos = hijos({ personas, adicionales: "+3", grupos: [
    { plan: "Everyday Bronze", compania: "AMBETTER", miembros: ["LUCIA MENDEZ RIVAS", "TOMAS MENDEZ RIVAS"] },
    { plan: "Clarity Silver", compania: "MOLINA", miembros: ["PEDRO MENDEZ RIVAS JR", "INES MENDEZ RIVAS"] }
  ] });
  assert.deepEqual(N.buildReport(dos).split("\n"), [
    "Q101 - Mendez Rivas, Lucia - App OC Ambetter 2027 - Call (LI) +1",
    "Q103 - Mendez Rivas Jr, Pedro - App OC Molina 2027 - Call (LI) +1"
  ]);
});

test("con un padre en la póliza no se separa por hijo; el código propio se usa en su línea y si no el del caso", () => {
  const codes = (d) => N.buildReport(d).split("\n").map((l) => l.split(" - ")[0]);
  /* el hijo en su propio grupo, con su código; la madre con el del caso */
  const m = madre();
  m.personas[1].codigoQ = "999";
  assert.deepEqual(codes(m), ["Q999", "Q5678"]);
  assert.deepEqual(codes(madre()), ["Q5678", "Q5678"]);
  assert.deepEqual(codeWarnings(madre()), []);
  /* el cónyuge que aplica en lugar del titular: una sola línea */
  const nora = { nombre: "NORA LEE KENT", parentesco: "Cónyuge", taxes: true, cobertura: true };
  const kid = { nombre: "ANA ALVAREZ", parentesco: "Hijo/a", taxes: true, cobertura: true };
  const titular = { titular: true, taxes: true, cobertura: false };
  const sp = (p) => conyuge("NORA LEE KENT", { personas: [titular, p, kid] });
  assert.equal(N.buildReport(sp(nora)).split("\n").length, 1);
  assert.deepEqual(codes(sp(nora)), ["Q4321"]);
  assert.deepEqual(codes(sp(Object.assign({ codigoQ: "77" }, nora))), ["Q77"]);
  assert.deepEqual(codeWarnings(sp(nora)), []);
  /* el cónyuge que sigue en la póliza que se cancela: es su póliza, como antes */
  const d = soloHijos(["111", "222", "333"]);
  d.personas.push({ nombre: "CARLOS PARDO", parentesco: "Cónyuge", taxes: true, cobertura: false });
  d.grupos = [{ miembros: ["CARLOS PARDO", "BRUNO PARDO", "ELIAN PARDO", "DARIO PARDO"] }];
  assert.equal(N.buildReport(d).split("\n").length, 1);
});

test("reportLines: cada línea dice de qué persona del hogar es y si lleva código propio", () => {
  const d = soloHijos(["111"]);
  assert.deepEqual(N.reportLines(d).map((r) => [r.idx, r.code, r.name]),
    [[1, "Q111", "Pardo, Bruno"], [2, "QXXXX", "Pardo, Elian"], [3, "QXXXX", "Pardo, Dario"]]);
  assert.deepEqual(N.reportLines(madre()).map((r) => [r.idx, r.code]), [[1, "Q5678"], [0, "Q5678"]]);
  /* una persona sin nombre no corre los índices */
  const hueco = soloHijos(["111", "222", "333"]);
  hueco.personas.splice(1, 0, { nombre: "", taxes: true, cobertura: false });
  assert.deepEqual(N.reportLines(hueco).map((r) => r.idx), [2, 3, 4]);
  assert.deepEqual(N.reportLines(make({ line: "oc", outcome: "pendiente" })), []);
});

test("SMS de cancelación: nombra a quienes se cancelan cuando el titular no", () => {
  assert.match(N.buildSms(soloHijos([])), /^Hola Nadia, .*\. El seguro de Obamacare 2027 de Bruno, Elian y Dario con FB quedó cancelado según lo solicitado\./);
  /* «e» antes de un nombre que suena con i */
  const ines = madre({ outcome: "cancelada", personas: [{ titular: true, taxes: true, cobertura: false },
    { nombre: "ANDRES VEGA LUNA", taxes: true, cobertura: true }, { nombre: "INES VEGA LUNA", taxes: true, cobertura: true }] });
  assert.match(N.buildSms(ines), / de Andres e Ines con Ambetter quedó cancelado/);
  /* el titular que se cancela: «su seguro», como siempre */
  assert.match(N.buildSms(madre({ outcome: "cancelada" })), /Su seguro de Obamacare 2027 con Ambetter quedó cancelado/);
});

test("SMS de app enviada: nombra a quienes tienen cobertura cuando el saludado no la tiene", () => {
  const es = (gestion) => N.buildSms(hijos({ gestion })).split("\n")[0];
  assert.equal(es("nueva"), "Estimado Rosalba: Somos QAgency Insurance. Hemos completado la inscripción al seguro de salud 2027 de Lucia, Tomas, Pedro e Ines con Ambetter.");
  assert.match(es("renovacion"), /\. Hemos renovado el seguro de salud 2027 de Lucia, Tomas, Pedro e Ines con Ambetter\.$/);
  assert.match(es("cambio"), /\. Hemos actualizado el seguro de salud 2027 de Lucia, Tomas, Pedro e Ines con Ambetter\.$/);
  const en = (gestion) => N.buildSms(hijos({ gestion, idioma: "en" })).split("\n")[1];
  assert.equal(en("nueva"), "We are QAgency Insurance. We have completed the 2027 health insurance enrollment for Lucia, Tomas, Pedro and Ines with Ambetter.");
  assert.equal(en("renovacion"), "We are QAgency Insurance. We have renewed the 2027 health insurance for Lucia, Tomas, Pedro and Ines with Ambetter.");
  assert.equal(en("cambio"), "We are QAgency Insurance. We have updated the 2027 health insurance for Lucia, Tomas, Pedro and Ines with Ambetter.");
  /* el titular que aplica y el cónyuge que aplica en su lugar: «su», como siempre */
  assert.match(N.buildSms(madre()), /Hemos completado su inscripción al seguro de salud 2027 con Ambetter\./);
  assert.match(N.buildSms(conyuge("NORA LEE KENT")), /^Estimada Nora: .*Hemos completado su inscripción al seguro de salud 2027 con Florida Blue\./);
});

test("hijos solos que My Plans & Programs escribe igual: cada uno su línea, su código y su casilla", () => {
  const personas = [{ titular: true, taxes: true, cobertura: false },
    { nombre: "MARIA JOSE PARDO", parentesco: "Hijo/a", taxes: true, cobertura: true, codigoQ: "111" },
    { nombre: "MARIA FERNANDA PARDO", parentesco: "Hijo/a", taxes: true, cobertura: true, codigoQ: "222" }];
  const caso = (outcome, extra) => make(Object.assign({ line: "oc", outcome, gestion: "nueva", codigoQ: "1234", compania: "AMBETTER", anio: "2027",
    nombres: "NADIA", apellidos: "PARDO", personas, grupos: [{ compania: "AMBETTER", miembros: ["MARIA PARDO"] }, { compania: "AMBETTER", miembros: ["MARIA PARDO"] }] }, extra));
  ["enviada", "cancelada"].forEach((outcome) => {
    const d = caso(outcome);
    assert.deepEqual(N.reportLines(d).map((r) => [r.idx, r.code]), [[1, "Q111"], [2, "Q222"]], outcome);
    assert.deepEqual(codeWarnings(d), [], outcome);
    assert.ok(!N.warnings(d, "").some((w) => /escribe igual/.test(w)), outcome);
  });
  /* en compañías distintas no se sabe cuál es de quién */
  const dos = caso("enviada", { grupos: [{ compania: "AMBETTER", miembros: ["MARIA PARDO"] }, { compania: "MOLINA", miembros: ["MARIA PARDO"] }] });
  assert.ok(N.warnings(dos, "").includes("Reporte: My Plans & Programs escribe igual a dos personas (Maria): revisa la compañía de cada línea."));
});

test("SMS: dos con el mismo primer nombre se distinguen por el segundo", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", compania: "AMBETTER", anio: "2027", nombres: "NADIA", apellidos: "PARDO",
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "JUAN CARLOS PARDO", cobertura: true }, { nombre: "JUAN PABLO PARDO", cobertura: true },
      { nombre: "ANA PARDO", cobertura: true }] });
  assert.match(N.buildSms(d), / de Juan Carlos, Juan Pablo y Ana con Ambetter\./);
});

test("SMS: nombres compuestos con «del» se distinguen enteros", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", compania: "AMBETTER", anio: "2027", nombres: "NADIA", apellidos: "PARDO",
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "MARIA DEL CARMEN PARDO", cobertura: true }, { nombre: "MARIA DEL PILAR PARDO", cobertura: true }] });
  assert.match(N.buildSms(d), / de Maria Del Carmen y Maria Del Pilar con Ambetter\./i);
});

test("hijos solos: la nota, que se pega en la cuenta de cada hijo, dice de quién es la cuenta y cada código", () => {
  const d = soloHijos(["111", "new", undefined], { motivoCancel: "Muy costoso" });
  assert.ok(N.buildNote(d).includes("Motivo: Muy costoso\nTitular de la cuenta: Nadia Pardo (sin cobertura).\n" +
    "Miembros en la cancelación: 3 (Bruno Pardo Q111, Elian Pardo New, Dario Pardo QXXXX)."), N.buildNote(d));
  assert.equal(N.buildNote(d).split("Miembros en la cancelación").length, 2, "una sola vez");
  /* la app enviada: después de lo que dice de taxes y cobertura */
  const personas = hijos().personas.map((p, i) => (i > 0 && i < 5 ? Object.assign({}, p, { codigoQ: String(100 + i) }) : p));
  assert.match(N.buildNote(hijos({ personas })), /pidiendo cobertura \(Lucia, Tomas, Pedro, Ines\)\.\nTitular de la cuenta: Rosalba Mendez Rivas \(sin cobertura\)\.\nMiembros con cobertura: 4 \(Lucia Mendez Rivas Q101, Tomas Andres Mendez Rivas Q102, Pedro Mendez Rivas Jr Q103, Ines Mendez Rivas Q104\)\./);
  /* con la titular o un cónyuge en la cobertura, la nota de siempre */
  [madre(), conyuge("NORA LEE KENT"), madre({ outcome: "cancelada" }), hijos({ outcome: "pendiente" })].forEach((x) => {
    assert.ok(!/Titular de la cuenta|Miembros con cobertura/.test(N.buildNote(x)));
  });
});

test("hijos solos: My Plans & Programs lleva sus nombres de pila, con un plan o varios, también al cancelar", () => {
  assert.equal(nameOf(soloHijos([]), "plans"), "Pardo, Nadia_Bruno_Elian_Dario - OC_My Plans & Programs FB 2027 JAN CANCELLED");
  assert.equal(nameOf(soloHijos([], { tipoCancel: "terminated", fechaTermino: "03/31/2027" }), "plans"),
    "Pardo, Nadia_Bruno_Elian_Dario - OC_My Plans & Programs FB 2027 MAR TERMINATED");
  assert.equal(nameOf(hijos({ grupos: [] }), "plans"), "Mendez Rivas, Rosalba_Lucia_Tomas_Pedro_Ines - OC_My Plans & Programs Ambetter 2027 JAN");
  /* los demás archivos, solo el titular */
  assert.ok(N.buildFileNames(hijos({ grupos: [] })).filter((f) => f.k !== "plans").every((f) => f.name.startsWith("Mendez Rivas, Rosalba - ")));
});

/* ------------------------------- un solo grupo sin el titular de la cuenta -- */

/* La titular de la cuenta (Rosa) no aplica; sus padres sí, en un solo grupo
   (un plan) de My Plans & Programs. Es un +1: una línea del reporte y los
   archivos a nombre del padre o la madre que tiene el código Q. */
const padres = (codes, extra) => make(Object.assign({
  line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "1234", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
  nombres: "ROSA", apellidos: "VEGA MORA", fecha: "11/30/2026",
  personas: [
    { titular: true, taxes: true, cobertura: false },
    { nombre: "ELENA MORA DIAZ", parentesco: "Padre/Madre", taxes: true, cobertura: true, codigoQ: (codes || [])[0] || "" },
    { nombre: "JORGE VEGA LUNA", parentesco: "Padre/Madre", taxes: true, cobertura: true, codigoQ: (codes || [])[1] || "" },
    { nombre: "MIA SOTO VEGA", parentesco: "Hijo/a", taxes: true, cobertura: false }
  ],
  grupos: [{ miembros: ["ELENA MORA DIAZ", "JORGE VEGA LUNA"] }]
}, extra));

test("un solo grupo de padres: una línea +1 a nombre de quien tiene el código Q", () => {
  assert.deepEqual(N.buildReport(padres(["", "777"])).split("\n"), ["Q777 - Vega Luna, Jorge - App OC Ambetter 2027 - Call (LI) +1"]);
  assert.deepEqual(N.buildReport(padres(["555", ""])).split("\n"), ["Q555 - Mora Diaz, Elena - App OC Ambetter 2027 - Call (LI) +1"]);
  /* sin código todavía: la primera, sin el código de la titular */
  assert.deepEqual(N.buildReport(padres()).split("\n"), ["QXXXX - Mora Diaz, Elena - App OC Ambetter 2027 - Call (LI) +1"]);
  /* sin los grupos de My Plans & Programs, los padres van juntos igual */
  assert.deepEqual(N.buildReport(padres(["", "777"], { grupos: [] })).split("\n"), ["Q777 - Vega Luna, Jorge - App OC Ambetter 2027 - Call (LI) +1"]);
  /* New o Sin Code escrito en la casilla de uno también lo elige */
  assert.deepEqual(N.buildReport(padres(["", "new"])).split("\n"), ["New - Vega Luna, Jorge - App OC Ambetter 2027 - Call (LI) +1"]);
});

test("un solo grupo de padres: la casilla del código Q sale para los dos hasta que uno lo tiene", () => {
  const casillas = (d) => N.reportLines(d).map((r) => [r.idx, r.opciones]);
  assert.deepEqual(casillas(padres()), [[1, [1, 2]]]);
  assert.deepEqual(casillas(padres(["", "777"])), [[2, [2]]]);
  assert.deepEqual(casillas(padres(["555", ""])), [[1, [1]]]);
  /* los dos con código: siguen las dos, para borrar el que sobra; vale el primero */
  assert.deepEqual(casillas(padres(["555", "777"])), [[1, [1, 2]]]);
  /* las demás líneas: la casilla de su persona */
  assert.deepEqual(N.reportLines(hijos()).map((r) => r.opciones), [[1], [2], [3], [4]]);
});

test("un solo grupo de padres: el aviso pide el código de uno de los dos", () => {
  assert.deepEqual(codeWarnings(padres()), ["Reporte: falta el código Q de Elena o Jorge."]);
  assert.deepEqual(codeWarnings(padres(["", "777"])), []);
  /* «u» antes de un nombre que suena con o */
  const otto = padres([], { personas: padres().personas.map((p, i) => (i === 2 ? Object.assign({}, p, { nombre: "OTTO VEGA LUNA" }) : p)) });
  assert.deepEqual(codeWarnings(otto), ["Reporte: falta el código Q de Elena u Otto."]);
});

test("un solo grupo de padres: los archivos van a nombre de quien tiene el código Q", () => {
  const files = N.buildFileNames(padres(["", "777"]));
  assert.ok(files.every((f) => f.name.startsWith("Vega Luna, Jorge - ")), files.map((f) => f.name).join("\n"));
  assert.equal(nameOf(padres(["", "777"]), "plans"), "Vega Luna, Jorge - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(nameOf(padres(["", "777"]), "appsummary"), "Vega Luna, Jorge - OC_App Summary 2027");
  assert.equal(nameOf(padres(), "plans"), "Mora Diaz, Elena - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(nameOf(padres(["", "777"], { grupos: [] }), "plans"), "Vega Luna, Jorge - OC_My Plans & Programs Ambetter 2027 JAN");
  /* el apellido de la titular ya no va en los archivos: no se avisa */
  assert.ok(!N.warnings(padres(["", "777"], { apellidos: "" }), "").some((w) => /apellido del titular/.test(w)));
  /* Docs Submitted: sin etiqueta lo de quien da el nombre; con la suya lo de los demás */
  const doc = (persona) => N.buildFileNames(padres(["", "777"], { docs: [{ cat: "immigration", persona, enviado: true }] })).filter((f) => /^docsub/.test(f.k))[0].name;
  assert.equal(doc("JORGE VEGA LUNA"), "Vega Luna, Jorge - OC_Docs Submitted_Immigration status 2026 NOV");
  assert.equal(doc("ELENA MORA DIAZ"), "Vega Luna, Jorge - OC_Docs Submitted_Elena_Immigration status 2026 NOV");
  assert.equal(doc("ROSA VEGA MORA"), "Vega Luna, Jorge - OC_Docs Submitted_Rosa_Immigration status 2026 NOV");
});

test("un solo grupo con un solo hijo: los archivos y la línea van a su nombre", () => {
  const d = make({ line: "oc", outcome: "enviada", gestion: "nueva", codigoQ: "1234", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
    nombres: "NADIA", apellidos: "PARDO", fecha: "11/30/2026", grupos: [{ miembros: ["BRUNO PARDO"] }],
    personas: [{ titular: true, taxes: true, cobertura: false }, { nombre: "BRUNO PARDO", parentesco: "Hijo/a", taxes: true, cobertura: true, codigoQ: "111" }] });
  assert.deepEqual(N.buildReport(d).split("\n"), ["Q111 - Pardo, Bruno - App OC Ambetter 2027 - Call (LI)"]);
  assert.ok(N.buildFileNames(d).every((f) => f.name.startsWith("Pardo, Bruno - ")), N.buildFileNames(d).map((f) => f.name).join("\n"));
});

test("un solo grupo de padres: la nota dice de quién es la cuenta y quiénes tienen la cobertura", () => {
  assert.match(N.buildNote(padres(["", "777"])), /\nTitular de la cuenta: Rosa Vega Mora \(sin cobertura\)\.\nMiembros con cobertura: 2 \(Elena Mora Diaz, Jorge Vega Luna Q777\)\./);
});

test("un solo grupo de padres que se cancela: una línea +1 y los archivos de quien tiene el código", () => {
  const d = padres(["", "777"], { outcome: "cancelada", gestion: "renovacion" });
  assert.deepEqual(N.buildReport(d).split("\n"), ["Q777 - Vega Luna, Jorge - Renew OC Ambetter 2027_Cancelled - Call (LI) +1"]);
  assert.equal(nameOf(d, "plans"), "Vega Luna, Jorge - OC_My Plans & Programs Ambetter 2027 JAN CANCELLED");
});

test("los padres en grupos separados siguen como antes: una línea por grupo y los archivos de la titular", () => {
  const d = padres(["555", "777"], { grupos: [{ miembros: ["ELENA MORA DIAZ"] }, { miembros: ["JORGE VEGA LUNA"] }] });
  assert.deepEqual(N.buildReport(d).split("\n").map((l) => l.split(" - ").slice(0, 2).join(" ")), ["Q555 Mora Diaz, Elena", "Q777 Vega Luna, Jorge"]);
  assert.equal(nameOf(d, "plans"), "Vega Mora, Rosa_Elena_Jorge - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(nameOf(d, "appsummary"), "Vega Mora, Rosa - OC_App Summary 2027");
  /* el cónyuge con un hijo en el mismo grupo: a nombre del cónyuge, como antes */
  const sp = conyuge("NORA LEE KENT", { personas: [{ titular: true, taxes: true, cobertura: false },
    { nombre: "NORA LEE KENT", parentesco: "Cónyuge", sexo: "a", taxes: true, cobertura: true },
    { nombre: "ANA ALVAREZ", parentesco: "Hijo/a", taxes: true, cobertura: true }], grupos: [{ miembros: ["NORA KENT", "ANA ALVAREZ"] }] });
  assert.ok(N.buildFileNames(sp).every((f) => /^Kent, Nora Lee - /.test(f.name)), N.buildFileNames(sp).map((f) => f.name).join("\n"));
  assert.equal(N.buildReport(sp), "Q4321 - Kent, Nora Lee - App OC FB 2027 - Call (LI) +1");
});

test("los padres en un grupo y una nieta en otro: una línea +1 para los padres y la suya; los archivos, de la titular", () => {
  const mia = (extra) => padres(["", "777"], Object.assign({
    personas: padres().personas.map((p, i) => (i === 1 ? p : i === 2 ? Object.assign({}, p, { codigoQ: "777" }) : i === 3 ? Object.assign({}, p, { cobertura: true }) : p)),
    grupos: [{ miembros: ["ELENA MORA DIAZ", "JORGE VEGA LUNA"] }, { miembros: ["MIA SOTO VEGA"] }]
  }, extra));
  assert.deepEqual(N.buildReport(mia()).split("\n"), [
    "Q777 - Vega Luna, Jorge - App OC Ambetter 2027 - Call (LI) +1",
    "QXXXX - Soto Vega, Mia - App OC Ambetter 2027 - Call (LI)"
  ]);
  assert.deepEqual(N.reportLines(mia()).map((r) => r.opciones), [[2], [3]]);
  assert.equal(nameOf(mia(), "plans"), "Vega Mora, Rosa_Elena_Jorge_Mia - OC_My Plans & Programs Ambetter 2027 JAN");
  assert.equal(nameOf(mia(), "appsummary"), "Vega Mora, Rosa - OC_App Summary 2027");
  assert.match(N.buildNote(mia()), /Miembros con cobertura: 3 \(Elena Mora Diaz, Jorge Vega Luna Q777, Mia Soto Vega QXXXX\)\./);
  assert.deepEqual(codeWarnings(mia()), ["Reporte: falta el código Q de Mia."]);
  /* la cancelación solo de los padres: su línea +1 */
  const c = mia({ outcome: "cancelada", gestion: "renovacion" });
  c.personas = c.personas.map((p, i) => (i === 3 ? Object.assign({}, p, { cobertura: false }) : p));
  assert.deepEqual(N.buildReport(c).split("\n"), ["Q777 - Vega Luna, Jorge - Renew OC Ambetter 2027_Cancelled - Call (LI) +1"]);
});

test("un solo grupo en My Plans & Programs: +N aunque falte el parentesco o sean abuelos (Otro)", () => {
  /* cargado solo de My Plans & Programs: el parentesco queda vacío */
  const d = make({ line: "oc", outcome: "cancelada", gestion: "renovacion", codigoQ: "1234", compania: "AMBETTER", anio: "2027", efectiva: "01/01/2027",
    nombres: "ROSA", apellidos: "VEGA MORA", fecha: "11/30/2026", personas: [{ titular: true, taxes: true, cobertura: false }] });
  N.mergeMembers(d, ["ELENA MORA DIAZ", "JORGE VEGA LUNA"], true);
  d.grupos = [{ miembros: ["ELENA MORA DIAZ", "JORGE VEGA LUNA"] }];
  d.personas[2].codigoQ = "777";
  assert.deepEqual(N.buildReport(d).split("\n"), ["Q777 - Vega Luna, Jorge - Renew OC Ambetter 2027_Cancelled - Call (LI) +1"]);
  assert.equal(nameOf(d, "plans"), "Vega Luna, Jorge - OC_My Plans & Programs Ambetter 2027 JAN CANCELLED");
  const otro = padres(["", "777"], { personas: padres(["", "777"]).personas.map((p, i) => (i === 1 || i === 2 ? Object.assign({}, p, { parentesco: "Otro" }) : p)) });
  assert.deepEqual(N.buildReport(otro).split("\n"), ["Q777 - Vega Luna, Jorge - App OC Ambetter 2027 - Call (LI) +1"]);
  /* sin My Plans & Programs, sin un padre: cada uno su línea, como antes */
  assert.equal(N.buildReport(Object.assign({}, otro, { grupos: [] })).split("\n").length, 2);
});

test("un solo grupo de padres: un código Q de verdad gana a New o Sin Code escrito en la casilla del otro", () => {
  ["sin code", "new"].forEach((otro) => {
    const d = padres([otro, "777"]);
    assert.deepEqual(N.buildReport(d).split("\n"), ["Q777 - Vega Luna, Jorge - App OC Ambetter 2027 - Call (LI) +1"], otro);
    assert.ok(N.buildFileNames(d).every((f) => f.name.startsWith("Vega Luna, Jorge - ")), otro);
    /* las dos casillas siguen, para borrar el que sobra */
    assert.deepEqual(N.reportLines(d).map((r) => r.opciones), [[1, 2]], otro);
  });
});

test("un solo grupo de padres: sin código, el reporte se busca por los dos", () => {
  assert.deepEqual(N.reportLines(padres()).map((r) => [r.name, r.otros]), [["Mora Diaz, Elena", ["Vega Luna, Jorge"]]]);
  assert.deepEqual(N.reportLines(padres(["", "777"])).map((r) => [r.name, r.otros]), [["Vega Luna, Jorge", []]]);
  assert.deepEqual(N.reportLines(hijos()).map((r) => r.otros), [[], [], [], []]);
});

test("el cónyuge en un grupo y un hijo en otro: los archivos van con el titular; el SMS sigue saludando al cónyuge", () => {
  const sp = conyuge("NORA LEE KENT", { personas: [{ titular: true, taxes: true, cobertura: false },
    { nombre: "NORA LEE KENT", parentesco: "Cónyuge", sexo: "a", taxes: true, cobertura: true },
    { nombre: "ANA ALVAREZ", parentesco: "Hijo/a", taxes: true, cobertura: true }],
    grupos: [{ compania: "FLORIDA BLUE", miembros: ["NORA KENT"] }, { compania: "FLORIDA BLUE", miembros: ["ANA ALVAREZ"] }] });
  assert.equal(nameOf(sp, "appsummary"), "Alvarez, Tomas R - OC_App Summary 2027");
  assert.equal(nameOf(sp, "plans"), "Alvarez, Tomas R_Nora_Ana - OC_My Plans & Programs FB 2027 JAN");
  assert.match(N.buildSms(sp), /^Estimada Nora: /);
});

test("Pendiente con los padres: el Consent va a nombre de quien tiene el código Q, y la casilla sale para los dos", () => {
  const pend = (codes, extra) => padres(codes, Object.assign({ outcome: "pendiente", grupos: [] }, extra));
  assert.equal(nameOf(pend(["", "777"]), "consent"), "Vega Luna, Jorge - OC_Consent Ambetter 2026 NOV");
  assert.equal(nameOf(pend(["555", ""]), "consent"), "Mora Diaz, Elena - OC_Consent Ambetter 2026 NOV");
  assert.equal(N.changeSheet(pend(["", "777"])).archivo, "Vega Luna, Jorge - OC_Change Sheet 2027");
  /* sin reporte, la casilla sale por el grupo: las dos hasta que una tiene el código */
  assert.deepEqual(N.casillasQ(pend()), [1, 2]);
  assert.deepEqual(N.casillasQ(pend(["", "777"])), [2]);
  /* sin código, los archivos van a nombre de la primera y se avisa */
  assert.equal(nameOf(pend(), "consent"), "Mora Diaz, Elena - OC_Consent Ambetter 2026 NOV");
  const aviso = (d) => N.warnings(d, "").filter((w) => /código Q/.test(w));
  assert.deepEqual(aviso(pend()), ["Archivos: falta el código Q de Elena o Jorge (los archivos van a nombre de quien lo tiene)."]);
  assert.deepEqual(aviso(pend(["", "777"])), []);
  /* revisará los planes: no se guarda nada, no se avisa ni sale la casilla */
  assert.deepEqual(aviso(pend([], { revisaPlanes: true })), []);
  assert.deepEqual(N.casillasQ(pend([], { revisaPlanes: true })), []);
  /* el caso es New o Sin Code: no falta nada, como en la app enviada */
  assert.deepEqual(aviso(pend([], { codigoTipo: "New", codigoQ: "" })), []);
  assert.deepEqual(aviso(pend([], { codigoTipo: "Sin Code", codigoQ: "" })), []);
  /* el apellido de la titular ya no va en los archivos */
  assert.ok(!N.warnings(pend(["", "777"], { apellidos: "" }), "").some((w) => /apellido del titular/.test(w)));
});

test("Pendiente: un hijo solo, sus archivos; varios hijos, la titular; el cónyuge, como antes", () => {
  const base = { line: "oc", outcome: "pendiente", gestion: "nueva", codigoQ: "1234", compania: "AMBETTER", anio: "2027", fecha: "11/30/2026", nombres: "NADIA", apellidos: "PARDO" };
  const tit = { titular: true, taxes: true, cobertura: false };
  const uno = make(Object.assign({}, base, { personas: [tit, { nombre: "BRUNO PARDO", parentesco: "Hijo/a", taxes: true, cobertura: true, codigoQ: "111" }] }));
  assert.equal(nameOf(uno, "consent"), "Pardo, Bruno - OC_Consent Ambetter 2026 NOV");
  const varios = make(Object.assign({}, base, { personas: [tit, { nombre: "BRUNO PARDO", parentesco: "Hijo/a", taxes: true, cobertura: true },
    { nombre: "ELIAN PARDO", parentesco: "Hijo/a", taxes: true, cobertura: true }] }));
  assert.equal(nameOf(varios, "consent"), "Pardo, Nadia - OC_Consent Ambetter 2026 NOV");
  assert.deepEqual(N.casillasQ(varios), []);
  const sp = make(Object.assign({}, base, { personas: [tit, { nombre: "CARLOS RUIZ", parentesco: "Cónyuge", taxes: true, cobertura: true },
    { nombre: "ELENA MORA DIAZ", parentesco: "Padre/Madre", taxes: true, cobertura: true }] }));
  assert.equal(nameOf(sp, "consent"), "Ruiz, Carlos - OC_Consent Ambetter 2026 NOV");
  /* un solo candidato: no hay nada que elegir, no sale la casilla */
  assert.deepEqual(N.casillasQ(uno), []);
  /* un abuelo con el hijo de la titular van en grupos aparte: con la titular, sin casillas ni aviso */
  const nieta = make(Object.assign({}, base, { personas: [tit, { nombre: "ELENA MORA DIAZ", parentesco: "Padre/Madre", taxes: true, cobertura: true },
    { nombre: "MIA SOTO VEGA", parentesco: "Hijo/a", taxes: true, cobertura: true }] }));
  assert.equal(nameOf(nieta, "consent"), "Pardo, Nadia - OC_Consent Ambetter 2026 NOV");
  assert.deepEqual(N.casillasQ(nieta), []);
  /* la madre con un hermano de la titular (su hijo): un grupo */
  const hermano = make(Object.assign({}, base, { personas: [tit, { nombre: "ELENA MORA DIAZ", parentesco: "Padre/Madre", taxes: true, cobertura: true },
    { nombre: "LEO PARDO MORA", parentesco: "Hermano/a", taxes: true, cobertura: true, codigoQ: "222" }] }));
  assert.equal(nameOf(hermano, "consent"), "Pardo Mora, Leo - OC_Consent Ambetter 2026 NOV");
  assert.deepEqual(N.casillasQ(hermano), [2]);
  /* la app enviada sin My Plans & Programs: el abuelo y la nieta, una línea cada uno y los archivos de la titular */
  const env = Object.assign({}, nieta, { outcome: "enviada" });
  assert.equal(N.buildReport(env).split("\n").length, 2);
  assert.equal(nameOf(env, "appsummary"), "Pardo, Nadia - OC_App Summary 2027");
  /* la casilla en la app enviada: la de las líneas del reporte */
  assert.deepEqual(N.casillasQ(padres()), [1, 2]);
  assert.deepEqual(N.casillasQ(hijos()), [1, 2, 3, 4]);
  assert.deepEqual(N.casillasQ(madre()), [1, 0]);
});

test("tablaAjena: un Jr escrito tras el nombre es el mismo Jr del final", () => {
  const doc = { nombres: "", apellidos: "", personas: [{ nombre: "JULIO MENA DUARTE JR", titular: true }] };
  assert.equal(N.tablaAjena({ nombres: "JULIO JR.", apellidos: "MENA DUARTE" }, doc), false);
  assert.equal(N.tablaAjena({ nombres: "JULIO", apellidos: "MENA DUARTE" }, doc), true);
});

test("tablaAjena: la tabla de asegurados solo sirve si su titular es el del caso", () => {
  const doc = (fila, nombres, apellidos) => ({ nombres: nombres || "", apellidos: apellidos || "",
    personas: (fila ? [{ nombre: fila, titular: true }] : []).concat({ nombre: "ALBA ROSA MENA OCHOA" }) });
  const caso = (nombres, apellidos) => ({ nombres: nombres, apellidos: apellidos });
  /* la app asegura primero a la hija, o al cónyuge */
  assert.equal(N.tablaAjena(caso("JULIO", "MENA DUARTE"), doc("ALBA ROSA MENA OCHOA")), true);
  assert.equal(N.tablaAjena(caso("RAMON", "LUNA PRIETO"), doc("SILVIA LUNA PRIETO")), true);
  /* la misma persona escrita más corta, con guion o con inicial */
  assert.equal(N.tablaAjena(caso("Julio", "Mena"), doc("JULIO MENA DUARTE")), false);
  assert.equal(N.tablaAjena(caso("ANA", "TORRES-RIVERA"), doc("ANA TORRES RIVERA")), false);
  assert.equal(N.tablaAjena(caso("JULIO A.", "MENA DUARTE"), doc("JULIO ALBERTO MENA DUARTE")), false);
  /* sin nombre en el caso vale el del documento */
  assert.equal(N.tablaAjena(caso("", ""), doc("JULIO MENA DUARTE", "JULIO", "MENA DUARTE")), false);
  assert.equal(N.tablaAjena(caso("", ""), doc("ALBA ROSA MENA OCHOA", "JULIO", "MENA DUARTE")), true);
  /* sin la fila del titular decide el nombre del documento */
  assert.equal(N.tablaAjena(caso("JULIO", "MENA DUARTE"), doc("", "JULIO", "MENA DUARTE")), false);
  assert.equal(N.tablaAjena(caso("JULIO", "MENA DUARTE"), doc("")), true);
  /* sin tabla no hay nada que apartar */
  assert.equal(N.tablaAjena(caso("RAMON", "LUNA"), { nombres: "SILVIA", apellidos: "LUNA" }), false);
});

test("mergeHousehold suplementario: a quien el agente le corrigió el apellido no vuelve como otra persona", () => {
  const filas = [hijas[0], { nombre: "ALBA ROSA MENA OCHOGA", dob: "06/15/2021" }];
  const f = julio();
  N.mergeHousehold(f, filas, 3, false, true);
  const alba = f.personas[1];
  alba.nombre = "ALBA ROSA MENA OCHOA";
  delete alba.auto;
  N.mergeHousehold(f, filas, 3, false, true);
  assert.deepEqual(nombres(f), [["ALBA ROSA MENA OCHOA", "06/15/2021"]]);
  /* al quitar otro documento se vacía lo leído y se vuelve a usar la app */
  delete alba.orig; delete alba.filled; alba.dob = "";
  N.mergeHousehold(f, filas, 3, false, true);
  assert.deepEqual(nombres(f), [["ALBA ROSA MENA OCHOA", "06/15/2021"]]);
});

test("mergeHousehold suplementario: una fila reescrita con otra persona no recibe sus datos", () => {
  const filas = [hijas[0], { nombre: "ALBA ROSA MENA OCHOA", dob: "06/15/2021" }];
  const f = julio();
  N.mergeHousehold(f, filas, 3, false, true);
  Object.assign(f.personas[1], { nombre: "PEDRO MENA OCHOA", dob: "" });
  delete f.personas[1].auto; delete f.personas[1].orig; delete f.personas[1].filled;
  N.mergeHousehold(f, filas, 3, false, true);
  assert.deepEqual(nombres(f), [["PEDRO MENA OCHOA", ""], ["ALBA ROSA MENA OCHOA", "06/15/2021"]]);
});

test("mergeHousehold suplementario: el apellido con guion es el mismo, y lo quitado no vuelve", () => {
  const f = julio([{ nombre: "SOFIA MENA-OCHOA", taxes: true, cobertura: true, dob: "" }]);
  N.mergeHousehold(f, [hijas[0], { nombre: "SOFIA MENA OCHOA", dob: "06/15/2021" }], 3, false, true);
  assert.deepEqual(nombres(f), [["SOFIA MENA-OCHOA", "06/15/2021"]]);
  /* quitada del hogar: la app suplementaria no la devuelve */
  const g = julio();
  g.quitados = ["ALBA ROSA MENA OCHOA"];
  N.mergeHousehold(g, [hijas[0], { nombre: "ALBA ROSA MENA OCHOA" }], 3, false, true);
  assert.deepEqual(nombres(g), []);
});

test("mergeHousehold suplementario: la corrección se reconoce con dos aplicaciones que la escriben distinto", () => {
  const larga = [hijas[0], { nombre: "ALBA ROSA MENA OCHOGA", dob: "06/15/2021" }];
  const corta = [hijas[0], { nombre: "ALBA R MENA OCHOGA", dob: "06/15/2021" }];
  const f = julio();
  N.mergeHousehold(f, larga, 3, false, true);
  N.mergeHousehold(f, corta, 3, false, true);
  const alba = f.personas[1];
  alba.nombre = "ALBA ROSA MENA OCHOA";
  delete alba.auto; delete alba.orig; delete alba.filled; alba.dob = "";
  N.mergeHousehold(f, larga, 3, false, true);
  N.mergeHousehold(f, corta, 3, false, true);
  assert.deepEqual(nombres(f), [["ALBA ROSA MENA OCHOA", "06/15/2021"]]);
});

test("mergeHousehold suplementario: la corrección vale aunque otra aplicación no traiga el segundo nombre", () => {
  const larga = [hijas[0], { nombre: "ALBA ROSA MENA OCHOGA", dob: "06/15/2021" }];
  const corta = [hijas[0], { nombre: "ALBA MENA OCHOGA", dob: "06/15/2021" }];
  const f = julio();
  N.mergeHousehold(f, larga, 3, false, true);
  N.mergeHousehold(f, corta, 3, false, true);
  const alba = f.personas[1];
  alba.nombre = "ALBA ROSA MENA OCHOA";
  delete alba.auto;
  N.mergeHousehold(f, corta, 3, false, true);
  assert.deepEqual(nombres(f), [["ALBA ROSA MENA OCHOA", "06/15/2021"]]);
});

test("mergeHousehold suplementario: escribir encima a una hermana no le pasa los datos de la otra", () => {
  const filas = [hijas[0], hijas[1]];
  for (const otra of ["MARIA FERNANDA MENA OCHOA", "MARIA LUZ PRIETO SANZ"]) {
    const f = julio();
    N.mergeHousehold(f, filas, 3, false, true);
    const p = f.personas[1];
    p.nombre = otra; p.dob = "";
    delete p.auto; delete p.orig; delete p.filled;
    N.mergeHousehold(f, filas, 3, false, true);
    assert.deepEqual(nombres(f), [[otra, ""], dos[0]], otra);
  }
});

test("savableFiles: un documento apartado no se guarda con el nombre de este caso", () => {
  const mio = { name: "a.pdf", file: {}, res: { net: "plans" } };
  const ajeno = { name: "b.pdf", file: {}, res: { net: "plans" }, held: ["otro cliente"] };
  const pegado = { name: "Texto pegado", res: { net: "plans" } };
  const leyendo = { name: "c.pdf", file: {} };
  const otraClase = { name: "d.pdf", file: {}, res: { net: "eligibility" } };
  assert.deepEqual(N.savableFiles([mio, ajeno, pegado, leyendo, otraClase], "plans"), [mio]);
  assert.deepEqual(N.savableFiles([ajeno], "plans"), []);
  /* «Usar igual» le quita el aviso: vuelve a poderse guardar */
  delete ajeno.held;
  assert.deepEqual(N.savableFiles([mio, ajeno], "plans"), [mio, ajeno]);
});

test("docAgent: el agente sale del último documento usado, no de uno apartado", () => {
  const mio = { res: { fields: { agente: "ANA LIMA", npn: "11111111" } } };
  const ajeno = { res: { fields: { agente: "OTRO AGENTE", npn: "22222222" } }, held: ["otro cliente"] };
  assert.deepEqual(N.docAgent([mio, ajeno]), { name: "ANA LIMA", npn: "11111111" });
  assert.equal(N.docAgent([ajeno]), null);
  assert.equal(N.docAgent([{ name: "leyendo.pdf" }]), null);
  assert.deepEqual(N.docAgent([mio, { res: { fields: { npn: "33333333" } } }]), { name: "", npn: "33333333" });
});

test("docAgent: un documento del mismo cliente apartado por otro número sigue dando el agente anterior", () => {
  /* el App Summary del año pasado, en una renovación: otro número de aplicación */
  const anterior = { res: { fields: { agente: "ANA LIMA", npn: "11111111" } }, held: ["otro número de aplicación (4400000001, el caso tiene 4412345678)"] };
  assert.deepEqual(N.docAgent([anterior]), { name: "ANA LIMA", npn: "11111111" });
  anterior.held.unshift("otro cliente (ANA RUIZ, el caso es de BEATRIZ DIAZ)");
  assert.equal(N.docAgent([anterior]), null);
});

test("rereadEntry: volver a leer un archivo sigue pudiendo guardarse, con su OCR y su compañía", () => {
  const src = { name: "a.pdf", file: {}, text: "texto", ocr: true, ocrPages: 2, ocrTotal: 3, carrier: "OSCAR", words: [1], force: true, seq: 4, held: ["x"] };
  const e = N.rereadEntry(src);
  assert.deepEqual(e, { name: "a.pdf", status: "reading", applied: 0, file: src.file, ocr: true, ocrPages: 2, ocrTotal: 3, carrier: "OSCAR" });
  e.res = { net: "plans" };
  assert.deepEqual(N.savableFiles([e], "plans"), [e]);
  /* el texto pegado sin archivo sigue sin guardarse */
  assert.deepEqual(N.rereadEntry(null), { name: "Texto pegado", status: "reading", applied: 0 });
  assert.deepEqual(N.rereadEntry({ name: "b.txt", file: {} }), { name: "b.txt", status: "reading", applied: 0, file: {} });
});

test("keepOtherClient: quitar el documento del caso no libera a uno de otro cliente", () => {
  const prev = ["otro cliente (JUAN PEREZ GIL, el caso es de BEATRIZ DIAZ)"];
  const kept = ["otro cliente (JUAN PEREZ GIL, el caso era de BEATRIZ DIAZ)"];
  const co = ["otra compañía (Humana, el caso es de UHC)"];
  assert.deepEqual(N.keepOtherClient(prev, [], { nombres: "", apellidos: "" }), kept);
  assert.deepEqual(N.keepOtherClient(prev, [], { nombres: "JUAN", apellidos: "" }), kept);
  assert.deepEqual(N.keepOtherClient(prev, [], { nombres: "", apellidos: "DIAZ" }), kept);
  /* con nombre y apellidos en el caso decide la comparación */
  assert.deepEqual(N.keepOtherClient(prev, [], { nombres: "JUAN", apellidos: "PEREZ GIL" }), []);
  assert.deepEqual(N.keepOtherClient(co, [], {}), []);
  assert.deepEqual(N.keepOtherClient(undefined, [], {}), []);
  assert.deepEqual(N.keepOtherClient(kept, [], {}), kept);
  assert.deepEqual(N.keepOtherClient(prev, co, {}), co.concat(kept));
  assert.deepEqual(N.keepOtherClient(prev, prev, {}), prev);
  assert.equal(N.isOtherClient("otro cliente"), true);
  assert.equal(N.isOtherClient("otra compañía (Humana, el caso es de UHC)"), false);
  /* sigue sin dar el agente anterior */
  assert.equal(N.docAgent([{ held: kept, res: { fields: { npn: "11111111" } } }]), null);
});

test("keepCaseFields: «Usar igual» no cambia el cliente, la compañía ni los números del caso", () => {
  const doc = { nombres: "LUIS", apellidos: "PAZ", compania: "OSCAR", confirmacion: "C1", appId: "A1", poliza: "P1", prima: "$10.00" };
  assert.deepEqual(N.keepCaseFields({ nombres: "ANA", apellidos: "RUIZ", compania: "AMBETTER", confirmacion: "C0", appId: "A0", poliza: "P0" }, doc), { prima: "$10.00" });
  /* lo que el caso no tiene sí se llena */
  assert.deepEqual(N.keepCaseFields({ nombres: "ANA", apellidos: "RUIZ", compania: "" }, doc), { compania: "OSCAR", confirmacion: "C1", appId: "A1", poliza: "P1", prima: "$10.00" });
  assert.deepEqual(N.keepCaseFields({}, doc), doc);
  assert.notEqual(N.keepCaseFields({}, doc), doc);
});

test("docConflicts: un recibo apartado recuerda la compañía con que se leyó", () => {
  const caso = { compania: "DELTA DENTAL" };
  const pay = { line: "", type: "pay", fields: {} };
  assert.deepEqual(N.docConflicts(caso, "supp", pay, "AMBETTER"), ["otra compañía (AMBETTER, el caso es de DELTA DENTAL)"]);
  assert.deepEqual(N.docConflicts(caso, "supp", pay), []);
  /* lo que se lee ahora manda; y solo vale para recibos */
  assert.deepEqual(N.docConflicts(caso, "supp", { line: "", type: "pay", fields: { compania: "DELTA DENTAL" } }, "AMBETTER"), []);
  assert.deepEqual(N.docConflicts(caso, "supp", { line: "", type: "unknown", fields: {} }, "AMBETTER"), []);
  assert.deepEqual(N.docConflicts({ compania: "AMBETTER" }, "oc", pay, "AMBETTER"), []);
});

test("docConflicts: el mismo apellido con otro nombre de pila es otro cliente", () => {
  const caso = { nombres: "BEATRIZ", apellidos: "DIAZ", personas: [{ titular: true }] };
  const doc = (fields, line = "oc", type = "oc_app") => ({ line, type, fields });
  const otro = (d, c, extra = "") => "otro cliente (" + d + ", el caso es de " + c + ", mismo apellido pero otro nombre)" + extra;
  assert.deepEqual(N.docConflicts(caso, "oc", doc({ nombres: "ROSA", apellidos: "DIAZ" })), [otro("ROSA DIAZ", "BEATRIZ DIAZ")]);
  assert.deepEqual(N.docConflicts({ nombres: "BEATRIZ", apellidos: "DIAZ LOPEZ" }, "mc", doc({ nombres: "ELENA", apellidos: "DIAZ MORA" }, "mc", "mc_soa")), [otro("ELENA DIAZ MORA", "BEATRIZ DIAZ LOPEZ")]);
  /* un recibo de la misma compañía: solo el otro cliente */
  assert.deepEqual(N.docConflicts(Object.assign({ compania: "Ambetter" }, caso), "oc", doc({ nombres: "ROSA", apellidos: "DIAZ", compania: "Ambetter" }, "", "pay")), [otro("ROSA DIAZ", "BEATRIZ DIAZ")]);
  /* otra vocal al final no es un error de tecleo */
  assert.equal(N.docConflicts({ nombres: "MARIO", apellidos: "DIAZ" }, "oc", doc({ nombres: "MARIA", apellidos: "DIAZ" })).length, 1);
  assert.equal(N.docConflicts({ nombres: "LUIS", apellidos: "DIAZ" }, "oc", doc({ nombres: "LUISA", apellidos: "DIAZ" })).length, 1);
  /* un segundo nombre distinto es otra persona */
  assert.equal(N.docConflicts({ nombres: "MARIA JOSE", apellidos: "DIAZ" }, "mc", doc({ nombres: "MARIA FERNANDA", apellidos: "DIAZ" }, "mc", "mc_soa")).length, 1);
  assert.equal(N.docConflicts({ nombres: "JUAN CARLOS", apellidos: "DIAZ" }, "oc", doc({ nombres: "JUAN", apellidos: "PABLO DIAZ" })).length, 1);
  /* otro DOB */
  const jose = { nombres: "JOSE", apellidos: "DIAZ", personas: [{ titular: true, dob: "03/14/1985" }] };
  assert.equal(N.docConflicts(jose, "oc", doc({ nombres: "PEPE", apellidos: "DIAZ", dob: "07/07/1990" })).length, 1);
});

test("docConflicts: el mismo apellido sigue siendo del caso si es alguien del hogar o el mismo nombre", () => {
  const caso = { nombres: "BEATRIZ", apellidos: "DIAZ", personas: [{ titular: true }] };
  const doc = (fields, line = "oc", type = "oc_app") => ({ line, type, fields });
  const ok = (c, d, line = "oc") => assert.deepEqual(N.docConflicts(c, line, d), [], JSON.stringify(d.fields));
  /* el cónyuge y un hijo del hogar */
  const hogar = { nombres: "BEATRIZ", apellidos: "DIAZ", personas: [{ titular: true }, { nombre: "JUAN DIAZ", parentesco: "Cónyuge" }, { nombre: "ANA SOFIA DIAZ RUIZ", parentesco: "Hijo/a" }] };
  ok(hogar, doc({ nombres: "JUAN", apellidos: "DIAZ" }));
  ok(hogar, doc({ nombres: "SOFIA", apellidos: "DIAZ RUIZ" }));
  ok(hogar, doc({ nombres: "ANA", apellidos: "RUIZ DIAZ" }));
  /* el documento nombra al titular del caso entre su gente */
  ok(caso, doc({ nombres: "JUAN", apellidos: "DIAZ", personas: [{ nombre: "JUAN DIAZ", titular: true }, { nombre: "BEATRIZ DIAZ", parentesco: "Cónyuge" }] }));
  ok(caso, doc({ nombres: "JUAN", apellidos: "DIAZ", docs: [{ cat: "income", persona: "BEATRIZ DIAZ" }] }));
  /* una lista de miembros (My Plans & Programs) es de la familia: solo los hijos también */
  ok(caso, doc({ nombres: "LUIS", apellidos: "DIAZ", miembros: "LUIS DIAZ\nBEATRIZ DIAZ" }, "oc", "oc_plans"));
  ok({ nombres: "NADIA", apellidos: "PARDO", personas: [{ titular: true }] }, doc({ nombres: "BRUNO", apellidos: "PARDO", miembros: "BRUNO PARDO\nELIAN PARDO" }, "oc", "oc_plans"));
  /* el hijo del hogar en su recibo */
  ok({ nombres: "NADIA", apellidos: "PARDO", personas: [{ titular: true }, { nombre: "BRUNO PARDO", parentesco: "Hijo/a" }] }, doc({ nombres: "BRUNO", apellidos: "PARDO" }, "", "pay"));
  /* un segundo nombre, una inicial, acentos y tecleo, JR */
  ok({ nombres: "MARIA", apellidos: "DIAZ" }, doc({ nombres: "ANA", apellidos: "MARIA DIAZ" }));
  ok({ nombres: "ANA MARIA", apellidos: "DIAZ" }, doc({ nombres: "MARIA", apellidos: "DIAZ" }));
  ok(caso, doc({ nombres: "B", apellidos: "DIAZ" }));
  ok(caso, doc({ nombres: "", apellidos: "DIAZ" }));
  ok({ nombres: "BEATRIZ", apellidos: "DÍAZ" }, doc({ nombres: "BEATRIS", apellidos: "DIAZ" }));
  ok({ nombres: "YANET", apellidos: "DIAZ" }, doc({ nombres: "YANETH", apellidos: "DIAZ" }));
  ok({ nombres: "PEDRO", apellidos: "DIAZ JR" }, doc({ nombres: "PEDRO", apellidos: "DIAZ" }));
  ok({ nombres: "BEATRIZ", apellidos: "DIAZ LOPEZ" }, doc({ nombres: "BEATRIZ", apellidos: "DIAZ DE MORA" }));
  /* el mismo DOB: un apodo */
  ok({ nombres: "JOSE", apellidos: "DIAZ", personas: [{ titular: true, dob: "03/14/1985" }] }, doc({ nombres: "PEPE", apellidos: "DIAZ", dob: "03/14/1985" }));
  /* suplementario: la póliza puede asegurar solo a un hijo o al cónyuge */
  const supp = doc({ nombres: "ALBA ROSA", apellidos: "MENA OCHOA", personas: [{ nombre: "ALBA ROSA MENA OCHOA", titular: true }] }, "supp", "supp_app");
  ok({ nombres: "JULIO", apellidos: "MENA DUARTE" }, supp, "supp");
  ok({ nombres: "JULIO", apellidos: "MENA DUARTE" }, supp, "oc");
  ok({ nombres: "JULIO", apellidos: "MENA DUARTE" }, doc({ nombres: "ALBA", apellidos: "MENA" }, "", "pay"), "supp");
});

test("swapLine: cada pestaña de producto guarda su compañía, plan, prima, pago y casillas", () => {
  const keys = ["compania", "plan", "prima", "pagoMonto", "planes"];
  const fresh = () => ({ compania: "", plan: "", prima: "", pagoMonto: "", planes: [{ compania: "", plan: "", prima: "", sel: false }] });
  const st = { f: Object.assign(fresh(), { nombres: "ANA", anio: "2027", compania: "DELTA DENTAL", plan: "PPO", prima: "$20.00", net: { app: true } }),
    auto: { compania: true, nombres: true }, rank: { compania: 3 }, base: { compania: "DELTA DENTAL", nombres: "ANA" } };
  const stash = {};
  /* la pestaña nueva empieza vacía; lo del cliente no se toca */
  assert.equal(N.swapLine(st, stash, "supp", "oc", keys, fresh()), null);
  assert.deepEqual([st.f.compania, st.f.plan, st.f.prima, st.f.nombres, st.f.anio], ["", "", "", "ANA", "2027"]);
  assert.deepEqual(st.f.net, {});
  assert.deepEqual([st.auto, st.rank, st.base], [{ nombres: true }, {}, { nombres: "ANA" }]);
  assert.deepEqual(Object.keys(stash), ["supp"]);
  /* lo de Obamacare, y de vuelta a Suplementario */
  st.f.compania = "AMBETTER"; st.f.prima = "$1.00"; st.f.net.appsummary = true;
  const snap = N.swapLine(st, stash, "oc", "supp", keys, fresh());
  assert.equal(snap.f.compania, "DELTA DENTAL");
  assert.deepEqual([st.f.compania, st.f.plan, st.f.prima], ["DELTA DENTAL", "PPO", "$20.00"]);
  assert.deepEqual(st.f.net, { app: true });
  assert.deepEqual([st.auto, st.rank, st.base], [{ nombres: true, compania: true }, { compania: 3 }, { nombres: "ANA", compania: "DELTA DENTAL" }]);
  assert.deepEqual(Object.keys(stash), ["oc"]);
  assert.deepEqual([stash.oc.f.compania, stash.oc.f.prima, stash.oc.net], ["AMBETTER", "$1.00", { appsummary: true }]);
  /* se mueven: lo que se cambia después no toca lo guardado */
  st.f.planes.push({ plan: "X" });
  assert.equal(stash.oc.f.planes.length, 1);
});

test("dropDocValues: al quitar un documento, las otras pestañas sueltan lo que llenaron documentos", () => {
  const fresh = () => ({ compania: "", plan: "", prima: "", efectiva: "", planes: [] });
  const snap = { f: { compania: "AMBETTER", plan: "Gold", prima: "$5.00", efectiva: "01/01/2027", planes: [{ plan: "A", auto: true }, { plan: "B" }] },
    auto: { compania: true, efectiva: "calc" }, rank: { compania: 2 }, base: { compania: "AMBETTER" }, net: { appsummary: true, app: true } };
  N.dropDocValues(snap, fresh(), ["appsummary", ""]);
  assert.deepEqual(snap.f, { compania: "", plan: "Gold", prima: "$5.00", efectiva: "01/01/2027", planes: [{ plan: "B" }] });
  assert.deepEqual([snap.auto, snap.rank, snap.base, snap.net], [{ efectiva: "calc" }, {}, {}, { appsummary: false, app: true }]);
});

test("fileLine y savableFiles: un documento se guarda solo desde la pestaña de su línea", () => {
  const app = { name: "a.pdf", file: {}, res: { line: "oc", net: "appsummary" } };
  const pay = { name: "p.pdf", file: {}, res: { line: "", net: "payment" }, lineFor: "supp" };
  assert.equal(N.fileLine(app), "oc");
  assert.equal(N.fileLine(pay), "supp");
  assert.equal(N.fileLine({ res: { line: "" } }), "");
  assert.deepEqual(N.savableFiles([app], "appsummary", "supp"), []);
  assert.deepEqual(N.savableFiles([app], "appsummary", "oc"), [app]);
  assert.deepEqual(N.savableFiles([pay], "payment", "supp"), [pay]);
  assert.deepEqual(N.savableFiles([pay], "payment", "oc"), []);
  assert.deepEqual(N.savableFiles([app], "appsummary"), [app]);
});

test("lineIdentity: un documento de otra línea se compara con lo que tiene esa pestaña", () => {
  const f = { nombres: "BEATRIZ", apellidos: "DIAZ", personas: [{ titular: true }], compania: "DELTA DENTAL", appId: "4412345678", poliza: "S1" };
  const oc = { line: "oc", type: "oc_app", fields: { nombres: "BEATRIZ", apellidos: "DIAZ", compania: "OSCAR", appId: "4400000001" } };
  /* sin nada en esa pestaña: solo el cliente */
  assert.deepEqual(N.docConflicts(N.lineIdentity(f, null), "oc", oc), []);
  assert.deepEqual(N.lineIdentity(f, null), { nombres: "BEATRIZ", apellidos: "DIAZ", personas: f.personas, compania: "", confirmacion: "", poliza: "", appId: "" });
  /* lo escrito en Obamacare */
  const snap = { f: { compania: "AMBETTER", confirmacion: "", poliza: "" } };
  assert.deepEqual(N.docConflicts(N.lineIdentity(f, snap), "oc", oc), ["otra compañía (OSCAR, el caso es de AMBETTER)"]);
  /* otro cliente sigue contando */
  assert.equal(N.docConflicts(N.lineIdentity({ nombres: "ANA", apellidos: "RUIZ" }, null), "oc", oc).length, 1);
});

test("rereadEntry: volver a leer sigue en la pestaña en que se usó y sigue apartado si era de otro cliente", () => {
  const otro = "otro cliente (ROSA PEREZ, el caso es de BEATRIZ DIAZ)";
  const e = N.rereadEntry({ name: "p.pdf", file: {}, lineFor: "supp", dropLine: "oc", held: [otro, "otra compañía (A, el caso es de B)"] });
  assert.deepEqual(e, { name: "p.pdf", status: "reading", applied: 0, file: {}, lineFor: "supp", dropLine: "oc", held: [otro] });
  /* «Usar igual» se vuelve a pedir: el texto corregido se revisa otra vez */
  assert.equal(N.rereadEntry({ name: "p.pdf", held: ["otra compañía (A, el caso es de B)"] }).held, undefined);
  assert.equal(N.rereadEntry({ name: "p.pdf", force: true, held: [otro] }).held, undefined);
});

test("homeLine y fileLine: el consentimiento es de Obamacare aunque se suelte en otra pestaña", () => {
  assert.equal(N.homeLine({ type: "consent", line: "" }), "oc");
  assert.equal(N.homeLine({ type: "pay", line: "" }), "");
  assert.equal(N.fileLine({ res: { type: "consent", line: "" }, lineFor: "supp" }), "oc");
  const consent = { name: "c.pdf", file: {}, res: { type: "consent", line: "", net: "consent" } };
  assert.deepEqual(N.savableFiles([consent], "consent", "oc"), [consent]);
});

test("keepCaseFields: «Usar igual» llena solo lo que el caso no tenía al usarlo, y con otra compañía no cambia el producto", () => {
  const doc = { nombres: "ROSA", apellidos: "DIAZ", compania: "OSCAR", plan: "Silver", prima: "$1.00", telCompania: "800", soaFecha: "01/02/2027" };
  /* el caso tenía nombre al usarlo: aunque después se vacíe, el documento no lo pone */
  assert.deepEqual(N.keepCaseFields({}, doc, ["compania"], ["compania", "plan", "prima", "telCompania"]), { compania: "OSCAR", plan: "Silver", prima: "$1.00", telCompania: "800", soaFecha: "01/02/2027" });
  /* otra compañía en el caso: el plan, la prima y el teléfono tampoco */
  assert.deepEqual(N.keepCaseFields({ compania: "AMBETTER" }, doc, ["nombres", "apellidos"], ["compania", "plan", "prima", "telCompania"]), { nombres: "ROSA", apellidos: "DIAZ", soaFecha: "01/02/2027" });
  /* la misma compañía: el producto sí */
  assert.deepEqual(N.keepCaseFields({ compania: "OSCAR" }, doc, [], ["compania", "plan", "prima", "telCompania"]), { plan: "Silver", prima: "$1.00", telCompania: "800", soaFecha: "01/02/2027" });
});

test("docConflicts: con el mismo apellido, alguien de un documento ya usado del caso no es otro cliente", () => {
  /* el caso está a nombre de LUIS; el App Summary es de su esposa ANA, y su recibo y su carta también */
  const caso = { nombres: "LUIS", apellidos: "TORRES", personas: [{ titular: true }], conocidos: ["ANA TORRES", "SOFIA TORRES"] };
  assert.deepEqual(N.docConflicts(caso, "oc", { line: "", type: "pay", fields: { nombres: "ANA", apellidos: "TORRES" } }), []);
  assert.deepEqual(N.docConflicts(caso, "oc", { line: "oc", type: "oc_elig", fields: { nombres: "ANA", apellidos: "TORRES" } }), []);
  assert.equal(N.docConflicts(caso, "oc", { line: "oc", type: "oc_elig", fields: { nombres: "MARTA", apellidos: "TORRES" } }).length, 1);
});

test("docConflicts: un nombre que solo se parece por una letra, con otro DOB, es otra persona", () => {
  const caso = { nombres: "ANDRES", apellidos: "DIAZ", personas: [{ titular: true, dob: "03/14/1988" }] };
  assert.equal(N.docConflicts(caso, "oc", { line: "oc", type: "oc_app", fields: { nombres: "ANDREA", apellidos: "DIAZ", dob: "02/02/2001" } }).length, 1);
  /* sin DOB, o con el mismo, se toma por un error de tecleo */
  assert.deepEqual(N.docConflicts(caso, "oc", { line: "oc", type: "oc_app", fields: { nombres: "ANDREA", apellidos: "DIAZ" } }), []);
  assert.deepEqual(N.docConflicts(caso, "oc", { line: "oc", type: "oc_app", fields: { nombres: "ANDRSE", apellidos: "DIAZ", dob: "03/14/1988" } }), []);
});

test("sin prima en la aplicación, la prima es lo que se pagó", () => {
  const paid = { pagoEstado: "PAYMENT", pagoMonto: "$31.40" };
  assert.equal(N.primaDelPago(Object.assign({ prima: "" }, paid), "supp", false), "$31.40");
  assert.equal(N.primaDelPago(Object.assign({ prima: "" }, paid), "oc", false), "$31.40");
  /* la prima de la aplicación o la escrita a mano no se toca */
  assert.equal(N.primaDelPago(Object.assign({ prima: "$38.50" }, paid), "supp", false), null);
  /* la que salió del pago sigue al pago */
  assert.equal(N.primaDelPago({ prima: "$31.40", pagoEstado: "PAYMENT", pagoMonto: "$30.00" }, "supp", true), "$30.00");
  assert.equal(N.primaDelPago(Object.assign({ prima: "$31.40" }, paid), "supp", true), null);
  /* sin pago confirmado (o sin monto) la que salió del pago se quita */
  assert.equal(N.primaDelPago({ prima: "$31.40", pagoEstado: "NO PAYMENT", pagoMonto: "$31.40" }, "supp", true), "");
  assert.equal(N.primaDelPago({ prima: "$31.40", pagoEstado: "PAYMENT", pagoMonto: "" }, "supp", true), "");
  assert.equal(N.primaDelPago({ prima: "", pagoEstado: "", pagoMonto: "" }, "supp", false), null);
  /* Medicare: la prima va con su interruptor */
  assert.equal(N.primaDelPago(Object.assign({ prima: "" }, paid), "mc", false), null);
});
