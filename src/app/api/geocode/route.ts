import { session, needLogin } from "@/lib/api";

// Finds a place on the map, only when someone taps "Find on map" or "Use
// where I am". Asks OpenStreetMap from our server, so their address goes
// out without their IP or account. Gives back a pin and a suggested
// "Neighborhood, City".

const UA = "StardustCosmos/1.0 (journal app; place lookups on request)";

type Addr = Record<string, string | undefined>;
type Hit = { lat: string; lon: string; display_name: string; address?: Addr };

function areaOf(a: Addr | undefined): string {
  if (!a) return "";
  const hood = a.neighbourhood ?? a.suburb ?? a.quarter ?? a.city_district ?? a.borough;
  const city = a.city ?? a.town ?? a.village ?? a.hamlet ?? a.municipality ?? a.county;
  const parts = [hood, city].filter(Boolean) as string[];
  if (parts.length < 2 && a.state) parts.push(a.state);
  return [...new Set(parts)].join(", ");
}

function addressOf(a: Addr | undefined): string {
  if (!a) return "";
  if (!a.road) return "";
  const street = [a.house_number, a.road].filter(Boolean).join(" ");
  const city = a.city ?? a.town ?? a.village;
  return [street, city].filter(Boolean).join(", ");
}

let last = 0;
async function ask(path: string): Promise<unknown> {
  // OpenStreetMap asks for no more than one lookup a second.
  const wait = last + 1000 - Date.now();
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  last = Date.now();
  const res = await fetch(`https://nominatim.openstreetmap.org${path}`, { headers: { "User-Agent": UA, "Accept-Language": "en" }, cache: "no-store" });
  if (!res.ok) throw new Error("lookup failed");
  return res.json();
}

export async function GET(request: Request) {
  const { userId } = await session();
  if (!userId) return needLogin();
  const p = new URL(request.url).searchParams;
  try {
    if (p.has("lat") && p.has("lng")) {
      const lat = Number(p.get("lat"));
      const lng = Number(p.get("lng"));
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return Response.json({ error: "Bad spot." }, { status: 400 });
      const h = (await ask(`/reverse?format=jsonv2&addressdetails=1&zoom=18&lat=${lat}&lon=${lng}`)) as Hit;
      return Response.json([{ lat, lng, area: areaOf(h.address), address: addressOf(h.address), label: h.display_name }]);
    }
    const q = (p.get("q") ?? "").trim().slice(0, 200);
    if (!q) return Response.json([]);
    const hits = (await ask(`/search?format=jsonv2&addressdetails=1&limit=5&q=${encodeURIComponent(q)}`)) as Hit[];
    return Response.json(
      hits.map((h) => ({ lat: Number(h.lat), lng: Number(h.lon), area: areaOf(h.address), address: addressOf(h.address), label: h.display_name })),
    );
  } catch {
    return Response.json({ error: "Couldn't reach the map. Try again in a moment." }, { status: 502 });
  }
}
