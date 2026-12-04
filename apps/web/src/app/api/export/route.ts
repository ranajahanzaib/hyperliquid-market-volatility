const API = process.env.OBSERVATORY_API_URL ?? "http://127.0.0.1:8080";

export async function GET() {
  try {
    const response = await fetch(`${API}/v1/overview`, {
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok)
      return Response.json(await response.json(), { status: response.status });
    const payload = await response.json();
    const columns = [
      "market_id",
      "asset_class",
      "venue",
      "coin",
      "observations",
      "annualized_volatility",
      "realized_variance",
      "coverage_pct",
      "unknown_gaps",
    ] as const;
    const quote = (v: unknown) => `"${String(v ?? "").replaceAll('"', '""')}"`;
    const rows = payload.rankings.map((row: Record<string, unknown>) =>
      columns.map((key) => quote(row[key])).join(","),
    );
    const csv = `${columns.join(",")}\n${rows.join("\n")}\n`;
    return new Response(csv, {
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": "attachment; filename=volatility-ranking.csv",
      },
    });
  } catch {
    return Response.json(
      { error: "The local Axum API is not reachable." },
      { status: 503 },
    );
  }
}
