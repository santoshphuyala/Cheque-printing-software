// Release builds are GUI apps: no console window on Windows (the smoke report goes to a file).
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

//! Desktop shell for Cheque Printer.
//!
//! The app is the same plain HTML/CSS/JS as the browser version; Tauri only gives it a window
//! and embeds the files in the binary. Using the platform webview (WebView2 on Windows,
//! WKWebView on macOS) is what keeps the installer a few megabytes.
//!
//! `--smoke-test` is used by CI to prove the packaged app really works: it drives the page and
//! writes `smoke-report.json`, exiting non-zero if anything is wrong.

use std::fs;
use std::time::Duration;
use tauri::{AppHandle, Manager};

/// Injected into the page when `--smoke-test` is set. Kept as a file so it stays readable.
const SMOKE_SCRIPT: &str = include_str!("../smoke.js");
const REPORT_FILE: &str = "smoke-report.json";

#[derive(serde::Deserialize)]
struct SmokeReport {
    ok: bool,
    #[serde(default)]
    failures: Vec<String>,
}

fn write_report(json: &str) {
    // The filename is fixed by us (no user input), so a plain write is enough.
    let _ = fs::write(REPORT_FILE, json);
    println!("SMOKE {json}");
}

/// Called from the injected script with the result of the in-page checks.
#[tauri::command]
fn smoke_report(app: AppHandle, report: SmokeReport) {
    let body = serde_json::json!({ "ok": report.ok, "failures": report.failures }).to_string();
    write_report(&body);
    app.exit(if report.ok { 0 } else { 1 });
    std::process::exit(if report.ok { 0 } else { 1 });
}

fn main() {
    let smoke = std::env::args().any(|arg| arg == "--smoke-test");

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![smoke_report])
        .setup(move |app| {
            if !smoke {
                return Ok(());
            }
            let handle = app.handle().clone();
            std::thread::spawn(move || {
                // Give the webview time to create the document; the script itself also waits
                // for the app to boot, so a slow start cannot produce a false failure.
                std::thread::sleep(Duration::from_millis(2500));
                if let Some(window) = handle.get_webview_window("main") {
                    let _ = window.eval(SMOKE_SCRIPT);
                } else {
                    write_report("{\"ok\":false,\"failures\":[\"the main window did not exist\"]}");
                    std::process::exit(2);
                }
                // Watchdog: never let a hung run sit on a CI runner.
                std::thread::sleep(Duration::from_secs(30));
                write_report("{\"ok\":false,\"failures\":[\"timed out waiting for the page to report\"]}");
                std::process::exit(2);
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start Cheque Printer");
}
