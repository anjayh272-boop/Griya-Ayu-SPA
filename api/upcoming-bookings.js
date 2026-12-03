import fs from 'fs';

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

const LOCKED_PAYMENT_STATUSES = new Set([
  'Lunas',
  'Berhasil',
  'Menunggu Verifikasi Admin',
  'Booking Cash (Bayar di Lokasi)',
  'Terkonfirmasi (ACC Admin)',
]);

function loadFirebaseConfig() {
  try {
    const raw = fs.readFileSync(
      new URL('../firebase-applet-config.json', import.meta.url),
      'utf8'
    );
    return JSON.parse(raw);
  } catch {
    return {
      projectId: 'gen-lang-client-0182914576',
      firestoreDatabaseId: 'ai-studio-griyaayu-94207823-6d62-40b7-8169-550cccae44cf',
    };
  }
}

function decodeFirestoreValue(val) {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('arrayValue' in val) {
    const values = val.arrayValue?.values || [];
    return values.map(decodeFirestoreValue);
  }
  if ('mapValue' in val) {
    return decodeFirestoreFields(val.mapValue?.fields || {});
  }
  return undefined;
}

function decodeFirestoreFields(fields) {
  const result = {};
  for (const [key, value] of Object.entries(fields || {})) {
    result[key] = decodeFirestoreValue(value);
  }
  return result;
}

function getTodayWibIso(nowMs = Date.now()) {
  const wib = new Date(nowMs + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function isUpcomingActiveBooking(booking) {
  if (!booking || !booking.id) return false;
  if (
    booking.status === 'Cancelled' ||
    booking.status === 'Completed' ||
    booking.status === 'Refund_Requested' ||
    booking.status === 'Refund_Completed' ||
    booking.status === 'Pending_Payment'
  ) {
    return false;
  }
  if (
    booking.paymentStatus === 'Gagal' ||
    booking.paymentStatus === 'Kedaluwarsa' ||
    booking.paymentStatus === 'Pending' ||
    booking.paymentStatus === 'Menunggu Cek Refund Admin' ||
    booking.paymentStatus === 'Refund Selesai / Dibatalkan'
  ) {
    return false;
  }
  return (
    booking.status === 'Paid' ||
    booking.status === 'Verified' ||
    LOCKED_PAYMENT_STATUSES.has(booking.paymentStatus)
  );
}

function inferBookingLocation(itemsText) {
  if (/home\s*service/i.test(String(itemsText || ''))) {
    return 'Home Service';
  }
  return 'Studio Griya Ayu (Perumahan Graha Cipta 5 Blok E7 No.3)';
}

export async function getUpcomingBookingsPayload(nowMs = Date.now()) {
  const cfg = loadFirebaseConfig();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}`;
  const todayIso = getTodayWibIso(nowMs);

  const res = await fetch(`${baseUrl}/documents:runQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    cache: 'no-store',
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'griya_bookings' }],
        where: {
          fieldFilter: {
            field: { fieldPath: 'date' },
            op: 'EQUAL',
            value: { stringValue: todayIso },
          },
        },
      },
    }),
  });

  if (!res.ok) {
    throw new Error(`Firestore bookings query error: HTTP ${res.status}`);
  }

  const rows = await res.json();
  const rawBookings = Array.isArray(rows)
    ? rows
        .filter((row) => row && row.document && row.document.fields)
        .map((row) => decodeFirestoreFields(row.document.fields))
    : [];

  const bookings = rawBookings
    .filter(isUpcomingActiveBooking)
    .map((b) => ({
      id: b.id,
      customerName: b.customer || 'Pelanggan',
      phone: b.wa || '',
      serviceName: b.items || 'Treatment Griya Ayu',
      date: b.date,
      time: b.time || '',
      location: inferBookingLocation(b.items),
      status: b.status || 'Paid',
    }))
    .sort((a, b) => String(a.time).localeCompare(String(b.time)));

  return { bookings };
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader(
    'Cache-Control',
    'no-store, no-cache, must-revalidate, proxy-revalidate'
  );
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
  res.setHeader('Vercel-CDN-Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  if (req.method !== 'GET') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const payload = await getUpcomingBookingsPayload();
    return res.status(200).json(payload);
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
