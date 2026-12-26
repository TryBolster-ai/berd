//! Keeps the computer awake while an agent works on it, and lets it sleep again as soon
//! as no agent is working (including while an agent waits for the person's answer).
//!
//! On macOS this runs `/usr/bin/caffeinate -i -w <pid>`: `-i` holds only an idle-system-sleep
//! assertion (the screen may still dim or turn off), and `-w <pid>` releases it by itself if
//! HQ ends or restarts for an update.

use std::process::Child;
#[cfg(target_os = "macos")]
use std::process::{Command, Stdio};
use std::sync::Mutex;

#[derive(Default)]
pub struct KeepAwake {
    child: Mutex<Option<Child>>,
}

impl KeepAwake {
    pub fn set(&self, awake: bool) -> Result<(), String> {
        let mut guard = self
            .child
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        reap_if_exited(&mut guard);

        if !awake {
            stop_child(&mut guard);
            return Ok(());
        }

        if guard.is_some() {
            return Ok(());
        }

        *guard = spawn_inhibitor()?;
        Ok(())
    }

    pub fn stop(&self) {
        let mut guard = self
            .child
            .lock()
            .unwrap_or_else(|poison| poison.into_inner());
        stop_child(&mut guard);
    }
}

impl Drop for KeepAwake {
    fn drop(&mut self) {
        self.stop();
    }
}

fn reap_if_exited(slot: &mut Option<Child>) {
    if let Some(child) = slot.as_mut() {
        if matches!(child.try_wait(), Ok(Some(_)) | Err(_)) {
            *slot = None;
        }
    }
}

fn stop_child(slot: &mut Option<Child>) {
    if let Some(mut child) = slot.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

#[cfg(target_os = "macos")]
fn spawn_inhibitor() -> Result<Option<Child>, String> {
    let pid = std::process::id().to_string();
    Command::new("/usr/bin/caffeinate")
        .args(["-i", "-w", &pid])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(Some)
        .map_err(|error| format!("Could not keep the computer awake: {error}"))
}

#[cfg(not(target_os = "macos"))]
fn spawn_inhibitor() -> Result<Option<Child>, String> {
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn starts_once_and_stops_cleanly() {
        let holder = KeepAwake::default();
        holder.set(true).expect("start keep awake");
        holder.set(true).expect("idempotent second start");
        holder.set(false).expect("stop keep awake");
        assert!(holder.child.lock().unwrap().is_none());
    }
}
