//! Ending a program together with everything it started.

use std::time::Duration;
#[cfg(unix)]
use std::{thread, time::Instant};

#[cfg(unix)]
const POLL_INTERVAL: Duration = Duration::from_millis(25);

/// Ends a program and all it started: asks them to, and after `grace` ends what is still
/// there. Returns once that is done, so call it where waiting is fine.
///
/// On Unix the program must have been started as the first of a process group of its own. A
/// program that leaves the group, as a daemon does, is not reached. On Windows nobody is
/// asked, because programs without a window cannot be, and what the program left behind
/// when it ended by itself is not found any more.
pub(crate) fn stop_process_tree(root: u32, grace: Duration) {
    #[cfg(unix)]
    stop_process_group(root, libc::SIGTERM, grace);
    #[cfg(windows)]
    {
        let _ = grace;
        let mut command = std::process::Command::new("taskkill");
        command.args(["/T", "/F", "/PID", &root.to_string()]);
        super::apply_no_window(&mut command);
        if let Err(error) = command.output() {
            log::warn!("Failed to stop process {root}: {error}");
        }
    }
}

/// The same with the signal that asks: a terminal hangs up instead.
#[cfg(unix)]
pub(crate) fn stop_process_group(leader: u32, signal: libc::c_int, grace: Duration) {
    // 0 and 1 mean our own group and every process there is.
    let Some(group) = i32::try_from(leader).ok().filter(|id| *id > 1) else {
        log::warn!("Cannot stop process group with invalid id {leader}");
        return;
    };

    if !signal_process_group(group, signal) {
        return;
    }

    let deadline = Instant::now() + grace;
    while process_group_exists(group) && Instant::now() < deadline {
        thread::sleep(POLL_INTERVAL);
    }

    if process_group_exists(group) {
        signal_process_group(group, libc::SIGKILL);
    }
}

#[cfg(unix)]
fn process_group_exists(group: i32) -> bool {
    // SAFETY: signal 0 only checks whether the group exists.
    let result = unsafe { libc::kill(-group, 0) };
    if result == 0 {
        return true;
    }

    std::io::Error::last_os_error().raw_os_error() == Some(libc::EPERM)
}

#[cfg(unix)]
fn signal_process_group(group: i32, signal: libc::c_int) -> bool {
    // SAFETY: `group` is above 1, so this reaches one process group only.
    let result = unsafe { libc::kill(-group, signal) };
    if result == 0 {
        return true;
    }

    let error = std::io::Error::last_os_error();
    if error.raw_os_error() != Some(libc::ESRCH) {
        log::warn!("Failed to signal process group {group}: {error}");
    }
    false
}

#[cfg(all(test, unix))]
mod tests {
    use super::*;
    use std::os::unix::process::CommandExt;
    use std::process::{Command, Stdio};

    #[test]
    fn stop_escalates_for_a_process_group_that_ignores_hup() {
        let mut child = Command::new("sh")
            .args(["-c", "trap '' HUP; while :; do sleep 1; done"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .process_group(0)
            .spawn()
            .expect("spawn HUP-ignoring process group");
        let group = child.id() as i32;

        assert!(process_group_exists(group));
        stop_process_group(child.id(), libc::SIGHUP, Duration::from_millis(750));
        child.wait().expect("reap stopped process group");
        assert!(!process_group_exists(group));
    }
}
