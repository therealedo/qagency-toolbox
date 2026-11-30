/* Q Agency Toolbox: devuelve el año del plan a los App Summary y las cartas
   de elegibilidad de Obamacare que la versión 1.33.15 renombró con el mes
   en que se hicieron ("Diaz, Beatriz - OC_App Summary 2026 NOV.pdf" vuelve a
   "… 2027.pdf"). En el Open Enrollment llevan solo el año del plan.

   Busca en las carpetas que se le den y en sus subcarpetas los que tienen el
   mes en el nombre, toma el día en que se guardó cada archivo (y, de los de
   enero, la fecha que dice el documento) y renombra, en su misma carpeta,
   los que el agente confirme (notes.planUndo dice cuáles y con qué año). Usa
   las carpetas del navegador (File System Access); en Node se prueba con
   carpetas de mentira.

   Nunca se pisa ni se borra un archivo ajeno: antes de renombrar se
   comprueba que el archivo es el mismo que se leyó al buscar y que nadie
   tiene ya el nombre nuevo. Renombrar usa move() del archivo; si el
   navegador no lo tiene (o no lo admite en esa carpeta), copia con el
   nombre nuevo, comprueba que la copia tiene el mismo tamaño y recién
   entonces borra el de antes. */
(function (root) {
  "use strict";

  var N = (root.QA && root.QA.notes) || require("./notes.js");
  var U = (root.QA && root.QA.util) || require("./util.js");
  var X = (root.QA && root.QA.extract) || require("./extract.js");

  /* como el Summary of Benefits: hasta seis niveles de subcarpetas */
  var MAX_DEPTH = 6;
  /* la fecha está arriba de la primera página: con dos basta */
  var PAGES = 2;

  function later(list, fn) {
    return list.reduce(function (p, x, i) { return p.then(function () { return fn(x, i); }); }, Promise.resolve());
  }
  function same(a, b) {
    if (a === b) { return Promise.resolve(true); }
    return a && a.isSameEntry ? a.isSameEntry(b).catch(function () { return false; }) : Promise.resolve(false);
  }
  function sameAsAny(d, list) {
    var hit = false;
    return later(list, function (x) { return hit ? null : same(x, d).then(function (y) { hit = hit || y; }); }).then(function () { return hit; });
  }

  /* Las carpetas sin repetir. Una que está dentro de otra de la lista se
     recorre como carpeta propia, con sus seis niveles, y la de afuera la
     salta: así cada archivo sale una sola vez. */
  function topDirs(dirs) {
    var keep = [];
    return later((dirs || []).filter(Boolean), function (d) {
      return sameAsAny(d, keep).then(function (dup) { if (!dup) { keep.push(d); } });
    }).then(function () { return keep; });
  }

  /* Todos los archivos de las carpetas y sus subcarpetas, cada uno con su
     carpeta (dir), dónde está (where: la carpeta de arriba y la subcarpeta)
     y una clave de carpeta única (path) */
  function listFiles(dirs, onDir) {
    var out = [];
    return topDirs(dirs).then(function (tops) {
      return later(tops, function (top, i) {
        var others = tops.filter(function (t) { return t !== top; });
        return walk(top, i + ":", top.name || "", 0, others);
      });
    }).then(function () { return out; });
    function walk(dir, path, where, level, others) {
      if (onDir) { onDir(where); }
      var it = dir.values(), subs = [];
      function next() {
        return it.next().then(function (r) {
          if (r.done) {
            return later(subs, function (h) {
              /* una carpeta elegida aparte se recorre por su cuenta */
              return sameAsAny(h, others).then(function (own) {
                if (!own) { return walk(h, path + "/" + h.name, where + "/" + h.name, level + 1, others); }
              });
            });
          }
          var h = r.value;
          if (h.kind === "file") { out.push({ name: h.name, path: path, where: where, handle: h, dir: dir }); }
          else if (h.kind === "directory" && level < MAX_DEPTH) { subs.push(h); }
          return next();
        });
      }
      return next();
    }
  }

  /* El texto de las primeras páginas de un PDF, como lo arma la herramienta */
  function pdfText(pdfjsLib) {
    return function (file) {
      return file.arrayBuffer().then(function (buf) {
        return pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true }).promise;
      }).then(function (pdf) {
        var pages = [];
        for (var i = 1; i <= Math.min(pdf.numPages, PAGES); i++) {
          pages.push(pdf.getPage(i).then(function (pg) { return pg.getTextContent(); }));
        }
        return Promise.all(pages).then(function (cs) {
          pdf.destroy();
          return cs.map(function (c) { return X.itemsToText(c.items); }).join("\n\n");
        }, function (e) { pdf.destroy(); throw e; });
      });
    };
  }

  /* Busca los archivos con el mes en el nombre y propone el nombre con el año
     del plan. opts.readText(file): el texto de un PDF, para el día de los de
     enero (sin él, el día en que se guardó); opts.onDir(where) y
     opts.onFile(i, n): para mostrar el avance. Devuelve { rows, folders,
     files }: rows como notes.planUndo, cada una con su archivo (handle), su
     carpeta (dir), dónde está (where) y cómo era al leerlo (size, mtime). */
  function scan(dirs, opts) {
    opts = opts || {};
    var folders = 0;
    return listFiles(dirs, function (w) { folders++; if (opts.onDir) { opts.onDir(w, folders); } }).then(function (items) {
      var old = items.filter(function (it) { return N.monthDocName(it.name); });
      return later(old, function (it, i) {
        if (opts.onFile) { opts.onFile(i + 1, old.length); }
        return it.handle.getFile().then(function (file) {
          it.size = file.size; it.mtime = file.lastModified;
          it.fileDate = U.fmtDate(new Date(file.lastModified));
          /* solo en enero hace falta el día: el Open Enrollment llega hasta el 15 */
          var o = N.monthDocName(it.name);
          if (o.month !== 1 || !opts.readText || !/\.pdf$/i.test(it.name)) { return; }
          return opts.readText(file).then(function (text) {
            it.docDate = X.docDate(text, o.kind);
          }, function () { /* un PDF que no se puede leer usa el día en que se guardó */ });
        }, function () { it.gone = true; });
      }).then(function () {
        var live = items.filter(function (it) { return !it.gone; });
        var byKey = {};
        live.forEach(function (it) { byKey[it.path + "/" + it.name] = it; });
        var rows = N.planUndo(live).map(function (r) {
          var it = byKey[r.path + "/" + r.name];
          r.handle = it.handle; r.dir = it.dir; r.where = it.where; r.size = it.size; r.mtime = it.mtime;
          return r;
        });
        return { rows: rows, folders: folders, files: live.length };
      });
    });
  }

  function exists(dir, name) {
    return dir.getFileHandle(name).then(function () { return true; }, function (e) {
      if (e && e.name === "NotFoundError") { return false; }
      /* TypeMismatchError: hay una carpeta con ese nombre */
      if (e && e.name === "TypeMismatchError") { return true; }
      throw e;
    });
  }

  /* un error de aquí: su mensaje se le muestra al agente tal cual */
  function fail(msg, cause) { var e = new Error(msg); e.cause = cause; e.own = true; return e; }

  /* Copia con el nombre nuevo y, solo si la copia quedó completa, borra el
     de antes. El archivo nuevo se crea solo si nadie tiene ese nombre (justo
     antes, y vacío al crearlo: si no, es de otro y no se toca). Si algo falla
     antes de terminar, se quita la copia y el de antes queda como estaba. */
  function copyThenDelete(row) {
    var dir = row.dir, made = false;
    return exists(dir, row.nuevo).then(function (taken) {
      if (taken) { return "existe"; }
      return row.handle.getFile().then(function (file) {
        return dir.getFileHandle(row.nuevo, { create: true }).then(function (nh) {
          return nh.getFile().then(function (blank) {
            /* alguien lo guardó entre la comprobación y la creación: es suyo */
            if (blank.size) { return "existe"; }
            made = true;
            return nh.createWritable().then(function (w) {
              return w.write(file).then(function () { return w.close(); }, function (e) {
                return Promise.resolve(w.abort && w.abort()).catch(function () {}).then(function () { throw e; });
              });
            }).then(function () { return nh.getFile(); }).then(function (copy) {
              if (copy.size !== file.size) { throw fail("La copia quedó incompleta; el archivo de antes no se tocó"); }
              return "copiado";
            });
          });
        }).catch(function (e) {
          if (!made) { throw e; }
          return dir.removeEntry(row.nuevo).then(function () { throw e; }, function () {
            var x = fail("Quedó un archivo incompleto con el nombre nuevo: bórralo. El de antes no se tocó", e);
            x.leftover = true;
            throw x;
          });
        }).then(function (st) {
          if (st !== "copiado") { return st; }
          return dir.removeEntry(row.name).then(function () { return "ok"; }, function (e) {
            var x = fail("Quedó la copia con el nombre nuevo, pero no se pudo borrar el de antes", e);
            x.copied = true;
            throw x;
          });
        });
      });
    });
  }

  /* El archivo es el mismo que se leyó al buscar (mismo tamaño y fecha) */
  function unchanged(row) {
    if (row.size == null && row.mtime == null) { return Promise.resolve(true); }
    return row.handle.getFile().then(function (f) {
      return (row.size == null || f.size === row.size) && (row.mtime == null || f.lastModified === row.mtime);
    }, function () { return false; });
  }

  /* Renombra un archivo en su carpeta: "ok", "existe" (ya hay uno con el
     nombre nuevo: no se toca nada), "falta" (ya no está) o "cambio" (cambió
     desde que se buscó: no se toca, hay que buscar otra vez). */
  function renameOne(row) {
    var dir = row.dir, h = row.handle;
    return exists(dir, row.name).then(function (here) {
      if (!here) { return "falta"; }
      return unchanged(row).then(function (ok) {
        if (!ok) { return "cambio"; }
        return exists(dir, row.nuevo).then(function (taken) {
          if (taken) { return "existe"; }
          if (typeof h.move !== "function") { return copyThenDelete(row); }
          return h.move(row.nuevo).then(function () { return "ok"; }, function (e) {
            /* si de todos modos quedó con el nombre nuevo, listo */
            return exists(dir, row.name).then(function (still) {
              if (!still) {
                return exists(dir, row.nuevo).then(function (moved) {
                  if (moved) { return "ok"; }
                  throw fail("El archivo no está ni con el nombre de antes ni con el nuevo", e);
                });
              }
              /* move() no se admite en esa carpeta: se copia. Cualquier otro
                 error (abierto en otro programa, sin permiso, la red) se dice
                 y no se toca nada. */
              if (e && e.name === "NotSupportedError") { return copyThenDelete(row); }
              throw e;
            });
          });
        });
      });
    });
  }

  /* Renombra las filas, una por una. Devuelve cada fila con su resultado
     (estado "ok", "existe", "falta", "cambio" o "error", y el error). */
  function apply(rows, onRow) {
    var out = [];
    return later(rows || [], function (row, i) {
      return renameOne(row).then(function (st) { return { row: row, estado: st }; }, function (e) {
        return { row: row, estado: "error", error: e };
      }).then(function (r) { out.push(r); if (onRow) { onRow(r, i + 1, rows.length); } });
    }).then(function () { return out; });
  }

  var api = { scan: scan, apply: apply, renameOne: renameOne, listFiles: listFiles, pdfText: pdfText };
  root.QA = root.QA || {};
  root.QA.rename = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
})(typeof window !== "undefined" ? window : globalThis);
