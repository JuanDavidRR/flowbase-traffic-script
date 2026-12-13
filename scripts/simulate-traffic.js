// scripts/simulate-traffic.js
//
// Simulates varied visitor sessions on the Flowbase landing page to generate
// realistic GA4/GTM event data. Each run picks one of several "visitor
// profiles" at random, each with a different depth of engagement — from
// bouncing off the hero to completing the demo form.

const { chromium, devices } = require("playwright");

const SITE_URL = "https://flowbase-psi.vercel.app/";

// How many sessions to simulate per invocation of this script.
const SESSIONS_PER_RUN = 15;

// Share of sessions that use a mobile device profile.
const MOBILE_SHARE = 0.4;

// Share of sessions that arrive with UTM params. The rest land as "direct".
const UTM_SHARE = 0.85;

// For profiles that go for the demo form (converter, formAbandoner), share of
// sessions that land with the #demo-request anchor in the URL.
const DEMO_HASH_SHARE = 0.5;

// For the same form profiles, share of sessions that explore the page before
// reaching the form, so FAQ and billing events also show up among leads.
const FAQ_BEFORE_FORM_SHARE = 0.35;
const BILLING_BEFORE_FORM_SHARE = 0.25;

const FIRST_NAMES = ["Ada", "Grace", "Alan", "Katherine", "Linus", "Margaret", "Tim", "Radia"];
const LAST_NAMES = ["Lovelace", "Hopper", "Turing", "Johnson", "Torvalds", "Hamilton", "Cook", "Perlman"];
const COMPANY_NAMES = ["Northpeak", "Lumen & Co", "Orbital Studio", "Fernway", "Kastle", "Bluewire", "Meridian Labs", "Driftwood Media"];

// Realistic source/medium pairs with the campaigns that make sense for each.
// Edit freely to match the exercises you're running.
const UTM_COMBOS = [
  { source: "google", medium: "cpc", campaigns: ["fall_launch", "brand_search", "retargeting_q4"] },
  { source: "bing", medium: "cpc", campaigns: ["fall_launch", "brand_search"] },
  { source: "linkedin", medium: "paid_social", campaigns: ["fall_launch", "abm_enterprise"] },
  { source: "facebook", medium: "paid_social", campaigns: ["retargeting_q4", "webinar_promo"] },
  { source: "newsletter", medium: "email", campaigns: ["october_digest", "product_update"] },
  { source: "twitter", medium: "social", campaigns: ["founder_thread", "fall_launch"] },
  { source: "producthunt", medium: "referral", campaigns: ["launch_day"] },
];

const DESKTOP_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

const MOBILE_PROFILES = [devices["iPhone 13"], devices["Pixel 7"]];

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

function randomInt(min, max) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

// "Bluewire" -> "bluewire", "Lumen & Co" -> "lumenco", "Meridian Labs" -> "meridianlabs"
function companyToDomain(companyName) {
  return `${companyName.toLowerCase().replace(/[^a-z0-9]/g, "")}.com`;
}

// Work-style email: the domain always comes from the company name, never a
// personal provider (gmail, outlook, yahoo...).
// e.g. company "Bluewire" -> alan.hamilton283@bluewire.com
function randomEmail(firstName, lastName, companyName) {
  return `${firstName.toLowerCase()}.${lastName.toLowerCase()}${randomInt(1, 999)}@${companyToDomain(companyName)}`;
}

// Builds the landing URL with (usually) random UTM params, e.g.
// https://flowbase-psi.vercel.app/?utm_source=google&utm_medium=cpc&utm_campaign=fall_launch#demo-request
function buildLandingUrl({ withDemoHash = false } = {}) {
  const url = new URL(SITE_URL);
  let utm = null;

  if (Math.random() < UTM_SHARE) {
    const combo = pick(UTM_COMBOS);
    utm = { source: combo.source, medium: combo.medium, campaign: pick(combo.campaigns) };
    url.searchParams.set("utm_source", utm.source);
    url.searchParams.set("utm_medium", utm.medium);
    url.searchParams.set("utm_campaign", utm.campaign);
  }

  if (withDemoHash && Math.random() < DEMO_HASH_SHARE) {
    url.hash = "demo-request";
  }

  return { href: url.toString(), utm };
}

// Small human-like pause between actions, so events don't fire in an
// unnaturally tight burst.
async function humanPause(min = 400, max = 1800) {
  await new Promise((resolve) => setTimeout(resolve, randomInt(min, max)));
}

async function scrollDown(page, amount = 600) {
  await page.mouse.wheel(0, amount);
  await humanPause(300, 900);
}

// Clicks the primary hero CTA. Waits for it to be visible first so we don't
// click before React hydrates (which would skip the dataLayer push).
async function clickPrimaryCta(page) {
  const primaryCta = page.locator('[data-event="cta_click"][data-cta-type="primary"]').first();
  try {
    await primaryCta.waitFor({ state: "visible", timeout: 5000 });
  } catch {
    return false;
  }
  await primaryCta.click();
  await humanPause();
  return true;
}

// ---- Visitor profiles -------------------------------------------------

// Just lands on the hero, maybe scrolls a bit, leaves. No conversion events.
async function bouncer(page) {
  await humanPause(500, 1500);
  await scrollDown(page, randomInt(200, 500));
  await humanPause();
}

// Scrolls through the page, opens a couple of FAQ questions, leaves without
// converting. Good for faq_open volume.
async function curiousReader(page) {
  await scrollDown(page, 400);
  await humanPause();

  const faqTriggers = await page.locator('[data-event="feature_expand"], [data-event="faq_open"]').all();
  if (faqTriggers.length > 0) {
    const toOpen = faqTriggers.sort(() => 0.5 - Math.random()).slice(0, randomInt(1, 3));
    for (const trigger of toOpen) {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await humanPause();
    }
  }

  await scrollDown(page, 300);
}

// Optional FAQ and billing toggle interactions for the form profiles.
async function maybeExploreBeforeForm(page) {
  if (Math.random() < FAQ_BEFORE_FORM_SHARE) {
    const faqTriggers = await page.locator('[data-event="feature_expand"]').all();
    const toOpen = faqTriggers.sort(() => 0.5 - Math.random()).slice(0, randomInt(1, 2));
    for (const trigger of toOpen) {
      await trigger.scrollIntoViewIfNeeded();
      await trigger.click();
      await humanPause();
    }
  }

  if (Math.random() < BILLING_BEFORE_FORM_SHARE) {
    const annualToggle = page.locator('[data-event="toggle_billing"][data-billing-period="annual"]').first();
    if (await annualToggle.count()) {
      await annualToggle.click();
      await humanPause();
    }
  }
}

// Clicks the secondary CTA ("Pricing") from the hero, looks at plans,
// toggles billing, but doesn't select one.
async function pricingBrowser(page) {
  const secondaryCta = page.locator('[data-event="cta_click"][data-cta-type="secondary"]').first();
  if (await secondaryCta.count()) {
    await secondaryCta.click();
    await humanPause();
  } else {
    await scrollDown(page, 900);
  }

  const annualToggle = page.locator('[data-event="toggle_billing"][data-billing-period="annual"]').first();
  if (await annualToggle.count()) {
    await annualToggle.click();
    await humanPause();
  }

  const monthlyToggle = page.locator('[data-event="toggle_billing"][data-billing-period="monthly"]').first();
  if (Math.random() > 0.5 && (await monthlyToggle.count())) {
    await monthlyToggle.click();
    await humanPause();
  }
}

// Hero CTA -> (maybe) leaves -> (maybe) selects a plan -> fills the demo form
// -> (maybe) submits. Drop-off at each step so the funnel has a real shape.
async function converter(page) {
  await clickPrimaryCta(page);

  // 35% leaves right after the click, without touching the form
  if (Math.random() < 0.35) return;

  await scrollDown(page, 700);
  await maybeExploreBeforeForm(page);

  const planButtons = await page.locator('[data-event="select_plan"]').all();
  if (planButtons.length > 0 && Math.random() < 0.5) {
    const chosenPlan = pick(planButtons);
    await chosenPlan.scrollIntoViewIfNeeded();
    await chosenPlan.click();
    await humanPause();
  }

  // Of those who start the form, 45% abandon before submitting
  await fillAndMaybeSubmitDemoForm(page, { submit: Math.random() > 0.45 });
}

// Starts the demo form (triggers form_start) but abandons without
// submitting. Half of them arrive through the primary CTA so the drop-off
// also shows up in the CTA funnel.
async function formAbandoner(page) {
  if (Math.random() < 0.5) {
    await clickPrimaryCta(page);
  }
  await scrollDown(page, 1200);
  await maybeExploreBeforeForm(page);
  await fillAndMaybeSubmitDemoForm(page, { submit: false });
}

async function fillAndMaybeSubmitDemoForm(page, { submit }) {
  // The form uses React's useId(), so real DOM ids are dynamic
  // (e.g. ":r0:-name") — select by the stable `name` attribute instead.
  // The newsletter form also has an input[name="email"], so we scope every
  // field to the <form> that owns the "name" input (unique to this form).
  const nameInput = page.locator('input[name="name"]').first();
  if (!(await nameInput.count())) return;

  const demoForm = page.locator("form").filter({ has: nameInput });

  const firstName = pick(FIRST_NAMES);
  const lastName = pick(LAST_NAMES);
  // Picked up front so the email domain matches the company typed below.
  const companyName = pick(COMPANY_NAMES);

  // Slower, more human typing pace inside the form
  const formPause = () => humanPause(1500, 6000);

  await nameInput.scrollIntoViewIfNeeded();
  await nameInput.click(); // bubbles up via onFocusCapture on the <form> -> form_start
  await nameInput.fill(`${firstName} ${lastName}`);
  await formPause();

  const emailInput = demoForm.locator('input[name="email"]').first();
  if (await emailInput.count()) {
    await emailInput.fill(randomEmail(firstName, lastName, companyName));
    await formPause();
  }

  const companyInput = demoForm.locator('input[name="company"]').first();
  if (await companyInput.count()) {
    await companyInput.fill(companyName);
    await formPause();
  }

  // Company size is a shadcn/Radix Select: a <button> trigger (its id ends
  // in "-company-size") that opens a listbox with role="option" items, not
  // a native <select>. We pick whichever option happens to be visible
  // rather than matching specific text, since the real labels come from
  // @/data/site and may not match exactly.
  const companySizeTrigger = demoForm.locator('[id$="-company-size"]').first();
  if (await companySizeTrigger.count()) {
    await companySizeTrigger.click();
    await humanPause(200, 500);
    const options = await page.getByRole("option").all();
    if (options.length > 0) {
      await pick(options).click();
    } else {
      await page.keyboard.press("Escape");
    }
    await formPause();
  }

  if (!submit) return;

  const submitButton = demoForm.getByRole("button", { name: "Request a demo" });
  if (await submitButton.count()) {
    await submitButton.click();
    await humanPause();
  }
}

// Visits, scrolls to the footer, submits the newsletter form only.
// Its email input also uses name="email" (same as the demo request form),
// so we scope every selector inside <footer> to avoid matching the wrong
// form on the page.
async function newsletterSignup(page) {
  await scrollDown(page, 2000);
  await humanPause();

  const newsletterEmail = page.locator('footer input[name="email"]').first();
  if (await newsletterEmail.count()) {
    await newsletterEmail.scrollIntoViewIfNeeded();
    await newsletterEmail.click(); // triggers newsletter_start via focus
    // No company field here, so just use a random company for the domain.
    await newsletterEmail.fill(randomEmail(pick(FIRST_NAMES), pick(LAST_NAMES), pick(COMPANY_NAMES)));
    await humanPause();

    const submitButton = page.getByRole("button", { name: "Subscribe" });
    if (await submitButton.count()) {
      await submitButton.click();
      await humanPause();
    }
  }
}

// `demoHash: true` means this profile may land with #demo-request in the URL.
const PROFILES = [
  { name: "bouncer", weight: 3, run: bouncer },
  { name: "curiousReader", weight: 3, run: curiousReader },
  { name: "pricingBrowser", weight: 2, run: pricingBrowser },
  { name: "converter", weight: 2, run: converter, demoHash: true },
  { name: "formAbandoner", weight: 2, run: formAbandoner, demoHash: true },
  { name: "newsletterSignup", weight: 1, run: newsletterSignup },
];

function pickWeightedProfile() {
  const totalWeight = PROFILES.reduce((sum, p) => sum + p.weight, 0);
  let roll = Math.random() * totalWeight;
  for (const profile of PROFILES) {
    if (roll < profile.weight) return profile;
    roll -= profile.weight;
  }
  return PROFILES[0];
}

function buildContextOptions() {
  if (Math.random() < MOBILE_SHARE) {
    // Device descriptors carry `defaultBrowserType`, which newContext()
    // doesn't accept — strip it and keep viewport, UA, touch, scale, etc.
    const { defaultBrowserType, ...mobile } = pick(MOBILE_PROFILES);
    return { options: { ...mobile }, label: "mobile" };
  }

  return {
    options: {
      viewport: { width: randomInt(1280, 1920), height: randomInt(800, 1080) },
      // GA4 filters known bot signatures, and Chromium's default headless UA
      // includes "HeadlessChrome" — swap it for a normal desktop Chrome UA so
      // sessions aren't silently dropped before they ever reach GTM/GA4.
      userAgent: DESKTOP_UA,
    },
    label: "desktop",
  };
}

async function runSession(browser, index) {
  const profile = pickWeightedProfile();
  const { options, label } = buildContextOptions();
  const { href: landingUrl, utm } = buildLandingUrl({ withDemoHash: Boolean(profile.demoHash) });
  const context = await browser.newContext(options);
  const page = await context.newPage();

  const sessionTag = `[session ${index + 1}]`;

  // Ground truth: log every request that actually hits GA4's collect
  // endpoint. If these never appear, the problem is on the page/script
  // side (GTM/dataLayer never fired a real network request). If they DO
  // appear but you still see nothing in GA4, the problem is on the GA4
  // property/reporting side, not the traffic simulation.
  page.on("request", (req) => {
    const url = req.url();
    if (url.includes("/g/collect") || url.includes("/collect?")) {
      const en = new URL(url).searchParams.get("en");
      console.log(`${sessionTag} [GA4] ${en ?? "(sin evento)"}`);
    }
  });

  // Surface any JS error or console output from the page itself — a silent
  // JS error in the tracking script would explain events never reaching
  // the dataLayer in the first place.
  page.on("console", (msg) => {
    if (msg.type() === "error") console.log(`${sessionTag} [console.error] ${msg.text()}`);
  });
  page.on("pageerror", (err) => {
    console.log(`${sessionTag} [pageerror] ${err.message}`);
  });

  console.log(`${sessionTag} profile: ${profile.name} (${label})`);
  console.log(
    `${sessionTag} utm: ${utm ? `${utm.source} / ${utm.medium} / ${utm.campaign}` : "(direct, sin utm)"} -> ${landingUrl}`
  );

  try {
    await page.goto(landingUrl, { waitUntil: "domcontentloaded" });
    // Give React/GTM time to hydrate before interacting, so click handlers
    // exist and dataLayer pushes actually fire. Don't fail if the network
    // never fully idles (GTM keeps connections open sometimes).
    await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
    await humanPause(800, 1600);
    await profile.run(page);
  } catch (err) {
    console.error(`${sessionTag} error during "${profile.name}":`, err.message);
  } finally {
    await context.close();
  }
}

async function main() {
  // Both locally and in CI, we now launch a real, installed Chrome in
  // *headed* mode — never Playwright's bundled headless Chromium/headless
  // shell. That headless build's User-Agent and browser fingerprint get
  // filtered out by GA4's bot detection, which is why earlier runs never
  // showed up in Analytics even though the script "succeeded".
  //
  // Locally this opens a real visible window. In CI (no physical display),
  // the workflow runs this script under `xvfb-run`, which provides a fake
  // virtual display so a headed Chrome can still launch on a headless
  // Linux runner.
  const browser = await chromium.launch({
    headless: false,
    channel: "chrome",
    slowMo: process.env.GITHUB_ACTIONS ? 0 : 150, // only slow down for local watching
  });

  for (let i = 0; i < SESSIONS_PER_RUN; i++) {
    await runSession(browser, i);
    // Small gap between sessions so events don't all timestamp identically.
    await humanPause(500, 1200);
  }

  await browser.close();
  console.log("Done.");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});