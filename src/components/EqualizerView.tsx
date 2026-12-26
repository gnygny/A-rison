import React, { useEffect, useRef } from 'react';
import type { DspEffectsConfig, EqBand, EqPreset } from '../types/audio';
import { computeEqCurveDb } from '../utils/audioLogic';
import { SwFader, SwFrame, SwKey, SwKnob, SwToggle } from './InstrumentKit';
import { KubaiIcons } from './KubaiIcons';

interface EqualizerViewProps {
  bands: EqBand[];
  presets: EqPreset[];
  activePresetId: string;
  preamp: number;
  stereoWidth: number;
  subHarmonic: number;
  limiterDb: number;
  qFactor: number;
  bypass: boolean;
  dspEffects: DspEffectsConfig;
  getFrequencyData: (buf: Uint8Array<ArrayBuffer>) => void;
  onUpdateBandGain: (bandId: string, gain: number) => void;
  onApplyPreset: (preset: EqPreset) => void;
  onResetFlat: () => void;
  onPreampChange: (v: number) => void;
  onStereoWidthChange: (v: number) => void;
  onSubHarmonicChange: (v: number) => void;
  onLimiterChange: (v: number) => void;
  onQFactorChange: (v: number) => void;
  onToggleBypass: (v: boolean) => void;
  onDspEffectsChange: (next: DspEffectsConfig) => void;
}

export const EqualizerView: React.FC<EqualizerViewProps> = ({
  bands,
  presets,
  activePresetId,
  preamp,
  stereoWidth,
  subHarmonic,
  limiterDb,
  qFactor,
  bypass,
  dspEffects,
  getFrequencyData,
  onUpdateBandGain,
  onApplyPreset,
  onResetFlat,
  onPreampChange,
  onStereoWidthChange,
  onSubHarmonicChange,
  onLimiterChange,
  onQFactorChange,
  onToggleBypass,
  onDspEffectsChange,
}) => {
  const curveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const eqStateRef = useRef({ bands, preamp, bypass });
  eqStateRef.current = { bands, preamp, bypass };

  useEffect(() => {
    const canvas = curveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const fft = new Uint8Array(new ArrayBuffer(128));
    let rafId = 0;

    const draw = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(200, Math.floor(rect.width));
      const h = Math.max(120, Math.floor(rect.height));

      if (canvas.width !== Math.floor(w * dpr) || canvas.height !== Math.floor(h * dpr)) {
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
      }

      const cs = getComputedStyle(document.documentElement);
      const signalColor = cs.getPropertyValue('--signal').trim() || '#F26419';
      const signalRgb = cs.getPropertyValue('--signal-rgb').trim() || '242, 100, 25';
      const inkColor = cs.getPropertyValue('--ink').trim() || '#ECEAE4';
      const mutedColor = cs.getPropertyValue('--ink-muted').trim() || '#8E96A4';
      const wellColor = cs.getPropertyValue('--well-bg').trim() || '#080A0D';

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);

      // dB horizontal grid (+12, +6, 0, -6, -12)
      const dbLines = [12, 6, 0, -6, -12];
      ctx.font = '10px "IBM Plex Mono", monospace';
      for (const db of dbLines) {
        const y = Math.round(((12 - db) / 24) * (h - 24) + 12) + 0.5;
        ctx.strokeStyle = db === 0 ? 'rgba(142, 150, 164, 0.4)' : 'rgba(128, 136, 152, 0.22)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(w, y);
        ctx.stroke();

        ctx.fillStyle = mutedColor;
        ctx.fillText(db > 0 ? `+${db}` : `${db}`, 6, y - 3);
      }

      // Live FFT subtle backdrop
      getFrequencyData(fft);
      ctx.beginPath();
      ctx.moveTo(0, h);
      for (let x = 0; x <= w; x += 4) {
        const norm = x / w;
        const bin = Math.min(63, Math.floor(Math.pow(norm, 1.8) * 63));
        const val = fft[bin] / 255;
        const y = h - val * (h * 0.72) - 4;
        ctx.lineTo(x, y);
      }
      ctx.lineTo(w, h);
      ctx.closePath();
      ctx.fillStyle = `rgba(${signalRgb}, 0.14)`;
      ctx.fill();

      // Exact mathematical 10-band parametric EQ magnitude curve
      const { bands: curBands, preamp: curPre, bypass: curBypass } = eqStateRef.current;
      const minLog = Math.log2(20);
      const maxLog = Math.log2(20000);

      ctx.beginPath();
      for (let x = 0; x <= w; x += 2) {
        const freq = Math.pow(2, minLog + (x / w) * (maxLog - minLog));
        const db = computeEqCurveDb(freq, curBands, curPre, curBypass);
        const clampedDb = Math.max(-14, Math.min(14, db));
        const y = ((12 - clampedDb) / 24) * (h - 24) + 12;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.strokeStyle = curBypass ? mutedColor : signalColor;
      ctx.lineWidth = 2;
      ctx.stroke();

      // Band anchor nodes
      for (const b of curBands) {
        const x = ((Math.log2(b.frequency) - minLog) / (maxLog - minLog)) * w;
        const db = computeEqCurveDb(b.frequency, curBands, curPre, curBypass);
        const y = ((12 - Math.max(-14, Math.min(14, db))) / 24) * (h - 24) + 12;
        ctx.fillStyle = wellColor;
        ctx.strokeStyle = curBypass ? mutedColor : inkColor;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, [getFrequencyData]);

  // Direct pointer editing on the frequency response canvas
  const handleCurvePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (bypass) return;
    if (e.buttons !== 1 && e.type === 'pointermove') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const xNorm = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const yNorm = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));

    const minLog = Math.log2(20);
    const maxLog = Math.log2(20000);
    const targetFreq = Math.pow(2, minLog + xNorm * (maxLog - minLog));

    let nearest = bands[0];
    let minDiff = Number.POSITIVE_INFINITY;
    for (const b of bands) {
      const diff = Math.abs(Math.log2(b.frequency) - Math.log2(targetFreq));
      if (diff < minDiff) {
        minDiff = diff;
        nearest = b;
      }
    }
    const rawGain = 12 - yNorm * 24;
    const snapped = Math.max(-12, Math.min(12, Math.round(rawGain * 2) / 2));
    onUpdateBandGain(nearest.id, snapped);
  };

  const activeFxCount = [
    dspEffects.chorusEnabled,
    dspEffects.echoEnabled,
    dspEffects.flangerEnabled,
    dspEffects.dolbyAtmosEnabled,
  ].filter(Boolean).length;

  return (
    <div className="flex h-full min-h-0 flex-col gap-3 overflow-y-auto p-3 sm:p-5">
      {/* Top Toolbar & Presets */}
      <SwFrame
        label="10-BAND PARAMETRIC EQUALIZER & MASTERING DSP"
        rightSlot={
          <div className="flex items-center gap-2">
            <SwToggle label="Bypass" checked={bypass} onChange={onToggleBypass} />
            <SwKey size="sm" onClick={onResetFlat} aria-label="Reset equalizer to flat">
              <KubaiIcons.Refresh size={15} />
              <span>Flat</span>
            </SwKey>
          </div>
        }
        className="p-3"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((preset) => (
            <SwKey
              key={preset.id}
              size="sm"
              active={activePresetId === preset.id && !bypass}
              led
              onClick={() => onApplyPreset(preset)}
            >
              {preset.name}
            </SwKey>
          ))}
        </div>
      </SwFrame>

      {/* Live Response Curve & FFT Canvas */}
      <SwFrame label="FREQUENCY RESPONSE · 20 HZ — 20 KHZ (DRAG TO SHAPE)" recessed className="p-2.5">
        <canvas
          ref={curveCanvasRef}
          data-testid="eq-curve-canvas"
          onPointerDown={handleCurvePointer}
          onPointerMove={handleCurvePointer}
          aria-label="Interactive parametric equalizer response curve"
          className="block h-32 sm:h-40 w-full touch-none cursor-crosshair"
        />
      </SwFrame>

      {/* 10-Band Fader Bank + Rotary Mastering Encoders */}
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-[1fr_290px]">
        <SwFrame label="GRAPHIC / PARAMETRIC FADER BANK (±12 DB)" className="p-3.5 overflow-x-auto">
          <div className="flex min-w-[540px] items-end justify-between gap-2 px-1">
            {bands.map((band) => (
              <SwFader
                key={band.id}
                label={band.label}
                value={band.gain}
                min={-12}
                max={12}
                step={0.5}
                height={152}
                disabled={bypass}
                onChange={(val) => onUpdateBandGain(band.id, val)}
              />
            ))}
          </div>
        </SwFrame>

        <SwFrame label="MASTERING STAGE" className="p-4">
          <div className="grid grid-cols-3 sm:grid-cols-5 xl:grid-cols-2 gap-4 place-items-center">
            <SwKnob
              label="Preamp"
              value={preamp}
              min={-12}
              max={12}
              step={0.5}
              unit="dB"
              disabled={bypass}
              formatValue={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)}`}
              onChange={onPreampChange}
            />
            <SwKnob
              label="Q-Factor"
              value={qFactor}
              min={0.5}
              max={4}
              step={0.1}
              disabled={bypass}
              formatValue={(v) => v.toFixed(1)}
              onChange={onQFactorChange}
            />
            <SwKnob
              label="Width"
              value={stereoWidth}
              min={0}
              max={200}
              step={5}
              unit="%"
              disabled={bypass}
              onChange={onStereoWidthChange}
            />
            <SwKnob
              label="Sub Warmth"
              value={subHarmonic}
              min={0}
              max={100}
              step={5}
              unit="%"
              disabled={bypass}
              onChange={onSubHarmonicChange}
            />
            <SwKnob
              label="Limiter"
              value={limiterDb}
              min={-24}
              max={0}
              step={0.5}
              unit="dB"
              disabled={bypass}
              formatValue={(v) => `${v.toFixed(1)}`}
              onChange={onLimiterChange}
            />
          </div>
        </SwFrame>
      </div>

      {/* Optional Modulation & Spatial DSP Effects Rack: Chorus, Echo, Flanger, Dolby Atmos */}
      <SwFrame
        label="OPTIONAL DSP EFFECTS · CHORUS / ECHO / FLANGER / DOLBY ATMOS"
        rightSlot={
          <span className="font-mono-tabular text-[11px] text-[var(--ink-muted)]">
            {bypass ? 'BYPASSED' : `${activeFxCount} ACTIVE`}
          </span>
        }
        className="p-3.5"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {/* Chorus Module */}
          <div className="flex flex-col justify-between gap-3 border border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.55)] p-3">
            <div className="flex items-center justify-between gap-2">
              <SwToggle
                label="Chorus"
                checked={dspEffects.chorusEnabled}
                onChange={(chorusEnabled) =>
                  onDspEffectsChange({ ...dspEffects, chorusEnabled })
                }
              />
              <span className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">LFO 22MS</span>
            </div>
            <div className="flex items-center justify-center py-1">
              <SwKnob
                label="Depth"
                value={dspEffects.chorusDepth}
                min={0}
                max={100}
                step={5}
                unit="%"
                size={50}
                disabled={bypass || !dspEffects.chorusEnabled}
                onChange={(chorusDepth) => onDspEffectsChange({ ...dspEffects, chorusDepth })}
              />
            </div>
          </div>

          {/* Echo Module */}
          <div className="flex flex-col justify-between gap-3 border border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.55)] p-3">
            <div className="flex items-center justify-between gap-2">
              <SwToggle
                label="Echo"
                checked={dspEffects.echoEnabled}
                onChange={(echoEnabled) => onDspEffectsChange({ ...dspEffects, echoEnabled })}
              />
              <span className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">TAPE DLY</span>
            </div>
            <div className="flex items-center justify-around py-1">
              <SwKnob
                label="Mix"
                value={dspEffects.echoMix}
                min={0}
                max={100}
                step={5}
                unit="%"
                size={48}
                disabled={bypass || !dspEffects.echoEnabled}
                onChange={(echoMix) => onDspEffectsChange({ ...dspEffects, echoMix })}
              />
              <SwKnob
                label="Delay"
                value={dspEffects.echoTimeMs}
                min={80}
                max={650}
                step={10}
                unit="ms"
                size={48}
                disabled={bypass || !dspEffects.echoEnabled}
                onChange={(echoTimeMs) => onDspEffectsChange({ ...dspEffects, echoTimeMs })}
              />
            </div>
          </div>

          {/* Flanger Module */}
          <div className="flex flex-col justify-between gap-3 border border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.55)] p-3">
            <div className="flex items-center justify-between gap-2">
              <SwToggle
                label="Flanger"
                checked={dspEffects.flangerEnabled}
                onChange={(flangerEnabled) =>
                  onDspEffectsChange({ ...dspEffects, flangerEnabled })
                }
              />
              <span className="font-mono-tabular text-[10px] text-[var(--ink-muted)]">COMB 4MS</span>
            </div>
            <div className="flex items-center justify-center py-1">
              <SwKnob
                label="Sweep"
                value={dspEffects.flangerDepth}
                min={0}
                max={100}
                step={5}
                unit="%"
                size={50}
                disabled={bypass || !dspEffects.flangerEnabled}
                onChange={(flangerDepth) => onDspEffectsChange({ ...dspEffects, flangerDepth })}
              />
            </div>
          </div>

          {/* Dolby Atmos Spatial Virtualizer Module */}
          <div className="flex flex-col justify-between gap-3 border border-[var(--hairline)] bg-[rgba(var(--well-rgb),0.55)] p-3">
            <div className="flex items-center justify-between gap-2">
              <SwToggle
                label="Dolby Atmos"
                checked={dspEffects.dolbyAtmosEnabled}
                onChange={(dolbyAtmosEnabled) =>
                  onDspEffectsChange({ ...dspEffects, dolbyAtmosEnabled })
                }
              />
              <KubaiIcons.Spatial
                size={16}
                className={
                  dspEffects.dolbyAtmosEnabled && !bypass
                    ? 'text-[var(--signal)]'
                    : 'text-[var(--ink-muted)]'
                }
              />
            </div>
            <div className="flex items-center justify-center py-1">
              <SwKnob
                label="3D Height"
                value={dspEffects.dolbyAtmosDepth}
                min={0}
                max={100}
                step={5}
                unit="%"
                size={50}
                disabled={bypass || !dspEffects.dolbyAtmosEnabled}
                onChange={(dolbyAtmosDepth) =>
                  onDspEffectsChange({ ...dspEffects, dolbyAtmosDepth })
                }
              />
            </div>
          </div>
        </div>
      </SwFrame>
    </div>
  );
};
