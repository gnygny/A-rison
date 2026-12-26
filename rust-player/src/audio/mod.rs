use anyhow::{Context, Result};
use biquad::{Biquad, Coefficients, DirectForm2Transposed, ToHertz, Type};
use std::fs::File;
use std::path::Path;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

pub const EQ_FREQUENCIES_HZ: [f32; 10] = [
    32.0, 64.0, 125.0, 250.0, 500.0, 1000.0, 2000.0, 4000.0, 8000.0, 16000.0,
];

#[derive(Debug, Clone)]
pub struct AutoDjConfig {
    pub enabled: bool,
    pub beat_sync: bool,
    pub crossfade_secs: f32,
}

impl Default for AutoDjConfig {
    fn default() -> Self {
        Self {
            enabled: true,
            beat_sync: true,
            crossfade_secs: 6.0,
        }
    }
}

/// 10-Band Stereo Parametric Equalizer running lock-free in the CPU DSP thread.
pub struct EqBank {
    pub bypass: bool,
    pub preamp_db: f32,
    filters_l: Vec<DirectForm2Transposed<f32>>,
    filters_r: Vec<DirectForm2Transposed<f32>>,
    sample_rate: f32,
}

impl EqBank {
    pub fn flat_10_band(sample_rate: f32) -> Self {
        let mut filters_l = Vec::with_capacity(10);
        let mut filters_r = Vec::with_capacity(10);
        for &freq in &EQ_FREQUENCIES_HZ {
            let coeff = Coefficients::<f32>::from_params(
                Type::PeakingEQ(0.0),
                sample_rate.hz(),
                freq.hz(),
                1.4,
            )
            .expect("valid biquad coefficients");
            filters_l.push(DirectForm2Transposed::<f32>::new(coeff));
            filters_r.push(DirectForm2Transposed::<f32>::new(coeff));
        }
        Self {
            bypass: false,
            preamp_db: 0.0,
            filters_l,
            filters_r,
            sample_rate,
        }
    }

    pub fn set_band_gain(&mut self, idx: usize, gain_db: f32, q: f32) {
        if idx >= EQ_FREQUENCIES_HZ.len() {
            return;
        }
        let freq = EQ_FREQUENCIES_HZ[idx];
        let filter_type = if idx == 0 {
            Type::LowShelf(gain_db)
        } else if idx == EQ_FREQUENCIES_HZ.len() - 1 {
            Type::HighShelf(gain_db)
        } else {
            Type::PeakingEQ(gain_db)
        };
        if let Ok(coeff) =
            Coefficients::<f32>::from_params(filter_type, self.sample_rate.hz(), freq.hz(), q)
        {
            self.filters_l[idx].update_coefficients(coeff);
            self.filters_r[idx].update_coefficients(coeff);
        }
    }

    #[inline]
    pub fn process_stereo(&mut self, left: f32, right: f32) -> (f32, f32) {
        if self.bypass {
            return (left, right);
        }
        let gain = 10.0_f32.powf(self.preamp_db / 20.0);
        let mut l = left * gain;
        let mut r = right * gain;
        for (fl, fr) in self.filters_l.iter_mut().zip(self.filters_r.iter_mut()) {
            l = fl.run(l);
            r = fr.run(r);
        }
        (l.clamp(-1.0, 1.0), r.clamp(-1.0, 1.0))
    }
}

pub struct AerisonDspEngine {
    pub sample_rate: u32,
}

pub type SonorDspEngine = AerisonDspEngine;

impl AerisonDspEngine {
    pub fn new(sample_rate: u32) -> Self {
        Self { sample_rate }
    }

    /// Decodes local FLAC, OGG Vorbis, MP3, or WAV files into interleaved f32 PCM samples.
    pub fn decode_file_pcm(&self, path: &Path) -> Result<(Vec<f32>, u32)> {
        let file = File::open(path).with_context(|| format!("opening {}", path.display()))?;
        let mss = MediaSourceStream::new(Box::new(file), Default::default());

        let mut hint = Hint::new();
        if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
            hint.with_extension(ext);
        }

        let probed = symphonia::default::get_probe().format(
            &hint,
            mss,
            &FormatOptions::default(),
            &MetadataOptions::default(),
        )?;

        let mut format = probed.format;
        let track = format
            .default_track()
            .context("no default audio track found")?;
        let track_id = track.id;
        let rate = track.codec_params.sample_rate.unwrap_or(self.sample_rate);

        let mut decoder =
            symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default())?;

        let mut pcm = Vec::new();
        while let Ok(packet) = format.next_packet() {
            if packet.track_id() != track_id {
                continue;
            }
            if let Ok(decoded) = decoder.decode(&packet) {
                let mut sample_buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, *decoded.spec());
                sample_buf.copy_interleaved_ref(decoded);
                pcm.extend_from_slice(sample_buf.samples());
            }
        }
        Ok((pcm, rate))
    }

    /// Computes DJ beat-sync playback ratio clamped to +/- 8%.
    pub fn beat_sync_ratio(current_bpm: f32, next_bpm: f32) -> f32 {
        if current_bpm <= 0.0 || next_bpm <= 0.0 {
            return 1.0;
        }
        (current_bpm / next_bpm).clamp(0.92, 1.08)
    }

    /// Connects to a Shoutcast or Icecast stream requesting inline ICY metadata frames.
    pub async fn connect_icy_stream(url: &str) -> Result<reqwest::Response> {
        let client = reqwest::Client::builder()
            .user_agent("Aerison-Rust-Player/1.0")
            .build()?;
        let response = client
            .get(url)
            .header("Icy-MetaData", "1")
            .send()
            .await?
            .error_for_status()?;
        Ok(response)
    }
}
