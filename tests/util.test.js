"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const U = require("../js/util.js");

test("fechas: se aceptan las formas habituales de escribirlas", () => {
  assert.equal(U.parseDate("1/5/27"), "01/05/2027");
  assert.equal(U.parseDate("01-05-2027"), "01/05/2027");
  assert.equal(U.parseDate("2027-01-05"), "01/05/2027");
  assert.equal(U.parseDate("01052027"), "01/05/2027");
  assert.equal(U.parseDate("Jan 5, 2027"), "01/05/2027");
  assert.equal(U.parseDate("February 12, 2027"), "02/12/2027");
  assert.equal(U.parseDate("5 de enero de 2027"), "01/05/2027");
  assert.equal(U.parseDate("13/45/2027"), "");
  assert.equal(U.parseDate("02/30/2027"), "");
  assert.equal(U.parseDate("mañana"), "");
});

test("fechas: sumar días y meses, y formato del task de documentos", () => {
  assert.equal(U.addDays("12/30/2026", 3), "01/02/2027");
  assert.equal(U.addMonths("01/31/2027", 1), "02/28/2027");
  assert.equal(U.taskDate("07/09/2024"), "JUL/09/2024");
  assert.equal(U.taskDate(""), "");
});

test("hora de referencia", () => {
  assert.equal(U.parseTime("9"), "09:00");
  assert.equal(U.parseTime("930"), "09:30");
  assert.equal(U.parseTime("2pm"), "14:00");
  assert.equal(U.parseTime("12 am"), "00:00");
  assert.equal(U.parseTime("14:15"), "14:15");
  assert.equal(U.parseTime("25:00"), "");
});

test("dinero", () => {
  assert.equal(U.parseMoney("850.1"), "$850.10");
  assert.equal(U.parseMoney("$1,200"), "$1,200.00");
  assert.equal(U.parseMoney("0"), "$0.00");
  assert.equal(U.parseMoney("abc"), "");
});

test("nombres", () => {
  assert.deepEqual(U.splitName("Beatriz Diaz"), { nombres: "Beatriz", apellidos: "Diaz" });
  assert.deepEqual(U.splitName("Beatriz Diaz Perez"), { nombres: "Beatriz", apellidos: "Diaz Perez" });
  assert.deepEqual(U.splitName("Maria Elena Diaz Perez"), { nombres: "Maria Elena", apellidos: "Diaz Perez" });
  assert.deepEqual(U.splitName("Juan de la Cruz"), { nombres: "Juan", apellidos: "de la Cruz" });
  assert.equal(U.titleCase("VARONA DE LA PENA"), "Varona De La Pena");
  assert.equal(U.titleCase("o'neil-perez"), "O'Neil-Perez");
  assert.equal(U.initials("Rosa Mendez"), "RM");
  assert.equal(U.initials("Marta Gil Romero"), "MG");
});

test("hora de la llamada y año-mes de los archivos", () => {
  assert.equal(U.to12h("14:44"), "02:44");
  assert.equal(U.to12h("2:44pm"), "02:44");
  assert.equal(U.to12h("00:15"), "12:15");
  assert.equal(U.to12h("abc"), "");
  assert.equal(U.timeLabel("14:30"), "2:30 PM");
  assert.equal(U.timeLabel("09:00"), "9:00 AM");
  assert.equal(U.timeLabel("12:00"), "12:00 PM");
  const slots = U.halfHourSlots();
  assert.ok(slots.every((s) => /:(00|30)$/.test(s.v)), "solo :00 y :30");
  assert.equal(slots[0].v, "07:00");
  assert.equal(slots[slots.length - 1].v, "21:30");
  assert.ok(slots.some((s) => s.v === "09:00" && s.l === "09:00 · 9:00 AM"));
  assert.equal(U.yearMonth("3/20/26"), "2026 MAR");
  /* el task lleva la hora en punto o y media de antes; la nota, la exacta */
  assert.equal(U.floorSlot("09:13"), "09:00");
  assert.equal(U.floorSlot("09:32"), "09:30");
  assert.equal(U.floorSlot("09:30"), "09:30");
  assert.equal(U.floorSlot("14:59"), "14:30");
  assert.equal(U.floorSlot(""), "");
  assert.equal(U.parseClock("934"), "09:34");
  assert.equal(U.parseClock("2:13"), "14:13");
  assert.equal(U.parseClock("9:34am"), "09:34");
  assert.equal(U.parseSlot("9:34"), "09:30", "redondear sigue igual");
  assert.equal(U.yearMonth(""), "");
});

test("año de plan: desde octubre se vende el siguiente", () => {
  assert.equal(U.defaultPlanYear(new Date(2026, 10, 14)), "2027");
  assert.equal(U.defaultPlanYear(new Date(2027, 1, 1)), "2027");
});

test("archivo del equipo: se lee, se limpia y vuelve a escribirse igual", () => {
  const text = JSON.stringify({ app: "qagency-toolbox-team", version: 1, team: [
    { name: "  Ana   Torres ", ini: "di", agentIni: "li", npn: "1000-0001", tel: "(305) 555-0101", telSoa: " (786)  555-0142 ", extra: "x" },
    { name: "Rosa Mendez" },
    { name: "rosa mendez", ini: "ZZ" },
    { name: "", ini: "XX" }
  ] });
  const r = U.parseTeam(text);
  assert.equal(r.error, undefined);
  assert.deepEqual(r.team, [
    { name: "Ana Torres", ini: "DI", agentIni: "LI", npn: "10000001", tel: "(305) 555-0101", telSoa: "(786) 555-0142" },
    { name: "Rosa Mendez", ini: "RM", npn: "" }
  ]);
  assert.deepEqual(U.parseTeam(U.teamFile(r.team)).team, r.team);
  assert.equal(JSON.parse(U.teamFile(r.team)).app, "qagency-toolbox-team");
  /* también una lista sola, sin el sobre */
  assert.deepEqual(U.parseTeam('[{"name":"Rosa Mendez","ini":"RM"}]').team, [{ name: "Rosa Mendez", ini: "RM", npn: "" }]);
  /* agentIni igual a ini no se guarda */
  assert.deepEqual(U.parseTeam('[{"name":"Rosa Mendez","ini":"RM","agentIni":"RM"}]').team, [{ name: "Rosa Mendez", ini: "RM", npn: "" }]);
});

test("archivo del equipo: un archivo que no sirve da un mensaje y ninguna lista", () => {
  ["no es json", "{}", "[]", '{"team":[{"ini":"AB"}]}', '{"team":"Ana"}', "null", "42", '[{"name":5}]'].forEach((t) => {
    const r = U.parseTeam(t);
    assert.equal(r.team, undefined, t);
    assert.match(r.error, /archivo del equipo/, t);
  });
});

test("versiones: solo una más nueva cuenta como actualización", () => {
  assert.equal(U.newerVersion("1.10.0", "1.9.0"), true);
  assert.equal(U.newerVersion("2.0", "1.9.9"), true);
  assert.equal(U.newerVersion("1.9.1", "1.9"), true);
  assert.equal(U.newerVersion("1.9.0", "1.9.0"), false);
  assert.equal(U.newerVersion("1.9", "1.9.0"), false);
  assert.equal(U.newerVersion("1.8.9", "1.9.0"), false);
  ["", null, "v1.10", "1.10.0-beta", "abc", "1..2"].forEach((v) => assert.equal(U.newerVersion(v, "1.9.0"), false, String(v)));
});

test("perfil: la copia instalada sabe si la abrió su ícono, con el perfil propio del navegador", () => {
  const installed = "/C:/Users/Ana%20Torres/AppData/Local/QAgencyToolbox/QAgency-Toolbox.html";
  assert.equal(U.launchCheck({ protocol: "file:", pathname: installed, search: "?perfil=propio" }), "propio");
  /* un ancla vieja, el archivo abierto con doble clic o un marcador */
  assert.equal(U.launchCheck({ protocol: "file:", pathname: installed, search: "" }), "otro");
  assert.equal(U.launchCheck({ protocol: "file:", pathname: installed.toLowerCase(), search: "?x=1" }), "otro");
  /* otra copia del archivo (la de dist, una descargada) o la versión web no avisan */
  assert.equal(U.launchCheck({ protocol: "file:", pathname: "/C:/Users/Ana/Downloads/QAgency-Toolbox.html", search: "" }), "");
  assert.equal(U.launchCheck({ protocol: "https:", pathname: "/QAgencyToolbox/QAgency-Toolbox.html", search: "" }), "");
  assert.equal(U.launchCheck(null), "");
});

test("inicio: el saludo usa la hora y el primer nombre de quien escribe", () => {
  assert.equal(U.greeting(9, "Laura Gomez"), "Buenos días, Laura.");
  assert.equal(U.greeting(14, "laura gomez"), "Buenas tardes, Laura.");
  assert.equal(U.greeting(20, "Laura Gomez"), "Buenas noches, Laura.");
  assert.equal(U.greeting(3, "Laura Gomez"), "Buenas noches, Laura.");
  assert.equal(U.greeting(12, ""), "Buenas tardes.");
  assert.equal(U.greeting(6, null), "Buenos días.");
  /* la lista de situaciones de cada línea, como se dice */
  assert.equal(U.joinOr(["App enviada", "Pendiente", "Cancelación"]), "App enviada, pendiente o cancelación");
  assert.equal(U.joinOr(["App enviada", "Sin cambios"]), "App enviada o sin cambios");
  assert.equal(U.joinOr(["Cotización"]), "Cotización");
  assert.equal(U.joinOr([]), "");
});

test("secciones: la línea de resumen junta los valores sin repetir ni dejar huecos", () => {
  assert.equal(U.summaryLine(["Beatriz", " Diaz ", "", null, "Q1234"]), "Beatriz · Diaz · Q1234");
  assert.equal(U.summaryLine(["Call", "call", "11/18/2026"]), "Call · 11/18/2026");
  assert.equal(U.summaryLine([]), "Sin datos todavía");
  assert.equal(U.summaryLine(["", "  "]), "Sin datos todavía");
});

test("salidas: el aviso dice cuántos datos faltan en una sola línea", () => {
  assert.equal(U.pendingLabel(1), "Falta 1 dato antes de copiar");
  assert.equal(U.pendingLabel(6), "Faltan 6 datos antes de copiar");
  assert.equal(U.pendingLabel(0), "Lista para copiar");
});

test("parseBirth: una fecha de nacimiento con el año en dos cifras no queda en el futuro", () => {
  assert.equal(U.parseBirth("5/2/80"), "05/02/1980");
  assert.equal(U.parseBirth("5/2/12"), "05/02/2012");
  assert.equal(U.parseBirth("05/02/1980"), "05/02/1980");
  assert.equal(U.parseBirth("hola"), "");
});

test("archivo del equipo: la agencia de cada agente se guarda y se lee", () => {
  const r = U.parseTeam(JSON.stringify([
    { name: "Laura Gomez", ini: "LG", npn: "12345678", oficina: " ATH  Insurance " },
    { name: "Rosa Mendez", ini: "RM", npn: "87654321", oficina: "" }
  ]));
  assert.deepEqual(r.team, [
    { name: "Laura Gomez", ini: "LG", npn: "12345678", oficina: "ATH Insurance" },
    { name: "Rosa Mendez", ini: "RM", npn: "87654321" }
  ]);
  assert.deepEqual(U.parseTeam(U.teamFile(r.team)).team, r.team);
});

test("archivo del equipo: lleva los enlaces de SignWell, sin el nombre ni la oficina", () => {
  const team = [{ name: "Laura Gomez", ini: "LG", npn: "12345678" }];
  const links = { soa_en: " https://www.signwell.com/abc ", consent_qa_es: "", raro: "javascript:alert(1)" };
  const file = U.teamFile(team, links);
  const data = JSON.parse(file);
  assert.deepEqual(data.signLinks, { soa_en: "https://www.signwell.com/abc" });
  assert.equal(data.autor, undefined);
  assert.equal(data.oficina, undefined);
  const r = U.parseTeam(file);
  assert.deepEqual(r.team, team);
  assert.deepEqual(r.signLinks, { soa_en: "https://www.signwell.com/abc" });
  /* un archivo de antes, sin enlaces, sigue sirviendo */
  assert.deepEqual(U.parseTeam(U.teamFile(team)).signLinks, {});
  assert.deepEqual(U.parseTeam(JSON.stringify(team)).signLinks, {});
});

test("archivo del equipo: lleva también los IDs de las plantillas de SignWell (envío por la API), solo letras, números, - y _", () => {
  const team = [{ name: "Laura Gomez", ini: "LG", npn: "12345678" }];
  const ids = { "consent-qa-es": " a1B2-c3_d4 ", "soa-en": "", "soa-es": "x y", raro: "<script>" };
  const file = U.teamFile(team, {}, ids);
  const data = JSON.parse(file);
  assert.deepEqual(data.signTemplates, { "consent-qa-es": "a1B2-c3_d4" });
  assert.equal(data.signLinks, undefined);
  assert.deepEqual(U.parseTeam(file).signTemplates, { "consent-qa-es": "a1B2-c3_d4" });
  /* un archivo de antes, sin IDs, sigue sirviendo y sale igual que antes */
  assert.deepEqual(U.parseTeam(U.teamFile(team)).signTemplates, {});
  assert.deepEqual(U.parseTeam(JSON.stringify(team)).signTemplates, {});
  assert.equal(U.teamFile(team, { soa_en: "https://www.signwell.com/abc" }), U.teamFile(team, { soa_en: "https://www.signwell.com/abc" }, {}));
});

test("archivo del equipo: lleva el código de firma de cada oficina (lo genera el servidor), solo letras, números, - y _", () => {
  const team = [{ name: "Laura Gomez", ini: "LG", npn: "12345678" }];
  const qa = "Qa_" + "a1B2-c3".repeat(6), ath = "ATH-" + "z9_Y8".repeat(8);
  const codes = { QAgency: " " + qa + " ", "ATH Insurance": ath, Otra: "corto", "<x>": qa, Mala: "con espacio " + "x".repeat(40), Larga: "x".repeat(129) };
  const file = U.teamFile(team, {}, { "soa-es": "5" }, codes);
  const data = JSON.parse(file);
  assert.deepEqual(data.signCodes, { QAgency: qa, "ATH Insurance": ath });
  assert.deepEqual(data.signTemplates, { "soa-es": "5" });
  const r = U.parseTeam(file);
  assert.deepEqual(r.signCodes, { QAgency: qa, "ATH Insurance": ath });
  /* un archivo sin códigos sigue sirviendo y sale igual que antes */
  assert.deepEqual(U.parseTeam(U.teamFile(team)).signCodes, {});
  assert.deepEqual(U.parseTeam(JSON.stringify(team)).signCodes, {});
  assert.equal(U.teamFile(team, {}, { "soa-es": "5" }), U.teamFile(team, {}, { "soa-es": "5" }, {}));
  assert.equal(JSON.parse(U.teamFile(team, {}, {}, {})).signCodes, undefined);
});

/* Volver a usar todos los documentos no corre a la mitad de otro trabajo con
   ellos: lo pedido durante un lote se hace cuando termina el de afuera, otra
   vez si en esa vuelta se vuelve a pedir, con un tope. */
test("aplazable: lo pedido durante un lote espera a que termine el de afuera, no corre a la mitad", () => {
  const log = [];
  const q = U.aplazable(() => log.push("todo"), 3);
  q.lote(() => {
    log.push("a");
    q.lote(() => { log.push("b"); q.pedir(); log.push("b2"); });
    /* el lote de adentro terminó y el de afuera sigue: todavía no */
    log.push("a2");
    assert.equal(q.ocupado(), true);
  });
  assert.deepEqual(log, ["a", "b", "b2", "a2", "todo"]);
  assert.equal(q.ocupado(), false);
  /* pedido varias veces en el mismo lote: una sola vuelta */
  log.length = 0;
  q.lote(() => { q.pedir(); q.pedir(); });
  assert.deepEqual(log, ["todo"]);
  /* sin pedirlo, nada */
  log.length = 0;
  assert.equal(q.lote(() => 7), 7);
  assert.deepEqual(log, []);
});

test("aplazable: lo pedido durante la vuelta aplazada se hace en otra; con el tope se avisa y no se insiste", () => {
  let vueltas = 0, mas = 2;
  const q = U.aplazable(() => { vueltas++; if (mas-- > 0) { q.lote(() => q.pedir()); } }, 5);
  q.lote(() => q.pedir());
  assert.equal(vueltas, 3);
  /* lo vuelve a pedir en cada vuelta (aquí hasta 50, para que sin tope la
     prueba falle en vez de no terminar): se para en el tope y lo dice */
  let avisos = [], n = 0;
  const loco = U.aplazable(() => { n++; if (n < 50) { loco.pedir(); } }, 3, (k) => avisos.push(k));
  loco.lote(() => loco.pedir());
  assert.equal(n, 3);
  assert.deepEqual(avisos, [3]);
  /* lo pedido no se arrastra al lote siguiente */
  n = 0;
  loco.lote(() => {});
  assert.equal(n, 0);
});

test("aplazable: fuera de un lote, pedir lo hace ya; lo pedido antes de un error se hace igual y no queda nada pendiente", () => {
  let n = 0;
  const q = U.aplazable(() => n++, 3);
  q.pedir();
  assert.equal(n, 1);
  assert.equal(q.ocupado(), false);
  /* hecho ya, igual es una vuelta: está ocupado, lo que pida espera y el tope vale */
  const vistos = [];
  const s = U.aplazable(() => { vistos.push(s.ocupado()); s.pedir(); vistos.push("pedido"); }, 2);
  s.pedir();
  assert.deepEqual(vistos, [true, "pedido", true, "pedido"]);
  assert.equal(s.ocupado(), false);
  /* un documento pidió volver a usar todo y otro, después, falló: lo pedido
     se hace igual al terminar (antes se hacía en el momento) y el error sigue */
  assert.throws(() => q.lote(() => { q.lote(() => q.pedir()); throw new Error("x"); }), /x/);
  assert.equal(n, 2);
  assert.equal(q.ocupado(), false);
  q.lote(() => {});
  assert.equal(n, 2);
  /* si además falla la vuelta, el error que sale es el primero */
  const z = U.aplazable(() => { throw new Error("vuelta"); }, 3);
  assert.throws(() => z.lote(() => { z.pedir(); throw new Error("primero"); }), /primero/);
  assert.equal(z.ocupado(), false);
  /* un error en la vuelta aplazada no deja nada pendiente */
  let falla = true, m = 0;
  const r = U.aplazable(() => { m++; r.pedir(); if (falla) { throw new Error("y"); } }, 3);
  assert.throws(() => r.lote(() => r.pedir()), /y/);
  assert.equal(r.ocupado(), false);
  falla = false;
  r.lote(() => {});
  assert.equal(m, 1);
});
