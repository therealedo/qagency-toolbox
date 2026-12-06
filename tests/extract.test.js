/* Lee el texto de los PDF de muestra (samples/, datos ficticios) y comprueba
   que se reconozca cada documento y se saquen los datos correctos. */
"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const X = require("../js/extract.js");
const C = require("../js/config.js");

const read = (name) => X.extract(fs.readFileSync(path.join(__dirname, "fixtures", name + ".txt"), "utf8"), name + ".pdf", "oc");

test("My Plans & Programs", () => {
  const r = read("My Plans and Programs");
  assert.equal(r.type, "oc_plans");
  assert.equal(r.line, "oc");
  assert.equal(r.net, "plans");
  assert.deepEqual(r.fields, {
    plan: "Ambetter Standard Silver", planId: "68398FL0030046", prima: "$25.40",
    miembros: "BEATRIZ DIAZ\nJUAN CARLOS DIAZ\nANA DIAZ", nombres: "BEATRIZ", apellidos: "DIAZ",
    efectiva: "01/01/2027", estado: "Active", compania: "AMBETTER", anio: "2027", plataforma: "MKPL"
  });
});

test("Eligibility Letter: ingreso, hogar y documentos pedidos con persona y fecha límite", () => {
  const r = read("Eligibility Letter");
  assert.equal(r.type, "oc_elig");
  assert.equal(r.net, "eligibility");
  assert.equal(r.fields.appId, "4412345678");
  assert.equal(r.fields.anio, "2027");
  assert.equal(r.fields.ingreso, "$32,000.00");
  assert.equal(r.fields.hogar, "4");
  assert.deepEqual(r.fields.docs, [{ cat: "income", persona: "BEATRIZ DIAZ", fecha: "02/12/2027" }]);
  assert.equal(r.fields.nombres + " " + r.fields.apellidos, "BEATRIZ DIAZ");
});

/* Aviso de muestra de CMS (nombres e IDs ficticios): cada fila de ACTION
   pide un documento, con un punto debajo de cada persona que debe enviarlo. */
test("Eligibility Notice: los documentos que pide el Mercado, con persona y fecha límite", () => {
  const r = read("OC Eligibility Notice Docs");
  assert.equal(r.type, "oc_elig");
  assert.equal(r.net, "eligibility");
  assert.deepEqual(r.fields.docs, [
    { cat: "citizenship", persona: "LAURA RAMOS", fecha: "02/20/2023" },
    { cat: "citizenship", persona: "DIEGO RAMOS", fecha: "02/20/2023" },
    { cat: "income", persona: "LAURA RAMOS", fecha: "02/15/2023" }
  ]);
});

/* Debajo del nombre solo va la inicial del apellido ("PEDRO / R"): el punto
   de cada columna dice a quién se le piden los documentos. */
test("Aviso de elegibilidad con iniciales: documentos para cada persona con su punto", () => {
  const r = read("OC Eligibility Notice Initials");
  assert.equal(r.type, "oc_elig");
  assert.deepEqual(r.fields.docs, [
    { cat: "immigration", persona: "PEDRO", fecha: "02/25/2027" },
    { cat: "immigration", persona: "MARISOL", fecha: "02/25/2027" }
  ]);
});

/* El aviso de la agencia pone los nombres en dos filas: nombres y apellidos. */
const eligPage = (rows) => X.itemsToText([
  textItem("Primary contact", 39, 700), textItem("Marketplace Eligibility Notice", 300, 700),
  textItem("Laura Ramos", 39, 688),
  textItem("$31,200/year", 40, 600),
  textItem("Laura", 440, 580), textItem("Diego", 490, 580), textItem("Sofia", 540, 580),
  textItem("Ramos", 440, 568), textItem("Ramos", 490, 568), textItem("Ramos", 540, 568),
  textItem("Applied for coverage.", 40, 550), textItem("•", 505, 550), textItem("•", 555, 550),
  textItem("ACTION: Next steps", 40, 500)
].concat(rows));

test("Eligibility Notice: con nombres y apellidos en dos filas, el documento es de quien tiene el punto", () => {
  const text = eligPage([
    textItem("By January 31, 2027, submit documents to confirm immigration status. See Submitting", 40, 480),
    textItem("Documents, attached.", 40, 468), textItem("•", 555, 468),
    textItem("By January 15, 2027, submit documents to confirm Social Security number. See", 40, 450),
    textItem("Submitting Documents, attached.", 40, 438), textItem("•", 505, 438), textItem("•", 555, 438)
  ]);
  const r = X.extract(text, "document.pdf", "oc");
  assert.equal(r.type, "oc_elig");
  assert.deepEqual(r.fields.docs, [
    { cat: "immigration", persona: "SOFIA RAMOS", fecha: "01/31/2027" },
    { cat: "ssn", persona: "DIEGO RAMOS", fecha: "01/15/2027" },
    { cat: "ssn", persona: "SOFIA RAMOS", fecha: "01/15/2027" }
  ]);
});

test("Eligibility Notice en español: «Antes del … envíe documentos para confirmar …»", () => {
  const text = eligPage([
    textItem("Antes del 31 de enero de 2027, envíe documentos para confirmar su ciudadanía.", 40, 480),
    textItem("•", 505, 480)
  ]);
  assert.deepEqual(X.extract(text, "document.pdf", "oc").fields.docs, [{ cat: "citizenship", persona: "DIEGO RAMOS", fecha: "01/31/2027" }]);
});

/* lo que la tabla angosta no debe romper: el texto pegado (cada fila con
   sus puntos en otra columna) sigue con un punto por persona = todos; una
   fila sin punto final no se junta con la de abajo; una línea que sigue la
   fila y empieza con "by" no es otra fila */
test("Eligibility Notice: texto pegado, filas sin punto final y líneas que empiezan con «by»", () => {
  const pegado = [
    "Marketplace Eligibility Notice", "Application ID # 4412345678",
    "Laura Ramos  Diego Ramos", "Applied for coverage.  •  •", "ACTION: Next steps",
    "By February 20, 2027, submit documents to confirm citizenship. See Submitting Documents, attached.  •  •",
    "Likely eligible for Medicaid based on this month's household income. We sent your information to your state agency.  •  •"
  ].join("\n");
  const r = X.extract(pegado, "document.pdf", "oc").fields;
  assert.deepEqual(r.docs, [
    { cat: "citizenship", persona: "LAURA RAMOS", fecha: "02/20/2027" }, { cat: "citizenship", persona: "DIEGO RAMOS", fecha: "02/20/2027" }]);
  assert.deepEqual(r.referidos, [{ nombre: "LAURA RAMOS", programa: "Medicaid" }, { nombre: "DIEGO RAMOS", programa: "Medicaid" }]);
  const sinPunto = fixture("OC Eligibility Notice Docs")
    .replace("confirm citizenship. See Submitting\nDocuments, attached.", "confirm citizenship See Submitting\nDocuments attached")
    .replace(/By February 15, 2023, submit documents to confirm household income\. See\nSubmitting Documents, attached\.( +•)/, "Report a change in household income to the Marketplace$1");
  assert.deepEqual(X.extract(sinPunto, "document.pdf", "oc").fields.docs.map((d) => d.cat), ["citizenship", "citizenship"]);
  const by = fixture("OC Eligibility Notice Narrow ES").replace("Antes del 9 de marzo de 2027,\npresente documentos para\nconfirmar estatus migratorio\n",
    "Antes del 9 de marzo de 2027,\npresente documentos para\nconfirmar estatus migratorio\nby the applicant\n");
  assert.deepEqual(X.extract(by, "document.pdf", "oc").fields.docs.map((d) => d.persona), ["GLORIA", "TOMAS"]);
});

test("Eligibility Notice pegado sin columnas: sin saber de quién es, la persona queda vacía", () => {
  const text = [
    "Marketplace Eligibility Notice", "Application ID # 4412345678",
    "Laura        Diego", "Ramos        Ramos",
    "Applied for coverage.                              •      •",
    "ACTION: Next steps",
    "By February 15, 2027, submit documents to confirm household income. See",
    "Submitting Documents, attached.                              •",
    "By February 20, 2027, submit documents to confirm citizenship. See Submitting",
    "Documents, attached.                              •      •"
  ].join("\n");
  assert.deepEqual(X.extract(text, "document.pdf", "oc").fields.docs, [
    { cat: "income", persona: "", fecha: "02/15/2027" },
    { cat: "citizenship", persona: "LAURA RAMOS", fecha: "02/20/2027" },
    { cat: "citizenship", persona: "DIEGO RAMOS", fecha: "02/20/2027" }
  ]);
});

test("Eligibility Letter: el rótulo de una fila nunca se toma como persona", () => {
  const text = fs.readFileSync(path.join(__dirname, "fixtures", "Eligibility Letter.txt"), "utf8").replace(
    "Beatriz Diaz                         Proof of yearly income",
    "Proof of yearly income               Proof of yearly income");
  const docs = X.extract(text, "document.pdf", "oc").fields.docs;
  assert.deepEqual(docs, [{ cat: "income", persona: "", fecha: "02/12/2027" }]);
});

test("App Summary: nunca se toma el Seguro Social", () => {
  const r = read("App Summary");
  assert.equal(r.type, "oc_app");
  assert.equal(r.net, "appsummary");
  assert.equal(r.fields.appId, "4412345678");
  assert.equal(r.fields.ingreso, "$32,000.00");
  assert.equal(r.fields.hogar, "4");
  assert.equal(r.fields.dob, "03/14/1985");
  assert.equal(r.fields.direccion, "123 Main St, Miami, FL 33101");
  assert.doesNotMatch(JSON.stringify(r.fields), /1234"|\*\*\*/);
});

test("Aplicación de Medicare en español", () => {
  const r = read("Diaz Beatriz - Medicare App Summary ES");
  assert.equal(r.type, "mc_app");
  assert.equal(r.line, "mc");
  const f = r.fields;
  assert.equal(f.mbi, "1EG4TE5MK73");
  assert.equal(f.parteA, "01/01/2023");
  assert.equal(f.parteB, "02/01/2023");
  assert.equal(f.efectiva, "01/01/2027");
  /* el contrato (H-PBP) va dentro del nombre del plan */
  assert.equal(f.plan, "AARP Medicare Advantage from UHC FL-0020 (HMO-POS) H1045-012-000");
  assert.equal(f.contrato, undefined);
  assert.equal(f.periodoMC, "AEP");
  assert.equal(f.medicaid, "9876543210");
  assert.equal(f.pcp, "Dr. Carlos Rivera");
  assert.equal(f.pcpId, "000123456");
  assert.equal(f.confirmacion, "A1B2C3D4E5");
  /* el Writing ID ya no se lee: basta con el NPN */
  assert.equal(f.escritura, undefined);
  assert.doesNotMatch(JSON.stringify(f), /1234567"/);
  assert.equal(f.npn, "12345678");
  assert.equal(f.compania, "UNITED HEALTHCARE");
});

test("Aplicación de Medicare en inglés, en tabla", () => {
  const f = read("Humana Enrollment Confirmation").fields;
  assert.equal(f.compania, "HUMANA");
  assert.equal(f.mbi, "1EG4TE5MK73");
  assert.equal(f.parteA, "01/01/2023");
  assert.equal(f.parteB, "02/01/2023");
  assert.equal(f.efectiva, "01/01/2027");
  assert.equal(f.plan, "Humana Gold Plus H1036-077", "ya trae el contrato: no se repite");
  assert.equal(f.contrato, undefined);
  assert.equal(f.periodoMC, "AEP");
  assert.equal(f.pcp, "Carlos Rivera MD");
  assert.equal(f.confirmacion, "7H2K99Q1");
  assert.equal(f.medicaid, undefined, "un Medicaid vacío no debe tomar el dato de otra celda");
});

/* Aplicaciones reales de Medicare (texto sacado del PDF por pdfToText, con
   nombres e IDs ficticios). Cada una se reconoce sin ayuda del nombre del
   archivo y da sus datos; un campo que el documento no trae queda vacío. */
const mcCarrier = (word) => C.CARRIERS.mc.find((c) => c.re.test(word)).name;
const MC_APPS = {
  Humana: { clienteTel: "(555) 010-4821", genero: "o",
    nombres: "ANDRES FELIPE", apellidos: "MORALES", mbi: "4CD5EF6GH78", parteA: "09/01/2010", parteB: "10/01/2010",
    efectiva: "01/01/2027", plan: "Humana Gold Plus - Diabetes and Heart (HMO C-SNP) H1036-311-000", periodoMC: "AEP",
    pcp: "RIVAS TOMAS J MD", pcpId: "731902", confirmacion: "H4QW27XTRA", prima: "$0.00", agente: "MARTA QUINTERO",
    compania: mcCarrier("Humana"), cmd: true
  },
  UHC: { genero: "a",
    nombres: "ELENA", apellidos: "NAVARRO", mbi: "5EF6GH7JK89", parteA: "11/01/2003", parteB: "11/01/2003",
    efectiva: "01/01/2027", plan: "IND - UHC Dual Complete FL-Y5 (HMO-POS D-SNP) (MAPD) H1045-073-000",
    medicaid: "1234509876", periodoMC: "AEP", pcp: "Hector Villalba", pcpId: "001234567890", prima: "$0.00",
    agente: "MARTA QUINTERO LUGO", npn: "19876543", compania: mcCarrier("UnitedHealthcare"),
    direccion: "1200 Sample Blvd, Naples, FL 34100"
  },
  Aetna: { clienteEmail: "client@example.com", clienteTel: "(555) 010-4477", genero: "a",
    nombres: "GLORIA", apellidos: "PAREDES", mbi: "6GH7JK8MN90", parteA: "08/01/2016", parteB: "08/01/2016",
    efectiva: "01/01/2027", plan: "Aetna Medicare Select (HMO) H1609-027", periodoMC: "AEP",
    pcp: "Benitez, Ramon, MD", pcpId: "506070", confirmacion: "T9876543210987A", prima: "$0.00",
    agente: "MARTA QUINTERO", compania: mcCarrier("Aetna"),
    direccion: "99 SE 1st PL, Cape Coral, FL 33900"
  },
  /* Freedom solo muestra "PQ22" como MBI, no trae fechas de Parte A/B y
     marca el período con casillas dibujadas: esos campos quedan vacíos */
  Freedom: {
    nombres: "NORA", apellidos: "BELTRAN", efectiva: "01/01/2027", plan: "Freedom Medi-Medi Partial (HMO D-SNP)",
    medicaid: "2345678901", confirmacion: "N10102026123456789", prima: "$0.00", agente: "LUCIA FERRER CAMPOS",
    compania: mcCarrier("Freedom Health")
  },
  /* Devoted deja la Parte A/B, el PCP y la prima en "-" */
  Devoted: { clienteEmail: "client727@example.com", clienteTel: "(555) 010-9684", genero: "o",
    nombres: "PABLO", apellidos: "ANDRES RUIZ", mbi: "7JK8MN9PQ01", efectiva: "01/01/2027",
    plan: "DEVOTED CHOICE GIVEBACK 016 FL (PPO) (H9884-016)", periodoMC: "AEP", confirmacion: "KZPTRWM5N2Q",
    agente: "LUCIA FERRER CAMPOS", npn: "18765432", compania: mcCarrier("Devoted Health"),
    direccion: "1000 Sample St Apt B, Lehigh Acres, FL 33900"
  }
};

test("Devoted con médico y SEP: lee el PCP, su NPI y el motivo del SEP", () => {
  const text = fs.readFileSync(path.join(__dirname, "fixtures", "Medicare App Devoted.txt"), "utf8")
    .replace(/^PCP +-/m, "PCP Ramon Villar").replace(/^NPI +-/m, "NPI 1234567893")
    .replace(/^Provider Location +-/m, "Provider Location 100 Test Ave Ste 2, Miami, FL 33100")
    .replace(/^Pcp Is Current Patient +-/m, "Pcp Is Current Patient Yes")
    .replace("Enrollment Period AEP", "Enrollment Period SEP: Applicant no longer meets SNP status");
  const f = X.extract(text, "Enrollment.pdf", "mc").fields;
  assert.equal(f.pcp, "Ramon Villar");
  assert.equal(f.pcpId, "1234567893");
  assert.equal(f.periodoMC, "SEP");
  assert.equal(f.motivoSepMC, "Applicant no longer meets SNP status");
  assert.equal(f.npn, "18765432");
});

for (const [carrier, expected] of Object.entries(MC_APPS)) {
  test("Aplicación de Medicare " + carrier + ": tipo y datos", () => {
    const text = fs.readFileSync(path.join(__dirname, "fixtures", "Medicare App " + carrier + ".txt"), "utf8");
    const r = X.extract(text, "Medicare App " + carrier + ".pdf", "mc");
    assert.equal(r.type, "mc_app");
    assert.equal(r.line, "mc");
    assert.deepEqual(r.fields, expected);
  });

  test("Aplicación de Medicare " + carrier + ": se reconoce sin el nombre del archivo", () => {
    const text = fs.readFileSync(path.join(__dirname, "fixtures", "Medicare App " + carrier + ".txt"), "utf8");
    assert.equal(X.extract(text, "document.pdf", "oc").type, "mc_app");
    assert.equal(X.extract(text, "scan0001.pdf", "supp").type, "mc_app");
  });
}

test("Aplicación de Medicare: un rótulo nunca se toma como valor", () => {
  const text = "Medicare Number: 1EG4TE5MK73\nPart A effective date\n01/01/2020\nProposed effective date\n01/01/2027\n" +
    "Primary Care Physician (PCP)\nPCP ID:\nPCP Name:\nCurrent Patient of PCP?\n" +
    "If you do not complete the Provider ID, a Primary Care provider will be\nselected for you by the Plan.\n" +
    "Election Type:     ICEP/IEP   AEP   MA OEP    SEP (type)\nWriting ID: 7654321";
  const f = X.extract(text, "document.pdf", "mc").fields;
  assert.equal(f.efectiva, "01/01/2027", "la fecha de la Parte A no es la fecha efectiva");
  assert.equal(f.pcp, undefined);
  assert.equal(f.pcpId, undefined);
  assert.equal(f.periodoMC, undefined, "una lista de opciones sin marcar no es el período");
  assert.equal(f.escritura, undefined);
});

test("SOA", () => {
  const r = read("SOA Diaz Beatriz");
  assert.equal(r.type, "mc_soa");
  assert.equal(r.net, "soa");
  assert.equal(r.fields.soaEstado, "firmado");
  assert.equal(r.fields.soaFecha, "11/12/2026");
  assert.equal(r.fields.nombres, "BEATRIZ");
});

/* El SOA en español de la agencia ("Formulario de Confirmación de Temas a
   Tratar") nombra los productos dentales, de la vista y de indemnización
   hospitalaria: es un SOA, no una aplicación suplementaria. Escaneado, el
   OCR puede perder los acentos o el título. */
test("SOA en español: es un SOA aunque nombre productos dentales y de hospital", () => {
  const es = fixture("SOA Agency ES");
  assert.equal(X.extract(es, "document.pdf", "supp").type, "mc_soa");
  assert.equal(X.extract(es, "BRNB422007E17FD_002637.pdf", "oc").type, "mc_soa");
  assert.equal(X.extract(es, "BRNB422007E17FD_002637.pdf", "oc").net, "soa");
  assert.equal(X.detect(es.replace(/Confirmación/g, "Confirmacion"), "scan.pdf"), "mc_soa");
  assert.equal(X.detect(es.replace(/Formulario de Confirmación de Temas a Tratar/g, "Formulario"), "scan.pdf"), "mc_soa");
});

test("Comprobante de pago: método y autopay", () => {
  const r = read("Payment Receipt");
  assert.equal(r.type, "pay");
  assert.deepEqual(r.fields, {
    pagoEstado: "PAYMENT", pagoMonto: "$25.40", pagoConf: "PAY123456789", pagoFecha: "11/14/2026",
    pagoMetodo: "Tarjeta CC", autopay: "On", compania: "AMBETTER"
  });
});

test("Aplicación dental", () => {
  const r = read("Dental Application");
  assert.equal(r.type, "supp_app");
  assert.equal(r.line, "supp");
  assert.equal(r.fields.producto, "Dental");
  assert.equal(r.fields.compania, "FLORIDA BLUE (FCL)");
  assert.equal(r.fields.prima, "$38.50");
  assert.equal(r.fields.efectiva, "12/01/2026");
  /* Suplementario solo guarda el Policy #: sin número de póliza va el de
     la aplicación; ni App ID ni tipo de plan */
  assert.equal(r.fields.appId, undefined);
  assert.equal(r.fields.poliza, "2026111400123");
  assert.equal(r.fields.tipoPlan, undefined);
});

test("Aplicación dental de Florida Blue: el titular y cada dependiente salen de sus bloques", () => {
  const text = [
    "Application ID: 7-", "200334455667", "Lopez, Marta - XXX-XX-1234", "BlueDental Copayment QF",
    "Applicant Information",
    "First, M.I.,    Social Security          Date of              Relationship to    Zip",
    "Last       Number/ITIN              Birth                 Applicant    Code",
    "Marta,", "XXX-XX-1234    44   03/15/1982 Female Self           33101", "Lopez Vidal",
    "Elena,", "XXX-XX-5678    17   07/22/2009 Female Daughter       33101", "Lopez Vidal",
    "Personal Details", "Personal Details - Marta, Lopez Vidal",
    "First Name :   Marta", "M.I. :", "Last Name :  Lopez Vidal", "Date of Birth :  03/15/1982", "Gender :  Female",
    "Home Address", "Street Address :  100 Palm St", "City :  Miami",
    "Dependent - Elena, Lopez Vidal",
    "First Name :   Elena", "M.I. :", "Last Name :  Lopez Vidal", "Date of Birth :  07/22/2009", "Gender :  Female",
    "Relationship to Applicant :  Daughter",
    "Dependent - Pablo, Lopez Vidal",
    "First Name :  Al", "Last Name :  Lopez Vidal", "Date of Birth :  01/05/2013", "Gender :  Male",
    "Relationship to Applicant :  Son",
    "Other Insurance Information", "Florida Combined Life Insurance Company, Inc.", "Dental"
  ].join("\n");
  const r = X.extract(text, "index.pdf", "supp");
  assert.equal(r.type, "supp_app");
  assert.deepEqual(r.fields.personas, [
    { nombre: "MARTA LOPEZ VIDAL", titular: true, dob: "03/15/1982" },
    { nombre: "ELENA LOPEZ VIDAL", parentesco: "Hijo/a", dob: "07/22/2009", sexo: "a" },
    { nombre: "AL LOPEZ VIDAL", parentesco: "Hijo/a", dob: "01/05/2013", sexo: "o" }
  ]);
  assert.equal(r.fields.dob, "03/15/1982");
});

test("Aplicación suplementaria: el Application ID partido al final de la línea va entero al Policy #", () => {
  const head = "Florida Combined Life Insurance Company, Inc.\nApplication ID: 7-\n200334455667\nBlueDental Copayment QF\n" +
    "First Name : Marta\nLast Name : Lopez Vidal\nRequested Effective Date: 01/01/2027";
  assert.equal(X.extract(head, "index.pdf", "supp").fields.poliza, "7-200334455667");
  /* en la misma línea, también */
  assert.equal(X.extract(head.replace("7-\n", "7-"), "index.pdf", "supp").fields.poliza, "7-200334455667");
  /* con número de póliza, manda la póliza */
  assert.equal(X.extract(head + "\nPolicy Number: FCL884422", "index.pdf", "supp").fields.poliza, "FCL884422");
  /* una línea de abajo que no es la continuación no se pega */
  assert.equal(X.extract(head.replace("200334455667", "Submission Type: Electronic"), "index.pdf", "supp").fields.poliza, undefined);
});

test("Aplicación de vida: producto, App ID y beneficiario", () => {
  const text = "Occidental Life Insurance Company\nTerm Life Insurance Application\nApplication ID: OL-778899\n" +
    "First Name: Katherina\nLast Name: Collantes Vasquez\nMonthly Premium: $45.20\n" +
    "Primary Beneficiary: Collantes, Pedro (husband)\nRequested Effective Date: 05/15/2026";
  const r = X.extract(text, "app.pdf", "oc");
  assert.equal(r.type, "supp_app");
  assert.equal(r.fields.producto, "Life");
  assert.equal(r.fields.compania, "OCCIDENTAL");
  assert.equal(r.fields.appId, undefined);
  assert.equal(r.fields.poliza, "OL-778899");
  assert.equal(r.fields.beneficiario, "Collantes, Pedro (husband)");
});

test("el nombre del archivo ayuda cuando el documento no trae texto", () => {
  assert.equal(X.extract("", "SOA_Diaz_Beatriz.pdf", "mc").type, "mc_soa");
  assert.equal(X.extract("", "Eligibility letter 2027.pdf", "oc").type, "oc_elig");
  assert.equal(X.extract("", "My Plans & Programs.png", "oc").type, "oc_plans");
  assert.equal(X.extract("", "Consent firmado.pdf", "oc").type, "consent");
  assert.equal(X.extract("", "scan0001.pdf", "oc").type, "unknown");
  assert.equal(X.extract("", "scan0001.pdf", "oc").count, 0);
});

test("un documento desconocido no inventa datos", () => {
  const r = X.extract("Lista de compras\nLeche 2\nPan 1\nHuevos 12\nGracias por su visita, vuelva pronto.", "nota.txt", "oc");
  assert.equal(r.type, "unknown");
  assert.deepEqual(r.fields, {});
});

/* ------------------------------------------------ Suplementario y pagos */

/* Un PDF con formulario (AcroForm) guarda lo que se escribió en sus campos,
   no en el texto de la página: pdfToText los agrega al final, uno por línea. */
const fakePdf = (pages) => ({
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: pages.length,
      getPage: (i) => Promise.resolve({
        getTextContent: () => Promise.resolve({ items: pages[i - 1].items }),
        getAnnotations: () => Promise.resolve(pages[i - 1].annots || [])
      })
    })
  })
});
const textItem = (str, x, y) => ({ str, transform: [10, 0, 0, 10, x, y], width: str.length * 5, height: 10 });

test("pdfToText: los valores de un formulario PDF van al final del texto", async () => {
  const lib = fakePdf([
    { items: [textItem("Name (Last, First)", 10, 700)], annots: [
      { subtype: "Widget", fieldName: "Last1", fieldValue: "Doe" },
      { subtype: "Widget", fieldName: "First1", fieldValue: "  Jane  " },
      { subtype: "Widget", fieldName: "Empty", fieldValue: "" },
      { subtype: "Widget", fieldName: "Agree", fieldValue: "Off", checkBox: true },
      { subtype: "Widget", fieldName: "Plan", fieldValue: "Plan100Max", radioButton: true },
      { subtype: "Widget", fieldName: "Plan", fieldValue: "Plan100Max", radioButton: true },
      { subtype: "Widget", fieldName: "Sign", fieldValue: { sig: true } },
      { subtype: "Link", url: "https://example.com" }
    ] },
    { items: [textItem("Page two", 10, 700)], annots: [{ subtype: "Widget", fieldName: "Last1", fieldValue: "Doe" }] }
  ]);
  const text = await X.pdfToText(lib, new Uint8Array());
  assert.equal(text, "Name (Last, First)\n\nPage two\n\nCampos del formulario:\nLast1: Doe\nFirst1: Jane\nPlan: Plan100Max");
});

/* El aviso de elegibilidad pone un punto debajo de cada persona: el texto
   conserva esas columnas (x / 4) para saber de quién es cada fila. */
test("itemsToText: los puntos de una tabla y los nombres de arriba quedan en su columna", () => {
  const text = X.itemsToText([
    textItem("Primary contact", 39, 650), textItem("Marketplace Eligibility Notice", 300, 650),
    textItem("help: $31,200/year", 40, 590),
    textItem("Laura Ramos", 455, 565), textItem("Diego Ramos", 526, 565),
    textItem("Applied for coverage.", 40, 542), textItem("•", 470, 540), textItem("•", 538, 540),
    textItem("submit documents to confirm household income.", 40, 260), textItem("•", 470, 260),
    textItem("•", 40, 200), textItem("Bring your ID", 50, 200)
  ]);
  const lines = text.split("\n");
  /* sin puntos, la separación de siempre (como mucho 30 espacios) */
  assert.equal(lines[0], "Primary contact" + " ".repeat(30) + "Marketplace Eligibility Notice");
  assert.equal(lines[1], "help: $31,200/year");
  assert.equal(lines[2].indexOf("Laura Ramos"), 114);
  assert.equal(lines[2].indexOf("Diego Ramos"), 132);
  assert.equal(lines[3].indexOf("•"), 118);
  assert.equal(lines[3].lastIndexOf("•"), 135);
  assert.equal(lines[4].indexOf("•"), 118);
  /* un punto al empezar la línea es una viñeta, no una columna */
  assert.equal(lines[5], "• Bring your ID");
});

test("itemsToText: la primera fila con puntos en la segunda línea de la página no rompe la lectura", () => {
  /* la fila de arriba (nombres al principio de una página) es la única que hay encima */
  const text = X.itemsToText([
    textItem("Laura Ramos", 455, 700),
    textItem("Applied for coverage.", 40, 680), textItem("•", 470, 680)
  ]);
  const lines = text.split("\n");
  assert.equal(lines[0].indexOf("Laura Ramos"), 114);
  assert.equal(lines[1].indexOf("•"), 118);
});

test("pdfToText: un PDF sin formulario da solo el texto de sus páginas", async () => {
  const lib = fakePdf([{ items: [textItem("Payment receipt", 10, 700)] }, { items: [textItem("Total: $27.65", 10, 700)] }]);
  assert.equal(await X.pdfToText(lib, new Uint8Array()), "Payment receipt\n\nTotal: $27.65");
});

/* Documentos reales de Suplementario y comprobantes de pago (texto sacado
   del PDF por pdfToText; nombres, IDs, teléfonos y direcciones ficticios).
   Cada uno se reconoce sin ayuda del nombre del archivo y da sus datos; un
   campo que el documento no muestra queda vacío. `read` es la pestaña
   abierta al soltar el documento. */
const carrierOf = (line, word) => (C.CARRIERS[line].find((c) => c.re.test(word)) || { name: "(sin compañía para " + word + ")" }).name;
/* el texto con saltos de línea de Unix, como lo deja el lector: con
   core.autocrlf los fixtures pueden llegar con CRLF */
const fixture = (name) => fs.readFileSync(path.join(__dirname, "fixtures", name + ".txt"), "utf8").replace(/\r\n/g, "\n");
const GR = carrierOf("supp", "Golden Rule");
const ALLSTATE = carrierOf("supp", "Integon Indemnity Corporation");
const AGENT_GR = { agente: "MARTA R QUINTERO", npn: "19876543" };
const SUPP_APP = { type: "supp_app", line: "supp", net: "appsummary", read: "supp" };
const PAY = { type: "pay", line: "", net: "payment" };
const SUPP_DOCS = {
  "Supp App Golden Rule Hospital AdvantageGuard": Object.assign({}, SUPP_APP, { fields: Object.assign({
    nombres: "ROSA", apellidos: "MEDINA", compania: GR, producto: "Hospital", plan: "AdvantageGuard Hospital", prima: "$78.03",
    efectiva: "01/01/2027", poliza: "900123456", beneficiario: "Hector Medina (Spouse)" }, AGENT_GR) }),
  "Supp App Golden Rule Short Term": Object.assign({}, SUPP_APP, { fields: Object.assign({
    nombres: "DANIEL E", apellidos: "VEGA CASTILLO", compania: GR, producto: "Short Term", plan: "Plan 100 Max", prima: "$367.00",
    efectiva: "01/01/2027", poliza: "900234567" }, AGENT_GR) }),
  "Supp App Golden Rule ProtectorGuard": Object.assign({}, SUPP_APP, { fields: Object.assign({
    nombres: "NICOLAS", apellidos: "SALINAS MORA", compania: GR, producto: "Hospital", plan: "Health ProtectorGuard Select 2000",
    prima: "$59.66", efectiva: "01/01/2027", poliza: "900345678", beneficiario: "Paula Rios (Significant other)" }, AGENT_GR) }),
  "Supp App Golden Rule Hospital Indemnity": Object.assign({}, SUPP_APP, { fields: Object.assign({
    nombres: "SILVIA", apellidos: "LUNA PRIETO", compania: GR, producto: "Hospital", plan: "Hospital Indemnity", prima: "$38.38",
    efectiva: "01/01/2027", poliza: "900456789" }, AGENT_GR) }),
  /* la prima es el total mensual de la tabla, no un rider ni "Premium Amount Sent" */
  "Supp App Allstate Accident": Object.assign({}, SUPP_APP, { fields: { clienteEmail: "julio.mena@example.com", clienteTel: "(555) 010-4455", direccion: "700 Palmetto Rd, Venice, FL 34285",
    nombres: "JULIO", apellidos: "MENA DUARTE", compania: ALLSTATE, producto: "Accident", plan: "Accident Medical Expense Plan",
    prima: "$12.89", efectiva: "01/01/2027", beneficiario: "Mena Ochoa, Alba", agente: "LUCIA FERRER CAMPOS",
    /* "Persons to be insured": el titular con su DOB y su sexo */
    genero: "o", dob: "05/09/1993", personas: [{ nombre: "JULIO MENA DUARTE", titular: true, dob: "05/09/1993" }] } }),
  /* el formulario de Short Term de Allstate (National Health Insurance
     Company): habla de "eligibility determinations" pero no es una carta
     del Mercado. Las casillas del sexo van pegadas al nombre y la fecha
     efectiva sale dos veces pegada ("1/1/20271/1/2027") */
  "Supp App Allstate Short Term": Object.assign({}, SUPP_APP, { fields: { clienteEmail: "marcos.salinas7@example.com", clienteTel: "(239) 555-0147",
    direccion: "4100 Palm Way, Fort Myers, FL 33905", nombres: "MARCOS IVAN", apellidos: "SALINAS ORTEGA", compania: ALLSTATE, producto: "Short Term",
    plan: "Enhanced - $10,000 100/0", prima: "$412.37", efectiva: "01/01/2027", genero: "o", dob: "04/22/1991",
    personas: [{ nombre: "MARCOS IVAN SALINAS ORTEGA", titular: true, dob: "04/22/1991" },
      { nombre: "ELENA BRAVO DE SALINAS", parentesco: "Cónyuge", dob: "08/14/1993" }] } }),
  "Supp App Allstate Accident Spouse": Object.assign({}, SUPP_APP, { fields: { clienteEmail: "silvia.luna@example.com", clienteTel: "(555) 010-5501", direccion: "45000 Bay View Way, Fort Myers, FL 33901",
    nombres: "SILVIA", apellidos: "LUNA PRIETO", compania: ALLSTATE, producto: "Accident", plan: "Accident Medical Expense Plan",
    prima: "$26.61", efectiva: "01/01/2027", beneficiario: "Luna Prieto, Ramon", agente: "LUCIA FERRER CAMPOS",
    genero: "a", dob: "02/14/1986", personas: [{ nombre: "SILVIA LUNA PRIETO", titular: true, dob: "02/14/1986" },
      { nombre: "RAMON LUNA PRIETO", parentesco: "Cónyuge", dob: "09/09/1984", sexo: "o" }] } }),
  /* un dependiente en la fila "A. Dependents", sin parentesco escrito */
  "Supp App Allstate Accident Dependent": Object.assign({}, SUPP_APP, { fields: { clienteEmail: "julio.mena@example.com", clienteTel: "(555) 010-4455", direccion: "700 Palmetto Rd, Venice, FL 34285",
    nombres: "JULIO", apellidos: "MENA DUARTE", compania: ALLSTATE, producto: "Accident", plan: "Accident Medical Expense Plan",
    prima: "$12.89", efectiva: "01/01/2027", beneficiario: "Mena Ochoa, Alba", agente: "LUCIA FERRER CAMPOS",
    genero: "o", dob: "05/09/1993", personas: [{ nombre: "JULIO MENA DUARTE", titular: true, dob: "05/09/1993" },
      { nombre: "ALBA ROSA MENA OCHOA", dob: "06/15/2021", sexo: "a" }] } }),
  /* Florida Blue no muestra la prima en la aplicación */
  "Supp App Dental Florida Blue": Object.assign({}, SUPP_APP, { fields: {
    nombres: "MARIO", apellidos: "BENITEZ", compania: carrierOf("supp", "Florida Combined Life"), producto: "Dental",
    plan: "BlueDental Copayment QF", efectiva: "10/01/2026", agente: "LUCIA FERRER CAMPOS",
    /* sin número de póliza, el Application ID ("2-" y el resto abajo) */
    poliza: "2-100198765432" } }),
  "Supp App Dental Cigna": Object.assign({}, SUPP_APP, { fields: { clienteEmail: "laura.pineda@example.com",
    nombres: "LAURA", apellidos: "PINEDA", compania: carrierOf("supp", "Cigna"), producto: "Dental", plan: "Cigna Dental Vision Hearing 3500",
    prima: "$62.66", efectiva: "09/01/2026", agente: "MARTA QUINTERO" } }),
  /* "No Dependents added" no es un beneficiario; el NPN viene en el enlace */
  "Supp App Dental Humana": Object.assign({}, SUPP_APP, { fields: { clienteEmail: "tomas.ibarra@example.com", clienteTel: "(555) 010-2843", direccion: "450 Orchid Ct, Naples, COLLIER, FL 34102",
    nombres: "TOMAS", apellidos: "IBARRA", compania: carrierOf("supp", "Humana"), producto: "Dental", plan: "Dental Value HI215",
    prima: "$11.99", efectiva: "08/01/2026", agente: "MARTA QUINTERO", npn: "19876543" } }),
  "Supp App Dental Allstate": Object.assign({}, SUPP_APP, { fields: {
    nombres: "ANDRES", apellidos: "FERRO LIMA", compania: carrierOf("supp", "National Health Insurance Company"), producto: "Dental",
    plan: "Copay Plan 2", efectiva: "07/03/2026", agente: "LUCIA FERRER CAMPOS", genero: "o",
    direccion: "1100 Garden Club Blvd, Cape Coral, FL 33901", clienteEmail: "andres.ferro@example.com", clienteTel: "(555) 010-9031",
    /* la misma tabla "Name  Birthdate" del Short Term */
    dob: "03/12/1995", personas: [{ nombre: "ANDRES FERRO LIMA", titular: true, dob: "03/12/1995" }] } }),
  /* la tarjeta es un escaneo: este es el texto que da el OCR */
  "Supp ID Card Allstate Dental OCR": { type: "supp_card", line: "supp", net: "card", read: "supp", fields: {
    nombres: "ANDRES", apellidos: "FERRO LIMA", compania: carrierOf("supp", "Allstate"), producto: "Dental", plan: "Select Dental PPO Plan",
    poliza: "2011223344", efectiva: "07/03/2026" } },
  /* la misma tarjeta en PDF: el logo de Allstate es una imagen y el texto
     solo nombra la red (Aetna Dental Administrators) y la aseguradora */
  "Supp ID Card Allstate Dental": { type: "supp_card", line: "supp", net: "card", read: "supp", fields: {
    nombres: "ANDRES", apellidos: "FERRO LIMA", compania: carrierOf("supp", "Allstate"), producto: "Dental", plan: "Select Dental PPO Plan",
    poliza: "2011223344", efectiva: "07/03/2026" } },
  "Payment Oscar": Object.assign({}, PAY, { read: "oc", fields: {
    pagoEstado: "PAYMENT", pagoMonto: "$530.95", pagoFecha: "10/19/2026", pagoConf: "0Qk3TzWbN7pLs2HdVx9RfM4cYa6EuJ1oGi8BnK5wPq3Z",
    compania: carrierOf("oc", "Oscar"), nombres: "VICTOR", apellidos: "PAZ" } }),
  "Payment UHC": Object.assign({}, PAY, { read: "oc", fields: {
    pagoEstado: "PAYMENT", pagoMonto: "$27.65", pagoFecha: "10/19/2026", pagoConf: "301928374655", autopay: "On",
    compania: carrierOf("oc", "UHC"), nombres: "ANA DEL CARMEN", apellidos: "RIOS SOTO" } }),
  /* Wellpoint no muestra ni el monto ni la fecha */
  "Payment Wellpoint": Object.assign({}, PAY, { read: "oc", fields: {
    pagoEstado: "PAYMENT", pagoConf: "PSTG261001QWERTY7Z", compania: carrierOf("oc", "Wellpoint") } }),
  /* la fecha es la del encabezado que pone el navegador al imprimir */
  "Payment Ambetter": Object.assign({}, PAY, { read: "oc", fields: {
    pagoEstado: "PAYMENT", pagoMonto: "$79.15", pagoFecha: "09/28/2026", pagoConf: "817263540", pagoMetodo: "Tarjeta CC",
    compania: carrierOf("oc", "Ambetter") } }),
  /* en Suplementario el comprobante trae también producto, plan y póliza */
  "Payment GeoBlue International": Object.assign({}, PAY, { read: "supp", fields: {
    pagoEstado: "PAYMENT", pagoMonto: "$149.94", compania: carrierOf("supp", "Blue Cross Blue Shield Global Solutions"),
    producto: "International", plan: "Medical Coverage for Travel - Single Trip Platinum", poliza: "905512348", efectiva: "09/10/2026",
    nombres: "RAUL", apellidos: "PONCE MEDINA" } }),
  "Payment Florida Blue Dental": Object.assign({}, PAY, { read: "supp", fields: {
    pagoEstado: "PAYMENT", pagoMonto: "$69.46", pagoFecha: "08/14/2026", pagoConf: "150099887", pagoMetodo: "Tarjeta CC",
    compania: carrierOf("supp", "Florida Combined Life"), producto: "Dental", plan: "BlueDental Copayment QF", efectiva: "09/01/2026" } })
};

/* el Short Term de Allstate sigue siéndolo con el título partido o sin él
   ("eligibility determinations" de la autorización no es una carta del
   Mercado), y el titular no se pierde si la marca va después de la letra */
test("Supp App Allstate Short Term: sin el título entero y con la marca después de la letra", () => {
  const t = fixture("Supp App Allstate Short Term");
  const title = "ENROLLMENT FORM FOR SHORT TERM MEDICAL INSURANCE";
  for (const v of [t.replace(title, "ENROLLMENT FORM\nFOR SHORT TERM MEDICAL INSURANCE"), t.replace(title, "NHIC " + title), t.replace(title + "\n", "")]) {
    assert.equal(X.extract(v, "document.pdf", "oc").type, "supp_app");
  }
  /* un formulario de inscripción de Medicare que nombra dental o visión no
     es una aplicación suplementaria */
  const mc = fixture("Medicare App Freedom");
  assert.equal(X.extract("Enrollment Form for Medicare Advantage plans with dental and vision\n" + mc, "document.pdf", "mc").type, "mc_app");
  const f = X.extract(t.replace("Marcos Ivan □n M □ F", "Marcos Ivan □ M □ Fn"), "document.pdf", "supp").fields;
  assert.deepEqual(f.personas.map((p) => p.nombre), ["MARCOS IVAN SALINAS ORTEGA", "ELENA BRAVO DE SALINAS"]);
  assert.equal(f.dob, "04/22/1991");
});

for (const [name, exp] of Object.entries(SUPP_DOCS)) {
  test(name + ": tipo y datos", () => {
    const r = X.extract(fixture(name), name + ".pdf", exp.read);
    assert.equal(r.type, exp.type);
    assert.equal(r.line, exp.line);
    assert.equal(r.net, exp.net);
    assert.deepEqual(r.fields, exp.fields);
  });

  test(name + ": se reconoce sin el nombre del archivo", () => {
    assert.equal(X.extract(fixture(name), "document.pdf", "oc").type, exp.type);
    assert.equal(X.extract(fixture(name), "scan0001.pdf", "mc").type, exp.type);
  });
}

/* La tabla "Persons to be insured" con otras filas en A y B (cada una y la
   línea de su parentesco). */
const insured = (rowA, kinA, rowB, kinB) => X.extract(fixture("Supp App Allstate Accident Dependent")
  .replace(/^A\. Dependents.*\nlist relationship below.*\nB\. Dependents.*\nlist relationship below.*$/m,
    () => ["A. Dependents           " + rowA, kinA || "list relationship below",
      "B. Dependents" + (rowB ? "           " + rowB : ""), kinB || "list relationship below"].join("\n")),
  "x.pdf", "supp").fields.personas.slice(1);

test("Supp Allstate: una columna angosta no mete la letra del sexo en el nombre", () => {
  const alba = [{ nombre: "ALBA ROSA MENA OCHOA", dob: "06/15/2021", sexo: "a" }];
  assert.deepEqual(insured("Mena Ochoa, Alba Rosa F     06/15/2021"), alba);
  assert.deepEqual(insured("Mena Ochoa, Alba Rosa F 06/15/2021"), alba);
  assert.deepEqual(insured("Mena Ochoa, Alba R.      06/15/2021"), [{ nombre: "ALBA R MENA OCHOA", dob: "06/15/2021" }]);
});

test("Supp Allstate: el parentesco escrito es solo de la fila de su bloque", () => {
  const sin = [{ nombre: "ALBA ROSA MENA OCHOA", dob: "06/15/2021", sexo: "a" }];
  assert.deepEqual(insured("Mena Ochoa, Alba Rosa    F    06/15/2021", "", "Mena Ruiz, Pablo Andres    M", "Stepson list relationship below"), sin);
  assert.deepEqual(insured("Mena Ochoa, Alba Rosa    F    06/15/2021", "", "Mena Ruiz, Pablo    M    3/3/2015", "Nephew list relationship below"),
    sin.concat({ nombre: "PABLO MENA RUIZ", parentesco: "Otro", dob: "03/03/2015", sexo: "o" }));
});

test("Supp Allstate: nombres largos y con cualquier acento, y el JR al final", () => {
  assert.deepEqual(insured("Mena Ochoa, Maria de los Angeles    F    06/15/2021", "", "Mena de la Cruz, Inês    F    3/3/2015")
    .map((p) => p.nombre), ["MARIA DE LOS ANGELES MENA OCHOA", "INÊS MENA DE LA CRUZ"]);
  assert.deepEqual(insured("Mena Duarte, Julio Jr.    M    3/4/2015", "Son list relationship below"),
    [{ nombre: "JULIO MENA DUARTE JR", parentesco: "Hijo/a", dob: "03/04/2015", sexo: "o" }]);
  /* el JR antes de la inicial, y un acento escrito como letra más marca */
  assert.deepEqual(insured("Mena Duarte, Julio Jr. A.    M    3/4/2015", "", "Mena Ochoa, Inês    F    3/3/2015")
    .map((p) => p.nombre), ["JULIO A MENA DUARTE JR", "INÊS MENA OCHOA"]);
});

/* -------------------------------------------- documentos de Obamacare */

/* Documentos reales de Obamacare (texto de pdfToText o del OCR; nombres, IDs,
   direcciones y montos ficticios). Se leen sin el nombre del archivo. */
const OC_DOCS = {
  /* una aplicación con varios grupos de cobertura: el titular de la cuenta
     (arriba) no aplica, así que no es ninguno de los miembros y su nombre
     viene de otro documento; cada grupo trae su plan, su prima y sus
     miembros, y la prima es la suma de lo que paga el hogar */
  "OC My Plans & Programs Groups": { type: "oc_plans", net: "plans", fields: {
    plan: "Everyday Bronze", planId: "49004FL0010002", telCompania: "(877) 687-1169", prima: "$45.10", appId: "4412345700",
    miembros: "LUCIA MENDEZ RIVAS\nTOMAS MENDEZ RIVAS\nPEDRO MENDEZ RIVAS JR\nINES MENDEZ RIVAS", titularCuenta: "ROSALBA",
    efectiva: "01/01/2027", estado: "Initial enrollment", compania: "AMBETTER", anio: "2027", plataforma: "MKPL",
    grupos: [
      { plan: "Everyday Bronze", planId: "49004FL0010002", prima: "$0.00", compania: "AMBETTER", miembros: ["LUCIA MENDEZ RIVAS"] },
      { plan: "Everyday Bronze", planId: "49004FL0010002", prima: "$0.00", compania: "AMBETTER", miembros: ["TOMAS MENDEZ RIVAS"] },
      { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$45.10", compania: "AMBETTER", miembros: ["PEDRO MENDEZ RIVAS JR"] },
      { plan: "Everyday Bronze", planId: "49004FL0010002", prima: "$0.00", compania: "AMBETTER", miembros: ["INES MENDEZ RIVAS"] }
    ] } },
  /* cancelada a mitad de año: Terminada el día que dice la página, con la
     tarjeta que termina ese día (Ambetter), no la que se cambió en febrero */
  "OC My Plans & Programs Terminated": { type: "oc_plans", net: "plans", fields: { plan: "Elite Bronze", planId: "49004FL0010004",
    telCompania: "(877) 687-1169", prima: "$0.00", appId: "1234567891", compania: "AMBETTER", anio: "2026", efectiva: "03/01/2026",
    cancelacion: "terminated", procesoCancel: "cambio", fechaTermino: "11/20/2026", soloPila: true, nombreCuenta: "RAMIRO", miembros: "RAMIRO\nCELIA" } },
  /* "You've stopped your Marketplace coverage for 2027": no se renueva. La
     cobertura que se cancela es la de 2027 (no la de las tarjetas, 2026); la
     madre, dueña de la cuenta, no aplica y cada hijo tiene su grupo */
  "OC My Plans & Programs Stopped Coverage": { type: "oc_plans", net: "plans", fields: { cancelacion: "cancelled",
    planId: "30252FL0070062", telCompania: "(800) 352-2583", prima: "$262.80", appId: "1234567890", titularCuenta: "NADIA",
    procesoCancel: "renovacion", miembros: "BRUNO PARDO\nELIAN PARDO\nDARIO PARDO", efectiva: "01/01/2027", compania: "FLORIDA BLUE", anio: "2027",
    grupos: [
      { plan: "", planId: "30252FL0070062", prima: "$92.10", compania: "FLORIDA BLUE", miembros: ["BRUNO PARDO"] },
      { plan: "", planId: "30252FL0070062", prima: "$81.20", compania: "FLORIDA BLUE", miembros: ["ELIAN PARDO"] },
      { plan: "", planId: "30252FL0070062", prima: "$89.50", compania: "FLORIDA BLUE", miembros: ["DARIO PARDO"] }
    ] } },
  /* el titular tiene su propio grupo, después del de su hijo (un hijo
     adulto en los taxes de su madre): ella sigue siendo la titular */
  "OC My Plans & Programs Groups Owner": { type: "oc_plans", net: "plans", fields: { titularPlan: "MARISOL LUNA PAZ",
    plan: "Clarity Silver", planId: "49004FL0010031", telCompania: "(877) 687-1169", prima: "$78.37", appId: "4412345701",
    miembros: "MARISOL LUNA PAZ\nANDRES VEGA LUNA", nombres: "MARISOL", apellidos: "LUNA PAZ",
    efectiva: "01/01/2027", estado: "Initial enrollment", compania: "AMBETTER", anio: "2027",
    grupos: [
      { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$22.50", compania: "AMBETTER", miembros: ["ANDRES VEGA LUNA"] },
      { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$55.87", compania: "AMBETTER", miembros: ["MARISOL LUNA PAZ"] }
    ] } },
  /* un plan dental del Mercado para los mismos miembros no es otro grupo de
     cobertura: la prima es la del plan de salud */
  "OC My Plans & Programs Dental": { type: "oc_plans", net: "plans", fields: { titularPlan: "LAURA RAMOS",
    plan: "Clarity Silver", planId: "12345FL0020045", prima: "$1.40", appId: "4412345702", miembros: "LAURA RAMOS\nDIEGO RAMOS",
    nombres: "LAURA", apellidos: "RAMOS", efectiva: "01/01/2027", estado: "Active", compania: "AMBETTER", telCompania: "(800) 555-0100", anio: "2027" } },
  /* el plan es "Clarity Silver", no "Communication" (el menú de la izquierda) */
  "OC My Plans & Programs Ambetter": { type: "oc_plans", net: "plans", fields: { titularPlan: "LAURA RAMOS",
    plan: "Clarity Silver", planId: "12345FL0020045", prima: "$1.40", appId: "4412345678", miembros: "LAURA RAMOS\nDIEGO RAMOS",
    nombres: "LAURA", apellidos: "RAMOS", efectiva: "01/01/2027", estado: "Active", compania: "AMBETTER", telCompania: "(800) 555-0100", anio: "2027" } },
  /* el plan es "Clarity Silver", no "Report a life" (el menú, en la línea del
     Plan ID); la fila del miembro parte el apellido y el año a la línea de abajo */
  "OC My Plans & Programs Wrapped": { type: "oc_plans", net: "plans", fields: { titularPlan: "MARTA LOPEZ VIDAL",
    plan: "Clarity Silver", planId: "12345FL0010031", prima: "$16.91", appId: "4412345679", miembros: "MARTA LOPEZ VIDAL",
    nombres: "MARTA", apellidos: "LOPEZ VIDAL", efectiva: "01/01/2027", estado: "Active", compania: "AMBETTER", telCompania: "(800) 555-0100", anio: "2027" } },
  /* el nombre parte su paréntesis alrededor de los botones "Go to my plan
     benefits" y "Change plans": el plan es lo de antes del paréntesis */
  "OC My Plans & Programs Florida Blue": { type: "oc_plans", net: "plans", fields: { titularPlan: "ROSA FUENTES MORA",
    plan: "myBlue Silver 26M02-04C", planId: "30252FL0070062", prima: "$104.00", appId: "4412345680", miembros: "ROSA FUENTES MORA",
    nombres: "ROSA", apellidos: "FUENTES MORA", efectiva: "12/01/2026", estado: "Initial enrollment", compania: "FLORIDA BLUE", telCompania: "(800) 352-2583", anio: "2026" } },
  /* los beneficios empiezan en su propia línea ("($0 Deductible / … / $20"),
     con el menú en medio ("Communication" / "preferences") y cortados con
     "…": el plan es la línea de arriba, pasando el botón "Go to my plan
     benefits" */
  "OC My Plans & Programs Benefits Line": { type: "oc_plans", net: "plans", fields: { titularPlan: "MARLEN QUIROZ",
    plan: "myBlue Essentials Silver 27M07-01C", planId: "30252FL0210001", prima: "$134.21", appId: "4412345702", miembros: "MARLEN QUIROZ",
    nombres: "MARLEN", apellidos: "QUIROZ", efectiva: "01/01/2027", estado: "Active", compania: "FLORIDA BLUE", telCompania: "(800) 352-2583", anio: "2027" } },
  /* el titular es el de la esquina de arriba ("Ramon     Menu") aunque salga
     segundo en Members, donde su fila trae las fechas encima del nombre */
  "OC My Plans & Programs Second Member": { type: "oc_plans", net: "plans", fields: { titularPlan: "RAMON DE LA PAZ",
    plan: "Clarity Silver", planId: "12345FL0010031", prima: "$7.67", appId: "4412345681", miembros: "RAMON DE LA PAZ\nLUCIA SOTO VERA",
    nombres: "RAMON", apellidos: "DE LA PAZ", efectiva: "01/01/2027", estado: "Active", compania: "AMBETTER", telCompania: "(800) 555-0100", anio: "2027" } },
  /* el plan comparte la línea con el menú ("Exemptions") y el botón, y sus
     beneficios van en la línea de abajo; "(HSA)" es parte del nombre */
  "OC My Plans & Programs Menu Beside Plan": { type: "oc_plans", net: "plans", fields: { titularPlan: "ELSA MORA",
    plan: "myBlue Bronze (HSA) 2129", planId: "30252FL0070031", prima: "$204.52", appId: "4412345682", miembros: "ELSA MORA",
    nombres: "ELSA", apellidos: "MORA", efectiva: "01/01/2027", estado: "Initial enrollment", compania: "FLORIDA BLUE", telCompania: "(800) 352-2583", anio: "2027" } },
  /* el nombre de arriba a la derecha ("jose miguel     Menu") dice dónde
     termina el nombre: Jose Miguel es el nombre y Pena el apellido */
  "OC My Plans & Programs Two First Names": { type: "oc_plans", net: "plans", fields: { titularPlan: "JOSE MIGUEL PENA",
    plan: "Clarity Silver", planId: "49004FL0010031", prima: "$0.00", appId: "4412345683", miembros: "JOSE MIGUEL PENA",
    nombres: "JOSE MIGUEL", apellidos: "PENA", efectiva: "01/01/2027", estado: "Initial enrollment", compania: "AMBETTER", telCompania: "(877) 687-1169", anio: "2027" } },
  /* encima del Plan ID queda "change", el final de "Report a life change"
     del menú; el plan parte "(HSA, $0 Insulin)" alrededor del botón */
  "OC My Plans & Programs Menu Fragment": { type: "oc_plans", net: "plans", fields: { titularPlan: "PEDRO RUIZ",
    plan: "UHC Bronze Standard", planId: "68398FL0030042", prima: "$328.40", appId: "4412345684", miembros: "PEDRO RUIZ",
    nombres: "PEDRO", apellidos: "RUIZ", efectiva: "01/01/2027", estado: "Active", compania: "UNITED HEALTHCARE", telCompania: "(888) 200-0405", anio: "2027" } },
  /* el nombre parte su código a la línea de abajo ("myBlue Essentials Silver"
     / "27M07-01C ($0 Deductible /") y los beneficios quedan cortados con "…",
     sin cerrar el paréntesis: la última línea ("Visits / $5 Labs …") no es el plan */
  "OC My Plans & Programs Wrapped Code": { type: "oc_plans", net: "plans", fields: { titularPlan: "MORGAN WHITAKER",
    plan: "myBlue Essentials Silver 27M07-01C", planId: "30252FL0210001", prima: "$190.00", appId: "4412345691", miembros: "MORGAN WHITAKER\nWESLEY WHITAKER",
    nombres: "MORGAN", apellidos: "WHITAKER", efectiva: "01/01/2027", estado: "Active", compania: "FLORIDA BLUE", telCompania: "(800) 352-2583", anio: "2027" } },
  /* Blue Cross and Blue Shield of NC no es Florida Blue: es "BCBS of" con su
     estado. El nombre sigue con beneficios separados por "|" en tres líneas
     (con el botón en medio): el plan es lo de antes del primer "|". El
     teléfono de la compañía va junto a su nombre. */
  "OC My Plans & Programs BCBS NC Pipes": { type: "oc_plans", net: "plans", fields: { titularPlan: "DANA HOLLOWAY",
    plan: "Blue Home Bronze Standard", planId: "11512NC0400099", prima: "$101.41", appId: "4412345692", miembros: "DANA HOLLOWAY",
    nombres: "DANA", apellidos: "HOLLOWAY", efectiva: "01/01/2027", estado: "Active", compania: "BCBS OF NC", telCompania: "(800) 324-4973", anio: "2027" } },
  /* Oscar parte el nombre después del "|" y el botón queda en medio
     ("Silver Core Plan CSR 200 | with" / "Go to my plan benefits" /
     "AdventHealth"): la línea de encima del Plan ID no trae el "|", pero el
     plan sigue siendo lo de antes del primero, no "AdventHealth" */
  "OC My Plans & Programs Oscar Network": { type: "oc_plans", net: "plans", fields: { titularPlan: "MARISOL ANDREA VIDAL CRUZ",
    plan: "Silver Core Plan CSR 200", planId: "21525FL0010012", prima: "$130.40", appId: "4412345693", miembros: "MARISOL ANDREA VIDAL CRUZ\nTOMAS REY",
    nombres: "MARISOL ANDREA", apellidos: "VIDAL CRUZ", efectiva: "01/01/2027", estado: "Initial enrollment", compania: carrierOf("oc", "Oscar"), anio: "2027" } },
  /* arriba dice un apellido ("Ruiz     Menu"), no el nombre de pila de ningún
     miembro: la página no dice quién es el titular ni le pone nombre al caso
     (la app ve si el titular del caso es uno de los miembros) */
  "OC My Plans & Programs Surname Header": { type: "oc_plans", net: "plans", fields: { titularCuenta: "RUIZ",
    plan: "Elite Bronze", planId: "49004FL0010099", telCompania: "(877) 687-1169", prima: "$50.10", appId: "4412345701", miembros: "PAOLA SOTO LARA\nHECTOR RUIZ MENA\nLUCIA MARIA RUIZ SOTO",
    efectiva: "01/01/2027", estado: "Initial enrollment", compania: carrierOf("oc", "Ambetter"), anio: "2027" } },
  /* la guía que viene detrás de la carta habla de documentos: nadie los pidió */
  "OC Eligibility Notice": { type: "oc_elig", net: "eligibility", fields: {
    appId: "4412345678", anio: "2027", nombres: "LAURA", apellidos: "RAMOS", ingreso: "$31,200.00", fechaElig: "11/04/2026" } },
  /* la carta en español: la guía de detrás ("GUÍA DE ELEGIBILIDAD DEL
     MERCADO") habla de Medicare, Medicaid e ingresos, pero nadie pidió nada */
  "OC Eligibility Notice ES": { type: "oc_elig", net: "eligibility", fields: {
    appId: "4412345679", anio: "2027", nombres: "MARTA", apellidos: "LOPEZ VIDAL", ingreso: "$21,000.00", fechaElig: "11/18/2026" } },
  /* la carta en español con un hijo que el Mercado envía a Medicaid: el punto
     de «Puede ser elegible para Medicaid … Enviamos esta información a su
     agencia estatal» es de Luis (más abajo, «Puede que no sea elegible para
     Medicaid» no es esto). Debajo de los nombres van las iniciales de los
     apellidos, menos uno que va entero ("R  R  Garcia  R"): los documentos
     son de cada uno */
  "OC Eligibility Notice Medicaid ES": { type: "oc_elig", net: "eligibility", fields: {
    appId: "4412345701", anio: "2027", nombres: "PEDRO", apellidos: "SANDOVAL QUIROGA", ingreso: "$39,000.00", fechaElig: "11/20/2026",
    referidos: [{ nombre: "LUIS", programa: "Medicaid" }],
    docs: [{ cat: "immigration", persona: "PEDRO", fecha: "03/01/2027" }, { cat: "immigration", persona: "ROSALIA", fecha: "03/01/2027" },
      { cat: "immigration", persona: "CELESTE GARCIA", fecha: "03/01/2027" }] } },
  /* los nombres de la tabla van cortados (11 letras: "Valeria De" es Valeria
     De La Paz) y uno lleva su apellido entero ("Soto"): los documentos son
     de las tres personas con punto, no del titular */
  "OC Eligibility Notice Cut Names ES": { type: "oc_elig", net: "eligibility", fields: {
    appId: "4412345701", fechaElig: "12/01/2026", anio: "2027", nombres: "HECTOR", apellidos: "RUIZ MENA", ingreso: "$28,000.00",
    docs: [{ cat: "immigration", persona: "PAOLA SOTO", fecha: "03/06/2027" }, { cat: "immigration", persona: "LUCIA MARIA", fecha: "03/06/2027" },
      { cat: "immigration", persona: "VALERIA DE", fecha: "03/06/2027" }] } },
  /* la tabla angosta: cada fila de ACCIÓN ocupa tres o cuatro líneas, con los
     puntos en la última, y los nombres empiezan al margen (no encima de sus
     puntos): de quién es cada punto lo dice la fila con un punto por persona.
     El texto general de «Por qué pedimos documentos» no pide ingresos. */
  "OC Eligibility Notice Narrow ES": { type: "oc_elig", net: "eligibility", fields: {
    appId: "4412345702", fechaElig: "12/03/2026", anio: "2027", nombres: "ERNESTO", apellidos: "MOLINA", ingreso: "$96,000.00",
    docs: [{ cat: "immigration", persona: "GLORIA", fecha: "03/09/2027" }, { cat: "immigration", persona: "TOMAS", fecha: "03/09/2027" }] } },
  /* dos grupos de cobertura y, en «Medicaid and CHIP coverage», el hijo que
     el Mercado envía a la agencia del estado (su apellido sigue en la línea
     de abajo, después de "Remove") */
  "OC My Plans & Programs Medicaid": { type: "oc_plans", net: "plans", fields: {
    plan: "Clarity Silver", planId: "49004FL0010031", telCompania: "(877) 687-1169", prima: "$41.75", appId: "4412345701",
    titularPlan: "PEDRO SANDOVAL QUIROGA", miembros: "PEDRO SANDOVAL QUIROGA\nCELESTE GARCIA\nROSALIA SANDOVAL GARCIA",
    nombres: "PEDRO", apellidos: "SANDOVAL QUIROGA", efectiva: "01/01/2027", estado: "Initial enrollment", compania: "AMBETTER", anio: "2027",
    grupos: [
      { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$31.50", compania: "AMBETTER", miembros: ["PEDRO SANDOVAL QUIROGA", "CELESTE GARCIA"] },
      { plan: "Clarity Silver", planId: "49004FL0010031", prima: "$10.25", compania: "AMBETTER", miembros: ["ROSALIA SANDOVAL GARCIA"] }
    ],
    referidos: [{ nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }] } },
  /* escaneo: texto del OCR. El ingreso es el anual, no el del mes; "2/17/41"
     es una fecha de nacimiento, no puede ser de 2041 */
  "OC App Summary OCR": { type: "oc_app", net: "appsummary", fields: {
    nombres: "LAURA", apellidos: "RAMOS", anio: "2027", fechaApp: "11/03/2026", ingreso: "$31,200.00", dob: "02/17/1941",
    direccion: "Fort Myers, FL 33901-", plataforma: "MKPL", genero: "a", idioma: "en", estadoCivil: "soltero",
    personas: [{ nombre: "LAURA RAMOS", titular: true, dob: "02/17/1941", estatus: "ciudadano", ingreso: "$31,200.00", dependiente: false },
      { nombre: "DIEGO", parentesco: "Hijo/a", ingreso: "$0.00", dependiente: true }] } },
  /* escaneo de 10 páginas de una familia de 5, leído entero con OCR: los tres
     hijos son dependientes sin cobertura, también los dos de las últimas
     páginas */
  "OC App Summary OCR Family": { type: "oc_app", net: "appsummary", fields: {
    appId: "4412345690", anio: "2027", fechaApp: "11/21/2026", nombres: "MORGAN", apellidos: "WHITAKER", ingreso: "$0.00", dob: "11/03/1993",
    direccion: "100 SW 1st St, Cape Coral, FL 33990-1234", clienteEmail: "morgan.w@example.com", clienteTel: "(239) 555-0142",
    plataforma: "MKPL", agente: "ANA GOMEZ RUIZ", npn: "12345678", idioma: "en", genero: "a", estadoCivil: "casado",
    personas: [{ nombre: "MORGAN WHITAKER", titular: true, dob: "11/03/1993", estatus: "ciudadano", ingreso: "$0.00", cobertura: true, dependiente: false },
      { nombre: "WESLEY WHITAKER", parentesco: "Cónyuge", dob: "08/07/1995", estatus: "ciudadano", ingreso: "$48,000.00", sexo: "o", cobertura: true, dependiente: false },
      { nombre: "IVY ROSE WHITAKER", parentesco: "Hijo/a", dob: "06/02/2022", ingreso: "$0.00", sexo: "a", cobertura: false, dependiente: true },
      { nombre: "OWEN WHITAKER", parentesco: "Hijo/a", dob: "05/19/2017", ingreso: "$0.00", sexo: "o", cobertura: false, dependiente: true },
      { nombre: "LIAM WHITAKER", parentesco: "Hijo/a", dob: "09/27/2012", ingreso: "$0.00", sexo: "o", cobertura: false, dependiente: true }] } },
  /* el resumen impreso de HealthSherpa: el agente arriba en una tabla (su
     email no es el del cliente), el hogar y el ingreso anual en tablas, y el
     SEP por el evento que sí pasó ("moved on or after") */
  "OC App Summary HealthSherpa": { type: "oc_app", net: "appsummary", fields: {
    anio: "2026", nombres: "CARLOS", apellidos: "MENDEZ RUIZ", ingreso: "$30,000.00", hogar: "3", dob: "09/01/1989",
    direccion: "45 Palm Ave, North Port, FL 34286-1234", clienteEmail: "carlos.mendez@example.com", clienteTel: "(305) 555-0147",
    idioma: "es", periodo: "SEP", motivoSep: "Mudanza", agente: "LAURA GOMEZ-VIDAL", npn: "12345678",
    plataforma: "HealthSherpa", genero: "o", estadoCivil: "casado",
    personas: [{ nombre: "CARLOS MENDEZ RUIZ", titular: true, dob: "09/01/1989", ingreso: "$30,000.00" },
      { nombre: "ELENA MENDEZ", parentesco: "Cónyuge", dob: "03/15/1991", ingreso: "$18,000.00", sexo: "a" },
      { nombre: "MATEO MENDEZ", parentesco: "Hijo/a", dob: "06/20/2015", ingreso: "$0.00", sexo: "o" }] } },
  /* la página "Review your application" de HealthCare.gov impresa desde el
     navegador: cada rótulo termina en "Edit", la dirección va en dos líneas
     y el agente está en "Agent or Broker" (nombre y NPN debajo) */
  "OC App Summary Review Page": { type: "oc_app", net: "appsummary", fields: {
    appId: "4400000001", anio: "2026", nombres: "CARMEN", apellidos: "RIVAS SOTO", ingreso: "$36,384.00", dob: "06/27/1985",
    direccion: "55 Coral Way Apt 2, Cape Coral, FL 33990-1111", clienteEmail: "carmen.rivas@example.com", clienteTel: "(239) 555-0147",
    agente: "LAURA GOMEZ", npn: "12345678", idioma: "es", genero: "a", estadoCivil: "casado",
    personas: [{ nombre: "CARMEN RIVAS SOTO", titular: true, dob: "06/27/1985", estatus: "residente", ingreso: "$36,384.00", cobertura: true, dependiente: false },
      { nombre: "LUCIA NAVARRO", parentesco: "Hijo/a", dob: "09/25/2009", estatus: "residente", ingreso: "$0.00", sexo: "a", cobertura: true, dependiente: true },
      { nombre: "PAULA NAVARRO", parentesco: "Hijo/a", dob: "10/01/2014", estatus: "residente", ingreso: "$0.00", sexo: "a", cobertura: true, dependiente: true },
      { nombre: "JORGE NAVARRO SOTO", parentesco: "Cónyuge", dob: "01/06/1983", estatus: "residente", ingreso: "$33,600.00", sexo: "o", cobertura: true, dependiente: false }] } },
  /* Docs Submitted: el punto abierto es de quien abrió la cuenta (el titular) */
  "OC Docs Submitted Principal": { type: "oc_docs", net: "docsub", fields: {
    appId: "4498765432", anio: "2027", nombres: "ROSA", apellidos: "PEREZ LIMA",
    docs: [{ cat: "immigration", persona: "ROSA PEREZ LIMA", titular: true, enviado: true, doc: "Permanent Resident Card, Green Card (I-551)" }] } },
  /* …o de otra persona del hogar: el nombre completo del titular no aparece */
  "OC Docs Submitted Dependent": { type: "oc_docs", net: "docsub", fields: {
    appId: "4498765432", anio: "2027",
    docs: [{ cat: "immigration", persona: "YANET SOTO MESA", titular: false, enviado: true, doc: "Employment Authorization Card (I-766)" }] } }
};

test("My Plans & Programs: dos tarjetas de salud con los mismos miembros no son dos grupos", () => {
  /* un plan terminado junto al nuevo: cada persona está en un solo grupo */
  const text = fixture("OC My Plans & Programs Dental").replace(/^Dental$/m, "Health").replace("Ameritas Dental Basic", "Everyday Bronze");
  const f = X.extract(text, "document.pdf", "oc").fields;
  assert.equal(f.grupos, undefined);
  assert.equal(f.prima, "$1.40");
});

test("My Plans & Programs: un plan de salud con Dental en el nombre sigue siendo un grupo", () => {
  /* bajo el encabezado Health manda el encabezado, no el nombre del plan */
  const text = fixture("OC My Plans & Programs Groups Owner").split("Clarity Silver").join("Ambetter Value Silver + Vision + Adult Dental");
  const f = X.extract(text, "document.pdf", "oc").fields;
  assert.equal((f.grupos || []).length, 2);
  assert.equal(f.prima, "$78.37");
});

test("My Plans & Programs: el nombre partido antes o después del \"|\" se junta hasta el estado de la tarjeta", () => {
  const oscar = fixture("OC My Plans & Programs Oscar Network");
  const card = "Initial enrollment\nSilver Core Plan CSR 200 | with\nGo to my plan benefits\nAdventHealth\n";
  assert.ok(oscar.includes(card));
  const plan = (text) => X.extract(text, "document.pdf", "oc").fields.plan;
  /* el primer pedazo también se parte: sube hasta la línea de encima, no hasta el estado */
  assert.equal(plan(oscar.replace(card, "Initial enrollment\nSilver Elite Saver Plan\nGo to my plan benefits\nCSR 250 | with\nAdventHealth\n")), "Silver Elite Saver Plan CSR 250");
  /* un "|" suelto o en la línea del estado no es parte del nombre */
  assert.equal(plan(oscar.replace(card, "Initial enrollment |\nEveryday Bronze\nGo to my plan benefits\n")), "Everyday Bronze");
  assert.equal(plan(oscar.replace(card, "Initial enrollment\n|\nEveryday Bronze\nGo to my plan benefits\n")), "Everyday Bronze");
  /* partido justo antes del primer "|", con la última línea sin "|" */
  const bcbs = fixture("OC My Plans & Programs BCBS NC Pipes");
  const pipes = "Blue Home Bronze Standard | $50 PCP\nGo to my plan benefits\n| $25 Tier 1 Rx | HSA Eligible |\nCommunication\npreferences                    Integrated | with Novant Health                       Change plans\n";
  assert.ok(bcbs.includes(pipes));
  assert.equal(plan(bcbs.replace(pipes, "Blue Home Bronze Standard\nGo to my plan benefits\n| $50 PCP | $25 Tier 1 Rx | HSA\nCommunication\npreferences                    Eligible | Integrated with                       Change plans\nNovant Health\n")), "Blue Home Bronze Standard");
});

for (const [name, exp] of Object.entries(OC_DOCS)) {
  test(name + ": tipo y datos sin el nombre del archivo", () => {
    const r = X.extract(fixture(name), "document.pdf", "oc");
    assert.equal(r.type, exp.type);
    assert.equal(r.line, "oc");
    assert.equal(r.net, exp.net);
    assert.deepEqual(r.fields, exp.fields);
    assert.equal(X.extract(fixture(name), "scan0001.pdf", "mc").type, exp.type);
  });
}

test("My Plans terminada: antes de empezar es Cancelada; dos tarjetas que terminan juntas son dos grupos", () => {
  const page = fixture("OC My Plans & Programs Terminated");
  const antes = X.extract(page.replace("Your coverage will end on November 20, 2026", "Your coverage will end on February 28, 2026").replace("Ended on Nov 20, 2026", "Ended on Feb 28, 2026").replace("Ended on Feb 28, 2026", "Ended on Jan 15, 2025"), "document.pdf", "oc").fields;
  assert.deepEqual([antes.cancelacion, antes.fechaTermino, antes.efectiva], ["cancelled", undefined, "03/01/2026"]);
  const juntas = X.extract(page.replace("Ended on Feb 28, 2026", "Ended on Nov 20, 2026"), "document.pdf", "oc").fields;
  assert.deepEqual(juntas.grupos.map((g) => [g.compania, g.miembros]), [["UNITED HEALTHCARE", ["CELIA", "RAMIRO"]], ["AMBETTER", ["CELIA", "RAMIRO"]]]);
  assert.equal(X.extract(page.replace("You’ve successfully canceled all your coverage", "If you’ve successfully canceled all your coverage, check your plan."), "document.pdf", "oc").fields.cancelacion, undefined);
});

test("My Plans terminada: con tres o más, los nombres sobre la fecha no se pierden", () => {
  const page = fixture("OC My Plans & Programs Terminated");
  const record = /Mar 1 – Nov 20,[^@]*?2026 +Ramiro/;
  const pad = " ".repeat(45), money = "$2,300.00    $2,300.00         $0.00        ";
  const tres = [pad + "Ramiro,", "Mar 1 – Nov 20,", money + "Celia,", "2026", pad + "Lucia"];
  const f = X.extract(page.replace(record, () => tres.join("\n")), "document.pdf", "oc").fields;
  assert.deepEqual([f.miembros, f.nombreCuenta, f.titularCuenta], ["RAMIRO" + "\n" + "CELIA" + "\n" + "LUCIA", "RAMIRO", undefined]);
  /* varios periodos: los del último, aunque su primer nombre quede sobre la fecha */
  const dos = [pad + "Celia,", "Mar 1 – Jun 30,", money + "Ramiro,", "2026", pad + "Mateo",
    pad + "Celia,", "Jul 1 – Nov 20,", money + "Ramiro", "2026"];
  assert.equal(X.extract(page.replace(record, () => dos.join("\n")), "document.pdf", "oc").fields.miembros, "RAMIRO" + "\n" + "CELIA");
});

test("My Plans terminada: la sección Dental no entra en los nombres ni es un grupo", () => {
  const page = fixture("OC My Plans & Programs Terminated");
  const dental = (head, ends) => page.replace("Contact us", () => [head, "Ended on " + ends, "Ameritas Dental Basic",
    "You pay $45.00/month", "Plan ID: 12345FL0030001", "Ameritas", "Mailing Address", "Coverage record", "Premium tax",
    "Coverage dates     Premium                    You pay   Members", "credit",
    "Jan 1 – Mar 31,                              Celia,", "$45.00       $0.00             $45.00",
    "2026                              Ramiro", "Contact us"].join("\n"));
  [["Dental", "Mar 31, 2026"], ["Dental", "Nov 20, 2026"], ["preferences               Dental", "Nov 20, 2026"]].forEach(([head, ends]) => {
    const f = X.extract(dental(head, ends), "document.pdf", "oc").fields;
    assert.deepEqual([f.miembros, f.nombreCuenta, f.grupos, f.plan, f.compania],
      ["RAMIRO" + "\n" + "CELIA", "RAMIRO", undefined, "Elite Bronze", "AMBETTER"], head + " " + ends);
  });
});

test("My Plans: la cobertura detenida se reconoce aunque el título venga partido y con apóstrofo recto", () => {
  /* con las tarjetas "Active" solo el título puede decirlo */
  const page = fixture("OC My Plans & Programs Stopped Coverage").split("Active until Dec 31, 2026").join("Active");
  const text = page.replace(/You’ve stopped your Marketplace coverage for 2027/, "You've stopped your Marketplace\ncoverage for 2027");
  const f = X.extract(text, "document.pdf", "oc").fields;
  assert.deepEqual([f.cancelacion, f.anio, f.efectiva], ["cancelled", "2027", "01/01/2027"]);
  /* el menú de la izquierda entre las dos mitades del título */
  const title = "You’ve stopped your Marketplace coverage for 2027";
  ["My plans &\nYou’ve stopped your Marketplace\nprograms\ncoverage for 2027",
    "My plan profile      You’ve stopped your Marketplace\nEligibility &        coverage for 2027",
    "You’ve stopped your Marketplace\nMy plans & programs\ncoverage for 2027"].forEach((wrapped) => {
    const g = X.extract(page.replace(title, wrapped), "document.pdf", "oc").fields;
    assert.deepEqual([g.cancelacion, g.anio], ["cancelled", "2027"], wrapped);
  });
  /* una frase condicional o sin el año no es la cancelación */
  ["If you’ve stopped your Marketplace coverage for 2027, you can report a life change.",
    "If you have stopped your Marketplace coverage by mistake, report a life change."].forEach((text) => {
    assert.equal(X.extract(page.replace(title, text), "document.pdf", "oc").fields.cancelacion, undefined, text);
  });
  /* una página normal no es una cancelación */
  assert.equal(X.extract(fixture("OC My Plans & Programs Groups"), "document.pdf", "oc").fields.cancelacion, undefined);
});

test("My Plans: «Active until Dec 31» es la cancelación del año siguiente aunque no esté el aviso", () => {
  const page = fixture("OC My Plans & Programs Stopped Coverage");
  /* la misma página impresa sin el aviso "You’ve stopped…" */
  const sin = page.split("\n").filter((l) => !/stopped your Marketplace|coverage in these plans|automatically enrolled|If you want Marketplace|household had certain|next Open Enrollment/.test(l)).join("\n");
  const f = X.extract(sin, "document.pdf", "oc").fields;
  assert.deepEqual([f.cancelacion, f.procesoCancel, f.anio, f.efectiva], ["cancelled", "renovacion", "2027", "01/01/2027"]);
  assert.deepEqual(f, X.extract(page, "document.pdf", "oc").fields);
  const read = (text) => X.extract(text, "document.pdf", "oc").fields.cancelacion;
  /* el menú de la izquierda en la misma línea que el estado */
  assert.equal(read(sin.replace(/^Active until Dec 31, 2026/gm, "Exemptions                Active until Dec 31, 2026")), "cancelled");
  /* una tarjeta de salud que sigue, o una fecha que no es fin de año */
  assert.equal(read(sin.replace("Active until Dec 31, 2026", "Active")), undefined);
  assert.equal(read(sin.replace("Active until Dec 31, 2026", "Initial enrollment")), undefined);
  assert.equal(read(sin.split("Active until Dec 31, 2026").join("Active until Mar 31, 2026")), undefined);
  const partes = sin.split("Active until Dec 31, 2026");
  const dos = (estado) => partes[0] + "Active until Dec 31, 2026" + partes[1] + estado + partes[2] + estado + partes[3];
  assert.equal(read(dos("Unpaid binder")), undefined);
  /* un nombre de plan partido que deja «Dental» solo en su línea no abre la sección dental */
  assert.equal(read(dos("Active").replace("Specialist Visits / $0 Labs / Rewards)", "Dental")), undefined);
  /* el plan dental no decide: ni el que sigue ni el que termina */
  const dental = (estado, texto) => texto.replace("Review your plan profile", () => ["Dental", estado, "Ameritas Dental Basic", "Plan ID: 12345FL0030001", "Review your plan profile"].join("\n"));
  assert.equal(read(dental("Active", sin)), "cancelled");
  assert.equal(read(dental("Active until Dec 31, 2026", sin.split("Active until Dec 31, 2026").join("Active"))), undefined);
});

test("App Summary: la dirección completa aunque la ciudad venga en la línea siguiente", () => {
  const t = "HealthCare.gov\nReview your application\nReview your contact information\nFull name\nAna Torres\n" +
    "Home address: 77 Oak St\nCape Coral FL 33990\nEmail address\nana@example.com";
  assert.equal(X.extract(t, "document.pdf", "oc").fields.direccion, "77 Oak St, Cape Coral, FL 33990");
});

test("HealthSherpa: una titular es «la cliente»", () => {
  const text = fixture("OC App Summary HealthSherpa").replace(/Self( +)Male/, "Self$1Female");
  assert.equal(X.extract(text, "document.pdf", "oc").fields.genero, "a");
});

test("HealthSherpa: sin un evento que pasó no hay SEP", () => {
  const text = fixture("OC App Summary HealthSherpa").replace("Carlos Mendez Ruiz moved on or after", "Carlos Mendez Ruiz did not move on or after");
  const f = X.extract(text, "document.pdf", "oc").fields;
  assert.equal(f.periodo, undefined);
  assert.equal(f.motivoSep, undefined);
});

test("Docs Submitted: la etiqueta del tipo y el nombre del archivo como pista", () => {
  assert.equal(X.TYPES.oc_docs.label, "Docs Submitted");
  assert.equal(X.extract("", "Perez Lima, Rosa - OC_Docs Submitted_Immigration status 2026 NOV.png", "oc").type, "oc_docs");
});

/* "Rosa M" en la cuenta: el nombre de pila con la inicial del segundo */
test("Docs Submitted: un nombre con inicial («Rosa M») sigue siendo el titular", () => {
  const text = fixture("OC Docs Submitted Principal").replace(/^Rosa /m, "Rosa M ")
    .replace("Confirm Rosa's", "Confirm Rosa M's").replace("Rosa - You need", "Rosa M - You need");
  const f = X.extract(text, "document.pdf", "oc").fields;
  assert.deepEqual(f.docs, [{ cat: "immigration", persona: "ROSA PEREZ LIMA", titular: true, enviado: true, doc: "Permanent Resident Card, Green Card (I-551)" }]);
  /* un dependiente con inicial no es el titular */
  const dep = fixture("OC Docs Submitted Dependent").replace("Yanet - You need", "Yanet B - You need").replace("Confirm Yanet's", "Confirm Yanet B's");
  assert.deepEqual(X.extract(dep, "document.pdf", "oc").fields.docs.map((x) => [x.persona, x.titular]), [["YANET SOTO MESA", false]]);
});

test("Docs Submitted: sin un punto abierto no hay documento enviado", () => {
  const text = fixture("OC Docs Submitted Principal").replace("Collapse -", "Expand +").replace(/^Rosa - You need.*$/m, "");
  const r = X.extract(text, "document.pdf", "oc");
  assert.equal(r.type, "oc_docs");
  assert.equal(r.fields.docs, undefined);
});

/* El archivo de la carta lleva el mes en que se hizo: la fecha de arriba
   de todo y, si no está, la de la solicitud. Un plazo de la carta no es su fecha. */
test("Eligibility Letter: la fecha de la carta, o la de la solicitud si no está arriba", () => {
  const date = (t) => X.extract(t, "document.pdf", "oc").fields.fechaElig;
  assert.equal(date(fixture("Eligibility Letter")), "11/14/2026");
  assert.equal(date(fixture("OC Eligibility Notice Docs")), "11/17/2022");
  assert.equal(date(fixture("OC Eligibility Notice Initials")), "11/22/2026");
  const en = fixture("OC Eligibility Notice");
  const enApp = en.replace("Application date: November 4, 2026", "Application date: November 3, 2026");
  assert.equal(date(enApp), "11/04/2026");
  assert.equal(date(enApp.replace(/^November 4, 2026$/m, "")), "11/03/2026");
  const es = fixture("OC Eligibility Notice ES").replace(/^18 de noviembre de 2026$/m, "");
  assert.equal(date(es.replace("Fecha de la solicitud: 18 de noviembre", "Fecha de la solicitud: 17 de noviembre")), "11/17/2026");
  assert.equal(date(en.replace(/^November 4, 2026$/m, "").replace("Application date: November 4, 2026", "Application date:")), undefined);
});

/* El App Summary impreso desde el navegador trae arriba el día en que se
   imprimió ("1/16/26, 12:38 PM Review your application"); el que baja de
   HealthCare.gov, en sus primeras líneas ("…in your application as of
   Monday, November 16th 2026", la fecha a veces en la línea de abajo, y
   también escaneado): su archivo lleva ese mes. El de HealthSherpa no trae
   su fecha (el archivo lleva la de la nota), y una fecha de nacimiento o de
   un HRA no lo es. */
test("App Summary: la fecha en que se imprimió desde el navegador o se bajó de HealthCare.gov", () => {
  const date = (t) => X.extract(t, "document.pdf", "oc").fields.fechaApp;
  const page = fixture("OC App Summary Not Applying");
  assert.equal(date(page), "01/16/2026");
  assert.equal(date(page.replace(/Review your application$/gm, "Revise su solicitud")), "01/16/2026");
  /* con el encabezado separado del título por la columna */
  assert.equal(date(fixture("OC App Summary 2024 Counselor")), "11/24/2023");
  assert.equal(date(fixture("OC App Summary OCR")), "11/03/2026");
  assert.equal(date(fixture("OC App Summary OCR Family")), "11/21/2026");
  assert.equal(date(fixture("OC App Summary Household")), "11/16/2026");
  /* el encabezado del navegador manda sobre el texto */
  assert.equal(date("1/16/26, 12:38 PM Review your application\n" + fixture("OC App Summary Household")), "01/16/2026");
  for (const name of ["OC App Summary HealthSherpa", "OC App Summary Review Page", "App Summary"]) {
    assert.equal(date(fixture(name)), undefined, name);
  }
});

/* la misma fecha, para renombrar los archivos guardados con el nombre de antes */
test("docDate: el día en que se hizo la carta o el App Summary, del texto", () => {
  assert.equal(X.docDate(fixture("OC Eligibility Notice ES"), "eligibility"), "11/18/2026");
  assert.equal(X.docDate(fixture("Eligibility Letter"), "eligibility"), "11/14/2026");
  assert.equal(X.docDate(fixture("OC App Summary Not Applying"), "appsummary"), "01/16/2026");
  assert.equal(X.docDate(fixture("OC App Summary OCR"), "appsummary"), "11/03/2026");
  assert.equal(X.docDate(fixture("OC App Summary HealthSherpa"), "appsummary"), "");
  /* la fecha de la carta no es la de un App Summary, ni al revés */
  assert.equal(X.docDate(fixture("OC Eligibility Notice ES"), "appsummary"), "");
  assert.equal(X.docDate(fixture("OC App Summary Not Applying"), "eligibility"), "");
  assert.equal(X.docDate("", "eligibility"), "");
});

test("los documentos de Obamacare de antes se siguen reconociendo sin el nombre del archivo", () => {
  assert.equal(X.extract(fixture("My Plans and Programs"), "document.pdf", "oc").type, "oc_plans");
  assert.equal(X.extract(fixture("Eligibility Letter"), "document.pdf", "oc").type, "oc_elig");
  assert.equal(X.extract(fixture("App Summary"), "document.pdf", "oc").type, "oc_app");
});

/* Los Consent de la agencia (QAgency y ATH, inglés y español). El PDF pierde
   la ligadura "ti": queda un carácter que no es letra ("consen?miento"). */
for (const name of ["Consent QA English", "Consent ATH English", "Consent QA Spanish", "Consent ATH Spanish"]) {
  test(name + ": es un Consent sin el nombre del archivo", () => {
    const r = X.extract(fixture(name), "document.pdf", "oc");
    assert.equal(r.type, "consent");
    assert.equal(r.net, "consent");
    assert.deepEqual(r.fields, {});
    assert.equal(X.extract(fixture(name), "scan0001.pdf", "mc").type, "consent");
  });
}

test("una firma de tutor (Parent/Legal Guardian) no es la compañía Guardian", () => {
  const text = "Application for Dental Insurance\nSignature of Parent/Legal Guardian\nGuardian’s Signature\n" +
    "Underwritten by Ameritas Life Insurance Corp.\nFirst Name: Rosa\nLast Name: Medina\nMonthly Premium: $30.10";
  assert.equal(X.extract(text, "document.pdf", "supp").fields.compania, carrierOf("supp", "Ameritas"));
});

test("App Summary: el teléfono y el email del contacto del hogar van a Teléfono y Email del titular", () => {
  const head = "HealthCare.gov\nReview your application\n2027 application for individual & family coverage\nApplication ID: 4412345678\n" +
    "Review your contact information\nFull name\nBeatriz Diaz\n";
  /* el valor en la línea siguiente, como en el resumen impreso */
  let r = X.extract(head + "Email address\nbeatriz.diaz@example.com\nPhone number(s)\nMobile: (305) 555-0147\nPreferred written language\nSpanish\n", "App Summary.pdf", "oc");
  assert.equal(r.type, "oc_app");
  assert.equal(r.fields.clienteEmail, "beatriz.diaz@example.com");
  assert.equal(r.fields.clienteTel, "(305) 555-0147");
  /* en la misma línea, con otro formato */
  r = X.extract(head + "Email   Beatriz.Diaz@Example.com\nPhone   305.555.0147\n", "App Summary.pdf", "oc");
  assert.equal(r.fields.clienteEmail, "beatriz.diaz@example.com");
  assert.equal(r.fields.clienteTel, "(305) 555-0147");
  /* con el 1 delante */
  r = X.extract(head + "Phone number(s)\nHome: +1 305-555-0147\n", "App Summary.pdf", "oc");
  assert.equal(r.fields.clienteTel, "(305) 555-0147");
});

test("App Summary leído con OCR: un teléfono o email mal leído no se llena", () => {
  const r = read("OC App Summary OCR");
  assert.equal(r.fields.clienteEmail, undefined);
  assert.equal(r.fields.clienteTel, undefined);
});

/* el OCR lee la "@" como una O mayúscula (o Q, ©, ®): delante de un correo
   conocido (gmail.com…) solo puede ser la "@" */
test("App Summary leído con OCR: la @ leída como O delante de gmail.com se recupera", () => {
  const withEmail = (e) => X.extract(fixture("OC App Summary OCR").replace("«abcde   Cexample.com", e), "a.pdf", "oc").fields.clienteEmail;
  assert.equal(withEmail("laura92Ogmail.com"), "laura92@gmail.com");
  assert.equal(withEmail("laura.ramosQyahoo.com"), "laura.ramos@yahoo.com");
  assert.equal(withEmail("laura_r©hotmail.com"), "laura_r@hotmail.com");
  /* o como E mayúscula */
  assert.equal(withEmail("lauraramos235Egmail.com"), "lauraramos235@gmail.com");
  assert.equal(withEmail("lauraramos1 86Egmail.com"), "lauraramos186@gmail.com");
  assert.equal(withEmail("LAURAEgmail.com"), undefined);
  assert.equal(withEmail("lauraEexample.com"), undefined);
  assert.equal(withEmail("lauraegmail.com"), undefined);
  /* sin una letra que pase por la @, o con otro dominio, no se adivina */
  assert.equal(withEmail("laura92gmail.com"), undefined);
  assert.equal(withEmail("laura0gmail.com"), undefined);
  assert.equal(withEmail("lauraOexample.com"), undefined);
  assert.equal(withEmail("LauraOgmail.com"), undefined);
  /* uno bien leído sigue igual */
  assert.equal(withEmail("laura92@gmail.com"), "laura92@gmail.com");
});

/* el OCR también mete un espacio dentro del email ("ana.ruiz1 86@…") */
test("App Summary leído con OCR: un email partido por un espacio junto a un número se une", () => {
  const withEmail = (e) => X.extract(fixture("OC App Summary OCR").replace("«abcde   Cexample.com", e), "a.pdf", "oc").fields.clienteEmail;
  assert.equal(withEmail("lauraramos1 86Ogmail.com"), "lauraramos186@gmail.com");
  assert.equal(withEmail("lauraramos1 86@example.com (home)"), "lauraramos186@example.com");
  /* con un número a un solo lado del corte es un dato delante, no se une */
  ["B2", "Apt3", "Ste4", "Apt12", "FL33101", "A123456789", "Ext5", "W2"].forEach((t) => assert.equal(withEmail(t + " laura@example.com"), "laura@example.com", t));
  assert.equal(withEmail("Apt3 lauraramosOgmail.com"), "lauraramos@gmail.com");
  /* una frase o un teléfono delante no son parte del email */
  assert.equal(withEmail("us at help@example.com"), "help@example.com");
  assert.equal(withEmail("305 555 0147 laura@example.com"), "laura@example.com");
  assert.equal(withEmail("Apt 2 laura@example.com"), "laura@example.com");
  assert.equal(withEmail("Unit 12B laura@example.com"), "laura@example.com");
});

/* y el espacio puede caer justo antes de la "@" ("ana.ruiz7 Ogmail.com") */
test("App Summary leído con OCR: un email partido justo antes de la @ se une", () => {
  const withEmail = (e) => X.extract(fixture("OC App Summary OCR").replace("«abcde   Cexample.com", e), "a.pdf", "oc").fields.clienteEmail;
  assert.equal(withEmail("lauraramos7 Ogmail.com"), "lauraramos7@gmail.com");
  assert.equal(withEmail("lauraramos Qyahoo.com"), "lauraramos@yahoo.com");
  assert.equal(withEmail("laura.ramos @gmail.com"), "laura.ramos@gmail.com");
  /* solo esa forma: un pedazo en minúsculas delante de la "@" con un correo
     conocido entero; un rótulo, un apellido o un dominio cortado no */
  ["lauraramos1 86 @gmail.com", "lauraramos1 a6 Ogmail.com", "laura ramos7 Ogmail.com", "laura ramos @gmail.com",
    "305 555 0147 Ogmail.com", "lauraramos7 Oexample.com", "laura.ramos @example.com", "laura.ramos @gmail.co m",
    "lauraramos7 @yahoo.co m", "lauraramos7 @yahoo.com.m", "Primary @gmail.com", "Laura   Ramos @gmail.com"]
    .forEach((t) => assert.equal(withEmail(t), undefined, t));
  /* si antes del corte quedó una parte del email en otra celda, no se llena
     con la cola, y el email completo de más abajo sigue ganando */
  ["lau   raramos7 Ogmail.com", "lau\traramos7 Ogmail.com", "laura.   ramos7 @gmail.com"].forEach((t) => {
    assert.equal(withEmail(t), undefined, t);
    assert.equal(withEmail(t + "\nEmail: lauraramos7@gmail.com"), "lauraramos7@gmail.com", t);
  });
});

/* o el espacio cae justo después de la "@" leída como letra ("ana.ruiz7O gmail.com") */
test("App Summary leído con OCR: un email partido justo después de la @ leída como letra se une", () => {
  const withEmail = (e) => X.extract(fixture("OC App Summary OCR").replace("«abcde   Cexample.com", e), "a.pdf", "oc").fields.clienteEmail;
  assert.equal(withEmail("lauraramos4821O gmail.com"), "lauraramos4821@gmail.com");
  assert.equal(withEmail("laura.ramosQ yahoo.com"), "laura.ramos@yahoo.com");
  assert.equal(withEmail("lauraramosE hotmail.com (home)"), "lauraramos@hotmail.com");
  /* solo un pedazo en minúsculas que termina en la letra, al principio, con
     un correo conocido entero; un rótulo, un apellido o otro dominio no */
  ["LauraO gmail.com", "LAURAO gmail.com", "laura ramos7O gmail.com", "lauraramos7O example.com", "lauraramos7O gmail.co m",
    "lauraramos7. O gmail.com", "laura.O gmail.com", "305O gmail.com x", "Primary gmail.com"]
    .forEach((t) => assert.equal(withEmail(t), undefined, t));
  /* la cola de un email partido en otra celda no se llena */
  assert.equal(withEmail("lau   raramos7O gmail.com"), undefined);
  assert.equal(withEmail("lau   raramos7O gmail.com\nEmail: lauraramos7@gmail.com"), "lauraramos7@gmail.com");
  /* un email bien leído en el mismo valor gana */
  assert.equal(withEmail("anaO gmail.com lauraramos7@gmail.com"), "lauraramos7@gmail.com");
});

/* o el OCR pierde la "@" del todo y deja un espacio ("ana.ruiz7 gmail.com") */
test("App Summary leído con OCR: un email sin la @ delante de un correo conocido se une", () => {
  const withEmail = (e) => X.extract(fixture("OC App Summary OCR").replace("«abcde   Cexample.com", e), "a.pdf", "oc").fields.clienteEmail;
  assert.equal(withEmail("lauraramos2001 yahoo.com"), "lauraramos2001@yahoo.com");
  assert.equal(withEmail("laura.ramos gmail.com"), "laura.ramos@gmail.com");
  assert.equal(withEmail("laura_r hotmail.com (home)"), "laura_r@hotmail.com");
  /* solo al principio, con un correo conocido entero, y lo de delante tiene
     forma de usuario (un número, ".", "_", "+" o "-"); una palabra suelta, un
     rótulo, un apellido, un número o otro dominio no */
  ["at gmail.com", "to yahoo.com", "email gmail.com", "no gmail.com", "my gmail.com", "su gmail.com", "personal gmail.com",
    "none gmail.com", "e.g. gmail.com", "lauraramos gmail.com", "Primary gmail.com", "Laura7 gmail.com", "laura ramos7 gmail.com",
    "305 gmail.com", "laura.ramos7. gmail.com", "lauraramos7 example.com", "lauraramos7 gmail.co m", "lauraramos7 yahoo.com.m",
    "lauraramos7 gmail.comx", "Laura   ramos7 gmail.com"]
    .forEach((t) => assert.equal(withEmail(t), undefined, t));
  /* un email bien leído en el mismo valor gana */
  assert.equal(withEmail("ana gmail.com   lauraramos7@gmail.com"), "lauraramos7@gmail.com");
  assert.equal(withEmail("ana7 yahoo.com lauraramos7@gmail.com"), "lauraramos7@gmail.com");
  /* la cola de un email partido en otra celda no se llena */
  ["lau   raramos7 gmail.com", "lau\traramos7 gmail.com"].forEach((t) => {
    assert.equal(withEmail(t), undefined, t);
    assert.equal(withEmail(t + "\nEmail: lauraramos7@gmail.com"), "lauraramos7@gmail.com", t);
  });
  /* uno bien leído, o con la @ leída como letra, sigue igual */
  assert.equal(withEmail("lauraramos7@gmail.com"), "lauraramos7@gmail.com");
  assert.equal(withEmail("lauraramos7 Ogmail.com"), "lauraramos7@gmail.com");
});

/* el agente con la agencia y su usuario entre el nombre y el NPN */
test("App Summary: el NPN del agente se lee aunque vengan la agencia y el usuario antes", () => {
  const withAgent = (a) => X.extract(fixture("OC App Summary OCR Family").replace("Ana Gomez Ruiz\n12345678", a), "a.pdf", "oc").fields;
  let f = withAgent("AnaD Gomez\nSol Agency LLC\nagomez74\n12345678");
  assert.equal(f.agente, "ANAD GOMEZ");
  assert.equal(f.npn, "12345678");
  f = withAgent("Ana Gomez Ruiz\nSol Agency LLC\n12345678");
  assert.equal(f.npn, "12345678");
  /* sin NPN, un número de la sección de abajo no es el NPN */
  f = withAgent("Ana Gomez Ruiz\nSol Agency LLC\nagomez74\nCurrent health coverage for Ana\n12345678");
  assert.equal(f.agente, "ANA GOMEZ RUIZ");
  assert.equal(f.npn, undefined);
});

test("App Summary: el número gratuito del Mercado no es el teléfono del cliente", () => {
  const r = X.extract("HealthCare.gov\nReview your application\nApplication ID: 4412345678\nFull name\nBeatriz Diaz\n" +
    "Phone\n1-800-318-2596\n", "App Summary.pdf", "oc");
  assert.equal(r.fields.clienteTel, undefined);
});

test("HealthSherpa: el texto copiado de la búsqueda da cada plan con su compañía y prima; los filtros no son planes", () => {
  const r = read("HealthSherpa Plans Copied");
  assert.equal(r.type, "oc_quote");
  assert.equal(r.line, "oc");
  assert.equal(r.net, "");
  assert.deepEqual(r.fields, { planes: [
    { compania: "FLORIDA BLUE", plan: "myBlue Essentials Bronze (HSA) 27M07-30 (Rewards)", prima: "$36.10" },
    { compania: "OSCAR", plan: "Bronze Simple Breathe Easy with Enhanced COPD Benefits", prima: "$40.94" },
    { compania: "OSCAR", plan: "Bronze Classic 4700", prima: "$66.86" }
  ] });
});

/* palabras como las da el OCR: { x, y, w, h, text, conf } */
function words(rows) {
  const out = [];
  rows.forEach(([x, y, text, h]) => {
    let at = x;
    text.split(" ").forEach((t) => { out.push({ x: at, y, w: t.length * 7, h: h || 10, text: t, conf: 95 }); at += t.length * 7 + 5; });
  });
  return out;
}

test("HealthSherpa: la etiqueta del filtro de prima (sin centavos) no es un plan", () => {
  assert.deepEqual(X.quotePlans(words([
    [259, 313, "Monthly premium"], [424, 329, "$3477"],
    [259, 398, "Deductible"], [420, 414, "$12000"],
    [283, 367, "Ambetter Health"], [283, 397, "AmeriHealth Caritas Next"]
  ])), []);
});

test("HealthSherpa: una tarjeta en español, con la etiqueta mal leída, se lee por la fila del nivel", () => {
  assert.deepEqual(X.quotePlans(words([
    [562, 250, "Signature Silver + Vision + Adult Dental"],
    [562, 270, "HMO • PLATA"],
    [1180, 258, "ambetter"],
    [562, 350, "$120.55", 16], [740, 350, "$4,000", 16],
    [562, 372, "Prma rnensual"], [562, 388, "$600"]
  ])), [{ compania: "AMBETTER", plan: "Signature Silver + Vision + Adult Dental", prima: "$120.55" }]);
});

test("HealthSherpa: la compañía solo en el logo sale del nombre del plan (Clarity Silver es de Ambetter)", () => {
  assert.deepEqual(X.quotePlans(words([
    [72, 44, "Clarity Silver"],
    [72, 68, "HMO O SILVER + CSR"],
    [72, 166, "$153.87", 16], [286, 166, "$800", 16],
    [72, 191, "Monthly premium"], [286, 191, "Deductible"],
    [72, 209, "$706"]
  ])), [{ compania: "AMBETTER", plan: "Clarity Silver", prima: "$153.87" }]);
});

test("HealthSherpa: con las palabras del OCR, otros documentos se leen igual que sin ellas", () => {
  const text = fs.readFileSync(path.join(__dirname, "fixtures", "My Plans and Programs.txt"), "utf8");
  const plain = X.extract(text, "captura.png", "oc");
  const withWords = X.extract(text, "captura.png", "oc", { words: words([[100, 100, "Monthly premium"]]) });
  assert.deepEqual(withWords, plain);
});

/* App Summary de HealthCare.gov con todo el hogar: cada persona trae su
   fecha de nacimiento, parentesco, estatus e ingreso anual; el agente va al
   final con su NPN. */
test("App Summary: cada persona del hogar con su parentesco, estatus e ingreso anual, y el agente", () => {
  const r = X.extract(fixture("OC App Summary Household"), "document.pdf", "oc");
  assert.equal(r.type, "oc_app");
  assert.equal(r.fields.ingreso, "$42,000.00");
  assert.deepEqual(r.fields.personas, [
    { nombre: "ANA TORRES", titular: true, dob: "05/02/1980", estatus: "ciudadano", ingreso: "$42,000.00", cobertura: true, dependiente: false },
    { nombre: "LUIS TORRES", dob: "08/21/1978", parentesco: "Cónyuge", estatus: "residente", ingreso: "$22,500.00", sexo: "o", cobertura: true },
    { nombre: "SOFIA TORRES", dob: "03/09/2012", parentesco: "Hijo/a", estatus: "ciudadano", ingreso: "$0.00", cobertura: true, dependiente: true }
  ]);
  assert.equal(r.fields.estadoCivil, "casado");
  assert.equal(r.fields.agente, "LAURA GOMEZ");
  assert.equal(r.fields.npn, "12345678");
});

/* Un salto de página justo después del rótulo «Name» (el OCR de un resumen
   escaneado, o el PDF impreso desde el navegador con su encabezado y su
   pie): el nombre queda después de la línea en blanco. */
test("App Summary: una persona cuyo nombre queda en la página siguiente a «Name» sigue en el hogar, con todos sus datos", () => {
  const base = fixture("OC App Summary Household");
  const all = X.extract(base, "document.pdf", "oc").fields.personas;
  for (const cut of ["\n\n", "\n\n1/16/26, 12:38 PM Review your application\n", "\nhttps://www.healthcare.gov/review 3/7\n\n"]) {
    const t = base.replace("Name\nLuis Torres", "Name" + cut + "Luis Torres").replace("Name\nSofia Torres", "Name" + cut + "Sofia Torres");
    assert.deepEqual(X.extract(t, "document.pdf", "oc").fields.personas, all, JSON.stringify(cut));
  }
});

test("My Plans & Programs: con los beneficios en su propia línea y el código del plan solo, el nombre está más arriba", () => {
  const t = fixture("OC My Plans & Programs Benefits Line").replace("myBlue Essentials Silver 27M07-01C", "myBlue Essentials Silver\n27M07-01C");
  assert.equal(X.extract(t, "document.pdf", "oc").fields.plan, "myBlue Essentials Silver 27M07-01C");
});

/* El Mercado envía a la agencia del estado a quien puede tener Medicaid o
   CHIP: no pide cobertura del Mercado. */
test("Eligibility Notice: «Likely eligible for Medicaid / CHIP … We sent your information to your state agency» es de quien tiene el punto; «Likely not eligible» no", () => {
  const text = eligPage([
    textItem("Likely eligible for Medicaid based on this month's household income of $2,100. We", 40, 480),
    textItem("sent your information to your state agency.", 40, 468), textItem("•", 555, 468),
    textItem("Likely eligible for CHIP. We sent your information to your state agency.", 40, 450), textItem("•", 505, 450),
    textItem("Likely not eligible for Medicaid because this month's household income of $2,100 is too high.", 40, 430), textItem("•", 455, 430)
  ]);
  assert.deepEqual(X.extract(text, "document.pdf", "oc").fields.referidos, [
    { nombre: "SOFIA RAMOS", programa: "Medicaid" }, { nombre: "DIEGO RAMOS", programa: "CHIP" }
  ]);
});

/* el lector puede sacar el estado de una fila antes que el nombre, al margen:
   "Florida Medicaid (Limited benefits" / "Ana Sandoval" / "coverage) - …" /
   "Garcia" / "you" */
test("My Plans & Programs: una fila de «Medicaid and CHIP coverage» con el estado antes del nombre", () => {
  const t = fixture("OC My Plans & Programs Medicaid").replace(/(GARCIA {2,}contact you)/, "$1\n" + [
    "Florida Medicaid (Limited benefits", "Ana Sandoval", "coverage) - State agency will contact     Remove", "Garcia", "you"
  ].join("\n"));
  assert.deepEqual(X.extract(t, "document.pdf", "oc").fields.referidos, [
    { nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }, { nombre: "ANA SANDOVAL GARCIA", programa: "Medicaid" }
  ]);
});

/* Medicaid de beneficios limitados además del plan: quien está en un grupo
   de cobertura está inscrito, el estado no le quita la cobertura */
/* lo que viene después de la tabla no es una persona ni cambia una fila; un
   nombre como "Chip" sigue siendo un nombre; quien el estado nombra sin su
   segundo apellido sigue siendo el miembro del grupo */
test("My Plans & Programs: la tabla de Medicaid no se confunde con frases, nombres ni nombres cortos", () => {
  const base = fixture("OC My Plans & Programs Medicaid"), luis = [{ nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }];
  const after = (lines) => X.extract(base.replace(/(GARCIA {2,}contact you)/, "$1\n" + lines.join("\n")), "document.pdf", "oc").fields.referidos;
  assert.deepEqual(after(["Learn more about Medicaid", "Next steps"]), luis);
  assert.deepEqual(after(["If someone is not eligible, they can still get coverage from a plan."]), luis);
  assert.deepEqual(after(["Ana Chip               Florida Medicaid (Coverage) - State agency will contact   Remove", "                       you"]),
    luis.concat([{ nombre: "ANA CHIP", programa: "Medicaid" }]));
  assert.equal(after(["Ana Sandoval Florida Medicaid (Coverage) - State agency will contact   Remove", "Garcia                 you"])
    .some((r) => r.nombre === "GARCIA"), false);
  assert.deepEqual(after(["Pedro Sandoval         Florida Medicaid (Limited benefits", "                       coverage) - State agency will contact   Remove"]), luis);
});

test("My Plans & Programs: quien está en un grupo de cobertura no queda referido al estado", () => {
  const t = fixture("OC My Plans & Programs Medicaid").replace(/(GARCIA {2,}contact you)/, "$1\n" + [
    "Celeste                Florida Medicaid (Limited benefits", "Garcia                 coverage) - State agency will contact     Remove", "                       you",
    "Florida Medicaid (Limited benefits", "Pedro Sandoval", "coverage) - State agency will contact     Remove", "Quiroga", "you"
  ].join("\n"));
  assert.deepEqual(X.extract(t, "document.pdf", "oc").fields.referidos, [{ nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }]);
});

test("My Plans & Programs: en «Medicaid and CHIP coverage» cuenta quien va a Medicaid o CHIP, no a quien el estado dijo que no", () => {
  const t = fixture("OC My Plans & Programs Medicaid").replace(/(GARCIA {2,}contact you)/, "$1\n" + [
    "Ana Sandoval           Florida KidCare (CHIP) - State agency will contact   Remove",
    "                       you",
    "Mario Sandoval Garcia  Florida Medicaid (Not eligible)                       Remove"
  ].join("\n"));
  assert.deepEqual(X.extract(t, "document.pdf", "oc").fields.referidos, [
    { nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }, { nombre: "ANA SANDOVAL", programa: "CHIP" }
  ]);
});

test("My Plans & Programs: la tabla de Medicaid termina donde empieza otro texto, y un salto de página no corta la lista", () => {
  const base = fixture("OC My Plans & Programs Medicaid");
  const pegado = base.replace(/(GARCIA {2,}contact you)\nContact us/, "$1\nLearn more about Medicaid\nReport a life change\nContact us");
  assert.deepEqual(X.extract(pegado, "document.pdf", "oc").fields.referidos, [{ nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }]);
  const salto = base.replace(/(GARCIA {2,}contact you)/, "$1\n\nAna Sandoval           Florida KidCare (CHIP) - State agency will contact you");
  assert.deepEqual(X.extract(salto, "document.pdf", "oc").fields.referidos, [
    { nombre: "LUIS SANDOVAL GARCIA", programa: "Medicaid" }, { nombre: "ANA SANDOVAL", programa: "CHIP" }
  ]);
});

test("App Summary: sin «Estimated income next year» legible el ingreso sigue siendo el anual, no el del mes", () => {
  const text = fixture("OC App Summary Household").replace(/Estimated income next year/g, "Estimated incone next yeer");
  const r = X.extract(text, "document.pdf", "oc");
  assert.equal(r.fields.ingreso, "$42,000.00");
  assert.deepEqual(r.fields.personas.map((p) => p.ingreso), ["$42,000.00", "$22,500.00", "$0.00"]);
});

test("App Summary: el parentesco sale también de lo que dice el titular de cada uno", () => {
  const text = fixture("OC App Summary Household").replace("Ana's child\nLuis's child\n", "");
  const r = X.extract(text, "document.pdf", "oc");
  assert.equal(r.fields.personas[2].parentesco, "Hijo/a");
});

test("aplicación de Medicare: el NPN se lee también como «NPN #:» o «Agent NPN»", () => {
  const base = fixture("Diaz Beatriz - Medicare App Summary ES");
  for (const line of ["NPN #: 12345678", "Agent NPN 12345678", "NPN Number: 12345678"]) {
    const r = X.extract(base.replace(/^NPN:.*$/m, line), "document.pdf", "mc");
    assert.equal(r.fields.npn, "12345678", line);
  }
});

test("App Summary: el sexo del titular decide «el cliente» o «la cliente»", () => {
  const r = X.extract(fixture("OC App Summary Household"), "document.pdf", "oc");
  assert.equal(r.fields.genero, "a");
  const luis = fixture("OC App Summary Household").replace("Full name\nAna Torres", "Full name\nLuis Torres");
  assert.equal(X.extract(luis, "document.pdf", "oc").fields.genero, "o");
});

test("App Summary: el ingreso y el DOB del titular son los de su sección, aunque otra persona vaya primero", () => {
  const t = fixture("OC App Summary Household");
  const luisFirst = X.extract(t.replace("Full name\nAna Torres", "Full name\nLuis Torres"), "document.pdf", "oc").fields;
  assert.equal(luisFirst.ingreso, "$22,500.00");
  assert.equal(luisFirst.dob, "08/21/1978");
  const noIncome = t.replace(/Income\nThis month's income[\s\S]*?\$42,000\.00\n/, "");
  const r = X.extract(noIncome, "document.pdf", "oc").fields;
  assert.equal(r.ingreso, undefined);
  assert.equal(r.personas[0].ingreso, undefined);
  assert.equal(r.personas[1].ingreso, "$22,500.00");
});

test("App Summary: el teléfono y el email del agente no pasan por los del cliente", () => {
  const t = fixture("OC App Summary Household")
    .replace("ana.torres@example.com\n", "\n").replace("Mobile: (305) 555-0123\n", "\n")
    .replace("National Producer Number (NPN)", "Email address\nlaura@agency.example.com\nPhone number\n(786) 555-0199\nNational Producer Number (NPN)");
  const r = X.extract(t, "document.pdf", "oc").fields;
  assert.equal(r.clienteEmail, undefined);
  assert.equal(r.clienteTel, undefined);
});

test("comprobante de pago: lo pagado, no lo que se debe, ni la fecha de nacimiento como fecha del pago", () => {
  const head = "Payment Receipt\nFlorida Blue\nMember Name: Ana Torres\n";
  let r = X.extract(head + "Amount due: $120.00\nAmount paid: $60.00\nDate of birth: 05/02/1980\nConfirmation number: 150099887\n", "receipt.pdf", "oc");
  assert.equal(r.type, "pay");
  assert.equal(r.fields.pagoMonto, "$60.00");
  assert.notEqual(r.fields.pagoFecha, "05/02/1980");
  r = X.extract(head + "Total premium due $240.00\nTotal $80.00\nConfirmation number: 150099887\n", "receipt.pdf", "oc");
  assert.equal(r.fields.pagoMonto, "$80.00");
});

test("App Summary: «month» mal leído por el OCR («rnonth») tampoco da el ingreso del mes", () => {
  const t = fixture("OC App Summary Household").replace(/This month's/g, "This rnonth's").replace(/Estimated income next year/g, "Estimated incone next yeer");
  assert.equal(X.extract(t, "document.pdf", "oc").fields.ingreso, "$42,000.00");
});

/* App Summary donde la titular es dependiente de su madre, que no pide
   cobertura: "Not applying for health coverage" y "Tax filing status". */
test("App Summary: quien no pide cobertura queda sin cobertura, y quién declara o es dependiente", () => {
  const r = X.extract(fixture("OC App Summary Not Applying"), "document.pdf", "oc");
  assert.equal(r.type, "oc_app");
  assert.deepEqual(r.fields.personas.map((p) => [p.nombre, p.cobertura, p.dependiente]), [
    ["KARA BENTON", true, true],
    ["LINDA M BENTON", false, false]
  ]);
  /* "Agent or Broker Edit" al pie de una página y el agente arriba de la siguiente */
  assert.equal(r.fields.agente, "LAURA GOMEZ");
  assert.equal(r.fields.npn, "12345678");
  const N = require("../js/notes.js");
  const f = { nombres: r.fields.nombres, apellidos: r.fields.apellidos, personas: [{ titular: true, taxes: true, cobertura: true }], quitados: [] };
  N.mergeHousehold(f, r.fields.personas);
  assert.deepEqual(f.personas.map((p) => p.cobertura), [true, false]);
  /* la madre declara: su ingreso cuenta aunque sea menor que el límite de un dependiente */
  assert.equal(N.ingresoHogar(Object.assign({ line: "oc", anio: "2026" }, f)), 21200.04);
  const note = N.buildNote(Object.assign({ line: "oc", outcome: "pendiente", fecha: "01/16/2026", ini: "LI", hora: "09:00", canal: "Call", planes: [], net: {} }, f));
  assert.match(note, /Solicitan cobertura: 1 \(Kara\)\./);
});

/* Un nombre de seis palabras con "De La" ("Valeria De La Paz Ruiz Soto"):
   "de", "la", "del", "los"… no cuentan para el límite de cinco palabras. Sin
   eso la hija que no pide cobertura no salía en el hogar. */
test("App Summary: un nombre largo con De La es una persona del hogar, y no pide cobertura", () => {
  const r = X.extract(fixture("OC App Summary Long Name"), "document.pdf", "oc");
  assert.deepEqual(r.fields.personas.map((p) => [p.nombre, p.parentesco || "", p.cobertura, p.dependiente]), [
    ["HECTOR RUIZ MENA", "", true, false],
    ["LUCIA MARIA RUIZ SOTO", "Hijo/a", true, true],
    ["PAOLA SOTO LARA", "Cónyuge", true, false],
    ["VALERIA DE LA PAZ RUIZ SOTO", "Hijo/a", false, true]
  ]);
  assert.equal(r.fields.personas[3].dob, "01/17/2009");
  const N = require("../js/notes.js");
  const f = { nombres: r.fields.nombres, apellidos: r.fields.apellidos, personas: [{ titular: true, taxes: true, cobertura: true }], quitados: [] };
  N.mergeHousehold(f, r.fields.personas);
  assert.deepEqual(f.personas.map((p) => [p.titular ? "TITULAR" : p.nombre, p.taxes, p.cobertura]), [
    ["TITULAR", true, true], ["LUCIA MARIA RUIZ SOTO", true, true], ["PAOLA SOTO LARA", true, true], ["VALERIA DE LA PAZ RUIZ SOTO", true, false]
  ]);
  /* seis palabras que no son "de", "la"… siguen sin ser un nombre */
  const six = X.extract(fixture("OC App Summary Long Name").split("Valeria De La Paz Ruiz Soto").join("Valeria Rosa Paz Ana Ruiz Soto"), "document.pdf", "oc");
  assert.deepEqual(six.fields.personas.map((p) => p.nombre), ["HECTOR RUIZ MENA", "LUCIA MARIA RUIZ SOTO", "PAOLA SOTO LARA"]);
});

/* Escaneo: el OCR lee mal el nombre debajo de "Name", pero el título de la
   sección y la lista "Not applying for health coverage" lo traen bien. Vale
   el del título, y con él se sabe que no pide cobertura. */
test("App Summary por OCR: el nombre mal leído debajo de Name se toma del título de la sección", () => {
  const page = fixture("OC App Summary Long Name");
  const ocr = page.replace(/(Name {2,}Edit\n)Valeria De La Paz Ruiz Soto/, "$1Valcria De La Paz Ruiz Sato");
  assert.notEqual(ocr, page);
  const ps = X.extract(ocr, "document.pdf", "oc").fields.personas;
  assert.deepEqual(ps.map((p) => [p.nombre, p.cobertura, p.dependiente]).slice(3), [["VALERIA DE LA PAZ RUIZ SOTO", false, true]]);
  /* un título que no está en las listas no reemplaza el nombre */
  const other = ocr.replace(/^Valeria De La Paz Ruiz Soto\n(Name)/m, "Valeria Paz\n$1");
  assert.equal(X.extract(other, "document.pdf", "oc").fields.personas[3].nombre, "VALCRIA DE LA PAZ RUIZ SATO");
});

/* App Summary de 2024: el agente sale como "Certified application counselor",
   con el nombre y el NPN debajo, sin rótulos. */
test("App Summary 2024: el agente y su NPN bajo Certified application counselor", () => {
  const r = X.extract(fixture("OC App Summary 2024 Counselor"), "document.pdf", "oc");
  assert.equal(r.type, "oc_app");
  assert.equal(r.fields.agente, "MARIA LOPEZ");
  assert.equal(r.fields.npn, "87654321");
  assert.deepEqual(r.fields.personas.map((p) => [p.nombre, p.cobertura]), [["ANA RUIZ PRADO", true]]);
  /* el rótulo en español de la misma sección */
  const es = X.extract(fixture("OC App Summary 2024 Counselor").replace("Certified application counselor", "Consejero certificado de solicitudes"), "document.pdf", "oc");
  assert.equal(es.fields.agente, "MARIA LOPEZ");
  assert.equal(es.fields.npn, "87654321");
});

test("Suplementario: el sexo sale de la casilla marcada (□n F o n□ F)", () => {
  const text = fs.readFileSync(path.join(__dirname, "fixtures", "Supp App Dental Allstate.txt"), "utf8");
  const read = (t) => X.extract(t, "document.pdf", "supp").fields.genero;
  assert.equal(read(text), "o");
  assert.equal(read(text.replace("□n M □ F", "□ M □n F")), "a");
  assert.equal(read(text.replace("□n M □ F", "□ M n□ F")), "a");
  assert.equal(read(text.replace("□n M □ F", "□ M □ F")), undefined, "sin marca no se adivina");
});

test("Suplementario: la aseguradora solo reemplaza a la compañía cuando esa es la red dental", () => {
  const card = (body) => X.extract("Dental ID card\nMember   Ana Rios\nPolicy number   2011223344\n" + body +
    "\nThis card is not a guarantee of payment.", "document.pdf", "supp").fields.compania;
  assert.equal(card("Aetna Dental Administrators\nUnderwritten by Integon National Insurance Company"), carrierOf("supp", "Allstate"));
  assert.equal(card("UnitedHealthcare Dental\nUnderwritten by Golden Rule Insurance Company"), carrierOf("supp", "UHC"));
});

test("Supp Allstate: el sexo escrito de otra forma no entra en el nombre", () => {
  for (const [written, sex] of [["f", "a"], ["Female", "a"], ["FEMALE", "a"], ["m", "o"], ["Male", "o"]]) {
    assert.deepEqual(insured("Mena Ochoa, Alba Rosa    " + written + "    06/15/2021"),
      [{ nombre: "ALBA ROSA MENA OCHOA", dob: "06/15/2021", sexo: sex }], written);
  }
});

test("Supp Allstate: solo un parentesco escrito es un parentesco", () => {
  const row = "Mena Ochoa, Alba Rosa    F    06/15/2021";
  const kin = (after, below) => insured(row + (after ? "    " + after : ""), below)[0].parentesco || "";
  for (const word of ["Pending", "None", "Applied For", "Newborn", "SSN Pending"]) {
    assert.equal(kin(word), "", word);
    assert.equal(kin("", word + " list relationship below"), "", word);
  }
  for (const [word, exp] of [["Hija", "Hijo/a"], ["Hijo", "Hijo/a"], ["Esposa", "Cónyuge"], ["Daughter", "Hijo/a"],
    ["Step Son", "Hijo/a"], ["Niece", "Otro"], ["Grandson", "Otro"], ["Nieta", "Otro"]]) {
    assert.equal(kin("", word + " list relationship below"), exp, word);
  }
});

test("Supp Allstate: el titular de la tabla es quien está escrito en su fila", () => {
  const doc = fixture("Supp App Allstate Accident Dependent").replace("Mena Duarte, Julio        M", "Mena Duarte, Julio A.     M");
  assert.equal(X.extract(doc, "x.pdf", "supp").fields.personas[0].nombre, "JULIO A MENA DUARTE");
});

test("Comprobante de pago: la compañía solo se busca en la lista de la línea", () => {
  const text = fs.readFileSync(path.join(__dirname, "fixtures", "Payment Receipt.txt"), "utf8");
  assert.equal(X.extract(text, "Payment Receipt.pdf", "supp").fields.compania, undefined);
  assert.equal(X.extract(text, "Payment Receipt.pdf", "oc").fields.compania, "AMBETTER");
});
