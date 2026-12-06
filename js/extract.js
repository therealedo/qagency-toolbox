/* Q Agency Toolbox — lectura de documentos.
   Recibe el texto de un PDF (o texto pegado), decide qué documento es y saca
   los datos que sirven para la nota. Regla general: es preferible dejar un
   campo vacío que llenarlo con algo dudoso, así que todo valor pasa por un
   validador antes de aceptarse. Nada de esto sale del navegador. */
(function (root) {
  "use strict";

  var C = (root.QA && root.QA.config) || require("./config.js");
  var U = (root.QA && root.QA.util) || require("./util.js");

  /* Tipos de documento: a qué línea pertenecen y qué casilla de
     "Documentos en Network" marcan. */
  var TYPES = {
    mc_soa: { label: "SOA", line: "mc", net: "soa" },
    mc_app: { label: "Aplicación de Medicare", line: "mc", net: "appsummary" },
    oc_elig: { label: "Eligibility Letter", line: "oc", net: "eligibility" },
    oc_plans: { label: "My Plans & Programs", line: "oc", net: "plans" },
    oc_app: { label: "App Summary", line: "oc", net: "appsummary" },
    oc_docs: { label: "Docs Submitted", line: "oc", net: "docsub" },
    oc_quote: { label: "Cotización de HealthSherpa", line: "oc", net: "" },
    pay: { label: "Comprobante de pago", line: "", net: "payment" },
    supp_app: { label: "Aplicación suplementaria", line: "supp", net: "appsummary" },
    supp_card: { label: "ID card", line: "supp", net: "card" },
    consent: { label: "Consent", line: "", net: "consent" },
    unknown: { label: "Documento", line: "", net: "" }
  };

  var MBI_RE = /\b([1-9][AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d)[-\s]?([AC-HJKMNP-RT-Y][AC-HJKMNP-RT-Y0-9]\d)[-\s]?([AC-HJKMNP-RT-Y]{2}\d{2})\b/;
  var HIOS_RE = /\b(\d{5}[A-Z]{2}\d{7})(?:-?(\d{2}))?\b/;
  var CONTRACT_RE = /\b([HRS]\d{4})\s?-\s?(\d{3})(?:\s?-\s?(\d{1,3}))?\b/;
  var MONEY_RE = /\$\s?(-?[\d,]+(?:\.\d{2})?)/;

  /* ------------------------------------------------------ modelo de texto */

  /* Encabezado del bloque de campos de formulario que agrega pdfToText */
  var FORM_HEAD = "Campos del formulario:";

  function makeDoc(text) {
    var lines = String(text || "").replace(/\r\n?/g, "\n").replace(/ /g, " ").split("\n")
      .map(function (l) { return l.replace(/\s+$/, ""); });
    /* campos del formulario que agrega pdfToText: { nombre: valor } */
    var form = {}, head = lines.lastIndexOf(FORM_HEAD);
    for (var i = head + 1; head >= 0 && i < lines.length; i++) {
      var m = lines[i].match(/^(.+?): (.*)$/);
      if (m && !(m[1] in form)) { form[m[1]] = m[2].trim(); }
    }
    return {
      lines: lines,
      form: form,
      /* mismo texto con los espacios colapsados, para buscar frases */
      flat: lines.map(function (l) { return l.replace(/[ \t]+/g, " ").trim(); }).join("\n")
    };
  }

  function firstCell(t) { return String(t || "").trim().split(/\s{2,}|\t/)[0].trim(); }
  /* también la raya de un espacio para llenar: "Email Address: ____ana@…" */
  function cleanLead(t) { return String(t || "").replace(/^[\s:#*\-–—.)\]_]+/, "").trim(); }

  /* Busca un rótulo y devuelve el primer valor válido que encuentre después:
     en la misma línea o en las líneas siguientes. `validate` recibe el texto
     candidato y devuelve el valor limpio o "". */
  function after(doc, labels, validate, look) {
    look = look == null ? 2 : look;
    for (var i = 0; i < doc.lines.length; i++) {
      for (var k = 0; k < labels.length; k++) {
        var m = doc.lines[i].match(labels[k]);
        if (!m) { continue; }
        var rest = cleanLead(doc.lines[i].slice(m.index + m[0].length));
        var v = rest ? validate(rest) : "";
        if (v) { return v; }
        var seen = 0;
        for (var j = i + 1; j < doc.lines.length && seen < look; j++) {
          var next = doc.lines[j].trim();
          if (!next) { continue; }
          seen++;
          v = validate(cleanLead(next));
          if (v) { return v; }
        }
      }
    }
    return "";
  }

  /* Como `after`, pero el orden de los rótulos es su prioridad: el primero
     que dé un valor válido gana, aunque otro rótulo aparezca antes en el
     documento ("Part A effective date" antes de "Proposed effective date"). */
  function afterFirst(doc, labels, validate, look) {
    for (var k = 0; k < labels.length; k++) {
      var v = after(doc, [labels[k]], validate, look);
      if (v) { return v; }
    }
    return "";
  }

  function find(doc, re, group) {
    var m = doc.flat.match(re);
    return m ? String(m[group == null ? 1 : group]).trim() : "";
  }

  /* ---------------------------------------------------------- validadores */

  function vDate(t) { return U.findDate(firstCell(t)) || U.findDate(String(t).slice(0, 40)); }

  /* Fecha de nacimiento: con el año en dos cifras ("2/17/41") no puede
     quedar en el futuro */
  function vBirth(t) {
    var v = vDate(t), y = v ? +v.slice(-4) : 0;
    return y > new Date().getFullYear() ? v.slice(0, 6) + (y - 100) : v;
  }

  /* Sexo del cliente: decide "el cliente" o "la cliente" en la nota */
  function vSex(t) {
    var c = firstCell(t).toLowerCase();
    if (/^(f|female|femenino|mujer)$/.test(c)) { return "a"; }
    if (/^(m|male|masculino|hombre)$/.test(c)) { return "o"; }
    return "";
  }
  var SEX_LABEL = /^\s*(Sex|Gender|Sexo|G[eé]nero)\b/i;

  /* el "$" tiene que estar al principio (40 caracteres); el número se lee
     entero aunque pase de ahí */
  function vMoney(t) {
    var m = String(t).match(MONEY_RE);
    if (m && m.index > 40) { m = null; }
    m = m || firstCell(t).match(/^(-?[\d,]+\.\d{2})$/);
    return m ? U.parseMoney(m[1]).replace("-", "") : "";
  }

  function vDigits(min, max) {
    return function (t) {
      var m = firstCell(t).match(new RegExp("^#?\\s*(\\d{" + min + "," + max + "})\\b"));
      return m ? m[1] : "";
    };
  }

  function vCode(min, max) {
    return function (t) {
      var m = firstCell(t).match(new RegExp("^#?\\s*([A-Z0-9][A-Z0-9\\-]{" + (min - 1) + "," + (max - 1) + "})$", "i"));
      return m && /\d/.test(m[1]) ? m[1].toUpperCase() : "";
    };
  }

  var LABELISH = /[:?]\s*$|^(yes|no|s[ií]|n\/a|none|ninguno|select|seleccione)$/i;

  function vText(max) {
    return function (t) {
      var c = firstCell(t);
      if (c.length < 2 || c.length > (max || 70)) { return ""; }
      if (LABELISH.test(c) || !/[A-Za-z]/.test(c)) { return ""; }
      return c;
    };
  }

  var NAME_JUNK = /\b(start|end|date|fecha|coverage|cobertura|premium|prima|status|estado|members?|miembros?|plan|plans|planes|active|activo|health|salud|marketplace|mercado|remove|action|view|change|name|nombre|applicant|solicitante|signature|firma|phone|address|medicare|medicaid|enrollment|application|page|total|credit|you|usted|agent|agente|menu|logout|help|privacy|contact|information|required|optional)\b/i;

  function vName(t) {
    var c = firstCell(t).replace(/[,.;:]+$/, "");
    if (c.length < 3 || c.length > 60) { return ""; }
    if (/[\d$@\/]/.test(c) || NAME_JUNK.test(c)) { return ""; }
    if (!/^[A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-.]+(?:\s+[A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-.]+){0,4}$/.test(c)) { return ""; }
    return c;
  }

  /* Un nombre del hogar de un App Summary (debajo de "Name" y en las listas
     de quién pide cobertura) puede pasar de cinco palabras cuando las de más
     son "de", "la", "del", "los"…: "Valeria De La Paz Ruiz Soto", hasta ocho
     en total. Solo ahí: en otros documentos una frase así suele ser un rótulo
     ("Código de la agencia de ventas") o una instrucción. */
  var NAME_WORD = /^[A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-.]+$/;
  var NAME_PARTICLE = /^(de|del|la|las|los|da|das|dos|di|van|von|der)$/i;
  function vHouseholdName(t) {
    var c = vName(t);
    if (c) { return c; }
    c = firstCell(t).replace(/[,.;:]+$/, "");
    if (c.length < 3 || c.length > 60 || /[\d$@\/]/.test(c) || NAME_JUNK.test(c)) { return ""; }
    var w = c.split(/\s+/);
    if (w.length > 8 || !w.every(function (x) { return NAME_WORD.test(x); })) { return ""; }
    var core = w.filter(function (x) { return !NAME_PARTICLE.test(x); }).length;
    return core >= 2 && core <= 5 ? c : "";
  }

  function vFullName(t) {
    var c = vName(t);
    return c && c.split(/\s+/).length >= 2 ? c : "";
  }

  /* Nombre completo con cada palabra en mayúscula inicial ("Jamila Orosco",
     "ANA TORRES", "Ana Maria de la Cruz"): descarta frases sueltas como
     "Paperless consent agreement signed" o "No Dependents added". */
  function vPerson(t) {
    var c = vFullName(t);
    return c && c.split(/\s+/).every(function (w) { return /^[A-ZÁÉÍÓÚÑÜ]/.test(w) || /^(de|del|la|las|los|y|da|dos|van|von)$/i.test(w); }) ? c : "";
  }

  /* "Apellido(s), Nombre(s)" como lo escriben las aplicaciones en papel */
  function vLastFirst(t) {
    var m = firstCell(t).match(/^([^,]+),\s*([^,]+)$/);
    return m && vPerson(m[2] + " " + m[1]) ? m[1].trim() + ", " + m[2].trim() : "";
  }

  /* Un beneficiario es una persona, con o sin el parentesco entre paréntesis:
     "Collantes, Pedro (husband)", "Osvaldo Molina". */
  function vBeneficiary(t) {
    var c = firstCell(t), name = c.replace(/\s*\([^)]*\)\s*$/, "");
    return vLastFirst(name) || vPerson(name) ? c : "";
  }

  /* Nombre de un médico tal como lo escribe la aplicación ("Dr. Ana Ruiz",
     "RUIZ ANA MD", "Ruiz, Ana, MD"). Rechaza rótulos y frases sueltas
     ("PCP ID", "(PCP)", "will be"). */
  var NOT_DOCTOR = /\b(pcp|npi|id|number|primary|care|physician|provider|doctor|patient|current|clinic|center|location|will|be|you|your|the|or|if|this|select|choose|auto|assigned|yes|no|none)\b/i;

  function vDoctor(t) {
    var c = firstCell(t).replace(/[,;:]+$/, "");
    if (/[:?()]/.test(c) || NOT_DOCTOR.test(c)) { return ""; }
    return vFullName(c.replace(/,\s*/g, " ")) ? c : "";
  }

  /* Nombre de un plan de Medicare: trae el tipo (HMO, PPO, SNP…) o el
     contrato; se quita el precio que algunas aplicaciones ponen al lado. */
  var PLAN_KIND = /\b(HMO|PPO|PDP|PFFS|MSA|SNP|MAPD)\b|medicare advantage|\b[HRS]\d{4}\s?-\s?\d{3}\b/i;

  function vPlan(t) {
    var c = firstCell(t).replace(/\s+\$\s?[\d,]+(\.\d{2})?\b.*$/, "").trim();
    if (c.length < 5 || c.length > 100 || /[:?]$/.test(c) || /\b(you|your|will|would|if|please)\b/i.test(c)) { return ""; }
    return PLAN_KIND.test(c) ? c : "";
  }

  /* Un ID con puntuación pegada al final ("…EAXH6K4Y.") */
  function vId(t) { return vCode(5, 24)(firstCell(t).replace(/[.,;:]+$/, "")); }

  /* ------------------------------------------------------- piezas comunes */

  /* "Parent/Legal Guardian", "Guardian’s Signature": es el tutor, no la
     compañía Guardian */
  var GUARDIAN_PERSON = /\b(?:parent|legal)\s*(?:\/|or|and)?\s*(?:legal\s*)?guardian\b|\bguardian(?=\s*(?:['’`]s\b|if\b|\(|of\b|signature))|guardianship/gi;

  /* Los estados por su nombre, para "BlueCross BlueShield of North Carolina" */
  var STATES = {
    alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR", california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
    florida: "FL", georgia: "GA", hawaii: "HI", idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS", kentucky: "KY",
    louisiana: "LA", maine: "ME", maryland: "MD", massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS", missouri: "MO",
    montana: "MT", nebraska: "NE", nevada: "NV", "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM", "new york": "NY",
    "north carolina": "NC", "north dakota": "ND", ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA", "rhode island": "RI",
    "south carolina": "SC", "south dakota": "SD", tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA",
    washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY"
  };
  function stateAfter(entry, text) {
    var m = text.match(entry.state);
    if (m) { return m[1].toUpperCase(); }
    var w = /\bof\s+([A-Za-z]+)(?:\s+([A-Za-z]+))?/i.exec(text);
    if (!w) { return ""; }
    return STATES[(w[1] + " " + (w[2] || "")).toLowerCase()] || STATES[w[1].toLowerCase()] || "";
  }

  /* La compañía que se nombra primero; si dos empiezan en el mismo lugar,
     la más larga ("Blue Cross and Blue Shield of NC" antes que "Blue Cross").
     BCBS of lleva su estado: "BCBS OF NC". */
  function carrierIn(line, text) {
    var list = C.CARRIERS[line] || [];
    var best = null, bestAt = Infinity, bestLen = 0;
    text = String(text).replace(GUARDIAN_PERSON, "");
    for (var i = 0; i < list.length; i++) {
      var m = text.match(list[i].re);
      if (m && (m.index < bestAt || (m.index === bestAt && m[0].length > bestLen))) { best = list[i]; bestAt = m.index; bestLen = m[0].length; }
    }
    if (!best) { return ""; }
    var st = best.state ? stateAfter(best, text.slice(bestAt, bestAt + 80)) : "";
    return st ? best.name + " " + st : best.name;
  }

  function setName(f, full) {
    var s = U.splitName(full);
    if (s.nombres) { f.nombres = s.nombres.toUpperCase(); }
    if (s.apellidos) { f.apellidos = s.apellidos.toUpperCase(); }
  }

  function personName(doc, f) {
    var no = after(doc, [/\bFirst\s*name\b\*?/i, /^\s*Nombre\(s\)/i, /^\s*Nombre\s*:/i, /\bGiven\s*name\b/i, /\bPrimer\s*nombre\b/i], vName, 1);
    var ap = after(doc, [/\bLast\s*name\b\*?/i, /^\s*Apellido\(s\)/i, /^\s*Apellidos?\s*:/i, /\bSurname\b/i], vName, 1);
    if (no && ap) { f.nombres = no.toUpperCase(); f.apellidos = ap.toUpperCase(); return; }
    var full = after(doc, [/Nombre del (solicitante|beneficiario|miembro|afiliado)/i,
      /\b(Applicant|Beneficiary|Member|Enrollee|Subscriber|Primary contact)('s)?\s*(full\s*)?name\b/i,
      /Contacto principal/i], vFullName, 1);
    if (full) { setName(f, full); }
  }

  function agentInfo(doc, f) {
    var a = after(doc, [/Nombre del agente/i, /\b(Writing\s*)?Agent('s)?\s*name\b/i, /\bBroker('s)?\s*name\b/i,
      /\bAgent of record\b/i, /Agente (de registro|escritor)/i], vFullName, 1);
    if (a) { f.agente = a.toUpperCase(); }
    var npn = find(doc, /\bNPN\b(?:\s*(?:#|number|no\.?|n[uú]mero))?\s*[:#]?\s*(\d{5,12})\b/i) ||
              after(doc, [/\bNPN\b/i, /National Producer Number/i], vDigits(5, 12), 1);
    if (npn) { f.npn = npn; }
  }

  var DATE_TOKEN = /[A-Za-zÁÉÍÓÚáéíóú]{3,12}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+(?:de\s+)?\d{4}|\d{1,2}\s+(?:de\s+)?[A-Za-zÁÉÍÓÚáéíóú]{3,12}\.?,?\s+(?:de\s+)?\d{4}|\d{1,2}[\/\-]\d{1,2}[\/\-](?:\d{4}|\d{2})\b/g;

  function datesIn(line) {
    var out = [], m;
    DATE_TOKEN.lastIndex = 0;
    while ((m = DATE_TOKEN.exec(line)) !== null) {
      var v = U.parseDate(m[0]) || U.parseDateWords(m[0]);
      if (v) { out.push({ value: v, index: m.index }); }
    }
    return out;
  }

  function sortKey(mdy) { var p = mdy.split("/"); return p[2] + p[0] + p[1]; }

  /* ------------------------------------------------------------- Medicare */

  var PERIODS = [
    [/\bAEP\b|annual\s*(election|enrollment)\s*period|per[ií]odo de (elecci[oó]n|inscripci[oó]n) anual/i, "AEP"],
    [/\bMA[\s-]?OEP\b|medicare advantage open enrollment/i, "OEP"],
    [/\bICEP\b|\bIEP\b|initial\s*(coverage\s*)?(election|enrollment)\s*period|per[ií]odo (de inscripci[oó]n )?inicial/i, "ICEP / IEP"],
    [/\bSEP\b|special\s*(election|enrollment)\s*period|per[ií]odo (de (elecci[oó]n|inscripci[oó]n) )?especial/i, "SEP"],
    [/\bOEP\b|open enrollment period/i, "OEP"]
  ];

  function periodFrom(t) {
    for (var i = 0; i < PERIODS.length; i++) { if (PERIODS[i][0].test(t)) { return PERIODS[i][1]; } }
    return "";
  }

  function periodsIn(t) {
    var out = [];
    PERIODS.forEach(function (p) { if (p[0].test(t) && out.indexOf(p[1]) < 0) { out.push(p[1]); } });
    return out;
  }

  /* El valor de "Election period": un período, no la lista de opciones
     ("ICEP/IEP  AEP  MA OEP  SEP", con la casilla dibujada) ni una frase. */
  function vPeriod(t) {
    /* "SEP: Applicant no longer meets SNP status" (Devoted): es SEP, diga lo
       que diga el motivo */
    if (/^\s*SEP\s*:\s*\S/i.test(t)) { return "SEP"; }
    var c = firstCell(t);
    return periodsIn(t).length === 1 && c.length <= 40 ? periodFrom(c) : "";
  }

  var PERIOD_CODE = /\b(AEP|ICEP|IEP|MA[\s-]?OEP|OEP|SEP)\b/;

  function mcPeriod(doc) {
    var per = afterFirst(doc, [/(?:^\s*|\s{2,})Per[ií]odo de elecci[oó]n/i, /(?:^\s*|\s{2,})Election\s*(period|type)\b/i,
      /(?:^\s*|\s{2,})(Proposed\s*)?Enrollment\s*period\b/i], vPeriod, 1);
    if (per) { return per; }
    var marked = doc.flat.match(/(annual|initial|special|open)[^\n]{0,40}(election|enrollment)\s*period[^\n]{0,12}\b(yes|s[ií]|x|✔|selected)\b/i);
    if (marked) { return periodFrom(marked[0]); }
    /* el código solo en una línea corta ("AEP" en el encabezado) */
    for (var i = 0; i < doc.lines.length; i++) {
      var l = doc.lines[i].trim();
      if (l.length <= 30 && PERIOD_CODE.test(l) && periodsIn(l).length === 1) { return periodFrom(l); }
    }
    return "";
  }

  /* Nombre del agente en formatos que agentInfo no cubre: "Agent Signature :
     Nombre", un bloque "Agent" seguido de "Name …", o la tabla de dos
     columnas donde el rótulo "Agent First / Name:" ocupa dos líneas y el
     apellido de la otra columna queda partido arriba y abajo:
       Agent First            APELLIDO1
       NOMBRE         Agent Last Name:
       Name:                  APELLIDO2 */
  function mcAgent(doc) {
    var a = after(doc, [/^\s*Agent\s*Signature\s*:/i], vFullName, 0) ||
            after(doc, [/^\s*Agent\s*:?\s*$/i], function (t) { return vFullName(String(t).replace(/^Name\b\s*:?\s*/i, "")); }, 1);
    if (a) { return a; }
    for (var i = 0; i + 2 < doc.lines.length; i++) {
      var top = doc.lines[i].match(/^\s*Agent\s*First\s*:?\s*(.*)$/i);
      var mid = top && doc.lines[i + 1].match(/^\s*(.*?)\s{2,}Agent\s*Last\s*Name\s*:?\s*$/i);
      var low = mid && doc.lines[i + 2].match(/^\s*Name\s*:?\s*(.*)$/i);
      var first = low ? vName(mid[1]) : "";
      var last = first ? [vName(top[1]), vName(low[1])].filter(Boolean).join(" ") : "";
      if (last) { return first + " " + last; }
    }
    return "";
  }

  function extractMcApp(doc) {
    var f = {};
    personName(doc, f);
    if (!f.nombres) {
      /* resumen en dos columnas: "Beneficiary  Nombre Apellido" */
      var ben = after(doc, [/^\s*Beneficiary\s+(?=\S)/i], vFullName, 0);
      if (ben) { setName(f, ben); }
    }

    var mbi = doc.flat.match(MBI_RE);
    if (mbi) { f.mbi = (mbi[1] + mbi[2] + mbi[3]).toUpperCase(); }

    f.parteA = after(doc, [/\(?\bPart(e)?\s*A\b\)?/i, /Hospital\s*\(Part(e)?\s*A\)/i], vDate, 1);
    f.parteB = after(doc, [/\(?\bPart(e)?\s*B\b\)?/i, /Medical\s*\(Part(e)?\s*B\)/i], vDate, 1);

    /* la fecha propuesta manda; "Effective date" a secas no vale si es la
       de la Parte A o B */
    f.efectiva = afterFirst(doc, [/Fecha de entrada en vigencia propuesta/i,
      /\b(Requested|Proposed)\s*(effective|start|coverage\s*start)\s*date\b/i,
      /\bCoverage\s*(start|effective)\s*date\b/i, /Fecha de inicio de (la )?cobertura/i,
      /^(?!.*\b(Part(e)?\s*[AB]|Hospital|Medical)\b).*?\bEffective\s*date\b/i, /Fecha efectiva/i], vDate, 1);

    f.plan = afterFirst(doc, [/Nombre del plan/i, /\bPlan\s*name\b/i, /\b(Selected\s*plan|Plan\s*selected)\b/i,
      /Plan (elegido|seleccionado)/i, /\bselected the following plan\b/i], vPlan, 1) ||
      after(doc, [/(?:^|\s{2,})Plan\b\s*:?(?=\s+\S)/], vPlan, 0);
    if (!f.plan) {
      /* sin rótulo: una línea corta del encabezado que nombre el tipo de plan */
      for (var i = 0; i < doc.lines.length && i < 15; i++) {
        var l = doc.lines[i].trim();
        if (l.length > 8 && l.length < 90 && /\((HMO|PPO|PDP|HMO[\s-]?POS|HMO[\s-]?D-?SNP|HMO[\s-]?C-?SNP|PPO[\s-]?D-?SNP|RPPO|PFFS)\)|\b(HMO|PPO|PDP|D-SNP|C-SNP)\b/.test(l) && !/^[^a-z]+$/.test(l)) {
          f.plan = firstCell(l); break;
        }
      }
    }

    /* el contrato (H-PBP) va dentro del nombre del plan, si no lo trae ya */
    var ct = doc.flat.match(CONTRACT_RE);
    if (ct) {
      var contrato = ct[1] + "-" + ct[2] + (ct[3] ? "-" + ct[3] : "");
      var base = ct[1] + "-" + ct[2];
      if (!f.plan) { f.plan = contrato; }
      else if (f.plan.toUpperCase().replace(/\s+/g, "").indexOf(base.toUpperCase()) < 0) { f.plan += " " + contrato; }
    }

    f.medicaid = after(doc, [/N[uú]mero de (ID de )?Medicaid/i, /\bMedicaid\s*(ID|number|#)/i], vCode(6, 14), 1);

    var per = mcPeriod(doc);
    if (per) { f.periodoMC = per; }
    if (per === "SEP") {
      var why = doc.flat.match(/(?:election|enrollment)\s*(?:period|type)\s*:?[ \t]+SEP[ \t]*:[ \t]*([^\n]{3,120})/i);
      if (why) { f.motivoSepMC = U.collapse(why[1]); }
    }

    f.pcp = afterFirst(doc, [/Nombre del PCP/i, /\bPCP\s*name\b/i, /\bPrimary\s*care\s*(physician|provider|doctor)(\s*name)?\b/i,
      /M[eé]dico de atenci[oó]n primaria/i], vDoctor, 1);
    f.pcpId = afterFirst(doc, [/ID del PCP/i, /\bPCP\s*(ID|number|#)/i, /\bPrimary\s*Care\s*ID\b/i, /\bProvider\s*ID\b/i], vCode(4, 16), 1);
    /* Devoted: bajo "Provider", "PCP Ramon Villar" y "NPI 1234567893" (el NPI
       del médico; el del agente es su NPN) */
    for (var p = 0; !f.pcp && p < doc.lines.length; p++) {
      if (!/^\s*Provider\s*$/i.test(doc.lines[p])) { continue; }
      var next = doc.lines.slice(p + 1, p + 6).filter(function (l) { return l.trim(); });
      var doctor = /^\s*PCP\s+(\S.*)$/.exec(next[0] || ""), npi = /^\s*NPI\s+(\d{10})\b/.exec(next[1] || "");
      if (doctor && vDoctor(doctor[1])) {
        f.pcp = vDoctor(doctor[1]);
        if (npi && !f.pcpId) { f.pcpId = npi[1]; }
      }
    }

    /* App ID: el número de confirmación o el código de la aplicación */
    f.confirmacion = afterFirst(doc, [/\bConfirmation\s*(number|#|no\.?|ID)/i, /N[uú]mero de confirmaci[oó]n/i,
      /\bconfirmation\s*code(\s*is)?\b/i, /\bEnrollment\s*code\b/i, /\bApplication\s*ID\b/i], vId, 1);
    f.prima = afterFirst(doc, [/Prima mensual total/i, /Prima del plan/i, /\b(Total\s*)?monthly\s*(plan\s*)?premium\b/i,
      /\bPlan\s*premium\b/i, /^\s*Premium\b/i], vMoney, 1);
    if (!f.prima) {
      var pm = find(doc, /\$\s?([\d,]+\.\d{2})\s*(?:per\s*month|\/\s*mo(?:nth)?)\b/i);
      if (pm) { f.prima = U.parseMoney(pm); }
    }

    var sex = after(doc, [SEX_LABEL], vSex, 1);
    if (sex) { f.genero = sex; }
    contactInfo(doc, f);
    var dir = mcAddress(doc);
    if (dir) { f.direccion = dir; }
    agentInfo(doc, f);
    if (!f.agente) {
      var ag = mcAgent(doc);
      if (ag) { f.agente = ag.toUpperCase(); }
    }
    f.compania = carrierIn("mc", (f.plan || "") + "\n" + doc.flat);
    /* CMD: plan para condiciones crónicas (C-SNP). Con el plan leído manda
       su nombre: un D-SNP no lo es aunque la aplicación hable de C-SNP. */
    var csnp = f.plan ? /\bC-?SNP\b/i.test(f.plan) : /chronic|cr[oó]nica/i.test(doc.flat) && /C-?SNP/i.test(doc.flat);
    if (csnp) { f.cmd = true; }
    return f;
  }

  function extractSoa(doc) {
    var f = {};
    var full = after(doc, [/Nombre del beneficiario/i, /\bBeneficiary('s)?\s*(full\s*)?name\b/i,
      /\bBeneficiary or authorized representative\b/i], vFullName, 2);
    if (full) { setName(f, full); } else { personName(doc, f); }
    f.soaFecha = after(doc, [/Fecha de (la )?firma/i, /\b(Signature\s*date|Date\s*signed|Date of signature)\b/i,
      /\bDate\s*(appointment\s*)?completed\b/i, /\bSigned\s*(on)?\b/i], vDate, 2);
    f.soaEstado = "firmado";
    agentInfo(doc, f);
    return f;
  }

  /* ---------------------------------------------------------- Marketplace */

  function appId(doc) {
    return find(doc, /(?:Application\s*(?:ID|number|#|no\.?)|ID de (?:la )?solicitud|N[uú]mero de (?:Identificaci[oó]n de )?(?:la )?solicitud)\s*[:#]?\s*(\d{8,12})\b/i);
  }

  /* Los espacios se buscan dentro de la misma línea: "…, 2026" seguido de
     "Application ID" en la línea de abajo no es un año de plan. */
  function planYear(doc) {
    return find(doc, /\b(20[2-4]\d)[ \t]+(?:health[ \t]+)?(?:insurance[ \t]+)?(?:coverage|application|plan year)/i) ||
           find(doc, /(?:coverage|plan) year[ \t]*[:#]?[ \t]*(20[2-4]\d)/i) ||
           find(doc, /(?:cobertura(?:[ \t]+m[eé]dica)?|solicitud|a[nñ]o del plan)[ \t]*:?[ \t]+(?:de[ \t]+|para[ \t]+|del[ \t]+)?(20[2-4]\d)\b/i);
  }

  /* La fecha de la carta de elegibilidad, sola en su línea arriba de todo
     ("November 4, 2026", "18 de noviembre de 2026") y, si no está, la de la
     solicitud ("Application date:", "Fecha de la solicitud:"). Su archivo
     lleva ese mes. Un plazo de la carta ("By February 20, 2027, …") no
     es su fecha. */
  var DATE_LINE = /^\s*(?:[A-Za-zÁÉÍÓÚáéíóú]{3,12}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+de\s+[A-Za-zÁÉÍÓÚáéíóú]{3,12}\s+del?\s+\d{4})\s*$/;
  function noticeDate(doc) {
    for (var i = 0; i < doc.lines.length && i < 15; i++) {
      var d = DATE_LINE.test(doc.lines[i]) ? U.parseDateWords(doc.lines[i]) : "";
      if (d) { return d; }
    }
    return U.parseDateWords(find(doc, /(?:Application[ \t]+date|Fecha[ \t]+de[ \t]+(?:la[ \t]+)?solicitud)[ \t]*:[ \t]*([^\n]{0,40})/i));
  }

  /* Tipo de inconsistencia (como en config.MKPL_DOCS) según las palabras
     que usa la carta del Mercado. */
  var DOC_KINDS = [
    [/income|ingresos?/i, "income"],
    [/citizenship|ciudadan[ií]a/i, "citizenship"],
    [/immigration|inmigraci[oó]n|migratori/i, "immigration"],
    [/social security number|\bSSN\b|n[uú]mero de seguro social/i, "ssn"],
    [/american indian|alaska native|ind[ií]gena/i, "aian"],
    [/job[\s-]based|employer|empleador|cobertura del trabajo/i, "esi"],
    [/medicaid|\bCHIP\b/i, "medicaid"],
    [/medicare/i, "medicare"],
    [/tricare/i, "tricare"],
    [/veterans|\bVA\b/i, "va"],
    [/peace corps/i, "peace"]
  ];

  function kindOf(text) {
    var k = DOC_KINDS.filter(function (x) { return x[0].test(text); })[0];
    return k ? k[1] : "";
  }

  /* Celdas de una línea (separadas por 2 o más espacios) con su columna. */
  function cellsAt(line) {
    var out = [], re = /\S+(?: \S+)*/g, m;
    while ((m = re.exec(line)) !== null) { out.push({ text: m[0], col: m.index }); }
    return out;
  }

  /* Columnas de los puntos (•) que siguen a un texto en la línea. */
  function bulletCols(line) {
    var out = [];
    for (var i = 1; i < line.length; i++) {
      if (/[•●]/.test(line[i]) && /\s/.test(line[i - 1]) && /\S/.test(line.slice(0, i))) { out.push(i); }
    }
    return out;
  }

  /* Las personas de la tabla de resultados: la fila (o las dos filas, nombres
     y apellidos) justo encima de la primera línea con puntos. */
  function noticePeople(doc) {
    var g = -1;
    for (var i = 0; i < doc.lines.length; i++) { if (bulletCols(doc.lines[i]).length) { g = i; break; } }
    var isNames = function (l) {
      var cs = l != null ? cellsAt(l) : [];
      return cs.length && cs.every(function (c) { return !/[\d$:\/]/.test(c.text) && vName(c.text); }) ? cs : null;
    };
    var last = g > 0 ? isNames(doc.lines[g - 1]) : null;
    var firsts = g > 1 ? isNames(doc.lines[g - 2]) : null;
    /* debajo del nombre puede ir solo la inicial del apellido ("FRANK" /
       "S"): la persona es su nombre, que es como se reconoce en el hogar.
       Puede haber iniciales y apellidos enteros en la misma fila ("R  R
       Garcia  R"): quien tiene el apellido entero lo lleva */
    var initials = !last && g > 0 && cellsAt(doc.lines[g - 1]);
    var initial = function (c) { return /^[A-Za-zÁÉÍÓÚÑ]\.?$/.test(c.text); };
    if (initials && initials.length && initials.every(function (c) { return initial(c) || (!/[\d$:\/]/.test(c.text) && vName(c.text)); })) {
      return firsts && firsts.length === initials.length ? firsts.map(function (c, k) {
        return { name: initial(initials[k]) ? c.text : c.text + " " + initials[k].text, col: c.col };
      }) : [];
    }
    if (!last) { return []; }
    if (firsts && firsts.length === last.length) {
      return firsts.map(function (c, k) { return { name: c.text + " " + last[k].text, col: c.col }; });
    }
    return last.map(function (c) { return { name: c.text, col: c.col }; });
  }

  /* De quién es una fila: con las columnas de pdfToText (los nombres no
     empiezan al margen), quien está a la izquierda de cada punto; sin ellas
     (texto pegado), todos si hay un punto por persona, la única persona del
     hogar, o nadie si no se sabe. */
  function rowPeople(people, cols, ref) {
    var placed = people.length && people[0].col >= 20;
    if (placed) {
      return cols.map(function (b) {
        var p = people.filter(function (x) { return x.col <= b + 3; }).pop();
        return p ? p.name : "";
      });
    }
    /* los nombres empiezan al margen, no encima de sus puntos (la tabla
       angosta): la columna de cada persona es la de su punto en la primera
       fila con un punto por persona (ref). Solo si cada punto cae en una de
       esas columnas: en un texto pegado cada fila tiene los suyos en otra */
    if (ref && ref.length === people.length && people.length > 1 && cols.length) {
      var ks = cols.map(function (b) {
        var k = -1;
        ref.forEach(function (c, i) { if (Math.abs(c - b) <= 1) { k = i; } });
        return k;
      });
      if (ks.every(function (k) { return k >= 0; })) { return ks.map(function (k) { return people[k].name; }); }
    }
    if (people.length && cols.length === people.length) { return people.map(function (p) { return p.name; }); }
    return [people.length === 1 ? people[0].name : ""];
  }
  /* las columnas de los puntos de la primera fila que tiene uno por persona */
  function personCols(doc, people) {
    for (var i = 0; i < doc.lines.length; i++) {
      var c = bulletCols(doc.lines[i]);
      if (c.length && c.length === people.length) { return c; }
    }
    return null;
  }
  /* una fila de ACCIÓN empieza con su plazo */
  var ROW_START = /^\s*(?:By\s+(?:[A-Za-z]{3,12}\.?\s+\d|\d)|Antes del?\s+\d)/i;

  /* Filas de ACTION del aviso: "By February 20, 2027, submit documents to
     confirm citizenship." o "Antes del 20 de febrero de 2027, envíe
     documentos para confirmar su ciudadanía.", con el punto en la misma
     línea o en las dos siguientes. */
  var DMI_ROWS = [
    /\bBy\s+([A-Za-z]{3,12}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(?:submit|send|upload)\s+(?:the\s+)?documents?\s+to\s+confirm\s+([^.]+)/i,
    /\bAntes del?\s+(\d{1,2}\s+de\s+[A-Za-záéíóú]{3,12}\s+de\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+(?:env[ií]e|presente|suba)\s+(?:los\s+)?documentos?\s+para\s+confirmar\s+([^.]+)/i
  ];
  function actionDocs(doc) {
    var people = noticePeople(doc), ref = personCols(doc, people), docs = [];
    doc.lines.forEach(function (l, i) {
      var head = noBullets(l);
      /* la fila empieza en esta línea; la siguiente completa el tipo y, en
         la tabla angosta, también las otras hasta la de los puntos (donde
         termina la fila), sin pasar a la fila de abajo */
      var text = head;
      for (var n = i + 1; n <= i + 3 && n < doc.lines.length && !ROW_START.test(doc.lines[n]); n++) {
        if (n > i + 1 && bulletCols(doc.lines[n - 1]).length) { break; }
        text += " " + noBullets(doc.lines[n]);
      }
      var m = null;
      DMI_ROWS.some(function (re) { m = text.match(re); if (m && m.index >= head.length) { m = null; } return !!m; });
      var cat = m ? kindOf(m[2]) : "";
      if (!cat) { return; }
      /* los puntos van en esta línea o en las dos siguientes; en la tabla
         angosta, más abajo, mientras la oración de la fila no termine */
      var cols = [];
      for (var j = i; j <= i + 5 && j < doc.lines.length && !cols.length; j++) {
        if (j > i && (ROW_START.test(doc.lines[j]) || DMI_ROWS.some(function (re) { return re.test(doc.lines[j]); }))) { break; }
        if (j > i + 2 && /\.\s*$/.test(noBullets(doc.lines[j - 1]))) { break; }
        cols = bulletCols(doc.lines[j]);
      }
      var fecha = U.parseDate(m[1]) || U.parseDateWords(m[1]);
      rowPeople(people, cols, ref).forEach(function (name) {
        var persona = name.toUpperCase();
        if (docs.some(function (x) { return x.cat === cat && x.persona === persona; })) { return; }
        docs.push({ cat: cat, persona: persona, fecha: fecha });
      });
    });
    return docs;
  }

  /* Quienes el Mercado envía a la agencia del estado porque pueden tener
     Medicaid o CHIP: la fila "Likely eligible for Medicaid based on this
     month's household income… We sent your information to your state
     agency." ("Puede ser elegible para Medicaid según el ingreso familiar…
     Enviamos esta información a su agencia estatal."), con el punto en la
     misma línea o en las dos siguientes. "Likely not eligible" ("Puede que
     no sea elegible") es lo contrario. */
  var STATE_ROW = /^\s*(?:(?:likely|may be|probably)\s+eligible|may\s+qualify|eligible|puede\s+ser\s+elegible|probablemente\s+(?:es\s+)?elegible|elegible)\s+(?:for|para)\s+(medicaid|chip)\b/i;
  function noBullets(l) { return String(l || "").replace(/\s{2,}[•●][\s•●]*$/, ""); }
  function programOf(text) { return /\bchip\b|kidcare/i.test(text) && !/\bmedicaid\b/i.test(text) ? "CHIP" : "Medicaid"; }
  function stateReferrals(doc) {
    var people = noticePeople(doc), out = [];
    doc.lines.forEach(function (l, i) {
      var m = noBullets(l).match(STATE_ROW);
      if (!m) { return; }
      var cols = [];
      /* la fila termina en la línea que acaba en punto */
      for (var j = i; j <= i + 2 && j < doc.lines.length && !cols.length; j++) {
        if (j > i && /\.\s*$/.test(noBullets(doc.lines[j - 1]))) { break; }
        cols = bulletCols(doc.lines[j]);
      }
      rowPeople(people, cols, personCols(doc, people)).forEach(function (name) {
        var nombre = U.collapse(name).toUpperCase();
        if (nombre && !out.some(function (x) { return x.nombre === nombre; })) { out.push({ nombre: nombre, programa: programOf(m[1]) }); }
      });
    });
    return out;
  }

  /* La carta trae detrás la guía (MARKETPLACE ELIGIBILITY GUIDE): sus
     ejemplos hablan de ingresos y de documentos que nadie pidió. Los datos
     se buscan antes de la guía. */
  function noticePart(doc) {
    for (var i = 0; i < doc.lines.length; i++) {
      if (/^\s*(MARKETPLACE ELIGIBILITY GUIDE|GU[IÍ]A DE ELEGIBILIDAD DEL MERCADO)\s*$/i.test(doc.lines[i])) { return makeDoc(doc.lines.slice(0, i).join("\n")); }
    }
    return doc;
  }

  function extractElig(doc) {
    var f = {};
    f.appId = appId(doc);
    doc = noticePart(doc);
    f.fechaElig = noticeDate(doc);
    /* "Estimated 2027 income used to determine eligibility" */
    f.anio = planYear(doc) || find(doc, /\bEstimated[ \t]+(20[2-4]\d)[ \t]+income\b/i) ||
      find(doc, /\bIngresos[ \t]+estimados[ \t]+(?:del?[ \t]+|para[ \t]+el[ \t]+)?(20[2-4]\d)\b/i);

    var dear = find(doc, /(?:^|\n)\s*(?:Dear|Estimad[oa](?:\(a\))?)\s+([^\n:,]{3,60})[:,]/i);
    if (dear && vFullName(dear)) { setName(f, dear); }
    else {
      /* "Primary contact" con el nombre en la línea de abajo */
      var pc = after(doc, [/^\s*(Primary contact|Contacto (principal|primario))\b/i], vPerson, 1);
      if (pc) { setName(f, pc); }
    }

    var inc = doc.flat.match(/(?:yearly|annual)\s*(?:household\s*)?income\s*(?:of|is|:)?\s*\$\s?([\d,]+(?:\.\d{2})?)/i) ||
              doc.flat.match(/ingresos?\s*anual(?:es)?(?:\s*del\s*hogar)?\s*(?:de|es|:)?\s*\$\s?([\d,]+(?:\.\d{2})?)/i) ||
              /* el ingreso estimado va unas líneas abajo, como "$31,200/year" */
              doc.flat.match(/\bEstimated[^\n]{0,12}income used to determine[^\n]*(?:\n[^\n]*){0,3}?\n\$\s?([\d,]+(?:\.\d{2})?)\s*\/\s*year\b/i) ||
              /* en español va junto al crédito del mes: "para ayuda financiera: $21,000/año" */
              doc.flat.match(/\bIngresos estimados[^\n]{0,12}utilizados para determinar[^\n]*(?:\n[^\n]*){0,3}?\n[^\n$]*\$\s?([\d,]+(?:\.\d{2})?)\s*\/\s*a[nñ]o\b/i);
    if (inc) { f.ingreso = U.parseMoney(inc[1]); }
    var size = find(doc, /household size (?:of|is|:)?\s*(\d{1,2})\b/i) || find(doc, /tama[nñ]o del hogar (?:de|es|:)?\s*(\d{1,2})\b/i);
    if (size) { f.hogar = size; }
    /* quienes van a Medicaid o CHIP no piden cobertura del Mercado */
    var ref = stateReferrals(doc);
    if (ref.length) { f.referidos = ref; }

    /* Documentos que pide el Mercado: las filas de ACTION del aviso o, en
       otras cartas, por cada fila, la persona, el tipo y la fecha límite. Si
       la carta no trae tabla, la fecha general. */
    var action = actionDocs(doc);
    if (action.length) { f.docs = action; return f; }
    var ask = /send (the marketplace )?(us )?(more information|documents|proof)|data matching|we need more information|env[ií]e(nos)? .{0,30}(documentos|informaci[oó]n|prueba)|necesitamos m[aá]s informaci[oó]n/i;
    if (ask.test(doc.flat)) {
      var by = doc.flat.match(/(?:send|submit|upload|provide)[^\n.]{0,80}?\b(?:by|before|no later than)\s+([A-Za-z]{3,12}\.?\s+\d{1,2},?\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})/i) ||
               doc.flat.match(/(?:env[ií]e|enviar|presentar|suba)[^\n.]{0,80}?\b(?:antes del?|a m[aá]s tardar el?|hasta el?)\s+(\d{1,2}\s+de\s+[A-Za-záéíóú]{3,12}\s+de\s+\d{4}|\d{1,2}\/\d{1,2}\/\d{2,4})/i);
      var general = by ? (U.parseDate(by[1]) || U.parseDateWords(by[1])) : "";
      var docs = [];
      doc.lines.forEach(function (l) {
        if (!/proof|document|verify|confirm|prueba|verificar|confirmar|deadline|fecha/i.test(l)) { return; }
        DOC_KINDS.forEach(function (k) {
          if (!k[0].test(l)) { return; }
          /* el rótulo de la fila ("Proof of yearly income") no es una persona */
          var person = vPerson(firstCell(l));
          if (/proof|document|verify|confirm|prueba|verificar|confirmar|deadline|fecha/i.test(person) || kindOf(person)) { person = ""; }
          var ds = datesIn(l);
          if (docs.some(function (x) { return x.cat === k[1] && x.persona === person; })) { return; }
          docs.push({ cat: k[1], persona: person.toUpperCase(), fecha: ds.length ? ds[ds.length - 1].value : general });
        });
      });
      if (docs.length) { f.docs = docs; }
    }
    return f;
  }

  var PLAN_STOP = /^(status|estado|active|activo|pending|pendiente|terminated|cancell?ed|health|salud|dental|marketplace|mercado|plans?|planes|my plans|mis planes|members?|miembros?|coverage|cobertura|view|ver|change|cambiar|go to|ir a|premium|prima|you pay|usted paga|plan id|id del plan)\b/i;

  /* Enlaces y menú de la cuenta del Mercado que quedan entre el nombre del
     plan y su ID ("Go to my plan benefits", "Communication preferences" a la
     izquierda): se saltan, no son el plan. */
  /* El menú se parte en dos líneas ("Report a life" / "change", "Eligibility &"
     / "appeals"): cada pedazo suelto también se salta. */
  var PLAN_SKIP = /^(go to my plan benefits|communication|preferences|communication preferences|exemptions|mailing address|tax forms|report a life( change)?|change|change plans|coverage record|eligibility &( appeals)?|appeals|applications?( details)?|details|overview|my plans &|programs|my plan profile|marketplace plans)$/i;

  /* El nombre del plan está justo encima de su ID; puede ocupar dos líneas
     cuando trae la descripción de beneficios entre paréntesis. */
  /* La celda del plan en una línea que puede traer el menú de la izquierda y
     los botones de la derecha ("Exemptions   myBlue Bronze (HSA) 2129   Go
     to my plan benefits"): la primera que no es menú ni botón. Una línea
     que solo trae menú o botones da null; una vacía, "". */
  function nameCell(line) {
    var cells = String(line || "").trim().split(/\s{2,}|\t/).map(function (c) { return c.trim(); }).filter(Boolean);
    if (!cells.length) { return ""; }
    for (var i = 0; i < cells.length; i++) { if (!PLAN_SKIP.test(cells[i])) { return cells[i]; } }
    return null;
  }

  /* una línea que puede ser el nombre del plan: palabras, sin fechas, sin
     montos ni paréntesis de beneficios, y que no es otra parte de la tarjeta */
  function namePart(s) {
    return !PLAN_STOP.test(s) && !datesIn(s).length && /[a-z]{3}/i.test(s) && s.indexOf("(") < 0 && !/\$\d/.test(s);
  }
  /* el estado de la tarjeta ("Initial enrollment", también con un "|" suelto
     al final): ahí empieza la tarjeta, el nombre está debajo */
  function cardStatus(s) { return CARD_STATUS.test(String(s).replace(/[\s|]+$/, "")); }
  /* el código del plan solo ("27M07-01C") */
  function planCode(s) { return /^[A-Z0-9][A-Z0-9\-]*$/.test(s) && /\d/.test(s); }

  /* from: la línea donde empieza a buscar (el plan siguiente de la misma
     página); el nombre no se busca más arriba de ella */
  function planAboveId(doc, from) {
    var lo = from || 0;
    for (var i = lo; i < doc.lines.length; i++) {
      var m = doc.lines[i].match(HIOS_RE);
      if (!m) { continue; }
      var before = nameCell(doc.lines[i].slice(0, m.index).replace(/(plan\s*id|id del plan)\s*[:#]?\s*$/i, "")) || "";
      var parts = [];
      if (before.length > 4 && !PLAN_STOP.test(before)) { parts.push(before); }
      for (var j = i - 1; !parts.length && j >= lo && j >= i - 4; j--) {
        var c = nameCell(doc.lines[j]);
        if (!c) { continue; }
        if (PLAN_STOP.test(c) || datesIn(c).length || c.length > 110 || !/[A-Za-z]/.test(c)) { break; }
        var chunk = [c], top = j;
        /* continuación de un paréntesis más arriba: los beneficios en su
           propia línea ("($35 PCP Visits / Rewards)") o partidos entre los
           botones ("Change plans", "Go to my plan benefits"), también cuando
           quedan cortados con "…" sin cerrar ("Visits / $5 Labs …") */
        var tail = c.charAt(0) === "(";
        if (tail || (c.indexOf("(") < 0 && (c.indexOf(")") >= 0 || /\$\d/.test(c)))) {
          var open = [];
          for (var k = j - 1; k >= 0 && k >= j - 6; k--) {
            var up = nameCell(doc.lines[k]);
            if (up === null) { continue; }
            if (!up || PLAN_STOP.test(up)) { break; }
            open.unshift(up);
            if (tail || up.indexOf("(") >= 0) { chunk = open.concat(chunk); top = k; break; }
          }
        }
        /* beneficios separados por "|" en varias líneas, con el botón en
           medio ("Blue Home Bronze Standard | $50 PCP" / "Go to my plan
           benefits" / "| $25 Tier 1 Rx | HSA Eligible |" / "Integrated |
           with Novant Health"): se sube mientras siga el "|". También cuando
           el "|" queda solo arriba, con el botón en medio ("Silver Core Plan
           CSR 200 | with" / "Go to my plan benefits" / "AdventHealth") */
        if (c.indexOf("|") >= 0 || top === j) {
          for (var q = j - 1; q >= 0 && q >= j - 6; q--) {
            var pipe = nameCell(doc.lines[q]);
            if (pipe === null) { continue; }
            if (!pipe || PLAN_STOP.test(pipe) || cardStatus(pipe) || pipe.indexOf("|") < 0) { break; }
            chunk.unshift(pipe); top = q;
          }
          /* el nombre también se parte antes del "|" ("Silver Elite Saver
             Plan" / "CSR 250 | with", o "Blue Home Bronze Standard" / "| $50
             PCP"): se sube hasta dos líneas más, sin pasar del estado de la
             tarjeta ("Initial enrollment") */
          if (chunk.join(" ").indexOf("|") >= 0) {
            for (var u = top - 1, more = 0; u >= lo && u >= top - 4 && more < 2; u--) {
              var head = nameCell(doc.lines[u]);
              if (head === null) { continue; }
              if (!head || !namePart(head) || cardStatus(head) || head.indexOf("|") >= 0) { break; }
              chunk.unshift(head); top = u; more++;
            }
          }
          /* un "|" suelto sin nombre arriba no es parte del nombre */
          if (chunk[0].charAt(0) === "|" && c.indexOf("|") < 0) { chunk = [c]; top = j; }
        }
        /* los beneficios empiezan en su propia línea ("($0 Deductible / …"):
           el plan es la primera línea de arriba que no es menú ni botón
           ("myBlue Essentials Silver 27M07-01C" / "Go to my plan benefits"),
           o solo su código, con el nombre más arriba */
        if (chunk[0].charAt(0) === "(") {
          for (var b = top - 1; b >= 0 && b >= top - 3; b--) {
            var line = nameCell(doc.lines[b]);
            if (line === null) { continue; }
            if (line && (namePart(line) || planCode(line))) { chunk.unshift(line); top = b; }
            break;
          }
        }
        /* antes del paréntesis solo queda el código del plan ("27M07-01C"):
           el nombre está en la línea de arriba ("myBlue Essentials Silver") */
        var pre = chunk[0].split("(")[0].trim();
        if (chunk[0].indexOf("(") !== 0 && planCode(pre)) {
          for (var a = top - 1; a >= 0 && a >= top - 3; a--) {
            var above = nameCell(doc.lines[a]);
            if (above === null) { continue; }
            if (above && namePart(above)) { chunk.unshift(above); }
            break;
          }
        }
        parts = chunk;
      }
      /* fuera los beneficios entre paréntesis (traen $ o /, y pueden quedar
         sin cerrar); un paréntesis del nombre se queda: "myBlue Bronze (HSA) 2129" */
      var name = parts.join(" ").replace(/\s*\([^()]*[$\/][^()]*(\)|$)/g, "").replace(/\s*\([^()]*$/, "")
        .replace(/\s+/g, " ").replace(/[\s,;\-–]+$/, "").trim();
      /* con "|", el plan es lo de antes del primero */
      if (name.indexOf("|") > 0) { name = name.split("|")[0].trim(); }
      return { id: m[1] + (m[2] ? "-" + m[2] : ""), name: name.length > 4 ? name : "", at: i };
    }
    return null;
  }

  /* Con la ventana angosta, la fila del miembro se parte en dos: arriba el
     nombre y "Jan 1,  Dec 31,", y una o dos líneas abajo el apellido y los
     años ("Vidal   2027   2027"). Se juntan en una sola fila. */
  var ROW_NO_YEAR = /^(.*?\S)\s{2,}([A-Za-z]{3,9}\.?\s+\d{1,2},)\s{2,}([A-Za-z]{3,9}\.?\s+\d{1,2},)(\s.*)?$/;
  var ROW_YEARS = /^\s*(.*?)\s*\b(20[2-4]\d)\s{2,}(20[2-4]\d)\s*$/;
  /* O las fechas arriba, el nombre en medio y los años abajo:
     "Jan 1,  Dec 31," / "Ramon De La Paz   Remove" / "2027   2027". */
  var ROW_DATES = /^\s*([A-Za-z]{3,9}\.?\s+\d{1,2},)\s{2,}([A-Za-z]{3,9}\.?\s+\d{1,2},)\s*$/;
  function memberRows(lines) {
    var out = [];
    for (var i = 0; i < lines.length; i++) {
      var top = lines[i].match(ROW_DATES), yy = top && lines[i + 2] ? lines[i + 2].match(ROW_YEARS) : null;
      if (yy && !yy[1] && U.collapse(lines[i + 1])) {
        var who = lines[i + 1].replace(/\s{2,}(remove|eliminar|quitar)\s*$/i, "").trim();
        out.push(who + "   " + top[1] + " " + yy[2] + "   " + top[2] + " " + yy[3]);
        i += 2;
        continue;
      }
      var m =lines[i].match(ROW_NO_YEAR), y = null, j;
      for (j = i + 1; m && !y && j < lines.length && j <= i + 2; j++) { y = lines[j].match(ROW_YEARS); }
      if (!y) { out.push(lines[i]); continue; }
      out.push(m[1] + (y[1] ? " " + y[1] : "") + "   " + m[2] + " " + y[2] + "   " + m[3] + " " + y[3]);
      i = j - 1;
    }
    return out;
  }

  /* Nombres (en mayúsculas, sin repetir) y fechas de la tabla de miembros:
     el nombre va seguido de las fechas de cobertura */
  function planMembers(lines) {
    var names = [], dates = [];
    memberRows(lines).forEach(function (l) {
      var ds = datesIn(l);
      if (!ds.length) { return; }
      var name = vFullName(l.slice(0, ds[0].index));
      if (!name) { return; }
      name = name.toUpperCase();
      if (names.indexOf(name) < 0) { names.push(name); }
      ds.forEach(function (d) { dates.push(d.value); });
    });
    return { names: names, dates: dates };
  }

  /* Lo que paga el cliente por un plan; si no aparece, prima menos crédito */
  function planPay(doc) {
    var pay = after(doc, [/\bYou\s*pay\b/i, /Usted\s*paga/i, /\bYour\s*(monthly\s*)?(payment|cost|premium)\b/i, /(Prima|Monto)\s*a\s*pagar/i], vMoney, 1);
    if (!pay) {
      var total = U.moneyNumber(after(doc, [/\b(Base|Total|Full|Monthly)\s*premium\b/i, /Prima\s*(total|mensual|base)/i, /^\s*Premium\b(?!\s*tax)/i], vMoney, 1));
      var credit = U.moneyNumber(after(doc, [/Premium\s*tax\s*credit/i, /\bAPTC\b/, /Cr[eé]dito\s*(fiscal|tributario)/i], vMoney, 1)) || 0;
      if (total !== null) { pay = U.parseMoney(Math.max(0, total - credit)); }
    }
    return pay;
  }

  /* Una aplicación del Mercado puede tener varios grupos de cobertura (un
     hijo adulto en los taxes de su madre, o hijos sin sus padres): cada
     uno es un plan aparte en la misma página, con su Plan ID, lo que paga
     y sus miembros. Con uno solo no hay grupos.
     - Un plan dental (bajo el encabezado "Dental" o con dental en el
       nombre) no es un grupo de cobertura.
     - Cada persona está en un solo grupo: otra tarjeta con los mismos
       miembros (un plan terminado junto al nuevo) no es otro grupo. */
  /* el encabezado de la sección, solo en la línea o después del menú de la
     izquierda con 2+ espacios ("Ambetter Health", con uno, es la compañía) */
  var PLAN_SECTION = /(?:^|\s{2,})(health|salud|dental)\s*$/i;
  function planGroups(doc) {
    /* manda el encabezado; el nombre del plan solo si no hay encabezado (un
       plan de salud puede incluir "Adult Dental" en el nombre) */
    var found = [], p, start = 0, section = "";
    while ((p = planAboveId(doc, start))) {
      for (var i = start; i < p.at; i++) {
        var h = PLAN_SECTION.exec(doc.lines[i]);
        if (h) { section = /dental/i.test(h[1]) ? "dental" : "health"; }
      }
      found.push({ b: p, dental: section ? section === "dental" : /\bdental\b/i.test(p.name || "") });
      start = p.at + 1;
    }
    var seen = [], groups = [];
    found.forEach(function (x, k) {
      if (x.dental) { return; }
      /* cada tarjeta termina donde empieza la siguiente, dental o no */
      var b = x.b, end = k + 1 < found.length ? found[k + 1].b.at : doc.lines.length;
      var sub = makeDoc(doc.lines.slice(b.at, end).join("\n")), miembros = planMembers(sub.lines).names;
      if (miembros.length && miembros.every(function (m) { return seen.indexOf(m) >= 0; })) { return; }
      miembros.forEach(function (m) { seen.push(m); });
      groups.push({ plan: b.name, planId: b.id, prima: planPay(sub) || "", compania: carrierIn("oc", b.name + "\n" + sub.flat), miembros: miembros });
    });
    return groups.length < 2 ? [] : groups;
  }

  /* Las celdas de una línea sin las del menú de la izquierda, y el texto así
     de toda la página: un título puede partirse con el menú en medio */
  var STOP_MENU = /^(my plans & programs|my application)$/i;
  function mainCells(l) {
    return l.trim().split(/\s{2,}|\t/).filter(function (c) { return c && !PLAN_SKIP.test(c) && !STOP_MENU.test(c); });
  }
  /* la página dice la frase (re global) y no como condición: "If you’ve…" */
  function pageSays(doc, re) {
    var text = doc.lines.map(function (l) { return mainCells(l).join(" "); }).join(" ").replace(/\s+/g, " "), m;
    while ((m = re.exec(text))) {
      if (!/\bif $/i.test(text.slice(0, m.index))) { return { m: m, text: text }; }
    }
    return null;
  }
  /* El año del título "You've stopped your Marketplace coverage for 2027" */
  function stoppedYear(doc) {
    var s = pageSays(doc, /\byou(?:['’]ve| have) stopped your marketplace coverage for (20[2-4]\d)\b/ig);
    return s ? s.m[1] : "";
  }
  /* Sin ese título, lo dicen las tarjetas: "Active until Dec 31, 2026" es que
     no habrá cobertura en 2027 (lo confirmó la agencia: siempre es así). Solo
     cuando ninguna tarjeta de salud sigue "Active" o empieza; las dentales no
     cuentan */
  var CARD_STATUS = /^(active( until .+)?|initial enrollment|unpaid binder|pending( \w+){0,2})$/i;
  var UNTIL_YEAR_END = /^active until dec(?:ember|\.)? 31, (20[2-4]\d)$/i;
  function endingYear(doc) {
    var dental = false, ends = "", stays = false;
    var lines = doc.lines.filter(function (l) { return mainCells(l).length; });
    lines.forEach(function (l, i) {
      /* el encabezado es el que tiene una tarjeta debajo: un nombre de plan
         partido puede dejar "Dental" solo en su línea */
      var heading = PLAN_SECTION.exec(l);
      if (heading && mainCells(lines[i + 1] || "").some(function (c) { return CARD_STATUS.test(c) || ENDED_RE.test(c); })) {
        dental = /dental/i.test(heading[1]);
      }
      mainCells(l).forEach(function (cell) {
        if (dental || !CARD_STATUS.test(cell)) { return; }
        var until = UNTIL_YEAR_END.exec(cell);
        if (until) { ends = until[1] > ends ? until[1] : ends; } else { stays = true; }
      });
    });
    return ends && !stays ? String(+ends + 1) : "";
  }

  /* "You've successfully canceled all your coverage": la cobertura del año
     termina en una fecha ("Your coverage will end on …"). Cuentan las
     tarjetas que terminan ese día; las que terminaron antes se cambiaron por
     otra. Las personas están en "Coverage record", solo con el nombre */
  var ENDED_RE = /^ended on\s+(.+)$/i;
  var RECORD_ROW = /^\s*([A-Z][a-z]{2,8})\.?\s+(\d{1,2})\s*[–—-]\s*[A-Z][a-z]{2,8}\.?\s+\d{1,2},/;
  var NAME_CELL = /^[A-Za-zÁÉÍÓÚÑÜáéíóúñü][A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-, ]*$/;
  var NOT_NAME = /^(members|credit|premium tax|premium|coverage dates|you pay|coverage record|mailing address)$/i;
  function endedHead(l) {
    var cells = mainCells(l || "");
    return cells.length ? cells[0].match(ENDED_RE) : null;
  }
  function endedCard(card, year) {
    var c = { end: card.end, plan: "", planId: "", tel: "", start: "", miembros: [] };
    /* cells: las celdas de nombre del "Coverage record" (antes no: "Ambetter
       Health" también son letras); periods: dónde va la fecha de cada uno */
    var name = [], cells = [], periods = [], record = false, at = -1;
    card.lines.forEach(function (l, i) {
      var id = l.match(HIOS_RE), from = l.match(RECORD_ROW);
      if (id && at < 0) { at = i; c.planId = id[1] + (id[2] ? "-" + id[2] : ""); }
      if (at < 0) { mainCells(l).forEach(function (x) { if (!/^you pay\b/i.test(x)) { name.push(x); } }); return; }
      var tel = !c.tel && /(?:^|\s)(?:1[-.\s]?)?\(?([2-9]\d{2})\)?[-.\s]?(\d{3})[-.\s](\d{4})(?=\s|$)/.exec(l);
      if (tel) { c.tel = "(" + tel[1] + ") " + tel[2] + "-" + tel[3]; }
      if (from) {
        periods.push(cells.length);
        var start = U.parseDate(from[1] + " " + from[2] + ", " + year) || U.parseDateWords(from[1] + " " + from[2] + ", " + year);
        if (start && !c.start) { c.start = start; }
      }
      if (from || /\bcoverage (record|dates)\b/i.test(l)) { record = true; }
      if (record) {
        mainCells(l).forEach(function (x) { if (NAME_CELL.test(x) && !NOT_NAME.test(x)) { cells.push(x); } });
      }
    });
    c.plan = U.collapse(name.join(" "));
    /* los del último periodo: quienes tienen la póliza al terminar. La tabla
       centra cada celda, así que con tres o más los primeros nombres quedan
       sobre la fecha: con varios periodos, el último empieza después del
       último nombre sin coma (el que cierra la lista anterior) */
    var first = 0;
    for (var k = periods.length > 1 ? periods[periods.length - 1] - 1 : -1; k >= 0; k--) {
      if (!/,$/.test(cells[k])) { first = k + 1; break; }
    }
    if (periods.length) {
      c.miembros = cells.slice(first).join(" ").split(",").map(function (n) { return U.collapse(n).toUpperCase(); }).filter(Boolean);
    }
    var doc = makeDoc(card.lines.join("\n"));
    c.prima = planPay(doc) || "";
    c.compania = carrierIn("oc", c.plan + "\n" + doc.flat);
    /* manda el encabezado de la sección; sin encabezado, el nombre del plan */
    c.dental = card.section ? card.section === "dental" : /\bdental\b/i.test(c.plan);
    return c;
  }
  function terminatedPlans(doc) {
    var said = pageSays(doc, /\byou(?:['’]ve| have) successfully canceled all your coverage\b/ig);
    if (!said) { return null; }
    var cards = [], card = null, section = "";
    var lines = doc.lines.filter(function (l) { return l.trim(); });
    lines.forEach(function (l, i) {
      /* "Health" o "Dental" sobre una tarjeta: empieza otra sección (una
         compañía partida en "Ambetter" / "Health" no lleva "Ended on" debajo) */
      var heading = PLAN_SECTION.exec(l);
      if (heading && endedHead(lines[i + 1])) {
        section = /dental/i.test(heading[1]) ? "dental" : "health";
        card = null;
        return;
      }
      var head = endedHead(l), d = head && datesIn(head[1])[0];
      if (d) { card = { end: d.value, section: section, lines: [] }; cards.push(card); return; }
      if (/\bContact us\b/.test(l)) { card = null; }
      if (card) { card.lines.push(l); }
    });
    var will = said.text.match(/your coverage will end on ([A-Za-z]+\.? \d{1,2}, 20\d\d)/i);
    var end = will ? (datesIn(will[1])[0] || {}).value : "";
    if (!end) {
      end = cards.filter(function (c) { return c.section !== "dental"; }).map(function (c) { return c.end; })
        .sort(function (a, b) { return sortKey(a) < sortKey(b) ? -1 : 1; }).pop() || "";
    }
    if (!end) { return null; }
    var year = end.slice(-4);
    var now = cards.filter(function (c) { return c.end === end; }).map(function (c) { return endedCard(c, year); })
      .filter(function (c) { return !c.dental; });
    var f = {};
    var first = now[0] || { plan: "", planId: "", tel: "", miembros: [] };
    if (first.plan) { f.plan = first.plan; }
    if (first.planId) { f.planId = first.planId; }
    if (first.tel) { f.telCompania = first.tel; }
    if (now.length && now.every(function (c) { return c.prima; })) {
      f.prima = U.parseMoney(Math.round(now.reduce(function (s, c) { return s + U.moneyNumber(c.prima) * 100; }, 0)) / 100);
    }
    f.appId = appId(doc);
    f.compania = first.compania || carrierIn("oc", doc.flat);
    f.anio = year;
    var starts = now.map(function (c) { return c.start; }).filter(Boolean).sort(function (a, b) { return sortKey(a) < sortKey(b) ? -1 : 1; });
    if (starts.length) { f.efectiva = starts[0]; }
    /* si la cobertura no llegó a empezar es Cancelada; si no, Terminada */
    if (starts.length && sortKey(end) < sortKey(starts[0])) {
      f.cancelacion = "cancelled";
    } else {
      f.cancelacion = "terminated"; f.procesoCancel = "cambio"; f.fechaTermino = end;
    }
    var owner = "";
    doc.lines.slice(0, 8).forEach(function (l) {
      var o = l.match(/^\s*([A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-]+(?: [A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-]+){0,2})\s+Men[uú]\s*$/i);
      if (o && !owner) { owner = U.stripAccents(o[1]).toUpperCase(); }
    });
    var names = [];
    now.forEach(function (c) { c.miembros.forEach(function (n) { if (names.indexOf(n) < 0) { names.push(n); } }); });
    var mine = owner ? names.filter(function (n) { return U.stripAccents(n) === owner; })[0] : "";
    if (mine) { names.splice(names.indexOf(mine), 1); names.unshift(mine); f.nombreCuenta = owner; }
    else if (owner && names.length) { f.titularCuenta = owner; }
    /* aquí no hay apellidos: así se compara con el caso (docConflicts) */
    if (f.nombreCuenta || f.titularCuenta) { f.soloPila = true; }
    if (names.length) { f.miembros = names.join("\n"); }
    if (now.length > 1) {
      f.grupos = now.map(function (c) { return { plan: c.plan, planId: c.planId, prima: c.prima, compania: c.compania, miembros: c.miembros }; });
    }
    return f;
  }

  /* "Medicaid and CHIP coverage": la tabla Member / Eligibility/status de
     quienes el Mercado envía a la agencia del estado ("Florida Medicaid
     (Coverage) - State agency will contact you"). El nombre puede seguir en
     las líneas de abajo, en su columna, y "Remove" puede ir en otra línea.
     Quien el estado dijo que no ("Not eligible") no cuenta. */
  var STATE_HEAD = /^\s*(?:Member|Miembro)(?:\s{2,}|\t)(?:Eligibility|Elegibilidad)\s*\/\s*(?:status|estado|estatus)\b/i;
  var STATE_DENIED = /\b(?:not eligible|ineligible|denied|no (?:es )?elegible|denegad[oa]|negad[oa])\b/i;
  var WORDS_ONLY = /^[A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-]+(?: [A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-]+)*$/;
  /* al margen, un estado empieza con el programa del estado ("Florida
     Medicaid (Limited benefits", "Florida KidCare (CHIP)") o sigue en
     minúscula ("coverage) - State agency will contact", "you"); un nombre
     empieza en mayúscula, y una frase ("Learn more about Medicaid") no es
     ninguno de los dos: termina la tabla */
  var STATUS_START = /^(?:[A-Z][a-z]+\s+){1,2}(?:Medicaid|KidCare|CHIP)\b[^()]*\(/;
  function stateCell(c, at) { return c.col >= at || STATUS_START.test(c.text) || /^[a-z(]/.test(c.text); }
  function stateMembers(doc) {
    var h = -1;
    for (var i = 0; i < doc.lines.length && h < 0; i++) { if (STATE_HEAD.test(doc.lines[i])) { h = i; } }
    if (h < 0) { return []; }
    var at = cellsAt(doc.lines[h])[1].col - 2, rows = [], cur = null;
    /* un salto de página deja líneas en blanco: no cortan la tabla. La
       termina la primera línea que no es de ella ("Contact us", "Learn more
       about Medicaid"): sin estado y sin un nombre en su columna */
    for (var k = h + 1; k < doc.lines.length; k++) {
      var l = doc.lines[k];
      if (/^\s*(Contact us|Cont[aá]ctenos)\b/i.test(l)) { break; }
      var cs = cellsAt(l).filter(function (c) { return !/^(remove|quitar|eliminar)$/i.test(c.text); });
      if (!cs.length) { continue; }
      /* el lector puede dejar el estado al margen, antes del nombre
         ("Florida Medicaid (Limited benefits" / "Ana Sandoval" / "coverage)
         - State agency…" / "Garcia" / "you"): se reconoce por lo que dice */
      var said = function (c) { return stateCell(c, at); };
      var name = cs.filter(function (c) { return !said(c); }).map(function (c) { return c.text; }).join(" ");
      var status = cs.filter(said).map(function (c) { return c.text; }).join(" ");
      var program = /\b(medicaid|chip|kidcare)\b/i;
      if (program.test(status) && vName(name)) { cur = { name: name, status: status }; rows.push(cur); continue; }
      /* un estado nuevo sin nombre: el nombre viene en las líneas de abajo */
      if (program.test(status) && !name && (!cur || program.test(cur.status))) { cur = { name: "", status: status }; rows.push(cur); continue; }
      var more = !!name && WORDS_ONLY.test(name) && !!vName(name);
      if (!cur || (!status && !more)) { if (rows.length) { break; } continue; }
      if (more) { cur.name = U.collapse(cur.name + " " + name); }
      if (status) { cur.status += " " + status; }
    }
    return rows.filter(function (r) { return !STATE_DENIED.test(r.status) && vName(r.name); })
      .map(function (r) { return { nombre: U.collapse(r.name).toUpperCase(), programa: programOf(r.status) }; });
  }

  function extractPlans(doc) {
    var ended = terminatedPlans(doc);
    if (ended) { return ended; }
    var f = {};
    var p = planAboveId(doc);
    if (p && p.name) { f.plan = p.name; }
    if (p) { f.planId = p.id; }
    /* el teléfono de la compañía va debajo del Plan ID, junto a su nombre
       ("1-800-324-4973   Premium …" / "Blue Cross and Blue Shield of NC") */
    for (var t = p ? p.at + 1 : doc.lines.length; t < doc.lines.length && t <= p.at + 4; t++) {
      var tel = /(?:^|\s)(?:1[-.\s]?)?\(?([2-9]\d{2})\)?[-.\s]?(\d{3})[-.\s](\d{4})(?=\s|$)/.exec(doc.lines[t]);
      if (tel) { f.telCompania = "(" + tel[1] + ") " + tel[2] + "-" + tel[3]; break; }
    }
    if (!f.plan) { f.plan = after(doc, [/\bPlan\s*name\b/i, /Nombre del plan/i, /\bSelected\s*plan\b/i], vText(90), 1); }

    /* Prima mensual: lo que paga el cliente; con varios grupos, lo que paga
       el hogar (la suma de los grupos) */
    var groups = planGroups(doc);
    var pay = planPay(doc);
    if (groups.length && groups.every(function (g) { return g.prima; })) {
      pay = U.parseMoney(Math.round(groups.reduce(function (s, g) { return s + U.moneyNumber(g.prima) * 100; }, 0)) / 100);
    }
    if (pay) { f.prima = pay; }
    f.appId = appId(doc);

    /* Tabla de miembros (todos los grupos) */
    var mm = planMembers(doc.lines), names = mm.names, all = mm.dates;
    /* el titular es quien tiene la cuenta: su nombre está arriba a la
       derecha ("Ramon     Menu"), aunque en Members salga después. Ese es su
       nombre de pila, así que también dice dónde empiezan los apellidos:
       "jose miguel     Menu" con "Jose Miguel Pena" es Jose Miguel, Pena */
    var owner = "";
    doc.lines.slice(0, 8).forEach(function (l) {
      var o = l.match(/^\s*([A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-]+(?: [A-Za-zÁÉÍÓÚÑÜáéíóúñü'’\-]+){0,2})\s+Men[uú]\s*$/i);
      if (o && !owner) { owner = U.stripAccents(o[1]).toUpperCase(); }
    });
    var mine = owner ? names.filter(function (n) { return (U.stripAccents(n) + " ").indexOf(owner + " ") === 0; }) : [];
    /* titularPlan: el titular como lo escribe esta página (sus apellidos
       pueden no ser los de Zoho), solo si su nombre de pila lo dice */
    if (mine.length === 1) { names.splice(names.indexOf(mine[0]), 1); names.unshift(mine[0]); f.titularPlan = mine[0]; }
    /* el titular de la cuenta que no aplica (los hijos sin sus padres) no es
       ninguno de los miembros: sigue siendo el titular, y su nombre completo
       viene de otro documento (aquí solo está el de pila) */
    var outside = !!owner && !mine.length && names.length > 0;
    if (outside) { f.titularCuenta = owner; }
    if (names.length) {
      f.miembros = names.join("\n");
      if (!outside) { setName(f, names[0]); }
      var given = owner.split(" ").length, words = names[0].split(" ");
      if (mine.length === 1 && given > 1 && words.length > given) {
        f.nombres = words.slice(0, given).join(" ");
        f.apellidos = words.slice(given).join(" ");
      }
      all.sort(function (a, b) { return sortKey(a) < sortKey(b) ? -1 : 1; });
      f.efectiva = all[0];
    } else {
      f.efectiva = after(doc, [/\b(Coverage\s*)?start\s*date\b/i, /\bEffective\s*date\b/i, /Fecha de inicio/i, /Fecha efectiva/i], vDate, 1);
    }

    var st = doc.flat.match(/(?:^|\n)\s*(?:status:\s*|estado:\s*)?(active|activo|initial enrollment|pending|pendiente|unpaid binder|terminated|cancell?ed|canceled)\s*(?:\n|$)/i);
    if (st) { f.estado = { activo: "Active", pending: "Initial enrollment", pendiente: "Initial enrollment", "initial enrollment": "Initial enrollment" }[st[1].toLowerCase()] || U.titleCase(st[1]).replace("Binder", "binder"); }
    f.compania = carrierIn("oc", (f.plan || "") + "\n" + doc.flat);
    f.anio = planYear(doc) || (f.efectiva ? f.efectiva.slice(-4) : "");
    /* "You've stopped your Marketplace coverage for 2027" (o las tarjetas
       "Active until Dec 31, 2026"): no se renueva. Se cancela la cobertura de
       ese año, que no llega a empezar (Cancelada); las tarjetas de la página
       traen las fechas del año que termina */
    var next = stoppedYear(doc) || endingYear(doc);
    if (next) { f.cancelacion = "cancelled"; f.procesoCancel = "renovacion"; f.anio = next; f.efectiva = "01/01/" + next; }
    if (/healthsherpa/i.test(doc.flat)) { f.plataforma = "HealthSherpa"; }
    else if (/healthcare\.gov|cuidadodesalud\.gov/i.test(doc.flat)) { f.plataforma = "MKPL"; }
    if (groups.length) { f.grupos = groups; }
    /* quienes van a Medicaid o CHIP no piden cobertura del Mercado; quien
       está en un grupo de cobertura sí está inscrito en el plan (Medicaid de
       beneficios limitados va además del plan) */
    /* el estado puede nombrarlo sin el segundo apellido ("Pedro Sandoval"
       por "Pedro Sandoval Quiroga") */
    var inPlan = names.concat.apply(names, groups.map(function (g) { return g.miembros || []; })).map(nameKey);
    var ref = stateMembers(doc).filter(function (r) {
      var k = nameKey(r.nombre);
      return !inPlan.some(function (m) { return m === k || (k.indexOf(" ") > 0 && m.indexOf(k + " ") === 0); });
    });
    if (ref.length) { f.referidos = ref; }
    return f;
  }
  function nameKey(n) { return U.stripAccents(U.collapse(n)).toUpperCase(); }

  /* El NPN debajo de "Agent or Broker": justo después del nombre, o después
     de la agencia y el usuario del agente ("Sol Agency LLC", "agomez74").
     El rótulo de la sección siguiente ("Current health coverage for…") cierra
     el bloque: un número de más abajo no es el NPN. */
  var AOB_END = /\b(?:coverage|cobertura|enrolled|inscrit[oa])\b|^\s*(?:Review|Revise|Revisa)\b/i;
  function aobNumber(doc, labels) {
    var npn = vDigits(5, 12);
    for (var i = 0; i < doc.lines.length; i++) {
      if (!labels.some(function (re) { return re.test(doc.lines[i]); })) { continue; }
      for (var j = i + 1, seen = 0; j < doc.lines.length && seen < 4; j++) {
        var l = doc.lines[j].trim();
        if (!l) { continue; }
        if (AOB_END.test(l)) { break; }
        seen++;
        var v = npn(cleanLead(l));
        if (v) { return v; }
      }
    }
    return "";
  }

  function extractOcApp(doc) {
    var f = {};
    /* la página "Review your application" impresa desde el navegador pone
       el botón "Edit" al final de cada rótulo ("Name     Edit", o con un
       solo espacio: "Agent or Broker Edit"), y en cada página el encabezado
       y el pie del navegador ("1/16/26, 12:38 PM Review your application" y
       la dirección con "5/7"), que pueden caer entre un rótulo y su dato */
    /* ese día es el del App Summary: su archivo lleva ese mes */
    f.fechaApp = appPrintDate(doc);
    doc = makeDoc(doc.lines.filter(function (l) { return !PRINT_FURNITURE.test(l); })
      .map(function (l) { return l.replace(/(\S)\s+(Edit|Editar)$/, "$1"); }).join("\n"));
    f.appId = appId(doc);
    /* el resumen impreso de HealthCare.gov dice el año en el ingreso o en
       los taxes: "Estimated income next year (2027)", "Filing a 2027 tax return" */
    f.anio = planYear(doc) || find(doc, /\bincome next year \((20[2-4]\d)\)/i) || find(doc, /\bFiling a (20[2-4]\d) tax return\b/i);
    personName(doc, f);
    if (!f.nombres) {
      /* "Full name" con el nombre debajo (HealthCare.gov) o al lado
         ("Full name: Mauricio Alvarez Lugo", HealthSherpa) */
      var full = after(doc, [/^\s*Full\s*name\s*:?/i], vPerson, 1);
      if (full) { setName(f, full); }
    }
    f.ingreso = annualIncome(doc);
    f.hogar = after(doc, [/\bHousehold\s*size\b/i, /\bTax\s*household\s*size\b/i, /Tama[nñ]o del hogar/i,
      /Personas en (el|su) hogar/i], vDigits(1, 2), 1);
    /* fecha de nacimiento y dirección del contacto del hogar (el titular):
       sirven de base para saber qué cambió */
    f.dob = after(doc, [/\bDate\s*of\s*birth\b/i, /Fecha\s*de\s*nacimiento/i], vBirth, 1);
    f.direccion = withCity(doc, after(doc, [/\bHome\s*address\b/i, /Direcci[oó]n\s*(de\s*(la\s*)?casa|del\s*hogar|residencial)/i], vAddress, 1));
    /* teléfono y email del contacto del hogar: van a Teléfono y Email del
       titular, y quedan como base para Cambios */
    contactInfo(doc, f);
    if (/healthsherpa/i.test(doc.flat)) { f.plataforma = "HealthSherpa"; }
    else if (/healthcare\.gov|cuidadodesalud\.gov/i.test(doc.flat)) { f.plataforma = "MKPL"; }
    /* el agente o broker que envió la aplicación, con su NPN */
    agentInfo(doc, f);
    if (f.npn && !f.agente) {
      var ag = nameBeforeNpn(doc);
      if (ag) { f.agente = ag.toUpperCase(); }
    }
    /* "Agent or Broker" (o "Certified application counselor" en las de
       2024) con el nombre y el NPN debajo, sin rótulos */
    var AOB = [/^\s*Agent\s*or\s*Broker\s*$/i, /^\s*Agente\s*o\s*corredor\s*$/i,
               /^\s*Certified\s+application\s+counselor\s*$/i,
               /^\s*Consejer[oa]\s+(?:certificad[oa]\s+)?de\s+solicitud(?:es)?(?:\s+certificad[oa])?\s*$/i];
    if (!f.agente) { var aob = after(doc, AOB, vPerson, 1); if (aob) { f.agente = aob.toUpperCase(); } }
    if (!f.npn) { var aobNpn = aobNumber(doc, AOB); if (aobNpn) { f.npn = aobNpn; } }
    var lang = after(doc, [/\bPreferred\s*spoken\s*language\b/i, /\bPreferred\s*(written\s*)?language\b/i, /\bIdioma\s*(preferido|hablado)\b/i], vLang, 1);
    if (lang) { f.idioma = lang; }
    var sep = sepReason(doc);
    if (sep) { f.periodo = "SEP"; f.motivoSep = sep; }
    var ps = householdPeople(doc, f);
    /* HealthSherpa: el agente y el hogar vienen en tablas */
    if (sherpaAgent(doc, f)) { f.plataforma = "HealthSherpa"; }
    if (!ps.length) { ps = sherpaPeople(doc, f); }
    var civil = maritalStatus(doc, f, ps);
    if (civil) { f.estadoCivil = civil; }
    if (ps.length) {
      f.personas = ps;
      /* con una sección por persona, el ingreso y el DOB del titular son los
         de su sección: los primeros del documento pueden ser de otro */
      var tp = ps.filter(function (p) { return p.titular; })[0] || {};
      f.ingreso = tp.ingreso || "";
      f.dob = tp.dob || "";
    }
    return f;
  }

  /* El ingreso anual: el estimado para el año que viene manda; nunca el del
     mes ("This month's total income (November 2026)  $2,600.00"). */
  /* "month" también como lo lee mal el OCR ("rnonth") */
  var MONTHLY = /\b(m|rn)onth|\bmes\b|\bmensual/i;

  /* Teléfono, email y dirección del cliente: se buscan antes del bloque del
     agente, que trae los suyos. */
  var AGENT_BLOCK = /^\s*(Agent|Broker|Agente|Producer)\b|agent\s*or\s*broker|Informaci[oó]n del agente|agente\s*o\s*corredor/i;
  function contactInfo(doc, f) {
    var stop = -1;
    for (var i = 0; i < doc.lines.length; i++) { if (AGENT_BLOCK.test(doc.lines[i])) { stop = i; break; } }
    /* el agente arriba en una tabla (HealthSherpa): se salta su fila */
    var d = stop > 0 ? makeDoc(doc.lines.slice(0, stop).join("\n"))
      : stop === 0 && SHERPA_AGENT.test(doc.lines[0]) ? makeDoc(doc.lines.slice(2).join("\n")) : doc;
    var email = after(d, [/\bE-?mail(\s*address)?\b/i, /Correo\s*electr[oó]nico/i], vEmail, 1);
    var tel = after(d, [/\bPhone\s*number\s*you\s*can\s*be\s*reached\s*at,?(\s*including\s*area\s*code)?\s*:?/i,
      /\bPhone\s*numbers?,?(\s*\(s\))?(\s*including\s*area\s*code)?/i, /\b(Primary\s*)?Phone\b/i, /Tel[eé]fonos?(\s*\(s\))?/i], vPhone, 1);
    if (email) { f.clienteEmail = email; }
    if (tel) { f.clienteTel = tel; }
  }

  /* La dirección completa: la calle en una línea y "Cape Coral, FL 33990-2089"
     (o "Cape Coral FL 33990") en la siguiente. */
  var CITY_LINE = /^([A-Za-zÁÉÍÓÚÑáéíóúñ .'-]+?),?\s+([A-Z]{2}),?\s+(\d{5}(?:-\d{4})?)$/;
  function withCity(doc, street) {
    if (!street || /\b[A-Z]{2},?\s+\d{5}/.test(street)) { return street; }
    for (var i = 0; i + 1 < doc.lines.length; i++) {
      if (!doc.lines[i].trim().endsWith(street)) { continue; }
      var m = doc.lines[i + 1].trim().match(CITY_LINE);
      return m ? street + ", " + m[1] + ", " + m[2] + " " + m[3] : street;
    }
    return street;
  }

  /* Dirección de la aplicación de Medicare. La calle va con su rótulo; la
     ciudad, el estado y el ZIP vienen con sus propios rótulos ("City * : Cape
     Coral", o "City:" y el valor debajo) o en la línea de abajo
     ("Lehigh Acres, FL 33900"). */
  var MC_STREET = [/\bAddress\s*\(?Line\s*1\)?/i, /\bPermanent,?\s*Home\s*Address\b/i, /\bPrimary\s*Address\s*:/i,
    /\b(Home|Residential|Permanent)\s*address\b/i, /\bDirecci[oó]n\s*(residencial|permanente|de\s*residencia)\b/i];
  function vCity(t) { var c = firstCell(t); return /^[A-Za-zÁÉÍÓÚÑáéíóúñ .'-]{2,40}$/.test(c) && !LABELISH.test(c) ? c : ""; }
  function vState(t) { var c = firstCell(t); return /^[A-Z]{2}$/.test(c) ? c : ""; }
  function vZip(t) { var c = firstCell(t); return /^\d{5}(-\d{4})?$/.test(c) ? c : ""; }
  function mcAddress(doc) {
    for (var k = 0; k < MC_STREET.length; k++) {
      for (var i = 0; i < doc.lines.length; i++) {
        if (!MC_STREET[k].test(doc.lines[i])) { continue; }
        var street = after({ lines: doc.lines.slice(i) }, [MC_STREET[k]], vAddress, 1);
        if (!street) { continue; }
        var near = { lines: doc.lines.slice(i, i + 20) };
        var city = after(near, [/^\s*City\b/i], vCity, 1);
        var state = after(near, [/^\s*State\b/i], vState, 1);
        var zip = after(near, [/^\s*Zip(\s*Code)?\b/i], vZip, 1);
        return city && state && zip ? street + ", " + city + ", " + state + " " + zip : withCity(doc, street);
      }
    }
    return "";
  }

  /* "4. Resident Address: 700 Palmetto Rd     Venice     FL     34285" */
  function vAddressRow(t) {
    var cells = String(t || "").trim().split(/\s{2,}|\t/);
    var n = cells.length;
    if (n >= 4 && /^[A-Z]{2}$/.test(cells[n - 2]) && /^\d{5}(-\d{4})?$/.test(cells[n - 1]) && vAddress(cells[0])) {
      return cells[0] + ", " + cells[n - 3] + ", " + cells[n - 2] + " " + cells[n - 1];
    }
    return vAddress(t);
  }
  function annualIncome(doc) {
    var v = afterFirst(doc, [/\bEstimated\s*income\s*next\s*year\b/i, /\bIngresos?\s*estimados?\s*(para\s*)?el\s*pr[oó]ximo\s*a[nñ]o\b/i], vMoney, 1);
    if (v) { return v; }
    var yearly = { lines: doc.lines.map(function (l) { return MONTHLY.test(l) ? "" : l; }) };
    /* "Annual income" es el título: el monto viene debajo de su rótulo */
    return afterFirst(yearly, [/^\s*(Annual|Yearly)\s*income\s*$/i, /^\s*Ingresos?\s*anual(es)?\s*$/i], vMoney, 2) ||
      afterFirst(yearly, [/\b(Expected\s*)?(yearly|annual|total)\s*(household\s*)?income\b/i, /\bHousehold\s*income\b/i,
        /Ingresos?\s*(anual(es)?|total(es)?|del hogar)/i], vMoney, 1);
  }

  /* El nombre del agente justo encima de su NPN ("Full name  Laura Gomez") */
  function nameBeforeNpn(doc) {
    for (var i = 0; i < doc.lines.length; i++) {
      if (!/\bNPN\b|National Producer Number/i.test(doc.lines[i])) { continue; }
      for (var j = i - 1; j >= 0 && j >= i - 3; j--) {
        var n = vPerson(cleanLead(doc.lines[j].replace(/^\s*(Full\s*)?name\b|^\s*Nombre(\s*completo)?\b/i, "")));
        if (n) { return n; }
      }
    }
    return "";
  }

  /* Parentesco: "Luis's spouse" dice qué es esa persona de Luis. */
  var KIN = [[/^(spouse|husband|wife|domestic partner)$/, "Cónyuge"], [/^(child|son|daughter|stepchild|stepson|stepdaughter)$/, "Hijo/a"],
    [/^(parent|mother|father|stepparent|stepmother|stepfather)$/, "Padre/Madre"], [/^(sibling|brother|sister|stepbrother|stepsister)$/, "Hermano/a"]];
  /* y al revés: si el titular es "Sofia's parent", Sofia es su hija */
  var KIN_BACK = { "Cónyuge": "Cónyuge", "Hijo/a": "Padre/Madre", "Padre/Madre": "Hijo/a", "Hermano/a": "Hermano/a" };
  function kinOf(word) {
    var w = String(word || "").toLowerCase();
    for (var i = 0; i < KIN.length; i++) { if (KIN[i][0].test(w)) { return KIN[i][1]; } }
    return w ? "Otro" : "";
  }
  function relations(lines) {
    var out = [];
    lines.forEach(function (l) {
      var m = l.trim().match(/^([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü\-]+)['’]s\s+([a-z]+(?:\s+partner)?)\b/);
      if (m && !/^(tax|ZUZ)$/i.test(m[2])) { out.push({ of: m[1], kin: kinOf(m[2]) }); }
    });
    return out;
  }

  /* Estatus en EE. UU.: ciudadano, o el documento migratorio */
  function usStatus(sec) {
    var c = after(sec, [/\bU\.?\s?S\.?\s*citizen\s*or\s*U\.?\s?S\.?\s*national\b/i, /ciudadano\s*(estadounidense|de\s*(los\s*)?(EE\.?\s?UU|Estados\s*Unidos))/i],
      function (t) { var m = firstCell(t).match(/^(yes|no|s[ií])$/i); return m ? m[1].toLowerCase() : ""; }, 1);
    if (c === "yes" || c === "sí" || c === "si") { return "ciudadano"; }
    if (/I-?551\b|Permanent\s*Resident|Green\s*Card|Residente\s*permanente|Tarjeta\s*verde/i.test(sec.flat)) { return "residente"; }
    if (/I-?766\b|Employment\s*Authori[sz]ation|Autorizaci[oó]n\s*de\s*empleo|Permiso\s*de\s*trabajo/i.test(sec.flat)) { return "permiso"; }
    return "";
  }

  /* Las personas del hogar del resumen de HealthCare.gov: cada una tiene su
     sección, que empieza con su nombre y el rótulo "Name". La primera que
     coincide con el contacto del hogar es el titular. */
  var NAME_LABEL = /^\s*(Name|Nombre)\s*$/i;
  function householdPeople(doc, f) {
    var starts = [];
    doc.lines.forEach(function (l, i) { if (NAME_LABEL.test(l)) { starts.push(i); } });
    var titFirst = U.stripAccents(f.nombres || "").split(" ")[0];
    var applying = coverageList(doc, APPLYING), notApplying = coverageList(doc, NOT_APPLYING);
    var listed = applying.concat(notApplying);
    var people = starts.map(function (s, k) {
      var end = k + 1 < starts.length ? starts[k + 1] - 1 : doc.lines.length;
      var lines = doc.lines.slice(s, end);
      var sec = makeDoc(lines.join("\n"));
      /* la primera línea con texto después de "Name": un salto de página
         puede dejar una línea en blanco en medio */
      var name = after(sec, [NAME_LABEL], vHouseholdName, 1);
      /* el OCR puede leer mal el nombre debajo de "Name" ("Valcria De La
         Paz Ruiz Sato"): si no está en las listas de quién pide cobertura y
         el título de la sección (la línea de arriba) sí, vale el del título */
      var head = s > 0 ? vHouseholdName(cleanLead(doc.lines[s - 1])) : "";
      if (head && listed.indexOf(personKey(name)) < 0 && listed.indexOf(personKey(head)) >= 0) { name = head; }
      var dob = after(sec, [/\bDate\s*of\s*birth\b/i, /Fecha\s*de\s*nacimiento/i], vBirth, 1);
      return { name: name, first: U.stripAccents(name.split(" ")[0]), rel: relations(lines), estatus: usStatus(sec), ingreso: annualIncome(sec), dob: dob,
               sex: after(sec, [SEX_LABEL], vSex, 1), dependiente: after(sec, [TAX_FILING], vTaxFiling, 1) };
    });
    var t = 0;
    for (var i = 0; i < people.length; i++) { if (titFirst && people[i].first.toUpperCase() === titFirst.toUpperCase()) { t = i; break; } }
    var tit = people[t];
    if (tit && tit.sex) { f.genero = tit.sex; }
    return people.map(function (p, i) {
      var o = {};
      if (i === t) {
        o.nombre = U.collapse((f.nombres || "") + " " + (f.apellidos || "")) || p.name.toUpperCase();
        o.titular = true;
      } else {
        if (!p.name) { return null; }
        o.nombre = p.name.toUpperCase();
        var mine = tit && p.rel.filter(function (r) { return r.of.toUpperCase() === tit.first.toUpperCase(); })[0];
        var theirs = tit && tit.rel.filter(function (r) { return r.of.toUpperCase() === p.first.toUpperCase(); })[0];
        var kin = mine ? mine.kin : theirs ? (KIN_BACK[theirs.kin] || "Otro") : "";
        if (kin) { o.parentesco = kin; }
      }
      if (p.dob) { o.dob = p.dob; }
      if (p.estatus) { o.estatus = p.estatus; }
      if (p.ingreso) { o.ingreso = p.ingreso; }
      /* el sexo del titular va en «el cliente / la cliente»; el de los demás, a la hoja de cambios */
      if (!o.titular && p.sex) { o.sexo = p.sex; }
      /* "Applying / Not applying for health coverage" del hogar */
      var key = personKey(p.name);
      if (notApplying.indexOf(key) >= 0) { o.cobertura = false; }
      else if (applying.indexOf(key) >= 0) { o.cobertura = true; }
      /* "Will be claimed as a tax dependent" o "Filing a tax return" */
      if (p.dependiente) { o.dependiente = p.dependiente === "si"; }
      return o;
    }).filter(Boolean);
  }

  /* el encabezado del navegador dice el día en que se imprimió la página */
  var PRINT_DATE = /^\s*(\d{1,2}\/\d{1,2}\/\d{2,4}),?\s+\d{1,2}:\d{2}\s*[AP]M\s+(?:Review your application|Revise su solicitud)\s*$/i;
  /* el resumen que baja de HealthCare.gov lo dice arriba: "…in your
     application as of Monday, November 16th 2026 at 10:05 AM" (la fecha
     puede seguir en la línea de abajo) */
  var AS_OF = /\bapplication\s+as\s+of\s+(?:[A-Za-z]+day,?\s+)?([A-Za-z]{3,12}\.?\s+\d{1,2}(?:st|nd|rd|th)?,?\s+\d{4})/i;
  function appPrintDate(doc) {
    var out = "";
    doc.lines.some(function (l) { var m = l.match(PRINT_DATE); out = m ? U.parseDate(m[1]) : ""; return !!out; });
    if (!out) { var m = AS_OF.exec(doc.flat); out = m ? U.parseDateWords(m[1]) : ""; }
    return out;
  }
  /* El día en que se hizo un App Summary ("appsummary") o una carta de
     elegibilidad ("eligibility"), del texto del documento; vacío si no lo
     dice. Sirve para renombrar los archivos guardados con el nombre de antes. */
  function docDate(text, kind) {
    var doc = makeDoc(String(text || ""));
    return kind === "eligibility" ? noticeDate(noticePart(doc)) : appPrintDate(doc);
  }
  /* El año del plan que dice un App Summary ("appsummary") o una carta de
     elegibilidad ("eligibility"), como lo llena la nota; vacío si no lo dice
     o el texto es de otro documento */
  function docPlanYear(text, kind) {
    var r = extract(String(text || ""), "document.pdf", "oc");
    var y = r && r.fields && r.fields.anio;
    return r && r.type === (kind === "eligibility" ? "oc_elig" : "oc_app") && /^20\d{2}$/.test(y || "") ? y : "";
  }
  var PRINT_FURNITURE = /^\s*(\d{1,2}\/\d{1,2}\/\d{2,4},?\s+\d{1,2}:\d{2}\s*[AP]M\s+(Review your application|Revise su solicitud)\s*$|https?:\/\/\S+\s+\d+\/\d+\s*$)/i;

  /* Quién pide cobertura: los nombres debajo de "Applying for health
     coverage" y de "Not applying for health coverage", hasta el título de la
     primera persona (la línea antes de "Name"). */
  var APPLYING = /^\s*(Applying for (health )?coverage|Solicita\w*\s+cobertura(\s+m[eé]dica|\s+de salud)?)\s*$/i;
  var NOT_APPLYING = /^\s*(Not applying for (health )?coverage|No\s+(est[aá]n?\s+)?solicita\w*\s+cobertura(\s+m[eé]dica|\s+de salud)?)\s*$/i;
  function coverageList(doc, label) {
    var out = [];
    for (var i = 0; i < doc.lines.length; i++) {
      if (!label.test(doc.lines[i])) { continue; }
      for (var j = i + 1; j < doc.lines.length; j++) {
        var l = doc.lines[j].trim();
        if (/^(Edit|Editar)$/i.test(l) || !l) { continue; }
        if (APPLYING.test(l) || NOT_APPLYING.test(l) || /^\s*(Name|Nombre)\s*$/i.test(doc.lines[j + 1] || "")) { break; }
        var name = vHouseholdName(cleanLead(l));
        if (!name) { break; }
        out.push(personKey(name));
      }
      break;
    }
    return out;
  }
  /* "Tax filing status": "si" si lo reclaman como dependiente, "no" si declara */
  var TAX_FILING = /^\s*(Tax\s*filing\s*status|Estado\s*(de\s*)?(la\s*)?declaraci[oó]n)\b/i;
  function vTaxFiling(t) {
    var c = String(t || "").trim();
    if (/claimed as a (tax )?dependent|reclamad[oa] como dependiente|dependiente (de impuestos|tributario)/i.test(c)) { return "si"; }
    if (/^(filing|will file|presentar[aá]|declarar[aá])\b/i.test(c)) { return "no"; }
    return "";
  }

  /* Las líneas entre un título y el siguiente */
  function linesBetween(doc, from, to) {
    var s = -1;
    for (var i = 0; i < doc.lines.length; i++) {
      if (s < 0) { if (from.test(doc.lines[i])) { s = i + 1; } }
      else if (to.test(doc.lines[i])) { return doc.lines.slice(s, i); }
    }
    return s < 0 ? [] : doc.lines.slice(s);
  }
  function cellsOf(l) { return String(l || "").trim().split(/\s{2,}|\t/); }
  /* HealthSherpa escribe la fecha de nacimiento "1989-09-01" */
  function isoBirth(c) {
    var m = String(c || "").trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
    return m ? U.parseDate(m[2] + "/" + m[3] + "/" + m[1]) : vBirth(c);
  }
  function personKey(name) { return U.collapse(U.stripAccents(name || "")).toUpperCase(); }

  /* HealthSherpa pone el agente arriba, en una tabla:
     "AGENT  LICENSE #  PHONE  EMAIL" y debajo su fila. */
  var SHERPA_AGENT = /^\s*AGENT\s{2,}(LICENSE|NPN)\b/i;
  function sherpaAgent(doc, f) {
    for (var i = 0; i + 1 < doc.lines.length; i++) {
      if (!SHERPA_AGENT.test(doc.lines[i])) { continue; }
      var cells = cellsOf(doc.lines[i + 1]);
      var name = vPerson(cells[0]), num = String(cells[1] || "").match(/^#?\s*(\d{5,12})$/);
      if (name) { f.agente = name.toUpperCase(); }
      if (num) { f.npn = num[1]; }
      return true;
    }
    return false;
  }

  /* El hogar de HealthSherpa: una fila por persona en "Household members"
     ("Mauricio Alvarez Lugo  1989-09-01  ***-**-3069  Self  Male  No  Yes";
     el parentesco es con el titular, "Self"), y su ingreso en "Income
     summary" (el último monto, "Expected income in 2026"; el otro es del mes). */
  function sherpaPeople(doc, f) {
    var rows = [];
    linesBetween(doc, /^\s*Household\s*members\s*$/i, /^\s*Household\s*(income|deductions)\b|^\s*Income\s*summary\b/i).forEach(function (l) {
      var cells = cellsOf(l), d = -1;
      for (var i = 1; i < cells.length; i++) { if (isoBirth(cells[i])) { d = i; break; } }
      var name = d > 0 ? vPerson(cells.slice(0, d).join(" ")) : "";
      if (!name) { return; }
      var sex = "", rel = "";
      cells.slice(d + 1).forEach(function (c) {
        if (!sex && vSex(c)) { sex = vSex(c); return; }
        if (!rel && /^[A-Za-z][A-Za-z ]*$/.test(c) && !/^(yes|no)$/i.test(c)) { rel = c.toLowerCase(); }
      });
      rows.push({ name: name, dob: isoBirth(cells[d]), sex: sex, rel: rel });
    });
    if (!rows.length) { return []; }
    var income = {};
    linesBetween(doc, /^\s*Income\s*summary\s*$/i, /^\s*Basic\s*household\b|^\s*Additional\s*questions\b/i).forEach(function (l) {
      var cells = cellsOf(l), money = cells.map(vMoney).filter(Boolean);
      var name = money.length >= 2 ? vPerson(cells[0]) : "";
      if (name) { income[personKey(name)] = money[money.length - 1]; }
    });
    if (!f.hogar) { f.hogar = String(rows.length); }
    var t = 0;
    for (var i = 0; i < rows.length; i++) { if (rows[i].rel === "self") { t = i; break; } }
    if (rows[t].sex) { f.genero = rows[t].sex; }
    return rows.map(function (r, i) {
      var o = {};
      if (i === t) {
        o.nombre = U.collapse((f.nombres || "") + " " + (f.apellidos || "")) || r.name.toUpperCase();
        o.titular = true;
      } else {
        o.nombre = r.name.toUpperCase();
        if (r.rel) { o.parentesco = kinOf(r.rel); }
      }
      if (r.dob) { o.dob = r.dob; }
      var inc = income[personKey(r.name)];
      if (inc) { o.ingreso = inc; }
      if (!o.titular && r.sex) { o.sexo = r.sex; }
      return o;
    });
  }

  /* Estado civil del titular, para el Consent. HealthCare.gov lo dice en su
     sección ("Marital status  Married to Denis…", "Single"); si no, se
     interpreta: con cónyuge en el hogar o taxes en conjunto está casado, y un
     hogar leído del documento sin ninguno de los dos es soltero. */
  function vMarital(t) {
    var c = firstCell(t).toLowerCase();
    if (/^(married|casad[oa])\b/.test(c)) { return "casado"; }
    if (/^(single|never\s*married|solter[oa])\b/.test(c)) { return "soltero"; }
    if (/^(divorced|divorciad[oa])\b/.test(c)) { return "divorciado"; }
    if (/^(widow(ed|er)?|viud[oa])\b/.test(c)) { return "viudo"; }
    if (/^(separated|separad[oa])\b/.test(c)) { return "separado"; }
    return "";
  }
  function maritalStatus(doc, f, ps) {
    var starts = [];
    doc.lines.forEach(function (l, i) { if (/^\s*(Name|Nombre)\s*$/i.test(l)) { starts.push(i); } });
    var sections = starts.map(function (s, k) { return doc.lines.slice(s, k + 1 < starts.length ? starts[k + 1] : doc.lines.length); });
    /* la sección del titular: la que lleva su nombre de pila, o la primera */
    var first = U.stripAccents(f.nombres || "").split(" ")[0].toUpperCase();
    var titular = sections.filter(function (sec) { return first && U.stripAccents(sec[1] || "").trim().toUpperCase().indexOf(first) === 0; })[0] || sections[0];
    var said = titular ? after(makeDoc(titular.join("\n")), [/^\s*Marital\s*status\b/i, /^\s*Estado\s*civil\b/i], vMarital, 1) : "";
    if (said) { return said; }
    if (ps.some(function (p) { return p.parentesco === "Cónyuge"; })) { return "casado"; }
    if (/\b(joint|jointly|en conjunto|conjunta)\b[^\n]{0,40}\btax|\btax return jointly\b|\bfiling jointly\b/i.test(doc.flat)) { return "casado"; }
    return ps.length ? "soltero" : "";
  }

  /* El idioma del cliente: decide la plantilla del Consent y del SOA */
  function vLang(t) {
    var c = firstCell(t).toLowerCase();
    if (/^(spanish|espa[nñ]ol)$/.test(c)) { return "es"; }
    if (/^(english|ingl[eé]s)$/.test(c)) { return "en"; }
    return "";
  }

  /* El motivo del SEP: el evento que pasó "on or after" la fecha; los que no
     pasaron dicen "did not", "was not". */
  var SEP_EVENTS = [[/\blos[te]\b.*\bcoverage\b/i, "Pérdida de cobertura"], [/\bmarried\b/i, "Matrimonio"],
    [/\bimmigration\s*status\b/i, "Nuevo estatus migratorio o ciudadanía"], [/\badopted\b|\bfoster\b|\bbirth\b|\bbaby\b/i, "Nacimiento o adopción"],
    [/\bmoved\b/i, "Mudanza"], [/\breleased\s*from\s*incarceration\b/i, "Salida de prisión"]];
  function sepReason(doc) {
    var out = [];
    doc.lines.forEach(function (l) {
      if (!/\bon\s*or\s*after\b/i.test(l) || /\b(did|was|were|has|have|is)\s*not\b|^\s*No\s*one\b/i.test(l)) { return; }
      for (var i = 0; i < SEP_EVENTS.length; i++) {
        if (SEP_EVENTS[i][0].test(l)) { if (out.indexOf(SEP_EVENTS[i][1]) < 0) { out.push(SEP_EVENTS[i][1]); } return; }
      }
    });
    return out.join(", ");
  }

  /* "beatriz.diaz@example.com"; uno mal leído por el OCR no pasa, salvo la
     "@" leída como O, Q, E, © o ® delante de un correo conocido: en un email
     en minúsculas sin "@" esa mayúscula solo puede ser la "@"
     ("rodri92Ogmail.com", "rodri92Egmail.com") */
  var WEBMAIL = "(?:gmail|yahoo|hotmail|outlook|icloud|aol|live|msn|ymail)\\.com";
  var OCR_AT = new RegExp("(^|[\\s:<(])([a-z0-9][a-z0-9._%+-]*)[OQE©®](" + WEBMAIL + ")(?=$|[\\s>),;])");
  /* El OCR también puede meter un espacio dentro del email
     ("ana.ruiz1 86Ogmail.com"): si desde el principio de la celda cada pedazo
     tiene una letra y en cada corte hay un número a los dos lados, es un solo
     email. Una frase ("at help@…"), un teléfono o un "Apt3" delante no se
     unen. */
  var AT_PART = new RegExp("@|[OQE©®]" + WEBMAIL);
  var LOCAL_PART = /^[A-Za-z0-9._%+-]*[A-Za-z][A-Za-z0-9._%+-]*$/;
  /* El espacio puede caer justo antes de la "@" ("ana.ruiz7 Ogmail.com"). Solo
     se une si el valor empieza así: un pedazo en minúsculas y la "@" con un
     correo conocido entero. Un rótulo o un apellido en mayúscula, un dominio
     cortado ("@gmail.co m") o la cola de un email partido en otra celda dejan
     el campo vacío. */
  var LOWER_PART = /^[a-z0-9._%+-]*[a-z][a-z0-9._%+-]*$/;
  var AT_WEBMAIL = new RegExp("^[@OQE©®]" + WEBMAIL + "(?=$|[>),;])");
  function joinEmail(cell, first) {
    var p = cell.split(" "), k = 0;
    while (k < p.length && !AT_PART.test(p[k])) { k++; }
    if (!k || k === p.length) { return cell; }
    var atSplit = first && k === 1 && LOWER_PART.test(p[0]) && AT_WEBMAIL.test(p[1]);
    for (var i = 0; i < k && !atSplit; i++) {
      if (!LOCAL_PART.test(p[i]) || !(/\d$/.test(p[i]) && /^\d/.test(p[i + 1]))) { return cell; }
    }
    return [p.slice(0, k + 1).join("")].concat(p.slice(k + 1)).join(" ");
  }
  function vEmail(t) {
    /* las celdas (separadas por dos o más espacios) quedan en los impares */
    var s = String(t || "").split(/(\s{2,}|\t)/).map(function (c, i) { return i % 2 ? c : joinEmail(c, !i); }).join("");
    var m = s.match(/(^|[\s:<(])([A-Za-z0-9][A-Za-z0-9._%+-]*@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,})(?=$|[\s>),;])/);
    if (m) { return m[2].toLowerCase(); }
    m = s.match(OCR_AT);
    if (m) { return m[2] + "@" + m[3]; }
    return bareEmail(String(t || "").split(/\s{2,}|\t/)[0].split(" "));
  }
  /* O el OCR pierde la "@" del todo y deja un espacio ("ana.ruiz7 gmail.com").
     Solo si no hay otro email en el valor, al principio, con un correo
     conocido entero, y si lo de delante parece un usuario de correo: en
     minúsculas, con un número, ".", "_", "+" o "-" en medio. Una palabra
     suelta ("no", "my", "personal") es una frase, no un email. */
  var BARE_WEBMAIL = new RegExp("^(" + WEBMAIL + ")(?=$|[>),;])");
  var BARE_LOCAL = /^(?=.*[a-z])(?=.*[0-9._+-])[a-z0-9][a-z0-9._%+-]*[a-z0-9]$/;
  /* O deja la "@" leída como letra pegada al usuario y el espacio después
     ("ana.ruiz7O gmail.com"): en un pedazo en minúsculas esa mayúscula del
     final solo puede ser la "@", como en OCR_AT */
  var GLUED_AT = /^((?=[a-z0-9._%+-]*[a-z])[a-z0-9](?:[a-z0-9._%+-]*[a-z0-9])?)[OQE©®]$/;
  function bareEmail(p) {
    var d = p.length > 1 && p[1].match(BARE_WEBMAIL), g;
    if (!d) { return ""; }
    if (BARE_LOCAL.test(p[0])) { return p[0] + "@" + d[1]; }
    g = p[0].match(GLUED_AT);
    return g ? g[1] + "@" + d[1] : "";
  }

  /* "Mobile: (305) 555-0147", "305.555.0147", "+1 305-555-0147" -> "(305) 555-0147" */
  function vPhone(t) {
    var c = String(t || "").replace(/^\s*(mobile|cell|home|work|m[oó]vil|celular|casa|trabajo)\s*:?\s*/i, "");
    var m = c.match(/^(?:\+?1[\s.-]?)?\(?([2-9]\d{2})\)?[\s.-]?(\d{3})[\s.-]?(\d{4})\b/);
    /* un 800, 888… es la línea del Mercado o de la compañía, no el cliente */
    if (!m || /^8(00|33|44|55|66|77|88)$/.test(m[1])) { return ""; }
    return "(" + m[1] + ") " + m[2] + "-" + m[3];
  }

  /* una dirección tiene número y calle: "123 Main St, Miami, FL 33101" */
  function vAddress(t) {
    var c = firstCell(t);
    return c.length >= 6 && c.length <= 120 && /\d/.test(c) && /[A-Za-z]{2}/.test(c) && !LABELISH.test(c) ? c : "";
  }

  /* ------------------------------------------------------- Docs Submitted */

  function sameFirst(a, b) {
    var w = function (s) { return U.stripAccents(String(s || "")).trim().split(/\s+/)[0].toUpperCase(); };
    return !!w(a) && w(a) === w(b);
  }

  /* La página dibuja íconos con letras de uso privado (U+E000–U+F8FF)
     pegadas al texto: "Rosa  " seguido del ícono del menú. */
  function noIcons(s) {
    return String(s || "").split("").filter(function (c) { var k = c.charCodeAt(0); return k < 0xE000 || k > 0xF8FF; }).join("");
  }

  /* El nombre de pila de quien abrió la cuenta (el titular): debajo de
     "Logout" o delante de "Menu", arriba de la página. */
  /* puede traer la inicial del segundo nombre: "Raidel A" */
  function accountName(doc) {
    for (var i = 0; i < doc.lines.length && i < 8; i++) {
      var line = noIcons(doc.lines[i]), m = line.match(/^\s*(\S+(?: [A-Z]\.?)?)\s{2,}Menu\s*$/i);
      if (m) { return vName(m[1]); }
      if (/^\s*Log\s?out\b/i.test(line)) {
        var n = firstCell(noIcons(doc.lines[i + 1]));
        return /^\S+(?: [A-Z]\.?)?$/.test(n) ? vName(n) : "";
      }
    }
    return "";
  }

  /* El punto abierto de la lista: "Yanet - You need to send proof of your
     immigration status" o "Confirm Yanet's immigration status   Collapse -".
     Da el nombre de pila y el tipo de documento (como en config.MKPL_DOCS). */
  function openItem(doc) {
    /* el nombre de pila, con la inicial del segundo si la tiene ("Raidel A") */
    var name = "([A-ZÁÉÍÓÚÑ][A-Za-zÁÉÍÓÚÑáéíóúñü'’\\-]*(?: [A-Z]\\.?)?)";
    var m = doc.flat.match(new RegExp("(?:^|\\n)" + name + " - You need to send proof of (?:your )?([^.\\n]+)")) ||
            doc.flat.match(new RegExp("(?:^|\\n)Confirm " + name + "['’]s ([^\\n]+?) Collapse\\b"));
    var kind = m ? DOC_KINDS.filter(function (k) { return k[0].test(m[2]); })[0] : null;
    return kind ? { first: m[1], cat: kind[1] } : null;
  }

  /* El archivo subido, en la tabla "Document Name  Document Type": la agencia
     lo nombra "Apellidos, Nombre - …" y puede quedar partido en dos líneas. */
  function uploadedName(doc, first) {
    for (var i = doc.lines.length - 1; i >= 0; i--) {
      if (!/^\s*Document Name\s{2,}Document Type\b/i.test(doc.lines[i])) { continue; }
      var cells = [];
      for (var j = i + 1; j < doc.lines.length && cells.length < 3; j++) {
        var c = firstCell(noIcons(doc.lines[j]));
        if (c) { cells.push(c); }
      }
      var m = cells.join(" ").match(/^([^,\d]{2,40}),\s*([^,\d\-]{2,40}?)\s+-(?:\s|$)/);
      return m && vLastFirst(m[1] + ", " + m[2]) && sameFirst(m[2], first) ? { last: m[1].trim(), first: m[2].trim() } : null;
    }
    return null;
  }

  /* "Permanent Resident/Green Card" es "Permanent Resident Card, Green Card
     (I-551)" en config.MKPL_DOCS: el que tiene todas sus palabras y menos de más. */
  function docName(cat, text) {
    var words = function (s) { return String(s).toLowerCase().replace(/\([^)]*\)/g, " ").match(/[a-z0-9]+/g) || []; };
    var want = words(text), entry = C.MKPL_DOCS.filter(function (c) { return c.v === cat; })[0], best = "", extra = Infinity;
    (want.length && entry ? entry.docs : []).forEach(function (d) {
      var have = words(d);
      if (want.every(function (w) { return have.indexOf(w) >= 0; }) && have.length - want.length < extra) { best = d; extra = have.length - want.length; }
    });
    return best;
  }

  /* Docs Submitted: la página "Upload documents" del Mercado con el documento
     ya subido. Es del titular si el punto abierto es de quien abrió la cuenta;
     si no, de otra persona del hogar (cónyuge o dependiente). */
  function extractDocsSub(doc) {
    var f = {};
    f.appId = appId(doc) || find(doc, /\bapplication\b[^\n]{0,60}\(ID#:?\s*(\d{8,12})\)/i);
    f.anio = planYear(doc);
    var item = openItem(doc);
    if (!item) { return f; }
    var owner = accountName(doc), up = uploadedName(doc, item.first);
    var x = { cat: item.cat, persona: (up ? up.first + " " + up.last : item.first).toUpperCase() };
    if (owner) { x.titular = sameFirst(owner, item.first); }
    x.enviado = true;
    var sent = docName(item.cat, after(doc, [/^\s*Document type\s*:/i], vText(80), 0));
    if (sent) { x.doc = sent; }
    /* el nombre completo del titular solo aparece cuando el documento es suyo */
    if (x.titular && up) { f.nombres = up.first.toUpperCase(); f.apellidos = up.last.toUpperCase(); }
    f.docs = [x];
    return f;
  }

  /* ----------------------------------------------------------------- pago */

  var CARD_PAY = /card|tarjeta|visa|mastercard|amex|american express|discover/i;
  var BANK_PAY = /checking|savings|bank account|cuenta (de banco|bancaria|corriente|de ahorros)|\bACH\b|routing/i;

  /* El método escrito junto a su rótulo ("Debit - Visa - 0933"); "•••• 8935"
     no dice si es tarjeta o cuenta. */
  function vPayMethod(t) {
    var c = firstCell(t);
    return CARD_PAY.test(c) || /\b(credit|debit|d[eé]bito|cr[eé]dito)\b/i.test(c) ? "Tarjeta CC" : (BANK_PAY.test(c) || /\bbank\b|e-?check/i.test(c) ? "Cuenta de banco" : "");
  }

  /* Fecha del encabezado que pone el navegador al imprimir la página del
     pago: "9/28/26, 1:36 PM   Result" */
  function printDate(doc) {
    var m = (doc.lines[0] || "").match(/^\s*(\d{1,2}\/\d{1,2}\/\d{2,4}),\s+\d{1,2}:\d{2}\s*[AP]M\b/i);
    return m ? U.parseDate(m[1]) : "";
  }

  function extractPay(doc, line) {
    var f = { pagoEstado: "PAYMENT" };
    /* lo pagado; un "Amount" o "Total" suelto solo si no hay rótulo de pago,
       y nunca lo que se debe ("Amount due", "Total premium due") */
    f.pagoMonto = after(doc, [/\bAmount\s*charged\b/i, /\b(Payment\s*amount|Amount\s*paid|Total\s*paid|Total\s*payment)\b/i, /Monto\s*(pagado|del pago)/i,
      /Importe\s*(pagado|del pago)?/i], vMoney, 1) ||
      after(doc, [/^\s*(Amount|Monto|Total)\b(?![^\n]*\b(due|pendiente|a\s*pagar|adeudado)\b)/i], vMoney, 1);
    /* Oscar: "Payment #<código> has been submitted for processing" */
    f.pagoConf = after(doc, [/\b(Confirmation|Reference|Transaction|Receipt)\s*(number|#|no\.?|ID|code)/i,
      /N[uú]mero de (confirmaci[oó]n|referencia|transacci[oó]n)/i, /^\s*Confirmation\s*:/i], vCode(5, 24), 1) ||
      find(doc, /\bPayment\s*#\s?([A-Za-z0-9]{6,64})\s+has been submitted/i);
    f.pagoFecha = afterFirst(doc, [/\bPayment\s*date\b/i, /\bDate\s*(paid|of payment)\b/i, /Fecha\s*(del|de)\s*pago/i,
      /\bPayment\s*Details\b/i, /^\s*(Date|Fecha)\b(?!\s*(of\s*birth|de\s*nacimiento))/i], vDate, 1) || printDate(doc);
    f.pagoMetodo = after(doc, [/\bPayment\s*method\b/i, /M[eé]todo de pago/i], vPayMethod, 1);
    if (!f.pagoMetodo && CARD_PAY.test(doc.flat)) { f.pagoMetodo = "Tarjeta CC"; }
    else if (!f.pagoMetodo && BANK_PAY.test(doc.flat)) { f.pagoMetodo = "Cuenta de banco"; }
    if (/auto\s*pay|autopay|pago autom[aá]tico|recurring/i.test(doc.flat)) {
      if (/(enrolled|enabled|activ[eo]|on)\b[^\n]{0,20}(auto\s*pay|autopay)|(auto\s*pay|autopay|pago autom[aá]tico)[^\n]{0,25}\b(yes|s[ií]|enrolled|enabled|activ[eo]|on)\b|\bPayment\s*Details\s*:?\s*Auto\s*pay/i.test(doc.flat)) { f.autopay = "On"; }
    }
    f.compania = carrierIn(C.CARRIERS[line] ? line : "oc", doc.flat);
    /* el miembro o asegurado, no quien paga ("Name on Account") */
    var who = after(doc, [/^\s*Member(\s*Name)?\b(?!\s*(ID|#|number|services))\s*:?/i, /^\s*Insured\b\s*:?/i], vHolder, 0);
    if (who) { setName(f, who); }
    if (line === "supp") {
      /* el comprobante de Suplementario también dice qué se compró */
      f.producto = suppProduct(doc);
      f.plan = suppPlan(doc);
      f.efectiva = suppDate(doc);
      f.poliza = after(doc, POLICY_LABELS, vCode(5, 24), 1);
    }
    return f;
  }

  /* -------------------------------------------------------- suplementario */

  function productIn(text) {
    var dental = /\bdental\b/i.test(text), vision = /\bvisi[oó]n\b/i.test(text);
    if (/hospital\s*indemnity|indemnizaci[oó]n\s*hospitalaria|hospital\s*(cash|confinement)|fixed\s*indemnity/i.test(text)) { return "Hospital"; }
    if (/\baccident(al)?\b|accidentes/i.test(text) && !dental) { return "Accident"; }
    if (/\bcancer\b|c[aá]ncer|critical\s*illness/i.test(text) && !dental) { return "Cancer"; }
    if (/short[\s-]?term/i.test(text)) { return "Short Term"; }
    if (/\b(term|whole|universal|final expense)\s*life\b|life\s*insurance\s*(application|policy)|seguro de vida/i.test(text)) { return "Life"; }
    if (/international|travel\s*medical|coverage\s*for\s*travel|geo\s*blue|seguro internacional/i.test(text)) { return "International"; }
    if (/discount\s*(medical\s*)?(plan|card|program)|plan de descuento/i.test(text)) { return "Discount Plan"; }
    if (dental && vision && /dental\s*(and|&|\+|y|\/)\s*visi[oó]n/i.test(text)) { return "Dental + Vision"; }
    if (dental) { return "Dental"; }
    if (vision) { return "Vision"; }
    return "";
  }

  var POLICY_LABELS = [/\bPolicy\s*(ID|number|#|no\.?)/i, /\bCertificate\s*(number|#)/i, /N[uú]mero de p[oó]liza/i];

  /* El título manda: "APPLICATION FOR HOSPITAL INDEMNITY INSURANCE". El resto
     del texto nombra otros productos (preguntas de reemplazo, avisos). */
  function suppProduct(doc) {
    var title = "";
    for (var i = 0; i < doc.lines.length && !title; i++) {
      if (/^\s*(?:application|enrollment form|enrollment application) for\b/i.test(doc.lines[i])) { title = firstCell(doc.lines[i]); }
    }
    return productIn(title) || productIn(doc.flat);
  }

  /* Un titular escrito sin rótulo de nombre: "Jose Rondon Vallejo, 3/28/1962" */
  function vHolder(t) { return vPerson(firstCell(t).replace(/,?\s*\d{1,2}\/\d{1,2}\/\d{2,4}\s*$/, "")); }

  /* El titular cuando no hay "First name / Last name": "1. Primary  Apellido,
     Nombre" (Allstate), el bloque "Primary Subscriber" (Cigna) o "Member" (la
     tarjeta). */
  function suppHolder(doc, f) {
    /* el formulario de Short Term pone las casillas del sexo pegadas al
       nombre: "Apellido, Nombre □n M □ F" */
    var lf = after(doc, [/^\s*1\.\s*Primary\b(\s*Proposed)?/i], function (t) {
      return vLastFirst(firstCell(t).replace(/\s*[□☐■☒☑][\s\S]*$/, ""));
    }, 1);
    if (lf) {
      var p = lf.split(/,\s*/);
      f.apellidos = p[0].toUpperCase(); f.nombres = p[1].toUpperCase();
      return;
    }
    var full = after(doc, [/^\s*Primary\s*Subscriber\s*$/i], vPerson, 2) ||
               after(doc, [/^\s*Member\b(?!\s*(ID|#|number|services|since))\s*:?/i, /^\s*Insured\b\s*:?/i], vHolder, 0);
    if (full) { setName(f, full); }
  }

  /* Allstate (Integon), "PERSONS TO BE INSURED": una fila por persona,
     "Apellidos, Nombres  Sexo  Fecha de nacimiento". El titular va debajo de
     "1. Primary Proposed", el cónyuge junto a "2. Spouse/" y cada
     dependiente en su fila "A. Dependents" (su parentesco, si se escribió,
     junto a "list relationship below"). */
  /* El formulario de Short Term pone la misma tabla sin "PERSONS TO BE
     INSURED", bajo "Name  Birthdate": cada dependiente en su fila numerada
     ("3. Dependent 1"), el nombre del cónyuge en la línea de abajo, después
     de "Domestic" ("2. Spouse/ Domestic Partner"), y las casillas del sexo
     ("□n M □ F") pegadas al nombre. */
  var INSURED_HEAD = /^\s*(\d\.\s*Dependent\s+\d+\b|1\.\s*Primary\b(?:\s*Proposed)?|2\.\s*Spouse\b\/?|3\.\s*Dependents?\b|[A-H]\.\s*Dependents?\b)\s*/i;
  var BOX_SEX_RUN = /\s*(?:[□☐■☒☑]\s?[nx✓✔]?\s*[MF][nx✓✔]?(?![A-Za-z])\s*){2}/;
  function unboxSex(s) {
    var run = s.match(BOX_SEX_RUN);
    if (!run) { return s; }
    var b = run[0].match(BOX_SEX);
    return s.slice(0, run.index) + (b ? " " + b[1] + " " : "  ") + s.slice(run.index + run[0].length);
  }
  /* con la columna angosta queda un solo espacio antes del sexo; sin sexo
     hacen falta dos antes de la fecha */
  var INSURED_ROW = /^([^,]+,[^,]+?)(?:\s+([MFmf]|[Mm][Aa][Ll][Ee]|[Ff][Ee][Mm][Aa][Ll][Ee])\s+|\s{2,})(\d{1,2}\/\d{1,2}\/(?:\d{4}|\d{2}))(?!\d)(.*)$/;
  /* la coma y la fecha ya dicen que es una persona: cualquier letra y
     cualquier cantidad de nombres ("Maria de los Angeles") */
  var INSURED_PART = /^\p{L}[\p{L}'’\-]*(?: \p{L}[\p{L}'’\-]*)*$/u;
  function insuredName(t) {
    var p = String(t).normalize("NFC").replace(/\./g, "").split(",").map(U.collapse);
    if (p.length !== 2 || !INSURED_PART.test(p[0]) || !INSURED_PART.test(p[1])) { return ""; }
    /* "Last, First M.I.": un JR escrito tras el nombre va al final */
    var jr = p[1].match(/^(.+?) (JR|SR|II|III|IV)( .*)?$/i);
    return (jr ? jr[1] + (jr[3] || "") + " " + p[0] + " " + jr[2] : p[1] + " " + p[0]).toUpperCase();
  }
  /* junto al renglón y en la columna del SSN puede haber otras cosas
     ("Pending", "None"): solo cuenta una palabra de parentesco */
  var KIN_ES = [[/^(conyuge|esposo|esposa)$/, "Cónyuge"], [/^(hijo|hija|hijastro|hijastra)$/, "Hijo/a"],
    [/^(padre|madre)$/, "Padre/Madre"], [/^(hermano|hermana)$/, "Hermano/a"]];
  var KIN_OTHER = /^(nephew|niece|grand(child|son|daughter|parent|mother|father)|cousin|uncle|aunt|ward|foster ?(child|son|daughter)|sobrin[oa]|niet[oa]|prim[oa]|ti[oa]|abuel[oa])$/;
  function insuredKin(t) {
    var w = U.stripAccents(String(t || "")).toLowerCase().replace(/list\s+relationship\s+below/, " ")
      .replace(/[^a-z]+/g, " ").trim().replace(/^step /, "step");
    var known = KIN.concat(KIN_ES).filter(function (k) { return k[0].test(w); })[0];
    return known ? known[1] : KIN_OTHER.test(w) ? "Otro" : "";
  }
  /* Florida Blue: el titular en su bloque "Personal Details - Nombre,
     Apellido" y cada dependiente en el suyo, "Dependent - Nombre, Apellido",
     con sus rótulos. La tabla "Applicant Information" de arriba parte cada
     nombre en dos líneas, alrededor de la fila de datos. En cada bloque vale
     el primer valor de cada rótulo. */
  var PERSON_BLOCK = /^\s*(Personal\s+Details|Dependent)\s+-\s+\S/i;
  var PERSON_LABEL = /^\s*(First Name|Last Name|Date of Birth|Gender|Relationship to Applicant)\s*:\s*(.*)$/i;
  function blockPeople(doc) {
    var rows = [], cur = null;
    doc.lines.forEach(function (l) {
      var h = l.match(PERSON_BLOCK);
      if (h) {
        cur = { role: /^Dependent/i.test(h[1]) ? "dep" : "titular", v: {} };
        if (cur.role === "dep" || !rows.some(function (r) { return r.role === "titular"; })) { rows.push(cur); } else { cur = null; }
        return;
      }
      var m = cur && l.match(PERSON_LABEL), k = m && m[1].toLowerCase();
      if (m && !(k in cur.v)) { cur.v[k] = m[2].trim(); }
    });
    return rows.map(function (r) {
      /* el rótulo ya dice que es un nombre: también uno corto ("Al") */
      var name = [r.v["first name"], r.v["last name"]].map(function (t) { t = U.collapse(t); return INSURED_PART.test(t) ? t : ""; });
      if (!name[0] || !name[1]) { return null; }
      return { role: r.role, name: name.join(" ").toUpperCase(), sex: vSex(r.v.gender || ""), dob: vBirth(r.v["date of birth"] || ""),
        kin: r.role === "dep" ? insuredKin(r.v["relationship to applicant"]) : "" };
    }).filter(Boolean);
  }

  function insuredPeople(doc, f) {
    var lines = linesBetween(doc, /^\s*PERSONS\s+TO\s+BE\s+INSURED\b/i, /^\s*\d+\.\s*(Resident|Mailing)\s*Address\b|^\s*\d+\.\s*Phone\b/i);
    var boxed = !lines.length;
    if (boxed) { lines = linesBetween(doc, /^\s*Name\s{2,}Birthdate\b/i, /Primary[’']s\s*Resident\s*Address|^\s*Email\s*Address\b/i); }
    lines = lines.slice(0, 60);
    var rows = [], role = "", cur = null;
    lines.forEach(function (l) {
      var s = l.trim(), head = s.match(INSURED_HEAD);
      if (head) {
        role = /Dependent\s+\d/i.test(head[1]) || /^[A-H]/i.test(head[1]) ? "dep" : /^1/.test(head[1]) ? "titular" : /^2/.test(head[1]) ? "spouse" : "";
        s = s.slice(head[0].length);
        cur = null;
      }
      if (boxed) { s = unboxSex(s).replace(/^(Domestic|Partner)\b\s*/i, ""); }
      /* el parentesco escrito del dependiente de este bloque */
      if (!head && cur && cur.role === "dep" && !cur.kin && /list\s+relationship\s+below/i.test(s)) { cur.kin = insuredKin(s); }
      var m = role && s.match(INSURED_ROW);
      var name = m ? insuredName(m[1]) : "";
      if (!name || (role !== "dep" && rows.some(function (r) { return r.role === role; }))) { return; }
      cur = { role: role, name: name, sex: vSex(m[2] || ""), dob: vBirth(m[3]), kin: role === "dep" ? insuredKin(m[4]) : "" };
      rows.push(cur);
    });
    if (!rows.length) { rows = blockPeople(doc); }
    if (!rows.length) { return; }
    var out = rows.map(function (r) {
      var o = {};
      if (r.role === "titular") {
        /* como está en su fila: así se sabe si es el titular del caso */
        o.nombre = r.name;
        o.titular = true;
        if (r.sex && !f.genero) { f.genero = r.sex; }
        if (r.dob) { f.dob = r.dob; }
      } else {
        o.nombre = r.name;
        var kin = r.role === "spouse" ? "Cónyuge" : r.kin;
        if (kin) { o.parentesco = kin; }
      }
      if (r.dob) { o.dob = r.dob; }
      if (!o.titular && r.sex) { o.sexo = r.sex; }
      return o;
    });
    f.personas = out;
  }

  /* Tabla de pagos con columnas: "Initial Premium:  Annual  Monthly" sobre
     "Accident Medical Expense Plan  $154.68  $12.89" y "Initial Total Premium
     ...", o "Initial Payment  Monthly Payment" sobre "$62.66  $62.66". La
     prima es la columna mensual de la fila del total (o de la única fila). */
  function monthlyColumn(doc) {
    var cells = function (l) { return l.trim().split(/\s{2,}|\t/); };
    for (var i = 0; i < doc.lines.length; i++) {
      var head = cells(doc.lines[i]);
      var col = -1;
      head.forEach(function (c, k) { if (/^(monthly|mensual)(\s+(premium|payment|prima|pago))?$/i.test(c)) { col = k; } });
      if (col < 1 || MONEY_RE.test(doc.lines[i]) || !head.some(function (c) { return /\b(annual|anual|quarterly|semi|initial|inicial)\b/i.test(c); })) { continue; }
      var rows = [];
      for (var j = i + 1; j < doc.lines.length && j <= i + 4; j++) {
        var r = cells(doc.lines[j]);
        if (r.length === head.length && MONEY_RE.test(r[col])) { rows.push(r); } else if (rows.length) { break; }
      }
      if (!rows.length) { continue; }
      var total = rows.filter(function (r) { return /total/i.test(r[0]); })[0] || rows[0];
      var first = rows[0][0];
      return { prima: vMoney(total[col]), plan: !/total/i.test(first) && !MONEY_RE.test(first) ? vText(70)(first) : "" };
    }
    return { prima: "", plan: "" };
  }

  /* Encabezado en columnas "Plan Selection  Location  Start Date": el plan
     ocupa las líneas de abajo en la primera columna ("Cigna Dental Vision" /
     "Hearing 3500"); la letra chica ("for you") ya no es parte del nombre. */
  function planBelow(doc) {
    for (var i = 0; i < doc.lines.length; i++) {
      if (!/^\s*Plan\s*Selection\s{2,}\S/i.test(doc.lines[i])) { continue; }
      var parts = [];
      for (var j = i + 1; j < doc.lines.length && parts.length < 3; j++) {
        var c = firstCell(doc.lines[j]);
        if (!c || !/^[A-Z0-9]/.test(c) || /[:?]/.test(c)) { break; }
        parts.push(c);
      }
      var name = vText(80)(parts.join(" "));
      if (name) { return name; }
    }
    return "";
  }

  /* El nombre del plan en el encabezado, sin rótulo: una celda que nombra
     el producto y el tipo de plan ("BlueDental Copayment QF", "Select Dental
     PPO Plan"). Los títulos en mayúsculas no cuentan. */
  function planCell(doc) {
    for (var i = 0; i < doc.lines.length && i < 12; i++) {
      var cs = doc.lines[i].trim().split(/\s{2,}|\t/);
      for (var k = 0; k < cs.length; k++) {
        var c = cs[k].trim();
        if (c.length >= 6 && c.length <= 60 && /dental|vision|hospital|accident|indemnity/i.test(c) &&
            /\b(plan|ppo|hmo|dppo|dhmo|copay(ment)?|choice|value|select|plus|preferred|premier|basic|max)\b/i.test(c) &&
            !/[:?]|^(application|solicitud|insurance)\b/i.test(c) && /[a-z]/.test(c)) { return c; }
      }
    }
    return "";
  }

  function suppPlan(doc) {
    return after(doc, [/\bPlan\s*name\b/i, /Nombre del plan/i, /\b(Selected\s*plan|Plan\s*selected)\b/i, /\bProduct\s*name\b/i,
      /^\s*Plan\s*(:|\s{2,})/i], vText(70), 1) || monthlyColumn(doc).plan || planBelow(doc) || planCell(doc);
  }

  function suppPremium(doc) {
    return monthlyColumn(doc).prima ||
      after(doc, [/\b(Total\s*)?monthly\s*premium\b/i, /Prima\s*mensual/i, /\bPremium\b/i, /\bPrima\b/i], vMoney, 1);
  }

  /* Fecha bajo un encabezado de columna: "Plan Selection  Location  Start
     Date" sobre "Cigna Dental Vision  33907  Sep 01, 2026" */
  function columnDate(doc, re) {
    for (var i = 0; i < doc.lines.length; i++) {
      var m = doc.lines[i].match(re);
      if (!m || m.index === 0 || !/\S\s{2,}/.test(doc.lines[i].slice(0, m.index))) { continue; }
      for (var j = i + 1; j < doc.lines.length && j <= i + 2; j++) {
        var ds = datesIn(doc.lines[j]);
        if (ds.length) {
          ds.sort(function (a, b) { return Math.abs(a.index - m.index) - Math.abs(b.index - m.index); });
          return ds[0].value;
        }
      }
    }
    return "";
  }

  function suppDate(doc) {
    /* el formulario de Short Term de Allstate escribe la fecha dos veces
       pegada: "1/1/20271/1/2027" */
    var once = function (t) { var c = firstCell(t), h = c.match(/^(\S+)\1$/); return vDate(h ? h[1] : c); };
    return after(doc, [/\b(Requested\s*)?effective\s*date\b/i, /\bCoverage\s*start\s*date\b/i, /Fecha efectiva/i,
      /Fecha (solicitada )?de entrada en vigencia/i, /Fecha de vigencia/i], once, 1) || columnDate(doc, /\bStart\s*Date\b/i);
  }

  function suppBeneficiary(doc) {
    if (!/beneficiar/i.test(doc.flat)) { return ""; }
    return after(doc, [/\bPrimary\s*beneficiary(\s*name)?\b/i, /^\s*Beneficiary(\s*Name)?\b(\s*\([^)]*\))?/i,
      /^\s*Beneficiario(\s*principal)?\b/i], vBeneficiary, 1);
  }

  /* El agente cuando no hay "Agent name: …": "Yo, Nombre Apellido," en el
     reconocimiento del agente (Florida Blue, donde "Agent Name" se corta en
     dos líneas), "Writing agent/Producer name" (Cigna) o el nombre escrito
     encima de su rótulo ("Agent Name  Agent License…"). */
  function suppAgent(doc) {
    var ack = after(doc, [/Reconocimientos? del Agente|Agent Acknowledgements?/i], function (t) {
      var m = String(t).match(/^(?:Yo|I),\s*([^,]+),?\s*$/);
      return m ? vPerson(m[1]) : "";
    }, 6);
    if (ack) { return ack; }
    var a = after(doc, [/\bWriting\s*agent\s*\/\s*Producer\s*name\b/i, /\bProducer['’]?s?\s*name\b/i], vPerson, 1);
    for (var i = 1; !a && i < doc.lines.length; i++) {
      if (/^\s*(Print\s*)?Agent['’]?s?\s*Name\b(?!\s*:\s*\S)/i.test(doc.lines[i])) { a = vPerson(doc.lines[i - 1]); }
    }
    return a;
  }

  /* Golden Rule llena un formulario PDF: los datos vienen de sus campos.
     El plan es la opción marcada (el valor "Select2000" del botón coincide
     con "Health ProtectorGuard Select 2000") o el encabezado "AdvantageGuard
     Plans" de la sección Plan Selection. */
  function grPlan(doc, form, producto) {
    var norm = function (s) { return String(s).toLowerCase().replace(/[^a-z0-9]/g, ""); };
    var start = -1;
    for (var i = 0; i < doc.lines.length && start < 0; i++) { if (/^\s*Plan Selection\b/i.test(doc.lines[i])) { start = i; } }
    if (start < 0) { return ""; }
    var cells = [];
    for (var j = start + 1; j < doc.lines.length && j < start + 25; j++) {
      if (/Application Questions|Initial Payment|Estimated Monthly/i.test(doc.lines[j])) { break; }
      /* sin la casilla dibujada que va delante de cada opción */
      doc.lines[j].trim().split(/\s{2,}|\t/).forEach(function (c) { if (/[A-Za-z]/.test(c)) { cells.push(c.replace(/^[^A-Za-z0-9(]+/, "").trim()); } });
    }
    var picks = Object.keys(form).map(function (k) { return norm(form[k]); })
      .filter(function (v) { return v.length >= 5 && /[a-z]/.test(v) && /\d/.test(v) && !/^\d/.test(v); });
    for (var k = 0; k < cells.length; k++) {
      var c = norm(cells[k]);
      if (picks.some(function (v) { return c.length >= v.length && c.slice(-v.length) === v; })) { return cells[k]; }
    }
    for (k = 0; k < cells.length; k++) {
      var m = cells[k].match(/^(.+?)\s+Plans$/);
      if (m) { return m[1] + (producto && m[1].toLowerCase().indexOf(producto.toLowerCase()) < 0 ? " " + producto : ""); }
    }
    return "";
  }

  function goldenRule(doc, f) {
    var form = doc.form;
    var first = [form.First1, form.MI1].filter(Boolean).join(" ");
    if (vName(first) && vName(form.Last1)) { f.nombres = first.toUpperCase(); f.apellidos = form.Last1.toUpperCase(); }
    f.plan = grPlan(doc, form, f.producto);
    f.prima = vMoney(form.BaseTotal || "");
    f.efectiva = U.parseDate([form.ReqDt1, form.ReqDt2, form.ReqDt3].join("/"));
    /* el CustID es el que va en "Policy ID Number" */
    f.poliza = vCode(5, 24)(form.CustID || "");
    var ben = vPerson(form.YourBeneName || "");
    if (ben) { f.beneficiario = ben + (form.YourBeneRelation ? " (" + form.YourBeneRelation + ")" : ""); }
    var ag = vFullName(form.BrokerName || form.AgentPrintSign || "");
    if (ag) { f.agente = ag.toUpperCase(); }
    /* "Agent Number (NPN)" */
    var npn = String(form.BRIDNumber || form.AgentNumber || "");
    if (/^\d{5,12}$/.test(npn)) { f.npn = npn; }
  }

  /* "□ M □n F": la marca de la casilla elegida es una letra de Dingbats ("n")
     pegada a su casilla, antes o después, o la casilla rellena (■ ☒ ☑) */
  var BOX_SEX = /(?:[□☐]\s?[nx✓✔]|[nx✓✔]\s?[□☐]|[■☒☑])\s*([MF])\b/;
  function boxSex(doc) {
    for (var i = 0; i < doc.lines.length; i++) {
      var l = doc.lines[i];
      if (!/[□☐■☒☑]\s?\S?\s*M\b.*[□☐■☒☑]\s?\S?\s*F\b|[□☐■☒☑]\s?\S?\s*F\b.*[□☐■☒☑]\s?\S?\s*M\b/.test(l)) { continue; }
      var m = l.match(BOX_SEX);
      return m ? (m[1] === "F" ? "a" : "o") : "";
    }
    return "";
  }

  /* Una tarjeta dental puede nombrar primero la red que usa (Allstate usa la
     de Aetna: "Aetna Dental Administrators"). Entonces la compañía es la
     aseguradora de "Underwritten by …". Sin red, manda la primera que se
     nombra: UnitedHealthcare sigue siendo UHC aunque la asegure Golden Rule. */
  var DENTAL_NETWORK = /\bDental\s*Administrators\b|\bparticipating\s*dentists\b/i;
  function suppCarrier(doc) {
    var first = carrierIn("supp", doc.flat);
    if (!DENTAL_NETWORK.test(doc.flat)) { return first; }
    var uw = find(doc, /\bUnder\s*wr?itten\s+by\b([^\n]{0,160})/i);
    return (uw && carrierIn("supp", uw)) || first;
  }

  /* El número de la aplicación. Florida Blue lo parte al final de la línea:
     "Application ID: 2-" y el resto del número en la línea de abajo. */
  var SUPP_APP_LABELS = [/\bApplication\s*(ID|number|#|no\.?)/i, /\bApp\s*ID\b/i,
    /N[uú]mero de (solicitud|aplicaci[oó]n)/i, /\bConfirmation\s*(number|#)/i];
  function suppAppId(doc) {
    var code = vCode(5, 24);
    for (var i = 0; i < doc.lines.length; i++) {
      for (var k = 0; k < SUPP_APP_LABELS.length; k++) {
        var m = doc.lines[i].match(SUPP_APP_LABELS[k]);
        var head = m && cleanLead(doc.lines[i].slice(m.index + m[0].length));
        if (!head || !/^[A-Z0-9]+-$/i.test(head)) { continue; }
        for (var j = i + 1; j < doc.lines.length && !doc.lines[j].trim(); j++) { /* salta las líneas vacías */ }
        var v = j < doc.lines.length ? code(head + firstCell(doc.lines[j])) : "";
        if (v) { return v; }
      }
    }
    return after(doc, SUPP_APP_LABELS, code, 1);
  }

  function extractSupp(doc) {
    var f = {};
    f.compania = suppCarrier(doc);
    f.producto = suppProduct(doc);
    if (/golden\s*rule/i.test(doc.flat) && doc.form.Last1) {
      goldenRule(doc, f);
      return f;
    }
    personName(doc, f);
    if (!f.nombres) { suppHolder(doc, f); }
    var sex = boxSex(doc);
    if (sex) { f.genero = sex; }
    insuredPeople(doc, f);
    f.plan = suppPlan(doc);
    f.prima = suppPremium(doc);
    f.efectiva = suppDate(doc);
    /* Suplementario solo guarda el Policy #: sin número de póliza va el de
       la aplicación */
    f.poliza = after(doc, POLICY_LABELS, vCode(5, 24), 1) || suppAppId(doc);
    var ben = suppBeneficiary(doc);
    if (ben) { f.beneficiario = ben; }
    contactInfo(doc, f);
    /* Allstate pone el rótulo solo ("Primary's Resident Address:") y la
       dirección en la línea de abajo */
    var home = after(doc, [/\bPrimary[’']s\s*Resident\s*Address\s*:/i], vAddressRow, 1) ||
      after(doc, [/\bResident(ial)?\s*Address\b/i, /\bHome\s*address\b/i], vAddressRow, 0);
    if (home) { f.direccion = withCity(doc, home); }
    var ag = suppAgent(doc);
    agentInfo(doc, f);
    if (ag) { f.agente = ag.toUpperCase(); }
    /* el NPN en el enlace de la herramienta de inscripción ("…&npn=12345678") */
    var npn = find(doc, /[?&]npn=(\d{5,12})\b/i);
    if (npn && !f.npn) { f.npn = npn; }
    return f;
  }

  /* ------------------------------------------ cotizaciones de HealthSherpa

     La búsqueda de planes (tarjetas, con los filtros a la izquierda), la vista
     de un plan y la comparación. Cada plan tiene su etiqueta "Monthly premium"
     ("Prima mensual"): la prima va justo encima (tarjetas) o a su derecha
     (vista del plan: una; comparación: una por columna). La prima es la que
     paga el cliente; la de antes del subsidio va tachada ("was $555.10") o
     sin centavos debajo, y no se usa.

     En una captura el OCR da cada palabra con su posición (quotePlans): así
     no se mezclan los filtros, el logo ni las columnas. Con el texto copiado
     de la página se lee el texto (extractQuote). La compañía casi nunca va en
     texto (es el logo): sale del nombre del plan, del nombre legal que la
     comparación pone debajo de cada plan, del texto del logo o de las
     familias de planes de Oscar y Ambetter. */
  var QUOTE_LABEL = /^(month\w*\s+pr\w*m\w*|prima\s+mens\w*)$/i;
  var QUOTE_MONEY = /(?:\$|\bS(?=\d))\s?(\d{1,3}(?:,\d{3})+|\d+)\.(\d{2})(?!\d)/;
  /* la fila del tipo y el nivel va en mayúsculas: "HMO • BRONZE",
     "EXPANDED BRONZE", "BRONCE AMPLIADO" (el nombre dice "Bronze") */
  var QUOTE_METAL_ROW = /\b(BRONZE|SILVER|GOLD|PLATINUM|CATASTROPHIC|EXPANDED|BRONCE|PLATA|ORO|PLATINO|CATASTR[OÓ]FICO|AMPLIADO)\b|^\W{0,2}(HMO|PPO|EPO|POS)\b/;
  /* botones y títulos de la página: nunca son el nombre de un plan */
  var QUOTE_UI = /^\W*(compare|comparar|details|detalles|enroll|inscr[ií]b|most affordable|lowest premium|all plans|m[aá]s accesible|prima m[aá]s baja|todos los planes|show all plans|mostrar todos|go back|volver|overview|costos del plan|showing coverage|mostrar la cobertura|plan year|a[nñ]o del plan|\d+\s+plan|remove|eliminar|cancel|share|compartir|print|imprimir)/i;
  /* palabras de los logos ("Florida Blue", "United Healthcare") */
  var QUOTE_BRAND = /^\W*(florida|blue|oscar|ambetter|wellpoint|avmed|united|healthcare|amerihealth|caritas|next)\b/i;
  /* el nombre legal de la compañía, debajo de cada plan en la comparación */
  var QUOTE_ISSUER = /\b(inc\.?|llc|company|compa[nñ][ií]\w*|corp\w*|insurance)\b|(\.\.\.|…)$/i;
  var QUOTE_FAMILIES = [
    [/^(bronze|silver|gold|platinum)\s+(simple|classic|elite|basic|core)\b/i, "Oscar"],
    [/^(fundamental|everyday|signature(\s+expanded)?|thrive|focused|complete|enhanced\s+diabetes\s+care|clarity|balanced\s+care)\s+(bronze|silver|gold|platinum)\b/i, "Ambetter"]
  ];

  function median(a) {
    if (!a.length) { return 0; }
    var s = a.slice().sort(function (x, y) { return x - y; });
    return s[Math.floor(s.length / 2)];
  }

  function quoteMoney(t) {
    var m = String(t || "").match(QUOTE_MONEY);
    return m ? U.parseMoney(m[1].replace(/,/g, "") + "." + m[2]) : "";
  }

  function quoteCarrier(name, around) {
    var c = carrierIn("oc", name) || carrierIn("oc", around || "");
    for (var i = 0; !c && i < QUOTE_FAMILIES.length; i++) {
      if (QUOTE_FAMILIES[i][0].test(name)) { c = carrierIn("oc", QUOTE_FAMILIES[i][1]); }
    }
    return c;
  }

  /* "UHC Sanitas Bronze Value (SO Virtual…": el OCR lee "$0" como "SO" y
     "$5" como "S5"; las rayas sueltas son bordes de la página */
  function quoteName(s) {
    return U.collapse(String(s || "")
      .replace(/(^|[\s(])[S$][O0](?=[\s,)]|$)/g, "$1$$0")
      .replace(/(^|[\s(\/])S(?=\d)/g, "$1$$")
      .replace(/(^|\s)[|®©¦]+(?=\s|$)/g, " ")
      .replace(/^[^A-Za-z0-9$(¿¡]+/, "")
      .replace(/[\s\-–—•·|]+$/, ""));
  }

  /* Palabras del OCR -> frases: palabras de la misma línea sin un hueco
     ancho entre ellas (una columna o una etiqueta y su valor quedan aparte). */
  function quotePhrases(words) {
    var ws = (words || []).map(function (w) {
      return { x: +w.x, y: +w.y, w: +w.w, h: +w.h, t: String(w.text == null ? "" : w.text).trim(), c: w.conf == null ? 100 : +w.conf };
    }).filter(function (w) { return w.t && w.h > 0 && w.w > 0; });
    var H = median(ws.map(function (w) { return w.h; })) || 10;
    ws.sort(function (a, b) { return a.x - b.x; });
    var out = [];
    ws.forEach(function (w) {
      var cy = w.y + w.h / 2, best = null;
      out.forEach(function (p) {
        var gap = w.x - p.x1, tall = Math.max(p.h, w.h);
        if (cy < p.y0 - 0.2 * H || cy > p.y1 + 0.2 * H || gap > 1.6 * tall || gap < -0.5 * tall) { return; }
        if (!best || Math.abs(p.cy - cy) < Math.abs(best.cy - cy)) { best = p; }
      });
      if (best) {
        best.ws.push(w);
        best.x1 = Math.max(best.x1, w.x + w.w);
        best.y0 = Math.min(best.y0, w.y); best.y1 = Math.max(best.y1, w.y + w.h);
      } else {
        out.push({ ws: [w], x0: w.x, x1: w.x + w.w, y0: w.y, y1: w.y + w.h, cy: cy, h: w.h });
      }
    });
    out.forEach(function (p) {
      p.text = p.ws.map(function (w) { return w.t; }).join(" ");
      p.h = median(p.ws.map(function (w) { return w.h; }));
      p.cy = (p.y0 + p.y1) / 2;
      p.conf = p.ws.reduce(function (s, w) { return s + w.c; }, 0) / p.ws.length;
      p.letters = (p.text.match(/[A-Za-zÁÉÍÓÚÑáéíóúñü]/g) || []).length;
    });
    return { list: out, H: H };
  }

  /* Una línea que sirve como parte del nombre de un plan. */
  function quoteText(p) {
    return p.letters >= 3 && p.conf >= 55 && !QUOTE_UI.test(p.text) && !(QUOTE_MONEY.test(p.text) && p.letters < 4);
  }

  function quotePlans(words) {
    var pp = quotePhrases(words), P = pp.list, H = pp.H;
    var near = function (a, b) { return Math.abs(a - b) <= 2 * H; };
    var isMoney = function (p) { return QUOTE_MONEY.test(p.text) && !/^\W*(was|antes)\b/i.test(p.text); };
    /* líneas alineadas a la izquierda con x0, encima de y, la más cercana primero */
    function stackAbove(x0, y, maxDist) {
      return P.filter(function (p) { return near(p.x0, x0) && p.y1 <= y + 0.3 * H && y - p.y1 <= maxDist; })
        .sort(function (a, b) { return b.y1 - a.y1; });
    }
    /* el nombre está encima de la fila del nivel ("HMO • BRONZE"); puede
       ocupar dos o tres líneas seguidas */
    function nameAbove(x0, y, maxDist) {
      var stack = stackAbove(x0, y, maxDist);
      var metal = stack.filter(function (p) { return QUOTE_METAL_ROW.test(p.text) && p.text.length < 50; })[0];
      var from = metal ? stack.filter(function (p) { return p.y1 <= metal.y0 + 0.3 * H; }) : stack;
      /* fila del nivel mal leída ("WMO e a"): va en letra más chica, justo
         debajo del nombre */
      if (!metal && from.length > 1 && from[0].h < 0.8 * from[1].h && from[1].y0 - from[0].y1 > -0.5 * H) { from = from.slice(1); }
      var lines = [];
      for (var i = 0; i < from.length && lines.length < 3; i++) {
        var p = from[i], prev = lines[0];
        if (prev && prev.y0 - p.y1 > 1.3 * Math.max(prev.h, p.h)) { break; }
        /* el logo encima del título: letra de otro tamaño, o solo la marca */
        if (prev && Math.min(prev.h, p.h) < 0.75 * Math.max(prev.h, p.h)) { break; }
        if (prev && p.ws.length <= 3 && (carrierIn("oc", p.text) || QUOTE_BRAND.test(p.text))) { break; }
        if (!quoteText(p)) { if (lines.length) { break; } continue; }
        lines.unshift(p);
      }
      return { lines: lines, metal: metal };
    }

    var plans = [];
    function add(name, prima, around, order) {
      name = quoteName(name);
      if (!name || !prima) { return; }
      plans.push({ compania: quoteCarrier(name, around), plan: name, prima: prima, order: order });
    }
    function textOf(list) { return list.map(function (p) { return p.text; }).join(" "); }

    /* tarjeta de la búsqueda: el nombre encima de la fila del nivel y el logo
       a la derecha del nombre */
    var taken = [];
    function cardPlan(x0, money) {
      if (taken.indexOf(money) >= 0) { return; }
      var card = nameAbove(x0, money.y0, 12 * H);
      if (!card.lines.length) { return; }
      taken.push(money);
      var top = card.lines[0].y0, bottom = (card.metal || card.lines[card.lines.length - 1]).y1;
      var right = Math.max.apply(null, card.lines.map(function (p) { return p.x1; }));
      var logo = P.filter(function (p) { return p.x0 > right + 2 * H && p.cy >= top - 1.5 * H && p.cy <= bottom + 1.5 * H; });
      add(textOf(card.lines), quoteMoney(money.text), textOf(logo), money.y0);
    }

    P.filter(function (p) { return QUOTE_LABEL.test(p.text); }).forEach(function (L) {
      /* tarjeta: la prima justo encima de la etiqueta, alineada a la izquierda */
      var up = P.filter(function (p) {
        return isMoney(p) && near(p.x0, L.x0) && p.y1 <= L.y0 + 0.3 * L.h && L.y0 - p.y1 <= 2.5 * Math.max(L.h, p.h);
      }).sort(function (a, b) { return b.y1 - a.y1; })[0];
      if (up) { cardPlan(L.x0, up); return; }
      /* a la derecha: una prima por columna (la de arriba; la tachada va debajo) */
      var cols = [];
      P.filter(function (p) {
        return isMoney(p) && p.x0 > L.x1 && p.cy >= L.cy - 2.2 * L.h && p.cy <= L.cy + 1.2 * L.h;
      }).sort(function (a, b) { return a.x0 - b.x0; }).forEach(function (p) {
        var c = cols[cols.length - 1];
        if (c && p.x0 - c.x0 <= 4 * H) { if (p.cy < c.cy) { cols[cols.length - 1] = p; } return; }
        cols.push(p);
      });
      if (cols.length === 1) {
        /* vista de un plan: el título está más arriba, con el logo encima */
        var one = nameAbove(L.x0, L.y0, 30 * H);
        if (!one.lines.length) { return; }
        var logoUp = stackAbove(one.lines[0].x0, one.lines[0].y0, 4 * H);
        add(textOf(one.lines), quoteMoney(cols[0].text), textOf(logoUp), cols[0].y0);
        return;
      }
      if (cols.length > 1) { compareHeads(L, cols); }
    });

    /* una tarjeta cuya etiqueta el OCR no leyó: la prima es la primera cifra
       con centavos debajo de la fila del nivel, alineada con ella */
    P.filter(function (p) { return QUOTE_METAL_ROW.test(p.text) && p.text.length < 50; }).forEach(function (M) {
      var money = P.filter(function (p) { return isMoney(p) && near(p.x0, M.x0) && p.y0 >= M.y1 && p.y0 - M.y1 <= 8 * H; })
        .sort(function (a, b) { return a.y0 - b.y0; })[0];
      if (money) { cardPlan(M.x0, money); }
    });

    /* Comparación: encima de cada columna, el logo, el nombre (una a tres
       líneas) y el nombre legal de la compañía. */
    function compareHeads(L, cols) {
      var step = cols.length > 1 ? (cols[cols.length - 1].x0 - cols[0].x0) / (cols.length - 1) : 20 * H;
      var limit = Math.min.apply(null, cols.map(function (c) { return c.y0; })) - 6 * H;
      var per = cols.map(function (c, i) {
        var x0 = c.x0 - 1.5 * H, x1 = (i + 1 < cols.length ? cols[i + 1].x0 : c.x0 + step) - 1.5 * H;
        return P.filter(function (p) { return p.x0 >= x0 && p.x0 < x1 && p.y1 <= limit && quoteText(p); })
          .sort(function (a, b) { return a.cy - b.cy; });
      });
      /* el primer renglón del nombre está a la misma altura en todas las
         columnas; lo de arriba es el logo */
      var firsts = per.map(function (lines) {
        var f = lines.filter(function (p) { return p.ws.length >= 2; })[0];
        return f ? f.cy : null;
      }).filter(function (v) { return v != null; });
      var startAt = null, votes = -1;
      firsts.forEach(function (v) {
        var n = firsts.filter(function (u) { return Math.abs(u - v) <= 0.8 * H; }).length;
        if (n > votes || (n === votes && v > startAt)) { startAt = v; votes = n; }
      });
      if (startAt == null) { return; }
      per.forEach(function (lines, i) {
        var name = [], issuer = "", prev = null;
        lines.filter(function (p) { return p.cy >= startAt - 0.8 * H; }).some(function (p) {
          if (prev && p.y0 - prev.y1 > 2.2 * H) { return true; }
          prev = p;
          if (name.length && (carrierIn("oc", p.text) || QUOTE_ISSUER.test(p.text))) { issuer = p.text; return true; }
          name.push(p);
          return name.length >= 4;
        });
        add(textOf(name), quoteMoney(cols[i].text), issuer, cols[i].x0);
      });
    }

    /* en orden de lectura; un plan repetido (dos etiquetas) va una vez */
    var seen = {};
    return plans.sort(function (a, b) { return a.order - b.order; }).filter(function (p) {
      var k = p.plan.toUpperCase() + "|" + p.prima;
      if (seen[k]) { return false; }
      seen[k] = true;
      delete p.order;
      return true;
    });
  }

  /* Texto copiado de la página (o leído sin posiciones): la etiqueta con la
     prima en la misma línea (vista del plan) o en la de arriba (tarjeta); el
     nombre es la línea de texto encima de la fila del nivel. */
  function extractQuote(doc) {
    var lines = doc.lines.map(function (l) { return U.collapse(l); });
    var plans = [], seen = {};
    function nameAbove(i) {
      var k = -1;
      for (var j = i - 1; j >= 0 && j >= i - 8; j--) {
        if (QUOTE_METAL_ROW.test(lines[j]) && lines[j].length < 50) { k = j; break; }
      }
      for (var n = (k >= 0 ? k : i) - 1; n >= 0 && n >= (k >= 0 ? k : i) - 3; n--) {
        var t = lines[n];
        if (!t || QUOTE_METAL_ROW.test(t) || QUOTE_UI.test(t) || /^[\d$.,\s]+$/.test(t)) { continue; }
        return k >= 0 || n === i - 1 ? t : "";
      }
      return "";
    }
    lines.forEach(function (l, i) {
      var m = l.match(/^(monthly\s+premium|prima\s+mensual)\b\s*(.*)$/i);
      if (!m) { return; }
      var prima = quoteMoney(m[2]), at = i;
      if (!prima) {
        for (var j = i - 1; j >= 0 && !lines[j]; j--) { /* línea vacía */ }
        if (j < 0 || !/^\$/.test(lines[j])) { return; }
        prima = quoteMoney(lines[j]); at = j;
      }
      var name = quoteName(nameAbove(at));
      if (!name || !prima || seen[name + prima]) { return; }
      seen[name + prima] = true;
      plans.push({ compania: quoteCarrier(name, lines.slice(Math.max(0, at - 6), at).join("\n")), plan: name, prima: prima });
    });
    return plans.length ? { planes: plans } : {};
  }

  /* ------------------------------------------------------------ detección */

  /* Título de una aplicación suplementaria: "APPLICATION FOR HOSPITAL
     INDEMNITY INSURANCE", "Application for Accident Medical Expense",
     "ENROLLMENT FORM FOR SHORT TERM MEDICAL INSURANCE" (Allstate). Un
     formulario de inscripción que nombra Medicare es de Medicare */
  var SUPP_TITLE = /(^|\n)[ \t]*(?:application|(?:enrollment form|enrollment application)(?![^\n]*\bmedicare\b)) for [^\n]{0,60}(indemnity|accident|dental|vision|cancer|critical illness|short[\s-]?term|life|hospital)/i;

  var SIGNALS = {
    mc_soa: [[/scope of (sales )?appointment/i, 4], [/alcance de la cita/i, 4], [/\bSOA\b/, 1],
      [/products? (to be )?discussed|productos (a|que se) (tratar|discutir)/i, 1],
      /* el SOA en español: "Formulario de Confirmación de Temas a Tratar", con
         el "Representante de Ventas con Licencia" y la "Fecha en que se
         realizará la cita" (sin el título, como lo lee a veces el OCR, bastan
         los dos) */
      [/confirmaci[oó]n de (los )?temas a tratar/i, 4], [/representantes? de ventas con licencia/i, 2], [/realizar[aá] la cita/i, 2]],
    mc_app: [[MBI_RE, 3], [/medicare (number|claim)|n[uú]mero de medicare/i, 2], [/H-PBP|\b[HR]\d{4}\s?-\s?\d{3}\b/i, 2],
      [/election period|per[ií]odo de elecci[oó]n/i, 2], [/\bpart(e)? [AB]\b/i, 1],
      [/medicare advantage|\b(MAPD|D-SNP|C-SNP|PDP)\b/i, 1],
      [/enrollment (application|request|form|confirmation)|solicitud de inscripci[oó]n/i, 1]],
    oc_elig: [[/eligibility (notice|results|determination)(?!s)/i, 4], [/aviso de elegibilidad|resultados de (su )?elegibilidad/i, 4],
      [/eligible (to purchase|for advance|for cost|for a tax|to enroll in a marketplace plan|to use the premium tax credit)/i, 2],
      [/elegible para (comprar|pagos|un cr[eé]dito|cr[eé]ditos|reducciones)/i, 2],
      [/cost-sharing reductions|reducciones de costos compartidos/i, 1], [/eligibility guide|gu[ií]a de elegibilidad/i, 2]],
    oc_plans: [[/my plans (&|and) programs/i, 4], [/mis planes y programas/i, 4], [/\byou pay\b|usted paga/i, 2],
      [HIOS_RE, 2], [/plan id|id del plan/i, 1], [/status:\s*active|estado:\s*activo/i, 1],
      [/start date[\s\S]{0,40}end date|fecha de inicio[\s\S]{0,40}fecha de finalizaci/i, 1]],
    oc_app: [[/review (and|&) (sign|confirm|submit)|review your application|application summary|revise su solicitud|resumen de (la|su) solicitud/i, 4],
      [/sign (and|&) submit|firm(e|ar) y env[ií](e|ar)/i, 2], [/tax (filer|household|return)|declaraci[oó]n de impuestos/i, 1],
      [/healthcare\.gov|cuidadodesalud\.gov|health insurance marketplace|mercado de seguros/i, 1],
      [/household (income|information|members)|ingresos del hogar/i, 1],
      /* el resumen impreso de HealthSherpa: "2026 Health insurance application" */
      [/\b20[2-4]\d\s+health\s+insurance\s+application\b/i, 4], [/\bbasic household questions\b|\bincome summary\b/i, 2]],
    /* búsqueda, vista de un plan o comparación de planes de HealthSherpa */
    oc_quote: [[/\bmonth\w*\s+prem\w*|\bprima\s+mensual\b/i, 2],
      [/\b(H?MO|PPO|EPO|POS)\b[\s\S]{0,14}?\b(BRONZE|SILVER|GOLD|PLATINUM|CATASTROPHIC|EXPANDED|BRONCE|PLATA|ORO|PLATINO)\b/, 2],
      [/\$\d[\d,]*\.\d{2}\s?\/\s?mo\b/, 2],
      /* la tarjeta: "Monthly premium   Deductible" en la misma línea */
      [/\bmonth\w*\s+prem\w*[ \t]+deductible\b|\bprima\s+mensual[ \t]+deducible\b/i, 2],
      [/\bdrug deductible\b|\bgeneric drugs\b|deducible de medicamentos|medicamentos gen[eé]ricos/i, 1],
      [/show all plans|mostrar todos los planes|compare plans|comparar planes|enroll now|inscribirse ahora|metal tier|nivel de metal|estimated all-in|c[aá]lculo total|most affordable|m[aá]s accesible|healthsherpa/i, 1]],
    /* la página "Upload documents" del Mercado con el documento subido */
    oc_docs: [[/select file to upload/i, 3], [/document name\s+document type/i, 3], [/you can upload more than one document/i, 2],
      [/\bconfirm\s+\S+['’]s\s+(immigration|income|citizenship|social security|american indian|job[\s-]based|medicaid|medicare|tricare|veterans|peace corps)/i, 2],
      [/you need to send proof of/i, 2], [/\bupload documents\b/i, 1]],
    pay: [[/payment (confirmation|receipt|successful|received|complete)|confirmaci[oó]n de(l)? pago|recibo de pago|pago (recibido|exitoso|realizado)/i, 4],
      [/thank you for your payment|gracias por su pago/i, 4], [/amount paid|monto pagado|payment amount/i, 1],
      [/payment (submitted|is confirmed)|submitted for processing|amount charged/i, 4], [/\bpayment\s*(date|method|details)\b/i, 1]],
    supp_app: [[/\bdental\b/i, 1], [/\bvisi[oó]n\b/i, 1], [/hospital indemnity|indemnizaci[oó]n hospitalaria/i, 3],
      [/accident(al)? (insurance|coverage|plan)|seguro de accidentes/i, 3], [/cancer (insurance|plan)|critical illness/i, 3],
      [/short[\s-]?term (medical|health)/i, 3], [/waiting period|per[ií]odo de espera/i, 1], [/\b(DHMO|DPPO)\b/, 2],
      [/life insurance|seguro de vida|death benefit|face amount/i, 3], [/international|travel medical|geo\s*blue/i, 3],
      [/discount (medical )?(plan|card|program)/i, 3], [SUPP_TITLE, 5],
      [/\b(dental|vision)\s+(insurance|plan|policy|coverage|ppo|hmo|value|choice|copay(ment)?)\b|seguro dental|p[oó]liza dental|bluedental/i, 2]],
    supp_card: [[/\b(this|the)\s+card\s+(is|does)\s+not\s+(a\s+)?(guarantee|proof|verification)/i, 4],
      [/\b[1Il]D\s*card\b|\bmember\s*(ID\s*)?card\b|tarjeta de (identificaci[oó]n|miembro)/i, 2],
      [/claims\s*(correspondence|address)|send claims|electronic claims|payer\s*ID/i, 2]],
    /* el PDF del Consent de la agencia pierde la ligadura "ti" (queda un carácter que no es letra) */
    consent: [[/consent (form|to act|for)|consen(?:ti|\W)miento/i, 3], [/authorize|autorizo|autorizaci[oó]n/i, 1],
      [/agent of record|agente de registro/i, 1],
      [/to\s+act\s+as\s+(a\s+)?(health\s+insurance\s+)?agent\s+or\s+broker|para\s+actuar\s+como\s+agente\s+o\s+corredor/i, 3],
      [/have\s+given\s+consent\b|he\s+dado\s+mi\s+consen(?:ti|\W)miento/i, 2]]
  };

  var FILE_HINTS = [
    [/docs?[\s_\-]*submitted/i, "oc_docs"],
    [/\bSOA\b|scope/i, "mc_soa"],
    [/elig/i, "oc_elig"],
    [/my[\s_\-]*plans?|plans?[\s_\-]*(and|&|y|n)?[\s_\-]*programs?/i, "oc_plans"],
    [/consent|consentimiento/i, "consent"],
    [/pay(ment)?|pago|receipt|recibo/i, "pay"],
    [/app[\s_\-]*summary|summary|resumen/i, "app"]
  ];

  function fileHint(name) {
    var n = String(name || "").replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[_\-.]+/g, " ");
    for (var i = 0; i < FILE_HINTS.length; i++) { if (FILE_HINTS[i][0].test(n)) { return FILE_HINTS[i][1]; } }
    return "";
  }

  function detect(text, fileName) {
    var scores = {}, flat = String(text || "");
    Object.keys(SIGNALS).forEach(function (t) {
      scores[t] = SIGNALS[t].reduce(function (s, sig) { return s + (sig[0].test(flat) ? sig[1] : 0); }, 0);
    });
    var medicare = scores.mc_app + scores.mc_soa, market = scores.oc_elig + scores.oc_plans + scores.oc_app + scores.oc_docs;
    /* "dental" aparece en casi todo: solo cuenta si no es Medicare ni Mercado,
       salvo que el título diga que es una aplicación suplementaria */
    if ((medicare >= 3 || market >= 3) && !SUPP_TITLE.test(flat)) { scores.supp_app = 0; }
    /* una tarjeta de Suplementario nombra su producto y no es de Medicare */
    if (medicare >= 3 || market >= 3 || /\bmedicare\b/i.test(flat) || !productIn(flat)) { scores.supp_card = 0; }
    /* un consent suele mencionar el Mercado; manda si el resto es débil. Las
       aplicaciones suplementarias piden consentimiento para firmar en línea:
       ahí no manda. */
    if (scores.consent >= 4 && market < 5 && medicare < 5 && scores.supp_app < 4) { scores.consent += 3; }
    /* una página de pago es corta y nombra el producto que se paga: si dice
       que el pago se hizo, manda */
    if (scores.pay >= 4 && flat.length < 4000) { scores.pay += 3; }
    /* un SOA también habla de Medicare Advantage */
    if (scores.mc_soa >= 4) { scores.mc_soa += 3; }

    var hint = fileHint(fileName);
    if (hint === "app") { hint = medicare > market ? "mc_app" : (market > 0 ? "oc_app" : ""); }
    if (hint && scores[hint] != null) { scores[hint] += 3; }

    var best = "unknown", top = 2;
    Object.keys(scores).forEach(function (t) { if (scores[t] > top) { best = t; top = scores[t]; } });
    return best;
  }

  /* ------------------------------------------------------------- entrada */

  var EXTRACTORS = {
    mc_soa: extractSoa, mc_app: extractMcApp, oc_elig: extractElig, oc_plans: extractPlans,
    oc_app: extractOcApp, oc_docs: extractDocsSub, oc_quote: extractQuote, pay: extractPay, supp_app: extractSupp, supp_card: extractSupp
  };
  var FALLBACK = { mc: "mc_app", oc: "oc_plans", supp: "supp_app" };

  /* Lee un documento. `currentLine` solo se usa cuando no se reconoce el
     tipo: entonces se intenta con el lector principal de esa línea.
     `opts.words`: las palabras de una captura con su posición (OCR); una
     cotización de HealthSherpa se lee con ellas. */
  function extract(text, fileName, currentLine, opts) {
    var type = detect(text, fileName);
    var doc = makeDoc(text);
    var fields = {}, guessed = false;
    var words = opts && opts.words;
    if (type === "oc_quote" && words && words.length) {
      var planes = quotePlans(words);
      fields = planes.length ? { planes: planes } : extractQuote(doc);
    } else if (EXTRACTORS[type]) {
      fields = EXTRACTORS[type](doc, currentLine);
    } else if (type === "unknown" && FALLBACK[currentLine] && doc.flat.replace(/\s/g, "").length > 40) {
      fields = EXTRACTORS[FALLBACK[currentLine]](doc, currentLine);
      guessed = true;
    }
    Object.keys(fields).forEach(function (k) { if (fields[k] === "" || fields[k] == null) { delete fields[k]; } });
    var info = TYPES[type];
    return {
      type: type, label: info.label, line: info.line, net: info.net, guessed: guessed,
      fields: fields, count: Object.keys(fields).length
    };
  }

  /* ------------------------------------------------------- PDF -> texto */

  /* Reconstruye las líneas por su altura en la página y conserva los huecos
     horizontales como espacios, para que las tablas mantengan sus columnas. */
  /* Tabla de puntos, como la del aviso de elegibilidad del Mercado: cada fila
     lleva un punto (•) debajo de cada persona a la que se aplica, y los
     nombres van en la fila de arriba. Separar con 30 espacios como mucho
     pierde la columna, así que los puntos que siguen a un texto y los nombres
     (las una o dos filas justo encima de la primera fila con puntos, si
     empiezan en la mitad derecha de la tabla y solo traen palabras, sin
     cifras ni "$ : /") se ponen en su columna, a GRID_PT puntos por
     carácter. De los nombres solo se mueve el comienzo de cada celda. Una
     viñeta al empezar la línea no cuenta. */
  var GRID_PT = 4;
  var BULLET = /^[•●]$/;
  function gridColumns(rows) {
    var marks = {}, maxX = 0, firstRow = -1;
    rows.forEach(function (r, ri) {
      r.items.forEach(function (it, ii) {
        if (ii === 0 || !BULLET.test(it.str.trim())) { return; }
        marks[ri + ":" + ii] = true;
        maxX = Math.max(maxX, it.x);
        if (firstRow < 0) { firstRow = ri; }
      });
    });
    for (var h = firstRow - 1; h >= 0 && h >= firstRow - 2; h--) {
      var its = rows[h].items;
      if (its[0].x < maxX * 0.5 || its.some(function (it) { return /[\d$:\/]/.test(it.str); })) { break; }
      its.forEach(function (it, ii) {
        var prev = its[ii - 1], cw = it.str.length ? Math.max(2.5, it.w / it.str.length) : 5;
        if (!prev || it.x - (prev.x + prev.w) > cw * 1.8) { marks[h + ":" + ii] = true; }
      });
    }
    return { at: function (ri, ii) { return !!marks[ri + ":" + ii]; } };
  }

  function itemsToText(items) {
    var rows = [];
    items.forEach(function (it) {
      if (!it.str || !it.str.trim()) { return; }
      var x = it.transform[4], y = it.transform[5];
      var h = it.height || Math.abs(it.transform[3]) || 10;
      var row = null;
      for (var i = rows.length - 1; i >= 0 && i >= rows.length - 40; i--) {
        if (Math.abs(rows[i].y - y) <= Math.max(2, h * 0.35)) { row = rows[i]; break; }
      }
      if (!row) { row = { y: y, items: [] }; rows.push(row); }
      row.items.push({ x: x, w: it.width || 0, str: it.str });
    });
    rows.sort(function (a, b) { return b.y - a.y; });
    rows.forEach(function (r) { r.items.sort(function (a, b) { return a.x - b.x; }); });
    var grid = gridColumns(rows);
    return rows.map(function (r, ri) {
      var line = "", end = null;
      r.items.forEach(function (it, ii) {
        var cw = it.str.length ? Math.max(2.5, it.w / it.str.length) : 5;
        if (grid.at(ri, ii)) {
          /* columna de una tabla de puntos: va donde está en la página */
          var pad = Math.round(it.x / GRID_PT) - line.length;
          line += new Array(Math.max(line ? 2 : 0, pad) + 1).join(" ");
        } else if (end !== null) {
          var gap = it.x - end;
          if (gap > cw * 1.8) { line += new Array(Math.min(30, Math.max(2, Math.round(gap / cw))) + 1).join(" "); }
          else if (gap > cw * 0.25 && !/\s$/.test(line) && !/^\s/.test(it.str)) { line += " "; }
        }
        line += it.str;
        end = it.x + it.w;
      });
      return line.replace(/\s+$/, "");
    }).join("\n");
  }

  /* Lo escrito en un formulario PDF (AcroForm) no está en el texto de la
     página: cada campo con valor va al final, una vez, como "Campo: valor"
     (las casillas sin marcar y las firmas no). */
  function formLines(perPage) {
    var seen = {}, out = [];
    perPage.forEach(function (annots) {
      (annots || []).forEach(function (a) {
        var name = a && a.subtype === "Widget" ? String(a.fieldName || "").replace(/\s+/g, " ").trim() : "";
        var v = name && !seen[name] ? a.fieldValue : null;
        if (Array.isArray(v)) { v = v.join(", "); }
        if (v == null || typeof v === "object") { return; }
        v = String(v).replace(/\s+/g, " ").trim();
        if (!v || /^off$/i.test(v)) { return; }
        seen[name] = true;
        out.push(name + ": " + v);
      });
    });
    return out;
  }

  function pdfToText(pdfjsLib, data) {
    return pdfjsLib.getDocument({ data: data, isEvalSupported: false, disableFontFace: true }).promise.then(function (pdf) {
      var pages = [];
      for (var i = 1; i <= pdf.numPages; i++) {
        pages.push(pdf.getPage(i).then(function (pg) {
          var annots = pg.getAnnotations ? pg.getAnnotations().catch(function () { return []; }) : [];
          return Promise.all([pg.getTextContent(), annots]);
        }));
      }
      return Promise.all(pages).then(function (contents) {
        var text = contents.map(function (c) { return itemsToText(c[0].items); }).join("\n\n");
        var form = formLines(contents.map(function (c) { return c[1]; }));
        return form.length ? text + "\n\n" + FORM_HEAD + "\n" + form.join("\n") : text;
      });
    });
  }

  var api = {
    extract: extract, detect: detect, fileHint: fileHint, pdfToText: pdfToText, itemsToText: itemsToText, docDate: docDate, docPlanYear: docPlanYear,
    TYPES: TYPES, makeDoc: makeDoc, quotePlans: quotePlans
  };
  root.QA = root.QA || {};
  root.QA.extract = api;
  if (typeof module !== "undefined" && module.exports) { module.exports = api; }
})(typeof window !== "undefined" ? window : globalThis);
