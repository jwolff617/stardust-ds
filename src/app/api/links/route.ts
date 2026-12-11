import { session, needLogin } from "@/lib/api";
import { allLinks, mentionables } from "@/lib/entries";

// ?names=1: your cards that can be @mentioned. Otherwise every link you have.
export async function GET(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  if (new URL(request.url).searchParams.has("names")) return Response.json(await mentionables(supabase, userId));
  return Response.json(await allLinks(supabase, userId));
}
