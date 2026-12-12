import { session, needLogin, reply, tzOf } from "@/lib/api";
import { createEntry, isKind, listMine, searchCards, sharedWithMe } from "@/lib/entries";
import { searchFromUrl } from "@/lib/search-params";

// Your cards. With ?q=, ?type=, ?ring=, ?when=, ?lat=&lng= it's a ranked
// search; plain ?archived=open|archived|all lists newest first. ?shared=1
// adds open cards others shared with you (the cosmos puts them on the Shared arm).
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const s = searchFromUrl(request.url, "mine");
  if (s.isSearch) return Response.json(await searchCards(supabase, userId, s));
  const p = new URL(request.url).searchParams;
  const a = p.get("archived");
  const archived = a === "archived" || a === "all" ? a : "open";
  const kind = p.get("kind");
  const own = await listMine(supabase, userId, { archived, kind: isKind(kind) ? kind : undefined });
  if (p.get("shared") !== "1" || archived !== "open") return Response.json(own);
  const theirs = await sharedWithMe(supabase, userId);
  return Response.json([...own, ...theirs.filter((e) => !own.some((o) => o.id === e.id))]);
}

export async function POST(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  if (!isKind(b.kind)) return Response.json({ error: "Journal or note?" }, { status: 400 });
  return reply(
    await createEntry(
      supabase,
      userId,
      {
        kind: b.kind,
        title: String(b.title ?? ""),
        body: String(b.body ?? ""),
        timeFrame: b.timeFrame,
        ring: b.ring,
        type: b.type,
        placeArea: b.placeArea,
        placeAddress: b.placeAddress,
        lat: b.lat,
        lng: b.lng,
        startsAt: b.startsAt,
        endsAt: b.endsAt,
        link: b.link,
        haveNeed: b.haveNeed,
      },
      tzOf(request),
    ),
  );
}
