//! The shell's own choices and the two things the host asks of it besides updates (#3402, #3477).
//!
//! `<Strata data folder>/shell-prefs.json` is written by the App Host when the person changes a setting
//! (`app/host/server/shell-prefs.mjs`) and read here when Strata starts, before any page exists:
//!
//!   { "port": 0 | 1024..65535, "tray": false, "language": "en" }
//!
//! * `port`: the port the window's origin uses. 0 is the default, 47831. When the port is busy the shell takes a free one and tells the
//!   host (`STRATA_PORT_NOTICE=busy:<wanted>:<used>`, or `reserved:<wanted>:<used>` when nothing listens on it: the system keeps the port
//!   back, #7244), which shows the person a warning: the chats and settings of the page are kept per port, so a different port starts
//!   empty. The port taken is remembered in `shell-fallback-port.json` (written by the shell only) and used again at the next start while
//!   it is free, so the page keeps one origin.
//! * `tray`: closing the window hides it and keeps Strata running in the tray (Windows, macOS). The tray menu follows `language`.
//! * `/shell/notify` on the loopback bridge shows a desktop notification (an approval is waiting) whether the window is open or hidden.

use std::path::PathBuf;

use serde_json::Value;

use crate::renderer_choice::WindowDrawing;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Prefs {
    pub port: u16,
    pub tray: bool,
    pub minimize: bool,
    pub start_minimized: bool,
    pub language: String,
    pub window_drawing: WindowDrawing,
    pub window_drawing_fallback: bool,
}

impl Default for Prefs {
    fn default() -> Self {
        Prefs {
            port: 0,
            tray: false,
            minimize: true,
            start_minimized: false,
            language: "en".into(),
            window_drawing: WindowDrawing::Auto,
            window_drawing_fallback: false,
        }
    }
}

pub const LANGUAGES: [&str; 10] = ["en", "zh", "ja", "de", "fr", "es", "ru", "pt", "ko", "he"];

pub fn prefs_path() -> PathBuf {
    crate::desktoplog::data_dir().join("shell-prefs.json")
}

/// The file's text as choices; anything missing or out of range is the default.
pub fn parse_prefs(text: &str) -> Prefs {
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).unwrap_or(Value::Null);
    let port = value.get("port").and_then(Value::as_u64).filter(|p| (1024..=65535).contains(p)).unwrap_or(0) as u16;
    let tray = value.get("tray").and_then(Value::as_bool).unwrap_or(false);
    let language = value
        .get("language")
        .and_then(Value::as_str)
        .filter(|l| LANGUAGES.contains(l))
        .unwrap_or("en")
        .to_string();
    let window_drawing = value
        .get("windowDrawing")
        .and_then(Value::as_str)
        .and_then(WindowDrawing::from_str_opt)
        .unwrap_or(WindowDrawing::Auto);
    let window_drawing_fallback = value
        .get("windowDrawingFallback")
        .and_then(Value::as_bool)
        .unwrap_or(false);
    let minimize = value.get("minimize").and_then(Value::as_bool).unwrap_or(true);
    let start_minimized = value.get("startMinimized").and_then(Value::as_bool).unwrap_or(false);
    Prefs { port, tray, minimize, start_minimized, language, window_drawing, window_drawing_fallback }
}

/// True when the person saved `startMinimized` or launched with `--minimized` / `--start-minimized` (#12318).
pub fn start_minimized_requested(args: &[String], prefs: &Prefs) -> bool {
    prefs.start_minimized || args.iter().skip(1).any(|a| a == "--minimized" || a == "--start-minimized")
}

pub fn read_prefs() -> Prefs {
    std::fs::read_to_string(prefs_path()).map(|t| parse_prefs(&t)).unwrap_or_default()
}

/// Update an existing `shell-prefs.json` document to switch `windowDrawing` to `"cpu"` and mark
/// `windowDrawingFallback: true` after an early GPU crash, preserving every other saved setting.
pub fn with_window_drawing_fallback(existing_json: &str) -> String {
    let mut obj = serde_json::from_str::<serde_json::Map<String, Value>>(existing_json.trim_start_matches('\u{feff}'))
        .unwrap_or_default();
    obj.insert("windowDrawing".into(), Value::String(WindowDrawing::Cpu.as_str().into()));
    obj.insert("windowDrawingFallback".into(), Value::Bool(true));
    format!(
        "{}\n",
        serde_json::to_string_pretty(&Value::Object(obj))
            .unwrap_or_else(|_| "{\"windowDrawing\":\"cpu\",\"windowDrawingFallback\":true}".into())
    )
}

/// Persist CPU window drawing after an early GPU crash (best effort, atomic temp+rename).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn persist_window_drawing_fallback() {
    let path = prefs_path();
    let existing = std::fs::read_to_string(&path).unwrap_or_default();
    let updated = with_window_drawing_fallback(&existing);
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let tmp = path.with_extension(format!("json.tmp-{}", std::process::id()));
    if std::fs::write(&tmp, &updated).is_ok() {
        if std::fs::rename(&tmp, &path).is_err() {
            let _ = std::fs::write(&path, &updated);
            let _ = std::fs::remove_file(&tmp);
        }
    }
}

/// The port to ask for: the person's choice, else the app's usual one.
pub fn wanted_port(prefs: &Prefs, usual: u16) -> u16 {
    if prefs.port != 0 { prefs.port } else { usual }
}

/// The notice the host shows when the wanted port was taken.
pub fn busy_notice(wanted: u16, used: u16) -> String {
    format!("busy:{wanted}:{used}")
}

/// The notice when the wanted port could not be bound and NOTHING listens on it (#7244): Windows keeps blocks of ports for itself (WSL
/// mirrored networking, Hyper-V, Docker) and answers a bind there like a port that is in use, without listing the block anywhere.
pub fn reserved_notice(wanted: u16, used: u16) -> String {
    format!("reserved:{wanted}:{used}")
}

/// What stands on a port the app could not bind.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Holder {
    /// A program answered a connection: it is in use.
    Program,
    /// The connection was refused: nobody listens, so the port is reserved by the system.
    Nobody,
    /// Neither (a timeout, a firewall): not told apart, the old wording is kept.
    Unknown,
}

/// The holder from what a connection attempt to the port gave: `None` = it connected, else the error kind.
pub fn holder_from(attempt: Option<std::io::ErrorKind>) -> Holder {
    match attempt {
        None => Holder::Program,
        Some(std::io::ErrorKind::ConnectionRefused) => Holder::Nobody,
        Some(_) => Holder::Unknown,
    }
}

/// One connection attempt to 127.0.0.1:port. A closed loopback port answers "refused" at once on Linux and macOS but only after the SYN retries on
/// Windows (about 2 s, measured on the owner PC: an 800 ms limit gave TimedOut), so the limit is 4 s; it is paid only when the wanted port could not be bound.
pub fn holder_of(port: u16) -> Holder {
    let address = std::net::SocketAddr::from(([127, 0, 0, 1], port));
    holder_from(match std::net::TcpStream::connect_timeout(&address, std::time::Duration::from_millis(4000)) {
        Ok(_) => None,
        Err(e) => Some(e.kind()),
    })
}

/// `<data folder>/shell-fallback-port.json`: the port the app used the last time its wanted port could not be bound, so a computer where the usual
/// port is reserved keeps ONE port (the page's chats and settings belong to the port, #3402) instead of a new random one on every start (#7244).
/// The shell alone writes it, so it never meets the host's write of shell-prefs.json.
pub fn fallback_path() -> PathBuf {
    crate::desktoplog::data_dir().join("shell-fallback-port.json")
}

/// The remembered port for this wanted port: only one saved for the same wanted port, in range, and not the wanted port itself.
pub fn parse_fallback(text: &str, wanted: u16) -> Option<u16> {
    let value: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).ok()?;
    let saved_wanted = value.get("wanted").and_then(Value::as_u64)?;
    let port = value.get("port").and_then(Value::as_u64).filter(|p| (1024..=65535).contains(p))? as u16;
    (saved_wanted == wanted as u64 && port != wanted).then_some(port)
}

pub fn fallback_text(wanted: u16, port: u16) -> String {
    format!("{{\"wanted\":{wanted},\"port\":{port}}}\n")
}

pub fn read_fallback(wanted: u16) -> Option<u16> {
    std::fs::read_to_string(fallback_path()).ok().and_then(|t| parse_fallback(&t, wanted))
}

/// Best effort: a folder that cannot be written only means the next start picks again, as before.
pub fn write_fallback(wanted: u16, port: u16) {
    let path = fallback_path();
    if let Some(dir) = path.parent() {
        let _ = std::fs::create_dir_all(dir);
    }
    let _ = std::fs::write(path, fallback_text(wanted, port));
}

/// `%41%20b` -> "A b" (a query value from the host). Bad escapes are kept as typed.
pub fn percent_decode(text: &str) -> String {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let Some(v) = std::str::from_utf8(&bytes[i + 1..i + 3]).ok().and_then(|h| u8::from_str_radix(h, 16).ok()) {
                out.push(v);
                i += 3;
                continue;
            }
        }
        out.push(if bytes[i] == b'+' { b' ' } else { bytes[i] });
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

/// The value of `key` in the query of a request path (`/shell/notify?title=..&body=..`).
pub fn query_value(path: &str, key: &str) -> Option<String> {
    let query = path.split_once('?')?.1;
    query.split('&').find_map(|pair| {
        let (k, v) = pair.split_once('=')?;
        (k == key).then(|| percent_decode(v))
    })
}

/// A short single-line text for a notification: no control characters, bounded.
pub fn clean_text(text: &str, max: usize) -> String {
    text.chars().filter(|c| !c.is_control()).take(max).collect::<String>().trim().to_string()
}

/// Cereb (patch 0083): an id the host can have made (a chat, a tool call): nothing that could change the request it is put in.
pub fn plain_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 120 && id.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '.' | ':' | '-'))
}

/// Cereb (patch 0083): what a press on the notification sends the host; None opens the window instead.
pub fn decision_of(action: Option<&str>) -> Option<&'static str> {
    match action {
        Some("approve") => Some("approve"),
        Some("deny") => Some("deny"),
        _ => None,
    }
}

/// Cereb (patch 0082): the service's commands in the tray: (identifier, the verb `launchers/service.py` knows, words).
pub const SERVICE_ITEMS: [(&str, &str, &str); 4] = [
    ("service-start", "demarrer", "Démarrer Cereb"),
    ("service-pause", "veille", "Mettre en veille"),
    ("service-restart", "redemarrer", "Redémarrer"),
    ("service-stop", "arreter", "Tout arrêter"),
];

/// Cereb (patch 0082): the tray's tooltip, from the host's answer to `/api/service`; no answer is a stack that is stopped.
pub fn service_tip(answer: Option<&str>) -> &'static str {
    let phase = answer.and_then(|text| serde_json::from_str::<Value>(text).ok()).and_then(|v| v.get("phase").and_then(Value::as_str).map(str::to_owned));
    match phase.as_deref() {
        Some("marche") => "Cereb : en marche",
        Some("demarrage") => "Cereb : démarre",
        Some("arret") => "Cereb : s'arrête",
        Some("partiel") => "Cereb : incomplet",
        _ => "Cereb : arrêté",
    }
}

/// The tray menu: (open, quit, tooltip), in the app's language.
pub fn tray_labels(language: &str) -> (&'static str, &'static str, &'static str) {
    match language {
        "zh" => ("打开 Cereb", "退出 Cereb", "Cereb"),
        "ja" => ("Cereb を開く", "Cereb を終了", "Cereb"),
        "de" => ("Cereb öffnen", "Cereb beenden", "Cereb"),
        "fr" => ("Ouvrir Cereb", "Quitter Cereb", "Cereb"),
        "es" => ("Abrir Cereb", "Salir de Cereb", "Cereb"),
        "ru" => ("Открыть Cereb", "Выйти из Cereb", "Cereb"),
        "pt" => ("Abrir o Cereb", "Sair do Cereb", "Cereb"),
        "ko" => ("Cereb 열기", "Cereb 종료", "Cereb"),
        "he" => ("פתיחת Cereb", "יציאה מ-Cereb", "Cereb"),
        _ => ("Open Cereb", "Quit Cereb", "Cereb"),
    }
}

mod native {
    use tauri::menu::{Menu, MenuItem, PredefinedMenuItem};
    use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
    const TRAY_ID: &str = "cereb-tray";
    use tauri::{AppHandle, Manager};
    #[cfg(not(target_os = "linux"))]
    use tauri_plugin_notification::NotificationExt;

    #[cfg(windows)]
    fn set_webview_memory_low(window: &tauri::WebviewWindow, low: bool) {
        use webview2_com::Microsoft::Web::WebView2::Win32::{
            ICoreWebView2_19, COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW,
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL,
        };
        use windows_core::Interface;
        let level = if low {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_LOW
        } else {
            COREWEBVIEW2_MEMORY_USAGE_TARGET_LEVEL_NORMAL
        };
        let _ = window.with_webview(move |platform| unsafe {
            if let Ok(core) = platform.controller().CoreWebView2() {
                if let Ok(core19) = core.cast::<ICoreWebView2_19>() {
                    let _ = core19.SetMemoryUsageTargetLevel(level);
                }
            }
        });
    }

    pub fn show_main(app: &AppHandle) {
        if let Some(window) = app.get_webview_window("main") {
            #[cfg(windows)]
            set_webview_memory_low(&window, false);
            let _ = window.unminimize();
            let _ = window.show();
            let _ = window.set_focus();
        }
    }

    /// Cereb (patch 0082): a word from the tray itself, when a command was refused or could not be sent.
    fn say(app: &AppHandle, text: &str) {
        notify(app, "Cereb", text);
    }

    /// Cereb (patch 0082): run a service verb through the page's host, the one door to `launchers/service.py`. Without a host the only verb
    /// that means something is to start.
    fn service(app: &AppHandle, port: u16, verb: &'static str) {
        let app = app.clone();
        std::thread::spawn(move || {
            let body = serde_json::json!({ "verb": verb }).to_string();
            let sent = crate::http_request_body("POST", &format!("http://127.0.0.1:{port}/api/service"), &[("x-strata-client", "window"), ("content-type", "application/json")], Some(&body));
            match sent {
                Ok((_, text)) => {
                    let said: serde_json::Value = serde_json::from_str(&text).unwrap_or_default();
                    if said.get("ok") != Some(&serde_json::Value::Bool(true)) {
                        say(&app, said.get("error").and_then(|e| e.as_str()).unwrap_or("La commande a échoué."));
                    }
                }
                Err(_) if verb == "demarrer" => {
                    if !crate::wake_stack() {
                        say(&app, "Cereb n'a pas pu être démarré.");
                    }
                }
                Err(_) => say(&app, "Cereb est déjà arrêté."),
            }
            tell(&app, port);
        });
    }

    /// Cereb (patch 0082): the state in the tooltip.
    fn tell(app: &AppHandle, port: u16) {
        let answer = crate::http_request_body("GET", &format!("http://127.0.0.1:{port}/api/service"), &[("x-strata-client", "window")], None).ok();
        if let Some(tray) = app.tray_by_id(TRAY_ID) {
            let _ = tray.set_tooltip(Some(super::service_tip(answer.as_ref().map(|(_, text)| text.as_str()))));
        }
    }

    /// Cereb (patch 0082): the tray of a window that commands the whole stack, there as long as the application runs.
    pub fn service_tray(app: &AppHandle, port: u16) {
        let built = (|| -> tauri::Result<()> {
            let menu = Menu::new(app)?;
            menu.append(&MenuItem::with_id(app, "open", "Ouvrir la fenêtre", true, None::<&str>)?)?;
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            for (id, _, words) in super::SERVICE_ITEMS {
                menu.append(&MenuItem::with_id(app, id, words, true, None::<&str>)?)?;
            }
            menu.append(&PredefinedMenuItem::separator(app)?)?;
            menu.append(&MenuItem::with_id(app, "quit", "Fermer l'application (Cereb continue)", true, None::<&str>)?)?;
            let mut builder = TrayIconBuilder::with_id(TRAY_ID).tooltip("Cereb").menu(&menu).show_menu_on_left_click(false)
                .on_menu_event(move |app, event| match event.id().as_ref() {
                    "open" => show_main(app),
                    "quit" => app.exit(0),
                    id => {
                        if let Some((_, verb, _)) = super::SERVICE_ITEMS.iter().find(|item| item.0 == id) {
                            service(app, port, verb);
                        }
                    }
                })
                .on_tray_icon_event(|tray, event| {
                    if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                        show_main(tray.app_handle());
                    }
                });
            if let Some(icon) = app.default_window_icon() {
                builder = builder.icon(icon.clone());
            }
            builder.build(app)?;
            Ok(())
        })();
        if built.is_ok() {
            let app = app.clone();
            std::thread::spawn(move || loop {
                tell(&app, port);
                std::thread::sleep(std::time::Duration::from_secs(30));
            });
        }
    }

    /// Cereb (patch 0083): Windows drops, without a word, the notification of a program it has no name for. The installer's shortcut gave one;
    /// Cereb's own shortcuts do not, so the application gives it itself.
    #[cfg_attr(not(windows), allow(unused_variables))]
    pub fn register_app_id(app: &AppHandle) {
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            let key = format!(r"HKCU\Software\Classes\AppUserModelId\{}", app.config().identifier);
            let _ = std::process::Command::new("reg").args(["add", &key, "/v", "DisplayName", "/t", "REG_SZ", "/d", "Cereb", "/f"]).creation_flags(0x0800_0000).status();
        }
    }

    /// Cereb (patch 0083): the notification of a call that waits, answered from it. "Autoriser une fois" is there only when all that would run
    /// is written on it; there is no "always" here.
    #[cfg(windows)]
    pub fn ask(app: &AppHandle, port: u16, title: &str, body: &str, chat: String, call: String, key: String, whole: bool) -> bool {
        let mut toast = tauri_winrt_notification::Toast::new(&app.config().identifier).title(title).text1(body);
        if whole {
            toast = toast.add_button("Autoriser une fois", "approve");
        }
        let handle = app.clone();
        toast.add_button("Refuser", "deny").add_button("Ouvrir", "open")
            .on_activated(move |action| {
                let sent = super::decision_of(action.as_deref()).filter(|decision| *decision == "deny" || whole).and_then(|decision| {
                    let body = serde_json::json!({ "sessionId": chat, "toolId": call, "approvalKey": key, "decision": decision }).to_string();
                    crate::http_request_body("POST", &format!("http://127.0.0.1:{port}/api/chat/approval"), &[("x-strata-client", "window"), ("content-type", "application/json")], Some(&body)).ok()
                });
                // Not answered from here (Open, or a call that no longer waits): the conversation says where it stands.
                if !sent.is_some_and(|(status, _)| status.contains(" 200")) {
                    show_main(&handle);
                }
                Ok(())
            })
            .show().is_ok()
    }

    #[cfg(not(windows))]
    pub fn ask(app: &AppHandle, _port: u16, title: &str, body: &str, _chat: String, _call: String, _key: String, _whole: bool) -> bool {
        notify(app, title, body)
    }

    /// Cereb: closing the window of a stack leaves it behind the tray above, when the person asked for that.
    pub fn hide_to_service_tray(app: &AppHandle) -> bool {
        app.tray_by_id(TRAY_ID).is_some() && hide_main(app)
    }

    pub fn hide_main(app: &AppHandle) -> bool {
        let Some(window) = app.get_webview_window("main") else { return false; };
        if window.hide().is_err() { return false; }
        #[cfg(windows)]
        set_webview_memory_low(&window, true);
        true
    }

    /// Apply start-minimized on launch (#12318): hide into tray when tray + minimize-to-tray are active,
    /// otherwise show and minimize to taskbar so the window is never stranded invisible without a tray icon.
    pub fn apply_start_minimized(app: &AppHandle, minimize_to_tray: bool) {
        if minimize_to_tray && crate::tray::hide(app) {
            return;
        }
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.show();
            let _ = window.minimize();
        }
    }

    #[cfg(not(target_os = "linux"))]
    /// Show a desktop notification; a hidden or minimised window also asks for attention (the taskbar button flashes).
    pub fn notify(app: &AppHandle, title: &str, body: &str) -> bool {
        if title.is_empty() {
            return false;
        }
        if let Some(window) = app.get_webview_window("main") {
            let hidden = !window.is_visible().unwrap_or(true) || window.is_minimized().unwrap_or(false);
            if hidden {
                let _ = window.request_user_attention(Some(tauri::UserAttentionType::Informational));
            }
        }
        app.notification().builder().title(title).body(body).show().is_ok()
    }
}

#[cfg(not(target_os = "linux"))]
pub use native::{apply_start_minimized, ask, hide_to_service_tray, notify, register_app_id, service_tray};
pub use native::{hide_main, show_main};

/// Pure formatting helpers for OS login autostart entries (tested without touching the host machine).
pub fn windows_autostart_args(exe: &str, enabled: bool) -> Vec<String> {
    if enabled {
        vec![
            "add".into(),
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run".into(),
            "/v".into(),
            "Strata".into(),
            "/t".into(),
            "REG_SZ".into(),
            "/d".into(),
            format!("\"{exe}\""),
            "/f".into(),
        ]
    } else {
        vec![
            "delete".into(),
            r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run".into(),
            "/v".into(),
            "Strata".into(),
            "/f".into(),
        ]
    }
}

pub fn macos_launchagent_plist(exe: &str) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key><string>io.strata.desktop</string>\n  <key>ProgramArguments</key><array><string>{exe}</string></array>\n  <key>RunAtLoad</key><true/>\n</dict>\n</plist>\n"
    )
}

pub fn linux_desktop_entry(exe: &str) -> String {
    format!("[Desktop Entry]\nType=Application\nName=Strata\nExec=\"{exe}\"\nX-GNOME-Autostart-enabled=true\n")
}

/// Register or unregister Strata to start when the user logs in.
pub fn apply_autostart(enabled: bool) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let exe_str = exe.to_string_lossy().into_owned();
    #[cfg(target_os = "windows")]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let args = windows_autostart_args(&exe_str, enabled);
        let status = std::process::Command::new("reg.exe")
            .args(&args)
            .creation_flags(CREATE_NO_WINDOW)
            .status()
            .map_err(|e| e.to_string())?;
        // Deleting an absent Run entry returns exit code 1 on Windows; treat unregister as idempotent.
        if !status.success() && enabled {
            return Err(format!("reg.exe exited with {}", status));
        }
        Ok(())
    }
    #[cfg(target_os = "macos")]
    {
        let home = std::env::var_os("HOME").ok_or_else(|| "HOME is not set".to_string())?;
        let path = PathBuf::from(home).join("Library/LaunchAgents/io.strata.desktop.plist");
        if enabled {
            if let Some(dir) = path.parent() { std::fs::create_dir_all(dir).map_err(|e| e.to_string())?; }
            std::fs::write(&path, macos_launchagent_plist(&exe_str)).map_err(|e| e.to_string())
        } else {
            let _ = std::fs::remove_file(&path);
            Ok(())
        }
    }
    #[cfg(target_os = "linux")]
    {
        let base = std::env::var_os("XDG_CONFIG_HOME")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .ok_or_else(|| "HOME is not set".to_string())?;
        let path = base.join("autostart/strata.desktop");
        if enabled {
            if let Some(dir) = path.parent() { std::fs::create_dir_all(dir).map_err(|e| e.to_string())?; }
            std::fs::write(&path, linux_desktop_entry(&exe_str)).map_err(|e| e.to_string())
        } else {
            let _ = std::fs::remove_file(&path);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_file_gives_choices_and_anything_wrong_is_the_default() {
        assert_eq!(parse_prefs(""), Prefs::default());
        assert_eq!(parse_prefs("{ not json"), Prefs::default());
        let p = parse_prefs(r#"{"port":47900,"tray":true,"language":"de"}"#);
        assert_eq!((p.port, p.tray, p.language.as_str()), (47900, true, "de"));
        assert_eq!(parse_prefs("\u{feff}{\"port\":47900}").port, 47900);
        assert_eq!(parse_prefs(r#"{"port":80}"#).port, 0, "a port below 1024 is not used");
        assert_eq!(parse_prefs(r#"{"port":70000}"#).port, 0);
        assert_eq!(parse_prefs(r#"{"port":"47831"}"#).port, 0, "a text is not a number");
        assert_eq!(parse_prefs(r#"{"tray":"yes","language":"xx"}"#), Prefs::default());
        let g = parse_prefs(r#"{"windowDrawing":"gpu","windowDrawingFallback":false}"#);
        assert_eq!(g.window_drawing, WindowDrawing::Gpu);
        assert!(!g.window_drawing_fallback);
        let c = parse_prefs(r#"{"windowDrawing":"cpu","windowDrawingFallback":true}"#);
        assert_eq!(c.window_drawing, WindowDrawing::Cpu);
        assert!(c.window_drawing_fallback);
        assert_eq!(parse_prefs(r#"{"windowDrawing":"invalid"}"#).window_drawing, WindowDrawing::Auto);
        assert!(!parse_prefs("{}").start_minimized);
        assert!(parse_prefs(r#"{"startMinimized":true}"#).start_minimized);
        assert!(start_minimized_requested(&["strata".into(), "--minimized".into()], &Prefs::default()));
        assert!(start_minimized_requested(&["strata".into(), "--start-minimized".into()], &Prefs::default()));
        assert!(start_minimized_requested(&["strata".into()], &Prefs { start_minimized: true, ..Prefs::default() }));
        assert!(!start_minimized_requested(&["strata".into()], &Prefs::default()));
    }

    #[test]
    fn window_drawing_fallback_preserves_other_shell_prefs() {
        let updated = with_window_drawing_fallback(r#"{"port":47900,"tray":true,"language":"de","autoStart":true}"#);
        let parsed = parse_prefs(&updated);
        assert_eq!(parsed.port, 47900);
        assert!(parsed.tray);
        assert_eq!(parsed.language, "de");
        assert_eq!(parsed.window_drawing, WindowDrawing::Cpu);
        assert!(parsed.window_drawing_fallback);
        let raw: Value = serde_json::from_str(&updated).unwrap();
        assert_eq!(raw.get("autoStart").and_then(Value::as_bool), Some(true));
        let from_empty = parse_prefs(&with_window_drawing_fallback(""));
        assert_eq!(from_empty.window_drawing, WindowDrawing::Cpu);
        assert!(from_empty.window_drawing_fallback);
    }

    #[test]
    fn the_wanted_port_is_the_choice_or_the_usual_one() {
        assert_eq!(wanted_port(&Prefs::default(), 47831), 47831);
        assert_eq!(wanted_port(&Prefs { port: 47900, ..Prefs::default() }, 47831), 47900);
        assert_eq!(busy_notice(47831, 51234), "busy:47831:51234");
    }

    #[test]
    fn a_reserved_port_is_told_from_a_busy_one_by_what_a_connection_gives() {
        use std::io::ErrorKind;
        assert_eq!(reserved_notice(47831, 30159), "reserved:47831:30159");
        assert_eq!(holder_from(None), Holder::Program, "somebody answered: in use");
        assert_eq!(holder_from(Some(ErrorKind::ConnectionRefused)), Holder::Nobody, "nobody listens: the system keeps the port back");
        assert_eq!(holder_from(Some(ErrorKind::TimedOut)), Holder::Unknown, "a firewall that drops is not told apart");
        assert_eq!(holder_from(Some(ErrorKind::PermissionDenied)), Holder::Unknown);
    }

    #[test]
    fn a_listening_port_is_a_program_and_a_closed_one_is_nobody() {
        let listener = std::net::TcpListener::bind(("127.0.0.1", 0)).unwrap();
        let open = listener.local_addr().unwrap().port();
        assert_eq!(holder_of(open), Holder::Program);
        drop(listener);
        assert_eq!(holder_of(open), Holder::Nobody);
    }

    #[test]
    fn the_fallback_port_is_kept_for_the_port_it_replaced() {
        let text = fallback_text(47831, 30159);
        assert_eq!(parse_fallback(&text, 47831), Some(30159));
        assert_eq!(parse_fallback(&text, 47900), None, "a different wanted port (the person changed it) forgets it");
        assert_eq!(parse_fallback(&fallback_text(47831, 47831), 47831), None, "never the wanted port itself");
        assert_eq!(parse_fallback(&fallback_text(47831, 80), 47831), None, "below 1024 is not used");
        assert_eq!(parse_fallback("{ not json", 47831), None);
        assert_eq!(parse_fallback("{\"wanted\":47831}", 47831), None);
        assert_eq!(parse_fallback("\u{feff}{\"wanted\":47831,\"port\":51000}", 47831), Some(51000));
        assert_eq!(parse_fallback(r#"{"wanted":"47831","port":"51000"}"#, 47831), None, "a text is not a number");
    }

    #[test]
    fn query_values_are_decoded_and_bounded() {
        let path = "/shell/notify?title=Strata%20needs%20your%20answer&body=a%20%26%20b%3F+ok";
        assert_eq!(query_value(path, "title").as_deref(), Some("Strata needs your answer"));
        assert_eq!(query_value(path, "body").as_deref(), Some("a & b? ok"));
        assert_eq!(query_value(path, "missing"), None);
        assert_eq!(query_value("/shell/notify", "title"), None);
        assert_eq!(percent_decode("100%"), "100%");
        assert_eq!(percent_decode("%zz%41"), "%zzA");
        assert_eq!(percent_decode("%C3%A4"), "ä");
        assert_eq!(clean_text("a\nb\u{7}c", 10), "abc");
        assert_eq!(clean_text("abcdef", 3), "abc");
    }

    #[test]
    fn a_notification_answers_only_with_the_two_words_the_host_knows() {
        assert_eq!([decision_of(Some("approve")), decision_of(Some("deny")), decision_of(Some("open")), decision_of(None)], [Some("approve"), Some("deny"), None, None]);
        assert!(plain_id("s_0a1b") && plain_id("call_1-2.3:4"));
        assert!(!plain_id("") && !plain_id("a&whole=1") && !plain_id("a\r\nb") && !plain_id(&"a".repeat(121)));
    }

    #[test]
    fn the_tray_says_the_state_of_the_service_and_offers_its_four_verbs() {
        assert_eq!(service_tip(Some(r#"{"phase":"marche"}"#)), "Cereb : en marche");
        assert_eq!([service_tip(None), service_tip(Some("<html>"))], ["Cereb : arrêté"; 2]);
        assert_eq!(SERVICE_ITEMS.map(|item| item.1), ["demarrer", "veille", "redemarrer", "arreter"]);
    }

    #[test]
    fn every_language_has_tray_labels() {
        for language in LANGUAGES {
            let (open, quit, tip) = tray_labels(language);
            assert!(open.contains("Cereb") && quit.contains("Cereb") && tip == "Cereb", "{language}"); // Cereb patch 0078
            if language != "en" {
                assert_ne!(open, tray_labels("en").0, "{language}");
            }
        }
        assert_eq!(tray_labels("xx"), tray_labels("en"));
    }

    #[test]
    fn autostart_helpers_format_clean_os_entries() {
        let add = windows_autostart_args(r"C:\Program Files\Strata\Strata.exe", true);
        assert_eq!(add[0], "add");
        assert!(add.iter().any(|a| a.contains("Strata.exe")));
        let del = windows_autostart_args(r"C:\Program Files\Strata\Strata.exe", false);
        assert_eq!(del[0], "delete");
        let plist = macos_launchagent_plist("/Applications/Strata.app/Contents/MacOS/Strata");
        assert!(plist.contains("io.strata.desktop") && plist.contains("<true/>"));
        let desktop = linux_desktop_entry("/usr/bin/strata");
        assert!(desktop.contains("Exec=\"/usr/bin/strata\"") && desktop.contains("X-GNOME-Autostart-enabled=true"));
    }
}
