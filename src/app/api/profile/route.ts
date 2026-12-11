import { session, needLogin, reply } from "@/lib/api";
import { getMyProfile, saveMyProfile } from "@/lib/entries";

export async function GET() {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  return Response.json(await getMyProfile(supabase, userId));
}

export async function PATCH(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  return reply(await saveMyProfile(supabase, userId, await request.json()));
}
