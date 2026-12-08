import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  Unsubscribe,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase.ts';
import {
  AppNotification,
  BookingOrder,
  HomePromoBanner,
  PointReward,
  ServiceItem,
  ServiceLocationAvailability,
  TimeSlot,
  User,
} from '../types/index.ts';
import { normalizePhoneDigits } from './spaLogic.ts';

export const CLOUD_COLLECTIONS = {
  CUSTOMERS: 'griya_customers',
  BOOKINGS: 'griya_bookings',
  NOTIFICATIONS: 'griya_notifications',
  CONFIG: 'griya_config',
} as const;

export const SETTINGS_DOC_ID = 'settings';

export interface GlobalSpaSettingsDoc {
  timeSlots?: TimeSlot[];
  closedWeekdays?: number[];
  closedSpecificDates?: string[];
  adminProfile?: User;
  pointRewards?: PointReward[];
  singleServices?: ServiceItem[];
  packageServices?: ServiceItem[];
  serviceAvailability?: ServiceLocationAvailability;
  homePromoBanner?: HomePromoBanner;
  updatedAt?: number;
}

const MAX_IMAGE_CHARS = 700_000;
const NEW_BOOKING_DISPATCH_STORAGE_KEY = 'griya_dispatched_new_bookings_v1';
const dispatchedNewBookingIds = new Set<number>();

function hasDispatchedNewBooking(orderId: number): boolean {
  if (dispatchedNewBookingIds.has(orderId)) return true;
  try {
    const raw = sessionStorage.getItem(NEW_BOOKING_DISPATCH_STORAGE_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.includes(orderId);
  } catch {
    return false;
  }
}

function markNewBookingDispatched(orderId: number): void {
  dispatchedNewBookingIds.add(orderId);
  try {
    const raw = sessionStorage.getItem(NEW_BOOKING_DISPATCH_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(parsed) ? [...new Set([...parsed, orderId])].slice(-100) : [orderId];
    sessionStorage.setItem(NEW_BOOKING_DISPATCH_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Non-fatal
  }
}

function inferBookingLocation(items: string): string {
  return /home\s*service/i.test(items || '')
    ? 'Home Service'
    : 'Studio Griya Ayu (Perumahan Graha Cipta 5 Blok E7 No.3)';
}

function isConfirmedNewBooking(order: BookingOrder): boolean {
  if (!order || !order.id) return false;
  if (
    order.status === 'Cancelled' ||
    order.status === 'Completed' ||
    order.status === 'Refund_Requested' ||
    order.status === 'Refund_Completed' ||
    order.status === 'Pending_Payment'
  ) {
    return false;
  }
  return order.status === 'Paid' || order.status === 'Verified';
}

async function notifyNewBookingGateway(order: BookingOrder): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!isConfirmedNewBooking(order)) return;
  if (hasDispatchedNewBooking(order.id)) return;

  markNewBookingDispatched(order.id);

  try {
    await fetch('/api/new-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: order.id,
        customerName: order.customer,
        phone: order.wa,
        serviceName: order.items,
        date: order.date,
        time: order.time,
        location: inferBookingLocation(order.items),
        paymentMethod: order.paymentChannel || order.payMethod,
        totalPrice: order.total,
      }),
    });
  } catch {
    // Non-fatal: pengiriman WA otomatis berjalan di latar belakang
  }
}

const WA_CANCEL_DISPATCHED_KEY = 'griya_wa_cancel_dispatched_ids';

function hasDispatchedCancelBooking(orderId: number): boolean {
  try {
    const raw = localStorage.getItem(WA_CANCEL_DISPATCHED_KEY);
    if (!raw) return false;
    const list = JSON.parse(raw);
    return Array.isArray(list) && list.includes(orderId);
  } catch {
    return false;
  }
}

function markCancelBookingDispatched(orderId: number): void {
  try {
    const raw = localStorage.getItem(WA_CANCEL_DISPATCHED_KEY);
    const list: number[] = raw ? JSON.parse(raw) : [];
    const next = Array.isArray(list) ? Array.from(new Set([...list, orderId])).slice(-200) : [orderId];
    localStorage.setItem(WA_CANCEL_DISPATCHED_KEY, JSON.stringify(next));
  } catch {
    // Abaikan jika localStorage penuh
  }
}

export async function notifyCancelBookingGateway(
  order: BookingOrder,
  reasonOverride?: string
): Promise<void> {
  if (typeof window === 'undefined') return;
  if (!order || !order.id) return;
  if (hasDispatchedCancelBooking(order.id)) return;

  markCancelBookingDispatched(order.id);

  try {
    await fetch('/api/cancel-booking', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: order.id,
        customerName: order.customer,
        phone: order.wa,
        serviceName: order.items,
        date: order.date,
        time: order.time,
        paymentMethod: order.paymentChannel || order.payMethod,
        totalPrice: order.total,
        reason: reasonOverride ?? order.refundRequest?.reason ?? '',
      }),
    });
  } catch {
    // Non-fatal: pengiriman notifikasi pembatalan WA berjalan di latar belakang
  }
}

function stripUndefined<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

function resolveCustomerDocId(rawPhone: string, googleUid?: string): string {
  const digits = normalizePhoneDigits(rawPhone || '');
  if (digits.length >= 5) return digits.slice(0, 30);
  const safeRaw = (rawPhone || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 30);
  if (safeRaw.length >= 5) return safeRaw;
  if (googleUid) return `google-${googleUid.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 20)}`;
  return '';
}

function sanitizeCustomerPayload(user: User): User & { updatedAt: number } {
  const cleanPhone = resolveCustomerDocId(user.phone || '', user.googleUid) || '0800000000';
  const avatar =
    user.avatar && user.avatar.length <= MAX_IMAGE_CHARS ? user.avatar : undefined;

  return stripUndefined({
    name: (user.name || 'Member Griya Ayu').trim().slice(0, 120) || 'Member Griya Ayu',
    phone: cleanPhone,
    pass: (user.pass || '123456').slice(0, 120),
    points: Math.max(0, Math.min(1_000_000, Number(user.points) || 0)),
    role: user.role || 'customer',
    avatar,
    email: user.email ? user.email.trim().slice(0, 160) : undefined,
    googleUid: user.googleUid ? user.googleUid.trim().slice(0, 128) : undefined,
    updatedAt: Date.now(),
  });
}

function sanitizeBookingPayload(order: BookingOrder): BookingOrder & { updatedAt: number } {
  const safeProof =
    order.paymentProofImage && order.paymentProofImage.length <= MAX_IMAGE_CHARS
      ? order.paymentProofImage
      : undefined;

  const safeRefund = order.refundRequest
    ? {
        ...order.refundRequest,
        proofImage:
          order.refundRequest.proofImage &&
          order.refundRequest.proofImage.length <= MAX_IMAGE_CHARS
            ? order.refundRequest.proofImage
            : undefined,
      }
    : undefined;

  return stripUndefined({
    ...order,
    id: Number(order.id) || Date.now(),
    customer: (order.customer || 'Pelanggan').slice(0, 120),
    wa: normalizePhoneDigits(order.wa || '0800000000').slice(0, 30),
    items: (order.items || 'Treatment Griya Ayu').slice(0, 500),
    date: (order.date || '2026-01-01').slice(0, 20),
    time: (order.time || '09:00').slice(0, 10),
    total: Math.max(0, Math.min(100_000_000, Number(order.total) || 0)),
    paymentStatus: (order.paymentStatus || 'Pending').slice(0, 60) as BookingOrder['paymentStatus'],
    status: (order.status || 'Pending_Payment').slice(0, 40) as BookingOrder['status'],
    paymentProofImage: safeProof,
    refundRequest: safeRefund,
    updatedAt: Date.now(),
  });
}

function sanitizeNotificationPayload(notif: AppNotification): AppNotification {
  const safePromoImg =
    notif.promoImage && notif.promoImage.length <= MAX_IMAGE_CHARS
      ? notif.promoImage
      : undefined;

  return stripUndefined({
    ...notif,
    id: Number(notif.id) || Date.now(),
    target: notif.target || 'customer',
    type: notif.type || 'payment_success',
    title: (notif.title || 'Info Griya Ayu').slice(0, 300),
    message: (notif.message || '-').slice(0, 3000),
    read: Boolean(notif.read),
    promoImage: safePromoImg,
  });
}

/**
 * Simpan / perbarui 1 akun pelanggan ke Firestore global.
 */
export async function syncCustomerToCloud(user: User): Promise<void> {
  const docId = resolveCustomerDocId(user.phone, user.googleUid);
  if (!docId || docId.length < 5) return;
  const path = `${CLOUD_COLLECTIONS.CUSTOMERS}/${docId}`;
  try {
    const payload = sanitizeCustomerPayload(user);
    await setDoc(doc(db, CLOUD_COLLECTIONS.CUSTOMERS, docId), payload);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Non-fatal: tetap berjalan dengan cache lokal bila koneksi sedang terputus
    }
  }
}

/**
 * Simpan / perbarui daftar pelanggan ke Firestore global.
 */
export async function syncAllCustomersToCloud(users: User[]): Promise<void> {
  await Promise.all(users.map((u) => syncCustomerToCloud(u)));
}

/**
 * Ambil 1 akun pelanggan langsung dari Firestore (dipakai saat login di perangkat baru).
 */
export async function fetchCustomerFromCloud(phone: string): Promise<User | null> {
  const docId = resolveCustomerDocId(phone);
  if (!docId || docId.length < 5) return null;
  const path = `${CLOUD_COLLECTIONS.CUSTOMERS}/${docId}`;
  try {
    const snap = await getDoc(doc(db, CLOUD_COLLECTIONS.CUSTOMERS, docId));
    if (snap.exists()) {
      return snap.data() as User;
    }
    return null;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      return null;
    }
  }
}

/**
 * Ambil seluruh daftar akun pelanggan langsung dari Firestore.
 */
export async function fetchAllCustomersFromCloud(): Promise<User[]> {
  try {
    const snap = await getDocs(collection(db, CLOUD_COLLECTIONS.CUSTOMERS));
    const list: User[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as User;
      if (data && data.phone) {
        list.push(data);
      }
    });
    return list;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.LIST, CLOUD_COLLECTIONS.CUSTOMERS);
    } catch {
      return [];
    }
  }
}

/**
 * Simpan / perbarui 1 pesanan booking (termasuk status pembayaran, refund, dan omzet) ke Firestore global.
 */
export async function syncBookingToCloud(order: BookingOrder): Promise<void> {
  if (!order || !order.id) return;
  const docId = String(order.id);
  const path = `${CLOUD_COLLECTIONS.BOOKINGS}/${docId}`;
  try {
    const payload = sanitizeBookingPayload(order);
    await setDoc(doc(db, CLOUD_COLLECTIONS.BOOKINGS, docId), payload);
    if (isConfirmedNewBooking(order)) {
      void notifyNewBookingGateway(order);
    }
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Non-fatal fallback
    }
  }
}

/**
 * Hapus 1 pesanan booking dari Firestore global secara permanen (dipakai oleh Admin untuk menghapus pesanan iseng/main-main).
 */
export async function deleteBookingFromCloud(orderId: number): Promise<void> {
  if (!orderId) return;
  const docId = String(orderId);
  const path = `${CLOUD_COLLECTIONS.BOOKINGS}/${docId}`;
  try {
    await deleteDoc(doc(db, CLOUD_COLLECTIONS.BOOKINGS, docId));
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, path);
    } catch {
      // Non-fatal fallback
    }
  }
}

/**
 * Simpan / perbarui banyak pesanan booking ke Firestore global.
 */
export async function syncAllBookingsToCloud(orders: BookingOrder[]): Promise<void> {
  await Promise.all(orders.map((o) => syncBookingToCloud(o)));
}

/**
 * Simpan / perbarui 1 notifikasi ke Firestore global.
 */
export async function syncNotificationToCloud(notif: AppNotification): Promise<void> {
  if (!notif || !notif.id) return;
  const docId = String(notif.id);
  const path = `${CLOUD_COLLECTIONS.NOTIFICATIONS}/${docId}`;
  try {
    const payload = sanitizeNotificationPayload(notif);
    await setDoc(doc(db, CLOUD_COLLECTIONS.NOTIFICATIONS, docId), payload);
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Non-fatal fallback
    }
  }
}

/**
 * Hapus 1 notifikasi dari Firestore global secara permanen.
 */
export async function deleteNotificationFromCloud(notifId: number): Promise<void> {
  if (!notifId) return;
  const docId = String(notifId);
  const path = `${CLOUD_COLLECTIONS.NOTIFICATIONS}/${docId}`;
  try {
    await deleteDoc(doc(db, CLOUD_COLLECTIONS.NOTIFICATIONS, docId));
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.DELETE, path);
    } catch {
      // Non-fatal fallback
    }
  }
}

/**
 * Simpan pengaturan operasional SPA & profil Admin ke Firestore global.
 */
export async function syncSpaSettingsToCloud(
  partialSettings: Partial<GlobalSpaSettingsDoc>
): Promise<void> {
  const path = `${CLOUD_COLLECTIONS.CONFIG}/${SETTINGS_DOC_ID}`;
  try {
    const cleaned = stripUndefined({
      ...partialSettings,
      updatedAt: Date.now(),
    });
    await setDoc(doc(db, CLOUD_COLLECTIONS.CONFIG, SETTINGS_DOC_ID), cleaned, {
      merge: true,
    });
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.WRITE, path);
    } catch {
      // Non-fatal fallback
    }
  }
}

/**
 * Ambil pengaturan SPA & profil Admin langsung dari Firestore.
 */
export async function fetchSpaSettingsFromCloud(): Promise<GlobalSpaSettingsDoc | null> {
  const path = `${CLOUD_COLLECTIONS.CONFIG}/${SETTINGS_DOC_ID}`;
  try {
    const snap = await getDoc(doc(db, CLOUD_COLLECTIONS.CONFIG, SETTINGS_DOC_ID));
    if (snap.exists()) {
      return snap.data() as GlobalSpaSettingsDoc;
    }
    return null;
  } catch (error) {
    try {
      handleFirestoreError(error, OperationType.GET, path);
    } catch {
      return null;
    }
  }
}

/**
 * Berlangganan (real-time listener) seluruh koleksi global di Firestore
 * agar setiap perubahan dari HP pelanggan atau HP Admin langsung tersinkronisasi otomatis.
 */
export function subscribeToGlobalCloudState(callbacks: {
  onCustomersSnapshot: (customers: User[]) => void;
  onBookingsSnapshot: (bookings: BookingOrder[]) => void;
  onNotificationsSnapshot: (notifications: AppNotification[]) => void;
  onSettingsSnapshot: (settings: GlobalSpaSettingsDoc) => void;
}): Unsubscribe {
  const unsubCustomers = onSnapshot(
    collection(db, CLOUD_COLLECTIONS.CUSTOMERS),
    (snapshot) => {
      const list: User[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as User;
        if (data && data.phone) {
          list.push(data);
        }
      });
      callbacks.onCustomersSnapshot(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, CLOUD_COLLECTIONS.CUSTOMERS);
      } catch {
        // Ignore listener error in offline state
      }
    }
  );

  const unsubBookings = onSnapshot(
    collection(db, CLOUD_COLLECTIONS.BOOKINGS),
    (snapshot) => {
      const list: BookingOrder[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as BookingOrder;
        if (data && typeof data.id === 'number') {
          list.push(data);
        }
      });
      list.sort((a, b) => b.id - a.id);
      callbacks.onBookingsSnapshot(list);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, CLOUD_COLLECTIONS.BOOKINGS);
      } catch {
        // Ignore listener error in offline state
      }
    }
  );

  const unsubNotifications = onSnapshot(
    collection(db, CLOUD_COLLECTIONS.NOTIFICATIONS),
    (snapshot) => {
      const list: AppNotification[] = [];
      snapshot.forEach((docSnap) => {
        const data = docSnap.data() as AppNotification;
        if (data && typeof data.id === 'number') {
          list.push(data);
        }
      });
      list.sort((a, b) => b.id - a.id);
      callbacks.onNotificationsSnapshot(list.slice(0, 150));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, CLOUD_COLLECTIONS.NOTIFICATIONS);
      } catch {
        // Ignore listener error in offline state
      }
    }
  );

  const unsubSettings = onSnapshot(
    doc(db, CLOUD_COLLECTIONS.CONFIG, SETTINGS_DOC_ID),
    (docSnap) => {
      if (docSnap.exists()) {
        callbacks.onSettingsSnapshot(docSnap.data() as GlobalSpaSettingsDoc);
      }
    },
    (error) => {
      try {
        handleFirestoreError(
          error,
          OperationType.GET,
          `${CLOUD_COLLECTIONS.CONFIG}/${SETTINGS_DOC_ID}`
        );
      } catch {
        // Ignore listener error in offline state
      }
    }
  );

  return () => {
    unsubCustomers();
    unsubBookings();
    unsubNotifications();
    unsubSettings();
  };
}
