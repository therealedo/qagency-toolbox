/* Varias pólizas de Suplementario en una nota: cómo se guarda cada una, a
   cuál va cada documento y quién cubre cada una. Nombres y números
   inventados. */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const N = require("../js/notes.js");

const app = (fields) => ({ type: "supp_app", line: "supp", fields });
const pay = (fields) => ({ type: "pay", line: "", fields });
const card = (fields) => ({ type: "supp_card", line: "supp", fields });
const pol = (pid, f, prod) => ({ pid, f, prod: prod == null ? (f.producto || "") : prod, blank: !N.policyFilled(f) });

/* ----------------------------------------------------- guardar cada una -- */

test("swapLine con keepNet: las casillas del Network no se mueven entre pólizas", () => {
  const keys = ["compania", "plan", "producto"];
  const st = { f: { compania: "GOLDEN RULE", plan: "Select 2000", producto: "Hospital", nombres: "NICOLAS", net: { appsummary: true, "appsummary:p2": true } },
    auto: { compania: true }, rank: { compania: 3 }, base: {} };
  const otras = {};
  assert.equal(N.swapLine(st, otras, 1, 2, keys, { compania: "", plan: "", producto: "Dental" }, true), null);
  /* la póliza nueva empieza vacía, con el producto de una nota nueva */
  assert.deepEqual([st.f.compania, st.f.plan, st.f.producto, st.f.nombres], ["", "", "Dental", "NICOLAS"]);
  assert.deepEqual(st.f.net, { appsummary: true, "appsummary:p2": true });
  assert.ok(!("net" in otras[1]));
  assert.deepEqual([otras[1].f.compania, otras[1].auto, otras[1].rank], ["GOLDEN RULE", { compania: true }, { compania: 3 }]);
  /* y de vuelta: lo de la primera vuelve, las casillas siguen igual */
  st.f.compania = "ALLSTATE";
  N.swapLine(st, otras, 2, 1, keys, { compania: "", plan: "", producto: "Dental" }, true);
  assert.deepEqual([st.f.compania, st.f.plan, st.f.producto], ["GOLDEN RULE", "Select 2000", "Hospital"]);
  assert.equal(otras[2].f.compania, "ALLSTATE");
  assert.deepEqual(st.f.net, { appsummary: true, "appsummary:p2": true });
  /* sin keepNet, como siempre: las casillas son de cada pestaña */
  const st2 = { f: { compania: "X", net: { a: true } }, auto: {}, rank: {}, base: {} };
  const stash = {};
  N.swapLine(st2, stash, "supp", "oc", ["compania"], { compania: "" });
  assert.deepEqual([st2.f.net, stash.supp.net], [{}, { a: true }]);
});

test("dropDocValues: una póliza guardada sin casillas propias no falla", () => {
  const snap = { f: { compania: "GOLDEN RULE", pagoMetodo: "CC" }, auto: { compania: true }, rank: { compania: 3 }, base: {} };
  N.dropDocValues(snap, { compania: "" }, ["appsummary"]);
  assert.deepEqual(snap.f, { compania: "", pagoMetodo: "CC" });
});

test("policyFilled y policyLabel: el nombre de cada póliza en la barra y en el Network", () => {
  assert.equal(N.policyFilled({ producto: "Hospital" }), false);
  assert.equal(N.policyFilled({ plan: "Plan 100 Max" }), true);
  const h = { producto: "Hospital", compania: "GOLDEN RULE", poliza: "900345678" };
  const s = { producto: "Short Term", compania: "GOLDEN RULE", poliza: "900345679" };
  const vacia = { producto: "Dental" };
  assert.equal(N.policyLabel(h, [h, s, vacia]), "Hospital GR");
  assert.equal(N.policyLabel(s, [h, s, vacia]), "Short Term GR");
  assert.equal(N.policyLabel(vacia, [h, s, vacia]), "Póliza 3");
  /* dos iguales: el final de su número, o su orden si no tienen */
  const d1 = { producto: "Dental", compania: "CIGNA", poliza: "C001234" }, d2 = { producto: "Dental", compania: "CIGNA", poliza: "C009876" };
  assert.deepEqual([N.policyLabel(d1, [d1, d2]), N.policyLabel(d2, [d1, d2])], ["Dental Cigna 1234", "Dental Cigna 9876"]);
  const e1 = { producto: "Vision", compania: "HUMANA", plan: "A" }, e2 = { producto: "Vision", compania: "HUMANA", plan: "B" };
  assert.deepEqual([N.policyLabel(e1, [e1, e2]), N.policyLabel(e2, [e1, e2])], ["Visión Humana (1)", "Visión Humana (2)"]);
  /* "Otro" no tiene nombre en la nota: Plan */
  assert.equal(N.policyLabel({ producto: "Otro", compania: "METLIFE", plan: "X" }), "Plan MetLife");
});

test("netSuffix: la primera póliza usa las claves de siempre; las otras, :p y su número", () => {
  assert.equal(N.netSuffix(1, 1), "");
  assert.equal(N.netSuffix(3, 1), ":p3");
  assert.equal(N.kindOf("appsummary" + N.netSuffix(3, 1)), "appsummary");
  assert.deepEqual(N.netDirFor({ "supp:appsummary": "DIR" }, "supp", "appsummary:p3"), { key: "supp:appsummary", dir: "DIR" });
});

/* ------------------------------------------------- quién cubre cada una -- */

test("cobOf: la primera póliza usa la casilla de siempre; las otras, la suya o solo el titular", () => {
  const tit = { titular: true, cobertura: true }, maria = { nombre: "MARIA SALINAS", cobertura: true };
  assert.equal(N.cobOf(maria, 1, 1), true);
  assert.equal(N.cobOf(maria, 2, 1), false);
  assert.equal(N.cobOf(tit, 2, 1), true);
  assert.equal(N.cobOf(Object.assign({}, maria, { cob: { 2: { on: true, src: "doc" } } }), 2, 1), true);
  assert.equal(N.cobOf(Object.assign({}, tit, { cob: { 2: { on: false, src: "hand" } } }), 2, 1), false);
});

test("coverPolicy: la aplicación de la segunda póliza marca a quienes asegura, también a quien ya estaba en el hogar", () => {
  const f = { nombres: "NICOLAS", apellidos: "SALINAS MORA", personas: [
    { titular: true, cobertura: true, orig: {} },
    { nombre: "MARIA SALINAS RIOS", cobertura: true, auto: true, orig: { cobertura: true } }
  ] };
  const before = f.personas.slice();
  /* la visión trae a Maria y a Luis, que no estaba */
  const rows = [{ nombre: "NICOLAS SALINAS MORA", titular: true }, { nombre: "MARIA SALINAS RIOS" }, { nombre: "LUIS SALINAS RIOS" }];
  N.mergeHousehold(f, rows, 3, false, true);
  N.coverPolicy(f, rows, 2, before);
  const luis = f.personas.find((p) => p.nombre === "LUIS SALINAS RIOS");
  assert.deepEqual(f.personas.map((p) => N.cobOf(p, 2, 1)), [true, true, true]);
  /* Luis entró por la segunda: en la primera no tiene cobertura */
  assert.deepEqual([luis.cobertura, luis.orig.cobertura], [false, false]);
  assert.equal(f.personas[1].cobertura, true);
  /* lo que marcó el agente en esa póliza se queda */
  f.personas[1].cob[2] = { on: false, src: "hand" };
  N.coverPolicy(f, rows, 2, f.personas.slice());
  assert.equal(N.cobOf(f.personas[1], 2, 1), false);
  /* una aplicación sin tabla (Golden Rule) no cambia nada: el titular */
  const g = { personas: [{ titular: true, cobertura: true }, { nombre: "ANA RIOS", cobertura: true }] };
  N.coverPolicy(g, [], 2, g.personas.slice());
  assert.deepEqual(g.personas.map((p) => N.cobOf(p, 2, 1)), [true, false]);
});

test("titularRows: la tabla de otra póliza que asegura primero al cónyuge: la fila del titular es la del caso", () => {
  const f = { nombres: "JUAN", apellidos: "PEREZ", personas: [{ titular: true, cobertura: true, orig: {} }] };
  const before = f.personas.slice();
  /* la visión: 1. Primary MARIA PEREZ, 2. Spouse JUAN PEREZ */
  const rows = [{ nombre: "MARIA PEREZ", parentesco: "Primary", titular: true }, { nombre: "JUAN PEREZ", parentesco: "Spouse" }];
  const rows2 = N.titularRows(f, rows);
  assert.deepEqual(rows2.map((r) => !!r.titular), [false, true]);
  /* son copias: la tabla del documento no cambia */
  assert.deepEqual([rows[0].titular, "titular" in rows[1]], [true, false]);
  N.mergeHousehold(f, rows2, 3, false, true);
  N.coverPolicy(f, rows2, 2, before);
  /* Juan no se agrega otra vez: es el titular */
  assert.equal(f.personas.length, 2);
  assert.deepEqual(f.personas.map((p) => !!p.titular), [true, false]);
  assert.equal(f.personas[1].nombre, "MARIA PEREZ");
  assert.deepEqual(f.personas.map((p) => N.cobOf(p, 2, 1)), [true, true]);
  /* Maria entró por la visión: en la primera no */
  assert.equal(f.personas[1].cobertura, false);
  /* ninguna fila es la del caso: ninguna es el titular */
  assert.deepEqual(N.titularRows({ nombres: "ANA", apellidos: "RUIZ" }, rows).map((r) => !!r.titular), [false, false]);
  /* solo la primera que le cabe */
  assert.deepEqual(N.titularRows(f, [{ nombre: "JUAN PEREZ" }, { nombre: "JUAN PEREZ" }]).map((r) => !!r.titular), [true, false]);
});

test("coverPlain: la aplicación de la primera póliza leída después de la de otra vuelve a cubrir en la primera a quien trajo la otra", () => {
  const f = { nombres: "NICOLAS", apellidos: "SALINAS MORA", personas: [{ titular: true, cobertura: true, orig: {} }] };
  /* «Ver texto»: primero la visión (póliza 2), que trae a Maria */
  const vision = [{ nombre: "NICOLAS SALINAS MORA", titular: true }, { nombre: "MARIA SALINAS RIOS" }];
  const before = f.personas.slice();
  N.mergeHousehold(f, vision, 3, false, true);
  N.coverPolicy(f, vision, 2, before);
  const maria = f.personas[1];
  assert.deepEqual([maria.cobertura, maria.orig.cobertura, maria.cobOff], [false, false, true]);
  /* luego el dental (la primera), que también la asegura */
  const dental = [{ nombre: "NICOLAS SALINAS MORA", titular: true }, { nombre: "MARIA SALINAS RIOS" }];
  N.mergeHousehold(f, dental, 3, false, true);
  N.coverPlain(f, dental);
  assert.equal(f.personas.length, 2);
  assert.deepEqual([maria.cobertura, maria.orig.cobertura, "cobOff" in maria], [true, true, false]);
  assert.deepEqual(f.personas.map((p) => N.cobOf(p, 1, 1)), [true, true]);
  assert.equal(N.cobOf(maria, 2, 1), true);
  /* quien no tiene cobOff no se toca (con una sola póliza, nada cambia) */
  const g = { personas: [{ titular: true, cobertura: true }, { nombre: "ANA RIOS", cobertura: false, orig: { cobertura: true } }] };
  const antes = JSON.stringify(g);
  N.coverPlain(g, [{ nombre: "ANA RIOS" }]);
  assert.equal(JSON.stringify(g), antes);
  /* quien trajo la otra y la primera no asegura sigue sin cobertura en ella */
  const h = { personas: [{ titular: true, cobertura: true }, { nombre: "LUIS RIOS", cobertura: false, orig: { cobertura: false }, cobOff: true }] };
  N.coverPlain(h, [{ nombre: "ANA RIOS" }]);
  assert.deepEqual([h.personas[1].cobertura, h.personas[1].cobOff], [false, true]);
  /* lo que el agente cambió a mano en la primera se queda */
  const k = { personas: [{ titular: true, cobertura: true }, { nombre: "LUIS RIOS", cobertura: false, hand: { cobertura: true }, orig: { cobertura: false }, cobOff: true }] };
  N.coverPlain(k, [{ nombre: "LUIS RIOS" }]);
  assert.deepEqual([k.personas[1].cobertura, k.personas[1].orig.cobertura, "cobOff" in k.personas[1]], [false, true, false]);
});

test("dropDocCob: al quitar documentos, cada póliza suelta lo que marcaron y se queda lo del agente", () => {
  const ps = [{ titular: true, cob: { 2: { on: false, src: "doc" }, 3: { on: false, src: "hand" } } }, { nombre: "ANA", cob: { 2: { on: true, src: "doc" } } }];
  N.dropDocCob(ps);
  assert.deepEqual(ps.map((p) => p.cob), [{ 3: { on: false, src: "hand" } }, {}]);
});

test("policyView: cada póliza con lo suyo, sin lo de las otras", () => {
  const keys = ["compania", "plan", "prima", "poliza", "plazo", "beneficiario", "producto"];
  const fresh = { compania: "", plan: "", prima: "", producto: "Dental" };
  const d = { line: "supp", nombres: "NICOLAS", compania: "GOLDEN RULE", plan: "Select 2000", prima: "$59.66", poliza: "900345678",
    beneficiario: "Paula Rios", producto: "Hospital", polizas: ["x"],
    personas: [{ titular: true, cobertura: true }, { nombre: "ANA RIOS", cobertura: true }] };
  const st = { f: { compania: "GOLDEN RULE", plan: "Plan 100 Max", prima: "$367.00", poliza: "900345679", plazo: "6 meses", producto: "Short Term" } };
  const v = N.policyView(d, st, keys, fresh, { pid: 2, plain: 1, suffix: ":p2" });
  assert.deepEqual([v.plan, v.prima, v.poliza, v.plazo, v.producto, v.nombres], ["Plan 100 Max", "$367.00", "900345679", "6 meses", "Short Term", "NICOLAS"]);
  /* lo que esta póliza no tiene no se hereda de la otra */
  assert.ok(!("beneficiario" in v));
  assert.ok(!("polizas" in v));
  assert.deepEqual([v.pid, v.netSuffix], [2, ":p2"]);
  assert.deepEqual(v.personas.map((p) => p.cobertura), [true, false]);
  assert.equal(d.personas[1].cobertura, true);
  /* una póliza que no se abrió: lo de una nota nueva */
  const nueva = N.policyView(d, null, keys, fresh, { pid: 3, plain: 1, suffix: ":p3" });
  assert.deepEqual([nueva.compania, nueva.producto, "poliza" in nueva], ["", "Dental", false]);
  /* la primera usa las personas tal cual */
  const p1 = N.policyView(d, { f: d }, keys, fresh, { pid: 1, plain: 1, suffix: "" });
  assert.equal(p1.personas, d.personas);
});

/* ---------------------------------------------- a cuál va cada documento -- */

test("pickPolicy: la aplicación de otro producto empieza una póliza nueva", () => {
  const h = pol(1, { compania: "GOLDEN RULE", plan: "Select 2000", poliza: "900345678", producto: "Hospital" });
  assert.deepEqual(N.pickPolicy([h], app({ compania: "GOLDEN RULE", producto: "Short Term", poliza: "900345679" }), { cur: 1 }), { pid: "new", by: "new" });
  /* otra compañía, otro producto: también */
  const d = pol(1, { compania: "CIGNA", plan: "Dental 1000", producto: "Dental" });
  assert.deepEqual(N.pickPolicy([d], app({ compania: "HUMANA", producto: "Vision" }), { cur: 1 }), { pid: "new", by: "new" });
  /* la misma póliza otra vez (vuelta a soltar): la suya */
  assert.deepEqual(N.pickPolicy([h], app({ compania: "GOLDEN RULE", producto: "Hospital", poliza: "900345678" }), { cur: 1 }), { pid: 1, by: "poliza" });
});

test("pickPolicy: el mismo producto con otro número u otra compañía va a esa póliza (docConflicts la aparta, como hoy)", () => {
  const h = pol(1, { compania: "GOLDEN RULE", plan: "Select 2000", poliza: "900345678", producto: "Hospital" });
  assert.deepEqual(N.pickPolicy([h], app({ compania: "GOLDEN RULE", producto: "Hospital", poliza: "900111111" }), { cur: 1 }), { pid: 1, by: "producto" });
  assert.deepEqual(N.pickPolicy([h], app({ compania: "ALLSTATE", producto: "Hospital" }), { cur: 1 }), { pid: 1, by: "producto" });
  /* el mismo número de otro producto no es esa póliza (un CustID por cliente) */
  const s = pol(2, { compania: "GOLDEN RULE", plan: "Plan 100 Max", poliza: "900345678", producto: "Short Term" });
  assert.deepEqual(N.pickPolicy([s], app({ compania: "GOLDEN RULE", producto: "Hospital", poliza: "900345678" }), { cur: 2 }), { pid: "new", by: "new" });
  /* Dental + Vision es el dental y es la visión */
  const dv = pol(1, { compania: "CIGNA", plan: "DV", producto: "Dental + Vision" });
  assert.deepEqual(N.pickPolicy([dv], app({ compania: "CIGNA", producto: "Vision" }), { cur: 1 }), { pid: 1, by: "producto" });
});

test("pickPolicy: la primera aplicación llena la póliza vacía; una póliza escrita a mano sin producto elegido la recibe", () => {
  const vacia = pol(1, { producto: "Dental" }, "");
  assert.deepEqual(N.pickPolicy([vacia], app({ compania: "GOLDEN RULE", producto: "Hospital" }), { cur: 1 }), { pid: 1, by: "empty" });
  const h = pol(1, { compania: "GOLDEN RULE", plan: "Select 2000", producto: "Hospital" });
  const nueva = pol(2, { producto: "Dental" }, "");
  /* la vacía que se agregó con «+ Otra póliza» */
  assert.deepEqual(N.pickPolicy([h, nueva], app({ compania: "GOLDEN RULE", producto: "Short Term" }), { cur: 1 }), { pid: 2, by: "empty" });
  const aMano = pol(1, { compania: "CIGNA", plan: "Dental 1000", producto: "Dental" }, "");
  assert.deepEqual(N.pickPolicy([aMano], app({ compania: "CIGNA", producto: "Vision" }), { cur: 1 }), { pid: 1, by: "same" });
  /* una aplicación sin producto: la que se ve */
  assert.deepEqual(N.pickPolicy([h, pol(2, { compania: "ALLSTATE", plan: "A", producto: "Accident" })], app({ compania: "X" }), { cur: 2 }), { pid: 2, by: "same" });
});

test("pickPolicy: la primera aplicación llena la póliza vacía aunque el agente le haya elegido otro producto", () => {
  /* el agente eligió Accident y la aplicación es de Hospital: la llena, no empieza otra */
  const acc = pol(1, { producto: "Accident" });
  assert.deepEqual(N.pickPolicy([acc], app({ compania: "GOLDEN RULE", producto: "Hospital" }), { cur: 1 }), { pid: 1, by: "empty" });
  assert.deepEqual(N.pickPolicy([acc], app({ compania: "GOLDEN RULE" }), { cur: 1 }), { pid: 1, by: "empty" });
  const h = pol(1, { compania: "GOLDEN RULE", plan: "Select 2000", poliza: "900345678", producto: "Hospital" });
  /* entre varias vacías, la que se ve */
  const a2 = pol(2, { producto: "Accident" }), v3 = pol(3, { producto: "Vision" });
  assert.deepEqual(N.pickPolicy([h, a2, v3], app({ compania: "GOLDEN RULE", producto: "Short Term" }), { cur: 3 }), { pid: 3, by: "empty" });
  /* una vacía sin producto elegido antes que una de otro producto */
  assert.deepEqual(N.pickPolicy([h, a2, pol(3, { producto: "Dental" }, "")], app({ compania: "GOLDEN RULE", producto: "Short Term" }), { cur: 2 }), { pid: 3, by: "empty" });
  /* la misma aplicación otra vez sigue yendo a la suya */
  assert.deepEqual(N.pickPolicy([h, a2], app({ compania: "GOLDEN RULE", producto: "Hospital" }), { cur: 2 }), { pid: 1, by: "producto" });
});

test("pickPolicy: un número que tienen dos pólizas (el CustID de Golden Rule): la prima dice cuál; si no, no se sabe", () => {
  const h = pol(1, { compania: "GOLDEN RULE", plan: "Select 2000", prima: "$59.66", poliza: "900345678", producto: "Hospital" });
  const s = pol(2, { compania: "GOLDEN RULE", plan: "Plan 100 Max", prima: "$367.00", poliza: "900345678", producto: "Short Term" });
  assert.deepEqual(N.pickPolicy([h, s], pay({ compania: "GOLDEN RULE", poliza: "900345678", pagoMonto: "$367.00" }), { cur: 1 }), { pid: 2, by: "prima" });
  assert.deepEqual(N.pickPolicy([h, s], pay({ compania: "GOLDEN RULE", poliza: "900345678", pagoMonto: "$10.00" }), { cur: 1 }), { pid: "", by: "" });
  assert.deepEqual(N.pickPolicy([h, s], pay({ compania: "GOLDEN RULE", poliza: "900345678" }), { cur: 1 }), { pid: "", by: "" });
  /* con su producto, esa */
  assert.deepEqual(N.pickPolicy([h, s], card({ compania: "GOLDEN RULE", poliza: "900345678", producto: "Short Term" }), { cur: 1 }), { pid: 2, by: "poliza" });
  /* una aplicación con ese número: la que se ve, como antes */
  assert.deepEqual(N.pickPolicy([h, s], app({ compania: "GOLDEN RULE", poliza: "900345678" }), { cur: 2 }), { pid: 2, by: "poliza" });
});

test("pickPolicy: un recibo o una tarjeta va a la póliza de su número, producto o compañía; nunca empieza una", () => {
  const h = pol(1, { compania: "GOLDEN RULE", plan: "Select 2000", prima: "$59.66", poliza: "900345678", producto: "Hospital" });
  const s = pol(2, { compania: "GOLDEN RULE", plan: "Plan 100 Max", prima: "$367.00", poliza: "900345679", producto: "Short Term" });
  const v = pol(3, { compania: "HUMANA", plan: "Vision", prima: "$9.00", producto: "Vision" });
  assert.deepEqual(N.pickPolicy([h, s, v], pay({ compania: "GOLDEN RULE", poliza: "900345679" }), { cur: 1 }), { pid: 2, by: "poliza" });
  assert.deepEqual(N.pickPolicy([h, s, v], pay({ compania: "GOLDEN RULE", producto: "Short Term" }), { cur: 1 }), { pid: 2, by: "producto" });
  assert.deepEqual(N.pickPolicy([h, s, v], card({ compania: "HUMANA", producto: "Vision" }), { cur: 1 }), { pid: 3, by: "producto" });
  assert.deepEqual(N.pickPolicy([h, s, v], pay({ compania: "HUMANA" }), { cur: 1 }), { pid: 3, by: "carrier" });
  /* dos de la compañía: el monto dice cuál */
  assert.deepEqual(N.pickPolicy([h, s, v], pay({ compania: "GOLDEN RULE", pagoMonto: "$367.00" }), { cur: 1 }), { pid: 2, by: "prima" });
  /* no se sabe: ni número, ni producto, ni monto */
  assert.deepEqual(N.pickPolicy([h, s, v], pay({ compania: "GOLDEN RULE", pagoMonto: "$10.00" }), { cur: 1 }), { pid: "", by: "" });
  /* una tarjeta de la visión no sigue un número que es del dental */
  const dn = pol(1, { compania: "HUMANA", plan: "Dental", poliza: "H123", producto: "Dental" });
  assert.deepEqual(N.pickPolicy([dn, v], card({ compania: "HUMANA", producto: "Vision", poliza: "H123" }), { cur: 1 }), { pid: 3, by: "producto" });
  /* con una sola póliza, como hoy: esa (docConflicts dice si es de otra compañía) */
  assert.deepEqual(N.pickPolicy([h], pay({ compania: "CIGNA" }), { cur: 1 }), { pid: 1, by: "only" });
  assert.deepEqual(N.pickPolicy([pol(1, { producto: "Dental" }, "")], pay({ compania: "CIGNA" }), { cur: 1 }), { pid: 1, by: "only" });
  /* nunca "new" */
  assert.notEqual(N.pickPolicy([h], card({ compania: "GOLDEN RULE", producto: "Short Term" }), { cur: 1 }).pid, "new");
});

test("rereadEntry: el documento vuelto a leer sigue en su póliza", () => {
  const e = N.rereadEntry({ name: "app.pdf", pid: 2, pidBy: "agent", dropLine: "supp" });
  assert.deepEqual([e.pid, e.pidBy, e.dropLine], [2, "agent", "supp"]);
});

/* ------------------------------------------- las salidas con varias pólizas --
   d es la póliza que se ve, con d.polizas: cada póliza llena (vistas de
   policyView, sin polizas). Nombres, números y montos inventados. */

const fs = require("node:fs");
const path = require("node:path");
const X = require("../js/extract.js");
const C = require("../js/config.js");

/* las claves de cada póliza: PRODUCT_KEYS de app.js, más producto, gestion y adicionales */
const KEYS = ["planes", "companiaSel", "bcbsEstado", "telCompania", "compania", "plan", "planId", "estado", "tienePrima", "prima", "efectiva",
  "revisaPlanes", "poliza", "plazo", "beneficiario", "pcp", "pcpId", "confirmacion", "afeccion", "cmd", "hra",
  "pagoEstado", "pagoMonto", "pagoFecha", "pagoMetodo", "pagoConf", "autopay", "producto", "gestion", "adicionales"];
const FRESH = { compania: "", plan: "", prima: "", producto: "Dental", gestion: "nueva" };

/* la nota con varias pólizas: activa es la que se ve (la primera, si no se dice) */
const varias = (caso, pols, activa) => {
  const d = Object.assign({}, caso, pols[0]);
  const vs = pols.map((f, i) => N.policyView(d, { f }, KEYS, FRESH, { pid: i + 1, plain: 1, suffix: N.netSuffix(i + 1, 1) }));
  return Object.assign({}, vs[activa || 0], { polizas: vs });
};

const CASO = { line: "supp", outcome: "enviada", ini: "LI", agenteIni: "LI", fecha: "12/01/2026", hora: "09:00", canal: "Call",
  nombres: "BEATRIZ", apellidos: "DIAZ", genero: "a", anio: "2027", codigoTipo: "Q", codigoQ: "1234",
  oficina: "ATH Insurance", firmaNombre: "ANA RUIZ", firmaTel: "(305) 555-0101", telefono: "(305) 555-0100", botonRojo: true,
  net: { appsummary: true, payment: true, "appsummary:p2": true },
  /* Maria solo está en la segunda póliza */
  personas: [{ titular: true, cobertura: true }, { nombre: "MARIA DIAZ", cobertura: false, cob: { 2: { on: true, src: "doc" } } }] };
const HOSP = { producto: "Hospital", gestion: "nueva", compania: "GOLDEN RULE", plan: "AdvantageGuard Hospital", prima: "78.03", efectiva: "1/1/2027",
  poliza: "900000123", pagoEstado: "PAYMENT", pagoMetodo: "Tarjeta CC", autopay: "On" };
const ST = { producto: "Short Term", gestion: "nueva", compania: "GOLDEN RULE", plan: "Short Term Medical", prima: "95", efectiva: "01/01/2027",
  poliza: "900000456", plazo: "3 years" };
const DENTAL = { producto: "Dental", gestion: "nueva", compania: "CIGNA", plan: "Dental Plus", prima: "30", efectiva: "01/01/2027", poliza: "C001234" };
const VISION = { producto: "Vision", gestion: "nueva", compania: "HUMANA", plan: "Vision Basic", prima: "9", efectiva: "02/01/2027", poliza: "H009876" };

test("varias pólizas: la nota de la app enviada lleva un bloque por póliza, el NPN y los documentos una vez", () => {
  const d = varias(CASO, [HOSP, ST]);
  const nota = [
    "LI_12/01/2026: Se procesa app de Hospital de GR, plan AdvantageGuard Hospital, para la cliente.",
    "Effective Date: 01/01/2027",
    "Monthly Premium: $78.03",
    "Policy #: 900000123",
    "Pago: Realizado - $78.03 el 12/01/2026 - Tarjeta CC",
    "AutoPay: On",
    "Se procesa app de Short Term de GR, plan Short Term Medical, para la cliente y Maria.",
    "Effective Date: 01/01/2027",
    "Monthly Premium: $95.00",
    "Policy #: 900000456",
    "Periodo: 3 years",
    "NPN: LI",
    "Docs en mi folder del NETW: Aplicación (Hospital GR), Pago (Hospital GR), Aplicación (Short Term GR).",
    "Se reporta en el botón rojo."
  ].join("\n");
  assert.equal(N.buildNote(d), nota);
  /* la que se ve no cambia la nota */
  assert.equal(N.buildNote(varias(CASO, [HOSP, ST], 1)), nota);
  /* una renovación lo dice en su bloque */
  assert.match(N.buildNote(varias(CASO, [HOSP, Object.assign({}, ST, { gestion: "renovacion" })])),
    /\nSe renueva app de Short Term de GR, plan Short Term Medical, para la cliente y Maria\.\n/);
  /* compañías distintas */
  assert.match(N.buildNote(varias(CASO, [DENTAL, VISION])),
    /^LI_12\/01\/2026: Se procesa app de Dental de Cigna, plan Dental Plus, para la cliente\.\n[^]*\nSe procesa app de Visión de Humana, plan Vision Basic, para la cliente y Maria\.\nEffective Date: 02\/01\/2027\n/);
});

test("varias pólizas: la nota de la cotización nombra cada producto y la fecha una vez, o cada una con la suya", () => {
  const cot = Object.assign({}, CASO, { outcome: "cotizacion" });
  assert.equal(N.buildNote(varias(cot, [HOSP, ST])), [
    "LI_12/01/2026: Se conversa con la cliente (09:00), desea cotizar seguro de hospital y seguro Short Term para la cliente y Maria.",
    "Se explica y da detalles de los planes cotizados:",
    "Compañía_Plan: GR_AdvantageGuard Hospital - $78.03",
    "Compañía_Plan: GR_Short Term Medical - $95.00",
    "Fecha efectiva estimada: 01/01/2027"
  ].join("\n"));
  assert.equal(N.buildNote(varias(cot, [DENTAL, VISION])), [
    "LI_12/01/2026: Se conversa con la cliente (09:00), desea cotizar seguro dental y seguro de visión para la cliente y Maria.",
    "Se explica y da detalles de los planes cotizados:",
    "Compañía_Plan: Cigna_Dental Plus - $30.00",
    "Compañía_Plan: Humana_Vision Basic - $9.00",
    "Fecha efectiva estimada: 01/01/2027 (Dental Cigna), 02/01/2027 (Visión Humana)"
  ].join("\n"));
  /* sin fecha en ninguna, no hay línea de fecha */
  const sinFecha = N.buildNote(varias(cot, [Object.assign({}, HOSP, { efectiva: "" }), Object.assign({}, ST, { efectiva: "" })]));
  assert.doesNotMatch(sinFecha, /Fecha efectiva/);
});

test("una sola póliza: la nota de la cotización no lleva las filas del agente", () => {
  const d = Object.assign({}, CASO, HOSP, { outcome: "cotizacion", agenteIni: "MR", talkerNombre: "Pedro Perez",
    personas: [{ titular: true, cobertura: true }] });
  assert.doesNotMatch(N.buildNote(d), /NPN|Habló con el cliente/);
  /* la app enviada del mismo caso sí las lleva */
  assert.match(N.buildNote(Object.assign({}, d, { outcome: "enviada" })), /\nNPN: MR\nHabló con el cliente: PEDRO PEREZ/);
});

test("varias pólizas: la cotización de dos pólizas del mismo producto lo nombra una vez", () => {
  const DENTAL2 = Object.assign({}, DENTAL, { compania: "HUMANA", plan: "Dental Basic", poliza: "H001111" });
  const solo = Object.assign({}, CASO, { outcome: "cotizacion", personas: [{ titular: true, cobertura: true }] });
  assert.match(N.buildNote(varias(solo, [DENTAL, DENTAL2])),
    /^LI_12\/01\/2026: Se conversa con la cliente \(09:00\), desea cotizar seguro dental\.\nSe explica y da detalles de los planes cotizados:\n/);
  /* las dos cubren a Maria: una vez, con ella */
  const ambas = Object.assign({}, solo, { personas: [{ titular: true, cobertura: true }, { nombre: "MARIA DIAZ", cobertura: true, cob: { 2: { on: true, src: "doc" } } }] });
  assert.match(N.buildNote(varias(ambas, [DENTAL, DENTAL2])), /desea cotizar seguro dental para la cliente y Maria\.\n/);
  /* productos distintos: cada uno, como siempre */
  assert.match(N.buildNote(varias(solo, [DENTAL, VISION])), /desea cotizar seguro dental y seguro de visión\.\n/);
});

test("varias pólizas: una línea del reporte por póliza, cada una con su +N", () => {
  const d = varias(CASO, [HOSP, ST]);
  assert.equal(N.buildReport(d), [
    "Q1234 - Diaz, Beatriz - App Hospital GR 2027 - Call (LI)",
    "Q1234 - Diaz, Beatriz - App Short Term GR 2027 - Call (LI) +1"
  ].join("\n"));
  /* cada línea es la de esa póliza sola */
  assert.deepEqual(N.buildReport(d).split("\n"), d.polizas.map(N.buildReport));
  /* el colaborador va delante de cada línea; Miembros ± es de cada póliza */
  assert.equal(N.buildReport(varias(Object.assign({}, CASO, { reportPrefix: "ma" }), [Object.assign({}, DENTAL, { adicionales: "2" }), VISION])), [
    "MA: Q1234 - Diaz, Beatriz - App Dental Cigna 2027 - Call (LI) +2",
    "MA: Q1234 - Diaz, Beatriz - App Vision Humana 2027 - Call (LI) +1"
  ].join("\n"));
  /* la cotización no se reporta */
  assert.equal(N.buildReport(varias(Object.assign({}, CASO, { outcome: "cotizacion" }), [HOSP, ST])), "");
});

test("varias pólizas: el SMS de la app enviada nombra las dos, en español y en inglés", () => {
  const d = varias(CASO, [HOSP, ST]);
  assert.equal(N.buildSms(d), [
    "Estimada Beatriz:",
    "Somos ATH Insurance. Hemos completado las solicitudes de su seguro de hospital y su seguro Short Term con Golden Rule",
    "Hospital: AdvantageGuard Hospital",
    "Inicio: 01/01/2027",
    "Premium: $78.03/mes",
    "Policy #: 900000123",
    "Short Term: Short Term Medical",
    "Inicio: 01/01/2027",
    "Premium: $95.00/mes",
    "Policy #: 900000456",
    "Detalles en su email. Si tiene dudas, llámeme de inmediato. Saludos",
    "Ana Ruiz",
    "Directo: (305) 555-0101",
    "Oficina: (305) 555-0100"
  ].join("\n"));
  assert.equal(N.buildSms(varias(Object.assign({}, CASO, { idioma: "en" }), [HOSP, ST], 1)), [
    "Dear Beatriz:",
    "We are ATH Insurance. We have completed the applications for your hospital insurance and your Short Term insurance with Golden Rule",
    "Hospital: AdvantageGuard Hospital",
    "Start: 01/01/2027",
    "Premium: $78.03/month",
    "Policy #: 900000123",
    "Short Term: Short Term Medical",
    "Start: 01/01/2027",
    "Premium: $95.00/month",
    "Policy #: 900000456",
    "Details in your email. If you have any questions, call me right away. Regards",
    "Ana Ruiz",
    "Direct: (305) 555-0101",
    "Office: (305) 555-0100"
  ].join("\n"));
  /* compañías distintas: cada seguro con la suya; sin plan, solo el producto */
  const dv = varias(Object.assign({}, CASO, { firmaNombre: "", firmaTel: "", telefono: "" }), [DENTAL, Object.assign({}, VISION, { plan: "" })]);
  assert.equal(N.buildSms(dv), [
    "Estimada Beatriz:",
    "Somos ATH Insurance. Hemos completado las solicitudes de su seguro dental con Cigna y su seguro de visión con Humana",
    "Dental: Dental Plus",
    "Inicio: 01/01/2027",
    "Premium: $30.00/mes",
    "Policy #: C001234",
    "Visión",
    "Inicio: 02/01/2027",
    "Premium: $9.00/mes",
    "Policy #: H009876",
    "Detalles en su email. Si tiene dudas, llámeme de inmediato. Saludos"
  ].join("\n"));
  assert.match(N.buildSms(Object.assign({}, dv, { idioma: "en" })),
    /^Dear Beatriz:\nWe are ATH Insurance\. We have completed the applications for your dental insurance with Cigna and your vision insurance with Humana\nDental: Dental Plus\n[^]*\nVision\nStart: 02\/01\/2027\n/);
  /* "Otro" se nombra Plan */
  const otro = varias(CASO, [HOSP, { producto: "Otro", compania: "METLIFE", plan: "Wellness" }]);
  assert.match(N.buildSms(otro), / las solicitudes de su seguro de hospital con Golden Rule y su seguro con MetLife\n[^]*\nPlan: Wellness\n/);
  assert.match(N.buildSms(Object.assign({}, otro, { idioma: "en" })),
    / the applications for your hospital insurance with Golden Rule and your insurance with MetLife\n[^]*\nPlan: Wellness\n/);
});

test("varias pólizas: el SMS de la cotización cotiza cada plan", () => {
  const cot = Object.assign({}, CASO, { outcome: "cotizacion" });
  assert.equal(N.buildSms(varias(cot, [HOSP, ST])),
    "Hola Beatriz, le saluda el equipo de ATH Insurance. Gracias por su tiempo. Le cotizamos el plan GR AdvantageGuard Hospital por $78.03 al mes y " +
    "el plan GR Short Term Medical por $95.00 al mes. Avísenos si desea continuar con las aplicaciones. Cualquier duda, llámenos al (305) 555-0100.");
  /* sin compañía ni plan: el producto; sin prima, sin monto */
  assert.match(N.buildSms(varias(cot, [DENTAL, { producto: "Vision", prima: "" , poliza: "H1" }])),
    / Le cotizamos el plan Cigna Dental Plus por \$30\.00 al mes y su seguro de visión\. Avísenos si desea continuar con las aplicaciones\./);
});

test("varias pólizas: el email de la app enviada lleva un bloque por póliza, en español y en inglés", () => {
  const d = varias(CASO, [HOSP, ST]);
  assert.equal(N.buildEmail(d, 1), [
    "Estimada Beatriz",
    "",
    "Se adjuntan las Aplicaciones a los Planes:",
    "Hospital - Compañía Golden Rule",
    "ID # 900000123",
    "Cobertura a partir del 01/01/2027",
    "Prima Mensual: $78.03",
    "",
    "Short Term - Compañía Golden Rule",
    "ID # 900000456",
    "Cobertura a partir del 01/01/2027",
    "Prima Mensual: $95.00",
    "",
    "Le llegarán por correo postal las pólizas, beneficios.",
    "Cualquier duda u observación se puede comunicar con nosotros.",
    "",
    "Saludos,",
    "Ana Ruiz"
  ].join("\n"));
  assert.equal(N.buildEmail(varias(Object.assign({}, CASO, { idioma: "en" }), [DENTAL, VISION]), 1), [
    "Dear Beatriz",
    "",
    "We attached the applications for:",
    "Dental - Company Cigna",
    "ID # C001234",
    "Effective date: 01/01/2027",
    "Monthly Premium: $30.00",
    "",
    "Vision - Company Humana",
    "ID # H009876",
    "Effective date: 02/01/2027",
    "Monthly Premium: $9.00",
    "",
    "Please feel free to contact us, if you have any questions or concerns.",
    "",
    "Best regards,",
    "Ana Ruiz"
  ].join("\n"));
  assert.equal(N.buildEmail(d, 2), "");
});

test("varias pólizas: el email de la cotización cotiza cada plan, con los brochures de todos", () => {
  const cot = Object.assign({}, CASO, { outcome: "cotizacion" });
  assert.equal(N.buildEmail(varias(cot, [HOSP, DENTAL]), 1), [
    "Estimada Beatriz",
    "",
    "Se envía cotización del Plan de Hospital AdvantageGuard Hospital de la compañía Golden Rule",
    "Prima Mensual Estimada: $78.03",
    "",
    "Se envía cotización del seguro dental Dental Plus de la compañía Cigna",
    "Prima Mensual Estimada: $30.00",
    "",
    "Envío Brochures con los detalles y beneficios de los planes (Ver adjunto)",
    "",
    "¡Los mejores ahorros son nuestras mejores opciones!",
    "",
    "Cualquier duda u observación se puede comunicar con nosotros de inmediato y hacer su aplicación.",
    "",
    "Saludos,",
    "Ana Ruiz"
  ].join("\n"));
  assert.equal(N.buildEmail(varias(Object.assign({}, cot, { idioma: "en" }), [HOSP, DENTAL]), 1), [
    "Dear Beatriz",
    "",
    "Here is your quote for the Hospital Plan AdvantageGuard Hospital from Golden Rule",
    "Estimated Monthly Premium: $78.03",
    "",
    "Here is your quote for the dental insurance Dental Plus from Cigna",
    "Estimated Monthly Premium: $30.00",
    "",
    "Attached are brochures with the plans' details and benefits (see attachment)",
    "",
    "The best savings are our best options!",
    "",
    "If you have any questions or comments, contact us right away to start your application.",
    "",
    "Best regards,",
    "Ana Ruiz"
  ].join("\n"));
});

test("varias pólizas: un solo task; el de Vida solo cuando todas son de Vida, y si no, un aviso", () => {
  const LIFE = { producto: "Life", gestion: "nueva", compania: "OCCIDENTAL", plan: "Term 20", prima: "40" };
  const aviso = "Task: la póliza de Vida lleva su propio task: créalo en la pestaña Tasks.";
  const vida = varias(CASO, [LIFE, Object.assign({}, LIFE, { plan: "Term 30" })]);
  assert.equal(N.autoTaskId(vida), "li_review");
  assert.equal(N.buildTask(vida), "LI: LIFE INSURANCE REVIEW - VER NOTA 12/01/2026 (09:00)");
  assert.ok(!N.warnings(vida, "").includes(aviso));
  /* Vida y dental: el task de Suplementario, aunque se vea la de Vida */
  const mezcla = varias(CASO, [LIFE, DENTAL]);
  assert.equal(N.autoTaskId(mezcla), "supp_cs");
  assert.equal(N.buildTask(mezcla), "LI: FOLLOW UP CUSTOMER SERVICE SUPP - VER NOTA 12/01/2026 (09:00)");
  assert.ok(N.warnings(mezcla, "").includes(aviso));
  assert.equal(N.autoTaskId(varias(Object.assign({}, CASO, { outcome: "cotizacion" }), [LIFE, DENTAL], 1)), "supp_quote");
  assert.equal(N.autoTaskId(varias(Object.assign({}, CASO, { outcome: "cotizacion" }), [LIFE, LIFE])), "li_pending");
  /* sin Vida no hay aviso */
  assert.ok(!N.warnings(varias(CASO, [HOSP, ST]), "").includes(aviso));
});

test("varias pólizas: los avisos del reporte se dicen una vez, o con el nombre de la póliza a la que le falta", () => {
  const caso = Object.assign({}, CASO, { anio: "", codigoQ: "" });
  const w = N.warnings(varias(caso, [HOSP, Object.assign({}, ST, { compania: "" })]), "");
  assert.ok(w.includes("Reporte: falta la compañía (Short Term)."), w.join(" | "));
  assert.ok(!w.includes("Reporte: falta la compañía."), w.join(" | "));
  /* lo que les falta a todas, una vez y sin nombre */
  assert.equal(w.filter((x) => /^Reporte: falta el año del plan/.test(x)).length, 1);
  assert.ok(w.includes("Reporte: falta el año del plan."));
  assert.equal(w.filter((x) => /^Reporte: falta el código Q/.test(x)).length, 1);
  assert.ok(w.includes("Reporte: falta el código Q del cliente."));
  /* sin compañía en ninguna: una vez */
  const nada = N.warnings(varias(caso, [Object.assign({}, HOSP, { compania: "" }), Object.assign({}, ST, { compania: "" })]), "");
  assert.equal(nada.filter((x) => /^Reporte: falta la compañía/.test(x)).length, 1);
  /* los avisos de todo el caso, una vez */
  const sinIni = N.warnings(varias(Object.assign({}, CASO, { ini: "", telefono: "" }), [HOSP, ST]), "");
  assert.equal(sinIni.filter((x) => /Elige quién hace la nota/.test(x)).length, 1);
  assert.equal(sinIni.filter((x) => /Falta el teléfono de la oficina/.test(x)).length, 1);
});

/* ------------------------------------------- Network y nombres de archivo -- */

test("varias pólizas: el Network tiene las filas de cada póliza, con su clave y su nombre", () => {
  const d = varias(CASO, [HOSP, ST]);
  const rows = N.networkOf(d);
  assert.deepEqual(rows.map((n) => [n.k, n.label]), [
    ["appsummary", "Aplicación (Hospital GR)"], ["payment", "Pago (Hospital GR)"], ["card", "ID card (Hospital GR)"],
    ["appsummary:p2", "Aplicación (Short Term GR)"], ["payment:p2", "Pago (Short Term GR)"], ["card:p2", "ID card (Short Term GR)"]
  ]);
  assert.deepEqual(rows.map((n) => n.view.pid), [1, 1, 1, 2, 2, 2]);
  assert.deepEqual(N.networkDocs(d), ["Aplicación (Hospital GR)", "Pago (Hospital GR)", "Aplicación (Short Term GR)"]);
  /* una sola póliza que no es la primera: sus claves, con los nombres de siempre */
  const sola = d.polizas[1];
  assert.deepEqual(N.networkOf(sola).map((n) => [n.k, n.label]), [["appsummary:p2", "Aplicación"], ["payment:p2", "Pago"], ["card:p2", "ID card"]]);
  assert.deepEqual(N.networkDocs(sola), ["Aplicación"]);
  /* la lista de la línea no cambia */
  assert.deepEqual(C.LINES.supp.network.map((n) => n.k), ["appsummary", "payment", "card"]);
  assert.deepEqual(N.networkOf(d.polizas[0]).map((n) => n.k), ["appsummary", "payment", "card"]);
});

test("varias pólizas: los archivos de cada póliza llevan su producto y su compañía; dos iguales, (2)", () => {
  const names = (d) => Object.fromEntries(N.buildFileNames(d).map((f) => [f.k, f.name]));
  assert.deepEqual(names(varias(CASO, [HOSP, Object.assign({}, ST, { pagoFecha: "12/05/2026" })])), {
    appsummary: "Diaz, Beatriz - Hospital_GR 2027 JAN",
    payment: "Diaz, Beatriz - Payment Confirmation - Hospital_GR 2026 DEC",
    card: "Diaz, Beatriz - Hospital_GR - CARD 2027 JAN",
    "appsummary:p2": "Diaz, Beatriz - Short Term_GR 2027 JAN",
    "payment:p2": "Diaz, Beatriz - Payment Confirmation - Short Term_GR 2026 DEC",
    "card:p2": "Diaz, Beatriz - Short Term_GR - CARD 2027 JAN"
  });
  const dv = names(varias(CASO, [DENTAL, VISION]));
  assert.deepEqual([dv.appsummary, dv["appsummary:p2"]], ["Diaz, Beatriz - Dental_Cigna 2027 JAN", "Diaz, Beatriz - Vision_Humana 2027 FEB"]);
  /* dos dentales de Cigna: el segundo lleva (2) */
  const dos = varias(CASO, [DENTAL, Object.assign({}, DENTAL, { poliza: "C009876" })]);
  assert.deepEqual([names(dos).appsummary, names(dos)["appsummary:p2"]], ["Diaz, Beatriz - Dental_Cigna 2027 JAN", "Diaz, Beatriz - Dental_Cigna 2027 JAN (2)"]);
  /* cada una sola, sin (2) */
  assert.equal(names(dos.polizas[1])["appsummary:p2"], "Diaz, Beatriz - Dental_Cigna 2027 JAN");
  /* saveNames con la clave de la póliza */
  const file = { file: {}, res: { net: "appsummary:p2", fields: {} } };
  assert.deepEqual(N.saveNames(varias(CASO, [HOSP, ST]), "appsummary:p2", [file]), ["Diaz, Beatriz - Short Term_GR 2027 JAN"]);
  assert.deepEqual(N.saveNames(dos, "appsummary:p2", [file]), ["Diaz, Beatriz - Dental_Cigna 2027 JAN (2)"]);
  assert.deepEqual(N.saveNames(dos.polizas[1], "appsummary:p2", [file]), ["Diaz, Beatriz - Dental_Cigna 2027 JAN"]);
  /* la fecha propia de una clase se busca por la clase, sin el sufijo */
  const oc = { line: "oc", outcome: "enviada", nombres: "BEATRIZ", apellidos: "DIAZ", fecha: "03/20/2026", compania: "Ambetter", netSuffix: ":p2" };
  assert.deepEqual(N.saveNames(oc, "appsummary:p2", [{ res: { fields: { fechaApp: "02/10/2026" } } }]), ["Diaz, Beatriz - OC_App Summary 2026 FEB"]);
});

/* --------------------------------------------- una sola póliza, igual que hoy -- */

const base1 = { ini: "LI", agenteIni: "LI", fecha: "02/01/2026", hora: "09:00", canal: "Call", nombres: "BEATRIZ", apellidos: "DIAZ", anio: "2026", codigoTipo: "Q" };
const make = (extra) => Object.assign({}, base1, extra);
/* las entradas de las pruebas fijas de Suplementario en notes.test.js */
const SOLAS = [
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "UHC" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Vision", compania: "UHC", codigoTipo: "Sin Code" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental + Vision", compania: "Cigna" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "UHC",
    personas: [{ titular: true, cobertura: true }, { nombre: "JUAN DIAZ", cobertura: true }, { nombre: "ANA DIAZ", cobertura: false }] }),
  make({ ini: "ER", line: "supp", outcome: "enviada", gestion: "nueva", producto: "Accident", genero: "a",
    compania: "Allstate", plan: "Enhancer AME 17500", poliza: "2037288957", efectiva: "08/21/2026", prima: "12.89",
    beneficiario: "Sparling, Bryan (father)", pagoEstado: "PAYMENT", pagoMetodo: "CC", autopay: "On", agente: "Daniel Rivas", agenteIni: "ER",
    appId: "APP-998877", tipoPlan: "DPPO", colaboradorNombre: "My Access", notas: "Llamar el lunes", fechaSeg: "02/03/2026", pendiente: "Firma" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Hospital", nombres: "RAUL", apellidos: "GAVELA",
    compania: "Golden Rule", personas: [{ titular: true, cobertura: true, dob: "01/02/1980" }, { nombre: "MARIA GAVELA", cobertura: true },
      { nombre: "LUIS GAVELA", cobertura: true }, { nombre: "ANA GAVELA", cobertura: false }] }),
  make({ line: "supp", outcome: "enviada", gestion: "renovacion", producto: "Dental", compania: "Cigna",
    personas: [{ titular: true, cobertura: false }, { nombre: "MARIA DIAZ", cobertura: true }] }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Hospital", compania: "GOLDEN RULE", plan: "Select 2000", prima: "59.66",
    net: { appsummary: true, payment: true }, botonRojo: true, adicionales: "+1", reportPrefix: "ma" }),
  make({ line: "supp", outcome: "cotizacion", gestion: "nueva", producto: "Dental", compania: "Cigna", plan: "Dental Plus",
    prima: "30", efectiva: "03/01/2026", appId: "APP-1", poliza: "POL-1", tipoPlan: "DHMO",
    personas: [{ titular: true, cobertura: true }, { nombre: "MARIA DIAZ", cobertura: true }] }),
  make({ line: "supp", outcome: "cotizacion", producto: "Dental", hora: "15:00" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", nombres: "ALEIDA", genero: "a", oficina: "ATH Insurance",
    producto: "Hospital", compania: "Golden Rule", plan: "AdvantageGuard Hospital", efectiva: "1/1/2027", prima: "78.03", poliza: "900000123",
    firmaNombre: "ANA RUIZ", firmaTel: "(305) 555-0101", telefono: "(305) 555-0100" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", nombres: "ALEIDA", genero: "a", oficina: "QAgency", idioma: "en",
    producto: "Hospital", compania: "Golden Rule", plan: "AdvantageGuard Hospital", efectiva: "1/1/2027", prima: "78.03", poliza: "900000123",
    firmaNombre: "ANA RUIZ", firmaTel: "(305) 555-0101", telefono: "(305) 555-0100" }),
  make({ line: "supp", outcome: "enviada", producto: "Dental", oficina: "QAgency" }),
  make({ line: "supp", outcome: "cotizacion", gestion: "nueva", producto: "Dental", oficina: "QAgency", telefono: "(305) 555-0100" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "FLORIDA BLUE (FCL)",
    poliza: "FB123456", efectiva: "12/01/2026", prima: "38.5", firmaNombre: "DANIEL RIVAS" }),
  make({ line: "supp", outcome: "enviada", gestion: "nueva", producto: "Dental", compania: "FLORIDA BLUE (FCL)", idioma: "en",
    poliza: "FB123456", efectiva: "12/01/2026", prima: "38.5", firmaNombre: "DANIEL RIVAS" }),
  make({ line: "supp", outcome: "cotizacion", producto: "Accident", genero: "a", compania: "UHC",
    plan: "Accident Protection Plus", prima: "24.5", firmaNombre: "IRMA MORA" }),
  make({ line: "supp", outcome: "cotizacion", producto: "Accident", genero: "a", compania: "UHC", idioma: "en",
    plan: "Accident Protection Plus", prima: "24.5", firmaNombre: "IRMA MORA" }),
  make({ line: "supp", outcome: "cotizacion", producto: "Hospital", compania: "UHC", firmaNombre: "IRMA MORA" }),
  make({ line: "supp", producto: "Accident", nombres: "BEATRIZ ELENA", apellidos: "DIAZ", compania: "ALLSTATE", efectiva: "01/01/2027" }),
  make({ line: "supp", producto: "Dental", nombres: "ADNIE VIRGEN", apellidos: "TELLEZ ARMAS", compania: "Florida Blue", pagoFecha: "07/02/2026", efectiva: "07/01/2026" }),
  make({ line: "supp", producto: "Short Term", nombres: "FLORINDA", apellidos: "VARONA DE LA PEÑA", compania: "Golden Rule", efectiva: "12/31/2026" }),
  make({ line: "supp", producto: "Life", nombres: "KATHERINA", apellidos: "COLLANTES VASQUEZ", compania: "Occidental", efectiva: "05/15/2026" }),
  make({ line: "supp", outcome: "enviada", producto: "Life" }),
  make({ line: "supp", outcome: "cotizacion", producto: "Life" }),
  make({ line: "supp", outcome: "enviada", producto: "Accident", compania: "Allstate", prima: "12.89", pagoEstado: "NO PAYMENT", pagoMetodo: "CC", autopay: "On" })
];

test("una sola póliza: su vista da las mismas salidas que hoy", () => {
  const out = (d) => {
    const note = N.buildNote(d);
    return { note, sinAcentos: N.buildNote(d, { sinAcentos: true }), report: N.buildReport(d), sms: N.buildSms(d), email: N.buildEmail(d, 1),
      email2: N.buildEmail(d, 2), files: N.buildFileNames(d), network: N.networkOf(d), docs: N.networkDocs(d), taskId: N.autoTaskId(d),
      task: N.buildTask(d), warnings: N.warnings(d, note) };
  };
  SOLAS.forEach((d, i) => {
    const v = N.policyView(d, { f: d }, KEYS, FRESH, { pid: 1, plain: 1, suffix: "" });
    assert.deepEqual(out(v), out(d), "#" + i);
  });
});

/* ------------------------------------------ las dos aplicaciones de prueba -- */

test("varias pólizas: las dos aplicaciones de Golden Rule del mismo cliente en una nota y dos líneas del reporte", () => {
  const read = (name) => X.extract(fs.readFileSync(path.join(__dirname, "fixtures", name + ".txt"), "utf8").replace(/\r\n/g, "\n"), name + ".pdf", "supp");
  const h = read("Supp App Golden Rule ProtectorGuard"), s = read("Supp App Golden Rule Short Term Same Client");
  assert.deepEqual([h.type, s.type], ["supp_app", "supp_app"]);
  const own = (f) => Object.fromEntries(Object.entries(f).filter(([k]) => KEYS.includes(k)));
  const caso = { line: "supp", outcome: "enviada", ini: "LI", agenteIni: "LI", fecha: "12/01/2026", hora: "09:00", canal: "Call",
    nombres: h.fields.nombres, apellidos: h.fields.apellidos, anio: "2027", codigoTipo: "Q",
    net: { appsummary: true, "appsummary:p2": true } };
  const pago = { gestion: "nueva", pagoEstado: "PAYMENT", pagoMetodo: "CC" };
  const d = varias(caso, [Object.assign(own(h.fields), pago), Object.assign(own(s.fields), pago, { plazo: "6 meses" })]);
  assert.equal(N.buildNote(d), [
    "LI_12/01/2026: Se procesa app de Hospital de GR, plan Health ProtectorGuard Select 2000, para el cliente.",
    "Effective Date: 01/01/2027",
    "Monthly Premium: $59.66",
    "Policy #: 900345678",
    "Beneficiario: Paula Rios (Significant other)",
    "Pago: Realizado - $59.66 el 12/01/2026 - CC",
    "Se procesa app de Short Term de GR, plan Plan 100 Max, para el cliente.",
    "Effective Date: 01/01/2027",
    "Monthly Premium: $367.00",
    "Policy #: 900345679",
    "Periodo: 6 meses",
    "Pago: Realizado - $367.00 el 12/01/2026 - CC",
    "NPN: LI",
    "Docs en mi folder del NETW: Aplicación (Hospital GR), Aplicación (Short Term GR)."
  ].join("\n"));
  assert.equal(N.buildReport(d), [
    "QXXXX - Salinas Mora, Nicolas - App Hospital GR 2027 - Call (LI)",
    "QXXXX - Salinas Mora, Nicolas - App Short Term GR 2027 - Call (LI)"
  ].join("\n"));
  const files = N.buildFileNames(d).map((f) => f.name);
  assert.ok(files.includes("Salinas Mora, Nicolas - Hospital_GR 2027 JAN"));
  assert.ok(files.includes("Salinas Mora, Nicolas - Short Term_GR 2027 JAN"));
});
