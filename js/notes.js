/* Q Agency Toolbox — generadores de texto.
   Cinco salidas a partir de los mismos datos:
     buildNote      nota para Zoho CRM, con la forma de PROCESS TEMPLATES
     buildTask      nombre del task (formato TASK Q AGENCY)
     buildReport    línea para el canal de Cliq (STANDARD FORMs - REPORT)
     buildSms       mensaje de texto para el cliente, con el nombre de la oficina
     buildEmail     email al cliente de una app de Obamacare, en dos partes
     buildFileNames nombres para guardar los documentos (NOMBRE DE ARCHIVOS)
   Son funciones puras: no tocan la pantalla, así que se pueden probar solas. */
(function (root) {
  "use strict";

  var C = (root.QA && root.QA.config) || require("./config.js");
  var U = (root.QA && root.QA.util) || require("./util.js");

  /* ------------------------------------------------------------ comunes -- */

  function lineOf(d) { return C.LINES[d.line] || C.LINES.oc; }

  function outcomeOf(d) {
    var L = lineOf(d);
    for (var i = 0; i < L.outcomes.length; i++) {
      if (L.outcomes[i].id === d.outcome) { return L.outcomes[i]; }
    }
    return L.outcomes[0];
  }

  function gestionOf(d) {
    var L = lineOf(d);
    for (var i = 0; i < L.gestiones.length; i++) {
      if (L.gestiones[i].v === d.gestion) { return L.gestiones[i]; }
    }
    return L.gestiones[0];
  }

  function productOf(d) {
    var list = C.LINES.supp.productos;
    for (var i = 0; i < list.length; i++) { if (list[i].v === d.producto) { return list[i]; } }
    return list[list.length - 1];
  }

  function taskById(id) {
    for (var i = 0; i < C.TASKS.length; i++) { if (C.TASKS[i].id === id) { return C.TASKS[i]; } }
    return null;
  }

  function has(O, section) { return O.sections.indexOf(section) >= 0; }
  function val(v) { return U.collapse(v); }
  function upper(v) { return val(v).toUpperCase(); }
  function first(name) { return U.titleCase(val(name).split(" ")[0] || ""); }

  /* Personas del hogar (Obamacare). La primera es el titular: su nombre sale
     de los campos de Zoho. Cada una dice si está en los taxes, si pide
     cobertura y su ingreso anual. */
  function personas(d) {
    var list = Array.isArray(d.personas) && d.personas.length ? d.personas : [{ titular: true, taxes: true, cobertura: true }];
    return list.map(function (p, idx) {
      var name = p.titular ? upper(val(d.nombres) + " " + val(d.apellidos)) : upper(p.nombre);
      return {
        name: name, first: p.titular ? (first(d.nombres) || "Titular") : first(p.nombre),
        titular: !!p.titular, taxes: !!p.taxes, cobertura: !!p.cobertura,
        ingreso: U.moneyNumber(p.ingreso), parentesco: val(p.parentesco),
        dependiente: typeof p.dependiente === "boolean" ? p.dependiente : null,
        estatus: val(p.estatus), estatusOtro: val(p.estatusOtro), sexo: val(p.sexo),
        /* el programa del estado al que la envió el MKPL (Medicaid o CHIP) */
        referido: val(p.referido),
        /* el lugar en d.personas y el código Q propio */
        idx: idx, codigoQ: val(p.codigoQ)
      };
    }).filter(function (p) { return p.titular || p.name; }).map(function (p, i) { p.pos = i; return p; });
  }
  function enTaxes(d) { return personas(d).filter(function (p) { return p.taxes; }); }
  function conCobertura(d) { return personas(d).filter(function (p) { return p.cobertura; }); }
  function names(list) { return list.length ? " (" + list.map(function (p) { return p.first; }).join(", ") + ")" : ""; }
  /* "Leo", "Leo y Noa", "Leo, Noa e Ivan" ("e" antes de un nombre que suena i) */
  function lista(xs) {
    if (xs.length < 2) { return xs[0] || ""; }
    var last = xs[xs.length - 1];
    return xs.slice(0, -1).join(", ") + (/^h?[ií](?![aeiouáéíóú])/i.test(last) ? " e " : " y ") + last;
  }
  /* "Leo", "Leo o Noa", "Leo, Noa u Otto" ("u" antes de un nombre que suena o) */
  function listaO(xs) {
    if (xs.length < 2) { return xs[0] || ""; }
    var last = xs[xs.length - 1];
    return xs.slice(0, -1).join(", ") + (/^h?[oó]/i.test(last) ? " u " : " o ") + last;
  }
  /* Quienes el MKPL envió a Medicaid o CHIP y no piden cobertura del Mercado:
     "El MKPL envió a Leo y Ivan a Medicaid y a Noa a CHIP." Si el agente le
     vuelve a pedir cobertura a alguien, la nota ya no lo manda al estado. */
  function referidos(d) {
    var ps = personas(d).filter(function (p) { return p.referido && !p.cobertura; }), progs = [];
    ps.forEach(function (p) { if (progs.indexOf(p.referido) < 0) { progs.push(p.referido); } });
    if (!progs.length) { return ""; }
    return "El MKPL envió " + progs.map(function (g) {
      return "a " + lista(ps.filter(function (p) { return p.referido === g; }).map(function (p) { return p.first; })) + " a " + g;
    }).join(" y ") + ".";
  }
  /* Suplementario: quienes tienen cobertura, el titular como "el cliente" y
     los demás por su nombre de pila: "el cliente, Maria y Luis" */
  function cubiertos(d) {
    var list = conCobertura(d).map(function (p) { return p.titular ? cliente(d) : p.first; });
    return list.length > 1 ? list.slice(0, -1).join(", ") + " y " + list[list.length - 1] : (list[0] || "");
  }
  /* El ingreso de un dependiente (hijo, padre, hermano u otro en los taxes)
     solo cuenta en el MAGI del hogar si tiene que declarar impuestos: "Count
     their income only if they need to file a federal tax return"
     (healthcare.gov). Con un solo ingreso anual por persona se toma como
     ingreso de trabajo, cuyo límite es la deducción estándar de una persona
     sola en el año del plan (IRS). Si el App Summary dice quién es
     dependiente ("Will be claimed as a tax dependent") se usa eso; si no, el
     parentesco. El titular, el cónyuge y quien no tiene parentesco elegido
     siempre cuentan. */
  var DEDUCCION_ESTANDAR = { 2025: 15750, 2026: 16100, 2027: 16600 };
  var DEPENDIENTES = ["Hijo/a", "Padre/Madre", "Hermano/a", "Otro"];
  function limiteDeclarar(d) {
    var years = Object.keys(DEDUCCION_ESTANDAR).map(Number).sort();
    var y = +val(d.anio) || years[years.length - 1];
    y = Math.max(years[0], Math.min(years[years.length - 1], y));
    return DEDUCCION_ESTANDAR[y];
  }
  function esDependiente(p) {
    if (p.titular) { return false; }
    return p.dependiente != null ? p.dependiente : DEPENDIENTES.indexOf(p.parentesco) >= 0;
  }
  function cuentaIngreso(d, p) { return !esDependiente(p) || p.ingreso > limiteDeclarar(d); }
  /* Dependientes con ingreso que no llega al límite: no suman al hogar. */
  function ingresoSinContar(d) {
    return enTaxes(d).filter(function (p) { return p.ingreso && !cuentaIngreso(d, p); });
  }
  /* Ingreso del hogar: la suma de lo que gana cada persona en los taxes,
     menos los dependientes que no tienen que declarar. */
  function ingresoHogar(d) {
    return enTaxes(d).reduce(function (sum, p) { return p.ingreso && cuentaIngreso(d, p) ? (sum || 0) + p.ingreso : sum; }, null);
  }

  /* Documentos que pide el Mercado y si ya se enviaron. */
  function docCat(v) {
    for (var i = 0; i < C.MKPL_DOCS.length; i++) { if (C.MKPL_DOCS[i].v === v) { return C.MKPL_DOCS[i]; } }
    return null;
  }
  function docsOf(d) { return (Array.isArray(d.docs) ? d.docs : []).filter(function (x) { return docCat(x.cat); }); }
  function pendingDocs(d) { return docsOf(d).filter(function (x) { return !x.enviado; }); }
  function earliestDue(list) {
    var dates = list.map(function (x) { return U.parseDate(x.fecha); }).filter(Boolean);
    dates.sort(function (a, b) { var p = a.split("/"), q = b.split("/"); return (p[2] + p[0] + p[1]) < (q[2] + q[0] + q[1]) ? -1 : 1; });
    return dates[0] || "";
  }

  /* Planes que se cotizaron (Obamacare pendiente). */
  function planesOf(d) {
    return (Array.isArray(d.planes) ? d.planes : []).filter(function (p) { return val(p.compania) || val(p.plan); });
  }

  /* Inicio de la cobertura de una app de Obamacare hecha en el Open
     Enrollment (1 de noviembre al 15 de enero): hasta el 15 de diciembre
     empieza el 01/01 del año siguiente; del 16 de diciembre al 15 de enero,
     el 02/01. Fuera del Open Enrollment no hay fecha. */
  function oepStart(fecha) {
    var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(U.parseDate(fecha) || "");
    if (!m) { return ""; }
    var mo = +m[1], day = +m[2], y = +m[3];
    if (mo === 11 || (mo === 12 && day <= 15)) { return "01/01/" + (y + 1); }
    if (mo === 12) { return "02/01/" + (y + 1); }
    if (mo === 1 && day <= 15) { return "02/01/" + y; }
    return "";
  }

  /* La agencia del Consent, el SMS y el email: la del agente cuyo NPN se usa
     (si tiene NPN y una agencia elegida en Equipo); si no, la de arriba. */
  function officeFor(agent, fallback) {
    if (agent && val(agent.npn) && C.OFFICES.indexOf(agent.oficina) >= 0) { return agent.oficina; }
    return C.OFFICES.indexOf(fallback) >= 0 ? fallback : C.OFFICES[0];
  }

  /* "Diaz, Beatriz": como se escriben los nombres en el reporte y los archivos */
  function zohoName(d) {
    var ap = U.titleCase(d.apellidos), no = U.titleCase(d.nombres);
    return ap && no ? ap + ", " + no : (ap || no);
  }

  /* ---------------------------------------------- grupos de cobertura --
     El Mercado separa una aplicación en grupos de cobertura cuando la
     compañía no los deja juntos (un hijo adulto en los taxes de su madre,
     hijos sin sus padres, hermanos): cada grupo es un plan aparte, con su
     prima. Se cotizan juntos, pero cada grupo se reporta por separado
     (la comisión se consulta por grupo). d.grupos viene de My Plans &
     Programs: [{ plan, planId, prima, compania, miembros: [NOMBRES] }]. */
  /* Los grupos son de la app enviada: la cotización se hace con todos
     juntos. Quién no aplica (y a nombre de quién van los documentos) vale
     también en Pendiente, pero no en la cancelación, donde «pide cobertura»
     quiere decir «se cancela». */
  function appEnviada(d) { return d.line === "oc" && outcomeOf(d).id === "enviada"; }
  function pideCobertura(d) { return d.line === "oc" && outcomeOf(d).id !== "cancelada"; }
  function groupList(d) {
    var list = Array.isArray(d.grupos) ? d.grupos.filter(function (g) { return g && (g.miembros || []).length; }) : [];
    return list.length > 1 ? list : [];
  }
  function gruposOf(d) { return appEnviada(d) ? groupList(d) : []; }
  function esCancelacion(d) { return d.line === "oc" && outcomeOf(d).id === "cancelada"; }
  /* Quién del hogar puede ser un miembro de My Plans & Programs, como al
     leer la página (findMember): quien tiene su nombre exacto; si no, el
     titular como lo escribe My Plans o quien tiene su primer nombre y su
     último apellido; si no, otro con su primer nombre. Una persona es un
     solo miembro: quien ya tiene el nombre exacto de otro miembro no cuenta.
     En la app enviada (enviada) los miembros piden cobertura, y el titular
     que la pide entra por su primer nombre si ningún otro miembro puede ser
     él; en la cancelación el titular no entra por su primer nombre. Pueden
     salir varias, o ninguna. */
  function isSubseq(a, b) { var i = 0; for (var j = 0; j < b.length && i < a.length; j++) { if (a[i] === b[j]) { i++; } } return i === a.length; }
  /* Cuánto se parece una persona del hogar a un miembro: el nombre exacto
     pesa más que todo; luego el nombre sin el segundo nombre (así escribe My
     Plans), el titular como lo escribe My Plans, un apellido de más o de
     menos, el mismo primer nombre y último apellido, y solo el primer nombre
     (no para el titular, como al leer la página). JR/SR tienen que ser los
     mismos. Cada apellido en común desempata. */
  function parecido(d, p, m) {
    var split = function (s) { var w = words(s), x = suffixOf(w); return { w: x ? w.slice(0, -1) : w, sfx: x, n: w.length }; };
    var a = split(p.name), b = split(m), score = 0;
    if (p.titular && val(d.titularPlan) && words(d.titularPlan).join(" ") === words(m).join(" ")) { score = 400; }
    /* el JR tiene que coincidir solo si los dos nombres traen apellidos */
    var sfxOk = a.n < 2 || b.n < 2 || a.sfx === b.sfx;
    if (a.w.length && b.w.length && a.w[0] === b.w[0] && sfxOk) {
      var x = a.w, y = b.w, last = x[x.length - 1] === y[y.length - 1], s = 0;
      if (x.join(" ") === y.join(" ")) { s = 1000; }
      else if (last && isSubseq(y, x)) { s = 400; }
      else if (isSubseq(x, y) || isSubseq(y, x)) { s = 300; }
      else if (last) { s = 200; }
      else if (!p.titular) { s = 50; }
      if (s) { s += x.slice(1).filter(function (w) { return y.indexOf(w, 1) > 0; }).length; }
      score = Math.max(score, s);
    }
    return score;
  }
  /* Quién del hogar es cada miembro de My Plans & Programs. Cada miembro es
     a lo sumo una persona y cada persona, a lo sumo un miembro: se elige el
     reparto que más se parece. En la app enviada los miembros piden
     cobertura: quien la pide va antes que quien no, y quien no la pide solo
     entra con su nombre (con o sin el segundo nombre o un apellido). Si dos
     repartos son igual de buenos, el miembro puede ser cualquiera de los dos.
     Por cada miembro: idx (las personas que puede ser) y none (puede no ser
     nadie del hogar). */
  var repartoCache = { sig: null, out: null };
  function reparto(d) {
    var enviada = !esCancelacion(d), ps = personas(d), ms = planSpellings(d).filter(function (m) { return val(m); });
    /* las personas guardadas se usan después (el parentesco decide el apellido de casada) */
    var sig = JSON.stringify([enviada, val(d.titularPlan), ps.map(function (p) { return [p.name, p.titular, p.cobertura, p.parentesco]; }), ms]);
    if (repartoCache.sig === sig) { return repartoCache.out; }
    var S = ms.map(function (m) {
      return ps.map(function (p) {
        var s = parecido(d, p, m);
        if (!enviada) { return s; }
        return p.cobertura ? s * 1000 : (s >= 300 ? s : 0);
      });
    });
    var R = ps.map(function (p, j) { return j; }).filter(function (j) { return S.some(function (row) { return row[j] > 0; }); });
    var out = R.length <= 16 ? repartoExacto(ms, S, R) : repartoRapido(ms, S, R);
    var byKey = {};
    /* los miembros escritos igual no se distinguen: valen lo mismo */
    ms.forEach(function (m, n) {
      var kk = words(m).join(" "), q = byKey[kk] || (byKey[kk] = { idx: [], none: false, n: 0 });
      q.n++;
      out[n].idx.forEach(function (j) { if (q.idx.indexOf(j) < 0) { q.idx.push(j); } });
      q.none = q.none || out[n].none;
    });
    repartoCache = { sig: sig, out: { ps: ps, byKey: byKey } };
    return repartoCache.out;
  }
  /* con un hogar enorme: a cada miembro, por orden de parecido, la persona
     libre que más se le parece */
  function repartoRapido(ms, S, R) {
    var pares = [], usado = {}, hecho = {}, per = ms.map(function () { return { idx: [], none: true }; });
    ms.forEach(function (m, k) { R.forEach(function (j) { if (S[k][j] > 0) { pares.push([S[k][j], k, j]); } }); });
    pares.sort(function (a, b) { return b[0] - a[0]; });
    pares.forEach(function (x) {
      if (hecho[x[1]] || usado[x[2]]) { return; }
      hecho[x[1]] = usado[x[2]] = true;
      per[x[1]] = { idx: [x[2]], none: false };
    });
    return per;
  }
  /* El mejor reparto (máximo parecido total), por máscaras de las personas
     ya usadas: best[k][mask] es lo más que suman los miembros desde k. Un
     miembro puede ser una persona si algún reparto óptimo se la da. */
  function repartoExacto(ms, S, R) {
    var M = ms.length, full = 1 << R.length, best = [], k, mask, i;
    var per = ms.map(function () { return { idx: [], none: false }; });
    best[M] = new Float64Array(full);
    for (k = M - 1; k >= 0; k--) {
      best[k] = new Float64Array(full);
      for (mask = 0; mask < full; mask++) {
        var v = best[k + 1][mask];
        for (i = 0; i < R.length; i++) {
          var s0 = S[k][R[i]];
          if (s0 > 0 && !(mask & (1 << i))) { v = Math.max(v, s0 + best[k + 1][mask | (1 << i)]); }
        }
        best[k][mask] = v;
      }
    }
    var top = best[0][0], pre = {};
    pre[0] = 0;
    for (k = 0; k < M; k++) {
      var next = {};
      Object.keys(pre).forEach(function (key) {
        var mk = +key, pv = pre[key];
        if (pv + best[k + 1][mk] === top) { per[k].none = true; }
        next[mk] = next[mk] == null ? pv : Math.max(next[mk], pv);
        for (var r = 0; r < R.length; r++) {
          var s = S[k][R[r]];
          if (s <= 0 || mk & (1 << r)) { continue; }
          var nm = mk | (1 << r);
          if (pv + s + best[k + 1][nm] === top && per[k].idx.indexOf(R[r]) < 0) { per[k].idx.push(R[r]); }
          next[nm] = next[nm] == null ? pv + s : Math.max(next[nm], pv + s);
        }
      });
      pre = next;
    }
    return per;
  }
  /* las personas que puede ser un miembro: { ps, idx, none }, o null */
  function quienes(d, m) {
    var r = reparto(d), q = r && r.byKey[words(m).join(" ")];
    return q ? { ps: r.ps, idx: q.idx, none: q.none, n: q.n } : null;
  }
  /* la única persona que es un miembro (su índice), o -1 */
  function unico(q) { return q && q.idx.length === 1 && !q.none ? q.idx[0] : -1; }
  /* si un miembro es el titular: "si", "quizas" (puede ser él u otra
     persona del hogar) o "" */
  function titularDe(d, m) {
    var q = quienes(d, m);
    if (!q) { return isTitularMember(d, m) ? "quizas" : ""; }
    if (!q.idx.some(function (j) { return q.ps[j].titular; })) { return ""; }
    if (unico(q) >= 0) { return "si"; }
    /* varios miembros escritos igual que siempre son las mismas personas:
       uno de ellos es el titular */
    if (!q.none && q.n >= q.idx.length) { return "quizas"; }
    return isTitularMember(d, m) ? "quizas" : "";
  }
  /* El titular (o quien da el nombre a los archivos) es un solo miembro:
     el que lo es seguro, o si no el primero que puede serlo. */
  function cualEs(estados) {
    var i = estados.indexOf("si");
    return i >= 0 ? i : estados.indexOf("quizas");
  }
  /* el nombre del miembro como está en el hogar; como lo escribe My Plans
     si no es nadie del hogar o si puede ser más de una persona */
  function nombreMiembro(d, m) {
    var q = quienes(d, m);
    if (!q) { return memberName(d, m); }
    var p = personaMiembro(d, m);
    if (p) { return p.titular ? m : p.name; }
    return q.idx.some(function (j) { return q.ps[j].titular; }) ? memberName(d, m) : m;
  }
  /* la persona del hogar que es un miembro, o null si puede ser más de una */
  function personaMiembro(d, m) {
    var q = quienes(d, m);
    if (!q) { return null; }
    var u = unico(q);
    if (u >= 0) { return q.ps[u]; }
    var resto = q.idx.filter(function (j) { return !q.ps[j].titular; });
    /* escrito igual que el titular y otra persona: el titular tiene su
       propio grupo, así que este es la otra */
    if (resto.length < q.idx.length && !q.none && q.n >= q.idx.length && resto.length === 1) { return q.ps[resto[0]]; }
    return null;
  }
  /* En la cancelación el sí/no de Cobertura quiere decir «se cancela»: un
     miembro sigue en la póliza solo si todos los que puede ser están
     marcados así; quien no está en el hogar cuenta como cancelado. */
  function sigueEnPoliza(d, m) {
    var q = quienes(d, m);
    if (!q) { var p = findMember(d, m); return !!p && !p.cobertura; }
    return !q.none && q.idx.length > 0 && q.idx.every(function (j) { return !q.ps[j].cobertura; });
  }
  function cancelados(d, g) { return g.miembros.filter(function (m) { return !sigueEnPoliza(d, m); }); }
  /* el reporte lleva una línea por grupo también en la cancelación (cada
     grupo es su propia póliza), menos el grupo que nadie cancela; los
     archivos y los avisos, no */
  function reportGroups(d) {
    if (appEnviada(d)) { return groupList(d); }
    if (!esCancelacion(d)) { return []; }
    return groupList(d).filter(function (g) { return cancelados(d, g).length > 0; });
  }
  /* los miembros como los escribe My Plans & Programs: nombre y apellidos,
     sin el segundo nombre (con un solo plan, d.grupos trae solo los miembros) */
  function planSpellings(d) {
    var out = [];
    (Array.isArray(d.grupos) ? d.grupos : []).forEach(function (g) { ((g && g.miembros) || []).forEach(function (m) { out.push(m); }); });
    return out;
  }
  function endsWithWords(a, b) { return b.length > 0 && a.length > b.length && a.slice(-b.length).join(" ") === b.join(" "); }
  /* "Apellidos, Nombres" de otra persona del hogar: sus apellidos son los
     que siguen al nombre de pila en My Plans & Programs ("NORA KENT" dice
     que en "NORA LEE KENT" el apellido es KENT); si no, los del titular si
     es su cónyuge y su nombre termina en ellos (de casada); si no, como
     cualquier nombre, con la inicial del segundo nombre junto al nombre
     ("NORA L KENT" es Kent, Nora L). JR va con los apellidos. quien: la
     persona del hogar, cuando ya se sabe cuál es. */
  function personZoho(d, name, quien) {
    var w = words(name), sfx = suffixOf(w), core = sfx ? w.slice(0, -1) : w;
    if (!core.length) { return ""; }
    var ap = [], key = function (s) { return words(s).join(" "); };
    /* la forma de My Plans que es de otra persona del hogar no dice nada de esta */
    /* de quién es este nombre: la persona dada; si no, la otra persona del
       hogar que se llama así (antes que el titular, que tiene su nombre de
       Zoho), o el miembro que es. Si se llaman así varias, no se sabe. */
    var r = reparto(d), dueno = quien ? quien.pos : -1, varias = false;
    if (r && !quien) {
      var igual = r.ps.filter(function (p) { return !p.titular && key(p.name) === key(name); });
      varias = igual.length > 1;
      if (igual.length === 1) { dueno = igual[0].pos; }
      if (!igual.length) { r.ps.forEach(function (p, j) { if (dueno < 0 && p.titular && key(p.name) === key(name)) { dueno = j; } }); }
      if (!igual.length && dueno < 0) { dueno = unico(quienes(d, name)); }
    }
    var deOtro = function (s) { var u = unico(quienes(d, s)); return u >= 0 && u !== dueno; };
    /* solo una forma más corta que el nombre lo dice: la que es el nombre
       completo ("MARIA JOSE GOMEZ RIVAS") no dice dónde empiezan */
    planSpellings(d).forEach(function (s) {
      if (deOtro(s)) { return; }
      var c = words(s);
      if (suffixOf(c)) { c = c.slice(0, -1); }
      if (!ap.length && c.length >= 2 && c.length < core.length && c[0] === core[0] && endsWithWords(core, c.slice(1))) { ap = c.slice(1); }
    });
    /* varias con el mismo nombre y el mismo parentesco dan lo mismo: vale la primera */
    var mismas = varias && igual.every(function (p) { return p.parentesco === igual[0].parentesco; });
    var who = quien || (dueno >= 0 ? r.ps[dueno] : (varias ? (mismas ? igual[0] : null) : findMember(d, name)));
    if (!ap.length && who && !who.titular && who.parentesco === "Cónyuge" && endsWithWords(core, words(d.apellidos))) { ap = words(d.apellidos); }
    var no, sp;
    if (ap.length) { no = core.slice(0, core.length - ap.length).join(" "); sp = ap.join(" "); }
    else if (core.length > 2 && /^[A-Z]\.?$/.test(core[1])) { no = core.slice(0, 2).join(" "); sp = core.slice(2).join(" "); }
    else { var s = U.splitName(core.join(" ")); no = s.nombres; sp = s.apellidos; }
    if (sfx) { sp = (sp ? sp + " " : "") + sfx; }
    return zohoName({ nombres: no, apellidos: sp });
  }
  function titularOf(d) { return personas(d).filter(function (p) { return p.titular; })[0] || null; }
  /* el titular es este miembro de My Plans & Programs: el mismo nombre, o
     como lo escribe la página (con apellidos que no son los de Zoho). Lo
     segundo solo si el titular aplica: arriba la página trae solo el nombre
     de pila, y un hijo que se llama igual no es el titular que no aplica. */
  function isTitularMember(d, m) {
    var t = titularOf(d);
    if (!t || !val(t.name)) { return false; }
    if (samePerson(t.name, m)) { return true; }
    var a = words(d.titularPlan), b = words(m);
    return t.cobertura && a.length > 1 && a.join(" ") === b.join(" ") && words(t.name)[0] === b[0];
  }
  /* el titular de la cuenta no aplica pero su cónyuge sí: los documentos
     van a nombre del cónyuge (con los hijos solos, siguen con el titular) */
  function spouseInstead(d) {
    var t = titularOf(d);
    if (!pideCobertura(d) || !t || t.cobertura) { return null; }
    return personas(d).filter(function (p) { return !p.titular && p.cobertura && p.parentesco === "Cónyuge"; })[0] || null;
  }
  /* quien da el nombre a los archivos en lugar del titular que no aplica:
     su cónyuge, o quien tiene el código Q del único grupo (unSoloGrupo) */
  function quienNombra(d) {
    var uno = unSoloGrupo(d), sp = spouseInstead(d);
    /* los que aplican en varios grupos (el cónyuge en uno, un hijo en otro):
       los archivos van con el titular; el SMS sigue saludando al cónyuge */
    if (sp && gruposOf(d).length) { sp = null; }
    return sp || (uno ? uno.lead : null);
  }
  /* a nombre de quién van los archivos */
  function docName(d) {
    var sp = quienNombra(d);
    return sp ? personZoho(d, sp.name, sp) : zohoName(d);
  }
  /* el nombre del miembro como está en el hogar (el agente pudo corregirlo) */
  function memberName(d, m) {
    var p = findMember(d, m);
    return p && !p.titular ? p.nombre : m;
  }
  /* "Lucia y Tomas": los nombres de pila de un grupo */
  function groupLabel(g, en) {
    var ns = (g.miembros || []).map(first);
    return ns.length < 2 ? (ns[0] || "") : ns.slice(0, -1).join(", ") + (en ? " and " : " y ") + ns[ns.length - 1];
  }
  /* " (Marisol $55.87, Andres $22.50)": lo que paga cada grupo */
  function primaGrupos(d, en) {
    var gs = gruposOf(d);
    if (!gs.length) { return ""; }
    return " (" + gs.map(function (g) { return groupLabel(g, en) + " " + (U.parseMoney(g.prima) || "?"); }).join(", ") + ")";
  }
  function distinctPlans(d) {
    var out = [];
    gruposOf(d).forEach(function (g) { var p = val(g.plan); if (p && out.indexOf(p) < 0) { out.push(p); } });
    return out;
  }
  /* el plan; con grupos en planes distintos, cada plan con los suyos:
     "Everyday Bronze (Lucia y Tomas), Clarity Silver (Pedro)" */
  function planText(d, en) {
    var plans = distinctPlans(d);
    if (plans.length < 2) { return val(d.plan); }
    return plans.map(function (p) {
      var who = gruposOf(d).filter(function (g) { return val(g.plan) === p; });
      return p + " (" + groupLabel({ miembros: [].concat.apply([], who.map(function (g) { return g.miembros; })) }, en) + ")";
    }).join(", ");
  }

  /* "BD": inicial del nombre y del apellido, para la burbuja de la ventana flotante */
  function clientInitials(d) {
    var first = function (s) { return U.collapse(s).charAt(0).toUpperCase(); };
    return first(d.nombres) + first(d.apellidos);
  }

  /* ---------------------------------------------------------- compañías --
     d.compania es el nombre que usan la nota, el reporte y los archivos. En
     Obamacare y Medicare el formulario lo elige de la lista oficial (las
     compañías con `option`) o, con «Otra», lo escribe el agente. */
  var CARRIER_OTHER = "__other";

  function carrierEntry(line, n) {
    var list = C.CARRIERS[line] || [];
    for (var i = 0; i < list.length; i++) { if (list[i].re.test(n)) { return list[i]; } }
    return null;
  }

  /* "BCBS of" + el estado en dos letras, si lo tiene: "BCBS of GA" */
  function withState(e, n, text) {
    var m = e.state ? n.match(e.state) : null;
    return m ? text + " " + m[1].toUpperCase() : text;
  }

  /* Cómo se le escribe la compañía al cliente: "Florida Blue". */
  function carrierName(line, name) {
    var n = val(name);
    if (!n) { return ""; }
    var e = carrierEntry(line, n);
    return e ? withState(e, n, e.display || U.titleCase(e.name)) : n;
  }

  function carrierShort(line, name) {
    var n = val(name);
    if (!n) { return ""; }
    var e = carrierEntry(line, n);
    if (e) { return withState(e, n, e.short); }
    /* sin coincidencia: el nombre tal cual, con mayúscula inicial */
    return n.length <= 5 ? n.toUpperCase() : U.titleCase(n);
  }

  /* Opciones oficiales de la línea, en su orden: { v: nombre, l: texto } */
  function carrierOptions(line) {
    return (C.CARRIERS[line] || []).filter(function (c) { return c.option; })
      .map(function (c) { return { v: c.name, l: c.option, state: !!c.state }; });
  }

  /* Qué opción corresponde a un nombre (escrito o leído de un documento):
     la oficial que lo reconoce, con su estado si es BCBS of, o «Otra». */
  function carrierChoice(line, name) {
    var n = val(name);
    if (!n) { return { sel: "", state: "" }; }
    var e = carrierEntry(line, n);
    if (!e || !e.option) { return { sel: CARRIER_OTHER, state: "" }; }
    var m = e.state ? n.match(e.state) : null;
    return { sel: e.name, state: m ? m[1].toUpperCase() : "" };
  }

  /* Lo contrario: el nombre que sale de una opción oficial y su estado. */
  function carrierFromChoice(line, sel, state) {
    var e = (C.CARRIERS[line] || []).filter(function (c) { return c.name === sel; })[0];
    if (!e || !e.state) { return sel || ""; }
    var st = String(state || "").replace(/[^a-z]/gi, "").slice(0, 2).toUpperCase();
    return st ? e.name + " " + st : e.name;
  }

  /* Montos redondos sin centavos, como se escriben los ingresos: $22,590 */
  function moneyShort(v) {
    var s = U.parseMoney(v);
    return s.replace(/\.00$/, "");
  }

  /* +N miembros adicionales con cobertura (o -N si se quitaron). */
  function memberDelta(d) {
    var manual = val(d.adicionales).replace(/\s+/g, "");
    if (manual) {
      var m = manual.match(/^([+-]?)(\d{1,2})$/);
      if (!m || +m[2] === 0) { return ""; }
      return (m[1] === "-" ? "-" : "+") + (+m[2]);
    }
    if (d.line === "mc") { return ""; }
    var n = conCobertura(d).length;
    return n > 1 ? "+" + (n - 1) : "";
  }

  /* --------------------------------------------------------------- task -- */

  function autoTaskId(d) {
    var O = outcomeOf(d);
    var id = O.task;
    if (d.line === "oc") {
      /* mientras el Mercado pida documentos hay que darle seguimiento, aunque
         ya se hayan enviado */
      if (O.id === "enviada") { id = docsOf(d).length ? "oc_docs" : "oc_cs"; }
      /* pendiente: si va a pensarlo sigue en open enrollment; si ya firmó el
         consent solo falta procesar; si no, se espera el consent */
      if (O.id === "pendiente") { id = d.revisaPlanes ? "oc_oe" : (d.net && d.net.consent ? "oc_app_pending" : "oc_consent"); }
    }
    /* Medicare sin cambios de alguien que ya no es cliente de la agencia */
    if (d.line === "mc" && O.id === "sincambio" && d.esCliente === false) { id = "mc_inactive"; }
    if (id === "mc_mant" && d.cmd) { id = "mc_mant_cmd"; }
    /* el seguro de vida tiene sus propios tasks (con varias pólizas, solo si
       todas son de vida) */
    if (d.line === "supp" && (d.polizas || [d]).every(function (v) { return v.producto === "Life"; })) {
      if (O.id === "enviada") { id = "li_review"; }
      if (O.id === "cotizacion") { id = "li_pending"; }
    }
    return id;
  }

  /* Arma el nombre de un task del catálogo. `o` trae las partes variables:
     owner, fecha, hora, metodo, intento, docFecha, taxYear y tags (lista de
     etiquetas que van al final, después de la hora y sin paréntesis). */
  function formatTask(T, o) {
    o = o || {};
    var owner = upper(o.owner) || "XX";
    var text = T.text
      .replace("{metodo}", val(o.metodo) || "TEXT")
      .replace("{n}", val(o.intento) || "1")
      .replace("{docFecha}", U.taskDate(o.docFecha) || "MMM/DD/YYYY")
      .replace("{taxYear}", val(o.taxYear) || String(new Date().getFullYear()));

    if (T.plain) { return (T.noOwner ? "" : owner + ": ") + text; }

    var out = owner + ": " + text + " - VER NOTA " + (U.parseDate(o.fecha) || "MM/DD/YYYY") +
              " (" + (U.to12h(U.floorSlot(o.hora)) || "09:00") + ")";
    (o.tags || []).forEach(function (t) { if (val(t)) { out += " " + upper(t); } });
    return out;
  }

  function buildTask(d) {
    var O = outcomeOf(d);
    var T = taskById(d.taskId) || taskById(autoTaskId(d));
    if (!T) { return ""; }
    var tags = [];
    if (T.pay && has(O, "pago") && d.pagoEstado) { tags.push(d.pagoEstado); }
    if (T.review && d.review) { tags.push("REVIEW"); }
    /* etiquetas finales elegidas (CRONIC, URGENT), siempre en el mismo orden */
    var obs = Array.isArray(d.obsTags) ? d.obsTags : [];
    C.OBS_TAGS.forEach(function (x) { if (obs.indexOf(x) >= 0) { tags.push(x); } });
    if (val(d.obsTask)) { tags.push(d.obsTask); }
    return formatTask(T, {
      owner: d.taskOwner || d.ini, fecha: d.fecha, hora: d.hora, metodo: d.metodo, intento: d.intento,
      docFecha: d.docFecha || earliestDue(docsOf(d)), taxYear: d.taxYear, tags: tags
    });
  }

  /* ------------------------------------------------------------- report -- */

  function reportCode(d) {
    if (d.codigoTipo === "New") { return "New"; }
    if (d.codigoTipo === "Sin Code") { return "Sin Code"; }
    var q = upper(d.codigoQ).replace(/^Q/, "").replace(/[^0-9A-Z]/g, "");
    return "Q" + (q || "XXXX");
  }

  function reportProcess(d) {
    var O = outcomeOf(d), G = gestionOf(d);
    var proc = G.proc;
    if (d.line === "supp") { proc += " " + productOf(d).file; }
    var carrier = val(d.reportCarrier) || carrierShort(d.line, d.compania);
    var parts = [proc];
    if (carrier) { parts.push(carrier); }
    if (val(d.anio)) { parts.push(val(d.anio)); }
    var s = parts.join(" ");
    if (G.suffix) { s += G.suffix; }
    if (d.recuperado) { s += "_Recovered"; }
    /* la cobertura que no empezó se cancela; la que termina en un mes, TERMINATED */
    if (O.cancelled) { s += d.tipoCancel === "terminated" ? "_Terminated" : "_Cancelled"; }
    return s;
  }

  function buildReport(d) {
    var O = outcomeOf(d);
    if (!O.report) { return ""; }
    /* varias pólizas: la línea de cada una, como si fuera sola */
    if (d.polizas) { return d.polizas.map(buildReport).filter(Boolean).join("\n"); }
    /* Medicare sin cambios: para el canal NO CHANGE */
    if (d.line === "mc" && O.id === "sincambio") {
      return (zohoName(d) || "Apellido, Nombre") + " se quedara en su mismo plan" + (val(d.plan) ? " " + val(d.plan) : "");
    }
    var agentIni = upper(d.agenteIni || d.ini) || "XX";
    /* Si la aplicación la procesó un colaborador, sus iniciales van delante. */
    var col = upper(d.reportPrefix);
    return reportLines(d).map(function (r) {
      var dd = val(r.compania) ? Object.assign({}, d, { compania: r.compania }) : d;
      var s = r.code + " - " + (r.name || "Apellido, Nombre") + " - " + reportProcess(dd) + " - " +
              (d.canal || "Call") + " (" + agentIni + ")";
      if (r.delta) { s += " " + r.delta; }
      return col ? col + ": " + s : s;
    }).join("\n");
  }

  /* Cancelación en la que el titular de la cuenta no está en ningún plan de My
     Plans & Programs (los hijos sin sus padres): no es su póliza */
  function fueraDelPlan(d) {
    var t = titularOf(d), ms = planSpellings(d), tp = words(d.titularPlan).join(" ");
    /* la página ya dijo cuál miembro es el titular */
    if (tp && ms.some(function (m) { return words(m).join(" ") === tp; })) { return false; }
    return esCancelacion(d) && !!t && !t.cobertura && ms.length > 0 &&
      ms.every(function (m) { return titularDe(d, m) === ""; });
  }

  /* Varios miembros escritos igual que son, uno por uno, las mismas personas
     del hogar con cobertura: sus lugares, o null. */
  function escritosIgual(d, m) {
    var q = quienes(d, m);
    if (!q || q.none || q.n < 2 || q.n !== q.idx.length) { return null; }
    if (!q.idx.every(function (j) { return !q.ps[j].titular && q.ps[j].cobertura; })) { return null; }
    return q.idx.slice().sort(function (a, b) { return a - b; });
  }

  /* Ni el titular ni un cónyuge tienen la cobertura (los hijos solos). En
     la cancelación «no tenerla» es no estar en la póliza que se cancela. */
  function soloHijos(d) {
    var t = titularOf(d);
    if (!t || t.cobertura) { return false; }
    var conyuges = personas(d).filter(function (p) { return p.parentesco === "Cónyuge"; });
    if (conyuges.some(function (p) { return p.cobertura; })) { return false; }
    if (appEnviada(d)) { return planSpellings(d).every(function (m) { return titularDe(d, m) !== "si"; }); }
    /* un cónyuge que sigue en el plan: es su póliza */
    return fueraDelPlan(d) && !planSpellings(d).some(function (m) {
      var p = personaMiembro(d, m);
      return !!p && p.parentesco === "Cónyuge";
    });
  }

  /* El titular de la cuenta no aplica (los hijos solos) y quienes sí están
     en un solo grupo de cobertura: el padre, la madre o los dos, o una sola
     persona. Es un +N: una línea del reporte y los archivos a nombre de
     quien tiene el código Q; mientras nadie lo tiene, del primero, y la
     casilla sale para todos (opciones). Un solo grupo es lo que muestra My
     Plans & Programs (un plan); sin él, una sola persona o un grupo con un
     padre: los hermanos nunca comparten grupo, así que varios sin un padre
     siguen con una línea cada uno. Con varios grupos, los archivos siguen
     con el titular. */
  function unSoloGrupo(d) {
    if (!soloHijos(d) && !pendienteSinTitular(d)) { return null; }
    var cov = conCobertura(d);
    var raw = (Array.isArray(d.grupos) ? d.grupos : []).filter(function (g) { return g && (g.miembros || []).length; });
    if (!cov.length || raw.length > 1) { return null; }
    /* sin My Plans & Programs: los padres del titular (uno o los dos), solos o
       con sus hijos (los hermanos del titular). Un abuelo con un nieto, o
       varios hijos sin un padre, van en grupos aparte. */
    var rel = function (r) { return function (p) { return p.parentesco === r; }; };
    if (!raw.length && cov.length > 1 && !(cov.some(rel("Padre/Madre")) &&
        cov.every(function (p) { return p.parentesco === "Padre/Madre" || p.parentesco === "Hermano/a"; }))) { return null; }
    var c = cabeza(cov);
    return { lead: c.lead, miembros: cov, opciones: c.opciones };
  }
  /* Pendiente sin reporte: el titular no aplica y tampoco un cónyuge (los
     padres, o un hijo). Lo que se guarda (el Consent, la Hoja de cambios)
     sigue la misma regla del único grupo. */
  function pendienteSinTitular(d) {
    var t = titularOf(d);
    return d.line === "oc" && outcomeOf(d).id === "pendiente" && !!t && !t.cobertura &&
      !personas(d).some(function (p) { return p.parentesco === "Cónyuge" && p.cobertura; });
  }
  /* De quiénes se ve la casilla del código Q: las personas de las líneas del
     reporte; en Pendiente, sin reporte, las del único grupo cuando hay a
     quién elegir y algo que guardar (el Consent, la Hoja de cambios). */
  function casillasQ(d) {
    var out = [];
    reportLines(d).forEach(function (r) { r.opciones.forEach(function (i) { if (out.indexOf(i) < 0) { out.push(i); } }); });
    var uno = pendienteElige(d);
    if (uno) { uno.opciones.forEach(function (p) { if (out.indexOf(p.idx) < 0) { out.push(p.idx); } }); }
    return out;
  }
  /* Pendiente con varios del único grupo y algo que guardar: el código Q
     decide a nombre de quién van los archivos. */
  function pendienteElige(d) {
    if (outcomeOf(d).id !== "pendiente" || !networkOf(d).length) { return null; }
    var uno = unSoloGrupo(d);
    return uno && uno.miembros.length > 1 ? uno : null;
  }
  /* Quién lleva la línea de un grupo de varios: quien tiene un código Q de
     verdad; si no, quien tiene New o Sin Code; si no, el primero. opciones:
     de quiénes se ve la casilla (los que tienen algo escrito, o todos). */
  function cabeza(list) {
    var real = list.filter(function (p) { return /^Q/.test(codigoDe(p)); });
    var con = list.filter(function (p) { return codigoDe(p); });
    return { lead: real[0] || con[0] || list[0], opciones: con.length ? con : list };
  }

  /* Una línea del reporte por grupo de cobertura: la del grupo del titular a
     su nombre, la de otro grupo a nombre de su primer miembro, y +N los demás
     de ese grupo. Sin grupos, una línea; si el titular de la cuenta no aplica
     (o, en la cancelación, no está en el plan), a nombre de quien tiene la
     póliza (el cónyuge, o el primero). Con los hijos solos, una línea por
     grupo a nombre de su miembro; si el grupo es de varios (los padres), a
     nombre de quien tiene el código Q (cabeza), con +N y sus miembros.
     quien: la persona del hogar de la línea, si se sabe. */
  function reportPeople(d) {
    var gs = reportGroups(d), t = titularOf(d), ps = personas(d), hijos = soloHijos(d);
    /* la persona de ahora: la del reparto guardado puede traer otro código */
    var ahora = function (p) { return p && !p.titular ? ps[p.pos] : null; };
    if (gs.length && hijos) {
      var vistos = {};
      return [].concat.apply([], gs.map(function (g) {
        var es = (esCancelacion(d) ? cancelados(d, g) : g.miembros).map(function (m) {
          var quien = ahora(personaMiembro(d, m)), igual = quien ? null : escritosIgual(d, m);
          /* My Plans escribe igual a varios: a cada uno el suyo, en orden */
          if (igual) {
            var k = words(m).join(" ");
            vistos[k] = vistos[k] || 0;
            quien = ps[igual[vistos[k]++]] || null;
          }
          return { name: personZoho(d, quien ? quien.name : nombreMiembro(d, m), quien), delta: "", compania: g.compania,
                   quien: quien, first: quien ? quien.first : first(m), full: quien ? quien.name : m, propio: true, porOrden: !!igual };
        });
        if (es.length < 2) { return es; }
        /* varios en un grupo (los padres): una línea +N, como un solo grupo */
        var c = cabeza(es.filter(function (e) { return e.quien; }).map(function (e) { return e.quien; }));
        var top = es.filter(function (e) { return c.lead && e.quien === c.lead; })[0] || es[0];
        return [Object.assign({}, top, { delta: "+" + (es.length - 1), opciones: c.opciones, miembros: es })];
      }));
    }
    if (gs.length) {
      /* el grupo del titular es uno solo */
      var suyo = cualEs(gs.map(function (g) {
        var e = g.miembros.map(function (m) { return titularDe(d, m); });
        return e.indexOf("si") >= 0 ? "si" : (e.indexOf("quizas") >= 0 ? "quizas" : "");
      }));
      return gs.map(function (g, gi) {
        /* en la cancelación, +N cuenta solo a quienes se cancelan */
        var n = esCancelacion(d) ? cancelados(d, g).length : g.miembros.length;
        var mine = gi === suyo, pm = mine ? null : personaMiembro(d, g.miembros[0]);
        return { name: mine ? zohoName(d) : personZoho(d, nombreMiembro(d, g.miembros[0]), pm && !pm.titular ? pm : null),
                 delta: n > 1 ? "+" + (n - 1) : "", compania: g.compania, quien: mine ? t : ahora(pm) };
      });
    }
    var uno = unSoloGrupo(d);
    if (uno) {
      var p = uno.lead;
      return [{ name: personZoho(d, p.name, p), delta: memberDelta(d), quien: p, first: p.first, full: p.name, propio: true,
                opciones: uno.opciones, miembros: uno.miembros.map(function (x) { return { quien: x, first: x.first, full: x.name }; }) }];
    }
    if (hijos && conCobertura(d).length) {
      return conCobertura(d).map(function (p) {
        return { name: personZoho(d, p.name, p), delta: "", quien: p, first: p.first, full: p.name, propio: true };
      });
    }
    if ((pideCobertura(d) && t && !t.cobertura) || fueraDelPlan(d)) {
      var lead = spouseInstead(d) || conCobertura(d)[0];
      if (lead) { return [{ name: personZoho(d, lead.name, lead), delta: memberDelta(d), quien: lead }]; }
    }
    return [{ name: zohoName(d), delta: memberDelta(d), quien: t }];
  }

  /* el código Q propio de una persona del hogar; New o Sin Code si así se escribe */
  function codigoDe(p) {
    var s = upper(p.codigoQ);
    if (s === "NEW") { return "New"; }
    if (/^SIN ?(CODE|C[OÓ]DIGO)?$/.test(s)) { return "Sin Code"; }
    s = s.replace(/^Q/, "").replace(/[^0-9A-Z]/g, "");
    return s ? "Q" + s : "";
  }

  /* Las líneas del reporte, con su código: el propio de la persona o, si no
     lo tiene, el del caso. Con los hijos solos el número del titular no es
     de ellos: sin el suyo sale QXXXX (o New / Sin Code si así está el caso).
     idx: el lugar de la persona en d.personas, o -1. */
  function reportLines(d) {
    var O = outcomeOf(d);
    if (!O.report || (d.line === "mc" && O.id === "sincambio")) { return []; }
    return reportPeople(d).map(function (r) {
      var q = r.quien, suyo = q && !q.titular ? codigoDe(q) : "";
      var code = suyo || (r.propio && d.codigoTipo !== "New" && d.codigoTipo !== "Sin Code" ? "QXXXX" : reportCode(d));
      /* opciones: las personas cuya casilla del código Q se ve para esta línea */
      var opciones = r.opciones || (q ? [q] : []);
      /* los miembros de la línea: quien la lleva con su código, los demás con el suyo */
      var miembros = (r.miembros || [r]).map(function (m, i) {
        var lleva = m.quien ? !!q && m.quien.idx === q.idx : (m === r || (!q && i === 0));
        return { full: m.full, first: m.first, code: lleva ? code : (m.quien ? codigoDe(m.quien) : "") };
      });
      return { code: code, name: r.name, delta: r.delta, compania: r.compania,
               idx: q ? q.idx : -1, first: r.first, full: r.full, propio: !!r.propio, porOrden: !!r.porOrden,
               opciones: opciones.map(function (p) { return p.idx; }),
               nombresOpciones: opciones.map(function (p) { return p.first; }),
               /* mientras no se sabe quién la lleva, el reporte se busca también por los demás */
               otros: opciones.filter(function (p) { return !q || p.idx !== q.idx; }).map(function (p) { return personZoho(d, p.name, p); }),
               miembros: miembros };
    });
  }

  /* --------------------------------------------------------------- nota -- */

  function cliente(d) { return d.genero === "a" ? "la cliente" : "el cliente"; }
  /* contracciones: "al cliente", "del cliente" */
  function alCliente(d) { return d.genero === "a" ? "a la cliente" : "al cliente"; }
  function delCliente(d) { return d.genero === "a" ? "de la cliente" : "del cliente"; }

  var MODO_CITA = { "presencial": "en cita presencial", "telefónica": "en cita telefónica", "Zoom": "en cita por Zoom", "en casa": "en cita en su casa" };

  /* Cómo empieza una nota de conversación: "Se conversa con la cliente (02:34)".
     Entre paréntesis va la hora exacta (la del primer documento); el task
     lleva la media hora en que cae (02:30). */
  function talk(d) {
    var t = U.parseTime(d.hora) ? " (" + U.to12h(d.hora) + ")" : "";
    if (d.canal === "Appointment") { return "Se atiende " + alCliente(d) + " " + (MODO_CITA[d.modalidad] || "en cita") + t; }
    if (d.canal === "Walk In") { return "Se atiende " + alCliente(d) + " en la oficina" + t; }
    return "Se conversa con " + cliente(d) + t;
  }

  function year(d) { return val(d.anio) ? " " + val(d.anio) : ""; }

  function header(d) {
    var O = outcomeOf(d), G = gestionOf(d);
    var carrier = carrierShort(d.line, d.compania);
    var con = carrier ? " con " + carrier : "";
    var y = year(d);

    if (d.line === "oc") {
      switch (O.id) {
        case "enviada": return ({ renovacion: "Se renueva", cambio: "Se actualiza" }[G.v] || "Se procesa") + " app OC" + y + con + ".";
        case "cancelada":
          return ({ renovacion: "Se cancela la renovación OC", cambio: "Se cancela la póliza OC" }[G.v] || "Se cancela app OC") + y + con +
                 " a solicitud " + delCliente(d) + ".";
        case "pendiente":
          /* con un plan elegido ya quiere aplicar; si no, solo cotiza */
          var sel = planesOf(d).some(function (p) { return p.sel; }) && !d.revisaPlanes;
          return talk(d) + ", nos indicó que desea " +
                 (sel ? { nueva: "aplicar", renovacion: "renovar", cambio: "actualizar su app" }[G.v] : "cotizar") + " con los siguientes datos:";
      }
    }
    if (d.line === "mc") {
      switch (O.id) {
        /* el canal abre la nota como en OC: "Se atiende al cliente en la oficina (hora), se procesa..." */
        case "enviada": return talk(d) + ", " + (G.v === "cambio" ? "se procesa cambio de plan de MC" + (carrier ? " a " + carrier : "") : "se procesa app de MC" + con) + ".";
        /* el plan cierra la línea, sin punto, como en el formato de la agencia */
        case "sincambio": return talk(d) + ", se revisan los beneficios de su plan para" + (y || " el próximo año") +
                                 " y decide mantenerse en su plan actual" + (val(d.plan) ? " - " + val(d.plan) : "");
      }
    }
    if (d.line === "supp") {
      var P = productOf(d), who = cubiertos(d);
      var what = (P.es ? " de " + P.es : "") + (carrier ? " de " + carrier : "") + (val(d.plan) ? ", plan " + val(d.plan) + "," : "");
      switch (O.id) {
        case "enviada":
          return (G.v === "renovacion" ? "Se renueva app" : "Se procesa app") + what + (who ? " para " + who : "") + ".";
        /* en la cotización se nombra a los miembros solo si hay más que el titular */
        case "cotizacion":
          var otros = conCobertura(d).some(function (p) { return !p.titular; });
          return talk(d) + ", desea cotizar " + P.sms + (otros ? " para " + who : "") + ".";
      }
    }
    return talk(d) + ".";
  }

  /* Solo Pago confirmado escribe en la nota. Pendiente de pago, Pago no
     verificado y Sin prima van solo en el nombre del task (NO PAYMENT,
     PAYMENT NOT VERIFIED, NO PREMIUM). */
  function paymentLine(d) {
    if (d.pagoEstado !== "PAYMENT") { return d.pagoEstado ? "" : val(d.pagoMetodo); }
    var monto = U.parseMoney(d.pagoMonto) || U.parseMoney(d.prima);
    var fecha = U.parseDate(d.pagoFecha) || U.parseDate(d.fecha) || U.today();
    return ["Realizado" + (monto ? " - " + monto : "") + (fecha ? " el " + fecha : ""),
            val(d.pagoMetodo), val(d.pagoConf) ? "Conf. " + val(d.pagoConf) : ""].filter(Boolean).join(" - ");
  }

  /* el NPN se anota con las iniciales del agente, como en los templates; un
     agente del documento que solo trae el número se anota con el número */
  function npnText(d) { return upper(d.agenteIni) || U.initials(d.agente) || val(d.npn); }

  function agentRows(d, add) {
    var O = outcomeOf(d);
    if (!has(O, "agente")) { return; }
    if (npnText(d)) { add("NPN", npnText(d)); }
    /* solo cuando no fue quien escribe la nota */
    add("Habló con el cliente", upper(d.talkerNombre));
    /* en Medicare y Suplementario la app la hace quien escribe la nota: no hay colaborador */
    if (d.line === "oc") { add("Colaborador", upper(d.colaboradorNombre)); }
  }

  /* ------------------------------------------------------------ cambios --
     Lo que quedó distinto de lo que llenaron los PDF. Cada persona guarda en
     `orig` los valores que puso un documento; `quitados` son las personas de
     un documento que se quitaron, `base` los datos de contacto leídos y
     `hogarPdf` dice si el hogar vino de un documento (entonces una persona
     agregada a mano es un cambio). La dirección, el teléfono, el email, el
     estatus y el DOB cuentan también cuando se llenan sin que un documento
     los trajera. */
  function estatusLabel(v, otro) {
    if (v === "otro") { return val(otro) || "Otro"; }
    for (var i = 0; i < C.ESTATUS.length; i++) { if (C.ESTATUS[i].v === v) { return C.ESTATUS[i].l; } }
    return "";
  }
  function antes(was) { return was ? " (antes " + was + ")" : ""; }
  function same(a, b) { return U.stripAccents(val(a)).toUpperCase() === U.stripAccents(val(b)).toUpperCase(); }
  function dateOrText(v) { return U.parseDate(v) || val(v); }

  /* el teléfono se compara por sus dígitos, sin el 1 del país:
     (305) 555-0199 es 305-555-0199 y +1 305 555 0199 */
  function phoneDigits(v) { return String(v || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, ""); }
  var CONTACTO = [
    { k: "direccion", label: "Dirección", eq: same },
    { k: "clienteTel", label: "Teléfono", eq: function (a, b) { return phoneDigits(a) === phoneDigits(b); } },
    { k: "clienteEmail", label: "Email", eq: same }
  ];

  function cambios(d) {
    var out = [], base = d.base || {};
    (Array.isArray(d.personas) ? d.personas : []).forEach(function (p) {
      var o = p.orig || {}, ch = [];
      var dob = dateOrText(p.dob), est = estatusLabel(p.estatus, p.estatusOtro);
      if (!p.titular && !p.orig && d.hogarPdf && val(p.nombre)) {
        out.push("- Se agrega a " + upper(p.nombre) + (val(p.parentesco) ? " (" + val(p.parentesco) + ")" : "") +
                 (dob ? ", DOB " + dob : "") + (est ? ", estatus " + est : ""));
        return;
      }
      if (!p.titular && "nombre" in o && !same(o.nombre, p.nombre)) { ch.push("nombre " + (upper(p.nombre) || "sin dato") + antes(upper(o.nombre))); }
      if ("parentesco" in o && !same(o.parentesco, p.parentesco)) { ch.push("parentesco " + (val(p.parentesco) || "sin dato") + antes(val(o.parentesco))); }
      if ("taxes" in o && !!o.taxes !== !!p.taxes) { ch.push(p.taxes ? "está en los taxes" : "no está en los taxes"); }
      if ("cobertura" in o && !!o.cobertura !== !!p.cobertura) { ch.push(p.cobertura ? "pide cobertura" : "no pide cobertura"); }
      if ("ingreso" in o && U.moneyNumber(o.ingreso) !== U.moneyNumber(p.ingreso)) {
        ch.push("ingreso anual " + (moneyShort(p.ingreso) || "sin dato") + antes(moneyShort(o.ingreso)));
      }
      var oEst = "estatus" in o ? estatusLabel(o.estatus, o.estatusOtro) : "";
      if (!same(est, oEst)) { ch.push("estatus " + (est || "sin dato") + antes(oEst)); }
      var oDob = "dob" in o ? dateOrText(o.dob) : "";
      if (!same(dob, oDob)) { ch.push("DOB " + (dob || "sin dato") + antes(oDob)); }
      if (ch.length) {
        var who = p.titular ? (first(d.nombres) || "Titular") : (first(p.nombre) || "Persona sin nombre");
        out.push("- " + who + ": " + ch.join(", "));
      }
    });
    (Array.isArray(d.quitados) ? d.quitados : []).forEach(function (n) { if (val(n)) { out.push("- Se quita a " + upper(n)); } });
    CONTACTO.forEach(function (c) {
      var now = val(d[c.k]), was = val(base[c.k]);
      if (!c.eq(now, was)) { out.push("- " + c.label + ": " + (now || "sin dato") + antes(was)); }
    });
    return out;
  }

  function cambiosBlock(d, raw) {
    var list = cambios(d);
    if (list.length) { raw("Cambios:"); list.forEach(function (x) { raw(x); }); }
  }

  /* Con los hijos solos la misma nota se pega en la cuenta de cada hijo:
     dice de quién es la cuenta y quiénes tienen la cobertura, con el nombre
     completo y el código Q de cada uno. Devuelve false en los demás casos. */
  function notaHijos(d, raw) {
    var hijos = reportLines(d).filter(function (r) { return r.propio; });
    if (!hijos.length) { return false; }
    var titular = U.titleCase(val(d.nombres) + " " + val(d.apellidos));
    if (titular) { raw("Titular de la cuenta: " + titular + " (sin cobertura)."); }
    /* un grupo de varios es una línea, pero se nombra a todos sus miembros */
    var miembros = [].concat.apply([], hijos.map(function (r) {
      return r.miembros.map(function (m) { return U.titleCase(m.full) + (m.code ? " " + m.code : ""); });
    }));
    raw((esCancelacion(d) ? "Miembros en la cancelación: " : "Miembros con cobertura: ") + miembros.length + " (" +
        miembros.join(", ") + ").");
    return true;
  }

  function bodyOC(d, add, raw) {
    var O = outcomeOf(d);
    var tax = enTaxes(d), cov = conCobertura(d), inc = ingresoHogar(d);

    if (O.id === "cancelada") {
      add("Motivo", d.motivoCancel === "Otro" ? val(d.motivoOtro) || "Otro" : d.motivoCancel);
      /* si el titular no está en ningún plan, se nombra aunque sea uno solo */
      if (!notaHijos(d, raw) && (cov.length > 1 || (cov.length && fueraDelPlan(d)))) {
        raw("Miembros en la cancelación: " + cov.length + names(cov) + ".");
      }
      if (npnText(d)) { add("NPN", npnText(d)); }
      return;
    }

    if (O.id === "pendiente") {
      var portal = { "HealthSherpa": "HEALTHSHERPA", "Portal de la compañía": "PORTAL DE LA COMPAÑÍA" }[d.plataforma] || "MARKETPLACE";
      raw("PROCESAR POR EL PORTAL: " + portal + ".");
      if (inc !== null) { raw("Income: " + moneyShort(inc) + "."); }
      if (tax.length) { raw("En taxes: " + tax.length + names(tax) + "."); }
      if (cov.length) { raw("Solicitan cobertura: " + cov.length + names(cov) + "."); }
      if (referidos(d)) { raw(referidos(d)); }
      cambiosBlock(d, raw);
      if (d.periodo === "SEP") { add("Enrollment Period", "SEP" + (val(d.motivoSep) ? " - " + val(d.motivoSep) : "")); }
      var plans = planesOf(d);
      if (plans.length) {
        raw(plans.length === 1 ? "Se explica y da detalles del plan cotizado:" : "Se explica y da detalles de los planes cotizados:");
        plans.forEach(function (p) {
          var prima = moneyShort(p.prima);
          raw("Compañía_Plan: " + [carrierShort("oc", p.compania), val(p.plan)].filter(Boolean).join("_") +
              (prima ? " - " + prima : "") + (p.sel ? " (SELECCIONADO)" : ""));
        });
      }
      add("Inicia cobertura", U.parseDate(d.efectiva));
      agentRows(d, add);
      return;
    }

    /* App enviada, como el template OBAMACARE APP */
    var ref = referidos(d);
    if (inc !== null || tax.length || cov.length || ref) {
      var s = "";
      if (inc !== null) {
        var earners = tax.filter(function (p) { return p.ingreso && cuentaIngreso(d, p); });
        s += "Sus ingresos anuales son " + moneyShort(inc) +
             (earners.length > 1 ? " (" + earners.map(function (p) { return p.first + " " + moneyShort(p.ingreso); }).join(", ") + ")" : "") + ". ";
      }
      if (tax.length) { s += (tax.length === 1 ? "Es " : "Son ") + tax.length + " en los taxes" + names(tax) + (cov.length ? " y " : "."); }
      if (cov.length) { s += cov.length + " pidiendo cobertura" + names(cov) + "."; }
      if (ref) { s = s.trim() + " " + ref; }
      raw(s.trim());
    }
    notaHijos(d, raw);
    cambiosBlock(d, raw);
    var idLine = [val(d.appId) ? "ID#: " + val(d.appId) : "", val(d.estado) ? "Status: " + val(d.estado) : ""].filter(Boolean).join("   ");
    raw(idLine);
    var gs = gruposOf(d);
    if (gs.length) {
      raw("El MKPL separa la aplicación en " + gs.length + " grupos de cobertura: " +
          gs.map(function (g) { return groupLabel(g); }).join("; ") + ".");
    }
    add(distinctPlans(d).length > 1 ? "Se inscribe en planes" : "Se inscribe en plan", planText(d));
    add("Inicia cobertura", U.parseDate(d.efectiva));
    var prima = U.parseMoney(d.prima);
    add("Premium", prima ? prima + primaGrupos(d) : "");
    add("Enrollment Period", d.periodo === "SEP" ? "SEP" + (val(d.motivoSep) ? " - " + val(d.motivoSep) : "") : d.periodo);
    agentRows(d, add);
    var docs = docsOf(d);
    if (docs.length) {
      raw("MKPL pide docs:");
      docs.forEach(function (x) {
        var who = val(x.persona) ? " (" + first(x.persona) + ")" : "";
        var due = U.parseDate(x.fecha) ? " - fecha límite " + U.parseDate(x.fecha) : "";
        raw("- " + docCat(x.cat).label + who + due + " - " + (x.enviado ? "Enviado" + (val(x.doc) ? ": " + val(x.doc) : "") : "Pendiente"));
      });
    } else if (d.net && d.net.eligibility) {
      raw("MKPL no pide docs.");
    }
    var acct = d.cuentaMkpl === "no" ? "No hay cuenta MKPL creada. " : (d.cuentaMkpl === "si" ? "Tiene cuenta MKPL creada. " : "");
    var how = { "HealthSherpa": "La app se hizo con HealthSherpa.", "MKPL": "La app se hizo en el MKPL.",
                "Portal de la compañía": "La app se hizo en el portal de la compañía." }[d.plataforma] || "";
    if (acct || how) { raw((acct + how).trim()); }
    add("Pago", paymentLine(d));
    if (d.pagoEstado === "PAYMENT") { add("AutoPay", d.autopay); }
  }

  /* Medicare: App enviada como el template MEDICARE. En Sin cambios el plan
     ya va en la primera línea y no lleva más datos. */
  function bodyMC(d, add) {
    if (outcomeOf(d).id === "sincambio") { return; }
    add("Name", zohoName(d));
    add("MC #", upper(d.mbi));
    add("PART A", U.parseDate(d.parteA) || d.parteA);
    add("PART B", U.parseDate(d.parteB) || d.parteB);
    /* el contrato (H-PBP) va dentro del nombre del plan */
    add("Plan", d.plan);
    add("App ID", d.confirmacion);
    if (val(d.periodoMC)) {
      add("Election Period", val(d.periodoMC) + (d.periodoMC === "SEP" && val(d.motivoSepMC) ? " (" + val(d.motivoSepMC) + ")" : ""));
    }
    add("Fecha de efectividad", U.parseDate(d.efectiva) || d.efectiva);
    add("Medicaid ID", d.medicaid);
    if (d.gestion === "cambio") { add("Plan anterior", d.anterior); }
    add("PCP", val(d.pcp) ? val(d.pcp) + (val(d.pcpId) ? " (ID " + val(d.pcpId) + ")" : "") : "");
    add("Afección crónica", d.afeccion);
    /* la mayoría de los planes no tienen prima: sin el interruptor es $0.00 */
    add("Premium", d.tienePrima ? U.parseMoney(d.prima) : "$0.00");
    /* la app enviada ya supone el SOA firmado */
    add("SOA firmado", U.parseDate(d.soaFecha));
    agentRows(d, add);
  }

  function bodySupp(d, add, raw) {
    bodySuppPolicy(d, add, raw);
    /* la cotización no lleva agente, igual que en bodySuppMulti */
    if (outcomeOf(d).id !== "cotizacion") { agentRows(d, add); }
  }
  /* lo de una póliza: el plan cotizado, o la póliza y su pago */
  function bodySuppPolicy(d, add, raw) {
    var O = outcomeOf(d);
    if (O.id === "cotizacion") {
      var row = cotizadoRow(d);
      if (row) {
        raw("Se explica y da detalles del plan cotizado:");
        raw(row);
      }
      add("Fecha efectiva estimada", U.parseDate(d.efectiva) || d.efectiva);
      return;
    }
    if (has(O, "plan")) {
      add("Effective Date", U.parseDate(d.efectiva) || d.efectiva);
      add("Monthly Premium", U.parseMoney(d.prima));
      add("Policy #", d.poliza);
      add("Periodo", d.plazo);
      add("Beneficiario", d.beneficiario);
    }
    if (has(O, "pago")) { add("Pago", paymentLine(d)); if (d.pagoEstado === "PAYMENT") { add("AutoPay", d.autopay); } }
  }
  /* "Compañía_Plan: Cigna_Dental Plus - $30.00", o nada sin compañía ni plan */
  function cotizadoRow(d) {
    var carrier = carrierShort("supp", d.compania), prima = U.parseMoney(d.prima);
    if (!carrier && !val(d.plan)) { return ""; }
    return "Compañía_Plan: " + [carrier, val(d.plan)].filter(Boolean).join("_") + (prima ? " - " + prima : "");
  }

  /* ------------------------------------- varias pólizas de Suplementario --
     d.polizas: cada póliza llena, como si fuera sola (lo del caso es de d).
     La nota abre con la primera; cada una sigue con su encabezado y sus
     datos, y el agente, los documentos y el botón rojo van una vez. */
  function headerSuppMulti(d) {
    var vs = d.polizas;
    if (outcomeOf(d).id !== "cotizacion") { return header(vs[0]); }
    /* cada producto con quienes cubre, si no es solo el titular; dos
       dentales iguales se dicen una vez */
    var frases = vs.map(function (v) {
      var otros = conCobertura(v).some(function (p) { return !p.titular; });
      return productOf(v).sms + (otros ? " para " + cubiertos(v) : "");
    });
    return talk(d) + ", desea cotizar " + lista(frases.filter(function (x, i) { return frases.indexOf(x) === i; })) + ".";
  }
  function bodySuppMulti(d, add, raw) {
    var vs = d.polizas;
    if (outcomeOf(d).id === "cotizacion") {
      var rows = vs.map(cotizadoRow).filter(Boolean);
      if (rows.length) {
        raw(rows.length > 1 ? "Se explica y da detalles de los planes cotizados:" : "Se explica y da detalles del plan cotizado:");
        rows.forEach(raw);
      }
      /* la misma fecha, una vez; distintas, cada una con su póliza */
      var fechas = vs.map(function (v) { return U.parseDate(v.efectiva) || val(v.efectiva); });
      var igual = fechas.every(function (f) { return f && f === fechas[0]; });
      add("Fecha efectiva estimada", igual ? fechas[0] : vs.map(function (v, i) {
        return fechas[i] ? fechas[i] + " (" + policyLabel(v, vs) + ")" : "";
      }).filter(Boolean).join(", "));
      return;
    }
    vs.forEach(function (v, i) {
      if (i) { raw(header(v)); }
      bodySuppPolicy(v, add, raw);
    });
    agentRows(d, add);
  }

  /* Varias pólizas de Suplementario: las filas de cada una, con su clave y
     su nombre ("Aplicación (Hospital GR)"); view es la póliza. Una póliza
     que no es la primera usa sus claves (appsummary:p2). */
  function networkOf(d) {
    if (d.polizas) {
      return [].concat.apply([], d.polizas.map(function (v) {
        var tag = " (" + policyLabel(v, d.polizas) + ")";
        return networkOf(v).map(function (n) { return Object.assign({}, n, { label: n.label + tag, view: v }); });
      }));
    }
    var out = networkRows(d), sfx = d.netSuffix || "";
    return sfx ? out.map(function (n) { return Object.assign({}, n, { k: n.k + sfx }); }) : out;
  }
  /* Una cancelación de Obamacare guarda My Plans & Programs como CANCELLED o
     como TERMINATED, según lo que se eligió (CANCELLED si no se eligió). */
  function networkRows(d) {
    var O = outcomeOf(d), tipo = d.tipoCancel || "cancelled", out = [];
    /* si revisará los planes el consent no se envía: no hay nada que guardar */
    if (d.line === "oc" && O.id === "pendiente" && d.revisaPlanes) { return out; }
    (O.network || lineOf(d).network).forEach(function (n) {
      if (n.tipoCancel && n.tipoCancel !== tipo) { return; }
      if (!n.perDoc) { out.push(n); return; }
      docsOf(d).filter(function (x) { return x.enviado; }).forEach(function (x) {
        var c = docCat(x.cat), who = docTag(d, x);
        out.push({ k: docKey(x), label: n.label + ": " + c.label + (who ? " (" + who + ")" : ""), date: n.date,
                   file: n.file.replace("{doc}", (who ? who + "_" : "") + (c.file || c.label)) });
      });
    });
    return out;
  }

  /* Docs Submitted: cada documento enviado es una fila del Network, con
     clave propia por tipo y persona. */
  function docKey(x) { return "docsub:" + x.cat + ":" + upper(x.persona).replace(/[^A-Z0-9ÁÉÍÓÚÑÜ]+/g, "-"); }

  /* Un documento es del titular si se marcó como suyo (titular: lo leyó así
     o se eligió a él en Persona; sigue siéndolo aunque luego se corrija el
     nombre), si no dice de quién es, o si trae su nombre completo o solo su
     nombre de pila ("ROSA"), sin mirar acentos. */
  function docTitular(d, x) {
    if (x.titular) { return true; }
    var plain = function (v) { return U.stripAccents(upper(v)); };
    var p = plain(x.persona), no = plain(d.nombres);
    return !p || p === plain(val(d.nombres) + " " + val(d.apellidos)) || (p.indexOf(" ") < 0 && p === no.split(" ")[0]);
  }
  /* El nombre de pila que lleva un documento en Docs Submitted: ninguno si
     es de quien da el nombre a los archivos. Con el cónyuge en lugar del
     titular que no aplica, el del titular sí lo lleva ("_Tomas_Income") y
     el del cónyuge, o sin persona, no. */
  function docTag(d, x) {
    var sp = quienNombra(d);
    if (!sp) { return docTitular(d, x) ? "" : first(x.persona); }
    if (!val(x.persona) && !x.titular) { return ""; }
    if (docTitular(d, x)) { return first(d.nombres); }
    return samePerson(x.persona, sp.name) ? "" : first(x.persona);
  }

  /* ------------------------------------------------- adjuntos del email --
     Copiar adjuntos copia los nombres de archivo del Network entre comillas,
     para pegarlos en el cuadro «Nombre de archivo» de Windows. Solo My Plans
     & Programs, Eligibility, Docs Submitted y el pago, y solo los marcados
     (guardados); nunca el App Summary, el Consent ni la Hoja de cambios. */
  var ATTACH_KINDS = { plans: true, eligibility: true, docsub: true, payment: true };
  function attachmentFiles(d) {
    if (d.line !== "oc" || outcomeOf(d).id !== "enviada") { return []; }
    var names = {};
    buildFileNames(d).forEach(function (f) { names[f.k] = f.name; });
    return networkOf(d).filter(function (n) { return ATTACH_KINDS[kindOf(n.k)] && d.net && d.net[n.k] && names[n.k]; })
      .map(function (n) { return { k: n.k, label: n.label, name: names[n.k] + ".pdf" }; });
  }
  function quotedNames(list) { return list.map(function (n) { return "\"" + n + "\""; }).join(" "); }

  /* Línea de pobreza del año anterior al del plan (la que usa el Mercado),
     con la tabla de Alaska o Hawaii si la dirección es de ahí. */
  function fplFor(size, planYear, state) {
    var years = Object.keys(C.FPL).map(Number).sort(function (a, b) { return a - b; });
    var y = years.filter(function (x) { return x <= planYear - 1; }).pop() || years[0];
    var row = C.FPL[y][state] || C.FPL[y].base;
    return row[0] + row[1] * (Math.max(1, size) - 1);
  }
  function addressState(d) {
    var m = upper(d.direccion).match(/\b([A-Z]{2})\s+\d{5}(?:-\d{4})?\b/);
    return m ? m[1] : "";
  }
  function planYearOf(d) {
    if (/^\d{4}$/.test(val(d.anio))) { return +val(d.anio); }
    var ef = U.parseDate(d.efectiva);
    return ef ? +ef.split("/")[2] : new Date().getFullYear();
  }
  function isSilver(plan) { return /\b(silver|plata)\b/i.test(val(plan)); }
  /* Nivel de costos compartidos que se sugiere para el Summary of Benefits:
     solo en un plan Plata, por el ingreso de los que van en los taxes frente
     a la línea de pobreza (150% o menos -06, hasta 200% -05, hasta 250% -04).
     Vacío si falta el ingreso: el agente elige. */
  function csrSuggest(d) {
    if (!isSilver(d.plan)) { return "01"; }
    var inc = ingresoHogar(d), size = enTaxes(d).length;
    if (inc === null || !size) { return ""; }
    var pct = inc / fplFor(size, planYearOf(d), addressState(d)) * 100;
    return pct <= 150 ? "06" : pct <= 200 ? "05" : pct <= 250 ? "04" : "01";
  }
  /* El Plan ID (HIOS) del caso, con el nivel si el documento lo traía */
  function planHios(d) {
    var m = upper(d.planId).replace(/\s+/g, "").match(/^(\d{5}[A-Z]{2}\d{7})(?:-?(\d{2}))?$/);
    return m ? { id: m[1], variant: m[2] || "" } : null;
  }
  /* Los Plan ID que trae el texto de un Summary of Benefits, arriba de la
     primera página: "SBC-49004FL0010031-05-2027" (con el nivel y el año). */
  function sobIdsIn(text) {
    var out = [], re = /\b\d{5}[A-Z]{2}\d{7}(?:-\d{2})?(?:-20\d{2})?/g, m;
    while ((m = re.exec(String(text || ""))) !== null) { if (out.indexOf(m[0]) < 0) { out.push(m[0]); } }
    return out;
  }
  function yearIn(s) { return (String(s || "").match(/(?:^|\D)(20\d{2})(?!\d)/) || [])[1] || ""; }
  function plainName(s) { return U.stripAccents(String(s || "")).toUpperCase().replace(/\.PDF$/, "").replace(/[^A-Z0-9]+/g, " ").trim(); }
  /* Los archivos de la carpeta de Summary of Benefits que son del plan. Cada
     archivo es { name, path, ids }: su nombre, la subcarpeta y los Plan ID
     leídos dentro. Se busca el HIOS ID del caso en el nombre o en lo leído,
     no el nombre del plan: una misma Plata tiene un SoB por nivel
     (SBC-49004FL0010031-05-2027, -06-2027) aunque se llame igual. El año sale
     del Plan ID, del nombre o de la subcarpeta ("Ambetter/2027"); si hay del
     año del plan, solo esos. Si ninguno trae el Plan ID, los que se llaman
     como el plan, marcados como «por nombre» (sin nivel). */
  function sobMatches(items, d) {
    var p = planHios(d);
    if (!p) { return []; }
    var re = new RegExp(p.id + "(?:[-_ ]?(\\d{2}))?(?!\\d)", "i");
    var files = (items || []).map(function (it) { return typeof it === "string" ? { name: it, path: "", ids: [] } : it; });
    var all = files.map(function (it) {
      var m = null, src = "";
      [it.name].concat(it.ids || []).some(function (s) { src = s; m = re.exec(s); return !!m; });
      if (!m) { return null; }
      var rest = src.slice(0, m.index) + " " + src.slice(m.index + m[0].length);
      return { variant: m[1] || "", year: yearIn(rest) || yearIn(it.name) || yearIn(it.path), it: it };
    }).filter(Boolean);
    if (!all.length && val(d.plan)) {
      /* el nombre del plan, o su código al final ("myBlue Bronze (HSA) 2129"
         en FB/2027/HMO/2129.pdf); una palabra sin números no es un código */
      var code = val(d.plan).split(/\s+/).pop().replace(/[()]/g, ""), byCode = /\d/.test(code) ? plainName(code) : "";
      all = files.filter(function (it) { var n = plainName(it.name); return n === plainName(d.plan) || (byCode && n === byCode); })
        .map(function (it) {
          /* el código ("27M07-01C") es ese plan, nivel incluido; el nombre solo
             ("Clarity Silver") puede ser de cualquier nivel */
          return { variant: "", year: yearIn(it.name) || yearIn(it.path), byName: true, byCode: !!byCode && plainName(it.name) === byCode, it: it };
        });
    }
    var year = String(planYearOf(d));
    if (all.some(function (x) { return x.year === year; })) { all = all.filter(function (x) { return !x.year || x.year === year; }); }
    if (p.variant && all.some(function (x) { return x.variant === p.variant; })) { all = all.filter(function (x) { return x.variant === p.variant; }); }
    return all.map(function (x) {
      var path = x.it.path || "";
      return { key: (path ? path + "/" : "") + x.it.name, name: x.it.name, path: path, variant: x.variant, year: x.year, byName: !!x.byName, byCode: !!x.byCode,
               label: x.byCode ? "Por el código del plan" : x.byName ? "Por el nombre del plan" : C.CSR_VARIANTS[x.variant] || (x.variant ? "-" + x.variant : "Sin nivel") };
    }).sort(function (a, b) { return a.variant === b.variant ? (a.key < b.key ? -1 : 1) : (a.variant < b.variant ? -1 : 1); });
  }
  /* El archivo que se propone (su key): el nivel que traía el documento, si
     no el sugerido; con uno solo, ese, salvo una Plata hallada solo por el
     nombre, que puede ser de otro nivel. */
  function sobPick(matches, d) {
    if (matches.length === 1) { return matches[0].byName && !matches[0].byCode && isSilver(d.plan) ? "" : matches[0].key; }
    var p = planHios(d), want = (p && p.variant) || csrSuggest(d);
    var hit = want && matches.filter(function (x) { return x.variant === want; })[0];
    return hit ? hit.key : "";
  }

  /* --------------------------------------------- documentos leídos (app) */

  function sameName(a, b) { return U.stripAccents(val(a)).toUpperCase() === U.stripAccents(val(b)).toUpperCase(); }
  /* El nombre de una persona del hogar como lo muestra la lista; el titular
     sin nombre queda vacío. */
  function personaLabel(f, p) { return p.titular ? upper(val(f.nombres) + " " + val(f.apellidos)) : upper(p.nombre); }

  /* La persona del hogar con ese nombre; con solo el nombre de pila
     ("YANET"), la única cuyo nombre empieza así; si no, la única que el aviso
     de elegibilidad escribe así (avisoFits). */
  function findPersona(f, name) {
    var list = f.personas || [];
    var ps = list.filter(function (p) { return sameName(personaLabel(f, p), name); });
    if (!ps.length && val(name).indexOf(" ") < 0) {
      ps = list.filter(function (p) { return sameName(personaLabel(f, p).split(" ")[0], name); });
    }
    if (!ps.length) { ps = list.filter(function (p) { return avisoFits(f, p, name); }); }
    return ps.length === 1 ? ps[0] : null;
  }

  /* La tabla del aviso de elegibilidad escribe los nombres de pila cortados
     a 11 letras ("MARIA JOSEF" por Maria Josefa, "VALERIA DE" por Valeria De La Paz) y debajo
     el apellido entero o su inicial, que no se lee ("PAOLA SOTO", "LUCIA
     MARIA"). Una persona se escribe así si el aviso empieza con sus nombres
     de pila, enteros o cortados en la letra 11, y lo que sigue son sus
     primeros apellidos, enteros. Del titular se sabe dónde empiezan sus
     apellidos; de los demás se prueba cada corte de su nombre. Una palabra
     entera no es el corte de otra más larga: "MARIA JOSE" no es MARIA JOSEFA,
     que el aviso escribe "MARIA JOSEF". */
  var AVISO_CORTE = 11;
  function avisoFits(f, p, name) {
    var w = words(name);
    if (!w.length) { return false; }
    var splits = p.titular ? [[words(f.nombres), words(f.apellidos)]] : [];
    if (!p.titular) {
      var x = words(p.nombre);
      for (var t = 1; t <= x.length; t++) { splits.push([x.slice(0, t), x.slice(t)]); }
    }
    return splits.some(function (sp) {
      var pila = sp[0].join(" "), cortado = pila.length > AVISO_CORTE ? pila.slice(0, AVISO_CORTE).trim() : pila;
      if (!pila) { return false; }
      for (var s = 1; s <= w.length; s++) {
        var given = w.slice(0, s).join(" "), rest = w.slice(s);
        if ((given === pila || given === cortado) && rest.length <= sp[1].length &&
            rest.every(function (r, i) { return r === sp[1][i]; })) { return true; }
      }
      return false;
    });
  }

  /* Documentos pedidos o enviados (carta de elegibilidad, Docs Submitted)
     que entran a la lista f.docs. Uno enviado marca como enviado al que ya
     estaba pedido; `sent` recibe los que se enviaron. Devuelve cuántos datos
     nuevos hubo. Sin el nombre del titular su documento queda sin persona
     (es del titular), no "Sin nombre: escríbelo arriba". */
  /* De qué documento salió una fila (un documento pedido, un plan cotizado):
     si el agente la borra, queda en `descartados` y ningún documento la
     vuelve a agregar. */
  function rowSource(kind, key) { return kind + ":" + U.stripAccents(val(key)).toUpperCase().replace(/[^A-Z0-9$|]+/g, ""); }
  function discarded(f, src) { return (f.descartados || []).indexOf(src) >= 0; }
  function discardRow(f, row) {
    if (!row || !row.src) { return; }
    f.descartados = f.descartados || [];
    var srcs = [row.src];
    /* un documento pedido es de un documento y de una persona: no vuelve ni
       con el nombre del documento ni con el de la persona del hogar */
    if (row.src.indexOf("doc:") === 0 && val(row.persona)) { srcs.push(rowSource("doc", row.cat + "|" + row.persona)); }
    srcs.forEach(function (s) { if (f.descartados.indexOf(s) < 0) { f.descartados.push(s); } });
  }

  /* `files`: los archivos leídos; la casilla y el archivo de Docs Submitted
     siguen a la fila del titular cuando por fin recibe su nombre. */
  function mergeDocs(f, list, sent, files) {
    var added = 0, tit = (f.personas || [])[0], titName = tit && val(val(f.nombres) + val(f.apellidos)) ? personaLabel(f, tit) : "";
    list.forEach(function (x) {
      var persona = "", isTit = !!x.titular || !x.persona;
      if (x.titular) { persona = titName; }
      else if (x.persona) {
        var match = findPersona(f, x.persona);
        persona = match ? personaLabel(f, match) : upper(x.persona);
        isTit = match === tit;
      }
      persona = persona || titName;
      /* el nombre como lo escribe el documento ("LUCIA MARIA"): la fila sigue
         siendo de ese documento aunque pase a una persona del hogar */
      var raw = !x.titular && x.persona ? upper(x.persona) : "";
      /* dos filas del titular son la misma aunque una se leyó antes de saber
         su nombre ("Upload documents" antes que la carta) */
      var dup = f.docs.filter(function (y) {
        return y.cat === x.cat && (sameName(y.persona, persona) || (raw && y.from && sameName(y.from, raw)) || (isTit && y.titular));
      })[0];
      if (dup) {
        if (isTit && persona && !val(dup.persona)) {
          var keyBefore = docKey(dup);
          dup.persona = persona;
          moveDocKey(f, files, keyBefore, docKey(dup));
          added++;
        }
        if (x.fecha && !dup.fecha) { dup.fecha = x.fecha; added++; }
        if (x.enviado && !dup.enviado) { dup.enviado = true; dup.doc = dup.doc || x.doc || ""; added++; }
        if (isTit) { dup.titular = true; }
        if (x.enviado) { sent.push(dup); }
        return;
      }
      /* la fila que el agente borró o cambió (otro tipo, otra persona) no
         vuelve cuando los documentos se usan de nuevo */
      var src = rowSource("doc", x.cat + "|" + (raw || persona)), mine = rowSource("doc", x.cat + "|" + persona);
      /* ni con el nombre de la persona del hogar (así las guardaban antes) */
      if (discarded(f, src) || discarded(f, mine) || f.docs.some(function (y) { return y.src === src || y.src === mine; })) { return; }
      /* titular: el documento es del titular aunque luego se corrija su nombre */
      var item = { cat: x.cat, persona: persona, fecha: x.fecha || "", enviado: !!x.enviado, doc: x.doc || "", auto: true, titular: isTit, src: src };
      if (raw) { item.from = raw; }
      f.docs.push(item);
      if (x.enviado) { sent.push(item); }
      added++;
    });
    return added;
  }

  /* Un documento pedido antes de que llegara el hogar (el aviso leído antes
     del App Summary) quedó con el nombre del documento. Cuando esa persona ya
     está en el hogar, la fila pasa a ser suya, con su casilla y su archivo de
     Docs Submitted; si esa persona ya tenía la misma fila (un Docs Submitted
     leído antes), las dos son una. Solo las filas que siguen con el nombre
     del documento (el agente no eligió a otra persona), aunque el agente las
     haya revisado o marcado como enviadas. La fila de alguien que el agente
     borró se va. Devuelve cuántas filas cambiaron. */
  function relinkDocs(f, files) {
    var n = 0, tit = (f.personas || [])[0], gone = [];
    (f.docs || []).forEach(function (row) {
      if (gone.indexOf(row) >= 0 || row.titular || !val(row.persona)) { return; }
      if (row.from ? !sameName(row.persona, row.from) : !row.auto) { return; }
      var m = findPersona(f, row.persona), label = m ? personaLabel(f, m) : "";
      if (!m || !val(label) || sameName(label, row.persona)) { return; }
      var isTit = m === tit;
      n++;
      if (discarded(f, rowSource("doc", row.cat + "|" + label))) { gone.push(row); return; }
      var keyBefore = docKey(row);
      var same = f.docs.filter(function (y) {
        return y !== row && gone.indexOf(y) < 0 && y.cat === row.cat && (sameName(y.persona, label) || (isTit && y.titular));
      })[0];
      if (same) {
        if (row.fecha && !same.fecha) { same.fecha = row.fecha; }
        if (row.enviado && !same.enviado) { same.enviado = true; same.doc = same.doc || row.doc || ""; }
        if (!val(same.persona)) { var sameBefore = docKey(same); same.persona = label; moveDocKey(f, files, sameBefore, docKey(same)); }
        moveDocKey(f, files, keyBefore, docKey(same));
        gone.push(row);
        return;
      }
      row.persona = label;
      if (isTit) { row.titular = true; }
      moveDocKey(f, files, keyBefore, docKey(row));
    });
    if (gone.length) { f.docs = f.docs.filter(function (y) { return gone.indexOf(y) < 0; }); }
    return n;
  }

  /* La misma persona escrita de dos maneras: "BEATRIZ MARIA DIAZ" en Zoho y
     "BEATRIZ DIAZ" en el documento (mismo primer nombre y mismo último
     apellido), o solo el nombre de pila ("DIEGO"). */
  function words(s) { return U.stripAccents(val(s)).toUpperCase().split(/\s+/).filter(Boolean); }
  /* JR, SR, II, III: el padre y el hijo se llaman igual y solo los separa eso */
  var SUFFIX = /^(JR|SR|II|III|IV)\.?$/;
  function suffixOf(w) { var s = w.length > 2 ? w[w.length - 1].replace(/\.$/, "") : ""; return SUFFIX.test(s) ? s : ""; }
  function samePerson(a, b) {
    var x = words(a), y = words(b);
    if (!x.length || !y.length || x[0] !== y[0]) { return false; }
    if (x.length === 1 || y.length === 1) { return true; }
    return suffixOf(x) === suffixOf(y) && x[x.length - 1] === y[y.length - 1];
  }
  /* La persona del hogar que es la del documento: el titular si el nombre
     es el suyo; si no, quien tiene ese nombre, o el único con ese primer
     nombre (el agente pudo corregir el apellido). */
  function findMember(f, name, titular) {
    var list = f.personas || [], tit = list.filter(function (p) { return p.titular; })[0];
    if (titular) { return tit || null; }
    var titName = tit ? personaLabel(f, tit) : "";
    if (titName && samePerson(titName, name)) { return tit; }
    var others = list.filter(function (p) { return !p.titular; });
    var ps = others.filter(function (p) { return sameName(p.nombre, name); });
    if (!ps.length) { ps = others.filter(function (p) { return samePerson(p.nombre, name); }); }
    /* solo el primer nombre (el agente pudo corregir el apellido), pero no
       el padre por el hijo: con apellidos, el JR tiene que coincidir */
    if (!ps.length) {
      ps = others.filter(function (p) {
        var x = words(p.nombre), y = words(name);
        return x[0] === y[0] && (x.length < 2 || y.length < 2 || suffixOf(x) === suffixOf(y));
      });
    }
    return ps.length === 1 ? ps[0] : null;
  }
  function removedByAgent(f, name) { return (f.quitados || []).some(function (q) { return sameName(q, name) || samePerson(q, name); }); }

  /* Lo que el documento dice de quien ya está en la lista: su nombre (si
     trae nombre y apellido) y que está en los taxes y pide cobertura. */
  function confirmMember(p, name) {
    p.orig = p.orig || {};
    /* entró solo con el nombre de pila (la carta de elegibilidad): toma el
       nombre completo, si nadie lo cambió a mano */
    if (p.pila && !p.titular && words(name).length > 1 && words(name)[0] === words(p.nombre)[0] && same(p.nombre, p.orig.nombre)) {
      p.nombre = upper(name); p.orig.nombre = p.nombre; delete p.pila;
    }
    if (!p.titular && !("nombre" in p.orig) && words(name).length > 1 && words(p.nombre).length > 1) { p.orig.nombre = upper(name); }
    if (!("taxes" in p.orig)) { p.orig.taxes = true; p.orig.cobertura = true; }
  }

  /* Nombres de los miembros de un documento (My Plans & Programs, una
     aplicación): quien ya está se confirma; quien falta se agrega con taxes
     y cobertura, salvo que el agente lo haya quitado. El primero es el
     titular cuando todavía no hay nombre en Zoho, salvo que el titular de la
     cuenta no sea ninguno de ellos (fuera: no aplica). */
  /* titular: el miembro que es el titular (titularMiembro) cuando el caso
     todavía no tiene su nombre: se confirma el titular con él, no entra como
     otra persona, y los demás entran todos (también el primero) */
  function mergeMembers(f, names, fuera, titular) {
    var added = 0, tit = (f.personas || []).filter(function (p) { return p.titular; })[0];
    var porNombre = !!(titular && tit && words(personaLabel(f, tit)).length < 2);
    f.personas = f.personas || [];
    if (names.length) { f.hogarPdf = true; }
    names.forEach(function (n, idx) {
      if (porNombre && words(n).join(" ") === words(titular).join(" ")) { confirmMember(tit, n); return; }
      var found = findMember(f, n);
      if (found) { confirmMember(found, n); return; }
      if (idx === 0 && !val(f.nombres) && !fuera && !porNombre) { return; }
      if (removedByAgent(f, n)) { return; }
      var nombre = upper(n);
      f.personas.push({ nombre: nombre, parentesco: "", taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "", auto: true,
                        orig: { nombre: nombre, taxes: true, cobertura: true } });
      added++;
    });
    return added;
  }

  /* El titular del caso es uno de los miembros de un plan de My Plans &
     Programs aunque el nombre de arriba de la página (cuenta) no sea el de
     pila de ninguno: puede ser un apellido de la familia ("Ruiz     Menu").
     Solo con el nombre completo del titular escrito igual que el miembro
     (como lo trae el App Summary o la carta de elegibilidad), y si el nombre
     de arriba no empieza como el del titular: entonces es su nombre de pila
     y el miembro es un hijo que se llama casi igual ("Jose Miguel" con Jose
     Perez). Si otra persona del hogar se llama igual, no se sabe quién es. */
  /* otros: los titulares de los otros documentos usados del caso ({ nombre,
     personas: los nombres de su hogar }). Valen cuando el caso todavía no
     tiene el nombre completo del titular (My Plans soltado primero, al
     volver a usar los documentos): uno solo de los miembros, y que ese
     documento no traiga a otra persona con el mismo nombre (un hijo). */
  /* Devuelve el miembro que es el titular, como lo escribe la página, o "". */
  function titularMiembro(f, names, cuenta, otros) {
    var list = f.personas || [], tit = list.filter(function (p) { return p.titular; })[0];
    var name = tit ? words(personaLabel(f, tit)) : [], head = words(cuenta);
    function keyOf(s) { return words(s).join(" "); }
    var keys = (names || []).map(keyOf);
    if (name.length < 2) {
      /* todos los documentos tienen que ser del mismo titular: con el App
         Summary propio del cónyuge o de un hijo (miembros) y el del titular
         (fuera del plan), no se sabe cuál es */
      var all = [], twins = false;
      (otros || []).forEach(function (o) {
        var k = keyOf(o.nombre);
        if (words(o.nombre).length < 2) { return; }
        if ((o.personas || []).filter(function (n) { return keyOf(n) === k; }).length > 1) { twins = true; }
        if (all.indexOf(k) < 0) { all.push(k); }
      });
      if (all.length !== 1 || twins || keys.indexOf(all[0]) < 0) { return ""; }
      name = all[0].split(" ");
    }
    if (head.length && head[0] === name[0]) { return ""; }
    var key = name.join(" ");
    if (list.some(function (p) { return !p.titular && keyOf(p.nombre) === key; })) { return ""; }
    var i = keys.indexOf(key);
    return i < 0 ? "" : names[i];
  }
  function titularEnLista(f, names, cuenta, otros) { return !!titularMiembro(f, names, cuenta, otros); }

  /* Personas del hogar de un documento (App Summary, el ingreso y DOB del
     titular de otros): cada una recibe lo que el documento dice de ella
     (parentesco, estatus, ingreso anual, DOB); quien falta se agrega, salvo
     que el agente lo haya quitado.
     - Un campo vacío se llena. Uno que llenó un documento y nadie tocó se
       reemplaza si este documento manda igual o más (`rank`): el último
       soltado gana. Lo escrito a mano no se toca.
     - Lo que dice el documento queda en `orig`, así lo que difiera sale en
       Cambios; `filled` guarda qué campos llenó y con qué rango, para
       vaciarlos si se quita el documento.
     - `weak`: un dato que no es de la persona sino del hogar (el ingreso del
       hogar de la carta de elegibilidad, puesto en el titular): solo llena
       un campo vacío y cede ante cualquier dato de la persona.
     - `distintas`: la lista es la tabla de asegurados de una aplicación
       suplementaria, una fila por persona (ver `porFila`). */
  /* `sexo` ("a" / "o") no tiene campo en el hogar: sale en la hoja de cambios */
  /* `referido` (Medicaid o CHIP) sale en la nota */
  var HOGAR_KEYS = ["parentesco", "estatus", "ingreso", "dob", "sexo", "referido"];
  var FLAG_KEYS = ["cobertura", "dependiente"];
  function sameValue(k, a, b) {
    if (k === "ingreso") { return U.moneyNumber(a) === U.moneyNumber(b); }
    if (k === "dob") { return same(dateOrText(a), dateOrText(b)); }
    return same(a, b);
  }
  /* La misma persona escrita de dos formas: el mismo primer nombre y cada
     palabra del nombre corto (o su inicial) está en el largo. "Maria Jose" y
     "Maria Fernanda" no caben una en otra. */
  /* las palabras de un nombre, con el JR o III al final aunque venga tras el
     nombre ("Julio Jr. Mena Duarte") */
  function partes(s) {
    var w = words(String(s).replace(/\./g, "").replace(/-/g, " ").replace(/’/g, "'"));
    function sufijo(x, i) { return i > 0 && SUFFIX.test(x); }
    return w.filter(function (x, i) { return !sufijo(x, i); }).concat(w.filter(sufijo));
  }
  function cabe(a, b) {
    var x = partes(a), y = partes(b);
    var corto = x.length <= y.length ? x : y, largo = (corto === x ? y : x).slice();
    if (!corto.length || x[0] !== y[0] || (corto.length > 1 && suffixOf(x) !== suffixOf(y))) { return false; }
    return corto.every(function (w) {
      var i = largo.indexOf(w);
      for (var j = 0; i < 0 && j < largo.length; j++) {
        if ((w.length === 1 || largo[j].length === 1) && largo[j][0] === w[0]) { i = j; }
      }
      if (i < 0) { return false; }
      largo.splice(i, 1);
      return true;
    });
  }
  /* una letra de más, de menos, cambiada, o dos al revés */
  function casi(a, b) {
    var i = 0;
    while (i < a.length && a[i] === b[i]) { i++; }
    if (a.length === b.length) {
      return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    }
    var largo = a.length > b.length ? a : b, corto = largo === a ? b : a;
    return largo.length - corto.length === 1 && largo.slice(i + 1) === corto.slice(i);
  }
  /* El nombre que el agente dejó es el de esa fila corregido: las mismas
     palabras, salvo un error de tecleo en una que no es el nombre de pila.
     Otro segundo nombre u otros apellidos son otra persona. */
  function corregida(actual, fila) {
    var x = partes(actual), y = partes(fila), errores = 0;
    if (!x.length || x.length !== y.length || x[0] !== y[0] || suffixOf(x) !== suffixOf(y)) { return false; }
    return x.every(function (w, i) {
      if (w === y[i] || ((w.length === 1 || y[i].length === 1) && w[0] === y[i][0])) { return true; }
      return ++errores === 1 && Math.max(w.length, y[i].length) >= 4 && casi(w, y[i]);
    });
  }
  /* La tabla de asegurados de una aplicación suplementaria solo sirve si su
     titular es el del caso: cuando asegura primero a otra persona (la hija, o
     el cónyuge que aplica), su DOB, su sexo y su tabla no son del titular. */
  function tablaAjena(f, d) {
    var list = (d && d.personas) || [];
    if (!list.length) { return false; }
    var t = list.filter(function (p) { return p.titular; })[0];
    var caso = U.collapse(val((f || {}).nombres || d.nombres) + " " + val((f || {}).apellidos || d.apellidos));
    var fila = t ? t.nombre : U.collapse(val(d.nombres) + " " + val(d.apellidos));
    return !!caso && !cabe(caso, fila);
  }
  /* La tabla de otra póliza que asegura primero a otra persona (1. Primary
     MARIA, 2. Spouse JUAN, el caso es Juan): su titular es la primera fila
     que le cabe al titular del caso, no la primera de la tabla. Copias. */
  function titularRows(f, rows) {
    var caso = U.collapse(val((f || {}).nombres) + " " + val((f || {}).apellidos)), hay = false;
    return (rows || []).map(function (x) {
      var c = Object.assign({}, x);
      delete c.titular;
      if (!hay && caso && cabe(caso, val(c.nombre))) { c.titular = true; hay = true; }
      return c;
    });
  }
  /* Quién de la lista ya está, cuando cada fila es otra persona: cada una del
     hogar recibe una sola fila, primero la de su nombre completo, y una fila
     que no es la del titular nunca es él (el hijo que se llama como el padre).
     `filas` guarda cómo la escribió cada tabla que la trajo: sigue siendo esa
     fila aunque el agente le corrija un error de tecleo. */
  function porFila(f, list) {
    var tomadas = [], quien = [];
    function libres() { return f.personas.filter(function (p) { return !p.titular && tomadas.indexOf(p) < 0; }); }
    function tomar(i, p) { if (p) { quien[i] = p; tomadas.push(p); } }
    list.forEach(function (x, i) {
      tomar(i, x.titular ? findMember(f, x.nombre, true) : libres().filter(function (p) { return sameName(p.nombre, x.nombre); })[0]);
    });
    list.forEach(function (x, i) {
      if (quien[i] || x.titular) { return; }
      tomar(i, libres().filter(function (p) {
        var suyas = p.filas || [];
        return suyas.some(function (f) { return sameName(f, x.nombre); }) && suyas.some(function (f) { return corregida(p.nombre, f); });
      })[0]);
    });
    list.forEach(function (x, i) {
      if (quien[i] || x.titular) { return; }
      var ps = libres().filter(function (p) { return cabe(p.nombre, x.nombre); });
      if (ps.length === 1) { tomar(i, ps[0]); }
    });
    return quien;
  }
  function recordarFila(p, name) {
    p.filas = p.filas || [];
    if (!p.filas.some(function (x) { return sameName(x, name); })) { p.filas.push(upper(name)); }
  }
  /* Quienes el MKPL envió a Medicaid o CHIP (la carta de elegibilidad, My
     Plans & Programs): no piden cobertura del Mercado, y `referido` dice a
     qué programa van. Quien todavía no está en el hogar se agrega así. Va
     con el rango del documento, que manda más que el App Summary. */
  function mergeReferidos(f, list, rank) {
    var r = rank == null ? 1 : rank, hogarPdf = f.hogarPdf, items = [];
    f.personas = f.personas || [];
    (list || []).forEach(function (x) {
      var item = { nombre: val(x.nombre), cobertura: false, referido: x.programa }, w = words(item.nombre);
      /* solo el nombre de pila (la carta de elegibilidad): vale si una sola
         persona del hogar, el titular incluido, se llama así; con varias no
         se sabe quién es (el titular y su hijo JR) */
      if (w.length === 1) {
        var mismos = f.personas.filter(function (p) { return words(personaLabel(f, p))[0] === w[0]; });
        if (mismos.length > 1) { return; }
        if (mismos.length && mismos[0].titular) { item.titular = true; } else if (mismos.length) { item.nombre = mismos[0].nombre; }
      }
      items.push(item);
    });
    var n = mergeHousehold(f, items, r);
    /* la lista no es el hogar entero: no dice que el hogar vino de un documento */
    if (hogarPdf === undefined) { delete f.hogarPdf; } else { f.hogarPdf = hogarPdf; }
    /* quien entró al hogar por este documento también guarda su rango (un
       App Summary usado después no le vuelve a pedir cobertura) y, si entró
       solo con el nombre de pila, toma el nombre completo del primer
       documento que lo traiga */
    items.forEach(function (x) {
      var p = findMember(f, x.nombre, x.titular);
      if (!p || !p.auto) { return; }
      p.filled = p.filled || {};
      ["cobertura", "referido"].forEach(function (k) { if (p.filled[k] == null) { p.filled[k] = r; } });
      if (words(p.nombre).length === 1) { p.pila = true; }
    });
    return n;
  }
  function mergeHousehold(f, list, rank, weak, distintas) {
    var n = 0, r = weak ? 0 : (rank == null ? 1 : rank);
    f.personas = f.personas || [];
    /* una lista de personas con nombre es el hogar del documento */
    if (!weak && (list || []).some(function (x) { return val(x.nombre); })) { f.hogarPdf = true; }
    var filas = distintas ? porFila(f, list || []) : null;
    (list || []).forEach(function (x, i) {
      var keys = HOGAR_KEYS.filter(function (k) { return val(x[k]) && !(k === "parentesco" && x.titular); });
      var p = filas ? filas[i] : findMember(f, x.nombre, x.titular);
      if (!p) {
        /* con filas distintas, quitar a una hermana no quita a la otra */
        var quitada = filas ? (f.quitados || []).some(function (q) { return cabe(q, x.nombre); }) : removedByAgent(f, x.nombre);
        if (x.titular || !val(x.nombre) || quitada) { return; }
        var nombre = upper(x.nombre), orig = { nombre: nombre, taxes: true, cobertura: true };
        p = { nombre: nombre, parentesco: "", taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "", auto: true, orig: orig };
        keys.forEach(function (k) { p[k] = x[k]; orig[k] = x[k]; });
        FLAG_KEYS.forEach(function (k) { if (typeof x[k] === "boolean") { p[k] = x[k]; orig[k] = x[k]; } });
        if (filas) { recordarFila(p, nombre); }
        f.personas.push(p);
        n++;
        return;
      }
      if (!weak) { confirmMember(p, x.nombre); }
      if (filas && !x.titular) { recordarFila(p, x.nombre); }
      p.orig = p.orig || {};
      p.filled = p.filled || {};
      keys.forEach(function (k) {
        var had = p.filled[k], untouched = had != null && p.orig && sameValue(k, p[k], p.orig[k]);
        if (!val(p[k]) || (untouched && r >= had && (!weak || had === 0))) {
          /* un dato nuevo vuelve a pedir revisión */
          if (!sameValue(k, p[k], x[k])) { n++; delete p.ok; }
          p[k] = x[k]; p.orig[k] = x[k]; p.filled[k] = r;
          return;
        }
        /* lo escrito a mano se queda; lo que dice el documento es la base */
        if (had == null && !weak) { p.orig[k] = x[k]; }
      });
      /* sí/no del documento (pide cobertura, es dependiente en los taxes):
         se aplica salvo que el agente ya lo haya cambiado a mano (`hand`,
         que sigue aunque se quite un documento y se vuelvan a aplicar los
         demás). `prev` guarda lo que había antes, para volver a eso si se
         quita el documento. */
      FLAG_KEYS.forEach(function (k) {
        if (typeof x[k] !== "boolean" || weak) { return; }
        if (p.hand && p.hand[k]) { p.orig[k] = x[k]; return; }
        var had = p.filled[k];
        if (had != null && (p[k] !== p.orig[k] || r < had)) { return; }
        if (had == null) { p.prev = p.prev || {}; if (!(k in p.prev)) { p.prev[k] = p[k]; } }
        if (p[k] !== x[k]) { n++; delete p.ok; }
        p[k] = x[k]; p.orig[k] = x[k]; p.filled[k] = r;
      });
    });
    return n;
  }

  /* La fila de Docs Submitted de un documento cambia de clave al cambiar su
     persona o su tipo: su casilla y el archivo soltado pasan a la clave nueva. */
  function moveDocKey(f, files, from, to) {
    if (from === to) { return; }
    f.net = f.net || {};
    if (from in f.net) { if (f.net[from]) { f.net[to] = true; } delete f.net[from]; }
    (files || []).forEach(function (x) { if (x.res && x.res.net === from) { x.res.net = to; } });
  }

  /* Un documento apartado (de otro cliente, otra compañía u otro número) no
     se guarda en el Network con el nombre de este caso. «Usar igual» le quita
     el aviso. */
  /* line: solo los documentos de esa línea (la pestaña en la que se está):
     los de otra se guardan desde la suya, con sus nombres */
  function savableFiles(files, k, line) {
    return (files || []).filter(function (f) { return !f.held && !!f.file && !!f.res && f.res.net === k && (!line || fileLine(f) === line); });
  }
  /* La línea de un documento: la suya, o la de la pestaña en la que se usó
     uno que no tiene (un recibo de pago). */
  function fileLine(f) { return (f && f.res && (f.res.line || homeLine(f.res))) || (f && f.lineFor) || ""; }
  /* Un documento sin línea propia que solo tiene sentido en una: el
     consentimiento de Obamacare, aunque se suelte en otra pestaña. */
  function homeLine(res) { return res && res.type === "consent" ? "oc" : ""; }

  /* ------------------------------------------------ cada producto lo suyo --
     Cada pestaña (Obamacare, Medicare, Suplementario) guarda su compañía,
     plan, prima, pago (keys), con lo que dice de dónde salió cada uno, y sus
     casillas del Network. st: { f, auto, rank, base } del caso. Al cambiar de
     pestaña se guarda lo de la que se deja y se pone lo de la que se abre (o
     lo de una nota nueva, fresh). Se mueven, no se copian. Devuelve lo que se
     puso, o null si la pestaña empieza vacía. */
  /* keepNet: las pólizas de Suplementario comparten las casillas del Network
     de su pestaña (cada una con sus claves), así que no se mueven */
  function swapLine(st, stash, from, to, keys, fresh, keepNet) {
    var snap = stash[to] || null, out = { f: {}, auto: {}, rank: {}, base: {} };
    if (!keepNet) { out.net = st.f.net || {}; }
    keys.forEach(function (k) {
      if (k in st.f) { out.f[k] = st.f[k]; }
      ["auto", "rank", "base"].forEach(function (m) { if (k in st[m]) { out[m][k] = st[m][k]; } });
      var src = snap ? snap.f : fresh;
      if (k in src) { st.f[k] = src[k]; } else { delete st.f[k]; }
      ["auto", "rank", "base"].forEach(function (m) { if (snap && k in snap[m]) { st[m][k] = snap[m][k]; } else { delete st[m][k]; } });
    });
    if (!keepNet) { st.f.net = snap ? snap.net : {}; }
    delete stash[to];
    stash[from] = out;
    return snap;
  }
  /* Al quitar un documento, las pestañas guardadas sueltan lo que llenaron
     documentos (los que quedan lo vuelven a llenar al usarse otra vez): lo
     escrito a mano y lo calculado se quedan. netKeys: las casillas que marcan
     los documentos. */
  function dropDocValues(snap, fresh, netKeys) {
    Object.keys(snap.auto).forEach(function (k) {
      if (snap.auto[k] !== true) { return; }
      if (k in fresh) { snap.f[k] = fresh[k]; } else { delete snap.f[k]; }
      delete snap.auto[k]; delete snap.rank[k];
    });
    snap.base = {};
    if (Array.isArray(snap.f.planes)) { snap.f.planes = snap.f.planes.filter(function (p) { return !p.auto; }); }
    (netKeys || []).forEach(function (k) { if (k && snap.net) { snap.net[k] = false; } });
  }

  /* --------------------------------------- varias pólizas en Suplementario --
     Un cliente puede tener varias pólizas suplementarias en la misma nota (un
     dental y una visión, un hospital y un accidente). La primera (plain) es
     la de siempre: sus datos, la casilla de cobertura de cada persona y las
     casillas del Network con sus claves de siempre; con una sola póliza nada
     cambia. Las otras guardan sus datos aparte (como una pestaña que no se
     ve), marcan a quién cubren en la persona misma (p.cob[pid], que sigue
     aunque se le corrija el nombre y se va con ella) y sus documentos usan la
     clave de su clase seguida de ":p" y su número. */
  function netSuffix(pid, plain) { return pid === plain ? "" : ":p" + pid; }
  /* ¿La póliza cubre a la persona? La primera, con la casilla de siempre; las
     otras, con lo que marcó su aplicación o el agente, y sin eso, solo al
     titular. */
  function cobOf(p, pid, plain) {
    if (pid === plain) { return !!p.cobertura; }
    var c = p.cob && p.cob[pid];
    return c ? !!c.on : !!p.titular;
  }
  /* una póliza con algo escrito: compañía, plan, prima o número */
  function policyFilled(v) { return ["compania", "plan", "prima", "poliza"].some(function (k) { return !!val((v || {})[k]); }); }
  /* Cómo se nombra una póliza en la barra, el Network y los avisos: el
     producto y la compañía ("Hospital GR"); dos iguales se separan por el
     final de su número, o por su orden. Una vacía es "Póliza 2". */
  function policyLabel(v, views) {
    views = views || [v];
    if (!policyFilled(v)) { return "Póliza " + (views.indexOf(v) + 1); }
    function base(x) { var c = carrierShort("supp", x.compania); return (productOf(x).es || "Plan") + (c ? " " + c : ""); }
    var mine = base(v), same = views.filter(function (x) { return policyFilled(x) && base(x) === mine; });
    if (same.length < 2) { return mine; }
    var num = String(v.poliza || "").replace(/\s/g, "");
    return mine + (num ? " " + num.slice(-4) : " (" + (same.indexOf(v) + 1) + ")");
  }
  /* Lo de una póliza sobre lo del caso: sus datos (keys), o los de una nota
     nueva (fresh) si nunca se abrió, sin lo de las otras. o: { pid, plain,
     suffix }. Las personas de una póliza que no es la primera llevan su
     cobertura. */
  function policyView(d, snap, keys, fresh, o) {
    var v = Object.assign({}, d), src = snap ? snap.f : fresh;
    keys.forEach(function (k) { if (k in src) { v[k] = src[k]; } else { delete v[k]; } });
    delete v.polizas;
    v.pid = o.pid; v.netSuffix = o.suffix || "";
    if (o.pid !== o.plain) {
      v.personas = (d.personas || []).map(function (p) { return Object.assign({}, p, { cobertura: cobOf(p, o.pid, o.plain) }); });
    }
    return v;
  }
  /* La aplicación de una póliza que no es la primera marca a quién asegura:
     cada persona de su tabla (también quien ya estaba en el hogar por otra
     póliza) sí, las demás no, salvo lo que marcó el agente en esa póliza.
     Quien entró al hogar por esta aplicación no tiene cobertura en la
     primera (cobOff: la de la primera se la devuelve, coverPlain). Sin tabla
     (Golden Rule) no marca nada: cubre al titular. */
  function coverPolicy(f, rows, pid, before) {
    if (!(rows || []).length) { return; }
    var quien = porFila(f, rows);
    (f.personas || []).forEach(function (p) {
      if (before && before.indexOf(p) < 0) { p.cobertura = false; p.orig = p.orig || {}; p.orig.cobertura = false; p.cobOff = true; }
      p.cob = p.cob || {};
      if (p.cob[pid] && p.cob[pid].src === "hand") { return; }
      p.cob[pid] = { on: quien.indexOf(p) >= 0, src: "doc" };
    });
  }
  /* La aplicación de la primera póliza leída después de la de otra («Ver
     texto»): quien entró por la otra y está en su tabla vuelve a tener
     cobertura en la primera. Lo que el agente cambió a mano se queda. Quien
     no tiene cobOff no se toca. */
  function coverPlain(f, rows) {
    if (!(rows || []).length) { return; }
    var quien = porFila(f, rows);
    (f.personas || []).forEach(function (p) {
      if (!p.cobOff || quien.indexOf(p) < 0) { return; }
      if (!(p.hand && p.hand.cobertura)) { p.cobertura = true; }
      p.orig = p.orig || {};
      p.orig.cobertura = true;
      delete p.cobOff;
    });
  }
  /* al quitar documentos, lo que marcaron en cada póliza se suelta */
  function dropDocCob(personas) {
    (personas || []).forEach(function (p) {
      if (!p.cob) { return; }
      Object.keys(p.cob).forEach(function (k) { if (!p.cob[k] || p.cob[k].src !== "hand") { delete p.cob[k]; } });
    });
  }
  /* "Dental + Vision" es el dental y es la visión */
  var PROD_PARTS = { "Dental + Vision": ["Dental", "Vision"] };
  function prodCompat(a, b) {
    if (!a || !b) { return false; }
    return a === b || (PROD_PARTS[a] || []).indexOf(b) >= 0 || (PROD_PARTS[b] || []).indexOf(a) >= 0;
  }
  /* A qué póliza va un documento de Suplementario. pols: [{ pid, f, prod,
     blank }] (prod: el producto si lo trajo un documento o lo eligió el
     agente; blank: sin compañía, plan, prima ni número). o: { cur } la que se
     ve. Devuelve { pid, by }: pid es una póliza, "new" (la aplicación de un
     producto que no tiene ninguna empieza otra) o "" (un recibo o una tarjeta
     que puede ser de varias: no se sabe).
     - Con su número: esa póliza, si no es de otro producto ni otra compañía
       (Golden Rule puede usar el mismo número de cliente en dos).
     - Una aplicación del producto de una póliza va a esa (si es de otro
       número u otra compañía, docConflicts la aparta, como hoy). Si no, llena
       la vacía, o una escrita a mano sin producto elegido; si no, empieza
       otra.
     - Un recibo o una tarjeta nunca empieza una: la de su compañía y
       producto; entre varias, la de la prima que pagó. Con una sola póliza,
       esa. */
  function pickPolicy(pols, res, o) {
    o = o || {};
    pols = pols || [];
    var d = (res && res.fields) || {}, app = !!res && res.type === "supp_app";
    var prod = val(d.producto), carrier = val(d.compania), num = idKey(d.poliza);
    function sameCo(p) { return !!carrier && !!val(p.f.compania) && sameCarrier("supp", p.f.compania, carrier); }
    function okProd(p) { return !p.prod || !prod || prodCompat(p.prod, prod); }
    function first(list, by) {
      var p = list.filter(function (x) { return x.pid === o.cur; })[0] || list[0];
      return p ? { pid: p.pid, by: by } : null;
    }
    /* entre varias, la de la prima que pagó; si no, no se sabe */
    function byPrima(list) {
      var paid = U.moneyNumber(d.pagoMonto);
      var es = paid ? list.filter(function (p) { return U.moneyNumber(p.f.prima) === paid; }) : [];
      return es.length === 1 ? { pid: es[0].pid, by: "prima" } : { pid: "", by: "" };
    }
    var byNum = num ? pols.filter(function (p) { return idKey(p.f.poliza) === num && okProd(p) && (!carrier || !val(p.f.compania) || sameCo(p)); }) : [];
    /* un recibo con un número de dos pólizas (el CustID de Golden Rule) */
    if (byNum.length > 1 && !app) { return byPrima(byNum); }
    if (byNum.length) { return first(byNum, "poliza"); }
    if (app) {
      /* la vacía la llena la primera aplicación, aunque el agente le haya
         elegido otro producto */
      return first(pols.filter(function (p) { return sameCo(p) && prodCompat(p.prod, prod); }), "producto") ||
        first(pols.filter(function (p) { return prodCompat(p.prod, prod); }), "producto") ||
        first(pols.filter(function (p) { return p.blank && (!p.prod || prodCompat(p.prod, prod)); }), "empty") ||
        first(pols.filter(function (p) { return p.blank; }), "empty") ||
        first(pols.filter(function (p) { return !p.blank && !p.prod; }), "same") ||
        (prod ? { pid: "new", by: "new" } : first(pols, "same")) || { pid: "", by: "" };
    }
    var cands = pols.filter(function (p) { return (!carrier || sameCo(p)) && okProd(p); });
    if (cands.length === 1) { return { pid: cands[0].pid, by: prod && prodCompat(cands[0].prod, prod) ? "producto" : "carrier" }; }
    if (cands.length > 1) { return byPrima(cands); }
    return pols.length === 1 ? { pid: pols[0].pid, by: "only" } : { pid: "", by: "" };
  }
  /* Con qué se compara un documento de otra línea: el cliente del caso y la
     compañía y los números de esa pestaña (vacíos si no se abrió). */
  function lineIdentity(f, snap) {
    var p = (snap && snap.f) || {};
    return { nombres: f.nombres, apellidos: f.apellidos, personas: f.personas, compania: val(p.compania), confirmacion: val(p.confirmacion), poliza: val(p.poliza), appId: val(p.appId) };
  }
  /* Volver a leer un documento (el texto corregido en «Ver texto») hace otra
     entrada: sigue siendo el mismo archivo, que se guarda en el Network, con
     su aviso de OCR y la compañía con que se leyó un recibo. Las posiciones
     de las palabras ya no sirven para el texto corregido. */
  function rereadEntry(src) {
    var e = { name: src ? src.name : "Texto pegado", status: "reading", applied: 0 };
    /* sigue en la pestaña en que se usó (o se soltó) */
    /* y en su póliza de Suplementario */
    ["file", "ocr", "ocrPages", "ocrTotal", "carrier", "lineFor", "dropLine", "pid", "pidBy"].forEach(function (k) { if (src && src[k] != null) { e[k] = src[k]; } });
    /* el de otro cliente sigue apartado mientras el caso no tenga con qué
       compararlo; «Usar igual» se vuelve a pedir */
    var otro = src && !src.force ? (src.held || []).filter(isOtherClient) : [];
    if (otro.length) { e.held = otro; }
    return e;
  }
  /* El agente que trae el último documento del cliente (el App Summary del
     proceso anterior). El de otro cliente no cuenta; uno apartado solo por
     otro número o compañía sí: es el del año pasado. */
  function docAgent(files) {
    for (var i = (files || []).length - 1; i >= 0; i--) {
      var ajeno = (files[i].held || []).some(isOtherClient);
      var r = !ajeno && files[i].res, f = r && r.fields;
      if (f && (f.npn || f.agente)) { return { name: f.agente || "", npn: f.npn || "" }; }
    }
    return null;
  }

  function networkDocs(d) {
    var O = outcomeOf(d);
    if (!has(O, "network") || !d.net) { return []; }
    return networkOf(d).filter(function (n) { return d.net[n.k]; }).map(function (n) { return n.label; });
  }

  var CONSENT_DONDE = { "Call": " en línea", "Walk In": " en la oficina" };
  var CONSENT_CITA = { "presencial": " en la oficina", "en casa": " en persona", "telefónica": " en línea", "Zoom": " en línea" };

  function buildNote(d, opts) {
    opts = opts || {};
    var O = outcomeOf(d);
    var ini = upper(d.ini) || "XX";
    var multi = d.line === "supp" && !!d.polizas;
    var out = [ini + "_" + (U.parseDate(d.fecha) || "MM/DD/YYYY") + ": " + (multi ? headerSuppMulti(d) : header(d))];

    function add(label, value) { if (val(value)) { out.push(label + ": " + val(value)); } }
    function raw(text) { if (val(text)) { out.push(text); } }

    if (d.line === "mc") { bodyMC(d, add, raw); }
    else if (multi) { bodySuppMulti(d, add, raw); }
    else if (d.line === "supp") { bodySupp(d, add, raw); }
    else { bodyOC(d, add, raw); }

    if (has(O, "seguimiento")) {
      String(d.notas || "").split(/\n/).map(U.collapse).filter(Boolean).forEach(function (x, i) {
        out.push(i === 0 ? "Observaciones: " + x : x);
      });
      var g = function (t) { return String(t || "").replace(/el cliente/g, cliente(d)); };
      add("Pendiente", val(d.pendiente) || g(O.pendiente));
      var f = U.parseDate(d.fechaSeg);
      var prox = val(d.proximo) || (f ? g(O.proximo) : "");
      if (O.id !== "cita" && (prox || f)) { add("Seguimiento", [prox, f].filter(Boolean).join(" - ")); }
    }

    if (d.line === "oc" && O.id === "pendiente") {
      /* la cotización o el consentimiento cierran la nota: si revisará los
         planes, todavía no hay plan elegido y el consent no se envía; con el
         consent firmado queda la app pendiente */
      if (d.revisaPlanes) {
        var entrega = (d.canal === "Walk In" || (d.canal === "Appointment" && (d.modalidad === "presencial" || d.modalidad === "en casa"))) ? "entrega" : "envía";
        out.push("Se le " + entrega + " la cotización para que revise " + (planesOf(d).length === 1 ? "el plan." : "los planes."));
      } else {
        out.push(d.net && d.net.consent
          ? "Se firmó la carta de consentimiento" + (d.canal === "Appointment" ? (CONSENT_CITA[d.modalidad] || "") : (CONSENT_DONDE[d.canal] || "")) + ", app pendiente."
          : "Carta de consentimiento enviada.");
      }
    } else {
      /* Medicare: el HRA hecho con el cliente, en cualquier idioma del cliente */
      if (d.line === "mc" && d.hra) { out.push("Se completó el HRA (Health Risk Assessment)."); }
      var docs = networkDocs(d);
      if (docs.length) { out.push("Docs en mi folder del NETW: " + docs.join(", ") + "."); }
    }
    /* el botón rojo solo cierra la nota de una aplicación enviada */
    if (d.botonRojo && O.submission) { out.push("Se reporta en el botón rojo."); }

    var text = out.join("\n");
    return opts.sinAcentos ? U.stripAccents(text) : text;
  }

  /* ---------------------------------------------------------------- SMS -- */

  /* el SMS y el email saludan al titular; si no aplica y su cónyuge sí, al
     cónyuge, a cuyo nombre van también los documentos */
  function firstName(d) {
    var sp = spouseInstead(d);
    return sp ? sp.first : U.titleCase(val(d.nombres).split(" ")[0] || "");
  }
  function estimado(d) {
    var sp = spouseInstead(d), g = sp ? sp.sexo : d.genero;
    return g === "a" ? "Estimada " : "Estimado ";
  }

  var GIFT = "🎁";

  /* De quiénes es el seguro, cuando a quien se saluda no tiene la cobertura
     (los hijos sin sus padres, o se cancela solo a otros del hogar): "Ana,
     Luis e Ines". Vacío: el SMS dice «su seguro». */
  function deQuienes(d, en) {
    var t = titularOf(d);
    if (!t || t.cobertura || spouseInstead(d)) { return ""; }
    var cov = conCobertura(d);
    var ns = cov.map(function (p) {
      /* dos con el mismo primer nombre: tantas palabras del nombre como haga
         falta para distinguirlos, sin cortar en "de" o "del" */
      var w = words(p.name), n = 1;
      var igual = function (o) { return o !== p && words(o.name).slice(0, n).join(" ") === w.slice(0, n).join(" "); };
      while (n < w.length && (/^(DE|DEL|LA|LAS|LOS|Y)$/.test(w[n - 1]) || cov.some(igual))) { n++; }
      return n === 1 ? p.first : U.titleCase(val(p.name).split(" ").slice(0, n).join(" "));
    });
    if (ns.length < 2) { return ns[0] || ""; }
    var last = ns[ns.length - 1];
    /* «e» antes del sonido i: "e Ines", "e Hilda" */
    var y = en ? " and " : (/^h?[ií](?![aeoáéó])/i.test(last) ? " e " : " y ");
    return ns.slice(0, -1).join(", ") + y + last;
  }

  /* SMS de una app de Obamacare enviada, con el formato de la agencia en
     español o en inglés (d.idioma). Lo firma quien habló con el cliente, con
     su teléfono directo y el de la oficina. */
  function smsOC(d) {
    var en = d.idioma === "en", G = gestionOf(d);
    var name = firstName(d), oficina = val(d.oficina) || "QAgency";
    var office = C.OFFICE_NAMES[oficina] || oficina;
    var y = val(d.anio) ? " " + val(d.anio) : "", carrier = carrierName("oc", d.compania);
    var plan = planText(d, en), ef = U.parseDate(d.efectiva), pay = U.parseMoney(d.prima);
    var firma = U.titleCase(d.firmaNombre), direct = val(d.firmaTel), tel = val(d.telefono);
    var lines = [], each = primaGrupos(d, en), ellos = deQuienes(d, en);
    if (en) {
      var your = (ellos ? "the" : "your") + y + " health insurance";
      var what = ({ renovacion: "We have renewed " + your, cambio: "We have updated " + your }[G.v] ||
                  "We have completed " + your + " enrollment") + (ellos ? " for " + ellos : "");
      lines.push("Dear " + (name || "client") + ":");
      lines.push("We are " + office + ". " + what + (carrier ? " with " + carrier : "") + ".");
      if (plan) { lines.push("Plan: " + plan); }
      if (ef) { lines.push("Start: " + ef); }
      if (pay) { lines.push("Premium: " + pay + "/month" + each); }
      lines.push("Please check your email and, if you have any questions, contact us right away. Best regards");
      if (firma) { lines.push(firma); }
      if (direct) { lines.push("Direct: " + direct); }
      if (tel) { lines.push("Office: " + tel); }
      lines.push(GIFT + " For every 4 people you refer to us, you get a GIFT CARD!");
    } else {
      var su = ellos ? "el" : "su";
      var accion = { renovacion: "Hemos renovado " + su + " seguro de salud", cambio: "Hemos actualizado " + su + " seguro de salud" }[G.v] ||
                   "Hemos completado " + (ellos ? "la" : "su") + " inscripción al seguro de salud";
      lines.push(estimado(d) + (name || "cliente") + ": Somos " + office + ". " +
                 accion + y + (ellos ? " de " + ellos : "") + (carrier ? " con " + carrier : "") + ".");
      if (plan) { lines.push("Plan: " + plan); }
      if (ef) { lines.push("Inicio: " + ef); }
      if (pay) { lines.push("Premium: " + pay + "/mes" + each); }
      lines.push("Revise su email y para cualquier duda, comuníquese de inmediato con nosotros. Saludos" + (firma ? " " + firma : ""));
      if (direct) { lines.push("Directo: " + direct); }
      if (tel) { lines.push("Oficina: " + tel); }
      lines.push(GIFT + " ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!");
    }
    return lines.join("\n");
  }

  /* Saludo y agencia con que abren los SMS oficiales de Medicare y de
     Suplementario; la agencia es la oficina elegida en Ajustes. */
  function smsGreeting(d) {
    var en = d.idioma === "en", oficina = val(d.oficina) || "QAgency", name = firstName(d);
    var office = C.OFFICE_NAMES[oficina] || oficina;
    return {
      hello: en ? "Dear " + (name || "client") + ":" : estimado(d) + (name || "cliente") + ":",
      we: (en ? "We are " : "Somos ") + office + ". "
    };
  }

  /* Firma de los SMS oficiales: quien habló con el cliente, su teléfono
     directo y el de la oficina, cada uno en su línea. */
  function smsSignature(d, lines) {
    var en = d.idioma === "en", firma = U.titleCase(d.firmaNombre), direct = val(d.firmaTel), tel = val(d.telefono);
    if (firma) { lines.push(firma); }
    if (direct) { lines.push((en ? "Direct: " : "Directo: ") + direct); }
    if (tel) { lines.push((en ? "Office: " : "Oficina: ") + tel); }
  }

  /* SMS de una solicitud de Medicare enviada, con el formato oficial de la
     agencia en español o en inglés. El año es el del plan o, si falta, el
     de la fecha efectiva. */
  function smsMC(d) {
    var en = d.idioma === "en", g = smsGreeting(d);
    var ef = U.parseDate(d.efectiva), carrier = carrierName("mc", d.compania), plan = val(d.plan);
    var yr = /^\d{4}$/.test(val(d.anio)) ? val(d.anio) : (ef ? ef.split("/")[2] : "");
    var lines = [g.hello];
    if (en) {
      lines.push(g.we + "We confirm that your " + (yr ? yr + " " : "") + "Medicare enrollment has been completed successfully.");
      if (carrier) { lines.push("Company: " + carrier); }
      if (plan) { lines.push("Plan: " + plan); }
      if (ef) { lines.push("Effective date: " + ef); }
      lines.push("If you have any questions, contact us right away. Regards");
    } else {
      lines.push(g.we + "Le confirmamos que su inscripción en Medicare" + (yr ? " para el " + yr : "") + " se ha completado con éxito.");
      if (carrier) { lines.push("Compañía: " + carrier); }
      if (plan) { lines.push("Plan: " + plan); }
      if (ef) { lines.push("Fecha de efectividad: " + ef); }
      lines.push("Para cualquier duda, comuníquese de inmediato con nosotros. Saludos");
    }
    smsSignature(d, lines);
    /* los referidos, como en el SMS de OC */
    lines.push(GIFT + (en ? " For every 4 people you refer to us, you get a GIFT CARD!" : " ¡Por cada 4 personas que nos refiera, gana una GIFT CARD!"));
    return lines.join("\n");
  }

  /* SMS de una aplicación de Suplementario enviada, con el formato oficial
     de la agencia en español (de usted) o en inglés. */
  function smsSupp(d) {
    if (d.polizas) { return smsSuppMulti(d); }
    var en = d.idioma === "en", g = smsGreeting(d), P = productOf(d);
    var carrier = carrierName("supp", d.compania), plan = val(d.plan), id = val(d.poliza);
    var ef = U.parseDate(d.efectiva), pay = U.parseMoney(d.prima);
    var lines = [g.hello];
    if (en) {
      lines.push(g.we + "We have completed the application for your " + P.smsEn + (carrier ? " with " + carrier : ""));
      if (plan) { lines.push("Plan: " + plan); }
      if (ef) { lines.push("Start: " + ef); }
      if (pay) { lines.push("Premium: " + pay + "/month"); }
      if (id) { lines.push("Policy #: " + id); }
      lines.push("Details in your email. If you have any questions, call me right away. Regards");
    } else {
      lines.push(g.we + "Hemos completado la solicitud de su " + P.sms + (carrier ? " con " + carrier : ""));
      if (plan) { lines.push("Plan: " + plan); }
      if (ef) { lines.push("Inicio: " + ef); }
      if (pay) { lines.push("Premium: " + pay + "/mes"); }
      if (id) { lines.push("Policy #: " + id); }
      lines.push("Detalles en su email. Si tiene dudas, llámeme de inmediato. Saludos");
    }
    smsSignature(d, lines);
    return lines.join("\n");
  }

  /* "Leo, Noa and Ivan" */
  function listaEn(xs) {
    if (xs.length < 2) { return xs[0] || ""; }
    return xs.slice(0, -1).join(", ") + " and " + xs[xs.length - 1];
  }
  /* El nombre de una póliza en el SMS y el email: "Hospital", "Visión"; en
     inglés "Vision"; "Otro" es "Plan". */
  function policyName(v, en) {
    var P = productOf(v);
    return en ? (P.v === "Otro" ? "Plan" : P.v) : (P.es || "Plan");
  }
  /* El SMS de varias pólizas: "las solicitudes de su seguro de hospital y su
     seguro Short Term con Golden Rule" (de compañías distintas, cada seguro
     con la suya) y un bloque por póliza. */
  function smsSuppMulti(d) {
    var en = d.idioma === "en", g = smsGreeting(d), vs = d.polizas;
    var cs = vs.map(function (v) { return carrierName("supp", v.compania); });
    var una = cs.every(function (c) { return c === cs[0]; }), con = en ? " with " : " con ";
    var seguros = vs.map(function (v, i) {
      var P = productOf(v), s = en ? "your " + P.smsEn : "su " + P.sms;
      return !una && cs[i] ? s + con + cs[i] : s;
    });
    var todos = (en ? listaEn(seguros) : lista(seguros)) + (una && cs[0] ? con + cs[0] : "");
    var lines = [g.hello, g.we + (en ? "We have completed the applications for " : "Hemos completado las solicitudes de ") + todos];
    vs.forEach(function (v) {
      var plan = val(v.plan), ef = U.parseDate(v.efectiva), pay = U.parseMoney(v.prima), id = val(v.poliza);
      lines.push(policyName(v, en) + (plan ? ": " + plan : ""));
      if (ef) { lines.push((en ? "Start: " : "Inicio: ") + ef); }
      if (pay) { lines.push("Premium: " + pay + (en ? "/month" : "/mes")); }
      if (id) { lines.push("Policy #: " + id); }
    });
    lines.push(en ? "Details in your email. If you have any questions, call me right away. Regards" : "Detalles en su email. Si tiene dudas, llámeme de inmediato. Saludos");
    smsSignature(d, lines);
    return lines.join("\n");
  }

  function buildSms(d) {
    var O = outcomeOf(d);
    if (O.noSms) { return ""; }
    if (O.id === "enviada") {
      if (d.line === "oc") { return smsOC(d); }
      if (d.line === "mc") { return smsMC(d); }
      if (d.line === "supp") { return smsSupp(d); }
    }
    var office = val(d.oficina) || "QAgency";
    var carrier = carrierShort(d.line, d.compania);
    var y = year(d);
    /* kind: cómo se nombra el producto; what: lo mismo con "su" delante */
    var kind = d.line === "mc" ? "Medicare" + y : (d.line === "supp" ? productOf(d).sms : "Obamacare" + y);
    var what = d.line === "mc" ? "su plan de Medicare" + y : (d.line === "supp" ? "su " + productOf(d).sms : "su seguro de Obamacare" + y);
    var plan = planText(d);
    var ef = U.parseDate(d.efectiva);
    var pay = U.parseMoney(d.prima);
    var name = firstName(d);
    var tel = val(d.telefono);
    var parts = [];

    parts.push("Hola" + (name ? " " + name : "") + ", le saluda el equipo de " + office + ".");

    switch (O.id) {
      case "enviada":
        parts.push((d.line === "mc" ? "Su solicitud de " : "Su aplicación de ") + kind + (carrier ? " con " + carrier : "") +
                   (d.line === "mc" ? " quedó enviada." : " quedó procesada."));
        if (plan) { parts.push("Plan: " + plan + "."); }
        if (pay) { parts.push(U.moneyNumber(pay) === 0 ? "No tiene pago mensual." : "Pago mensual: " + pay + primaGrupos(d) + "."); }
        if (ef) { parts.push("Su cobertura inicia el " + ef + "."); }
        if (d.pagoEstado === "NO PAYMENT") {
          parts.push("Recuerde hacer su primer pago para activar la cobertura.");
        }
        var pend = d.line === "oc" ? pendingDocs(d) : [];
        if (pend.length) {
          var due = earliestDue(pend);
          parts.push("El Mercado pide documentos de " + pend.map(function (x) {
            return docCat(x.cat).label.toLowerCase() + (val(x.persona) ? " (" + first(x.persona) + ")" : "");
          }).join(", ") + (due ? " antes del " + due : "") + "; envíenoslos lo antes posible.");
        }
        if (d.line === "mc") { parts.push("Cuando reciba su tarjeta nueva, úsela desde esa fecha."); }
        break;
      case "cotizacion":
        if (d.polizas) {
          /* varias pólizas: cada plan con su prima */
          parts.push("Gracias por su tiempo. Le cotizamos " + lista(d.polizas.map(function (v) {
            var c = carrierShort(v.line, v.compania), p = planText(v), m = U.parseMoney(v.prima);
            return (c || p ? "el plan " + [c, p].filter(Boolean).join(" ") : "su " + productOf(v).sms) + (m ? " por " + m + " al mes" : "");
          })) + ". Avísenos si desea continuar con las aplicaciones.");
          break;
        }
        parts.push("Gracias por su tiempo. Le cotizamos " + (carrier || plan ? "el plan " + [carrier, plan].filter(Boolean).join(" ") : what) + (pay ? " por " + pay + " al mes" : "") + ". Avísenos si desea continuar con la aplicación.");
        break;
      case "cancelada":
        var ellos = d.line === "oc" ? deQuienes(d) : "";
        var cancelado = ellos ? "el seguro de Obamacare" + y + " de " + ellos : what;
        parts.push((cancelado.charAt(0).toUpperCase() + cancelado.slice(1)) + (carrier ? " con " + carrier : "") + " quedó cancelado según lo solicitado.");
        break;
    }

    var text = parts.join(" ");
    if (tel) { text += " Cualquier duda, llámenos al " + tel + "."; }
    else if (["enviada", "cancelada"].indexOf(O.id) >= 0) { text += " Cualquier duda, estamos a la orden."; }

    return text;
  }

  /* -------------------------------------------------------------- email --
     Email al cliente de una app de Obamacare enviada, en dos partes que se
     copian por separado: 1, la póliza y el plan; 2, lo que pide el Mercado
     (todo lo pedido, enviado o no) y la firma de quien habló con el cliente. */
  /* el saludo del email lleva el primer nombre del titular (o del cónyuge
     que aplica en su lugar): "Estimada Beatriz" */
  function emailHello(d, en) {
    var name = firstName(d);
    return en ? "Dear " + (name || "Client") : estimado(d) + (name || "Cliente");
  }
  function buildEmail(d, part) {
    var O = outcomeOf(d);
    if (d.line === "oc" && O.id === "pendiente" && d.revisaPlanes) { return part === 1 ? emailCotizacion(d) : ""; }
    if (d.line === "supp" && O.id === "cotizacion") { return part === 1 ? emailSuppQuote(d) : ""; }
    if (O.id !== "enviada") { return ""; }
    if (d.line === "supp") { return part === 1 ? emailSupp(d) : ""; }
    if (d.line !== "oc") { return ""; }
    var en = d.idioma === "en", lines = [];
    if (part === "subject") { return emailSubject(d, en); }
    if (part === "keep") { return emailKeep(d, en); }
    if (part === "cs") { return carrierTel(d); }
    if (part === 1) {
      var y = val(d.anio), carrier = carrierName("oc", d.compania), plan = planText(d, en);
      var ef = U.parseDate(d.efectiva), pay = U.parseMoney(d.prima), many = distinctPlans(d).length > 1;
      if (en) {
        lines.push(emailHello(d, true) + ":");
        lines.push("Attached are documents for your" + (y ? " " + y : "") + " policy" + (carrier ? " with " + carrier : "") + ", your application is complete.");
        if (ef) { lines.push("Effective date: " + ef); }
        if (plan) { lines.push((many ? "PLANS: " : "PLAN: ") + plan); }
        lines.push("Attached is a detailed description of your benefits with " + (many ? "these plans." : "this plan."));
        if (pay) { lines.push("Premium Monthly Payment: " + pay + primaGrupos(d, true)); }
      } else {
        lines.push(emailHello(d, false) + ":");
        lines.push("Adjunto documentos por su póliza" + (y ? " del " + y : "") + (carrier ? " con " + carrier : "") + ", ya la aplicación fue completada.");
        if (ef) { lines.push("Cobertura a partir del " + ef); }
        if (plan) { lines.push((many ? "PLANES: " : "PLAN: ") + plan); }
        lines.push(many ? "Adjuntamos detalles de beneficios de los planes" : "Adjuntamos detalles de beneficios del plan");
        if (pay) { lines.push("Prima Mensual: " + pay + primaGrupos(d)); }
      }
      return lines.join("\n");
    }
    var docs = docsOf(d);
    /* cada documento lleva el nombre de la persona para quien se pide, aunque
       sea una sola: en el hogar puede haber otros que no tienen que mandar nada */
    if (docs.length) {
      lines.push(en ? "MARKETPLACE IS REQUESTING:" : "MARKETPLACE SOLICITA:");
      docs.forEach(function (x) {
        var c = docCat(x.cat), due = U.parseDate(x.fecha);
        lines.push((en ? c.en : c.es) + (val(x.persona) ? " (" + first(x.persona) + ")" : "") +
                   (due ? (en ? ", Due Date " : ", fecha límite ") + due : ""));
      });
      lines.push("");
    }
    lines.push(en ? "Please feel free to contact us, if you have any questions or concerns." : "Por favor comuníquese con nosotros por cualquier duda.");
    lines.push("");
    lines.push(en ? "Best Regards," : "Saludos");
    if (val(d.firmaNombre)) { lines.push(U.titleCase(d.firmaNombre)); }
    return lines.join("\n");
  }

  /* La plantilla de Zoho del email de Obamacare ya trae el título «Favor
     tener en cuenta» y la franja de Customer Service: el agente solo pega el
     asunto, las dos líneas con la fecha, el teléfono y la compañía, y el
     teléfono de la franja. Un cambio de vida es ACTUALIZACION; una
     inscripción nueva o una renovación, APLICACION. */
  function emailSubject(d, en) {
    var y = /^\d{4}$/.test(val(d.anio)) ? val(d.anio) : (U.parseDate(d.efectiva) || U.today()).split("/")[2];
    var kind = d.gestion === "cambio" ? (en ? "UPDATE" : "ACTUALIZACION") : (en ? "APPLICATION" : "APLICACION");
    /* el asunto empieza con las iniciales de quien habló con el cliente */
    return (upper(d.talkerIni) || "XX") + ": " + kind + " - OBAMACARE " + y;
  }
  function emailKeep(d, en) {
    var ef = U.parseDate(d.efectiva) || "MM/DD/YYYY", tel = carrierTel(d) || "...........";
    var carrier = upper(carrierName("oc", d.compania)) || "LA COMPAÑÍA";
    return en ? [
      "If you have a monthly premium payment, please make sure you make your first payment before " + ef + " by calling " + tel,
      "In case you have not received your Insurance cards by your effective date, you need to contact " + carrier + " to verify your card's delivery status."
    ].join("\n") : [
      "Si su plan tiene prima a pagar, favor hacer el pago de la prima antes del " + ef + " llamando a " + tel,
      "En caso de no recibir sus tarjetas a la fecha de inicio de la cobertura, debera comunicarse con " + carrier + " para revisar el estatus del envío."
    ].join("\n");
  }
  /* El teléfono de Customer Service de la compañía del caso: el que trae My
     Plans & Programs (o se escribió); si no, el de la lista. Florida Blue
     solo tiene el de Florida: con una dirección de otro estado no se sabe. */
  function carrierTel(d) {
    var own = val(d.telCompania), digits = own.replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
    if (own) { return digits.length === 10 ? "(" + digits.slice(0, 3) + ") " + digits.slice(3, 6) + "-" + digits.slice(6) : own; }
    var e = carrierEntry("oc", val(d.compania));
    if (!e || !e.tel) { return ""; }
    var st = upper(d.direccion).match(/\b([A-Z]{2})\s+\d{5}(?:-\d{4})?\b/);
    return e.name === "FLORIDA BLUE" && st && st[1] !== "FL" ? "" : e.tel;
  }

  /* Email con la cotización de Obamacare cuando el cliente revisará los
     planes: un plan, varios de una compañía o varias compañías, cada una
     con sus planes y la prima de cada uno. */
  function emailCotizacion(d) {
    var plans = planesOf(d);
    if (!plans.length) { return ""; }
    var en = d.idioma === "en", groups = [], byCarrier = {};
    plans.forEach(function (p) {
      var c = upper(carrierName("oc", p.compania));
      if (!byCarrier[c]) { byCarrier[c] = { carrier: c, plans: [] }; groups.push(byCarrier[c]); }
      byCarrier[c].plans.push(p);
    });
    var many = plans.length > 1, carriers = groups.length > 1, lines = [];
    var only = carriers ? "" : groups[0].carrier;
    if (en) {
      lines.push(emailHello(d, true));
      lines.push(many ? "Attached are quotes for Insurance Health Plans" : "Attached is a quote for an Insurance Health Plan");
      lines.push(carriers ? "with the following companies:" : "with the following company:" + (only ? " " + only : ""));
    } else {
      lines.push(emailHello(d, false));
      lines.push("Adjunto cotizaciones para su plan médico a través de " +
        (carriers ? "las compañías:" : "la compañía:" + (only ? " " + only : "")));
    }
    groups.forEach(function (g, gi) {
      if (carriers || (many && gi === 0)) { lines.push(""); }
      if (carriers && g.carrier) { lines.push((en ? "Company: " : "Compañía: ") + g.carrier); }
      g.plans.forEach(function (p, pi) {
        if (many && !carriers && pi > 0) { lines.push(""); }
        if (val(p.plan)) { lines.push((en ? "Name of the plan: " : "NOMBRE DEL PLAN: ") + upper(p.plan)); }
        var pay = U.parseMoney(p.prima);
        if (pay) { lines.push((en ? "Monthly Premium Payment: " : "Prima Mensual: ") + pay); }
      });
    });
    var ef = U.parseDate(d.efectiva);
    if (ef) {
      if (many) { lines.push(""); }
      lines.push(en ? "Effective Date: " + ef : "Cobertura a partir del " + ef);
    }
    return lines.join("\n");
  }

  /* Email de una app de Suplementario enviada: una sola parte, con la
     compañía, el Policy #, la fecha efectiva y la prima. */
  function emailSupp(d) {
    var en = d.idioma === "en", lines = [];
    var carrier = carrierName("supp", d.compania), id = val(d.poliza);
    var ef = U.parseDate(d.efectiva), pay = U.parseMoney(d.prima);
    if (d.polizas) {
      /* varias pólizas: un bloque por póliza, con su producto y su compañía */
      lines.push(emailHello(d, en), "", en ? "We attached the applications for:" : "Se adjuntan las Aplicaciones a los Planes:");
      d.polizas.forEach(function (v) {
        var c = carrierName("supp", v.compania), n = val(v.poliza), f = U.parseDate(v.efectiva), m = U.parseMoney(v.prima);
        lines.push(policyName(v, en) + (c ? (en ? " - Company " : " - Compañía ") + c : ""));
        if (n) { lines.push("ID # " + n); }
        if (f) { lines.push((en ? "Effective date: " : "Cobertura a partir del ") + f); }
        if (m) { lines.push((en ? "Monthly Premium: " : "Prima Mensual: ") + m); }
        lines.push("");
      });
      if (en) { lines.push("Please feel free to contact us, if you have any questions or concerns.", "", "Best regards,"); }
      else { lines.push("Le llegarán por correo postal las pólizas, beneficios.", "Cualquier duda u observación se puede comunicar con nosotros.", "", "Saludos,"); }
    } else if (en) {
      lines.push(emailHello(d, true), "", "We attached the application for:");
      if (carrier) { lines.push("Company " + carrier); }
      if (id) { lines.push("ID # " + id); }
      if (ef) { lines.push("Effective date: " + ef); }
      if (pay) { lines.push("Monthly Premium: " + pay); }
      lines.push("Please feel free to contact us, if you have any questions or concerns.", "", "Best regards,");
    } else {
      lines.push(emailHello(d, false), "", "Se adjunta Aplicación al Plan:");
      if (carrier) { lines.push("Compañía " + carrier); }
      if (id) { lines.push("ID # " + id); }
      if (ef) { lines.push("Cobertura a partir del " + ef); }
      if (pay) { lines.push("Prima Mensual: " + pay); }
      lines.push("Le llegará por correo postal la póliza, beneficios.", "Cualquier duda u observación se puede comunicar con nosotros.", "", "Saludos,");
    }
    if (val(d.firmaNombre)) { lines.push(U.titleCase(d.firmaNombre)); }
    return lines.join("\n");
  }

  /* Email con la cotización de Suplementario, como las plantillas de la
     agencia (Accidente y Hospital): el plan y la compañía, la prima estimada
     y el brochure adjunto. Solo el texto: se pega en la plantilla. Los demás
     productos se nombran como en el SMS ("seguro dental"). */
  var QUOTE_PLAN = { Accident: ["Plan de Accidente", "Accident Plan"], Hospital: ["Plan de Hospital", "Hospital Plan"] };
  function emailSuppQuote(d) {
    var en = d.idioma === "en", P = productOf(d), q = QUOTE_PLAN[P.v] || [P.sms, P.smsEn];
    var carrier = carrierName("supp", d.compania), plan = val(d.plan), pay = U.parseMoney(d.prima);
    var what = (en ? q[1] : q[0]) + (plan ? " " + plan : "");
    var lines = [emailHello(d, en), ""];
    if (d.polizas) {
      /* varias pólizas: cada plan cotizado con su prima, y los brochures de todos */
      d.polizas.forEach(function (v, i) {
        var Pv = productOf(v), qv = QUOTE_PLAN[Pv.v] || [Pv.sms, Pv.smsEn];
        var c = carrierName("supp", v.compania), p = val(v.plan), m = U.parseMoney(v.prima);
        var w = (en ? qv[1] : qv[0]) + (p ? " " + p : "");
        if (i) { lines.push(""); }
        if (en) {
          lines.push("Here is your quote for the " + w + (c ? " from " + c : ""));
          if (m) { lines.push("Estimated Monthly Premium: " + m); }
        } else {
          lines.push("Se envía cotización del " + w + (c ? " de la compañía " + c : ""));
          if (m) { lines.push("Prima Mensual Estimada: " + m); }
        }
      });
      lines.push("");
      if (en) {
        lines.push("Attached are brochures with the plans' details and benefits (see attachment)", "",
          "The best savings are our best options!", "",
          "If you have any questions or comments, contact us right away to start your application.", "", "Best regards,");
      } else {
        lines.push("Envío Brochures con los detalles y beneficios de los planes (Ver adjunto)", "",
          "¡Los mejores ahorros son nuestras mejores opciones!", "",
          "Cualquier duda u observación se puede comunicar con nosotros de inmediato y hacer su aplicación.", "", "Saludos,");
      }
    } else if (en) {
      lines.push("Here is your quote for the " + what + (carrier ? " from " + carrier : ""));
      if (pay) { lines.push("Estimated Monthly Premium: " + pay); }
      lines.push("Attached is a brochure with the plan's details and benefits (see attachment)", "",
        "The best savings are our best options!", "",
        "If you have any questions or comments, contact us right away to start your application.", "", "Best regards,");
    } else {
      lines.push("Se envía cotización del " + what + (carrier ? " de la compañía " + carrier : ""));
      if (pay) { lines.push("Prima Mensual Estimada: " + pay); }
      lines.push("Envío Brochure con los detalles y beneficios del plan (Ver adjunto)", "",
        "¡Los mejores ahorros son nuestras mejores opciones!", "",
        "Cualquier duda u observación se puede comunicar con nosotros de inmediato y hacer su aplicación.", "", "Saludos,");
    }
    if (val(d.firmaNombre)) { lines.push(U.titleCase(d.firmaNombre)); }
    return lines.join("\n");
  }

  /* Caracteres y cantidad de mensajes. Con letras fuera del alfabeto GSM
     (á, í, ó, ú…) cada mensaje admite 70 caracteres en vez de 160. */
  var GSM = "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";
  function smsInfo(text) {
    var t = String(text || ""), gsm = true;
    for (var i = 0; i < t.length; i++) { if (GSM.indexOf(t.charAt(i)) < 0) { gsm = false; break; } }
    var single = gsm ? 160 : 70, multi = gsm ? 153 : 67;
    var parts = t.length <= single ? 1 : Math.ceil(t.length / multi);
    return { length: t.length, parts: t.length ? parts : 0, unicode: !gsm };
  }

  /* ----------------------------------------------------- nombres archivo -- */

  /* Con varias pólizas cada fila se nombra con lo de su póliza (n.view), y
     dos que quedan iguales (dos dentales de Cigna) llevan " (2)". */
  function buildFileNames(d) {
    var partes = [], seen = {};
    function partsOf(v) {
      for (var i = 0; i < partes.length; i++) { if (partes[i].v === v) { return partes[i].p; } }
      var p = fileParts(v);
      partes.push({ v: v, p: p });
      return p;
    }
    return networkOf(d).map(function (n) {
      var p = partsOf(n.view || d);
      var made = n.date === "app" || n.date === "elig";
      var when = made && p.oep ? p.planYear : U.yearMonth(p.dates[n.date] || p.base);
      var name = p.who + (n.k === "plans" ? p.groupNames : "") + " - " + n.file.replace("{carrier}", p.carrier).replace("{product}", p.product) + " " + when + (n.suffix || "");
      name = U.stripAccents(name).replace(/[\\/:*?"<>|]/g, "");
      if (d.polizas) {
        seen[name] = (seen[name] || 0) + 1;
        if (seen[name] > 1) { name += " (" + seen[name] + ")"; }
      }
      return { k: n.k, label: n.label, name: name };
    });
  }
  /* lo que lleva el nombre de los archivos de un caso (o de una póliza) */
  function fileParts(d) {
    var carrier = carrierShort(d.line, d.compania) || "Compania";
    var product = productOf(d).file;
    var who = U.stripAccents(docName(d)) || "Apellido, Nombre";
    /* My Plans & Programs con varios grupos: después del titular, el nombre
       de pila de cada miembro ("Mendez Rivas, Rosalba_Lucia_Tomas") */
    var groupNames = planFileNames(d);
    var base = U.parseDate(d.fecha) || U.today();
    var dates = {
      note: base,
      /* fuera del Open Enrollment, el App Summary y la carta de elegibilidad
         llevan el mes en que se hicieron: el que dice el documento y, si no
         lo dice, el de la nota */
      app: U.parseDate(d.fechaApp) || base,
      elig: U.parseDate(d.fechaElig) || base,
      effective: U.parseDate(d.efectiva) || base,
      soa: U.parseDate(d.soaFecha) || base,
      payment: U.parseDate(d.pagoFecha) || base,
      termination: U.parseDate(d.fechaTermino) || base
    };
    /* año del plan: el del campo, si no el de la cobertura y si no el de la nota */
    var planYear = /^\d{4}$/.test(val(d.anio)) ? val(d.anio) : dates.effective.split("/")[2];
    /* En el Open Enrollment (una nota del 1 de noviembre al 15 de enero), el
       App Summary y la carta de elegibilidad llevan solo el año del plan */
    var oep = !!oepStart(base);
    return { carrier: carrier, product: product, who: who, groupNames: groupNames, base: base, dates: dates, planYear: planYear, oep: oep };
  }
  /* "_Lucia_Tomas": los nombres de pila de los hijos solos o, en la app
     enviada con varios grupos, de los miembros de los grupos, en el
     orden de la página, menos el de quien da el nombre a los archivos. Cada
     miembro está en un solo grupo: dos hermanos que se llaman igual van los
     dos ("_Maria_Maria"). */
  function planFileNames(d) {
    /* con los hijos solos la página es de quienes tienen la cobertura: van
       sus nombres de pila, con un plan o varios, también al cancelar */
    /* un solo grupo: los archivos ya van a nombre de uno de ellos, como un +N */
    if (unSoloGrupo(d)) { return ""; }
    var hijos = reportLines(d).filter(function (r) { return r.propio; });
    if (hijos.length) {
      return [].concat.apply([], hijos.map(function (r) { return r.miembros; }))
        .map(function (m) { return "_" + U.stripAccents(m.first); }).join("");
    }
    var gs = gruposOf(d);
    if (!gs.length) { return ""; }
    var sp = quienNombra(d);
    var key = function (s) { return words(s).join(" "); };
    var estado = function (m) {
      if (!sp) { return titularDe(d, m); }
      var q = quienes(d, m), u = unico(q);
      if (!q) { return samePerson(sp.name, m) ? "quizas" : ""; }
      if (u >= 0) { return key(q.ps[u].name) === key(sp.name) ? "si" : ""; }
      return q.idx.some(function (j) { return key(q.ps[j].name) === key(sp.name); }) && samePerson(sp.name, m) ? "quizas" : "";
    };
    /* quien da el nombre a los archivos es un solo miembro, aunque otro se
       escriba igual ("NORA KENT" la cónyuge y "NORA KENT" su hija) */
    var todos = [];
    gs.forEach(function (g) { g.miembros.forEach(function (m) { todos.push(m); }); });
    var lead = cualEs(todos.map(estado)), out = [];
    todos.forEach(function (m, i) {
      if (i === lead) { return; }
      var fn = U.stripAccents(first(nombreMiembro(d, m)));
      if (fn) { out.push(fn); }
    });
    return out.length ? "_" + out.join("_") : "";
  }

  /* Los nombres con que se guardan los archivos de una clase (k). Fuera del
     Open Enrollment, el App Summary y la carta de elegibilidad, cada uno con
     su propia fecha (la que dice ese documento o, si no la dice, la de la
     nota), aunque haya dos en la nota; dos con el mismo nombre llevan
     " (2)", " (3)"… La fecha propia es la de la clase, también con la clave
     de una póliza (appsummary:p2). */
  var OWN_DATE = { appsummary: "fechaApp", eligibility: "fechaElig" };
  function saveNames(d, k, files) {
    var seen = {};
    return (files || []).map(function (f) {
      var field = OWN_DATE[kindOf(k)], dd = d;
      if (field) {
        dd = Object.assign({}, d);
        dd[field] = (f && f.res && f.res.fields && f.res.fields[field]) || "";
      }
      var hit = buildFileNames(dd).filter(function (x) { return x.k === k; })[0];
      var name = hit ? hit.name : "";
      seen[name] = (seen[name] || 0) + 1;
      return seen[name] > 1 ? name + " (" + seen[name] + ")" : name;
    });
  }

  /* ------------------------------------------ volver al año del plan --
     La versión 1.33.15 le puso a todo App Summary y carta de elegibilidad el
     mes en que se hizo, y renombró así los guardados con solo el año del
     plan ("Diaz, Beatriz - OC_App Summary 2027.pdf" pasó a "… 2026
     NOV.pdf"). Los de una app hecha en el Open Enrollment llevan solo el
     año: esto les devuelve ese nombre. */
  var MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
  var MONTH_DOC = new RegExp("^(.+ - OC_)(App Summary|EligibilityNotice) (20\\d{2}) (" + MONTHS.join("|") +
    ")((?: \\(\\d{1,3}\\))?\\.[A-Za-z0-9]{1,5})$");

  /* "Diaz, Beatriz - OC_App Summary 2026 NOV (2).pdf" -> { head: "Diaz,
     Beatriz - OC_", doc: "App Summary", kind: "appsummary", year: 2026,
     month: 11, tail: " (2).pdf" }; null si el nombre no es así */
  function monthDocName(name) {
    var m = MONTH_DOC.exec(String(name || ""));
    if (!m) { return null; }
    return { head: m[1], doc: m[2], kind: m[2] === "App Summary" ? "appsummary" : "eligibility",
      year: +m[3], month: MONTHS.indexOf(m[4]) + 1, tail: m[5] };
  }

  /* El año del plan de lo que se hace ese día: en el Open Enrollment, el del
     año que empieza (el 20 de noviembre de 2026, 2027); fuera de él, el del
     día. */
  function planYearOn(mdy) {
    var p = U.parseDate(mdy);
    return p ? +(oepStart(p) || p).slice(-4) : 0;
  }

  /* 1.33.15 salió el 30 de noviembre de 2026. Donde no pudo renombrar,
     copió, y la copia lleva como día en que se guardó el día del renombre.
     Desde ese día, un archivo con otro mes en el nombre es una de esas
     copias (o lo guardó 1.33.15 con la fecha del documento): ese día no dice
     cuándo se guardó, y vale el mes del nombre. */
  var RENAME_DAY = 20261130;
  function ymd(mdy) { var a = mdy.split("/"); return +a[2] * 10000 + +a[0] * 100 + +a[1]; }

  /* Qué vuelve al año del plan, una fila por archivo con el mes en el
     nombre. items: { name, path (la carpeta), fileDate (el día en que se
     guardó), docDate y docYear (la fecha y el año del plan que dice el
     documento, si se leyeron) }. El año es el del plan del día en que se
     guardó, el que tenía el nombre de antes (renombrar no cambia ese día);
     sin ese día, el del mes del nombre. Se marca lo que se hizo y se guardó
     en el Open Enrollment; lo hecho fuera ya está bien con el mes. Cuando el
     mes del nombre y el día en que se guardó no coinciden, o el documento
     dice otro año del plan (el de ese año, hecho en noviembre), se propone y
     hay que revisarlo. Nunca se propone un nombre que ya tiene otro archivo
     de la carpeta (sin mirar mayúsculas, como Windows), ni el mismo para
     dos. Cada fila: { name, path, kind, nuevo, hecho ("2026 NOV"), guardado,
     motivo (por qué no se marca), choque (no se puede marcar), marcar }. */
  function planUndo(items) {
    var names = {}, rows = [];
    function key(path, name) { return String(path || "") + "/" + String(name || "").toLowerCase(); }
    (items || []).forEach(function (it) { names[key(it.path, it.name)] = true; });
    (items || []).forEach(function (it) {
      var o = monthDocName(it.name);
      if (!o) { return; }
      var saved = U.parseDate(it.fileDate), doc = U.parseDate(it.docDate);
      var docYear = /^20\d{2}$/.test(String(it.docYear || "")) ? +it.docYear : 0;
      var hecho = o.year + " " + MONTHS[o.month - 1];
      function sameMonth(x) { return !!x && +x.slice(0, 2) === o.month && +x.slice(-4) === o.year; }
      if (saved && ymd(saved) >= RENAME_DAY && !sameMonth(saved)) { saved = ""; }
      /* el día en que se hizo, si se sabe: el del documento o el día en que
         se guardó, si son de ese mismo mes */
      var day = [doc, saved].filter(sameMonth)[0];
      /* en enero, el Open Enrollment llega hasta el 15 */
      var madeOep = o.month >= 11 ? true : o.month === 1 ? (day ? +day.slice(3, 5) <= 15 : null) : false;
      /* el plan de lo hecho ese mes: en noviembre y diciembre, el del año que
         empieza; en enero (dentro o fuera del Open Enrollment) y el resto
         del año, el del mismo año */
      var madeYear = o.month >= 11 ? o.year + 1 : o.year;
      var savedOep = saved ? !!oepStart(saved) : madeOep;
      var year = madeOep !== null && saved && savedOep ? planYearOn(saved) : madeYear;
      var otro = docYear && docYear !== year;
      var row = { name: it.name, path: it.path || "", kind: o.kind, nuevo: o.head + o.doc + " " + (otro ? docYear : year) + o.tail,
        hecho: hecho, guardado: saved ? U.yearMonth(saved) : "", motivo: "", choque: false, marcar: false };
      rows.push(row);
      if (names[key(row.path, row.nuevo)]) {
        row.motivo = "Ya hay un archivo con el nombre nuevo"; row.choque = true;
      } else if (madeOep === null) {
        row.motivo = "Es de enero y no se sabe si se hizo antes del 16 (Open Enrollment): revísalo";
      } else if (!madeOep && !savedOep) {
        row.motivo = "Se hizo en " + hecho + ", fuera del Open Enrollment: con el mes ya está bien";
      } else if (madeOep !== savedOep) {
        row.motivo = "Se hizo en " + hecho + " y se guardó en " + row.guardado + ": revísalo";
      } else if (otro) {
        row.motivo = "El documento dice el plan " + docYear + "; por el día en que se guardó sería " + year + ": revisa el año";
      } else if (madeYear !== year) {
        row.motivo = "Se hizo en " + hecho + " y se guardó en " + row.guardado + ": revisa el año";
      }
    });
    var dest = {};
    rows.forEach(function (r) {
      var k = key(r.path, r.nuevo);
      (dest[k] = dest[k] || []).push(r);
    });
    Object.keys(dest).forEach(function (k) {
      if (dest[k].length < 2) { return; }
      dest[k].forEach(function (r) {
        if (!r.choque) { r.motivo = "Otro archivo quedaría con el mismo nombre"; }
        r.choque = true;
      });
    });
    rows.forEach(function (r) { r.marcar = !!r.nuevo && !r.motivo; });
    return rows;
  }

  /* ------------------------------------------------------------- avisos -- */

  var SSN_RE = /\b\d{3}-\d{2}-\d{4}\b/;

  /* Desde el plan 2027 (ley H.R. 1, sección 71301) el subsidio del Mercado
     solo es para ciudadanos, residentes permanentes, Cuban/Haitian entrants
     y migrantes de COFA. Quien pide cobertura con otro estatus (permiso de
     trabajo u otro) se revisa: puede ser un Cuban/Haitian entrant. Sin año
     del plan todavía, se avisa igual. */
  function subsidioPorRevisar(d) {
    if (d.line !== "oc" || outcomeOf(d).id === "cancelada") { return []; }
    var y = /^\d{4}$/.test(val(d.anio)) ? +val(d.anio) : 0;
    if (y && y < 2027) { return []; }
    return personas(d).filter(function (p) { return p.cobertura && (p.estatus === "permiso" || p.estatus === "otro"); });
  }

  /* Lo que le falta al reporte (de una póliza, con varias). */
  function reportChecks(d) {
    var w = [], lineas = reportLines(d);
    if (d.codigoTipo === "Q" && !val(d.codigoQ) && lineas.some(function (r) { return !r.propio && r.code === "QXXXX"; })) {
      w.push("Reporte: falta el código Q del cliente.");
    }
    /* un solo grupo sin código todavía: el de cualquiera de ellos */
    lineas.forEach(function (r) {
      if (r.propio && r.code === "QXXXX") { w.push("Reporte: falta el código Q de " + listaO(r.nombresOpciones.length ? r.nombresOpciones : [r.first]) + "."); }
    });
    var porOrden = lineas.filter(function (r) { return r.porOrden; });
    if (porOrden.some(function (r) { return porOrden.some(function (o) { return o.first === r.first && val(o.compania) !== val(r.compania); }); })) {
      w.push("Reporte: My Plans & Programs escribe igual a dos personas (" + porOrden[0].first + "): revisa la compañía de cada línea.");
    }
    if (!val(d.compania)) { w.push("Reporte: falta la compañía."); }
    if (!val(d.anio)) { w.push("Reporte: falta el año del plan."); }
    return w;
  }

  /* Cosas que conviene revisar antes de copiar. No bloquean nada. */
  function warnings(d, noteText) {
    var O = outcomeOf(d), w = [];
    if (!val(d.ini)) { w.push("Elige quién hace la nota (arriba a la derecha)."); }
    if (!val(d.nombres) && !val(d.apellidos)) { w.push("Falta el nombre del cliente."); }
    /* My Plans & Programs solo trae el nombre de pila del titular que no
       aplica, y en una cancelación el de todos */
    else if (d.line === "oc" && titularOf(d) && (esCancelacion(d) || !titularOf(d).cobertura) && !quienNombra(d) &&
             val(d.nombres) && !val(d.apellidos)) {
      w.push("Falta el apellido del titular (va en el nombre de los archivos).");
    }
    if (d.line === "oc") {
      ingresoSinContar(d).forEach(function (p) {
        w.push("El ingreso de " + p.first + " (" + moneyShort(p.ingreso) + ") no suma al hogar: un dependiente solo cuenta si tiene que declarar impuestos (más de " +
               moneyShort(limiteDeclarar(d)) + " de trabajo; con ingresos de inversiones o trabajo propio el límite es menor).");
      });
      var revisar = subsidioPorRevisar(d);
      if (revisar.length) {
        var quien = revisar.map(function (p) { return p.first + " (" + estatusLabel(p.estatus, p.estatusOtro) + ")"; });
        w.push("Revisa el subsidio de " + (quien.length > 1 ? quien.slice(0, -1).join(", ") + " y " + quien[quien.length - 1] : quien[0]) +
               ": desde 2027 solo lo tienen los ciudadanos, los residentes permanentes, los Cuban/Haitian entrants y los migrantes de COFA.");
      }
    }
        if (Array.isArray(d.porElegir) && d.porElegir.length) { w.push("Elige o confirma: " + d.porElegir.join(", ") + "."); }
    var noChange = d.line === "mc" && O.id === "sincambio";
    if (noChange && !val(d.plan)) { w.push("Reporte: falta el nombre del plan."); }
    if (O.report && !noChange) {
      if (!d.polizas) { w.push.apply(w, reportChecks(d)); }
      else {
        /* varias pólizas: lo que les falta a todas se dice una vez; lo que le
           falta a una lleva su nombre ("Reporte: falta la compañía (Póliza 2).") */
        var porPoliza = d.polizas.map(reportChecks);
        porPoliza.forEach(function (list, i) {
          list.forEach(function (x) {
            var todas = porPoliza.every(function (l) { return l.indexOf(x) >= 0; });
            var txt = todas ? x : x.replace(/\.$/, "") + " (" + policyLabel(d.polizas[i], d.polizas) + ").";
            if (w.indexOf(txt) < 0) { w.push(txt); }
          });
        });
      }
    }
    /* Pendiente sin el titular: los archivos van a nombre de quien tiene el código Q */
    var pend = pendienteElige(d);
    if (pend && !codigoDe(pend.lead) && d.codigoTipo !== "New" && d.codigoTipo !== "Sin Code") {
      w.push("Archivos: falta el código Q de " + listaO(pend.opciones.map(function (p) { return p.first; })) + " (los archivos van a nombre de quien lo tiene).");
    }
    /* grupos en planes distintos: cada plan tiene su Summary of Benefits */
    if (appEnviada(d) && distinctPlans(d).length > 1) {
      w.push("Email: los grupos de cobertura tienen planes distintos (" + distinctPlans(d).join(", ") + "): adjunta el Summary of Benefits de cada uno.");
    }
    var T = taskById(d.taskId) || taskById(autoTaskId(d));
    if (T && T.pay && has(O, "pago") && !d.pagoEstado) {
      w.push("Task: falta la referencia de pago (PAYMENT, NO PAYMENT, PAYMENT NOT VERIFIED o NO PREMIUM).");
    }
    /* el task de vida solo sale si todas las pólizas son de vida */
    var vida = function (v) { return v.producto === "Life"; };
    if (d.polizas && d.polizas.some(vida) && !d.polizas.every(vida)) {
      w.push("Task: la póliza de Vida lleva su propio task: créalo en la pestaña Tasks.");
    }
    if (d.line === "oc" && O.id === "enviada") {
      docsOf(d).forEach(function (x) {
        if (!U.parseDate(x.fecha)) { w.push("Docs: falta la fecha límite de " + docCat(x.cat).label.toLowerCase() + (val(x.persona) ? " (" + first(x.persona) + ")" : "") + "."); }
      });
      if (!conCobertura(d).length) { w.push("Hogar: marca quién pide cobertura."); }
      var hd = parseInt(d.hogarDoc, 10);
      if (hd && hd !== enTaxes(d).length) { w.push("Hogar: el documento indica " + hd + " en los taxes y la lista tiene " + enTaxes(d).length + "."); }
    }
    if (d.line === "oc" && O.id === "enviada" && val(d.compania) && !carrierTel(d)) {
      w.push("Email: falta el teléfono de la compañía (" + carrierName("oc", d.compania) + "): escríbelo a mano en la plantilla, en Tener en cuenta y en Customer Service.");
    }
    if (d.line === "oc" && O.id === "cancelada" && !val(d.motivoCancel)) { w.push("Falta el motivo de la cancelación."); }
    if (d.line === "oc" && O.id === "cancelada" && d.tipoCancel === "terminated" && !U.parseDate(d.fechaTermino)) {
      w.push("Falta la fecha de terminación de la cobertura (va en el nombre del archivo).");
    }
    /* el SMS firma con el teléfono de la agencia del caso; sin él sale solo el directo */
    if (!O.noSms && !val(d.telefono)) {
      w.push("Falta el teléfono de la oficina de " + (val(d.oficina) || C.OFFICES[0]) + " en Ajustes: el SMS sale sin él.");
    }
    if (noteText && SSN_RE.test(noteText)) { w.push("La nota parece contener un número de Seguro Social. Quítalo antes de pegarla."); }
    return w;
  }

  /* ------------------------------------------------------------ fase 1 --
     Orden de "Copiar siguiente": nota, task, reporte, SMS y email, sin lo que
     la situación no muestra. */
  function copyOrder(d) {
    var O = outcomeOf(d), list = ["note", "task"];
    if (O.report) { list.push("report"); }
    /* el email de Obamacare en el orden de la plantilla: asunto, parte 1,
       Tener en cuenta, Customer Service y parte 2 */
    if (buildEmail(d, "subject")) { list.push("emailSubject"); }
    if (buildEmail(d, 1)) { list.push("email1"); }
    if (buildEmail(d, "keep")) { list.push("emailKeep"); }
    if (buildEmail(d, "cs")) { list.push("emailCs"); }
    if (buildEmail(d, 2)) { list.push("email2"); }
    /* el SMS le dice al cliente que revise su email: se manda al final,
       cuando el email ya salió */
    if (!O.noSms) { list.push("sms"); }
    return list;
  }

  /* Enlaces que abren el teléfono o el correo con el texto listo; sin un
     número de 10 dígitos o un email válido no hay enlace. */
  function smsLink(phone, text) {
    var digits = String(phone || "").replace(/\D/g, "");
    if (digits.length === 11 && digits.charAt(0) === "1") { digits = digits.slice(1); }
    if (digits.length !== 10) { return ""; }
    return "sms:+1" + digits + "?body=" + encodeURIComponent(text || "");
  }
  function mailtoLink(email, body) {
    var to = val(email);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) { return ""; }
    return "mailto:" + to + "?body=" + encodeURIComponent(String(body || "").replace(/\r?\n/g, "\r\n"));
  }

  /* Windows no admite \ / : * ? " < > | en un nombre de archivo, ni que
     termine en punto o espacio. */
  function safeFileName(name) {
    return String(name || "").replace(/[\\/:*?"<>|]/g, "-").replace(/[\s.]+$/, "").replace(/^\s+/, "");
  }

  /* Carpetas del Network: una general y, si hace falta, una propia por
     línea (por ejemplo una para OC y otra para MA). Una línea sin carpeta
     propia guarda en la general. */
  var NET_DIRS = ["general"].concat(Object.keys(C.LINES));
  /* Clases de archivo de una línea, cada una con su carpeta opcional: los
     documentos de su Network (los Docs Submitted son una sola clase) y, en
     OC, la Hoja de cambios. */
  function docKinds(line) {
    var L = C.LINES[line];
    if (!L) { return []; }
    var seen = {}, out = [];
    function push(k, label) { if (!seen[k]) { seen[k] = true; out.push({ k: k, label: label }); } }
    L.network.forEach(function (n) { push(n.k, n.label); });
    L.outcomes.forEach(function (o) { (o.network || []).forEach(function (n) { push(n.k, n.label.replace(/\s*\(.*\)$/, "")); }); });
    if (line === "oc") { push("hoja", "Hoja de cambios"); }
    return out;
  }
  /* "docsub:income:ANA" es de la clase "docsub" */
  function kindOf(k) { return String(k || "").split(":")[0]; }
  /* La carpeta de un archivo: la de su clase, la de su línea o la general */
  function netDirFor(dirs, line, kind) {
    var byKind = kind && dirs && line !== "general" && dirs[line + ":" + kindOf(kind)];
    if (byKind) { return { key: line + ":" + kindOf(kind), dir: byKind }; }
    var own = dirs && line !== "general" && dirs[line];
    if (own) { return { key: line, dir: own }; }
    return { key: "general", dir: (dirs && dirs.general) || null };
  }

  /* Pide permiso de escritura a cada carpeta, una tras otra, antes de
     guardar nada. Chrome solo muestra un aviso de permiso por clic (el
     aviso gasta el clic) y olvida los permisos tras unos días: una carpeta
     que necesita otro aviso no falla callada, rechaza con needsClick para
     que la herramienta pida volver a hacer clic. isActive dice si el clic
     sigue vigente (navigator.userActivation.isActive). */
  function grantDirs(dirs, isActive) {
    function needsClick(dir) {
      var e = new Error("clic"); e.needsClick = true; e.dirName = (dir && dir.name) || ""; return e;
    }
    return (dirs || []).reduce(function (p, dir) {
      return p.then(function () {
        return dir.queryPermission({ mode: "readwrite" }).then(function (state) {
          if (state === "granted") { return; }
          if (!isActive()) { throw needsClick(dir); }
          return dir.requestPermission({ mode: "readwrite" }).then(function (q) {
            if (q !== "granted") { throw new Error("permiso"); }
          }, function (e) {
            if (e && e.name === "SecurityError") { throw needsClick(dir); }
            throw e;
          });
        });
      });
    }, Promise.resolve());
  }

  /* ----------------------------------------- documento que no es del caso --
     Antes de usar un documento se compara con lo que ya tiene el caso: el
     cliente siempre; la compañía y los números de la aplicación solo si el
     documento es de la misma línea (un comprobante de pago no tiene línea y
     se compara con la compañía del caso). Devuelve los motivos, vacío si
     coincide o si no hay con qué comparar. */
  var NAME_SKIP = { DE: 1, DEL: 1, LA: 1, LAS: 1, LOS: 1, Y: 1 };
  function nameWords(s) {
    return U.stripAccents(val(s)).toUpperCase().split(/[^A-Z]+/).filter(function (w) { return w.length > 1 && !NAME_SKIP[w]; });
  }
  function disjoint(a, b) { return a.length && b.length && !a.some(function (w) { return b.indexOf(w) >= 0; }); }
  function fullName(n, a) { return val([val(n), val(a)].join(" ")).toUpperCase(); }
  function idKey(s) { return String(s == null ? "" : s).toUpperCase().replace(/[^A-Z0-9]/g, ""); }

  function sameCarrier(line, a, b) {
    var ea = carrierEntry(line, a), eb = carrierEntry(line, b);
    if (ea && eb) { return ea.name === eb.name; }
    var first = function (s) { return nameWords(s)[0] || ""; };
    return first(a) === first(b);
  }

  /* Mismo apellido, otro nombre de pila: hermanos, o dos clientes GARCIA. El
     nombre de pila son las palabras antes del primer apellido que comparten
     (así "JUAN" + "PABLO DIAZ" de splitName es JUAN PABLO). Es la misma
     persona si el nombre corto cabe en el largo, palabra por palabra: igual,
     o con una letra de tecleo en una palabra de 5 o más (MARIO y MARIA, LUIS y
     LUISA son otra). null: sin nombre de pila (una inicial) no se sabe. */
  function pilaAntes(full, comunes) {
    var w = nameWords(full).filter(function (x) { return !SUFFIX.test(x); }), i = 0;
    while (i < w.length && comunes.indexOf(w[i]) < 0) { i++; }
    return w.slice(0, i);
  }
  /* 2: la misma palabra; 1: una letra de tecleo; 0: otra */
  function palabraIgual(a, b) {
    if (a === b) { return 2; }
    if (a.replace(/[AOE]$/, "") === b.replace(/[AOE]$/, "")) { return 0; }
    return Math.min(a.length, b.length) >= 5 && casi(a, b) ? 1 : 0;
  }
  /* true, false, null (no se sabe) o "casi": cabe, pero solo con una letra
     de tecleo */
  function mismaPila(a, b, apellidosB) {
    var sb = nameWords(apellidosB), comunes = nameWords(a).filter(function (w) { return sb.indexOf(w) >= 0; });
    var x = pilaAntes(a, comunes), y = pilaAntes(b, comunes);
    if (!x.length || !y.length) { return null; }
    var corto = x.length <= y.length ? x : y, largo = corto === x ? y : x, tecleo = false;
    var cabe = corto.every(function (w) {
      var m = largo.reduce(function (best, z) { return Math.max(best, palabraIgual(w, z)); }, 0);
      if (m === 1) { tecleo = true; }
      return m > 0;
    });
    return cabe && tecleo ? "casi" : cabe;
  }
  /* El documento es de otra persona con el apellido del caso: no es el
     titular, ni nadie de Personas del hogar o de un documento ya usado del
     caso (conocidos: el App Summary a nombre del cónyuge), ni nombra al
     titular entre su gente, y si los dos tienen DOB no es el mismo (un
     apodo: PEPE y JOSE). Un nombre que solo se parece por una letra (ANDRES y
     ANDREA) con otro DOB también es otra persona. */
  function otroDelApellido(f, d) {
    var doc = fullName(d.nombres, d.apellidos), caso = fullName(f.nombres, f.apellidos);
    var tit = (f.personas || []).filter(function (p) { return p.titular; })[0] || {};
    var dc = U.parseDate(tit.dob), dd = U.parseDate(d.dob), otroDob = !!(dc && dd && dc !== dd);
    var igual = mismaPila(caso, doc, d.apellidos);
    if (igual === true || igual === null || (igual === "casi" && !otroDob)) { return false; }
    if (igual === "casi") { return true; }
    function cabe(r) { return r === true || r === "casi"; }
    function suyo(n) { return val(n) && cabe(mismaPila(n, doc, d.apellidos)); }
    if ((f.personas || []).some(function (p) { return !p.titular && suyo(p.nombre); }) || (f.conocidos || []).some(suyo)) { return false; }
    var gente = (d.personas || []).map(function (p) { return p.nombre; }).concat((d.docs || []).map(function (x) { return x.persona; }));
    if (gente.some(function (n) { return val(n) && cabe(mismaPila(n, caso, f.apellidos)); })) { return false; }
    return !(dc && dd && dc === dd);
  }

  /* El caso solo tiene el nombre de arriba de un My Plans & Programs que no
     es el de pila de ningún miembro (cuenta: { nombre, miembros, soloPila }),
     y puede ser un apellido de la familia ("Ruiz     Menu"). El documento es
     del caso si ese nombre es uno de sus apellidos y su titular, o alguien
     de su hogar, es uno de los miembros, escrito igual. No con la página de
     una cancelación, que solo trae nombres de pila. */
  function delHogarDeCuenta(cuenta, d) {
    if (!cuenta || cuenta.soloPila) { return false; }
    var head = nameWords(cuenta.nombre), sur = nameWords(d.apellidos);
    if (!head.length || !head.every(function (w) { return sur.indexOf(w) >= 0; })) { return false; }
    function keyOf(s) { return words(s).join(" "); }
    var keys = (cuenta.miembros || []).map(keyOf).filter(function (k) { return k.indexOf(" ") > 0; });
    var gente = [val(d.nombres) + " " + val(d.apellidos)].concat((d.personas || []).map(function (p) { return p.nombre; }));
    return gente.some(function (n) { return keys.indexOf(keyOf(n)) >= 0; });
  }

  /* Documentos de la nota (files) que cuentan al usar otro (except): los
     usados, no los apartados ni los usados con «Usar igual» */
  function usadoDelCaso(x, except) { return x !== except && !x.held && !x.force && !!x.seq && !!x.res && !!x.res.fields; }
  function sameKey(a, b) { return words(a).join(" ") === words(b).join(" "); }

  /* El caso de Obamacare solo tiene el nombre de arriba de un My Plans &
     Programs usado que no es el de pila de ningún miembro (titularCuenta),
     sin apellidos: ese nombre y los miembros de la página, para
     delHogarDeCuenta. Si no, null. */
  function cuentaDelCaso(f, files, except) {
    if (val(f.apellidos) || !val(f.nombres)) { return null; }
    var page = (files || []).filter(function (x) {
      if (!usadoDelCaso(x, except) || x.res.type !== "oc_plans") { return false; }
      var d = x.res.fields;
      return !!val(d.titularCuenta) && sameKey(d.titularCuenta, f.nombres);
    })[0];
    if (!page) { return null; }
    var d = page.res.fields;
    return { nombre: d.titularCuenta, miembros: U.parseList(d.miembros), soloPila: !!d.soloPila };
  }

  /* Los titulares de los otros documentos usados del caso que traen su
     nombre completo (el App Summary, la carta de elegibilidad), con la gente
     de su hogar, para titularMiembro */
  function titularesDocs(files, except) {
    var out = [];
    (files || []).forEach(function (x) {
      if (!usadoDelCaso(x, except) || (x.res.type !== "oc_app" && x.res.type !== "oc_elig")) { return; }
      var d = x.res.fields;
      if (!val(d.nombres) || !val(d.apellidos)) { return; }
      out.push({ nombre: val(d.nombres + " " + d.apellidos), personas: (d.personas || []).map(function (p) { return p.nombre; }) });
    });
    return out;
  }

  /* Usado un documento, ¿hay que volver a usar todos? Sí cuando el caso
     solo tenía el nombre de arriba de My Plans (cuenta, de cuentaDelCaso) y
     el documento le trajo otro, el del titular: así My Plans sabe si el
     titular es uno de sus miembros, como cuando ese documento se suelta
     antes. No mientras ya se vuelven a usar (ctx.reapplying), ni fuera de
     Obamacare (ctx.line). */
  function pideRelectura(f, cuenta, ctx) {
    ctx = ctx || {};
    return !ctx.reapplying && ctx.line === "oc" && !!cuenta && !sameKey(f.nombres, cuenta.nombre);
  }

  var DOC_IDS = [["confirmacion", "otro App ID"], ["appId", "otro número de aplicación"], ["poliza", "otra póliza"]];

  /* seen: la compañía con que se leyó antes un recibo (que no tiene línea
     propia). Releído para otra línea puede no encontrarla en su lista, y eso
     no lo hace del caso. */
  function docConflicts(f, line, res, seen) {
    var d = (res && res.fields) || {}, out = [];
    f = f || {};
    if (res && res.type === "pay" && !val(d.compania) && val(seen)) { d = Object.assign({}, d, { compania: val(seen) }); }
    var apCase = nameWords(f.apellidos), apDoc = nameWords(d.apellidos);
    var other = apCase.length && apDoc.length ? disjoint(apCase, apDoc) : disjoint(nameWords(f.nombres), nameWords(d.nombres));
    if (other && !apCase.length && delHogarDeCuenta(f.cuenta, d)) { other = false; }
    /* My Plans & Programs de un titular que no aplica: trae solo su nombre de
       pila (arriba) y los miembros. Es otro cliente si ni ese nombre es el
       del caso ni ningún miembro tiene sus apellidos (el caso puede estar a
       nombre del cónyuge que aplica); sin apellidos en el caso, si su nombre
       no es el de ningún miembro. JR, SR, II no son apellidos. */
    /* La de una terminación (soloPila) no trae apellidos: es otro cliente si
       ningún nombre del caso ni de su hogar es el titular de la cuenta ni un
       miembro */
    if (!other && d.soloPila) {
      var account = val(d.nombreCuenta) || val(d.titularCuenta);
      var ours = nameWords([f.nombres].concat((f.personas || []).map(function (p) { return p.nombre; })).join(" "));
      other = disjoint(ours, nameWords([account].concat(U.parseList(d.miembros)).join(" ")));
      if (other) { d = Object.assign({}, d, { nombres: account }); }
    } else if (!other && !apDoc.length && !nameWords(d.nombres).length && val(d.titularCuenta)) {
      var all = [], sur = [], mine = nameWords(f.nombres);
      U.parseList(d.miembros).forEach(function (m) {
        var w = nameWords(m).filter(function (x) { return !SUFFIX.test(x); });
        all = all.concat(w); sur = sur.concat(w.slice(1));
      });
      other = disjoint(mine, nameWords(d.titularCuenta)) && (apCase.length ? disjoint(apCase.filter(function (x) { return !SUFFIX.test(x); }), sur) : disjoint(mine, all));
      if (other) { d = Object.assign({}, d, { nombres: d.titularCuenta }); }
    } else if (!other && apCase.length && apDoc.length && (res.line || line) !== "supp" && !val(d.miembros) && otroDelApellido(f, d)) {
      /* en Suplementario la póliza puede asegurar solo a un hijo o al cónyuge,
         y una lista de miembros (My Plans & Programs) es de la familia */
      other = "pila";
    }
    if (other) {
      out.push("otro cliente (" + fullName(d.nombres, d.apellidos) + ", el caso es de " + fullName(f.nombres, f.apellidos) +
        (other === "pila" ? ", mismo apellido pero otro nombre" : "") + ")");
    }
    var sameLine = !res.line || res.line === line;
    if (sameLine && val(f.compania) && val(d.compania) && !sameCarrier(line, f.compania, d.compania)) {
      out.push("otra compañía (" + val(d.compania) + ", el caso es de " + val(f.compania) + ")");
    }
    if (res.line && res.line === line) {
      DOC_IDS.forEach(function (x) {
        var a = idKey(f[x[0]]), b = idKey(d[x[0]]);
        if (a && b && a !== b) { out.push(x[1] + " (" + val(d[x[0]]) + ", el caso tiene " + val(f[x[0]]) + ")"); }
      });
    }
    return out;
  }

  function isOtherClient(why) { return /^otro cliente/.test(why); }

  /* Un documento apartado por ser de otro cliente no pasa a ser el caso solo
     porque el caso se quedó sin nombre con qué compararlo (se quitó el
     documento que lo llenó): sigue apartado hasta «Usar igual». before: los
     motivos que tenía; why: los de ahora. Devuelve los motivos. */
  function keepOtherClient(before, why, f) {
    var prev = (before || []).filter(isOtherClient)[0];
    f = f || {};
    if (!prev || why.some(isOtherClient) || (val(f.nombres) && val(f.apellidos))) { return why; }
    return why.concat(prev.replace(/, el caso es de ([^)]*)\)$/, ", el caso era de $1)"));
  }

  /* «Usar igual» usa los datos del documento, pero no cambia el cliente, la
     compañía ni los números que el caso ya tiene: los llena solo si faltan.
     Así los demás documentos no se guardan con el nombre de otro. fill: los
     que faltaban al pulsar «Usar igual» (al volver a usar los documentos, el
     del caso los vuelve a llenar). Con otra compañía en el caso tampoco
     cambia el producto (productKeys: plan, prima, pago...). */
  var CASE_KEYS = ["nombres", "apellidos", "compania", "confirmacion", "appId", "poliza"];
  function keepCaseFields(f, fields, fill, productKeys) {
    var out = Object.assign({}, fields);
    f = f || {};
    var otra = val(out.compania) && val(f.compania) && nameWords(out.compania).join(" ") !== nameWords(f.compania).join(" ");
    CASE_KEYS.forEach(function (k) { if (k in out && (val(f[k]) || (fill && fill.indexOf(k) < 0))) { delete out[k]; } });
    if (otra) { (productKeys || []).forEach(function (k) { delete out[k]; }); }
    return out;
  }

  /* ------------------------------------------------------ hoja de cambios --
     Resumen de una página (Obamacare Pendiente) para el colaborador que
     completa la aplicación: se imprime o se guarda en PDF. `cambio` marca lo
     que quedó distinto de los documentos del proceso anterior, con la misma
     base que «Cambios» en la nota. */
  var SEXO = { a: "Femenino", o: "Masculino" };
  var PORTAL = { "HealthSherpa": "HEALTHSHERPA", "Portal de la compañía": "PORTAL DE LA COMPAÑÍA" };

  /* La hoja es para quien completa la aplicación: si el cliente revisará los
     planes todavía no hay aplicación que completar */
  function needsSheet(d) {
    return d.line === "oc" && outcomeOf(d).id === "pendiente" && !d.revisaPlanes;
  }

  function changeSheet(d) {
    var base = d.base || {}, list = Array.isArray(d.personas) && d.personas.length ? d.personas : [{ titular: true, taxes: true, cobertura: true }];
    var anio = /^\d{4}$/.test(val(d.anio)) ? val(d.anio) : "";
    var sel = planesOf(d).filter(function (p) { return p.sel; })[0] || (planesOf(d).length === 1 ? planesOf(d)[0] : null);
    var consent = d.net && d.net.consent ? "Recibida" : d.revisaPlanes ? "No enviada (revisará los planes)" : "Enviada";
    var contacto = CONTACTO.map(function (c) {
      var now = val(d[c.k]), was = val(base[c.k]);
      return { label: { direccion: "Dirección postal", clienteTel: "Teléfono", clienteEmail: "Email" }[c.k], value: now, cambio: !c.eq(now, was) };
    });
    contacto.push({ label: "Idioma", value: d.idioma === "en" ? "English" : "Spanish", cambio: false });
    var people = list.map(function (p) {
      var o = p.orig || {}, nuevo = !p.titular && !p.orig && !!d.hogarPdf && !!val(p.nombre);
      var name = p.titular ? U.titleCase(val(d.nombres) + " " + val(d.apellidos)) : U.titleCase(val(p.nombre));
      var dob = dateOrText(p.dob), est = estatusLabel(p.estatus, p.estatusOtro);
      var ing = U.moneyNumber(p.ingreso);
      var changed = function (k, now, was, eq) { return nuevo || (k in o ? !eq(now, was) : false); };
      return {
        nombre: name, titular: !!p.titular, nuevo: nuevo,
        dob: dob, sexo: SEXO[p.titular ? d.genero : p.sexo] || "",
        taxes: !!p.taxes, cobertura: !!p.cobertura, estatus: est,
        ingreso: ing ? U.parseMoney(p.ingreso) : (val(p.ingreso) ? "$0.00" : ""),
        cambio: {
          dob: nuevo || !same(dob, "dob" in o ? dateOrText(o.dob) : ""),
          taxes: changed("taxes", !!p.taxes, !!o.taxes, function (a, b) { return a === b; }),
          cobertura: changed("cobertura", !!p.cobertura, !!o.cobertura, function (a, b) { return a === b; }),
          estatus: nuevo || !same(est, "estatus" in o ? estatusLabel(o.estatus, o.estatusOtro) : ""),
          ingreso: changed("ingreso", ing, U.moneyNumber(o.ingreso), function (a, b) { return a === b; })
        }
      };
    }).filter(function (p) { return p.titular || p.nombre; });
    var total = ingresoHogar(d);
    var inicio = U.parseDate(d.efectiva) || (d.periodo === "OEP" && anio ? "01/01/" + anio : "");
    return {
      titulo: "Hoja de cambios · Verificación previa",
      fecha: U.parseDate(d.fecha) || U.today(),
      anio: anio, anioAnterior: anio ? String(+anio - 1) : "",
      portal: PORTAL[d.plataforma] || "MARKETPLACE",
      cliente: zohoName(d), codigo: d.codigoTipo === "Q" && !val(d.codigoQ) ? "" : reportCode(d),
      agente: U.titleCase(val(d.sheetAgente)), colaborador: U.titleCase(val(d.sheetColaborador)),
      npnAnterior: val(d.npnAnterior), npnSeleccionado: val(d.npnSeleccionado),
      consent: consent,
      plan: sel ? { nombre: [carrierName("oc", sel.compania), val(sel.plan)].filter(Boolean).join(" · "),
                    prima: U.parseMoney(sel.prima), inicio: inicio } : null,
      contacto: contacto,
      personas: people,
      quitados: (Array.isArray(d.quitados) ? d.quitados : []).filter(val).map(function (n) { return U.titleCase(n); }),
      total: total !== null ? U.parseMoney(String(total)) : "",
      archivo: safeFileName(U.stripAccents(docName(d) || "Apellido, Nombre") + " - OC_Change Sheet " + (anio || U.today().slice(-4)))
    };
  }

  /* La prima que sale del pago: sin prima en la aplicación ni escrita a
     mano, la prima es lo que se pagó (el primer mes). `calc`: la prima de
     ahora salió de aquí, y sigue al pago. Da la prima a poner, "" para
     quitarla o null si no se toca. En Medicare la prima va con su
     interruptor. */
  function primaDelPago(f, line, calc) {
    if (line === "mc" || (val(f.prima) && !calc)) { return null; }
    var monto = f.pagoEstado === "PAYMENT" ? U.parseMoney(f.pagoMonto) : "";
    if (monto) { return monto === f.prima ? null : monto; }
    return calc ? "" : null;
  }

  var api = {
    changeSheet: changeSheet, primaDelPago: primaDelPago,
    reportLines: reportLines, casillasQ: casillasQ,
    docConflicts: docConflicts, isOtherClient: isOtherClient, keepOtherClient: keepOtherClient, keepCaseFields: keepCaseFields, rereadEntry: rereadEntry,
    fileLine: fileLine, homeLine: homeLine, CASE_KEYS: CASE_KEYS, swapLine: swapLine, dropDocValues: dropDocValues, lineIdentity: lineIdentity,
    netSuffix: netSuffix, cobOf: cobOf, policyFilled: policyFilled, policyLabel: policyLabel, policyView: policyView, coverPolicy: coverPolicy,
    dropDocCob: dropDocCob, pickPolicy: pickPolicy, coverPlain: coverPlain,
    tablaAjena: tablaAjena, titularRows: titularRows,
    copyOrder: copyOrder, smsLink: smsLink, mailtoLink: mailtoLink, safeFileName: safeFileName,
    buildNote: buildNote, buildTask: buildTask, formatTask: formatTask, buildReport: buildReport,
    buildSms: buildSms, buildEmail: buildEmail, smsInfo: smsInfo, buildFileNames: buildFileNames, saveNames: saveNames, monthDocName: monthDocName, planUndo: planUndo, warnings: warnings, cambios: cambios,
    autoTaskId: autoTaskId, taskById: taskById, outcomeOf: outcomeOf, lineOf: lineOf, gestionOf: gestionOf,
    productOf: productOf, carrierShort: carrierShort, carrierName: carrierName, carrierOptions: carrierOptions,
    carrierChoice: carrierChoice, carrierFromChoice: carrierFromChoice, CARRIER_OTHER: CARRIER_OTHER, memberDelta: memberDelta, zohoName: zohoName, clientInitials: clientInitials,
    personas: personas, docsOf: docsOf, pendingDocs: pendingDocs, planesOf: planesOf, networkOf: networkOf, networkDocs: networkDocs, docKey: docKey,
    mergeDocs: mergeDocs, relinkDocs: relinkDocs, rowSource: rowSource, discarded: discarded, discardRow: discardRow, mergeMembers: mergeMembers, titularEnLista: titularEnLista, titularMiembro: titularMiembro, cuentaDelCaso: cuentaDelCaso, titularesDocs: titularesDocs, pideRelectura: pideRelectura,mergeHousehold: mergeHousehold, mergeReferidos: mergeReferidos, samePerson: samePerson, moveDocKey: moveDocKey, savableFiles: savableFiles, docAgent: docAgent,
    enTaxes: enTaxes, conCobertura: conCobertura, ingresoHogar: ingresoHogar, ingresoSinContar: ingresoSinContar, limiteDeclarar: limiteDeclarar, moneyShort: moneyShort,
    attachmentFiles: attachmentFiles, quotedNames: quotedNames, fplFor: fplFor, csrSuggest: csrSuggest, planHios: planHios,
    sobMatches: sobMatches, sobPick: sobPick, sobIdsIn: sobIdsIn,
    NET_DIRS: NET_DIRS, netDirFor: netDirFor, grantDirs: grantDirs, docKinds: docKinds, kindOf: kindOf, oepStart: oepStart, needsSheet: needsSheet, officeFor: officeFor
  };
  root.QA = root.QA || {};
  root.QA.notes = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
})(typeof window !== "undefined" ? window : globalThis);
