/* Q Agency Toolbox — pantalla.
   Mantiene un único estado (S) con los datos del caso; cada cambio vuelve a
   generar la nota, el task y el reporte. Los datos del cliente viven solo en
   memoria; en el navegador se guardan únicamente los ajustes (equipo, tema). */
(function () {
  "use strict";

  var C = window.QA.config, U = window.QA.util, N = window.QA.notes, X = window.QA.extract, R = window.QA.report;
  /* Consent y SOA para firmar (F ya nombra a los campos del formulario) */
  var FM = window.QA.forms;
  /* OCR sin internet para escaneos y capturas; null si no se cargó */
  var OCR = window.QA.ocr || null;
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) { e.className = cls; }
    if (text != null) { e.textContent = text; }
    return e;
  }
  function each(list, fn) { Array.prototype.forEach.call(list, fn); }
  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  /* ------------------------------------------------------------ ajustes */

  var STORE = "qa.toolbox.v1";
  var SETTINGS_VERSION = 2;

  function loadSettings() {
    var def = {
      v: SETTINGS_VERSION, autor: "", team: clone(C.TEAM), oficina: C.OFFICES[0], telefonos: {},
      botonRojo: true, sinAcentos: false, theme: "", line: "oc",
      /* número de la plantilla de DocuSeal de cada formulario (FM.TEMPLATES) */
      signTemplates: {},
      /* el código de firma de cada oficina (lo genera el servidor de firmas;
         viene en el archivo del equipo) */
      signCodes: {},
      /* nombre de cada carpeta del Network elegida, para avisar cuál falta
         si el navegador deja de tenerla */
      netDirNames: {},
      /* la carpeta de Summary of Benefits (solo se lee) */
      sobDirName: ""
    };
    try {
      var saved = JSON.parse(localStorage.getItem(STORE) || "null");
      if (saved && typeof saved === "object") {
        Object.keys(def).forEach(function (k) { if (k !== "v" && saved[k] !== undefined) { def[k] = saved[k]; } });
        /* un equipo ya guardado en este navegador se conserva tal cual */
        if (!Array.isArray(def.team) || !def.team.length) { def.team = clone(C.TEAM); }
      }
    } catch (e) { /* almacenamiento bloqueado: se sigue con los valores por defecto */ }
    if (!C.LINES[def.line]) { def.line = "oc"; }
    if (C.OFFICES.indexOf(def.oficina) < 0) { def.oficina = C.OFFICES[0]; }
    if (!def.telefonos || typeof def.telefonos !== "object") { def.telefonos = {}; }
    if (!def.signTemplates || typeof def.signTemplates !== "object") { def.signTemplates = {}; }
    if (!def.signCodes || typeof def.signCodes !== "object") { def.signCodes = {}; }
    if (!def.netDirNames || typeof def.netDirNames !== "object") { def.netDirNames = {}; }
    return def;
  }

  /* Si el navegador no deja guardar, se avisa una vez: los ajustes duran
     solo mientras la ventana esté abierta. */
  var saveWarned = false;
  function saveSettings() {
    try { localStorage.setItem(STORE, JSON.stringify(settings)); }
    catch (e) {
      if (saveWarned || typeof toast !== "function") { return; }
      saveWarned = true;
      toast("El navegador no dejó guardar los ajustes (" + ((e && e.name) || "error") + "): se perderán al cerrar la herramienta.");
    }
  }

  var settings = loadSettings();

  function memberByName(name) {
    var n = U.collapse(name).toLowerCase();
    if (!n) { return null; }
    for (var i = 0; i < settings.team.length; i++) {
      if (U.collapse(settings.team[i].name).toLowerCase() === n) { return settings.team[i]; }
    }
    return null;
  }
  function agentIniOf(m) { return m ? (m.agentIni || m.ini || "") : ""; }

  /* ------------------------------------------------------------- estado */

  function seasonDefaults() {
    var now = new Date(), m = now.getMonth() + 1, d = now.getDate();
    var aep = (m === 10 && d >= 15) || m === 11 || (m === 12 && d <= 7);
    var maOep = m >= 1 && m <= 3;
    var oep = m === 11 || m === 12 || (m === 1 && d <= 15);
    return { periodoMC: aep ? "AEP" : (maOep ? "OEP" : "SEP"), periodo: oep ? "OEP" : "SEP" };
  }

  function freshEdited() { return { note: false, task: false, report: false, sms: false, email1: false, email2: false, emailSubject: false, emailKeep: false, emailCs: false }; }
  /* las pólizas de Suplementario: la que se ve (cur), el número de la
     siguiente, su orden (la primera es la de siempre) y lo de las que no se
     ven (N.swapLine, sin casillas del Network) */
  function freshPol() { return { cur: 1, next: 2, orden: [1], otras: {} }; }

  function freshFields() {
    var season = seasonDefaults();
    return {
      fecha: U.today(), genero: "o",
      canal: "Call", modalidad: "presencial", anio: U.defaultPlanYear(),
      codigoTipo: "Q", gestion: "", periodo: season.periodo, plataforma: "MKPL",
      periodoMC: season.periodoMC, soaFecha: "", tienePrima: false, esCliente: true, obsTags: [], producto: "Dental",
      metodo: "TEXT", intento: "1", hora: "09:00", net: {}, taskId: "", taskOwner: "",
      talker: "", npnAgente: "", colaborador: "", prefijo: "",
      personas: [{ titular: true, parentesco: "Titular", taxes: true, cobertura: true, ingreso: "", estatus: "", dob: "" }],
      docs: [], planes: [], revisaPlanes: false, motivoCancel: "", motivoOtro: "", hogarDoc: "",
      /* grupos de cobertura de My Plans & Programs (dos o más planes en la
         misma aplicación; con uno, solo sus miembros, por cómo los escribe)
         y el titular como lo escribe esa página */
      grupos: [], titularPlan: "",
      /* compañía elegida en el selector (Obamacare y Medicare) y estado de BCBS of */
      companiaSel: "", bcbsEstado: "", tipoCancel: "cancelled", fechaTermino: "",
      direccion: "", clienteTel: "", clienteEmail: "", idioma: "es",
      /* Cambios: personas de un documento que se quitaron y si el hogar vino de un documento */
      quitados: [], hogarPdf: false,
      /* filas de documentos o planes cotizados que el agente borró */
      descartados: []
    };
  }

  var S = {
    line: settings.line,
    outcome: C.LINES[settings.line].outcomes[0].id,
    f: freshFields(),
    auto: {},      /* true: leído de un documento; "calc": calculado o por defecto */
    rank: {},      /* prioridad del documento que llenó cada campo */
    base: {},      /* valor que trajo un documento, para saber qué cambió */
    files: [],
    edited: freshEdited(),
    /* lo de cada pestaña de producto que no está abierta (N.swapLine) */
    stash: {},
    /* varias pólizas en Suplementario */
    pol: freshPol(),
    /* la hora ya se puso: "doc" con el primer documento, "user" a mano */
    horaFrom: "",
    /* campos de MUST_CHOOSE que el agente ya eligió o confirmó; también el
       resultado (outcome) y el proceso de una cancelación (gestionCancel) */
    chosen: {},
    /* el orden en que se usaron los documentos */
    seq: 0,
    /* el resultado y el proceso de antes de que un documento pusiera el suyo,
       y la línea de antes de que la cambiara */
    outcomeBase: null,
    lineBase: "",
    /* al volver a usar los documentos después de quitar uno */
    reapplying: false,
    dirty: false
  };

  function L() { return C.LINES[S.line]; }
  function O() { return N.outcomeOf({ line: S.line, outcome: S.outcome }); }
  function isOC(id) { return S.line === "oc" && (!id || O().id === id); }
  function isSupp(id) { return S.line === "supp" && (!id || O().id === id); }
  /* Medicare sin cambios: solo el nombre del plan, sin datos de Medicare */
  function mcSin() { return S.line === "mc" && O().id === "sincambio"; }

  /* --------------------------------------------------------- formulario */

  var GROUPS = [
    { id: "contacto", title: "Contacto" },
    { id: "cliente", title: function () { return { oc: "Hogar", supp: "Members" }[S.line] || "Cliente"; } },
    { id: "cancelacion", title: "Cancelación" },
    { id: "gestion", title: "Gestión" },
    { id: "plan", title: function () { return (isOC("pendiente") ? "Planes cotizados" : "Plan") + polTitle(); } },
    { id: "pago", title: function () { return "Pago" + polTitle(); } },
    { id: "docs", title: "Documentos que pide el Mercado", short: "Docs pedidos" },
    { id: "seguimiento", title: "Pendiente y próximo paso", short: "Seguimiento" },
    { id: "agente", title: function () { return S.line === "oc" ? "Agente y colaborador" : "Agente"; }, short: "Agente" },
    { id: "network", title: "Network: documentos y nombres de archivo", short: "Network" }
  ];

  var SEP_OC = ["Pérdida de cobertura", "Mudanza", "Matrimonio", "Nacimiento o adopción", "Divorcio o separación",
    "Cambio de ingresos", "Nuevo estatus migratorio o ciudadanía", "Pérdida de Medicaid o CHIP", "Salida del plan del empleador"];
  var SEP_MC = ["Dual / LIS (Medicaid o Extra Help)", "Mudanza", "Pérdida de cobertura", "Plan 5 estrellas",
    "Pérdida de Medicaid", "Condición crónica (C-SNP)", "Desastre declarado (FEMA)", "Salida de plan de empleador"];

  function quickDates() {
    return [
      { l: "Mañana", fn: function () { return U.addDays(U.today(), 1); } },
      { l: "+3 días", fn: function () { return U.addDays(U.today(), 3); } },
      { l: "+1 semana", fn: function () { return U.addDays(U.today(), 7); } },
      { l: "+2 semanas", fn: function () { return U.addDays(U.today(), 14); } },
      { l: "+1 mes", fn: function () { return U.addMonths(U.today(), 1); } }
    ];
  }

  function teamOptions(empty) {
    return [{ v: "", l: empty }].concat(settings.team.filter(function (t) { return t.name; })
      .map(function (t) { return { v: t.name, l: t.name + (t.ini ? " · " + t.ini : "") }; }));
  }
  /* Agentes con NPN, para elegir cuál se usó. Si un documento trae un agente
     que no está en el equipo, aparece también. */
  function npnOptions() {
    var out = [{ v: "", l: "Elige el agente" }];
    settings.team.forEach(function (t) { if (t.name && t.npn) { out.push({ v: t.name, l: t.name.toUpperCase() + " · " + t.npn }); } });
    var x = S.f.agenteExtra;
    if (x && (x.name || x.npn)) {
      out.push({ v: "__extra", l: (x.name ? x.name.toUpperCase() + (x.npn ? " · " + x.npn : "") : "NPN " + x.npn) + " (del documento)" });
    }
    return out;
  }

  /* Compañía en Obamacare y Medicare: la lista oficial de la agencia y «Otra»,
     que pide escribir el nombre. BCBS of pide además el estado. */
  function carrierSelectOptions() {
    return [{ v: "", l: "Elige la compañía" }]
      .concat(N.carrierOptions(S.line).map(function (o) { return { v: o.v, l: o.l }; }))
      .concat([{ v: N.CARRIER_OTHER, l: "Otra" }]);
  }
  function needsState(sel) { return N.carrierOptions(S.line).some(function (o) { return o.state && o.v === sel; }); }
  function otherCarrier(f) { return f.companiaSel === N.CARRIER_OTHER; }

  /* k        clave del control (única)
     store    clave en S.f si no es k (dos controles para el mismo dato)
     sec      sección (o lista de secciones) que debe estar activa
     lines    líneas en las que aplica (sin definir = todas)
     when     condición adicional sobre los datos
     w        ancho en la rejilla: w2, w3, full
     type     text, date, int, money, area, select, seg, check, slot (hora
              de media hora) o una lista: personas, docslist, planeslist
     sum      false: no va en el resumen de la sección cerrada */
  var FIELDS = [
    { k: "fecha", g: "contacto", type: "date", label: "Fecha de la nota" },
    { k: "anio", g: "contacto", type: "int", label: "Año del plan", max: 4 },
    { k: "canal", g: "contacto", type: "seg", label: "Canal", w: "w2", options: C.CHANNELS },
    { k: "hora", g: "contacto", type: "slot", label: "Hora de revisión del task", w: "w2",
      hint: "Se pone sola al cargar el primer documento. La nota lleva la hora exacta; el task, la hora en punto o y media de antes (9:13 → 9:00, 9:34 → 9:30)." },
    { k: "modalidad", g: "contacto", type: "select", label: "Modalidad de la cita", options: C.MODALIDADES,
      when: function (f) { return f.canal === "Appointment"; } },

    { k: "nombres", g: "cliente", sec: "cliente", type: "text", head: function () { return S.line !== "mc" ? "Titular" : ""; }, label: function () { return S.line !== "mc" ? "Nombre(s) del titular" : "Nombre(s)"; },
      w: "w2", upper: true, hint: "Como aparece en Zoho" },
    { k: "apellidos", g: "cliente", sec: "cliente", type: "text", label: "Apellido(s)", w: "w2", upper: true },
    { k: "genero", g: "cliente", sec: "cliente", type: "seg", label: "En la nota", w: "w2", sum: false,
      options: [{ v: "o", l: "el cliente" }, { v: "a", l: "la cliente" }] },
    { k: "codigoTipo", g: "cliente", sec: "cliente", type: "seg", label: "Código en Zoho", w: "w2",
      options: [{ v: "Q", l: "Código Q" }, { v: "New", l: "New" }, { v: "Sin Code", l: "Sin Code" }] },
    { k: "codigoQ", g: "cliente", sec: "cliente", type: "text", label: "Número Q", ph: "1234", prefix: "Q",
      when: function (f) { return f.codigoTipo === "Q"; } },
    { k: "esCliente", g: "cliente", sec: "cliente", type: "check", w: "w2", lines: ["mc"],
      label: "Es cliente (si no, el task es FOLLOW UP LEAD_INACTIVE CLIENT MC)", when: mcSin },
    { k: "direccion", g: "cliente", sec: "cliente", type: "text", head: "Dirección, teléfono y email", label: "Dirección", w: "full", lines: ["oc", "mc", "supp"],
      ph: "Calle, ciudad, estado y código postal", when: function () { return !isOC("cancelada"); } },
    /* en Medicare van al SOA y al texto para pedirlo en Cliq */
    { k: "clienteTel", g: "cliente", sec: "cliente", type: "text", w: "w2", mode: "tel", ph: "(305) 555-0100",
      label: function () { return S.line === "mc" ? "Teléfono del cliente" : "Teléfono del titular"; },
      when: function () { return !isOC("cancelada"); } },
    { k: "clienteEmail", g: "cliente", sec: "cliente", type: "text", w: "w2", mode: "email",
      label: function () { return S.line === "mc" ? "Email del cliente" : "Email del titular"; },
      when: function () { return !isOC("cancelada"); } },
    { k: "personas", g: "cliente", sec: "cliente", type: "personas", head: function () { return S.line === "supp" ? "Miembros" : "Personas del hogar"; }, w: "full", lines: ["oc", "supp"] },
    { k: "adicionales", g: "cliente", sec: "cliente", type: "text", label: "Miembros ±", lines: ["supp"],
      hint: "Para el reporte: +2, o -1 si se quitó" },
    { k: "mbi", g: "cliente", sec: "medicare", type: "text", head: "Medicare", label: "Número de Medicare (MBI)", w: "w2", upper: true, lines: ["mc"] },
    { k: "medicaid", g: "cliente", sec: "medicare", type: "text", label: "ID de Medicaid", w: "w2", lines: ["mc"], hint: "Solo si tiene Medicaid" },
    { k: "parteA", g: "cliente", sec: "medicare", type: "date", label: "Parte A efectiva", lines: ["mc"] },
    { k: "parteB", g: "cliente", sec: "medicare", type: "date", label: "Parte B efectiva", lines: ["mc"] },

    { k: "motivoCancel", g: "cancelacion", sec: "cancelacion", type: "select", label: "Motivo", w: "w2",
      options: function () { return [{ v: "", l: "Elige el motivo" }].concat(C.CANCEL_REASONS.map(function (r) { return { v: r, l: r }; })); } },
    { k: "motivoOtro", g: "cancelacion", sec: "cancelacion", type: "text", label: "¿Cuál?", w: "w2",
      when: function (f) { return f.motivoCancel === "Otro"; } },
    { k: "gestionC", store: "gestion", g: "cancelacion", sec: "cancelacion", type: "seg", label: "Proceso que se cancela", w: "full",
      options: [{ v: "nueva", l: "App nueva" }, { v: "renovacion", l: "Renovación" }, { v: "cambio", l: "Póliza activa (Life Change)" }] },
    { k: "tipoCancel", g: "cancelacion", sec: "cancelacion", type: "seg", label: "Tipo de cancelación", w: "w2", options: C.CANCEL_TYPES },
    { k: "efectivaC", store: "efectiva", g: "cancelacion", sec: "cancelacion", type: "date", label: "Cobertura desde",
      hint: "El archivo CANCELLED lleva este mes", when: function (f) { return f.tipoCancel !== "terminated"; } },
    { k: "fechaTermino", g: "cancelacion", sec: "cancelacion", type: "date", label: "Fecha de terminación",
      hint: "El archivo TERMINATED lleva este mes", when: function (f) { return f.tipoCancel === "terminated"; } },
    { k: "companiaSelC", store: "companiaSel", g: "cancelacion", sec: "cancelacion", type: "select", label: "Compañía", w: "w2",
      options: carrierSelectOptions },
    { k: "companiaC", store: "compania", g: "cancelacion", sec: "cancelacion", type: "text", label: "Nombre de la compañía", w: "w2",
      when: otherCarrier },
    { k: "npnAgenteC", store: "npnAgente", g: "cancelacion", sec: "cancelacion", type: "select", label: "Agente (NPN)", w: "w2",
      options: npnOptions, hint: "Va entre paréntesis en el reporte" },

    { k: "gestion", g: "gestion", sec: "proceso", type: "seg", label: "Tipo de gestión", w: "w3",
      options: function () { return L().gestiones.map(function (x) { return { v: x.v, l: x.label }; }); } },
    { k: "recuperado", g: "gestion", sec: "proceso", type: "check", label: "Cliente recuperado" },
    { k: "producto", g: "gestion", sec: "proceso", type: "select", label: "Producto", lines: ["supp"],
      options: C.LINES.supp.productos.map(function (p) { return p.v; }) },
    { k: "periodo", g: "gestion", sec: "proceso", type: "seg", label: "Enrollment Period", w: "w2", lines: ["oc"], options: ["OEP", "SEP", "None"] },
    { k: "motivoSep", g: "gestion", sec: "proceso", type: "text", label: "Motivo del SEP", w: "w2", lines: ["oc"], list: SEP_OC,
      when: function (f) { return f.periodo === "SEP"; } },
    { k: "plataforma", g: "gestion", sec: "proceso", type: "select", label: "Plataforma", lines: ["oc"],
      options: ["MKPL", "HealthSherpa", "Portal de la compañía"] },
    { k: "appId", g: "gestion", sec: "proceso", type: "text", lines: ["oc"], label: "ID de aplicación (ID#)",
      when: function () { return !isOC("pendiente"); } },
    { k: "cuentaMkpl", g: "gestion", sec: "proceso", type: "seg", label: "Cuenta MKPL", w: "w2", lines: ["oc"], clearable: true,
      options: [{ v: "si", l: "Creada" }, { v: "no", l: "No creada" }],
      when: function () { return isOC("enviada"); } },
    { k: "periodoMC", g: "gestion", sec: "proceso", type: "select", label: "Período de elección", lines: ["mc"],
      options: ["AEP", "OEP", "ICEP / IEP", "SEP"] },
    { k: "motivoSepMC", g: "gestion", sec: "proceso", type: "text", label: "Motivo del SEP", w: "w2", lines: ["mc"], list: SEP_MC,
      when: function (f) { return f.periodoMC === "SEP"; } },
    { k: "soaFecha", g: "gestion", sec: "proceso", type: "date", label: "Fecha del SOA", lines: ["mc"],
      hint: "La de la nota, si no se cambia" },
    { k: "anterior", g: "gestion", sec: "proceso", type: "text", label: "Plan anterior", w: "w2", lines: ["mc"],
      when: function (f) { return f.gestion === "cambio"; } },
    { k: "metodo", g: "gestion", sec: "contacto", type: "seg", label: "Se le envió", w: "w2", options: ["TEXT", "EMAIL", "LETTER"] },
    { k: "intento", g: "gestion", sec: "contacto", type: "int", label: "Intento #", max: 2 },

    { k: "planes", g: "plan", sec: "planes", type: "planeslist", w: "full", lines: ["oc"] },
    { k: "companiaSel", g: "plan", sec: "plan", type: "select", label: "Compañía", w: "w2", lines: ["oc", "mc"],
      options: carrierSelectOptions, when: function () { return !mcSin(); } },
    { k: "bcbsEstado", g: "plan", sec: "plan", type: "text", label: "Estado de BCBS", ph: "GA", max: 2, upper: true, lines: ["mc", "oc"],
      hint: "Dos letras", when: function (f) { return !mcSin() && needsState(f.companiaSel); } },
    /* el teléfono de Customer Service que trae My Plans & Programs: va en el email */
    { k: "telCompania", g: "plan", sec: "plan", type: "text", label: "Teléfono de la compañía", w: "w2", lines: ["oc"], ph: "(800) 352-2583",
      hint: "Va en el email (Tener en cuenta y Customer Service)", when: function () { return isOC("enviada"); } },
    /* Suplementario escribe la compañía; Obamacare y Medicare, solo con «Otra» */
    { k: "compania", g: "plan", sec: "plan", type: "text", w: "w2",
      label: function () { return S.line === "supp" ? "Compañía" : "Nombre de la compañía"; },
      list: function () { return S.line === "supp" ? C.CARRIERS.supp.map(function (c) { return c.name; }) : []; },
      when: function (f) { return !mcSin() && (S.line === "supp" || otherCarrier(f)); } },
    { k: "plan", g: "plan", sec: "plan", type: "text", label: "Nombre del plan", w: "w2",
      hint: function () { return S.line === "mc" ? "Con el contrato (H-PBP): Humana Gold Plus H1036-077 (HMO)" : ""; } },
    { k: "planId", g: "plan", sec: "plan", type: "text", label: "Plan ID", lines: ["oc"], ph: "49004FL0010031", upper: true, max: 17,
      hint: "Busca el Summary of Benefits", when: function () { return isOC("enviada"); } },
    { k: "estado", g: "plan", sec: "plan", type: "text", label: "Status", lines: ["oc"], list: ["Active", "Initial enrollment", "Unpaid binder", "Terminated"] },
    { k: "tienePrima", g: "plan", sec: "plan", type: "check", lines: ["mc"], label: "Tiene prima mensual (si no, Premium $0.00)",
      when: function () { return !mcSin(); } },
    { k: "prima", g: "plan", sec: "plan", type: "money", label: "Prima mensual",
      hint: function () { return S.line === "oc" ? "Lo que paga el cliente, ya con el subsidio" : ""; },
      when: function (f) { return S.line !== "mc" || (!!f.tienePrima && !mcSin()); } },
    { k: "efectiva", g: "plan", sec: ["plan", "planes"], type: "date",
      label: function () { return S.line === "oc" ? "Cobertura desde" : (isSupp("cotizacion") ? "Fecha efectiva estimada" : "Fecha efectiva"); },
      when: function () { return !mcSin(); } },
    { k: "revisaPlanes", g: "plan", sec: "planes", type: "check", w: "w3", lines: ["oc"],
      label: "Revisará los planes: se le envía o entrega la cotización" },
    { k: "poliza", g: "plan", sec: "plan", type: "text", label: "Policy #", lines: ["supp"], when: function () { return !isSupp("cotizacion"); } },
    { k: "plazo", g: "plan", sec: "plan", type: "text", label: "Periodo", ph: "3 years", lines: ["supp"],
      when: function (f) { return f.producto === "Short Term"; } },
    { k: "beneficiario", g: "plan", sec: "plan", type: "text", label: "Beneficiario", w: "w2", lines: ["supp"],
      ph: "Apellido, Nombre (parentesco)", when: function (f) { return f.producto === "Life" || f.producto === "Accident"; } },
    { k: "pcp", g: "plan", sec: "plan", type: "text", label: "PCP", w: "w2", lines: ["mc"], when: function () { return !mcSin(); } },
    { k: "pcpId", g: "plan", sec: "plan", type: "text", label: "ID del PCP", lines: ["mc"], when: function () { return !mcSin(); } },
    { k: "confirmacion", g: "plan", sec: "plan", type: "text", label: "App ID", lines: ["mc"], when: function () { return !mcSin(); } },
    { k: "afeccion", g: "plan", sec: "plan", type: "text", label: "Afección crónica que califica", w: "w2", lines: ["mc"], when: function () { return !mcSin(); } },
    { k: "cmd", g: "plan", sec: "plan", type: "check", w: "w2", lines: ["mc"], label: "Condiciones médicas diversas (task CMD)",
      when: function () { return O().task === "mc_mant" && !O().cancelled && !mcSin(); } },
    /* solo agrega su línea a la nota */
    { k: "hra", g: "plan", sec: "plan", type: "check", w: "w2", lines: ["mc"], label: "Se completó el HRA (Health Risk Assessment)" },

    { k: "pagoEstado", g: "pago", sec: "pago", type: "seg", label: "Estado del pago", w: "full",
      options: function () {
        /* Suplementario solo ofrece Pago confirmado y Pendiente de pago */
        var allowed = S.line === "supp" ? C.LINES.supp.pagos : null;
        return C.PAYMENT.filter(function (p) { return !allowed || allowed.indexOf(p.v) >= 0; })
          .map(function (p) { return { v: p.v, l: p.label, t: p.hint }; });
      }, clearable: true },
    { k: "pagoMonto", g: "pago", sec: "pago", type: "money", label: "Monto",
      when: function (f) { return f.pagoEstado === "PAYMENT" || f.pagoEstado === "NO PAYMENT"; } },
    { k: "pagoFecha", g: "pago", sec: "pago", type: "date",
      label: "Fecha del pago", hint: "Vacía, va la fecha de la nota",
      ph: function () { return U.parseDate(S.f.fecha) || U.today(); },
      when: function (f) { return f.pagoEstado === "PAYMENT"; } },
    { k: "pagoMetodo", g: "pago", sec: "pago", type: "select", label: "Método",
      options: function () { return [{ v: "", l: "—" }].concat(C.PAY_METHODS.map(function (m) { return { v: m, l: m }; })); },
      when: function (f) { return f.pagoEstado === "PAYMENT"; } },
    { k: "pagoConf", g: "pago", sec: "pago", type: "text", label: "No. de confirmación",
      when: function (f) { return f.pagoEstado === "PAYMENT"; } },
    { k: "autopay", g: "pago", sec: "pago", type: "seg", label: "AutoPay", options: ["On", "Off"], clearable: true,
      when: function (f) { return f.pagoEstado === "PAYMENT"; } },

    { k: "docs", g: "docs", sec: "docsreq", type: "docslist", w: "full", lines: ["oc"] },

    { k: "pendiente", g: "seguimiento", sec: "seguimiento", type: "text", label: "Pendiente", w: "full",
      ph: function () { return O().pendiente || "Ninguno"; } },
    { k: "proximo", g: "seguimiento", sec: "seguimiento", type: "text", label: "Próximo paso", w: "full",
      ph: function () { return (O().proximo || "").replace("{plataforma}", S.f.plataforma || "el Mercado"); } },
    { k: "fechaSeg", g: "seguimiento", sec: "seguimiento", type: "date", w: "full", quick: quickDates(),
      label: function () { return O().id === "cita" ? "Fecha de la cita" : "Fecha de seguimiento"; } },
    { k: "notas", g: "seguimiento", sec: "seguimiento", type: "area", label: "Observaciones", w: "full", rows: 2,
      ph: "Detalles del caso que no caben en los campos" },

    { k: "talker", g: "agente", sec: "agente", type: "select", label: "Habló con el cliente", w: "w2",
      options: function () { return teamOptions("—"); } },
    { k: "npnAgente", g: "agente", sec: "agente", type: "select", label: "Agente (NPN)", w: "w2",
      options: npnOptions, hint: "El NPN con el que se hace la app" },
    { k: "colaborador", g: "agente", sec: "agente", type: "select", label: "Colaborador", w: "w2", lines: ["oc"],
      hint: "Quién procesó la aplicación", options: function () { return teamOptions("—"); } }
  ];

  var FIELD = {};
  FIELDS.forEach(function (F) { FIELD[F.k] = F; });

  function resolve(v) { return typeof v === "function" ? v() : v; }
  function optList(F) {
    return (resolve(F.options) || []).map(function (o) { return typeof o === "string" ? { v: o, l: o || "—" } : o; });
  }

  function fillSeg(seg, options) {
    seg.textContent = "";
    options.forEach(function (o) {
      var b = el("button", null, o.l);
      b.type = "button"; b.dataset.v = o.v; b.setAttribute("role", "radio");
      if (o.t) { b.title = o.t; }
      seg.appendChild(b);
    });
  }

  function fillSelect(sel, options) {
    sel.textContent = "";
    options.forEach(function (o) { var op = el("option", null, o.l); op.value = o.v; sel.appendChild(op); });
  }

  function key(F) { return F.store || F.k; }

  function buildField(F) {
    var wrap = el("div", "fld" + (F.w ? " " + F.w : ""));
    wrap.dataset.k = F.k;
    var id = "f_" + F.k, ctl;

    if (F.type === "personas" || F.type === "docslist" || F.type === "planeslist") {
      wrap.appendChild(el("div", "list-box")).id = "list_" + F.k;
      return wrap;
    }

    if (F.type === "check") {
      wrap.classList.add("is-check");
      var lab = el("label", "check");
      ctl = el("input"); ctl.type = "checkbox"; ctl.id = id;
      lab.appendChild(ctl); lab.appendChild(el("span", null, resolve(F.label)));
      wrap.appendChild(lab);
      return wrap;
    }

    var label = el(F.type === "seg" ? "div" : "label", "field-label", resolve(F.label));
    label.title = resolve(F.label);
    if (F.type !== "seg") { label.htmlFor = id; }
    label.dataset.label = F.k;
    wrap.appendChild(label);

    if (F.type === "seg") {
      ctl = el("div", "seg");
      ctl.setAttribute("role", "radiogroup");
      ctl.dataset.seg = F.k;
      fillSeg(ctl, optList(F));
    } else if (F.type === "select") {
      ctl = el("select");
      fillSelect(ctl, optList(F));
    } else if (F.type === "area") {
      ctl = el("textarea"); ctl.rows = F.rows || 2;
    } else {
      ctl = el("input"); ctl.type = "text";
      if (F.type === "money") { ctl.inputMode = "decimal"; ctl.placeholder = "$0.00"; ctl.classList.add("num"); }
      if (F.type === "date") { ctl.placeholder = "MM/DD/AAAA"; ctl.classList.add("num"); }
      if (F.type === "int") { ctl.inputMode = "numeric"; ctl.classList.add("num"); }
      if (F.max) { ctl.maxLength = F.max; }
      if (F.mode) { ctl.inputMode = F.mode; }
      if (F.list) { ctl.setAttribute("list", "dl_" + F.k); }
    }
    if (F.type !== "seg") { ctl.id = id; }
    if (F.upper) { ctl.classList.add("upper"); }
    if (F.ph && typeof F.ph === "string") { ctl.placeholder = F.ph; }

    if (F.type === "slot") {
      wrap.appendChild(slotPicker(ctl, function () { return S.f.hora; }, function (v) {
        S.f.hora = v; S.horaFrom = "user"; touched("hora"); refresh();
      }));
    } else if (F.prefix) {
      var box = el("div", "with-prefix");
      box.appendChild(el("span", "prefix", F.prefix));
      box.appendChild(ctl);
      wrap.appendChild(box);
    } else {
      wrap.appendChild(ctl);
    }

    if (F.list) { var dl = el("datalist"); dl.id = "dl_" + F.k; wrap.appendChild(dl); }
    if (F.quick) {
      var q = el("div", "quick");
      F.quick.forEach(function (item, i) {
        var b = el("button", "chip-mini", item.l);
        b.type = "button"; b.dataset.quick = F.k; b.dataset.i = i;
        q.appendChild(b);
      });
      wrap.appendChild(q);
    }
    if (F.hint) { var h = el("span", "hint", resolve(F.hint)); h.dataset.hint = F.k; wrap.appendChild(h); }
    return wrap;
  }

  /* ------------------------------------------------------- hora (media hora)
     Se puede escribir (2, 230, 2:30pm, 14:30) o elegir en la cuadrícula.
     Flechas arriba/abajo suben o bajan media hora. */
  var SLOT_COLS = [{ t: "Mañana", from: 7, to: 11 }, { t: "Tarde", from: 12, to: 16 }, { t: "Noche", from: 17, to: 21 }];

  function slotPicker(input, get, set) {
    var wrap = el("div", "slot");
    input.classList.add("slot-input", "num");
    input.autocomplete = "off";
    input.setAttribute("aria-haspopup", "listbox");
    input.placeholder = "9:00 AM";
    var pop = el("div", "slot-pop");
    pop.hidden = true;
    SLOT_COLS.forEach(function (c) {
      var col = el("div", "slot-col");
      col.appendChild(el("span", "slot-head", c.t));
      for (var h = c.from; h <= c.to; h++) {
        [0, 30].forEach(function (m) {
          var v = U.pad2(h) + ":" + U.pad2(m);
          var b = el("button", null, U.timeLabel(v).replace(/ (AM|PM)$/, ""));
          b.type = "button"; b.dataset.slot = v; b.title = U.timeLabel(v); b.tabIndex = -1;
          col.appendChild(b);
        });
      }
      pop.appendChild(col);
    });
    wrap.appendChild(input);
    wrap.appendChild(pop);

    function show() {
      each(pop.querySelectorAll("[data-slot]"), function (b) { b.classList.toggle("on", b.dataset.slot === U.floorSlot(get())); });
      pop.hidden = false;
      input.setAttribute("aria-expanded", "true");
    }
    function hide() { pop.hidden = true; input.setAttribute("aria-expanded", "false"); }
    function commit(v) { if (v) { set(v); } input.value = U.timeLabel(get()); input.closest(".fld, .mini").classList.remove("bad"); }
    function typed() {
      if (!U.collapse(input.value)) { input.value = U.timeLabel(get()); return; }
      var v = U.parseClock(input.value);
      if (v) { commit(v); } else { input.closest(".fld, .mini").classList.add("bad"); }
    }
    function step(n) {
      var t = U.floorSlot(get()) || "09:00", mins = +t.slice(0, 2) * 60 + +t.slice(3) + n;
      mins = Math.max(0, Math.min(1410, mins));
      commit(U.pad2(Math.floor(mins / 60)) + ":" + U.pad2(mins % 60));
      show();
    }

    input.addEventListener("focus", function () { input.select(); show(); });
    input.addEventListener("click", show);
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowUp") { e.preventDefault(); step(30); }
      else if (e.key === "ArrowDown") { e.preventDefault(); step(-30); }
      else if (e.key === "Enter") { e.preventDefault(); typed(); hide(); }
      else if (e.key === "Escape") { input.value = U.timeLabel(get()); hide(); }
      else if (e.key === "Tab") { hide(); }
    });
    input.addEventListener("blur", function () { typed(); setTimeout(function () { if (document.activeElement !== input) { hide(); } }, 150); });
    /* mousedown en vez de click: así el campo no pierde el foco antes de tiempo */
    pop.addEventListener("mousedown", function (e) {
      var b = e.target.closest("[data-slot]");
      e.preventDefault();
      if (!b) { return; }
      commit(b.dataset.slot);
      hide();
    });
    document.addEventListener("mousedown", function (e) { if (!wrap.contains(e.target)) { hide(); } });
    input.value = U.timeLabel(get());
    return wrap;
  }

  /* ------------------------------------------------------------ listas
     Hogar, documentos que pide el Mercado y planes cotizados. Se vuelven a
     dibujar solo cuando cambia su estructura (agregar, quitar, abrir), para
     no perder el foco mientras se escribe. */

  function listItem(cls, i) { var d = el("div", cls); d.dataset.i = i; return d; }
  function itemInput(list, i, prop, value, opts) {
    opts = opts || {};
    var c = el(opts.area ? "textarea" : "input");
    if (!opts.area) { c.type = "text"; }
    c.value = value == null ? "" : value;
    c.dataset.list = list; c.dataset.i = i; c.dataset.prop = prop;
    if (opts.ph) { c.placeholder = opts.ph; }
    if (opts.cls) { c.className = opts.cls; }
    if (opts.listId) { c.setAttribute("list", opts.listId); }
    if (opts.mode) { c.inputMode = opts.mode; }
    if (opts.aria) { c.setAttribute("aria-label", opts.aria); }
    return c;
  }
  function itemSelect(list, i, prop, value, options, aria) {
    var c = el("select");
    fillSelect(c, options);
    c.value = value || "";
    c.dataset.list = list; c.dataset.i = i; c.dataset.prop = prop;
    if (aria) { c.setAttribute("aria-label", aria); }
    return c;
  }
  function labeled(text, control, cls) {
    var l = el("label", "mini" + (cls ? " " + cls : ""));
    l.appendChild(el("span", null, text));
    l.appendChild(control);
    return l;
  }
  function actBtn(act, i, text, cls, aria) {
    var b = el("button", cls || "icon-btn tiny", text);
    b.type = "button"; b.dataset.act = act; if (i != null) { b.dataset.i = i; }
    if (aria) { b.setAttribute("aria-label", aria); }
    return b;
  }

  function personLabel(p) {
    return p.titular ? (U.collapse((S.f.nombres || "") + " " + (S.f.apellidos || "")).toUpperCase() || "Sin nombre: escríbelo arriba") : (U.collapse(p.nombre).toUpperCase() || "Persona nueva");
  }

  function renderPersonas() {
    var box = $("list_personas");
    if (!box) { return; }
    box.textContent = "";
    var cancel = isOC("cancelada"), supp = S.line === "supp";
    var listEl = el("div", "people");
    S.f.personas.forEach(function (p, i) {
      var row = listItem("person" + (p.open ? " open" : "") + (toReview(p) ? " is-auto" : ""), i);
      var head = el("div", "person-head");
      var t = actBtn("toggle", i, "", "person-toggle");
      t.setAttribute("aria-expanded", p.open ? "true" : "false");
      t.appendChild(el("span", "chev"));
      var nm = el("span", "person-name", personLabel(p)); nm.dataset.nameFor = i;
      t.appendChild(nm);
      var rel = p.titular ? "Titular" : p.parentesco;
      if (rel) { t.appendChild(el("span", "person-rel", rel)); }
      head.appendChild(t);
      /* su código Q: se ve cuando la persona tiene su propia línea del reporte */
      if (!p.titular && !supp) {
        var qc = itemInput("personas", i, "codigoQ", p.codigoQ, { cls: "person-q num", ph: "Código Q", aria: "Código Q de " + personLabel(p) });
        qc.dataset.qFor = i; qc.hidden = true;
        qc.title = "Su código en Zoho para su línea del reporte (o New / Sin Code)";
        head.appendChild(qc);
      }
      var tg = el("div", "person-tags");
      if (!cancel && !supp) {
        var tx = actBtn("taxes", i, "Taxes", "tog" + (p.taxes ? " on" : ""));
        tx.setAttribute("aria-pressed", p.taxes ? "true" : "false"); tx.title = "Está en la declaración de impuestos";
        tg.appendChild(tx);
      }
      /* el MKPL la envió a Medicaid o CHIP: el botón apagado dice a cuál */
      var ref = !cancel && !supp && !p.cobertura && U.collapse(p.referido);
      /* en Suplementario, la cobertura de la póliza que se ve */
      var cubre = supp ? cubreAqui(p) : !!p.cobertura;
      var cv = actBtn("cobertura", i, cancel ? "Se cancela" : (ref || "Cobertura"), "tog" + (cubre ? " on" : "") + (ref ? " ref" : ""));
      cv.setAttribute("aria-pressed", cubre ? "true" : "false");
      cv.title = ref ? "El MKPL envió a " + personLabel(p) + " a " + ref + ": no pide cobertura del Mercado (clic para pedirla)"
        : cancel ? "Está en la póliza que se cancela" : (supp ? "Tiene cobertura" : "Pide cobertura");
      tg.appendChild(cv);
      if (!cancel && !supp) { var inc = el("span", "person-inc num", U.parseMoney(p.ingreso) ? U.parseMoney(p.ingreso).replace(/\.00$/, "") : ""); inc.dataset.incFor = i; tg.appendChild(inc); }
      head.appendChild(tg);
      head.appendChild(p.titular ? el("span", "person-gap") : actBtn("remove-person", i, "✕", "icon-btn tiny", "Quitar a " + personLabel(p)));
      row.appendChild(head);

      if (p.open) {
        var body = el("div", "person-body");
        if (p.titular) {
          body.appendChild(el("p", "hint person-note", "El nombre del titular se escribe arriba, como aparece en Zoho."));
        } else {
          body.appendChild(labeled("Nombre completo", itemInput("personas", i, "nombre", p.nombre, { cls: "upper", ph: "Nombre y apellido" }), "grow"));
        }
        if (supp) {
          body.appendChild(labeled("DOB", itemInput("personas", i, "dob", p.dob, { cls: "num", ph: "MM/DD/AAAA" }), "w-date"));
          row.appendChild(body);
          listEl.appendChild(row);
          return;
        }
        body.appendChild(labeled("Parentesco", itemSelect("personas", i, "parentesco", p.parentesco,
          [{ v: "", l: "—" }].concat(C.PARENTESCOS.map(function (r) { return { v: r, l: r }; })))));
        if (!cancel) {
          body.appendChild(labeled("Estatus en EE. UU.", itemSelect("personas", i, "estatus", p.estatus,
            [{ v: "", l: "—" }].concat(C.ESTATUS))));
          if (p.estatus === "otro") {
            body.appendChild(labeled("¿Cuál?", itemInput("personas", i, "estatusOtro", p.estatusOtro, { ph: "TPS, asilo…" })));
          }
          body.appendChild(labeled("DOB", itemInput("personas", i, "dob", p.dob, { cls: "num", ph: "MM/DD/AAAA" }), "w-date"));
          body.appendChild(labeled("Ingreso anual", itemInput("personas", i, "ingreso", p.ingreso, { cls: "num", ph: "$0", mode: "decimal" })));
          var checks = el("div", "person-checks");
          [["taxes", "En los taxes"], ["cobertura", "Pide cobertura"]].forEach(function (c) {
            var l = el("label", "check");
            var x = el("input"); x.type = "checkbox"; x.checked = !!p[c[0]];
            x.dataset.list = "personas"; x.dataset.i = i; x.dataset.prop = c[0];
            l.appendChild(x); l.appendChild(el("span", null, c[1]));
            checks.appendChild(l);
          });
          body.appendChild(checks);
        }
        row.appendChild(body);
      }
      listEl.appendChild(row);
    });
    box.appendChild(listEl);
    var foot = el("div", "list-foot");
    foot.appendChild(actBtn("add-person", null, "+ Agregar persona", "btn small"));
    var sum = el("span", "list-sum"); sum.id = "peopleSum";
    foot.appendChild(sum);
    box.appendChild(foot);
    if (supp) {
      box.appendChild(el("p", "hint people-hint", "La nota nombra a quienes tienen cobertura, por su nombre de pila."));
    } else if (!cancel) {
      box.appendChild(el("p", "hint people-hint",
        "Sale en la nota como «Cambios» lo que quede distinto de los documentos, y la dirección, teléfono, email, estatus y DOB que llenes."));
    }
    updatePeopleSummary();
  }

  function updatePeopleSummary() {
    var sum = $("peopleSum");
    if (!sum) { return; }
    var d = data(), ps = N.personas(d);
    /* un solo grupo sin código todavía: la casilla de cada uno, hasta que uno
       lo tiene; en Pendiente, sin reporte, también (decide los archivos) */
    var conLinea = N.casillasQ(d);
    each(document.querySelectorAll("[data-q-for]"), function (n) { n.hidden = conLinea.indexOf(+n.dataset.qFor) < 0; });
    var firsts = function (list) { return list.map(function (p) { return p.first; }).join(", "); };
    var tax = ps.filter(function (p) { return p.taxes; }), cov = ps.filter(function (p) {
      /* en Suplementario, quienes cubre la póliza que se ve */
      var src = S.line === "supp" && S.f.personas[p.idx];
      return src ? cubreAqui(src) : p.cobertura;
    });
    var inc = tax.reduce(function (s, p) { return s + (p.ingreso || 0); }, 0);
    sum.textContent = isOC("cancelada")
      ? "Se cancelan " + cov.length + (cov.length ? " (" + firsts(cov) + ")" : "")
      : S.line === "supp" ? "Cobertura " + cov.length + (cov.length ? " (" + firsts(cov) + ")" : "")
      : "Taxes " + tax.length + (tax.length ? " (" + firsts(tax) + ")" : "") + " · Cobertura " + cov.length +
        (cov.length ? " (" + firsts(cov) + ")" : "") + (inc ? " · Ingreso " + U.parseMoney(inc).replace(/\.00$/, "") : "");
    each(document.querySelectorAll("[data-name-for]"), function (n) {
      var p = S.f.personas[+n.dataset.nameFor];
      if (!p) { return; }
      n.textContent = personLabel(p);
      n.classList.toggle("empty", p.titular ? !U.collapse(S.f.nombres + S.f.apellidos) : !U.collapse(p.nombre));
    });
  }

  function catOptions() {
    return [{ v: "", l: "Elige qué pide" }].concat(C.MKPL_DOCS.map(function (c) { return { v: c.v, l: c.label }; }));
  }
  function personOptions() {
    return [{ v: "", l: "—" }].concat(S.f.personas.filter(function (p) { return p.titular ? U.collapse(S.f.nombres + S.f.apellidos) : U.collapse(p.nombre); })
      .map(function (p) { var n = personLabel(p); return { v: n, l: U.titleCase(n) }; }));
  }

  function renderDocs() {
    var box = $("list_docs");
    if (!box) { return; }
    box.textContent = "";
    if (!S.f.docs.length) {
      box.appendChild(el("p", "list-empty", S.f.net.eligibility ? "El Mercado no pide documentos. Si pide alguno, agrégalo aquí." : "Si el Mercado pide documentos, agrégalos aquí con su fecha límite."));
    }
    S.f.docs.forEach(function (x, i) {
      var cat = N.docsOf({ docs: [x] })[0] ? C.MKPL_DOCS.filter(function (c) { return c.v === x.cat; })[0] : null;
      var item = listItem("doc-item" + (x.enviado ? " sent" : "") + (x.auto ? " is-auto" : ""), i);
      var row = el("div", "doc-row");
      row.appendChild(labeled("Qué pide", itemSelect("docs", i, "cat", x.cat, catOptions()), "grow"));
      /* la persona que trajo un documento (Docs Submitted) aunque no esté en el hogar */
      var people = personOptions();
      if (U.collapse(x.persona) && !people.some(function (o) { return o.v === x.persona; })) { people.push({ v: x.persona, l: U.titleCase(x.persona) }); }
      row.appendChild(labeled("Persona", itemSelect("docs", i, "persona", x.persona, people)));
      row.appendChild(labeled("Fecha límite", itemInput("docs", i, "fecha", x.fecha, { cls: "num", ph: "MM/DD/AAAA" }), "w-date"));
      row.appendChild(actBtn("remove-doc", i, "✕", "icon-btn tiny", "Quitar este documento"));
      item.appendChild(row);
      var row2 = el("div", "doc-row2");
      var l = el("label", "check doc-sent");
      var c = el("input"); c.type = "checkbox"; c.checked = !!x.enviado;
      c.dataset.list = "docs"; c.dataset.i = i; c.dataset.prop = "enviado";
      l.appendChild(c); l.appendChild(el("span", null, "Enviado"));
      row2.appendChild(l);
      if (x.enviado) {
        var opts = [{ v: "", l: cat ? "¿Qué documento se envió?" : "Elige primero qué pide" }];
        if (cat) { cat.docs.forEach(function (d) { opts.push({ v: d, l: d }); }); }
        row2.appendChild(itemSelect("docs", i, "doc", x.doc, opts, "Documento enviado"));
      }
      item.appendChild(row2);
      box.appendChild(item);
    });
    var foot = el("div", "list-foot");
    foot.appendChild(actBtn("add-doc", null, "+ Agregar documento pedido", "btn small"));
    box.appendChild(foot);
  }

  function renderPlanes() {
    var box = $("list_planes");
    if (!box) { return; }
    if (!S.f.planes.length) { S.f.planes.push({ compania: "", plan: "", prima: "", sel: false }); }
    box.textContent = "";
    var dlId = "dl_planCarriers";
    var dl = el("datalist"); dl.id = dlId;
    /* se sugieren las compañías oficiales; otra se puede escribir */
    N.carrierOptions("oc").forEach(function (c) { var o = el("option"); o.value = c.v; dl.appendChild(o); });
    box.appendChild(dl);
    S.f.planes.forEach(function (p, i) {
      var item = listItem("plan-item" + (p.sel ? " sel" : "") + (p.auto ? " is-auto" : ""), i);
      item.appendChild(labeled("Compañía", itemInput("planes", i, "compania", p.compania, { cls: "upper", listId: dlId })));
      item.appendChild(labeled("Nombre del plan", itemInput("planes", i, "plan", p.plan), "grow"));
      item.appendChild(labeled("Prima mensual", itemInput("planes", i, "prima", p.prima, { cls: "num", ph: "$0.00", mode: "decimal" }), "w-money"));
      var sel = actBtn("select-plan", i, p.sel ? "✓ Seleccionado" : "Seleccionar", "btn small sel-btn" + (p.sel ? " on" : ""));
      sel.setAttribute("aria-pressed", p.sel ? "true" : "false");
      item.appendChild(sel);
      item.appendChild(S.f.planes.length > 1 ? actBtn("remove-plan", i, "✕", "icon-btn tiny", "Quitar este plan") : el("span", "person-gap"));
      box.appendChild(item);
    });
    var foot = el("div", "list-foot");
    foot.appendChild(actBtn("add-plan", null, "+ Agregar plan", "btn small"));
    box.appendChild(foot);
  }

  function renderLists() { renderPersonas(); renderDocs(); renderPlanes(); }

  /* Datos que casi nunca vienen en un documento y que importan mucho: van en
     rojo hasta que el agente elige una opción (aunque sea la que ya estaba)
     o confirma la sección. */
  var MUST_CHOOSE = ["canal", "codigoTipo", "periodo", "periodoMC"];
  function mustChoose(F) {
    var k = key(F);
    /* en Obamacare casi siempre se elige un estado del pago: se marca
       mientras esté vacío */
    if (k === "pagoEstado") { return S.line === "oc" && !S.f.pagoEstado; }
    return MUST_CHOOSE.indexOf(k) >= 0 && !S.chosen[k] && S.auto[k] !== true;
  }

  /* Una persona del hogar que llenó un documento queda en dorado hasta que se
     confirma (ok); si otro documento le trae un dato nuevo, vuelve a dorado. */
  function toReview(x) {
    return !!x && !x.ok && (!!x.auto || Object.keys(x.filled || {}).length > 0);
  }

  /* Confirma que lo leído de los documentos está bien, sin cambiarlo: en una
     sección (group) o en todo el formulario. */
  function confirmReviewed(group) {
    FIELDS.forEach(function (F) {
      if (group && F.g !== group) { return; }
      if (S.auto[key(F)] === true) { delete S.auto[key(F)]; }
      if (MUST_CHOOSE.indexOf(key(F)) >= 0 && fieldVisible(F)) { S.chosen[key(F)] = true; }
      if (Array.isArray(S.f[F.k])) {
        S.f[F.k].forEach(function (x) { if (x && typeof x === "object") { delete x.auto; if (F.k === "personas") { x.ok = true; } } });
      }
    });
    renderLists();
    refresh();
  }

  /* Cambio en un campo de una lista. */
  function listInput(t, committed) {
    var list = S.f[t.dataset.list], item = list && list[+t.dataset.i], prop = t.dataset.prop;
    if (!item) { return; }
    var v = t.type === "checkbox" ? t.checked : t.value;
    if (committed && prop === "ingreso") { v = U.parseMoney(v) || ""; t.value = v; }
    if (committed && prop === "prima") { v = U.parseMoney(v) || ""; t.value = v; }
    if (committed && (prop === "fecha" || prop === "dob")) {
      var dd = prop === "dob" ? U.parseBirth(v) : U.parseDate(v);
      t.closest(".mini").classList.toggle("bad", !!U.collapse(v) && !dd);
      if (dd || !U.collapse(v)) { v = dd; t.value = dd; }
    }
    if (committed && (prop === "nombre" || prop === "compania")) { v = U.collapse(v).toUpperCase(); t.value = v; }
    /* la fila de Docs Submitted sigue al documento aunque cambien su persona o su tipo */
    var keyBefore = t.dataset.list === "docs" ? N.docKey(item) : "";
    item[prop] = v;
    delete item.auto;
    /* elegir a una persona en un documento dice si es del titular */
    if (t.dataset.list === "docs" && prop === "persona") { item.titular = v === personLabel(S.f.personas[0]); }
    if (keyBefore) { N.moveDocKey(S.f, S.files, keyBefore, N.docKey(item)); }
    S.dirty = true;
    if (t.dataset.list === "personas") {
      if (prop === "taxes" || prop === "cobertura" || prop === "estatus") { renderPersonas(); }
      else if (prop === "ingreso") { var inc = document.querySelector('[data-inc-for="' + t.dataset.i + '"]'); if (inc) { inc.textContent = (U.parseMoney(v) || "").replace(/\.00$/, ""); } }
      if (committed && prop === "nombre") { renderDocs(); }
    }
    if (t.dataset.list === "docs" && (prop === "cat" || prop === "enviado")) { renderDocs(); }
    if (t.dataset.list === "planes" && item.sel) { copySelectedPlan(); }
    refresh();
  }

  /* El plan elegido pasa a la sección Plan, por si luego se envía la app. */
  function copySelectedPlan() {
    var p = S.f.planes.filter(function (x) { return x.sel; })[0];
    if (!p) { return; }
    S.f.compania = p.compania; S.f.plan = p.plan; S.f.prima = p.prima;
    syncCarrierChoice();
  }

  /* La opción del selector de compañía sale del nombre cuando este no lo
     escribió el agente: al leer un documento, al elegir un plan cotizado o
     al cambiar de línea. Lo leído queda en dorado en el selector o, con
     «Otra», en el campo del nombre. */
  function syncCarrierChoice() {
    var c = N.carrierChoice(S.line, S.f.compania);
    S.f.companiaSel = c.sel; S.f.bcbsEstado = c.state;
    if (S.auto.compania === true && c.sel && c.sel !== N.CARRIER_OTHER) { S.auto.companiaSel = true; }
    else { delete S.auto.companiaSel; }
  }

  /* El agente elige una compañía o escribe el estado de BCBS of. «Otra»
     empieza vacía, salvo que el nombre ya fuera de una compañía fuera de la lista. */
  function chooseCarrier() {
    var sel = S.f.companiaSel;
    if (sel === N.CARRIER_OTHER) {
      if (N.carrierChoice(S.line, S.f.compania).sel !== N.CARRIER_OTHER) { S.f.compania = ""; }
    } else {
      S.f.compania = N.carrierFromChoice(S.line, sel, S.f.bcbsEstado);
    }
    touched("compania");
    syncInputsLight();
  }

  function listAction(b) {
    var i = b.dataset.i != null ? +b.dataset.i : -1, act = b.dataset.act;
    var ps = S.f.personas;
    switch (act) {
      case "toggle": ps[i].open = !ps[i].open; renderPersonas(); return;
      /* `hand`: lo que el agente cambió a mano no lo vuelve a cambiar un documento */
      case "taxes": case "cobertura":
        /* en otra póliza de Suplementario, la cobertura es de esa póliza */
        if (act === "cobertura" && otraPolizaVisible()) {
          (ps[i].cob = ps[i].cob || {})[S.pol.cur] = { on: !cubreAqui(ps[i]), src: "hand" };
        } else { ps[i][act] = !ps[i][act]; (ps[i].hand = ps[i].hand || {})[act] = true; }
        delete ps[i].auto; renderPersonas(); break;
      case "remove-person":
        /* quitar a alguien que trajo un documento es un cambio */
        if (ps[i].orig && ps[i].orig.nombre) { S.f.quitados.push(ps[i].orig.nombre); }
        ps.splice(i, 1); renderPersonas(); renderDocs(); break;
      case "add-person":
        ps.forEach(function (p) { p.open = false; });
        var nueva = { nombre: "", parentesco: "", taxes: true, cobertura: true, ingreso: "", open: true };
        /* agregada en otra póliza: la cubre esa, no la primera */
        if (otraPolizaVisible()) { nueva.cobertura = false; nueva.cob = {}; nueva.cob[S.pol.cur] = { on: true, src: "hand" }; }
        ps.push(nueva);
        renderPersonas();
        var inp = document.querySelector('#list_personas [data-i="' + (ps.length - 1) + '"] input[data-prop="nombre"]');
        if (inp) { inp.focus(); }
        break;
      case "add-doc":
        S.f.docs.push({ cat: "", persona: U.collapse(S.f.nombres + S.f.apellidos) ? personLabel(ps[0]) : "", fecha: "", enviado: false, doc: "" });
        renderDocs();
        var sel = document.querySelector('#list_docs [data-i="' + (S.f.docs.length - 1) + '"] select[data-prop="cat"]');
        if (sel) { sel.focus(); }
        break;
      case "remove-doc": N.discardRow(S.f, S.f.docs[i]); S.f.docs.splice(i, 1); renderDocs(); break;
      case "add-plan": S.f.planes.push({ compania: "", plan: "", prima: "", sel: false }); renderPlanes(); break;
      case "remove-plan": N.discardRow(S.f, S.f.planes[i]); S.f.planes.splice(i, 1); renderPlanes(); break;
      case "select-plan":
        var on = !S.f.planes[i].sel;
        S.f.planes.forEach(function (p, j) { p.sel = on && j === i; });
        if (on) { copySelectedPlan(); }
        renderPlanes();
        break;
      default: return;
    }
    S.dirty = true;
    refresh();
  }

  function renderForm() {
    var form = $("form");
    form.textContent = "";
    GROUPS.forEach(function (G) {
      var sec = el("section", "card group");
      sec.id = "sec-" + G.id;
      sec.dataset.group = G.id;
      var head = el("div", "group-head");
      /* la cabecera abre y cierra la sección; cerrada, muestra su resumen */
      var h3 = el("h3", "group-title");
      var tog = el("button", "group-toggle");
      tog.type = "button"; tog.dataset.toggle = G.id;
      tog.setAttribute("aria-expanded", "true"); tog.setAttribute("aria-controls", "body-" + G.id);
      var t = el("span", "group-name"); t.dataset.title = G.id;
      tog.appendChild(t);
      tog.appendChild(el("span", "group-sum")).dataset.sum = G.id;
      var chev = el("span", "group-chev"); chev.setAttribute("aria-hidden", "true");
      chev.innerHTML = '<svg viewBox="0 0 20 20" width="18" height="18"><path d="m5 8 5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
      tog.appendChild(chev);
      h3.appendChild(tog);
      head.appendChild(h3);
      var badge = el("span", "review"); badge.hidden = true;
      head.appendChild(badge);
      /* confirma lo dorado de esta sección aunque no haya que cambiar nada */
      var ok = el("button", "link-btn review-ok", "Están bien");
      ok.type = "button"; ok.hidden = true;
      ok.title = "Quita el dorado de esta sección: los datos leídos están bien";
      ok.addEventListener("click", function () { confirmReviewed(G.id); reviewNext(G.id); });
      head.appendChild(ok);
      sec.appendChild(head);
      /* group-body anima la altura (filas 0fr ↔ 1fr); group-inner recorta el contenido */
      var body = el("div", "group-body"); body.id = "body-" + G.id;
      var inner = body.appendChild(el("div", "group-inner"));
      var grid = el("div", "grid");
      FIELDS.filter(function (F) { return F.g === G.id; }).forEach(function (F) {
        /* un sub-título separa las partes de una sección larga (Hogar: titular, contacto, personas) */
        if (F.head) { var sh = grid.appendChild(el("div", "sub-head", resolve(F.head))); sh.dataset.headFor = F.k; }
        grid.appendChild(buildField(F));
      });
      if (G.id === "network") {
        grid.id = "netGrid"; grid.className = "net";
        inner.appendChild(el("p", "hint net-hint", "Marca lo que guardaste: sale en la nota. El nombre ya viene en el formato de NOMBRE DE ARCHIVOS."));
      }
      inner.appendChild(grid);
      if (G.id === "network") {
        var foot = el("div", "net-foot"); foot.id = "netFoot"; foot.hidden = true;
        var all = el("button", "btn small", "Guardar todo en el Network"); all.type = "button"; all.id = "netSaveAll";
        foot.appendChild(all);
        var where = el("span", "muted"); where.id = "netWhere";
        foot.appendChild(where);
        inner.appendChild(foot);
        var att = el("div", "attach"); att.id = "attachBox"; att.hidden = true;
        inner.appendChild(att);
      }
      sec.appendChild(body);
      form.appendChild(sec);
    });
    updateGroupTitles();
  }

  function updateGroupTitles() {
    GROUPS.forEach(function (G) {
      var sec = $("sec-" + G.id), t = resolve(G.title);
      sec.querySelector("[data-title]").textContent = t;
      sec.dataset.rail = G.short || t;
    });
  }

  /* --------------------------------------------- secciones que se cierran --
     Varias pueden estar abiertas. Cuáles, se elige solo en momentos
     tranquilos (nota nueva, documento leído, cambio de línea o situación),
     nunca mientras se escribe: sin documentos, todas (se llena desde cero);
     al leer un documento, las que tienen algo por revisar o elegir. El
     agente abre o cierra cada una con su cabecera, o todas a la vez. */
  var openSet = {}, autoOpenNext = true;
  function shownGroups() {
    return Array.prototype.filter.call($("form").querySelectorAll(".group"), function (g) { return !g.hidden; });
  }
  function applyOpen() {
    each($("form").querySelectorAll(".group"), function (g) {
      var open = !!openSet[g.dataset.group];
      g.classList.toggle("is-closed", !open);
      g.querySelector(".group-toggle").setAttribute("aria-expanded", open ? "true" : "false");
    });
    var all = shownGroups().every(function (g) { return openSet[g.dataset.group]; });
    $("btnOpenAll").textContent = all ? "Cerrar todo" : "Abrir todo";
  }
  var OPEN_MS = 240, reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)");
  function smooth() { return reduceMotion && reduceMotion.matches ? "auto" : "smooth"; }
  /* instant: sin animación (el carril ya mueve la página con su propio desplazamiento) */
  function openSection(id, keepInView, instant) {
    var form = $("form");
    if (id) { openSet[id] = true; }
    if (instant) { form.classList.add("no-anim"); }
    applyOpen();
    if (instant) { void form.offsetHeight; form.classList.remove("no-anim"); }
    var sec = id && $("sec-" + id);
    if (keepInView && sec) {
      setTimeout(function () {
        var top = sec.getBoundingClientRect().top;
        if (top < 120 || top > window.innerHeight - 80) { window.scrollTo({ top: window.scrollY + top - 128, behavior: smooth() }); }
      }, instant ? 0 : OPEN_MS + 20);
    }
  }
  function toggleSection(id) {
    if (openSet[id]) { delete openSet[id]; applyOpen(); } else { openSection(id, true); }
  }
  function toggleAll() {
    var shown = shownGroups(), all = shown.every(function (g) { return openSet[g.dataset.group]; });
    openSet = {};
    if (!all) { shown.forEach(function (g) { openSet[g.dataset.group] = true; }); }
    applyOpen();
  }
  /* "Están bien" en una sección: la cierra y va a la siguiente que tiene algo
     por revisar o elegir, con el cursor en su primer dato pendiente. Sin
     ninguna pendiente, el foco vuelve a la cabecera de la sección. */
  function reviewNext(from) {
    var shown = shownGroups();
    var at = shown.map(function (g) { return g.dataset.group; }).indexOf(from);
    var order = shown.slice(at + 1).concat(shown.slice(0, Math.max(at, 0)));
    var next = order.filter(function (g) { return +g.dataset.pending > 0; })[0];
    if (!next) {
      var own = $("sec-" + from), tog = own && own.querySelector(".group-toggle");
      if (tog) { tog.focus(); }
      return;
    }
    /* se cierra sin animación: lo de abajo sube ya y el desplazamiento cae bien */
    delete openSet[from];
    var form = $("form");
    form.classList.add("no-anim"); applyOpen(); void form.offsetHeight; form.classList.remove("no-anim");
    var target = pendingUnits().filter(function (u) { return next.contains(u); })[0];
    if (target) { goToUnit(target); } else { openSection(next.dataset.group, true); }
  }
  function autoOpen(kind) {
    var shown = shownGroups(), pend = shown.filter(function (g) { return +g.dataset.pending > 0; });
    if (!S.files.length) { openSet = {}; shown.forEach(function (g) { openSet[g.dataset.group] = true; }); }
    else if (kind === "docs" && pend.length) { openSet = {}; pend.forEach(function (g) { openSet[g.dataset.group] = true; }); }
    else if (!shown.some(function (g) { return openSet[g.dataset.group]; })) { (pend.length ? pend : shown).forEach(function (g) { openSet[g.dataset.group] = true; }); }
    applyOpen();
  }

  /* ------------------------------------------------------ revisar uno a uno --
     Lo pendiente, en el orden de la página: cada campo dorado o por elegir,
     con el formato mal, y cada fila dorada de una lista (persona, documento,
     plan). La barra de arriba del formulario lleva de uno al siguiente; con
     el cursor en uno pendiente, "Bien, siguiente" (Alt + Enter) lo confirma. */
  var UNIT_SEL = ".fld.is-auto, .fld.is-choose, .fld.bad, .list-box .is-auto[data-i]";
  function isRow(u) { return u.matches(".list-box .is-auto[data-i], .list-box [data-i]") && !u.matches(".fld"); }
  function pendingUnits() {
    return shownGroups().reduce(function (out, g) {
      return out.concat(Array.prototype.filter.call(g.querySelectorAll(UNIT_SEL), function (u) {
        var f = u.closest(".fld"); return !u.hidden && !(f && f.hidden);
      }));
    }, []);
  }
  function unitControl(u) {
    return u.querySelector(".seg .on") || u.querySelector("input:not([type=checkbox]), select, textarea, .seg button, .person-toggle, input, button");
  }
  function goToUnit(u) {
    var g = u.closest(".group");
    if (g && !openSet[g.dataset.group]) { openSection(g.dataset.group, false, true); }
    var r = u.getBoundingClientRect();
    if (r.top < 130 || r.bottom > window.innerHeight - 40) {
      window.scrollTo({ top: window.scrollY + r.top - window.innerHeight / 3, behavior: smooth() });
    }
    var c = unitControl(u);
    if (c) { c.focus({ preventScroll: true }); }
  }
  /* quita el dorado (o el "elígelo") de un solo campo o fila */
  function confirmUnit(u) {
    if (isRow(u)) {
      var box = u.closest(".list-box"), list = S.f[box.id.replace(/^list_/, "")], x = list && list[+u.dataset.i];
      if (x && typeof x === "object") { delete x.auto; if (box.id === "list_personas") { x.ok = true; } }
      renderLists();
    } else {
      var F = FIELD[u.dataset.k];
      if (!F || u.classList.contains("bad")) { return; }
      if (S.auto[key(F)] === true) { delete S.auto[key(F)]; }
      if (MUST_CHOOSE.indexOf(key(F)) >= 0) { S.chosen[key(F)] = true; }
    }
    refresh();
  }
  var lastUnit = null;
  function reviewStep() {
    var units = pendingUnits(), act = document.activeElement;
    var cur = act && $("form").contains(act) ? act.closest(UNIT_SEL) : null;
    if (!cur && lastUnit && document.body.contains(lastUnit)) { cur = lastUnit; }
    if (!cur || units.indexOf(cur) < 0) {
      /* sin uno pendiente elegido: el primero desde lo que se ve */
      var first = units.filter(function (u) { return u.getBoundingClientRect().bottom > 100; })[0] || units[0];
      if (first) { goToUnit(first); }
      return;
    }
    /* dónde estaba: el campo, o la lista y la fila (las filas se vuelven a dibujar) */
    var fld = cur.closest(".fld"), row = isRow(cur) ? +cur.dataset.i : -1;
    confirmUnit(cur);
    var after = pendingUnits().filter(function (u) {
      if (row >= 0 && fld.contains(u)) { return isRow(u) && +u.dataset.i > row; }
      return !!(fld.compareDocumentPosition(u) & Node.DOCUMENT_POSITION_FOLLOWING) && !fld.contains(u);
    });
    var next = after[0] || pendingUnits()[0];
    /* sin nada más: el foco pasa a Copiar nota (si se ve), lo que sigue */
    if (next) { goToUnit(next); } else { lastUnit = null; toast("Todo revisado."); var cp = $("copyNote"); if (cp && cp.offsetParent) { cp.focus({ preventScroll: true }); } }
  }
  function renderReviewBar() {
    var sum = function (k) { return shownGroups().reduce(function (s, g) { return s + (+g.dataset[k] || 0); }, 0); };
    var rev = sum("rev"), ch = sum("ch"), n = rev + ch;
    $("reviewCount").textContent = n ? [rev ? rev + " por revisar" : "", ch ? ch + " por elegir" : ""].filter(Boolean).join(" · ") : "Nada por revisar";
    $("reviewCount").classList.toggle("is-done", !n);
    $("btnReviewStep").hidden = !n;
  }
  /* lo que dice una sección cerrada: sus valores visibles, en una línea */
  function fieldSummary(F) {
    if (F.sum === false) { return ""; }
    var k = key(F), v = S.f[k], wrap = $("form").querySelector('.fld[data-k="' + F.k + '"]'), ctl = $("f_" + F.k);
    /* lo que falta elegir o tiene mal el formato no se resume como si estuviera bien */
    if (wrap && (wrap.classList.contains("is-choose") || wrap.classList.contains("bad") || wrap.querySelector(".bad"))) { return ""; }
    if (F.type === "check") { return v ? resolve(F.label) : ""; }
    if (F.type === "seg") { var on = wrap && wrap.querySelector(".seg .on"); return on ? on.textContent : ""; }
    if (F.type === "select") { return ctl && ctl.value && ctl.selectedIndex >= 0 ? ctl.options[ctl.selectedIndex].text : ""; }
    if (F.type === "personas") { var ps = $("peopleSum"); return ps ? ps.textContent : ""; }
    if (F.type === "docslist" || F.type === "planeslist") {
      var n = Array.isArray(v) ? v.length : 0;
      if (!n) { return ""; }
      return F.type === "docslist" ? n + (n === 1 ? " documento pedido" : " documentos pedidos") : n + (n === 1 ? " plan cotizado" : " planes cotizados");
    }
    return ctl && "value" in ctl ? ctl.value : U.collapse(v);
  }
  function updateSummaries() {
    GROUPS.forEach(function (G) {
      var box = $("form").querySelector('[data-sum="' + G.id + '"]');
      if (!box) { return; }
      var text;
      if (G.id === "network") {
        var list = N.networkOf(data()), done = list.filter(function (n) { return S.f.net && S.f.net[n.k]; }).length;
        text = list.length ? done + " de " + list.length + " guardados" : U.summaryLine([]);
      } else {
        text = U.summaryLine(FIELDS.filter(function (F) { return F.g === G.id && fieldVisible(F); }).map(fieldSummary));
        if ($("sec-" + G.id).classList.contains("has-bad")) { text = "Revisa el formato · " + text; }
      }
      box.textContent = text;
      box.title = text;
    });
  }

  /* Cada documento: casilla para la nota, su nombre de archivo y un botón
     para copiarlo. Copiar el nombre marca la casilla. */
  function renderNetwork() {
    var grid = $("netGrid");
    grid.textContent = "";
    N.networkOf(data()).forEach(function (n) {
      var row = el("div", "net-row");
      var lab = el("label", "check");
      var c = el("input"); c.type = "checkbox"; c.dataset.net = n.k; c.checked = !!S.f.net[n.k];
      lab.appendChild(c); lab.appendChild(el("span", null, n.label));
      row.appendChild(lab);
      var code = el("code", "net-file"); code.dataset.fileFor = n.k;
      row.appendChild(code);
      var acts = el("span", "net-acts");
      var b = el("button", "btn small", "Copiar");
      b.type = "button"; b.dataset.copyFile = n.k; b.dataset.label = "Copiar";
      b.setAttribute("aria-label", "Copiar el nombre de archivo de " + n.label);
      acts.appendChild(b);
      /* el documento que se soltó se guarda en la carpeta del Network con este nombre */
      if (canSave && savableFiles(n.k).length) {
        var sv = el("button", "btn small", "Guardar");
        sv.type = "button"; sv.dataset.saveFile = n.k; sv.dataset.label = "Guardar";
        var to = N.netDirFor(netDirs, S.line, n.k);
        sv.title = to.dir ? "Se guarda en: " + (to.dir.name || "la carpeta elegida") : "Elige la carpeta en Ajustes o al guardar";
        sv.setAttribute("aria-label", "Guardar " + n.label + (to.dir ? " en " + (to.dir.name || "la carpeta elegida") : " en la carpeta del Network"));
        acts.appendChild(sv);
      }
      row.appendChild(acts);
      grid.appendChild(row);
    });
    var keys = savableKeys();
    $("netFoot").hidden = !keys.length;
    var dir = N.netDirFor(netDirs, S.line);
    var own = keys.filter(function (k) { return N.netDirFor(netDirs, S.line, k).key !== dir.key; }).length;
    $("netWhere").textContent = (!dir.dir ? "Elige la carpeta en Ajustes o al guardar."
      : (dir.key === "general" ? "Carpeta: " : "Carpeta de " + netDirLabel(dir.key) + ": ") + (dir.dir.name || "elegida")) +
      (own ? " Algunos documentos van a su propia carpeta (pasa el ratón sobre Guardar)." : "");
    updateFileNames();
  }

  /* -------------------------------------------- carpetas del Network --
     Una general, una propia por línea si hace falta y, dentro de cada línea,
     una por clase de archivo (N.docKinds, N.netDirFor): por ejemplo OC/ para
     los documentos y "OC/OEP - Hoja de Cambios" para la hoja. Se eligen en
     Ajustes y el navegador las recuerda (IndexedDB guarda el permiso, no una
     ruta; la general sigue en la clave "network" de siempre). Solo Chrome y
     Edge pueden escribir en una carpeta. Un archivo con el mismo nombre se
     reemplaza solo si se confirma. */
  var canSave = typeof window.showDirectoryPicker === "function" && !!window.indexedDB;
  var netDirs = {};

  function lineKeys() { return Object.keys(C.LINES); }
  function allDirKeys() {
    return N.NET_DIRS.concat(lineKeys().reduce(function (all, l) {
      return all.concat(N.docKinds(l).map(function (k) { return l + ":" + k.k; }));
    }, []));
  }
  function netDirKey(k) { return k === "general" ? "network" : "network-" + k; }
  function kindLabel(line, kind) {
    var k = N.docKinds(line).filter(function (x) { return x.k === kind; })[0];
    return k ? k.label : kind;
  }
  function netDirLabel(k) {
    if (k === "general") { return "General"; }
    var parts = k.split(":");
    return parts[1] ? C.LINES[parts[0]].label + " · " + kindLabel(parts[0], parts[1]) : C.LINES[k].label;
  }
  function handleStore(mode, fn) {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open("qa-toolbox", 1);
      req.onupgradeneeded = function () { req.result.createObjectStore("handles"); };
      req.onerror = function () { reject(req.error); };
      req.onsuccess = function () {
        var db = req.result, tx = db.transaction("handles", mode), r = fn(tx.objectStore("handles"));
        tx.oncomplete = function () { db.close(); resolve(r); };
        tx.onerror = function () { db.close(); reject(tx.error); };
      };
    });
  }
  function loadNetDirs() {
    renderNetDirs();
    if (!canSave) { return; }
    var errs = {};
    handleStore("readonly", function (st) {
      var reqs = {};
      allDirKeys().forEach(function (k) {
        var r = st.get(netDirKey(k));
        /* una carpeta que no se puede leer no se lleva a las demás */
        r.onerror = function (e) { errs[k] = (r.error && r.error.name) || "Error"; e.preventDefault(); e.stopPropagation(); };
        reqs[k] = r;
      });
      return reqs;
    }).then(function (reqs) {
      var names = settings.netDirNames, named = false;
      allDirKeys().forEach(function (k) {
        var h = !errs[k] && reqs[k].result;
        if (!h) { return; }
        netDirs[k] = h;
        /* las carpetas elegidas antes de guardar su nombre */
        if (h.name && names[k] !== h.name) { names[k] = h.name; named = true; }
      });
      if (named) { saveSettings(); }
    }).catch(function (e) { netDirs = {}; errs.all = (e && e.name) || "Error"; }).then(function () {
      renderNetDirs(); renderNetwork(); renderSheetWhere(); renderLostDirs(errs);
    });
  }
  /* Carpetas que se eligieron y el navegador ya no tiene: se dice cuáles
     eran y, si lo hubo, el error al leerlas, para elegirlas otra vez */
  function renderLostDirs(errs) {
    var names = settings.netDirNames, box = $("netDirLost");
    queueSettingsNav();
    var lost = allDirKeys().filter(function (k) { return names[k] && !netDirs[k]; });
    box.hidden = !lost.length;
    if (!lost.length) { return; }
    var why = [];
    Object.keys(errs || {}).forEach(function (k) { if (why.indexOf(errs[k]) < 0) { why.push(errs[k]); } });
    box.textContent = "El navegador ya no tiene estas carpetas que habías elegido: " +
      lost.map(function (k) { return netDirLabel(k) + " («" + names[k] + "»)"; }).join(", ") +
      ". Elígelas otra vez." + (why.length ? " Detalle: " + why.join(", ") + "." : "");
  }
  function pickNetDir(k) {
    return window.showDirectoryPicker({ id: "qa-network", mode: "readwrite" }).then(function (h) {
      netDirs[k] = h;
      settings.netDirNames[k] = h.name; saveSettings();
      renderNetDirs(); renderNetwork(); renderSheetWhere(); renderLostDirs();
      return handleStore("readwrite", function (st) { return st.put(h, netDirKey(k)); }).then(function () { return h; }, function (e) {
        toast("La carpeta «" + h.name + "» se usará ahora, pero el navegador no la pudo recordar (" + ((e && e.name) || "error") + ").");
        return h;
      });
    });
  }
  function clearNetDir(k) {
    delete netDirs[k];
    delete settings.netDirNames[k]; saveSettings();
    renderNetDirs(); renderNetwork(); renderSheetWhere(); renderLostDirs();
    handleStore("readwrite", function (st) { return st.delete(netDirKey(k)); }).catch(function () {});
  }
  function netDirRow(k, label, cls) {
    var row = el("div", "netdir-row" + (cls ? " " + cls : ""));
    row.appendChild(el("span", "netdir-line", label));
    var name = el("strong"); name.dataset.netDirName = k;
    row.appendChild(name);
    var pick = el("button", "btn small", "Elegir carpeta"); pick.type = "button"; pick.dataset.netDirPick = k;
    pick.setAttribute("aria-label", "Elegir la carpeta de " + netDirLabel(k));
    row.appendChild(pick);
    var clear = el("button", "link-btn", "Quitar"); clear.type = "button"; clear.dataset.netDirClear = k;
    clear.setAttribute("aria-label", "Quitar la carpeta de " + netDirLabel(k));
    row.appendChild(clear);
    return row;
  }
  function renderNetDirs() {
    var box = $("netDirBox");
    box.hidden = !canSave; $("netDirHelp").hidden = !canSave; $("netDirNA").hidden = canSave;
    if (!box.children.length) {
      N.NET_DIRS.forEach(function (k) {
        box.appendChild(netDirRow(k, netDirLabel(k)));
        if (k === "general") { return; }
        /* cada clase de archivo de la línea puede ir a otra carpeta */
        var more = el("details", "netdir-kinds");
        more.dataset.netDirLine = k;
        more.appendChild(el("summary", null, "Carpeta por documento de " + C.LINES[k].label));
        N.docKinds(k).forEach(function (x) { more.appendChild(netDirRow(k + ":" + x.k, x.label, "netdir-kind")); });
        box.appendChild(more);
      });
    }
    allDirKeys().forEach(function (k) {
      var h = netDirs[k], line = k.split(":")[0];
      box.querySelector('[data-net-dir-name="' + k + '"]').textContent = h ? (h.name || "Elegida")
        : k === "general" ? "Sin elegir" : k.indexOf(":") < 0 ? "Usa la general" : "Usa la de " + C.LINES[line].label;
      box.querySelector('[data-net-dir-clear="' + k + '"]').hidden = !h;
    });
    /* una línea con carpetas por documento se muestra abierta */
    each(box.querySelectorAll("[data-net-dir-line]"), function (d) {
      if (N.docKinds(d.dataset.netDirLine).some(function (x) { return netDirs[d.dataset.netDirLine + ":" + x.k]; })) { d.open = true; }
    });
    renderRename();
    queueSettingsNav();
  }
  /* la carpeta de un archivo de la línea de ahora (o de la que se diga: un
     documento firmado puede ser de otra nota), por su clase, la línea o la
     general; si no hay ninguna, se pide la general */
  function ensureNetDir(kind, line) {
    var t = N.netDirFor(netDirs, line || S.line, kind), dir = t.dir;
    if (!dir) { return pickNetDir("general"); }
    return N.grantDirs([dir], clickActive).then(function () { return dir; });
  }
  /* el clic que inició el guardado sigue vigente (sin la API, se intenta) */
  function clickActive() { var u = navigator.userActivation; return !u || u.isActive; }
  /* por qué no se guardó: falta otro clic para el aviso de permiso o el
     permiso se negó */
  function saveProblem(e, what) {
    if (e && e.name === "AbortError") { return; }
    if (e && e.needsClick) {
      toast("Chrome necesita otro clic para pedir el permiso de la carpeta «" + e.dirName + "». Haz clic otra vez en " + what + ".", 7000);
      return;
    }
    toast("No se pudo guardar en la carpeta del Network. Revisa el permiso o elige la carpeta otra vez en Ajustes.");
  }
  /* los documentos de otra línea se guardan desde su pestaña, con sus nombres */
  function savableFiles(k) { return N.savableFiles(S.files, k, S.line); }
  function savableKeys() {
    if (!canSave) { return []; }
    return N.networkOf(data()).map(function (n) { return n.k; }).filter(function (k) { return savableFiles(k).length; });
  }
  function fileExt(name) { var m = /\.[A-Za-z0-9]{1,5}$/.exec(name || ""); return m ? m[0].toLowerCase() : ""; }

  function writeOne(dir, job) {
    return dir.getFileHandle(job.name)
      .then(function () { return window.confirm("Ya existe «" + job.name + "» en la carpeta. ¿Reemplazarlo?"); }, function () { return true; })
      .then(function (go) {
        if (!go) { return false; }
        return dir.getFileHandle(job.name, { create: true })
          .then(function (h) { return h.createWritable(); })
          .then(function (w) { return w.write(job.file).then(function () { return w.close(); }); })
          .then(function () { return true; });
      });
  }
  function saveToNetwork(keys, btn) {
    var jobs = [];
    keys.forEach(function (k) {
      /* cada App Summary y carta de elegibilidad con su propia fecha */
      var list = savableFiles(k), names = N.saveNames(data(), k, list);
      list.forEach(function (f, i) {
        jobs.push({ k: k, file: f.file, name: N.safeFileName(names[i]) + fileExt(f.name) });
      });
    });
    if (!jobs.length) { return; }
    /* el caso que se está guardando: si empieza otra nota, o se abre otra
       pestaña, antes de terminar, las casillas son las de este */
    var caso = S.f, linea = S.line, net = S.f.net;
    /* cada archivo va a la carpeta de su clase (o de la línea, o la general).
       Primero se piden todos los permisos y después se escribe: así el aviso
       de permiso llega mientras dura el clic, y si una carpeta necesita otro
       clic no queda nada guardado a medias. */
    function dirOf(job) { return N.netDirFor(netDirs, linea, job.k).dir; }
    (jobs.some(function (job) { return !dirOf(job); }) ? pickNetDir("general") : Promise.resolve()).then(function () {
      var dirs = [];
      jobs.forEach(function (job) { var d = dirOf(job); if (dirs.indexOf(d) < 0) { dirs.push(d); } });
      return N.grantDirs(dirs, clickActive);
    }).then(function () {
      return jobs.reduce(function (p, job) {
        return p.then(function (saved) {
          return writeOne(dirOf(job), job)
            .then(function (ok) { if (ok) { net[job.k] = true; saved.push(job.name); } return saved; });
        });
      }, Promise.resolve([]));
    }).then(function (saved) {
      if (!saved || !saved.length) { return; }
      if (S.f === caso) {
        S.dirty = true;
        renderNetwork(); refresh();
        if (btn && btn.isConnected) { flashButton(btn); }
      }
      toast(saved.length === 1 ? "Guardado en el Network: " + saved[0] : "Se guardaron " + saved.length + " archivos en el Network.");
    }).catch(function (e) { saveProblem(e, "Guardar"); });
  }

  /* ------------------------------------------------- adjuntos del email --
     Zoho no acepta archivos arrastrados desde la herramienta: «Copiar
     adjuntos» copia los nombres de lo guardado en el Network, entre
     comillas, para pegarlos en «Nombre de archivo» al adjuntar. Un grupo por
     carpeta, porque Windows pega los de una carpeta a la vez. El Summary of
     Benefits sale de su propia carpeta (Ajustes), que solo se lee. */
  var SOB = { dir: null, items: null, planId: "", pick: "", busy: false, sig: "", done: 0, total: 0 };
  var SOB_STORE = "sob", SOB_INDEX = "sob-index";
  function loadSobDir() {
    renderSobDir();
    if (!canSave) { return; }
    handleStore("readonly", function (st) { return st.get(SOB_STORE); }).then(function (req) {
      if (req && req.result) { SOB.dir = req.result; }
    }).catch(function () {}).then(function () {
      renderSobDir(); renderAttach();
      listSob(false);
    });
  }
  function renderSobDir() {
    $("sobDirBox").hidden = !canSave; $("sobDirHead").hidden = !canSave; $("sobDirHelp").hidden = !canSave;
    $("sobDirName").textContent = SOB.dir ? (SOB.dir.name || "Elegida") : (settings.sobDirName ? "Elígela otra vez («" + settings.sobDirName + "»)" : "Sin elegir");
    $("sobDirClear").hidden = !SOB.dir;
  }
  function pickSobDir() {
    return window.showDirectoryPicker({ id: "qa-sob", mode: "read" }).then(function (h) {
      SOB.dir = h; SOB.items = null; SOB.sig = "";
      settings.sobDirName = h.name; saveSettings();
      renderSobDir();
      handleStore("readwrite", function (st) { return st.put(h, SOB_STORE); }).catch(function (e) {
        toast("La carpeta «" + h.name + "» se usará ahora, pero el navegador no la pudo recordar (" + ((e && e.name) || "error") + ").");
      });
      return listSob(true);
    });
  }
  function clearSobDir() {
    SOB.dir = null; SOB.items = null; SOB.sig = "";
    settings.sobDirName = ""; saveSettings();
    renderSobDir(); renderAttach();
    handleStore("readwrite", function (st) { return st.delete(SOB_STORE); }).catch(function () {});
  }
  /* los PDF de la carpeta y de sus subcarpetas (hasta seis niveles, como
     «Ambetter/2027» o «FB/2027/HMO»), cada uno con su subcarpeta y su archivo */
  function readPdfFiles(dir) {
    var out = [];
    function walk(d, path, level) {
      var it = d.values(), subs = [];
      function next() {
        return it.next().then(function (r) {
          if (r.done) { return Promise.all(subs); }
          var h = r.value;
          if (h.kind === "file" && /\.pdf$/i.test(h.name)) { out.push({ name: h.name, path: path, handle: h }); }
          else if (h.kind === "directory" && level < 6) { subs.push(walk(h, path ? path + "/" + h.name : h.name, level + 1)); }
          return next();
        });
      }
      return next();
    }
    return walk(dir, "", 0).then(function () { return out; });
  }
  /* el texto de las dos primeras páginas: el Plan ID con su nivel va arriba
     del Summary of Benefits ("SBC-49004FL0010031-05-2027") */
  function sobPageText(file) {
    return file.arrayBuffer().then(function (buf) {
      return window.pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true }).promise;
    }).then(function (pdf) {
      var pages = [];
      for (var i = 1; i <= Math.min(pdf.numPages, 2); i++) { pages.push(pdf.getPage(i).then(function (pg) { return pg.getTextContent(); })); }
      return Promise.all(pages).then(function (cs) {
        pdf.destroy();
        /* separado y pegado: un Plan ID puede venir partido en varios trozos */
        return cs.map(function (c) {
          var strs = c.items.map(function (x) { return x.str; });
          return strs.join(" ") + "\n" + strs.join("");
        }).join("\n");
      });
    });
  }
  /* Lee dentro de cada PDF los Plan ID, uno por uno, y los recuerda (por
     subcarpeta, nombre, tamaño y fecha): la segunda vez solo se leen los
     archivos nuevos o cambiados. Un archivo con el Plan ID en el nombre no
     hace falta abrirlo. */
  function indexSob(files) {
    var cache = {}, fresh = {}, changed = false;
    SOB.done = 0; SOB.total = files.length;
    return handleStore("readonly", function (st) { return st.get(SOB_INDEX); }).then(function (req) {
      if (req && req.result && typeof req.result === "object") { cache = req.result; }
    }).catch(function () {}).then(function () {
      return files.reduce(function (p, f) {
        return p.then(function () {
          var key = (f.path ? f.path + "/" : "") + f.name;
          return f.handle.getFile().then(function (file) {
            var c = cache[key];
            if (c && c.size === file.size && c.mod === file.lastModified) { return c.ids; }
            changed = true;
            if (N.sobIdsIn(f.name).length || !window.pdfjsLib) { return []; }
            return sobPageText(file).then(N.sobIdsIn, function () { return []; }).then(function (ids) {
              fresh[key] = { size: file.size, mod: file.lastModified, ids: ids };
              return ids;
            });
          }).then(function (ids) {
            if (cache[key] && !fresh[key]) { fresh[key] = cache[key]; }
            f.ids = ids || [];
          }, function () { f.ids = []; }).then(function () {
            SOB.done++;
            if (SOB.done % 5 === 0) { renderAttach(); }
          });
        });
      }, Promise.resolve());
    }).then(function () {
      /* lo que ya no está en la carpeta se olvida */
      if (changed || Object.keys(cache).length !== Object.keys(fresh).length) {
        handleStore("readwrite", function (st) { return st.put(fresh, SOB_INDEX); }).catch(function () {});
      }
      return files.map(function (f) { return { name: f.name, path: f.path, ids: f.ids }; });
    });
  }
  /* leer la carpeta pide permiso la primera vez en la sesión (con un clic) */
  function listSob(ask) {
    var dir = SOB.dir;
    if (!dir || SOB.busy) { return Promise.resolve(); }
    SOB.busy = true; SOB.done = 0; SOB.total = 0;
    renderAttach();
    return dir.queryPermission({ mode: "read" }).then(function (p) {
      return p === "granted" || !ask ? p : dir.requestPermission({ mode: "read" });
    }).then(function (p) {
      if (p !== "granted") { return; }
      return readPdfFiles(dir).then(indexSob).then(function (items) { SOB.items = items; });
    }).catch(function () {
      SOB.items = null;
      if (ask) { toast("No se pudo leer la carpeta de Summary of Benefits. Elígela otra vez en Ajustes."); }
    }).then(function () { SOB.busy = false; SOB.sig = ""; renderAttach(); });
  }
  function attachGroups(d) {
    var groups = [], byKey = {};
    N.attachmentFiles(d).forEach(function (f) {
      var t = N.netDirFor(netDirs, "oc", f.k);
      if (!byKey[t.key]) { byKey[t.key] = { key: t.key, dir: t.dir, files: [] }; groups.push(byKey[t.key]); }
      byKey[t.key].files.push(f);
    });
    return groups;
  }
  function renderAttach() {
    var box = $("attachBox");
    if (!box) { return; }
    var on = isOC("enviada");
    box.hidden = !on;
    if (!on) { return; }
    var d = data(), groups = attachGroups(d), hios = N.planHios(d);
    var planId = hios ? hios.id + (hios.variant ? "-" + hios.variant : "") : "";
    if (planId !== SOB.planId) { SOB.planId = planId; SOB.pick = ""; }
    var matches = hios && SOB.items ? N.sobMatches(SOB.items, d) : [];
    var suggest = N.csrSuggest(d);
    if (SOB.pick && !matches.some(function (m) { return m.key === SOB.pick; })) { SOB.pick = ""; }
    var pick = SOB.pick || N.sobPick(matches, d);
    /* se rehace solo si cambió algo: así no se cierra la lista mientras se elige */
    var sig = JSON.stringify([groups.map(function (g) { return [g.key, g.dir && g.dir.name, g.files.map(function (f) { return f.name; })]; }),
      planId, !!SOB.dir, SOB.items && SOB.items.length, SOB.busy, SOB.done, matches.map(function (m) { return m.key; }), pick, suggest, canSave]);
    if (sig === SOB.sig) { return; }
    SOB.sig = sig;
    box.textContent = "";
    box.appendChild(el("p", "attach-head", "Adjuntos del email"));
    box.appendChild(el("p", "hint", "En Zoho, al adjuntar, pega en «Nombre de archivo» de la carpeta que corresponde. Solo My Plans & Programs, Eligibility, Docs Submitted, el pago y el Summary of Benefits."));
    if (!groups.length) {
      box.appendChild(el("p", "muted", "Marca arriba lo que guardaste en el Network (My Plans & Programs, Eligibility, Docs Submitted, el pago) para copiar sus nombres."));
    }
    groups.forEach(function (g, i) {
      var wrap = el("div", "attach-group"), row = el("div", "attach-row");
      var b = el("button", "btn small", groups.length > 1 ? "Copiar adjuntos " + (i + 1) : "Copiar adjuntos");
      b.type = "button"; b.dataset.attachGroup = String(i); b.dataset.label = b.textContent;
      row.appendChild(b);
      row.appendChild(el("span", "muted", (g.dir ? "Carpeta: " + (g.dir.name || "elegida") : "Carpeta del Network") +
        " · " + g.files.length + (g.files.length === 1 ? " archivo" : " archivos")));
      wrap.appendChild(row);
      wrap.appendChild(el("code", "net-file", N.quotedNames(g.files.map(function (f) { return f.name; }))));
      box.appendChild(wrap);
    });
    var sob = el("div", "attach-group");
    var srow = el("div", "attach-row");
    sob.appendChild(srow);
    if (!hios) {
      srow.appendChild(el("span", "muted", "Summary of Benefits: escribe el Plan ID en Plan (lo trae My Plans & Programs)."));
    } else if (!canSave) {
      srow.appendChild(el("span", "muted", "Summary of Benefits: este navegador no puede leer carpetas. Usa Chrome o Edge."));
    } else if (!SOB.dir) {
      srow.appendChild(el("span", "muted", "Summary of Benefits: elige su carpeta en Ajustes › Carpetas."));
    } else if (!SOB.items) {
      var find = el("button", "btn small", !SOB.busy ? "Buscar el Summary of Benefits"
        : SOB.total ? "Leyendo " + SOB.done + " de " + SOB.total + "…" : "Buscando…");
      find.type = "button"; find.dataset.attach = "sob-list"; find.disabled = SOB.busy;
      srow.appendChild(find);
      srow.appendChild(el("span", "muted", "Plan ID " + planId + " en «" + (SOB.dir.name || "la carpeta") + "»"));
    } else if (!matches.length) {
      srow.appendChild(el("span", "muted", "No hay un Summary of Benefits con el Plan ID " + planId + " en «" + (SOB.dir.name || "la carpeta") + "»."));
      var again = el("button", "link-btn", "Buscar otra vez"); again.type = "button"; again.dataset.attach = "sob-list";
      srow.appendChild(again);
    } else {
      var sel = el("select"); sel.id = "attachSob"; sel.setAttribute("aria-label", "Summary of Benefits del plan");
      if (!pick) { var none = el("option", null, "Elige el nivel"); none.value = ""; sel.appendChild(none); }
      matches.forEach(function (m) {
        var o = el("option", null, m.label + (m.variant && m.variant === suggest && matches.length > 1 ? " (sugerido)" : "") + " · " + m.key);
        o.value = m.key; sel.appendChild(o);
      });
      sel.value = pick;
      srow.appendChild(sel);
      var cp = el("button", "btn small", "Copiar SoB"); cp.type = "button"; cp.dataset.attach = "sob-copy"; cp.dataset.label = "Copiar SoB";
      cp.disabled = !pick;
      srow.appendChild(cp);
      var notes = [];
      var chosen = matches.filter(function (m) { return m.key === pick; })[0];
      if (chosen && chosen.path) { notes.push("Está en la subcarpeta «" + chosen.path + "»: ábrela en la ventana de adjuntar antes de pegar."); }
      if (matches.some(function (m) { return m.byName && !m.byCode; })) {
        notes.push("Ningún archivo trae el Plan ID " + planId + ": se buscó por el nombre del plan, que no dice el nivel de CSR. Ábrelo y revisa el % AV antes de copiar.");
      } else if (matches.some(function (m) { return m.byCode; })) {
        notes.push("Ningún archivo trae el Plan ID " + planId + ": se encontró por el código del plan, que es el del plan inscrito.");
      }
      if (matches.length > 1 && !hios.variant && !SOB.pick) {
        notes.push(suggest && suggest !== "01" ? "Sugerido por el ingreso del hogar frente a la línea de pobreza: revísalo con la Eligibility antes de copiar."
          : suggest === "01" ? "Por el ingreso no le toca CSR: revísalo con la Eligibility antes de copiar."
          : "Falta el ingreso del hogar: elige el nivel con la Eligibility.");
      }
      if (notes.length) { sob.appendChild(el("p", "hint", notes.join(" "))); }
    }
    box.appendChild(sob);
  }
  function wireAttach() {
    $("attachBox").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) { return; }
      if (b.dataset.attachGroup) {
        var g = attachGroups(data())[+b.dataset.attachGroup];
        if (g) { copyText(N.quotedNames(g.files.map(function (f) { return f.name; })), function () { flashButton(b); }); }
      } else if (b.dataset.attach === "sob-list") {
        SOB.items = null; listSob(true);
      } else if (b.dataset.attach === "sob-copy") {
        var key = ($("attachSob") || {}).value;
        var hit = (SOB.items ? N.sobMatches(SOB.items, data()) : []).filter(function (m) { return m.key === key; })[0];
        if (hit) { copyText("\"" + hit.name + "\"", function () { flashButton(b); }); }
      }
    });
    $("attachBox").addEventListener("change", function (e) {
      if (e.target.id === "attachSob") { SOB.pick = e.target.value; SOB.sig = ""; renderAttach(); }
    });
    $("sobDirPick").addEventListener("click", function () {
      pickSobDir().catch(function (err) { if (!err || err.name !== "AbortError") { toast("No se pudo usar esa carpeta."); } });
    });
    $("sobDirClear").addEventListener("click", clearSobDir);
  }

  /* ------------------------------------------ volver al año del plan --
     Los App Summary y las cartas de elegibilidad que la versión 1.33.15
     renombró con el mes en que se hicieron vuelven al año del plan los del
     Open Enrollment (QA.rename). Se busca en las carpetas de OC (la de cada
     documento, la de la línea o la general) o en otra que se elija, y se
     muestra el nombre nuevo de cada uno antes de renombrar: solo se renombra
     lo marcado. */
  var REN = { rows: null, dirs: [], busy: false };
  function renameDirs() {
    var out = [];
    ["appsummary", "eligibility"].forEach(function (k) {
      var d = N.netDirFor(netDirs, "oc", k).dir;
      if (d && out.indexOf(d) < 0) { out.push(d); }
    });
    return out;
  }
  function renameSay(msg) { $("renameStatus").textContent = msg || ""; }
  /* el aviso va dentro de Ajustes: el toast queda detrás del diálogo */
  function renameProblem(e, what) {
    if (e && e.name === "AbortError") { return; }
    renameSay(e && e.needsClick
      ? "Chrome necesita otro clic para pedir el permiso de la carpeta «" + e.dirName + "». Haz clic otra vez en " + what + "."
      : "No hay permiso para cambiar los archivos de esa carpeta. Elígela otra vez en Ajustes.");
  }
  var REN_RESULT = {
    ok: "Renombrado",
    existe: "No se tocó: ya hay un archivo con el nombre nuevo",
    falta: "Ya no está en la carpeta",
    cambio: "No se tocó: cambió desde que se buscó. Busca otra vez"
  };
  /* lo que volver a intentar no arregla queda sin marcar */
  function renameClosed(r) {
    return r.estado === "ok" || r.estado === "existe" || r.estado === "falta" || r.estado === "cambio" ||
      (r.estado === "error" && !!r.final);
  }
  function renameMarked() {
    return (REN.rows || []).filter(function (r) { return r.marcar && r.nuevo && !renameClosed(r); });
  }
  function renderRename() {
    var box = $("renameBox");
    box.hidden = !canSave;
    if (!canSave) { return; }
    var dirs = renameDirs();
    $("renameScan").disabled = REN.busy || !dirs.length;
    $("renameScan").title = dirs.length ? "" : "Elige primero la carpeta General (o la de OC)";
    $("renamePick").disabled = REN.busy;
    var list = $("renameList"), rows = REN.rows || [];
    list.textContent = "";
    list.hidden = !rows.length;
    rows.forEach(function (r, i) {
      var row = el("label", "rename-row" + (r.estado ? " is-" + r.estado : ""));
      var cb = el("input");
      cb.type = "checkbox"; cb.checked = !!r.marcar && !renameClosed(r); cb.dataset.renameRow = i;
      cb.disabled = REN.busy || !r.nuevo || r.choque || renameClosed(r);
      row.appendChild(cb);
      var body = el("span", "rename-body");
      body.appendChild(el("span", "rename-old", r.name));
      body.appendChild(el("span", "rename-new", r.nuevo ? "→ " + r.nuevo : "Sin nombre nuevo"));
      body.appendChild(el("span", "rename-meta", r.where + " · se hizo en " + r.hecho + (r.guardado ? " · se guardó en " + r.guardado : "")));
      var why = r.estado ? r.nota : r.motivo;
      if (why) { body.appendChild(el("span", "rename-why", why)); }
      row.appendChild(body);
      list.appendChild(row);
    });
    var n = renameMarked().length, go = $("renameGo");
    go.hidden = !rows.length;
    go.disabled = REN.busy || !n;
    go.textContent = !n ? "Renombrar" : n === 1 ? "Renombrar 1 archivo" : "Renombrar " + n + " archivos";
  }
  function renameScan(dirs) {
    if (REN.busy || !dirs.length) { return Promise.resolve(); }
    REN.busy = true; REN.rows = null; REN.dirs = dirs;
    renameSay("Buscando…");
    renderRename();
    var R = window.QA.rename;
    return R.scan(dirs, {
      readText: window.pdfjsLib ? R.pdfText(window.pdfjsLib) : null,
      onDir: function (w, n) { renameSay("Buscando… " + n + (n === 1 ? " carpeta" : " carpetas")); },
      onFile: function (i, n) { renameSay("Leyendo la fecha de cada documento… " + i + " de " + n); }
    }).then(function (r) {
      REN.rows = r.rows;
      var where = r.folders === 1 ? "1 carpeta" : r.folders + " carpetas";
      if (!r.rows.length) { renameSay("No hay App Summary ni cartas de elegibilidad con el mes en el nombre (" + where + ", " + r.files + " archivos)."); return; }
      var marked = r.rows.filter(function (x) { return x.marcar; }).length;
      renameSay((r.rows.length === 1 ? "1 archivo" : r.rows.length + " archivos") + " con el mes en el nombre en " + where + ". " +
        (marked === r.rows.length ? "Revisa los nombres con el año del plan y renombra." : "Los que no están marcados dicen por qué: márcalos solo si el nombre nuevo está bien."));
    }, function (e) {
      renameSay("No se pudo leer la carpeta (" + ((e && e.name) || "error") + ").");
    }).then(function () { REN.busy = false; renderRename(); });
  }
  function renameNote(res) {
    if (REN_RESULT[res.estado]) { return REN_RESULT[res.estado]; }
    var e = res.error || {};
    if (e.own) { return e.message; }
    return "No se pudo renombrar (" + (e.name || e.message || "error") + "). Revisa que no esté abierto en otro programa y vuelve a intentar";
  }
  function renameGo() {
    var rows = renameMarked();
    if (REN.busy || !rows.length) { return; }
    /* ocupado desde el clic, antes de pedir el permiso: un doble clic no
       renombra dos veces los mismos archivos */
    REN.busy = true; renderRename();
    N.grantDirs(REN.dirs, clickActive).then(function () {
      return window.QA.rename.apply(rows, function (res, i, n) {
        res.row.estado = res.estado; res.row.nota = renameNote(res);
        /* la copia que quedó, o el resto incompleto: hay que verlo a mano */
        res.row.final = !!(res.error && (res.error.copied || res.error.leftover));
        renameSay("Renombrando… " + i + " de " + n);
      }).then(function (res) {
        var ok = res.filter(function (x) { return x.estado === "ok"; }).length, bad = res.length - ok;
        renameSay((ok === 1 ? "Se renombró 1 archivo." : "Se renombraron " + ok + " archivos.") +
          (bad ? " " + (bad === 1 ? "1 no se pudo" : bad + " no se pudieron") + ": cada uno dice por qué." : ""));
      });
    }).catch(function (e) { renameProblem(e, "Renombrar"); }).then(function () { REN.busy = false; renderRename(); });
  }
  function wireRename() {
    $("renameScan").addEventListener("click", function () {
      var dirs = renameDirs();
      if (!dirs.length || REN.busy) { return; }
      /* el permiso se pide con el clic; con él se puede renombrar después.
         Mientras se pide, no se puede renombrar ni buscar otra vez. */
      REN.busy = true; renderRename();
      N.grantDirs(dirs, clickActive).then(function () { REN.busy = false; return renameScan(dirs); })
        .catch(function (e) { REN.busy = false; renderRename(); renameProblem(e, "Buscar en las carpetas de OC"); });
    });
    $("renamePick").addEventListener("click", function () {
      if (REN.busy) { return; }
      window.showDirectoryPicker({ id: "qa-rename", mode: "readwrite" }).then(function (h) { return renameScan([h]); })
        .catch(function (e) { if (!e || e.name !== "AbortError") { renameSay("No se pudo usar esa carpeta."); } });
    });
    $("renameList").addEventListener("change", function (e) {
      var i = e.target.dataset && e.target.dataset.renameRow;
      if (i == null || !REN.rows || !REN.rows[+i]) { return; }
      REN.rows[+i].marcar = e.target.checked;
      renderRename();
    });
    $("renameGo").addEventListener("click", renameGo);
  }

  function updateFileNames() {
    renderAttach();
    var list = N.buildFileNames(data());
    /* las filas de Docs Submitted cambian con los documentos enviados */
    var rows = Array.prototype.map.call($("netGrid").querySelectorAll(".net-row"), function (r) {
      return r.querySelector("[data-file-for]").dataset.fileFor + "|" + r.querySelector(".check span").textContent;
    }).join("\n");
    if (rows !== list.map(function (f) { return f.k + "|" + f.label; }).join("\n")) { renderNetwork(); return; }
    list.forEach(function (f) {
      var code = $("netGrid").querySelector('[data-file-for="' + f.k + '"]');
      if (code) { code.textContent = f.name; code.title = f.name; }
    });
  }

  function fieldVisible(F) {
    if (F.lines && F.lines.indexOf(S.line) < 0) { return false; }
    var secs = O().sections;
    if (F.sec && !(Array.isArray(F.sec) ? F.sec : [F.sec]).some(function (x) { return secs.indexOf(x) >= 0; })) { return false; }
    if (F.when && !F.when(S.f)) { return false; }
    return true;
  }

  /* Muestra solo lo que aplica a la línea y a la situación elegidas, y cuenta
     en cada sección los datos leídos de documentos que faltan por revisar. */
  function updateVisibility() {
    var form = $("form"), pending = {}, choosing = {};
    FIELDS.forEach(function (F) {
      var wrap = form.querySelector('.fld[data-k="' + F.k + '"]');
      var visible = fieldVisible(F);
      wrap.hidden = !visible;
      var sh = F.head && form.querySelector('[data-head-for="' + F.k + '"]');
      if (sh) { sh.textContent = resolve(F.head); sh.hidden = !visible || !sh.textContent; }
      var lab = wrap.querySelector("[data-label]");
      if (lab && typeof F.label === "function") { lab.textContent = F.label(); lab.title = lab.textContent; }
      var hint = wrap.querySelector("[data-hint]");
      if (hint && typeof F.hint === "function") { hint.textContent = F.hint(); hint.hidden = !hint.textContent; }
      var ctl = $("f_" + F.k);
      if (ctl && typeof F.ph === "function") { ctl.placeholder = F.ph(); }
      /* el dorado es solo para lo leído de un documento, no para lo calculado */
      var fromDoc = S.auto[key(F)] === true;
      wrap.classList.toggle("is-auto", fromDoc);
      var choose = mustChoose(F);
      wrap.classList.toggle("is-choose", choose);
      if (fromDoc && visible) { pending[F.g] = (pending[F.g] || 0) + 1; }
      if (choose && visible) { choosing[F.g] = (choosing[F.g] || 0) + 1; }
      if (visible && Array.isArray(S.f[F.k])) {
        var n = S.f[F.k].filter(function (x) { return F.k === "personas" ? toReview(x) : x && x.auto; }).length;
        if (n) { pending[F.g] = (pending[F.g] || 0) + n; }
      }
    });
    var adic = $("f_adicionales");
    /* con la gente que cubre la póliza que se ve, como su línea del reporte */
    if (adic) {
      var vista = Object.assign({}, S.f, { line: S.line, adicionales: "" });
      if (otraPolizaVisible()) { vista.personas = S.f.personas.map(function (p) { return Object.assign({}, p, { cobertura: cubreAqui(p) }); }); }
      adic.placeholder = N.memberDelta(vista) || "+0";
    }
    updateGroupTitles();
    each(form.querySelectorAll(".group"), function (g) {
      var id = g.dataset.group;
      g.hidden = id === "network" ? (O().sections.indexOf("network") < 0 || !N.networkOf(data()).length) : !g.querySelector(".fld:not([hidden])");
      /* un dato con formato que no sirve (fecha, monto, hora) también cuenta:
         con la sección cerrada no se vería */
      var bad = Array.prototype.filter.call(g.querySelectorAll(".bad"), function (x) {
        var f = x.closest(".fld"); return !f || !f.hidden;
      }).length;
      /* lo leído (o mal escrito) se revisa; lo que casi nunca viene en un documento se elige */
      var badge = g.querySelector(".review"), rev = (pending[id] || 0) + bad, ch = choosing[id] || 0, n = rev + ch;
      badge.hidden = !n;
      badge.textContent = [rev ? rev + " por revisar" : "", ch ? ch + " por elegir" : ""].filter(Boolean).join(" · ");
      badge.classList.toggle("only-choose", !rev && !!ch);
      g.querySelector(".review-ok").hidden = !pending[id] && !ch;
      g.classList.toggle("has-bad", !!bad);
      g.dataset.pending = n; g.dataset.rev = rev; g.dataset.ch = ch;
    });
    $("btnReviewed").hidden = !Object.keys(pending).concat(Object.keys(choosing)).some(function (k) { return pending[k] || choosing[k]; });
  }

  /* Un grupo de opciones es una sola parada del tabulador (la elegida, o la
     primera); las flechas pasan de una opción a otra. */
  function syncSeg(seg, value) {
    var bs = seg.querySelectorAll("button"), any = false, roving = seg.getAttribute("role") === "radiogroup";
    each(bs, function (b) {
      var on = b.dataset.v === value;
      any = any || on;
      b.classList.toggle("on", on);
      b.setAttribute("aria-checked", on ? "true" : "false");
      if (roving) { b.tabIndex = on ? 0 : -1; }
    });
    if (roving && !any && bs.length) { bs[0].tabIndex = 0; }
  }
  function segArrows(e) {
    var keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
    var b = e.target.closest && e.target.closest('.seg[role="radiogroup"] > button');
    if (!b || !keys[e.key] || e.altKey || e.ctrlKey || e.metaKey) { return; }
    var all = Array.prototype.slice.call(b.parentNode.querySelectorAll(":scope > button")).filter(function (x) { return !x.disabled && !x.hidden; });
    var next = all[(all.indexOf(b) + keys[e.key] + all.length) % all.length];
    e.preventDefault();
    if (next && next !== b) { next.focus(); next.click(); }
  }

  /* Controles que comparten un dato con otro (Compañía en Plan y en
     Cancelación, con su selector y el estado de BCBS) y nombres de personas,
     sin volver a dibujar las listas. */
  var CARRIER_KEYS = ["compania", "companiaSel", "bcbsEstado"];
  function syncInputsLight() {
    FIELDS.forEach(function (F) {
      if (!F.store && CARRIER_KEYS.indexOf(F.k) < 0) { return; }
      var ctl = $("f_" + F.k);
      if (ctl && document.activeElement !== ctl && F.type !== "seg") { ctl.value = S.f[key(F)] == null ? "" : S.f[key(F)]; }
    });
    updatePeopleSummary();
  }

  /* Vuelca el estado en los controles (tras leer un PDF, cambiar de línea…). */
  function syncInputs() {
    FIELDS.forEach(function (F) {
      if (F.type === "personas" || F.type === "docslist" || F.type === "planeslist") { return; }
      var v = S.f[key(F)];
      if (F.type === "seg") {
        var seg = $("form").querySelector('[data-seg="' + F.k + '"]');
        if (typeof F.options === "function") { fillSeg(seg, optList(F)); }
        syncSeg(seg, v || "");
        return;
      }
      var ctl = $("f_" + F.k);
      if (F.type === "check") { ctl.checked = !!v; return; }
      if (F.type === "slot") { if (document.activeElement !== ctl) { ctl.value = U.timeLabel(v); } return; }
      if (F.type === "select" && typeof F.options === "function") { fillSelect(ctl, optList(F)); }
      if (document.activeElement !== ctl) { ctl.value = v == null ? "" : v; }
      if (F.list) {
        var dl = $("dl_" + F.k);
        dl.textContent = "";
        resolve(F.list).forEach(function (x) { var o = el("option"); o.value = x; dl.appendChild(o); });
      }
    });
    renderLists();
    renderNetwork();
  }

  /* ------------------------------------------------- línea y situación */

  function renderPicker() {
    var seg = $("lineSeg");
    seg.textContent = "";
    Object.keys(C.LINES).forEach(function (k) {
      var b = el("button");
      b.type = "button"; b.dataset.line = k; b.setAttribute("role", "tab");
      b.appendChild(el("span", "tag", C.LINES[k].code));
      b.appendChild(document.createTextNode(C.LINES[k].label));
      b.classList.toggle("on", k === S.line);
      b.setAttribute("aria-selected", k === S.line ? "true" : "false");
      seg.appendChild(b);
    });

    var box = $("outcomes");
    box.textContent = "";
    L().outcomes.forEach(function (o) {
      var b = el("button", "chip", o.label);
      b.type = "button"; b.dataset.outcome = o.id; b.title = o.desc; b.setAttribute("role", "radio");
      b.classList.toggle("on", o.id === S.outcome);
      b.setAttribute("aria-checked", o.id === S.outcome ? "true" : "false");
      box.appendChild(b);
    });

    var hints = {
      oc: "App Summary, Eligibility Letter, My Plans & Programs o comprobante de pago. Los campos se llenan solos.",
      mc: "SOA y App Summary del portal de la compañía. Los campos se llenan solos.",
      supp: "Aplicación o comprobante de pago. Los campos se llenan solos."
    };
    $("dropHint").textContent = hints[S.line] + (ocrReady() ? " Los escaneos y las capturas (también pegadas con Ctrl + V) se leen con OCR." : "");
  }

  /* --------------------------------------------------- pantalla de inicio --
     Cada nota nueva empieza aquí: se elige la línea o se sueltan los
     documentos del caso (el documento ya dice de qué línea es). */
  var starting = false;
  function renderStart() {
    $("startHello").textContent = U.greeting(new Date().getHours(), settings.autor) + " ¿Qué vas a anotar?";
    $("startAuthorHint").hidden = !!settings.autor;
    var box = $("startLines");
    box.textContent = "";
    Object.keys(C.LINES).forEach(function (k) {
      var b = el("button", "start-line" + (k === S.line ? " on" : ""));
      b.type = "button"; b.dataset.startLine = k;
      b.appendChild(el("span", "tag", C.LINES[k].code));
      b.appendChild(el("strong", null, C.LINES[k].label));
      b.appendChild(el("span", null, U.joinOr(C.LINES[k].outcomes.map(function (o) { return o.label; }))));
      box.appendChild(b);
    });
  }
  function showStart(on) {
    starting = !!on;
    document.body.classList.toggle("starting", starting);
    $("startScreen").hidden = !starting;
    if (starting) { renderStart(); }
    window.scrollTo(0, 0);
  }

  function setLine(line) {
    if (!C.LINES[line] || line === S.line) { return; }
    /* cada producto con lo suyo: lo de esta pestaña se guarda y se pone lo
       de la otra (vacío si no se abrió) */
    swapProduct(line);
    S.lineBase = "";
    /* cada línea tiene su lista oficial de compañías */
    syncCarrierChoice();
    afterOutcomeChange();
    autoOpenNext = true;
    renderFiles(); renderNetwork(); renderPicker(); syncInputs(); refresh();
  }

  function setOutcome(id) {
    if (id === S.outcome) { return; }
    S.outcome = id;
    S.chosen.outcome = S.line + "/" + id; S.outcomeBase = null;
    S.f.taskId = "";
    afterOutcomeChange();
    autoOpenNext = true;
    renderPicker(); syncInputs(); refresh();
  }

  function afterOutcomeChange() {
    var valid = L().gestiones.some(function (g) { return g.v === S.f.gestion; });
    if (!valid) { S.f.gestion = L().gestiones[0].v; }
  }

  /* ------------------------------------------------------------- carril */

  var railActive = "";

  function railTargets() {
    var out = [];
    each(document.querySelectorAll("#view-nota [data-rail]"), function (sec) {
      if (!sec.hidden) { out.push(sec); }
    });
    return out;
  }

  function renderRail() {
    var rail = $("rail");
    rail.textContent = "";
    railTargets().forEach(function (sec) {
      var b = el("button");
      b.type = "button"; b.dataset.target = sec.id;
      b.appendChild(el("span", "rail-label", sec.dataset.rail));
      var n = +sec.dataset.pending || 0;
      if (n) { var c = el("span", "rail-count", String(n)); c.title = n + " por revisar"; b.appendChild(c); }
      rail.appendChild(b);
    });
    markRail();
  }

  function markRail() {
    var targets = railTargets(), current = targets.length ? targets[0].id : "";
    targets.forEach(function (sec) { if (sec.getBoundingClientRect().top <= 150) { current = sec.id; } });
    /* al llegar al final, la última que empieza en la mitad de arriba de la
       pantalla, aunque no suba hasta arriba */
    if (targets.length && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) {
      targets.forEach(function (sec) { if (sec.getBoundingClientRect().top < window.innerHeight / 2) { current = sec.id; } });
    }
    /* la sección donde está el cursor manda */
    var act = document.activeElement;
    targets.forEach(function (sec) { if (act && act !== document.body && sec.contains(act)) { current = sec.id; } });
    railActive = current;
    each($("rail").children, function (b) {
      var on = b.dataset.target === current;
      b.classList.toggle("on", on);
      if (on) { b.setAttribute("aria-current", "true"); } else { b.removeAttribute("aria-current"); }
    });
  }

  /* ------------------------------------------------------------ salidas */

  function hasClientData() {
    return ["nombres", "apellidos", "plan", "compania", "mbi", "appId", "notas", "pendiente", "codigoQ"]
      .some(function (k) { return U.collapse(S.f[k]); }) ||
      /* lo de otra pestaña de producto también es de la nota */
      Object.keys(S.stash).some(function (l) { return ["plan", "compania", "prima"].some(function (k) { return U.collapse(S.stash[l].f[k]); }); }) ||
      /* y lo de las otras pólizas de Suplementario */
      Object.keys(S.pol.otras).some(function (pid) { return ["plan", "compania", "prima"].some(function (k) { return U.collapse(S.pol.otras[pid].f[k]); }); });
  }

  function isMoney(k) { return FIELD[k] && FIELD[k].type === "money"; }

  /* Valores que se deducen de otros. Nunca pisan lo que escribió el agente. */
  function derive() {
    var f = S.f;
    var pay = U.moneyNumber(f.prima);
    if (pay === 0 && !f.pagoEstado) { f.pagoEstado = "NO PREMIUM"; S.auto.pagoEstado = "calc"; }
    /* sin la prima en $0 (otra prima, o se borró o se quitó el documento que
       la trajo) el NO PREMIUM que se puso solo se quita */
    else if (pay !== 0 && f.pagoEstado === "NO PREMIUM" && S.auto.pagoEstado === "calc") { f.pagoEstado = ""; delete S.auto.pagoEstado; }
    var segPay = $("form").querySelector('[data-seg="pagoEstado"]');
    if (segPay) { syncSeg(segPay, f.pagoEstado || ""); }
    /* Medicare: el SOA es del día de la nota mientras nadie lo cambie */
    if (!U.collapse(f.soaFecha) || S.auto.soaFecha === "calc") {
      f.soaFecha = U.parseDate(f.fecha) || f.fecha; S.auto.soaFecha = "calc";
      var soa = $("f_soaFecha");
      if (soa && document.activeElement !== soa) { soa.value = f.soaFecha; }
    }
    /* Obamacare en OEP: Cobertura desde sale de la fecha de la nota (01/01
       o 02/01) mientras nadie la escriba ni la traiga un documento; sin OEP,
       la que se puso sola se quita */
    var oep = isOC() && !isOC("cancelada") && f.periodo === "OEP" ?N.oepStart(U.collapse(f.fecha) ? f.fecha : U.today()) : "";
    var ef = null;
    if (oep && (!U.collapse(f.efectiva) || S.auto.efectiva === "calc")) { f.efectiva = oep; S.auto.efectiva = "calc"; ef = oep; }
    else if (!oep && S.auto.efectiva === "calc") { f.efectiva = ""; delete S.auto.efectiva; ef = ""; }
    var efIn = ef === null ? null : $("f_efectiva");
    if (efIn && document.activeElement !== efIn) { efIn.value = ef; }
  }

  /* Quién escribe la nota, quién habló con el cliente, con qué NPN se hizo
     la app y quién la procesó. */
  function people() {
    var x = S.f.agenteExtra;
    return {
      me: memberByName(settings.autor),
      talker: memberByName(S.f.talker),
      agent: S.f.npnAgente === "__extra" && x ? { name: x.name, npn: x.npn, ini: U.initials(x.name) } : memberByName(S.f.npnAgente),
      /* en Medicare y Suplementario la app la hace quien escribe la nota */
      collab: S.line === "oc" ? memberByName(S.f.colaborador) : memberByName(settings.autor)
    };
  }

  function data() {
    var d = Object.assign({}, S.f), p = people();
    d.line = S.line; d.outcome = S.outcome;
    /* lo que el agente todavía no eligió ni confirmó (va en los avisos) */
    d.porElegir = FIELDS.filter(function (F) { return mustChoose(F) && fieldVisible(F); }).map(function (F) { return resolve(F.label); });
    d.ini = p.me ? p.me.ini : "";
    d.agente = p.agent ? p.agent.name : "";
    d.npn = p.agent ? p.agent.npn : "";
    d.agenteIni = p.agent ? agentIniOf(p.agent) : "";
    /* en la nota solo se nombra a quien no es el que la escribe */
    d.talkerNombre = p.talker && p.talker !== p.me ? p.talker.name : "";
    d.colaboradorNombre = p.collab && p.collab !== p.me ? p.collab.name : "";
    /* Reporte: si quien habló con el cliente no es quien procesó la app, sus
       iniciales van delante (DI: Q1234 - … (LI)). */
    var usePrefix = S.f.prefijo === "si" ? true : (S.f.prefijo === "no" ? false : !!(p.talker && p.collab && p.talker !== p.collab));
    d.reportPrefix = usePrefix && p.talker ? p.talker.ini : "";
    /* la agencia del agente cuyo NPN se usa, o la elegida arriba */
    d.oficina = N.officeFor(p.agent, settings.oficina);
    d.telefono = settings.telefonos[d.oficina] || "";
    d.botonRojo = settings.botonRojo;
    d.base = S.base;
    /* Medicare sin el interruptor de prima: el plan no cuesta nada */
    if (S.line === "mc" && !S.f.tienePrima) { d.prima = "0"; }
    /* el SMS y el email los firma quien habló con el cliente */
    var signer = p.talker || p.me;
    d.firmaNombre = signer ? signer.name : "";
    d.firmaTel = signer ? (signer.tel || "") : "";
    /* el asunto del email de Obamacare lleva sus iniciales (ER:, DI:) */
    d.talkerIni = signer ? signer.ini : "";
    /* hoja de cambios: el agente que atiende, el colaborador, y el NPN del
       proceso anterior (el agente del último documento) junto al elegido */
    d.sheetAgente = signer ? signer.name : "";
    d.sheetColaborador = p.collab ? p.collab.name : "";
    d.npnSeleccionado = p.agent ? npnLabel(p.agent.npn, agentIniOf(p.agent)) : "";
    var prev = N.docAgent(S.files);
    if (prev) {
      var m = settings.team.filter(function (t) { return (prev.npn && t.npn === prev.npn) || (prev.name && sameName(t.name, prev.name)); })[0];
      d.npnAnterior = npnLabel(prev.npn || (m && m.npn), m ? agentIniOf(m) : U.initials(prev.name));
    }
    /* Suplementario con varias pólizas: cada una con lo suyo sobre lo del
       caso. Con dos o más escritas, la nota lleva todas (d.polizas); con
       una, esa; si no, la que se ve. Con una sola póliza nada cambia. */
    if (S.line === "supp" && S.pol.orden.length > 1) {
      var views = polViews(d), active = views[S.pol.orden.indexOf(S.pol.cur)];
      var vs = views.filter(N.policyFilled);
      /* una póliza nunca lleva polizas: la nota es una copia de la que se ve */
      d = vs.length > 1 ? Object.assign({}, active, { polizas: vs }) : vs.length === 1 ? vs[0] : active;
    }
    return d;
  }

  function npnLabel(npn, ini) { return [U.collapse(npn), ini ? "(" + ini + ")" : ""].filter(Boolean).join(" "); }

  /* el cuadro crece con el texto, para leerlo entero sin barra de scroll */
  function fitHeight(box) {
    if (!box.offsetParent) { return; }
    box.style.height = "auto";
    box.style.height = (box.scrollHeight + 2) + "px";
  }

  var OUT = { note: "note", task: "task", report: "report", sms: "sms", email1: "email1", email2: "email2",
              emailSubject: "emailSubject", emailKeep: "emailKeep", emailCs: "emailCs" };
  var generated = { note: "", task: "", report: "", sms: "", email1: "", email2: "", emailSubject: "", emailKeep: "", emailCs: "" };

  function setOut(key, text) {
    generated[key] = text;
    var box = $(OUT[key]);
    if (!S.edited[key]) { box.value = text; }
    var stale = S.edited[key] && box.value !== text;
    $(key + "Regen").hidden = !S.edited[key];
    if (key === "note") {
      $("noteEdited").hidden = !S.edited.note;
      $("noteEdited").textContent = stale ? "Editada a mano: los cambios en los campos no se aplican" : "Editada a mano";
    }
  }

  /* El aviso es una sola línea ("Faltan 3 datos antes de copiar") que abre
     la lista; queda abierta mientras se escribe si se abrió. */
  var statusOpen = false;
  function renderStatus(warns) {
    var box = $("status");
    box.textContent = "";
    box.className = "status " + (warns.length ? "warn" : "ok");
    var head = el(warns.length ? "summary" : "div", "status-head");
    head.appendChild(el("span", "status-dot"));
    head.appendChild(el("strong", null, U.pendingLabel(warns.length)));
    if (!warns.length) { box.appendChild(head); return; }
    var det = el("details", "status-more");
    det.open = statusOpen;
    det.addEventListener("toggle", function () { statusOpen = det.open; });
    det.appendChild(head);
    var ul = el("ul");
    warns.forEach(function (w) { ul.appendChild(el("li", null, w)); });
    det.appendChild(ul);
    box.appendChild(det);
  }

  /* ---------------------------------------------------- pestañas de salida --
     Un texto a la vez. Hay pestaña para lo que aplica al caso: la nota y el
     task siempre; el reporte si se reporta; el SMS y el email si los hay; la
     Firma (el SMS y el email del enlace de firma) mientras hay un enlace. */
  var outTab = "note";
  var TAB_LABEL = { note: "Nota", task: "Task", report: "Reporte", sms: "SMS", email: "Email", sign: "Firma" };
  var TAB_OF = { note: "note", task: "task", report: "report", sms: "sms", email1: "email", email2: "email",
                 emailSubject: "email", emailKeep: "email", emailCs: "email" };
  function tabCards() { return Array.prototype.slice.call(document.querySelectorAll(".out [data-tab]")); }
  function tabApplies(card) { return !card.hidden && (card.dataset.tab !== "report" || $("reportNA").hidden); }
  function renderOutTabs() {
    var shown = tabCards().filter(tabApplies), keys = shown.map(function (c) { return c.dataset.tab; });
    if (keys.indexOf(outTab) < 0) { outTab = "note"; }
    var bar = $("outTabs");
    bar.textContent = "";
    keys.forEach(function (k) {
      var b = el("button", "out-tab" + (k === outTab ? " on" : ""), TAB_LABEL[k]);
      b.type = "button"; b.id = "tab-" + k; b.dataset.outTab = k;
      b.setAttribute("role", "tab");
      b.setAttribute("aria-selected", k === outTab ? "true" : "false");
      b.setAttribute("aria-controls", tabCards().filter(function (c) { return c.dataset.tab === k; })[0].id);
      b.tabIndex = k === outTab ? 0 : -1;
      bar.appendChild(b);
    });
    tabCards().forEach(function (c) {
      var off = c.dataset.tab !== outTab;
      var was = c.classList.contains("tab-off");
      c.classList.toggle("tab-off", off);
      /* un texto que estaba oculto no tenía alto: se ajusta al mostrarse */
      if (was && !off) { each(c.querySelectorAll("textarea"), fitHeight); }
    });
  }
  function showTab(k, focus) {
    if (!TAB_LABEL[k]) { return; }
    outTab = k;
    renderOutTabs();
    if (focus) { var b = $("tab-" + outTab); if (b) { b.focus(); } }
  }

  function refresh() {
    derive();
    updateVisibility();
    var d = data(), p = people();

    var task = N.buildTask(d);
    setOut("task", task);
    if (S.edited.task) { d.taskText = $("task").value; }

    var report = N.buildReport(d);
    var reportable = !!O().report;
    $("report").hidden = !reportable;
    $("copyReport").hidden = !reportable;
    $("reportNA").hidden = reportable;
    $("dockReport").hidden = !reportable;
    /* Medicare sin cambios va al canal NO CHANGE y no lleva iniciales delante */
    $("reportHint").hidden = !mcSin();
    $("prefixBox").hidden = !reportable || !p.talker || mcSin();
    $("prefix").checked = !!d.reportPrefix;
    $("prefixLabel").textContent = p.talker ? "Anteponer a quien habló con el cliente (" + p.talker.ini + ":)" : "Anteponer a quien habló con el cliente";
    setOut("report", report);
    /* con grupos de cobertura, una línea por grupo: el cuadro crece */
    if (/\n/.test($("report").value)) { fitHeight($("report")); } else { $("report").style.height = ""; }

    setOut("note", N.buildNote(d, { sinAcentos: settings.sinAcentos }));

    var noSms = !!O().noSms;
    $("smsCard").hidden = noSms;
    $("dockSms").hidden = noSms;
    setOut("sms", N.buildSms(d));
    fitHeight($("sms"));
    var info = N.smsInfo($("sms").value);
    $("smsCount").textContent = info.length + " caracteres · " + info.parts + (info.parts === 1 ? " mensaje" : " mensajes");
    $("smsCount").title = info.unicode ? "Con acentos o emojis cada mensaje admite 70 caracteres; si no, 160." : "";

    /* SMS de una app enviada (Obamacare, Medicare o Suplementario) y email
       de una app de Obamacare o de Suplementario, o con la cotización de
       Obamacare si revisará los planes: en español o en inglés */
    var quote = (isOC("pendiente") && !!S.f.revisaPlanes && !!N.buildEmail(d, 1)) || isSupp("cotizacion");
    var smsLang = O().id === "enviada", email = isOC("enviada") || isSupp("enviada") || quote;
    each(document.querySelectorAll("[data-lang-seg]"), function (seg) {
      /* el Consent y el SOA siempre: su plantilla sale del idioma */
      seg.hidden = !(seg.closest("#sec-firma") || (seg.closest("#emailCard") ? email : smsLang));
      syncSeg(seg, S.f.idioma || "es");
    });
    $("emailCard").hidden = !email;
    if (email) {
      var one = isSupp() || quote;
      $("emailPart2").hidden = one;
      $("emailHead1").textContent = quote ? "Cotización" : one ? "Aplicación y póliza" : "1 · Documentos y plan";
      setOut("email1", N.buildEmail(d, 1));
      if (!one) { setOut("email2", N.buildEmail(d, 2)); }
      fitHeight($("email1")); if (!one) { fitHeight($("email2")); }
      /* Obamacare: el asunto y lo que se escribía a mano en la plantilla de Zoho */
      ["emailSubject", "emailKeep", "emailCs"].forEach(function (k) {
        var text = one ? "" : N.buildEmail(d, { emailSubject: "subject", emailKeep: "keep", emailCs: "cs" }[k]);
        $(k + "Part").hidden = !text;
        setOut(k, text);
        fitHeight($(k));
      });
    }
    /* abrir el SMS en el teléfono y el email en el correo, si hay número o email */
    $("smsOpen").hidden = noSms || !N.smsLink(S.f.clienteTel, "x");
    $("emailOpen").hidden = !email || !N.mailtoLink(S.f.clienteEmail, "x");
    S.copyPos = 0;
    syncNext();
    updateFileNames();

    var shown = $("note").value;
    $("noteCount").textContent = shown.length + " caracteres";
    renderStatus(N.warnings(d, shown));
    $("autor").classList.toggle("needs", !d.ini);

    renderTaskOptions(d);
    updatePeopleSummary();
    $("outcomeDesc").textContent = O().desc + ".";
    renderPolicies();
    updateFilePols();
    renderSign(d);
    renderSheet(d);
    renderOutTabs();
    updateSummaries();
    if (autoOpenNext) { var kind = autoOpenNext; autoOpenNext = false; autoOpen(kind); }
    renderRail();
    renderReviewBar();
  }

  /* --------------------------------------------- Consent y SOA para firmar --
     En Obamacare Pendiente, el Consent; en Medicare, el SOA. La plantilla
     sale de la oficina de Ajustes y del idioma del cliente. Todos los
     valores salen de la nota (no se cambian aquí: se corrigen arriba), y el
     documento se ve en pantalla tal como saldrá, llenado aquí mismo con
     PDF.js. Se descarga igual (el SOA, sin llenar: el nombre y el teléfono
     del beneficiario son para Cliq y el SMS); el enlace de firma solo se
     arma, no se envía nada. */
  var signKind = "";

  function signValues(d, kind) { return FM.values(kind, d); }

  /* La vista previa se vuelve a dibujar solo cuando cambia algo de lo que
     lleva el PDF, un momento después de dejar de escribir. Si mientras tanto
     cambió otra vez, lo viejo se descarta. */
  var preview = { sig: "", timer: 0, run: 0 };
  function previewMessage(text) {
    var box = $("signPreview");
    box.textContent = "";
    box.appendChild(el("p", "sign-preview-msg", text));
  }
  function schedulePreview(key, map) {
    var sig = key + "|" + JSON.stringify(map);
    if (sig === preview.sig) { return; }
    preview.sig = sig;
    clearTimeout(preview.timer);
    preview.timer = setTimeout(function () { drawPreview(key, map); }, 350);
  }
  function drawPreview(key, map) {
    var run = ++preview.run, box = $("signPreview"), bytes = FM.templateBytes(key);
    if (!bytes || !window.pdfjsLib) { previewMessage("Esta copia de la herramienta no trae la plantilla de " + FM.TEMPLATES[key].label + "."); return; }
    var width = Math.max(320, (box.clientWidth || 700) - 20);
    FM.fillPdf(window.pdfjsLib, bytes, map).then(function (out) {
      return run === preview.run ? FM.renderPreview(window.pdfjsLib, out, width, Math.min(window.devicePixelRatio || 1, 2)) : null;
    }).then(function (pages) {
      if (!pages || run !== preview.run) { return; }
      box.textContent = "";
      pages.forEach(function (c, i) { c.setAttribute("aria-label", "Página " + (i + 1)); box.appendChild(c); });
    }, function () {
      if (run !== preview.run) { return; }
      preview.sig = "";
      previewMessage("No se pudo mostrar el documento.");
    });
  }

  /* ------------------------------------------------------ hoja de cambios --
     Obamacare Pendiente: la hoja para el colaborador. Se dibuja con los datos
     de la nota; al imprimir, solo ella sale en el papel o en el PDF. */
  var sheetName = "";
  function renderSheet(d) {
    var on = N.needsSheet(d);
    $("sec-hoja").hidden = !on;
    if (!on) { return; }
    var s = N.changeSheet(d);
    sheetName = s.archivo;
    $("sheetFile").textContent = s.archivo + ".pdf";
    drawSheet($("sheetPreview"), s);
    fitSheet();
    renderSheetWhere();
  }

  /* Guardar la hoja como PDF en su carpeta (la de "Hoja de cambios" en
     Ajustes, si no la de OC, si no la general) */
  function renderSheetWhere() {
    var can = canSave && !!window.QA.sheetpdf;
    $("sheetSave").hidden = !can;
    $("sheetWhere").hidden = !can;
    if (!can) { return; }
    var t = N.netDirFor(netDirs, "oc", "hoja");
    $("sheetWhere").textContent = t.dir ? "«Guardar en la carpeta» la deja en: " + (t.dir.name || "la carpeta elegida") +
      (t.key === "oc:hoja" ? "." : ". Para usar otra, elígela en Ajustes > Carpetas del Network, en «Hoja de cambios».")
      : "Elige su carpeta en Ajustes > Carpetas del Network («Hoja de cambios»), o se pedirá al guardar.";
  }
  function saveSheet() {
    var s = N.changeSheet(data()), btn = $("sheetSave");
    var file = new Blob([window.QA.sheetpdf.sheetPdf(s)], { type: "application/pdf" });
    var job = { k: "hoja", file: file, name: N.safeFileName(s.archivo) + ".pdf" };
    ensureNetDir("hoja").then(function (dir) { return writeOne(dir, job); }).then(function (ok) {
      if (!ok) { return; }
      flashButton(btn);
      toast("Hoja de cambios guardada: " + job.name);
    }).catch(function (e) { saveProblem(e, "Guardar en la carpeta"); });
  }

  /* la vista previa es la página entera, achicada al ancho de la tarjeta */
  var SHEET_WIDTH = 780;
  function fitSheet() {
    var frame = $("sheetPreview").parentNode;
    if (!frame.clientWidth) { return; }
    $("sheetPreview").style.zoom = String(Math.min(1, (frame.clientWidth - 2) / SHEET_WIDTH));
  }

  function drawSheet(box, s) {
    var dash = "—";
    function txt(tag, cls, t) { return el(tag, cls, U.collapse(t) ? t : dash); }
    function item(label, value, mark) {
      var w = el("div", "sh-item" + (mark ? " sh-mark" : ""));
      w.appendChild(el("div", "sh-label", label));
      w.appendChild(txt("div", "sh-value", value));
      return w;
    }
    box.textContent = "";
    var head = el("div", "sh-head");
    var ht = el("div");
    ht.appendChild(el("h1", "sh-title", s.titulo));
    if (s.anio) { ht.appendChild(el("div", "sh-sub", "Datos actualizados para " + s.anio)); }
    head.appendChild(ht);
    var date = el("div", "sh-date", "Fecha: ");
    date.appendChild(el("strong", null, s.fecha));
    head.appendChild(date);
    box.appendChild(head);

    var legend = el("p", "sh-legend");
    legend.appendChild(el("span", "sh-swatch"));
    legend.appendChild(document.createTextNode("Los datos resaltados indican cambios en relación con el proceso anterior" + (s.anioAnterior ? " (" + s.anioAnterior + ")" : "") + "."));
    box.appendChild(legend);
    box.appendChild(el("div", "sh-banner", "PROCESAR POR EL PORTAL: " + s.portal));

    var top = el("div", "sh-grid3");
    var c1 = el("div"), c2 = el("div"), c3 = el("div");
    c1.appendChild(item("Cliente", s.cliente));
    c1.appendChild(item("Colaborador", s.colaborador));
    c1.appendChild(item("Carta de consentimiento", s.consent));
    c2.appendChild(item("Código de Zoho", s.codigo));
    c2.appendChild(item("NPN anterior", s.npnAnterior));
    c3.appendChild(item("Agente", s.agente));
    c3.appendChild(item("NPN seleccionado", s.npnSeleccionado, true));
    [c1, c2, c3].forEach(function (c) { top.appendChild(c); });
    box.appendChild(top);

    box.appendChild(el("h2", "sh-h2", "Plan elegido"));
    if (s.plan) {
      var plan = el("div", "sh-plan");
      var pn = el("div", "sh-plan-name");
      pn.appendChild(el("span", "sh-chip", "ELEGIDO"));
      pn.appendChild(txt("span", null, s.plan.nombre));
      plan.appendChild(pn);
      var pr = el("div", "sh-plan-cell");
      pr.appendChild(el("div", "sh-plan-label", "Prima"));
      pr.appendChild(el("div", "sh-plan-big", s.plan.prima ? s.plan.prima + "/mo" : dash));
      plan.appendChild(pr);
      var st = el("div", "sh-plan-cell");
      st.appendChild(el("div", "sh-plan-label", "Inicia cobertura"));
      st.appendChild(el("div", "sh-plan-big", s.plan.inicio || dash));
      plan.appendChild(st);
      box.appendChild(plan);
    } else {
      box.appendChild(el("p", "sh-empty", "Sin plan elegido: selecciona uno en Planes cotizados."));
    }

    box.appendChild(el("h2", "sh-h2", "Datos de contacto"));
    var ct = el("div", "sh-grid2");
    s.contacto.forEach(function (c) { ct.appendChild(item(c.label, c.value, c.cambio)); });
    box.appendChild(ct);

    box.appendChild(el("h2", "sh-h2", "Integrantes del hogar"));
    var table = el("table", "sh-table"), thead = el("thead"), hr = el("tr");
    ["Nombre", "Nac. (DOB)", "Sexo", "En taxes", "Solicita cobertura", "Estatus migratorio", "Income anual estimado"].forEach(function (h, i) {
      hr.appendChild(el("th", i === 6 ? "num" : (i === 3 || i === 4 ? "mid" : null), h));
    });
    thead.appendChild(hr); table.appendChild(thead);
    var tb = el("tbody");
    s.personas.forEach(function (p) {
      var tr = el("tr", p.nuevo ? "sh-new" : null);
      var name = txt("td", "sh-name", p.nombre);
      if (p.nuevo) { name.appendChild(el("span", "sh-tag", "Nuevo")); }
      tr.appendChild(name);
      tr.appendChild(txt("td", p.cambio.dob ? "sh-mark" : null, p.dob));
      tr.appendChild(txt("td", null, p.sexo));
      tr.appendChild(el("td", "mid " + (p.taxes ? "sh-yes" : "sh-no") + (p.cambio.taxes ? " sh-mark" : ""), p.taxes ? "Sí" : "No"));
      tr.appendChild(el("td", "mid " + (p.cobertura ? "sh-yes" : "sh-no") + (p.cambio.cobertura ? " sh-mark" : ""), p.cobertura ? "Sí" : "No"));
      tr.appendChild(txt("td", p.cambio.estatus ? "sh-mark" : null, p.estatus));
      tr.appendChild(txt("td", "num" + (p.cambio.ingreso ? " sh-mark" : ""), p.ingreso));
      tb.appendChild(tr);
    });
    s.quitados.forEach(function (n) {
      var tr = el("tr", "sh-gone");
      tr.appendChild(el("td", "sh-name", n));
      var td = el("td", null, "Se quita del hogar");
      td.colSpan = 6;
      tr.appendChild(td);
      tb.appendChild(tr);
    });
    table.appendChild(tb);
    var tf = el("tfoot"), fr = el("tr"), fl = el("td", "num", "Income anual estimado del hogar" + (s.anio ? " " + s.anio : ""));
    fl.colSpan = 6;
    fr.appendChild(fl);
    fr.appendChild(txt("td", "num", s.total));
    tf.appendChild(fr); table.appendChild(tf);
    box.appendChild(table);

    var foot = el("div", "sh-foot");
    foot.appendChild(el("span", null, "Uso interno · sin SSN"));
    foot.appendChild(el("span", null, "Q Agency Toolbox · Verificación previa"));
    box.appendChild(foot);
  }

  /* Imprime solo la hoja; el título de la página es el nombre que propone
     «Guardar como PDF». */
  function printSheet() {
    var d = data(), s = N.changeSheet(d), title = document.title;
    drawSheet($("printSheet"), s);
    document.title = s.archivo;
    document.body.classList.add("printing-sheet");
    var done = function () {
      document.title = title;
      document.body.classList.remove("printing-sheet");
      window.removeEventListener("afterprint", done);
    };
    window.addEventListener("afterprint", done);
    window.print();
  }

  function renderSign(d) {
    var sec = $("sec-firma"), kind = FM.formKind(d);
    sec.hidden = !kind;
    /* sin formulario tampoco hay enlace: su pestaña se va */
    if (!kind) { renderSignLink("", d); return; }
    var key = FM.templateKey(kind, d.oficina, S.f.idioma), T = FM.TEMPLATES[key];
    var title = kind === "soa" ? "SOA" : "Consent";
    sec.dataset.rail = title;
    $("signTitle").textContent = title + " para firmar";
    /* el Consent es de la agencia del agente del NPN, o de la oficina elegida
       arriba: se confirma cuál se usará y por qué */
    var tpl = $("signTemplate");
    tpl.textContent = "";
    tpl.classList.toggle("sign-office", kind === "consent");
    if (kind === "consent") {
      var ag = people().agent, byAgent = !!(ag && ag.oficina && ag.oficina === d.oficina && U.collapse(ag.npn));
      tpl.appendChild(document.createTextNode("Se usará el Consent de "));
      tpl.appendChild(el("strong", null, d.oficina));
      tpl.appendChild(document.createTextNode(" (" + T.label + "). " + (byAgent
        ? "Es la agencia de " + ag.name + ", el NPN de la app; se cambia en Ajustes > Equipo."
        : "Revisa que sea la oficina correcta; si no, cámbiala arriba, debajo de Q Agency Toolbox, o elige la agencia del agente en Ajustes > Equipo.")));
    } else {
      tpl.textContent = "Plantilla: " + T.label + ". Se descarga sin llenar: la sección del agente se completa y se firma después de que firme el cliente.";
    }
    /* el SOA no lleva datos: se descarga la plantilla tal cual */
    $("signDownload").textContent = kind === "soa" ? "Descargar PDF" : "Descargar PDF lleno";
    signKind = kind;
    var v = signValues(d, kind);
    schedulePreview(key, FM.fieldMap(key, v));

    var phone = kind === "soa" ? v.beneficiaryPhone : S.f.clienteTel, email = S.f.clienteEmail;
    /* los mensajes internos (Cliq) nombran al cliente como en Zoho: "Apellido, Nombre" */
    $("signCliq").value = FM.cliqText(kind, N.zohoName(S.f) || (kind === "soa" ? v.beneficiaryName : v.clientName), email, phone);
    fitHeight($("signCliq"));
    renderSignSend(kind, d, v, key, T);
    renderSignLink(kind, d, title, phone, email);
  }

  /* El enlace de firma sale al crearlo: no se manda ningún email, el agente
     se lo pasa al cliente por SMS o email. Los dos textos van en la pestaña
     Firma, con los demás textos para copiar; el enlace se selecciona de ahí.
     La sección solo dice dónde están. */
  function renderSignLink(kind, d, title, phone, email) {
    var url = kind ? sentLink(kind, d) : "", was = $("signCard").hidden;
    $("signCard").hidden = !url;
    /* la pestaña aparece o se va con el enlace */
    if (was !== !url) { renderOutTabs(); }
    $("signLinkHint").hidden = !url;
    if (!url) { return; }
    var t = FM.signTexts(kind, d, url);
    $("signCardTitle").textContent = "Enlace de firma del " + title;
    $("signSms").value = t.sms;
    $("signEmail").value = t.email;
    $("signSmsOpen").hidden = !N.smsLink(phone, "x");
    $("signEmailOpen").hidden = !N.mailtoLink(email, "x");
    fitHeight($("signSms")); fitHeight($("signEmail"));
  }

  function downloadSign(btn) {
    var d = data(), kind = FM.formKind(d);
    if (!kind) { return; }
    var key = FM.templateKey(kind, d.oficina, S.f.idioma), bytes = FM.templateBytes(key);
    if (!bytes || !window.pdfjsLib) { toast("Esta copia de la herramienta no trae la plantilla de " + FM.TEMPLATES[key].label + "."); return; }
    var name = FM.downloadName(d, kind);
    btn.disabled = true;
    FM.fillPdf(window.pdfjsLib, bytes, FM.fieldMap(key, signValues(d, kind))).then(function (out) {
      var a = el("a");
      a.href = URL.createObjectURL(new Blob([out], { type: "application/pdf" }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      toast("PDF listo: " + name);
    }, function () { toast("No se pudo llenar el PDF."); }).then(function () { btn.disabled = false; });
  }

  /* El enlace del cliente para este documento: el del envío que se acaba de
     hacer o, después, el de Firmas (el más nuevo con el mismo archivo y el
     mismo email), mientras espera la firma. */
  function sentLink(kind, d) {
    var file = FM.downloadName(d, kind), email = U.collapse(S.f.clienteEmail).toLowerCase();
    var same = function (x) { return x.fileName === file && String(x.email || "").toLowerCase() === email; };
    if (helper.sent && helper.sent.kind === kind && same(helper.sent)) {
      /* ya firmó el cliente (o terminó sin firmar): el enlace ya no sirve */
      var now = helper.docs.filter(function (x) { return x.id === helper.sent.id; })[0];
      return !now || ["sent", "viewed"].indexOf(String(now.status).toLowerCase()) >= 0 ? helper.sent.link : "";
    }
    var doc = (helper.ok ? helper.docs : []).filter(function (x) {
      var m = x.meta || {};
      return m.kind === kind && FM.signLink(x.link) && same({ fileName: m.fileName, email: x.email });
    })[0];
    return doc ? FM.signLink(doc.link) : "";
  }

  /* los números de las plantillas de DocuSeal, para el archivo del equipo */
  function formTemplateIds() {
    var out = {};
    Object.keys(FM.TEMPLATES).forEach(function (k) { if (settings.signTemplates[k]) { out[k] = settings.signTemplates[k]; } });
    return out;
  }

  /* los códigos de firma de las oficinas, para el archivo del equipo */
  function formSignCodes() {
    var out = {};
    C.OFFICES.forEach(function (o) { var c = U.collapse(settings.signCodes[o]); if (c) { out[o] = c; } });
    return out;
  }

  /* Ajustes: el código de firma de cada oficina (oculto, como una contraseña) */
  function renderSignCodes() {
    var box = $("signCodeRows");
    box.textContent = "";
    C.OFFICES.forEach(function (o) {
      var lab = el("label", "mini");
      lab.appendChild(el("span", null, "Código de firma de " + o));
      var inp = el("input"); inp.type = "password"; inp.spellcheck = false; inp.autocomplete = "off";
      inp.placeholder = "Viene en el archivo del equipo"; inp.value = settings.signCodes[o] || ""; inp.dataset.signCode = o;
      lab.appendChild(inp);
      box.appendChild(lab);
    });
  }

  /* Ajustes: el número de la plantilla de DocuSeal de cada formulario */
  function renderSignTemplates() {
    var box = $("signTplRows");
    box.textContent = "";
    Object.keys(FM.TEMPLATES).forEach(function (k) {
      var lab = el("label", "mini");
      lab.appendChild(el("span", null, FM.TEMPLATES[k].label));
      var inp = el("input"); inp.type = "text"; inp.inputMode = "numeric"; inp.spellcheck = false; inp.autocomplete = "off";
      inp.placeholder = "Número de la plantilla"; inp.value = settings.signTemplates[k] || ""; inp.dataset.signTpl = k;
      lab.appendChild(inp);
      box.appendChild(lab);
    });
  }

  /* ------------------------------------------------- ayudante de firma --
     El envío a firmar pasa por signing-helper.ps1, que corre en esta
     computadora (127.0.0.1) con la clave de DocuSeal: la página nunca la ve.
     El instalador deja junto a la herramienta helper-config.js con el token
     que el ayudante pide; ninguna página web puede leer ese archivo. Cada
     minuto se pregunta qué documentos ya se firmaron: un firmado se guarda
     solo en su carpeta del Network cuando esa carpeta ya está elegida y con
     permiso, y si no, quedan Guardar y Descargar. Los documentos se quedan
     en el servidor de firma; el tablero Firmas muestra los que se enviaron
     desde esta computadora, y ahí también firma el agente el SOA, se cancela
     uno enviado por error y se borra uno que no se firmó. */
  var helper = { token: "", up: false, ok: false, error: "", badCode: "", docs: [], more: false, limit: FM.SIGN_HISTORY_STEP, filter: "all",
    sent: null, pdfs: {}, busy: {}, tried: {}, savePending: {}, downloaded: {}, note: {} };

  /* El código de firma que va con cada pedido: la clave de DocuSeal no está
     en ninguna computadora, la pone la pasarela del servidor cuando el
     código es de una de las oficinas. */
  var signCodeTimer = 0;
  function signCode() { return FM.officeCode(settings.signCodes, settings.oficina, C.OFFICES); }

  /* lo que dice la página cuando falta el código, el servidor no lo acepta,
     o el ayudante no está listo */
  function helperProblem() {
    if (helper.error === "codigo") {
      return "El servidor de firma no aceptó el código de la oficina. Pide el archivo del equipo actualizado e impórtalo en Ajustes > Equipo.";
    }
    if (helper.error === "sin-codigo") {
      return "Falta el código de firma de la oficina. Viene en el archivo del equipo: impórtalo en Ajustes > Equipo.";
    }
    return "El ayudante de firma no está listo. Vuelve a instalar la herramienta con el paquete de Windows.";
  }

  function loadHelper() {
    if (location.protocol !== "file:" || !window.fetch) { return; }
    var s = document.createElement("script");
    s.src = "helper-config.js";
    s.onload = function () {
      var c = window.QA_HELPER;
      try { delete window.QA_HELPER; } catch (e) { window.QA_HELPER = undefined; }
      if (!c || !/^[0-9a-f]{64}$/.test(String(c.token || ""))) { return; }
      helper.token = c.token;
      if (viewFromHash() === "firmas") { setView("firmas"); } else { renderFirmas(); checkHelper(); }
      setInterval(function () { checkHelper(); }, 60000);
    };
    s.onerror = function () { s.remove(); };
    document.head.appendChild(s);
  }

  function helperFetch(path, body, binary) {
    var opt = { method: body === undefined ? "GET" : "POST", cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" };
    if (body !== undefined) {
      var sentCode = signCode();
      opt.headers = { "Content-Type": "application/json", "X-Helper-Token": helper.token, "X-Office-Code": sentCode };
      opt.body = JSON.stringify(body);
    }
    return fetch(C.HELPER_URL + path, opt).then(function (r) {
      if (!r.ok) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          /* el servidor no aceptó el código: no se vuelve a probar hasta que cambie */
          if (j && j.error === "codigo") { helper.badCode = sentCode; helper.error = "codigo"; helper.ok = false; }
          var e = new Error((j && j.error) || "http " + r.status); e.info = j || {}; throw e;
        });
      }
      return binary ? r.arrayBuffer() : r.json();
    });
  }

  function checkHelper() {
    if (!helper.token) { return; }
    helperFetch("/health").then(function (h) {
      var code = signCode();
      helper.up = true;
      helper.error = !h.ok ? "ayudante" : !code ? "sin-codigo" : code === helper.badCode ? "codigo" : "";
      helper.ok = !helper.error;
      return helper.ok ? helperFetch("/list", { limit: helper.limit }) : { docs: [], more: false };
    }).then(function (r) {
      helper.docs = Array.isArray(r.docs) ? r.docs : [];
      helper.more = !!r.more;
      renderFirmas();
      renderSign(data());
      helper.docs.forEach(function (doc) {
        if (!FM.signedStatus(doc.status).done || doc.saved) { return; }
        /* guardado, pero el ayudante no lo pudo marcar: se reintenta */
        if (helper.savePending[doc.id]) { markSaved(doc, ""); } else { autoSaveSigned(doc); }
      });
    }).catch(function (e) {
      /* sin respuesta: el ayudante no está. Si respondió con un error, sigue
         abierto y la lista queda como estaba. */
      if (!e || !e.info) { helper.up = false; helper.ok = false; }
      if (!helper.ok) { helper.docs = []; }
      renderFirmas();
      renderSign(data());
    });
  }

  /* «Enviado por» en Firmas: quien usa la herramienta (o, sin él, el agente del NPN) */
  function requesterName() {
    var p = people(), who = (p.me && p.me.name) || (p.agent && p.agent.name) || "";
    return U.titleCase(who);
  }

  /* el teléfono del agente del SOA: el personal (Tel. SOA) del agente del NPN en Ajustes > Equipo, nunca el directo */
  function signSendPayload(kind, d, v, key) {
    var ag = people().agent;
    return FM.buildSendPayload(kind, d, v, { templateId: settings.signTemplates[key], requester: requesterName(), agentTel: (ag && ag.telSoa) || "" });
  }

  /* El bloque «Enviar a firmar» de la sección: qué falta, o el botón. */
  function renderSignSend(kind, d, v, key, T) {
    var btn = $("signSend"), msg = "";
    btn.hidden = true;
    if (!helper.token) {
      msg = "Para enviar a firmar desde aquí, instala la herramienta con el paquete de Windows: trae el ayudante de firma.";
    } else if (!helper.up) {
      msg = "El ayudante de firma no responde. Se abre solo al iniciar sesión en Windows; si sigue así, vuelve a instalar la herramienta.";
    } else if (!helper.ok) {
      msg = helperProblem();
    } else {
      var r = signSendPayload(kind, d, v, key);
      if (!r.ok) {
        var what = { plantilla: "el número de la plantilla «" + T.label + "» en Ajustes", email: "el email del cliente", nombre: "el nombre del cliente",
          agente: "el agente del NPN", telAgente: "el teléfono personal del agente del NPN (Tel. SOA en Ajustes > Equipo: el que tiene la compañía, no el directo)" };
        msg = "Para enviarlo falta " + r.missing.map(function (m) { return what[m]; }).join(", ") + ".";
      } else {
        btn.hidden = false;
        msg = "Se crea el enlace de firma de " + r.body.recipient.name + " (" + r.body.recipient.email + "); no se le envía ningún email: " +
          "el SMS y el email con el enlace salen en la pestaña Firma, junto a Nota y Task. " + (kind === "soa"
          ? "Cuando el cliente firme, " + r.body.agent.name + " firma desde Firmas con sus datos ya llenos, y el PDF se guarda solo en el Network ("
          : "Cuando el cliente firme, el PDF se guarda solo en el Network (") + r.body.meta.fileName + ").";
      }
    }
    $("signSendStatus").textContent = msg;
  }

  function sendError(e) {
    var info = (e && e.info) || {};
    if (info.error === "docuseal" && info.detail === "pasarela") {
      return "El servidor de firma todavía no tiene lista su clave de DocuSeal. Avisa a quien administra el servidor de firmas.";
    }
    if (info.error === "docuseal") {
      return "El servidor de firma no aceptó el envío (" + info.status + ")" + (info.detail ? ": " + String(info.detail).slice(0, 500) + "." :
        ". Revisa el número de la plantilla y que su firmante se llame «Cliente» (y, en el SOA, el segundo «Agente»).");
    }
    if (info.error === "datos") { return "El ayudante de firma rechazó los datos: revisa el nombre y el email del cliente y el agente del NPN."; }
    if (info.error === "conexion") { return "No hubo conexión con el servidor de firma. Intenta de nuevo en un momento."; }
    if (info.error === "codigo") { return helperProblem(); }
    if (info.error === "sin-codigo") { helper.error = "sin-codigo"; helper.ok = false; return helperProblem(); }
    return "No se pudo enviar a firmar. Revisa que el ayudante de firma esté abierto.";
  }

  function sendForSignature(btn) {
    var d = data(), kind = FM.formKind(d);
    if (!kind || !helper.ok) { return; }
    var key = FM.templateKey(kind, d.oficina, S.f.idioma), r = signSendPayload(kind, d, signValues(d, kind), key);
    if (!r.ok) { return; }
    var title = kind === "soa" ? "SOA" : "Consent";
    if (!window.confirm("¿Crear el enlace de firma del " + title + " de " + r.body.recipient.name + "?")) { return; }
    btn.disabled = true;
    helperFetch("/send", r.body).then(function (res) {
      flashButton(btn);
      if (res && FM.signLink(res.link)) {
        helper.sent = { id: String(res.id || ""), kind: kind, fileName: r.body.meta.fileName, email: r.body.recipient.email.toLowerCase(),
          link: FM.signLink(res.link) };
      }
      renderSign(data());
      showTab("sign");
      toast("Enlace de firma del " + title + " listo: mándaselo al cliente por SMS o email. Su estado se ve en Firmas.");
      checkHelper();
    }, function (e) { toast(sendError(e)); }).then(function () { btn.disabled = false; });
  }

  /* el nombre con que se guarda: el del Network que viajó con el documento */
  function signedName(doc) {
    var n = String((doc.meta && doc.meta.fileName) || "").replace(/\.pdf$/i, "");
    return N.safeFileName(n || "Documento firmado " + doc.id) + ".pdf";
  }

  function signedPdf(id) {
    if (helper.pdfs[id]) { return Promise.resolve(helper.pdfs[id]); }
    return helperFetch("/pdf", { id: id }, true).then(function (buf) { return (helper.pdfs[id] = new Uint8Array(buf)); });
  }

  /* Ya está en el Network: el ayudante lo marca como guardado para todo el
     equipo (no se borra del servidor). Si es el documento de la nota
     abierta, se marca Network. */
  function markSaved(doc, msg) {
    var id = doc.id, meta = doc.meta || {};
    helper.savePending[id] = true;
    return helperFetch("/saved", { id: id }).then(function () {
      doc.saved = true;
      delete helper.savePending[id]; delete helper.pdfs[id]; delete helper.downloaded[id]; delete helper.note[id];
      var d = data();
      if (meta.netKey && meta.line === S.line && FM.formKind(d) === meta.kind && signedName({ id: id, meta: { fileName: FM.downloadName(d, meta.kind) } }) === signedName(doc)) {
        S.f.net[meta.netKey] = true; S.dirty = true; renderNetwork(); refresh();
      }
      renderFirmas();
      if (msg) { toast(msg); }
    }, function () {
      helper.note[id] = "Guardado en el Network. Firmas no lo pudo marcar todavía: se intenta otra vez en un minuto.";
      renderFirmas();
    });
  }

  function autoSaveSigned(doc) {
    var id = doc.id, meta = doc.meta || {}, name = signedName(doc);
    if (helper.busy[id] || helper.tried[id] || !canSave) { return; }
    /* sin formulario ni carpeta no se sabe dónde va: no se guarda solo */
    if (!FIRMAS_KIND[meta.kind] || !meta.netKey || !meta.fileName) { return; }
    helper.tried[id] = true;
    var dir = N.netDirFor(netDirs, meta.line || S.line, meta.netKey).dir;
    if (!dir) { helper.note[id] = "Falta elegir la carpeta del Network en Ajustes: usa Guardar o Descargar."; renderFirmas(); return; }
    helper.busy[id] = true;
    dir.queryPermission({ mode: "readwrite" }).then(function (p) {
      if (p !== "granted") { throw { quiet: "El navegador pide permiso para la carpeta: usa Guardar." }; }
      /* uno con el mismo nombre no se reemplaza sin preguntar */
      return dir.getFileHandle(name).then(function () {
        throw { quiet: "Ya hay un archivo con ese nombre en la carpeta: usa Guardar para reemplazarlo, o Descargar." };
      }, function () { return null; });
    }).then(function () { return signedPdf(id); })
      .then(function (bytes) { return writeOne(dir, { name: name, file: bytes }); })
      .then(function (ok) {
        if (!ok) { throw { quiet: "No se guardó: usa Guardar o Descargar." }; }
        return markSaved(doc, "Firmado y guardado en el Network: " + name);
      })
      .catch(function (e) {
        helper.note[id] = (e && e.quiet) || "No se pudo guardar solo: usa Guardar o Descargar.";
        renderFirmas();
      })
      .then(function () { delete helper.busy[id]; });
  }

  /* Guardar a mano: puede pedir permiso o la carpeta (hace falta el clic). */
  function saveSignedManually(doc, btn) {
    var meta = doc.meta || {}, name = signedName(doc);
    btn.disabled = true;
    ensureNetDir(meta.netKey, meta.line).then(function (dir) {
      return signedPdf(doc.id).then(function (bytes) { return writeOne(dir, { name: name, file: bytes }); });
    }).then(function (ok) {
      if (ok) { return markSaved(doc, "Guardado en el Network: " + name); }
    }).catch(function (e) {
      if (e && e.needsClick) { saveProblem(e, "Guardar"); return; }
      if (e && e.name === "AbortError") { return; }
      toast("No se pudo guardar en la carpeta del Network. Usa Descargar y guárdalo a mano.");
    }).then(function () { if (btn.isConnected) { btn.disabled = false; } });
  }

  function downloadSigned(doc, btn) {
    var name = signedName(doc);
    btn.disabled = true;
    signedPdf(doc.id).then(function (bytes) {
      var a = el("a");
      a.href = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      if (doc.saved) { toast("Descargado: " + name + "."); return; }
      helper.downloaded[doc.id] = true;
      renderFirmas();
      toast("Descargado: " + name + ". Cuando lo guardes en el Network, pulsa «Ya lo guardé».");
    }, function () { toast("No se pudo traer el PDF firmado. Revisa que el ayudante de firma esté abierto."); })
      .then(function () { if (btn.isConnected) { btn.disabled = false; } });
  }

  /* Cancelar uno que espera la firma, o borrar uno que no se firmó: se
     archiva en el servidor de firma y sale de Firmas. Un firmado no llega aquí. */
  function deleteSigned(doc, btn, cancel) {
    var name = signedName(doc);
    var q = cancel
      ? "¿Cancelar el envío de «" + name + "»" + (doc.email ? " a " + doc.email : "") + "? El enlace deja de servir y sale de Firmas."
      : "¿Borrar «" + name + "» de Firmas? No se puede deshacer.";
    if (!window.confirm(q)) { return; }
    btn.disabled = true;
    helperFetch("/delete", { id: doc.id }).then(function () {
      helper.docs = helper.docs.filter(function (x) { return x.id !== doc.id; });
      if (helper.sent && helper.sent.id === doc.id) { helper.sent = null; }
      renderFirmas();
      renderSign(data());
      toast((cancel ? "Envío cancelado: " : "Borrado de Firmas: ") + name + ".");
    }, function (e) {
      var info = (e && e.info) || {};
      if (info.error === "firmado") { toast("Ya está firmado, así que no se " + (cancel ? "canceló" : "borró") + ". Queda en Firmados."); checkHelper(); return; }
      toast("No se pudo " + (cancel ? "cancelar" : "borrar") + " en el servidor de firma. Revisa la conexión e intenta de nuevo.");
    }).then(function () { if (btn.isConnected) { btn.disabled = false; } });
  }

  /* El agente firma el SOA: el ayudante llena y bloquea sus datos (la fecha
     de la cita es el día en que firmó el cliente) y da su enlace. La pestaña
     se abre con el clic, para que el navegador no la bloquee. */
  function agentSign(doc, btn) {
    var w = window.open("", "_blank");
    if (w) { w.opener = null; }
    btn.disabled = true;
    helperFetch("/agent", { id: doc.id }).then(function (r) {
      var link = FM.signLink(r && r.link);
      if (!link) { throw { info: {} }; }
      if (w) { w.location.href = link; } else { toast("El navegador bloqueó la pestaña: vuelve a pulsar «Firmar»."); }
    }).catch(function (e) {
      if (w) { w.close(); }
      var info = (e && e.info) || {};
      if (info.error === "firmado") { toast("Este SOA ya está firmado por el agente."); checkHelper(); return; }
      if (info.error === "cliente") { toast("El cliente todavía no firmó: el agente firma después."); checkHelper(); return; }
      toast("No se pudo abrir la firma del agente. Revisa que el ayudante de firma esté abierto.");
    }).then(function () { if (btn.isConnected) { btn.disabled = false; } });
  }

  var FIRMAS_KIND = { consent: "Consent", soa: "SOA" };
  /* Ya cerrado y no falta nada: cuenta para «Ver más del historial» */
  function isClosedDoc(doc) {
    var st = FM.signedStatus(doc.status);
    return st.final && !(st.done && !doc.saved);
  }

  function renderFirmas() {
    $("navFirmas").hidden = !helper.token;
    var docs = helper.ok ? helper.docs : [], dash = FM.signDashboard(docs, helper.filter);
    var badge = $("firmasBadge");
    badge.hidden = !dash.counts.toSave;
    badge.textContent = dash.counts.toSave || "";
    badge.title = dash.counts.toSave ? "Firmados que falta guardar en el Network" : "";
    if (currentView !== "firmas") { return; }

    var state = $("firmasState"), msg = "";
    if (!helper.up) { msg = "El ayudante de firma no responde. Se abre solo al iniciar sesión en Windows; si sigue así, vuelve a instalar la herramienta."; }
    else if (!helper.ok) { msg = helperProblem(); }
    state.textContent = msg;
    state.hidden = !msg;

    each(document.querySelectorAll("#firmasFilter [data-filter]"), function (b) {
      var on = b.dataset.filter === helper.filter;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
      b.querySelector(".n").textContent = dash.counts[b.dataset.filter] ? "(" + dash.counts[b.dataset.filter] + ")" : "";
    });

    var list = $("firmasList");
    list.textContent = "";
    dash.rows.forEach(function (doc) {
      var st = FM.signedStatus(doc.status), meta = doc.meta || {}, li = el("li", "firmas-row is-" + st.group);
      var who = el("div", "firmas-who");
      who.appendChild(el("strong", "", doc.name || "Cliente"));
      var file = el("span", "firmas-file", (FIRMAS_KIND[meta.kind] ? FIRMAS_KIND[meta.kind] + " · " : "") + signedName(doc));
      file.title = file.textContent;
      who.appendChild(file);
      li.appendChild(who);

      var when = el("div", "firmas-when");
      var sent = FM.signDate(doc.sent || doc.created), upd = FM.signDate(doc.updated);
      when.appendChild(el("span", "", sent ? "Enviado " + sent : "Enviado"));
      if (doc.agent) { when.appendChild(el("span", "firmas-sub", "Enviado por " + doc.agent)); }
      if (upd && upd !== sent) { when.appendChild(el("span", "firmas-sub", "Último cambio " + upd)); }
      li.appendChild(when);

      var status = el("div", "firmas-status");
      status.appendChild(el("span", "firmas-pill", st.label));
      var sub = st.done ? (doc.saved ? "Guardado en el Network" : "Falta guardarlo en el Network") : (doc.email || "");
      if (helper.note[doc.id]) { sub = helper.note[doc.id]; }
      if (sub) { status.appendChild(el("span", "firmas-sub", sub)); }
      li.appendChild(status);

      var acts = el("div", "firmas-acts");
      function act(label, what, cls) {
        var b = el("button", "btn small" + (cls ? " " + cls : ""), label);
        b.type = "button"; b.dataset.firmaAct = what; b.dataset.id = doc.id;
        acts.appendChild(b);
      }
      FM.signActions(doc).forEach(function (a) {
        if (a === "agent") { act("Firmar (agente)", "agent", "primary"); }
        if (a === "link") { act("Copiar enlace", "link"); }
        if (a === "save" && canSave) { act("Guardar", "save", "primary"); }
        if (a === "download") { act("Descargar", "download"); }
        if (a === "cancel") { act("Cancelar envío", "cancel", "ghost"); }
        if (a === "delete") { act("Borrar", "delete", "ghost"); }
      });
      if (!doc.saved && helper.downloaded[doc.id]) { act("Ya lo guardé", "ack"); }
      li.appendChild(acts);
      list.appendChild(li);
    });

    var empty = $("firmasEmpty");
    empty.hidden = !!dash.rows.length || !helper.ok;
    empty.textContent = docs.length ? "No hay documentos en este grupo." :
      "Todavía no hay documentos enviados a firmar. Se envían desde la sección Consent o SOA de la nota.";
    var more = $("firmasMore");
    more.hidden = !helper.ok || !helper.more || helper.limit >= FM.SIGN_HISTORY_MAX;
    more.textContent = "Ver más del historial";
  }

  function onFirmasClick(e) {
    var b = e.target.closest("[data-firma-act]");
    if (!b) { return; }
    var doc = helper.docs.filter(function (x) { return x.id === b.dataset.id; })[0];
    if (!doc) { return; }
    var act = b.dataset.firmaAct, name = signedName(doc);
    if (act === "agent") { agentSign(doc, b); }
    else if (act === "link") { copyText(FM.signLink(doc.link), function () { flashButton(b); toast("Enlace de firma copiado: " + name + "."); }); }
    else if (act === "save") { saveSignedManually(doc, b); }
    else if (act === "download") { downloadSigned(doc, b); }
    else if (act === "cancel") { deleteSigned(doc, b, true); }
    else if (act === "delete") { deleteSigned(doc, b, false); }
    else if (act === "ack") {
      if (window.confirm("¿Ya guardaste «" + name + "» en el Network?")) { markSaved(doc, "Listo: " + name + " quedó como guardado."); }
    }
  }

  function renderTaskOptions(d) {
    var sel = $("taskId");
    var auto = N.taskById(N.autoTaskId(d));
    var current = S.f.taskId || "";
    if (sel.dataset.line !== S.line) {
      sel.textContent = "";
      sel.dataset.line = S.line;
      var first = el("option", null, "Automático"); first.value = ""; sel.appendChild(first);
      var groups = {}, cats = C.LINE_TASK_CATS[S.line] || [];
      C.TASKS.filter(function (t) { return cats.indexOf(t.cat) >= 0; }).forEach(function (t) {
        if (!groups[t.cat]) { groups[t.cat] = el("optgroup"); groups[t.cat].label = t.cat; sel.appendChild(groups[t.cat]); }
        var o = el("option", null, t.text.replace(/\{metodo\}/, "TEXT / EMAIL / LETTER").replace(/\{n\}/, "#").replace(/\{docFecha\}/, "(fecha)").replace(/\{taxYear\}/, "(año)"));
        o.value = t.id; if (t.hint) { o.title = t.hint; }
        groups[t.cat].appendChild(o);
      });
    }
    sel.value = current;
    if (sel.value !== current) { sel.value = ""; S.f.taskId = ""; }

    var owner = $("taskOwner"), cur = S.f.taskOwner || "";
    owner.textContent = "";
    var me = el("option", null, d.ini ? d.ini + " (yo)" : "—"); me.value = ""; owner.appendChild(me);
    var seen = {};
    settings.team.forEach(function (t) {
      if (!t.ini || t.ini === d.ini || seen[t.ini]) { return; }
      seen[t.ini] = true;
      var o = el("option", null, t.ini); o.value = t.ini; o.title = t.name; owner.appendChild(o);
    });
    owner.value = cur;
    if (owner.value !== cur) { owner.value = ""; S.f.taskOwner = ""; }

    var T = N.taskById(S.f.taskId) || auto;
    $("reviewBox").hidden = !(T && T.review);
    $("taxYearBox").hidden = !(T && T.extra === "tax");
    $("review").checked = !!S.f.review;
    each($("obsTags").querySelectorAll("button"), function (b) {
      var on = (S.f.obsTags || []).indexOf(b.dataset.v) >= 0;
      b.classList.toggle("on", on);
      b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    if (document.activeElement !== $("taxYear")) { $("taxYear").value = S.f.taxYear || ""; }
    $("taxYear").placeholder = String(new Date().getFullYear());
  }

  /* -------------------------------------------------------------- copiar */

  var toastTimer = null;
  function toast(msg, ms) {
    var t = $("toast");
    t.textContent = msg;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove("show"); }, ms || 2600);
  }

  /* win: la ventana que tiene el foco (la flotante, cuando se copia desde ella) */
  function copyText(text, onDone, win) {
    win = win || window;
    var doc = win.document;
    function fallback() {
      var ta = doc.createElement("textarea");
      ta.value = text; ta.setAttribute("readonly", ""); ta.style.position = "fixed"; ta.style.opacity = "0";
      doc.body.appendChild(ta); ta.select();
      try { doc.execCommand("copy"); onDone(); } catch (e) { toast("No se pudo copiar. Selecciona el texto y usa Ctrl + C."); }
      doc.body.removeChild(ta);
    }
    if (win.navigator.clipboard && win.navigator.clipboard.writeText) {
      win.navigator.clipboard.writeText(text).then(onDone, fallback);
    } else { fallback(); }
  }

  function flashButton(btn) {
    if (!btn) { return; }
    var label = btn.dataset.label || btn.textContent;
    btn.dataset.label = label;
    btn.textContent = "Copiado ✓"; btn.classList.add("done");
    setTimeout(function () { btn.textContent = btn.dataset.label || label; btn.classList.remove("done"); }, 1600);
  }

  function copyOut(key, btn, win) {
    var text = $(OUT[key]).value;
    if (!text.trim()) { return; }
    copyText(text, function () { flashButton(btn); }, win);
    if (key === "note") { S.dirty = false; }
    /* el task copiado marca la fila del caso en el reporte del día */
    if (key === "task") { reportFromCase(); }
  }

  /* ------------------------------------------------- copiar siguiente --
     Nota, task, reporte, SMS y email, en orden, sin lo que la situación no
     muestra ni lo que está vacío. Vuelve a empezar cuando cambia un campo. */
  var COPY_LABEL = { note: "Nota", task: "Task", report: "Reporte", sms: "SMS", email1: "Email", email2: "Email 2",
                     emailSubject: "Asunto", emailKeep: "Tener en cuenta", emailCs: "Customer Service" };
  function copyList() { return N.copyOrder(data()).filter(function (k) { return $(OUT[k]).value.trim(); }); }
  function copyLabel(k, list) { return k === "email1" && list.indexOf("email2") >= 0 ? "Email 1" : COPY_LABEL[k]; }
  function nextLabel() {
    var list = copyList();
    return list.length ? "Copiar siguiente: " + copyLabel(list[(S.copyPos || 0) % list.length], list) : "Copiar siguiente";
  }
  function copyNext(btn, win) {
    var list = copyList();
    if (!list.length) { return; }
    var i = (S.copyPos || 0) % list.length;
    S.copyPos = i + 1;
    if (btn) { btn.dataset.label = nextLabel(); }
    showTab(TAB_OF[list[i]]);
    copyOut(list[i], btn, win);
    if (!pip) { toast("Copiado: " + copyLabel(list[i], list)); }
    syncNext();
  }
  function syncNext() {
    var b = $("copyNext");
    b.dataset.label = nextLabel();
    if (!b.classList.contains("done")) { b.textContent = b.dataset.label; }
    if (pip) { renderFloat(); }
  }

  /* ------------------------------------------------- ventana flotante --
     Document Picture-in-Picture: una ventana pequeña que queda encima de las
     demás, con los botones de copiar. Copia siempre el texto actual. El marco
     y la barra de título los dibuja el navegador; por dentro es una burbuja
     sin bordes. Sin el botón "volver a la pestaña": se vuelve con la barra de
     tareas. */
  var pip = null;
  function openFloat() {
    if (pip) { pip.focus(); return; }
    window.documentPictureInPicture.requestWindow({ width: 400, height: 140, disallowReturnToOpener: true }).then(function (w) {
      pip = w;
      each(document.styleSheets, function (sheet) {
        var css = "";
        try { css = Array.prototype.map.call(sheet.cssRules, function (r) { return r.cssText; }).join("\n"); } catch (e) { css = ""; }
        var st = w.document.createElement("style"); st.textContent = css; w.document.head.appendChild(st);
      });
      if (document.documentElement.hasAttribute("data-theme")) {
        w.document.documentElement.setAttribute("data-theme", document.documentElement.getAttribute("data-theme"));
      }
      w.document.title = "Q Agency Toolbox";
      w.document.body.className = "float-body";
      w.document.body.addEventListener("click", function (e) {
        var b = e.target.closest("button");
        if (!b) { return; }
        if (b.dataset.next) { copyNext(b, w); } else { copyOut(b.dataset.copy, b, w); }
      });
      w.addEventListener("pagehide", function () { pip = null; });
      renderFloat();
    }).catch(function () { toast("No se pudo abrir la ventana flotante."); });
  }
  /* se reconstruye solo si cambian los botones; si no, se actualizan los
     textos sin cortar el "Copiado ✓" de un botón recién usado */
  function renderFloat() {
    if (!pip) { return; }
    var doc = pip.document, body = doc.body, list = copyList(), sig = list.join(",");
    if (body.dataset.sig !== sig || !body.querySelector("[data-next]")) {
      body.textContent = "";
      var head = doc.createElement("div"); head.className = "float-head";
      var avatar = doc.createElement("span"); avatar.className = "float-avatar"; avatar.setAttribute("aria-hidden", "true");
      var name = doc.createElement("span"); name.className = "float-name";
      head.appendChild(avatar); head.appendChild(name);
      var row = doc.createElement("div"); row.className = "float-row";
      var next = doc.createElement("button"); next.type = "button"; next.className = "btn primary small"; next.dataset.next = "1";
      row.appendChild(next);
      list.forEach(function (k) {
        var b = doc.createElement("button"); b.type = "button"; b.className = "btn small"; b.dataset.copy = k;
        row.appendChild(b);
      });
      body.appendChild(head); body.appendChild(row);
      body.dataset.sig = sig;
    }
    var d = data(), initials = N.clientInitials(d), avatar = body.querySelector(".float-avatar");
    body.querySelector(".float-name").textContent = N.zohoName(d) || "Sin cliente";
    avatar.textContent = initials;
    avatar.hidden = !initials;
    var label = function (b, text) { b.dataset.label = text; if (!b.classList.contains("done")) { b.textContent = text; } };
    label(body.querySelector("[data-next]"), nextLabel());
    each(body.querySelectorAll("[data-copy]"), function (b) { label(b, copyLabel(b.dataset.copy, list)); });
  }

  /* ---------------------------------------------------------- documentos */

  var DEFAULTABLE = ["anio", "producto", "plataforma", "periodo", "periodoMC", "genero", "idioma"];
  var RANK = { oc_plans: 3, mc_app: 3, supp_app: 3, oc_elig: 2, pay: 2, oc_app: 1, oc_docs: 1, oc_quote: 1, mc_soa: 1, supp_card: 1 };

  /* Campos del producto: la compañía, el plan y el pago son de una línea.
     Cada pestaña guarda los suyos: al cambiar de línea, con un clic o porque
     un documento la cambia (un dental después de un Obamacare), los del
     producto de antes no pasan al nuevo, y al volver están otra vez. */
  var PRODUCT_KEYS = FIELDS.filter(function (F) { return F.g === "plan" || F.g === "pago"; }).map(key);
  /* lo de cada pestaña: el producto, el proceso, el task y el número de la
     aplicación; el producto de Suplementario y sus miembros ± también */
  var TAB_KEYS = PRODUCT_KEYS.concat(["gestion", "taskId", "appId", "producto", "adicionales"]);
  /* lo de cada póliza de Suplementario (el task y el cliente son de la nota) */
  var POLICY_KEYS = PRODUCT_KEYS.concat(["producto", "gestion", "adicionales"]);

  /* ------------------------------------- varias pólizas en Suplementario --
     La que se ve está en la pestaña de Suplementario (S si está abierta, si
     no su lugar en S.stash); las otras, en S.pol.otras. La primera
     (orden[0]) usa la casilla de cobertura de siempre y las claves del
     Network de siempre. Un documento nunca cambia la póliza que se ve. */
  function host() { return S.line === "supp" ? S : S.stash.supp; }
  function plainPid() { return S.pol.orden[0]; }
  function polRecord(pid) { return pid === S.pol.cur ? host() || null : S.pol.otras[pid] || null; }
  function hasPolicy(pid) { return S.pol.orden.indexOf(pid) >= 0; }
  function hostNet() { var h = host(); return h ? (h === S ? S.f.net : h.net) : null; }
  function suppKinds() { return C.LINES.supp.network.map(function (n) { return n.k; }); }
  /* se ve otra póliza que no es la primera */
  function otraPolizaVisible() { return S.line === "supp" && S.pol.cur !== plainPid(); }
  /* ¿la póliza que se ve cubre a la persona? */
  function cubreAqui(p) { return N.cobOf(p, S.pol.cur, plainPid()); }
  /* cada póliza con lo suyo sobre d (o solo sus datos, para nombrarla) */
  function polViews(d) {
    var plain = plainPid(), fresh = freshFields();
    return S.pol.orden.map(function (pid) {
      var rec = polRecord(pid);
      return N.policyView(d || { line: "supp" }, rec ? { f: rec.f } : null, POLICY_KEYS, fresh, { pid: pid, plain: plain, suffix: N.netSuffix(pid, plain) });
    });
  }
  function polLabel(pid) {
    var vs = polViews();
    return N.policyLabel(vs[S.pol.orden.indexOf(pid)], vs);
  }
  /* el título de Plan y Pago dice de qué póliza es */
  function polTitle() { return S.line === "supp" && S.pol.orden.length > 1 ? " · " + polLabel(S.pol.cur) : ""; }
  /* el proceso de una póliza nueva vuelve a un valor válido */
  function fixGestion(rec) {
    var gs = C.LINES.supp.gestiones;
    if (rec && !gs.some(function (g) { return g.v === rec.f.gestion; })) { rec.f.gestion = gs[0].v; }
  }
  /* Pone otra póliza en la pestaña de Suplementario (las casillas del
     Network se quedan: cada póliza tiene sus claves). show: el agente la
     eligió, se vuelve a dibujar como al cambiar de línea. */
  function swapPolicy(to, show) {
    var from = S.pol.cur, h = host();
    /* sin la pestaña abierta nunca hay otra póliza */
    if (to === from || !h || !hasPolicy(to)) { return; }
    N.swapLine(h, S.pol.otras, from, to, POLICY_KEYS, freshFields(), true);
    S.pol.cur = to;
    fixGestion(h);
    if (show && S.line === "supp") { policyShown(); }
  }
  /* se ve otra póliza: como al cambiar de línea */
  function policyShown() {
    afterOutcomeChange();
    syncCarrierChoice();
    each($("form").querySelectorAll(".bad"), function (x) { x.classList.remove("bad"); });
    renderFiles(); renderNetwork(); renderPicker(); syncInputs(); refresh();
  }
  function createPolicy() {
    var pid = S.pol.next++;
    S.pol.orden.push(pid);
    return pid;
  }
  /* La póliza pid pasa a ser la primera: su cobertura va a la casilla de
     siempre y sus casillas del Network a las claves de siempre. */
  function promote(pid) {
    var plain = plainPid();
    S.f.personas.forEach(function (p) {
      var c = p.cob && p.cob[pid];
      p.cobertura = N.cobOf(p, pid, plain);
      if (p.hand) { delete p.hand.cobertura; }
      if (c && c.src === "hand") { (p.hand = p.hand || {}).cobertura = true; } else if (c && p.orig) { p.orig.cobertura = p.cobertura; }
      if (p.cob) { delete p.cob[pid]; }
    });
    var net = hostNet();
    if (net) { suppKinds().forEach(function (k) { N.moveDocKey({ net: net }, S.files, k + ":p" + pid, k); }); }
  }
  /* Quitar una póliza: si se ve, se pasa a la de al lado; si es la primera,
     la siguiente toma su lugar. Sus casillas del Network se van con ella. */
  function deletePolicy(pid) {
    var i = S.pol.orden.indexOf(pid);
    if (i < 0 || S.pol.orden.length < 2) { return; }
    if (pid === S.pol.cur) { swapPolicy(S.pol.orden[i + 1] != null ? S.pol.orden[i + 1] : S.pol.orden[i - 1]); }
    var net = hostNet(), suf = N.netSuffix(pid, plainPid());
    if (net) { suppKinds().forEach(function (k) { delete net[k + suf]; }); }
    if (i === 0) { promote(S.pol.orden[1]); }
    S.pol.orden.splice(S.pol.orden.indexOf(pid), 1);
    delete S.pol.otras[pid];
    S.f.personas.forEach(function (p) { if (p.cob) { delete p.cob[pid]; } });
    S.files.forEach(function (f) { if (f.pid === pid) { delete f.pid; delete f.pidBy; } });
  }
  /* una póliza sin nada escrito y sin documentos, que no se ve, sobra; y la
     del documento que se quitó (gone), aunque se vea: se muestra otra */
  /* lo escrito a mano (también el producto o a quién cubre) la deja */
  function dropBlankPolicies(gone) {
    var fresh = freshFields(), quitadas = 0, cur = S.pol.cur;
    S.pol.orden.slice().forEach(function (pid) {
      if (S.pol.orden.length < 2 || (pid === S.pol.cur && pid !== gone)) { return; }
      var rec = polRecord(pid);
      if ((rec && N.policyFilled(rec.f)) || S.files.some(function (f) { return f.pid === pid; })) { return; }
      if (policyHasValues(pid) || (rec && rec.f.producto !== fresh.producto) || coberturaAMano(pid)) { return; }
      deletePolicy(pid);
      quitadas++;
    });
    if (!quitadas) { return; }
    retryWhichPolicy();
    /* se ve otra póliza: como al elegirla (quien llama vuelve a dibujar) */
    if (S.pol.cur !== cur && S.line === "supp") {
      afterOutcomeChange(); syncCarrierChoice();
      each($("form").querySelectorAll(".bad"), function (x) { x.classList.remove("bad"); });
    }
  }
  /* el agente marcó a mano a quién cubre la póliza */
  function coberturaAMano(pid) {
    var plain = pid === plainPid();
    return S.f.personas.some(function (p) {
      return plain ? !!(p.hand && p.hand.cobertura) : !!(p.cob && p.cob[pid] && p.cob[pid].src === "hand");
    });
  }
  /* quedaron menos pólizas: el recibo que no se sabía de cuál era se vuelve
     a ubicar (con una sola, va a esa) */
  function retryWhichPolicy() {
    S.files.forEach(function (f) { if (f.held && !f.force && f.held.some(isWhichPolicy)) { useFile(f); } });
  }
  /* ¿tiene algo escrito? (para pedir confirmación antes de quitarla) */
  function policyHasValues(pid) {
    var rec = polRecord(pid), fresh = freshFields();
    if (!rec) { return false; }
    return POLICY_KEYS.some(function (k) {
      var v = rec.f[k];
      return k !== "gestion" && k !== "producto" && typeof v === "string" && U.collapse(v) && v !== fresh[k];
    });
  }
  /* las pólizas para N.pickPolicy: su producto cuenta si lo trajo un
     documento o el agente lo cambió */
  /* o si su aplicación lo trae (ya revisado, el producto no está en dorado;
     al volver a usar los documentos, el que se vació no cuenta) */
  function polList() {
    var freshProd = freshFields().producto;
    return S.pol.orden.map(function (pid) {
      var rec = polRecord(pid), f = rec ? rec.f : freshFields(), auto = rec ? rec.auto : {};
      var conApp = S.files.some(function (x) {
        return !x.held && x.usedIn === "supp" && x.pid === pid && !!x.res && (x.res.type === "supp_app" || x.res.type === "supp_card") &&
          !!x.res.fields && x.res.fields.producto === f.producto;
      });
      return { pid: pid, f: f, prod: auto.producto === true || f.producto !== freshProd || conApp ? (f.producto || "") : "", blank: !N.policyFilled(f) };
    });
  }
  var SUPP_DOCS = { supp_app: true, supp_card: true, pay: true };
  /* el recibo que se leyó antes con su compañía (releído puede no traerla) */
  function routedRes(entry) {
    var res = entry.res;
    if (res.type === "pay" && !U.collapse(res.fields && res.fields.compania) && entry.carrier) {
      res = Object.assign({}, res, { fields: Object.assign({}, res.fields, { compania: entry.carrier }) });
    }
    return res;
  }
  /* A qué póliza va un documento de Suplementario: la suya si sigue, si no
     la que elige N.pickPolicy ("new": una nueva; "": no se sabe). */
  function routePolicy(entry) {
    if (entry.pid === "new" || (entry.pid != null && hasPolicy(entry.pid))) { return { pid: entry.pid, by: entry.pidBy || "" }; }
    return N.pickPolicy(polList(), routedRes(entry), { cur: S.pol.cur });
  }
  var WHICH_POLICY = "no se sabe de qué póliza es (elígela en «Póliza»)";
  function isWhichPolicy(why) { return why === WHICH_POLICY; }
  /* los motivos con que «Es otra póliza» se ofrece */
  function otraPolizaWhy(why) { return /^otra póliza|^otra compañía/.test(why) || isWhichPolicy(why); }
  /* Llegó una aplicación que empezó o llenó una póliza: los recibos y las
     tarjetas que se pusieron sin saber bien de cuál (solo por la compañía,
     o por ser la única) y los que no se sabía de cuál se vuelven a ubicar. */
  /* también el apartado por ser de otra póliza u otra compañía (la tarjeta
     o el recibo que llegó antes que su aplicación): se vuelve a elegir su
     póliza, salvo la que eligió el agente. El de otro cliente, no. */
  function recheckPolicies(except) {
    var moved = false, held = [];
    S.files.forEach(function (f) {
      if (f === except || !f.res || !SUPP_DOCS[f.res.type] || f.res.type === "supp_app") { return; }
      if (f.held) {
        if (f.held.some(isWhichPolicy)) { held.push(f); }
        else if (!f.force && suppDoc(f) && f.held.every(otraPolizaWhy)) {
          if (f.pidBy !== "agent") { delete f.pid; delete f.pidBy; }
          held.push(f);
        }
        return;
      }
      if (f.usedIn !== "supp" || f.pid == null || ["carrier", "only", ""].indexOf(f.pidBy || "") < 0) { return; }
      var r = N.pickPolicy(polList(), routedRes(f), { cur: S.pol.cur });
      if (r.pid && r.pid !== "new" && hasPolicy(r.pid) && r.pid !== f.pid) { f.pid = r.pid; f.pidBy = r.by; moved = true; }
    });
    /* volver a usar los documentos también usa los apartados */
    if (moved) { redoDocs(null); } else { held.forEach(useFile); }
  }

  /* La barra de pólizas (con dos o más): una por póliza, la que se ve
     marcada; un punto si tiene datos leídos por revisar; ✕ en las que no
     tienen documentos. «+ Otra póliza» siempre en Suplementario. */
  /* La barra solo se vuelve a hacer si cambian sus pólizas o sus ✕: el clic
     en una póliza justo después de escribir en un campo (que llama a
     refresh al salir) no cae en un botón que ya no está */
  var polSig = null, polShape = null;
  function renderPolicies() {
    var supp = S.line === "supp", bar = $("polBar");
    $("btnOtraPoliza").hidden = !supp;
    var multi = supp && S.pol.orden.length > 1;
    bar.hidden = !multi;
    var vs = multi ? polViews() : [];
    var chips = vs.map(function (v) {
      var on = v.pid === S.pol.cur, rec = S.pol.otras[v.pid];
      return {
        pid: v.pid, label: N.policyLabel(v, vs), on: on,
        dot: !on && !!rec && Object.keys(rec.auto).some(function (k) { return rec.auto[k] === true; }),
        del: !S.files.some(function (f) { return f.pid === v.pid; })
      };
    });
    var sig = JSON.stringify(chips);
    if (sig === polSig) { return; }
    polSig = sig;
    var shape = chips.map(function (c) { return c.pid + (c.del ? "x" : ""); }).join(",");
    var items = bar.querySelectorAll(".pol-item");
    /* las mismas pólizas: se cambia lo que dicen, sin quitar los botones */
    if (shape === polShape && items.length === chips.length) {
      chips.forEach(function (c, i) { fillPolItem(items[i], c); });
      return;
    }
    polShape = shape;
    bar.textContent = "";
    chips.forEach(function (c) {
      var item = el("span", "pol-item"), b = el("button", "chip pol-chip", c.label);
      b.type = "button"; b.dataset.pol = c.pid;
      b.setAttribute("role", "radio");
      item.appendChild(b);
      if (c.del) {
        var x = el("button", "icon-btn tiny", "✕");
        x.type = "button"; x.dataset.polDel = c.pid;
        item.appendChild(x);
      }
      fillPolItem(item, c);
      bar.appendChild(item);
    });
  }
  function fillPolItem(item, c) {
    var b = item.querySelector(".pol-chip"), x = item.querySelector("[data-pol-del]"), dot = b.querySelector(".pol-dot");
    var txt = b.firstChild && b.firstChild.nodeType === 3 ? b.firstChild : b.insertBefore(document.createTextNode(""), b.firstChild);
    if (txt.nodeValue !== c.label) { txt.nodeValue = c.label; }
    b.classList.toggle("on", c.on);
    b.setAttribute("aria-checked", c.on ? "true" : "false");
    if (c.dot && !dot) { dot = el("span", "pol-dot"); dot.setAttribute("aria-hidden", "true"); b.appendChild(dot); }
    if (!c.dot && dot) { b.removeChild(dot); }
    if (c.dot) {
      b.title = "Tiene datos leídos por revisar";
      b.setAttribute("aria-label", c.label + ", con datos por revisar");
    } else { b.removeAttribute("title"); b.removeAttribute("aria-label"); }
    if (x) { x.setAttribute("aria-label", "Quitar la póliza " + c.label); }
  }

  /* Pone la pestaña de otra línea con lo suyo (N.swapLine): compañía, plan,
     prima, pago, proceso y resultado, casillas del Network y los textos
     editados a mano. Una pestaña que no se abrió empieza vacía: el resultado
     sigue si la línea lo tiene, y el proceso y el task empiezan de nuevo.
     Devuelve lo que se puso, o null. */
  function swapProduct(to) {
    var from = S.line;
    var snap = N.swapLine(S, S.stash, from, to, TAB_KEYS, freshFields());
    var left = S.stash[from];
    left.edited = S.edited; left.texts = {};
    Object.keys(S.edited).forEach(function (k) { if (S.edited[k] && OUT[k]) { left.texts[k] = $(OUT[k]).value; } });
    left.outcome = S.outcome; left.outcomeBase = S.outcomeBase;
    left.chosenOutcome = S.chosen.outcome; left.gestionCancel = S.chosen.gestionCancel;
    S.edited = snap && snap.edited ? snap.edited : freshEdited();
    if (snap && snap.texts) { Object.keys(snap.texts).forEach(function (k) { $(OUT[k]).value = snap.texts[k]; }); }
    S.line = to; settings.line = to; saveSettings();
    if (snap) {
      S.outcome = snap.outcome; S.outcomeBase = snap.outcomeBase || null;
      setChosen("outcome", snap.chosenOutcome); setChosen("gestionCancel", snap.gestionCancel);
    } else {
      fitOutcome(); S.outcomeBase = null;
      delete S.chosen.outcome; delete S.chosen.gestionCancel;
      S.f.gestion = ""; S.f.taskId = "";
    }
    return snap;
  }
  function setChosen(k, v) { if (v === undefined) { delete S.chosen[k]; } else { S.chosen[k] = v; } }
  /* el resultado sigue si la otra línea lo tiene; si no, el primero */
  function fitOutcome() {
    var same = L().outcomes.filter(function (o) { return o.id === S.outcome; })[0];
    S.outcome = same ? same.id : L().outcomes[0].id;
  }
  /* un documento que llenó datos de su línea, usado y no apartado */
  function lined(f) { return !f.held && !!f.res && !!f.res.line && f.res.count > 0; }

  function switchLine(line) {
    swapProduct(line);
    /* las personas del hogar que trajo un documento eran de la otra línea */
    S.f.personas = S.f.personas.filter(function (p) { return p.titular || !p.auto; });
    S.f.personas.forEach(unfillPersona);
    /* y a quién cubría cada póliza según sus documentos */
    N.dropDocCob(S.f.personas);
    S.f.hogarPdf = false;
    S.f.grupos = []; S.f.titularPlan = "";
    afterOutcomeChange();
  }

  /* Un campo vuelve a como empieza una nota nueva (la mayoría no existe hasta
     que se llena). */
  function resetField(k, fresh) {
    if (k in fresh) { S.f[k] = fresh[k]; } else { delete S.f[k]; }
    delete S.auto[k]; delete S.rank[k];
  }

  function caseIdentity() {
    var f = S.f;
    return { nombres: f.nombres, apellidos: f.apellidos, compania: f.compania, confirmacion: f.confirmacion, appId: f.appId, poliza: f.poliza, personas: f.personas };
  }

  /* La gente de los documentos ya usados del caso (no apartados): su
     titular, sus personas y sus miembros. Con el apellido del caso, un
     documento de uno de ellos no es de otro cliente (el App Summary a nombre
     del cónyuge). */
  function knownNames(except) {
    var out = [];
    S.files.forEach(function (f) {
      if (f === except || f.held || !f.seq || !f.res || !f.res.fields) { return; }
      var d = f.res.fields;
      if (U.collapse(d.nombres) && U.collapse(d.apellidos)) { out.push(U.collapse(d.nombres + " " + d.apellidos)); }
      (d.personas || []).forEach(function (p) { if (U.collapse(p.nombre)) { out.push(U.collapse(p.nombre)); } });
      U.parseList(d.miembros).forEach(function (m) { out.push(m); });
    });
    return out;
  }

  /* Un documento sin línea propia que pasa a la línea nueva cuando un
     documento la cambia: el que no se usó (apartado), o el que se usó en una
     pestaña sin producto propio, es decir sin su aplicación ni compañía, plan
     o prima escritos a mano (un recibo soltado antes que su aplicación). */
  function huerfano(f) {
    if (!f.res || f.res.line || N.homeLine(f.res)) { return false; }
    var l = f.lineFor;
    if (!l || l === S.line) { return true; }
    if (S.files.some(function (x) { return lined(x) && x.res.line === l; })) { return false; }
    /* en Suplementario, la póliza del recibo */
    var snap = l === "supp" && hasPolicy(f.pid) ? polRecord(f.pid) : S.stash[l];
    return !snap || !["compania", "plan", "prima"].some(function (k) { return U.collapse(snap.f[k]) && snap.auto[k] !== true; });
  }
  /* Lo que llenó en su pestaña un documento sin línea propia que se va a
     otra: en Suplementario, en su póliza (las casillas del Network son de la
     pestaña). */
  function dropOrphan(f) {
    var tab = S.stash[f.lineFor];
    if (f.lineFor !== "supp" || !hasPolicy(f.pid) || f.pid === S.pol.cur) { N.dropDocValues(tab, freshFields(), [f.res.net]); return; }
    if (S.pol.otras[f.pid]) { N.dropDocValues(S.pol.otras[f.pid], freshFields(), []); }
    if (tab.net && f.res.net) { tab.net[f.res.net] = false; }
  }

  /* Usa un documento leído: si no coincide con el caso (otro cliente, otra
     compañía u otro número) se aparta con un aviso y no se usa, salvo que el
     agente pida usarlo igual. */
  /* los apartados que no se revisan mientras se vuelve a leer otro documento */
  var quietos = [];
  function useFile(entry) {
    if (quietos.indexOf(entry) >= 0) { return; }
    var before = entry.held;
    delete entry.held; delete entry.pushes;
    entry.applied = 0;
    if (!entry.res) { return; }
    /* la línea en la que se usa: la del documento, si aportó datos; uno sin
       línea propia, la suya (el consentimiento es de Obamacare), o la de la
       pestaña en la que se usó o se soltó, y se lee para esa línea */
    var own = entry.res.line && entry.res.count > 0 ? entry.res.line : "";
    var target = own || (entry.res.line ? S.line : N.homeLine(entry.res) || entry.lineFor || entry.dropLine || S.line);
    if (!entry.res.line && entry.text != null && entry.readFor !== target) { readEntry(entry, target); }
    /* en Suplementario, a qué póliza va (la aplicación de otro producto
       empieza otra; un recibo que puede ser de varias se aparta) */
    var pol = target === "supp" && SUPP_DOCS[entry.res.type] ? routePolicy(entry) : null;
    if (pol && !pol.pid && entry.force) { pol = { pid: S.pol.cur, by: "" }; }
    /* se compara con lo de esa pestaña. El de otro cliente sigue apartado si
       el caso se quedó sin nombre con qué compararlo: no pasa a ser el caso
       sin «Usar igual» */
    /* y, en Suplementario, con lo de su póliza */
    var who = pol && pol.pid !== S.pol.cur ? N.lineIdentity(S.f, { f: (polRecord(pol.pid) || { f: {} }).f })
      : target === S.line ? caseIdentity() : N.lineIdentity(S.f, S.stash[target]);
    who.conocidos = knownNames(entry);
    if (target === "oc" && S.line === "oc") { who.cuenta = cuentaDelCaso(entry); }
    var why = entry.force ? [] : N.keepOtherClient(before, N.docConflicts(who, target, entry.res, entry.carrier), who);
    /* «Es otra póliza»: no es la de otro número ni la de otra compañía */
    if (pol && entry.pid === "new" && entry.pidBy === "agent") { why = why.filter(N.isOtherClient); }
    if (pol && !pol.pid && !entry.force) { why = why.concat([WHICH_POLICY]); }
    if (why.length) { entry.held = why; delete entry.lineFor; return; }
    var lineBefore = S.line, hogarBefore = hogarFirma();
    if (!entry.seq) { entry.seq = ++S.seq; }
    /* uno sin línea propia se usa en su pestaña sin cambiar la que se ve */
    var away = "";
    if (target !== S.line) {
      if (own) { switchLine(target); }
      else { away = S.line; swapProduct(target); afterOutcomeChange(); }
    }
    if (!entry.res.line) { entry.lineFor = S.line; }
    entry.usedIn = S.line;
    /* se usa en su póliza y se vuelve a la que se veía */
    var back = null, created = false;
    if (pol) {
      var pid = pol.pid;
      if (pid === "new") { pid = createPolicy(); created = true; }
      if (pid !== S.pol.cur) { back = S.pol.cur; swapPolicy(pid); }
      entry.pid = pid; entry.pidBy = pol.by;
      /* su casilla del Network es la de su póliza */
      if (entry.res.net) { entry.res.net = N.kindOf(entry.res.net) + N.netSuffix(pid, plainPid()); }
    } else if (entry.res.net) {
      /* fuera de Suplementario, la clave de siempre */
      entry.res.net = entry.res.net.replace(/:p\d+$/, "");
    }
    /* con «Usar igual», lo que el caso no tenía al pulsarlo */
    if (entry.force && !entry.fill) { entry.fill = N.CASE_KEYS.filter(function (k) { return !U.collapse(S.f[k]); }); }
    var outcomeBefore = S.outcome, gestionBefore = S.f.gestion;
    entry.applied = applyExtraction(entry.res, !!entry.force, lineBefore, entry.fill);
    /* el documento cambió el resultado: se guarda a qué volver */
    var pushed = pushedOutcome(entry);
    if (pushed && S.outcome === pushed) {
      entry.pushes = true;
      if (!S.reapplying) { S.chosen.outcome = false; }
      if (outcomeBefore !== pushed && !S.outcomeBase) { S.outcomeBase = { outcome: outcomeBefore, gestion: gestionBefore }; }
    }
    if (back != null) { swapPolicy(back); }
    if (away) { swapProduct(away); }
    if (own && S.line !== lineBefore) {
      /* la línea de antes de que un documento la cambiara */
      if (!S.lineBase) { S.lineBase = lineBefore; }
      /* los otros documentos sin línea propia que no son de otra pestaña se
         vuelven a leer y usar para la línea nueva, y lo que llenaron allá se
         va con ellos. Al volver a usar los documentos cada uno sigue en la
         suya */
      if (!S.reapplying) {
        S.files.filter(function (f) { return f !== entry && huerfano(f); }).forEach(function (f) {
          if (f.lineFor && f.lineFor !== S.line && S.stash[f.lineFor]) { dropOrphan(f); }
          /* el que deja Suplementario deja su póliza */
          if (S.line !== "supp") { delete f.pid; delete f.pidBy; }
          delete f.lineFor; delete f.dropLine;
          useFile(f);
        });
      }
    }
    /* el caso solo tenía el nombre de arriba de un My Plans & Programs (un
       apellido) y este documento trae el del titular: se vuelven a usar
       todos, y así My Plans sabe si el titular es uno de sus miembros, como
       cuando este documento se suelta antes */
    if (!S.reapplying && who.cuenta && S.line === "oc" && sameUpper(S.f.nombres) !== sameUpper(who.cuenta.nombre)) {
      /* dentro de otro redoDocs (al revisar los apartados del final) se
         vuelve a usar todo cuando ese termina, no a la mitad */
      if (rehaciendo) { otraVez = true; } else { redoDocs(null); }
      return;
    }
    /* llegó gente a Personas del hogar o a los documentos del caso: el
       documento del cónyuge o de un hijo soltado antes que el App Summary deja
       de parecer de otro cliente */
    if (!S.reapplying && hogarFirma() !== hogarBefore) { recheckOtherClients(entry); }
    /* una aplicación empezó o llenó una póliza: los recibos y tarjetas que
       se pusieron sin saber bien de cuál se vuelven a ubicar */
    if (!S.reapplying && pol && entry.res.type === "supp_app" && (created || pol.by === "new" || pol.by === "empty")) { recheckPolicies(entry); }
  }
  function sameUpper(s) { return U.stripAccents(U.collapse(s)).toUpperCase(); }

  /* El caso de Obamacare solo tiene el nombre de arriba de un My Plans &
     Programs usado que no es el de pila de ningún miembro (titularCuenta),
     sin apellidos: ese nombre y los miembros de la página. */
  function cuentaDelCaso(except) {
    if (U.collapse(S.f.apellidos) || !U.collapse(S.f.nombres)) { return null; }
    var page = S.files.filter(function (f) {
      var d = f !== except && !f.held && !f.force && f.seq && f.res && f.res.type === "oc_plans" && f.res.fields;
      return d && U.collapse(d.titularCuenta) && sameUpper(d.titularCuenta) === sameUpper(S.f.nombres);
    })[0];
    if (!page) { return null; }
    var d = page.res.fields;
    return { nombre: d.titularCuenta, miembros: U.parseList(d.miembros), soloPila: !!d.soloPila };
  }

  /* Los titulares de los otros documentos usados del caso que traen su
     nombre completo (el App Summary, la carta de elegibilidad), con la gente
     de su hogar */
  function titularesDocs(except) {
    var out = [];
    S.files.forEach(function (f) {
      if (f === except || f.held || f.force || !f.seq || !f.res || !f.res.fields) { return; }
      if (f.res.type !== "oc_app" && f.res.type !== "oc_elig") { return; }
      var d = f.res.fields;
      if (!U.collapse(d.nombres) || !U.collapse(d.apellidos)) { return; }
      out.push({ nombre: U.collapse(d.nombres + " " + d.apellidos), personas: (d.personas || []).map(function (p) { return p.nombre; }) });
    });
    return out;
  }
  function recheckOtherClients(except) {
    S.files.forEach(function (f) { if (f !== except && f.held && !f.force && f.held.some(N.isOtherClient)) { useFile(f); } });
  }
  function hogarFirma() {
    return S.f.personas.map(function (p) { return p.titular ? "" : U.collapse(p.nombre); }).concat(knownNames()).join("|");
  }

  function readEntry(entry, line) {
    line = line || S.line;
    entry.res = X.extract(entry.text, entry.name, line, entry.words ? { words: entry.words } : null);
    entry.readFor = line;
    /* la compañía de un recibo se busca en la lista de la línea: releído para
       otra, puede no encontrarla, y se recuerda la de antes */
    var c = entry.res.type === "pay" && entry.res.fields && entry.res.fields.compania;
    if (c) { entry.carrier = c; }
  }

  /* Quitar un documento deshace lo que llenó: se vacía lo que vino de
     documentos y el agente no tocó, y se vuelven a usar los que quedan, en
     el mismo orden. Lo escrito o corregido a mano se queda. */
  /* Lo que llenó un documento en una persona se vacía, salvo que el agente
     lo haya cambiado; un sí/no vuelve a lo que tenía antes del documento
     (el titular sigue pidiendo cobertura). Lo cambiado a mano (`hand`) se
     queda aunque coincida con lo que dice el documento. */
  function unfillPersona(p) {
    Object.keys(p.filled || {}).forEach(function (k) {
      if (p.hand && p.hand[k]) { return; }
      if (!p.orig || p[k] === p.orig[k]) { p[k] = p.prev && (k in p.prev) ? p.prev[k] : ""; }
    });
    delete p.filled; delete p.orig; delete p.prev;
  }

  /* el resultado al que un documento pasa la nota, o "" */
  function pushedOutcome(entry) {
    var res = entry.res;
    if (!res) { return ""; }
    return res.type === "oc_quote" ? "pendiente" : res.fields && res.fields.cancelacion ? "cancelada" : "";
  }

  function removeFile(entry) {
    var i = S.files.indexOf(entry);
    if (i < 0) { return; }
    S.files.splice(i, 1);
    redoDocs(entry);
  }
  /* Deshace lo que llenaron los documentos y los vuelve a usar en el mismo
     orden. entry: el que se quitó (null: solo se vuelven a usar, porque un
     documento cambió de póliza). Cada uno vuelve a su póliza y la que se ve
     no cambia. */
  /* rehaciendo: cuántos redoDocs están en curso. Un documento que al final
     pide volver a usar todo (otraVez, el My Plans con un apellido arriba) lo
     hace una vez más cuando terminan, no a la mitad. */
  var rehaciendo = 0, otraVez = false;
  function redoDocs(entry) {
    rehaciendo++;
    try { redoDocsOnce(entry); } finally { rehaciendo--; }
    if (rehaciendo || !otraVez) { return; }
    otraVez = false;
    rehaciendo++;
    try { redoDocsOnce(null); } finally { rehaciendo--; otraVez = false; }
  }
  function redoDocsOnce(entry) {
    var fresh = freshFields(), curBefore = S.pol.cur;
    Object.keys(S.auto).forEach(function (k) {
      if (S.auto[k] !== true) { return; }
      resetField(k, fresh);
    });
    if (S.f.npnAgente === "" || S.f.npnAgente === fresh.npnAgente) { S.f.agenteExtra = null; }
    S.base = {};
    S.f.personas = S.f.personas.filter(function (p) { return p.titular || !p.auto; });
    S.f.personas.forEach(unfillPersona);
    S.f.docs = S.f.docs.filter(function (x) { return !x.auto; });
    S.f.planes = S.f.planes.filter(function (x) { return !x.auto; });
    S.f.hogarDoc = ""; S.f.hogarPdf = false;
    /* los grupos vuelven solo si otro My Plans & Programs los trae */
    S.f.grupos = []; S.f.titularPlan = "";
    /* sin documentos no queda nadie que se haya quitado de ellos */
    if (!S.files.length) { S.f.quitados = []; S.f.descartados = []; }
    /* las casillas del Network que marcó un documento se vuelven a marcar
       solo si otro documento las marca, cada pestaña con las de los
       documentos que se usaron en ella (lo marcado a mano en otra pestaña se
       queda, y uno que nunca se usó no marcó nada) */
    function netOf(l) {
      return (entry ? [entry] : []).concat(S.files).filter(function (f) { return f.usedIn === l; })
        .map(function (f) { return f.res && f.res.net; }).filter(Boolean);
    }
    netOf(S.line).forEach(function (k) { S.f.net[k] = false; });
    /* en las otras pestañas también se suelta lo de los documentos: los que
       quedan lo vuelven a llenar al usarse otra vez */
    Object.keys(S.stash).forEach(function (l) { N.dropDocValues(S.stash[l], freshFields(), netOf(l)); });
    /* y en las otras pólizas de Suplementario, con a quién cubrían */
    Object.keys(S.pol.otras).forEach(function (pid) { N.dropDocValues(S.pol.otras[pid], freshFields(), []); });
    N.dropDocCob(S.f.personas);
    /* si los documentos habían cambiado de línea y no queda ninguno de la de
       ahora, se vuelve a la de antes */
    if (entry && S.lineBase && S.lineBase !== S.line && entry.res && entry.res.line === S.line &&
        !S.files.some(function (f) { return lined(f) && f.res.line === S.line; })) {
      switchLine(S.lineBase);
    }
    /* lo mismo con un documento que puso el resultado de la nota (una
       cotización: Pendiente; una cobertura detenida: Cancelación) si ningún
       otro de su pestaña pone ese mismo: se vuelve al de antes, y los que
       quedan ponen el suyo al usarse */
    var pushed = entry && entry.pushes ? pushedOutcome(entry) : "";
    function pushes(f, l) { return !f.held && !!f.pushes && f.usedIn === l; }
    /* el resultado de una pestaña lo puso un documento y ya ninguno lo pone */
    function backTab(t, l, outcome) {
      if (!t || !t.outcomeBase || outcome !== t.outcome || S.files.some(function (f) { return pushes(f, l) && pushedOutcome(f) === outcome; })) { return false; }
      t.outcome = t.outcomeBase.outcome; t.f.taskId = "";
      if (outcome === "cancelada") { t.f.gestion = t.outcomeBase.gestion; delete t.gestionCancel; }
      return true;
    }
    function back(outcome) {
      var t = { outcome: S.outcome, outcomeBase: S.outcomeBase, f: S.f, gestionCancel: S.chosen.gestionCancel };
      if (!backTab(t, S.line, outcome)) { return; }
      S.outcome = t.outcome; setChosen("gestionCancel", t.gestionCancel);
      afterOutcomeChange();
    }
    if (pushed) {
      if (entry.usedIn === S.line) { back(pushed); } else { backTab(S.stash[entry.usedIn], entry.usedIn, pushed); }
    }
    /* en el orden en que se usaron («Usar igual» usa uno más tarde). Los de
       otra línea llenan su pestaña; al final la nota vuelve a la pestaña en
       la que estaba, cada una con su resultado y su proceso */
    var home = S.line, lineBase = S.lineBase;
    S.reapplying = true;
    try {
      S.files.slice().sort(function (a, b) { return (a.seq || 1e9) - (b.seq || 1e9); }).forEach(useFile);
    } finally { S.reapplying = false; }
    /* un documento del cónyuge que se usó gracias a otro que se usa después
       (otro seq) se vuelve a revisar */
    var firma;
    do { firma = hogarFirma(); recheckOtherClients(null); } while (hogarFirma() !== firma);
    if (S.line !== home) { swapProduct(home); }
    /* la póliza que se veía sigue a la vista, cada una con un proceso válido */
    if (S.pol.cur !== curBefore) { swapPolicy(curBefore); }
    Object.keys(S.pol.otras).forEach(function (pid) { fixGestion(S.pol.otras[pid]); });
    S.lineBase = lineBase;
    /* también si al volver a usarlos el que lo ponía quedó apartado */
    if (S.outcome === "cancelada" || S.outcome === "pendiente") { back(S.outcome); }
    if (!S.files.some(function (f) { return pushes(f, S.line); })) { S.outcomeBase = null; }
    Object.keys(S.stash).forEach(function (l) {
      var t = S.stash[l];
      if (t.outcome === "cancelada" || t.outcome === "pendiente") { backTab(t, l, t.outcome); }
      if (!S.files.some(function (f) { return pushes(f, l); })) { t.outcomeBase = null; }
    });
    if (!S.files.some(lined)) { S.lineBase = ""; }
    /* lo que se vació (el proceso) vuelve a un valor válido */
    afterOutcomeChange();
    syncCarrierChoice();
  }

  function afterFilesChanged() {
    S.dirty = true;
    defaultPeople(); renderLists(); renderFiles(); renderPicker(); syncInputs(); renderNetwork(); refresh();
  }

  /* keepCase: un documento usado con «Usar igual» no cambia el cliente, la
     compañía ni los números del caso (solo los llena si faltan) */
  /* lineBefore: la pestaña de antes, si useFile cambió de línea por el
     documento */
  /* fill: con «Usar igual», los datos del caso que el documento puede llenar */
  function applyExtraction(res, keepCase, lineBefore, fill) {
    var carrierBefore = S.f.compania;
    lineBefore = lineBefore || S.line;
    var rank = RANK[res.type] || 0, applied = 0;
    var fields = Object.assign({}, res.fields);
    /* el Writing ID ya no se usa (basta el NPN): si un documento lo trae, se ignora */
    delete fields.escritura;
    /* la aplicación suplementaria asegura primero a alguien que no es el
       titular del caso: su tabla, su DOB y su sexo no se usan */
    /* la aplicación de otra póliza (no la primera) marca a quién asegura:
       su tabla se usa, pero su primera fila no es el titular del caso: lo es
       la fila con su nombre, si la hay */
    var otraPol = S.line === "supp" && res.type === "supp_app" && S.pol.cur !== plainPid();
    if (S.line === "supp" && N.tablaAjena(S.f, fields)) {
      if (otraPol && fields.personas) { fields.personas = N.titularRows(S.f, fields.personas); }
      else { delete fields.personas; }
      delete fields.dob; delete fields.genero;
      /* ni su nombre reemplaza al titular que ya está: nombre y datos van juntos */
      if (U.collapse(S.f.nombres + " " + S.f.apellidos)) { delete fields.nombres; delete fields.apellidos; }
    }
    /* lo que va a las listas o a los selectores se aparta del resto */
    var special = {};
    ["miembros", "ingreso", "hogar", "docs", "agente", "npn", "dob", "planes", "personas", "grupos", "titularCuenta", "titularPlan", "cancelacion", "procesoCancel", "nombreCuenta", "soloPila", "referidos"].forEach(function (k) {
      if (k in fields) { special[k] = fields[k]; delete fields[k]; }
    });
    /* "You've stopped your Marketplace coverage" (la renovación, Cancelada) o
       "You've successfully canceled all your coverage" (Terminada): la nota
       pasa a Cancelación, como una cotización la pasa a Pendiente */
    /* al volver a usar los documentos, un resultado elegido a mano se queda */
    var byHand = S.reapplying && S.chosen.outcome === S.line + "/" + S.outcome;
    if (special.cancelacion && S.line === "oc" && !(byHand && S.outcome !== "cancelada")) {
      if (S.outcome !== "cancelada") { S.outcome = "cancelada"; S.f.taskId = ""; afterOutcomeChange(); applied++; }
      /* la página dice qué proceso se cancela; lo elegido a mano en la cancelación se queda */
      var proc = special.procesoCancel;
      if (proc && !S.chosen.gestionCancel && S.f.gestion !== proc) { S.f.gestion = proc; S.auto.gestion = true; }
      if (!S.chosen.tipoCancel) { S.f.tipoCancel = special.cancelacion; S.auto.tipoCancel = true; }
    }
    /* Cotización de HealthSherpa: los planes van a Planes cotizados y la nota
       pasa a Pendiente. Con la app enviada y un solo plan en la pantalla (la
       vista del plan), ese plan va a la sección Plan. */
    if (special.planes && lineBefore === "oc" && S.outcome === "enviada" && special.planes.length === 1) {
      var one = special.planes[0];
      ["compania", "plan", "prima"].forEach(function (k) { if (one[k]) { fields[k] = one[k]; } });
      delete special.planes;
    }
    /* en Suplementario, «Usar igual» tampoco cambia el producto */
    if (keepCase) { fields = N.keepCaseFields(S.f, fields, fill, S.line === "supp" ? PRODUCT_KEYS.concat("producto") : PRODUCT_KEYS); }
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (isMoney(k)) { v = U.parseMoney(v); }
      /* lo que trae el documento queda como base para la lista de Cambios */
      if (!(k in S.base)) { S.base[k] = v; }
      var empty = S.f[k] == null || S.f[k] === "" || S.f[k] === false;
      /* lo que vino de otro documento se reemplaza si este manda igual o más
         (el último documento soltado gana); un campo que sigue en su valor de
         una nota nueva (año, producto, plataforma, periodo, género) también */
      /* el año y las fechas de la cancelación mandan sobre otra página de My Plans */
      var mine = special.cancelacion && (k === "anio" || k === "efectiva" || k === "fechaTermino") ? rank + 1 : rank;
      var replaceable = S.auto[k] ? (S.auto[k] === "calc" || mine >= (S.rank[k] || 0))
        : DEFAULTABLE.indexOf(k) >= 0 && S.f[k] === freshFields()[k];
      if (!empty && !replaceable) { return; }
      /* en Obamacare Pendiente los documentos son del proceso anterior: su año
         no reemplaza un año del plan más nuevo (la renovación de 2027 con el
         App Summary de 2026) */
      if (k === "anio" && S.line === "oc" && S.outcome === "pendiente" && +v < +S.f.anio) { return; }
      S.f[k] = v; S.auto[k] = true; S.rank[k] = mine; S.base[k] = v; applied++;
    });
    /* el titular de la cuenta que no aplica (solo los hijos): sigue siendo el
       titular, sin cobertura; de pila mientras otro documento no traiga su
       nombre completo (cualquiera lo reemplaza) */
    /* la página de una terminación solo trae los nombres de pila */
    if (special.nombreCuenta && S.line === "oc" && !U.collapse(S.f.nombres)) { S.f.nombres = special.nombreCuenta; S.auto.nombres = true; S.rank.nombres = 0; applied++; }
    /* el nombre de arriba puede no ser el de pila del titular ("Ruiz
       Menu", un apellido): si el titular del caso es uno de los miembros
       (titularEnLista), está en el plan. Con el caso todavía sin nombre (My
       Plans soltado primero, al volver a usar los documentos) vale el
       titular del App Summary o de la carta ya usados. */
    var miembros = special.miembros ? U.parseList(special.miembros) : [];
    var titularM = special.titularCuenta && S.line === "oc" ? N.titularMiembro(S.f, miembros, special.titularCuenta, titularesDocs(null)) : "";
    var fuera = !!special.titularCuenta && S.line === "oc" && !titularM;
    if (fuera) {
      if (!U.collapse(S.f.nombres)) { S.f.nombres = special.titularCuenta; S.auto.nombres = true; S.rank.nombres = 0; applied++; }
      applied += N.mergeHousehold(S.f, [{ titular: true, cobertura: false }], rank);
    }
    /* el titular como lo escribe My Plans & Programs: así se lo reconoce
       aunque sus apellidos no sean los de Zoho */
    if (special.titularPlan && S.line === "oc") { S.f.titularPlan = special.titularPlan; }
    if (special.miembros && S.line !== "mc") { applied += N.mergeMembers(S.f, miembros, fuera, titularM); }
    if (special.grupos && S.line === "oc") {
      S.f.grupos = special.grupos.map(function (g) { return Object.assign({}, g, { miembros: (g.miembros || []).slice() }); });
      applied++;
    } else if (res.type === "oc_plans" && special.miembros && S.line === "oc") {
      /* un solo plan: no hay grupos, pero cómo escribe la página a los
         miembros dice dónde empiezan sus apellidos */
      S.f.grupos = [{ miembros: U.parseList(special.miembros) }];
    }
    if (special.planes && special.planes.length && S.line === "oc") {
      if (S.outcome !== "pendiente" && !byHand) { S.outcome = "pendiente"; S.f.taskId = ""; afterOutcomeChange(); }
      applied += mergePlanes(special.planes);
    }
    var sent = [];
    /* las personas del documento (App Summary; en suplementario, las que se
       aseguran): parentesco, estatus, ingreso anual y DOB. El DOB del
       documento es del titular. */
    if (S.line === "oc" || S.line === "supp") {
      var antes = otraPol ? S.f.personas.slice() : null;
      if (special.personas) { applied += N.mergeHousehold(S.f, special.personas, rank, false, S.line === "supp"); }
      /* quién cubre esta póliza; quien entró por ella no tiene la primera */
      if (otraPol) { N.coverPolicy(S.f, special.personas || [], S.pol.cur, antes); }
      /* la de la primera vuelve a cubrir a quien otra póliza le había quitado */
      else if (S.line === "supp" && res.type === "supp_app") { N.coverPlain(S.f, special.personas || []); }
      var dob = U.parseDate(special.dob);
      if (dob) { applied += N.mergeHousehold(S.f, [{ titular: true, dob: dob }], rank); }
    }
    if (S.line === "oc") {
      /* el ingreso es del hogar (la carta de elegibilidad): va al titular
         solo si nadie dijo el suyo */
      var ing = U.parseMoney(special.ingreso);
      if (ing) { applied += N.mergeHousehold(S.f, [{ titular: true, ingreso: ing }], rank, true); }
      if (special.hogar) { S.f.hogarDoc = special.hogar; }
      /* quienes el MKPL envió a Medicaid o CHIP (la carta de elegibilidad, My
         Plans & Programs): no piden cobertura, aunque el App Summary diga que sí */
      if (special.referidos) { applied += N.mergeReferidos(S.f, special.referidos, rank); }
      /* los documentos del aviso leído antes del hogar pasan a quien acaba de llegar */
      applied += N.relinkDocs(S.f, S.files);
      if (special.docs) { applied += N.mergeDocs(S.f, special.docs, sent, S.files); }
    }
    /* Medicare: un documento con prima prende el interruptor de la prima */
    if (S.line === "mc" && fields.prima && U.moneyNumber(fields.prima) > 0 && !S.f.tienePrima) { S.f.tienePrima = true; S.auto.tienePrima = true; }
    if (special.agente || special.npn) { applied += mapAgent(special.agente, special.npn); }
    /* Docs Submitted: el archivo va a la fila del documento que se envió; una
       página sin documento abierto no tiene fila ni casilla */
    if (res.net === "docsub") { res.net = sent.length ? N.docKey(sent[0]) : ""; }
    if (res.net) { S.f.net[res.net] = true; }
    if (S.line !== lineBefore || S.f.compania !== carrierBefore) { syncCarrierChoice(); }
    return applied;
  }

  function sameName(a, b) { return U.stripAccents(U.collapse(a)).toUpperCase() === U.stripAccents(U.collapse(b)).toUpperCase(); }


  /* Planes de una cotización: se agregan a Planes cotizados en el orden de
     la pantalla, marcados como leídos. Un plan que ya está en la lista (el
     mismo nombre) no se repite, y la fila vacía del principio se reemplaza. */
  function planKey(s) { return U.stripAccents(U.collapse(s)).toUpperCase().replace(/[^A-Z0-9$]+/g, ""); }
  function mergePlanes(list) {
    var added = 0;
    S.f.planes = S.f.planes.filter(function (p) { return p.sel || U.collapse(p.compania) || U.collapse(p.plan) || U.collapse(p.prima); });
    list.forEach(function (q) {
      if (!U.collapse(q.plan) || S.f.planes.some(function (p) { return planKey(p.plan) === planKey(q.plan); })) { return; }
      /* un plan que el agente borró o corrigió no vuelve */
      var src = N.rowSource("plan", q.plan);
      if (N.discarded(S.f, src) || S.f.planes.some(function (p) { return p.src === src; })) { return; }
      S.f.planes.push({ compania: q.compania || "", plan: U.collapse(q.plan), prima: U.parseMoney(q.prima), sel: false, auto: true, src: src });
      added++;
    });
    return added;
  }

  /* El agente de un documento se busca en el equipo por NPN o por nombre. */
  function mapAgent(name, npn) {
    /* lo que eligió el agente a mano no se toca */
    if (U.collapse(S.f.npnAgente) && S.auto.npnAgente !== "calc" && S.auto.npnAgente !== true) { return 0; }
    var x = S.f.agenteExtra;
    if (S.f.npnAgente === "__extra" && x && !npn && name && sameName(x.name, name)) { return 0; }
    var m = settings.team.filter(function (t) { return (npn && t.npn === npn) || (name && sameName(t.name, name)); })[0];
    if (m) { S.f.npnAgente = m.name; }
    /* un agente que no está en el equipo queda como el del documento, aunque
       solo traiga el NPN */
    else if (name || npn) { S.f.agenteExtra = { name: U.collapse(name).toUpperCase(), npn: npn || "" }; S.f.npnAgente = "__extra"; }
    else { return 0; }
    S.auto.npnAgente = true;
    return 1;
  }

  function fileStatusText(f) {
    if (f.status === "reading") { return f.ocrStep || "Leyendo…"; }
    if (f.status === "error") { return f.ocr ? "El OCR no pudo leerlo. Usa «Pegar texto» o llena los datos a mano." : "No se pudo leer. Usa «Pegar texto»."; }
    if (f.ocr && (f.status === "image" || f.status === "scanned")) { return "El OCR no encontró texto: llena los datos a mano"; }
    if (f.status === "image" && f.other) { return "Este tipo de archivo no se lee: llena los datos a mano"; }
    if (f.status === "image") { return "Imagen: este navegador no tiene OCR, llena los datos a mano"; }
    if (f.status === "scanned") { return "PDF escaneado: este navegador no tiene OCR, llena los datos a mano"; }
    /* lo leído con OCR puede traer errores: se pide revisarlo */
    var tail = !f.ocr ? "" : f.ocrTotal > f.ocrPages ? " · OCR de las primeras " + f.ocrPages + " de " + f.ocrTotal + " páginas, revísalo" : " · leído con OCR, revísalo";
    if (f.held) { return "No coincide con el caso: " + f.held.join("; ") + ". No se usó ni se guarda."; }
    if (!f.applied) { return (f.res && f.res.type === "unknown" ? "No se reconoció el documento" : "Sin datos nuevos") + tail; }
    return f.applied + (f.applied === 1 ? " dato" : " datos") + tail;
  }

  /* la pestaña en la que se usaría un documento (como en useFile) */
  function targetOf(f) {
    var own = f.res.line && f.res.count > 0 ? f.res.line : "";
    return own || (f.res.line ? S.line : N.homeLine(f.res) || f.lineFor || f.dropLine || S.line);
  }
  /* un documento de una póliza de Suplementario */
  function suppDoc(f) { return !!f.res && !!SUPP_DOCS[f.res.type] && targetOf(f) === "supp"; }
  /* el nombre de una póliza cambia al escribir en ella: el selector
     «Póliza» de cada documento dice el de ahora */
  function updateFilePols() {
    var sels = $("files").querySelectorAll("select.file-pol");
    if (!sels.length) { return; }
    var vs = polViews();
    each(sels, function (s) {
      each(s.options, function (o) {
        var i = o.value && o.value !== "new" ? S.pol.orden.indexOf(+o.value) : -1;
        if (i < 0) { return; }
        var l = N.policyLabel(vs[i], vs);
        if (o.textContent !== l) { o.textContent = l; }
      });
    });
  }

  function renderFiles() {
    var ul = $("files");
    ul.textContent = "";
    /* con varias pólizas, cada documento de Suplementario dice de cuál es */
    var multi = S.pol.orden.length > 1, vs = multi ? polViews() : [];
    S.files.forEach(function (f, i) {
      var li = el("li", "file " + f.status + (f.held ? " held" : f.status === "ok" && !f.applied ? " none" : ""));
      li.appendChild(el("span", "file-type", f.res ? f.res.label : "Documento"));
      li.appendChild(el("span", "file-name", f.name));
      li.appendChild(el("span", "file-meta", fileStatusText(f)));
      if (multi && f.status !== "reading" && suppDoc(f)) {
        var ps = el("select", "file-pol");
        ps.dataset.polFor = i;
        ps.setAttribute("aria-label", "Póliza de " + f.name);
        ps.title = "Póliza";
        var opts = (hasPolicy(f.pid) ? [] : [{ v: "", l: "¿De qué póliza?" }])
          .concat(vs.map(function (v) { return { v: String(v.pid), l: N.policyLabel(v, vs) }; }))
          .concat([{ v: "new", l: "Otra póliza (nueva)" }]);
        fillSelect(ps, opts);
        ps.value = hasPolicy(f.pid) ? String(f.pid) : "";
        li.appendChild(ps);
      }
      if (f.held) {
        var use = el("button", "link-btn", "Usar igual");
        use.type = "button"; use.dataset.force = i;
        use.setAttribute("aria-label", "Usar " + f.name + " aunque no coincida con el caso");
        li.appendChild(use);
        /* la aplicación de otro número o de otra compañía (o un recibo que
           no se sabe de cuál es) puede ser otra póliza del cliente */
        if (suppDoc(f) && f.held.some(otraPolizaWhy)) {
          var otra = el("button", "link-btn", "Es otra póliza");
          otra.type = "button"; otra.dataset.otra = i;
          otra.setAttribute("aria-label", "Usar " + f.name + " como otra póliza del cliente");
          li.appendChild(otra);
        }
      }
      if (f.text) {
        var v = el("button", "link-btn", "Ver texto");
        v.type = "button"; v.dataset.view = i;
        li.appendChild(v);
      }
      var x = el("button", "icon-btn tiny", "✕");
      x.type = "button"; x.dataset.remove = i; x.setAttribute("aria-label", "Quitar " + f.name);
      li.appendChild(x);
      ul.appendChild(li);
    });
  }

  function finishFile(entry, text, status, words) {
    /* se quitó, o se empezó otra nota, mientras se leía: no llena nada */
    if (S.files.indexOf(entry) < 0) { return; }
    entry.text = text || "";
    var readable = entry.text.replace(/\s/g, "").length >= 40;
    if (words) { entry.words = words; }
    /* se lee para la pestaña en la que se usó o se soltó: leído para otra, un
       recibo se quedaría con la compañía de esa otra línea */
    readEntry(entry, entry.lineFor || entry.dropLine);
    entry.status = status || (readable ? "ok" : "scanned");
    useFile(entry);
    renderFiles();
  }

  /* --------------------------------------------------------------- OCR --
     Un PDF escaneado (sin texto) o una imagen se leen con OCR dentro del
     navegador; el texto pasa por la misma extracción que un PDF con texto. */
  function ocrReady() { return !!(OCR && OCR.supported()); }
  function ocrStep(entry, text) { entry.ocrStep = text; renderFiles(); }
  /* lo leído con OCR cuenta aunque sea poco (una captura de una sola línea) */
  function ocrStatus(text, empty) { return String(text || "").replace(/\s/g, "").length < 4 ? empty : "ok"; }

  /* OCR para un escaneo sin texto, y también cuando el texto es tan poco que
     no se reconoce el documento (una tarjeta escaneada trae unas pocas
     palabras sueltas encima de la imagen). */
  function wantsOcr(text) {
    if (OCR.needsOcr(text)) { return true; }
    return String(text || "").replace(/\s/g, "").length < 200 && X.extract(text, "document.pdf", S.line).type === "unknown";
  }

  /* La hora de la nota es la exacta en que se carga el primer documento,
     salvo que el agente ya la haya puesto a mano. */
  function stampHora() {
    if (S.horaFrom) { return; }
    var now = new Date();
    S.f.hora = U.pad2(now.getHours()) + ":" + U.pad2(now.getMinutes());
    S.horaFrom = "doc";
  }

  /* drop: la pestaña en la que se soltaron ({ line }) */
  function readFile(file, drop) {
    /* dropLine: la pestaña en la que se soltó (un recibo se usa en ella aunque
       se cambie de pestaña mientras se lee) */
    var entry = { name: file.name, status: "reading", applied: 0, file: file, dropLine: drop ? drop.line : S.line };
    if (drop) { drop.last = entry; }
    stampHora();
    S.files.push(entry);
    renderFiles();
    var isPdf = /pdf/i.test(file.type) || /\.pdf$/i.test(file.name);
    var isText = /^text\//i.test(file.type) || /\.txt$/i.test(file.name);
    var isImage = /^image\//i.test(file.type) || /\.(png|jpe?g|webp|bmp|gif)$/i.test(file.name);
    function failed() { entry.status = "error"; renderFiles(); }
    if (isPdf) {
      if (!window.pdfjsLib) { failed(); return Promise.resolve(); }
      return file.arrayBuffer().then(function (buf) {
        /* PDF.js puede quedarse con los bytes: se le pasa una copia */
        return X.pdfToText(window.pdfjsLib, new Uint8Array(buf.slice(0))).then(function (text) {
          if (!OCR || !wantsOcr(text) || !ocrReady()) { finishFile(entry, text); return; }
          entry.ocr = true;
          ocrStep(entry, "Leyendo con OCR…");
          return OCR.readPdf(window.pdfjsLib, new Uint8Array(buf), function (i, n) {
            ocrStep(entry, n > 1 ? "Leyendo con OCR… página " + i + " de " + n : "Leyendo con OCR…");
          }).then(function (r) {
            entry.ocrPages = r.pages; entry.ocrTotal = r.total;
            finishFile(entry, r.text, ocrStatus(r.text, "scanned"));
          });
        });
      }).catch(failed);
    }
    if (isText) {
      return file.text().then(function (text) { finishFile(entry, text); }).catch(failed);
    }
    if (isImage && ocrReady()) {
      entry.ocr = true;
      ocrStep(entry, "Leyendo con OCR…");
      return OCR.readImage(file).then(function (text) {
        var status = ocrStatus(text, "image");
        if (X.detect(text, file.name) !== "oc_quote") { finishFile(entry, text, status); return; }
        /* una cotización de HealthSherpa se lee otra vez con la posición de
           cada palabra: así se separan las tarjetas, las columnas y los filtros */
        ocrStep(entry, "Leyendo los planes…");
        return OCR.readImage(file, { words: true }).then(function (words) {
          finishFile(entry, text, status, words);
        }, function () { finishFile(entry, text, status); });
      }).catch(failed);
    }
    entry.other = !isImage;
    finishFile(entry, "", "image");
    return Promise.resolve();
  }

  function handleFiles(list, handles) {
    var all = Array.prototype.slice.call(list || []);
    if (!all.length) { return; }
    /* el reporte del día va a su franja; lo demás es del caso en el que se
       soltó (Nueva nota empieza otra lista) */
    var nota = S.files, linea = S.line;
    takeReport(all, handles).then(function (files) {
      if (!files.length) { return; }
      if (S.files === nota) { readCaseFiles(files, linea); } else { avisoCancelada(nota); }
    });
  }
  /* Nueva nota mientras se leían (o se revisaba si un PDF es el reporte del
     día) los documentos de la anterior: se avisa una vez por nota */
  var avisada = null;
  function avisoCancelada(nota) {
    if (avisada === nota) { return; }
    avisada = nota;
    toast("Se canceló la lectura en curso: esos documentos no entran en la nota nueva.");
  }
  /* linea: la pestaña en la que se soltaron */
  function readCaseFiles(files, linea) {
    if (currentView !== "nota") { setView("nota"); }
    if (starting) { showStart(false); }
    var nota = S.files, before = nota.length;
    /* un documento de los soltados que cambia la línea se lleva a los que
       siguen (la aplicación dental soltada con su recibo) */
    var drop = { line: linea || S.line };
    /* con una nota nueva, lo que faltaba por leer de la anterior se deja */
    files.reduce(function (p, f) { return p.then(function () { return S.files === nota ? readFile(f, drop).then(function () { if (drop.last && lined(drop.last)) { drop.line = drop.last.res.line; } }) : null; }); }, Promise.resolve())
      .then(function () {
        if (S.files !== nota) { return; }
        var added = S.files.slice(before);
        var total = added.reduce(function (s, f) { return s + (f.applied || 0); }, 0);
        var viaOcr = added.some(function (f) { return f.ocr && f.applied; });
        var held = added.filter(function (f) { return f.held; });
        S.dirty = true;
        autoOpenNext = "docs";
        renderPicker(); syncInputs(); renderNetwork(); refresh();
        if (held.length) {
          toast((held.length === 1 ? held[0].name + " no coincide" : held.length + " documentos no coinciden") +
                " con el caso y no se usaron. Revisa el aviso en la lista de documentos.");
          return;
        }
        toast(total ? "Se llenaron " + total + (total === 1 ? " campo" : " campos") + (viaOcr ? " con OCR. Revísalos con cuidado" : ". Revísalos") + " antes de copiar."
                    : "No se encontraron datos en " + (added.length === 1 ? "el documento" : "los documentos") + ".");
      });
  }

  /* ----------------------------------------------------- reporte del día --
     El PDF de Cliq «TASKS PENDING - UPDATE» se suelta una vez al día. El
     navegador recuerda el archivo (IndexedDB guarda el permiso, como con las
     carpetas) y cada marca se guarda en ese mismo archivo: después se sube a
     Cliq tal cual. Al copiar el task se busca la fila del caso (código Q o
     «Apellido, Nombre») y se resalta; si no está, no se toca nada. A mano:
     un código o un nombre y «Marcar». «Deshacer» quita la última marca. */
  function freshReport() { return { handle: null, title: null, rows: [], last: null, busy: false, allow: false, preview: [] }; }
  var RP = freshReport();
  var canReport = canSave && typeof window.showOpenFilePicker === "function";

  function rowLabel(r) { return "Fila " + r.n + " · " + (r.name || r.code || "sin nombre"); }
  function setReportMsg(text, kind) {
    var m = $("reportMsg");
    m.textContent = text || "";
    m.className = "report-msg" + (kind ? " " + kind : "");
    if (RP.loud && text) { toast("Reporte del día: " + text); }
  }
  function renderReport() {
    var bar = $("reportBar");
    bar.hidden = !canReport;
    if (!canReport) { return; }
    var loaded = !!(RP.title || RP.allow);
    $("reportEmpty").hidden = loaded;
    $("reportLoaded").hidden = !loaded;
    if (!loaded) { return; }
    var date = RP.title && RP.title.date;
    $("reportTitle").textContent = "Reporte" + (date ? " del " + date : "");
    $("reportTitle").title = RP.handle ? RP.handle.name : "";
    var marked = RP.rows.filter(function (r) { return r.marked; }).length;
    $("reportCount").textContent = RP.allow ? "" : marked + " de " + RP.rows.length + (RP.rows.length === 1 ? " fila marcada" : " filas marcadas");
    var old = !RP.allow && date && date !== U.today();
    $("reportOld").hidden = !old;
    $("reportOld").textContent = old ? "No es el de hoy" : "";
    $("reportAllow").hidden = !RP.allow;
    $("reportFind").hidden = RP.allow;
    $("reportUndo").hidden = !RP.last || RP.allow;
    var box = $("reportChoices");
    box.textContent = "";
    if (RP.preview.length > 1) {
      RP.preview.forEach(function (r) {
        var b = el("button", "btn small", rowLabel(r) + (r.dob ? " (" + r.dob + ")" : "") + (r.marked ? " ✓" : ""));
        b.type = "button"; b.dataset.reportRow = r.page + ":" + r.n;
        box.appendChild(b);
      });
    }
  }

  function reportBytes() {
    return RP.handle.getFile().then(function (f) { return f.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
  }
  function readReportFile() {
    return reportBytes().then(function (bytes) {
      return R.readReport(window.pdfjsLib, bytes).then(function (rep) { return { bytes: bytes, rep: rep }; });
    });
  }
  /* leer basta para mostrar las filas (un archivo soltado ya se puede
     leer); guardar se pide al marcar, que siempre es un clic */
  function reportPermission(ask, mode) {
    mode = mode || "readwrite";
    return RP.handle.queryPermission({ mode: mode }).then(function (p) {
      if (p === "granted" || !ask) { return p; }
      return RP.handle.requestPermission({ mode: mode });
    });
  }
  /* abre el archivo del reporte (soltado, elegido o recordado) */
  function useReport(handle, remember) {
    var before = RP;
    RP = freshReport();
    RP.handle = handle;
    setReportMsg("");
    return reportPermission(false, "read").then(function (p) {
      if (p !== "granted") { RP.allow = true; renderReport(); return; }
      return readReportFile().then(function (res) {
        if (!res.rep.title) { throw new Error("no-report"); }
        RP.title = res.rep.title; RP.rows = res.rep.rows;
        if (!RP.rows.length) { setReportMsg("No se encontraron filas en el reporte.", "warn"); }
        renderReport();
      });
    }).then(function () {
      if (remember) { return handleStore("readwrite", function (st) { return st.put(handle, "report"); }).catch(function () {}); }
    }).catch(function (e) {
      toast(e && e.message === "no-report" ? "«" + handle.name + "» no parece el reporte de tasks (TASKS PENDING - UPDATE)."
                                           : "No se pudo abrir el reporte: " + ((e && (e.message || e.name)) || "error") + ".");
      RP = before;
      renderReport();
    });
  }
  function restoreReport() {
    renderReport();
    if (!canReport) { return; }
    var req;
    handleStore("readonly", function (st) { req = st.get("report"); return req; })
      .then(function () { if (req && req.result) { return useReport(req.result, false); } })
      .catch(function () {});
  }
  function forgetReport() {
    RP = freshReport();
    setReportMsg("");
    renderReport();
    handleStore("readwrite", function (st) { return st.delete("report"); }).catch(function () {});
  }
  function pickReport() {
    window.showOpenFilePicker({ id: "qa-report", types: [{ description: "PDF", accept: { "application/pdf": [".pdf"] } }] })
      .then(function (hs) { if (hs && hs[0]) { return useReport(hs[0], true); } })
      .catch(function () {});
  }
  /* el reporte entre los archivos soltados: por su título, no por el nombre del archivo */
  function takeReport(files, handles) {
    if (!canReport) { return Promise.resolve(files); }
    return files.reduce(function (p, f, i) {
      return p.then(function (keep) {
        if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") { keep.push(f); return keep; }
        return f.arrayBuffer().then(function (b) { return R.peekTitle(window.pdfjsLib, new Uint8Array(b)); }).then(function (title) {
          if (!title) { keep.push(f); return keep; }
          var h = handles && handles[i];
          return Promise.resolve(h).then(function (handle) {
            if (handle && handle.kind === "file") { return useReport(handle, true); }
            toast("Para marcar el reporte, suéltalo en la ventana o usa «Elegir el reporte».");
          }).then(function () { return keep; });
        }, function () { keep.push(f); return keep; });
      });
    }, Promise.resolve([]));
  }
  /* guarda en el mismo archivo y vuelve a leer las filas */
  function writeReport(bytes) {
    return RP.handle.createWritable().then(function (w) {
      return w.write(bytes).then(function () { return w.close(); });
    }).then(function () { return R.readReport(window.pdfjsLib, bytes); }).then(function (rep) {
      RP.rows = rep.rows; RP.title = rep.title || RP.title;
    });
  }
  function reportFail(e) {
    if (e && e.name === "permiso") { setReportMsg("Sin permiso para guardar en el reporte.", "warn"); return; }
    if (e && e.name === "fila") { setReportMsg("El reporte cambió: vuelve a soltarlo.", "warn"); return; }
    var locked = e && /NoModificationAllowed|InvalidState|NotReadable/i.test(e.name || "");
    setReportMsg(locked ? "No se pudo guardar: cierra el reporte si está abierto en otro programa y vuelve a intentar."
                        : "No se pudo guardar en el reporte (" + ((e && (e.name || e.message)) || "error") + ").", "warn");
  }
  /* resalta la fila (la de ahora en el archivo: puede haber cambiado) */
  function markRow(row) {
    if (RP.busy || !RP.handle) { return Promise.resolve(); }
    RP.busy = true;
    return reportPermission(true).then(function (p) {
      if (p !== "granted") { throw { name: "permiso" }; }
      return readReportFile();
    }).then(function (res) {
      var cur = res.rep.rows.filter(function (r) { return r.page === row.page && r.n === row.n; })[0];
      if (!cur) { throw { name: "fila" }; }
      RP.rows = res.rep.rows;
      if (cur.marked) { setReportMsg(rowLabel(cur) + ": ya estaba marcada.", "ok"); return; }
      return R.addHighlights(res.bytes, [{ pageRef: cur.pageRef, rect: cur.rect }]).then(function (out) {
        return writeReport(out.bytes).then(function () {
          RP.last = { added: out.added, label: rowLabel(cur) };
          setReportMsg(rowLabel(cur) + ": marcada.", "ok");
        });
      });
    }).catch(reportFail).then(function () { RP.busy = false; RP.loud = false; RP.preview = []; renderReport(); });
  }
  function undoReport() {
    if (RP.busy || !RP.last) { return; }
    var last = RP.last;
    RP.busy = true;
    reportPermission(true).then(function (p) {
      if (p !== "granted") { throw { name: "permiso" }; }
      return reportBytes();
    }).then(function (bytes) {
      return last.added.reduce(function (p, mk) { return p.then(function (b) { return R.removeHighlight(b, mk); }); }, Promise.resolve(bytes));
    }).then(writeReport).then(function () {
      RP.last = null;
      setReportMsg(last.label + ": se quitó la marca.");
    }).catch(reportFail).then(function () { RP.busy = false; renderReport(); });
  }
  /* lo que se busca en el reporte: el código y el nombre de cada línea del
     caso y, salvo con los hijos solos, también los del titular */
  function caseQueries() {
    var lineas = N.reportLines(data());
    if (!lineas.some(function (r) { return r.propio; })) {
      var q = U.collapse(S.f.codigoQ).replace(/^Q/i, "");
      lineas = lineas.concat([{ code: S.f.codigoTipo === "Q" && q ? "Q" + q : "", name: N.zohoName(S.f) }]);
    }
    /* un grupo cuya línea aún no se sabe quién lleva: también por los demás */
    var otros = [].concat.apply([], lineas.map(function (r) { return (r.otros || []).map(function (n) { return { code: "", name: n }; }); }));
    return lineas.map(function (r) { return { code: /^Q(?!XXXX)./.test(r.code) ? r.code : "", name: r.name }; })
      .concat(otros).filter(function (x) { return x.code || x.name; });
  }
  /* las filas de todas las búsquedas, sin repetir */
  function caseRows(queries) {
    var seen = {};
    return [].concat.apply([], queries.map(function (q) { return R.findRows(RP.rows, q); })).filter(function (r) {
      var k = r.page + ":" + r.n, nueva = !seen[k];
      seen[k] = true;
      return nueva;
    });
  }
  function resolveReport(matches, auto) {
    RP.preview = matches;
    if (!matches.length) { setReportMsg("No está en tu reporte.", "warn"); renderReport(); return; }
    if (matches.length > 1) { setReportMsg("Hay " + matches.length + " filas que coinciden: elige cuál marcar.", "warn"); renderReport(); return; }
    var r = matches[0];
    if (auto) { markRow(r); return; }
    setReportMsg(rowLabel(r) + (r.dob ? " (" + r.dob + ")" : "") + (r.marked ? ": ya está marcada." : ""), r.marked ? "ok" : "");
    renderReport();
  }
  /* al copiar el task (también con Copiar siguiente) */
  function reportFromCase() {
    if (!RP.title || RP.allow || !RP.rows.length) { return; }
    var queries = caseQueries();
    if (!queries.length) { return; }
    /* la franja puede quedar fuera de la vista: el resultado también va en un aviso */
    RP.loud = true;
    var rows = caseRows(queries);
    resolveReport(rows, true);
    if (rows.length !== 1) { RP.loud = false; }
  }
  function wireReport() {
    $("reportPick").addEventListener("click", pickReport);
    $("reportClose").addEventListener("click", forgetReport);
    $("reportUndo").addEventListener("click", undoReport);
    $("reportAllow").addEventListener("click", function () {
      if (!RP.handle) { return; }
      var h = RP.handle;
      h.requestPermission({ mode: "readwrite" }).then(function (p) { if (p === "granted") { return useReport(h, false); } }).catch(function () {});
    });
    /* lo escrito a mano: muestra la fila antes de marcar */
    $("reportQuery").addEventListener("input", function () {
      var t = U.collapse(this.value);
      if (!t) { RP.preview = []; setReportMsg(""); renderReport(); return; }
      resolveReport(R.findRows(RP.rows, R.parseQuery(t)), false);
    });
    $("reportFind").addEventListener("submit", function (e) {
      e.preventDefault();
      var t = U.collapse($("reportQuery").value);
      if (!t) { return; }
      var rows = R.findRows(RP.rows, R.parseQuery(t));
      if (rows.length === 1) { markRow(rows[0]).then(function () { $("reportQuery").value = ""; }); return; }
      resolveReport(rows, false);
    });
    $("reportChoices").addEventListener("click", function (e) {
      var b = e.target.closest("[data-report-row]");
      if (!b) { return; }
      var key = b.dataset.reportRow.split(":");
      var r = RP.rows.filter(function (x) { return x.page === +key[0] && x.n === +key[1]; })[0];
      if (r) { markRow(r).then(function () { $("reportQuery").value = ""; }); }
    });
    /* soltar el reporte en la franja */
    var bar = $("reportBar");
    bar.addEventListener("dragover", function () { bar.classList.add("drag"); });
    bar.addEventListener("dragleave", function () { bar.classList.remove("drag"); });
    bar.addEventListener("drop", function () { bar.classList.remove("drag"); });
  }

  /* --------------------------------------------------------------- tasks */

  var TK = {
    owner: "", ownerTouched: false, fecha: U.today(), hora: "09:00",
    pago: "", flags: {}, free: "", metodo: "TEXT", intento: "1", docFecha: "", taxYear: "", q: ""
  };

  function tkTags() {
    var tags = [];
    C.TASK_TAGS.forEach(function (t) {
      if (t.group === "pago" ? TK.pago === t.v : TK.flags[t.v]) { tags.push(t.v); }
    });
    if (U.collapse(TK.free)) { tags.push(TK.free); }
    return tags;
  }

  function tkText(T) {
    return N.formatTask(T, {
      owner: TK.owner, fecha: TK.fecha, hora: TK.hora, metodo: TK.metodo, intento: TK.intento,
      docFecha: TK.docFecha, taxYear: TK.taxYear, tags: tkTags()
    });
  }

  /* Resalta lo que el agente personalizó: iniciales, fecha, hora y etiquetas. */
  function tkPieces(T, text) {
    var m;
    if (!T.plain) {
      m = text.match(/^(\S+)(: .* - VER NOTA )(\S+)( \()([^)]+)(\))(.*)$/);
      if (m) {
        var out = [[m[1], "v"], [m[2]], [m[3], "v"], [m[4]], [m[5], "v"], [m[6]]];
        if (m[7]) { out.push([" "]); out.push([m[7].trim(), "t"]); }
        return out;
      }
    } else if (!T.noOwner) {
      m = text.match(/^(\S+)(: .*)$/);
      if (m) { return [[m[1], "v"], [m[2]]]; }
    }
    return [[text]];
  }

  function fold(s) { return U.stripAccents(String(s || "")).toLowerCase(); }

  function renderTaskList() {
    var list = $("tkList"), jump = $("tkJump");
    list.textContent = ""; jump.textContent = "";
    var q = fold(TK.q).trim(), cats = [], shown = 0;
    C.TASKS.forEach(function (T) { if (cats.indexOf(T.cat) < 0) { cats.push(T.cat); } });

    cats.forEach(function (cat, ci) {
      var rows = C.TASKS.filter(function (T) { return T.cat === cat; }).map(function (T) {
        return { T: T, text: tkText(T) };
      }).filter(function (r) {
        return !q || fold(r.text + " " + r.T.hint + " " + cat).indexOf(q) >= 0;
      });
      if (!rows.length) { return; }
      shown += rows.length;

      var sec = el("section", "tk-cat");
      sec.id = "tkcat-" + ci;
      sec.appendChild(el("h2", null, cat));
      var box = el("div", "card tk-rows");
      rows.forEach(function (r) {
        var b = el("button", "tk-row");
        b.type = "button"; b.dataset.text = r.text;
        var code = el("code", "tk-text");
        tkPieces(r.T, r.text).forEach(function (p) {
          if (p[1]) { code.appendChild(el("b", p[1], p[0])); } else { code.appendChild(document.createTextNode(p[0])); }
        });
        b.appendChild(code);
        b.appendChild(el("span", "tk-hint", r.T.hint || ""));
        b.appendChild(el("span", "tk-copy", "Copiar"));
        box.appendChild(b);
      });
      sec.appendChild(box);
      list.appendChild(sec);

      var j = el("button", "chip", cat);
      j.type = "button"; j.dataset.jump = sec.id;
      jump.appendChild(j);
    });
    $("tkEmpty").hidden = shown > 0;
  }

  function renderTaskControls() {
    var me = memberByName(settings.autor);
    if (!TK.ownerTouched) { TK.owner = me ? me.ini : ""; }
    var set = function (id, v) { var c = $(id); if (document.activeElement !== c) { c.value = v; } };
    set("tkOwner", TK.owner); set("tkFecha", TK.fecha); set("tkHora", U.timeLabel(TK.hora));
    set("tkIntento", TK.intento); set("tkDocFecha", TK.docFecha); set("tkTaxYear", TK.taxYear);
    $("tkTaxYear").placeholder = String(new Date().getFullYear());

    var dl = $("tkOwnerList"), seen = {};
    dl.textContent = "";
    settings.team.forEach(function (t) {
      if (!t.ini || seen[t.ini]) { return; }
      seen[t.ini] = true;
      var o = el("option"); o.value = t.ini; o.label = t.name; dl.appendChild(o);
    });

    var tags = $("tkTags");
    tags.textContent = "";
    C.TASK_TAGS.forEach(function (t) {
      var on = t.group === "pago" ? TK.pago === t.v : !!TK.flags[t.v];
      var b = el("button", "chip" + (on ? " on" : ""), t.v);
      b.type = "button"; b.dataset.tag = t.v; b.title = t.hint;
      b.setAttribute("aria-pressed", on ? "true" : "false");
      tags.appendChild(b);
    });

    var seg = $("tkMetodo");
    if (!seg.children.length) { fillSeg(seg, ["TEXT", "EMAIL", "LETTER"].map(function (v) { return { v: v, l: v }; })); }
    syncSeg(seg, TK.metodo);

    var rules = $("tkRules");
    if (!rules.children.length) { C.TASK_RULES.forEach(function (r) { rules.appendChild(el("li", null, r)); }); }
  }

  function renderTasks() { renderTaskControls(); renderTaskList(); }

  function bindTasks() {
    function field(id, key, norm) {
      $(id).addEventListener("input", function () { TK[key] = this.value; if (key === "owner") { TK.ownerTouched = true; TK.owner = this.value.toUpperCase(); } renderTaskList(); });
      if (norm) {
        $(id).addEventListener("change", function () {
          var v = U.collapse(this.value) ? norm(this.value) : "";
          this.closest(".mini").classList.toggle("bad", !!U.collapse(this.value) && !v);
          if (v || !U.collapse(this.value)) { this.value = v; TK[key] = v; renderTaskList(); }
        });
      }
    }
    field("tkOwner", "owner");
    field("tkFecha", "fecha", U.parseDate);
    var tkh = $("tkHora"), parent = tkh.parentNode, next = tkh.nextSibling;
    parent.insertBefore(slotPicker(tkh, function () { return TK.hora; }, function (v) { TK.hora = v; renderTaskList(); }), next);
    field("tkDocFecha", "docFecha", U.parseDate);
    field("tkIntento", "intento");
    field("tkTaxYear", "taxYear");
    field("tkTagFree", "free");
    field("tkSearch", "q");

    $("tkTags").addEventListener("click", function (e) {
      var b = e.target.closest("[data-tag]");
      if (!b) { return; }
      var tag = C.TASK_TAGS.filter(function (t) { return t.v === b.dataset.tag; })[0];
      if (tag.group === "pago") { TK.pago = TK.pago === tag.v ? "" : tag.v; }
      else { TK.flags[tag.v] = !TK.flags[tag.v]; }
      renderTasks();
    });
    $("tkMetodo").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (b) { TK.metodo = b.dataset.v; renderTasks(); }
    });
    $("tkJump").addEventListener("click", function (e) {
      var b = e.target.closest("[data-jump]");
      if (b) { $(b.dataset.jump).scrollIntoView({ behavior: "smooth", block: "start" }); }
    });
    $("tkList").addEventListener("click", function (e) {
      var row = e.target.closest(".tk-row");
      if (!row) { return; }
      copyText(row.dataset.text, function () {
        var label = row.querySelector(".tk-copy");
        row.classList.add("copied"); label.textContent = "Copiado ✓";
        setTimeout(function () { row.classList.remove("copied"); label.textContent = "Copiar"; }, 1500);
      });
    });
  }

  /* -------------------------------------------------------------- vistas */

  var currentView = "nota";

  function setView(name) {
    currentView = name === "tasks" ? "tasks" : name === "firmas" && helper.token ? "firmas" : "nota";
    $("view-nota").hidden = currentView !== "nota";
    $("view-tasks").hidden = currentView !== "tasks";
    $("view-firmas").hidden = currentView !== "firmas";
    document.body.dataset.view = currentView;
    each(document.querySelectorAll(".views a"), function (a) {
      if (a.dataset.view === currentView) { a.setAttribute("aria-current", "page"); } else { a.removeAttribute("aria-current"); }
    });
    if (currentView === "tasks") { renderTasks(); }
    else if (currentView === "firmas") { renderFirmas(); checkHelper(); }
    else { markRail(); }
    window.scrollTo(0, 0);
  }

  function viewFromHash() { var h = location.hash.replace(/^#/, ""); return h === "tasks" || h === "firmas" ? h : "nota"; }

  /* -------------------------------------------------------------- ajustes */

  function renderAuthor() {
    var sel = $("autor");
    sel.textContent = "";
    var ph = el("option", null, "Elige tu nombre"); ph.value = ""; sel.appendChild(ph);
    settings.team.forEach(function (t) {
      if (!t.name) { return; }
      var o = el("option", null, t.name + (t.ini ? " · " + t.ini : "")); o.value = t.name; sel.appendChild(o);
    });
    var add = el("option", null, "Agregar o editar…"); add.value = "__edit"; sel.appendChild(add);
    sel.value = memberByName(settings.autor) ? memberByName(settings.autor).name : "";
    renderOffice();
  }

  /* La oficina se elige arriba, sin abrir Ajustes: cambia el nombre del SMS,
     el teléfono de la oficina y el Consent que se llena. */
  function renderOffice() {
    var sel = $("oficinaTop");
    if (!sel.options.length) {
      C.OFFICES.forEach(function (o) { var op = el("option", null, o); op.value = o; sel.appendChild(op); });
    }
    sel.value = settings.oficina;
  }
  function setOffice(v) {
    if (C.OFFICES.indexOf(v) < 0 || v === settings.oficina) { renderOffice(); return; }
    settings.oficina = v; saveSettings();
    renderOffice();
    syncSeg($("officeSeg"), v);
    refresh();
  }

  /* Por defecto, quien hace la nota es el agente escritor (si tiene NPN) y
     también quien procesó la aplicación. */
  function defaultPeople() {
    var me = memberByName(settings.autor);
    /* por defecto, quien escribe habló con el cliente, procesó la app y,
       si tiene NPN, es el agente */
    ["talker", "colaborador"].forEach(function (k) {
      if (!S.f[k] || S.auto[k] === "calc") { S.f[k] = me ? me.name : ""; S.auto[k] = "calc"; }
      if (S.f[k] && !memberByName(S.f[k])) { S.f[k] = ""; }
    });
    if (!S.f.npnAgente || S.auto.npnAgente === "calc") {
      S.f.npnAgente = me && me.npn ? me.name : ""; S.auto.npnAgente = "calc";
    }
    if (S.f.npnAgente && S.f.npnAgente !== "__extra" && !memberByName(S.f.npnAgente)) { S.f.npnAgente = ""; }
  }

  var TEAM_COLS = [["name", "Nombre completo", "Nombre"], ["ini", "XX", "Notas"], ["agentIni", "Igual", "Agente"], ["npn", "Opcional", "NPN"],
    ["tel", "(305) 555-0100", "Directo"], ["telSoa", "Personal (SOA)", "Tel. SOA"]];

  function renderTeam() {
    var box = $("teamRows");
    box.textContent = "";
    $("teamEmpty").hidden = settings.team.length > 0;
    box.hidden = !settings.team.length;
    var head = el("div", "team-row team-head");
    TEAM_COLS.forEach(function (c) { head.appendChild(el("span", null, c[2])); });
    head.appendChild(el("span", null, "Agencia"));
    head.appendChild(el("span"));
    box.appendChild(head);
    settings.team.forEach(function (t, i) {
      var row = el("div", "team-row");
      TEAM_COLS.forEach(function (c) {
        var inp = el("input"); inp.type = "text"; inp.value = t[c[0]] || ""; inp.placeholder = c[1];
        inp.dataset.team = i; inp.dataset.col = c[0];
        if (c[0] === "ini" || c[0] === "agentIni") { inp.maxLength = 3; inp.classList.add("upper"); }
        if (c[0] === "tel" || c[0] === "telSoa") { inp.inputMode = "tel"; }
        if (c[0] === "telSoa") { inp.title = "Teléfono personal del agente, el que tiene la compañía: va en el SOA en lugar del directo"; }
        inp.setAttribute("aria-label", c[2] + " de " + (t.name || "la persona nueva"));
        row.appendChild(inp);
      });
      /* la agencia del agente: cuando su NPN se usa, el Consent y los
         mensajes salen de esa agencia */
      var ag = el("select");
      fillSelect(ag, [{ v: "", l: "La de arriba" }].concat(C.OFFICES.map(function (o) { return { v: o, l: o }; })));
      ag.value = C.OFFICES.indexOf(t.oficina) >= 0 ? t.oficina : "";
      ag.dataset.team = i; ag.dataset.col = "oficina";
      ag.title = "Cuando se usa el NPN de esta persona, el Consent, el SMS y el email son de esta agencia";
      ag.setAttribute("aria-label", "Agencia de " + (t.name || "la persona nueva"));
      row.appendChild(ag);
      var x = el("button", "icon-btn tiny", "✕");
      x.type = "button"; x.dataset.teamRemove = i; x.setAttribute("aria-label", "Quitar a " + (t.name || "esta persona"));
      row.appendChild(x);
      box.appendChild(row);
    });
    queueSettingsNav();
  }

  function installHelp() {
    var standalone = window.matchMedia("(display-mode: standalone)").matches || window.matchMedia("(display-mode: window-controls-overlay)").matches;
    if (standalone) { return "La herramienta ya está instalada como aplicación en esta computadora."; }
    if (location.protocol === "file:") {
      return "Abierta como archivo. Si la instalaste con Instalar.bat, para actualizarla abre «Actualizar Q Agency Toolbox» en el Escritorio o en el menú Inicio: solo instala algo cuando hay una versión nueva. Si es el archivo suelto, ejecuta Instalar.bat del paquete de Windows para tenerla como aplicación, con su ícono y el actualizador.";
    }
    if (deferredInstall) { return "Pulsa «Instalar», arriba a la derecha, para tenerla como aplicación con su propio ícono. Funciona también sin internet."; }
    return "En el menú del navegador elige «Instalar Q Agency Toolbox» (o «Instalar página como aplicación»). Queda con su propio ícono y funciona sin internet.";
  }

  /* Ajustes en pestañas: una sección a la vista y, debajo de cada nombre,
     cómo está; las que necesitan algo llevan un punto ámbar */
  var settingsTab = "office";
  function showSettingsTab(tab, focus) {
    settingsTab = tab;
    each($("setNav").querySelectorAll("[data-set-tab]"), function (b) {
      var on = b.dataset.setTab === tab;
      b.setAttribute("aria-selected", on ? "true" : "false");
      b.tabIndex = on ? 0 : -1;
      if (on && focus) { b.focus(); }
    });
    each(document.querySelectorAll("[data-set-pane]"), function (p) { p.hidden = p.dataset.setPane !== tab; });
    document.querySelector(".set-panes").scrollTop = 0;
  }
  function settingsStates() {
    var tels = C.OFFICES.filter(function (o) { return !U.collapse(settings.telefonos[o] || ""); });
    var team = settings.team.filter(function (t) { return t.name; });
    var noSoa = team.filter(function (t) { return t.npn && !t.telSoa; });
    var tpls = Object.keys(FM.TEMPLATES), tplOn = tpls.filter(function (k) { return settings.signTemplates[k]; });
    var noCode = C.OFFICES.filter(function (o) { return !settings.signCodes[o]; });
    var dirs = allDirKeys().filter(function (k) { return netDirs[k]; });
    var lost = allDirKeys().filter(function (k) { return settings.netDirNames[k] && !netDirs[k]; });
    var opts = [];
    if (settings.botonRojo) { opts.push("Botón rojo"); }
    if (settings.sinAcentos) { opts.push("Sin acentos"); }
    return {
      office: tels.length ? { t: tels.length === 1 ? "Falta el teléfono de " + tels[0] : "Faltan los teléfonos", warn: true } : { t: settings.oficina },
      team: !team.length ? { t: "Vacío", warn: true }
        : noSoa.length ? { t: "Falta el Tel. SOA" + (noSoa.length > 1 ? " de " + noSoa.length : ""), warn: true }
        : { t: team.length + (team.length === 1 ? " persona" : " personas") },
      dirs: !canSave ? { t: "No disponible" } : lost.length ? { t: "Elegir otra vez", warn: true }
        : !dirs.length ? { t: "Sin elegir", warn: true } : { t: dirs.length === 1 ? "1 elegida" : dirs.length + " elegidas" },
      sign: !tplOn.length ? { t: "Sin configurar" }
        : noCode.length ? { t: noCode.length === 1 ? "Falta el código de " + noCode[0] : "Faltan los códigos", warn: true }
        : { t: tplOn.length + " de " + tpls.length + " plantillas" },
      note: { t: opts.length ? opts.join(" · ") : "Normal" },
      install: { t: "Versión " + C.VERSION }
    };
  }
  function renderSettingsNav() {
    if (!$("dlgSettings").open) { return; }
    var st = settingsStates();
    each($("setNav").querySelectorAll("[data-set-tab]"), function (b) {
      var s = st[b.dataset.setTab] || { t: "" };
      b.querySelector("[data-set-state]").textContent = s.t;
      b.classList.toggle("warn", !!s.warn);
      b.title = s.t;
    });
    /* el Tel. SOA que falta, marcado en la fila del agente */
    each($("teamRows").querySelectorAll('[data-col="telSoa"]'), function (i) {
      var t = settings.team[+i.dataset.team];
      i.classList.toggle("need", !!(t && t.npn && !t.telSoa));
    });
  }
  var settingsNavTimer = 0;
  function queueSettingsNav() {
    clearTimeout(settingsNavTimer);
    settingsNavTimer = setTimeout(renderSettingsNav, 0);
  }

  function openSettings() {
    fillSettings();
    showSettingsTab(settingsTab);
    $("dlgSettings").showModal();
    renderSettingsNav();
  }
  /* un teléfono por agencia: el SMS usa el de la agencia que lo firma, que
     puede ser la del agente del NPN y no la elegida arriba */
  function renderOfficeTels() {
    $("officeTels").innerHTML = C.OFFICES.map(function (o) {
      return '<label class="mini"><span>Teléfono de ' + U.escapeHtml(o) + '</span><input type="text" data-office-tel="' + U.escapeHtml(o) +
        '" value="' + U.escapeHtml(settings.telefonos[o] || "") + '" placeholder="(305) 555-0100" inputmode="tel"></label>';
    }).join("");
  }

  function fillSettings() {
    renderTeam();
    var seg = $("officeSeg");
    fillSeg(seg, C.OFFICES.map(function (o) { return { v: o, l: o }; }));
    syncSeg(seg, settings.oficina);
    renderOfficeTels();
    $("optRojo").checked = settings.botonRojo;
    $("optAcentos").checked = settings.sinAcentos;
    renderSignTemplates();
    renderSignCodes();
    $("installHelp").textContent = installHelp();
    $("versionTag").textContent = "Versión " + C.VERSION;
    renderSettingsNav();
  }

  /* Otra ventana de la herramienta (abierta dos veces, o una vieja que
     quedó abierta al actualizar) guardó ajustes: esta los toma, para no
     volver a escribir encima los suyos, que ya son viejos. */
  function syncSettingsFrom(e) {
    if (e.key !== STORE || e.storageArea !== localStorage) { return; }
    settings = loadSettings();
    applyTheme(); renderOffice(); renderAuthor();
    if ($("dlgSettings").open) { fillSettings(); }
    defaultPeople(); syncInputs(); refresh();
    if (currentView === "tasks") { renderTasks(); }
  }

  function applyTheme() {
    if (settings.theme) { document.documentElement.setAttribute("data-theme", settings.theme); }
    else { document.documentElement.removeAttribute("data-theme"); }
  }

  /* ---------------------------------------------------------- instalación */

  var deferredInstall = null;

  function setupInstall() {
    window.addEventListener("beforeinstallprompt", function (e) {
      e.preventDefault();
      deferredInstall = e;
      $("btnInstall").hidden = false;
    });
    window.addEventListener("appinstalled", function () {
      deferredInstall = null;
      $("btnInstall").hidden = true;
      toast("Instalada. Búscala en el menú de inicio y fíjala a la barra de tareas.");
    });
    $("btnInstall").addEventListener("click", function () {
      if (!deferredInstall) { return; }
      deferredInstall.prompt();
      deferredInstall = null;
      $("btnInstall").hidden = true;
    });

    /* Copia local para que abra sin internet (solo cuando está publicada). */
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      var hadController = !!navigator.serviceWorker.controller;
      navigator.serviceWorker.register("sw.js").catch(function () { /* sin copia local: sigue funcionando en línea */ });
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        if (hadController) { $("updateBar").hidden = false; }
        hadController = true;
      });
    }
    $("btnReload").addEventListener("click", function () { location.reload(); });
    $("btnUpdateClose").addEventListener("click", function () { $("updateBar").hidden = true; });
    /* instalada (abierta como archivo): el botón Actualizar abre el enlace
       que registró el instalador y Windows corre el actualizador */
    if (location.protocol === "file:") {
      $("btnUpdateApp").hidden = false;
      $("btnUpdateApp").addEventListener("click", function () {
        toast("Buscando la versión nueva… Si el navegador pregunta, elige Abrir. Un cuadro de Windows te avisa cuando termine.");
      });
    }
    /* abierta sin su ícono: otro perfil del navegador, sin los ajustes */
    if (U.launchCheck(location) === "otro") { $("profileBar").hidden = false; }
    $("profileExport").addEventListener("click", function () { $("teamExport").click(); });
    checkForUpdate();
    loadHelper();
  }

  /* Instalada con el paquete de Windows (abierta como archivo): pregunta a
     GitHub el número de la última versión y, si hay una más nueva, avisa que
     se use el acceso directo «Actualizar». La petición no lleva datos de
     clientes ni de quien la usa, y la política de seguridad de la página solo
     deja salir esta. Sin internet no pasa nada. */
  function checkForUpdate() {
    if (location.protocol !== "file:" || !window.fetch) { return; }
    fetch(C.UPDATE_URL, { cache: "no-store", credentials: "omit", referrerPolicy: "no-referrer" })
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (pkg) {
        var v = pkg && typeof pkg.version === "string" ? pkg.version : "";
        if (!U.newerVersion(v, C.VERSION)) { return; }
        $("updateText").textContent = "Hay una versión nueva (" + v + "). Pulsa «Actualizar» arriba; cuando termine, cierra la herramienta y vuelve a abrirla.";
        $("btnUpdateApp").classList.add("has-update");
        $("btnUpdateText").textContent = "Actualizar a " + v;
        $("btnReload").hidden = true;
        $("btnUpdateClose").hidden = false;
        $("updateBar").hidden = false;
      })
      .catch(function () { /* sin internet o GitHub no responde: se sigue igual */ });
  }

  /* -------------------------------------------------------------- eventos */

  function normalize(F, ctl) {
    var raw = ctl.value, out = raw, bad = false;
    if (!U.collapse(raw)) { out = ""; }
    else if (F.type === "money") { out = U.parseMoney(raw); bad = !out; }
    else if (F.type === "date") { out = U.parseDate(raw); bad = !out; }
    else if (F.type === "int") { out = raw.replace(/[^\d]/g, ""); }
    else if (F.upper && F.type !== "area") { out = U.collapse(raw).toUpperCase(); }
    else if (F.type !== "area") { out = U.collapse(raw); }
    ctl.closest(".fld").classList.toggle("bad", bad);
    if (!bad) { ctl.value = out; S.f[key(F)] = out; }
  }

  function touched(k) {
    delete S.auto[k]; delete S.rank[k];
    S.chosen[k] = true;
    S.dirty = true;
  }

  function bind() {
    var form = $("form");

    form.addEventListener("input", function (e) {
      var t = e.target;
      if (t.dataset.net) {
        S.f.net[t.dataset.net] = t.checked; S.dirty = true;
        if (t.dataset.net === "eligibility") { renderDocs(); }
        refresh(); return;
      }
      if (t.dataset.list) {
        /* los selectores y casillas de las listas se aplican al momento;
           el texto, al salir del campo */
        listInput(t, t.tagName === "SELECT" || t.type === "checkbox");
        return;
      }
      var k = (t.id || "").replace(/^f_/, "");
      var F = FIELD[k];
      if (!F || F.type === "slot") { return; }
      S.f[key(F)] = F.type === "check" ? t.checked : t.value;
      touched(key(F));
      if (k === "talker" || k === "colaborador") { S.f.prefijo = ""; }
      if (key(F) === "companiaSel" || k === "bcbsEstado") { chooseCarrier(); }
      if (k === "nombres" || k === "apellidos") { updatePeopleSummary(); }
      if (k === "nombres" || k === "apellidos" || k === "companiaC" || k === "compania") { syncInputsLight(); }
      refresh();
    });

    form.addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset.list && t.tagName === "INPUT" && t.type !== "checkbox") { listInput(t, true); return; }
      var k = (t.id || "").replace(/^f_/, "");
      var F = FIELD[k];
      if (!F || F.type === "check" || F.type === "select" || F.type === "slot") { return; }
      normalize(F, t);
      refresh();
    });

    form.addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) { return; }
      if (b.dataset.act) { listAction(b); return; }
      var seg = b.closest("[data-seg]");
      if (seg) {
        var F = FIELD[seg.dataset.seg], k = key(F);
        S.f[k] = (F.clearable && S.f[k] === b.dataset.v) ? "" : b.dataset.v;
        touched(k);
        if (k === "gestion" && S.outcome === "cancelada") { S.chosen.gestionCancel = true; }
        syncSeg(seg, S.f[k]);
        /* el mismo dato puede tener dos controles (p. ej. en Cancelación) */
        each($("form").querySelectorAll("[data-seg]"), function (o) { var G = FIELD[o.dataset.seg]; if (o !== seg && key(G) === k) { syncSeg(o, S.f[k]); } });
        /* CANCELLED o TERMINATED cambia el documento del Network */
        if (k === "tipoCancel") { renderNetwork(); }
        refresh();
        return;
      }
      if (b.dataset.saveFile) { saveToNetwork([b.dataset.saveFile], b); return; }
      if (b.id === "netSaveAll") { saveToNetwork(savableKeys(), b); return; }
      if (b.dataset.copyFile) {
        var k2 = b.dataset.copyFile;
        copyText($("netGrid").querySelector('[data-file-for="' + k2 + '"]').textContent, function () { flashButton(b); });
        S.f.net[k2] = true;
        $("netGrid").querySelector('[data-net="' + k2 + '"]').checked = true;
        S.dirty = true;
        refresh();
        return;
      }
      if (b.dataset.quick) {
        var Fq = FIELD[b.dataset.quick];
        S.f[Fq.k] = Fq.quick[+b.dataset.i].fn();
        $("f_" + Fq.k).value = S.f[Fq.k];
        $("f_" + Fq.k).closest(".fld").classList.remove("bad");
        touched(Fq.k);
        refresh();
      }
    });

    form.addEventListener("submit", function (e) { e.preventDefault(); });

    $("lineSeg").addEventListener("click", function (e) {
      var b = e.target.closest("[data-line]");
      if (b) { setLine(b.dataset.line); }
    });
    $("outcomes").addEventListener("click", function (e) {
      var b = e.target.closest("[data-outcome]");
      if (b) { setOutcome(b.dataset.outcome); }
    });

    /* carril de secciones */
    $("rail").addEventListener("click", function (e) {
      var b = e.target.closest("[data-target]");
      if (!b) { return; }
      var sec = $(b.dataset.target);
      if (sec.dataset.group) { openSection(sec.dataset.group, false, true); }
      sec.scrollIntoView({ behavior: "smooth", block: "start" });
    });
    /* barra del formulario: revisar uno a uno y abrir o cerrar todo */
    $("btnOpenAll").addEventListener("click", toggleAll);
    /* el botón no se lleva el foco: confirma el campo donde está el cursor */
    $("btnReviewStep").addEventListener("mousedown", function (e) { e.preventDefault(); });
    $("btnReviewStep").addEventListener("click", reviewStep);
    $("form").addEventListener("focusin", function (e) { lastUnit = e.target.closest(UNIT_SEL) || lastUnit; markRail(); });
    document.addEventListener("keydown", segArrows);
    document.addEventListener("keydown", function (e) {
      if (e.altKey && !e.ctrlKey && !e.metaKey && e.key === "Enter" && currentView === "nota" && !document.querySelector("dialog[open]")) {
        e.preventDefault();
        reviewStep();
      }
    });
    /* pestañas de salida: clic, y flechas para moverse entre ellas */
    $("outTabs").addEventListener("click", function (e) {
      var b = e.target.closest("[data-out-tab]");
      if (b) { showTab(b.dataset.outTab); }
    });
    $("outTabs").addEventListener("keydown", function (e) {
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") { return; }
      var keys = Array.prototype.map.call(this.querySelectorAll("[data-out-tab]"), function (b) { return b.dataset.outTab; });
      var i = keys.indexOf(outTab) + (e.key === "ArrowRight" ? 1 : -1);
      e.preventDefault();
      showTab(keys[(i + keys.length) % keys.length], true);
    });
    /* abrir o cerrar una sección con su cabecera */
    $("form").addEventListener("click", function (e) {
      var b = e.target.closest("[data-toggle]");
      if (b) { toggleSection(b.dataset.toggle); }
    });
    var ticking = false;
    window.addEventListener("scroll", function () {
      if (ticking || currentView !== "nota") { return; }
      ticking = true;
      window.requestAnimationFrame(function () { ticking = false; markRail(); });
    }, { passive: true });

    /* una salida que se midió sin su ancho real (al pasar de la pantalla de
       inicio al formulario) queda altísima: se vuelve a ajustar cuando cambia
       su ancho */
    if ("ResizeObserver" in window) {
      var widths = new WeakMap();
      var refit = new ResizeObserver(function (entries) {
        entries.forEach(function (en) {
          var w = Math.round(en.contentRect.width);
          if (w && widths.get(en.target) !== w) { widths.set(en.target, w); fitHeight(en.target); }
        });
      });
      Object.keys(OUT).forEach(function (key) { refit.observe($(OUT[key])); });
      /* el SMS y el email del enlace de firma están en la misma columna */
      refit.observe($("signSms")); refit.observe($("signEmail"));
    }
    /* salidas editables */
    Object.keys(OUT).forEach(function (key) {
      $(OUT[key]).addEventListener("input", function () {
        /* el task y el reporte son de una sola línea aunque se muestren en dos
           (el reporte con grupos de cobertura lleva una línea por grupo) */
        var oneLine = key === "task" || key === "emailSubject" || key === "emailCs" || (key === "report" && !/\n/.test(generated.report));
        if (oneLine && /\n/.test(this.value)) { this.value = this.value.replace(/\s*\n\s*/g, " "); }
        S.edited[key] = this.value !== generated[key];
        refresh();
      });
      $(key + "Regen").addEventListener("click", function () { S.edited[key] = false; refresh(); });
    });
    $("copyNote").addEventListener("click", function () { copyOut("note", this); });
    $("copyTask").addEventListener("click", function () { copyOut("task", this); });
    $("copyReport").addEventListener("click", function () { copyOut("report", this); });
    $("copySms").addEventListener("click", function () { copyOut("sms", this); });
    $("copyEmail1").addEventListener("click", function () { copyOut("email1", this); });
    $("copyEmail2").addEventListener("click", function () { copyOut("email2", this); });
    $("copyEmailSubject").addEventListener("click", function () { copyOut("emailSubject", this); });
    $("copyEmailKeep").addEventListener("click", function () { copyOut("emailKeep", this); });
    $("copyEmailCs").addEventListener("click", function () { copyOut("emailCs", this); });
    each(document.querySelectorAll("[data-lang-seg]"), function (seg) {
      fillSeg(seg, [{ v: "es", l: "Español" }, { v: "en", l: "English" }]);
      seg.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-v]");
        if (!b || S.f.idioma === b.dataset.v) { return; }
        S.f.idioma = b.dataset.v;
        S.edited.sms = false; S.edited.email1 = false; S.edited.email2 = false;
        S.edited.emailSubject = false; S.edited.emailKeep = false; S.edited.emailCs = false;
        refresh();
      });
    });
    /* copiar siguiente, ventana flotante y abrir en el teléfono o el correo */
    $("copyNext").addEventListener("click", function () { copyNext(this); });
    $("btnFloat").hidden = !("documentPictureInPicture" in window);
    $("btnFloat").addEventListener("click", openFloat);
    $("smsOpen").addEventListener("click", function () { this.href = N.smsLink(S.f.clienteTel, $("sms").value); });
    $("emailOpen").addEventListener("click", function () {
      var body = $("email1").value + ($("emailPart2").hidden ? "" : "\n\n" + $("email2").value);
      this.href = N.mailtoLink(S.f.clienteEmail, body);
    });
    $("dock").addEventListener("click", function (e) {
      var b = e.target.closest("[data-copy]");
      if (b) { copyOut(b.dataset.copy, b); }
    });

    /* Consent y SOA para firmar */
    $("signDownload").addEventListener("click", function () { downloadSign(this); });
    $("signSend").addEventListener("click", function () { sendForSignature(this); });
    $("firmasList").addEventListener("click", onFirmasClick);
    $("firmasRefresh").addEventListener("click", function () { checkHelper(); });
    $("firmasFilter").addEventListener("click", function (e) {
      var b = e.target.closest("[data-filter]");
      if (!b) { return; }
      helper.filter = b.dataset.filter;
      renderFirmas();
    });
    $("firmasMore").addEventListener("click", function () {
      helper.limit = FM.nextHistoryLimit(helper.limit);
      checkHelper();
    });
    $("sheetPrint").addEventListener("click", printSheet);
    $("sheetSave").addEventListener("click", saveSheet);
    window.addEventListener("resize", fitSheet);
    $("signShow").addEventListener("click", function () { showTab("sign", true); });
    [["copySignCliq", "signCliq"], ["copySignSms", "signSms"], ["copySignEmail", "signEmail"]].forEach(function (p) {
      $(p[0]).addEventListener("click", function () {
        var btn = this, text = $(p[1]).value;
        if (text.trim()) { copyText(text, function () { flashButton(btn); }); }
      });
    });
    $("signSmsOpen").addEventListener("click", function () {
      this.href = N.smsLink(signKind === "soa" ? signValues(data(), "soa").beneficiaryPhone : S.f.clienteTel, $("signSms").value);
    });
    $("signEmailOpen").addEventListener("click", function () { this.href = N.mailtoLink(S.f.clienteEmail, $("signEmail").value); });
    document.addEventListener("keydown", function (e) {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === "Enter" && currentView === "nota") { e.preventDefault(); copyNext($("copyNext")); return; }
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter" && currentView === "nota") { e.preventDefault(); showTab("note"); copyOut("note", $("copyNote")); }
    });

    /* opciones del task y del reporte */
    $("taskId").addEventListener("change", function () { S.f.taskId = this.value; S.edited.task = false; refresh(); });
    $("taskOwner").addEventListener("change", function () { S.f.taskOwner = this.value; S.edited.task = false; refresh(); });
    /* etiquetas al final: se pueden elegir varias (CRONIC URGENT) */
    C.OBS_TAGS.forEach(function (v) {
      var b = el("button", null, v);
      b.type = "button"; b.dataset.v = v; b.setAttribute("aria-pressed", "false");
      $("obsTags").appendChild(b);
    });
    $("obsTags").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-v]");
      if (!b) { return; }
      var list = (S.f.obsTags || []).slice(), i = list.indexOf(b.dataset.v);
      if (i >= 0) { list.splice(i, 1); } else { list.push(b.dataset.v); }
      S.f.obsTags = list; S.edited.task = false;
      refresh();
    });
    $("taxYear").addEventListener("input", function () { S.f.taxYear = this.value.replace(/[^\d]/g, ""); refresh(); });
    $("review").addEventListener("change", function () { S.f.review = this.checked; refresh(); });
    $("prefix").addEventListener("change", function () { S.f.prefijo = this.checked ? "si" : "no"; S.edited.report = false; refresh(); });

    $("btnReviewed").addEventListener("click", function () {
      Object.keys(S.auto).forEach(function (k) { if (S.auto[k] === true) { delete S.auto[k]; } });
      /* y lo leído en las otras pólizas de Suplementario */
      if (S.line === "supp") {
        Object.keys(S.pol.otras).forEach(function (pid) {
          var a = S.pol.otras[pid].auto;
          Object.keys(a).forEach(function (k) { if (a[k] === true) { delete a[k]; } });
        });
      }
      confirmReviewed("");
    });

    /* pólizas de Suplementario: ver otra, agregar una o quitar una sin documentos */
    $("polBar").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) { return; }
      if (b.dataset.pol != null) {
        swapPolicy(+b.dataset.pol, true);
        var on = $("polBar").querySelector('[data-pol="' + S.pol.cur + '"]');
        if (on) { on.focus(); }
        return;
      }
      if (b.dataset.polDel != null) {
        var pid = +b.dataset.polDel, label = polLabel(pid);
        if (policyHasValues(pid) && !window.confirm("La póliza «" + label + "» tiene datos escritos. ¿Quitarla?")) { return; }
        var visible = pid === S.pol.cur;
        deletePolicy(pid);
        retryWhichPolicy();
        S.dirty = true;
        if (visible) { policyShown(); } else { renderFiles(); renderNetwork(); syncInputs(); refresh(); }
        toast("Se quitó la póliza " + label + ".");
      }
    });
    $("btnOtraPoliza").addEventListener("click", function () {
      swapPolicy(createPolicy(), true);
      S.dirty = true;
      toast("Póliza nueva: llénala o suelta su aplicación.");
    });

    /* nueva nota */
    $("btnNew").addEventListener("click", function () {
      if (hasClientData() && S.dirty && !window.confirm("La nota actual no se ha copiado. ¿Empezar una nueva?")) { return; }
      var antes = S.files, leyendo = antes.some(function (f) { return f.status === "reading"; });
      S.f = freshFields(); S.auto = {}; S.rank = {}; S.base = {}; S.files = []; S.stash = {}; S.pol = freshPol(); S.horaFrom = ""; S.chosen = {}; S.outcomeBase = null; S.lineBase = "";
      $("taskId").dataset.line = "";
      S.edited = freshEdited(); S.dirty = false;
      S.outcome = L().outcomes[0].id;
      afterOutcomeChange(); defaultPeople();
      each(form.querySelectorAll(".bad"), function (x) { x.classList.remove("bad"); });
      autoOpenNext = true;
      renderFiles(); renderPicker(); syncInputs(); refresh();
      showStart(true);
      if (leyendo) { avisoCancelada(antes); }
    });

    /* pantalla de inicio: la línea elegida o los documentos abren la nota */
    $("startLines").addEventListener("click", function (e) {
      var b = e.target.closest("[data-start-line]");
      if (!b) { return; }
      setLine(b.dataset.startLine);
      showStart(false);
    });
    $("startBrowse").addEventListener("click", function () { $("fileInput").click(); });
    $("startPaste").addEventListener("click", function () { openPaste(); });

    /* archivos */
    var input = $("fileInput"), depth = 0, veil = $("dropveil");
    $("btnBrowse").addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function () { handleFiles(this.files); this.value = ""; });
    function isFiles(e) { return e.dataTransfer && Array.prototype.indexOf.call(e.dataTransfer.types || [], "Files") >= 0; }
    window.addEventListener("dragenter", function (e) { if (isFiles(e)) { depth++; veil.hidden = false; } });
    window.addEventListener("dragleave", function (e) { if (isFiles(e)) { depth = Math.max(0, depth - 1); if (!depth) { veil.hidden = true; } } });
    /* soltar en cualquier parte cuenta; así el navegador no abre el PDF */
    window.addEventListener("dragover", function (e) { if (isFiles(e)) { e.preventDefault(); } });
    window.addEventListener("drop", function (e) {
      if (!isFiles(e)) { return; }
      e.preventDefault(); depth = 0; veil.hidden = true;
      /* el archivo con permiso para guardar (para el reporte del día): se
         pide ahora, mientras dura el evento */
      var handles = Array.prototype.map.call(e.dataTransfer.items || [], function (it) {
        return it.kind === "file" && it.getAsFileSystemHandle ? it.getAsFileSystemHandle().catch(function () { return null; }) : null;
      });
      handleFiles(e.dataTransfer.files, handles);
    });
    /* una captura pegada con Ctrl + V en la vista de la nota se lee con OCR */
    document.addEventListener("paste", function (e) {
      if (currentView !== "nota" || !e.clipboardData || $("dlgPaste").open) { return; }
      /* Excel y otras apps copian el texto junto con una imagen: en un campo
         se pega el texto, como siempre */
      var t = e.target, editable = t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));
      if (editable && Array.prototype.indexOf.call(e.clipboardData.types || [], "text/plain") >= 0) { return; }
      var imgs = Array.prototype.filter.call(e.clipboardData.files || [], function (f) { return /^image\//i.test(f.type); });
      /* algunas herramientas de captura dejan la imagen solo como elemento
         del portapapeles, sin la lista de archivos */
      if (!imgs.length) {
        imgs = Array.prototype.filter.call(e.clipboardData.items || [], function (it) { return it.kind === "file" && /^image\//i.test(it.type); })
          .map(function (it) { return it.getAsFile(); }).filter(Boolean);
      }
      if (!imgs.length) { return; }
      e.preventDefault();
      handleFiles(imgs.map(function (f, i) {
        var ext = (f.type.split("/")[1] || "png").replace("jpeg", "jpg");
        var name = "Captura pegada" + (imgs.length > 1 ? " " + (i + 1) : "") + "." + ext;
        try { return new File([f], name, { type: f.type }); } catch (err) { return f; }
      }));
    });
    $("files").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) { return; }
      if (b.dataset.remove != null) {
        var gone = S.files[+b.dataset.remove];
        var gonePid = gone.pid;
        removeFile(gone);
        /* la póliza que quedó vacía y sin documentos sobra */
        dropBlankPolicies(gonePid);
        afterFilesChanged();
        /* el de otro cliente no pasó a ser el caso: se dice qué hacer si sí lo es */
        var otros = U.collapse(S.f.nombres) && U.collapse(S.f.apellidos) ? [] :
          S.files.filter(function (x) { return x.held && x.held.some(N.isOtherClient); });
        toast("Se quitó " + gone.name + " y lo que había llenado." + (otros.length === 1
          ? " " + otros[0].name + " sigue apartado por ser de otro cliente: si es el del caso, pulsa «Usar igual»."
          : otros.length ? " " + otros.length + " documentos siguen apartados por ser de otro cliente: si uno es el del caso, pulsa «Usar igual»." : ""), otros.length ? 7000 : 0);
      }
      if (b.dataset.force != null) {
        var f = S.files[+b.dataset.force];
        f.force = true; useFile(f);
        afterFilesChanged();
        toast(f.applied ? "Se usó " + f.name + ": " + f.applied + (f.applied === 1 ? " dato" : " datos") + ". Revísalos." : "El documento no trajo datos nuevos.");
      }
      /* otra póliza del cliente: empieza una nueva con este documento */
      if (b.dataset.otra != null) {
        var fo = S.files[+b.dataset.otra];
        fo.pid = "new"; fo.pidBy = "agent";
        useFile(fo);
        afterFilesChanged();
        toast(fo.held ? fo.name + " sigue apartado: " + fo.held.join("; ") + "."
          : "Se usó " + fo.name + " como otra póliza" + (fo.applied ? ": " + fo.applied + (fo.applied === 1 ? " dato" : " datos") + ". Revísalos." : "."));
      }
      if (b.dataset.view != null) { openPaste(S.files[+b.dataset.view]); }
    });
    /* el agente dice de qué póliza es un documento: se vuelven a usar todos */
    $("files").addEventListener("change", function (e) {
      var t = e.target;
      if (t.dataset.polFor == null || !t.value) { return; }
      var f = S.files[+t.dataset.polFor];
      if (!f) { return; }
      var antes = f.pid;
      f.pid = t.value === "new" ? "new" : +t.value; f.pidBy = "agent";
      redoDocs(null);
      /* la póliza que se quedó sin su único documento sobra, aunque se vea */
      dropBlankPolicies(antes);
      afterFilesChanged();
    });

    /* pegar texto */
    $("btnPaste").addEventListener("click", function () { openPaste(null); });
    $("pasteGo").addEventListener("click", function () {
      var text = $("pasteText").value;
      if (text.replace(/\s/g, "").length < 40) { toast("Pega primero el texto del documento."); return; }
      if (starting) { showStart(false); }
      /* sigue siendo el mismo archivo: se guarda en el Network */
      var entry = N.rereadEntry(pasteSource);
      if (!entry.lineFor && !entry.dropLine) { entry.dropLine = S.line; }
      /* el texto pegado reemplaza al archivo: primero se deshace lo que llenó.
         Volver a leer no libera a un apartado (sin el documento, el de otro
         cliente pasaría a ser el del caso): para eso están «Usar igual» y ✕ */
      quietos = pasteSource ? S.files.filter(function (f) { return f !== pasteSource && f.held; }) : [];
      try {
        if (pasteSource) { removeFile(pasteSource); }
        stampHora();
        S.files.push(entry);
        finishFile(entry, text);
      } catch (err) {
        /* no se queda como si se siguiera leyendo */
        if (entry.status === "reading") { entry.status = "error"; renderFiles(); }
        throw err;
      } finally { quietos = []; }
      $("dlgPaste").close();
      S.dirty = true;
      autoOpenNext = "docs";
      renderPicker(); syncInputs(); refresh();
      toast(entry.applied ? "Se llenaron " + entry.applied + " campos. Revísalos antes de copiar." : "No se encontraron datos en el texto.");
    });

    /* ajustes */
    $("autor").addEventListener("change", function () {
      if (this.value === "__edit") { renderAuthor(); openSettings(); return; }
      settings.autor = this.value; saveSettings();
      defaultPeople(); syncInputs(); refresh();
      if (starting) { renderStart(); }
      if (currentView === "tasks") { renderTasks(); }
    });
    $("btnSettings").addEventListener("click", openSettings);
    $("setNav").addEventListener("click", function (e) {
      var b = e.target.closest("[data-set-tab]");
      if (b) { showSettingsTab(b.dataset.setTab); }
    });
    $("setNav").addEventListener("keydown", function (e) {
      var keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      var tabs = Array.prototype.map.call($("setNav").querySelectorAll("[data-set-tab]"), function (b) { return b.dataset.setTab; });
      var i = tabs.indexOf(settingsTab), n;
      if (keys[e.key]) { n = (i + keys[e.key] + tabs.length) % tabs.length; }
      else if (e.key === "Home") { n = 0; }
      else if (e.key === "End") { n = tabs.length - 1; }
      else { return; }
      e.preventDefault();
      showSettingsTab(tabs[n], true);
    });
    ["input", "change", "click"].forEach(function (t) { $("dlgSettings").addEventListener(t, queueSettingsNav); });
    $("btnTheme").addEventListener("click", function () {
      var dark = settings.theme ? settings.theme === "dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
      settings.theme = dark ? "light" : "dark";
      saveSettings(); applyTheme();
    });
    $("officeSeg").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) { return; }
      setOffice(b.dataset.v);
    });
    $("oficinaTop").addEventListener("change", function () { setOffice(this.value); });
    $("officeTels").addEventListener("input", function (e) {
      var o = e.target.dataset.officeTel;
      if (!o) { return; }
      settings.telefonos[o] = U.collapse(e.target.value);
      saveSettings(); refresh();
    });
    $("signCodeRows").addEventListener("input", function (e) {
      var o = e.target.dataset.signCode;
      if (!o) { return; }
      settings.signCodes[o] = U.collapse(e.target.value);
      saveSettings();
      /* se revisa con el servidor al terminar de escribir, no en cada tecla */
      clearTimeout(signCodeTimer);
      signCodeTimer = setTimeout(checkHelper, 800);
    });
    $("signTplRows").addEventListener("input", function (e) {
      var k = e.target.dataset.signTpl;
      if (!k) { return; }
      settings.signTemplates[k] = U.collapse(e.target.value);
      saveSettings(); refresh();
    });
    $("teamRows").addEventListener("input", function (e) {
      var t = e.target;
      if (t.dataset.team == null) { return; }
      var row = settings.team[+t.dataset.team], col = t.dataset.col;
      var was = row.name;
      row[col] = (col === "ini" || col === "agentIni") ? t.value.toUpperCase().replace(/[^A-Z]/g, "") : U.collapse(t.value);
      if (col === "agentIni" && !row.agentIni) { delete row.agentIni; }
      if (col === "oficina" && !row.oficina) { delete row.oficina; }
      if (col === "name" && settings.autor && U.collapse(settings.autor).toLowerCase() === U.collapse(was).toLowerCase()) { settings.autor = row.name; }
      saveSettings();
    });
    $("teamRows").addEventListener("click", function (e) {
      var b = e.target.closest("[data-team-remove]");
      if (!b) { return; }
      settings.team.splice(+b.dataset.teamRemove, 1);
      saveSettings(); renderTeam();
    });
    $("teamAdd").addEventListener("click", function () {
      settings.team.push({ name: "", ini: "", npn: "" });
      renderTeam();
      var rows = $("teamRows").querySelectorAll(".team-row");
      rows[rows.length - 1].querySelector("input").focus();
    });
    /* El equipo no viene en el código (es público): se importa del archivo que
       comparte la oficina y se puede exportar para pasárselo a otra persona. */
    $("teamImport").addEventListener("click", function () { $("teamFile").click(); });
    $("teamFile").addEventListener("change", function () {
      var file = this.files && this.files[0], input = this;
      if (!file) { return; }
      file.text().then(function (text) {
        input.value = "";
        var r = U.parseTeam(text);
        if (r.error) { toast(r.error); return; }
        var current = settings.team.filter(function (t) { return t.name; });
        if (current.length && !window.confirm("¿Reemplazar el equipo de este navegador por el del archivo (" + r.team.length + " personas)?")) { return; }
        settings.team = r.team;
        /* las plantillas del archivo reemplazan los mismos formularios; las
           que el archivo no trae se quedan como estaban */
        var tpls = Object.keys(r.signTemplates).filter(function (k) { return FM.TEMPLATES[k]; });
        tpls.forEach(function (k) { settings.signTemplates[k] = r.signTemplates[k]; });
        /* igual los códigos de firma de las oficinas */
        var codes = C.OFFICES.filter(function (o) { return r.signCodes[o]; });
        codes.forEach(function (o) { settings.signCodes[o] = r.signCodes[o]; });
        saveSettings(); renderTeam(); renderSignTemplates(); renderSignCodes(); refresh(); checkHelper();
        var extra = [];
        if (tpls.length) { extra.push(tpls.length + (tpls.length === 1 ? " plantilla" : " plantillas") + " de firma"); }
        if (codes.length) { extra.push(codes.length === 1 ? "el código de firma" : "los códigos de firma"); }
        toast("Equipo importado: " + r.team.length + (r.team.length === 1 ? " persona" : " personas") +
          (extra.length ? (extra.length === 1 ? " y " : ", ") + extra.join(" y ") + "." : "."));
      }, function () { input.value = ""; toast("No se pudo leer el archivo."); });
    });
    $("teamExport").addEventListener("click", function () {
      if (!settings.team.some(function (t) { return t.name; })) { toast("No hay nadie en el equipo para exportar."); return; }
      var a = el("a");
      a.href = URL.createObjectURL(new Blob([U.teamFile(settings.team, {}, formTemplateIds(), formSignCodes())], { type: "application/json" }));
      a.download = "QAgency-Equipo.json";
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      toast("Archivo del equipo listo: QAgency-Equipo.json. Compártelo solo dentro de la oficina.");
    });
    ["optRojo", "optAcentos"].forEach(function (id) {
      $(id).addEventListener("change", function () {
        settings.botonRojo = $("optRojo").checked;
        settings.sinAcentos = $("optAcentos").checked;
        saveSettings();
      });
    });
    $("dlgSettings").addEventListener("close", function () {
      settings.team = settings.team.filter(function (t) { return t.name; });
      settings.team.forEach(function (t) { if (!t.ini) { t.ini = U.initials(t.name); } });
      saveSettings();
      renderAuthor(); defaultPeople(); syncInputs(); refresh();
      if (currentView === "tasks") { renderTasks(); }
    });

    /* cambio de herramienta al instante, sin esperar al evento de la dirección */
    document.querySelector(".views").addEventListener("click", function (e) {
      var a = e.target.closest("a[data-view]");
      if (!a) { return; }
      e.preventDefault();
      setView(a.dataset.view);
      try { history.replaceState(null, "", "#" + a.dataset.view); } catch (err) { location.hash = a.dataset.view; }
    });
    window.addEventListener("hashchange", function () { setView(viewFromHash()); });
    window.addEventListener("storage", syncSettingsFrom);
    window.addEventListener("beforeunload", function (e) {
      if (hasClientData() && S.dirty) { e.preventDefault(); e.returnValue = ""; }
    });
  }

  var pasteSource = null;
  function openPaste(source) {
    pasteSource = source;
    $("pasteTitle").textContent = source ? "Texto leído de " + source.name : "Pegar texto";
    $("pasteHelp").textContent = source
      ? "Esto es lo que se pudo leer del documento. Puedes corregirlo y volver a leerlo."
      : "Si un PDF no se deja leer, abre el documento, selecciona todo, copia y pega el texto aquí.";
    $("pasteText").value = source ? source.text : "";
    $("pasteGo").textContent = source ? "Volver a leer" : "Leer el texto";
    $("dlgPaste").showModal();
  }

  /* --------------------------------------------------------------- inicio */

  function init() {
    applyTheme();
    saveSettings();
    renderForm();
    renderAuthor();
    afterOutcomeChange();
    defaultPeople();
    renderPicker();
    syncInputs();
    bind();
    bindTasks();
    setupInstall();
    loadNetDirs();
    wireAttach();
    wireRename();
    loadSobDir();
    wireReport();
    restoreReport();
    $("netDirBox").addEventListener("click", function (e) {
      var b = e.target.closest("button");
      if (!b) { return; }
      if (b.dataset.netDirPick) {
        pickNetDir(b.dataset.netDirPick).catch(function (err) { if (!err || err.name !== "AbortError") { toast("No se pudo usar esa carpeta."); } });
      }
      if (b.dataset.netDirClear) { clearNetDir(b.dataset.netDirClear); }
    });
    refresh();
    setView(viewFromHash());
    showStart(true);
  }

  init();
})();
