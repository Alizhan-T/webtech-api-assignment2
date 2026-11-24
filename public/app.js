let map;
let marker;

const el = (id) => document.getElementById(id);

function setStatus(msg, isError = false) {
    const node = el("status");
    node.textContent = msg || "";
    node.classList.toggle("error", Boolean(isError));
}

function initMap() {
    if (typeof L === "undefined") return;
    map = L.map("map", { zoomControl: true }).setView([43.2389, 76.8897], 11);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        attribution: "&copy; OpenStreetMap contributors"
    }).addTo(map);
}

function placeMarker(lat, lon, label) {
    el("coordsBadge").textContent = `${lat.toFixed(4)}, ${lon.toFixed(4)}`;
    if (!map || typeof L === "undefined") return;

    if (marker) marker.remove();
    marker = L.marker([lat, lon]).addTo(map);
    marker.bindPopup(document.createTextNode(label || "Selected location")).openPopup();
    map.setView([lat, lon], 12);
}

async function getJSON(url) {
    const r = await fetch(url);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.error || data.message || `HTTP ${r.status}`);
    return data;
}

function formatNumber(n, digits = 2) {
    return typeof n === "number" && Number.isFinite(n) ? n.toFixed(digits) : "—";
}

function renderFacts(facts) {
    const box = el("factsBox");
    box.classList.remove("muted");
    box.replaceChildren();

    const header = document.createElement("div");
    header.className = "inline";

    if (facts.thumbnail) {
        const img = document.createElement("img");
        img.src = facts.thumbnail;
        img.alt = facts.title || facts.city;
        img.className = "thumb";
        header.appendChild(img);
    }

    const meta = document.createElement("div");
    const title = document.createElement("div");
    title.className = "fact-title";
    title.textContent = facts.title || facts.city;
    meta.appendChild(title);

    if (facts.description) {
        const desc = document.createElement("div");
        desc.className = "fact-desc";
        desc.textContent = facts.description;
        meta.appendChild(desc);
    }
    header.appendChild(meta);
    box.appendChild(header);

    const p = document.createElement("p");
    p.className = "fact-extract";
    p.textContent = facts.extract || "No summary available.";
    box.appendChild(p);

    if (facts.wikipediaUrl) {
        const link = document.createElement("a");
        link.href = facts.wikipediaUrl;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.className = "ext-link";
        link.textContent = "Read full article on Wikipedia →";
        box.appendChild(link);
    }
}

function renderCurrency(cur) {
    const box = el("currencyBox");
    box.classList.remove("muted");
    box.replaceChildren();

    const code = cur.currencyCode;
    const sym = cur.currencySymbol ? ` (${cur.currencySymbol})` : "";
    el("currencyBadge").textContent = code;

    const kv = document.createElement("div");
    kv.className = "kv";

    const rows = [
        ["Country", `${cur.countryName} (${cur.countryCode})`],
        ["Currency", `${cur.currencyName} — ${code}${sym}`],
        ["1 USD", `${formatNumber(cur.rates?.perUSD, 2)} ${code}`],
        ["1 EUR", `${formatNumber(cur.rates?.perEUR, 2)} ${code}`],
        [`1 ${code}`, `${formatNumber(cur.rates?.toUSD, 4)} USD · ${formatNumber(cur.rates?.toEUR, 4)} EUR`]
    ];

    for (const [k, v] of rows) {
        const row = document.createElement("div");
        const label = document.createElement("b");
        label.textContent = k;
        const val = document.createElement("span");
        val.textContent = v;
        row.append(label, val);
        kv.appendChild(row);
    }

    box.appendChild(kv);

    if (cur.updated) {
        const upd = document.createElement("div");
        upd.className = "updated";
        upd.textContent = `Updated: ${cur.updated}`;
        box.appendChild(upd);
    }
}

function setBoxMessage(id, text) {
    const box = el(id);
    box.textContent = text;
    box.classList.add("muted");
}

async function loadCity(city) {
    const btn = el("searchBtn");
    btn.disabled = true;
    setBoxMessage("factsBox", "Loading Wikipedia summary...");
    setBoxMessage("currencyBox", "Loading country currency & FX rates...");
    setStatus(`Searching for ${city}...`);

    try {
        // 1) Geocode city -> coordinates + countryCode
        const cityData = await getJSON(`/api/city?city=${encodeURIComponent(city)}`);
        const lat = cityData.coordinates?.lat;
        const lon = cityData.coordinates?.lon;
        const label = cityData.fullName || cityData.city || city;

        if (typeof lat !== "number" || typeof lon !== "number" || !Number.isFinite(lat) || !Number.isFinite(lon)) {
            throw new Error("Geocoder did not return valid coordinates.");
        }

        placeMarker(lat, lon, label);
        const providerName = cityData.provider === "2gis" ? "2GIS" : "OpenStreetMap";
        el("providerBadge").textContent = `${providerName} · ${cityData.countryCode || "Global"}`;

        // 2) Fetch Facts and Country Currency independently in parallel
        const factsPromise = getJSON(`/api/facts?city=${encodeURIComponent(cityData.city || city)}`);
        const currencyPromise = cityData.countryCode
            ? getJSON(`/api/currency?countryCode=${encodeURIComponent(cityData.countryCode)}`)
            : Promise.reject(new Error("Country code unavailable for this location."));

        const [factsRes, currencyRes] = await Promise.allSettled([factsPromise, currencyPromise]);

        if (factsRes.status === "fulfilled") {
            renderFacts(factsRes.value);
        } else {
            setBoxMessage("factsBox", factsRes.reason?.message || "No Wikipedia summary found.");
        }

        if (currencyRes.status === "fulfilled") {
            renderCurrency(currencyRes.value);
        } else {
            el("currencyBadge").textContent = "FX";
            setBoxMessage("currencyBox", currencyRes.reason?.message || "Currency rates unavailable.");
        }

        setStatus(`Showing ${label}`);
    } catch (err) {
        setStatus(`Error: ${err.message}`, true);
        setBoxMessage("factsBox", "—");
        setBoxMessage("currencyBox", "—");
    } finally {
        btn.disabled = false;
    }
}

document.addEventListener("DOMContentLoaded", () => {
    initMap();

    const form = el("searchForm");
    const input = el("cityInput");

    document.querySelectorAll(".chip[data-city]").forEach((chip) => {
        chip.addEventListener("click", () => {
            const city = chip.getAttribute("data-city");
            if (!city) return;
            input.value = city;
            loadCity(city);
        });
    });

    form.addEventListener("submit", (e) => {
        e.preventDefault();
        const city = input.value.trim();
        if (!city) {
            setStatus("Please enter a city name.", true);
            return;
        }
        loadCity(city);
    });
});
