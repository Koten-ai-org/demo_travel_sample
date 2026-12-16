/* TravelPlan — search UI with Zeus API */
(function () {
  const $ = (id) => document.getElementById(id);

  let chatId = null;
  let destinations = [];
  let currentView = "grid";
  let activeFilters = [];
  let activeBudget = null;
  let hasSearched = false;
  let searchController = null;
  let turns = [];
  let activeTurnId = null;
  let pending = null;
  let turnSeq = 0;
  let threads = [];
  let activeThreadKey = null;
  const HISTORY_KEY = "travelplan.threads.v1";
  const WAIT_SLOTS = 15;
  const WAIT_STEP_MS = 1100;
  const WAIT_FLIP_EVERY = 4;
  // Atmosphere only. These photos are not search results and stay out of the place rail.
  const WAIT_PLACES = [
    { name: "Lysefjord", id: 1015, wash: "#0c4a6e" },
    { name: "Sedona", id: 1016, wash: "#9a3412" },
    { name: "Isle of Skye", id: 1018, wash: "#3f6212" },
    { name: "Storm coast", id: 1019, wash: "#1e3a5f" },
    { name: "Annapurna", id: 1036, wash: "#334155" },
    { name: "Forest falls", id: 1039, wash: "#14532d" },
    { name: "Neuschwanstein", id: 1040, wash: "#1e3a8a" },
    { name: "Yosemite", id: 1043, wash: "#3f6212" },
    { name: "Chicago", id: 1067, wash: "#7c2d12" },
    { name: "Alpine lake", id: 128, wash: "#155e75" },
    { name: "The gorge", id: 15, wash: "#1f2937" },
    { name: "High Alps", id: 29, wash: "#334155" },
    { name: "Santorini", id: 49, wash: "#0369a1" },
    { name: "Summit", id: 54, wash: "#1d4ed8" },
    { name: "Chambord", id: 142, wash: "#44403c" },
    { name: "Bruges", id: 164, wash: "#0f766e" },
    { name: "Harbor", id: 211, wash: "#155e75" },
    { name: "Key West", id: 244, wash: "#0e7490" },
    { name: "New York", id: 274, wash: "#1e1b4b" },
    { name: "Rome", id: 322, wash: "#9a3412" },
    { name: "Paris", id: 318, wash: "#44403c" },
    { name: "San Francisco", id: 392, wash: "#9a3412" },
    { name: "Canoe lake", id: 1011, wash: "#0e7490" },
    { name: "Above the clouds", id: 416, wash: "#7c2d12" },
    { name: "Zermatt", id: 866, wash: "#1e3a8a" },
    { name: "Still water", id: 380, wash: "#a16207" },
  ];
  let waitShown = new Set();
  let waitTimer = 0;
  let waitGen = 0;
  let waitFlips = 0;

  const TYPE_KEYWORDS = {
    beach: ["beach", "coast", "island", "tropical", "surf", "ocean", "sea"],
    city: ["city", "urban", "metropolis", "downtown", "capital"],
    mountain: ["mountain", "alps", "hiking", "trek", "peak", "ski", "highland"],
    culture: ["culture", "temple", "museum", "historic", "heritage", "ancient", "art"],
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  }

  function escapeAttr(s) {
    return escapeHtml(s).replace(/'/g, "&#39;");
  }

  function placeholderImage(name) {
    const letter = (name || "?").charAt(0).toUpperCase();
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 600 400">
      <rect fill="#e2e8f0" width="600" height="400"/>
      <text x="300" y="220" text-anchor="middle" font-size="72" fill="#64748b" font-family="sans-serif">${letter}</text>
    </svg>`;
    return "data:image/svg+xml," + encodeURIComponent(svg);
  }

  function inferTypes(dest) {
    const text = `${dest.title} ${dest.location} ${dest.description}`.toLowerCase();
    return Object.entries(TYPE_KEYWORDS)
      .filter(([, words]) => words.some((w) => text.includes(w)))
      .map(([type]) => type);
  }

  function parsePrice(value) {
    if (value == null || value === "") return null;
    if (typeof value === "number" && Number.isFinite(value)) return value;
    const text = String(value).trim();
    if (!text) return null;
    // Prefer the lower bound of ranges like "€70-120" or "190-2500".
    const match = text.replace(/,/g, "").match(/(\d+(?:\.\d+)?)/);
    if (!match) return null;
    const n = Number(match[1]);
    return Number.isFinite(n) ? n : null;
  }

  function isImageUrl(url) {
    if (!url || typeof url !== "string") return false;
    if (url.startsWith("data:image/")) return true;
    return /\.(jpe?g|png|gif|webp|svg)(\?|#|$)/i.test(url);
  }

  /** If description is a JSON hotel blob, unwrap it into flat fields. */
  function unwrapHotelBlob(raw) {
    const out = { ...raw };
    let blob = null;
    const desc = raw.description;
    if (desc && typeof desc === "object" && !Array.isArray(desc)) {
      blob = desc;
    } else if (typeof desc === "string") {
      const t = desc.trim();
      if (t.startsWith("{")) {
        try {
          const parsed = JSON.parse(t);
          if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) blob = parsed;
        } catch (_) {
          /* not JSON */
        }
      }
    }
    if (!blob) return out;

    for (const [k, v] of Object.entries(blob)) {
      if (v == null || v === "" || v === "null") continue;
      if (out[k] == null || out[k] === "" || k === "description") {
        out[k] = v;
      }
    }
    if (typeof out.description === "object") {
      out.description = out.description.description || "";
    } else if (typeof out.description === "string" && out.description.trim().startsWith("{")) {
      try {
        const inner = JSON.parse(out.description);
        out.description = (inner && inner.description) || "";
      } catch (_) {
        out.description = "";
      }
    }
    return out;
  }

  function normalizeResult(raw, index) {
    raw = unwrapHotelBlob(raw || {});
    const title = raw.name || raw.title || "Unknown";
    const location = raw.location || raw.address || "";
    const region = [raw.city, raw.state, raw.country].filter(Boolean).join(", ");
    const tags = Array.isArray(raw.tags)
      ? raw.tags.map(String)
      : typeof raw.tags === "string"
        ? raw.tags.split(",").map((t) => t.trim()).filter(Boolean)
        : [];

    const explicitKind = typeof raw.entity_type === "string"
      ? raw.entity_type
      : typeof raw.type === "string"
        ? raw.type
        : "";
    const imageCandidate = raw.image || raw.image_url || raw.photo || raw.thumbnail || "";
    const priceRaw = raw.price != null && raw.price !== "" ? String(raw.price) : "";
    const dest = {
      id: index + 1,
      nodeId: nodeToken(raw.node_id || raw.id),
      docKey: typeof raw.doc_key === "string" ? raw.doc_key.trim() : "",
      title,
      location,
      region,
      address: raw.address || location || "",
      city: raw.city || "",
      state: raw.state || "",
      country: raw.country || "",
      image: isImageUrl(imageCandidate) ? imageCandidate : "",
      price: parsePrice(raw.price),
      priceLabel: priceRaw,
      url: raw.url || raw.website || raw.link || "",
      rating: raw.rating != null ? Number(raw.rating) : null,
      duration: raw.duration || "",
      type: Array.isArray(raw.type) ? raw.type : inferTypes({ title, location, description: raw.description || "" }),
      tags,
      month: raw.month || "",
      kind: explicitKind,
      description: typeof raw.description === "string" ? raw.description : "",
      lat: null,
      lon: null,
    };
    const coords = readCoords(raw);
    if (coords) {
      dest.lat = coords.lat;
      dest.lon = coords.lon;
    }

    // Never show raw JSON as the card blurb.
    if (dest.description.trim().startsWith("{")) {
      dest.description = "";
    }

    if (!dest.image) {
      dest.image = placeholderImage(title);
    }
    return dest;
  }

  function readCoords(raw) {
    if (!raw || typeof raw !== "object") return null;
    let lat = raw.lat;
    let lon = raw.lon;
    const geo = raw.geo;
    if ((lat == null || lat === "" || lon == null || lon === "") && geo && typeof geo === "object") {
      lat = geo.lat != null ? geo.lat : geo.latitude;
      lon = geo.lon != null ? geo.lon : geo.lng != null ? geo.lng : geo.longitude;
    }
    if (lat == null || lat === "" || lon == null || lon === "") return null;
    lat = typeof lat === "string" ? Number(lat.trim()) : Number(lat);
    lon = typeof lon === "string" ? Number(lon.trim()) : Number(lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
    return { lat: lat, lon: lon };
  }

  function nodeToken(value) {
    const text = String(value || "").trim();
    if (text.startsWith("n_") && text.length > 2) return text;
    if (text.includes("::")) return text;
    return "";
  }

  function formatPriceBadge(dest) {
    if (dest.priceLabel) {
      return `<div class="absolute top-4 right-4 badge badge-primary badge-lg font-medium">${escapeHtml(dest.priceLabel)}</div>`;
    }
    if (dest.price != null) {
      return `<div class="absolute top-4 right-4 badge badge-primary badge-lg font-medium">$${dest.price}</div>`;
    }
    return "";
  }

  function cardDetailsHtml(dest) {
    const lines = [];
    if (dest.address) {
      lines.push(`<div class="text-xs text-neutral-500"><span class="font-semibold text-neutral-600">Address:</span> ${escapeHtml(dest.address)}</div>`);
    }
    const region = dest.region || [dest.city, dest.state, dest.country].filter(Boolean).join(", ");
    if (region && region !== dest.address) {
      lines.push(`<div class="text-xs text-neutral-500"><span class="font-semibold text-neutral-600">Location:</span> ${escapeHtml(region)}</div>`);
    }
    if (dest.priceLabel) {
      lines.push(`<div class="text-xs text-neutral-500"><span class="font-semibold text-neutral-600">Price:</span> ${escapeHtml(dest.priceLabel)}</div>`);
    }
    if (dest.url) {
      const href = escapeAttr(dest.url);
      lines.push(
        `<div class="text-xs text-neutral-500 truncate"><span class="font-semibold text-neutral-600">Website:</span> ` +
          `<a href="${href}" target="_blank" rel="noopener noreferrer" class="link link-primary">${escapeHtml(dest.url)}</a></div>`
      );
    }
    if (!lines.length) return "";
    return `<div class="mt-3 space-y-1">${lines.join("")}</div>`;
  }

  const SEARCH_INPUT_MAX_PX = 230;

  function autosizeSearchInput() {
    const el = $("searchInput");
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, SEARCH_INPUT_MAX_PX)}px`;
  }

  function searchQueryText() {
    return ($("searchInput")?.value || "").trim();
  }

  function searchQueryLabel() {
    return searchQueryText().replace(/\s+/g, " ");
  }

  function isSearchBusy() {
    return searchController != null;
  }

  function waitPhoto(id) {
    return "https://picsum.photos/id/" + id + "/800/600";
  }

  function shufflePlaces(items) {
    const copy = items.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const swap = copy[i];
      copy[i] = copy[j];
      copy[j] = swap;
    }
    return copy;
  }

  function waitCardHtml(place) {
    return '<div class="wait-card" data-name="' + escapeAttr(place.name) + '" style="background:' + place.wash + '">'
      + '<div class="wait-face">'
      + '<img class="wait-photo is-show" alt="" src="' + waitPhoto(place.id) + '">'
      + '<img class="wait-photo" alt="">'
      + '<span class="wait-scrim"></span>'
      + '<span class="wait-name">' + escapeHtml(place.name) + "</span>"
      + "</div></div>";
  }

  function fillWaitMosaic() {
    const root = $("wait-mosaic");
    if (!root) return;
    const deck = shufflePlaces(WAIT_PLACES).slice(0, WAIT_SLOTS);
    waitShown = new Set(deck.map((place) => place.name));
    root.innerHTML = deck.map(waitCardHtml).join("");
  }

  function haltWaitMotion() {
    waitGen += 1;
    if (waitTimer) {
      window.clearInterval(waitTimer);
      waitTimer = 0;
    }
  }

  function waitMotionReduced() {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  function startWaitMotion() {
    haltWaitMotion();
    if (waitMotionReduced()) return;
    const gen = waitGen;
    waitTimer = window.setInterval(() => {
      if (gen !== waitGen) return;
      advanceWaitCard(gen);
    }, WAIT_STEP_MS);
  }

  function applyWaitName(card, place) {
    card.dataset.name = place.name;
    card.style.background = place.wash;
    const name = card.querySelector(".wait-name");
    if (name) name.textContent = place.name;
  }

  function finishWaitCard(card) {
    card.classList.remove("is-changing", "is-flip");
  }

  function swapWaitCard(card, place, gen, flip) {
    const loader = new Image();
    loader.onload = () => {
      if (gen !== waitGen || !card.isConnected) return;
      if (flip) {
        card.classList.add("is-flip");
        window.setTimeout(() => {
          if (gen !== waitGen || !card.isConnected) return;
          const shown = card.querySelector(".wait-photo.is-show");
          if (shown) shown.src = loader.src;
          applyWaitName(card, place);
        }, 430);
        window.setTimeout(() => {
          if (gen !== waitGen || !card.isConnected) return;
          finishWaitCard(card);
        }, 920);
        return;
      }
      const photos = card.querySelectorAll(".wait-photo");
      const shown = card.querySelector(".wait-photo.is-show") || photos[0];
      const hidden = photos[0] === shown ? photos[1] : photos[0];
      if (!hidden || !shown) {
        finishWaitCard(card);
        return;
      }
      hidden.src = loader.src;
      window.requestAnimationFrame(() => {
        if (gen !== waitGen || !card.isConnected) return;
        hidden.classList.add("is-show");
        shown.classList.remove("is-show");
        applyWaitName(card, place);
      });
      window.setTimeout(() => {
        if (gen !== waitGen || !card.isConnected) return;
        finishWaitCard(card);
      }, 940);
    };
    loader.onerror = () => {
      if (gen !== waitGen || !card.isConnected) return;
      applyWaitName(card, place);
      finishWaitCard(card);
    };
    loader.src = waitPhoto(place.id);
  }

  function advanceWaitCard(gen) {
    const root = $("wait-mosaic");
    if (!root) return;
    const cards = Array.from(root.querySelectorAll(".wait-card")).filter((card) => {
      return !card.classList.contains("is-changing");
    });
    if (!cards.length) return;
    const spare = WAIT_PLACES.filter((place) => !waitShown.has(place.name));
    if (!spare.length) return;
    const card = cards[Math.floor(Math.random() * cards.length)];
    const next = spare[Math.floor(Math.random() * spare.length)];
    waitShown.delete(card.dataset.name || "");
    waitShown.add(next.name);
    card.classList.add("is-changing");
    waitFlips += 1;
    swapWaitCard(card, next, gen, waitFlips % WAIT_FLIP_EVERY === 0);
  }

  function setWaitMosaic(on) {
    const col = document.querySelector(".chat-col");
    if (!col) return;
    if (on) {
      fillWaitMosaic();
      col.classList.add("is-waiting");
      startWaitMotion();
      return;
    }
    if (!col.classList.contains("is-waiting")) return;
    col.classList.remove("is-waiting");
    haltWaitMotion();
  }

  function setSearchBusy(busy) {
    const btn = $("search-btn");
    const icon = $("search-btn-icon");
    const cancel = $("search-btn-cancel");
    const input = $("searchInput");
    if (!btn || !input) return;
    input.disabled = busy;
    const label = busy ? "Cancel search" : "Search";
    btn.setAttribute("aria-label", label);
    btn.setAttribute("title", label);
    $("search-form")?.setAttribute("aria-busy", busy ? "true" : "false");
    btn.classList.toggle("is-cancel", busy);
    btn.classList.toggle("btn-error", busy);
    btn.classList.toggle("btn-primary", !busy);
    icon?.classList.toggle("hidden", busy);
    cancel?.classList.toggle("hidden", !busy);
    setWaitMosaic(busy);
  }

  function cancelSearch() {
    const controller = searchController;
    if (!controller) return;
    searchController = null;
    setSearchBusy(false);
    controller.abort();
  }

  function showError(msg) {
    const el = $("error-alert");
    if (!el) return;
    el.textContent = msg;
    el.classList.remove("hidden");
  }

  function hideError() {
    $("error-alert")?.classList.add("hidden");
  }

  function showSummary(text) {
    const block = $("summary-block");
    const textEl = $("summary-text");
    if (!block || !textEl) return;
    if (!text) {
      block.classList.add("hidden");
      return;
    }
    textEl.textContent = text;
    block.classList.remove("hidden");
  }

  function createCard(dest) {
    const img = escapeAttr(dest.image);
    const priceBadge = formatPriceBadge(dest);
    const rating = dest.rating != null
      ? `<div class="flex items-center gap-1 text-amber-500 text-sm font-medium">★ ${dest.rating}</div>`
      : "";
    const tags = dest.tags.length
      ? `<div class="flex flex-wrap gap-1 mt-4">${dest.tags.map((tag) => `<div class="badge badge-sm badge-neutral">${escapeHtml(tag)}</div>`).join("")}</div>`
      : "";
    const duration = dest.duration
      ? `<div class="text-xs text-neutral-500">${escapeHtml(dest.duration)}</div>`
      : "<div></div>";
    const subtitle = dest.location || dest.region || "";

    return `
      <div class="card bg-base-100 shadow-sm hover:shadow-xl border border-base-200 overflow-hidden group">
        <figure class="relative h-56">
          <img src="${img}" class="card-img w-full h-full object-cover" alt="${escapeAttr(dest.title)}"
               loading="lazy" onerror="this.src='${placeholderImage(dest.title)}'">
          ${priceBadge}
        </figure>
        <div class="card-body p-5">
          <div class="flex justify-between items-start gap-2">
            <div>
              <h3 class="font-bold text-lg leading-tight">${escapeHtml(dest.title)}</h3>
              ${subtitle ? `<p class="text-sm text-neutral-500">${escapeHtml(subtitle)}</p>` : ""}
            </div>
            ${rating}
          </div>
          <p class="text-sm text-neutral-600 line-clamp-3 mt-2">${escapeHtml(dest.description || "No description available.")}</p>
          ${cardDetailsHtml(dest)}
          ${tags}
          <div class="card-actions justify-between items-center mt-6">
            ${duration}
            <button type="button" data-book-id="${dest.id}" class="btn btn-primary btn-sm">Book Now</button>
          </div>
        </div>
      </div>
    `;
  }

  function createListItem(dest) {
    const img = escapeAttr(dest.image);
    const price = dest.priceLabel
      ? `<div class="text-xl font-semibold text-primary">${escapeHtml(dest.priceLabel)}</div>`
      : dest.price != null
        ? `<div class="text-2xl font-semibold text-primary">$${dest.price}</div>`
        : "";
    const duration = dest.duration
      ? `<div class="text-xs text-neutral-500">${escapeHtml(dest.duration)}</div>`
      : "";
    const rating = dest.rating != null
      ? `<div class="flex items-center gap-1"><span class="text-amber-500">★</span><span class="font-medium">${dest.rating}</span></div>`
      : "";
    const tags = dest.tags.length
      ? `<div class="flex gap-1">${dest.tags.map((tag) => `<span class="text-xs badge badge-neutral">${escapeHtml(tag)}</span>`).join("")}</div>`
      : "";
    const subtitle = dest.location || dest.region || "";

    return `
      <div class="flex flex-col sm:flex-row gap-6 bg-base-100 border border-base-200 rounded-3xl p-4 hover:shadow-md transition-all">
        <img src="${img}" class="w-full sm:w-52 h-40 object-cover rounded-2xl shrink-0" alt="${escapeAttr(dest.title)}"
             loading="lazy" onerror="this.src='${placeholderImage(dest.title)}'">
        <div class="flex-1 flex flex-col min-w-0">
          <div class="flex justify-between gap-4">
            <div>
              <h3 class="font-bold text-xl">${escapeHtml(dest.title)}</h3>
              ${subtitle ? `<p class="text-neutral-500">${escapeHtml(subtitle)}</p>` : ""}
            </div>
            <div class="text-right shrink-0">
              ${price}
              ${duration}
            </div>
          </div>
          <p class="flex-1 text-neutral-600 mt-2 line-clamp-3">${escapeHtml(dest.description || "No description available.")}</p>
          ${cardDetailsHtml(dest)}
          <div class="flex flex-wrap items-center justify-between gap-3 mt-auto pt-3">
            <div class="flex items-center gap-4">
              ${rating}
              ${tags}
            </div>
            <button type="button" data-book-id="${dest.id}" class="btn btn-primary btn-sm sm:btn-md">Plan This Trip</button>
          </div>
        </div>
      </div>
    `;
  }

  function updateResultsHeader(filtered, query) {
    const title = $("resultsTitle");
    const count = $("resultsCount");
    if (!title || !count) return;

    if (!hasSearched) {
      title.textContent = "Discover Destinations";
      count.textContent = "Search above to find your next adventure";
      return;
    }

    title.textContent = query ? `Results for "${query}"` : "All Destinations";
    const n = filtered.length;
    count.textContent = `${n} place${n === 1 ? "" : "s"} found`;
  }

  function setView(view) {
    currentView = view;
    $("gridBtn")?.classList.toggle("btn-active", view === "grid");
    $("listBtn")?.classList.toggle("btn-active", view === "list");
    $("resultsGrid")?.classList.toggle("hidden", view !== "grid");
    $("resultsList")?.classList.toggle("hidden", view !== "list");
  }

  function renderResults(filteredDestinations) {
    const gridContainer = $("resultsGrid");
    const listContainer = $("resultsList");
    const emptyState = $("emptyState");
    const noResultsState = $("noResultsState");
    const query = searchQueryLabel();

    if (!gridContainer || !listContainer) return;

    gridContainer.innerHTML = "";
    listContainer.innerHTML = "";

    if (!hasSearched) {
      emptyState?.classList.remove("hidden");
      noResultsState?.classList.add("hidden");
      gridContainer.classList.add("hidden");
      listContainer.classList.add("hidden");
      updateResultsHeader([], query);
      return;
    }

    emptyState?.classList.add("hidden");
    updateResultsHeader(filteredDestinations, query);

    if (filteredDestinations.length === 0) {
      noResultsState?.classList.remove("hidden");
      gridContainer.classList.add("hidden");
      listContainer.classList.add("hidden");
      return;
    }

    noResultsState?.classList.add("hidden");
    if (currentView === "grid") {
      gridContainer.classList.remove("hidden");
      listContainer.classList.add("hidden");
    } else {
      gridContainer.classList.add("hidden");
      listContainer.classList.remove("hidden");
    }

    filteredDestinations.forEach((dest) => {
      gridContainer.innerHTML += createCard(dest);
      listContainer.innerHTML += createListItem(dest);
    });

    gridContainer.querySelectorAll("[data-book-id]").forEach((btn) => {
      btn.addEventListener("click", () => bookTrip(Number(btn.dataset.bookId)));
    });
    listContainer.querySelectorAll("[data-book-id]").forEach((btn) => {
      btn.addEventListener("click", () => bookTrip(Number(btn.dataset.bookId)));
    });
  }

  function filterResults() {
    const monthFilter = $("monthFilter")?.value || "";

    // Local filters only (type / budget / month / sort). The search input is the
    // agent query, not a substring match against card titles — applying it emptied
    // the grid after NL searches like "Nearest hotels to Paris airports".
    let filtered = destinations;

    if (activeFilters.length > 0) {
      filtered = filtered.filter((dest) => dest.type.some((t) => activeFilters.includes(t)));
    }

    if (activeBudget != null) {
      filtered = filtered.filter((dest) => dest.price == null || dest.price <= activeBudget);
    }

    if (monthFilter) {
      filtered = filtered.filter((dest) => !dest.month || dest.month === monthFilter);
    }

    const sortMode = $("sortSelect")?.value || "relevance";
    filtered = [...filtered];
    if (sortMode === "price-low") {
      filtered.sort((a, b) => (a.price ?? Infinity) - (b.price ?? Infinity));
    } else if (sortMode === "price-high") {
      filtered.sort((a, b) => (b.price ?? -1) - (a.price ?? -1));
    } else if (sortMode === "rating") {
      filtered.sort((a, b) => (b.rating ?? -1) - (a.rating ?? -1));
    }

    renderResults(filtered);
  }

  function toggleFilter(btn) {
    const filterValue = btn.getAttribute("data-filter");
    if (!filterValue) return;

    if (activeFilters.includes(filterValue)) {
      activeFilters = activeFilters.filter((f) => f !== filterValue);
      btn.classList.remove("badge-primary", "text-white");
      btn.classList.add("badge-outline");
    } else {
      activeFilters.push(filterValue);
      btn.classList.add("badge-primary", "text-white");
      btn.classList.remove("badge-outline");
    }
    filterResults();
  }

  function toggleBudget(btn) {
    const maxPrice = parseInt(btn.getAttribute("data-max"), 10);
    document.querySelectorAll(".budget-btn").forEach((b) => {
      b.classList.remove("btn-primary", "text-white");
      b.classList.add("btn-outline");
    });

    if (activeBudget === maxPrice) {
      activeBudget = null;
    } else {
      activeBudget = maxPrice;
      btn.classList.add("btn-primary", "text-white");
      btn.classList.remove("btn-outline");
    }
    filterResults();
  }

  function resetFilters() {
    activeFilters = [];
    activeBudget = null;

    document.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.classList.remove("badge-primary", "text-white");
      btn.classList.add("badge-outline");
    });
    document.querySelectorAll(".budget-btn").forEach((btn) => {
      btn.classList.remove("btn-primary", "text-white");
      btn.classList.add("btn-outline");
    });
    if ($("monthFilter")) $("monthFilter").value = "";
    filterResults();
  }

  function resetAll() {
    if ($("searchInput")) {
      $("searchInput").value = "";
      autosizeSearchInput();
    }
    resetFilters();
    if (!hasSearched) renderResults([]);
  }

  function bookTrip(id) {
    const dest = destinations.find((d) => d.id === id);
    if (dest) {
      alert(`🎉 Trip to ${dest.title} booked!\n\n(This is a demo — in a real app this would open the booking flow.)`);
    }
  }

  function pageDebugEnabled() {
    try {
      const raw = new URLSearchParams(window.location.search).get("debug");
      if (raw == null || raw === "") return false;
      return ["1", "true", "yes", "on"].includes(String(raw).trim().toLowerCase());
    } catch (_) {
      return false;
    }
  }

  function searchApiUrl() {
    return pageDebugEnabled() ? "/api/search?debug=true" : "/api/search?view=chat";
  }

  function canonicalKind(value) {
    const text = String(value || "").toLowerCase();
    if (!text) return "";
    if (text.includes("hotel")) return "Hotel";
    if (text.includes("landmark") || text.includes("destination")) return "Landmark";
    if (text.includes("airport")) return "Airport";
    if (text.includes("airline")) return "Airline";
    if (text.includes("route")) return "Route";
    return "";
  }

  function kindFromKey(value) {
    const text = String(value || "").toLowerCase();
    if (text.includes("landmark_")) return "Landmark";
    if (text.includes("hotel_")) return "Hotel";
    if (text.includes("airport_")) return "Airport";
    if (text.includes("airline_")) return "Airline";
    if (text.includes("route_")) return "Route";
    return "";
  }

  function placeKind(dest) {
    const fromKey = kindFromKey(dest.docKey) || kindFromKey(dest.nodeId);
    if (fromKey) return fromKey;
    if (dest.kindFromDoc) return canonicalKind(dest.kind);
    const explicit = canonicalKind(dest.kind);
    if (explicit && explicit !== "Hotel") return explicit;
    return "";
  }

  function pinColor(kind) {
    if (kind === "Hotel") return "#6d28d9";
    if (kind === "Landmark") return "#047857";
    if (kind === "Airport" || kind === "Airline") return "#0369a1";
    if (kind === "Route") return "#b45309";
    return "#57534e";
  }

  function pinClass(kind) {
    if (kind === "Hotel") return "pin-hotel";
    if (kind === "Landmark") return "pin-landmark";
    if (kind === "Airport" || kind === "Airline") return "pin-airport";
    if (kind === "Route") return "pin-route";
    return "pin-other";
  }

  function pinIcon(kind) {
    const color = pinColor(kind);
    const html = '<svg xmlns="http://www.w3.org/2000/svg" width="28" height="40" viewBox="0 0 28 40" aria-hidden="true">'
      + '<path fill="' + color + '" stroke="#fff" stroke-width="1.5" d="M14 1C7.2 1 2 6.4 2 13.4 2 22.2 14 38 14 38s12-15.8 12-24.6C26 6.4 20.8 1 14 1z"/>'
      + '<circle cx="14" cy="13.2" r="4.2" fill="#fff"/></svg>';
    return window.L.divIcon({
      className: "place-pin",
      html: html,
      iconSize: [28, 40],
      iconAnchor: [14, 38],
      tooltipAnchor: [0, -30],
    });
  }

  function plainAnswerHtml(src) {
    const escaped = escapeHtml(src);
    const withBold = escaped.replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>");
    return withBold.split(/\n{2,}/).map((block) => {
      const lines = block.split("\n");
      const items = lines.filter((line) => line.trim());
      if (items.length && items.every((line) => /^\s*[-*]\s+/.test(line))) {
        return "<ul>" + items.map((line) => "<li>" + line.replace(/^\s*[-*]\s+/, "") + "</li>").join("") + "</ul>";
      }
      return "<p>" + lines.join("<br>") + "</p>";
    }).join("");
  }

  function markdownToHtml(src) {
    const parse = window.marked && window.marked.parse;
    const purify = window.DOMPurify;
    if (typeof parse !== "function" || !purify || typeof purify.sanitize !== "function") return "";
    let html = "";
    try {
      html = parse(src, { async: false, gfm: true, breaks: true });
    } catch (_) {
      return "";
    }
    if (!html || typeof html !== "string") return "";
    try {
      return purify.sanitize(html, { USE_PROFILES: { html: true } });
    } catch (_) {
      return "";
    }
  }

  function renderAnswerHtml(text) {
    const src = String(text || "").trim();
    if (!src) return "<p class=\"pending-note\">No written reply. The places for this search are on the left.</p>";
    return markdownToHtml(src) || plainAnswerHtml(src);
  }

  function miniTileHtml(dest) {
    const kind = placeKind(dest);
    const kindClass = kind === "Hotel" ? "ht" : kind === "Airport" || kind === "Airline" ? "ap" : kind === "Route" ? "rt" : "lm";
    const kindHtml = kind
      ? `<span class="mini-kind ${kindClass}">${escapeHtml(kind)}</span>`
      : "";
    const where = dest.region || dest.location || dest.address || "";
    const letter = escapeHtml((dest.title || "?").charAt(0).toUpperCase());
    return '<button type="button" class="mini-tile" data-place="1"'
      + ' data-node-id="' + escapeAttr(dest.nodeId || "") + '"'
      + ' data-doc-key="' + escapeAttr(dest.docKey || "") + '"'
      + ' data-name="' + escapeAttr(dest.title || "") + '"'
      + ' data-kind="' + escapeAttr(kind || dest.kind || "") + '"'
      + ' data-city="' + escapeAttr(dest.city || "") + '">'
      + `<div class="mini-av">${letter}</div><div>${kindHtml}<h3>${escapeHtml(dest.title)}</h3>${where ? `<p>${escapeHtml(where)}</p>` : ""}</div></button>`;
  }

  function loadThreads() {
    try {
      const raw = JSON.parse(sessionStorage.getItem(HISTORY_KEY) || "[]");
      threads = Array.isArray(raw) ? raw.filter((row) => row && row.key && Array.isArray(row.turns)) : [];
    } catch (_) {
      threads = [];
    }
  }

  function historyItemHtml(row) {
    const count = row.turns.length;
    const label = count === 1 ? "1 reply" : count + " replies";
    const current = row.key === activeThreadKey ? " is-current" : "";
    return '<button type="button" class="history-item' + current + '" data-thread="' + escapeAttr(row.key) + '"><strong>'
      + escapeHtml(row.title || "Chat") + "</strong><small>" + label + "</small></button>";
  }

  function threadTitleText() {
    const row = threads.find((item) => item.key === activeThreadKey);
    if (row && row.title) return row.title;
    const live = (pending && pending.query) || (turns[0] && turns[0].query) || "";
    const title = String(live).replace(/\s+/g, " ").trim();
    return title ? title.slice(0, 80) : "New chat";
  }

  function renderHistory() {
    const html = threads.map(historyItemHtml).join("");
    const root = $("chat-history");
    const list = $("chat-history-list");
    if (root && list) {
      if (!threads.length) {
        root.classList.add("hidden");
        list.innerHTML = "";
      } else {
        root.classList.remove("hidden");
        list.innerHTML = html;
      }
    }
    const menu = $("chat-thread-menu");
    if (menu) menu.innerHTML = html || '<p class="history-empty">No earlier chats yet.</p>';
    const title = $("chat-thread-title");
    if (title) title.textContent = threadTitleText();
  }

  function closeThreadMenu() {
    $("chat-thread-menu")?.classList.add("hidden");
    $("history-toggle")?.setAttribute("aria-expanded", "false");
  }

  function toggleThreadMenu() {
    const menu = $("chat-thread-menu");
    if (!menu) return;
    menu.classList.toggle("hidden");
    $("history-toggle")?.setAttribute("aria-expanded", menu.classList.contains("hidden") ? "false" : "true");
  }

  function startNewChat() {
    if (isSearchBusy()) {
      pending = null;
      cancelSearch();
    }
    persistThreads();
    turns = [];
    activeTurnId = null;
    chatId = null;
    pending = null;
    activeThreadKey = `th-${Date.now().toString(36)}`;
    turnSeq = 0;
    hasSearched = false;
    enterChatMode();
    renderChat();
    paintTiles(null);
    renderHistory();
    closeThreadMenu();
    const input = $("searchInput");
    if (input) {
      input.value = "";
      input.disabled = false;
      autosizeSearchInput();
      input.focus();
    }
  }

  function persistThreads() {
    if (activeThreadKey && turns.length) {
      const title = String(turns[0].query || "Chat").replace(/\s+/g, " ").slice(0, 80);
      const row = {
        key: activeThreadKey,
        chatId: chatId || null,
        title,
        updated: Date.now(),
        turns: turns.map((turn) => ({
          id: turn.id,
          query: turn.query,
          answer: turn.answer || "",
          results: (turn.results || []).map((dest) => ({
            title: dest.title,
            description: dest.description || "",
            location: dest.location || "",
            region: dest.region || "",
            address: dest.address || "",
            city: dest.city || "",
            kind: dest.kind || "",
            url: dest.url || "",
            nodeId: dest.nodeId || "",
            docKey: dest.docKey || "",
            lat: Number.isFinite(dest.lat) ? dest.lat : null,
            lon: Number.isFinite(dest.lon) ? dest.lon : null,
            kindFromDoc: dest.kindFromDoc ? 1 : 0,
          })),
        })),
      };
      threads = [row, ...threads.filter((item) => item.key !== activeThreadKey)].slice(0, 12);
    }
    try {
      sessionStorage.setItem(HISTORY_KEY, JSON.stringify(threads));
    } catch (_) {}
    renderHistory();
  }

  function openHistory(key) {
    if (isSearchBusy()) return;
    const row = threads.find((item) => item.key === key);
    if (!row) return;
    activeThreadKey = row.key;
    chatId = row.chatId || null;
    turns = row.turns.map((turn) => ({
      id: turn.id,
      query: turn.query,
      answer: turn.answer || "",
      results: Array.isArray(turn.results) ? turn.results : [],
    }));
    turnSeq = turns.length;
    activeTurnId = turns.length ? turns[turns.length - 1].id : null;
    hasSearched = turns.length > 0;
    enterChatMode();
    renderChat();
    paintTiles(turns.find((turn) => turn.id === activeTurnId) || null);
    renderHistory();
    const log = $("chat-log");
    if (log) log.scrollTop = log.scrollHeight;
  }

  function enterChatMode() {
    if (document.body.classList.contains("is-chat")) return;
    document.body.classList.add("is-chat");
    const form = $("search-form");
    const dock = $("composer-dock");
    if (form && dock) dock.appendChild(form);
    autosizeSearchInput();
  }

  function leaveChatMode() {
    document.body.classList.remove("is-chat");
    const form = $("search-form");
    const home = $("composer-home");
    if (form && home) home.appendChild(form);
    autosizeSearchInput();
    persistThreads();
  }

  function clipLabel(text, max) {
    const clean = String(text || "").replace(/\s+/g, " ").trim();
    if (clean.length <= max) return clean;
    const sliced = clean.slice(0, max - 1);
    const space = sliced.lastIndexOf(" ");
    const base = space > 8 ? sliced.slice(0, space) : sliced;
    return base.trim() + "…";
  }

  function activeTurn() {
    return turns.find((turn) => turn.id === activeTurnId) || turns[turns.length - 1] || null;
  }

  function questionForPlace(name, kind) {
    const turn = activeTurn();
    const places = (turn && turn.results) || [];
    const hotel = places.find((dest) => placeKind(dest) === "Hotel" && dest.title && dest.title !== name);
    const other = places.find((dest) => dest.title && dest.title !== name);
    if (hotel) return "How do I get from " + name + " to " + hotel.title + "?";
    if (other) return "How do I get from " + name + " to " + other.title + "?";
    if (canonicalKind(kind) === "Hotel") return "What is it like to stay at " + name + ", and what is nearby?";
    return "Tell me more about " + name + " and the best way to visit.";
  }

  function nextSteps(turn) {
    const places = ((turn && turn.results) || []).filter((dest) => dest && dest.title);
    const hotel = places.find((dest) => placeKind(dest) === "Hotel");
    const spot = places.find((dest) => dest.title && dest !== hotel);
    const topic = clipLabel(turn && turn.query, 90);
    const steps = [];
    if (hotel && spot) {
      steps.push({
        label: "Get there",
        query: "How do I get from " + spot.title + " to " + hotel.title + "?",
      });
    } else if (places.length >= 2) {
      steps.push({
        label: "Get there",
        query: "How do I get from " + places[0].title + " to " + places[1].title + "?",
      });
    }
    if (places.length) {
      const list = places.slice(0, 4).map((dest) => dest.title).join(", ");
      steps.push({
        label: "Plan the day",
        query: "Plan a walking order for " + list + ".",
      });
    } else if (topic) {
      steps.push({
        label: "Plan the day",
        query: "Turn this into a one-day plan: " + topic,
      });
    }
    const focus = spot || hotel || places[0];
    if (focus) {
      steps.push({
        label: "More about " + clipLabel(focus.title, 28),
        query: "Tell me more about " + focus.title + ": what to see, when to go, and what to skip.",
      });
    } else if (topic) {
      steps.push({
        label: "Add a hotel",
        query: "Suggest a hotel that fits this trip: " + topic,
      });
    }
    if (steps.length < 3 && topic) {
      steps.push({
        label: "What to skip",
        query: "What should I skip if I only have one day for this: " + topic + "?",
      });
    }
    if (steps.length < 3) {
      steps.push({
        label: "A quieter pick",
        query: "Which of these is quieter, and which should I skip if time is short?",
      });
    }
    const seen = {};
    const unique = [];
    steps.forEach((step) => {
      if (!step.query || seen[step.query]) return;
      seen[step.query] = true;
      unique.push(step);
    });
    return unique.slice(0, 3);
  }

  function nextStepButtons(turn) {
    return nextSteps(turn).map((step) => {
      return '<button type="button" class="next-step" data-next-query="' + escapeAttr(step.query)
        + '" title="' + escapeAttr(step.query) + '">' + escapeHtml(step.label) + "</button>";
    }).join("");
  }

  function nextStepsHtml(turn) {
    const buttons = nextStepButtons(turn);
    if (!buttons) return "";
    return '<div class="next-steps" role="group" aria-label="Next steps"><span class="next-steps-label">Next</span>'
      + buttons + "</div>";
  }

  function refreshNextSteps(turn) {
    if (!turn) return;
    const host = document.querySelector('.turn-assist[data-turn-id="' + turn.id + '"] .next-steps');
    if (!host) return;
    host.innerHTML = '<span class="next-steps-label">Next</span>' + nextStepButtons(turn);
  }

  function useComposer(text, send) {
    const query = String(text || "").trim();
    if (!query || isSearchBusy()) return;
    const input = $("searchInput");
    if (!input) return;
    enterChatMode();
    input.disabled = false;
    input.value = query;
    autosizeSearchInput();
    input.focus();
    try {
      input.setSelectionRange(query.length, query.length);
    } catch (_) {}
    if (send) performSearch();
  }

  function askAboutOpenPlace() {
    const title = $("place-title");
    const kindEl = $("place-kind");
    const name = (title && title.textContent ? title.textContent : "").trim();
    const kind = (kindEl && kindEl.textContent ? kindEl.textContent : "").trim();
    if (!name || name === "Place") return;
    const question = questionForPlace(name, kind);
    closePlace();
    useComposer(question, false);
  }

  function renderChat() {
    const log = $("chat-log");
    if (!log) return;
    const parts = turns.map((turn) => {
      const active = turn.id === activeTurnId ? " is-active" : "";
      return '<article class="turn">'
        + '<div class="turn-who right">you</div>'
        + '<div class="you-bubble">' + escapeHtml(turn.query) + "</div>"
        + '<div class="turn-who">assistant</div>'
        + '<div class="turn-assist' + active + '" data-turn-id="' + escapeAttr(turn.id) + '">'
        + shareBarHtml(turn.id)
        + '<div class="assist-body">' + renderAnswerHtml(turn.answer) + "</div>"
        + nextStepsHtml(turn)
        + "</div></article>";
    });
    if (pending) {
      parts.push(
        '<article class="turn">'
        + '<div class="turn-who right">you</div>'
        + '<div class="you-bubble">' + escapeHtml(pending.query) + "</div>"
        + '<div class="turn-who">assistant</div>'
        + '<div class="turn-assist is-active"><p class="pending-note">Looking through Zeus…</p>'
        + '<p class="mosaic-caption">A few places while we look.</p></div>'
        + "</article>"
      );
    }
    if (!parts.length) {
      parts.push('<p class="chat-empty">Ask about a place. Hotels and landmarks for that reply show on the left.</p>');
    }
    log.innerHTML = parts.join("");
    log.scrollTop = log.scrollHeight;
  }

  let tileView = "list";
  let tileMap = null;
  let tileMapToken = 0;

  function configureLeaflet() {
    const icons = window.L && window.L.Icon && window.L.Icon.Default;
    if (!icons || icons._travelReady) return;
    icons.imagePath = "https://unpkg.com/leaflet@1.9.4/dist/images/";
    icons._travelReady = true;
  }

  function osmTiles() {
    return window.L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: "&copy; OpenStreetMap",
    });
  }

  function destroyTileMap() {
    if (!tileMap) return;
    tileMap.remove();
    tileMap = null;
  }

  function setTileNote(text) {
    const note = $("tile-map-note");
    if (!note) return;
    note.textContent = text || "";
    note.classList.toggle("hidden", !text || tileView !== "map");
  }

  async function mapPool(items, limit, worker) {
    const queue = items.slice();
    const width = Math.min(limit, queue.length);
    const runners = [];
    for (let i = 0; i < width; i += 1) {
      runners.push((async () => {
        while (queue.length) {
          const item = queue.shift();
          await worker(item);
        }
      })());
    }
    await Promise.all(runners);
  }

  async function fillCoords(results) {
    const pending = results.filter((dest) => {
      return !dest.factsChecked && (dest.title || dest.nodeId || dest.docKey);
    }).slice(0, 20);
    await mapPool(pending, 4, async (dest) => {
      try {
        const res = await fetch("/api/place", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            node_id: dest.nodeId || "",
            doc_key: dest.docKey || "",
            name: dest.title || "",
            entity_type: placeKind(dest) || "",
            city: dest.city || "",
          }),
        });
        const data = await res.json();
        const coords = res.ok ? readCoords(data) : null;
        if (coords) {
          dest.lat = coords.lat;
          dest.lon = coords.lon;
          dest.coordMiss = false;
        } else {
          dest.coordMiss = true;
        }
        if (res.ok && data && data.entity_type) {
          dest.kind = data.entity_type;
          dest.kindFromDoc = true;
        }
        if (res.ok && data && typeof data.doc_key === "string" && data.doc_key && !dest.docKey) {
          dest.docKey = data.doc_key;
        }
        dest.factsChecked = true;
      } catch (_) {
        dest.coordMiss = true;
        dest.factsChecked = true;
      }
    });
  }

  let factsPromise = null;
  let factsTurnId = null;

  function factsFor(turn) {
    const results = turn && Array.isArray(turn.results) ? turn.results : [];
    const pending = results.filter((dest) => !dest.factsChecked && (dest.title || dest.nodeId || dest.docKey));
    if (!pending.length) return Promise.resolve();
    if (factsPromise && factsTurnId === turn.id) return factsPromise;
    factsTurnId = turn.id;
    factsPromise = fillCoords(pending.slice(0, 20)).finally(() => {
      if (factsTurnId === turn.id) factsPromise = null;
    });
    return factsPromise;
  }

  function updateTileBadges(turn) {
    const grid = $("tile-grid");
    if (!grid || !turn || tileView !== "list") return;
    const top = grid.scrollTop;
    grid.innerHTML = turn.results.map(miniTileHtml).join("");
    grid.scrollTop = top;
  }

  function paintLegend(results) {
    const legend = $("tile-map-legend");
    if (!legend) return;
    const kinds = [];
    results.forEach((dest) => {
      const kind = placeKind(dest);
      if (kind && kinds.indexOf(kind) === -1) kinds.push(kind);
    });
    if (!kinds.length || tileView !== "map") {
      legend.innerHTML = "";
      legend.classList.add("hidden");
      return;
    }
    legend.innerHTML = kinds.map((kind) => {
      return '<span><i class="' + pinClass(kind) + '"></i>' + escapeHtml(kind) + "</span>";
    }).join("");
    legend.classList.remove("hidden");
  }

  function rememberCoords(dataset, coords, data) {
    const turn = turns.find((item) => item.id === activeTurnId);
    if (!turn || !Array.isArray(turn.results)) return;
    const dest = turn.results.find((item) => {
      if (dataset.docKey && item.docKey === dataset.docKey) return true;
      return dataset.name && item.title === dataset.name;
    });
    if (!dest) return;
    if (coords) {
      dest.lat = coords.lat;
      dest.lon = coords.lon;
      dest.coordMiss = false;
    }
    if (data && data.entity_type) {
      dest.kind = data.entity_type;
      dest.kindFromDoc = true;
      dest.factsChecked = true;
    }
    if (data && typeof data.doc_key === "string" && data.doc_key && !dest.docKey) {
      dest.docKey = data.doc_key;
    }
    if (tileView === "list") updateTileBadges(turn);
    refreshNextSteps(turn);
  }

  async function renderTileMap() {
    const token = ++tileMapToken;
    const host = $("tile-map");
    destroyTileMap();
    if (!host) return;
    const turn = turns.find((item) => item.id === activeTurnId);
    const results = turn && Array.isArray(turn.results) ? turn.results : [];
    if (!results.length) {
      host.replaceChildren();
      const empty = document.createElement("p");
      empty.className = "tile-empty";
      empty.textContent = "No places for this reply.";
      host.appendChild(empty);
      setTileNote("");
      return;
    }
    configureLeaflet();
    if (!window.L) {
      host.replaceChildren();
      setTileNote("Map did not load. Use List to see the places.");
      return;
    }
    host.replaceChildren();
    setTileNote("Looking up coordinates…");
    const turnForFacts = turns.find((item) => item.id === activeTurnId);
    await factsFor(turnForFacts);
    if (token !== tileMapToken || tileView !== "map") return;
    const placed = results.filter((dest) => readCoords(dest));
    const missing = results.length - placed.length;
    if (!placed.length) {
      setTileNote("None of these places have coordinates.");
      return;
    }
    const map = window.L.map(host);
    osmTiles().addTo(map);
    const bounds = [];
    placed.forEach((dest) => {
      const coords = readCoords(dest);
      const kind = placeKind(dest);
      const marker = window.L.marker([coords.lat, coords.lon], { icon: pinIcon(kind) }).addTo(map);
      marker.bindTooltip((dest.title || "Place") + (kind ? " · " + kind : ""));
      marker.on("click", () => {
        openPlace({
          nodeId: dest.nodeId || "",
          docKey: dest.docKey || "",
          name: dest.title || "",
          kind: kind || "",
          city: dest.city || "",
        });
      });
      bounds.push([coords.lat, coords.lon]);
    });
    if (bounds.length === 1) map.setView(bounds[0], 13);
    else map.fitBounds(bounds, { padding: [24, 24] });
    tileMap = map;
    paintLegend(results);
    setTileNote(missing ? missing + (missing === 1 ? " place has no coordinates." : " places have no coordinates.") : "");
    window.requestAnimationFrame(() => {
      if (tileMap === map) map.invalidateSize();
    });
  }

  function setTileView(mode) {
    tileView = mode === "map" ? "map" : "list";
    const listBtn = $("tile-view-list");
    const mapBtn = $("tile-view-map");
    if (listBtn) listBtn.setAttribute("aria-pressed", tileView === "list" ? "true" : "false");
    if (mapBtn) mapBtn.setAttribute("aria-pressed", tileView === "map" ? "true" : "false");
    $("tile-grid")?.classList.toggle("hidden", tileView === "map");
    $("tile-map")?.classList.toggle("hidden", tileView !== "map");
    if (tileView === "map") renderTileMap();
    else {
      tileMapToken += 1;
      destroyTileMap();
      setTileNote("");
      const legend = $("tile-map-legend");
      if (legend) {
        legend.innerHTML = "";
        legend.classList.add("hidden");
      }
    }
  }

  function paintTiles(turn) {
    const grid = $("tile-grid");
    const sub = $("tile-rail-sub");
    if (!grid) return;
    if (sub) sub.textContent = turn ? turn.query : "Send a search to see places";
    if (!turn || !turn.results.length) {
      grid.innerHTML = "<p class=\"tile-empty\">No places for this reply.</p>";
    } else {
      grid.innerHTML = turn.results.map(miniTileHtml).join("");
    }
    if (tileView === "map") renderTileMap();
    else if (turn) {
      factsFor(turn).then(() => {
        if (activeTurnId !== turn.id) return;
        if (tileView === "list") updateTileBadges(turn);
        refreshNextSteps(turn);
        persistThreads();
      });
    }
  }

  function showTurnTiles(id) {
    if (!id || id === activeTurnId) return;
    const turn = turns.find((item) => item.id === id);
    if (!turn) return;
    const grid = $("tile-grid");
    activeTurnId = id;
    const apply = () => {
      paintTiles(turn);
      document.querySelectorAll(".turn-assist").forEach((el) => {
        el.classList.toggle("is-active", el.dataset.turnId === id);
      });
      grid?.classList.remove("is-fading");
    };
    if (!grid) {
      apply();
      return;
    }
    grid.classList.add("is-fading");
    window.setTimeout(apply, 160);
  }

  function visibleTurnId() {
    const root = $("chat-log");
    if (!root) return null;
    const box = root.getBoundingClientRect();
    const mid = box.top + box.height / 2;
    let best = null;
    let bestDist = Infinity;
    root.querySelectorAll(".turn-assist[data-turn-id]").forEach((el) => {
      const rect = el.getBoundingClientRect();
      if (rect.bottom < box.top || rect.top > box.bottom) return;
      const center = (rect.top + rect.bottom) / 2;
      const dist = Math.abs(center - mid);
      if (dist < bestDist) {
        bestDist = dist;
        best = el.dataset.turnId;
      }
    });
    return best;
  }

  function showToast(msg) {
    const toast = $("toast");
    const text = $("toast-msg");
    if (!toast || !text) return;
    text.textContent = msg;
    toast.classList.remove("hidden");
    window.setTimeout(() => toast.classList.add("hidden"), 2200);
  }

  function shareGlyph(path) {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="' + path + '"/></svg>';
  }

  function shareBarHtml(turnId) {
    const id = escapeAttr(turnId);
    const icon = (net, label, path) => {
      return '<button type="button" class="share-icon share-' + net + '" data-share-net="' + net
        + '" data-share-id="' + id + '" title="' + escapeAttr(label)
        + '" aria-label="' + escapeAttr(label) + '">' + shareGlyph(path) + "</button>";
    };
    return '<div class="share-wrap">'
      + '<button type="button" class="share-btn" aria-expanded="false" aria-label="Share this reply">Share</button>'
      + '<div class="share-tip" role="menu">'
      + icon("facebook", "Facebook", "M15.1 8.5h-2.2V7.2c0-.6.4-.7.7-.7h1.5V4.5h-2c-2.2 0-3.1 1.6-3.1 3.1v.9H8.2V11h1.8v8h3v-8h2.2l.3-2.5z")
      + icon("x", "X", "M14.7 4h2.4l-5.2 6 6.1 8h-4.8l-3.8-4.9L5.6 18H3.2l5.6-6.4L3 4h4.9l3.4 4.5L14.7 4zm-.8 12.6h1.3L8.2 5.3H6.8l7.1 11.3z")
      + icon("linkedin", "LinkedIn", "M6.5 9H4V20h2.5V9zM5.2 4C4.3 4 3.6 4.7 3.6 5.6S4.3 7.2 5.2 7.2 6.8 6.5 6.8 5.6 6.1 4 5.2 4zM20 20h-2.5v-5.6c0-1.6-.6-2.6-2-2.6-1 0-1.6.7-1.9 1.4-.1.2-.1.6-.1.9V20H11V9h2.4v1.5c.4-.7 1.3-1.8 3.2-1.8 2.3 0 4 1.5 4 4.8V20z")
      + icon("pinterest", "Pinterest", "M12 3C7.6 3 4.5 6.2 4.5 10.6c0 3.2 1.8 5.6 4.5 5.6.6 0 1.2-.3 1.5-.8l.6-2.2c.1-.4 0-.7-.3-.9-.6-.7-1-1.6-1-2.6 0-3.3 2.5-6.3 6.5-6.3 3.5 0 5.5 2.1 5.5 5 0 3.8-1.7 7-4.2 7-1.4 0-2.4-1.1-2.1-2.5.4-1.6 1.1-3.4 1.1-4.5 0-1-.6-1.9-1.7-1.9-1.4 0-2.5 1.4-2.5 3.3 0 1.2.4 2 .4 2l-1.6 6.8c-.3 1.3-.1 2.9-.1 3.1 0 .1.1.1.2 0 .2-.3 2.2-3 2.8-5.6.4.8 1.6 1.4 2.8 1.4 4.2 0 7.2-3.8 7.2-8.6C20.1 5.7 16.6 3 12 3z")
      + icon("telegram", "Telegram", "M21 5.3 3.4 12.1c-1.2.5-1.2 1.1-.2 1.4l4.5 1.4 1.7 5.3c.2.6.1.9.7.9.4 0 .6-.2.9-.5l2.4-2.3 4.9 3.6c.9.5 1.5.2 1.7-.8l3.2-15.1c.3-1.3-.5-1.9-1.4-1.5zM8.3 14.2l9.3-5.9c.5-.3.9-.1.5.2l-7.6 6.9-.3 3.2-1.9-4.4z")
      + icon("whatsapp", "WhatsApp", "M12 3.2A8.7 8.7 0 0 0 4.6 16.3L3.4 21l4.8-1.2A8.8 8.8 0 1 0 12 3.2zm5.1 12.3c-.2.6-1.2 1.1-1.7 1.2-.4.1-.9.1-1.5-.1-.3-.1-.7-.2-1.3-.5-2.2-1-3.7-3.2-3.8-3.3-.1-.2-1-1.3-1-2.5s.6-1.8.9-2c.2-.2.5-.3.7-.3h.5c.2 0 .4 0 .5.4.2.6.7 2 .7 2.1.1.2 0 .3-.1.5l-.3.4c-.1.2-.3.3-.1.6.2.3.7 1.2 1.5 1.9 1 .9 1.9 1.2 2.2 1.3.3.1.4.1.6-.1l.4-.6c.2-.2.3-.2.6-.1l1.8.8c.2.1.4.2.4.3.1.3 0 .8-.2 1.1z")
      + icon("email", "Email", "M3 6.5A1.5 1.5 0 0 1 4.5 5h15A1.5 1.5 0 0 1 21 6.5v11a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5v-11zm1.6.2 7.4 5.1 7.4-5.1H4.6zM19.5 8l-7.5 5.2L4.5 8v9.5h15V8z")
      + icon("copy", "Copy", "M8 7V4.5A1.5 1.5 0 0 1 9.5 3h9A1.5 1.5 0 0 1 20 4.5v9a1.5 1.5 0 0 1-1.5 1.5H16v2.5A1.5 1.5 0 0 1 14.5 19h-9A1.5 1.5 0 0 1 4 17.5v-9A1.5 1.5 0 0 1 5.5 7H8zm1.5 0h5A1.5 1.5 0 0 1 16 8.5V13h2.5v-8.5h-9V7zM5.5 8.5v9h9v-9h-9z")
      + "</div></div>";
  }

  function sharePayload(id) {
    const turn = turns.find((item) => item.id === id);
    if (!turn) return null;
    const places = (turn.results || []).map((dest) => dest.title).filter(Boolean).join(", ");
    let text = turn.query + "\n\n" + (turn.answer || "");
    if (places) text += "\n\nPlaces: " + places;
    if (text.length > 500) text = text.slice(0, 497).trim() + "…";
    return {
      title: "TravelPlan",
      text: text,
      url: window.location.origin + window.location.pathname,
    };
  }

  function shareUrl(net, payload) {
    const text = encodeURIComponent(payload.text);
    const url = encodeURIComponent(payload.url);
    const title = encodeURIComponent(payload.title);
    if (net === "facebook") return "https://www.facebook.com/sharer/sharer.php?u=" + url;
    if (net === "x") return "https://twitter.com/intent/tweet?text=" + text;
    if (net === "linkedin") return "https://www.linkedin.com/sharing/share-offsite/?url=" + url;
    if (net === "pinterest") return "https://pinterest.com/pin/create/button/?url=" + url + "&description=" + text;
    if (net === "telegram") return "https://t.me/share/url?url=" + url + "&text=" + text;
    if (net === "whatsapp") return "https://wa.me/?text=" + encodeURIComponent(payload.text + "\n" + payload.url);
    if (net === "email") return "mailto:?subject=" + title + "&body=" + text;
    return "";
  }

  async function shareTo(id, net) {
    const payload = sharePayload(id);
    if (!payload) return;
    if (net === "copy") {
      try {
        await navigator.clipboard.writeText(payload.text + "\n" + payload.url);
        showToast("Copied this reply");
      } catch (_) {
        showToast("Could not copy this reply");
      }
      return;
    }
    const target = shareUrl(net, payload);
    if (!target) return;
    if (net === "email") {
      window.location.href = target;
      return;
    }
    window.open(target, "_blank", "noopener,noreferrer");
  }

  async function performSearch() {
    if (isSearchBusy()) return;
    hideError();
    const query = searchQueryText();
    if (!query) return;

    const controller = new AbortController();
    searchController = controller;
    setSearchBusy(true);
    pending = { query };
    const startingNewThread = !document.body.classList.contains("is-chat");
    if (startingNewThread) {
      persistThreads();
      turns = [];
      activeTurnId = null;
      chatId = null;
      activeThreadKey = `th-${Date.now().toString(36)}`;
      turnSeq = 0;
    } else if (!activeThreadKey) {
      activeThreadKey = `th-${Date.now().toString(36)}`;
    }
    enterChatMode();
    if ($("searchInput")) {
      $("searchInput").value = "";
      autosizeSearchInput();
    }
    renderChat();
    if (startingNewThread) paintTiles(null);
    renderHistory();
    try {
      const res = await fetch(searchApiUrl(), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ query, chat_id: chatId }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (!res.ok || data.error) {
        showError(data.error || `Request failed (${res.status})`);
        return;
      }

      chatId = data.chat_id;
      hasSearched = true;
      const results = (data.results || []).map(normalizeResult);
      destinations = results;
      const turn = {
        id: `t${++turnSeq}`,
        query,
        answer: data.answer || "",
        results,
      };
      turns.push(turn);
      pending = null;
      activeTurnId = turn.id;
      renderChat();
      paintTiles(turn);
      persistThreads();
      const log = $("chat-log");
      if (log) log.scrollTop = log.scrollHeight;
      if (searchController === controller) {
        searchController = null;
        setSearchBusy(false);
      }
      const painted = data;
      window.setTimeout(() => {
        try {
          filterResults();
        } catch (_) {}
        try {
          if (typeof window.appendTraceCard === "function") {
            window.appendTraceCard(query, painted);
            window.openDebugPanel?.();
          }
        } catch (_) {}
      }, 0);
    } catch (err) {
      if (err?.name === "AbortError" || controller.signal.aborted) {
        return;
      }
      showError(String(err));
    } finally {
      const failed = pending != null;
      pending = null;
      if (searchController === controller) {
        searchController = null;
        setSearchBusy(false);
      }
      if (failed) {
        renderChat();
        if (!turns.length) leaveChatMode();
      }
    }
  }

  const ZEUS_HEALTH_INTERVAL_MS = 30000;
  let zeusHealthInFlight = false;

  function applyZeusHealth(online) {
    const root = $("zeus-health");
    const label = $("zeus-health-label");
    if (!root || !label) return;
    root.classList.toggle("zeus-health-online", online);
    root.classList.toggle("zeus-health-offline", !online);
    label.textContent = online ? "Zeus: Online" : "Zeus: Offline";
  }

  async function refreshZeusHealth() {
    if (zeusHealthInFlight) return;
    zeusHealthInFlight = true;
    let online = false;
    try {
      const res = await fetch("/api/zeus/health", { cache: "no-store" });
      if (res.ok) {
        const body = await res.json();
        online = body.online === true;
      }
    } catch (_) {
      online = false;
    } finally {
      zeusHealthInFlight = false;
    }
    applyZeusHealth(online);
  }

  let placeController = null;
  let placeMap = null;

  function destroyPlaceMap() {
    if (!placeMap) return;
    placeMap.remove();
    placeMap = null;
  }

  function mountPlaceMap(coords) {
    destroyPlaceMap();
    const el = document.querySelector("#place-body .place-map");
    if (!el || !coords || !window.L) return;
    configureLeaflet();
    const map = window.L.map(el, { zoomControl: true }).setView([coords.lat, coords.lon], 14);
    osmTiles().addTo(map);
    window.L.marker([coords.lat, coords.lon]).addTo(map);
    placeMap = map;
    window.requestAnimationFrame(() => {
      if (placeMap === map) map.invalidateSize();
    });
  }

  function closePlace() {
    if (placeController) placeController.abort();
    placeController = null;
    destroyPlaceMap();
    const box = $("place-lightbox");
    if (!box) return;
    box.classList.add("hidden");
    box.setAttribute("aria-hidden", "true");
  }

  function placeFieldsHtml(place) {
    const coords = readCoords(place);
    const showMap = Boolean(coords && window.L);
    const bits = [];
    if (showMap) bits.push('<div class="place-map" aria-label="Map"></div>');
    if (place.image) {
      bits.push('<img class="place-photo" alt="" src="' + escapeAttr(place.image) + '">');
    }
    if (place.description) {
      bits.push('<p class="place-lead">' + escapeHtml(place.description) + "</p>");
    }
    const rows = (place.fields || []).filter((field) => !(showMap && field && field.label === "Map")).map((field) => {
      const href = typeof field.href === "string" && /^https?:\/\//i.test(field.href) ? field.href : "";
      const value = href
        ? '<a href="' + escapeAttr(href) + '" target="_blank" rel="noopener noreferrer">' + escapeHtml(field.value) + "</a>"
        : escapeHtml(field.value);
      return "<div><dt>" + escapeHtml(field.label) + "</dt><dd>" + value + "</dd></div>";
    }).join("");
    if (rows) bits.push('<dl class="place-fields">' + rows + "</dl>");
    if (place.doc_key) bits.push('<p class="place-key">' + escapeHtml(place.doc_key) + "</p>");
    return {
      html: bits.join("") || '<p class="place-lead">Zeus returned this place with no extra fields.</p>',
      coords: showMap ? coords : null,
    };
  }

  async function openPlace(dataset) {
    const box = $("place-lightbox");
    if (!box) return;
    if (placeController) placeController.abort();
    const controller = new AbortController();
    placeController = controller;
    box.classList.remove("hidden");
    box.setAttribute("aria-hidden", "false");
    const title = $("place-title");
    if (title) title.textContent = dataset.name || "Place";
    const kind = $("place-kind");
    if (kind) kind.textContent = dataset.kind || "";
    const body = $("place-body");
    destroyPlaceMap();
    if (body) body.innerHTML = '<p class="place-lead">Opening this place…</p>';
    $("place-close")?.focus();
    try {
      const res = await fetch("/api/place", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          node_id: dataset.nodeId || "",
          doc_key: dataset.docKey || "",
          name: dataset.name || "",
          entity_type: dataset.kind || "",
          city: dataset.city || "",
        }),
        signal: controller.signal,
      });
      const data = await res.json();
      if (controller.signal.aborted) return;
      if (!res.ok || data.error) {
        if (body) body.innerHTML = '<p class="place-lead">' + escapeHtml(data.error || "Zeus could not open this place.") + "</p>";
        return;
      }
      if (title && data.name) title.textContent = data.name;
      if (kind && data.entity_type) kind.textContent = data.entity_type;
      const built = placeFieldsHtml(data);
      if (body) body.innerHTML = built.html;
      rememberCoords(dataset, built.coords, data);
      mountPlaceMap(built.coords);
    } catch (err) {
      if (err && err.name === "AbortError") return;
      if (body) body.innerHTML = '<p class="place-lead">Zeus could not open this place.</p>';
    }
  }

  function init() {
    $("search-form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      if (isSearchBusy()) {
        cancelSearch();
        return;
      }
      performSearch();
    });

    $("searchInput")?.addEventListener("input", autosizeSearchInput);
    $("searchInput")?.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" || e.shiftKey || e.isComposing || e.keyCode === 229) return;
      e.preventDefault();
      if (!isSearchBusy()) performSearch();
    });
    autosizeSearchInput();

    document.querySelectorAll(".filter-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleFilter(btn));
    });
    document.querySelectorAll(".budget-btn").forEach((btn) => {
      btn.addEventListener("click", () => toggleBudget(btn));
    });

    $("monthFilter")?.addEventListener("change", filterResults);
    $("sortSelect")?.addEventListener("change", filterResults);
    $("gridBtn")?.addEventListener("click", () => setView("grid"));
    $("listBtn")?.addEventListener("click", () => setView("list"));
    $("reset-filters-btn")?.addEventListener("click", resetFilters);
    $("reset-all-btn")?.addEventListener("click", resetAll);

    $("chat-log")?.addEventListener("scroll", () => {
      const id = visibleTurnId();
      if (id) showTurnTiles(id);
    });
    $("chat-log")?.addEventListener("click", (event) => {
      const icon = event.target.closest("[data-share-net]");
      if (icon) {
        shareTo(icon.dataset.shareId, icon.dataset.shareNet);
        return;
      }
      const share = event.target.closest(".share-btn");
      if (share) {
        const wrap = share.closest(".share-wrap");
        const open = wrap && wrap.classList.contains("is-open");
        document.querySelectorAll(".share-wrap.is-open").forEach((el) => el.classList.remove("is-open"));
        if (wrap && !open) {
          wrap.classList.add("is-open");
          share.setAttribute("aria-expanded", "true");
        }
        return;
      }
      const next = event.target.closest("[data-next-query]");
      if (!next) return;
      useComposer(next.dataset.nextQuery, true);
    });

    document.querySelector("#brand-home")?.addEventListener("click", (event) => {
      if (!document.body.classList.contains("is-chat")) return;
      event.preventDefault();
      leaveChatMode();
    });
    $("chat-history-list")?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-thread]");
      if (!btn) return;
      openHistory(btn.dataset.thread);
    });
    $("chat-thread-menu")?.addEventListener("click", (event) => {
      const btn = event.target.closest("[data-thread]");
      if (!btn) return;
      openHistory(btn.dataset.thread);
      closeThreadMenu();
    });
    $("tile-view-list")?.addEventListener("click", () => setTileView("list"));
    $("tile-view-map")?.addEventListener("click", () => setTileView("map"));
    $("tile-grid")?.addEventListener("click", (event) => {
      const tile = event.target.closest("[data-place]");
      if (!tile) return;
      openPlace(tile.dataset);
    });
    $("place-close")?.addEventListener("click", closePlace);
    $("place-backdrop")?.addEventListener("click", closePlace);
    $("place-ask")?.addEventListener("click", askAboutOpenPlace);
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const box = $("place-lightbox");
      if (!box || box.classList.contains("hidden")) return;
      event.preventDefault();
      closePlace();
    });
    $("new-chat-btn")?.addEventListener("click", () => startNewChat());
    $("history-toggle")?.addEventListener("click", (event) => {
      event.stopPropagation();
      toggleThreadMenu();
    });
    document.addEventListener("click", (event) => {
      if (!event.target.closest(".share-wrap")) {
        document.querySelectorAll(".share-wrap.is-open").forEach((el) => {
          el.classList.remove("is-open");
          const btn = el.querySelector(".share-btn");
          if (btn) btn.setAttribute("aria-expanded", "false");
        });
      }
      if (event.target.closest("#history-toggle") || event.target.closest("#chat-thread-menu")) return;
      closeThreadMenu();
    });

    loadThreads();
    renderHistory();
    renderResults([]);
    refreshZeusHealth();
    setInterval(refreshZeusHealth, ZEUS_HEALTH_INTERVAL_MS);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();