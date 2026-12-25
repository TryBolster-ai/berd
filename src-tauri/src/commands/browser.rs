//! How HQ's screens show web pages, see services/browser. They get nothing of a page back
//! here: what is told of it goes to the channel that `connect_browser` was given.
//!
//! Every command is `async`. Tauri runs a plain one on the main thread, and there it would
//! wait for an answer that only the main thread can give: HQ would stand still for good.

use crate::services::browser::{Browser, BrowserEvent, Move, PageView, Shown, Spot, Target, View};
use std::sync::Arc;
use std::time::Duration;
use tauri::ipc::{Channel, Response};
use tauri::webview::{PageLoadEvent, PageLoadPayload};
use tauri::{AppHandle, Manager, Webview, WebviewWindow};
use tokio::sync::oneshot;

/// The one window that shows pages. HQ's small windows have no place for them.
const MAIN: &str = "main";

/// Whether pages can be shown here, and where their news goes. A second call takes over from
/// the first and closes every page, because the screens that knew them are gone.
#[tauri::command]
pub async fn connect_browser(
    webview: WebviewWindow,
    events: Channel<BrowserEvent>,
) -> Result<bool, String> {
    only_from_main(webview.label())?;
    let browser = all_pages(&webview);
    let (tell, told) = oneshot::channel();
    webview
        .with_webview(move |hq| {
            let _ = tell.send(browser.connect(PageView::hq(&hq), events));
        })
        .map_err(|error| error.to_string())?;
    told.await.map_err(|_| WINDOW_IS_GONE.to_string())
}

/// Opens a page. An id that is open already gets the new target.
#[tauri::command]
pub async fn open_browser_page(
    webview: WebviewWindow,
    page: String,
    target: Target,
    spot: Spot,
) -> Result<(), String> {
    on_main(webview, move |browser| browser.open(&page, target, spot)).await
}

#[tauri::command]
pub async fn place_browser_page(
    webview: WebviewWindow,
    page: String,
    spot: Spot,
) -> Result<(), String> {
    on_main(webview, move |browser| browser.place(&page, spot)).await
}

#[tauri::command]
pub async fn move_browser_page(
    webview: WebviewWindow,
    page: String,
    to: Move,
) -> Result<(), String> {
    on_main(webview, move |browser| browser.go(&page, to)).await
}

/// Gives a shown page the keyboard, as when the person pressed Return in the address field.
#[tauri::command]
pub async fn focus_browser_page(webview: WebviewWindow, page: String) -> Result<(), String> {
    on_main(webview, move |browser| {
        browser.focus(&page);
        Ok(())
    })
    .await
}

/// A PNG of what is visible, in the screen's own pixels. A page that hangs never gives one, and
/// the person waits for it, so it is given up soon.
#[tauri::command]
pub async fn take_picture(webview: WebviewWindow, of: Shown) -> Result<Response, String> {
    let (tell, told) = oneshot::channel();
    on_main(webview, move |browser| browser.take_picture(of, tell)).await?;
    match tokio::time::timeout(PICTURE_TAKES_AT_MOST, told).await {
        Ok(Ok(png)) => png.map(Response::new),
        // Closed in the meantime, or it hangs.
        Ok(Err(_)) | Err(_) => Err("This page does not answer".to_string()),
    }
}

/// Closing one that is gone is fine.
#[tauri::command]
pub async fn close_browser_page(webview: WebviewWindow, page: String) -> Result<(), String> {
    on_main(webview, move |browser| {
        browser.close(&page);
        Ok(())
    })
    .await
}

/// Everything websites stored on this computer, sign-ins too. Then the open pages load again:
/// they would go on showing what they had, and look as if nothing had happened.
#[tauri::command]
pub async fn clear_browser_data(webview: WebviewWindow) -> Result<(), String> {
    let (tell, told) = oneshot::channel();
    on_main(webview.clone(), move |_| {
        PageView::forget_everything(tell);
        Ok(())
    })
    .await?;
    told.await.map_err(|_| WINDOW_IS_GONE.to_string())??;
    on_main(webview, |browser| {
        browser.load_all_again();
        Ok(())
    })
    .await
}

/// When HQ's own page loads again its screens forget the pages, so the pages go too.
pub fn on_page_load(webview: &Webview, payload: &PageLoadPayload<'_>) {
    if webview.label() == MAIN && payload.event() == PageLoadEvent::Started {
        close_all(webview.app_handle());
    }
}

/// Also when HQ's window closes, and when HQ ends.
pub fn close_all(app: &AppHandle) {
    app.state::<Arc<Browser>>().disconnect();
}

const PICTURE_TAKES_AT_MOST: Duration = Duration::from_secs(2);
const WINDOW_IS_GONE: &str = "HQ's window is gone.";

/// Does it on the main thread, where web views live, and waits here for the answer.
async fn on_main<T: Send + 'static>(
    webview: WebviewWindow,
    work: impl FnOnce(&Arc<Browser>) -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    only_from_main(webview.label())?;
    let browser = all_pages(&webview);
    let connection = browser.connection();
    let (tell, told) = oneshot::channel();
    webview
        .run_on_main_thread(move || {
            let _ = tell.send(browser.under(connection).and_then(work));
        })
        .map_err(|error| error.to_string())?;
    told.await.map_err(|_| WINDOW_IS_GONE.to_string())?
}

fn all_pages(webview: &WebviewWindow) -> Arc<Browser> {
    webview.state::<Arc<Browser>>().inner().clone()
}

fn only_from_main(label: &str) -> Result<(), String> {
    if label == MAIN {
        Ok(())
    } else {
        Err("Not from this window".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::only_from_main;

    #[test]
    fn only_the_main_window_may_show_pages() {
        assert!(only_from_main("main").is_ok());
        for label in ["", "Main", "voice-buddy", "session-1"] {
            assert_eq!(
                only_from_main(label),
                Err("Not from this window".to_string())
            );
        }
    }

    /// Tauri gives an ordinary command to the main thread, see the top of this file. No type
    /// can say it.
    #[test]
    fn no_command_waits_on_the_main_thread() {
        let source = include_str!("browser.rs");
        let commands: Vec<_> = source
            .split("\n#[tauri::command]\n")
            .skip(1)
            .map(|after| after.lines().next().unwrap())
            .collect();
        assert_eq!(commands.len(), 8, "{commands:?}");
        for command in commands {
            assert!(command.starts_with("pub async fn "), "{command}");
        }
    }
}
