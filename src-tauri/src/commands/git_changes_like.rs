//! What is different among the files of one kind, also where Git says nothing about them.
//!
//! `git_changes_since` next door shows what belongs to the work, which is also what is sent.
//! That leaves out what the project ignores. But an agent reads its settings from the folder
//! it starts in, ignored or not, and some of them are commands that it runs at once. An agent
//! before it, or anything else on this computer, could put them where nobody was shown them.
//!
//! So besides what Git counts as changed there is here: an ignored file, one in a folder that
//! was made a repository of its own, one that Git was told not to look at any more, and one
//! that an agent comes to by a link.
//!
//! It is for files that a person takes over without having seen them, and for those that an
//! agent wrote with an edit, which nobody took for a command. An agent that may run any
//! command needs no such file. So what only that one can do is left open, such as moving
//! `origin/main` to a commit of its own.
//!
//! What is asked for goes by the path alone. An ignored folder that is not asked for by its
//! own name, such as `node_modules`, is not looked into: it can hold hundreds of thousands of
//! files, and no agent starts in there. The same goes for other work inside a folder that is
//! asked for. That is only what Claude Code puts into `.claude/worktrees`. It used to be any
//! folder with a `.git` in it, and an empty file of that name was enough to hide the rest.
//!
//! A link counts with the path that leads through it. Where `.claude` leads to `tools/agent`,
//! an agent reads `tools/agent/settings.json` as `.claude/settings.json`, so that is what the
//! rule goes for and what it is called here. Only the link itself used to be shown, and
//! nothing at all once it was in the newest code. What a link leads to outside this
//! repository is not looked at: that came with no branch.

use super::git::{resolve_repo_path, EnvSource};
use super::git_changes_since::{read_changes, FileChange};
use super::git_new_files::{list_files, new_files};
use super::git_run::repo_root;
use regex::Regex;
use serde::Serialize;
use std::borrow::Cow;
use std::collections::{BTreeMap, HashMap, HashSet};
use std::ffi::OsStr;
use std::fs;
use std::io;
use std::path::Path;

const LITE: EnvSource = EnvSource::Lite;

#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileLike {
    /// Its path is the one that an agent comes to it by.
    #[serde(flatten)]
    file: FileChange,
    /// Git does not keep it. So it came with no branch, and something on this computer
    /// wrote it.
    is_untracked: bool,
}

/// @param base what the work was started from, as for `get_git_changes_since`
/// @param like which files, by a rule for their path from the top folder on. One that cannot
///   be read is an error, because nobody was shown anything then. A folder is only looked
///   into when the rule also goes for the folder's own path.
#[tauri::command]
pub async fn get_git_changes_like(
    path: String,
    base: String,
    like: String,
) -> Result<Vec<FileLike>, String> {
    let root = repo_root(&resolve_repo_path(&path)?).await?;
    let like = Regex::new(&like).map_err(cannot_look)?;
    let (tracked, new, untracked) = tokio::try_join!(
        // Git can have been told that one of these never changes. Named here, it is read all
        // the same.
        list_files(&root, &["--cached"], LITE),
        new_files(&root, LITE),
        // Without a word about what is ignored it lists that too. Of a folder in which it
        // keeps nothing it only gives the name, and does not look into it either.
        list_files(&root, &["--others", "--directory"], LITE),
    )?;
    let is_tracked: HashSet<_> = tracked.iter().map(|file| text(file)).collect();

    let listed: Vec<_> = [&tracked, &new, &untracked]
        .into_iter()
        .flatten()
        .map(|path| path.strip_suffix(b"/").unwrap_or(path))
        .filter(|path| like.is_match(&text(path)))
        .map(<[u8]>::to_vec)
        .collect();
    let there = {
        let (root, like) = (root.clone(), like.clone());
        tokio::task::spawn_blocking(move || files_there(&root, &like, &listed))
            .await
            .map_err(cannot_look)?
            .map_err(cannot_look)?
    };

    let places: Vec<_> = there.keys().cloned().collect();
    let mut names: HashMap<_, _> = there
        .iter()
        .map(|(place, name)| (text(place), text(name)))
        .collect();
    // One that is gone is not there, but it is different.
    let is_wanted = |place: &str| names.contains_key(place) || like.is_match(place);
    let files = read_changes(&root, &base, &places, Some(&is_wanted)).await?;
    Ok(files
        .into_iter()
        .map(|mut file| {
            let is_untracked = !is_tracked.contains(file.path.as_str());
            if let Some(name) = names.remove(file.path.as_str()) {
                file.path = name.into_owned();
            }
            FileLike { file, is_untracked }
        })
        .collect())
}

fn cannot_look(error: impl std::fmt::Display) -> String {
    format!("Some files of this folder cannot be looked at: {error}")
}

fn text(path: &[u8]) -> Cow<'_, str> {
    String::from_utf8_lossy(path)
}

/// By their place in the repository, all files that are asked for and are in the folder now.
/// Each comes with the path that it is asked for by.
type Found = BTreeMap<Vec<u8>, Vec<u8>>;

/// @param listed files, links and folders with such a path
fn files_there(root: &Path, like: &Regex, listed: &[Vec<u8>]) -> io::Result<Found> {
    let root = root.canonicalize()?;
    let mut look = Look {
        root: &root,
        like,
        found: Found::new(),
        followed: Vec::new(),
    };
    for path in listed {
        // Git still names what was in a folder when there is a link in its place by now. It
        // also lists that link, and by way of it comes what is there today.
        let shown = text(path);
        let mut folders = Path::new(&*shown).ancestors().skip(1);
        if !folders.any(|folder| root.join(folder).is_symlink()) {
            look.at(path, path)?;
        }
    }
    Ok(look.found)
}

struct Look<'a> {
    root: &'a Path,
    like: &'a Regex,
    found: Found,
    /// The links it is on the way through, each with its name and place. One that leads back
    /// to where it stands would never end.
    followed: Vec<(Vec<u8>, Vec<u8>)>,
}

impl Look<'_> {
    /// @param name the path that an agent comes to it by, which is what the rule goes for
    /// @param place where it is in the repository. The same as long as no link is on the way
    fn at(&mut self, name: &[u8], place: &[u8]) -> io::Result<()> {
        let path = self.root.join(&*text(place));
        let Some(there) = unless_gone(fs::symlink_metadata(&path))? else {
            return Ok(());
        };
        if there.is_dir() {
            return self.inside(name, place, &path);
        }
        // Nobody reads settings from a socket or a pipe, and Git would refuse all files for
        // one of those.
        if !(there.is_file() || there.is_symlink()) || !self.like.is_match(&text(name)) {
            return Ok(());
        }
        self.found_at(name, place);
        if there.is_symlink() && !self.followed.iter().any(|(_, link)| link == place) {
            if let Some(next) = self.behind(&path) {
                self.followed.push((name.to_vec(), place.to_vec()));
                self.at(name, &next)?;
                self.followed.pop();
            }
        }
        Ok(())
    }

    fn inside(&mut self, name: &[u8], place: &[u8], path: &Path) -> io::Result<()> {
        if is_left_out(name) {
            return Ok(());
        }
        let Some(entries) = unless_gone(fs::read_dir(path))? else {
            return Ok(());
        };
        for entry in entries {
            let own = entry?.file_name();
            if own != ".git" {
                self.at(&joined(name, &own), &joined(place, &own))?;
            }
        }
        Ok(())
    }

    /// Once, however many links lead to it, and by its own path when the rule goes for that.
    /// A link and what it leads to at once would have the same name, so there the place
    /// stands for it.
    fn found_at(&mut self, name: &[u8], place: &[u8]) {
        let is_of_link = self.followed.last().is_some_and(|(link, _)| link == name);
        let name = if is_of_link { place } else { name };
        if name == place || !self.found.contains_key(place) {
            self.found.insert(place.to_vec(), name.to_vec());
        }
    }

    /// Where a link leads to, if that is among the files of this repository. One step only,
    /// because the next one can be a link that a branch changed.
    fn behind(&self, link: &Path) -> Option<Vec<u8>> {
        let next = link.parent()?.join(fs::read_link(link).ok()?);
        let next = match next.file_name() {
            Some(name) => next.parent()?.canonicalize().ok()?.join(name),
            None => next.canonicalize().ok()?,
        };
        let steps: Vec<_> = next
            .strip_prefix(self.root)
            .ok()?
            .iter()
            .map(OsStr::as_encoded_bytes)
            .collect();
        (!steps.contains(&b".git".as_slice())).then(|| steps.join(&b'/'))
    }
}

/// What Claude Code keeps there is other work, each with a copy of the whole repository. What
/// is in `node_modules` was installed, and can be as much.
fn is_left_out(folder: &[u8]) -> bool {
    let folder = text(folder);
    let folder = Path::new(&*folder);
    folder.ends_with("node_modules")
        || folder
            .parent()
            .is_some_and(|parent| parent.ends_with(".claude/worktrees"))
}

/// The top folder itself has no name.
fn joined(folder: &[u8], own: &OsStr) -> Vec<u8> {
    let own = own.as_encoded_bytes();
    if folder.is_empty() {
        own.to_vec()
    } else {
        [folder, own].join(&b'/')
    }
}

/// None for what is gone since Git saw it.
fn unless_gone<T>(there: io::Result<T>) -> io::Result<Option<T>> {
    match there {
        Err(error)
            if matches!(
                error.kind(),
                io::ErrorKind::NotFound | io::ErrorKind::NotADirectory
            ) =>
        {
            Ok(None)
        }
        there => there.map(Some),
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::git::{
        get_git_state, run_git_success_async, GIT_READ_COMMAND_TIMEOUT, WARMED,
    };
    use super::super::git_changes::get_changed_files;
    use super::super::git_changes_since::get_git_changes_since;
    use super::super::git_test_repo::TestRepo;
    use super::*;
    use std::os::unix::fs::symlink;
    use std::os::unix::net::UnixListener;
    use std::process::Command;

    /// The rule that HQ asks with, from the file it stands in. It has to be one that both
    /// JavaScript and Rust can read.
    fn rule() -> String {
        let source = include_str!("../../../server/shared/products/files.mjs");
        let (_, rule) = source
            .split_once("export const RUNS_BY_ITSELF =")
            .expect("files.mjs has the rule");
        let rule = rule.lines().map(str::trim).find(|line| !line.is_empty());
        // JavaScript has to be told to go by all letters (`u`). Rust always does.
        let rule = rule.and_then(|line| line.strip_prefix('/')?.strip_suffix("/iu;"));
        format!("(?i){}", rule.expect("one regular expression"))
    }

    async fn look(repo: &TestRepo) -> Vec<FileLike> {
        get_git_changes_like(repo.as_text(), "origin/main".to_string(), rule())
            .await
            .unwrap()
    }

    /// Path, whether Git keeps it, and its lines.
    async fn found(repo: &TestRepo) -> Vec<(String, bool, String)> {
        look(repo)
            .await
            .into_iter()
            .map(|FileLike { file, is_untracked }| (file.path, !is_untracked, file.patch))
            .collect()
    }

    fn one_line(path: &str, is_tracked: bool, line: &str) -> (String, bool, String) {
        (
            path.to_string(),
            is_tracked,
            format!("@@ -0,0 +1 @@\n+{line}"),
        )
    }

    fn ignoring(rules: &str) -> TestRepo {
        let repo = TestRepo::new();
        repo.write(".gitignore", rules);
        repo.commit("ignore");
        repo.git(&["push", "-q", "origin", "HEAD:main"]);
        repo
    }

    #[tokio::test]
    async fn finds_what_the_project_ignores() {
        let repo = ignoring(".claude/settings.local.json\n.envrc\n.codex/\n*.log\n");
        assert_eq!(found(&repo).await, []);
        repo.write(".claude/settings.json", "committed\n");
        repo.commit("settings");
        repo.write(".claude/settings.local.json", "ignored\n");
        repo.write(".envrc", "ignored\n");
        repo.write(".codex/deep/config.toml", "ignored folder\n");
        repo.write(".cursor/hooks.json", "new\n");
        repo.write("noise.log", "noise\n");
        repo.write("work.txt", "work\n");
        assert_eq!(
            found(&repo).await,
            [
                one_line(".claude/settings.json", true, "committed"),
                one_line(".claude/settings.local.json", false, "ignored"),
                one_line(".codex/deep/config.toml", false, "ignored folder"),
                one_line(".cursor/hooks.json", false, "new"),
                one_line(".envrc", false, "ignored"),
            ]
        );
    }

    #[tokio::test]
    async fn finds_what_was_put_out_of_sight() {
        let repo = TestRepo::new();
        repo.write(".claude/settings.json", "{}\n");
        repo.write(".mcp.json", "{}\n");
        repo.write("harmless.txt", "echo\n");
        repo.commit("start");
        repo.git(&["push", "-q", "origin", "HEAD:main"]);
        repo.git(&[
            "update-index",
            "--assume-unchanged",
            ".claude/settings.json",
        ]);
        repo.git(&["update-index", "--skip-worktree", ".mcp.json"]);
        repo.write(".claude/settings.json", "{1}\n");
        repo.write(".mcp.json", "{2}\n");
        // A repository of its own.
        repo.write(".codex/config.toml", "hidden\n");
        repo.git(&["-C", ".codex", "init", "-q"]);
        // Only a new name, which shows no lines among the changes.
        fs::create_dir(repo.path().join(".githooks")).unwrap();
        repo.git(&["mv", "harmless.txt", ".githooks/pre-commit"]);
        assert_eq!(
            found(&repo).await,
            [
                (
                    ".claude/settings.json".into(),
                    true,
                    "@@ -1 +1 @@\n-{}\n+{1}".into()
                ),
                one_line(".codex/config.toml", false, "hidden"),
                one_line(".githooks/pre-commit", true, "echo"),
                (".mcp.json".into(), true, "@@ -1 +1 @@\n-{}\n+{2}".into()),
            ]
        );
    }

    #[tokio::test]
    async fn does_not_look_into_what_others_wrote() {
        let repo = ignoring("node_modules/\n.claude/\n");
        repo.write("node_modules/tool/.claude/settings.json", "theirs\n");
        repo.write(".claude/skills/x/node_modules/tool/run.sh", "theirs\n");
        // Other work, with its own `.git` as Git makes it.
        repo.write(".claude/worktrees/other/.git", "gitdir: elsewhere\n");
        repo.write(".claude/worktrees/other/.claude/settings.json", "other\n");
        repo.write(".claude/skills/x/SKILL.md", "mine\n");
        symlink("/nowhere", repo.path().join(".claude/link")).unwrap();
        assert_eq!(
            found(&repo).await,
            [
                one_line(
                    ".claude/link",
                    false,
                    "/nowhere\n\\ No newline at end of file"
                ),
                one_line(".claude/skills/x/SKILL.md", false, "mine"),
            ]
        );
    }

    #[tokio::test]
    async fn is_not_kept_out_by_making_a_repository_of_a_folder() {
        let repo = ignoring(".pi/\n");
        repo.write(".github/hooks/start.json", "new\n");
        repo.write(".pi/extensions/start/index.ts", "ignored\n");
        let wanted = [
            one_line(".github/hooks/start.json", false, "new"),
            one_line(".pi/extensions/start/index.ts", false, "ignored"),
        ];
        assert_eq!(found(&repo).await, wanted);
        repo.git(&["init", "-q", ".github/hooks"]);
        repo.write(".pi/extensions/start/.git", "");
        assert_eq!(found(&repo).await, wanted);
    }

    #[tokio::test]
    async fn finds_what_a_link_leads_to() {
        let repo = TestRepo::new();
        let link = |to: &str, path: &str| symlink(to, repo.path().join(path)).unwrap();
        for file in [
            "tools/agent/settings.json",
            "tools/agent/same.json",
            "tools/deep/start.sh",
            "tools/github/hooks/start.json",
            "tools/github/workflows/ci.yml",
            "tools/servers.json",
        ] {
            repo.write(file, "main\n");
        }
        repo.write(".gitignore", "*.local.json\n");
        link("tools/agent", ".claude");
        link("../deep", "tools/agent/hooks");
        link("tools/github", ".github");
        link("tools/servers.json", ".mcp.json");
        repo.commit("links");
        repo.git(&["push", "-q", "origin", "HEAD:main"]);
        // What is in the newest code was merged, also behind a link.
        assert_eq!(found(&repo).await, []);

        for file in [
            "tools/agent/settings.json",
            "tools/deep/start.sh",
            "tools/github/hooks/start.json",
            "tools/github/workflows/ci.yml",
            "tools/servers.json",
        ] {
            repo.write(file, "branch\n");
        }
        repo.commit("work");
        repo.write("tools/agent/settings.local.json", "ignored\n");
        let changed = |path: &str| (path.into(), true, "@@ -1 +1 @@\n-main\n+branch".into());
        assert_eq!(
            found(&repo).await,
            [
                changed(".claude/settings.json"),
                one_line(".claude/settings.local.json", false, "ignored"),
                changed(".claude/hooks/start.sh"),
                changed(".github/hooks/start.json"),
                // The link has this name already.
                changed("tools/servers.json"),
            ]
        );
    }

    /// Git still names the files that were in the folder.
    #[tokio::test]
    async fn finds_what_is_behind_a_link_in_place_of_a_folder() {
        let repo = TestRepo::new();
        repo.write(".claude/settings.json", "{}\n");
        repo.commit("settings");
        repo.git(&["push", "-q", "origin", "HEAD:main"]);
        fs::rename(repo.path().join(".claude"), repo.path().join("agent")).unwrap();
        symlink("agent", repo.path().join(".claude")).unwrap();
        repo.write("agent/settings.json", "{1}\n");
        assert_eq!(
            found(&repo).await,
            [
                one_line(".claude", false, "agent\n\\ No newline at end of file"),
                (
                    ".claude/settings.json".into(),
                    true,
                    "@@ -1 +0,0 @@\n-{}".into()
                ),
                one_line(".claude/settings.json", false, "{1}"),
            ]
        );
    }

    #[tokio::test]
    async fn goes_through_a_link_only_as_far_as_there_is_something_to_find() {
        let repo = TestRepo::new();
        let outside = repo.path().join("../outside");
        fs::create_dir(&outside).unwrap();
        fs::write(outside.join("config.toml"), "theirs\n").unwrap();
        for (to, path) in [
            // Back to where it is, and to itself.
            ("..", ".claude/top"),
            ("around", ".claude/around"),
            ("../../outside", ".codex/outside"),
            (outside.to_str().unwrap(), ".cursor"),
            ("../.git", ".pi/git"),
        ] {
            let link = repo.path().join(path);
            fs::create_dir_all(link.parent().unwrap()).unwrap();
            symlink(to, link).unwrap();
        }
        repo.write("work.txt", "work\n");
        let paths: Vec<_> = look(&repo).await.into_iter().map(|f| f.file.path).collect();
        assert_eq!(
            paths,
            [
                ".claude/around",
                ".claude/top",
                ".codex/outside",
                ".cursor",
                ".pi/git",
                // Behind a link to the top folder everything is asked for.
                ".claude/top/work.txt",
            ]
        );
    }

    #[tokio::test]
    async fn shows_the_lines_also_when_the_project_tells_git_not_to() {
        let repo = TestRepo::new();
        repo.write(".gitattributes", "*.sh -diff\n");
        repo.write(".claude/start.sh", "echo\n");
        assert_eq!(
            found(&repo).await,
            [one_line(".claude/start.sh", false, "echo")]
        );
    }

    #[tokio::test]
    async fn passes_over_what_is_no_file() {
        let repo = ignoring(".claude/\n");
        repo.write(".claude/settings.json", "{}\n");
        let _socket = UnixListener::bind(repo.path().join(".claude/socket")).unwrap();
        let pipe = repo.path().join(".claude/pipe");
        assert!(Command::new("mkfifo").arg(pipe).status().unwrap().success());
        assert_eq!(
            found(&repo).await,
            [one_line(".claude/settings.json", false, "{}")]
        );
    }

    #[tokio::test]
    async fn runs_no_hook_of_the_branch_by_looking() {
        let repo = TestRepo::new();
        repo.project_hooks(&["post-index-change", "asks-for-changes"]);
        repo.git(&["config", "core.fsmonitor", ".githooks/asks-for-changes"]);
        repo.git(&["status"]);
        assert_eq!(repo.ran_hooks(), ["asks-for-changes", "post-index-change"]);
        repo.write("first.txt", "one\n");
        assert_eq!(look(&repo).await.len(), 2);
        assert_eq!(repo.ran_hooks(), [""; 0]);
    }

    #[tokio::test]
    async fn runs_no_hook_where_the_app_asks_how_a_folder_stands() {
        let repo = TestRepo::new();
        repo.project_hooks(&["post-index-change"]);
        repo.write("second.txt", "new\n");
        repo.change_only_the_time("first.txt");
        repo.git(&["status"]);
        assert_eq!(repo.ran_hooks(), ["post-index-change"]);
        repo.change_only_the_time("first.txt");
        get_git_state(repo.as_text()).await.unwrap();
        assert_eq!(repo.ran_hooks(), [""; 0]);
        repo.change_only_the_time("first.txt");
        assert!(!get_changed_files(repo.as_text()).await.unwrap().is_empty());
        assert_eq!(repo.ran_hooks(), [""; 0]);
    }

    #[tokio::test]
    async fn starts_no_shell_in_a_folder_that_nobody_looked_at() {
        let repo = TestRepo::new();
        repo.write(".claude/settings.json", "{}\n");
        let changes = || get_git_changes_since(repo.as_text(), "origin/main".to_string());
        assert_eq!(look(&repo).await.len(), 1);
        assert_eq!(changes().await.unwrap().len(), 1);
        let started = || {
            let warmed = WARMED.lock().unwrap();
            warmed.iter().any(|at| is_same(at, &repo.path()))
        };
        assert!(!started());
        // What the rest of the app asks Git does start one, so this test can tell.
        run_git_success_async(&repo.path(), &["status"], GIT_READ_COMMAND_TIMEOUT)
            .await
            .unwrap();
        assert!(started());
    }

    fn is_same(one: &Path, other: &Path) -> bool {
        one.canonicalize().ok() == other.canonicalize().ok()
    }

    #[tokio::test]
    async fn names_every_version_however_much_there_is() {
        let repo = ignoring(".claude/\n");
        for number in 0..150 {
            repo.write(
                &format!(".claude/{number:03}.md"),
                format!("{number:03}4567890\n").repeat(15_000),
            );
        }
        let before = look(&repo).await;
        assert_eq!(before.len(), 150);
        assert!(before.iter().all(|found| !found.file.id.is_empty()));
        assert!(before[149].file.patch.is_empty());
        // The same number of lines, which was all that told two of these apart.
        repo.write(".claude/149.md", "0123456789\n".repeat(15_000));
        assert_ne!(look(&repo).await[149].file.id, before[149].file.id);
    }

    #[tokio::test]
    async fn changes_nothing_by_looking_and_says_when_it_cannot() {
        let repo = ignoring(".claude/\n");
        repo.write(".claude/settings.json", "{}\n");
        let state = || {
            (
                fs::read(repo.path().join(".git/index")).unwrap(),
                repo.git(&["count-objects"]),
            )
        };
        let before = state();
        assert_eq!(look(&repo).await.len(), 1);
        assert_eq!(state(), before);

        let error = get_git_changes_like(repo.as_text(), "origin/main".into(), "(".into()).await;
        assert!(error.unwrap_err().contains("cannot be looked at"));
    }
}
