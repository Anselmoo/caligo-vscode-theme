/** Terminal themes on the site: exported from the panel, and served for curl. */

import { expect, test } from "@playwright/test";
import { gotoApp, loadThemeManifest } from "./support/app";

const manifest = loadThemeManifest();

test.describe("Terminal themes", { tag: "@shell" }, () => {
  test("every theme is served for every shell", async ({ request, baseURL }) => {
    for (const key of Object.keys(manifest.themes)) {
      for (const shell of ["bash", "zsh", "fish"]) {
        const res = await request.get(new URL(`shell/${key}.${shell}`, baseURL).href);
        expect(await res.text(), `${key}.${shell}`).toMatch(/^# Caligo — /);
      }
    }
  });

  test("the export panel shows the very file its install command fetches", async ({
    page,
    request,
    baseURL,
  }) => {
    await gotoApp(page, "/#/themes");
    await page.getByLabel("Format").selectOption("shell-zsh");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator('[data-export-action="download"]').click(),
    ]);
    expect(download.suggestedFilename()).toBe("caligo.zsh");
    const stream = await download.createReadStream();
    let exported = "";
    for await (const chunk of stream) exported += chunk;
    const name = /shell\/(Caligo-\w+\.zsh)/.exec(exported)?.[1] ?? "";
    const served = await request.get(new URL(`shell/${name}`, baseURL).href);
    expect(exported).toBe(await served.text());
  });
});
