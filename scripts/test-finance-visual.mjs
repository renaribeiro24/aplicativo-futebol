import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import assert from "node:assert/strict";
if (!process.env.LOCATION_PLAYWRIGHT_MODULE)
  throw Error("Explicit isolated browser required");
const { chromium } = createRequire(import.meta.url)(
  process.env.LOCATION_PLAYWRIGHT_MODULE,
);
const base = "http://127.0.0.1:3347";
let browser;
const server = spawn(
  process.execPath,
  [
    "node_modules/next/dist/bin/next",
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    "3347",
  ],
  { env: { ...process.env, FINANCE_UI_DEMO: "1" }, stdio: "ignore" },
);
const results = [];
try {
  let ready = false;
  for (let n = 0; n < 120; n++) {
    try {
      if ((await fetch(base + "/dev/finance-preview")).ok) {
        ready = true;
        break;
      }
    } catch {
      /* own server starting */
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(ready);
  browser = await chromium.launch({ headless: true });
  mkdirSync("work/finance-ui", { recursive: true });
  for (const [device, width] of [
    ["desktop", 1440],
    ["mobile", 390],
  ])
    for (const theme of ["light", "dark"]) {
      const scenes = [];
      for (const [name, query] of [
        ["owner", ""],
        ["admin", "?role=admin"],
        ["player", "?role=player"],
        ["empty", "?view=empty"],
        ["preparation", "?view=preparation"],
      ]) {
        const context = await browser.newContext({
          viewport: { width, height: 900 },
          colorScheme: theme,
        });
        const page = await context.newPage();
        let errors = 0;
        let unexpected = 0;
        page.on("pageerror", () => errors++);
        await page.route("**/*", (r) => {
          if (
            r
              .request()
              .url()
              .startsWith(base + "/") &&
            r.request().method() === "GET"
          )
            return r.continue();
          unexpected++;
          return r.abort();
        });
        assert.equal(
          (await page.goto(base + "/dev/finance-preview" + query)).status(),
          200,
        );
        await page
          .getByRole("status")
          .filter({ hasText: "Demonstração sintética" })
          .waitFor();
        if (name !== "empty" && name !== "preparation")
          await page
            .getByText("Data de corte desta competência: 2026-12-10", {
              exact: true,
            })
            .waitFor();
        if (name === "owner") {
          await page
            .getByRole("button", {
              name: "Salvar preço de convidado",
              exact: true,
            })
            .waitFor();
          await page
            .getByLabel("Modalidade", { exact: true })
            .selectOption("guest");
          const list = page.getByRole("list", {
            name: "Obrigações financeiras",
          });
          await list
            .getByText("Convidado sintético", { exact: false })
            .waitFor();
          assert.equal(
            await list.getByText("Jogador sintético", { exact: false }).count(),
            0,
          );
          await page.getByLabel("Modalidade", { exact: true }).selectOption("");
        }
        if (name === "owner" || name === "admin") {
          await page
            .getByRole("heading", { name: "Ciclos e modalidades", exact: true })
            .waitFor();
          await page.getByLabel("Dia de corte", { exact: true }).waitFor();
          await page
            .getByRole("heading", { name: "Receitas Avulsas", exact: true })
            .waitFor();
          await page
            .getByText("Total de Receitas Avulsas do período: R$ 40,00", {
              exact: true,
            })
            .waitFor();
        }
        if (name !== "preparation") {
          const summary = page.getByRole("region", {
            name: "Resumo financeiro",
            exact: true,
          });
          await summary
            .getByRole("heading", {
              name: "Obrigações registradas",
              exact: true,
            })
            .waitFor();
          assert.equal(
            await summary
              .getByRole("heading", {
                name: "Receitas avulsas do período",
                exact: true,
              })
              .count(),
            name === "player" ? 0 : 1,
          );
        }
        if (name === "owner" || name === "admin") {
          await page
            .getByLabel("Competência disponível", { exact: true })
            .waitFor();
          await page
            .getByText("O vencimento original já passou.", { exact: false })
            .waitFor();
          await page
            .getByText(
              "inativado após o corte; elegibilidade histórica preservada",
              { exact: false },
            )
            .waitFor();
          await page
            .getByRole("button", {
              name: "Constituir com vencimento original",
              exact: true,
            })
            .waitFor();
          assert.equal(
            await page
              .getByLabel("Competência disponível", { exact: true })
              .inputValue(),
            "2026-11-01",
          );
        }
        if (name === "admin") {
          assert.equal(
            await page
              .getByRole("button", {
                name: "Salvar preço de convidado",
                exact: true,
              })
              .count(),
            0,
          );
          await page
            .getByRole("heading", {
              name: "Constituir obrigações",
              exact: true,
            })
            .waitFor();
        }
        if (name === "player") {
          await page
            .getByRole("heading", { name: "Meu financeiro", exact: true })
            .waitFor();
          assert.equal(await page.locator("form").count(), 0);
          assert.equal(
            await page
              .getByRole("heading", { name: "Receitas Avulsas", exact: true })
              .count(),
            0,
          );
          assert.equal(
            await page.getByText("Gestor sintético", { exact: false }).count(),
            0,
          );
          assert.equal(
            await page
              .getByText("Convidado sintético", { exact: false })
              .count(),
            0,
          );
          assert.equal(
            await page
              .getByRole("heading", {
                name: "Auditoria financeira recente",
                exact: true,
              })
              .count(),
            0,
          );
        }
        if (name === "empty")
          await page
            .getByText("Nenhuma obrigação para os filtros selecionados.", {
              exact: true,
            })
            .waitFor();
        if (name === "preparation")
          await page
            .getByRole("heading", {
              name: "Financeiro em preparação",
              exact: true,
            })
            .waitFor();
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
        assert.equal(errors, 0);
        assert.equal(unexpected, 0);
        assert.equal(
          await page
            .getByText("11111111-1111-4111-8111-111111111111", { exact: true })
            .count(),
          0,
        );
        await page.screenshot({
          path: "work/finance-ui/" + device + "-" + theme + "-" + name + ".png",
          fullPage: true,
        });
        scenes.push({
          name,
          result: "PASS",
          persistence: "disabled_synthetic_demo",
        });
        await context.close();
      }
      results.push({ device, theme, scenes, result: "PASS" });
    }
  writeFileSync(
    "work/finance-ui/report.json",
    JSON.stringify(
      {
        commit: process.env.GITHUB_SHA,
        scope: "isolated_synthetic_not_auth_persistence",
        results,
      },
      null,
      2,
    ),
  );
  console.log(
    "FINANCE_UI " +
      JSON.stringify({
        matricesPassed: results.length,
        scenariosPassed: results.reduce((n, x) => n + x.scenes.length, 0),
        failed: 0,
      }),
  );
} finally {
  await browser?.close();
  server.kill("SIGTERM");
}
