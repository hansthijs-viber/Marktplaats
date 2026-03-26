const DEFAULT_SETTINGS = {
  vehicle: {
    model: "VW T5 California",
    vin: "WV2ZZZ7HZDH121384",
    notes: "Hoofdgebruik: accessoires zoeken die passen op een VW T5 California."
  },
  negotiation: {
    tone: "vriendelijk-doelgericht",
    maxBudgetEur: 900,
    targetDiscountPercent: 12,
    alwaysMentionCashPickup: true
  },
  scout: {
    searchArea: "heel-nederland",
    sellerTypes: "alles",
    maxResults: 15,
    minScore: 55
  },
  wishlist: [
    {
      id: "bike-rack",
      label: "Fietsendrager",
      enabled: true,
      primarySearchTerms: [
        "vw t5 california",
        "fietsendrager"
      ],
      secondarySearchTerms: [
        "2 fietsen",
        "trekhaak"
      ],
      searchTerms: [
        "fietsendrager",
        "fietsdrager",
        "fietsenrek",
        "fietsrek",
        "bike rack"
      ],
      mustIncludeAny: [
        "vw t5",
        "transporter t5",
        "california",
        "t5"
      ],
      preferredTerms: [
        "fiamma",
        "thule",
        "paulchen",
        "achterklep",
        "tailgate",
        "4 fietsen",
        "2 fietsen",
        "opvouwbaar",
        "origineel vw"
      ],
      blockedTerms: [
        "t6 only",
        "t6.1 only",
        "dakdrager",
        "roof rack",
        "caravan only",
        "alleen voor trekhaak"
      ],
      maxPriceEur: 600
    }
  ]
};

const SCOUT_STORAGE_KEY = "scoutState";

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

chrome.runtime.onInstalled.addListener(async () => {
  const existing = await chrome.storage.sync.get(["settings"]);
  if (!existing.settings) {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS });
  }
});

function getBikeRackSettings(settings) {
  return settings?.wishlist?.find((item) => item.id === "bike-rack" && item.enabled);
}

function buildSearchUrlFromQuery(query, maxPriceEur) {
  const url = new URL("https://www.marktplaats.nl/l/auto-diversen/fietsendragers/");
  url.pathname += `q/${encodeURIComponent(query)}/`;
  url.searchParams.set("priceTo", String(maxPriceEur || 600));
  return url.toString();
}

function buildScoutQueries(settings) {
  const bikeRack = getBikeRackSettings(settings);
  if (!bikeRack) return [];

  const primaryTerms = bikeRack.primarySearchTerms || [];
  const secondaryTerms = bikeRack.secondarySearchTerms || [];
  const queries = [
    "vw t5 fietsendrager",
    "california fietsendrager",
    "fiamma t5 fietsendrager",
    primaryTerms.filter(Boolean).join(" ").trim(),
    `${primaryTerms.filter(Boolean).join(" ").trim()} ${secondaryTerms.join(" ").trim()}`.trim(),
    "t5 fietsendrager 2 fietsen",
    "vw t5 trekhaak fietsendrager"
  ];

  return Array.from(new Set(queries.filter(Boolean)));
}

function waitForTabLoad(tabId) {
  return new Promise((resolve) => {
    const timeoutId = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, 12000);

    function listener(updatedTabId, changeInfo) {
      if (updatedTabId !== tabId || changeInfo.status !== "complete") return;
      clearTimeout(timeoutId);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }

    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["src/content.js"]
  });
}

async function analyzeSearchTab(tabId) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const payload = await chrome.tabs.sendMessage(tabId, { type: "MARKTPLAATS_EXTRACT_LISTING" });
      if (payload?.pageType !== "search" || (payload.results && payload.results.length > 0)) {
        return payload;
      }
    } catch (error) {
      if (!String(error?.message || "").includes("Receiving end does not exist")) {
        throw error;
      }
      await ensureContentScript(tabId);
    }

    await sleep(1200 * (attempt + 1));
  }

  return chrome.tabs.sendMessage(tabId, { type: "MARKTPLAATS_EXTRACT_LISTING" });
}

function dedupeAndRankResults(results, maxResults, minScore) {
  const byUrl = new Map();

  results.forEach((result) => {
    if (!result?.listing?.url) return;
    const existing = byUrl.get(result.listing.url);
    if (!existing || result.score > existing.score) {
      byUrl.set(result.listing.url, result);
    }
  });

  return Array.from(byUrl.values())
    .filter((result) => result.score >= minScore)
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults);
}

async function runScout() {
  const { settings } = await chrome.storage.sync.get(["settings"]);
  const scout = settings?.scout || DEFAULT_SETTINGS.scout;
  const bikeRack = getBikeRackSettings(settings);
  const queries = buildScoutQueries(settings);

  if (!bikeRack || queries.length === 0) {
    const emptyState = {
      status: "idle",
      lastRunAt: new Date().toISOString(),
      results: [],
      queries: []
    };
    await chrome.storage.local.set({ [SCOUT_STORAGE_KEY]: emptyState });
    return emptyState;
  }

  await chrome.storage.local.set({
    [SCOUT_STORAGE_KEY]: {
      status: "running",
      lastRunAt: new Date().toISOString(),
      results: [],
      queries
    }
  });

  const collected = [];
  const diagnostics = [];

  for (const query of queries) {
    const url = buildSearchUrlFromQuery(query, bikeRack.maxPriceEur);
    const tab = await chrome.tabs.create({ url, active: false });

    try {
      await waitForTabLoad(tab.id);
      await sleep(1800);
      const payload = await analyzeSearchTab(tab.id);
      if (payload?.pageType === "search") {
        diagnostics.push({
          query,
          extractedResults: payload.totalFound || payload.results.length
        });
        payload.results.forEach((result) => {
          collected.push({
            ...result,
            sourceQuery: query
          });
        });
      } else {
        diagnostics.push({
          query,
          extractedResults: 0
        });
      }
    } finally {
      if (tab.id) {
        await chrome.tabs.remove(tab.id).catch(() => {});
      }
    }
  }

  const ranked = dedupeAndRankResults(collected, scout.maxResults || 15, scout.minScore || 55);
  const nextState = {
    status: "idle",
    lastRunAt: new Date().toISOString(),
    results: ranked,
    queries,
    totalCollected: collected.length,
    diagnostics
  };

  await chrome.storage.local.set({ [SCOUT_STORAGE_KEY]: nextState });
  return nextState;
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type === "MARKTPLAATS_GET_DEFAULT_SETTINGS") {
    sendResponse(DEFAULT_SETTINGS);
    return true;
  }

  if (message?.type === "MARKTPLAATS_GET_SCOUT_STATE") {
    chrome.storage.local.get([SCOUT_STORAGE_KEY]).then((stored) => {
      sendResponse(
        stored[SCOUT_STORAGE_KEY] || {
          status: "idle",
          results: [],
          queries: []
        }
      );
    });
    return true;
  }

  if (message?.type === "MARKTPLAATS_RUN_SCOUT") {
    runScout()
      .then((state) => sendResponse({ ok: true, state }))
      .catch((error) => {
        chrome.storage.local.set({
          [SCOUT_STORAGE_KEY]: {
            status: "error",
            error: error.message,
            lastRunAt: new Date().toISOString(),
            results: []
          }
        });
        sendResponse({ ok: false, error: error.message });
      });
    return true;
  }

  if (message?.type === "MARKTPLAATS_SET_BADGE") {
    const tabId = sender.tab?.id;
    if (!tabId) {
      sendResponse({ ok: false });
      return false;
    }

    chrome.action.setBadgeText({
      tabId,
      text: message.text || ""
    });
    chrome.action.setBadgeBackgroundColor({
      tabId,
      color: message.color || "#2c6e49"
    });
    sendResponse({ ok: true });
    return false;
  }

  return false;
});
