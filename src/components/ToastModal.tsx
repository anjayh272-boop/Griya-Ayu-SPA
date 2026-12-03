import React from 'react';

interface ToastModalProps {
  isOpen: boolean;
  title: string;
  message: string;
  waUrl?: string | null;
  onClose: () => void;
}

export const ToastModal: React.FC<ToastModalProps> = ({ isOpen, title, message, waUrl, onClose }) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-fade">
      <div className="bg-white border border-[#E2E8E4] rounded-3xl max-w-sm w-full p-5 shadow-2xl text-center space-y-3.5 animate-modal-pop">
        <div className="w-12 h-12 rounded-2xl bg-[#f0fdf4] text-stone-900 flex items-center justify-center mx-auto text-xl border border-[#bbf7d0]">
          <i className="fa-solid fa-check"></i>
        </div>

        <h3 className="font-bold text-base text-stone-900">{title}</h3>
        <p className="text-xs text-[#526059] leading-relaxed whitespace-pre-line text-left bg-[#F4F7F5] p-3.5 rounded-2xl border border-[#E2E8E4]">
          {message}
        </p>

        {waUrl && (
          <div className="pt-1">
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="tactile-btn flex items-center justify-center gap-2 w-full bg-[#166534] hover:bg-[#15803d] text-white font-semibold py-3 rounded-full text-xs shadow-sm transition"
            >
              <i className="fa-brands fa-whatsapp text-base"></i> Hubungi WA Admin Griya Ayu
            </a>
          </div>
        )}

        <button
          onClick={onClose}
          className="tactile-btn w-full bg-[#15803d] hover:bg-[#166534] text-white font-semibold py-3 rounded-full text-xs tracking-wide shadow-sm cursor-pointer"
        >
          Mengerti &amp; Tutup
        </button>
      </div>
    </div>
  );
};
