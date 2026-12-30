# Quote presentation generator

Objective: a coded (not AI-generated) "Cotizar" view where agents fill a form and get the approved 2-page letter quote, ready to print to PDF, plus the client email.
Branch: `claude/quote-generator-668f42`. Delivery: parent session opens the PR, releases and merges. Runner: `npm test` (node --test).

## Specs

- S1. Match the approved example (`quote.html` / its PDF): Outfit font, colors `--oscuro #071B4D`, `--marca #0F4FBF`, `--brillo #2A8BF2`, `--suave #EDF4FF`, `--oro #C9A03A`, `--oro-claro #F3DC8B`, gold rules, hero gradient, page-fit `ajustar()` and print CSS. Modules: header, hero with price and savings, "how it works" duo, cost comparison bars, 1 to 3 option cards with the preferred one highlighted, 3 reasons, 4-item "good to know", contact band with legal text.
- S2. Data model plus pure render functions with no DOM, testable in node. Modules are swappable and dropped when they don't apply ("Si un módulo no aplica, se quita. No se rellena."). Product definitions (rows, warnings, icons, labels per product) live in config, so adding a product is data, not code. Combinations (Short Term + HPG, dental + vision) and 1 to 3 options with exactly one preferred.
- S3. Calculations from the skill: "Total mensual = primas + cargos mensuales obligatorios (membresías incluidas)." "Cada dos semanas: costo × 26 ÷ 12. Quincenal, dos veces al mes: costo × 2." "Diferencia mensual = alternativa − opción preferida." "Parte máxima = deducible + coaseguro máximo, solo gastos cubiertos en la red." "Ancho de barra = costo ÷ costo mayor × 80%. Siempre desde cero." "Los cargos únicos van aparte, nunca sumados al total mensual."
- S4. Per-product suggested rows and mandatory warnings from the skill table; compliance: "No llamar "equivalentes" a coberturas distintas", "Decir "gastos cubiertos en la red"", "Pedir que no se cancele la cobertura actual antes de la aprobación escrita", "Medicare tiene reglas propias de publicidad. No enviar material sin revisión de cumplimiento".
- S5. UI for agents: pick products and plans, enter premiums, fees and benefit rows, current alternatives, reasons and warnings. Preview the 2 pages and export to PDF (route: print CSS, chosen over hand-written PDF).
- S6. Client email from the same data, prices matching the presentation. Outline: subject with the preferred price; greeting and need; preferred option total and what each plan does; limitations and when another alternative fits; attachments; next step and phone.
- S7. Real Q Agency logo when the repo has one (repo shield `assets/mark.svg` + example wordmark).
- S8. Tests: calculations incl. skill numbers (247.49, 382.98, 470.80; 209.02 and 417.02 vs 592 and 800; 3,000 + 3 × 4,000 = 15,000; $400 biweekly = $866.67), module selection per product, one preferred option, prices consistent between pages and email.
- S9. No real client data in code, tests, fixtures or commits; app copy in Spanish.

## Tasks

- T1 (S2-S4, S6, S8): `js/quote.js` model, calculations, HTML and email + product config + tests. Route: inline.
- T2 (S1, S5, S7): `css/quote.css`, Outfit font, `js/quoteview.js` UI, view wiring, print, build/sw. Route: inline.
- T3 (S5): browser verification with invented data. Route: inline.

## Log

- L1 (2026-12-30): Task from parent session: build a quote presentation generator as a coded feature; match the approved example; data model + pure render; UI; email; real logo; tests; verify in browser; commit; tell the parent it's ready.
- L2: Plan approved by the user (print CSS route, Outfit vendored from fontsource, OFL-1.1).
