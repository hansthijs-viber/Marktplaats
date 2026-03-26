const form = document.getElementById("settingsForm");
const saveStatus = document.getElementById("saveStatus");

function textAreaToList(value) {
  return value
    .split("\n")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

function listToTextArea(items) {
  return (items || []).join("\n");
}

function getBikeRackItem(settings) {
  return settings.wishlist.find((item) => item.id === "bike-rack");
}

async function loadSettings() {
  const { settings } = await chrome.storage.sync.get(["settings"]);
  const bikeRack = getBikeRackItem(settings);

  document.getElementById("vehicleModel").value = settings.vehicle.model || "";
  document.getElementById("vehicleVin").value = settings.vehicle.vin || "";
  document.getElementById("vehicleNotes").value = settings.vehicle.notes || "";

  document.getElementById("maxBudgetEur").value = settings.negotiation.maxBudgetEur || 0;
  document.getElementById("targetDiscountPercent").value = settings.negotiation.targetDiscountPercent || 0;
  document.getElementById("alwaysMentionCashPickup").checked = Boolean(settings.negotiation.alwaysMentionCashPickup);

  document.getElementById("bikeRackEnabled").checked = Boolean(bikeRack.enabled);
  document.getElementById("primarySearchTerms").value = listToTextArea(bikeRack.primarySearchTerms);
  document.getElementById("secondarySearchTerms").value = listToTextArea(bikeRack.secondarySearchTerms);
  document.getElementById("searchTerms").value = listToTextArea(bikeRack.searchTerms);
  document.getElementById("mustIncludeAny").value = listToTextArea(bikeRack.mustIncludeAny);
  document.getElementById("preferredTerms").value = listToTextArea(bikeRack.preferredTerms);
  document.getElementById("blockedTerms").value = listToTextArea(bikeRack.blockedTerms);
  document.getElementById("bikeRackMaxPrice").value = bikeRack.maxPriceEur || 0;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const { settings } = await chrome.storage.sync.get(["settings"]);
  const bikeRack = getBikeRackItem(settings);

  const nextSettings = {
    ...settings,
    vehicle: {
      model: document.getElementById("vehicleModel").value.trim(),
      vin: document.getElementById("vehicleVin").value.trim(),
      notes: document.getElementById("vehicleNotes").value.trim()
    },
    negotiation: {
      ...settings.negotiation,
      maxBudgetEur: Number(document.getElementById("maxBudgetEur").value || 0),
      targetDiscountPercent: Number(document.getElementById("targetDiscountPercent").value || 0),
      alwaysMentionCashPickup: document.getElementById("alwaysMentionCashPickup").checked
    },
    wishlist: settings.wishlist.map((item) => {
      if (item.id !== "bike-rack") return item;
      return {
        ...bikeRack,
        enabled: document.getElementById("bikeRackEnabled").checked,
        primarySearchTerms: textAreaToList(document.getElementById("primarySearchTerms").value),
        secondarySearchTerms: textAreaToList(document.getElementById("secondarySearchTerms").value),
        searchTerms: textAreaToList(document.getElementById("searchTerms").value),
        mustIncludeAny: textAreaToList(document.getElementById("mustIncludeAny").value),
        preferredTerms: textAreaToList(document.getElementById("preferredTerms").value),
        blockedTerms: textAreaToList(document.getElementById("blockedTerms").value),
        maxPriceEur: Number(document.getElementById("bikeRackMaxPrice").value || 0)
      };
    })
  };

  await chrome.storage.sync.set({ settings: nextSettings });
  saveStatus.textContent = "Opgeslagen";
  window.setTimeout(() => {
    saveStatus.textContent = "";
  }, 1600);
});

loadSettings();
