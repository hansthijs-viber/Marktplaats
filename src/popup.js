const els = {
  listingTitle: document.getElementById("listingTitle"),
  scoreValue: document.getElementById("scoreValue"),
  recommendationLabel: document.getElementById("recommendationLabel"),
  priceValue: document.getElementById("priceValue"),
  sellerValue: document.getElementById("sellerValue"),
  reasonsList: document.getElementById("reasonsList"),
  messageDraft: document.getElementById("messageDraft"),
  copyButton: document.getElementById("copyButton"),
  alternativesSection: document.getElementById("alternativesSection"),
  alternativesList: document.getElementById("alternativesList"),
  resultsCount: document.getElementById("resultsCount"),
  openSearchButton: document.getElementById("openSearchButton"),
  searchSummary: document.getElementById("searchSummary"),
  runScoutButton: document.getElementById("runScoutButton"),
  scoutStatus: document.getElementById("scoutStatus"),
  listingAnalysisSection: document.getElementById("listingAnalysisSection")
};

function formatEuro(value) {
  if (!value && value !== 0) return "Prijs onbekend";
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0
  }).format(value);
}

function recommendationMeta(recommendation) {
  switch (recommendation) {
    case "strong-buy":
      return { label: "Sterke match", className: "pill success" };
    case "good-fit":
      return { label: "Interessant", className: "pill info" };
    case "review":
      return { label: "Twijfelgeval", className: "pill warn" };
    default:
      return { label: "Geen match", className: "pill neutral" };
  }
}

function getBikeRackSettings(settings) {
  return settings.wishlist.find((item) => item.id === "bike-rack");
}

function buildSearchQuery(bikeRack) {
  return [...(bikeRack.primarySearchTerms || []), ...(bikeRack.secondarySearchTerms || [])]
    .filter(Boolean)
    .join(" ");
}

function buildSearchUrl(bikeRack) {
  const query = buildSearchQuery(bikeRack);
  const url = new URL("https://www.marktplaats.nl/l/auto-diversen/fietsendragers/");
  url.pathname += `q/${encodeURIComponent(query)}/`;
  url.searchParams.set("priceTo", String(bikeRack.maxPriceEur || 600));
  return url.toString();
}

function renderSearchSummary(settings) {
  const bikeRack = getBikeRackSettings(settings);
  if (!bikeRack) {
    els.searchSummary.textContent = "Geen zoekconfiguratie gevonden.";
    return;
  }

  const primary = (bikeRack.primarySearchTerms || []).join(", ") || "geen";
  const secondary = (bikeRack.secondarySearchTerms || []).join(", ") || "geen";
  els.searchSummary.textContent =
    `Scout zoekt op: ${primary}. Extra focus op: ${secondary}. Maxprijs: ${formatEuro(bikeRack.maxPriceEur)}.`;
}

function renderReasons(reasons) {
  els.reasonsList.innerHTML = "";
  reasons.forEach((reason) => {
    const li = document.createElement("li");
    li.textContent = reason;
    els.reasonsList.appendChild(li);
  });
}

function renderAlternatives(results) {
  els.alternativesList.innerHTML = "";

  results.forEach((result) => {
    const row = document.createElement("a");
    row.className = "alternative-card";
    row.href = result.listing.url;
    row.target = "_blank";
    row.rel = "noreferrer";

    const meta = recommendationMeta(result.recommendation);
    const reasons = result.reasons.slice(0, 2).join(" ");

    row.innerHTML = `
      <div class="alternative-top">
        <strong>${result.listing.title || "Advertentie zonder titel"}</strong>
        <span class="${meta.className}">${result.score}/100</span>
      </div>
      <div class="alternative-mid">
        <span>${formatEuro(result.listing.priceEur)}</span>
        <span class="muted">${result.sourceQuery || result.listing.location || "Marktplaats"}</span>
      </div>
      <p class="alternative-reason">${reasons}</p>
    `;

    els.alternativesList.appendChild(row);
  });
}

function renderScoutState(state) {
  const results = state?.results || [];
  const top = results[0];

  els.alternativesSection.classList.remove("hidden");
  els.resultsCount.textContent = results.length
    ? `${results.length} kandidaten opgeslagen`
    : "Nog geen kandidaten";
  renderAlternatives(results);

  if (!top) {
    els.scoreValue.textContent = "--";
    els.priceValue.textContent = "--";
    els.sellerValue.textContent = "Nog geen kandidaat";
    els.recommendationLabel.textContent = "Nog geen shortlist";
    els.recommendationLabel.className = "pill neutral";
    renderReasons([
      state?.status === "running"
        ? "Scout is nu bezig met zoeken op Marktplaats."
        : state?.totalCollected === 0
          ? "Scout heeft nog geen bruikbare resultaten uitgelezen. We moeten de scraper dan verder aanscherpen."
          : "Run de scout om automatisch advertenties te verzamelen."
    ]);
    return;
  }

  const meta = recommendationMeta(top.recommendation);
  els.scoreValue.textContent = `${top.score}/100`;
  els.priceValue.textContent = formatEuro(top.listing.priceEur);
  els.sellerValue.textContent = top.sourceQuery || top.listing.location || "Marktplaats";
  els.recommendationLabel.textContent = meta.label;
  els.recommendationLabel.className = meta.className;
  renderReasons([
    `Laatste scout-run: ${state.lastRunAt ? new Date(state.lastRunAt).toLocaleString("nl-NL") : "onbekend"}.`,
    ...top.reasons
  ]);
}

function buildNegotiationMessage(analysis, settings) {
  const listing = analysis.listing;
  const offer = listing.priceEur
    ? Math.round((listing.priceEur * (1 - (settings.negotiation.targetDiscountPercent || 12) / 100)) / 5) * 5
    : null;
  const offerLine = offer
    ? ` Als alles compleet is en goed past, zou je dan ${formatEuro(offer)} overwegen?`
    : "";

  return [
    listing.sellerName ? `Hoi ${listing.sellerName},` : "Hoi,",
    "",
    `Ik heb interesse in je advertentie voor "${listing.title || "deze fietsendrager"}". Kun je bevestigen dat deze past op een VW T5 California?`,
    "Kun je ook aangeven of alle bevestigingsdelen, sleutels en riemen erbij zitten?",
    `${offerLine} Ik kan het snel ophalen en direct betalen bij afhalen.`.trim(),
    "",
    "Alvast bedankt."
  ].join("\n");
}

async function getActiveTab() {
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function ensureContentScript(tabId) {
  await chrome.scripting.executeScript({
    target: { tabId },
    files: ["src/content.js"]
  });
}

async function getCurrentPageAnalysis() {
  const tab = await getActiveTab();
  if (!tab?.id || !tab.url?.includes("marktplaats.nl")) return null;

  try {
    return await chrome.tabs.sendMessage(tab.id, { type: "MARKTPLAATS_EXTRACT_LISTING" });
  } catch (error) {
    if (!String(error?.message || "").includes("Receiving end does not exist")) {
      return null;
    }
    await ensureContentScript(tab.id);
    return chrome.tabs.sendMessage(tab.id, { type: "MARKTPLAATS_EXTRACT_LISTING" });
  }
}

async function getScoutState() {
  return chrome.runtime.sendMessage({ type: "MARKTPLAATS_GET_SCOUT_STATE" });
}

async function runScout() {
  els.runScoutButton.disabled = true;
  els.runScoutButton.textContent = "Zoekt...";
  els.scoutStatus.textContent = "Scout opent zoekpagina's, leest resultaten uit en bouwt een shortlist op.";

  try {
    const response = await chrome.runtime.sendMessage({ type: "MARKTPLAATS_RUN_SCOUT" });
    if (!response?.ok) {
      throw new Error(response?.error || "Scout-run mislukt.");
    }
    return response.state;
  } finally {
    els.runScoutButton.disabled = false;
    els.runScoutButton.textContent = "Run scout";
  }
}

function renderCurrentPageAnalysis(analysis, settings) {
  if (!analysis || analysis.pageType !== "listing") {
    els.listingAnalysisSection.classList.add("hidden");
    return;
  }

  els.listingAnalysisSection.classList.remove("hidden");
  els.messageDraft.value = buildNegotiationMessage(analysis, settings);
}

async function render() {
  const [{ settings }, scoutState, currentPageAnalysis] = await Promise.all([
    chrome.storage.sync.get(["settings"]),
    getScoutState(),
    getCurrentPageAnalysis()
  ]);

  renderSearchSummary(settings);
  renderScoutState(scoutState);
  renderCurrentPageAnalysis(currentPageAnalysis, settings);

  if (scoutState?.status === "running") {
    els.scoutStatus.textContent = "Scout is bezig met zoeken op Marktplaats.";
  } else if (scoutState?.status === "error") {
    els.scoutStatus.textContent = `Scout-fout: ${scoutState.error}`;
  } else if (scoutState?.lastRunAt) {
    const extracted = scoutState.totalCollected ?? 0;
    els.scoutStatus.textContent =
      `Laatste run: ${new Date(scoutState.lastRunAt).toLocaleString("nl-NL")} | ${extracted} resultaten uitgelezen`;
  }
}

els.copyButton.addEventListener("click", async () => {
  await navigator.clipboard.writeText(els.messageDraft.value);
  els.copyButton.textContent = "Gekopieerd";
  window.setTimeout(() => {
    els.copyButton.textContent = "Kopieer";
  }, 1200);
});

els.openSearchButton.addEventListener("click", async () => {
  const { settings } = await chrome.storage.sync.get(["settings"]);
  const bikeRack = getBikeRackSettings(settings);
  if (!bikeRack) return;
  await chrome.tabs.create({ url: buildSearchUrl(bikeRack) });
});

els.runScoutButton.addEventListener("click", async () => {
  const state = await runScout();
  renderScoutState(state);
  const extracted = state.totalCollected ?? 0;
  els.scoutStatus.textContent =
    `Scout klaar: ${state.results.length} kandidaten opgeslagen uit ${extracted} uitgelezen resultaten.`;
});

render().catch((error) => {
  els.listingTitle.textContent = "Scout kon niet laden.";
  els.scoutStatus.textContent = error.message;
});
