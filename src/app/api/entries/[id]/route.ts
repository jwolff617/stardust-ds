import { session, needLogin, reply, tzOf } from "@/lib/api";
import { deleteEntry, getEntry, updateEntry } from "@/lib/entries";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const { supabase, userId } = await session();
  const entry = await getEntry(supabase, userId, id);
  return entry ? Response.json(entry) : Response.json({ error: "Not found." }, { status: 404 });
}

export async function PATCH(request: Request, { params }: Ctx) {
  const { id } = await params;
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  const b = await request.json();
  return reply(await updateEntry(supabase, userId, id, b, tzOf(request)));
}

export async function DELETE(_request: Request, { params }: Ctx) {
  const { id } = await params;
  const { supabase, userId } = await session();
  if (!userId) return needLogin();
  return reply(await deleteEntry(supabase, userId, id));
}
