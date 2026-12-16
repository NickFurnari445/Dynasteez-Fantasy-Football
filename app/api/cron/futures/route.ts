import { captureFutures } from "@/lib/odds-data";

export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`)
    return new Response(null, { status: 401 });
  try {
    return Response.json({ result: await captureFutures() }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Check storage configuration and finalized Sleeper data." }, { status: 503 });
  }
}
