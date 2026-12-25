//! One program that was started to try a project out: what it prints, whether it still runs,
//! and its end.

use crate::services::ansi::strip_ansi;
use crate::services::process::{apply_no_window, stop_process_tree};
use std::io::Read;
use std::path::Path;
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex, PoisonError};
use std::thread;
use std::time::{Duration, Instant};

const MAX_LOG_BYTES: usize = 64 * 1024;
/// For what a program that ended by itself left running, and for its last words.
const LEFTOVER_GRACE: Duration = Duration::from_secs(1);
const POLL_INTERVAL: Duration = Duration::from_millis(25);

pub(super) struct Program {
    id: u32,
    log: Arc<Mutex<Log>>,
    has_ended: Arc<AtomicBool>,
}

impl Program {
    /// @param run the program and what it is given
    pub fn start(
        folder: &Path,
        run: &[String],
        environment: Vec<(String, String)>,
    ) -> Result<Self, String> {
        let (program, arguments) = run.split_first().ok_or("There is no program to start")?;
        let mut command = Command::new(program);
        command
            .args(arguments)
            .current_dir(folder)
            .env_clear()
            .envs(environment)
            // The log is read here and not in a terminal.
            .env("NO_COLOR", "1")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());
        // A group of its own, so that it can be ended with everything it starts.
        #[cfg(unix)]
        std::os::unix::process::CommandExt::process_group(&mut command, 0);
        apply_no_window(&mut command);
        let mut child = command
            .spawn()
            .map_err(|error| format!("“{program}” could not be started: {error}"))?;

        let id = child.id();
        let log = Arc::new(Mutex::new(Log::default()));
        let has_ended = Arc::new(AtomicBool::new(false));
        // Nothing is ever sent. It is over once every reader has dropped its end.
        let (reading, all_read) = channel::<()>();
        keep(child.stdout.take(), &log, &reading);
        keep(child.stderr.take(), &log, &reading);
        drop(reading);

        let (its_log, its_end) = (log.clone(), has_ended.clone());
        thread::spawn(move || {
            let status = child.wait();
            // The command is the tryout. A server that it left behind would hold the port,
            // and nobody would know why.
            stop_process_tree(id, LEFTOVER_GRACE);
            let _ = all_read.recv_timeout(LEFTOVER_GRACE);
            let how = match status {
                Ok(status) => status.to_string(),
                Err(error) => error.to_string(),
            };
            log::info!("[tryout] {id} ended: {how}");
            lock(&its_log).add(format!("\nEnded ({how})\n").as_bytes());
            its_end.store(true, Ordering::Release);
        });
        Ok(Self { id, log, has_ended })
    }

    pub fn has_ended(&self) -> bool {
        self.has_ended.load(Ordering::Acquire)
    }

    pub fn log(&self) -> String {
        lock(&self.log).text()
    }

    /// Ends it and all it started, and waits for that. Its port is free afterwards.
    pub fn stop(&self, grace: Duration) {
        // The system gives the id to another program some time after this one has ended.
        if self.has_ended() {
            return;
        }
        stop_process_tree(self.id, grace);
        let deadline = Instant::now() + LEFTOVER_GRACE * 2;
        while !self.has_ended() && Instant::now() < deadline {
            thread::sleep(POLL_INTERVAL);
        }
    }
}

fn keep(stream: Option<impl Read + Send + 'static>, log: &Arc<Mutex<Log>>, reading: &Sender<()>) {
    let Some(mut stream) = stream else {
        return;
    };
    let (log, reading) = (log.clone(), reading.clone());
    thread::spawn(move || {
        let _reading = reading;
        let mut buffer = [0_u8; 8192];
        while let Ok(length) = stream.read(&mut buffer) {
            if length == 0 {
                break;
            }
            lock(&log).add(&buffer[..length]);
        }
    });
}

fn lock(log: &Mutex<Log>) -> std::sync::MutexGuard<'_, Log> {
    log.lock().unwrap_or_else(PoisonError::into_inner)
}

/// The end of what a program printed. A server can print for days.
#[derive(Default)]
struct Log {
    bytes: Vec<u8>,
    is_cut: bool,
}

impl Log {
    fn add(&mut self, printed: &[u8]) {
        self.bytes.extend_from_slice(printed);
        if self.bytes.len() > MAX_LOG_BYTES {
            self.bytes.drain(..self.bytes.len() - MAX_LOG_BYTES);
            self.is_cut = true;
        }
    }

    fn text(&self) -> String {
        let mut bytes = self.bytes.as_slice();
        if self.is_cut {
            // It starts somewhere in a line, maybe in the middle of a letter.
            let first_line = bytes.iter().position(|byte| *byte == b'\n');
            bytes = &bytes[first_line.map_or(0, |at| at + 1)..];
        }
        let text = String::from_utf8_lossy(bytes);
        let lines: Vec<String> = text.lines().map(strip_ansi).collect();
        lines.join("\n").trim().to_string()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_end_of_a_long_log() {
        let mut log = Log::default();
        log.add(b"\x1b[32mready\x1b[0m\r\n\nnext\n");
        assert_eq!(log.text(), "ready\n\nnext");
        for number in 0..20_000 {
            log.add(format!("line ä {number}\n").as_bytes());
        }
        let text = log.text();
        assert!(log.bytes.len() <= MAX_LOG_BYTES && text.len() <= MAX_LOG_BYTES);
        assert!(text.starts_with("line ä "));
        assert!(text.ends_with("line ä 19999"));
    }
}
