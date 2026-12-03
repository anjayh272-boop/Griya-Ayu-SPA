import React, { useState, useEffect } from 'react';
import { BookingOrder, PaymentMethodType } from '../types/index.ts';
import {
  formatRupiah,
  formatCountdown,
  getPaymentMethodDetails,
  isOrderLockedStatus,
  compressImageFileToDataUrl,
  GRIYA_AYU_QRIS_IMAGE,
  GRIYA_AYU_QRIS_MERCHANT,
  GRIYA_AYU_BANK_ACCOUNTS,
  buildCustomerBookingWaToAdminMessage,
  buildAdminWaConfirmationMessage,
  GRIYA_AYU_ADDRESS,
  GRIYA_AYU_MAPS_URL,
  GRIYA_AYU_ADMIN_WA,
  GRIYA_AYU_ADMIN_PHONE_DISPLAY,
  QRIS_PAYMENT_CHANNELS,
  BANK_TRANSFER_CHANNELS,
} from '../utils/spaLogic.ts';
import { GriyaAyuLogo } from './GriyaAyuLogo.tsx';

interface ReceiptModalProps {
  order: BookingOrder | null;
  isAdmin?: boolean;
  onClose: () => void;
  onChangeMethodType?: (orderId: number, methodType: PaymentMethodType) => void;
  onPayFromReceipt?: (
    orderId: number,
    methodType: PaymentMethodType,
    paymentProofImage?: string,
    paymentChannel?: string
  ) => void;
  onFailFromReceipt?: (orderId: number, methodType: PaymentMethodType) => void;
  onCopyText?: (text: string, label: string) => void;
}

export const ReceiptModal: React.FC<ReceiptModalProps> = ({
  order,
  isAdmin = false,
  onClose,
  onChangeMethodType,
  onPayFromReceipt,
  onFailFromReceipt,
  onCopyText,
}) => {
  const [remainingMs, setRemainingMs] = useState<number>(20 * 60 * 1000);
  const [selectedType, setSelectedType] = useState<PaymentMethodType>('qris');
  const [selectedChannel, setSelectedChannel] = useState<string>(QRIS_PAYMENT_CHANNELS[0]);
  const [receiptProofImage, setReceiptProofImage] = useState<string>('');
  const [receiptProofError, setReceiptProofError] = useState<string>('');
  const [zoomProofOpen, setZoomProofOpen] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<number>(1);
  const [showFullDetails, setShowFullDetails] = useState<boolean>(false);

  useEffect(() => {
    if (order) {
      if (order.payMethodType === 'qris') {
        setSelectedType('qris');
        setSelectedChannel(order.paymentChannel || QRIS_PAYMENT_CHANNELS[0]);
      } else if (order.payMethodType === 'cash') {
        setSelectedType('cash');
        setSelectedChannel('Cash / Bayar di Tempat');
      } else {
        setSelectedType('bank_transfer');
        setSelectedChannel(order.paymentChannel || BANK_TRANSFER_CHANNELS[0]);
      }
      setReceiptProofImage(order.paymentProofImage || '');
      setReceiptProofError('');
      setZoomProofOpen(false);
      setZoomLevel(1);
      setShowFullDetails(false);
    }
  }, [order?.id, order?.payMethodType, order?.paymentProofImage]);

  useEffect(() => {
    if (!order) return;
    const tick = () => {
      const diff = Math.max(0, order.expiresAt - Date.now());
      setRemainingMs(diff);
    };
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, [order]);

  if (!order) return null;

  const invoiceCode = `GA-${String(order.id).slice(-6)}`;
  const isLocked = isOrderLockedStatus(order);
  const isFailed = order.paymentStatus === 'Gagal' || order.status === 'Cancelled';
  const isExpired = !isLocked && remainingMs <= 0;
  const methodInfo = getPaymentMethodDetails(selectedType, order.wa);
  const isCashSelected = selectedType === 'cash';

  const handleSwitchMethodInReceipt = (newType: PaymentMethodType) => {
    if (isFailed || isExpired) return;
    setSelectedType(newType);
    setSelectedChannel(
      newType === 'qris'
        ? QRIS_PAYMENT_CHANNELS[0]
        : newType === 'bank_transfer'
        ? BANK_TRANSFER_CHANNELS[0]
        : 'Cash / Bayar di Tempat'
    );
    setReceiptProofError('');
    if (onChangeMethodType) {
      onChangeMethodType(order.id, newType);
    }
  };

  const handleUploadReceiptProof = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isFailed || isExpired) return;
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file);
      setReceiptProofImage(compressed);
      setReceiptProofError('');
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setReceiptProofImage(reader.result);
          setReceiptProofError('');
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePayNowInReceipt = () => {
    if (isFailed || isExpired || Date.now() >= order.expiresAt) {
      if (onFailFromReceipt) {
        onFailFromReceipt(order.id, selectedType);
      }
      return;
    }
    if (!isCashSelected) {
      if (!receiptProofImage) {
        setReceiptProofError(
          'Mohon unggah foto bukti transfer / screenshot QRIS terlebih dahulu sebelum mengunci jadwal.'
        );
        return;
      }
    }
    if (onPayFromReceipt) {
      onPayFromReceipt(
        order.id,
        selectedType,
        isCashSelected ? undefined : receiptProofImage,
        isCashSelected ? 'Cash / Bayar di Tempat' : selectedChannel
      );
    }
  };

  const customerToAdminBookingWa = buildCustomerBookingWaToAdminMessage(order);
  const adminOperationalWaUrl = `https://wa.me/${GRIYA_AYU_ADMIN_WA}?text=${encodeURIComponent(
    customerToAdminBookingWa.text
  )}`;
  const adminToCustomerConfirmation = buildAdminWaConfirmationMessage(order);

  if (isLocked && !isAdmin && !showFullDetails) {
    return (
      <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-fade">
        <div className="bg-[#FAFAF8] rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-stone-200 text-center space-y-5 relative animate-modal-pop">
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Struk"
            className="tactile-btn absolute top-4 right-4 w-8 h-8 rounded-full bg-white border border-stone-200 text-stone-600 hover:bg-stone-100 flex items-center justify-center text-xs"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>

          {/* Ikon Centang Hijau Daun Segar */}
          <div className="pt-2 flex justify-center">
            <div className="w-16 h-16 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/25">
              <i className="fa-solid fa-check text-2xl"></i>
            </div>
          </div>

          <div className="space-y-1.5">
            <span
              data-testid="receipt-status-badge"
              className="inline-block text-[10px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full"
            >
              {order.paymentStatus} • #{invoiceCode}
            </span>
            <h3 className="text-xl font-black text-stone-900 tracking-tight">
              Booking Berhasil!
            </h3>
            <p className="text-xs text-stone-500 leading-relaxed">
              Jadwal terapi Anda telah terkunci. Salinan struk digital sudah dikirim otomatis ke
              WhatsApp Anda (<b className="text-stone-700">{order.wa}</b>).
            </p>
          </div>

          {/* Kartu Ringkasan Jadwal Compact */}
          <div className="bg-white rounded-2xl border border-stone-200 p-4 text-left space-y-2.5 shadow-2xs">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center flex-shrink-0">
                <i className="fa-regular fa-calendar-check text-base"></i>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-extrabold text-stone-900">
                  {order.datePretty}
                </p>
                <p className="text-xs font-bold text-emerald-700">
                  Jam {order.time} WIB
                </p>
              </div>
            </div>

            <div className="border-t border-stone-100 pt-2.5 flex items-center justify-between gap-2 text-xs">
              <span className="text-stone-500 truncate">{order.items}</span>
              <span className="font-black text-stone-900 flex-shrink-0">
                {formatRupiah(order.total)}
              </span>
            </div>
          </div>

          {/* Tombol Pill Utama ke WA Admin Operasional */}
          <div className="space-y-2.5 pt-1">
            <a
              href={adminOperationalWaUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile-btn flex items-center justify-center gap-2 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3.5 px-5 rounded-full text-xs shadow-md"
            >
              <i className="fa-brands fa-whatsapp text-base"></i>
              <span>Kirim Bukti ke WhatsApp Admin ({GRIYA_AYU_ADMIN_PHONE_DISPLAY})</span>
            </a>

            <div className="flex items-center justify-center gap-4 text-xs font-bold pt-0.5">
              <button
                type="button"
                onClick={() => setShowFullDetails(true)}
                className="text-emerald-700 hover:underline"
              >
                Lihat Detail Struk
              </button>
              <span className="text-stone-300">•</span>
              <button
                type="button"
                onClick={onClose}
                className="text-stone-500 hover:text-stone-800 underline"
              >
                Tutup
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 bg-black/75 z-50 flex items-center justify-center p-3 backdrop-blur-sm animate-fade">
      <div className="bg-white rounded-3xl max-w-md w-full max-h-[93vh] overflow-y-auto shadow-2xl border border-emerald-200 animate-modal-pop">
        {/* Top Receipt Banner */}
        <div
          className={`px-4 py-3.5 text-center relative border-b-2 border-dashed border-emerald-200 text-white ${
            isLocked
              ? 'bg-emerald-600'
              : isFailed || isExpired
              ? 'bg-red-700'
              : 'bg-emerald-700'
          }`}
        >
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup Struk"
            className="tactile-btn absolute top-3 right-3 w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 text-white text-xs flex items-center justify-center"
          >
            <i className="fa-solid fa-xmark"></i>
          </button>

          <div className="mb-2 flex justify-center">
            <GriyaAyuLogo size="md" showBadge={true} floating={false} />
          </div>

          <span
            data-testid="receipt-status-badge"
            className={`text-[9px] font-black uppercase tracking-widest px-2.5 py-0.5 rounded-full border inline-block ${
              isLocked
                ? 'bg-emerald-700 text-white border-emerald-300/60'
                : isFailed || isExpired
                ? 'bg-red-800 text-red-100 border-red-400'
                : 'bg-white text-emerald-700 border-emerald-200'
            }`}
          >
            {isLocked
              ? `STATUS: ${order.paymentStatus.toUpperCase()} • JAM TERKUNCI`
              : isExpired
              ? 'STATUS PEMBAYARAN: KEDALUWARSA (20 MENIT HABIS)'
              : isFailed
              ? 'STATUS PEMBAYARAN: GAGAL (BELUM LUNAS)'
              : `STATUS PEMBAYARAN: PENDING (${formatCountdown(remainingMs)})`}
          </span>

          <h3 className="font-brand text-sm font-black tracking-wider text-white mt-1.5">
            STRUK DIGITAL GRIYA AYU
          </h3>
          <p className="text-[10px] text-emerald-50">
            Sport Massage & Spa • AIFMO-P Certified
          </p>
        </div>

        {/* Body Struk */}
        <div className="p-4 space-y-3.5 text-xs">
          {/* Paper Receipt Card */}
          <div className="bg-white p-3.5 rounded-2xl border border-stone-200/90 shadow-inner space-y-2.5 relative">
            <div className="flex justify-between items-center border-b border-dashed border-stone-200 pb-2">
              <div>
                <span className="text-[9px] text-stone-400 font-semibold block">
                  NOMOR TRANSAKSI
                </span>
                <span className="font-mono font-black text-xs text-stone-900">#{invoiceCode}</span>
              </div>
              <div className="text-right">
                <span className="text-[9px] text-stone-400 font-semibold block">
                  STATUS PESANAN
                </span>
                {order.paymentStatus === 'Lunas' ||
                order.paymentStatus === 'Terkonfirmasi (ACC Admin)' ||
                (!methodInfo.isCash && isLocked) ? (
                  <span className="text-[10px] font-black text-emerald-800 bg-emerald-100 px-2 py-0.5 rounded border border-emerald-400 inline-flex items-center gap-1">
                    <i className="fa-solid fa-circle-check text-[9px]"></i> LUNAS
                  </span>
                ) : order.paymentStatus === 'Booking Cash (Bayar di Lokasi)' ? (
                  <span className="text-[10px] font-black text-emerald-900 bg-[#dcfce7] px-2 py-0.5 rounded border border-[#bbf7d0] inline-flex items-center gap-1">
                    <i className="fa-solid fa-money-bill-wave text-[9px]"></i> Booking Cash (Bayar di Lokasi)
                  </span>
                ) : isLocked ? (
                  <span className="text-[10px] font-black text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200 inline-flex items-center gap-1">
                    <i className="fa-solid fa-check text-[9px]"></i> {order.paymentStatus}
                  </span>
                ) : isFailed ? (
                  <span className="text-[10px] font-black text-red-700 bg-red-50 px-2 py-0.5 rounded border border-red-200 inline-flex items-center gap-1">
                    <i className="fa-solid fa-xmark text-[9px]"></i> GAGAL
                  </span>
                ) : (
                  <span className="text-[10px] font-black text-amber-800 bg-[#f0fdf4] px-2 py-0.5 rounded border border-[#bbf7d0]">
                    ⏳ PENDING ({formatCountdown(remainingMs)})
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between">
                <span className="text-stone-500">Nama Pelanggan:</span>
                <span className="font-extrabold text-stone-900">{order.customer}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">No. WhatsApp:</span>
                <span className="font-bold text-stone-800 font-mono">{order.wa}</span>
              </div>
              <div className="flex justify-between items-start gap-2 pt-1 border-t border-stone-100">
                <span className="text-stone-500 flex-shrink-0">Layanan Terapi:</span>
                <span className="font-extrabold text-stone-900 text-right leading-snug">
                  {order.items}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Tanggal & Jam:</span>
                <span className="font-black text-stone-900 bg-[#dcfce7] px-2 py-0.5 rounded">
                  {order.datePretty} • {order.time} WIB
                </span>
              </div>
              <div className="flex justify-between items-start gap-2">
                <span className="text-stone-500 flex-shrink-0">Pembayaran Melalui:</span>
                <span className="font-extrabold text-stone-900 text-right">
                  {order.paymentChannel || order.payMethod || methodInfo.label}
                </span>
              </div>
              <div className="flex justify-between items-center bg-stone-50 px-2.5 py-1.5 rounded-lg border border-stone-200">
                <span className="text-stone-600 font-bold text-[10px]">
                  {methodInfo.isCash
                    ? 'Keterangan:'
                    : methodInfo.isQris
                    ? 'NMID QRIS Tujuan:'
                    : 'Rekening Tujuan:'}
                </span>
                <span className="font-mono font-black text-[11px] text-stone-900 text-right">
                  {order.vaNumber || methodInfo.vaNumber}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-stone-500">Status Slot Jam:</span>
                <span
                  className={`font-black text-[10px] px-2 py-0.5 rounded ${
                    isLocked
                      ? 'bg-stone-200 text-stone-800'
                      : 'bg-[#dcfce7] text-stone-900'
                  }`}
                >
                  {isLocked
                    ? `🔒 Jam ${order.time} WIB Terkunci Permanen`
                    : `⚡ Belum Terkunci`}
                </span>
              </div>

              {/* Preview Bukti Pembayaran Screenshot jika diunggah (QRIS/TF) - Bisa Di-klik & Di-Zoom */}
              {(order.paymentProofImage || order.refundRequest?.proofImage) && (
                <div className="bg-emerald-50/80 p-3 rounded-xl border-2 border-emerald-300 space-y-2 pt-2">
                  <div className="flex justify-between items-center gap-2 flex-wrap">
                    <span className="text-[11px] font-black text-stone-900 flex items-center gap-1">
                      <i className="fa-solid fa-camera text-emerald-700"></i>
                      <span>Struk Screenshot Pembayaran Online:</span>
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setZoomLevel(1);
                        setZoomProofOpen(true);
                      }}
                      className="text-[10px] font-black bg-[#15803d] text-white px-2.5 py-1 rounded-lg border border-[#bbf7d0]"
                    >
                      🔍 Perbesar & Cek Keaslian
                    </button>
                  </div>

                  <div className="text-[10px] bg-white px-2.5 py-1.5 rounded-lg border border-emerald-200 flex justify-between items-center gap-2">
                    <span className="text-stone-500 font-bold">Melalui:</span>
                    <span className="font-black text-emerald-950 text-right">
                      {order.paymentChannel || order.payMethod}
                    </span>
                  </div>

                  <div
                    onClick={() => {
                      setZoomLevel(1);
                      setZoomProofOpen(true);
                    }}
                    className="relative h-44 w-full rounded-xl overflow-hidden bg-stone-950 border border-stone-300 cursor-pointer group"
                  >
                    <img
                      src={order.paymentProofImage || order.refundRequest?.proofImage}
                      alt="Struk Screenshot Pembayaran Pelanggan"
                      className="w-full h-full object-contain"
                    />
                    <span className="absolute bottom-2 right-2 bg-black/80 text-stone-900 text-[10px] font-black px-2.5 py-1 rounded-lg border border-[#bbf7d0]/40">
                      🔍 Klik Gambar untuk Zoom (Cek Asli/Palsu)
                    </span>
                  </div>
                </div>
              )}

              {/* Alamat Resmi Griya Ayu & Link Google Maps */}
              <div className="bg-emerald-50/80 border border-emerald-200 p-2.5 rounded-xl space-y-1 mt-1">
                <div className="flex items-start justify-between gap-2">
                  <div className="text-[10px] leading-snug">
                    <span className="font-black text-stone-900 flex items-center gap-1">
                      <i className="fa-solid fa-location-dot text-red-600"></i>
                      <span>Alamat Lokasi Griya Ayu:</span>
                    </span>
                    <p className="font-extrabold text-stone-900 mt-0.5">{GRIYA_AYU_ADDRESS}</p>
                  </div>
                  <a
                    href={GRIYA_AYU_MAPS_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tactile-btn flex-shrink-0 bg-[#15803d] text-white text-[9px] font-black px-2.5 py-1.5 rounded-lg flex items-center gap-1 shadow-xs border border-[#bbf7d0]"
                  >
                    <i className="fa-solid fa-map-location-dot"></i>
                    <span>Maps</span>
                  </a>
                </div>
              </div>
            </div>

            {/* Total Box */}
            <div className="bg-emerald-600 text-white p-3.5 rounded-xl flex justify-between items-center shadow-sm">
              <div>
                <span className="text-[9px] uppercase tracking-wider text-emerald-100 font-bold block">
                  Total Pembayaran
                </span>
                <span className="text-base font-black text-white">
                  {formatRupiah(order.total)}
                </span>
              </div>
              <div className="text-right">
                <span className="text-[9px] bg-emerald-700 text-emerald-50 px-2 py-0.5 rounded font-bold block">
                  Reward Member
                </span>
                <span className="text-xs font-black text-white">+{order.ptsEarned} Poin</span>
              </div>
            </div>

            {/* JIKA WAKTU 20 MENIT SUDAH BERAKHIR ATAU GAGAL: TIDAK BISA BAYAR LAGI */}
            {!isLocked && !isAdmin && (isFailed || isExpired) && (
              <div className="pt-2 border-t-2 border-dashed border-red-300 space-y-2">
                <div className="bg-red-50 border-2 border-red-300 p-3.5 rounded-2xl text-center space-y-1.5">
                  <div className="w-10 h-10 rounded-full bg-red-100 text-red-700 flex items-center justify-center mx-auto text-base">
                    <i className="fa-solid fa-ban"></i>
                  </div>
                  <span className="text-xs font-black text-red-900 block uppercase">
                    ✕ Pembayaran Gagal (Waktu 20 Menit Habis)
                  </span>
                  <p className="text-[11px] text-red-800 leading-relaxed">
                    Batas waktu pembayaran 20 menit untuk pesanan ini telah berakhir. Anda tidak
                    dapat melakukan pembayaran lagi pada pesanan ini. Silakan buat booking jadwal
                    baru.
                  </p>
                </div>
              </div>
            )}

            {/* JIKA PEMBAYARAN MASIH PENDING (< 20 MENIT): PILIH 3 METODE & SELESAIKAN PEMBAYARAN */}
            {!isLocked && !isAdmin && !isFailed && !isExpired && (
              <div className="pt-2 border-t-2 border-dashed border-[#bbf7d0] space-y-3">
                {/* Timer 20 Menit Selalu Tampil Selama Pending */}
                <div className="bg-[#f0fdf4] border border-[#bbf7d0] p-2.5 rounded-xl flex justify-between items-center">
                  <div>
                    <span className="text-[10px] font-black text-stone-900 block">
                      ⏳ Batas Waktu Pembayaran (20 Menit)
                    </span>
                    <span className="text-[9px] text-amber-800">
                      Selesaikan pembayaran sebelum waktu habis untuk kunci jam {order.time} WIB:
                    </span>
                  </div>
                  <span className="font-mono font-black text-xs bg-[#15803d] text-white px-2 py-1 rounded-lg">
                    {formatCountdown(remainingMs)}
                  </span>
                </div>

                {/* Pilihan 3 Metode Bayar di Dalam Struk */}
                <div className="grid grid-cols-3 gap-1.5 text-[10px] font-black">
                  {(
                    [
                      { id: 'qris', label: 'QRIS' },
                      { id: 'bank_transfer', label: 'Transfer Bank' },
                      { id: 'cash', label: 'Cash / Di Tempat' },
                    ] as Array<{ id: PaymentMethodType; label: string }>
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => handleSwitchMethodInReceipt(m.id)}
                      className={`py-2 px-1.5 rounded-xl border transition ${
                        selectedType === m.id
                          ? 'bg-[#15803d] text-white border-[#bbf7d0]'
                          : 'bg-stone-50 text-stone-700 border-stone-300'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                {selectedType === 'qris' && (
                  <div className="bg-[#00AED6] p-2.5 rounded-2xl text-center space-y-1.5 border border-cyan-400">
                    <div className="flex justify-between items-center text-white px-1">
                      <span className="text-[10px] font-black">QRIS {GRIYA_AYU_QRIS_MERCHANT}</span>
                      <span className="text-[9px] bg-white text-stone-900 font-black px-2 py-0.5 rounded-full">
                        {formatRupiah(order.total)}
                      </span>
                    </div>
                    <div className="bg-white rounded-xl overflow-hidden shadow-inner w-full max-w-[240px] mx-auto">
                      <img
                        src={GRIYA_AYU_QRIS_IMAGE}
                        alt={`QRIS ${GRIYA_AYU_QRIS_MERCHANT}`}
                        className="w-full h-auto object-contain block mx-auto"
                      />
                    </div>
                  </div>
                )}

                {selectedType === 'bank_transfer' && (
                  <div className="space-y-2">
                    {GRIYA_AYU_BANK_ACCOUNTS.map((acc) => (
                      <div
                        key={acc.id}
                        className="bg-stone-50 p-2.5 rounded-xl border border-stone-200 flex justify-between items-center"
                      >
                        <div>
                          <span className="text-[9px] font-black bg-[#15803d] text-white px-2 py-0.5 rounded">
                            {acc.bankName}
                          </span>
                          <p className="font-mono text-xs font-black text-stone-900 tracking-wider mt-1">
                            {acc.accountNumberFormatted}
                          </p>
                          <p className="text-[10px] text-stone-600 font-bold">
                            a.n. {acc.accountHolder}
                          </p>
                        </div>
                        {onCopyText && (
                          <button
                            type="button"
                            onClick={() =>
                              onCopyText(acc.accountNumber, `No. Rekening ${acc.bankName}`)
                            }
                            className="tactile-btn bg-[#15803d] text-white text-[10px] font-black px-2.5 py-1.5 rounded-lg"
                          >
                            <i className="fa-regular fa-copy mr-1"></i>Salin
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* Upload Bukti Transfer / Screenshot QRIS di Struk Pending (Hanya untuk QRIS/TF) */}
                {!isCashSelected && (
                  <div className="bg-stone-50 p-3 rounded-xl border border-[#bbf7d0] space-y-2">
                    <div>
                      <label
                        htmlFor="receiptChannelSelect"
                        className="text-[10px] font-black text-stone-900 block mb-1"
                      >
                        Pembayaran Melalui Aplikasi / Bank Apa:
                      </label>
                      <select
                        id="receiptChannelSelect"
                        value={selectedChannel}
                        onChange={(e) => setSelectedChannel(e.target.value)}
                        className="w-full bg-white border border-stone-300 text-stone-900 text-[11px] font-bold p-2 rounded-lg"
                      >
                        {(selectedType === 'qris'
                          ? QRIS_PAYMENT_CHANNELS
                          : BANK_TRANSFER_CHANNELS
                        ).map((ch) => (
                          <option key={ch} value={ch}>
                            {ch}
                          </option>
                        ))}
                      </select>
                    </div>

                    <span className="text-[11px] font-black text-stone-900 block pt-1">
                      Upload Struk Screenshot Pembayaran <span className="text-red-600">*</span>
                    </span>
                    <input
                      type="file"
                      id="receiptProofInput"
                      accept="image/*"
                      onChange={handleUploadReceiptProof}
                      className="hidden"
                    />
                    {receiptProofImage ? (
                      <div className="space-y-1.5">
                        <div className="h-36 w-full rounded-lg overflow-hidden bg-stone-900 border border-emerald-500">
                          <img
                            src={receiptProofImage}
                            alt="Preview Bukti Bayar"
                            className="w-full h-full object-contain"
                          />
                        </div>
                        <label
                          htmlFor="receiptProofInput"
                          className="tactile-btn w-full bg-white text-stone-800 border border-stone-300 font-bold py-1.5 rounded-lg text-center text-[10px] block cursor-pointer"
                        >
                          Ganti Foto Bukti
                        </label>
                      </div>
                    ) : (
                      <label
                        htmlFor="receiptProofInput"
                        className="tactile-btn w-full border-2 border-dashed border-[#bbf7d0] bg-[#f0fdf4]/50 rounded-xl p-3 flex flex-col items-center justify-center gap-1 cursor-pointer text-center"
                      >
                        <i className="fa-solid fa-cloud-arrow-up text-base text-stone-900"></i>
                        <span className="font-black text-stone-900 text-[11px]">
                          Upload Struk Screenshot Pembayaran
                        </span>
                      </label>
                    )}

                    {receiptProofError && (
                      <p className="text-[10px] font-bold text-red-600">{receiptProofError}</p>
                    )}
                  </div>
                )}

                {isCashSelected && (
                  <div className="bg-[#f0fdf4] p-3 rounded-xl border border-[#bbf7d0] text-[11px] text-stone-700 leading-relaxed">
                    <b className="text-stone-900 block mb-0.5">
                      💵 Cash / Bayar Langsung Saat Kedatangan
                    </b>
                    Pembayaran sebesar <b>{formatRupiah(order.total)}</b> dilakukan langsung di
                    kasir Griya Ayu saat jadwal <b>{order.time} WIB</b>.
                  </div>
                )}

                <div className="space-y-1.5">
                  <button
                    type="button"
                    onClick={handlePayNowInReceipt}
                    className="tactile-btn w-full min-h-[48px] bg-[#15803d] hover:bg-[#166534] text-white font-black py-3 px-4 rounded-2xl text-xs uppercase tracking-wide shadow-md border border-[#dcfce7] flex items-center justify-center gap-2 text-center"
                  >
                    <i className="fa-solid fa-lock"></i>
                    <span>
                      {isCashSelected
                        ? 'BOOKING & KUNCI JADWAL (BAYAR DI TEMPAT)'
                        : 'SAYA SUDAH BAYAR & KIRIM BUKTI (KUNCI JADWAL)'}
                    </span>
                  </button>
                  <p className="text-[10px] text-stone-500 text-center leading-relaxed">
                    {isCashSelected
                      ? 'Klik tombol di atas untuk mengunci slot jam secara permanen dan menerbitkan Struk Digital. Pembayaran dilakukan di kasir saat kedatangan.'
                      : 'Unggah bukti pembayaran untuk menyelesaikan pembayaran dan mengunci jadwal secara permanen.'}
                  </p>
                </div>
              </div>
            )}

            {isLocked && (
              <div className="space-y-2 pt-1">
                <p className="text-[11px] text-emerald-900 font-bold leading-snug bg-emerald-50 p-2.5 rounded-xl border border-emerald-200 text-center">
                  <i className="fa-solid fa-circle-check mr-1.5 text-emerald-600"></i>
                  Pembayaran <b>BERHASIL</b> & jadwal sesi <b>{order.time} WIB</b> telah dikunci
                  secara permanen (<b>{order.paymentStatus}</b>).
                </p>
                <p className="text-[11px] text-emerald-800 font-semibold leading-snug bg-emerald-50/70 p-2.5 rounded-xl border border-emerald-200 flex items-start gap-2">
                  <i className="fa-brands fa-whatsapp text-emerald-600 text-sm mt-0.5 flex-shrink-0"></i>
                  <span>
                    Salinan struk digital telah dikirim otomatis ke WhatsApp Anda (<b>{order.wa}</b>).
                    Jika perlu konfirmasi tambahan, klik tombol di bawah untuk chat langsung dengan
                    Admin operasional ({GRIYA_AYU_ADMIN_PHONE_DISPLAY}).
                  </span>
                </p>
              </div>
            )}
          </div>

          {/* Tombol Kirim Bukti Booking ke WhatsApp Admin / ACC Admin */}
          <div className="space-y-2">
            {isAdmin ? (
              <a
                href={adminToCustomerConfirmation.url}
                target="_blank"
                rel="noopener noreferrer"
                className="tactile-btn flex items-center justify-center gap-2 w-full min-h-[48px] bg-[#25D366] hover:bg-[#1ebe5d] text-white font-black py-3 px-4 rounded-2xl text-xs shadow-md uppercase tracking-wider"
              >
                <i className="fa-brands fa-whatsapp text-base"></i>
                <span>ACC & Kirim Konfirmasi WA ke Pelanggan</span>
              </a>
            ) : isLocked ? (
              <a
                href={adminOperationalWaUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tactile-btn flex items-center justify-center gap-2 w-full min-h-[50px] bg-emerald-600 hover:bg-emerald-700 text-white font-black py-3.5 px-4 rounded-2xl text-xs sm:text-sm shadow-md uppercase tracking-wide text-center"
              >
                <i className="fa-brands fa-whatsapp text-lg flex-shrink-0"></i>
                <span>Kirim Bukti Booking ke WhatsApp Admin</span>
              </a>
            ) : null}

            <button
              type="button"
              onClick={onClose}
              className="tactile-btn w-full min-h-[44px] bg-stone-200 hover:bg-stone-300 text-stone-800 font-extrabold py-2.5 rounded-2xl text-xs"
            >
              Tutup Struk
            </button>
          </div>
        </div>
      </div>

      {/* MODAL ZOOM BUKTI SCREENSHOT DI DALAM STRUK */}
      {zoomProofOpen && (order.paymentProofImage || order.refundRequest?.proofImage) && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col p-3 animate-fade"
          onClick={() => setZoomProofOpen(false)}
        >
          <div
            className="max-w-md w-full mx-auto flex flex-col h-full space-y-2.5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="bg-[#15803d] border border-[#bbf7d0] rounded-2xl p-3 text-white flex justify-between items-start gap-2">
              <div className="min-w-0 flex-1">
                <span className="text-[10px] font-black uppercase text-stone-900 block">
                  Cek Keaslian Struk Screenshot Pembayaran
                </span>
                <p className="text-xs font-black truncate mt-0.5">
                  {order.customer} • {formatRupiah(order.total)}
                </p>
                <p className="text-[11px] text-emerald-200 font-bold truncate">
                  Melalui: {order.paymentChannel || order.payMethod}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setZoomProofOpen(false)}
                className="w-8 h-8 rounded-xl bg-white/15 text-white font-black text-xs shrink-0"
              >
                ✕
              </button>
            </div>

            <div className="flex items-center justify-center gap-1.5 bg-stone-900 border border-stone-700 p-2 rounded-xl text-xs font-black text-white">
              <span className="text-[10px] text-stone-400 mr-1">Zoom:</span>
              {[1, 1.5, 2, 2.5, 3].map((z) => (
                <button
                  key={z}
                  type="button"
                  onClick={() => setZoomLevel(z)}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    zoomLevel === z
                      ? 'bg-[#15803d] text-white'
                      : 'bg-stone-800 text-stone-300 hover:bg-stone-700'
                  }`}
                >
                  {z}x
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-auto rounded-2xl border border-stone-700 bg-black flex items-center justify-center p-2">
              <img
                src={order.paymentProofImage || order.refundRequest?.proofImage}
                alt="Zoom Bukti Pembayaran"
                style={{
                  transform: `scale(${zoomLevel})`,
                  transformOrigin: 'top center',
                }}
                className="max-w-full h-auto object-contain transition-transform duration-150"
              />
            </div>

            <button
              type="button"
              onClick={() => setZoomProofOpen(false)}
              className="tactile-btn w-full bg-[#15803d] text-white font-black py-3 rounded-2xl text-xs"
            >
              Tutup Zoom Screenshot
            </button>
          </div>
        </div>
      )}
    </div>
  );
};



