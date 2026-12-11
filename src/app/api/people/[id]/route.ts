import { session } from "@/lib/api";
import { getPerson } from "@/lib/entries";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase, userId } = await session();
  const person = await getPerson(supabase, userId, id);
  return person ? Response.json(person) : Response.json({ error: "Not found." }, { status: 404 });
}
