//! A real repository with a real `origin`, for the tests of what HQ does with the person's.

use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::time::Duration;
use tempfile::{tempdir, TempDir};

pub(super) struct TestRepo {
    directory: TempDir,
}

impl TestRepo {
    /// On the branch `hq/work`, started from `origin/main`, which has one file.
    pub fn new() -> Self {
        let repo = Self {
            directory: tempdir().unwrap(),
        };
        let folder = repo.directory.path();
        run(
            folder,
            &["init", "-q", "--bare", "-b", "main", "origin.git"],
        );
        run(folder, &["init", "-q", "-b", "main", "work"]);
        for (name, value) in [
            ("user.name", "Tester"),
            ("user.email", "tester@example.com"),
            ("commit.gpgSign", "false"),
            ("core.autocrlf", "false"),
            ("core.hooksPath", ".git/hooks"),
        ] {
            repo.git(&["config", name, value]);
        }
        // A test commits there as well, as somebody else. Git on a build server knows no
        // name to do that with.
        repo.origin(&["config", "user.name", "Somebody else"]);
        repo.origin(&["config", "user.email", "somebody@example.com"]);
        repo.git(&["remote", "add", "origin", "../origin.git"]);
        repo.write("first.txt", "one\ntwo\nthree\n");
        repo.commit("first");
        repo.git(&["push", "-q", "origin", "main"]);
        repo.git(&["switch", "-q", "-c", "hq/work", "origin/main"]);
        repo
    }

    pub fn path(&self) -> PathBuf {
        self.directory.path().join("work")
    }

    pub fn as_text(&self) -> String {
        self.path().to_str().unwrap().to_string()
    }

    pub fn write(&self, file: &str, text: impl AsRef<[u8]>) {
        let path = self.path().join(file);
        fs::create_dir_all(path.parent().unwrap()).unwrap();
        fs::write(path, text).unwrap();
    }

    /// Git finds the file as it was, and writes its new time into the index. That is when it
    /// runs `post-index-change`. Without this it only writes when file and index are of the
    /// same second, so whether that hook ran depended on when the test began.
    pub fn change_only_the_time(&self, file: &str) {
        let file = fs::File::options()
            .write(true)
            .open(self.path().join(file))
            .unwrap();
        let before = file.metadata().unwrap().modified().unwrap();
        file.set_modified(before - Duration::from_secs(60)).unwrap();
    }

    pub fn commit(&self, message: &str) {
        self.git(&["add", "-A"]);
        self.git(&["commit", "-q", "-m", message]);
    }

    pub fn hook(&self, name: &str, script: &str) {
        self.script(&format!(".git/hooks/{name}"), script);
    }

    /// Hooks among the project's own files, which a branch can bring along. Each writes that
    /// it ran, which `ran_hooks` tells.
    pub fn project_hooks(&self, names: &[&str]) {
        self.git(&["config", "core.hooksPath", ".githooks"]);
        for name in names {
            let ran = self.directory.path().join("ran");
            let script = format!("echo {name} >> '{}'", ran.display());
            self.script(&format!(".githooks/{name}"), &script);
        }
    }

    /// Those that ran since this was asked last, each once.
    pub fn ran_hooks(&self) -> Vec<String> {
        let ran = self.directory.path().join("ran");
        let mut names: Vec<_> = fs::read_to_string(&ran)
            .unwrap_or_default()
            .lines()
            .map(str::to_string)
            .collect();
        let _ = fs::remove_file(ran);
        names.sort();
        names.dedup();
        names
    }

    fn script(&self, path: &str, script: &str) {
        use std::os::unix::fs::PermissionsExt;
        self.write(path, format!("#!/bin/sh\n{script}\n"));
        fs::set_permissions(self.path().join(path), PermissionsExt::from_mode(0o755)).unwrap();
    }

    pub fn git(&self, args: &[&str]) -> String {
        run(&self.path(), args)
    }

    /// The same in the repository that `origin` is.
    pub fn origin(&self, args: &[&str]) -> String {
        run(&self.directory.path().join("origin.git"), args)
    }
}

fn run(folder: &Path, args: &[&str]) -> String {
    let done = Command::new("git")
        .args(args)
        .current_dir(folder)
        .output()
        .unwrap();
    assert!(
        done.status.success(),
        "git {args:?}: {}",
        String::from_utf8_lossy(&done.stderr)
    );
    String::from_utf8(done.stdout).unwrap().trim().to_string()
}
