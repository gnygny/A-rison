use aerison_core::AerisonAppState;

fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt::init();
    let _state = AerisonAppState::default();

    #[cfg(feature = "desktop-gpui")]
    {
        tracing::info!("Launching Aérison native GPUI frameless audio instrument");
        // GPUI Application::new().run(|cx| { ... }) mounts borderless WindowOptions {
        //   titlebar: None, window_decorations: Some(WindowDecorations::Client), ...
        // });
    }

    Ok(())
}
