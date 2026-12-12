import { session } from "@/lib/api";
import { searchCards } from "@/lib/entries";
import { searchFromUrl } from "@/lib/search-params";

// Everyone's public notes, ranked. Open to anyone, signed in or not.
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  return Response.json(await searchCards(supabase, userId, searchFromUrl(request.url, "public")));
}
