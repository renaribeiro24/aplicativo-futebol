import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
if (!process.env.LOCATION_PLAYWRIGHT_MODULE)
  throw Error("Explicit isolated browser required");
const { chromium } = createRequire(import.meta.url)(
  process.env.LOCATION_PLAYWRIGHT_MODULE,
);
const base = "http://127.0.0.1:3346";
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3346",
  ],
  { env: { ...process.env, SPORT_UI_DEMO: "1" }, stdio: "ignore" },
);
let browser;
const results = [];
try {
  let ready = false;
  for (let n = 0; n < 120; n++) {
    try {
      if ((await fetch(base + "/dev/sports-preview")).ok) {
        ready = true;
        break;
      }
    } catch {
      /* own server starting */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(ready, "Isolated sport demo must respond");
  browser = await chromium.launch({ headless: true });
  mkdirSync("work/sports-ui", { recursive: true });
  for (const [device, width] of [
    ["desktop", 1440],
    ["mobile", 390],
  ])
    for (const theme of ["light", "dark"]) {
      const scenarios = [];
      for (const [name, query] of [
        ["scheduled", ""],
        ["completed", "?state=completed"],
        ["history", "?view=history"],
        ["player", "?role=player"],
        ["inbox", "?view=inbox"],
      ]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        const page = await context.newPage();
        let errors = 0;
        const unexpected = [];
        page.on("pageerror", () => errors++);
        await page.route("**/*", (r) => {
          const q = r.request();
          if (q.url().startsWith(base + "/") && q.method() === "GET")
            return r.continue();
          const url = new URL(q.url());
          unexpected.push({
            method: q.method(),
            type: q.resourceType(),
            origin: url.origin === base ? "same_origin" : "external",
            path:
              url.origin === base
                ? url.pathname
                    .replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gi, ":id")
                    .slice(0, 160)
                : "[redacted]",
          });
          return r.abort();
        });
        assert.equal(
          (await page.goto(base + "/dev/sports-preview" + query)).status(),
          200,
        );
        await page
          .getByRole("status")
          .filter({ hasText: "Demonstração sintética" })
          .waitFor();
        if (name === "scheduled") {
          await page
            .getByRole("heading", {
              name: "Cadastro rápido, sem conta",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", {
              name: "Registrar convite no aplicativo",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", {
              name: "Restaurar participação com auditoria",
              exact: true,
            })
            .waitFor();
        }
        if (name === "completed") {
          await page
            .getByRole("heading", {
              name: "Registrar gols e assistências",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", {
              name: "Salvar correção auditada",
              exact: true,
            })
            .waitFor();
          await page
            .getByText("Ver trilha de correções", { exact: true })
            .click();
          await page
            .getByText(/responsável: Gestor sintético/)
            .first()
            .waitFor();
        }
        if (name === "history") {
          await page
            .getByRole("heading", {
              name: "Histórico de convidados",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", {
              name: "Confirmar associação administrativa",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", {
              name: "Encerrar associação equivocada",
              exact: true,
            })
            .waitFor();
        }
        if (name === "player") {
          assert.equal(
            await page
              .getByRole("heading", {
                name: "Convidados somente para esta partida",
                exact: true,
              })
              .count(),
            0,
          );
          assert.equal(
            await page
              .getByRole("heading", {
                name: "Convites desta partida",
                exact: true,
              })
              .count(),
            0,
          );
          assert.equal(
            await page
              .getByRole("button", {
                name: "Cancelar participação",
                exact: true,
              })
              .count(),
            0,
          );
        }
        if (name === "inbox") {
          await page
            .getByRole("heading", {
              name: "Minhas participações ocasionais",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", {
              name: "Aceitar participação nesta partida",
              exact: true,
            })
            .waitFor();
          await page
            .getByRole("button", { name: "Recusar convite", exact: true })
            .waitFor();
        }
        assert.equal(
          await page.locator("button[type=submit]:enabled").count(),
          0,
        );
        assert.equal(
          await page.evaluate(
            () => document.documentElement.scrollWidth > innerWidth + 1,
          ),
          false,
        );
        assert.equal(
          await page
            .getByText("11111111-1111-4111-8111-111111111111", { exact: true })
            .count(),
          0,
        );
        await page.screenshot({
          path: "work/sports-ui/" + device + "-" + theme + "-" + name + ".png",
          fullPage: true,
        });
        assert.equal(errors, 0);
        assert.equal(
          unexpected.length,
          0,
          JSON.stringify({
            device,
            width,
            theme,
            scene: name,
            requests: unexpected,
          }),
        );
        scenarios.push({
          name,
          result: "PASS",
          errors,
          unexpectedRequests: 0,
          persistence: "disabled_synthetic_demo",
        });
        await context.close();
      }
      results.push({ device, theme, result: "PASS", scenarios });
    }
  writeFileSync(
    "work/sports-ui/report.json",
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA,
        scope: "isolated_synthetic_not_authenticated_persistence",
        results,
      },
      null,
      2,
    ),
  );
  console.log(
    "SPORT_UI " +
      JSON.stringify({
        matricesPassed: results.length,
        scenariosPassed: results.reduce((n, r) => n + r.scenarios.length, 0),
        failed: 0,
      }),
  );
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
