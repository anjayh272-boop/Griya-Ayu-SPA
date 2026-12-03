const DEFAULT_WA_GATEWAY_URL =
  'https://occurrence-metadata-where-finding.trycloudflare.com';

function resolveGatewayEndpoint() {
  const rawBase = (process.env.WA_GATEWAY_URL || DEFAULT_WA_GATEWAY_URL)
    .trim()
    .replace(/\/+$/, '');
  if (rawBase.endsWith('/api/new-booking')) {
    return rawBase;
  }
  return `${rawBase}/api/new-booking`;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'POST') {
    return res.status(405).json({ status: false, error: 'Method Not Allowed' });
  }

  try {
    const body =
      typeof req.body === 'string' ? JSON.parse(req.body || '{}') : req.body || {};

    const payload = {
      id: body.id,
      customerName: body.customerName,
      phone: body.phone,
      serviceName: body.serviceName,
      date: body.date,
      time: body.time,
      location: body.location,
      paymentMethod: body.paymentMethod,
      totalPrice: body.totalPrice,
    };

    if (!payload.id || !payload.phone || !payload.date || !payload.time) {
      return res.status(400).json({
        status: false,
        error: 'Payload booking tidak lengkap (id, phone, date, time wajib diisi).',
      });
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);

    try {
      const response = await fetch(resolveGatewayEndpoint(), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      const rawText = await response.text();
      let data;
      try {
        data = JSON.parse(rawText);
      } catch {
        data = { status: response.ok, raw: rawText };
      }

      return res.status(response.ok ? 200 : response.status).json(data);
    } catch (fetchErr) {
      clearTimeout(timeoutId);
      return res.status(502).json({
        status: false,
        error:
          fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
      });
    }
  } catch (error) {
    return res.status(500).json({
      status: false,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
