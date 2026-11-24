const path = require("path");
require("dotenv").config({ path: path.join(__dirname, ".env") });

const express = require("express");

const PORT = Number(process.env.PORT || 3000);
const USER_AGENT = "city-dashboard/1.0 (https://github.com/Alizhan-T/city-dashboard)";

function okStr(v) {
    return typeof v === "string" && v.trim().length > 0;
}

function normalizeCountryCode(raw) {
    if (!okStr(raw)) return null;
    const trimmed = raw.trim().toUpperCase();
    return /^[A-Z]{2}$/.test(trimmed) ? trimmed : null;
}

function roundRate(value, decimals = 4) {
    if (typeof value !== "number" || !Number.isFinite(value)) return null;
    return Number(value.toFixed(decimals));
}

function computeCurrencyRates(currencyCode, usdRates) {
    const localPerUsd = usdRates?.[currencyCode];
    const eurPerUsd = usdRates?.EUR;
    const kztPerUsd = usdRates?.KZT;

    if (typeof localPerUsd !== "number" || !Number.isFinite(localPerUsd) || localPerUsd <= 0) {
        return null;
    }

    const toUSD = 1 / localPerUsd;
    const toEUR = typeof eurPerUsd === "number" && eurPerUsd > 0 ? eurPerUsd / localPerUsd : null;
    const perEUR = typeof eurPerUsd === "number" && eurPerUsd > 0 ? localPerUsd / eurPerUsd : null;
    const toKZT = typeof kztPerUsd === "number" && kztPerUsd > 0 ? kztPerUsd / localPerUsd : null;

    return {
        perUSD: roundRate(localPerUsd, 4),
        perEUR: roundRate(perEUR, 4),
        toUSD: roundRate(toUSD, 6),
        toEUR: roundRate(toEUR, 6),
        toKZT: roundRate(toKZT, 4)
    };
}

function fetchWithTimeout(fetchImpl, url, options = {}, timeoutMs = 8000) {
    const merged = { ...options };
    if (!merged.signal && typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
        merged.signal = AbortSignal.timeout(timeoutMs);
    }
    return fetchImpl(url, merged);
}

async function geocodeWith2GIS(city, apiKey, fetchImpl) {
    const url =
        `https://catalog.api.2gis.com/3.0/items/geocode?q=${encodeURIComponent(city)}` +
        `&fields=items.point,items.full_name,items.adm_div&key=${encodeURIComponent(apiKey)}`;

    const res = await fetchWithTimeout(fetchImpl, url);
    if (!res.ok) return null;

    const data = await res.json();
    const items = data?.result?.items || [];
    const item = items.find((it) => typeof it?.point?.lat === "number" && typeof it?.point?.lon === "number");
    if (!item) return null;

    const countryDiv = Array.isArray(item.adm_div)
        ? item.adm_div.find((d) => d?.type === "country")
        : null;

    return {
        city: item.name || city,
        fullName: item.full_name || item.name || city,
        country: countryDiv?.name || null,
        countryCode: null,
        provider: "2gis",
        coordinates: {
            lat: item.point.lat,
            lon: item.point.lon
        }
    };
}

async function geocodeWithNominatim(city, fetchImpl) {
    const url =
        `https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&limit=1` +
        `&accept-language=en&q=${encodeURIComponent(city)}`;

    const res = await fetchWithTimeout(fetchImpl, url, {
        headers: { "User-Agent": USER_AGENT }
    });
    if (!res.ok) {
        const err = new Error(`Nominatim HTTP ${res.status}`);
        err.status = res.status;
        throw err;
    }

    const items = await res.json();
    if (!Array.isArray(items) || !items.length) return null;

    const item = items[0];
    const lat = Number(item.lat);
    const lon = Number(item.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    const addr = item.address || {};
    const resolvedCity = addr.city || addr.town || addr.village || addr.municipality || item.name || city;

    return {
        city: resolvedCity,
        fullName: item.display_name || resolvedCity,
        country: addr.country || null,
        countryCode: normalizeCountryCode(addr.country_code),
        provider: "nominatim",
        coordinates: { lat, lon }
    };
}

async function resolveCountryCodeByCoords(lat, lon, fetchImpl) {
    try {
        const url =
            `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=3&addressdetails=1` +
            `&accept-language=en&lat=${encodeURIComponent(lat)}&lon=${encodeURIComponent(lon)}`;
        const res = await fetchWithTimeout(fetchImpl, url, {
            headers: { "User-Agent": USER_AGENT }
        }, 4000);
        if (!res.ok) return { country: null, countryCode: null };
        const data = await res.json();
        return {
            country: data?.address?.country || null,
            countryCode: normalizeCountryCode(data?.address?.country_code)
        };
    } catch {
        return { country: null, countryCode: null };
    }
}

function createApp({ fetchImpl = fetch, dgisApiKey = process.env.DGIS_API_KEY } = {}) {
    const app = express();

    app.use(express.json());
    app.use(express.static(path.join(__dirname, "public")));

    app.get("/health", (req, res) => {
        res.json({
            status: "ok",
            service: "city-dashboard",
            geocoder: okStr(dgisApiKey) ? "2gis+nominatim" : "nominatim"
        });
    });

    /* =========================
       API #1 — City → Coords + Country
       GET /api/city?city=Almaty
       ========================= */
    app.get("/api/city", async (req, res) => {
        const rawCity = req.query.city;
        if (!okStr(rawCity)) {
            return res.status(400).json({ error: "Query parameter 'city' is required." });
        }

        const city = rawCity.trim();
        if (city.length > 120) {
            return res.status(400).json({ error: "City query must be 120 characters or fewer." });
        }

        try {
            let result = null;

            if (okStr(dgisApiKey)) {
                try {
                    result = await geocodeWith2GIS(city, dgisApiKey.trim(), fetchImpl);
                } catch {
                    result = null;
                }
            }

            if (!result) {
                result = await geocodeWithNominatim(city, fetchImpl);
            } else if (!result.countryCode) {
                const enriched = await resolveCountryCodeByCoords(
                    result.coordinates.lat,
                    result.coordinates.lon,
                    fetchImpl
                );
                result.country = result.country || enriched.country;
                result.countryCode = enriched.countryCode;
            }

            if (!result) {
                return res.status(404).json({ error: `City '${city}' was not found.` });
            }

            return res.json(result);
        } catch (e) {
            return res.status(502).json({
                error: "Geocoding provider error.",
                message: String(e?.message || e)
            });
        }
    });

    /* =========================
       API #2 — City Facts (Wikipedia)
       GET /api/facts?city=Almaty
       ========================= */
    app.get("/api/facts", async (req, res) => {
        const rawCity = req.query.city;
        if (!okStr(rawCity)) {
            return res.status(400).json({ error: "Query parameter 'city' is required." });
        }

        const city = rawCity.trim();
        try {
            const title = city.replace(/\s+/g, "_");
            const url = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`;

            const r = await fetchWithTimeout(fetchImpl, url, {
                headers: { "User-Agent": USER_AGENT }
            });

            if (r.status === 404) {
                return res.status(404).json({ error: `No Wikipedia summary found for '${city}'.` });
            }
            if (!r.ok) {
                return res.status(502).json({ error: "Wikipedia upstream error.", status: r.status });
            }

            const data = await r.json();
            return res.json({
                city,
                title: data.title ?? city,
                description: data.description ?? null,
                extract: data.extract ?? null,
                thumbnail: data.thumbnail?.source ?? null,
                wikipediaUrl: data.content_urls?.desktop?.page ?? null
            });
        } catch (e) {
            return res.status(502).json({
                error: "Facts provider error.",
                message: String(e?.message || e)
            });
        }
    });

    /* =========================
       API #3 — Country Currency + Live FX Rates
       GET /api/currency?countryCode=KZ
       ========================= */
    app.get("/api/currency", async (req, res) => {
        const cc = normalizeCountryCode(req.query.countryCode);
        if (!cc) {
            return res.status(400).json({
                error: "Query parameter 'countryCode' must be a 2-letter ISO code (e.g. KZ, JP, GB)."
            });
        }

        try {
            const cRes = await fetchWithTimeout(
                fetchImpl,
                `https://restcountries.com/v3.1/alpha/${encodeURIComponent(cc)}?fields=name,currencies,cca2`
            );
            if (cRes.status === 404) {
                return res.status(404).json({ error: `Country '${cc}' not found.` });
            }
            if (!cRes.ok) {
                return res.status(502).json({ error: "REST Countries upstream error.", status: cRes.status });
            }

            const cData = await cRes.json();
            const country = Array.isArray(cData) ? cData[0] : cData;

            const currenciesObj = country?.currencies || {};
            const codes = Object.keys(currenciesObj);
            if (!codes.length) {
                return res.status(404).json({ error: `No currency metadata found for '${cc}'.` });
            }

            const currencyCode = codes[0];
            const currencyMeta = currenciesObj[currencyCode] || {};
            const countryName = country?.name?.common ?? cc;

            const rRes = await fetchWithTimeout(fetchImpl, "https://open.er-api.com/v6/latest/USD");
            if (!rRes.ok) {
                return res.status(502).json({ error: "Exchange rates upstream error.", status: rRes.status });
            }

            const rData = await rRes.json();
            const computed = computeCurrencyRates(currencyCode, rData?.rates || {});
            if (!computed) {
                return res.status(502).json({ error: `Exchange rate unavailable for '${currencyCode}'.` });
            }

            return res.json({
                countryCode: cc,
                countryName,
                currencyCode,
                currencyName: currencyMeta.name ?? currencyCode,
                currencySymbol: currencyMeta.symbol ?? "",
                rates: computed,
                updated: rData?.time_last_update_utc ?? null
            });
        } catch (e) {
            return res.status(502).json({
                error: "Currency provider error.",
                message: String(e?.message || e)
            });
        }
    });

    return app;
}

const app = createApp();

if (require.main === module) {
    app.listen(PORT, () => {
        const provider = okStr(process.env.DGIS_API_KEY) ? "2GIS + Nominatim fallback" : "OpenStreetMap Nominatim";
        console.log(`City Dashboard running on http://localhost:${PORT} (geocoder: ${provider})`);
    });
}

module.exports = { app, createApp, computeCurrencyRates, normalizeCountryCode };
