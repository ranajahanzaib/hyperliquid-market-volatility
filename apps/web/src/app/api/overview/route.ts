const API = process.env.OBSERVATORY_API_URL ?? "http://127.0.0.1:8080";

export async function GET() {
  try {
    const upstream = await fetch(`${API}/v1/overview`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    const body = await upstream.json();
    return Response.json(body, { status: upstream.status });
  } catch {
    return Response.json(
      {
        error:
          "The local Axum API is not running. Start the workspace with `make dev`.",
      },
      { status: 503 },
    );
  }
}
