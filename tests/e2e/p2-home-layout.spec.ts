/**
 * Home page layout regressions: things that were visibly off although every element existed.
 */

import { expect, type Locator, test } from "@playwright/test";
import { gotoApp, loadThemeManifest } from "./support/app";

const manifest = loadThemeManifest();

async function box(locator: Locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  if (!b) throw new Error("element has no box");
  return b;
}

test.describe("Home layout", { tag: "@shell" }, () => {
  for (const width of [1440, 390, 320]) {
    test(`does not scroll sideways at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await gotoApp(page, "/");
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
        width
      );
    });
  }

  test("keeps the nav inside the page column at 320px", async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 800 });
    await gotoApp(page, "/");
    const chip = await box(page.locator(".theme-chip"));
    expect(chip.x + chip.width).toBeLessThanOrEqual(320 - 16);
  });

  for (const width of [1920, 1440, 390]) {
    test(`starts the wallpaper strip on the page column at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoApp(page, "/");
      const card = await box(page.locator(".scene-card").first());
      const title = await box(page.locator("#strip-title"));
      expect(Math.abs(card.x - title.x)).toBeLessThanOrEqual(1);
    });
  }

  test("keeps the AA and AAA labels apart on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, "/");
    const aa = await box(page.getByText("AA 4.5", { exact: true }));
    const aaa = await box(page.getByText("AAA 7", { exact: true }));
    expect(aa.x + aa.width).toBeLessThanOrEqual(aaa.x);
  });

  test("leaves the editor's status bar uncovered", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApp(page, "/");
    const status = await box(page.locator(".stage .editor__status"));
    const badge = await box(page.locator(".stage__badge"));
    expect(badge.y).toBeGreaterThanOrEqual(status.y + status.height);
  });

  test("never breaks a palette name inside a word on a phone", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, "/");
    // A word that fits on one line has exactly one client rect.
    const broken = await page.locator(".grid__seed-name").evaluateAll(names =>
      names.flatMap(el => {
        const node = el.firstChild as Text;
        return [...node.data.matchAll(/\S+/g)]
          .filter(m => {
            const range = document.createRange();
            range.setStart(node, m.index);
            range.setEnd(node, m.index + m[0].length);
            return range.getClientRects().length > 1;
          })
          .map(m => m[0]);
      })
    );
    expect(broken).toEqual([]);

    // ...and every name clears the first cell beside it.
    const gaps = await page.locator(".grid__seed").evaluateAll(cells =>
      cells.map(cell => {
        const name = document.createRange();
        name.selectNodeContents(cell.querySelector(".grid__seed-name") as Element);
        const chip = cell.nextElementSibling?.querySelector("button") as Element;
        return chip.getBoundingClientRect().left - name.getBoundingClientRect().right;
      })
    );
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(4);
  });

  test("centres the nav links on the nav bar", async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await gotoApp(page, "/");
    const link = await box(page.locator(".nav-link").first());
    const chip = await box(page.locator(".theme-chip"));
    expect(Math.abs(link.y + link.height / 2 - (chip.y + chip.height / 2))).toBeLessThanOrEqual(1);
  });

  test("spells every harmony mode one way", () => {
    const labels = new Set(Object.values(manifest.themes).map(t => t.harmonyLabel));
    expect([...labels].sort()).toEqual([
      "Analogous",
      "Balanced",
      "Monochromatic",
      "Split-Complementary",
      "Triadic",
    ]);
  });

  test("has a link preview image that is served", async ({ page, request, baseURL }) => {
    await gotoApp(page, "/");
    const url = await page.locator('meta[property="og:image"]').getAttribute("content");
    expect(url).toMatch(/^https:\/\//);
    const file = (url ?? "").split("/").pop();
    const res = await request.get(new URL(file ?? "", baseURL).href);
    expect(res.headers()["content-type"]).toContain("image/png");
  });
});
