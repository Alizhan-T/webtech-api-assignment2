let map;
let marker;

const el = (id) => document.getElementById(id);

function setStatus(msg) {
    el("status").textContent = msg || "";
}

function setFacts(text) {
    el("factsBox").textContent = text || "—";
    el("factsBox").classList.remove("muted");
}

function setCurrency(text) {
    el("currencyBox").textContent = text || "—";
    el("currencyBox").classList.remove("muted");
}

function initMap() {
    DG.then(() => {
        map = DG.map("map", {
            center: [43.2389, 76.8897],
            zoom: 12
        });
    });
}

async function getJSON(url) {
    const r = await fetch(url);
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.message || data.error || `HTTP ${r.status}`);
    return data;
}

function placeMarker(lat, lon, label) {
    if (!map) return;

    if (marker) marker.remove();
    marker = DG.marker([lat, lon]).addTo(map).bindPopup(label || "Location");
    map.setView([lat, lon], 13);
    marker.openPopup();
}

document.addEventListener("DOMContentLoaded", () => {
    initMap();

    const form = el("searchForm");
    const input = el("cityInput");

    form.addEventListener("submit", async (e) => {
        e.preventDefault();

        const city = input.value.trim();
        if (!city) {
            setStatus("Введи город.");
            return;
        }

        el("factsBox").textContent = "Loading...";
        el("currencyBox").textContent = "Loading...";
        setStatus("Loading...");

        try {
            // 1) City -> coords (2GIS)
            const cityData = await getJSON(`/api/city?city=${encodeURIComponent(city)}`);
            const lat = cityData.coordinates?.lat ?? cityData.lat;
            const lon = cityData.coordinates?.lon ?? cityData.lon;
            const label = cityData.fullName || cityData.city || city;

            if (!lat || !lon) throw new Error("No coordinates returned");

            placeMarker(lat, lon, label);

            // 2) Facts (Wikipedia) - server-side
            const facts = await getJSON(`/api/facts?city=${encodeURIComponent(city)}`);
            const factText = facts.extract
                ? facts.extract
                : "No facts found.";
            setFacts(factText);

            // 3) Currency (countryCode=KZ) - server-side
            const cur = await getJSON(`/api/currency?countryCode=KZ`);
            const usd = cur.rates?.USD_per_KZT;
            const eur = cur.rates?.EUR_per_KZT;

            const fmt = (n) => (typeof n === "number" ? n.toFixed(6) : n);
            const txt =
                `Country: ${cur.countryName || "KZ"}\n` +
                `Currency: ${cur.currencyCode}\n` +
                `1 ${cur.currencyCode} = ${cur.rates?.USD_per_KZT ?? "?"} USD, ${cur.rates?.EUR_per_KZT ?? "?"} EUR\n` +
                `Updated: ${cur.updated || "-"}`;
            setCurrency(txt);

            setStatus("Done");
        } catch (err) {
            console.error(err);
            setStatus("Error: " + err.message);
            el("factsBox").textContent = "—";
            el("currencyBox").textContent = "—";
        }
    });
});