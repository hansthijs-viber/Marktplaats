let state = {
  results: [],
  decisions: {},
  selectedUrl: null
};

const els = {
  summaryLine: document.getElementById("summaryLine"),
  list: document.getElementById("list"),
  detail: document.getElementById("detail"),
  statusFilter: document.getElementById("statusFilter"),
  mountFilter: document.getElementById("mountFilter")
};

function formatEuro(value) {
  if (!value && value !== 0) return "Prijs onbekend";
  return new Intl.NumberFormat("nl-NL", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0
  }).format(value);
}

function getDecision(url) {
  return state.decisions[url]?.status || "undecided";
}

function inferMountType(result) {
  const text = `${result.title} ${result.description}`.toLowerCase();
  if (text.includes("trekhaak")) return "trekhaak";
  if (text.includes("achterklep")) return "achterklep";
  return "onbekend";
}

function getFilteredResults() {
  return state.results.filter((result) => {
    const decision = getDecision(result.url);
    const mountType = inferMountType(result);
    const wantedStatus = els.statusFilter.value;
    const wantedMount = els.mountFilter.value;

    const statusMatch = wantedStatus === "all" || decision === wantedStatus;
    const undecidedMatch = wantedStatus !== "undecided" || decision === "undecided";
    const mountMatch = wantedMount === "all" || mountType === wantedMount;

    return statusMatch && undecidedMatch && mountMatch;
  });
}

function renderList() {
  const results = getFilteredResults();
  els.list.innerHTML = "";

  if (results.length === 0) {
    els.list.innerHTML = "<p class='muted'>Geen resultaten binnen de huidige filters.</p>";
    return;
  }

  results.forEach((result) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = `result-card${state.selectedUrl === result.url ? " active" : ""}`;
    card.innerHTML = `
      <div class="result-top">
        <strong>${result.title}</strong>
        <span class="score-pill">${result.score}/100</span>
      </div>
      <div class="status-row">
        <span>${formatEuro(result.priceEur)}</span>
        <span class="status-pill ${getDecision(result.url)}">${getDecision(result.url)}</span>
      </div>
      <p class="muted">${result.profileLabel} · ${inferMountType(result)}</p>
    `;
    card.addEventListener("click", () => {
      state.selectedUrl = result.url;
      renderList();
      renderDetail();
    });
    els.list.appendChild(card);
  });
}

async function saveDecision(url, status, note) {
  const response = await fetch("/api/decisions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({ url, status, note })
  });
  const payload = await response.json();
  state.decisions = payload.decisions;
  renderList();
  renderDetail();
}

function renderDetail() {
  const result = state.results.find((item) => item.url === state.selectedUrl) || getFilteredResults()[0];
  if (!result) {
    els.detail.innerHTML = "<p class='muted'>Geen detail beschikbaar.</p>";
    return;
  }

  state.selectedUrl = result.url;
  const decision = state.decisions[result.url] || { status: "undecided", note: "" };

  els.detail.innerHTML = `
    <p class="eyebrow">${result.profileLabel}</p>
    <h2>${result.title}</h2>
    <div class="detail-actions">
      <span class="score-pill">${result.score}/100</span>
      <a class="secondary-button" href="${result.url}" target="_blank" rel="noreferrer">Open advertentie</a>
    </div>
    <ul class="detail-meta">
      <li>Prijs: ${formatEuro(result.priceEur)}</li>
      <li>Montagetype: ${inferMountType(result)}</li>
      <li>Zoekquery: ${result.query}</li>
    </ul>
    <h3>Waarom geselecteerd</h3>
    <ul class="reason-list">
      ${result.reasons.map((reason) => `<li>${reason}</li>`).join("")}
    </ul>
    <h3>Status</h3>
    <div class="detail-actions">
      <button id="saveButton" class="primary-button" type="button">Bewaren</button>
      <button id="rejectButton" class="secondary-button" type="button">Afwijzen</button>
      <span class="status-pill ${decision.status}">${decision.status}</span>
    </div>
    <textarea id="noteInput" placeholder="Notitie voor jezelf...">${decision.note || ""}</textarea>
    <div class="detail-actions">
      <button id="noteButton" class="secondary-button" type="button">Notitie opslaan</button>
    </div>
  `;

  document.getElementById("saveButton").addEventListener("click", () => {
    saveDecision(result.url, "saved", document.getElementById("noteInput").value);
  });
  document.getElementById("rejectButton").addEventListener("click", () => {
    saveDecision(result.url, "rejected", document.getElementById("noteInput").value);
  });
  document.getElementById("noteButton").addEventListener("click", () => {
    saveDecision(result.url, decision.status, document.getElementById("noteInput").value);
  });
}

async function load() {
  const response = await fetch("/api/results");
  const payload = await response.json();
  state.results = payload.results || [];
  state.decisions = payload.decisions || {};
  state.selectedUrl = state.results[0]?.url || null;

  els.summaryLine.textContent = payload.generatedAt
    ? `${state.results.length} kandidaten uit de laatste scout-run van ${new Date(payload.generatedAt).toLocaleString("nl-NL")}.`
    : "Nog geen scout-output gevonden. Draai eerst `npm run scout`.";

  renderList();
  renderDetail();
}

els.statusFilter.addEventListener("change", () => {
  renderList();
  renderDetail();
});

els.mountFilter.addEventListener("change", () => {
  renderList();
  renderDetail();
});

load().catch((error) => {
  els.summaryLine.textContent = error.message;
});
