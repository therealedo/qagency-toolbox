"use strict";
/* Renombrar los App Summary y las cartas de elegibilidad guardados con el
   nombre de antes. Las carpetas son de mentira: hacen lo que hacen las del
   navegador (File System Access) que usa la herramienta. */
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

test("busca en las carpetas y subcarpetas, con la fecha del documento o la del archivo", async () => {
  const oc = new FakeDir("OC", [
    new FakeFile("Diaz, Beatriz - OC_EligibilityNotice 2027.pdf", fixture("OC Eligibility Notice ES"), "12/01/2026"),
    new FakeFile("Diaz, Beatriz - OC_App Summary 2027.pdf", fixture("OC App Summary Not Applying"), "01/20/2026"),
    /* escaneado: sin fecha en el texto, el día en que se guardó */
    new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "", "11/25/2026"),
    new FakeFile("Kent, Nora - OC_My Plans & Programs Ambetter 2027 JAN.pdf", "", "11/25/2026"),
    new FakeFile("Kent, Nora - OC_Consent Ambetter 2026 NOV.pdf", "", "11/25/2026"),
    new FakeDir("Viejos", [new FakeFile("Luna, Ana - OC_EligibilityNotice 2026.PDF", fixture("OC Eligibility Notice Docs"), "02/02/2026")])
  ]);
  const general = new FakeDir("NETW", [oc, new FakeFile("Ruiz, Ana - OC_App Summary 2027 (2).pdf", "", "12/02/2026")]);
  /* la carpeta de OC está dentro de la general: se recorre por su cuenta y
     la general la salta; cada archivo sale una vez */
  const r = await R.scan([oc, general, oc], { readText });
  assert.equal(r.files, 7);
  assert.deepEqual(r.rows.map((x) => [x.where, x.name, x.nuevo, x.fuente, x.marcar]), [
    ["OC", "Diaz, Beatriz - OC_EligibilityNotice 2027.pdf", "Diaz, Beatriz - OC_EligibilityNotice 2026 NOV.pdf", "documento", true],
    ["OC", "Diaz, Beatriz - OC_App Summary 2027.pdf", "Diaz, Beatriz - OC_App Summary 2026 JAN.pdf", "documento", true],
    ["OC", "Kent, Nora - OC_App Summary 2027.pdf", "Kent, Nora - OC_App Summary 2026 NOV.pdf", "archivo", true],
    /* la carta dice noviembre de 2022: manda aunque el nombre diga 2026 */
    ["OC/Viejos", "Luna, Ana - OC_EligibilityNotice 2026.PDF", "Luna, Ana - OC_EligibilityNotice 2022 NOV.PDF", "documento", true],
    ["NETW", "Ruiz, Ana - OC_App Summary 2027 (2).pdf", "Ruiz, Ana - OC_App Summary 2026 DEC (2).pdf", "archivo", true]
  ]);
});

test("una carpeta de OC muy adentro de la general tiene sus propios seis niveles", async () => {
  /* NETW/a/b/c/d/e/f/OC/x: siete niveles bajo la general */
  const deep = new FakeDir("x", [new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "", "11/25/2026")]);
  const oc = new FakeDir("OC", [deep]);
  let d = oc;
  for (const n of ["f", "e", "d", "c", "b", "a"]) { d = new FakeDir(n, [d]); }
  const general = new FakeDir("NETW", [d]);
  assert.deepEqual((await R.scan([general])).rows.length, 0);
  const r = await R.scan([general, oc]);
  assert.deepEqual(r.rows.map((x) => [x.where, x.nuevo]), [["OC/x", "Kent, Nora - OC_App Summary 2026 NOV.pdf"]]);
});

test("renombra en su carpeta y no toca los demás archivos", async () => {
  const dir = new FakeDir("OC", [
    new FakeFile("Diaz, Beatriz - OC_EligibilityNotice 2027.pdf", fixture("OC Eligibility Notice ES"), "12/01/2026"),
    new FakeFile("Kent, Nora - OC_My Plans & Programs Ambetter 2027 JAN.pdf", "plan")
  ]);
  const { rows } = await R.scan([dir], { readText });
  const res = await R.apply(rows.filter((x) => x.marcar));
  assert.deepEqual(res.map((x) => x.estado), ["ok"]);
  assert.deepEqual(dir.names(), ["Diaz, Beatriz - OC_EligibilityNotice 2026 NOV.pdf", "Kent, Nora - OC_My Plans & Programs Ambetter 2027 JAN.pdf"]);
  /* el contenido es el mismo */
  assert.equal(dir.entries.get("diaz, beatriz - oc_eligibilitynotice 2026 nov.pdf").data.toString(), fixture("OC Eligibility Notice ES"));
});

test("con move() del navegador se renombra sin copiar; si move() falla, se copia", async () => {
  const keep = new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "abc", "11/25/2026", { move: true });
  const dir = new FakeDir("OC", [keep]);
  const { rows } = await R.scan([dir]);
  assert.deepEqual((await R.apply(rows)).map((x) => x.estado), ["ok"]);
  assert.deepEqual(dir.names(), ["Kent, Nora - OC_App Summary 2026 NOV.pdf"]);
  /* el mismo archivo, con su fecha de antes */
  assert.equal(dir.entries.get("kent, nora - oc_app summary 2026 nov.pdf"), keep);
  assert.equal(keep.lastModified, DAY("11/25/2026"));

  const dir2 = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "abc", "11/25/2026", { move: true })], { failMove: true });
  const r2 = await R.scan([dir2]);
  assert.deepEqual((await R.apply(r2.rows)).map((x) => x.estado), ["ok"]);
  assert.deepEqual(dir2.names(), ["Kent, Nora - OC_App Summary 2026 NOV.pdf"]);
  assert.equal(dir2.entries.get("kent, nora - oc_app summary 2026 nov.pdf").data.toString(), "abc");
});

test("si la copia falla o queda incompleta, el de antes queda y no sobra ninguna copia", async () => {
  for (const opt of [{ failWrite: true }, { shortCopy: true }]) {
    const dir = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "abc", "11/25/2026")], opt);
    const { rows } = await R.scan([dir]);
    const [res] = await R.apply(rows);
    assert.equal(res.estado, "error", JSON.stringify(opt));
    assert.deepEqual(dir.names(), ["Kent, Nora - OC_App Summary 2027.pdf"]);
    assert.equal(dir.entries.get("kent, nora - oc_app summary 2027.pdf").data.toString(), "abc");
  }
  /* copiado pero sin poder borrar el de antes: quedan los dos y se dice */
  const old = "Kent, Nora - OC_App Summary 2027.pdf";
  const dir = new FakeDir("OC", [new FakeFile(old, "abc", "11/25/2026")], { failRemove: old });
  const [res] = await R.apply((await R.scan([dir])).rows);
  assert.equal(res.estado, "error");
  assert.equal(res.error.copied, true);
  assert.deepEqual(dir.names(), ["Kent, Nora - OC_App Summary 2026 NOV.pdf", old]);
});

test("si otro guarda el nombre nuevo justo antes de copiar, no se toca su archivo", async () => {
  const nuevo = "Kent, Nora - OC_App Summary 2026 NOV.pdf";
  const ajeno = (dir, name) => dir._add(new FakeFile(name, "del otro agente"));
  /* sin move(): la copia encuentra el nombre tomado al crearlo */
  for (const opt of [{ beforeCreate: ajeno }, { beforeCreate: ajeno, failWrite: true }]) {
    const dir = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "viejo", "11/25/2026")], opt);
    const [res] = await R.apply((await R.scan([dir])).rows);
    assert.equal(res.estado, "existe");
    assert.equal(dir.entries.get(nuevo.toLowerCase()).data.toString(), "del otro agente");
    assert.equal(dir.entries.get("kent, nora - oc_app summary 2027.pdf").data.toString(), "viejo");
  }
});

test("move() que falla porque el archivo está abierto no copia ni toca nada", async () => {
  const dir = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "abc", "11/25/2026", { move: true })], { failMove: "NoModificationAllowedError" });
  const [res] = await R.apply((await R.scan([dir])).rows);
  assert.equal(res.estado, "error");
  assert.equal(res.error.name, "NoModificationAllowedError");
  assert.deepEqual(dir.names(), ["Kent, Nora - OC_App Summary 2027.pdf"]);
});

test("un archivo que cambió desde que se buscó no se renombra", async () => {
  const old = "Kent, Nora - OC_App Summary 2027.pdf";
  const dir = new FakeDir("OC", [new FakeFile(old, "noviembre", "11/25/2026", { move: true })]);
  const { rows } = await R.scan([dir]);
  /* otro lo reemplazó con un documento de diciembre */
  dir._add(new FakeFile(old, "diciembre!", "12/03/2026", { move: true }));
  const [res] = await R.apply(rows);
  assert.equal(res.estado, "cambio");
  assert.deepEqual(dir.names(), [old]);
  assert.equal(dir.entries.get(old.toLowerCase()).data.toString(), "diciembre!");
});

test("si la copia falla y no se puede quitar, se dice que quedó un archivo incompleto", async () => {
  const nuevo = "Kent, Nora - OC_App Summary 2026 NOV.pdf";
  const dir = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "abc", "11/25/2026")], { failWrite: true, failRemove: nuevo });
  const [res] = await R.apply((await R.scan([dir])).rows);
  assert.equal(res.estado, "error");
  assert.equal(res.error.leftover, true);
  assert.equal(res.error.own, true);
  assert.match(res.error.message, /incompleto/);
  assert.equal(dir.entries.get("kent, nora - oc_app summary 2027.pdf").data.toString(), "abc");
});

test("no pisa un archivo que ya tiene el nombre nuevo ni uno que ya no está", async () => {
  const dir = new FakeDir("OC", [
    new FakeFile("Kent, Nora - OC_App Summary 2027.pdf", "viejo", "11/25/2026"),
    new FakeFile("Diaz, Ana - OC_App Summary 2027.pdf", "otro", "11/26/2026")
  ]);
  const { rows } = await R.scan([dir]);
  assert.deepEqual(rows.map((x) => x.marcar), [true, true]);
  /* entre buscar y renombrar, alguien guardó uno con el nombre nuevo y movió el otro */
  dir._add(new FakeFile("Kent, Nora - OC_App Summary 2026 NOV.pdf", "nuevo"));
  dir.entries.delete("diaz, ana - oc_app summary 2027.pdf");
  assert.deepEqual((await R.apply(rows)).map((x) => x.estado), ["existe", "falta"]);
  assert.equal(dir.entries.get("kent, nora - oc_app summary 2027.pdf").data.toString(), "viejo");
  assert.equal(dir.entries.get("kent, nora - oc_app summary 2026 nov.pdf").data.toString(), "nuevo");
});

test("un PDF que no se puede leer usa el día en que se guardó", async () => {
  const dir = new FakeDir("OC", [new FakeFile("Kent, Nora - OC_EligibilityNotice 2027.pdf", "x", "12/03/2026")]);
  const { rows } = await R.scan([dir], { readText: () => Promise.reject(new Error("PDF roto")) });
  assert.deepEqual(rows.map((x) => [x.nuevo, x.fuente]), [["Kent, Nora - OC_EligibilityNotice 2026 DEC.pdf", "archivo"]]);
});

/* ---------------------------------------------- qué se renombra (notes) */
const N = require("../js/notes.js");

test("nombre de antes: solo el App Summary y la carta de Obamacare con el año del plan", () => {
  assert.deepEqual(N.oldDocName("Diaz, Beatriz - OC_App Summary 2027.pdf"),
    { head: "Diaz, Beatriz - OC_", doc: "App Summary", kind: "appsummary", year: 2027, tail: ".pdf" });
  assert.equal(N.oldDocName("Diaz, Beatriz - OC_EligibilityNotice 2026 (3).pdf").tail, " (3).pdf");
  for (const name of ["Diaz, Beatriz - OC_App Summary 2026 NOV.pdf", "Diaz, Beatriz - OC_My Plans & Programs Ambetter 2027 JAN.pdf",
    "Diaz, Beatriz - Medicare_Humana_App 2027 JAN.pdf", "Diaz, Beatriz - OC_Change Sheet 2027.pdf", "OC_App Summary 2027.pdf",
    "Diaz, Beatriz - OC_App Summary 2027", "Diaz, Beatriz - OC_App Summary 2027.pdf.tmp.part"]) {
    assert.equal(N.oldDocName(name), null, name);
  }
});

test("qué se renombra: la fecha del documento manda; la del archivo solo si puede ser de ese plan", () => {
  const rows = N.planRenames([
    { name: "A, B - OC_App Summary 2027.pdf", path: "0:", docDate: "03/02/2026", fileDate: "11/20/2026" },
    { name: "C, D - OC_App Summary 2027.pdf", path: "0:", fileDate: "10/05/2026" },
    { name: "E, F - OC_App Summary 2027.pdf", path: "0:", fileDate: "09/30/2026" },
    { name: "G, H - OC_EligibilityNotice 2027.pdf", path: "0:", fileDate: "12/31/2027" },
    { name: "I, J - OC_EligibilityNotice 2027.pdf", path: "0:", fileDate: "01/02/2028" },
    { name: "K, L - OC_EligibilityNotice 2027.pdf", path: "0:" },
    { name: "M, N - OC_Consent Ambetter 2026 NOV.pdf", path: "0:", fileDate: "11/20/2026" }
  ]);
  assert.deepEqual(rows.map((r) => [r.nuevo, r.fuente, r.marcar]), [
    ["A, B - OC_App Summary 2026 MAR.pdf", "documento", true],
    ["C, D - OC_App Summary 2026 OCT.pdf", "archivo", true],
    ["E, F - OC_App Summary 2026 SEP.pdf", "archivo", false],
    ["G, H - OC_EligibilityNotice 2027 DEC.pdf", "archivo", true],
    ["I, J - OC_EligibilityNotice 2028 JAN.pdf", "archivo", false],
    ["", "archivo", false]
  ]);
  assert.match(rows[2].motivo, /2026 SEP, que no es del plan 2027/);
  assert.match(rows[5].motivo, /No se sabe/);
});

test("qué se renombra: no se pisa un archivo de la misma carpeta ni quedan dos con el mismo nombre", () => {
  const rows = N.planRenames([
    { name: "A, B - OC_App Summary 2027.pdf", path: "0:", fileDate: "11/20/2026" },
    /* ya existe, con otras mayúsculas: Windows no las distingue */
    { name: "a, b - oc_app summary 2026 nov.PDF", path: "0:" },
    { name: "a, b - OC_App Summary 2026 NOV.pdf", path: "0:/x" },
    { name: "C, D - OC_App Summary 2027.pdf", path: "0:", docDate: "11/20/2026" },
    { name: "C, D - OC_App Summary 2026.pdf", path: "0:", fileDate: "11/03/2026" },
    /* el mismo nombre en otra carpeta no molesta */
    { name: "C, D - OC_App Summary 2027.pdf", path: "1:", docDate: "11/20/2026" }
  ]);
  assert.deepEqual(rows.map((r) => [r.path, r.nuevo, r.marcar]), [
    ["0:", "A, B - OC_App Summary 2026 NOV.pdf", false],
    ["0:", "C, D - OC_App Summary 2026 NOV.pdf", false],
    ["0:", "C, D - OC_App Summary 2026 NOV.pdf", false],
    ["1:", "C, D - OC_App Summary 2026 NOV.pdf", true]
  ]);
  assert.match(rows[0].motivo, /Ya hay un archivo/);
  assert.equal(rows[1].choque, true);
  /* con el nombre tomado no se puede marcar */
  assert.deepEqual(rows.map((r) => r.choque), [true, true, true, false]);
  assert.match(rows[1].motivo, /mismo nombre/);
});

test("qué se renombra: el nombre tomado manda sobre la fecha dudosa; solo cuenta la misma carpeta", () => {
  const rows = N.planRenames([
    /* fecha del archivo fuera del plan y nombre nuevo tomado: no se puede marcar */
    { name: "A, B - OC_App Summary 2027.pdf", path: "0:", fileDate: "05/02/2025" },
    { name: "A, B - OC_App Summary 2025 MAY.pdf", path: "0:" },
    /* el nombre nuevo solo existe en una subcarpeta: no molesta */
    { name: "C, D - OC_App Summary 2027.pdf", path: "0:", docDate: "11/20/2026" },
    { name: "C, D - OC_App Summary 2026 NOV.pdf", path: "0:/x" },
    /* dos al mismo nombre, uno con fecha dudosa: ninguno se puede marcar */
    { name: "E, F - OC_App Summary 2027.pdf", path: "0:", docDate: "11/20/2026" },
    { name: "E, F - OC_App Summary 2026.pdf", path: "0:", fileDate: "11/03/2026" },
    { name: "E, F - OC_App Summary 2028.pdf", path: "0:", fileDate: "11/03/2026" }
  ]);
  assert.deepEqual(rows.map((r) => [r.name.slice(0, 4), r.choque, r.marcar]), [
    ["A, B", true, false], ["C, D", false, true], ["E, F", true, false], ["E, F", true, false], ["E, F", true, false]
  ]);
  assert.match(rows[0].motivo, /Ya hay un archivo/);
  assert.match(rows[4].motivo, /mismo nombre/);
});
