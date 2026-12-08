import { NextRequest, NextResponse } from "next/server";
import { shortAddress } from "@/lib/addressDisplay";

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] };
  properties?: {
    name?: string;
    street?: string;
    housenumber?: string;
    city?: string;
    district?: string;
    county?: string;
    state?: string;
    postcode?: string;
    country?: string;
  };
};

type SearchResult = { label: string; lat: number; lng: number };

const cache = new Map<
  string,
  { expiresAt: number; results: SearchResult[] }
>();

const reverseCache = new Map<
  string,
  { expiresAt: number; result: { label: string; lat: number; lng: number } | null }
>();

function addressLabel(properties: PhotonFeature["properties"]) {
  if (!properties) return "";
  const street = [properties.street, properties.housenumber]
    .filter(Boolean)
    .join(" ");
  return [
    properties.name !== properties.street ? properties.name : null,
    street,
    properties.city || properties.district || properties.county,
  ]
    .filter(Boolean)
    .filter((value, index, values) => values.indexOf(value) === index)
    .join(", ");
}

export async function GET(request: NextRequest) {
  const geoapifyApiKey = process.env.GEOAPIFY_API_KEY;

  const latParam = request.nextUrl.searchParams.get("lat");
  const lngParam = request.nextUrl.searchParams.get("lng");
  const lat = Number(latParam);
  const lng = Number(lngParam);
  if (
    latParam !== null &&
    lngParam !== null &&
    Number.isFinite(lat) &&
    Number.isFinite(lng) &&
    lat >= -90 &&
    lat <= 90 &&
    lng >= -180 &&
    lng <= 180
  ) {
    const cacheKey = `${lat.toFixed(5)},${lng.toFixed(5)}`;
    const cached = reverseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json({ result: cached.result });
    }

    // Vispirms Geoapify (ar atslēgu, stabils no Vercel serveriem); Photon tikai rezervei.
    if (geoapifyApiKey) {
      try {
        const geoapifyUrl = new URL("https://api.geoapify.com/v1/geocode/reverse");
        geoapifyUrl.searchParams.set("lat", String(lat));
        geoapifyUrl.searchParams.set("lon", String(lng));
        geoapifyUrl.searchParams.set("lang", "lv");
        geoapifyUrl.searchParams.set("format", "json");
        geoapifyUrl.searchParams.set("apiKey", geoapifyApiKey);
        const response = await fetch(geoapifyUrl, {
          headers: { Accept: "application/json" },
          signal: AbortSignal.timeout(6000),
        });
        if (response.ok) {
          const data = (await response.json()) as {
            results?: Array<{ formatted?: string; name?: string; lat?: number; lon?: number }>;
          };
          const item = data.results?.[0];
          const label = shortAddress(item?.formatted || item?.name || "");
          if (label) {
            const result = { label, lat, lng };
            reverseCache.set(cacheKey, { result, expiresAt: Date.now() + 60 * 60 * 1000 });
            return NextResponse.json(
              { result },
              { headers: { "Cache-Control": "public, max-age=300" } },
            );
          }
        } else {
          console.warn("Geoapify reverse failed", response.status);
        }
      } catch (error) {
        console.warn("Geoapify reverse error", error);
      }
    }

    const url = new URL("https://photon.komoot.io/reverse");
    url.searchParams.set("lat", String(lat));
    url.searchParams.set("lon", String(lng));

    try {
      const response = await fetch(url, {
        headers: {
          Accept: "application/geo+json",
          "User-Agent": "DarbaLaikaApp/1.0 (reverse address search)",
        },
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error("Reverse geocoder request failed");

      const data = (await response.json()) as { features?: PhotonFeature[] };
      const feature = data.features?.[0];
      const coordinates = feature?.geometry?.coordinates;
      const label = addressLabel(feature?.properties);
      const result =
        coordinates && label
          ? { label, lat: coordinates[1], lng: coordinates[0] }
          : null;

      reverseCache.set(cacheKey, {
        result,
        expiresAt: Date.now() + 60 * 60 * 1000,
      });
      return NextResponse.json(
        { result },
        { headers: { "Cache-Control": "public, max-age=300" } },
      );
    } catch (error) {
      console.warn("Photon reverse error", error);
      return NextResponse.json(
        { error: "Adreses noteikšana pašlaik nav pieejama.", result: null },
        { status: 503 },
      );
    }
  }

  const query = request.nextUrl.searchParams.get("q")?.trim().slice(0, 120) || "";
  if (query.length < 3) {
    return NextResponse.json({ results: [] });
  }

  const cacheKey = query.toLocaleLowerCase("lv-LV");
  const cached = cache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return NextResponse.json({ results: cached.results });
  }

  let geoapifyResults: SearchResult[] = [];
  if (geoapifyApiKey) {
    try {
      const geoapifyUrl = new URL("https://api.geoapify.com/v1/geocode/autocomplete");
      geoapifyUrl.searchParams.set("text", query);
      geoapifyUrl.searchParams.set("format", "json");
      geoapifyUrl.searchParams.set("filter", "countrycode:lv");
      geoapifyUrl.searchParams.set("bias", "proximity:24.1052,56.9496");
      geoapifyUrl.searchParams.set("lang", "lv");
      geoapifyUrl.searchParams.set("limit", "5");
      geoapifyUrl.searchParams.set("apiKey", geoapifyApiKey);
      const response = await fetch(geoapifyUrl, {
        headers: {
          Accept: "application/json",
        },
        signal: AbortSignal.timeout(6000),
      });
      if (response.ok) {
        const data = (await response.json()) as {
          results?: Array<{ formatted?: string; name?: string; lat?: number; lon?: number }>;
        };
        geoapifyResults = (data.results || [])
          .map((result) => {
            const label = shortAddress(result.formatted || result.name);
            return label && typeof result.lat === "number" && typeof result.lon === "number"
              ? { label, lat: result.lat, lng: result.lon }
              : null;
          })
          .filter((result): result is SearchResult => result !== null);
      }
    } catch {
      // The existing address search still provides results if Geoapify is unavailable.
    }
  }

  const url = new URL("https://photon.komoot.io/api");
  url.searchParams.set("q", query);
  url.searchParams.set("limit", "5");
  url.searchParams.set("lat", "56.9496");
  url.searchParams.set("lon", "24.1052");
  url.searchParams.set("zoom", "6");

  try {
    const response = await fetch(url, {
      headers: {
        Accept: "application/geo+json",
        "User-Agent": "DarbaLaikaApp/1.0 (address search)",
      },
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error("Geocoder request failed");

    const data = (await response.json()) as { features?: PhotonFeature[] };
    const addressResults = (data.features || [])
      .map((feature) => {
        const coordinates = feature.geometry?.coordinates;
        if (!coordinates) return null;
        const [lng, lat] = coordinates;
        const label = addressLabel(feature.properties);
        return label && Number.isFinite(lat) && Number.isFinite(lng)
          ? { label, lat, lng }
          : null;
      })
      .filter(
        (
          result,
        ): result is { label: string; lat: number; lng: number } =>
          result !== null,
      );

    const seenLabels = new Set<string>();
    const results = [...geoapifyResults, ...addressResults].filter((result) => {
      const normalized = result.label.toLocaleLowerCase("lv-LV");
      if (seenLabels.has(normalized)) return false;
      seenLabels.add(normalized);
      return true;
    });

    cache.set(cacheKey, {
      results,
      expiresAt: Date.now() + 60 * 60 * 1000,
    });
    return NextResponse.json(
      { results },
      { headers: { "Cache-Control": "public, max-age=300" } },
    );
  } catch {
    if (geoapifyResults.length > 0) {
      return NextResponse.json({ results: geoapifyResults });
    }
    return NextResponse.json(
      { error: "Adrešu meklēšana pašlaik nav pieejama.", results: [] },
      { status: 503 },
    );
  }
}
