import React, { useState, useEffect } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { User } from '../types/index.ts';
import { INITIAL_USERS } from '../data/mockData.ts';
import { auth, googleProvider } from '../lib/firebase.ts';
import {
  loadCustomersPersistently,
  saveCustomersPersistently,
  saveActiveSession,
  safeLoadJson,
  STORAGE_KEYS,
  sendOtpWhatsApp,
} from '../utils/spaLogic.ts';
import {
  fetchAllCustomersFromCloud,
  fetchCustomerFromCloud,
  fetchSpaSettingsFromCloud,
  syncCustomerToCloud,
} from '../utils/cloudSync.ts';
import { GriyaAyuLogo } from './GriyaAyuLogo.tsx';

interface AuthScreenProps {
  customers?: User[];
  adminProfile?: User | null;
  onLoginSuccess: (user: User, isAdmin: boolean) => void;
  onRegisterSuccess: (user: User) => void;
  onShowToast: (title: string, message: string, waUrl?: string) => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  customers,
  adminProfile,
  onLoginSuccess,
  onRegisterSuccess,
  onShowToast,
}) => {
  const [showLanding, setShowLanding] = useState<boolean>(true);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');

  // Login form state
  const [loginPhone, setLoginPhone] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Register form state
  const [regName, setRegName] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [showRegConfirmPassword, setShowRegConfirmPassword] = useState(false);

  // OTP Verification State (WhatsApp Gateway VPS)
  const [generatedOtp, setGeneratedOtp] = useState<string>('');
  const [otpTargetPhone, setOtpTargetPhone] = useState<string>('');
  const [otpInput, setOtpInput] = useState<string>('');
  const [isSendingOtp, setIsSendingOtp] = useState<boolean>(false);
  const [otpCooldown, setOtpCooldown] = useState<number>(0);
  const [isGoogleLoading, setIsGoogleLoading] = useState<boolean>(false);

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const timer = window.setInterval(() => {
      setOtpCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [otpCooldown]);

  const getStoredCustomers = (): User[] => {
    const localList = loadCustomersPersistently(INITIAL_USERS);
    if (!customers || customers.length === 0) return localList;
    const map = new Map<string, User>();
    localList.forEach((u) => map.set(normalizePhone(u.phone), u));
    customers.forEach((u) => map.set(normalizePhone(u.phone), u));
    return Array.from(map.values());
  };

  const normalizePhone = (phone: string): string => {
    const digits = phone.replace(/[^0-9]/g, '');
    if (digits.startsWith('62')) {
      return '0' + digits.slice(2);
    }
    return digits;
  };

  // Fungsi Generate & Kirim Kode OTP 6 Digit via Serverless Proxy /api/send-otp -> VPS WhatsApp Gateway
  const handleSendOtpCode = async (rawPhoneInput: string) => {
    const nomorWhatsApp = normalizePhone(rawPhoneInput);
    if (!nomorWhatsApp || nomorWhatsApp.length < 9) {
      onShowToast(
        'Nomor WhatsApp Belum Valid',
        'Mohon masukkan nomor HP / WhatsApp aktif (minimal 9 digit) terlebih dahulu sebelum mengirim kode OTP.'
      );
      return;
    }

    if (isSendingOtp) return;

    // 1. Generate kode OTP acak 6 digit
    const otpCode = Math.floor(100000 + Math.random() * 900000).toString();

    // 2. Simpan kode OTP di state untuk validasi input pengguna
    setGeneratedOtp(otpCode);
    setOtpTargetPhone(nomorWhatsApp);
    setIsSendingOtp(true);

    try {
      // 3. Panggil Vercel Rewrites Proxy /api/vps/send-message agar tidak terkena Mixed Content Block / CORS
      const response = await fetch('/api/vps/send-message', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          target: nomorWhatsApp,
          message: `Halo! Kode OTP Griya Ayu Anda adalah: ${otpCode}. Berlaku 5 menit. Jangan bagikan kode ini kepada siapa pun.`,
        }),
      });

      const data = await response.json().catch(() => null);

      if (response.ok && (!data || data.status !== false)) {
        setOtpCooldown(45);
        onShowToast(
          'Kode OTP Terkirim! 📲',
          `Kode verifikasi OTP 6 digit telah dikirim ke nomor WhatsApp ${nomorWhatsApp}. Silakan periksa WhatsApp Anda dan masukkan kodenya pada kolom OTP.`
        );
      } else {
        onShowToast(
          'Gagal Mengirim OTP ⚠️',
          data?.error ||
            data?.reason ||
            data?.detail ||
            `Belum berhasil mengirim OTP ke nomor ${nomorWhatsApp}. Pastikan nomor WhatsApp aktif dan coba lagi.`
        );
      }
    } catch (err) {
      onShowToast(
        'Gagal Mengirim OTP ⚠️',
        err instanceof Error
          ? err.message
          : `Terjadi kendala jaringan saat mengirim kode OTP ke nomor ${nomorWhatsApp}.`
      );
    } finally {
      setIsSendingOtp(false);
    }
  };

  const handleLogin = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanPhone = normalizePhone(loginPhone);
    const cleanPass = loginPassword.trim();
    const cleanOtp = otpInput.trim();

    if (!cleanPhone) {
      onShowToast(
        'Nomor HP Kosong',
        'Mohon masukkan Nomor Telepon / WhatsApp Anda terlebih dahulu.'
      );
      return;
    }

    // 1. Cek Akun Admin Utama: 087765573476 // RISMAWATI (tersinkron global di Cloud)
    let savedAdmin: User | null =
      adminProfile || safeLoadJson<User | null>(STORAGE_KEYS.ADMIN_PROFILE, null);

    if (cleanPhone === '087765573476' || cleanPhone === '081585921993') {
      const cloudSettings = await fetchSpaSettingsFromCloud();
      if (cloudSettings?.adminProfile) {
        savedAdmin = cloudSettings.adminProfile;
      }
    }

    const expectedAdminPass = savedAdmin?.pass || 'RISMAWATI';

    const isMainAdmin =
      cleanPhone === '087765573476' &&
      (cleanPass.toUpperCase() === expectedAdminPass.toUpperCase() ||
        cleanPass === expectedAdminPass ||
        cleanPass.toUpperCase() === 'RISMAWATI' ||
        (generatedOtp && cleanOtp === generatedOtp && otpTargetPhone === cleanPhone));
    const isSecondaryAdmin =
      cleanPhone === '081585921993' &&
      (cleanPass === 'admin123' ||
        cleanPass.toUpperCase() === expectedAdminPass.toUpperCase() ||
        cleanPass.toUpperCase() === 'RISMAWATI' ||
        (generatedOtp && cleanOtp === generatedOtp && otpTargetPhone === cleanPhone));

    if (isMainAdmin || isSecondaryAdmin) {
      const adminUser: User = savedAdmin
        ? {
            ...savedAdmin,
            phone: isMainAdmin ? '087765573476' : cleanPhone,
          }
        : {
            name: 'Rismawati (Admin)',
            phone: cleanPhone,
            pass: cleanPass || expectedAdminPass,
            points: 999,
            role: 'admin',
          };
      saveActiveSession(adminUser, true, true);
      onLoginSuccess(adminUser, true);
      return;
    }

    // Jika nomor admin tapi sandi/OTP salah
    if (cleanPhone === '087765573476' || cleanPhone === '081585921993') {
      onShowToast(
        'Kata Sandi / OTP Admin Salah',
        'Kata sandi atau kode OTP untuk akun Admin tidak sesuai. Silakan periksa kembali.'
      );
      return;
    }

    // 2. Cek di database pelanggan terdaftar (lokal + cloud global)
    const usersList = getStoredCustomers();
    let existingUser = usersList.find((u) => normalizePhone(u.phone) === cleanPhone);

    const cloudUser = await fetchCustomerFromCloud(cleanPhone);
    if (cloudUser) {
      existingUser = cloudUser;
    }

    if (!existingUser) {
      setRegPhone(loginPhone);
      setAuthMode('register');
      onShowToast(
        'Nomor Belum Terdaftar',
        `Nomor ${cleanPhone} belum terdaftar sebagai member Griya Ayu.\n\nSilakan lengkapi pendaftaran pada tab "Daftar Baru" (Gratis Bonus +20 Poin!).`
      );
      return;
    }

    // 3. Alur Login hanya memerlukan Kata Sandi (tanpa OTP)
    if (!cleanPass) {
      onShowToast(
        'Kata Sandi Wajib Diisi 🔒',
        'Mohon masukkan Kata Sandi akun Anda untuk masuk.'
      );
      return;
    }

    if (existingUser.pass !== cleanPass) {
      onShowToast(
        'Kata Sandi Salah ❌',
        'Kata sandi yang Anda masukkan tidak sesuai. Silakan periksa kembali kata sandi Anda.'
      );
      return;
    }

    // 4. Simpan sesi di localStorage ('griya_customer_session') selama 3 hari dan arahkan ke dashboard pelanggan
    saveActiveSession(existingUser, false, true);
    setGeneratedOtp('');
    setOtpInput('');
    onLoginSuccess(existingUser, false);
  };

  const handleGoogleLogin = async () => {
    if (isGoogleLoading) return;
    setIsGoogleLoading(true);
    try {
      const result = await signInWithPopup(auth, googleProvider);
      const fbUser = result.user;
      const email = fbUser.email?.trim() || '';
      const displayName =
        fbUser.displayName?.trim() ||
        (email ? email.split('@')[0] : 'Member Google');
      const rawPhone = fbUser.phoneNumber ? normalizePhone(fbUser.phoneNumber) : '';

      // Cek apakah member sudah terdaftar di lokal atau Firestore Firebase
      const localList = getStoredCustomers();
      const cloudList = await fetchAllCustomersFromCloud();
      const combinedMap = new Map<string, User>();
      localList.forEach((u) => combinedMap.set(u.phone, u));
      cloudList.forEach((u) => combinedMap.set(u.phone, u));
      const allUsers = Array.from(combinedMap.values());

      const existingMember = allUsers.find(
        (u) =>
          (u.googleUid && u.googleUid === fbUser.uid) ||
          (email && u.email && u.email.toLowerCase() === email.toLowerCase()) ||
          (rawPhone.length >= 9 && normalizePhone(u.phone) === rawPhone)
      );

      let resolvedMember: User;
      if (existingMember) {
        resolvedMember = {
          ...existingMember,
          name: existingMember.name || displayName,
          email: existingMember.email || email || undefined,
          googleUid: existingMember.googleUid || fbUser.uid,
          avatar: existingMember.avatar || fbUser.photoURL || undefined,
          role: 'customer',
        };
      } else {
        const fallbackPhone =
          rawPhone.length >= 9
            ? rawPhone
            : `google-${fbUser.uid.replace(/[^a-zA-Z0-9]/g, '').slice(0, 14)}`;

        resolvedMember = {
          name: displayName,
          phone: fallbackPhone,
          pass: 'google-oauth',
          points: 20,
          role: 'customer',
          email: email || undefined,
          googleUid: fbUser.uid,
          avatar: fbUser.photoURL || undefined,
        };
      }

      const updatedList = existingMember
        ? allUsers.map((u) => (u.phone === existingMember.phone ? resolvedMember : u))
        : [...allUsers, resolvedMember];

      saveCustomersPersistently(updatedList);
      await syncCustomerToCloud(resolvedMember);
      saveActiveSession(resolvedMember, false, true);

      onLoginSuccess(resolvedMember, false);

      if (!existingMember) {
        onShowToast(
          'Selamat Datang di Griya Ayu! 🎉',
          `Halo ${resolvedMember.name}, akun Google Anda otomatis terdaftar sebagai Member Griya Ayu dengan Bonus +20 Poin perdana!`
        );
      }
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return;
      }
      if (code === 'auth/unauthorized-domain') {
        onShowToast(
          'Domain Belum Diizinkan di Firebase',
          'Tambahkan domain ini (misalnya localhost) di Firebase Console > Authentication > Settings > Authorized domains agar Login Google dapat berjalan.'
        );
        return;
      }
      onShowToast(
        'Gagal Masuk dengan Google ⚠️',
        error instanceof Error
          ? error.message
          : 'Terjadi kendala saat menghubungkan akun Google Anda. Silakan coba lagi.'
      );
    } finally {
      setIsGoogleLoading(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = regName.trim();
    const cleanPhone = normalizePhone(regPhone);
    const cleanPass = regPassword.trim();
    const cleanConfirm = regConfirmPassword.trim();
    const cleanOtp = otpInput.trim();

    if (!cleanName || !cleanPhone) {
      onShowToast(
        'Form Belum Lengkap',
        'Mohon isi Nama Lengkap dan Nomor Telepon/WhatsApp Anda.'
      );
      return;
    }

    if (cleanPhone.length < 9) {
      onShowToast(
        'Nomor Telepon Tidak Valid',
        'Mohon masukkan nomor telepon/WhatsApp aktif yang benar (minimal 9 digit).'
      );
      return;
    }

    if (!cleanPass || cleanPass.length < 6) {
      onShowToast(
        'Kata Sandi Wajib Diisi',
        'Mohon buat kata sandi minimal 6 karakter.'
      );
      return;
    }

    if (cleanPass !== cleanConfirm) {
      onShowToast(
        'Konfirmasi Sandi Berbeda',
        'Kata sandi dan ulangi kata sandi harus sama persis.'
      );
      return;
    }

    if (!generatedOtp || otpTargetPhone !== cleanPhone) {
      onShowToast(
        'Kirim Kode OTP Dahulu 📲',
        `Silakan klik tombol "Kirim Kode OTP" terlebih dahulu untuk memverifikasi nomor WhatsApp ${cleanPhone}.`
      );
      return;
    }

    if (!cleanOtp || cleanOtp !== generatedOtp) {
      onShowToast(
        'Kode OTP Tidak Sesuai ❌',
        'Kode verifikasi OTP 6 digit yang Anda masukkan belum sesuai. Silakan periksa pesan WhatsApp Anda.'
      );
      return;
    }

    if (cleanPhone === '087765573476' || cleanPhone === '081585921993') {
      onShowToast(
        'Nomor Khusus Admin',
        'Nomor ini adalah nomor khusus Admin. Silakan masuk melalui tab Login.'
      );
      setAuthMode('login');
      return;
    }

    const usersList = getStoredCustomers();
    let already = usersList.find((u) => normalizePhone(u.phone) === cleanPhone);
    if (!already) {
      const cloudExisting = await fetchCustomerFromCloud(cleanPhone);
      if (cloudExisting) {
        already = cloudExisting;
      }
    }

    if (already) {
      onShowToast(
        'Nomor Sudah Terdaftar',
        `Nomor ${cleanPhone} sudah terdaftar atas nama ${already.name}. Silakan masuk melalui tab Masuk (Login) dengan Kata Sandi dan Kode OTP Anda.`
      );
      setAuthMode('login');
      setLoginPhone(cleanPhone);
      return;
    }

    // Pendaftar baru dapat +20 Poin bonus & langsung disimpan ke Cloud Global + sesi 3 hari
    const newCustomer: User = {
      name: cleanName,
      phone: cleanPhone,
      pass: cleanPass,
      points: 20,
      role: 'customer',
    };

    const updatedList = [...usersList, newCustomer];
    saveCustomersPersistently(updatedList);
    await syncCustomerToCloud(newCustomer);

    saveActiveSession(newCustomer, false, true);
    setGeneratedOtp('');
    setOtpInput('');
    onRegisterSuccess(newCustomer);
  };

  const handleForgotPassword = () => {
    onShowToast(
      'Bantuan Reset Kata Sandi',
      'Jika Anda lupa kata sandi akun member Griya Ayu, silakan hubungi Admin Rismawati melalui WhatsApp untuk bantuan reset kata sandi.',
      'https://wa.me/6287765573476?text=Halo%20Admin%20Griya%20Ayu%2C%20saya%20ingin%20bantuan%20reset%20kata%20sandi%20akun%20member%20saya.'
    );
  };

  const isAdminPhoneInput =
    normalizePhone(loginPhone) === '087765573476' ||
    normalizePhone(loginPhone) === '081585921993';

  if (showLanding) {
    return (
      <div className="flex-1 flex flex-col justify-between relative overflow-hidden bg-[#F5EFE6] text-stone-900 min-h-screen select-none animate-page-enter">
        {/* Soft botanical top-left foliage vignette & warm sunlight glow (seperti referensi) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-12 -left-12 w-56 h-56 rounded-full bg-[#1D5236]/22 blur-3xl z-10"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-10 right-0 w-64 h-64 rounded-full bg-[#FAF6EE]/80 blur-2xl z-10"
        />

        {/* Hero Background Photo di bagian tengah-bawah, menyatu lembut ke krem atas */}
        <div className="absolute inset-x-0 bottom-16 top-[28%] z-0 overflow-hidden">
          <img
            src="/assets/landing-hero.jpg"
            alt="Griya Ayu Sport Massage & Spa"
            width={900}
            height={600}
            fetchPriority="high"
            className="w-full h-full object-cover object-center scale-[1.03] brightness-[0.98] contrast-[0.98] saturate-[0.92]"
          />
          {/* Masking gradien krem lembut di bagian atas foto agar menyatu alami */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#F5EFE6] via-[#F5EFE6]/80 to-transparent"
          />
          {/* Sedikit vignette hangat di bagian bawah menuju gelombang hijau */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-[#15803d]/75 via-[#15803d]/20 to-transparent"
          />
        </div>

        {/* Bagian Atas: Ikon Daun Botani + Nama Brand Serif + Tagline */}
        <div className="relative z-20 pt-14 pb-6 px-6 flex flex-col items-center text-center">
          {/* Ikon Dua Daun Botani (Satu Outline, Satu Solid Forest Green) */}
          <svg
            viewBox="0 0 64 64"
            className="w-14 h-14 mb-2.5 drop-shadow-xs"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
            aria-hidden="true"
          >
            {/* Daun Kiri Atas (Outline) */}
            <path
              d="M27 33C17 29 14 18 19 8C29 11 33 21 29 31"
              stroke="#15803d"
              strokeWidth="2.1"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M19.5 9C23 17 25.5 24 27.5 32"
              stroke="#15803d"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
            {/* Daun Kanan Bawah (Solid Forest Green) */}
            <path
              d="M27 36C31 24 43 18 54 22C51 34 39 40 27 36Z"
              fill="#15803d"
            />
            <path
              d="M22 40C29 34 38 29 48 25"
              stroke="#F5EFE6"
              strokeWidth="1.5"
              strokeLinecap="round"
              opacity="0.7"
            />
            <path
              d="M21 41L27 36"
              stroke="#15803d"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
          </svg>

          <h1 className="font-editorial text-[42px] leading-none font-semibold text-stone-900 tracking-tight">
            Griya Ayu
          </h1>
          <p className="text-[13px] font-medium text-[#3B4932] tracking-wide mt-1.5">
            Sport Massage &amp; Spa
          </p>
          <p className="text-[11.5px] font-medium text-[#2E3A25] tracking-wide mt-4">
            Relax &bull; Rejuvenate &bull; Feel Amazing
          </p>
        </div>

        {/* Bagian Bawah: Gelombang Organik Hijau Hutan + Tombol Mulai */}
        <div className="relative z-20 mt-auto">
          {/* Gelombang Organik SVG */}
          <svg
            viewBox="0 0 400 72"
            preserveAspectRatio="none"
            className="w-full h-16 block -mb-px"
            aria-hidden="true"
          >
            <path
              d="M0,26 C85,-6 170,12 245,36 C310,56 360,52 400,32 L400,72 L0,72 Z"
              fill="#15803d"
            />
          </svg>

          <div className="bg-[#15803d] px-6 pt-2 pb-10 flex flex-col items-center gap-3">
            <button
              type="button"
              onClick={() => {
                setAuthMode('login');
                setShowLanding(false);
              }}
              className="tactile-btn px-9 py-3.5 rounded-full bg-[#166534] hover:bg-[#091E13] text-[#FAF7F2] border border-[#276745]/70 shadow-[0_8px_24px_rgba(0,0,0,0.28)] text-sm font-semibold tracking-wide flex items-center gap-2.5 cursor-pointer"
            >
              <span>Mulai Sekarang</span>
              <span aria-hidden="true" className="text-base leading-none">
                &rarr;
              </span>
            </button>

            <div className="flex items-center gap-3 text-[11px] text-[#E4EAD9]/85 font-medium">
              <button
                type="button"
                onClick={() => {
                  setAuthMode('login');
                  setShowLanding(false);
                }}
                className="hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Masuk Akun
              </button>
              <span className="opacity-40">&bull;</span>
              <button
                type="button"
                onClick={() => {
                  setAuthMode('register');
                  setShowLanding(false);
                }}
                className="hover:text-white underline underline-offset-2 cursor-pointer"
              >
                Daftar Member (+20 Poin)
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 flex flex-col min-h-screen bg-[#15803d] text-[#18221C] animate-page-enter">
      {/* Header Atas Melengkung dengan Garis Konsentris Halus (seperti referensi) */}
      <div className="relative h-36 bg-[#15803d] overflow-hidden px-5 pt-5 pb-10 flex flex-col justify-between text-[#FAF7F2] shrink-0">
        {/* Pola Garis Lengkung Konsentris Halus */}
        <svg
          viewBox="0 0 400 160"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
          aria-hidden="true"
        >
          <circle cx="320" cy="-20" r="110" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1.2" />
          <circle cx="320" cy="-20" r="145" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="1.2" />
          <circle cx="320" cy="-20" r="180" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1.2" />
          <circle cx="320" cy="-20" r="215" fill="none" stroke="rgba(255,255,255,0.05)" strokeWidth="1.2" />
          <circle cx="320" cy="-20" r="250" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="1.2" />
          <circle cx="320" cy="-20" r="285" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="1.2" />
        </svg>

        <div className="relative z-10 flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowLanding(true)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#FAF7F2]/90 hover:text-white transition cursor-pointer"
          >
            <i className="fa-solid fa-chevron-left text-[10px]"></i>
            <span>Kembali</span>
          </button>

          <span className="font-editorial text-sm font-semibold tracking-wide text-[#FAF7F2]/90">
            Griya Ayu
          </span>
        </div>
      </div>

      {/* Sheet Putih Krem Membulat di Atas */}
      <div className="relative z-10 -mt-7 flex-1 bg-[#FAF7F2] rounded-t-[32px] px-6 pt-8 pb-10 flex flex-col shadow-[0_-8px_30px_rgba(0,0,0,0.12)]">
        {/* Judul & Subjudul Tengah */}
        <div className="text-center mb-6">
          <h1 className="text-[24px] font-bold text-stone-900 tracking-tight leading-snug">
            {authMode === 'login' ? 'Selamat Datang' : 'Buat Akun Member'}
          </h1>
          <p className="text-xs text-[#647068] mt-1.5 leading-relaxed max-w-[260px] mx-auto">
            {authMode === 'login'
              ? 'Masuk dengan nomor WhatsApp & kata sandi Anda.'
              : 'Daftar member baru sekarang dan langsung dapatkan Bonus +20 Poin.'}
          </p>
        </div>

        {/* Form Masuk (Login - Tanpa OTP) */}
        {authMode === 'login' ? (
          <form onSubmit={handleLogin} className="space-y-3.5 animate-page-enter flex-1 flex flex-col">
            {/* Input Nomor Telepon */}
            <div>
              <input
                id="loginPhoneInput"
                type="tel"
                value={loginPhone}
                onChange={(e) => setLoginPhone(e.target.value)}
                placeholder="Nomor WhatsApp (08xxx)"
                aria-label="Nomor Telepon atau WhatsApp"
                className="w-full px-4 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
              />
            </div>

            {/* Input Kata Sandi */}
            <div className="relative">
              <input
                id="loginPassInput"
                type={showLoginPassword ? 'text' : 'password'}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder={
                  isAdminPhoneInput ? 'Kata sandi Admin' : 'Kata sandi akun'
                }
                aria-label="Kata Sandi"
                className="w-full pl-4 pr-11 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
              />
              <button
                type="button"
                onClick={() => setShowLoginPassword(!showLoginPassword)}
                aria-label={showLoginPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                className="absolute inset-y-0 right-0 pr-4 flex items-center text-[#8C968F] hover:text-stone-900 cursor-pointer"
              >
                <i
                  className={`fa-regular ${
                    showLoginPassword ? 'fa-eye-slash text-stone-900' : 'fa-eye'
                  } text-sm`}
                ></i>
              </button>
            </div>

            {/* Lupa Kata Sandi */}
            <div className="flex justify-end pt-0.5">
              <button
                type="button"
                onClick={handleForgotPassword}
                className="text-xs font-semibold text-stone-900 hover:underline cursor-pointer"
              >
                Lupa kata sandi?
              </button>
            </div>

            {/* Tombol Masuk Pill */}
            <button
              type="submit"
              className="tactile-btn w-full bg-[#15803d] hover:bg-[#166534] text-[#FAF7F2] font-semibold py-3.5 rounded-full shadow-[0_8px_20px_rgba(18,55,36,0.22)] text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer mt-1"
            >
              <span>Masuk</span>
            </button>

            {/* Divider & Masuk dengan Google */}
            <div className="flex items-center gap-3 pt-2">
              <div className="h-px flex-1 bg-[#E5DFD3]" />
              <span className="text-[11px] text-[#7A847D] font-medium">atau masuk dengan</span>
              <div className="h-px flex-1 bg-[#E5DFD3]" />
            </div>

            <button
              type="button"
              disabled={isGoogleLoading}
              onClick={handleGoogleLogin}
              className="tactile-btn w-full bg-white hover:bg-[#F5F2EB] text-[#18221C] border border-[#DDD8CE] font-semibold py-3 rounded-full shadow-xs text-[13px] flex items-center justify-center gap-2.5 transition cursor-pointer disabled:opacity-60"
            >
              {isGoogleLoading ? (
                <>
                  <i className="fa-solid fa-spinner animate-spin text-sm text-stone-900"></i>
                  <span>Menghubungkan Google...</span>
                </>
              ) : (
                <>
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Lanjutkan dengan Google</span>
                </>
              )}
            </button>

            <p className="text-xs text-center text-[#647068] pt-5 mt-auto">
              Belum punya akun member?{' '}
              <button
                type="button"
                onClick={() => setAuthMode('register')}
                className="font-bold text-stone-900 hover:underline cursor-pointer"
              >
                Daftar Baru
              </button>
            </p>
          </form>
        ) : (
          /* Form Daftar Akun Baru (Struktur & Field Tetap Sama, Tampilan Bersih) */
          <form onSubmit={handleRegister} className="space-y-3 animate-page-enter flex-1 flex flex-col">
            {/* Nama Lengkap */}
            <div>
              <input
                id="regNameInput"
                type="text"
                value={regName}
                onChange={(e) => setRegName(e.target.value)}
                placeholder="Nama lengkap"
                aria-label="Nama Lengkap Pelanggan"
                className="w-full px-4 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
              />
            </div>

            {/* Nomor WhatsApp + Tombol Kirim Kode OTP */}
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <input
                  id="regPhoneInput"
                  type="tel"
                  value={regPhone}
                  onChange={(e) => setRegPhone(e.target.value)}
                  placeholder="Nomor WhatsApp (08xxx)"
                  aria-label="Nomor Telepon atau WhatsApp Aktif"
                  className="w-full px-4 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
                />
              </div>
              <button
                type="button"
                disabled={isSendingOtp || otpCooldown > 0}
                onClick={() => handleSendOtpCode(regPhone)}
                className={`tactile-btn px-3.5 py-3 rounded-2xl text-xs font-semibold whitespace-nowrap flex items-center justify-center gap-1.5 transition shrink-0 cursor-pointer ${
                  isSendingOtp || otpCooldown > 0
                    ? 'bg-stone-200 text-stone-500 cursor-not-allowed'
                    : 'bg-[#f0fdf4] hover:bg-[#dcfce7] text-stone-900 border border-[#bbf7d0]'
                }`}
              >
                {isSendingOtp ? (
                  <>
                    <i className="fa-solid fa-spinner animate-spin text-xs"></i>
                    <span>Kirim...</span>
                  </>
                ) : otpCooldown > 0 ? (
                  <span>Ulang ({otpCooldown}d)</span>
                ) : (
                  <>
                    <i className="fa-brands fa-whatsapp text-sm text-stone-900"></i>
                    <span>Kirim OTP</span>
                  </>
                )}
              </button>
            </div>

            {/* Input Kode OTP untuk Daftar Baru */}
            <div className="relative">
              <input
                id="regOtpInput"
                type="text"
                inputMode="numeric"
                maxLength={6}
                value={otpInput}
                onChange={(e) => setOtpInput(e.target.value.replace(/[^0-9]/g, '').slice(0, 6))}
                placeholder="Kode OTP 6 digit dari WhatsApp"
                aria-label="Kode Verifikasi OTP 6 Digit"
                className="w-full px-4 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
              />
              {generatedOtp && otpTargetPhone === normalizePhone(regPhone) && (
                <span className="absolute inset-y-0 right-3 flex items-center text-[10px] font-semibold text-stone-900">
                  ✓ Terkirim
                </span>
              )}
            </div>

            {/* Buat Kata Sandi */}
            <div className="relative">
              <input
                id="regPassInput"
                type={showRegPassword ? 'text' : 'password'}
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                placeholder="Buat kata sandi (min. 6 karakter)"
                aria-label="Buat Kata Sandi"
                className="w-full pl-4 pr-11 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
              />
              <button
                type="button"
                onClick={() => setShowRegPassword(!showRegPassword)}
                aria-label="Lihat sandi"
                className="absolute inset-y-0 right-0 pr-4 flex items-center text-[#8C968F] hover:text-stone-900 cursor-pointer"
              >
                <i
                  className={`fa-regular ${
                    showRegPassword ? 'fa-eye-slash text-stone-900' : 'fa-eye'
                  } text-sm`}
                ></i>
              </button>
            </div>

            {/* Ulangi Kata Sandi */}
            <div className="relative">
              <input
                id="regConfirmInput"
                type={showRegConfirmPassword ? 'text' : 'password'}
                value={regConfirmPassword}
                onChange={(e) => setRegConfirmPassword(e.target.value)}
                placeholder="Ulangi kata sandi"
                aria-label="Ulangi Kata Sandi"
                className="w-full pl-4 pr-11 py-3 bg-white border border-[#DDD8CE] rounded-2xl text-[13px] font-medium text-[#18221C] placeholder:text-[#9CA39E] focus:outline-none focus:border-[#15803d] focus:ring-1 focus:ring-[#15803d] transition"
              />
              <button
                type="button"
                onClick={() => setShowRegConfirmPassword(!showRegConfirmPassword)}
                aria-label="Lihat konfirmasi sandi"
                className="absolute inset-y-0 right-0 pr-4 flex items-center text-[#8C968F] hover:text-stone-900 cursor-pointer"
              >
                <i
                  className={`fa-regular ${
                    showRegConfirmPassword ? 'fa-eye-slash text-stone-900' : 'fa-eye'
                  } text-sm`}
                ></i>
              </button>
            </div>

            <button
              type="submit"
              className="tactile-btn w-full bg-[#15803d] hover:bg-[#166534] text-[#FAF7F2] font-semibold py-3.5 rounded-full shadow-[0_8px_20px_rgba(18,55,36,0.22)] text-sm tracking-wide flex items-center justify-center gap-2 cursor-pointer mt-2"
            >
              <span>Daftar &amp; Klaim +20 Poin</span>
            </button>

            <div className="flex items-center gap-3 pt-1">
              <div className="h-px flex-1 bg-[#E5DFD3]" />
              <span className="text-[11px] text-[#7A847D] font-medium">atau daftar dengan</span>
              <div className="h-px flex-1 bg-[#E5DFD3]" />
            </div>

            <button
              type="button"
              disabled={isGoogleLoading}
              onClick={handleGoogleLogin}
              className="tactile-btn w-full bg-white hover:bg-[#F5F2EB] text-[#18221C] border border-[#DDD8CE] font-semibold py-3 rounded-full shadow-xs text-[13px] flex items-center justify-center gap-2.5 transition cursor-pointer disabled:opacity-60"
            >
              {isGoogleLoading ? (
                <>
                  <i className="fa-solid fa-spinner animate-spin text-sm text-stone-900"></i>
                  <span>Menghubungkan Google...</span>
                </>
              ) : (
                <>
                  <svg viewBox="0 0 24 24" className="w-4 h-4 shrink-0" aria-hidden="true">
                    <path
                      fill="#4285F4"
                      d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                    />
                    <path
                      fill="#34A853"
                      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                    />
                    <path
                      fill="#FBBC05"
                      d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                    />
                    <path
                      fill="#EA4335"
                      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                    />
                  </svg>
                  <span>Lanjutkan dengan Google</span>
                </>
              )}
            </button>

            <p className="text-xs text-center text-[#647068] pt-4 mt-auto">
              Sudah punya akun member?{' '}
              <button
                type="button"
                onClick={() => setAuthMode('login')}
                className="font-bold text-stone-900 hover:underline cursor-pointer"
              >
                Masuk
              </button>
            </p>
          </form>
        )}
      </div>
    </div>
  );
};
