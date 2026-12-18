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
/// Breadcrumbs, so a failed run says how far it got even when no logs are available.
const BOOT_FILE: &str = "smoke-boot.json";

#[derive(serde::Deserialize)]
struct SmokeReport {
    ok: bool,
    #[serde(default)]
    failures: Vec<String>,
}

/// Record a stage of the smoke run. `window.eval` before the webview has a document is dropped
/// silently, so this is the only way to tell "no page" from "no report".
fn write_stage(stage: &str) {
    let body = serde_json::json!({ "stage": stage }).to_string();
    let _ = fs::write(BOOT_FILE, body);
}

fn write_report(json: &str) {
    // The filename is fixed by us (no user input), so a plain write is enough.
    let _ = fs::write(REPORT_FILE, json);
    println!("SMOKE {json}");
}

/// Called from the injected script as it progresses. If the page never reaches us, the boot
/// file stays at an `eval-*` stage, which points at the eval; if it reaches `in-page` but never
/// reports, the page itself is unhappy.
#[tauri::command]
fn smoke_stage(stage: String) {
    write_stage(&stage);
}

/// Called from the injected script with the result of the in-page checks.
#[tauri::command]
fn smoke_report(app: AppHandle, report: SmokeReport) {
    let body = serde_json::json!({ "ok": report.ok, "failures": report.failures }).to_string();
    write_stage("reported");
    write_report(&body);
    app.exit(if report.ok { 0 } else { 1 });
    std::process::exit(if report.ok { 0 } else { 1 });
}

fn main() {
    let smoke = std::env::args().any(|arg| arg == "--smoke-test");

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![smoke_report, smoke_stage])
        .setup(move |app| {
            if !smoke {
                return Ok(());
            }
            let handle = app.handle().clone();
            write_stage("started");
            std::thread::spawn(move || {
                // WebView2 can take several seconds to create its first document on a cold
                // machine, and an eval that arrives before that is thrown away. Inject the
                // checks repeatedly instead of trusting one fixed delay; the script itself
                // also waits for the app, and the first report wins because it exits.
                for attempt in 1..=25 {
                    std::thread::sleep(Duration::from_millis(1200));
                    match handle.get_webview_window("main") {
                        Some(window) => {
                            write_stage(&format!("eval-{attempt}"));
                            let _ = window.eval(SMOKE_SCRIPT);
                        }
                        None => {
                            write_report(
                                "{\"ok\":false,\"failures\":[\"the main window did not exist\"]}",
                            );
                            std::process::exit(2);
                        }
                    }
                }
                // Watchdog: never let a hung run sit on a CI runner.
                write_report("{\"ok\":false,\"failures\":[\"timed out waiting for the page to report\"]}");
                std::process::exit(2);
            });
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("failed to start Cheque Printer");
}
