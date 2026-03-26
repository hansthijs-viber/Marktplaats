(function () {
  if (window.__marktplaatsDealScoutLoaded) {
    return;
  }
  window.__marktplaatsDealScoutLoaded = true;

  const SELECTORS = {
    title: "h1, [data-testid='listing-title'], [class*='Listing-title']",
    price: [
      "[data-testid='price-tag']",
      "[data-testid='vip-price']",
      "[data-testid='price']",
      "[class*='price']",
      "[class*='Price']"
    ].join(", "),
    description: "[data-testid='description'], [data-testid='item-description'], [class*='Description']",
    attributes: "[data-testid='item-attributes'] li, [class*='Attributes'] li",
    sellerName: "[data-testid='seller-name'], [class*='SellerInfo'] strong",
    location: "[data-testid='item-location'], [class*='Location']",
    image: "img"
  };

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

  function findPriceInText(value) {
    if (!value) return null;
    const euroMatch = value.match(/(?:€|eur)\s*([\d.]+(?:,\d{2})?)/i);
    if (euroMatch) return parsePrice(euroMatch[0]);

    const plainMatch = value.match(/\b\d{2,5}(?:[.,]\d{2})?\b/);
    return plainMatch ? parsePrice(plainMatch[0]) : null;
  }

  function getText(selector) {
    return document.querySelector(selector)?.textContent?.trim() || "";
  }

  function getTextCandidates(selector, root = document) {
    return Array.from(root.querySelectorAll(selector))
      .map((node) => node.textContent?.trim())
      .filter(Boolean);
  }

  function getAllText(selector) {
    return Array.from(document.querySelectorAll(selector))
      .map((node) => node.textContent?.trim())
      .filter(Boolean);
  }

  function getBestImage() {
    const images = Array.from(document.querySelectorAll(SELECTORS.image));
    const best = images.find((img) => img.src?.startsWith("http"));
    return best?.src || "";
  }

  function getMetaContent(propertyName) {
    return document
      .querySelector(`meta[property='${propertyName}'], meta[name='${propertyName}']`)
      ?.getAttribute("content")
      ?.trim() || "";
  }

  function getJsonLdBlocks() {
    return Array.from(document.querySelectorAll("script[type='application/ld+json']"))
      .map((node) => {
        try {
          return JSON.parse(node.textContent || "");
        } catch (_error) {
          return null;
        }
      })
      .filter(Boolean);
  }

  function flattenJsonLd(input) {
    if (Array.isArray(input)) return input.flatMap(flattenJsonLd);
    if (input?.["@graph"]) return flattenJsonLd(input["@graph"]);
    return input ? [input] : [];
  }

  function getOfferFromJsonLd(jsonLdItems) {
    for (const item of jsonLdItems) {
      if (item?.offers) {
        if (Array.isArray(item.offers) && item.offers[0]) return item.offers[0];
        if (typeof item.offers === "object") return item.offers;
      }
      if (item?.["@type"] === "Offer") return item;
    }
    return null;
  }

  function getFallbackBodyText(root = document.body) {
    return root?.innerText?.slice(0, 12000) || "";
  }

  function getWishlistItem(settings) {
    return settings?.wishlist?.find((item) => item.id === "bike-rack" && item.enabled);
  }

  function keywordScore(listingText, wishlistItem) {
    let score = 50;
    const reasons = [];

    const hasSearchTerm = wishlistItem.searchTerms.some((term) => listingText.includes(term));
    if (hasSearchTerm) {
      score += 18;
      reasons.push("Advertentie lijkt echt over een fietsendrager te gaan.");
    } else {
      score -= 24;
      reasons.push("Advertentie noemt niet duidelijk een fietsendrager.");
    }

    const mustMatches = wishlistItem.mustIncludeAny.filter((term) => listingText.includes(term));
    if (mustMatches.length > 0) {
      score += 16;
      reasons.push(`Compatibiliteitssignaal gevonden: ${mustMatches.slice(0, 2).join(", ")}.`);
    } else {
      score -= 12;
      reasons.push("Geen expliciete T5/California-compatibiliteit gevonden.");
    }

    const preferredMatches = wishlistItem.preferredTerms.filter((term) => listingText.includes(term));
    if (preferredMatches.length > 0) {
      score += Math.min(18, preferredMatches.length * 5);
      reasons.push(`Gewenste kenmerken of merken gevonden: ${preferredMatches.slice(0, 3).join(", ")}.`);
    }

    const blockedMatches = wishlistItem.blockedTerms.filter((term) => listingText.includes(term));
    if (blockedMatches.length > 0) {
      score -= Math.min(30, blockedMatches.length * 12);
      reasons.push(`Mogelijke mismatch: ${blockedMatches.slice(0, 2).join(", ")}.`);
    }

    return { score, reasons, preferredMatches, blockedMatches, mustMatches };
  }

  function priceScore(priceEur, wishlistItem) {
    if (!priceEur) {
      return {
        delta: -5,
        reason: "Prijs ontbreekt, dus de onderhandelingsinschatting is minder zeker."
      };
    }

    const cap = wishlistItem.maxPriceEur || 600;
    if (priceEur <= cap * 0.75) {
      return { delta: 20, reason: "Prijs ligt ruim onder het doelbudget." };
    }
    if (priceEur <= cap) {
      return { delta: 10, reason: "Prijs valt binnen het doelbudget." };
    }
    if (priceEur <= cap * 1.15) {
      return { delta: -8, reason: "Prijs ligt iets boven budget, maar lijkt nog onderhandelbaar." };
    }
    return { delta: -20, reason: "Prijs ligt duidelijk boven het doelbudget." };
  }

  function analyzeListing(listing, wishlistItem) {
    const keywordResult = keywordScore(listing.normalizedText, wishlistItem);
    const priceResult = priceScore(listing.priceEur, wishlistItem);
    const score = Math.max(0, Math.min(100, keywordResult.score + priceResult.delta));

    let recommendation = "pass";
    if (score >= 78) recommendation = "strong-buy";
    else if (score >= 60) recommendation = "good-fit";
    else if (score >= 45) recommendation = "review";

    return {
      listing,
      recommendation,
      score,
      reasons: [...keywordResult.reasons, priceResult.reason],
      matches: keywordResult
    };
  }

  function extractListing() {
    const jsonLd = getJsonLdBlocks().flatMap(flattenJsonLd);
    const productLike = jsonLd.find((item) => {
      const type = item["@type"];
      return type === "Product" || type === "Offer" || type === "Thing" || type === "ListItem";
    });
    const offer = getOfferFromJsonLd(jsonLd);

    const metaTitle = getMetaContent("og:title");
    const metaDescription = getMetaContent("og:description");
    const metaImage = getMetaContent("og:image");
    const metaPrice = getMetaContent("product:price:amount");
    const priceCandidates = getTextCandidates(SELECTORS.price);
    const fallbackBodyText = getFallbackBodyText();

    const title = getText(SELECTORS.title) || productLike?.name || metaTitle;
    const priceText =
      priceCandidates.find((candidate) => findPriceInText(candidate) !== null) ||
      metaPrice ||
      String(offer?.price || "") ||
      "";
    const description = getText(SELECTORS.description) || productLike?.description || metaDescription;
    const attributes = getAllText(SELECTORS.attributes);
    const sellerName = getText(SELECTORS.sellerName);
    const location = getText(SELECTORS.location);
    const url = window.location.href;

    return {
      title,
      priceText,
      priceEur:
        parsePrice(priceText) ||
        parsePrice(metaPrice) ||
        parsePrice(String(offer?.price || "")) ||
        findPriceInText(fallbackBodyText),
      description,
      attributes,
      sellerName,
      location,
      imageUrl: getBestImage() || metaImage,
      url,
      scrapedAt: new Date().toISOString(),
      normalizedText: normalizeText([title, description, attributes.join(" "), location].join(" "))
    };
  }

  function isListingUrl(url) {
    return /marktplaats\.nl\/v\//.test(url);
  }

  function isSearchUrl(url) {
    return /marktplaats\.nl\/q\//.test(url) || /marktplaats\.nl\/l\//.test(url);
  }

  function getSearchResultAnchors() {
    const anchors = Array.from(document.querySelectorAll("a[href*='/v/'], a[href*='m']"));
    const seen = new Set();
    return anchors.filter((anchor) => {
      const rawHref = anchor.getAttribute("href") || "";
      const href = anchor.href || rawHref;
      if (!href || seen.has(href)) return false;
      seen.add(href);
      return /marktplaats\.nl\/v\//.test(href) || /^\/?v\//.test(rawHref) || /m\d+/.test(href);
    });
  }

  function getCardRoot(anchor) {
    return anchor.closest("li, article, [data-testid*='listing'], [class*='Listing'], [class*='SearchResult']") || anchor;
  }

  function extractSearchResults() {
    return getSearchResultAnchors()
      .map((anchor) => {
        const card = getCardRoot(anchor);
        const cardText = getFallbackBodyText(card);
        const title =
          anchor.textContent?.trim() ||
          card.querySelector("h2, h3, h4, strong")?.textContent?.trim() ||
          cardText.split("\n").map((line) => line.trim()).find(Boolean) ||
          "";
        const textBlock = cardText;
        const priceCandidates = getTextCandidates(SELECTORS.price, card);
        const priceText = priceCandidates.find((candidate) => findPriceInText(candidate) !== null) || "";
        const priceEur = parsePrice(priceText) || findPriceInText(textBlock);
        const imageUrl = card.querySelector("img")?.src || "";
        const locationMatch = textBlock.match(
          /(?:[A-ZÀ-ÖØ-Ý][A-Za-zÀ-ÖØ-öø-ÿ' -]+)(?=\s+\d+x bekeken|\s+Sinds|\s+Vandaag|\s+Gisteren)/m
        );
        const rawHref = anchor.getAttribute("href") || "";
        const resolvedUrl = anchor.href?.startsWith("http")
          ? anchor.href
          : `https://www.marktplaats.nl${rawHref.startsWith("/") ? rawHref : `/${rawHref}`}`;

        return {
          title,
          priceText,
          priceEur,
          description: "",
          attributes: [],
          sellerName: "",
          location: locationMatch?.[0]?.trim() || "",
          imageUrl,
          url: resolvedUrl,
          scrapedAt: new Date().toISOString(),
          normalizedText: normalizeText(textBlock)
        };
      })
      .filter((item) => item.title && /\/v\/|m\d+/.test(item.url));
  }

  async function waitForSearchResults() {
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const results = extractSearchResults();
      if (results.length > 0) {
        return results;
      }
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    return extractSearchResults();
  }

  async function computeListingPageAnalysis() {
    const { settings } = await chrome.storage.sync.get(["settings"]);
    const wishlistItem = getWishlistItem(settings);
    const listing = extractListing();

    if (!wishlistItem) {
      return {
        pageType: "listing",
        listing,
        recommendation: "inactive",
        score: 0,
        reasons: ["De wenslijstregel voor fietsendragers staat momenteel uit."]
      };
    }

    return {
      pageType: "listing",
      ...analyzeListing(listing, wishlistItem)
    };
  }

  async function computeSearchPageAnalysis() {
    const { settings } = await chrome.storage.sync.get(["settings"]);
    const wishlistItem = getWishlistItem(settings);
    const results = await waitForSearchResults();

    if (!wishlistItem) {
      return {
        pageType: "search",
        results: [],
        totalFound: results.length,
        reasons: ["De wenslijstregel voor fietsendragers staat momenteel uit."]
      };
    }

    const ranked = results
      .map((listing) => analyzeListing(listing, wishlistItem))
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);

    return {
      pageType: "search",
      results: ranked,
      totalFound: results.length,
      searchUrl: window.location.href
    };
  }

  async function computePageAnalysis() {
    const url = window.location.href;
    if (isListingUrl(url)) return computeListingPageAnalysis();
    if (isSearchUrl(url)) return computeSearchPageAnalysis();
    return { pageType: "unsupported" };
  }

  function badgeForPayload(payload) {
    if (payload.pageType === "search") {
      const top = payload.results?.[0];
      if (!top) return { text: "", color: "#6c757d" };
      if (top.score >= 78) return { text: "TOP", color: "#2c6e49" };
      if (top.score >= 60) return { text: "LIJST", color: "#468faf" };
      return { text: "", color: "#6c757d" };
    }

    const recommendation = payload.recommendation;
    if (recommendation === "strong-buy") return { text: "HOT", color: "#2c6e49" };
    if (recommendation === "good-fit") return { text: "GOED", color: "#468faf" };
    if (recommendation === "review") return { text: "CHECK", color: "#bc6c25" };
    return { text: "", color: "#6c757d" };
  }

  function sendBadge(payload) {
    const badge = badgeForPayload(payload);
    chrome.runtime.sendMessage({
      type: "MARKTPLAATS_SET_BADGE",
      ...badge
    });
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (message?.type === "MARKTPLAATS_EXTRACT_LISTING") {
      computePageAnalysis().then((payload) => {
        sendResponse(payload);
        sendBadge(payload);
      });
      return true;
    }
    return false;
  });

  computePageAnalysis().then(sendBadge);
})();
