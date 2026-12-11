import { session } from "@/lib/api";
import { searchNotes } from "@/lib/entries";

// Everyone's public notes. Open to anyone, signed in or not.
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  const q = new URL(request.url).searchParams.get("q") ?? "";
  return Response.json(await searchNotes(supabase, userId, q));
}
