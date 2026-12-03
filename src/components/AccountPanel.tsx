import React, { useState } from 'react';
import { User, BookingOrder, Language } from '../types/index.ts';
import {
  formatRupiah,
  isVerifiedRevenueOrder,
  compressImageFileToDataUrl,
  loadCustomersPersistently,
  saveCustomersPersistently,
  GRIYA_AYU_QRIS_MERCHANT,
  GRIYA_AYU_QRIS_NMID,
  GRIYA_AYU_ADDRESS,
  GRIYA_AYU_MAPS_URL,
  sendOtpWhatsApp,
} from '../utils/spaLogic.ts';
import { syncCustomerToCloud } from '../utils/cloudSync.ts';
import { GriyaAyuLogo } from './GriyaAyuLogo.tsx';

interface AccountPanelProps {
  currentUser: User;
  isAdmin: boolean;
  bookings: BookingOrder[];
  customers?: User[];
  language: Language;
  onChangeLanguage: (lang: Language) => void;
  onUpdateUser: (updated: User) => void;
  onUpdateCustomerAccount?: (updated: User) => void;
  onViewReceipt: (order: BookingOrder) => void;
  onLogout: () => void;
  onShowToast: (title: string, message: string, waUrl?: string) => void;
}

const AVATAR_PRESETS = [
  'https://images.unsplash.com/photo-1544005313-94ddf0286df2?w=200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?w=200&auto=format&fit=crop&q=80',
  'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=200&auto=format&fit=crop&q=80',
];

export const AccountPanel: React.FC<AccountPanelProps> = ({
  currentUser,
  isAdmin,
  bookings,
  customers,
  language,
  onChangeLanguage,
  onUpdateUser,
  onUpdateCustomerAccount,
  onViewReceipt,
  onLogout,
  onShowToast,
}) => {
  const isEn = language === 'en';

  const [activeSection, setActiveSection] = useState<
    'menu' | 'profile' | 'password' | 'transactions' | 'help' | 'about' | 'language'
  >('menu');

  // State Edit Profil
  const [editName, setEditName] = useState(currentUser.name);
  const [editAvatar, setEditAvatar] = useState(currentUser.avatar || '');

  // State Ganti Kata Sandi (3 Metode)
  const [passMethod, setPassMethod] = useState<'old_pass' | 'otp' | 'admin_help'>('old_pass');
  const [oldPasswordInput, setOldPasswordInput] = useState('');
  const [newPasswordInput, setNewPasswordInput] = useState('');
  const [confirmNewPasswordInput, setConfirmNewPasswordInput] = useState('');

  // OTP State
  const [otpSent, setOtpSent] = useState(false);
  const [generatedOtp, setGeneratedOtp] = useState('');
  const [otpInput, setOtpInput] = useState('');
  const [otpSending, setOtpSending] = useState(false);
  const [otpStatusMessage, setOtpStatusMessage] = useState('');

  // Admin: Reset Customer Password State
  const [selectedCustomerPhone, setSelectedCustomerPhone] = useState('');
  const [adminResetNewPass, setAdminResetNewPass] = useState('');

  // Handle Photo File Upload (DataURL terkompresi agar aman di localStorage)
  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const compressed = await compressImageFileToDataUrl(file, 400, 0.75);
      setEditAvatar(compressed);
    } catch {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string') {
          setEditAvatar(reader.result);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSaveProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      onShowToast(
        isEn ? 'Name Required' : 'Nama Wajib Diisi',
        isEn ? 'Please enter your full name.' : 'Mohon isi nama lengkap Anda.'
      );
      return;
    }

    const updated: User = {
      ...currentUser,
      name: editName.trim(),
      avatar: editAvatar || undefined,
    };
    onUpdateUser(updated);
    onShowToast(
      isEn ? 'Profile Updated! ✨' : 'Profil Diperbarui! ✨',
      isEn
        ? 'Your profile name and photo have been saved successfully.'
        : 'Perubahan nama dan foto profil Anda telah berhasil disimpan.'
    );
    setActiveSection('menu');
  };

  const handleSavePasswordByOld = (e: React.FormEvent) => {
    e.preventDefault();
    if (oldPasswordInput.trim() !== currentUser.pass) {
      onShowToast(
        isEn ? 'Incorrect Old Password' : 'Kata Sandi Lama Salah',
        isEn
          ? 'The old password you entered does not match.'
          : 'Kata sandi lama yang Anda masukkan tidak sesuai.'
      );
      return;
    }
    if (newPasswordInput.trim().length < 6) {
      onShowToast(
        isEn ? 'Password Too Short' : 'Sandi Baru Terlalu Pendek',
        isEn ? 'New password must be at least 6 characters.' : 'Kata sandi baru minimal 6 karakter.'
      );
      return;
    }
    if (newPasswordInput.trim() !== confirmNewPasswordInput.trim()) {
      onShowToast(
        isEn ? 'Password Mismatch' : 'Konfirmasi Sandi Berbeda',
        isEn
          ? 'New password and confirmation do not match.'
          : 'Kata sandi baru dan konfirmasi tidak sama.'
      );
      return;
    }

    const updated: User = {
      ...currentUser,
      pass: newPasswordInput.trim(),
    };
    onUpdateUser(updated);
    setOldPasswordInput('');
    setNewPasswordInput('');
    setConfirmNewPasswordInput('');
    onShowToast(
      isEn ? 'Password Changed! 🔒' : 'Kata Sandi Berhasil Diubah! 🔒',
      isEn
        ? 'Your account password has been updated.'
        : 'Kata sandi akun Anda telah berhasil diperbarui.'
    );
    setActiveSection('menu');
  };

  const handleSendOtp = async () => {
    const code = String(Math.floor(100000 + Math.random() * 900000));
    setGeneratedOtp(code);
    setOtpSending(true);
    setOtpStatusMessage('');

    try {
      const result = await sendOtpWhatsApp(currentUser.phone, code);
      if (result.ok) {
        setOtpSent(true);
        setOtpStatusMessage('Kode verifikasi telah dikirim langsung ke WhatsApp Anda!');
        onShowToast(
          'Kode OTP Terkirim! 📲',
          'Kode verifikasi telah dikirim langsung ke WhatsApp Anda!'
        );
      } else {
        onShowToast(
          'Gagal Mengirim OTP ⚠️',
          result.detail || 'Belum berhasil mengirim kode OTP ke WhatsApp Anda.'
        );
      }
    } catch {
      onShowToast(
        'Gagal Mengirim OTP ⚠️',
        'Terjadi kendala saat menghubungi server WhatsApp Gateway.'
      );
    } finally {
      setOtpSending(false);
    }
  };

  const handleSavePasswordByOtp = (e: React.FormEvent) => {
    e.preventDefault();
    if (!otpSent || otpInput.trim() !== generatedOtp) {
      onShowToast(
        isEn ? 'Invalid OTP Code' : 'Kode OTP Tidak Sesuai',
        isEn
          ? 'Please enter the valid 6-digit OTP code sent to your WhatsApp.'
          : 'Kode OTP yang dimasukkan tidak sesuai. Silakan periksa pesan WhatsApp Anda.'
      );
      return;
    }
    if (newPasswordInput.trim().length < 6) {
      onShowToast(
        isEn ? 'Password Too Short' : 'Sandi Baru Terlalu Pendek',
        isEn ? 'New password must be at least 6 characters.' : 'Kata sandi baru minimal 6 karakter.'
      );
      return;
    }

    const updated: User = {
      ...currentUser,
      pass: newPasswordInput.trim(),
    };
    onUpdateUser(updated);
    setOtpSent(false);
    setGeneratedOtp('');
    setOtpInput('');
    setOtpStatusMessage('');
    setNewPasswordInput('');
    onShowToast(
      isEn ? 'Password Reset Successful! 🎉' : 'Kata Sandi Berhasil Diperbarui! 🎉',
      isEn
        ? 'Your new password is now active.'
        : 'Kata sandi baru Anda sudah aktif menggunakan verifikasi WhatsApp OTP.'
    );
    setActiveSection('menu');
  };

  // Admin helper to reset a customer's password (synced globally to Cloud)
  const handleAdminResetCustomerPass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCustomerPhone || adminResetNewPass.trim().length < 6) {
      onShowToast(
        'Data Belum Lengkap',
        'Pilih pelanggan dan masukkan kata sandi baru minimal 6 karakter.'
      );
      return;
    }
    const baseList =
      customers && customers.length > 0 ? [...customers] : loadCustomersPersistently([]);
    const idx = baseList.findIndex((u) => u.phone === selectedCustomerPhone);
    if (idx !== -1) {
      const updatedCustomer: User = {
        ...baseList[idx],
        pass: adminResetNewPass.trim(),
      };
      baseList[idx] = updatedCustomer;
      saveCustomersPersistently(baseList);
      await syncCustomerToCloud(updatedCustomer);
      if (onUpdateCustomerAccount) {
        onUpdateCustomerAccount(updatedCustomer);
      }
      onShowToast(
        'Sandi Pelanggan Direset! ✅',
        `Kata sandi untuk member ${updatedCustomer.name} (${updatedCustomer.phone}) berhasil diubah menjadi: ${adminResetNewPass.trim()}`
      );
      setAdminResetNewPass('');
    }
  };

  const storedCustomers: User[] = React.useMemo(() => {
    if (customers && customers.length > 0) return customers;
    return loadCustomersPersistently([]);
  }, [customers, activeSection]);

  const userTransactions = isAdmin
    ? bookings
    : bookings.filter(
        (b) =>
          b.customer.toLowerCase() === currentUser.name.toLowerCase() ||
          b.wa.replace(/[^0-9]/g, '') === currentUser.phone.replace(/[^0-9]/g, '')
      );

  const totalAdminRevenue = bookings
    .filter((b) => isVerifiedRevenueOrder(b))
    .reduce((sum, b) => sum + b.total, 0);

  const initials = currentUser.name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div className="p-4 space-y-4 flex-1 animate-page-enter">
      {/* ================================================================= */}
      {/* KARTU IDENTITAS ATAS (BERBEDA ANTARA ADMIN VS PELANGGAN)          */}
      {/* ================================================================= */}
      {isAdmin ? (
        /* KARTU KHUSUS AKUN ADMIN (PUTIH BERSIH + HIJAU DAUN SEGAR) */
        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs space-y-3.5">
          <div className="flex items-center gap-3">
            <div className="relative flex-shrink-0">
              {currentUser.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.name}
                  className="w-14 h-14 rounded-full object-cover border-2 border-emerald-500 shadow-xs"
                />
              ) : (
                <div className="w-14 h-14 rounded-full bg-emerald-600 text-white flex items-center justify-center text-lg font-black border-2 border-emerald-200 shadow-xs">
                  <i className="fa-solid fa-user-shield text-xl"></i>
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveSection('profile')}
                aria-label="Ubah Foto Profil Admin"
                className="tactile-btn absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-emerald-600 text-white border-2 border-white flex items-center justify-center text-[10px] shadow"
              >
                <i className="fa-solid fa-camera"></i>
              </button>
            </div>

            <div className="flex-1 min-w-0">
              <span className="text-[10px] font-bold uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200 px-2.5 py-0.5 rounded-full inline-block max-w-full truncate">
                {isEn ? 'OFFICIAL ADMIN' : 'ADMIN RESMI'}
              </span>
              <h2 className="text-base font-black text-stone-900 truncate mt-1 leading-tight">
                {currentUser.name}
              </h2>
              <p className="text-xs text-stone-500 font-mono truncate mt-0.5">
                <i className="fa-brands fa-whatsapp mr-1 text-emerald-600"></i>
                {currentUser.phone === '085183110392' ? '087765573476' : currentUser.phone} • AIFMO-P
              </p>
            </div>
          </div>

          {/* Statistik Eksekutif Admin */}
          <div className="grid grid-cols-3 gap-2 pt-3 border-t border-stone-100 text-center">
            <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200 min-w-0">
              <span className="text-[10px] text-stone-500 font-semibold block truncate">
                {isEn ? 'Verified Revenue' : 'Omzet Valid'}
              </span>
              <span className="text-xs font-black text-stone-900 block truncate mt-0.5">
                {formatRupiah(totalAdminRevenue)}
              </span>
            </div>
            <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200 min-w-0">
              <span className="text-[10px] text-stone-500 font-semibold block truncate">
                {isEn ? 'Total Orders' : 'Total Booking'}
              </span>
              <span className="text-xs font-black text-emerald-700 block truncate mt-0.5">
                {bookings.length} Sesi
              </span>
            </div>
            <div className="bg-stone-50 p-2.5 rounded-xl border border-stone-200 min-w-0">
              <span className="text-[10px] text-stone-500 font-semibold block truncate">
                {isEn ? 'Members' : 'Total Member'}
              </span>
              <span className="text-xs font-black text-stone-900 block truncate mt-0.5">
                {storedCustomers.length} Akun
              </span>
            </div>
          </div>
        </div>
      ) : (
        /* KARTU KHUSUS AKUN PELANGGAN (CUSTOMER - MINIMALIS & COMPACT) */
        <div className="bg-white rounded-2xl border border-stone-200 p-4 shadow-2xs relative text-center space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[10px] font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              {currentUser.points} Poin
            </span>
            <span className="text-xs font-extrabold text-stone-900">
              {isEn ? 'Profile' : 'Profil'}
            </span>
            <button
              type="button"
              onClick={() => setActiveSection('profile')}
              aria-label="Pengaturan Profil"
              className="tactile-btn w-7 h-7 rounded-full bg-stone-100 hover:bg-stone-200 text-stone-700 flex items-center justify-center text-xs"
            >
              <i className="fa-solid fa-gear"></i>
            </button>
          </div>

          <div className="pt-1 flex justify-center">
            <div className="relative">
              {currentUser.avatar ? (
                <img
                  src={currentUser.avatar}
                  alt={currentUser.name}
                  className="w-16 h-16 rounded-full object-cover border-2 border-emerald-500 shadow-xs"
                />
              ) : (
                <div className="w-16 h-16 rounded-full bg-emerald-600 text-white flex items-center justify-center text-lg font-black border-2 border-emerald-200 shadow-xs">
                  {initials}
                </div>
              )}
              <button
                type="button"
                onClick={() => setActiveSection('profile')}
                aria-label="Ubah Foto Profil"
                className="tactile-btn absolute -bottom-0.5 -right-0.5 w-6 h-6 rounded-full bg-emerald-600 text-white border-2 border-white flex items-center justify-center text-[10px] shadow"
              >
                <i className="fa-solid fa-camera"></i>
              </button>
            </div>
          </div>

          <div>
            <h2 className="text-base font-black text-stone-900 truncate leading-tight">
              {currentUser.name}
            </h2>
            <p className="text-xs text-stone-500 font-mono truncate mt-0.5">
              {currentUser.phone}
            </p>
          </div>
        </div>
      )}

      {/* Tombol Kembali jika sedang membuka Sub-Menu */}
      {activeSection !== 'menu' && (
        <button
          type="button"
          onClick={() => setActiveSection('menu')}
          className="tactile-btn inline-flex items-center gap-1.5 text-xs font-black text-stone-900 bg-stone-200 hover:bg-stone-300 px-3 py-1.5 rounded-xl"
        >
          <i className="fa-solid fa-arrow-left"></i>
          <span>{isEn ? 'Back to Account Menu' : 'Kembali ke Menu Akun'}</span>
        </button>
      )}

      {/* ================================================================= */}
      {/* DAFTAR MENU BAR AKUN UTAMA                                        */}
      {/* ================================================================= */}
      {activeSection === 'menu' && (
        <div className="bg-white rounded-2xl border border-stone-200 shadow-2xs divide-y divide-stone-100 overflow-hidden animate-page-enter">
          {/* 1. Riwayat Transaksi */}
          <button
            type="button"
            onClick={() => setActiveSection('transactions')}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-regular fa-calendar-check text-sm text-stone-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-stone-900 truncate">
                {isAdmin
                  ? isEn
                    ? 'All Customer Transactions'
                    : 'Riwayat Transaksi Semua Pelanggan'
                  : isEn
                  ? 'My Bookings & Receipts'
                  : 'Riwayat Booking & Struk'}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-[11px] font-bold bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full">
                {userTransactions.length}
              </span>
              <i className="fa-solid fa-chevron-right text-[11px] text-stone-400"></i>
            </div>
          </button>

          {/* 2. Edit Profil & Foto */}
          <button
            type="button"
            onClick={() => setActiveSection('profile')}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-regular fa-user text-sm text-stone-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-stone-900 truncate">
                {isEn ? 'Edit Profile & Photo' : 'Edit Profil & Foto'}
              </span>
            </div>
            <i className="fa-solid fa-chevron-right text-[11px] text-stone-400 flex-shrink-0"></i>
          </button>

          {/* 3. Ganti Kata Sandi */}
          <button
            type="button"
            onClick={() => setActiveSection('password')}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-solid fa-key text-sm text-stone-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-stone-900 truncate">
                {isEn ? 'Change Password' : 'Ganti Kata Sandi'}
              </span>
            </div>
            <i className="fa-solid fa-chevron-right text-[11px] text-stone-400 flex-shrink-0"></i>
          </button>

          {/* 4. Pusat Bantuan */}
          <button
            type="button"
            onClick={() => setActiveSection('help')}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-regular fa-circle-question text-sm text-stone-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-stone-900 truncate">
                {isEn ? 'Help & Support' : 'Bantuan & Kontak Admin'}
              </span>
            </div>
            <i className="fa-solid fa-chevron-right text-[11px] text-stone-400 flex-shrink-0"></i>
          </button>

          {/* 5. Tentang GRIYA AYU */}
          <button
            type="button"
            onClick={() => setActiveSection('about')}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-solid fa-spa text-sm text-stone-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-stone-900 truncate">
                {isEn ? 'About Griya Ayu' : 'Tentang Griya Ayu'}
              </span>
            </div>
            <i className="fa-solid fa-chevron-right text-[11px] text-stone-400 flex-shrink-0"></i>
          </button>

          {/* 6. Bahasa */}
          <button
            type="button"
            onClick={() => setActiveSection('language')}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-stone-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-solid fa-globe text-sm text-stone-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-stone-900 truncate">
                {isEn ? 'Language' : 'Bahasa'}
              </span>
            </div>
            <div className="flex items-center gap-2 flex-shrink-0">
              <span className="text-[11px] font-bold text-stone-500 uppercase">
                {language === 'id' ? 'ID' : 'EN'}
              </span>
              <i className="fa-solid fa-chevron-right text-[11px] text-stone-400"></i>
            </div>
          </button>

          {/* 7. Keluar Akun */}
          <button
            type="button"
            onClick={onLogout}
            className="w-full px-4 py-3 flex items-center justify-between gap-3 hover:bg-red-50 transition text-left"
          >
            <div className="flex items-center gap-3 min-w-0">
              <i className="fa-solid fa-right-from-bracket text-sm text-red-600 w-5 text-center"></i>
              <span className="text-xs font-bold text-red-600 truncate">
                {isEn ? 'Log Out' : 'Keluar Akun'}
              </span>
            </div>
            <i className="fa-solid fa-chevron-right text-[11px] text-red-400 flex-shrink-0"></i>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 1: LIHAT PROFIL & UBAH FOTO PROFIL                       */}
      {/* ================================================================= */}
      {activeSection === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs space-y-3.5 animate-page-enter"
        >
          <h3 className="text-xs font-black text-stone-900 uppercase flex items-center gap-1.5">
            <i className="fa-solid fa-id-badge text-amber-600"></i>
            <span>{isEn ? 'Edit Profile & Photo' : 'Atur Profil & Ubah Foto Profil'}</span>
          </h3>

          {/* Preview Foto Saat Ini */}
          <div className="flex flex-col items-center gap-2 py-2 bg-stone-50 rounded-2xl border border-stone-200">
            {editAvatar ? (
              <img
                src={editAvatar}
                alt="Preview Profil"
                className="w-20 h-20 rounded-full object-cover border-3 border-[#bbf7d0] shadow-md"
              />
            ) : (
              <div className="w-20 h-20 rounded-full bg-[#15803d] text-white flex items-center justify-center text-2xl font-black border border-[#bbf7d0]">
                {initials}
              </div>
            )}

            <input
              type="file"
              id="profilePhotoUpload"
              accept="image/*"
              onChange={handleAvatarFileChange}
              className="hidden"
            />
            <div className="flex gap-2">
              <label
                htmlFor="profilePhotoUpload"
                className="tactile-btn bg-[#15803d] text-white text-[11px] font-black px-3 py-1.5 rounded-xl cursor-pointer shadow-xs flex items-center gap-1.5"
              >
                <i className="fa-solid fa-upload"></i>
                <span>{isEn ? 'Upload Photo from Phone' : 'Upload Foto dari HP'}</span>
              </label>
              {editAvatar && (
                <button
                  type="button"
                  onClick={() => setEditAvatar('')}
                  className="tactile-btn bg-red-100 text-red-700 text-[11px] font-bold px-2.5 py-1.5 rounded-xl"
                >
                  Hapus
                </button>
              )}
            </div>

            {/* Pilihan Cepat Avatar */}
            <div className="pt-1 text-center">
              <span className="text-[10px] text-stone-500 font-semibold block mb-1.5">
                {isEn ? 'Or choose a preset avatar:' : 'Atau pilih cepat avatar karakter:'}
              </span>
              <div className="flex items-center justify-center gap-2">
                {AVATAR_PRESETS.map((url, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setEditAvatar(url)}
                    className={`tactile-btn w-9 h-9 rounded-full overflow-hidden border-2 ${
                      editAvatar === url ? 'border-[#15803d] scale-110 shadow' : 'border-stone-300'
                    }`}
                  >
                    <img src={url} alt={`Avatar ${i + 1}`} className="w-full h-full object-cover" />
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Input Nama */}
          <div>
            <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
              {isEn ? 'Full Name' : 'Nama Lengkap'}
            </label>
            <input
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="w-full px-3 py-2 bg-white border border-stone-300 rounded-xl text-xs font-bold text-stone-900"
            />
          </div>

          {/* Info Nomor Telepon (Readonly) */}
          <div>
            <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
              {isEn ? 'Registered Phone / WhatsApp' : 'Nomor Telepon / WA Terdaftar'}
            </label>
            <input
              type="text"
              value={currentUser.phone}
              disabled
              className="w-full px-3 py-2 bg-stone-100 border border-stone-200 rounded-xl text-xs font-mono font-bold text-stone-500 cursor-not-allowed"
            />
          </div>

          <button
            type="submit"
            className="tactile-btn w-full bg-[#15803d] text-white font-black py-3 rounded-xl text-xs uppercase tracking-wider shadow"
          >
            <i className="fa-solid fa-floppy-disk mr-1.5"></i>
            {isEn ? 'Save Profile Changes' : 'Simpan Perubahan Profil'}
          </button>
        </form>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 2: GANTI KATA SANDI (3 METODE LENGKAP)                   */}
      {/* ================================================================= */}
      {activeSection === 'password' && (
        <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs space-y-3.5 animate-page-enter">
          <h3 className="text-xs font-black text-stone-900 uppercase flex items-center gap-1.5">
            <i className="fa-solid fa-shield-halved text-amber-600"></i>
            <span>{isEn ? 'Change Account Password' : 'Pengaturan Ganti Kata Sandi'}</span>
          </h3>

          {/* 3 Tab Pilihan Cara Ganti Sandi */}
          <div className="grid grid-cols-3 gap-1 bg-stone-100 p-1 rounded-xl text-[10px] font-black">
            <button
              type="button"
              onClick={() => setPassMethod('old_pass')}
              className={`py-2 px-1.5 rounded-lg transition ${
                passMethod === 'old_pass'
                  ? 'bg-[#15803d] text-white shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              Sandi Lama
            </button>
            <button
              type="button"
              onClick={() => setPassMethod('otp')}
              className={`py-2 px-1.5 rounded-lg transition ${
                passMethod === 'otp' ? 'bg-[#15803d] text-white shadow-xs' : 'text-stone-600'
              }`}
            >
              Minta OTP
            </button>
            <button
              type="button"
              onClick={() => setPassMethod('admin_help')}
              className={`py-2 px-1.5 rounded-lg transition ${
                passMethod === 'admin_help'
                  ? 'bg-[#15803d] text-white shadow-xs'
                  : 'text-stone-600'
              }`}
            >
              {isAdmin ? 'Reset Member' : 'Minta Admin'}
            </button>
          </div>

          {/* METODE 1: MASUKKAN KATA SANDI LAMA */}
          {passMethod === 'old_pass' && (
            <form onSubmit={handleSavePasswordByOld} className="space-y-2.5">
              <p className="text-[11px] text-stone-500">
                Masukkan kata sandi lama Anda untuk mengganti ke kata sandi baru:
              </p>
              <div>
                <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                  Kata Sandi Lama
                </label>
                <input
                  type="password"
                  value={oldPasswordInput}
                  onChange={(e) => setOldPasswordInput(e.target.value)}
                  placeholder="Ketik kata sandi lama..."
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                  Kata Sandi Baru (Min. 6 Karakter)
                </label>
                <input
                  type="password"
                  value={newPasswordInput}
                  onChange={(e) => setNewPasswordInput(e.target.value)}
                  placeholder="Ketik kata sandi baru..."
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-bold"
                />
              </div>
              <div>
                <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                  Ulangi Kata Sandi Baru
                </label>
                <input
                  type="password"
                  value={confirmNewPasswordInput}
                  onChange={(e) => setConfirmNewPasswordInput(e.target.value)}
                  placeholder="Ulangi kata sandi baru..."
                  className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-bold"
                />
              </div>
              <button
                type="submit"
                className="tactile-btn w-full bg-[#15803d] text-white font-black py-2.5 rounded-xl text-xs uppercase"
              >
                Simpan Kata Sandi Baru
              </button>
            </form>
          )}

          {/* METODE 2: MINTA OTP DARI NOMOR WHATSAPP TERDAFTAR */}
          {passMethod === 'otp' && (
            <form onSubmit={handleSavePasswordByOtp} className="space-y-2.5">
              <div className="bg-[#f0fdf4] border border-[#dcfce7] p-2.5 rounded-xl text-[11px] text-stone-900">
                Kode OTP akan dikirimkan langsung ke WhatsApp terdaftar Anda:{' '}
                <b>{currentUser.phone}</b>
              </div>

              <button
                type="button"
                onClick={handleSendOtp}
                disabled={otpSending}
                className="tactile-btn w-full bg-emerald-800 hover:bg-emerald-900 disabled:opacity-60 text-white font-extrabold py-2.5 rounded-xl text-xs flex items-center justify-center gap-1.5"
              >
                <i className="fa-brands fa-whatsapp text-sm"></i>
                <span>
                  {otpSending
                    ? 'Mengirim Kode ke WhatsApp...'
                    : otpSent
                    ? 'Kirim Ulang Kode OTP'
                    : 'Kirim Kode OTP'}
                </span>
              </button>

              {otpStatusMessage && (
                <div className="bg-emerald-50 border border-emerald-300 px-3 py-2 rounded-xl text-[11px] font-bold text-emerald-900 flex items-center gap-2 animate-fade">
                  <i className="fa-solid fa-circle-check text-emerald-700"></i>
                  <span>{otpStatusMessage}</span>
                </div>
              )}

              {otpSent && (
                <div className="space-y-2.5 pt-1 animate-page-enter">
                  <div>
                    <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                      Masukkan 6 Digit Kode OTP dari WhatsApp
                    </label>
                    <input
                      type="text"
                      value={otpInput}
                      onChange={(e) => setOtpInput(e.target.value)}
                      placeholder="Masukkan 6 digit kode OTP..."
                      maxLength={6}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-mono font-bold tracking-widest"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                      Buat Kata Sandi Baru
                    </label>
                    <input
                      type="password"
                      value={newPasswordInput}
                      onChange={(e) => setNewPasswordInput(e.target.value)}
                      placeholder="Minimal 6 karakter..."
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-bold"
                    />
                  </div>
                  <button
                    type="submit"
                    className="tactile-btn w-full bg-[#15803d] text-white font-black py-2.5 rounded-xl text-xs uppercase"
                  >
                    Verifikasi OTP & Simpan Sandi
                  </button>
                </div>
              )}
            </form>
          )}

          {/* METODE 3: MINTA BANTUAN ADMIN (ATAU PANEL RESET MEMBER UNTUK ADMIN) */}
          {passMethod === 'admin_help' && (
            <div className="space-y-3">
              {!isAdmin ? (
                <div className="space-y-2.5">
                  <div className="bg-stone-50 p-3 rounded-xl border border-stone-200 text-xs text-stone-600 leading-relaxed">
                    Lupa kata sandi lama atau nomor sudah tidak aktif? Anda dapat meminta bantuan{' '}
                    <b>Admin Rismawati (0877-6557-3476)</b> untuk mengganti kata sandi akun Anda.
                  </div>
                  <a
                    href={`https://wa.me/6287765573476?text=${encodeURIComponent(
                      `Halo Admin Griya Ayu (Rismawati), saya ingin meminta bantuan untuk mengganti kata sandi akun member saya:\n\n• Nama: ${currentUser.name}\n• Nomor Terdaftar: ${currentUser.phone}\n\nTerima kasih!`
                    )}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="tactile-btn flex items-center justify-center gap-2 w-full bg-emerald-700 hover:bg-emerald-800 text-white font-black py-3 rounded-xl text-xs shadow"
                  >
                    <i className="fa-brands fa-whatsapp text-base"></i>
                    <span>Chat Admin untuk Ganti Kata Sandi</span>
                  </a>
                </div>
              ) : (
                /* Khusus Admin: Form Bantu Ganti Kata Sandi Member Pelanggan */
                <form onSubmit={handleAdminResetCustomerPass} className="space-y-2.5">
                  <p className="text-[11px] text-stone-600">
                    <b>Fitur Khusus Admin:</b> Pilih member pelanggan yang meminta bantuan ganti
                    kata sandi:
                  </p>
                  <div>
                    <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                      Pilih Member Pelanggan
                    </label>
                    <select
                      value={selectedCustomerPhone}
                      onChange={(e) => setSelectedCustomerPhone(e.target.value)}
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-bold bg-white"
                    >
                      <option value="">-- Pilih Pelanggan --</option>
                      {storedCustomers.map((c) => (
                        <option key={c.phone} value={c.phone}>
                          {c.name} ({c.phone})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-stone-700 uppercase block mb-1">
                      Setel Kata Sandi Baru Pelanggan
                    </label>
                    <input
                      type="text"
                      value={adminResetNewPass}
                      onChange={(e) => setAdminResetNewPass(e.target.value)}
                      placeholder="Masukkan sandi baru minimal 6 karakter..."
                      className="w-full px-3 py-2 border border-stone-300 rounded-xl text-xs font-bold"
                    />
                  </div>
                  <button
                    type="submit"
                    className="tactile-btn w-full bg-[#15803d] text-white font-black py-2.5 rounded-xl text-xs uppercase"
                  >
                    Simpan Sandi Baru Pelanggan
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 3: RIWAYAT TRANSAKSI                                     */}
      {/* ================================================================= */}
      {activeSection === 'transactions' && (
        <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs space-y-3 animate-page-enter">
          <div className="flex justify-between items-center">
            <h3 className="text-xs font-black text-stone-900 uppercase flex items-center gap-1.5">
              <i className="fa-solid fa-receipt text-amber-600"></i>
              <span>
                {isAdmin
                  ? 'Semua Riwayat Transaksi Pelanggan'
                  : 'Riwayat Transaksi & Struk Saya'}
              </span>
            </h3>
            <span className="text-[10px] font-black bg-emerald-100 text-emerald-900 px-2 py-0.5 rounded-full">
              {userTransactions.length} Data
            </span>
          </div>

          {userTransactions.length === 0 ? (
            <p className="text-xs text-stone-500 text-center py-4">
              Belum ada riwayat transaksi tercatat.
            </p>
          ) : (
            <div className="space-y-2.5">
              {userTransactions.map((t) => {
                const isPaid = t.paymentStatus === 'Berhasil';
                const isFailed = t.paymentStatus === 'Gagal';
                return (
                  <div
                    key={t.id}
                    className="p-3 rounded-xl border border-stone-200 bg-stone-50/70 space-y-1.5"
                  >
                    <div className="flex justify-between items-center">
                      <span className="font-mono text-[10px] font-black text-stone-900">
                        #GA-{String(t.id).slice(-6)}
                      </span>
                      <span
                        className={`text-[9px] font-black px-2 py-0.5 rounded-full ${
                          isPaid
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : isFailed
                            ? 'bg-red-100 text-red-800 border border-red-300'
                            : 'bg-[#dcfce7] text-stone-900 border border-[#bbf7d0]'
                        }`}
                      >
                        {isPaid ? '✓ BERHASIL' : isFailed ? '✕ GAGAL' : '⏳ PENDING (20m)'}
                      </span>
                    </div>
                    {isAdmin && (
                      <p className="text-[11px] font-black text-emerald-900">
                        👤 {t.customer} ({t.wa})
                      </p>
                    )}
                    <p className="text-xs font-extrabold text-stone-900">{t.items}</p>
                    <p className="text-[10px] text-stone-500 font-semibold">
                      Metode: {t.payMethod}
                    </p>
                    <div className="flex justify-between items-center text-[11px] pt-1 border-t border-stone-200/80">
                      <span className="text-stone-600">
                        {t.datePretty} • <b>{t.time} WIB</b>
                      </span>
                      <span className="font-black text-stone-900">{formatRupiah(t.total)}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onViewReceipt(t)}
                      className="tactile-btn w-full mt-1 bg-[#15803d] text-white font-bold py-1.5 rounded-lg text-[10px] flex items-center justify-center gap-1"
                    >
                      <i className="fa-solid fa-receipt"></i>{' '}
                      {isPaid ? 'Lihat Struk Resmi' : 'Lihat Struk Pending & Bayar'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 4: PUSAT BANTUAN                                         */}
      {/* ================================================================= */}
      {activeSection === 'help' && (
        <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs space-y-3 animate-page-enter">
          <h3 className="text-xs font-black text-stone-900 uppercase flex items-center gap-1.5">
            <i className="fa-solid fa-circle-question text-amber-600"></i>
            <span>{isEn ? 'Help Center & FAQ' : 'Pusat Bantuan Griya Ayu'}</span>
          </h3>

          <div className="space-y-2 text-xs">
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
              <p className="font-black text-stone-900">
                1. Bagaimana cara mengunci jadwal booking?
              </p>
              <p className="text-[11px] text-stone-600 mt-0.5">
                Pilih 1–3 layanan atau paket bundling, tentukan tanggal & jam kosong, lalu lakukan
                pembayaran QRIS/Transfer dan unggah bukti bayar. Jam otomatis terkunci (abu-abu).
              </p>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
              <p className="font-black text-stone-900">
                2. Kapan poin member saya bertambah?
              </p>
              <p className="text-[11px] text-stone-600 mt-0.5">
                Pendaftar baru langsung mendapat +20 Poin. Poin dari setiap sesi terapi otomatis
                masuk ke saldo setelah Admin menandai sesi terapi Anda telah Selesai.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-stone-50 border border-stone-200">
              <p className="font-black text-stone-900">
                3. Bagaimana jika ingin ubah jadwal (Reschedule)?
              </p>
              <p className="text-[11px] text-stone-600 mt-0.5">
                Konfirmasikan perubahan jadwal maksimal 3 jam sebelum sesi dimulai dengan mengirim
                struk booking Anda ke WhatsApp Admin Rismawati.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-1">
              <p className="font-black text-stone-900">
                4. Di mana alamat lokasi Griya Ayu Sport Massage & Spa?
              </p>
              <p className="text-[11px] font-extrabold text-stone-800">{GRIYA_AYU_ADDRESS}</p>
              <a
                href={GRIYA_AYU_MAPS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[10px] font-black text-emerald-800 underline"
              >
                <i className="fa-solid fa-map-location-dot"></i>
                <span>{GRIYA_AYU_MAPS_URL}</span>
              </a>
            </div>
          </div>

          <a
            href="https://wa.me/6287765573476?text=Halo%20Admin%20Griya%20Ayu%20(Rismawati)%2C%20saya%20membutuhkan%20bantuan%20terkait%20aplikasi%20booking."
            target="_blank"
            rel="noopener noreferrer"
            className="tactile-btn flex items-center justify-center gap-2 w-full bg-emerald-700 text-white font-black py-3 rounded-xl text-xs shadow"
          >
            <i className="fa-brands fa-whatsapp text-base"></i>
            <span>Hubungi CS / Admin via WhatsApp</span>
          </a>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 5: TENTANG GRIYA AYU                                     */}
      {/* ================================================================= */}
      {activeSection === 'about' && (
        <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs space-y-3 animate-page-enter">
          <div className="text-center p-5 rounded-2xl bg-gradient-to-b from-[#15803d] to-[#17422B] text-white border border-[#bbf7d0] flex flex-col items-center">
            <GriyaAyuLogo size="lg" showBadge={true} floating={true} />
            <h3 className="font-brand text-base font-black tracking-wider text-stone-900 mt-3.5">
              GRIYA AYU
            </h3>
            <p className="text-[10px] text-[#f0fdf4] font-bold uppercase tracking-widest mt-0.5">
              SPORT MASSAGE & SPA
            </p>
            <p className="text-[11px] text-emerald-100 italic mt-1 text-center">
              "Release Otot, Pulihkan Energi, Melayani dengan Sepenuh Hati"
            </p>
          </div>

          <div className="space-y-2.5 text-xs text-stone-600 leading-relaxed">
            <p>
              <b>Griya Ayu Sport Massage & Spa</b> menghadirkan layanan pemulihan kebugaran tubuh,
              penanganan cedera olahraga (Upper & Lower Injury), Bekam Sunnah 9 Titik Nabawi, serta
              Totok Wajah & Release Leher dengan standar kompetensi resmi <b>AIFMO-P</b>.
            </p>

            {/* Kartu Alamat & Google Maps Resmi Griya Ayu */}
            <div className="bg-emerald-50/90 p-3.5 rounded-xl border border-[#bbf7d0] space-y-2 shadow-xs">
              <div className="flex items-center gap-1.5 text-stone-900 font-black text-xs">
                <i className="fa-solid fa-location-dot text-red-600 text-sm"></i>
                <span>Alamat & Lokasi Tempat Griya Ayu:</span>
              </div>
              <p className="font-black text-xs text-stone-900 bg-white px-3 py-2 rounded-lg border border-emerald-200">
                {GRIYA_AYU_ADDRESS}
              </p>
              <p className="text-[10px] font-mono font-bold text-emerald-900 break-all">
                <i className="fa-solid fa-link mr-1"></i>
                {GRIYA_AYU_MAPS_URL}
              </p>
              <a
                href={GRIYA_AYU_MAPS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="tactile-btn flex items-center justify-center gap-2 w-full bg-[#15803d] text-white font-black py-2.5 rounded-xl text-xs shadow border border-[#bbf7d0]"
              >
                <i className="fa-solid fa-map-location-dot text-sm"></i>
                <span>Buka Lokasi di Google Maps</span>
              </a>
            </div>

            <div className="bg-stone-50 p-3 rounded-xl border border-stone-200 space-y-1">
              <p className="font-black text-stone-900">📌 Informasi Pengelola & Kontak:</p>
              <p>
                • Terapis Bersertifikat: <b>Ibu Kartini (AIFMO-P)</b>
              </p>
              <p>
                • Admin & Reservasi: <b>Rismawati (0877-6557-3476)</b>
              </p>
              <p>
                • Alamat: <b>{GRIYA_AYU_ADDRESS}</b>
              </p>
              <p>
                • Google Maps: <b>{GRIYA_AYU_MAPS_URL}</b>
              </p>
              <p>
                • Jam Operasional: <b>09:00 – 19:00 WIB</b>
              </p>
              <p>
                • Merchant QRIS Resmi:{' '}
                <b>
                  {GRIYA_AYU_QRIS_MERCHANT} (NMID: {GRIYA_AYU_QRIS_NMID})
                </b>
              </p>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* SUB-VIEW 6: PILIHAN BAHASA (INDONESIA / INGGRIS)                  */}
      {/* ================================================================= */}
      {activeSection === 'language' && (
        <div className="bg-white p-4 rounded-2xl border border-stone-200 shadow-xs space-y-3 animate-page-enter">
          <h3 className="text-xs font-black text-stone-900 uppercase flex items-center gap-1.5">
            <i className="fa-solid fa-language text-amber-600"></i>
            <span>{isEn ? 'Select Application Language' : 'Pilih Bahasa Aplikasi'}</span>
          </h3>

          <div className="grid grid-cols-1 gap-2">
            <button
              type="button"
              onClick={() => {
                onChangeLanguage('id');
                onShowToast('Bahasa Diubah 🇮🇩', 'Bahasa aplikasi diatur ke Bahasa Indonesia.');
              }}
              className={`tactile-btn p-3.5 rounded-xl border-2 flex items-center justify-between ${
                language === 'id'
                  ? 'border-[#15803d] bg-emerald-50/80 font-black'
                  : 'border-stone-200 bg-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="text-lg">🇮🇩</span>
                <div className="text-left">
                  <p className="text-xs font-black text-stone-900">Bahasa Indonesia</p>
                  <p className="text-[10px] text-stone-500">Bahasa utama resmi Griya Ayu</p>
                </div>
              </div>
              {language === 'id' && (
                <i className="fa-solid fa-circle-check text-emerald-700 text-base"></i>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                onChangeLanguage('en');
                onShowToast('Language Updated 🇬🇧', 'Application language set to English.');
              }}
              className={`tactile-btn p-3.5 rounded-xl border-2 flex items-center justify-between ${
                language === 'en'
                  ? 'border-[#15803d] bg-emerald-50/80 font-black'
                  : 'border-stone-200 bg-white'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className="text-lg">🇬🇧</span>
                <div className="text-left">
                  <p className="text-xs font-black text-stone-900">English (EN)</p>
                  <p className="text-[10px] text-stone-500">International English interface</p>
                </div>
              </div>
              {language === 'en' && (
                <i className="fa-solid fa-circle-check text-emerald-700 text-base"></i>
              )}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
