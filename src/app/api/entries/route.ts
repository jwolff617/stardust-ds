import { session, needLogin, reply, tzOf } from "@/lib/api";
import { createEntry, isKind, listMine } from "@/lib/entries";

// Your entries. ?q= searches, ?archived=open|archived|all.
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const p = new URL(request.url).searchParams;
  const a = p.get("archived");
  const archived = a === "archived" || a === "all" ? a : "open";
  const kind = p.get("kind");
  return Response.json(await listMine(supabase, userId, { q: p.get("q") ?? "", archived, kind: isKind(kind) ? kind : undefined }));
}

export async function POST(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  if (!isKind(b.kind)) return Response.json({ error: "Journal or note?" }, { status: 400 });
  return reply(await createEntry(supabase, userId, { kind: b.kind, title: String(b.title ?? ""), body: String(b.body ?? ""), timeFrame: b.timeFrame, ring: b.ring }, tzOf(request)));
}
