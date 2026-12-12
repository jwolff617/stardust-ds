import { session, needLogin } from "@/lib/api";
import { linksOf } from "@/lib/entries";

// What this card @mentions, and what @mentions it.
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  return Response.json(await linksOf(supabase, userId, id));
}
