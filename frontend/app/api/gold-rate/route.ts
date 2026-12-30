import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Optional live gold rate (INR per gram, 24K). Requires GOLD_API_KEY (goldapi.io).
 * The client always has a manual-entry fallback, so failures here are non-fatal.
 * The value is an international spot-based price; lenders quote their own rate.
 */
export async function GET() {
  const apiKey = process.env.GOLD_API_KEY;
  if (!apiKey) {
    return NextResponse.json({ error: 'Live gold rate is not configured. Enter the rate manually.' }, { status: 501 });
  }

  try {
    const res = await fetch('https://www.goldapi.io/api/XAU/INR', {
      headers: { 'x-access-token': apiKey, 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return NextResponse.json({ error: `Rate provider returned ${res.status}` }, { status: 502 });
    }
    const data = await res.json();
    const ratePerGram24K = Number(data?.price_gram_24k);
    if (!Number.isFinite(ratePerGram24K) || ratePerGram24K <= 0) {
      return NextResponse.json({ error: 'Rate provider returned no usable price' }, { status: 502 });
    }
    return NextResponse.json({ ratePerGram24K: Math.round(ratePerGram24K * 100) / 100, fetchedAt: new Date().toISOString() });
  } catch {
    return NextResponse.json({ error: 'Could not reach the rate provider' }, { status: 502 });
  }
}
