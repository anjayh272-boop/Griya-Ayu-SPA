import fs from 'fs';

const DEFAULT_TIME_SLOTS = [
  { time: '09:00', active: true },
  { time: '11:00', active: true },
  { time: '13:00', active: true },
  { time: '15:00', active: true },
  { time: '17:00', active: true },
  { time: '19:00', active: true },
];

const DEFAULT_CLOSED_WEEKDAYS = [0]; // Minggu libur default

const DEFAULT_SERVICE_AVAILABILITY = {
  studioEnabled: true,
  homeServiceEnabled: true,
  studioWeekdays: [1, 2, 3, 4, 5, 6],
  homeServiceWeekdays: [0, 1, 2, 3, 4, 5, 6],
};

const WEEKDAY_ORDER = [
  { index: 1, day: 'Senin', day_en: 'Monday' },
  { index: 2, day: 'Selasa', day_en: 'Tuesday' },
  { index: 3, day: 'Rabu', day_en: 'Wednesday' },
  { index: 4, day: 'Kamis', day_en: 'Thursday' },
  { index: 5, day: 'Jumat', day_en: 'Friday' },
  { index: 6, day: 'Sabtu', day_en: 'Saturday' },
  { index: 0, day: 'Minggu', day_en: 'Sunday' },
];

const LOCKED_PAYMENT_STATUSES = new Set([
  'Lunas',
  'Berhasil',
  'Menunggu Verifikasi Admin',
  'Booking Cash (Bayar di Lokasi)',
  'Terkonfirmasi (ACC Admin)',
]);

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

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

function getWibNowParts(nowMs = Date.now()) {
  const wib = new Date(nowMs + WIB_OFFSET_MS);
  const year = wib.getUTCFullYear();
  const month = String(wib.getUTCMonth() + 1).padStart(2, '0');
  const day = String(wib.getUTCDate()).padStart(2, '0');
  const hour = String(wib.getUTCHours()).padStart(2, '0');
  const minute = String(wib.getUTCMinutes()).padStart(2, '0');

  return {
    dateIso: `${year}-${month}-${day}`,
    dayOfWeek: wib.getUTCDay(),
    currentTimeHm: `${hour}:${minute}`,
    currentMinutes: wib.getUTCHours() * 60 + wib.getUTCMinutes(),
  };
}

function isBookingLockingSlot(booking) {
  if (!booking) return false;
  if (!LOCKED_PAYMENT_STATUSES.has(booking.paymentStatus)) return false;
  if (
    booking.status === 'Cancelled' ||
    booking.status === 'Refund_Requested' ||
    booking.status === 'Refund_Completed' ||
    booking.status === 'Pending_Payment'
  ) {
    return false;
  }
  if (
    booking.paymentStatus === 'Menunggu Cek Refund Admin' ||
    booking.paymentStatus === 'Refund Selesai / Dibatalkan'
  ) {
    return false;
  }
  return true;
}

async function fetchSpaSettings(baseUrl) {
  const res = await fetch(`${baseUrl}/documents/griya_config/settings`, {
    cache: 'no-store',
  });
  if (res.status === 404) return {};
  if (!res.ok) {
    throw new Error(`Firestore settings error: HTTP ${res.status}`);
  }
  const data = await res.json();
  return decodeFirestoreFields(data.fields || {});
}

async function fetchBookingsForDate(baseUrl, dateIso) {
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
            value: { stringValue: dateIso },
          },
        },
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`Firestore bookings query error: HTTP ${res.status}`);
  }
  const rows = await res.json();
  if (!Array.isArray(rows)) return [];
  return rows
    .filter((row) => row && row.document && row.document.fields)
    .map((row) => decodeFirestoreFields(row.document.fields));
}

export async function getScheduleStatusPayload(nowMs = Date.now()) {
  const cfg = loadFirebaseConfig();
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${cfg.projectId}/databases/${cfg.firestoreDatabaseId}`;
  const wibNow = getWibNowParts(nowMs);

  const [settings, todayBookings] = await Promise.all([
    fetchSpaSettings(baseUrl),
    fetchBookingsForDate(baseUrl, wibNow.dateIso),
  ]);

  const timeSlots =
    Array.isArray(settings.timeSlots) && settings.timeSlots.length > 0
      ? settings.timeSlots
      : DEFAULT_TIME_SLOTS;

  const sortedSlots = [...timeSlots].sort((a, b) =>
    String(a.time || '').localeCompare(String(b.time || ''))
  );

  const activeSlots = sortedSlots
    .filter((s) => s && s.active !== false && typeof s.time === 'string')
    .map((s) => s.time);

  const closedWeekdays = Array.isArray(settings.closedWeekdays)
    ? settings.closedWeekdays.map(Number)
    : DEFAULT_CLOSED_WEEKDAYS;

  const closedSpecificDates = Array.isArray(settings.closedSpecificDates)
    ? settings.closedSpecificDates.map(String)
    : [];

  const serviceAvailability = {
    ...DEFAULT_SERVICE_AVAILABILITY,
    ...(settings.serviceAvailability && typeof settings.serviceAvailability === 'object'
      ? settings.serviceAvailability
      : {}),
  };

  const isClosedWeekday = closedWeekdays.includes(wibNow.dayOfWeek);
  const isClosedSpecificDate = closedSpecificDates.includes(wibNow.dateIso);
  const isOpenToday = !isClosedWeekday && !isClosedSpecificDate && activeSlots.length > 0;

  const bookedTimesToday = new Set(
    todayBookings.filter(isBookingLockingSlot).map((b) => String(b.time || ''))
  );

  const availableSlotsToday = isOpenToday
    ? activeSlots.filter((timeStr) => {
        const [hh, mm] = timeStr.split(':').map(Number);
        const slotMinutes = (hh || 0) * 60 + (mm || 0);
        if (slotMinutes <= wibNow.currentMinutes) return false;
        if (bookedTimesToday.has(timeStr)) return false;
        return true;
      })
    : [];

  const todayMeta =
    WEEKDAY_ORDER.find((d) => d.index === wibNow.dayOfWeek) || WEEKDAY_ORDER[0];

  const todayHours = {
    date: wibNow.dateIso,
    day: todayMeta.day,
    day_en: todayMeta.day_en,
    is_open: isOpenToday,
    open: isOpenToday ? activeSlots[0] : null,
    close: isOpenToday ? activeSlots[activeSlots.length - 1] : null,
    slots: isOpenToday ? activeSlots : [],
  };

  const weeklySchedule = WEEKDAY_ORDER.map((d) => {
    const dayOpen = !closedWeekdays.includes(d.index) && activeSlots.length > 0;
    return {
      day_index: d.index,
      day: d.day,
      day_en: d.day_en,
      is_open: dayOpen,
      open: dayOpen ? activeSlots[0] : null,
      close: dayOpen ? activeSlots[activeSlots.length - 1] : null,
      studio_available: Boolean(
        dayOpen &&
          serviceAvailability.studioEnabled &&
          Array.isArray(serviceAvailability.studioWeekdays) &&
          serviceAvailability.studioWeekdays.includes(d.index)
      ),
      home_service_available: Boolean(
        dayOpen &&
          serviceAvailability.homeServiceEnabled &&
          Array.isArray(serviceAvailability.homeServiceWeekdays) &&
          serviceAvailability.homeServiceWeekdays.includes(d.index)
      ),
    };
  });

  const noteParts = [];
  if (isClosedSpecificDate) {
    noteParts.push(`Libur khusus pada tanggal ${wibNow.dateIso}`);
  } else if (isClosedWeekday) {
    noteParts.push(`Libur rutin setiap hari ${todayMeta.day}`);
  } else if (activeSlots.length === 0) {
    noteParts.push('Seluruh slot jam operasional sedang dinonaktifkan oleh admin');
  }
  if (typeof settings.holidayNote === 'string' && settings.holidayNote.trim()) {
    noteParts.push(settings.holidayNote.trim());
  }
  if (typeof settings.notes === 'string' && settings.notes.trim()) {
    noteParts.push(settings.notes.trim());
  }

  return {
    is_open_today: isOpenToday,
    today_hours: todayHours,
    weekly_schedule: weeklySchedule,
    available_slots_today: availableSlotsToday,
    notes: noteParts.length > 0 ? noteParts.join('. ') : null,
    timezone: 'Asia/Jakarta',
    current_time_wib: wibNow.currentTimeHm,
    closed_specific_dates: closedSpecificDates,
    service_availability: serviceAvailability,
    updated_at: settings.updatedAt || null,
  };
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
    const payload = await getScheduleStatusPayload();
    return res.status(200).json(payload);
  } catch (error) {
    return res.status(500).json({
      error: error instanceof Error ? error.message : String(error),
    });
  }
}
