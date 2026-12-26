pub mod audio;
pub mod radio;

use crate::audio::{AutoDjConfig, EqBank, SonorDspEngine};
use crate::radio::RadioCatalog;

/// Four borderless window sizes supported by the native GPUI frameless shell.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum WindowSizePreset {
    FullScreen,
    StudioDeck,   // 1220 x 780 borderless
    CompactRack,  // 760 x 590 borderless
    MicroWidget,  // 430 x 178 borderless floating widget
}

impl WindowSizePreset {
    pub fn dimensions(self) -> Option<(f32, f32)> {
        match self {
            Self::FullScreen => None,
            Self::StudioDeck => Some((1220.0, 780.0)),
            Self::CompactRack => Some((760.0, 590.0)),
            Self::MicroWidget => Some((430.0, 178.0)),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FeatureScreen {
    Player,
    FileExplorer,
    Playlists,
    Equalizer,
    RadioGlobe,
}

pub struct SonorAppState {
    pub engine: SonorDspEngine,
    pub eq: EqBank,
    pub auto_dj: AutoDjConfig,
    pub radio: RadioCatalog,
    pub screen: FeatureScreen,
    pub window_size: WindowSizePreset,
}

impl Default for SonorAppState {
    fn default() -> Self {
        Self {
            engine: SonorDspEngine::new(48_000),
            eq: EqBank::flat_10_band(48_000.0),
            auto_dj: AutoDjConfig::default(),
            radio: RadioCatalog::default(),
            screen: FeatureScreen::Player,
            window_size: WindowSizePreset::StudioDeck,
        }
    }
}

fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt::init();
    let _state = SonorAppState::default();

    #[cfg(feature = "desktop-gpui")]
    {
        tracing::info!("Launching Aérison native GPUI frameless audio instrument");
        // GPUI Application::new().run(|cx| { ... }) mounts borderless WindowOptions {
        //   titlebar: None, window_decorations: Some(WindowDecorations::Client), ...
        // });
    }

    Ok(())
}
