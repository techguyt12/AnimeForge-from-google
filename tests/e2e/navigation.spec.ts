import { expect, test } from "@playwright/test";

test("Home separates project setup, storyboard planning and the drawing studio", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/");
  await expect(page.locator("#animeforgeNavigation")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Bring your ideas to life." })).toBeVisible();
  await expect(page.locator(".app")).toBeHidden();

  await page.locator('#animeforgeNavigation [data-route="project"]').first().click();
  await expect(page.getByRole("heading", { name: "Create a project" })).toBeVisible();
  await expect(page.locator("[data-workspace-choice='drawing']")).toBeVisible();
  await expect(page.locator("[data-workspace-choice='animation']")).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-workspace-choice='rigging']").click();
  await expect(page.locator("[data-workspace-choice='rigging']")).toHaveAttribute("aria-pressed", "true");
  await page.locator("[data-workspace-choice='animation']").click();
  await page.locator('#animeforgeNavigation [data-action="new-wizard"]').click();
  await expect(page.locator("#newProjectWizardModal.open")).toBeVisible();
  await page.locator("#newProjectWizardModal").getByRole("button", { name: "Cancel" }).click();
  await expect(page.getByRole("heading", { name: "Create a project" })).toBeVisible();

  const sceneIdea = "A small robot discovers a glowing flower and carefully protects it from the rain.";
  await page.locator('#animeforgeNavigation [data-route="story"]').first().click();
  await expect(page.getByRole("heading", { name: "Story & Storyboard" })).toBeVisible();
  await page.locator("#afStoryPrompt").fill(sceneIdea);
  await page.locator('#animeforgeNavigation [data-action="open-ai-director"]').click();
  await expect(page.locator("#aiDirectorModal.open")).toBeVisible();
  await expect(page.locator('#aiDirectorModal textarea[aria-label="Animation prompt"]')).toHaveValue(sceneIdea);

  expect(pageErrors).toEqual([]);
});


test("Project setup applies the selected workspace before entering Studio", async ({ page }) => {
  await page.goto("/");
  await page.locator('#animeforgeNavigation [data-route="project"]').first().click();

  await page.locator("[data-workspace-choice='rigging']").click();
  await expect(page.locator("[data-workspace-choice='rigging']")).toHaveAttribute("aria-pressed", "true");
  await page.locator('#animeforgeNavigation [data-action="new-wizard"]').click();
  await expect(page.locator("#newProjectWizardModal.open")).toBeVisible();

  await page.locator("#newProjectWizardModal").getByRole("button", { name: "Create Scene" }).click();
  await expect(page.locator("body")).toHaveClass(/af-nav-studio/);
  await expect(page.locator("#workspaceSelect")).toHaveValue("rigging");
  await expect(page.locator("#stageCanvas")).toBeVisible();
});

test("Studio can return to Home and resume without reloading the project", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Bring your ideas to life." })).toBeVisible();

  await page.locator(".af-nav-continue-card [data-action='continue']").click();
  await expect(page.locator("body")).toHaveClass(/af-nav-studio/);
  await expect(page.locator(".app")).toBeVisible();
  await expect(page.locator("#stageCanvas")).toBeVisible();
  await expect(page.locator("#afStudioHomeBtn")).toBeVisible();

  await page.locator("#afStudioHomeBtn").click();
  await expect(page.locator("body")).toHaveClass(/af-nav-home/);
  await expect(page.locator("#animeforgeNavigation")).toBeVisible();
  await expect(page.locator(".app")).toBeHidden();
  await expect(page.locator("#afCurrentProjectName")).toContainText("Untitled animation");
});

test("Home, project setup and story planning fit a phone viewport", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Bring your ideas to life." })).toBeVisible();

  const homeOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(homeOverflow).toBe(false);

  await page.locator('#animeforgeNavigation [data-route="project"]').first().click();
  await expect(page.getByRole("heading", { name: "Create a project" })).toBeVisible();
  const projectOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(projectOverflow).toBe(false);

  await page.locator('#animeforgeNavigation [data-route="story"]').first().click();
  await expect(page.locator("#afStoryPrompt")).toBeVisible();
  const storyOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(storyOverflow).toBe(false);
});

test("Home recent projects are populated from the local Project Library", async ({ page }) => {
  await page.goto("/?autostart=1");
  await page.locator("#fileMenuBtn").click();
  await page.locator("#sampleProjectBtn").click();
  await expect(page.locator("#currentFrameLabel")).toHaveText("1 / 8");

  await page.locator("#fileMenuBtn").click();
  await page.locator("#libraryBtn").click();
  await expect(page.locator("#libraryModal.open")).toBeVisible();
  await page.locator("#libraryModal").getByRole("button", { name: "Save Current Project" }).click();
  await expect(page.locator("#libraryModal")).toContainText("Bouncing ball · editable sample");
  await page.locator("#libraryModal .af-dialog-head button").click();

  await page.locator("#afStudioHomeBtn").click();
  const recentCard = page.locator("#afRecentProjects .af-nav-recent-card").filter({
    hasText: "Bouncing ball · editable sample",
  });
  await expect(recentCard).toBeVisible();
  await expect(recentCard.getByRole("button", { name: "Open" })).toBeVisible();
});

test("Story & Storyboard starter templates populate the brief and fit folded Galaxy Fold cover width", async ({ page }) => {
  await page.setViewportSize({ width: 344, height: 882 });
  await page.goto("/");

  const homeOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(homeOverflow).toBe(false);

  await page.locator('#animeforgeNavigation .af-nav-links [data-route="story"]').click();
  await expect(page.getByRole("heading", { name: "Story & Storyboard" })).toBeVisible();

  const storyOverflow = await page.evaluate(() =>
    document.documentElement.scrollWidth > document.documentElement.clientWidth
  );
  expect(storyOverflow).toBe(false);

  const starterBtn = page.locator(".af-nav-story-starters [data-starter='action-leap']");
  await expect(starterBtn).toBeVisible();
  await starterBtn.click();
  await expect(page.locator("#afStoryPrompt")).not.toHaveValue("");

  await page.locator('#animeforgeNavigation [data-action="open-ai-director"]').click();
  await expect(page.locator("#aiDirectorModal.open")).toBeVisible();
  await expect(page.locator('#aiDirectorModal textarea[aria-label="Animation prompt"]')).toHaveValue(/mossy boulder/);
});

