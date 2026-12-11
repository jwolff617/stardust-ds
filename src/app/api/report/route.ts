import { session, needLogin, reply } from "@/lib/api";
import { reportNote } from "@/lib/entries";

// Report a public note. Three reports hide it.
export async function POST(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  return reply(await reportNote(supabase, userId, String(b.id ?? ""), String(b.reason ?? "")));
}
