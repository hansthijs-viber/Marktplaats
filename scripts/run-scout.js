const fs = require("node:fs/promises");
const path = require("node:path");
const { chromium } = require("playwright");

const CONFIG_PATH = path.join(process.cwd(), "config", "scout.config.json");
const OUTPUT_DIR = path.join(process.cwd(), "output");
const OUTPUT_PATH = path.join(OUTPUT_DIR, "latest-results.json");

function normalizeText(value) {
  return (value || "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function parsePrice(value) {
  if (!value) return null;
  const number = value.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
  const parsed = Number.parseFloat(number);
  return Number.isFinite(parsed) ? parsed : null;
}

function buildSearchUrl(baseUrl, categoryPath, query, maxPriceEur) {
  const url = new URL(categoryPath.replace(/^\//, ""), `${baseUrl}/`);
  url.pathname = `${url.pathname.replace(/\/$/, "")}/q/${encodeURIComponent(query)}/`;
  if (maxPriceEur) {
    url.searchParams.set("priceTo", String(maxPriceEur));
  }
  return url.toString();
}

function scoreListing(listing, profile) {
  const text = normalizeText([listing.title, listing.description, listing.location].join(" "));
  let score = 35;
  const reasons = [];

  const serviceMatches = (profile.serviceTerms || []).filter((term) => text.includes(term));
  if (profile.excludeIfService && serviceMatches.length > 0) {
    return {
      ...listing,
      score: 0,
      reasons: [`Uitgesloten: service-signaal (${serviceMatches.slice(0, 2).join(", ")}).`]
    };
  }

  const partMatches = (profile.partTerms || []).filter((term) => text.includes(term));
  if (profile.excludeIfPart && partMatches.length > 0) {
    return {
      ...listing,
      score: 0,
      reasons: [`Uitgesloten: onderdeel-signaal (${partMatches.slice(0, 2).join(", ")}).`]
    };
  }

  if (profile.requireT5 && !text.includes("t5")) {
    return {
      ...listing,
      score: 0,
      reasons: ["Uitgesloten: geen expliciete T5-verwijzing."]
    };
  }

  const negativeCompatibilityMatches = (profile.negativeCompatibilityTerms || []).filter((term) => text.includes(term));
  if (negativeCompatibilityMatches.length > 0) {
    return {
      ...listing,
      score: 0,
      reasons: [`Uitgesloten: negatieve T5-compatibiliteit (${negativeCompatibilityMatches.slice(0, 2).join(", ")}).`]
    };
  }

  const mustNotContainMatches = (profile.mustNotContain || []).filter((term) => text.includes(term));
  if (mustNotContainMatches.length > 0 && !text.includes("t5")) {
    return {
      ...listing,
      score: 0,
      reasons: [`Uitgesloten: ongewenste generatie (${mustNotContainMatches.slice(0, 2).join(", ")}).`]
    };
  }

  const requiredMatches = (profile.requiredTermsAny || []).filter((term) => text.includes(term));
  if (profile.requiredTermsAny?.length) {
    if (requiredMatches.length > 0) {
      score += 10;
      reasons.push(`Type advertentie klopt: ${requiredMatches.slice(0, 2).join(", ")}.`);
    } else {
      score -= 35;
      reasons.push("Lijkt geen complete fietsendrager-advertentie.");
    }
  }

  const mustMatches = profile.mustIncludeAny.filter((term) => text.includes(term));
  if (mustMatches.length > 0) {
    score += 14;
    reasons.push(`Compatibiliteitssignaal: ${mustMatches.slice(0, 2).join(", ")}.`);
  } else {
    score -= 22;
    reasons.push("Geen duidelijke T5/California-verwijzing.");
  }

  const preferredMatches = profile.preferredTerms.filter((term) => text.includes(term));
  if (preferredMatches.length > 0) {
    score += Math.min(16, preferredMatches.length * 4);
    reasons.push(`Gewenste termen: ${preferredMatches.slice(0, 3).join(", ")}.`);
  }

  const wrongGenerationMatches = (profile.wrongGenerationTerms || []).filter((term) => text.includes(term));
  if (wrongGenerationMatches.length > 0) {
    if (text.includes("t5")) {
      score -= Math.min(14, wrongGenerationMatches.length * 6);
      reasons.push(`Andere generatie wordt ook genoemd: ${wrongGenerationMatches.slice(0, 2).join(", ")}.`);
    } else {
      score -= 28;
      reasons.push(`Verkeerde generatie-signalen: ${wrongGenerationMatches.slice(0, 2).join(", ")}.`);
    }
  }

  const blockedMatches = profile.blockedTerms.filter((term) => text.includes(term));
  if (blockedMatches.length > 0) {
    score -= Math.min(22, blockedMatches.length * 6);
    reasons.push(`Mogelijke mismatch: ${blockedMatches.slice(0, 2).join(", ")}.`);
  }

  if (profile.requiredMountType === "achterklep") {
    if (text.includes("achterklep")) {
      score += 10;
      reasons.push("Gewenst montagetype: achterklep.");
    }
    if (text.includes("trekhaak")) {
      score -= 14;
      reasons.push("Niet het gewenste montagetype: trekhaak.");
    }
  }

  if (profile.requiredMountType === "trekhaak") {
    if (text.includes("trekhaak")) {
      score += 10;
      reasons.push("Gewenst montagetype: trekhaak.");
    }
    if (text.includes("achterklep")) {
      score -= 14;
      reasons.push("Niet het gewenste montagetype: achterklep.");
    }
  }

  if (profile.targetBikeCount === 2) {
    if (text.includes("2 fietsen")) {
      score += 12;
      reasons.push("Exact gewenste capaciteit van 2 fietsen.");
    } else if (text.includes("3 fietsen") || text.includes("4 fietsen") || text.includes("3 fietsen of meer")) {
      score -= 10;
      reasons.push("Capaciteit wijkt af van voorkeur voor 2 fietsen.");
    }
  }

  if (listing.priceEur != null) {
    if (listing.priceEur <= profile.maxPriceEur * 0.75) {
      score += 14;
      reasons.push("Prijs ligt ruim onder budget.");
    } else if (listing.priceEur <= profile.maxPriceEur) {
      score += 8;
      reasons.push("Prijs valt binnen budget.");
    } else {
      score -= 20;
      reasons.push("Prijs ligt boven budget.");
    }
  } else {
    score -= 6;
    reasons.push("Prijs kon niet worden bepaald.");
  }

  const finalScore = Math.max(0, Math.min(100, score));

  return {
    ...listing,
    score: finalScore,
    reasons
  };
}

async function waitForResults(page) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const count = await page.locator("a[href*='/v/']").count();
    if (count > 0) return;
    await page.waitForTimeout(1200);
  }
}

async function extractResults(page) {
  return page.evaluate(() => {
    function parsePrice(value) {
      if (!value) return null;
      const number = value.replace(/[^\d,.-]/g, "").replace(/\./g, "").replace(",", ".");
      const parsed = Number.parseFloat(number);
      return Number.isFinite(parsed) ? parsed : null;
    }

    function findPrice(text) {
      if (!text) return null;
      const match = text.match(/(?:€|eur)\s*([\d.]+(?:,\d{2})?)/i);
      if (match) return parsePrice(match[0]);
      return null;
    }

    const anchors = Array.from(document.querySelectorAll("a[href*='/v/']"));
    const seen = new Set();

    return anchors
      .map((anchor) => {
        const href = anchor.href || "";
        if (!href || seen.has(href)) return null;
        seen.add(href);

        const card = anchor.closest("li, article, [class*='Listing'], [class*='SearchResult']") || anchor;
        const text = (card.innerText || "").trim();
        const title =
          (anchor.textContent || "").trim() ||
          card.querySelector("h2, h3, h4, strong")?.textContent?.trim() ||
          "";
        const price = findPrice(text);

        return {
          title,
          url: href,
          priceEur: price,
          description: text,
          location: ""
        };
      })
      .filter(Boolean)
      .filter((item) => item.title);
  });
}

async function run() {
  const config = JSON.parse(await fs.readFile(CONFIG_PATH, "utf8"));
  const browser = await chromium.launch({
    channel: config.marketplace.browserChannel || undefined,
    headless: process.env.HEADLESS === "false" ? false : config.marketplace.headless
  });

  const context = await browser.newContext({
    locale: "nl-NL",
    viewport: { width: 1440, height: 1200 }
  });
  const page = await context.newPage();
  const allResults = [];

  try {
    for (const profile of config.profiles) {
      for (const query of profile.queries) {
        const url = buildSearchUrl(
          config.marketplace.baseUrl,
          profile.categoryPath,
          query,
          profile.maxPriceEur
        );

        await page.goto(url, { waitUntil: "domcontentloaded", timeout: 45000 });
        await waitForResults(page);

        const extracted = await extractResults(page);
        extracted.forEach((listing) => {
          allResults.push({
            profileId: profile.id,
            profileLabel: profile.label,
            query,
            ...scoreListing(listing, profile)
          });
        });
      }
    }
  } finally {
    await browser.close();
  }

  const deduped = Array.from(
    allResults.reduce((map, item) => {
      const existing = map.get(item.url);
      if (!existing || item.score > existing.score) {
        map.set(item.url, item);
      }
      return map;
    }, new Map()).values()
  )
    .filter((item) => item.score >= (config.profiles.find((profile) => profile.id === item.profileId)?.minimumScore || 0))
    .sort((a, b) => b.score - a.score)
    .slice(0, config.marketplace.maxResults);

  const output = {
    generatedAt: new Date().toISOString(),
    vehicle: config.vehicle,
    results: deduped
  };

  await fs.mkdir(OUTPUT_DIR, { recursive: true });
  await fs.writeFile(OUTPUT_PATH, JSON.stringify(output, null, 2));

  console.log(`Scout klaar: ${deduped.length} kandidaten opgeslagen in ${OUTPUT_PATH}`);
  deduped.forEach((item, index) => {
    console.log(
      `${index + 1}. [${item.score}/100] ${item.title} | ${item.priceEur != null ? `EUR ${item.priceEur}` : "prijs onbekend"}`
    );
    console.log(`   ${item.url}`);
    if (item.reasons[0]) {
      console.log(`   ${item.reasons.join(" ")}`);
    }
  });
}

run().catch((error) => {
  console.error("Scout mislukt:", error);
  process.exitCode = 1;
});
