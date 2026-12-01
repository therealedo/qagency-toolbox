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
