declare const process: { env: Record<string, string | undefined> };

const buckets = new Map<string, { count: number; resetAt: number }>();

function getClientIp(request: any) {
  const forwarded = request.headers?.['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) return forwarded.split(',')[0].trim();
  return request.headers?.['x-real-ip'] || 'unknown';
}

function isRateLimited(ip: string) {
  const now = Date.now();
  const windowMs = 60_000;
  const limit = 10;
  const bucket = buckets.get(ip);

  if (!bucket || bucket.resetAt <= now) {
    buckets.set(ip, { count: 1, resetAt: windowMs + now });
    return false;
  }

  if (bucket.count >= limit) return true;
  bucket.count += 1;
  return false;
}

export default async function handler(request: any, response: any) {
  response.setHeader('Access-Control-Allow-Origin', '*');
  response.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (request.method === 'OPTIONS') {
    response.status(204).end();
    return;
  }

  if (request.method !== 'POST') {
    response.status(405).json({ error: 'Method not allowed' });
    return;
  }

  const ip = getClientIp(request);
  if (isRateLimited(ip)) {
    response.setHeader('Retry-After', '60');
    response.status(429).json({ error: 'Too many requests' });
    return;
  }

  const toppings = Array.isArray(request.body?.toppings)
    ? request.body.toppings
        .filter((topping: unknown): topping is string => typeof topping === 'string')
        .map((topping: string) => topping.trim())
        .filter(Boolean)
        .slice(0, 100)
    : [];

  if (toppings.length === 0) {
    response.status(400).json({ error: 'No toppings available' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    response.status(503).json({ error: 'AI service unavailable' });
    return;
  }

  try {
    const prompt = `כתוב משפט אחד קצר, מצחיק ואינפורמלי בעברית שיחתית על פיצה עם התוספות הבאות: ${toppings.join(', ')}. היה ידידותי, קליל ומשוגע קצת, בלי כותרות, מרכאות או הסברים נוספים. אל תחרוג מ-12 מילים.`;

    const geminiResponse = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.9,
            maxOutputTokens: 80,
          },
        }),
      },
    );

    if (!geminiResponse.ok) {
      const errorPayload = await geminiResponse.json().catch(() => null) as
        | { error?: { message?: string } }
        | null;
      const googleMessage = errorPayload?.error?.message?.trim() || 'Unknown Gemini API error';

      console.error('Gemini API error', {
        status: geminiResponse.status,
        message: googleMessage,
      });

      response.status(geminiResponse.status).json({
        status: geminiResponse.status,
        error: googleMessage,
      });
      return;
    }

    const payload = await geminiResponse.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };

    const text = payload.candidates?.[0]?.content?.parts
      ?.map((part) => part.text || '')
      .join('')
      .replace(/["׳“”]/g, '')
      .trim();

    if (!text) {
      throw new Error('Gemini returned no text');
    }

    response.status(200).json({ text: text.slice(0, 160) });
  } catch (_error) {
    response.status(502).json({ error: 'AI request failed' });
  }
}
