import React from 'react';
import { SwFrame, SwKey } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface RustBuildModalProps {
  open: boolean;
  onClose: () => void;
}

const TARGETS = [
  {
    platform: 'Windows Portable',
    triple: 'x86_64-pc-windows-msvc',
    artifact: 'aerison-windows-x64-portable.zip (.exe static CRT)',
    notes: 'Zero-install standalone native Rust + GPUI executable',
  },
  {
    platform: 'Windows Installer',
    triple: 'x86_64-pc-windows-msvc',
    artifact: 'aerison-windows-x64-setup.msi',
    notes: 'WiX MSI bundle with file associations (.flac, .ogg, .mp3, .wav)',
  },
  {
    platform: 'macOS Universal',
    triple: 'aarch64 & x86_64-apple-darwin',
    artifact: 'Aerison-macOS-universal.dmg',
    notes: 'Metal-accelerated GPUI + CoreAudio CPAL backend',
  },
  {
    platform: 'Linux Desktop (PC)',
    triple: 'x86_64-unknown-linux-gnu',
    artifact: 'aerison-linux-x64.AppImage & .tar.gz',
    notes: 'Vulkan GPUI + ALSA/PipeWire low-latency DSP thread',
  },
  {
    platform: 'Android Native',
    triple: 'aarch64-linux-android',
    artifact: 'aerison-android-arm64.apk',
    notes: 'cargo-ndk + Oboe/AAudio native DSP engine, no Electron',
  },
];

export const RustBuildModal: React.FC<RustBuildModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Native Rust GPUI & GitHub Actions Build Matrix"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
    >
      <SwFrame
        label="NATIVE RUST GPUI · MULTI-PLATFORM GITHUB BUILD"
        rightSlot={
          <button
            type="button"
            aria-label="Close native build overview"
            onClick={onClose}
            className="p-1 text-[#8E96A4] hover:text-[#ECEAE4] cursor-pointer"
          >
            <KubaiIcons.Close size={18} />
          </button>
        }
        className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-[#12151B]"
      >
        <div className="space-y-4 p-4 sm:p-5">
          <div className="space-y-1">
            <h2 className="font-display text-lg font-semibold text-[#ECEAE4]">
              100% Native Rust Architecture (GPUI + CPU SIMD DSP)
            </h2>
            <p className="text-xs leading-relaxed text-[#A5ADBB]">
              The repository includes the native Rust workspace in{' '}
              <span className="font-mono-tabular text-[#ECEAE4]">rust-player/</span> (Symphonia
              FLAC/OGG/MP3/WAV decoder, CPAL real-time audio thread, Shoutcast/Icecast ICY client,
              10-band biquad EQ, Auto-DJ crossfader, GPUI frameless windowing) and the automated
              CI release workflow in{' '}
              <span className="font-mono-tabular text-[#ECEAE4]">
                .github/workflows/build-native-rust.yml
              </span>
              .
            </p>
          </div>

          <div className="overflow-x-auto border border-[#222731]">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-[#222731] bg-[#0C0F14] font-mono-tabular text-[11px] text-[#7D8594]">
                  <th className="py-2 px-3 font-medium">Target</th>
                  <th className="py-2 px-3 font-medium">Rust Triple</th>
                  <th className="py-2 px-3 font-medium">Output Artifact</th>
                </tr>
              </thead>
              <tbody>
                {TARGETS.map((t) => (
                  <tr key={t.platform} className="border-b border-[#1A1F28] text-xs">
                    <td className="py-2.5 px-3 font-medium text-[#ECEAE4]">
                      <div>{t.platform}</div>
                      <div className="text-[11px] font-normal text-[#8E96A4]">{t.notes}</div>
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular text-[11px] text-[#A5ADBB]">
                      {t.triple}
                    </td>
                    <td className="py-2.5 px-3 font-mono-tabular text-[11px] text-[#F26419]">
                      {t.artifact}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex justify-end">
            <SwKey variant="primary" size="sm" onClick={onClose}>
              Done
            </SwKey>
          </div>
        </div>
      </SwFrame>
    </div>
  );
};
