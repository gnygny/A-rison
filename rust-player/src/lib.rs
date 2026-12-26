pub mod audio;
pub mod radio;

use crate::audio::{AerisonDspEngine, AutoDjConfig, EqBank};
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
    Settings,
}

pub struct AerisonAppState {
    pub engine: AerisonDspEngine,
    pub eq: EqBank,
    pub auto_dj: AutoDjConfig,
    pub radio: RadioCatalog,
    pub screen: FeatureScreen,
    pub window_size: WindowSizePreset,
}

pub type SonorAppState = AerisonAppState;

impl Default for AerisonAppState {
    fn default() -> Self {
        Self {
            engine: AerisonDspEngine::new(48_000),
            eq: EqBank::flat_10_band(48_000.0),
            auto_dj: AutoDjConfig::default(),
            radio: RadioCatalog::default(),
            screen: FeatureScreen::Player,
            window_size: WindowSizePreset::StudioDeck,
        }
    }
}

#[cfg(feature = "android-native")]
pub mod android_jni {
    use jni::objects::JClass;
    use jni::sys::jstring;
    use jni::JNIEnv;

    #[no_mangle]
    pub extern "system" fn Java_app_aerison_player_AerisonCore_nativeVersion<'local>(
        #[allow(unused_mut)] mut env: JNIEnv<'local>,
        _class: JClass<'local>,
    ) -> jstring {
        env.new_string(env!("CARGO_PKG_VERSION"))
            .map(|s| s.into_raw())
            .unwrap_or(std::ptr::null_mut())
    }
}
