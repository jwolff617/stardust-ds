import { session, needLogin, reply } from "@/lib/api";
import { connect, disconnect, listConnections, sharedWithMe } from "@/lib/entries";

export async function GET() {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const [c, shared] = await Promise.all([listConnections(supabase, userId), sharedWithMe(supabase, userId)]);
  return Response.json({ ...c, shared });
}

// { to } connects. { to, undo: true } undoes or declines.
export async function POST(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  const to = String(b.to ?? "");
  return reply(b.undo ? await disconnect(supabase, userId, to) : await connect(supabase, userId, to));
}
