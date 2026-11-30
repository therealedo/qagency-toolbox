"use strict";
/* Volver al año del plan los App Summary y las cartas de elegibilidad que la
   versión 1.33.15 renombró con el mes. Las carpetas son de mentira: hacen lo
   que hacen las del navegador (File System Access) que usa la herramienta. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const R = require("../js/rename.js");

const fixture = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name + ".txt"), "utf8");
const err = (name) => { const e = new Error(name); e.name = name; return e; };
const DAY = (mdy) => { const [m, d, y] = mdy.split("/").map(Number); return new Date(y, m - 1, d, 12).getTime(); };

class FakeFile {
  constructor(name, text, saved, opts) {
    this.kind = "file"; this.name = name; this.data = Buffer.from(text == null ? "x" : text); this.lastModified = DAY(saved || "11/20/2026");
    this.parent = null; this.opts = opts || {};
    if (this.opts.move) { this.move = (n) => this.parent._move(this, n); }
  }
  getFile() {
    if (!this.parent || this.parent.entries.get(this.name.toLowerCase()) !== this) { return Promise.reject(err("NotFoundError")); }
    const f = this;
    return Promise.resolve({ name: f.name, size: f.data.length, lastModified: f.lastModified, text: () => Promise.resolve(f.data.toString()), data: f.data });
  }
  createWritable() {
    const f = this, w = this.parent.opts;
    let buf = null;
    return Promise.resolve({
      write(file) { if (w.failWrite) { return Promise.reject(err("NoModificationAllowedError")); } buf = w.shortCopy ? file.data.subarray(1) : file.data; return Promise.resolve(); },
      close() { f.data = Buffer.from(buf); f.lastModified = Date.now(); return Promise.resolve(); },
      abort() { return Promise.resolve(); }
    });
  }
}
class FakeDir {
  constructor(name, children, opts) {
    this.kind = "directory"; this.name = name; this.entries = new Map(); this.opts = opts || {}; this.parent = null;
    (children || []).forEach((c) => this._add(c));
  }
  _add(c) { c.parent = this; this.entries.set(c.name.toLowerCase(), c); return c; }
  /* Windows: el nombre no distingue mayúsculas */
  values() {
    const list = [...this.entries.values()];
    let i = 0;
    return { next: () => Promise.resolve(i < list.length ? { done: false, value: list[i++] } : { done: true }) };
  }
  getFileHandle(name, o) {
    /* otro guarda ese nombre justo antes de crearlo */
    if (o && o.create && this.opts.beforeCreate) { const b = this.opts.beforeCreate; this.opts.beforeCreate = null; b(this, name); }
    const hit = this.entries.get(name.toLowerCase());
    if (hit) { return hit.kind === "file" ? Promise.resolve(hit) : Promise.reject(err("TypeMismatchError")); }
    if (o && o.create) { return Promise.resolve(this._add(new FakeFile(name, ""))); }
    return Promise.reject(err("NotFoundError"));
  }
  removeEntry(name) {
    if (this.opts.failRemove && [].concat(this.opts.failRemove).includes(name)) { return Promise.reject(err("NoModificationAllowedError")); }
    if (!this.entries.delete(name.toLowerCase())) { return Promise.reject(err("NotFoundError")); }
    return Promise.resolve();
  }
  _move(f, n) {
    if (this.opts.failMove) { return Promise.reject(err(this.opts.failMove === true ? "NotSupportedError" : this.opts.failMove)); }
    this.entries.delete(f.name.toLowerCase()); f.name = n; this.entries.set(n.toLowerCase(), f);
    return Promise.resolve();
  }
  isSameEntry(o) { return Promise.resolve(o === this); }
  resolve(o) {
    const out = [];
    for (let x = o; x; x = x.parent) { if (x === this) { return Promise.resolve(out.reverse()); } out.push(x.name); }
    return Promise.resolve(null);
  }
  names() { return [...this.entries.values()].map((e) => e.name).sort(); }
}

/* el texto de un PDF de mentira es el que se le puso */
const readText = (file) => file.text();
/* el encabezado del navegador de un App Summary impreso el 10 de enero de 2027 */
const JAN10 = "1/10/27, 9:00 AM Review your application\nApplicant information\n";
const OLD = "Kent, Nora - OC_App Summary 2026 NOV.pdf", NEW = "Kent, Nora - OC_App Summary 2027.pdf";

test("busca en las carpetas y subcarpetas los que tienen el mes en el nombre y lee cada PDF", async () => {
  const read = [];
  const oc = new FakeDir("OC", [
    new FakeFile("Diaz, Beatriz - OC_EligibilityNotice 2026 DEC.pdf", "", "12/01/2026"),
    /* el 16 de enero ya no es Open Enrollment: con el mes está bien */
    new FakeFile("Diaz, Beatriz - OC_App Summary 2026 JAN.pdf", fixture("OC App Summary Not Applying"), "01/20/2026"),
    new FakeFile("Soto, Eva - OC_App Summary 2027 JAN.pdf", JAN10, "01/12/2027"),
    new FakeFile("Kent, Nora - OC_App Summary 2026 NOV.pdf", "", "11/25/2026"),
    /* ya con el año del plan, y los demás documentos: no se tocan */
    new FakeFile("Kent, Nora - OC_EligibilityNotice 2027.pdf", "", "11/25/2026"),
    new FakeFile("Kent, Nora - OC_My Plans & Programs Ambetter 2027 JAN.pdf", "", "11/25/2026"),
    new FakeFile("Kent, Nora - OC_Consent Ambetter 2026 NOV.pdf", "", "11/25/2026"),
    new FakeDir("Viejos", [new FakeFile("Luna, Ana - OC_EligibilityNotice 2025 NOV.PDF", "", "11/10/2025")])
  ]);
  const general = new FakeDir("NETW", [oc, new FakeFile("Ruiz, Ana - OC_App Summary 2026 DEC (2).pdf", "", "12/02/2026")]);
  /* la carpeta de OC está dentro de la general: se recorre por su cuenta y
     la general la salta; cada archivo sale una vez */
  const r = await R.scan([oc, general, oc], { readText: (f) => { read.push(f.name); return readText(f); } });
  assert.equal(r.files, 9);
  assert.deepEqual(r.rows.map((x) => [x.where, x.name, x.nuevo, x.hecho, x.guardado, x.marcar]), [
    ["OC", "Diaz, Beatriz - OC_EligibilityNotice 2026 DEC.pdf", "Diaz, Beatriz - OC_EligibilityNotice 2027.pdf", "2026 DEC", "2026 DEC", true],
    ["OC", "Diaz, Beatriz - OC_App Summary 2026 JAN.pdf", "Diaz, Beatriz - OC_App Summary 2026.pdf", "2026 JAN", "2026 JAN", false],
    ["OC", "Soto, Eva - OC_App Summary 2027 JAN.pdf", "Soto, Eva - OC_App Summary 2027.pdf", "2027 JAN", "2027 JAN", true],
    ["OC", "Kent, Nora - OC_App Summary 2026 NOV.pdf", "Kent, Nora - OC_App Summary 2027.pdf", "2026 NOV", "2026 NOV", true],
    ["OC/Viejos", "Luna, Ana - OC_EligibilityNotice 2025 NOV.PDF", "Luna, Ana - OC_EligibilityNotice 2026.PDF", "2025 NOV", "2025 NOV", true],
    ["NETW", "Ruiz, Ana - OC_App Summary 2026 DEC (2).pdf", "Ruiz, Ana - OC_App Summary 2027 (2).pdf", "2026 DEC", "2026 DEC", true]
  ]);
  assert.match(r.rows[1].motivo, /fuera del Open Enrollment/);
  /* se leen los PDF con el mes en el nombre, no los demás */
  assert.deepEqual(read, ["Diaz, Beatriz - OC_EligibilityNotice 2026 DEC.pdf", "Diaz, Beatriz - OC_App Summary 2026 JAN.pdf",
    "Soto, Eva - OC_App Summary 2027 JAN.pdf", "Kent, Nora - OC_App Summary 2026 NOV.pdf", "Luna, Ana - OC_EligibilityNotice 2025 NOV.PDF",
    "Ruiz, Ana - OC_App Summary 2026 DEC (2).pdf"]);
});

test("el PDF que dice otro año del plan lo propone, sin marcar", async () => {
  /* un cambio del plan 2026 hecho en noviembre: la carta dice 2026 */
  const dir = new FakeDir("OC", [
    new FakeFile("Ruiz, Ana - OC_EligibilityNotice 2026 NOV.pdf", fixture("OC Eligibility Notice").replace(/2027/g, "2026"), "11/25/2026"),
    new FakeFile("Diaz, Beatriz - OC_EligibilityNotice 2026 NOV.pdf", fixture("OC Eligibility Notice"), "11/25/2026")
  ]);
  const { rows } = await R.scan([dir], { readText });
  assert.deepEqual(rows.map((x) => [x.nuevo, x.marcar]), [
    ["Ruiz, Ana - OC_EligibilityNotice 2026.pdf", false],
    ["Diaz, Beatriz - OC_EligibilityNotice 2027.pdf", true]
  ]);
  assert.match(rows[0].motivo, /El documento dice el plan 2026; por el día en que se guardó sería 2027: revisa el año/);
});

test("lo que 1.33.15 copió en vez de renombrar vuelve por el mes del nombre", async () => {
  /* la copia lleva el día del renombre (30 de noviembre de 2026) */
  const dir = new FakeDir("OC", [
    new FakeFile("Kent, Nora - OC_App Summary 2025 NOV.pdf", "", "11/30/2026"),
    new FakeFile("Kent, Nora - OC_App Summary 2026 NOV.pdf", "", "11/30/2026"),
    new FakeFile("Paz, Eva - OC_App Summary 2024 MAR.pdf", "", "12/01/2026"),
    new FakeFile("Ruiz, Ana - OC_App Summary 2026 JAN.pdf", JAN10.replace("1/10/27", "1/10/26"), "11/30/2026")
  ]);
  const { rows } = await R.scan([dir], { readText });
  assert.deepEqual(rows.map((x) => [x.nuevo, x.marcar, x.choque]), [
    ["Kent, Nora - OC_App Summary 2026.pdf", true, false],
    ["Kent, Nora - OC_App Summary 2027.pdf", true, false],
    ["Paz, Eva - OC_App Summary 2024.pdf", false, false],
    ["Ruiz, Ana - OC_App Summary 2026.pdf", true, false]
  ]);
  assert.match(rows[2].motivo, /fuera del Open Enrollment/);
  const res = await R.apply(rows.filter((x) => x.marcar));
  assert.deepEqual(res.map((x) => x.estado), ["ok", "ok", "ok"]);
  assert.deepEqual(dir.names(), ["Kent, Nora - OC_App Summary 2026.pdf", "Kent, Nora - OC_App Summary 2027.pdf",
    "Paz, Eva - OC_App Summary 2024 MAR.pdf", "Ruiz, Ana - OC_App Summary 2026.pdf"]);
});

test("una carpeta de OC muy adentro de la general tiene sus propios seis niveles", async () => {
  /* NETW/a/b/c/d/e/f/OC/x: siete niveles bajo la general */
  const deep = new FakeDir("x", [new FakeFile(OLD, "", "11/25/2026")]);
  const oc = new FakeDir("OC", [deep]);
  let d = oc;
  for (const n of ["f", "e", "d", "c", "b", "a"]) { d = new FakeDir(n, [d]); }
  const general = new FakeDir("NETW", [d]);
  assert.deepEqual((await R.scan([general])).rows.length, 0);
  const r = await R.scan([general, oc]);
  assert.deepEqual(r.rows.map((x) => [x.where, x.nuevo]), [["OC/x", NEW]]);
});

test("renombra en su carpeta y no toca los demás archivos", async () => {
  const dir = new FakeDir("OC", [
    new FakeFile("Diaz, Beatriz - OC_EligibilityNotice 2026 DEC.pdf", fixture("OC Eligibility Notice ES"), "12/01/2026"),
    new FakeFile("Kent, Nora - OC_My Plans & Programs Ambetter 2027 JAN.pdf", "plan")
  ]);
  const { rows } = await R.scan([dir], { readText });
  const res = await R.apply(rows.filter((x) => x.marcar));
  assert.deepEqual(res.map((x) => x.estado), ["ok"]);
  assert.deepEqual(dir.names(), ["Diaz, Beatriz - OC_EligibilityNotice 2027.pdf", "Kent, Nora - OC_My Plans & Programs Ambetter 2027 JAN.pdf"]);
  /* el contenido es el mismo */
  assert.equal(dir.entries.get("diaz, beatriz - oc_eligibilitynotice 2027.pdf").data.toString(), fixture("OC Eligibility Notice ES"));
});

test("con move() del navegador se renombra sin copiar; si move() falla, se copia", async () => {
  const keep = new FakeFile(OLD, "abc", "11/25/2026", { move: true });
  const dir = new FakeDir("OC", [keep]);
  const { rows } = await R.scan([dir]);
  assert.deepEqual((await R.apply(rows)).map((x) => x.estado), ["ok"]);
  assert.deepEqual(dir.names(), [NEW]);
  /* el mismo archivo, con su fecha de antes */
  assert.equal(dir.entries.get(NEW.toLowerCase()), keep);
  assert.equal(keep.lastModified, DAY("11/25/2026"));

  const dir2 = new FakeDir("OC", [new FakeFile(OLD, "abc", "11/25/2026", { move: true })], { failMove: true });
  const r2 = await R.scan([dir2]);
  assert.deepEqual((await R.apply(r2.rows)).map((x) => x.estado), ["ok"]);
  assert.deepEqual(dir2.names(), [NEW]);
  assert.equal(dir2.entries.get(NEW.toLowerCase()).data.toString(), "abc");
});

test("si la copia falla o queda incompleta, el de antes queda y no sobra ninguna copia", async () => {
  for (const opt of [{ failWrite: true }, { shortCopy: true }]) {
    const dir = new FakeDir("OC", [new FakeFile(OLD, "abc", "11/25/2026")], opt);
    const { rows } = await R.scan([dir]);
    const [res] = await R.apply(rows);
    assert.equal(res.estado, "error", JSON.stringify(opt));
    assert.deepEqual(dir.names(), [OLD]);
    assert.equal(dir.entries.get(OLD.toLowerCase()).data.toString(), "abc");
  }
  /* copiado pero sin poder borrar el de antes: quedan los dos y se dice */
  const dir = new FakeDir("OC", [new FakeFile(OLD, "abc", "11/25/2026")], { failRemove: OLD });
  const [res] = await R.apply((await R.scan([dir])).rows);
  assert.equal(res.estado, "error");
  assert.equal(res.error.copied, true);
  assert.deepEqual(dir.names(), [OLD, NEW].sort());
});

test("si otro guarda el nombre nuevo justo antes de copiar, no se toca su archivo", async () => {
  const ajeno = (dir, name) => dir._add(new FakeFile(name, "del otro agente"));
  /* sin move(): la copia encuentra el nombre tomado al crearlo */
  for (const opt of [{ beforeCreate: ajeno }, { beforeCreate: ajeno, failWrite: true }]) {
    const dir = new FakeDir("OC", [new FakeFile(OLD, "viejo", "11/25/2026")], opt);
    const [res] = await R.apply((await R.scan([dir])).rows);
    assert.equal(res.estado, "existe");
    assert.equal(dir.entries.get(NEW.toLowerCase()).data.toString(), "del otro agente");
    assert.equal(dir.entries.get(OLD.toLowerCase()).data.toString(), "viejo");
  }
});

test("move() que falla porque el archivo está abierto no copia ni toca nada", async () => {
  const dir = new FakeDir("OC", [new FakeFile(OLD, "abc", "11/25/2026", { move: true })], { failMove: "NoModificationAllowedError" });
  const [res] = await R.apply((await R.scan([dir])).rows);
  assert.equal(res.estado, "error");
  assert.equal(res.error.name, "NoModificationAllowedError");
  assert.deepEqual(dir.names(), [OLD]);
});

test("un archivo que cambió desde que se buscó no se renombra", async () => {
  const dir = new FakeDir("OC", [new FakeFile(OLD, "noviembre", "11/25/2026", { move: true })]);
  const { rows } = await R.scan([dir]);
  /* otro lo reemplazó con un documento de diciembre */
  dir._add(new FakeFile(OLD, "diciembre!", "12/03/2026", { move: true }));
  const [res] = await R.apply(rows);
  assert.equal(res.estado, "cambio");
  assert.deepEqual(dir.names(), [OLD]);
  assert.equal(dir.entries.get(OLD.toLowerCase()).data.toString(), "diciembre!");
});

test("si la copia falla y no se puede quitar, se dice que quedó un archivo incompleto", async () => {
  const dir = new FakeDir("OC", [new FakeFile(OLD, "abc", "11/25/2026")], { failWrite: true, failRemove: NEW });
  const [res] = await R.apply((await R.scan([dir])).rows);
  assert.equal(res.estado, "error");
  assert.equal(res.error.leftover, true);
  assert.equal(res.error.own, true);
  assert.match(res.error.message, /incompleto/);
  assert.equal(dir.entries.get(OLD.toLowerCase()).data.toString(), "abc");
});

test("no pisa un archivo que ya tiene el nombre nuevo ni uno que ya no está", async () => {
  const dir = new FakeDir("OC", [
    new FakeFile(OLD, "viejo", "11/25/2026"),
    new FakeFile("Diaz, Ana - OC_App Summary 2026 NOV.pdf", "otro", "11/26/2026")
  ]);
  const { rows } = await R.scan([dir]);
  assert.deepEqual(rows.map((x) => x.marcar), [true, true]);
  /* entre buscar y renombrar, alguien guardó uno con el nombre nuevo y movió el otro */
  dir._add(new FakeFile(NEW, "nuevo"));
  dir.entries.delete("diaz, ana - oc_app summary 2026 nov.pdf");
  assert.deepEqual((await R.apply(rows)).map((x) => x.estado), ["existe", "falta"]);
  assert.equal(dir.entries.get(OLD.toLowerCase()).data.toString(), "viejo");
  assert.equal(dir.entries.get(NEW.toLowerCase()).data.toString(), "nuevo");
});

test("de enero, un PDF que no se puede leer usa el día en que se guardó, si es de ese mes", async () => {
  const broken = { readText: () => Promise.reject(new Error("PDF roto")) };
  const jan = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_EligibilityNotice 2027 JAN.pdf", "x", "01/09/2027")]);
  assert.deepEqual((await R.scan([jan], broken)).rows.map((x) => [x.nuevo, x.marcar]), [["Kent, Nora - OC_EligibilityNotice 2027.pdf", true]]);
  /* guardado en febrero: no se sabe si se hizo antes del 16 */
  const feb = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_EligibilityNotice 2027 JAN.pdf", "x", "02/03/2027")]);
  const [row] = (await R.scan([feb], broken)).rows;
  assert.deepEqual([row.nuevo, row.marcar, row.choque], ["Kent, Nora - OC_EligibilityNotice 2027.pdf", false, false]);
  assert.match(row.motivo, /no se sabe si se hizo antes del 16/);
});

/* ---------------------------------------------- qué se renombra (notes) */
const N = require("../js/notes.js");

test("nombre con el mes: solo el App Summary y la carta de Obamacare", () => {
  assert.deepEqual(N.monthDocName("Diaz, Beatriz - OC_App Summary 2026 NOV.pdf"),
    { head: "Diaz, Beatriz - OC_", doc: "App Summary", kind: "appsummary", year: 2026, month: 11, tail: ".pdf" });
  assert.deepEqual(N.monthDocName("Diaz, Beatriz - OC_EligibilityNotice 2027 JAN (3).jpg"),
    { head: "Diaz, Beatriz - OC_", doc: "EligibilityNotice", kind: "eligibility", year: 2027, month: 1, tail: " (3).jpg" });
  for (const name of ["Diaz, Beatriz - OC_App Summary 2027.pdf", "Diaz, Beatriz - OC_App Summary 2027 (2).pdf",
    "Diaz, Beatriz - OC_My Plans & Programs Ambetter 2027 JAN.pdf", "Diaz, Beatriz - OC_Consent Ambetter 2026 NOV.pdf",
    "Diaz, Beatriz - Medicare_Humana_App 2027 JAN.pdf", "OC_App Summary 2026 NOV.pdf", "Diaz, Beatriz - OC_App Summary 2026 NOV",
    "Diaz, Beatriz - OC_App Summary 2026 NOVEMBER.pdf", "Diaz, Beatriz - OC_App Summary 2026 NOV.pdf.tmp.part"]) {
    assert.equal(N.monthDocName(name), null, name);
  }
});

test("qué vuelve al año del plan: lo hecho y guardado en el Open Enrollment, con el año del día en que se guardó", () => {
  const rows = N.planUndo([
    { name: "A - OC_App Summary 2026 NOV.pdf", path: "0:", fileDate: "11/20/2026" },
    /* guardado el 3 de enero: sigue siendo el Open Enrollment del plan 2027 */
    { name: "B - OC_App Summary 2026 DEC.pdf", path: "0:", fileDate: "01/03/2027" },
    { name: "C - OC_EligibilityNotice 2027 JAN.pdf", path: "0:", docDate: "01/15/2027", fileDate: "01/15/2027" },
    { name: "D - OC_EligibilityNotice 2027 JAN.pdf", path: "0:", docDate: "01/16/2027", fileDate: "01/16/2027" },
    { name: "E - OC_App Summary 2026 JUN.pdf", path: "0:", fileDate: "06/10/2026" },
    /* el mes del nombre y el día en que se guardó no coinciden */
    { name: "F - OC_App Summary 2026 OCT.pdf", path: "0:", fileDate: "11/02/2026" },
    { name: "G - OC_App Summary 2025 NOV.pdf", path: "0:", fileDate: "02/10/2026" },
    { name: "H - OC_EligibilityNotice 2025 NOV.pdf", path: "0:", fileDate: "11/18/2026" },
    /* sin el día en que se guardó, el del nombre */
    { name: "I - OC_App Summary 2026 NOV.pdf", path: "0:" },
    { name: "J - OC_App Summary 2027.pdf", path: "0:", fileDate: "11/20/2026" }
  ]);
  assert.deepEqual(rows.map((r) => [r.nuevo, r.marcar, r.choque]), [
    ["A - OC_App Summary 2027.pdf", true, false],
    ["B - OC_App Summary 2027.pdf", true, false],
    ["C - OC_EligibilityNotice 2027.pdf", true, false],
    ["D - OC_EligibilityNotice 2027.pdf", false, false],
    ["E - OC_App Summary 2026.pdf", false, false],
    ["F - OC_App Summary 2027.pdf", false, false],
    ["G - OC_App Summary 2026.pdf", false, false],
    ["H - OC_EligibilityNotice 2027.pdf", false, false],
    ["I - OC_App Summary 2027.pdf", true, false]
  ]);
  assert.match(rows[3].motivo, /Se hizo en 2027 JAN, fuera del Open Enrollment: con el mes ya está bien/);
  assert.match(rows[4].motivo, /Se hizo en 2026 JUN, fuera del Open Enrollment/);
  assert.match(rows[5].motivo, /Se hizo en 2026 OCT y se guardó en 2026 NOV: revísalo/);
  assert.match(rows[6].motivo, /Se hizo en 2025 NOV y se guardó en 2026 FEB: revísalo/);
  assert.match(rows[7].motivo, /Se hizo en 2025 NOV y se guardó en 2026 NOV: revisa el año/);
  assert.deepEqual([rows[0].hecho, rows[0].guardado], ["2026 NOV", "2026 NOV"]);
});

test("qué vuelve al año del plan: enero lleva su propio año aunque no se sepa el día", () => {
  const rows = N.planUndo([
    /* una foto de enero de 2026 guardada (antes de 1.33.15) en noviembre */
    { name: "A - OC_App Summary 2026 JAN.jpg", path: "0:", fileDate: "11/20/2026" },
    /* la copia de 1.33.15 */
    { name: "B - OC_App Summary 2026 JAN.jpg", path: "0:", fileDate: "11/30/2026" }
  ]);
  assert.deepEqual(rows.map((r) => [r.nuevo, r.marcar]), [["A - OC_App Summary 2026.jpg", false], ["B - OC_App Summary 2026.jpg", false]]);
  rows.forEach((r) => assert.match(r.motivo, /no se sabe si se hizo antes del 16/));
});

test("qué vuelve al año del plan: el año del plan que dice el documento manda si no coincide", () => {
  const rows = N.planUndo([
    { name: "A - OC_EligibilityNotice 2026 NOV.pdf", path: "0:", fileDate: "11/25/2026", docYear: "2026" },
    { name: "B - OC_EligibilityNotice 2026 NOV.pdf", path: "0:", fileDate: "11/25/2026", docYear: "2027" },
    /* fuera del Open Enrollment: con el mes ya está bien, aunque lo diga */
    { name: "C - OC_EligibilityNotice 2026 JUN.pdf", path: "0:", fileDate: "06/25/2026", docYear: "2026" }
  ]);
  assert.deepEqual(rows.map((r) => [r.nuevo, r.marcar]), [
    ["A - OC_EligibilityNotice 2026.pdf", false], ["B - OC_EligibilityNotice 2027.pdf", true], ["C - OC_EligibilityNotice 2026.pdf", false]
  ]);
  assert.match(rows[0].motivo, /dice el plan 2026/);
  assert.match(rows[2].motivo, /fuera del Open Enrollment/);
});

test("qué vuelve al año del plan: no se pisa un archivo de la misma carpeta ni quedan dos con el mismo nombre", () => {
  const rows = N.planUndo([
    { name: "A, B - OC_App Summary 2026 NOV.pdf", path: "0:", fileDate: "11/20/2026" },
    /* ya existe, con otras mayúsculas: Windows no las distingue */
    { name: "a, b - oc_app summary 2027.PDF", path: "0:" },
    { name: "C, D - OC_App Summary 2026 NOV.pdf", path: "0:", fileDate: "11/20/2026" },
    { name: "C, D - OC_App Summary 2026 DEC.pdf", path: "0:", fileDate: "12/03/2026" },
    /* el nombre nuevo solo en una subcarpeta: no molesta */
    { name: "E, F - OC_App Summary 2026 NOV.pdf", path: "0:", fileDate: "11/20/2026" },
    { name: "E, F - OC_App Summary 2027.pdf", path: "0:/x" },
    /* fuera del Open Enrollment y con el nombre tomado: tampoco se puede marcar a mano */
    { name: "G, H - OC_App Summary 2026 JUN.pdf", path: "0:", fileDate: "06/10/2026" },
    { name: "G, H - OC_App Summary 2026.pdf", path: "0:" }
  ]);
  assert.deepEqual(rows.map((r) => [r.name.slice(0, 4), r.choque, r.marcar]), [
    ["A, B", true, false], ["C, D", true, false], ["C, D", true, false], ["E, F", false, true], ["G, H", true, false]
  ]);
  assert.match(rows[0].motivo, /Ya hay un archivo/);
  assert.match(rows[1].motivo, /mismo nombre/);
  assert.match(rows[4].motivo, /Ya hay un archivo/);
});
