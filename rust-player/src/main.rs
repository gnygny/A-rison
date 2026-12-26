#![cfg_attr(all(target_os = "windows", not(debug_assertions)), windows_subsystem = "windows")]

use aerison_core::AerisonAppState;

fn main() {
    let _ = tracing_subscriber::fmt::try_init();
    let _state = AerisonAppState::default();

    #[cfg(all(feature = "desktop-webview", not(target_os = "android")))]
    {
        if let Err(err) = desktop_shell::run() {
            log_startup_error(&format!("Aérison failed to start: {err:?}"));
            std::process::exit(1);
        }
        return;
    }

    #[cfg(not(all(feature = "desktop-webview", not(target_os = "android"))))]
    {
        tracing::info!("Aérison core engine initialized (headless mode).");
    }
}

#[cfg(all(feature = "desktop-webview", not(target_os = "android")))]
fn log_startup_error(message: &str) {
    tracing::error!("{message}");
    if let Some(dir) = std::env::var_os("LOCALAPPDATA")
        .or_else(|| std::env::var_os("XDG_STATE_HOME"))
        .or_else(|| std::env::var_os("HOME"))
    {
        let log_dir = std::path::PathBuf::from(dir).join("Aerison");
        let _ = std::fs::create_dir_all(&log_dir);
        let _ = std::fs::write(log_dir.join("startup-error.log"), message);
    }
}

#[cfg(all(feature = "desktop-webview", not(target_os = "android")))]
mod desktop_shell {
    use anyhow::{Context, Result};
    use include_dir::{include_dir, Dir};
    use std::io::{BufRead, BufReader, Write};
    use std::net::{TcpListener, TcpStream};
    use std::thread;
    use tao::dpi::LogicalSize;
    use tao::event::{Event, WindowEvent};
    use tao::event_loop::{ControlFlow, EventLoopBuilder};
    use tao::window::{Fullscreen, WindowBuilder};
    use wry::http::Request;
    use wry::WebViewBuilder;

    #[cfg(target_os = "linux")]
    use tao::platform::unix::WindowExtUnix;
    #[cfg(target_os = "linux")]
    use wry::WebViewBuilderExtUnix;

    static WEB_DIST: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/web-dist");

    #[derive(Debug, Clone)]
    enum UserEvent {
        ResizeFullScreen,
        ResizeStudio,
        ResizeCompact,
        ResizeWidget,
        DragWindow,
        MinimizeWindow,
        CloseWindow,
    }

    pub fn run() -> Result<()> {
        let port = spawn_embedded_asset_server()?;
        let app_url = format!("http://127.0.0.1:{port}/index.html");

        let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
        let proxy = event_loop.create_proxy();

        let window = WindowBuilder::new()
            .with_title("Aérison")
            .with_decorations(false)
            .with_resizable(true)
            .with_inner_size(LogicalSize::new(1220.0, 780.0))
            .with_min_inner_size(LogicalSize::new(420.0, 172.0))
            .build(&event_loop)
            .context("failed to create native desktop window")?;

        let builder = WebViewBuilder::new()
            .with_url(&app_url)
            .with_background_color((11, 13, 17, 255))
            .with_ipc_handler(move |req: Request<String>| {
                let cmd = req.body().trim();
                let evt = match cmd {
                    "size:fullscreen" => Some(UserEvent::ResizeFullScreen),
                    "size:studio" => Some(UserEvent::ResizeStudio),
                    "size:compact" => Some(UserEvent::ResizeCompact),
                    "size:widget" => Some(UserEvent::ResizeWidget),
                    "window:drag" => Some(UserEvent::DragWindow),
                    "window:minimize" => Some(UserEvent::MinimizeWindow),
                    "window:close" => Some(UserEvent::CloseWindow),
                    _ => None,
                };
                if let Some(e) = evt {
                    let _ = proxy.send_event(e);
                }
            });

        #[cfg(not(target_os = "linux"))]
        let _webview = builder
            .build(&window)
            .context("failed to initialize native OS WebView runtime (ensure Microsoft Edge WebView2 is installed on Windows)")?;

        #[cfg(target_os = "linux")]
        let _webview = {
            let vbox = window
                .default_vbox()
                .context("failed to retrieve GTK default vbox")?;
            builder
                .build_gtk(vbox)
                .context("failed to initialize WebKitGTK webview")?
        };

        event_loop.run(move |event, _, control_flow| {
            *control_flow = ControlFlow::Wait;

            match event {
                Event::WindowEvent {
                    event: WindowEvent::CloseRequested,
                    ..
                } => {
                    *control_flow = ControlFlow::Exit;
                }
                Event::UserEvent(user_event) => match user_event {
                    UserEvent::ResizeFullScreen => {
                        window.set_fullscreen(Some(Fullscreen::Borderless(None)));
                    }
                    UserEvent::ResizeStudio => {
                        window.set_fullscreen(None);
                        window.set_inner_size(LogicalSize::new(1220.0, 780.0));
                    }
                    UserEvent::ResizeCompact => {
                        window.set_fullscreen(None);
                        window.set_inner_size(LogicalSize::new(760.0, 590.0));
                    }
                    UserEvent::ResizeWidget => {
                        window.set_fullscreen(None);
                        window.set_inner_size(LogicalSize::new(430.0, 178.0));
                    }
                    UserEvent::DragWindow => {
                        let _ = window.drag_window();
                    }
                    UserEvent::MinimizeWindow => {
                        window.set_minimized(true);
                    }
                    UserEvent::CloseWindow => {
                        *control_flow = ControlFlow::Exit;
                    }
                },
                _ => {}
            }
        });
    }

    fn spawn_embedded_asset_server() -> Result<u16> {
        let listener =
            TcpListener::bind("127.0.0.1:0").context("failed to bind loopback asset server")?;
        let port = listener.local_addr()?.port();

        thread::spawn(move || {
            for stream in listener.incoming().flatten() {
                thread::spawn(move || {
                    let _ = handle_http_client(stream);
                });
            }
        });

        Ok(port)
    }

    fn handle_http_client(mut stream: TcpStream) -> std::io::Result<()> {
        let mut reader = BufReader::new(&stream);
        let mut request_line = String::new();
        if reader.read_line(&mut request_line)? == 0 {
            return Ok(());
        }

        // Drain request headers
        loop {
            let mut line = String::new();
            let n = reader.read_line(&mut line)?;
            if n == 0 || line == "\r\n" || line == "\n" {
                break;
            }
        }

        let raw_target = request_line
            .split_whitespace()
            .nth(1)
            .unwrap_or("/index.html");
        let path_only = raw_target.split('?').next().unwrap_or("/index.html");
        let decoded = percent_decode(path_only);
        let rel = decoded.trim_start_matches('/');
        let rel = if rel.is_empty() { "index.html" } else { rel };

        // Prevent path traversal and serve embedded file (or SPA fallback to index.html)
        let safe_rel = if rel.contains("..") { "index.html" } else { rel };
        let (bytes, content_type, status) = if let Some(file) = WEB_DIST.get_file(safe_rel) {
            (file.contents(), mime_for_path(safe_rel), "200 OK")
        } else if !safe_rel.contains('.') {
            if let Some(index) = WEB_DIST.get_file("index.html") {
                (index.contents(), "text/html; charset=utf-8", "200 OK")
            } else {
                (&b"Not Found"[..], "text/plain; charset=utf-8", "404 Not Found")
            }
        } else {
            (&b"Not Found"[..], "text/plain; charset=utf-8", "404 Not Found")
        };

        let header = format!(
            "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
            bytes.len()
        );
        stream.write_all(header.as_bytes())?;
        stream.write_all(bytes)?;
        stream.flush()?;
        Ok(())
    }

    fn percent_decode(input: &str) -> String {
        let bytes = input.as_bytes();
        let mut out = Vec::with_capacity(bytes.len());
        let mut i = 0;
        while i < bytes.len() {
            if bytes[i] == b'%' && i + 2 < bytes.len() {
                if let (Some(h), Some(l)) = (hex_val(bytes[i + 1]), hex_val(bytes[i + 2])) {
                    out.push((h << 4) | l);
                    i += 3;
                    continue;
                }
            }
            out.push(bytes[i]);
            i += 1;
        }
        String::from_utf8_lossy(&out).into_owned()
    }

    fn hex_val(b: u8) -> Option<u8> {
        match b {
            b'0'..=b'9' => Some(b - b'0'),
            b'a'..=b'f' => Some(b - b'a' + 10),
            b'A'..=b'F' => Some(b - b'A' + 10),
            _ => None,
        }
    }

    fn mime_for_path(path: &str) -> &'static str {
        let lower = path.to_ascii_lowercase();
        if lower.ends_with(".html") || lower.ends_with(".htm") {
            "text/html; charset=utf-8"
        } else if lower.ends_with(".js") || lower.ends_with(".mjs") {
            "application/javascript; charset=utf-8"
        } else if lower.ends_with(".css") {
            "text/css; charset=utf-8"
        } else if lower.ends_with(".json") {
            "application/json; charset=utf-8"
        } else if lower.ends_with(".svg") {
            "image/svg+xml"
        } else if lower.ends_with(".png") {
            "image/png"
        } else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") {
            "image/jpeg"
        } else if lower.ends_with(".webp") {
            "image/webp"
        } else if lower.ends_with(".ico") {
            "image/x-icon"
        } else if lower.ends_with(".woff2") {
            "font/woff2"
        } else if lower.ends_with(".woff") {
            "font/woff"
        } else if lower.ends_with(".ttf") {
            "font/ttf"
        } else if lower.ends_with(".wasm") {
            "application/wasm"
        } else if lower.ends_with(".mp3") {
            "audio/mpeg"
        } else if lower.ends_with(".ogg") {
            "audio/ogg"
        } else if lower.ends_with(".wav") {
            "audio/wav"
        } else if lower.ends_with(".flac") {
            "audio/flac"
        } else {
            "application/octet-stream"
        }
    }
}
