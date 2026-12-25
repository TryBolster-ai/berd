//! Sending a piece of work: everything in its folder is committed and its branch goes to
//! `origin`, where HQ's server opens the pull request.
//!
//! Each time it is sent, one new commit goes there, with the files as they are now. Before,
//! every commit an agent had made on the way went along. So a password that it committed and
//! took out again was public, although nobody who looked through the changes could see it.
//! The commits in between are not lost: Git keeps them on this computer for a while.
//!
//! This acts on a repository of the person, so it can do that one thing only:
//! - Only the branch that is checked out, and only one that HQ made (`hq/…`). Never `main`,
//!   and never what the person has on a branch of their own.
//! - Only to `origin`, and never with force. What somebody else pushed there stays, and
//!   the person is told.
//! - No tags and no submodules, whatever the person has set for their own pushes.
//!
//! The project's own hooks run as they do for the person. What they say when they refuse is
//! shown. HQ does not go around them.

use super::git::{
    emit_git_state_changed, require_nonempty, resolve_repo_path, run_git_success_async, EnvSource,
    GIT_READ_COMMAND_TIMEOUT,
};
use super::git_changes_since::{where_they_parted, REMOTE_BRANCHES};
use super::git_new_files::new_files;
use super::git_run::{origin_url, repo_root, GitDone, GitRun};
use super::git_send_words::{why_not_committed, why_not_pushed, Refusal, SOMEBODY_ELSE};
use crate::services::log_redaction::redact_log_line;
use serde::Serialize;
use std::path::Path;
use std::time::Duration;
use tauri::AppHandle;

/// How the branches that HQ makes begin. It sends no other, and makes the folder for one of
/// them without the hooks of the project (`git::git_create_worktree`).
pub(super) const HQ_BRANCHES: &str = "hq/";
/// Hooks can run all tests of a project.
const LIMIT: Duration = Duration::from_secs(20 * 60);

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SentBranch {
    /// The newest commit of the branch, which is on `origin` now.
    pub sha: String,
}

/// Where the repository of a folder is on the internet. None for a folder without one.
#[tauri::command]
pub async fn get_git_origin_url(path: String) -> Result<Option<String>, String> {
    origin_url(&resolve_repo_path(&path)?).await
}

/// Safe to repeat: with nothing new it only says what is there.
///
/// @param base the branch on `origin` that the work was started from, such as `origin/main`.
///   The same one that its changes were looked through against
#[tauri::command]
pub async fn git_send_branch(
    app: AppHandle,
    path: String,
    branch: String,
    base: String,
    message: String,
) -> Result<SentBranch, String> {
    let sent = send_branch(&path, &branch, &base, &message).await;
    // Also when it failed: the commit can be there although the push was refused.
    emit_git_state_changed(&app, "send_branch", &path, Vec::new(), Some(branch));
    sent
}

async fn send_branch(
    path: &str,
    branch: &str,
    base: &str,
    message: &str,
) -> Result<SentBranch, String> {
    let root = repo_root(&resolve_repo_path(path)?).await?;
    let message = require_nonempty(message, "The message")?;
    let work = Work {
        root: &root,
        branch,
    };
    // The commits of a branch of the person would go along, and nobody was shown them.
    if !base.starts_with(REMOTE_BRANCHES) {
        return Err(format!(
            "“{base}” is only on this computer, so nothing was sent"
        ));
    }
    work.may_be_sent().await?;
    work.commit(&message).await?;
    let sha = work.put_into_one(base, &message).await?;
    work.push().await?;
    if work.newest_commit().await? != sha {
        return Err("Something was added while this was being sent. Send it again".to_string());
    }
    Ok(SentBranch { sha })
}

struct Work<'a> {
    root: &'a Path,
    branch: &'a str,
}

impl Work<'_> {
    async fn may_be_sent(&self) -> Result<(), String> {
        let branch = self.branch;
        if !branch.starts_with(HQ_BRANCHES) {
            return Err(format!(
                "“{branch}” is not a branch that Bolster HQ made, so it is not sent"
            ));
        }
        // Git's own answer. So the name is one that Git allows, and cannot be an option or
        // more than one branch.
        let current = self.read(&["branch", "--show-current"]).await?;
        if current.trim() != branch {
            return Err(format!(
                "This folder is not on “{branch}” any more, so nothing was sent"
            ));
        }
        if origin_url(self.root).await?.is_none() {
            return Err("This folder has no address to send to: “origin” is missing".to_string());
        }
        // Adding everything would commit both versions with the marks between them.
        let unmerged = self
            .read(&["diff", "--name-only", "--diff-filter=U"])
            .await?;
        if let Some(file) = unmerged.lines().next() {
            return Err(format!(
                "Two versions of {file} still have to be put together. Finish that first"
            ));
        }
        Ok(())
    }

    /// Commits everything that is not committed yet, if there is anything. This is where the
    /// project's own checks look at it. The commit itself is never sent.
    async fn commit(&self, message: &str) -> Result<(), String> {
        let added = self.run(&["add", "--update"], &[]).await?;
        self.committing_worked(&added, &[]).await?;
        let new = new_files(self.root, EnvSource::Captured).await?;
        if !new.is_empty() {
            let added = self
                .run(
                    // `--remove` leaves out one that is gone by now, instead of failing.
                    &["update-index", "--add", "--remove", "-z", "--stdin"],
                    &[new.join(&0), vec![0]].concat(),
                )
                .await?;
            self.committing_worked(&added, &[]).await?;
        }
        let staged = self
            .run(&["diff", "--cached", "--quiet", "--no-ext-diff"], &[])
            .await?;
        if staged.status.success() {
            return Ok(());
        }

        // Not signed: a person whose key asks for a touch is asked once, for what is sent.
        let commit = ["commit", "--quiet", "--no-gpg-sign", "--file=-"];
        let args = [self.who().await?, &commit].concat();
        let committed = self.run(&args, message.as_bytes()).await?;
        let hooks = ["pre-commit", "prepare-commit-msg", "commit-msg"];
        self.committing_worked(&committed, &hooks).await
    }

    /// Git makes an address out of the computer's and the person's name when it was given
    /// none, and everybody could read that in a public repository. So it stays empty then.
    async fn who(&self) -> Result<&'static [&'static str], String> {
        let email = self
            .read(&["config", "--default", "", "--get", "user.email"])
            .await?;
        Ok(if email.trim().is_empty() {
            &["-c", "user.email="]
        } else {
            &[]
        })
    }

    /// Makes one commit of all that is new since it was sent last, and has the branch end
    /// with it. With nothing new it ends with what is on `origin`.
    ///
    /// It follows what is there, so nothing is ever overwritten. When the newest code was
    /// merged in meanwhile it follows that too, or GitHub would go on saying that both
    /// changed the same lines.
    async fn put_into_one(&self, base: &str, message: &str) -> Result<String, String> {
        let newest = self.newest_commit().await?;
        let start = where_they_parted(self.root, base).await?;
        let sent = self.on_origin().await?;
        if let Some(sent) = &sent {
            if !self.is_within(sent, &newest).await? {
                return Err(SOMEBODY_ELSE.to_string());
            }
        }
        let last = sent.as_ref().unwrap_or(&start);
        let has_start = self.is_within(&start, last).await?;
        let files = self.files_of(&newest).await?;
        let one = if has_start && files == self.files_of(last).await? {
            last.clone()
        } else {
            let mut parents = vec!["-p", last];
            if !has_start {
                parents.extend(["-p", &start]);
            }
            self.commit_files(&files, &parents, message).await?
        };
        // Only when nobody committed anything since it was read.
        let branch = self.full_name();
        let moved = self
            .run(
                &["update-ref", "-m", "sent as one", &branch, &one, &newest],
                &[],
            )
            .await?;
        self.committing_worked(&moved, &[]).await?;
        Ok(one)
    }

    /// @param files as `files_of` names them
    async fn commit_files(
        &self,
        files: &str,
        parents: &[&str],
        message: &str,
    ) -> Result<String, String> {
        let mut args = [self.who().await?, &["commit-tree"], parents].concat();
        // Only `git commit` does by itself what the person has set.
        let signs = self
            .read(&[
                "config",
                "--type=bool",
                "--default=false",
                "--get",
                "commit.gpgSign",
            ])
            .await?;
        if signs.trim() == "true" {
            args.push("--gpg-sign");
        }
        args.extend(["-m", message, files]);
        let committed = self.run(&args, &[]).await?;
        self.committing_worked(&committed, &[]).await?;
        Ok(String::from_utf8_lossy(&committed.read).trim().to_string())
    }

    /// The newest commit of the branch on `origin`, or none when it was never sent. Asked
    /// there: a copy that was made with only one branch never hears of the others.
    async fn on_origin(&self) -> Result<Option<String>, String> {
        let branch = self.full_name();
        let listed = self.run(&["ls-remote", "origin", &branch], &[]).await?;
        if !listed.status.success() {
            return Err(why_not_pushed(&self.refusal(&listed, &[]).await));
        }
        Ok(String::from_utf8_lossy(&listed.read)
            .lines()
            .filter_map(|line| line.split_once('\t'))
            .find(|(_, name)| *name == branch)
            .map(|(sha, _)| sha.to_string()))
    }

    /// Also false for a commit that this computer does not have.
    async fn is_within(&self, commit: &str, newer: &str) -> Result<bool, String> {
        let asked = self
            .run(&["merge-base", "--is-ancestor", commit, newer], &[])
            .await?;
        Ok(asked.status.success())
    }

    /// The name Git has for all files of a commit together. It is the same for two commits
    /// with the same files.
    async fn files_of(&self, commit: &str) -> Result<String, String> {
        let tree = format!("{commit}^{{tree}}");
        let id = self.read(&["rev-parse", "--verify", &tree]).await?;
        Ok(id.trim().to_string())
    }

    async fn committing_worked(
        &self,
        done: &GitDone<Vec<u8>>,
        hooks: &[&str],
    ) -> Result<(), String> {
        if done.status.success() {
            return Ok(());
        }
        Err(why_not_committed(&self.refusal(done, hooks).await))
    }

    async fn push(&self) -> Result<(), String> {
        let branch = format!("{0}:{0}", self.full_name());
        let pushed = self
            .run(
                &[
                    "push",
                    "--no-follow-tags",
                    "--recurse-submodules=no",
                    // A branch that starts from `origin/main` belongs to that one until now,
                    // and a plain `git push` of the person or an agent could go there.
                    "--set-upstream",
                    "origin",
                    &branch,
                ],
                &[],
            )
            .await?;
        if pushed.status.success() {
            return Ok(());
        }
        Err(why_not_pushed(&self.refusal(&pushed, &["pre-push"]).await))
    }

    fn full_name(&self) -> String {
        format!("refs/heads/{}", self.branch)
    }

    async fn newest_commit(&self) -> Result<String, String> {
        let sha = self
            .read(&["rev-parse", "--verify", &self.full_name()])
            .await?;
        Ok(sha.trim().to_string())
    }

    async fn read(&self, args: &[&str]) -> Result<String, String> {
        run_git_success_async(self.root, args, GIT_READ_COMMAND_TIMEOUT).await
    }

    async fn run(&self, args: &[&str], input: &[u8]) -> Result<GitDone<Vec<u8>>, String> {
        GitRun {
            path: self.root,
            args,
            env: &[],
            input,
            env_source: EnvSource::Captured,
            limit: LIMIT,
        }
        .bytes()
        .await
    }

    async fn refusal(&self, done: &GitDone<Vec<u8>>, hooks: &[&str]) -> Refusal {
        // Git gives what hooks print to one or the other.
        let said = format!("{}\n{}", done.said, String::from_utf8_lossy(&done.read));
        log::warn!(
            "[git-send] {}: {}",
            done.status,
            redact_log_line(said.trim())
        );
        Refusal {
            said,
            has_hook: self.has_hook(hooks).await,
        }
    }

    /// Git does not say that it was a hook that refused. Only what the hook prints is there.
    async fn has_hook(&self, names: &[&str]) -> bool {
        let Ok(folder) = self.read(&["rev-parse", "--git-path", "hooks"]).await else {
            return false;
        };
        let folder = self.root.join(folder.trim());
        names.iter().any(|name| folder.join(name).is_file())
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::git_changes_since::get_git_changes_since;
    use super::super::git_test_repo::TestRepo;
    use super::*;

    async fn send_as(repo: &TestRepo, branch: &str, base: &str) -> Result<String, String> {
        let message = "What changed\n\n#1 more";
        let sent = send_branch(&repo.as_text(), branch, base, message).await;
        sent.map(|sent| sent.sha)
    }

    async fn send(repo: &TestRepo) -> Result<String, String> {
        send_as(repo, "hq/work", "origin/main").await
    }

    fn sent_commits(repo: &TestRepo) -> String {
        repo.origin(&["rev-list", "--count", "main..hq/work"])
    }

    /// What others did, which is on `origin/main` and not in the work.
    fn others_change(repo: &TestRepo, file: &str) -> String {
        repo.git(&["switch", "-q", "main"]);
        repo.write(file, "theirs\n");
        repo.commit("theirs");
        repo.git(&["push", "-q", "origin", "main"]);
        repo.git(&["switch", "-q", "hq/work"]);
        repo.git(&["rev-parse", "main"])
    }

    fn sent_files(repo: &TestRepo) -> String {
        repo.origin(&[
            "-c",
            "core.quotePath=false",
            "ls-tree",
            "-r",
            "--name-only",
            "hq/work",
        ])
    }

    #[tokio::test]
    async fn sends_everything_in_the_folder() {
        let repo = TestRepo::new();
        repo.write("gone.txt", "gone\n");
        repo.write(".gitignore", "*.log\n");
        repo.commit("an agent commits by itself");
        repo.write("first.txt", "changed\n");
        repo.git(&["rm", "-q", "--cached", "gone.txt"]);
        std::fs::remove_file(repo.path().join("gone.txt")).unwrap();
        repo.write("a folder/ümläut *.txt", "new\n");
        repo.write("noise.log", "noise\n");
        repo.write("other/a.txt", "a\n");
        repo.git(&["-C", "other", "init", "-q"]);

        let sha = send(&repo).await.unwrap();
        assert_eq!(repo.origin(&["rev-parse", "hq/work"]), sha);
        assert_eq!(repo.git(&["rev-parse", "HEAD"]), sha);
        assert_eq!(
            sent_files(&repo),
            ".gitignore\na folder/ümläut *.txt\nfirst.txt"
        );
        assert_eq!(repo.origin(&["show", "hq/work:first.txt"]), "changed");
        assert_eq!(
            repo.origin(&["log", "-1", "--format=%B|%an|%ae", "hq/work"]),
            "What changed\n\n#1 more\n|Tester|tester@example.com"
        );
        assert_eq!(sent_commits(&repo), "1");
        assert_eq!(repo.git(&["status", "--porcelain"]), "?? other/");
        // Until now a plain `git push` here was about `origin/main`.
        assert_eq!(
            repo.git(&["rev-parse", "--abbrev-ref", "@{upstream}"]),
            "origin/hq/work"
        );
    }

    #[tokio::test]
    async fn can_be_repeated() {
        let repo = TestRepo::new();
        // A copy that was made with only the main branch is never told of the others.
        repo.git(&[
            "config",
            "remote.origin.fetch",
            "+refs/heads/main:refs/remotes/origin/main",
        ]);
        repo.write("new.txt", "new\n");
        let sha = send(&repo).await.unwrap();
        assert_eq!(send(&repo).await.unwrap(), sha);
        repo.write("new.txt", "newer\n");
        assert_ne!(send(&repo).await.unwrap(), sha);
        assert_eq!(sent_commits(&repo), "2");
    }

    /// Only what is different in the end is looked through before it is sent.
    #[tokio::test]
    async fn sends_nothing_that_was_taken_out_again() {
        let repo = TestRepo::new();
        for round in ["1", "2"] {
            repo.write("settings.txt", "the password\n");
            repo.commit("with the password");
            repo.write("settings.txt", format!("no secret {round}\n"));
            repo.commit("took it out");
            repo.write("not committed.txt", round);
            let sha = send(&repo).await.unwrap();
            let public = repo.origin(&["log", "-p", "--all"]);
            assert!(!public.contains("password"), "{public}");
            assert!(public.contains(&format!("+no secret {round}")), "{public}");
            assert_eq!(sent_commits(&repo), round);
            // The folder goes on from what was sent, with the same files.
            assert_eq!(repo.git(&["rev-parse", "hq/work"]), sha);
            assert_eq!(repo.git(&["status", "--porcelain"]), "");
        }

        let sha = repo.git(&["rev-parse", "HEAD"]);
        repo.write("settings.txt", "the password\n");
        repo.commit("with the password");
        repo.write("settings.txt", "no secret 2\n");
        assert_eq!(send(&repo).await.unwrap(), sha, "nothing is different");
        assert_eq!(repo.git(&["rev-parse", "HEAD"]), sha);
        assert_eq!(sent_commits(&repo), "2");
    }

    #[tokio::test]
    async fn follows_the_newest_code_that_was_merged_in() {
        let repo = TestRepo::new();
        let parents = || repo.origin(&["log", "-1", "--format=%P", "hq/work"]);
        repo.write("mine.txt", "mine\n");
        repo.commit("mine");
        let first = others_change(&repo, "theirs.txt");
        repo.git(&["merge", "-q", "--no-edit", "origin/main"]);
        let sent = send(&repo).await.unwrap();
        assert_eq!(parents(), first);

        // Both changed the same line, and what is mine stays. No file is different then, but
        // GitHub has to know that it was settled.
        let second = others_change(&repo, "mine.txt");
        repo.git(&["merge", "-q", "--no-edit", "-s", "ours", "origin/main"]);
        send(&repo).await.unwrap();
        assert_eq!(parents(), format!("{sent} {second}"));
        assert_eq!(repo.origin(&["show", "hq/work:mine.txt"]), "mine");
    }

    /// Nobody was shown what is only on this computer, whatever it is called.
    #[tokio::test]
    async fn starts_from_nothing_that_is_only_here() {
        let repo = TestRepo::new();
        repo.write("only here.txt", "the password\n");
        repo.commit("only here");
        repo.git(&["branch", "origin/main"]);
        repo.git(&["branch", "-f", "main"]);
        repo.write("only here.txt", "nothing\n");
        assert!(send_as(&repo, "hq/work", "main").await.is_err());
        let shown = get_git_changes_since(repo.as_text(), "origin/main".to_string()).await;
        assert_eq!(shown.unwrap()[0].patch, "@@ -0,0 +1 @@\n+nothing");
        assert_eq!(
            repo.origin(&["branch", "--format=%(refname:short)"]),
            "main"
        );
        send(&repo).await.unwrap();
        assert!(!repo.origin(&["log", "-p", "--all"]).contains("password"));
    }

    #[tokio::test]
    async fn signs_what_is_sent_when_the_person_does_and_asks_once() {
        let repo = TestRepo::new();
        repo.hook(
            "sign",
            "cat > /dev/null\necho asked >> ../asked\necho '[GNUPG:] SIG_CREATED ' >&2\necho a signature",
        );
        let program = repo.path().join(".git/hooks/sign");
        repo.git(&["config", "gpg.program", program.to_str().unwrap()]);
        repo.git(&["config", "commit.gpgSign", "true"]);
        repo.write("new.txt", "new\n");
        send(&repo).await.unwrap();
        let commit = repo.origin(&["cat-file", "commit", "hq/work"]);
        assert!(commit.contains("gpgsig a signature"), "{commit}");
        let asked = std::fs::read_to_string(repo.path().join("../asked")).unwrap();
        assert_eq!(asked, "asked\n");

        repo.hook("sign", "echo no key >&2\nexit 1");
        repo.write("new.txt", "newer\n");
        let error = send(&repo).await.unwrap_err();
        assert!(error.contains("sign what you commit"), "{error}");
        assert_eq!(sent_commits(&repo), "1");
    }

    #[tokio::test]
    async fn sends_nothing_but_the_branch_that_hq_made() {
        let repo = TestRepo::new();
        repo.write("new.txt", "new\n");
        let refs = || repo.origin(&["for-each-ref"]);
        let before = refs();
        for branch in [
            "main",
            "hq/other",
            "work",
            "--force",
            "+hq/work",
            "hq/work:refs/heads/main",
            "hq/work --force",
            "",
        ] {
            let error = send_as(&repo, branch, "origin/main").await.unwrap_err();
            assert!(error.contains("sent"), "{error}");
        }
        let without_words = send_branch(&repo.as_text(), "hq/work", "origin/main", " ").await;
        assert!(without_words.is_err());
        repo.git(&["switch", "-q", "--detach"]);
        assert!(send(&repo).await.is_err());
        repo.git(&["switch", "-q", "main"]);
        assert!(send(&repo).await.is_err());
        assert!(send_as(&repo, "main", "origin/main").await.is_err());
        assert_eq!(refs(), before);
        // And nothing was committed on the way.
        assert_eq!(repo.git(&["status", "--porcelain"]), "?? new.txt");
    }

    #[tokio::test]
    async fn sends_no_tags_and_to_no_other_place() {
        let repo = TestRepo::new();
        repo.origin(&["clone", "-q", "--bare", ".", "../other.git"]);
        repo.git(&["remote", "add", "other", "../other.git"]);
        for (name, value) in [
            ("push.followTags", "true"),
            ("push.default", "matching"),
            ("remote.pushDefault", "other"),
            ("branch.hq/work.pushRemote", "other"),
            ("remote.origin.push", "+refs/heads/*:refs/heads/*"),
        ] {
            repo.git(&["config", name, value]);
        }
        repo.git(&["branch", "of-the-person"]);
        repo.git(&["tag", "-a", "v1", "-m", "v1"]);
        repo.write("new.txt", "new\n");
        send(&repo).await.unwrap();
        assert_eq!(
            repo.origin(&["for-each-ref", "--format=%(refname)"]),
            "refs/heads/hq/work\nrefs/heads/main"
        );
        assert_eq!(
            repo.git(&["ls-remote", "other"]).lines().count(),
            2,
            "HEAD and main"
        );
    }

    #[tokio::test]
    async fn never_overwrites_what_somebody_else_sent() {
        let repo = TestRepo::new();
        repo.write("new.txt", "new\n");
        send(&repo).await.unwrap();
        let theirs = repo.origin(&[
            "commit-tree",
            "hq/work^{tree}",
            "-p",
            "hq/work",
            "-m",
            "theirs",
        ]);
        repo.origin(&["update-ref", "refs/heads/hq/work", &theirs]);
        repo.write("new.txt", "newer\n");
        let error = send(&repo).await.unwrap_err();
        assert!(error.contains("Somebody else"), "{error}");
        assert_eq!(repo.origin(&["rev-parse", "hq/work"]), theirs);
        // Also when it is known here, and only not put together with this.
        repo.git(&["fetch", "-q"]);
        assert_eq!(send(&repo).await.unwrap_err(), error);
        assert_eq!(repo.origin(&["rev-parse", "hq/work"]), theirs);
        // Nor what was sent before, when its commits were changed here.
        repo.origin(&["update-ref", "refs/heads/hq/work", "hq/work^"]);
        repo.git(&["commit", "-q", "--amend", "-m", "rewritten"]);
        repo.git(&["reset", "-q", "--soft", "origin/main"]);
        assert!(send(&repo).await.unwrap_err().contains("Somebody else"));
    }

    #[tokio::test]
    async fn makes_up_no_address_for_the_person() {
        let repo = TestRepo::new();
        // As on a computer where Git was never told one.
        repo.git(&["config", "user.email", ""]);
        repo.write("new.txt", "new\n");
        send(&repo).await.unwrap();
        assert_eq!(
            repo.origin(&["log", "-1", "--format=%an <%ae> <%ce>", "hq/work"]),
            "Tester <> <>"
        );
    }

    #[tokio::test]
    async fn runs_the_checks_of_the_project_and_shows_what_they_say() {
        let repo = TestRepo::new();
        repo.write("new.txt", "new\n");
        repo.hook(
            "pre-commit",
            "printf '\\033[31mno tabs, please\\033[0m\\n'\nexit 1",
        );
        let error = send(&repo).await.unwrap_err();
        assert_eq!(
            error,
            "The project's own checks refused this:\nno tabs, please"
        );
        assert_eq!(repo.git(&["rev-list", "--count", "origin/main..HEAD"]), "0");

        repo.hook("pre-commit", "exit 0");
        // What it prints can look like a problem with GitHub.
        repo.hook(
            "pre-push",
            "echo 'test failed: Could not resolve host'\nexit 1",
        );
        let error = send(&repo).await.unwrap_err();
        assert!(
            error.starts_with("The project's own checks refused this:"),
            "{error}"
        );
        assert!(error.contains("test failed"), "{error}");
        assert_eq!(
            repo.origin(&["branch", "--format=%(refname:short)"]),
            "main"
        );

        repo.hook("pre-push", "exit 0");
        send(&repo).await.unwrap();
    }

    #[tokio::test]
    async fn does_not_send_two_versions_of_a_file_in_one() {
        let repo = TestRepo::new();
        repo.write("first.txt", "mine\n");
        repo.commit("mine");
        repo.git(&["switch", "-q", "-c", "theirs", "origin/main"]);
        repo.write("first.txt", "theirs\n");
        repo.commit("theirs");
        repo.git(&["switch", "-q", "hq/work"]);
        let merge = std::process::Command::new("git")
            .args(["merge", "-q", "theirs"])
            .current_dir(repo.path())
            .output()
            .unwrap();
        assert!(!merge.status.success());
        let error = send(&repo).await.unwrap_err();
        assert!(error.contains("first.txt"), "{error}");
        assert_eq!(
            repo.git(&["diff", "--name-only", "--diff-filter=U"]),
            "first.txt"
        );

        repo.write("first.txt", "both\n");
        repo.git(&["add", "first.txt"]);
        send(&repo).await.unwrap();
        assert_eq!(repo.origin(&["show", "hq/work:first.txt"]), "both");
    }

    #[tokio::test]
    async fn says_what_is_wrong_with_the_folder() {
        let repo = TestRepo::new();
        repo.write("new.txt", "new\n");
        repo.write(".git/index.lock", "");
        let error = send(&repo).await.unwrap_err();
        assert!(error.contains("Try again in a moment"), "{error}");
        std::fs::remove_file(repo.path().join(".git/index.lock")).unwrap();

        repo.git(&[
            "remote",
            "set-url",
            "origin",
            "https://nowhere.invalid/a.git",
        ]);
        let error = send(&repo).await.unwrap_err();
        assert!(error.contains("internet connection"), "{error}");

        // Without it Git would take a folder of that name for the place to send to.
        repo.git(&["remote", "remove", "origin"]);
        repo.git(&["init", "-q", "--bare", "origin"]);
        let error = send(&repo).await.unwrap_err();
        assert!(error.contains("no address"), "{error}");
        let nowhere = send_branch("/nowhere", "hq/work", "origin/main", "x").await;
        assert!(nowhere.is_err());
    }

    #[tokio::test]
    async fn knows_where_a_repository_is() {
        let repo = TestRepo::new();
        for (set, told) in [
            (
                "git@github.com:owner/name.git",
                "git@github.com:owner/name.git",
            ),
            (
                "https://github.com/owner/name",
                "https://github.com/owner/name",
            ),
            // What some tools put there is a password, and stays here.
            (
                "https://someone:secret@github.com/owner/name.git",
                "https://github.com/owner/name.git",
            ),
        ] {
            repo.git(&["config", "remote.origin.url", set]);
            let url = get_git_origin_url(repo.as_text()).await.unwrap();
            assert_eq!(url.as_deref(), Some(told));
        }
        repo.git(&["remote", "remove", "origin"]);
        assert_eq!(get_git_origin_url(repo.as_text()).await.unwrap(), None);
    }
}
