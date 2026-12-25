//! Running Git where arguments alone are not enough: the command reads what we give it,
//! needs Git variables of its own, says something with its exit code, or writes more than
//! anybody wants to keep. For everything else there is `git::run_git_success_async`.

use super::git::{
    git_command, has_env, run_git_success_async, trim_to_option, EnvSource,
    GIT_READ_COMMAND_TIMEOUT,
};
use crate::services::{path_env::build_extended_path_from_path, process::stop_process_tree};
use std::ffi::OsStr;
use std::future::Future;
use std::io;
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStdout};
use tokio::time::timeout;

const STOP_GRACE: Duration = Duration::from_secs(2);

pub(super) struct GitRun<'a> {
    pub path: &'a Path,
    pub args: &'a [&'a str],
    pub env: &'a [(&'a str, &'a OsStr)],
    pub input: &'a [u8],
    pub env_source: EnvSource,
    pub limit: Duration,
}

pub(super) struct GitDone<T> {
    /// What the reader made of Git's output.
    pub read: T,
    pub status: ExitStatus,
    /// What Git said to people.
    pub said: String,
}

impl GitRun<'_> {
    /// Hands Git's output to `read` while it comes. A reader that has enough can stop early,
    /// and then Git stops too. The status is that of a failure then.
    pub async fn read_with<T, F>(
        &self,
        read: impl FnOnce(BufReader<ChildStdout>) -> F,
    ) -> Result<GitDone<T>, String>
    where
        F: Future<Output = io::Result<T>>,
    {
        let mut child = self.start().await?;
        let id = child.id();
        match timeout(self.limit, self.finish(&mut child, read)).await {
            Ok(done) => done.map_err(|error| format!("Git could not be run: {error}")),
            Err(_) => {
                // Not Git alone: a hook of the project may have started a whole test run.
                if let Some(id) = id {
                    let _ = tokio::task::spawn_blocking(move || stop_process_tree(id, STOP_GRACE))
                        .await;
                }
                Err(format!(
                    "This took longer than {} and was stopped",
                    in_words(self.limit)
                ))
            }
        }
    }

    pub async fn bytes(&self) -> Result<GitDone<Vec<u8>>, String> {
        self.read_with(|mut output| async move {
            let mut bytes = Vec::new();
            output.read_to_end(&mut bytes).await?;
            Ok(bytes)
        })
        .await
    }

    async fn start(&self) -> Result<Child, String> {
        let failed = |error: io::Error| format!("Git could not be started: {error}");
        let mut command = git_command(self.path, self.args, self.limit, self.env_source)
            .await
            .map_err(failed)?;
        // An app that was not started from a terminal knows only the folders of the system.
        // Hooks and filters of a project need what people installed, such as Node or LFS.
        if !has_env(&command, "PATH") {
            command.env("PATH", build_extended_path_from_path(None));
        }
        command
            .envs(self.env.iter().copied())
            .stdin(if self.input.is_empty() {
                Stdio::null()
            } else {
                Stdio::piped()
            })
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .spawn()
            .map_err(failed)
    }

    async fn finish<T, F>(
        &self,
        child: &mut Child,
        read: impl FnOnce(BufReader<ChildStdout>) -> F,
    ) -> io::Result<GitDone<T>>
    where
        F: Future<Output = io::Result<T>>,
    {
        let (stdin, stdout, stderr) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take());
        let (Some(stdout), Some(mut stderr)) = (stdout, stderr) else {
            return Err(io::Error::other("its output is not there"));
        };
        // All at once: Git waits when nobody takes what it writes, and we would wait for it.
        let give = async move {
            if let Some(mut stdin) = stdin {
                // Git may end before it has read everything. Its status says why.
                let _ = stdin.write_all(self.input).await;
            }
        };
        let listen = async {
            let mut said = Vec::new();
            stderr.read_to_end(&mut said).await.map(|_| said)
        };
        let ((), said, read) = tokio::join!(give, listen, read(BufReader::new(stdout)));
        Ok(GitDone {
            read: read?,
            status: child.wait().await?,
            said: String::from_utf8_lossy(&said?).into_owned(),
        })
    }
}

fn in_words(limit: Duration) -> String {
    match limit.as_secs() {
        seconds if seconds < 120 => format!("{seconds} seconds"),
        seconds => format!("{} minutes", seconds / 60),
    }
}

/// The top folder of the repository, since Git lists files only from where it is called.
pub(super) async fn repo_root(path: &Path) -> Result<PathBuf, String> {
    let root = run_git_success_async(
        path,
        &["rev-parse", "--show-toplevel"],
        GIT_READ_COMMAND_TIMEOUT,
    )
    .await?;
    trim_to_option(root)
        .map(PathBuf::from)
        .ok_or_else(|| "Could not determine repository root".to_string())
}

/// Where `origin` is, without what people sometimes put in front of a web address: it can
/// be a password, and nobody who asks where a repository is needs that.
pub(super) async fn origin_url(path: &Path) -> Result<Option<String>, String> {
    // Not `git remote get-url`, which fails when there is none.
    let url = run_git_success_async(
        path,
        &["ls-remote", "--get-url", "origin"],
        GIT_READ_COMMAND_TIMEOUT,
    )
    .await?;
    let url = url.trim();
    // Git answers with the name itself when it knows no remote of that name.
    if url.is_empty() || url == "origin" {
        return Ok(None);
    }
    Ok(Some(without_sign_in(url)))
}

fn without_sign_in(url: &str) -> String {
    match url::Url::parse(url) {
        Ok(mut parsed)
            if matches!(parsed.scheme(), "http" | "https")
                && (!parsed.username().is_empty() || parsed.password().is_some()) =>
        {
            let _ = parsed.set_password(None);
            let _ = parsed.set_username("");
            parsed.to_string()
        }
        _ => url.to_string(),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::git_test_repo::TestRepo;
    use super::*;
    use crate::services::process::{pid_t_from_u32, process_is_alive};
    use tokio::io::AsyncBufReadExt;

    #[tokio::test]
    async fn ends_a_hook_that_takes_too_long_with_all_it_started() {
        let repo = TestRepo::new();
        repo.write("new.txt", "new\n");
        repo.git(&["add", "new.txt"]);
        repo.hook("pre-commit", "sleep 300 &\necho $! > ../started\nwait");
        let error = GitRun {
            path: &repo.path(),
            args: &["commit", "-m", "x"],
            env: &[],
            input: &[],
            env_source: EnvSource::Lite,
            limit: Duration::from_secs(2),
        }
        .bytes()
        .await
        .err()
        .unwrap();
        assert_eq!(error, "This took longer than 2 seconds and was stopped");
        let started = std::fs::read_to_string(repo.path().join("../started")).unwrap();
        let started = pid_t_from_u32(started.trim().parse().unwrap()).unwrap();
        assert!(!process_is_alive(started));
    }

    #[tokio::test]
    async fn stops_when_the_reader_has_enough() {
        let repo = TestRepo::new();
        repo.write("long.txt", "a line of a long file\n".repeat(200_000));
        repo.commit("long");
        let done = GitRun {
            path: &repo.path(),
            args: &["show", "HEAD:long.txt"],
            env: &[],
            input: &[],
            env_source: EnvSource::Lite,
            limit: Duration::from_secs(20),
        }
        .read_with(|output| async move { output.lines().next_line().await })
        .await
        .unwrap();
        assert_eq!(done.read.as_deref(), Some("a line of a long file"));
        assert!(!done.status.success());
    }

    #[tokio::test]
    async fn a_folder_without_a_repository_has_no_origin() {
        let folder = tempfile::tempdir().unwrap();
        assert_eq!(origin_url(folder.path()).await.unwrap(), None);
    }
}
