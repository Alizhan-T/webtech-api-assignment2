const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");
const app = express();

const PORT = Number(process.env.PORT || 3000);
const DGIS_API_KEY = process.env.DGIS_API_KEY;

console.log("DGIS KEY loaded:", DGIS_API_KEY ? "YES" : "NO");

app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));

function okStr(v) {
    return typeof v === "string" && v.trim().length > 0;
}

/* =========================
   API #1 — 2GIS City → Coords
   GET /api/city?city=Almaty
   ========================= */
app.get("/api/city", async (req, res) => {
    const city = req.query.city;

    if (!okStr(city)) return res.status(400).json({ error: "city is required" });
    if (!okStr(DGIS_API_KEY)) return res.status(500).json({ error: "DGIS_API_KEY missing in .env" });

    try {
        const url =
            `https://catalog.api.2gis.com/3.0/items/geocode?q=${encodeURIComponent(city.trim())}` +
            `&fields=items.point,items.full_name&key=${encodeURIComponent(DGIS_API_KEY)}`;

        const r = await fetch(url);
        const data = await r.json();

        const items = data?.result?.items || [];
        if (!items.length) return res.status(404).json({ error: "City not found" });

        const item = items[0];
        return res.json({
            city: item.name,
            fullName: item.full_name ?? item.name,
            coordinates: {
                lat: item.point.lat,
                lon: item.point.lon
            }
        });
    } catch (e) {
        return res.status(500).json({ error: "2GIS error", message: String(e.message || e) });
    }
});

/* =========================
   API #2 — Facts (Wikipedia)
   GET /api/facts?city=Almaty
   ========================= */
app.get("/api/facts", async (req, res) => {
    const city = req.query.city;

    if (!okStr(city)) return res.status(400).json({ error: "city is required" });

    try {
        const title = city.trim().replace(/\s+/g, "_");
        const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;

        const r = await fetch(url, {
            headers: { "User-Agent": "webtech-api-assignment2/1.0 (student project)" }
        });

        if (r.status === 404) return res.status(404).json({ error: "No Wikipedia page found" });
        if (!r.ok) return res.status(500).json({ error: "Wikipedia error", status: r.status });

        const data = await r.json();

        return res.json({
            city: city.trim(),
            title: data.title ?? null,
            extract: data.extract ?? null,
            wikipediaUrl: data.content_urls?.desktop?.page ?? null
        });
    } catch (e) {
        return res.status(500).json({ error: "Facts error", message: String(e.message || e) });
    }
});

/* =========================
   API #3 — Currency (REST Countries + Frankfurter)
   GET /api/currency?countryCode=KZ
   ========================= */
app.get("/api/currency", async (req, res) => {
    const countryCode = req.query.countryCode;

    if (!countryCode || String(countryCode).trim().length !== 2) {
        return res.status(400).json({ error: "countryCode is required (2 letters), e.g. KZ" });
    }

    const cc = String(countryCode).trim().toUpperCase();

    try {
        // 1) REST Countries -> currency code for the country
        const cRes = await fetch(`https://restcountries.com/v3.1/alpha/${encodeURIComponent(cc)}`);
        if (cRes.status === 404) return res.status(404).json({ error: "Country not found" });
        if (!cRes.ok) return res.status(500).json({ error: "REST Countries error", status: cRes.status });

        const cData = await cRes.json();
        const country = Array.isArray(cData) ? cData[0] : cData;

        const currenciesObj = country?.currencies || {};
        const codes = Object.keys(currenciesObj);
        if (!codes.length) return res.status(500).json({ error: "No currency info for country" });

        const currencyCode = codes[0];
        const countryName = country?.name?.common ?? null;

        // 2) Exchange rates from a stable free API
        // Base USD, get KZT and EUR
        const rRes = await fetch("https://open.er-api.com/v6/latest/USD");
        if (!rRes.ok) return res.status(500).json({ error: "Rates API error", status: rRes.status });

        const rData = await rRes.json();
        const rates = rData?.rates || {};

        // We will return:
        // USD -> KZT and USD -> EUR
        const usdToKzt = rates.KZT ?? null;
        const usdToEur = rates.EUR ?? null;

        // And also compute 1 KZT -> USD/EUR if possible
        const kztToUsd = usdToKzt ? (1 / usdToKzt) : null;
        const kztToEur = (usdToKzt && usdToEur) ? (usdToEur / usdToKzt) : null;

        return res.json({
            countryCode: cc,
            countryName,
            currencyCode,              // should be KZT for KZ
            rates: {
                USD_per_KZT: kztToUsd,   // 1 KZT in USD
                EUR_per_KZT: kztToEur,   // 1 KZT in EUR
                KZT_per_USD: usdToKzt,   // 1 USD in KZT
                EUR_per_USD: usdToEur    // 1 USD in EUR
            },
            updated: rData?.time_last_update_utc ?? null
        });
    } catch (e) {
        return res.status(500).json({ error: "Currency error", message: String(e.message || e) });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});