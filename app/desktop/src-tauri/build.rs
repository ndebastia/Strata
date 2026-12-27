/// Cereb patch 0078: Windows reads the program's name in its version resource (Task Manager, notifications). `productName` stays
/// "Strata", the install folder and the registry key, so an update finds the app it replaces.
fn main() {
    let mut config: serde_json::Value =
        std::env::var("TAURI_CONFIG").ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_else(|| serde_json::json!({}));
    config["productName"] = "Cereb".into();
    std::env::set_var("TAURI_CONFIG", config.to_string());
    tauri_build::build()
}
