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
    use tao::window::{Fullscreen, Icon, WindowBuilder};
    use wry::http::Request;
    use wry::{WebContext, WebViewBuilder};

    #[cfg(target_os = "linux")]
    use tao::platform::unix::WindowExtUnix;
    #[cfg(target_os = "linux")]
    use wry::WebViewBuilderExtUnix;

    static WEB_DIST: Dir<'_> = include_dir!("$CARGO_MANIFEST_DIR/web-dist");
    static APP_ICON_RGBA_64: &[u8] = include_bytes!("../assets/aerison-icon-64.rgba");

    #[derive(Debug, Clone)]
    enum UserEvent {
        ResizeFullScreen,
        ResizeStudio,
        ResizeCompact,
        ResizeWidget,
        DragWindow,
        MinimizeWindow,
        CloseWindow,
        UpgradeApp(String),
    }

    fn resolve_webview_data_dir() -> Option<std::path::PathBuf> {
        // Portable mode: if aerison.portable.ini exists next to the executable, store user data beside it
        if let Ok(exe_path) = std::env::current_exe() {
            if let Some(exe_dir) = exe_path.parent() {
                if exe_dir.join("aerison.portable.ini").exists() {
                    let portable_dir = exe_dir.join("aerison-data");
                    let _ = std::fs::create_dir_all(&portable_dir);
                    return Some(portable_dir);
                }
            }
        }
        // Installed mode: use a writable per-user application data folder so settings, tracks, and covers persist
        let base = std::env::var_os("LOCALAPPDATA")
            .or_else(|| std::env::var_os("XDG_DATA_HOME"))
            .or_else(|| std::env::var_os("HOME"))?;
        let dir = std::path::PathBuf::from(base).join("Aerison").join("webview-data");
        let _ = std::fs::create_dir_all(&dir);
        Some(dir)
    }

    pub fn run() -> Result<()> {
        let port = spawn_embedded_asset_server()?;
        let app_url = format!("http://127.0.0.1:{port}/index.html");

        let event_loop = EventLoopBuilder::<UserEvent>::with_user_event().build();
        let proxy = event_loop.create_proxy();

        let window_icon = Icon::from_rgba(APP_ICON_RGBA_64.to_vec(), 64, 64).ok();

        let mut window_builder = WindowBuilder::new()
            .with_title("Aérison")
            .with_decorations(false)
            .with_resizable(true)
            .with_inner_size(LogicalSize::new(1220.0, 780.0))
            .with_min_inner_size(LogicalSize::new(420.0, 172.0));

        if let Some(icon) = window_icon {
            window_builder = window_builder.with_window_icon(Some(icon));
        }

        let window = window_builder
            .build(&event_loop)
            .context("failed to create native desktop window")?;

        let mut web_context = WebContext::new(resolve_webview_data_dir());

        let builder = WebViewBuilder::new_with_web_context(&mut web_context)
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
                    _ => cmd
                        .strip_prefix("app:upgrade:")
                        .map(|u| UserEvent::UpgradeApp(u.trim().to_string())),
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
                    UserEvent::UpgradeApp(url) => {
                        spawn_native_upgrade(url);
                    }
                },
                _ => {}
            }
        });
    }

    fn is_allowed_github_upgrade_url(url: &str) -> bool {
        if !url.starts_with("https://") || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
            return false;
        }
        let rest = &url["https://".len()..];
        let host = rest.split('/').next().unwrap_or("").to_ascii_lowercase();
        matches!(
            host.as_str(),
            "github.com"
                | "objects.githubusercontent.com"
                | "release-assets.githubusercontent.com"
                | "codeload.github.com"
        )
    }

    fn spawn_native_upgrade(url: String) {
        if !is_allowed_github_upgrade_url(&url) {
            tracing::warn!("Blocked upgrade URL outside GitHub allowlist");
            return;
        }

        thread::spawn(move || {
            let file_name = url
                .split('/')
                .last()
                .unwrap_or("")
                .split('?')
                .next()
                .unwrap_or("");
            let lower = file_name.to_ascii_lowercase();
            let is_direct_binary = lower.ends_with(".msi")
                || lower.ends_with(".exe")
                || lower.ends_with(".dmg")
                || lower.ends_with(".appimage")
                || lower.ends_with(".zip")
                || lower.ends_with(".tar.gz")
                || lower.ends_with(".deb");

            if is_direct_binary {
                let sanitized_name: String = file_name
                    .chars()
                    .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
                    .collect();
                if !sanitized_name.is_empty() && !sanitized_name.contains("..") {
                    let out_dir = std::env::temp_dir().join("aerison-updates");
                    let _ = std::fs::create_dir_all(&out_dir);
                    let target_path = out_dir.join(&sanitized_name);

                    if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                        .enable_all()
                        .build()
                    {
                        let downloaded = rt.block_on(async {
                            let client = reqwest::Client::builder()
                                .user_agent("Aerison-Updater/1.0")
                                .build()
                                .ok()?;
                            let resp = client.get(&url).send().await.ok()?;
                            if !resp.status().is_success() {
                                return None;
                            }
                            let bytes = resp.bytes().await.ok()?;
                            std::fs::write(&target_path, &bytes).ok()?;
                            Some(target_path.clone())
                        });

                        if let Some(local_pkg) = downloaded {
                            #[cfg(target_os = "linux")]
                            {
                                if lower.ends_with(".appimage") {
                                    use std::os::unix::fs::PermissionsExt;
                                    if let Ok(meta) = std::fs::metadata(&local_pkg) {
                                        let mut perms = meta.permissions();
                                        perms.set_mode(0o755);
                                        let _ = std::fs::set_permissions(&local_pkg, perms);
                                    }
                                    let _ = std::process::Command::new(&local_pkg).spawn();
                                    return;
                                }
                                let _ = std::process::Command::new("xdg-open").arg(&local_pkg).spawn();
                                return;
                            }
                            #[cfg(target_os = "macos")]
                            {
                                let _ = std::process::Command::new("open").arg(&local_pkg).spawn();
                                return;
                            }
                            #[cfg(target_os = "windows")]
                            {
                                if lower.ends_with(".msi") {
                                    let _ = std::process::Command::new("msiexec")
                                        .arg("/i")
                                        .arg(&local_pkg)
                                        .spawn();
                                } else if lower.ends_with(".exe") {
                                    let _ = std::process::Command::new(&local_pkg).spawn();
                                } else {
                                    let _ = std::process::Command::new("explorer")
                                        .arg(&local_pkg)
                                        .spawn();
                                }
                                return;
                            }
                        }
                    }
                }
            }

            // Fallback: open verified GitHub release/actions page via native OS launcher (no shell)
            #[cfg(target_os = "windows")]
            {
                let _ = std::process::Command::new("rundll32")
                    .args(["url.dll,FileProtocolHandler", &url])
                    .spawn();
            }
            #[cfg(target_os = "macos")]
            {
                let _ = std::process::Command::new("open").arg(&url).spawn();
            }
            #[cfg(target_os = "linux")]
            {
                let _ = std::process::Command::new("xdg-open").arg(&url).spawn();
            }
        });
    }

    fn spawn_embedded_asset_server() -> Result<u16> {
        // Bind a deterministic fixed port first so WebView localStorage & IndexedDB keep the same origin across restarts
        let mut bound_listener: Option<TcpListener> = None;
        for candidate_port in 47821u16..=47830u16 {
            if let Ok(l) = TcpListener::bind(("127.0.0.1", candidate_port)) {
                bound_listener = Some(l);
                break;
            }
        }
        let listener = match bound_listener {
            Some(l) => l,
            None => TcpListener::bind("127.0.0.1:0")
                .context("failed to bind loopback asset server")?,
        };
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

        // Capture Range header while draining request headers
        let mut range_header: Option<String> = None;
        loop {
            let mut line = String::new();
            let n = reader.read_line(&mut line)?;
            if n == 0 || line == "\r\n" || line == "\n" {
                break;
            }
            if let Some((k, v)) = line.split_once(':') {
                if k.trim().eq_ignore_ascii_case("range") {
                    range_header = Some(v.trim().to_string());
                }
            }
        }

        let raw_target = request_line
            .split_whitespace()
            .nth(1)
            .unwrap_or("/index.html");
        let (path_only, query_str) = match raw_target.split_once('?') {
            Some((p, q)) => (p, q),
            None => (raw_target, ""),
        };

        // Native local filesystem endpoints (lightweight indexing & on-demand streaming; never modifies/deletes files)
        if path_only.starts_with("/api/fs/") {
            return handle_fs_api(&mut stream, path_only, query_str, range_header.as_deref());
        }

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

    fn query_param(query: &str, key: &str) -> Option<String> {
        for pair in query.split('&') {
            if let Some((k, v)) = pair.split_once('=') {
                if k == key {
                    return Some(percent_decode(&v.replace('+', " ")));
                }
            }
        }
        None
    }

    fn supported_audio_format(path: &std::path::Path) -> Option<&'static str> {
        let ext = path.extension()?.to_str()?.to_ascii_lowercase();
        match ext.as_str() {
            "flac" => Some("FLAC"),
            "ogg" | "oga" => Some("OGG"),
            "mp3" => Some("MP3"),
            "wav" => Some("WAV"),
            _ => None,
        }
    }

    fn write_json_response(stream: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
        let header = format!(
            "HTTP/1.1 {status}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n",
            body.len()
        );
        stream.write_all(header.as_bytes())?;
        stream.write_all(body.as_bytes())?;
        stream.flush()
    }

    fn handle_fs_api(
        stream: &mut TcpStream,
        path_only: &str,
        query: &str,
        range_header: Option<&str>,
    ) -> std::io::Result<()> {
        match path_only {
            "/api/fs/drives" => {
                let mut drives = Vec::<serde_json::Value>::new();
                #[cfg(target_os = "windows")]
                {
                    for letter in b'A'..=b'Z' {
                        let root = format!("{}:\\", letter as char);
                        if std::path::Path::new(&root).exists() {
                            drives.push(serde_json::json!({
                                "id": format!("native-{}", (letter as char).to_ascii_lowercase()),
                                "label": format!("{}:\\ Drive", letter as char),
                                "path": root,
                                "kind": "native"
                            }));
                        }
                    }
                }
                #[cfg(not(target_os = "windows"))]
                {
                    if let Some(home) = std::env::var_os("HOME") {
                        let home_str = home.to_string_lossy().to_string();
                        drives.push(serde_json::json!({
                            "id": "native-home",
                            "label": "Home",
                            "path": home_str,
                            "kind": "native"
                        }));
                    }
                    drives.push(serde_json::json!({
                        "id": "native-root",
                        "label": "/ Root",
                        "path": "/",
                        "kind": "native"
                    }));
                    for mount_root in ["/Volumes", "/mnt", "/media"] {
                        if let Ok(entries) = std::fs::read_dir(mount_root) {
                            for entry in entries.flatten() {
                                let p = entry.path();
                                if p.is_dir() {
                                    let name = entry.file_name().to_string_lossy().to_string();
                                    drives.push(serde_json::json!({
                                        "id": format!("native-{}", name.to_ascii_lowercase()),
                                        "label": name,
                                        "path": p.to_string_lossy().to_string(),
                                        "kind": "native"
                                    }));
                                }
                            }
                        }
                    }
                }
                let json = serde_json::to_string(&drives).unwrap_or_else(|_| "[]".to_string());
                write_json_response(stream, "200 OK", &json)
            }
            "/api/fs/list" => {
                let Some(dir_path) = query_param(query, "path") else {
                    return write_json_response(stream, "400 Bad Request", r#"{"error":"missing path"}"#);
                };
                let recursive = query_param(query, "recursive")
                    .map(|v| v == "1" || v.eq_ignore_ascii_case("true"))
                    .unwrap_or(false);
                let root = std::path::PathBuf::from(&dir_path);
                let mut dirs = Vec::<serde_json::Value>::new();
                let mut files = Vec::<serde_json::Value>::new();
                let mut stack: Vec<(std::path::PathBuf, usize)> = vec![(root.clone(), 0)];
                let max_files = 4000usize;
                let max_depth = if recursive { 8 } else { 0 };

                while let Some((current, depth)) = stack.pop() {
                    if files.len() >= max_files {
                        break;
                    }
                    let Ok(entries) = std::fs::read_dir(&current) else {
                        continue;
                    };
                    for entry in entries.flatten() {
                        let p = entry.path();
                        let name = entry.file_name().to_string_lossy().to_string();
                        if name.starts_with('.') {
                            continue;
                        }
                        if p.is_dir() {
                            if depth == 0 {
                                dirs.push(serde_json::json!({
                                    "name": name,
                                    "path": p.to_string_lossy().to_string()
                                }));
                            }
                            if recursive && depth < max_depth {
                                stack.push((p, depth + 1));
                            }
                        } else if p.is_file() {
                            if let Some(fmt) = supported_audio_format(&p) {
                                let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                                files.push(serde_json::json!({
                                    "name": name,
                                    "path": p.to_string_lossy().to_string(),
                                    "size": size,
                                    "format": fmt
                                }));
                                if files.len() >= max_files {
                                    break;
                                }
                            }
                        }
                    }
                }

                let payload = serde_json::json!({
                    "path": dir_path,
                    "dirs": dirs,
                    "files": files
                });
                write_json_response(stream, "200 OK", &payload.to_string())
            }
            "/api/fs/exists" => {
                let Some(file_path) = query_param(query, "path") else {
                    return write_json_response(stream, "400 Bad Request", r#"{"exists":false}"#);
                };
                let p = std::path::Path::new(&file_path);
                let exists = p.is_file() && supported_audio_format(p).is_some();
                write_json_response(
                    stream,
                    "200 OK",
                    if exists { r#"{"exists":true}"# } else { r#"{"exists":false}"# },
                )
            }
            "/api/fs/stream" => {
                use std::io::{Read, Seek, SeekFrom};
                let Some(file_path) = query_param(query, "path") else {
                    return write_json_response(stream, "400 Bad Request", r#"{"error":"missing path"}"#);
                };
                let p = std::path::Path::new(&file_path);
                if !p.is_file() || supported_audio_format(p).is_none() {
                    return write_json_response(stream, "404 Not Found", r#"{"error":"file not accessible"}"#);
                }
                let Ok(mut file) = std::fs::File::open(p) else {
                    return write_json_response(stream, "404 Not Found", r#"{"error":"cannot open file"}"#);
                };
                let total_len = file.metadata().map(|m| m.len()).unwrap_or(0);
                let content_type = mime_for_path(&file_path);

                let (start, end, is_partial) = if let Some(rh) = range_header {
                    if let Some(spec) = rh.strip_prefix("bytes=") {
                        let mut parts = spec.split('-');
                        let s = parts.next().and_then(|v| v.parse::<u64>().ok()).unwrap_or(0);
                        let e = parts
                            .next()
                            .and_then(|v| v.parse::<u64>().ok())
                            .unwrap_or_else(|| total_len.saturating_sub(1));
                        let clamped_end = e.min(total_len.saturating_sub(1));
                        if s <= clamped_end && total_len > 0 {
                            (s, clamped_end, true)
                        } else {
                            (0, total_len.saturating_sub(1), false)
                        }
                    } else {
                        (0, total_len.saturating_sub(1), false)
                    }
                } else {
                    (0, total_len.saturating_sub(1), false)
                };

                let chunk_len = if total_len == 0 { 0 } else { end - start + 1 };
                let header = if is_partial {
                    format!(
                        "HTTP/1.1 206 Partial Content\r\nContent-Type: {content_type}\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{total_len}\r\nContent-Length: {chunk_len}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
                    )
                } else {
                    format!(
                        "HTTP/1.1 200 OK\r\nContent-Type: {content_type}\r\nAccept-Ranges: bytes\r\nContent-Length: {total_len}\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n"
                    )
                };
                stream.write_all(header.as_bytes())?;
                if chunk_len > 0 {
                    let _ = file.seek(SeekFrom::Start(start));
                    let mut remaining = chunk_len;
                    let mut buf = [0u8; 65536];
                    while remaining > 0 {
                        let to_read = (remaining as usize).min(buf.len());
                        let n = file.read(&mut buf[..to_read])?;
                        if n == 0 {
                            break;
                        }
                        stream.write_all(&buf[..n])?;
                        remaining -= n as u64;
                    }
                }
                stream.flush()
            }
            _ => write_json_response(stream, "404 Not Found", r#"{"error":"unknown fs endpoint"}"#),
        }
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
        } else if lower.ends_with(".ogg") || lower.ends_with(".oga") {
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
