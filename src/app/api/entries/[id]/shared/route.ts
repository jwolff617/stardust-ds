import { session, needLogin, reply } from "@/lib/api";
import { addMember, addReply, deleteReply, removeMember, sharedInfo } from "@/lib/entries";

type Ctx = { params: Promise<{ id: string }> };

// A shared card's people and replies.
export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const info = await sharedInfo(supabase, userId, id);
  return info ? Response.json(info) : Response.json({ error: "Not shared with you." }, { status: 404 });
}

// { invite: userId } | { remove: userId } | { reply: text } | { deleteReply: replyId }
export async function POST(request: Request, { params }: Ctx) {
  const { id } = await params;
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  if (typeof b.invite === "string") return reply(await addMember(supabase, userId, id, b.invite));
  if (typeof b.remove === "string") return reply(await removeMember(supabase, userId, id, b.remove));
  if (typeof b.reply === "string") return reply(await addReply(supabase, userId, id, b.reply));
  if (typeof b.deleteReply === "string") return reply(await deleteReply(supabase, b.deleteReply));
  return Response.json({ error: "Nothing to do." }, { status: 400 });
}
