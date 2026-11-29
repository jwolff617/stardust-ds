// Notes are always private (0061). Kept so an old open tab gets a clear answer.
export async function POST() {
  return Response.json({ error: "Notes are always private." }, { status: 400 });
}
