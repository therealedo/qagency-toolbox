"use strict";
/* The signing server script (tools/docuseal/crear-servidor.sh): the gateway
   that keeps the DocuSeal API key on the server. The Caddyfile step of the
   startup script runs here in bash with fake values. */
const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const script = fs.readFileSync(path.join(__dirname, "..", "tools", "docuseal", "crear-servidor.sh"), "utf8");
const startup = script.slice(script.indexOf("<<'INICIO'\n") + 11, script.indexOf("\nINICIO\n"));
const gateway = startup.slice(startup.indexOf("# --- pasarela ---"), startup.indexOf("# --- fin pasarela ---"));
const hasBash = spawnSync("bash", ["-c", "true"]).status === 0;

const KEY = "fake_docuseal_key_0123456789";
const QA = "a".repeat(40);
const ATH = "b".repeat(40);

/* runs the gateway step in a scratch folder and returns the Caddyfile */
function caddyfile(env, alias) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-gw-"));
  try {
    if (env !== null) { fs.writeFileSync(path.join(dir, "pasarela.env"), env); }
    const vars = "HOST=firmas.example.test\n" + (alias !== undefined ? "ALIAS='" + alias + "'\n" : "");
    const r = spawnSync("bash", ["-c", "set -euo pipefail\n" + vars + gateway], { cwd: dir, encoding: "utf8" });
    assert.strictEqual(r.status, 0, r.stderr);
    return fs.readFileSync(path.join(dir, "Caddyfile"), "utf8");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const goodEnv = "DOCUSEAL_KEY=" + KEY + "\nCODIGO_QAGENCY=" + QA + "\nCODIGO_ATH=" + ATH + "\n";

test("la pasarela solo deja pasar, con la clave, los pedidos del ayudante y con el código de una oficina", { skip: !hasBash && "no bash" }, function () {
  const c = caddyfile(goodEnv);
  assert.match(c, /^firmas\.example\.test \{/);
  assert.ok(c.includes("@codigo header X-Office-Code *"));
  assert.ok(c.includes("@oficina header_regexp X-Office-Code ^(?:" + QA + "|" + ATH + ")$"));
  assert.ok(c.includes("request_header -X-Office-Code"));
  assert.ok(c.includes('request_header X-Auth-Token "' + KEY + '"'));
  assert.ok(c.includes('respond `{"error":"codigo"}` 403'));
  assert.ok(c.includes('respond `{"error":"ruta"}` 403'));
  /* a request without a code still reaches DocuSeal as before */
  assert.match(c, /\}\n\treverse_proxy app:3000\n\}\n$/);

  /* the allowed routes, as the helper calls them */
  const routes = [];
  const re = /method (\w+)\n\s+(path|path_regexp) (\S+)/g;
  let m;
  while ((m = re.exec(c))) {
    const exact = m[3], rx = new RegExp(m[3]);
    routes.push({ method: m[1], test: m[2] === "path" ? (p) => p === exact : (p) => rx.test(p) });
  }
  assert.strictEqual(routes.length, 4);
  const allowed = (method, p) => routes.some((r) => r.method === method && r.test(p));
  assert.ok(allowed("POST", "/api/submissions"));
  assert.ok(allowed("GET", "/api/submissions"));
  assert.ok(allowed("GET", "/api/submissions/42"));
  assert.ok(allowed("GET", "/api/submissions/42/documents"));
  assert.ok(allowed("PUT", "/api/submitters/7"));
  assert.ok(allowed("DELETE", "/api/submissions/42"));
  assert.ok(!allowed("GET", "/api/templates"));
  assert.ok(!allowed("GET", "/api/submitters/7"));
  assert.ok(!allowed("DELETE", "/api/templates/1"));
  assert.ok(!allowed("POST", "/api/submissions/42"));
  assert.ok(!allowed("GET", "/api/submissions/42/documents/x"));
  assert.ok(!allowed("PUT", "/api/users/1"));
  /* Caddy matches the decoded path but DocuSeal gets the raw one, so a raw
     URI with %, /. or // is refused before any route (and before the key) */
  assert.ok(c.includes("@raro vars_regexp {http.request.uri} (%|/[.]|//)"));
  assert.ok(c.includes('respond @raro `{"error":"ruta"}` 400'));
  assert.ok(c.indexOf("respond @raro") < c.indexOf("reverse_proxy @enviar"));
  const raro = new RegExp(c.match(/@raro vars_regexp \{http\.request\.uri\} (\S+)/)[1]);
  ["/api/templates/5%2F%2e%2e%2F%2e%2e%2Fsubmitters%2F7", "/api/submissions/1%2F..%2F..%2Ftemplates%2F2", "//api/submissions",
    "/api/templates/../submissions/1", "/api/submissions/./1", "/api/submissions?q=%2E"].forEach((u) => assert.ok(raro.test(u), u));
  ["/api/submissions", "/api/submissions?limit=25&after=12&status=pending", "/api/submissions/42/documents?merge=true", "/api/submissions/42?include=combined_document_url",
    "/api/submitters/7"].forEach((u) => assert.ok(!raro.test(u), u));
  /* the helper's calls are all in that list */
  const helper = fs.readFileSync(path.join(__dirname, "..", "tools", "windows", "signing-helper.ps1"), "utf8");
  const calls = [...helper.matchAll(/Invoke-DocuSeal "(\w+)" \(?"([^"]+)"/g)].map((x) => [x[1], x[2]]);
  assert.ok(calls.length >= 5);
  calls.forEach(([method, p]) => {
    const sample = ("/api" + p).replace(/\?.*$/, "").replace(/\/$/, "/42");
    assert.ok(allowed(method, sample), method + " " + p);
  });
});

test("sin la clave y los dos códigos válidos, la pasarela no reenvía nada con código", { skip: !hasBash && "no bash" }, function () {
  const bad = [
    null,
    "",
    "DOCUSEAL_KEY=" + KEY + "\nCODIGO_QAGENCY=" + QA + "\n",
    "DOCUSEAL_KEY=" + KEY + "\nCODIGO_QAGENCY=" + QA + "\nCODIGO_ATH=" + QA + "\n",
    "DOCUSEAL_KEY=clave con espacios\nCODIGO_QAGENCY=" + QA + "\nCODIGO_ATH=" + ATH + "\n",
    "DOCUSEAL_KEY=" + KEY + "\nCODIGO_QAGENCY=corto\nCODIGO_ATH=" + ATH + "\n",
    "DOCUSEAL_KEY=" + KEY + "\nCODIGO_QAGENCY=" + QA + "|.*\nCODIGO_ATH=" + ATH + "\n"
  ];
  bad.forEach(function (env) {
    const c = caddyfile(env);
    assert.ok(c.includes('respond `{"error":"pasarela"}` 503'), String(env));
    assert.ok(!c.includes("X-Auth-Token"), String(env));
    assert.ok(!c.includes("header_regexp"), String(env));
    assert.match(c, /\treverse_proxy app:3000\n\}\n$/);
  });
});

test("el servidor lee el Caddyfile, guarda la clave aparte y la pide sin mostrarla", function () {
  /* the startup script mounts the Caddyfile and never rewrites pasarela.env */
  assert.ok(startup.includes("./Caddyfile:/etc/caddy/Caddyfile:ro"));
  assert.ok(startup.includes("caddy run --config /etc/caddy/Caddyfile --adapter caddyfile"));
  assert.ok(!startup.includes("reverse-proxy --from"));
  assert.ok(!/>\s*pasarela\.env/.test(startup));
  assert.ok(startup.includes("docker compose restart caddy"));
  /* a Caddyfile Caddy rejects falls back to the plain proxy, so DocuSeal stays online */
  assert.ok(startup.includes("caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile"));
  assert.ok(startup.includes("printf '%s {\\n\\treverse_proxy app:3000\\n}\\n' \"$SITES\" > Caddyfile"));
  assert.ok(startup.indexOf("caddy validate") < startup.indexOf("docker compose up -d"));
  assert.ok(script.includes('if ! grep -q "header_regexp X-Office-Code" Caddyfile; then'));
  /* the server script comes by stdin: nothing it runs may read the rest of it */
  assert.ok(script.includes("google_metadata_script_runner startup </dev/null"));
  /* an existing machine gets this version's startup script */
  assert.ok(script.includes("gcloud compute instances add-metadata"));
  /* the key is typed hidden, checked, and goes through stdin, never argv or a file */
  assert.ok(script.includes('read -r -s -p "Clave: " CLAVE'));
  assert.ok(script.includes('[[ "$CLAVE" =~ ^[A-Za-z0-9_-]{16,200}$ ]]'));
  const ssh = script.slice(script.indexOf("} | gcloud compute ssh"));
  assert.ok(ssh.startsWith('} | gcloud compute ssh "$NAME" --zone="$ZONE" --tunnel-through-iap --quiet \\\n  --command="sudo bash -s"'));
  assert.ok(!/gcloud[^\n]*\$CLAVE/.test(script));
  /* the codes are made on the server and only replaced with --codigos-nuevos */
  assert.ok(script.includes("od -An -tx1 -N20 /dev/urandom"));
  assert.ok(script.includes('if [ "$NUEVOS" = 1 ] || [ -z "$CQ" ]; then CQ="$(nuevo)"; fi'));
});

test("con un dominio, la pasarela responde igual en ese nombre y en el de la IP", { skip: !hasBash && "no bash" }, function () {
  const both = caddyfile(goodEnv, "34-1-2-3.sslip.io");
  assert.match(both, /^firmas\.example\.test, 34-1-2-3\.sslip\.io \{\n/);
  /* un solo bloque: el mismo código, la misma clave y las mismas rutas para los dos nombres */
  assert.equal((both.match(/request_header X-Auth-Token/g) || []).length, 1);
  /* sin dominio el nombre de la IP es el del servidor: un solo nombre */
  assert.match(caddyfile(goodEnv, "firmas.example.test"), /^firmas\.example\.test \{\n/);
  assert.match(caddyfile(goodEnv, ""), /^firmas\.example\.test \{\n/);
  /* algo que no es un nombre no entra al Caddyfile */
  assert.match(caddyfile(goodEnv, "x { respond 200 }"), /^firmas\.example\.test \{\n/);
  /* sin clave tambien responde en los dos, con 503 */
  const sinClave = caddyfile(null, "34-1-2-3.sslip.io");
  assert.match(sinClave, /^firmas\.example\.test, 34-1-2-3\.sslip\.io \{\n/);
  assert.ok(sinClave.includes('respond `{"error":"pasarela"}` 503'));
});

test("--dominio: un nombre del dominio de la agencia, en minúsculas; lo demás no sigue", { skip: !hasBash && "no bash" }, function () {
  const parse = script.slice(script.indexOf("NUEVOS=0\n"), script.indexOf("\nDOCUSEAL_VERSION="));
  const run = (args) => spawnSync("bash", ["-c", "set -euo pipefail\n" + parse + 'echo "D=$DOMINIO N=$NUEVOS"', "x"].concat(args), { encoding: "utf8" });
  assert.equal(run(["--dominio", "Firmas.Ejemplo.COM"]).stdout.trim(), "D=firmas.ejemplo.com N=0");
  assert.equal(run(["--codigos-nuevos", "--dominio", "firmas.mi-agencia.com"]).stdout.trim(), "D=firmas.mi-agencia.com N=1");
  assert.equal(run([]).stdout.trim(), "D= N=0");
  /* --sin-dominio vuelve al nombre de la IP; no va junto con --dominio */
  const sin = spawnSync("bash", ["-c", "set -euo pipefail\n" + parse + 'echo "S=$SIN_DOMINIO"', "x", "--sin-dominio"], { encoding: "utf8" });
  assert.equal(sin.stdout.trim(), "S=1");
  const ambos = run(["--sin-dominio", "--dominio", "firmas.ejemplo.com"]);
  assert.equal(ambos.status, 1);
  assert.match(ambos.stdout, /--dominio o --sin-dominio, no los dos/);
  for (const bad of [[], ["firmas"], ["-x.com"], ["a..com"], ["firmas.ejemplo.com;rm"], ["34-1-2-3.sslip.io"], ["firmas ejemplo.com"]]) {
    const r = run(["--dominio"].concat(bad));
    assert.equal(r.status, 1, String(bad));
    assert.match(r.stdout, /no parece un nombre de dominio/);
  }
  assert.match(run(["--otra"]).stdout, /Opcion desconocida: --otra/);
});

test("el nombre del servidor: queda guardado en la máquina y DocuSeal hace sus enlaces con él", function () {
  /* DocuSeal toma su dirección de APP_URL: los enlaces siguen al nombre del servidor */
  assert.ok(startup.includes("      - APP_URL=https://${HOST}\n"));
  assert.ok(startup.includes('ALIAS="$(md docuseal-alias 2>/dev/null || true)"'));
  assert.ok(script.includes('METADATA="docuseal-host=$HOST,docuseal-alias=$ALIAS,'));
  /* the name step runs before anything touches the machine */
  assert.ok(script.indexOf("# --- nombre ---") < script.indexOf("# Cortafuegos"));
  assert.ok(script.indexOf("# --- fin nombre ---") < script.indexOf("gcloud compute instances create"));
});

/* runs the name step with a fake gcloud (the machine's stored name) and a fake
   getent (the domain's A records); returns status, output and the chosen HOST */
function nombre({ dominio = "", sin = 0, guardado = null, registros = null }) {
  const step = script.slice(script.indexOf("# --- nombre ---"), script.indexOf("# --- fin nombre ---"));
  const fakes =
    "gcloud() { [ -n \"${GUARDADO+x}\" ] || return 1; printf '%s\\n' 'startup-script,x' \"docuseal-host,$GUARDADO\"; }\n" +
    "getent() { [ -n \"${REGISTROS:-}\" ] || return 2; for a in $REGISTROS; do echo \"$a STREAM $2\"; echo \"$a DGRAM\"; done; }\n";
  const vars = "IP=34.1.2.3\nNAME=docuseal\nZONE=us-central1-a\nDOMINIO='" + dominio + "'\nSIN_DOMINIO=" + sin + "\n";
  const env = Object.assign({}, process.env);
  delete env.GUARDADO; delete env.REGISTROS;
  if (guardado !== null) { env.GUARDADO = guardado; }
  if (registros !== null) { env.REGISTROS = registros; }
  const r = spawnSync("bash", ["-c", "set -euo pipefail\n" + fakes + vars + step + 'echo "HOST=$HOST ALIAS=$ALIAS"'], { encoding: "utf8", env });
  const m = /HOST=(\S*) ALIAS=(\S*)/.exec(r.stdout);
  return { status: r.status, out: r.stdout, host: m ? m[1] : null, alias: m ? m[2] : null };
}

test("el nombre del servidor: sin dominio es el de la IP, y el dominio guardado se queda", { skip: !hasBash && "no bash" }, function () {
  /* a new server, or one without a domain, uses the IP name */
  let r = nombre({});
  assert.equal(r.status, 0, r.out);
  assert.equal(r.host, "34-1-2-3.sslip.io");
  assert.equal(r.alias, "34-1-2-3.sslip.io");
  r = nombre({ guardado: "34-1-2-3.sslip.io" });
  assert.equal(r.host, "34-1-2-3.sslip.io");
  /* a run without --dominio keeps the domain already on the machine */
  r = nombre({ guardado: "firmas.ejemplo.com", registros: "34.1.2.3" });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.host, "firmas.ejemplo.com");
  assert.match(r.out, /Tambien responde en: https:\/\/34-1-2-3\.sslip\.io/);
  /* a stored value that is not a name is not used */
  r = nombre({ guardado: "x{respond 200}" });
  assert.equal(r.host, "34-1-2-3.sslip.io");
  /* --dominio wins over the stored one */
  r = nombre({ dominio: "firmas.otra.com", guardado: "firmas.ejemplo.com", registros: "34.1.2.3" });
  assert.equal(r.host, "firmas.otra.com");
});

test("--sin-dominio vuelve al nombre de la IP aunque la máquina tenga un dominio guardado", { skip: !hasBash && "no bash" }, function () {
  const r = nombre({ sin: 1, guardado: "firmas.ejemplo.com" });
  assert.equal(r.status, 0, r.out);
  assert.equal(r.host, "34-1-2-3.sslip.io");
  assert.ok(!/firmas\.ejemplo\.com/.test(r.out));
});

test("si el dominio no apunta solo a este servidor, el script para antes de tocar la máquina", { skip: !hasBash && "no bash" }, function () {
  const casos = [
    { registros: null, visto: "sin registro" },
    { registros: "9.9.9.9", visto: "9.9.9.9" },
    /* an extra stale A record also stops it, even when the new IP comes first */
    { registros: "34.1.2.3 9.9.9.9", visto: "34.1.2.3 9.9.9.9" }
  ];
  for (const c of casos) {
    for (const r of [nombre({ dominio: "firmas.ejemplo.com", registros: c.registros }),
      nombre({ guardado: "firmas.ejemplo.com", registros: c.registros })]) {
      assert.equal(r.status, 1, r.out);
      assert.equal(r.host, null, "the script went on: " + r.out);
      assert.ok(r.out.includes("ALTO: firmas.ejemplo.com no apunta solo a este servidor (" + c.visto + ")."), r.out);
      assert.ok(r.out.includes("deje un solo registro A: firmas.ejemplo.com -> 34.1.2.3"), r.out);
      assert.ok(r.out.includes("bash crear-servidor.sh --sin-dominio"), r.out);
      /* a lookup can fail for a moment: retry comes first, and the cost of going back is said */
      assert.ok(r.out.includes("Si el registro ya esta bien, espere unos minutos y vuelva a correr el script."), r.out);
      assert.ok(r.out.includes("los enlaces ya enviados con " + "firmas.ejemplo.com dejan de funcionar"), r.out);
      assert.ok(r.out.indexOf("vuelva a correr") < r.out.indexOf("--sin-dominio"), r.out);
    }
  }
  /* the same address twice (one per socket type) is one record */
  assert.equal(nombre({ dominio: "firmas.ejemplo.com", registros: "34.1.2.3 34.1.2.3" }).status, 0);
});

/* The hand-over to the agency: --pasar-facturacion changes who pays and makes
   the spending alert on the new billing account. It runs with a fake gcloud
   that keeps the billing accounts in variables and logs every call. */
const VIEJA = "AAAAAA-111111-AAAAAA";
const NUEVA = "BBBBBB-222222-BBBBBB";
const OTRA = "CCCCCC-333333-CCCCCC";

function pasar({ args = [], actual = VIEJA, cuentas = [NUEVA], cerradas = [], falla = false, noCambia = false, sinAlerta = false, listaFalla = 0, alertas = {}, cola = "" }) {
  const parse = script.slice(script.indexOf("NUEVOS=0\n"), script.indexOf("\nDOCUSEAL_VERSION="));
  const alerta = script.slice(script.indexOf("# --- alerta ---"), script.indexOf("# --- fin alerta ---"));
  const paso = script.slice(script.indexOf("# --- facturacion ---"), script.indexOf("# --- fin facturacion ---"));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qa-fact-"));
  const log = path.join(dir, "gcloud.log");
  const cuenta = path.join(dir, "listas").replace(/\\/g, "/");
  const fakes =
    "ACTUAL_FAKE='" + actual + "'\n" +
    /* no real waiting: the pauses between retries are only logged */
    "sleep() { echo \"sleep $*\" >> '" + log.replace(/\\/g, "/") + "'; }\n" +
    "gcloud() {\n" +
    "  echo \"$*\" >> '" + log.replace(/\\/g, "/") + "'\n" +
    /* the first listaFalla budget lists fail, like a timeout or an API still waking up */
    "  if [ \"$1 $2 $3\" = 'billing budgets list' ]; then n=$(( $(cat '" + cuenta + "' 2>/dev/null || echo 0) + 1 )); echo $n > '" + cuenta + "'; " +
    "[ $n -le " + listaFalla + " ] && { echo 'UNAVAILABLE' >&2; return 1; }; fi\n" +
    "  case \"$1 $2 $3\" in\n" +
    "    'billing projects describe') case \"$*\" in *billingEnabled*) [ -n \"$ACTUAL_FAKE\" ] && echo True || echo False ;; *) [ -z \"$ACTUAL_FAKE\" ] || echo \"billingAccounts/$ACTUAL_FAKE\" ;; esac ;;\n" +
    "    'billing accounts list') for c in " + cuentas.join(" ") + "; do echo \"billingAccounts/$c\"; done ;;\n" +
    "    'billing accounts describe') case ' " + cerradas.join(" ") + " ' in *\" $4 \"*) echo False ;; *) echo True ;; esac ;;\n" +
    "    'billing projects link') " + (falla ? "echo 'PERMISSION_DENIED' >&2; return 1" : noCambia ? "return 0" : "ACTUAL_FAKE=\"${5#--billing-account=}\"") + " ;;\n" +
    "    'billing budgets list') " + (sinAlerta ? "echo 'PERMISSION_DENIED' >&2; return 1" : "case \"$4\" in " + Object.keys(alertas).map((k) => "'--billing-account=" + k + "') echo '" + alertas[k] + "' ;; ").join("") + "*) ;; esac") + " ;;\n" +
    "    'billing budgets create') " + (sinAlerta ? "echo 'PERMISSION_DENIED: billing.budgets.create' >&2; return 1" : ":") + " ;;\n" +
    "    *) ;;\n" +
    "  esac\n" +
    "}\n";
  try {
    /* from a file: on Windows a long "bash -c" command line gets cut off */
    const prueba = path.join(dir, "prueba.sh");
    fs.writeFileSync(prueba, "set -euo pipefail\n" + parse + "PROJECT=p-firmas\n" + fakes + alerta + paso + (cola || "echo SIGUIO") + "\n");
    const r = spawnSync("bash", [prueba.replace(/\\/g, "/")].concat(args), { encoding: "utf8" });
    const calls = fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").filter(Boolean) : [];
    return { status: r.status, out: r.stdout + r.stderr, calls };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
const linked = (calls) => calls.filter((c) => c.startsWith("billing projects link"));
const budgets = (calls) => calls.filter((c) => c.startsWith("billing budgets create"));

test("--pasar-facturacion pasa el proyecto a la única otra cuenta abierta y le pone la alerta de gasto", { skip: !hasBash && "no bash" }, function () {
  const r = pasar({ args: ["--pasar-facturacion"] });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(linked(r.calls), ["billing projects link p-firmas --billing-account=" + NUEVA]);
  /* the alert goes on the new account, for this project only, with the same amount and thresholds */
  assert.deepEqual(budgets(r.calls), ["billing budgets create --billing-account=" + NUEVA + " --display-name=Firmas QAgency " +
    "--budget-amount=20USD --filter-projects=projects/p-firmas --threshold-rule=percent=0.5 --threshold-rule=percent=0.9 --threshold-rule=percent=1.0"]);
  assert.ok(r.out.includes("Listo: la cuenta " + NUEVA + " paga el proyecto p-firmas"), r.out);
  /* it stops there: nothing of the machine runs after it */
  assert.ok(!r.out.includes("SIGUIO"), r.out);
  /* never turns billing off */
  assert.ok(!r.calls.some((c) => /unlink|disable/.test(c)), r.calls.join("\n"));
});

test("--pasar-facturacion sin --cuenta solo sigue si el usuario ve una sola cuenta abierta", { skip: !hasBash && "no bash" }, function () {
  /* no open account at all */
  let r = pasar({ args: ["--pasar-facturacion"], cuentas: [] });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /no tiene ninguna cuenta de facturacion abierta; no se cambio nada/);
  assert.deepEqual(linked(r.calls), []);
  /* more than one: it names them all, marks the one that pays today, and waits for --cuenta */
  r = pasar({ args: ["--pasar-facturacion"], cuentas: [VIEJA, NUEVA, OTRA] });
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes("bash crear-servidor.sh --pasar-facturacion --cuenta " + NUEVA + "\n"), r.out);
  assert.ok(r.out.includes("bash crear-servidor.sh --pasar-facturacion --cuenta " + OTRA + "\n"), r.out);
  assert.ok(r.out.includes("--cuenta " + VIEJA + "   (la que paga hoy)"), r.out);
  assert.deepEqual(linked(r.calls), []);
  /* the run after the move, by someone who sees the old and the new account: it never moves it back */
  r = pasar({ args: ["--pasar-facturacion"], actual: NUEVA, cuentas: [VIEJA, NUEVA] });
  assert.equal(r.status, 1, r.out);
  assert.deepEqual(linked(r.calls), []);
  assert.deepEqual(budgets(r.calls), []);
  /* the only account the user sees already pays: nothing moves, the alert is made if missing */
  r = pasar({ args: ["--pasar-facturacion"], actual: VIEJA, cuentas: [VIEJA] });
  assert.equal(r.status, 0, r.out);
  assert.ok(r.out.includes("El proyecto ya lo paga la cuenta " + VIEJA + "; no se cambio quien paga."), r.out);
  assert.deepEqual(linked(r.calls), []);
  assert.equal(budgets(r.calls).length, 1);
  /* with --cuenta it goes to that one */
  r = pasar({ args: ["--pasar-facturacion", "--cuenta", OTRA.toLowerCase()], cuentas: [VIEJA, NUEVA, OTRA] });
  assert.equal(r.status, 0, r.out);
  assert.deepEqual(linked(r.calls), ["billing projects link p-firmas --billing-account=" + OTRA]);
});

test("--pasar-facturacion nunca pasa el proyecto a una cuenta cerrada (eso apagaría el servidor)", { skip: !hasBash && "no bash" }, function () {
  const r = pasar({ args: ["--pasar-facturacion", "--cuenta", OTRA], cerradas: [OTRA] });
  assert.equal(r.status, 1, r.out);
  assert.ok(r.out.includes("La cuenta " + OTRA + " no esta abierta"), r.out);
  assert.deepEqual(linked(r.calls), []);
  assert.deepEqual(budgets(r.calls), []);
});

test("--pasar-facturacion: si Google no deja cambiar la cuenta, lo dice y no sigue", { skip: !hasBash && "no bash" }, function () {
  const r = pasar({ args: ["--pasar-facturacion"], falla: true });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Google no dejo cambiar la cuenta de facturacion/);
  assert.ok(r.out.includes("bash crear-servidor.sh --pasar-facturacion --cuenta " + NUEVA), r.out);
  assert.deepEqual(budgets(r.calls), []);
});

test("--pasar-facturacion se puede correr otra vez: no cambia la cuenta ni repite la alerta", { skip: !hasBash && "no bash" }, function () {
  /* the guide's exact line again, and the same with --cuenta */
  for (const args of [["--pasar-facturacion"], ["--pasar-facturacion", "--cuenta", NUEVA]]) {
    const r = pasar({ args, actual: NUEVA, cuentas: [NUEVA], alertas: { [NUEVA]: "Firmas QAgency" } });
    assert.equal(r.status, 0, r.out);
    assert.ok(r.out.includes("El proyecto ya lo paga la cuenta " + NUEVA), r.out);
    assert.deepEqual(linked(r.calls), []);
    assert.deepEqual(budgets(r.calls), []);
  }
});

test("--pasar-facturacion: si Google no muestra la cuenta nueva después de cambiarla, no sigue", { skip: !hasBash && "no bash" }, function () {
  const r = pasar({ args: ["--pasar-facturacion"], noCambia: true });
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, /Google no muestra el proyecto pagado por la cuenta BBBBBB-222222-BBBBBB/);
  assert.deepEqual(budgets(r.calls), []);
});

test("--pasar-facturacion: si la alerta falla después del cambio, dice que ya paga la agencia y cómo terminar", { skip: !hasBash && "no bash" }, function () {
  const r = pasar({ args: ["--pasar-facturacion"], sinAlerta: true });
  assert.equal(r.status, 1, r.out);
  assert.equal(linked(r.calls).length, 1);
  assert.ok(r.out.includes("La cuenta " + NUEVA + " ya paga el proyecto p-firmas y el servidor sigue encendido"), r.out);
  assert.match(r.out, /Corra la misma linea otra vez en unos minutos/);
  assert.ok(!r.out.includes("Listo:"), r.out);
});

test("la alerta de gasto: quien no administra la cuenta de facturación recibe un aviso, y el resto del script sigue", { skip: !hasBash && "no bash" }, function () {
  /* the normal path (IT setting the API key after the move) goes on to the key and the codes */
  const r = pasar({ sinAlerta: true, actual: NUEVA, cola: "alerta_de_gasto || true\necho SIGUE_A_LA_CLAVE" });
  assert.equal(r.status, 0, r.out);
  assert.match(r.out, /No se pudo revisar la alerta de gasto de la cuenta de facturacion BBBBBB-222222-BBBBBB/);
  assert.match(r.out, /SIGUE_A_LA_CLAVE/);
  assert.ok(script.includes("\nalerta_de_gasto || true\n"));
});

/* runs only the alert step, with the project paid by NUEVA */
const alertaSola = (o) => pasar(Object.assign({ actual: NUEVA, cola: "if alerta_de_gasto; then echo ALERTA_OK; else echo ALERTA_FALLO; fi" }, o));

test("la alerta de gasto nunca se duplica: sin poder ver las que hay, no crea otra", { skip: !hasBash && "no bash" }, function () {
  /* the list keeps failing (no permission, or Google not answering): it tries three times, then gives up without creating */
  let r = alertaSola({ listaFalla: 99 });
  assert.match(r.out, /ALERTA_FALLO/);
  assert.equal(r.calls.filter((c) => c.startsWith("billing budgets list")).length, 3);
  assert.equal(r.calls.filter((c) => c.startsWith("sleep")).length, 2);
  assert.deepEqual(budgets(r.calls), []);
  assert.match(r.out, /No se crea otra para no repetirla/);
  /* one failed list, then the existing alert shows up: nothing is created */
  r = alertaSola({ listaFalla: 1, alertas: { [NUEVA]: "Firmas QAgency" } });
  assert.match(r.out, /ALERTA_OK/);
  assert.deepEqual(budgets(r.calls), []);
  /* one failed list, then no alert: it is created once */
  r = alertaSola({ listaFalla: 1 });
  assert.match(r.out, /ALERTA_OK/);
  assert.equal(budgets(r.calls).length, 1);
  /* the list works and has no alert, but creating it fails: it says who can make it */
  r = alertaSola({ alertas: {}, cola: "gcloud() { case \"$1 $2 $3\" in 'billing budgets create') echo DENIED >&2; return 1 ;; 'billing projects describe') echo billingAccounts/" + NUEVA + " ;; esac; }\nif alerta_de_gasto; then echo ALERTA_OK; else echo ALERTA_FALLO; fi" });
  assert.match(r.out, /ALERTA_FALLO/);
  assert.match(r.out, /No se pudo crear la alerta de gasto en la cuenta de facturacion BBBBBB-222222-BBBBBB/);
});

test("--pasar-facturacion va solo (o con --cuenta), y --cuenta es un número de cuenta de facturación", { skip: !hasBash && "no bash" }, function () {
  const parse = script.slice(script.indexOf("NUEVOS=0\n"), script.indexOf("\nDOCUSEAL_VERSION="));
  const run = (args) => spawnSync("bash", ["-c", "set -euo pipefail\n" + parse + 'echo "P=$PASAR C=$CUENTA"', "x"].concat(args), { encoding: "utf8" });
  assert.equal(run([]).stdout.trim(), "P=0 C=");
  assert.equal(run(["--pasar-facturacion"]).stdout.trim(), "P=1 C=");
  assert.equal(run(["--pasar-facturacion", "--cuenta", "bbbbbb-222222-bbbbbb"]).stdout.trim(), "P=1 C=" + NUEVA);
  for (const bad of [["--pasar-facturacion", "--codigos-nuevos"], ["--dominio", "firmas.ejemplo.com", "--pasar-facturacion"], ["--pasar-facturacion", "--sin-dominio"]]) {
    const r = run(bad);
    assert.equal(r.status, 1, String(bad));
    assert.match(r.stdout, /--pasar-facturacion va solo/);
  }
  const sola = run(["--cuenta", NUEVA]);
  assert.equal(sola.status, 1);
  assert.match(sola.stdout, /--cuenta va con --pasar-facturacion/);
  for (const bad of [[], ["123"], ["BBBBBB-222222"], ["BBBBBB-222222-BBBBBB;rm"], ["billingAccounts/" + NUEVA]]) {
    const r = run(["--pasar-facturacion", "--cuenta"].concat(bad));
    assert.equal(r.status, 1, String(bad));
    assert.match(r.stdout, /no parece el numero de una cuenta de facturacion/);
  }
});

test("la alerta de gasto se hace con el mismo paso al crear el servidor y al pasarlo, y el paso va antes de tocar la máquina", function () {
  /* one definition, used by both paths */
  assert.equal(script.split("budgets create").length, 2);
  assert.equal(script.split("&& alerta_de_gasto; }").length, 2);
  assert.equal(script.split("\nalerta_de_gasto || true\n").length, 2);
  /* the hand-over runs right after the project is known, before the billing check and anything else */
  assert.ok(script.indexOf("# --- facturacion ---") > script.indexOf('PROJECT="$(gcloud config get-value project'));
  assert.ok(script.indexOf("# --- fin facturacion ---") < script.indexOf("no tiene la facturacion activa"));
  assert.ok(script.indexOf("# --- fin facturacion ---") < script.indexOf("gcloud compute addresses"));
  assert.ok(!/billing projects unlink/.test(script));
});
