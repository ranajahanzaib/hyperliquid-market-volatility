const API = process.env.OBSERVATORY_API_URL ?? "http://127.0.0.1:8080";

export async function GET(request: Request) {
  const incoming = new URL(request.url);
  const upstreamUrl = new URL(`${API}/v1/markets`);
  for (const key of ["asset_class", "venue", "search", "market_id", "limit"]) {
    const value = incoming.searchParams.get(key);
    if (value) upstreamUrl.searchParams.set(key, value);
  }
  try {
    const upstream = await fetch(upstreamUrl, {
      cache: "no-store",
      signal: AbortSignal.timeout(5000),
    });
    return Response.json(await upstream.json(), { status: upstream.status });
  } catch {
    return Response.json(
      { error: "The local Axum API is not reachable." },
      { status: 503 },
    );
  }
}
