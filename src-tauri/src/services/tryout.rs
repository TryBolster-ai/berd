//! Trying a change out on this computer, before anybody else gets it.
//!
//! A project says how it is started in `.bolster/try.json` (see `tryout/plan.rs`), and HQ
//! starts exactly that in the folder of the work. The screens can only name the folder. What
//! runs is code of the project with the rights of the person, no safer than starting it by
//! hand. So the first yes is the person's, for each product and computer. After that the
//! screens also start it by themselves when a change is opened, until the person stops one.
//! It used to need a press each time.
//!
//! Nothing of it is left behind: it ends when the person stops it, when they quit the app,
//! and when the command that was started ends. A crash of the app is the exception. A
//! project's script can watch for that itself, as `scripts/try-in-hq.sh` does.

mod plan;
mod program;

use plan::Plan;
use program::Program;
use serde::Serialize;
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, MutexGuard, PoisonError};
use std::thread;
use std::time::Duration;

/// How long a program has to put itself away. A server may still have to store things.
const STOP_GRACE: Duration = Duration::from_secs(5);
/// Shorter, because the app is closing and the person waits for it.
const QUIT_GRACE: Duration = Duration::from_secs(2);

#[derive(Clone, Copy, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum TryoutState {
    /// On its way. The first time a project may have to get and build a lot.
    Starting,
    /// Its address answers.
    Running,
    /// It ended by itself. The log says why.
    Stopped,
}

#[derive(Clone, Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Tryout {
    pub url: String,
    pub state: TryoutState,
    /// The end of what it printed.
    pub log: String,
}

/// Why it was not started. The screens used to get only the sentence, and could then offer
/// nothing but to try again. Which case it is can only be told here: this knows what else is
/// being tried, over all products, and Vite's usual port is the same everywhere.
#[derive(Clone, Debug, Default, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct NotStarted {
    /// A sentence for the person. Screens from before the rest of this was there find it here.
    pub message: String,
    /// Another change is being tried at this address: its folder, written as the screens gave
    /// it, so that they find the change it belongs to and can end it.
    pub other_folder: Option<String>,
    /// A program that was not started here answers at this address.
    pub taken_url: Option<String>,
}

impl From<String> for NotStarted {
    fn from(message: String) -> Self {
        Self {
            message,
            ..Self::default()
        }
    }
}

struct Running {
    /// The folder as the screens wrote it.
    folder: String,
    plan: Plan,
    program: Program,
}

impl Running {
    fn has_ended(&self) -> bool {
        self.program.has_ended()
    }

    fn as_seen(&self) -> Tryout {
        // First whether it ended: another program could answer at the address since then.
        let state = if self.has_ended() {
            TryoutState::Stopped
        } else if self.plan.answers() {
            TryoutState::Running
        } else {
            TryoutState::Starting
        };
        Tryout {
            url: self.plan.url.clone(),
            state,
            log: self.program.log(),
        }
    }
}

#[derive(Default)]
struct Started {
    by_folder: HashMap<PathBuf, Arc<Running>>,
    /// Nothing starts any more, or it would outlive the app.
    is_quitting: bool,
}

/// What is being tried out: at most one per folder.
#[derive(Default)]
pub struct Tryouts {
    started: Mutex<Started>,
    /// One start or stop at a time. Someone who presses stop while it starts must not be
    /// left with it running, and a new start waits until the old one has let go of its port.
    turn: tokio::sync::Mutex<()>,
}

impl Tryouts {
    /// Whether this project says how it is tried. Not whether that makes sense: `start`
    /// tells the person what is wrong with it.
    pub fn is_offered(folder: &str) -> bool {
        existing(folder).is_ok_and(|folder| Plan::is_there(&folder))
    }

    /// Starts it, or gives the one that already runs for this folder.
    ///
    /// @param environment is only asked for when something really starts, since the first
    ///   time it takes a while
    pub async fn start<F>(
        &self,
        folder: &str,
        environment: impl FnOnce() -> F,
    ) -> Result<Tryout, NotStarted>
    where
        F: std::future::Future<Output = Vec<(String, String)>>,
    {
        let written = folder.to_string();
        let folder = existing(folder)?;
        let _turn = self.turn.lock().await;
        if let Some(running) = self.find(&folder).filter(|r| !r.has_ended()) {
            return Ok(running.as_seen());
        }
        let plan = Plan::of(&folder)?;
        let environment = environment().await;

        let mut started = self.started();
        if started.is_quitting {
            return Err("Bolster HQ is closing".to_string().into());
        }
        if let Some(why_not) = who_is_there(&started, &plan) {
            return Err(why_not);
        }
        let program = Program::start(&folder, &plan.run, environment)?;
        log::info!("[tryout] started {:?} in {}", plan.run, folder.display());
        let running = Arc::new(Running {
            folder: written,
            plan,
            program,
        });
        started.by_folder.insert(folder, running.clone());
        drop(started);
        Ok(running.as_seen())
    }

    /// None when nothing was started for this folder, or it was stopped.
    pub fn get(&self, folder: &str) -> Option<Tryout> {
        // A folder that is gone by now is still the one it was started for.
        let folder = existing(folder).unwrap_or_else(|_| PathBuf::from(folder));
        self.find(&folder).map(|running| running.as_seen())
    }

    pub async fn stop(&self, folder: &str) -> Result<(), String> {
        let folder = existing(folder).unwrap_or_else(|_| PathBuf::from(folder));
        let _turn = self.turn.lock().await;
        let Some(running) = self.find(&folder) else {
            return Ok(());
        };
        tokio::task::spawn_blocking(move || running.program.stop(STOP_GRACE))
            .await
            .map_err(|error| error.to_string())?;
        // Not before it has ended, so that quitting meanwhile still knows about it.
        self.started().by_folder.remove(&folder);
        Ok(())
    }

    /// For when the app quits. Waits until all of it has ended.
    pub fn stop_all(&self) {
        let all: Vec<_> = {
            let mut started = self.started();
            started.is_quitting = true;
            started.by_folder.values().cloned().collect()
        };
        thread::scope(|scope| {
            for running in &all {
                scope.spawn(|| running.program.stop(QUIT_GRACE));
            }
        });
    }

    fn find(&self, folder: &Path) -> Option<Arc<Running>> {
        self.started().by_folder.get(folder).cloned()
    }

    fn started(&self) -> MutexGuard<'_, Started> {
        // What is started must be stopped, also after something else here went wrong.
        self.started.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

/// One folder can be written in many ways, and must not be tried twice because of that.
fn existing(folder: &str) -> Result<PathBuf, String> {
    let path = Path::new(folder);
    if !path.is_absolute() || !path.is_dir() {
        return Err(format!("There is no folder {folder}"));
    }
    dunce::canonicalize(path).map_err(|error| error.to_string())
}

/// Why nothing can be started at this address. Whatever answers there would pass for the
/// change. It is said and not ended, because it is somebody else's program, or work that the
/// person is just looking at.
fn who_is_there(started: &Started, plan: &Plan) -> Option<NotStarted> {
    let other = started
        .by_folder
        .iter()
        .find(|(_, running)| !running.has_ended() && running.plan.port() == plan.port());
    if let Some((path, running)) = other {
        return Some(NotStarted {
            message: format!(
                "Another change is being tried at {} right now, the one in “{}”. Stop that one first",
                plan.url,
                path.file_name().unwrap_or_default().to_string_lossy()
            ),
            other_folder: Some(running.folder.clone()),
            taken_url: None,
        });
    }
    plan.answers().then(|| NotStarted {
        message: format!(
            "Another program on this computer already uses {}. Close it and try again",
            plan.url
        ),
        other_folder: None,
        taken_url: Some(plan.url.clone()),
    })
}

#[cfg(all(test, unix))]
mod tests;
