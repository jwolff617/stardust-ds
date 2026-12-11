import { session, needLogin, reply } from "@/lib/api";
import { connect, disconnect, listConnections } from "@/lib/entries";

export async function GET() {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  return Response.json(await listConnections(supabase, userId));
}

// { to } connects. { to, undo: true } undoes or declines.
export async function POST(request: Request) {
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  const to = String(b.to ?? "");
  return reply(b.undo ? await disconnect(supabase, userId, to) : await connect(supabase, userId, to));
}
