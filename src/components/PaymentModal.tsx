import React, { useState, useEffect } from 'react';
import { BookingOrder, PaymentMethodType } from '../types/index.ts';
import {
  formatRupiah,
  formatCountdown,
  isOrderLockedStatus,
  compressImageFileToDataUrl,
  GRIYA_AYU_QRIS_IMAGE,
  GRIYA_AYU_QRIS_NMID,
  GRIYA_AYU_QRIS_MERCHANT,
  GRIYA_AYU_BANK_ACCOUNTS,
  GRIYA_AYU_ADDRESS,
  QRIS_PAYMENT_CHANNELS,
  BANK_TRANSFER_CHANNELS,
} from '../utils/spaLogic.ts';

interface PaymentModalProps {
  isOpen: boolean;
  order: BookingOrder | null;
  onCloseWithoutPaying: () => void;
  onChangeMethodType: (orderId: number, methodType: PaymentMethodType) => void;
  onPaymentSuccess: (
    orderId: number,
    methodType: PaymentMethodType,
    paymentProofImage?: string,
    paymentChannel?: string
  ) => void;
  onPaymentFailed: (orderId: number, methodType: PaymentMethodType) => void;
  onCopyText: (text: string, label: string) => void;
}

export const PaymentModal: React.FC<PaymentModalProps> = ({
  isOpen,
  order,
  onCloseWithoutPaying,
  onChangeMethodType,
  onPaymentSuccess,
  onPaymentFailed,
  onCopyText,
}) => {
  const [activeMethodType, setActiveMethodType] = useState<PaymentMethodType>('qris');
  const [selectedChannel, setSelectedChannel] = useState<string>(QRIS_PAYMENT_CHANNELS[0]);
  const [localStatus, setLocalStatus] = useState<'Pending' | 'Locked' | 'Gagal'>('Pending');
  const [remainingMs, setRemainingMs] = useState<number>(20 * 60 * 1000);
  const [proofImage, setProofImage] = useState<string>('');
  const [proofError, setProofError] = useState<string>('');

  useEffect(() => {
    if (!order) return;
    if (order.payMethodType === 'qris') {
      setActiveMethodType('qris');
      setSelectedChannel(order.paymentChannel || QRIS_PAYMENT_CHANNELS[0]);
    } else if (order.payMethodType === 'cash') {
      setActiveMethodType('cash');
      setSelectedChannel('Cash / Bayar di Tempat');
    } else {
      setActiveMethodType('bank_transfer');
      setSelectedChannel(order.paymentChannel || BANK_TRANSFER_CHANNELS[0]);
    }
    setProofImage(order.paymentProofImage || '');
    setProofError('');
    setLocalStatus(
      isOrderLockedStatus(order)
        ? 'Locked'
        : order.paymentStatus === 'Gagal'
        ? 'Gagal'
        : 'Pending'
    );
  }, [order?.id]);

  // Live 20-minute countdown timer
  useEffect(() => {
    if (!isOpen || !order) return;
    const updateTimer = () => {
      const diff = Math.max(0, order.expiresAt - Date.now());
      setRemainingMs(diff);
    };
    updateTimer();
    const interval = setInterval(updateTimer, 1000);
    return () => clearInterval(interval);
  }, [isOpen, order]);

  if (!isOpen || !order) return null;

  const isCashMethod = activeMethodType === 'cash';

  const handleSelectMethod = (nextType: PaymentMethodType) => {
    setActiveMethodType(nextType);
    setProofError('');
    setSelectedChannel(
      nextType === 'qris'
        ? QRIS_PAYMENT_CHANNELS[0]
        : nextType === 'bank_transfer'
        ? BANK_TRANSFER_CHANNELS[0]
        : 'Cash / Bayar di Tempat'
    );
    onChangeMethodType(order.id, nextType);
  };

  const handleUploadProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setProofImage(compressed);
      setProofError('');
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setProofImage(reader.result);
          setProofError('');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleConfirmPaid = () => {
    if (!isCashMethod) {
      if (remainingMs <= 0) {
        setLocalStatus('Gagal');
        onPaymentFailed(order.id, activeMethodType);
        return;
      }
      if (!proofImage) {
        setProofError(
          'Mohon unggah foto bukti transfer / screenshot QRIS terlebih dahulu sebelum menekan tombol konfirmasi.'
        );
        return;
      }
    }
    setLocalStatus('Locked');
    onPaymentSuccess(
      order.id,
      activeMethodType,
      isCashMethod ? undefined : proofImage,
      isCashMethod ? 'Cash / Bayar di Tempat' : selectedChannel
    );
  };

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-xs animate-fade">
      <div className="bg-[#FAFAF8] rounded-t-3xl sm:rounded-3xl max-w-md w-full max-h-[94vh] overflow-y-auto p-4 sm:p-5 shadow-2xl border border-stone-200 space-y-3.5 animate-modal-pop">
        {/* Top Bar */}
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={onCloseWithoutPaying}
            aria-label="Kembali"
            className="tactile-btn w-8 h-8 rounded-full bg-white border border-stone-200 text-stone-700 flex items-center justify-center hover:bg-stone-100"
          >
            <i className="fa-solid fa-chevron-left text-xs"></i>
          </button>
          <div className="text-center">
            <h2 className="text-sm font-extrabold text-stone-900">Pembayaran</h2>
            <p className="text-[10px] font-mono text-stone-500">
              #GA-{String(order.id).slice(-6)} • {order.datePretty} ({order.time} WIB)
            </p>
          </div>
          {!isCashMethod ? (
            <span
              data-testid="payment-status-badge"
              className={`font-mono font-bold text-[11px] px-2.5 py-1 rounded-full border ${
                localStatus === 'Gagal'
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-emerald-50 text-emerald-700 border-emerald-200'
              }`}
            >
              {formatCountdown(remainingMs)}
            </span>
          ) : (
            <div className="w-8" />
          )}
        </div>

        {/* Ringkasan Total */}
        <div className="bg-white rounded-2xl border border-stone-200 px-4 py-3 flex items-center justify-between shadow-2xs">
          <div>
            <span className="text-[11px] text-stone-500 block">Total Pembayaran</span>
            <span className="text-lg font-black text-stone-900">
              {formatRupiah(order.total)}
            </span>
          </div>
          <button
            type="button"
            onClick={() => onCopyText(String(order.total), 'Nominal Pembayaran')}
            className="tactile-btn text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 px-3 py-1.5 rounded-full"
          >
            Salin Nominal
          </button>
        </div>

        {/* Pilih Metode Pembayaran (Radio List Card Minimalis) */}
        <div className="space-y-1.5">
          <label className="text-xs font-bold text-stone-900 block">
            Pilih Metode Pembayaran
          </label>
          <div className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100 overflow-hidden shadow-2xs">
            {(
              [
                {
                  id: 'qris',
                  label: 'QRIS (Scan & Upload Bukti)',
                  sub: 'GoPay / OVO / M-Banking',
                  icon: 'fa-solid fa-qrcode',
                },
                {
                  id: 'bank_transfer',
                  label: 'Transfer Bank Manual',
                  sub: 'BCA / Mandiri',
                  icon: 'fa-solid fa-building-columns',
                },
                {
                  id: 'cash',
                  label: 'Cash / Bayar di Tempat',
                  sub: 'Bayar di Lokasi',
                  icon: 'fa-solid fa-money-bill-wave',
                },
              ] as Array<{ id: PaymentMethodType; label: string; sub: string; icon: string }>
            ).map((m) => {
              const isActive = activeMethodType === m.id;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => handleSelectMethod(m.id)}
                  className={`w-full px-3.5 py-3 flex items-center justify-between gap-3 text-left transition ${
                    isActive ? 'bg-emerald-50/60' : 'bg-white hover:bg-stone-50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center flex-shrink-0 ${
                        isActive ? 'border-emerald-600' : 'border-stone-300'
                      }`}
                    >
                      {isActive && (
                        <span className="w-2 h-2 rounded-full bg-emerald-600 block"></span>
                      )}
                    </span>
                    <i
                      className={`${m.icon} text-sm w-5 text-center ${
                        isActive ? 'text-emerald-700' : 'text-stone-500'
                      }`}
                    ></i>
                    <span className="text-xs font-bold text-stone-900 truncate">{m.label}</span>
                  </div>
                  <span className="text-[10px] font-medium text-stone-400 flex-shrink-0">
                    {m.sub}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* TAMPILAN METODE 1: QRIS RESMI GRIYA AYU */}
        {activeMethodType === 'qris' && (
          <div
            key="modal-qris"
            className="bg-white rounded-2xl border border-stone-200 p-3 space-y-2 shadow-2xs animate-fade"
          >
            <div className="flex items-center justify-between text-[11px] gap-2">
              <span className="font-bold text-stone-900 truncate">{GRIYA_AYU_QRIS_MERCHANT}</span>
              <button
                type="button"
                onClick={() => onCopyText(GRIYA_AYU_QRIS_NMID, 'NMID QRIS')}
                className="font-mono text-[10px] font-bold text-stone-600 bg-stone-100 hover:bg-stone-200 px-2 py-0.5 rounded-full flex-shrink-0"
              >
                NMID: {GRIYA_AYU_QRIS_NMID} (Salin)
              </button>
            </div>
            <div className="bg-stone-50 rounded-xl p-2 border border-stone-100 max-w-[195px] mx-auto">
              <img
                src={GRIYA_AYU_QRIS_IMAGE}
                alt={`QRIS ${GRIYA_AYU_QRIS_MERCHANT}`}
                className="w-full h-auto object-contain block mx-auto rounded-lg"
              />
            </div>
          </div>
        )}

        {/* TAMPILAN METODE 2: TRANSFER BANK (BCA / MANDIRI) */}
        {activeMethodType === 'bank_transfer' && (
          <div
            key="modal-bank"
            className="bg-white rounded-2xl border border-stone-200 divide-y divide-stone-100 overflow-hidden shadow-2xs animate-fade"
          >
            {GRIYA_AYU_BANK_ACCOUNTS.map((acc) => (
              <div key={acc.id} className="px-3.5 py-2.5 flex justify-between items-center gap-2">
                <div>
                  <span className="text-[10px] font-bold text-emerald-700 uppercase">
                    {acc.bankName} • a.n. {acc.accountHolder}
                  </span>
                  <p className="text-sm font-black text-stone-900 font-mono tracking-wide">
                    {acc.accountNumberFormatted}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(acc.accountNumber, `No. Rekening ${acc.bankName}`)
                  }
                  className="tactile-btn bg-stone-100 hover:bg-stone-200 text-stone-800 text-[11px] font-bold px-3 py-1.5 rounded-full"
                >
                  Salin
                </button>
              </div>
            ))}
          </div>
        )}

        {/* KOTAK UPLOAD BUKTI TRANSFER / SCREENSHOT QRIS (WAJIB UNTUK QRIS & TRANSFER BANK) */}
        {!isCashMethod && (
          <div className="bg-white p-3.5 rounded-2xl border border-stone-200 space-y-2.5 shadow-2xs animate-fade">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="modalPaymentChannelSelect"
                className="text-[11px] font-bold text-stone-900"
              >
                Sumber Dana & Bukti Transfer <span className="text-red-600">*</span>
              </label>
              <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                Wajib Upload
              </span>
            </div>

            <select
              id="modalPaymentChannelSelect"
              value={selectedChannel}
              onChange={(e) => setSelectedChannel(e.target.value)}
              className="w-full bg-stone-50 border border-stone-200 text-stone-900 text-xs font-semibold p-2.5 rounded-xl"
            >
              {(activeMethodType === 'qris'
                ? QRIS_PAYMENT_CHANNELS
                : BANK_TRANSFER_CHANNELS
              ).map((ch) => (
                <option key={ch} value={ch}>
                  {ch}
                </option>
              ))}
            </select>

            <input
              type="file"
              id="paymentModalProofInput"
              accept="image/*"
              onChange={handleUploadProof}
              className="hidden"
            />

            {proofImage ? (
              <div className="flex items-center justify-between gap-3 bg-emerald-50/70 border border-emerald-200 rounded-xl p-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <img
                    src={proofImage}
                    alt="Preview Bukti Transfer"
                    className="w-11 h-11 rounded-lg object-cover border border-emerald-300 flex-shrink-0"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-bold text-stone-900 truncate">
                      Bukti pembayaran siap
                    </p>
                    <p className="text-[10px] text-emerald-700 font-semibold">
                      Screenshot terlampir ✓
                    </p>
                  </div>
                </div>
                <label
                  htmlFor="paymentModalProofInput"
                  className="tactile-btn text-[11px] font-bold text-stone-700 bg-white border border-stone-200 px-2.5 py-1.5 rounded-full cursor-pointer flex-shrink-0"
                >
                  Ganti
                </label>
              </div>
            ) : (
              <label
                htmlFor="paymentModalProofInput"
                className="tactile-btn w-full border border-dashed border-stone-300 bg-stone-50 hover:bg-emerald-50/50 rounded-xl py-3 px-3 flex items-center justify-center gap-2 cursor-pointer text-center"
              >
                <i className="fa-solid fa-cloud-arrow-up text-sm text-emerald-600"></i>
                <span className="font-bold text-stone-800 text-xs">
                  Upload Bukti Transfer / Screenshot QRIS
                </span>
              </label>
            )}

            {proofError && (
              <p className="text-[11px] font-bold text-red-600 flex items-center gap-1.5">
                <i className="fa-solid fa-circle-exclamation"></i>
                <span>{proofError}</span>
              </p>
            )}
          </div>
        )}

        {/* TAMPILAN METODE 3: CASH / BAYAR DI TEMPAT */}
        {isCashMethod && (
          <div
            key="modal-cash"
            className="bg-white p-3.5 rounded-2xl border border-stone-200 text-xs text-stone-600 leading-relaxed shadow-2xs animate-fade"
          >
            Siapkan pembayaran tunai <b className="text-stone-900">{formatRupiah(order.total)}</b>{' '}
            saat tiba di <b className="text-stone-900">{GRIYA_AYU_ADDRESS}</b>.
          </div>
        )}

        {/* TOMBOL UTAMA PILL */}
        <div className="space-y-2 pt-0.5">
          <button
            type="button"
            onClick={handleConfirmPaid}
            className="tactile-btn w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 px-5 rounded-full shadow-md text-xs sm:text-sm flex items-center justify-center gap-2"
          >
            <span>
              {isCashMethod ? 'Konfirmasi Booking' : 'Bayar & Kunci Jadwal'}
            </span>
            <i className="fa-solid fa-arrow-right text-xs"></i>
          </button>

          <p className="text-[10px] text-stone-400 text-center flex items-center justify-center gap-1">
            <i className="fa-solid fa-lock text-[9px]"></i>
            <span>
              {isCashMethod
                ? 'Slot jam langsung terkunci untuk Anda'
                : 'Pembayaran manual diverifikasi Admin • Batas waktu 20 menit'}
            </span>
          </p>
        </div>
      </div>
    </div>
  );
};
