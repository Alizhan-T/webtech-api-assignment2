const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { createApp, computeCurrencyRates, normalizeCountryCode } = require("../server");

function jsonResponse(body, status = 200) {
    return {
        ok: status >= 200 && status < 300,
        status,
        async json() {
            return body;
        }
    };
}

describe("Helper unit tests", () => {
    it("normalizes valid 2-letter ISO country codes and rejects invalid inputs", () => {
        assert.equal(normalizeCountryCode("kz"), "KZ");
        assert.equal(normalizeCountryCode("  jp "), "JP");
        assert.equal(normalizeCountryCode(""), null);
        assert.equal(normalizeCountryCode("USA"), null);
        assert.equal(normalizeCountryCode("12"), null);
        assert.equal(normalizeCountryCode(null), null);
    });

    it("computes dynamic FX rates for any target currency (not hardcoded KZT)", () => {
        const usdRates = { USD: 1, EUR: 0.92, KZT: 495, JPY: 150 };
        const jpy = computeCurrencyRates("JPY", usdRates);
        assert.equal(jpy.perUSD, 150);
        assert.equal(jpy.perEUR, Number((150 / 0.92).toFixed(4)));
        assert.equal(jpy.toUSD, Number((1 / 150).toFixed(6)));
        assert.equal(jpy.toEUR, Number((0.92 / 150).toFixed(6)));
        assert.equal(jpy.toKZT, Number((495 / 150).toFixed(4)));

        assert.equal(computeCurrencyRates("UNKNOWN", usdRates), null);
    });
});

describe("HTTP API routes integration tests", () => {
    let server;
    let baseUrl;

    const mockFetch = async (url) => {
        const str = String(url);

        if (str.includes("nominatim.openstreetmap.org/search")) {
            if (str.includes("q=Nowhereville")) return jsonResponse([]);
            if (str.includes("q=Tokyo")) {
                return jsonResponse([{
                    name: "Tokyo",
                    display_name: "Tokyo, Japan",
                    lat: "35.6762",
                    lon: "139.6503",
                    address: { city: "Tokyo", country: "Japan", country_code: "jp" }
                }]);
            }
            return jsonResponse([{
                name: "Almaty",
                display_name: "Almaty, Kazakhstan",
                lat: "43.2389",
                lon: "76.8897",
                address: { city: "Almaty", country: "Kazakhstan", country_code: "kz" }
            }]);
        }

        if (str.includes("nominatim.openstreetmap.org/reverse")) {
            return jsonResponse({ address: { country: "Kazakhstan", country_code: "kz" } });
        }

        if (str.includes("catalog.api.2gis.com")) {
            if (str.includes("q=FallbackCity")) return jsonResponse({ error: "fail" }, 500);
            return jsonResponse({
                result: {
                    items: [{
                        name: "Almaty",
                        full_name: "Almaty, Kazakhstan",
                        point: { lat: 43.2389, lon: 76.8897 },
                        adm_div: [{ type: "country", name: "Kazakhstan" }]
                    }]
                }
            });
        }

        if (str.includes("en.wikipedia.org/api/rest_v1/page/summary/")) {
            if (str.includes("UnknownPlace")) return jsonResponse({ title: "Not found" }, 404);
            return jsonResponse({
                title: "Tokyo",
                description: "Capital city of Japan",
                extract: "Tokyo is the capital and most populous city of Japan.",
                thumbnail: { source: "https://upload.wikimedia.org/tokyo.jpg" },
                content_urls: { desktop: { page: "https://en.wikipedia.org/wiki/Tokyo" } }
            });
        }

        if (str.includes("restcountries.com/v3.1/alpha/")) {
            if (str.includes("/ZZ")) return jsonResponse({ status: 404 }, 404);
            if (str.includes("/JP")) {
                return jsonResponse({
                    name: { common: "Japan" },
                    currencies: { JPY: { name: "Japanese yen", symbol: "¥" } }
                });
            }
            return jsonResponse({
                name: { common: "Kazakhstan" },
                currencies: { KZT: { name: "Kazakhstani tenge", symbol: "₸" } }
            });
        }

        if (str.includes("open.er-api.com/v6/latest/USD")) {
            return jsonResponse({
                time_last_update_utc: "Tue, 24 Nov 2026 00:00:01 +0000",
                rates: { USD: 1, EUR: 0.92, KZT: 495.5, JPY: 150.25 }
            });
        }

        return jsonResponse({ error: "unhandled mock url" }, 500);
    };

    before(async () => {
        const app = createApp({ fetchImpl: mockFetch, dgisApiKey: "" });
        await new Promise((resolve) => {
            server = app.listen(0, "127.0.0.1", () => {
                baseUrl = `http://127.0.0.1:${server.address().port}`;
                resolve();
            });
        });
    });

    after(async () => {
        await new Promise((resolve) => server.close(resolve));
    });

    it("GET / and /health serve the dashboard and health metadata", async () => {
        const htmlRes = await fetch(`${baseUrl}/`);
        assert.equal(htmlRes.status, 200);
        assert.match(await htmlRes.text(), /City Dashboard/);

        const healthRes = await fetch(`${baseUrl}/health`);
        assert.equal(healthRes.status, 200);
        assert.deepEqual(await healthRes.json(), {
            status: "ok",
            service: "city-dashboard",
            geocoder: "nominatim"
        });
    });

    it("GET /api/city validates input and geocodes with Nominatim out of the box", async () => {
        const bad = await fetch(`${baseUrl}/api/city`);
        assert.equal(bad.status, 400);

        const missing = await fetch(`${baseUrl}/api/city?city=Nowhereville`);
        assert.equal(missing.status, 404);

        const ok = await fetch(`${baseUrl}/api/city?city=Tokyo`);
        assert.equal(ok.status, 200);
        const data = await ok.json();
        assert.equal(data.city, "Tokyo");
        assert.equal(data.countryCode, "JP");
        assert.equal(data.provider, "nominatim");
        assert.deepEqual(data.coordinates, { lat: 35.6762, lon: 139.6503 });
    });

    it("GET /api/city uses 2GIS when API key is configured and enriches countryCode", async () => {
        const dgisApp = createApp({ fetchImpl: mockFetch, dgisApiKey: "test-key" });
        const dgisServer = await new Promise((resolve) => {
            const s = dgisApp.listen(0, "127.0.0.1", () => resolve(s));
        });
        try {
            const url = `http://127.0.0.1:${dgisServer.address().port}`;
            const ok = await fetch(`${url}/api/city?city=Almaty`);
            const data = await ok.json();
            assert.equal(ok.status, 200);
            assert.equal(data.provider, "2gis");
            assert.equal(data.countryCode, "KZ");

            // Falls back cleanly to Nominatim when 2GIS returns HTTP 500
            const fallback = await fetch(`${url}/api/city?city=FallbackCity`);
            const fbData = await fallback.json();
            assert.equal(fallback.status, 200);
            assert.equal(fbData.provider, "nominatim");
        } finally {
            await new Promise((resolve) => dgisServer.close(resolve));
        }
    });

    it("GET /api/facts returns Wikipedia summary + thumbnail and handles 404", async () => {
        const bad = await fetch(`${baseUrl}/api/facts`);
        assert.equal(bad.status, 400);

        const nf = await fetch(`${baseUrl}/api/facts?city=UnknownPlace`);
        assert.equal(nf.status, 404);

        const ok = await fetch(`${baseUrl}/api/facts?city=Tokyo`);
        const data = await ok.json();
        assert.equal(ok.status, 200);
        assert.equal(data.title, "Tokyo");
        assert.equal(data.description, "Capital city of Japan");
        assert.equal(data.thumbnail, "https://upload.wikimedia.org/tokyo.jpg");
        assert.equal(data.wikipediaUrl, "https://en.wikipedia.org/wiki/Tokyo");
    });

    it("GET /api/currency returns dynamic country currency rates (not hardcoded KZT)", async () => {
        const bad = await fetch(`${baseUrl}/api/currency?countryCode=123`);
        assert.equal(bad.status, 400);

        const nf = await fetch(`${baseUrl}/api/currency?countryCode=ZZ`);
        assert.equal(nf.status, 404);

        const jp = await fetch(`${baseUrl}/api/currency?countryCode=jp`);
        const data = await jp.json();
        assert.equal(jp.status, 200);
        assert.equal(data.countryCode, "JP");
        assert.equal(data.countryName, "Japan");
        assert.equal(data.currencyCode, "JPY");
        assert.equal(data.currencySymbol, "¥");
        assert.equal(data.rates.perUSD, 150.25);
        assert.ok(data.rates.toUSD > 0 && data.rates.toUSD < 0.01);
    });
});
