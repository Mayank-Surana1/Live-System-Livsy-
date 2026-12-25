import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Download } from 'lucide-react';

interface QrCodeBoxProps {
  value: string;
  size?: number;
  label?: string;
  showDownload?: boolean;
  dark?: boolean;
}

export function QrCodeBox({
  value,
  size = 200,
  label,
  showDownload = true,
  dark = false,
}: QrCodeBoxProps) {
  const [svgMarkup, setSvgMarkup] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toString(value, {
      type: 'svg',
      width: size,
      margin: 2,
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    })
      .then((svg) => {
        if (active) setSvgMarkup(svg);
      })
      .catch((err) => console.error('QR generation failed:', err));
    return () => {
      active = false;
    };
  }, [value, size]);

  const handleDownload = async () => {
    try {
      const dataUrl = await QRCode.toDataURL(value, {
        width: 512,
        margin: 2,
        color: { dark: '#0F172A', light: '#FFFFFF' },
      });
      const link = document.createElement('a');
      link.href = dataUrl;
      link.download = `livsy-qr-${label || 'session'}.png`;
      link.click();
    } catch (err) {
      console.error('QR download failed:', err);
    }
  };

  return (
    <div className="inline-flex flex-col items-center gap-3">
      <div
        className={`p-3 bg-[#FFFEFB] rounded-xl border ${
          dark ? 'border-stone-700' : 'border-[#E2DDD3]'
        }`}
        style={{ width: size + 24, height: size + 24 }}
      >
        {svgMarkup ? (
          <img
            src={`data:image/svg+xml;utf8,${encodeURIComponent(svgMarkup)}`}
            alt={label ? `QR code for ${label}` : 'Session QR code'}
            className="w-full h-full block"
          />
        ) : (
          <div className="w-full h-full bg-[#EFEBE2] animate-pulse rounded" />
        )}
      </div>
      {showDownload && (
        <button
          type="button"
          onClick={handleDownload}
          className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
            dark
              ? 'border-stone-700 text-stone-200 hover:bg-stone-800'
              : 'border-[#E2DDD3] text-stone-700 hover:bg-[#F6F3ED]'
          }`}
        >
          <Download className="w-3.5 h-3.5" />
          Download QR PNG
        </button>
      )}
    </div>
  );
}
