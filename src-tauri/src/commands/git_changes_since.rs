//! Everything a piece of work changed, with its lines: what is committed, what is not, and
//! new files. `git_changes` next door knows only what is not committed yet, and an agent
//! that finishes its work commits it, which made its list empty.
//!
//! Looking changes nothing. New files are only compared by Git once they are in an index, so
//! they go into a copy of it that is thrown away.

use super::git::{resolve_repo_path, trim_to_option, EnvSource};
use super::git_new_files::new_files;
use super::git_run::{ask_git, repo_root, GitRun, NO_HOOKS};
use serde::Serialize;
use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs::{self, File};
use std::io;
use std::path::Path;
use std::time::Duration;
use tempfile::TempDir;
use tokio::io::{AsyncBufRead, AsyncBufReadExt};

const LIMIT: Duration = Duration::from_secs(90);
/// Of one file. More than that nobody reads, and the screens would get slow.
const MAX_PATCH_BYTES: usize = 200 * 1024;
/// Of all files together, for a folder with thousands of new ones.
const MAX_PATCHES_BYTES: usize = 20 * 1024 * 1024;
/// Git takes a file above this for binary and does not read it into memory. An agent can
/// leave gigabytes behind.
const BIG_FILE: &str = "core.bigFileThreshold=4m";
pub(super) const REMOTE_BRANCHES: &str = "origin/";

#[derive(Debug, Default, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct FileChange {
    /// Of a renamed file the new name.
    pub path: String,
    pub added: u32,
    pub removed: u32,
    /// Gone in the end. The numbers do not say so: those of a binary file are always 0.
    pub is_deleted: bool,
    /// From the first `@@` on, as GitHub gives it. Empty when there are no lines to show (a
    /// binary file, only another name) or too many.
    pub patch: String,
    /// Git's name for exactly this content, also when there are no lines to show. Empty when
    /// the content is not what changed, and when Git did not get to it any more.
    pub id: String,
}

/// @param base what the work was started from, such as `origin/main`. What others added
///   there since does not count.
#[tauri::command]
pub async fn get_git_changes_since(path: String, base: String) -> Result<Vec<FileChange>, String> {
    let root = repo_root(&resolve_repo_path(&path)?).await?;
    let new = new_files(&root, EnvSource::Lite).await?;
    read_changes(&root, &base, &new, None).await
}

/// Which files are asked for, by their path from the top folder on.
pub(super) type Wanted<'a> = &'a (dyn Fn(&str) -> bool + Sync);

/// @param there files of the folder that Git reads whatever its index says: new ones, which
///   are not in it.
/// @param only the files that are asked for, if not all. Then each stands under its own path:
///   of a renamed one there would be no lines, and who asks for a few files wants to read
///   them. So the lines are also there when the project tells Git to show none
///   (`.gitattributes`), which would hide a script. Its numbers stay 0 then. The price is
///   that a picture comes as text that nobody can read, and that Git reads a big file as a
///   whole. One above 1 GB is too much for it, and is an error.
pub(super) async fn read_changes(
    root: &Path,
    base: &str,
    there: &[Vec<u8>],
    only: Option<Wanted<'_>>,
) -> Result<Vec<FileChange>, String> {
    let start = where_they_parted(root, base).await?;
    let index = copy_of_index(root).await?;
    let index_file = index.path().join("index");
    let env = [
        ("GIT_INDEX_FILE", index_file.as_os_str()),
        ("GIT_OPTIONAL_LOCKS", OsStr::new("0")),
    ];

    if !there.is_empty() {
        let announced = GitRun {
            path: root,
            args: &[&NO_HOOKS[..], &["update-index", "-z", "--index-info"]].concat(),
            env: &env,
            input: &announcements(there, &start),
            env_source: EnvSource::Lite,
            limit: LIMIT,
        }
        .bytes()
        .await?;
        if !announced.status.success() {
            return Err(cannot_show(&announced.said));
        }
    }

    let kind: &[&str] = match only {
        Some(_) => &["--no-renames", "--text"],
        None => &["--find-renames"],
    };
    let diff = GitRun {
        path: root,
        // What people set for their own `git diff` must not change what is read here.
        args: &[
            &NO_HOOKS[..],
            &[
                "-c",
                BIG_FILE,
                "-c",
                "diff.autoRefreshIndex=true",
                "diff",
                "--raw",
                "--numstat",
                "--patch",
                "-z",
                "--full-index",
                "--no-relative",
                "--no-color",
                "--no-ext-diff",
                "--no-textconv",
                "--submodule=short",
            ],
            kind,
            &[start.as_str()],
        ]
        .concat(),
        env: &env,
        input: &[],
        env_source: EnvSource::Lite,
        limit: LIMIT,
    }
    .read_with(|output| read_diff(output, only))
    .await?;
    if diff.read.is_whole && !diff.status.success() {
        return Err(cannot_show(&diff.said));
    }
    Ok(diff.read.files)
}

fn cannot_show(said: &str) -> String {
    format!("The changes cannot be shown: {}", said.trim())
}

/// The commit where the work left `base`, or the newest one of `base` that was merged in
/// since. The same for what is looked through and for what is sent.
pub(super) async fn where_they_parted(root: &Path, base: &str) -> Result<String, String> {
    let unknown = || format!("“{base}” is not known in this folder");
    // It would be an option to Git.
    if base.is_empty() || base.starts_with('-') {
        return Err(unknown());
    }
    // Git takes a branch of the person for it when there is one with the same name. That one
    // can have commits that are nowhere else, and they would not be shown.
    let place = if base.starts_with(REMOTE_BRANCHES) {
        "refs/remotes/"
    } else {
        ""
    };
    let commit = format!("{place}{base}^{{commit}}");
    let base = ask_git(root, &["rev-parse", "--verify", &commit])
        .await
        .map_err(|error| {
            log::info!("{error}");
            unknown()
        })?;
    ask_git(root, &["merge-base", base.trim(), "HEAD"])
        .await
        .ok()
        .and_then(trim_to_option)
        .ok_or_else(|| "This folder has nothing in common with where it should have started".into())
}

async fn copy_of_index(root: &Path) -> Result<TempDir, String> {
    let index = ask_git(root, &["rev-parse", "--git-path", "index"]).await?;
    let index = root.join(index.trim_end_matches(['\r', '\n']));
    copy_with_time(&index)
        .map_err(|error| format!("The changes cannot be shown: the index was not copied: {error}"))
}

/// With its time: Git reads a file again when it was changed in the same second as the index,
/// and would take an edit of that second for no change if the index looked newer.
fn copy_with_time(index: &Path) -> io::Result<TempDir> {
    let directory = tempfile::tempdir()?;
    let copy = directory.path().join("index");
    fs::copy(index, &copy)?;
    let written = fs::metadata(index)?.modified()?;
    File::options()
        .write(true)
        .open(&copy)?
        .set_modified(written)?;
    Ok(directory)
}

/// Lines for `update-index --index-info` that say that these files exist, in place of what the
/// index says about them. Their content is not read here, and nothing is stored. With no size
/// or time known Git looks at the file itself, so it never asks for the content that an entry
/// must name. Any id will do.
fn announcements(files: &[Vec<u8>], any_id: &str) -> Vec<u8> {
    let mut lines = Vec::new();
    for file in files {
        lines.extend_from_slice(format!("100644 {any_id}\t").as_bytes());
        lines.extend_from_slice(file);
        lines.push(0);
    }
    lines
}

struct Diff {
    files: Vec<FileChange>,
    /// False when there was more than anybody can look at.
    is_whole: bool,
}

/// Reads `git diff --raw --numstat --patch -z`: a record for each file, then one with its
/// numbers, an empty one, and then the patches in the same order. All of one run, since an
/// agent may be writing meanwhile and a second one would not fit to the first.
///
/// A path that is not asked for is passed over. For those that are, Git is always read to
/// the end, because who asks for them goes by the `id` of each.
async fn read_diff(
    mut output: impl AsyncBufRead + Unpin,
    only: Option<Wanted<'_>>,
) -> io::Result<Diff> {
    let mut files: Vec<FileChange> = Vec::new();
    let mut places: HashMap<Vec<u8>, usize> = HashMap::new();
    // To which file each patch belongs, if to one that is asked for.
    let mut owners: Vec<Option<usize>> = Vec::new();
    while let Some(record) = next_record(&mut output).await? {
        if record.is_empty() {
            break;
        }
        if record.starts_with(b":") {
            let status = *record
                .rsplit(|byte| *byte == b' ')
                .next()
                .and_then(<[u8]>::first)
                .unwrap_or(&b'M');
            let mut path = next_record(&mut output).await?.unwrap_or_default();
            if matches!(status, b'R' | b'C') {
                path = next_record(&mut output).await?.unwrap_or_default();
            }
            let name = String::from_utf8_lossy(&path).into_owned();
            let place = only
                .is_none_or(|is_wanted| is_wanted(&name))
                .then_some(files.len());
            if let Some(place) = place {
                files.push(FileChange {
                    path: name,
                    is_deleted: status == b'D',
                    ..FileChange::default()
                });
                places.insert(path, place);
            }
            // A file that became a link, or the other way round, is shown as deleted and new.
            owners.extend(std::iter::repeat_n(
                place,
                if status == b'T' { 2 } else { 1 },
            ));
            continue;
        }
        let mut parts = record.splitn(3, |byte| *byte == b'\t');
        let (added, removed) = (number(parts.next()), number(parts.next()));
        let mut path = parts.next().unwrap_or_default().to_vec();
        if path.is_empty() {
            // Renamed: the old name, then the new one.
            next_record(&mut output).await?;
            path = next_record(&mut output).await?.unwrap_or_default();
        }
        if let Some(file) = places.get(&path).and_then(|place| files.get_mut(*place)) {
            (file.added, file.removed) = (added, removed);
        }
    }

    let mut patches = Patches::new(files.len());
    let mut owners = owners.into_iter();
    let mut owner = None;
    let mut are_lines = false;
    let mut line = Vec::new();
    let mut is_whole = true;
    while output.read_until(b'\n', &mut line).await? > 0 {
        // Lines of a file always start with a space, a plus or a minus, so these two are
        // never one. What is between them only names the file, which is known.
        if line.starts_with(b"diff --git ") {
            owner = owners.next().flatten();
            are_lines = false;
        }
        if let Some(owner) = owner.filter(|_| !are_lines) {
            if let Some(id) = id_after(&line) {
                files[owner].id = id;
            }
        }
        are_lines |= line.starts_with(b"@@ ");
        if let Some(owner) = owner.filter(|_| are_lines) {
            patches.add(owner, &line);
        }
        line.clear();
        if only.is_none() && patches.are_too_many() {
            is_whole = false;
            break;
        }
    }
    for (file, patch) in files.iter_mut().zip(patches.into_texts()) {
        file.patch = patch;
    }
    Ok(Diff { files, is_whole })
}

async fn next_record(output: &mut (impl AsyncBufRead + Unpin)) -> io::Result<Option<Vec<u8>>> {
    let mut record = Vec::new();
    if output.read_until(0, &mut record).await? == 0 {
        return Ok(None);
    }
    if record.last() == Some(&0) {
        record.pop();
    }
    Ok(Some(record))
}

/// From `index <before>..<after> <mode>`. Of a file that is gone it is all zeros.
fn id_after(line: &[u8]) -> Option<String> {
    let line = std::str::from_utf8(line).ok()?;
    let (_, after) = line.strip_prefix("index ")?.split_once("..")?;
    let id = after.split_whitespace().next()?;
    (!id.bytes().all(|byte| byte == b'0')).then(|| id.to_string())
}

/// A binary file has a dash instead of a number.
fn number(text: Option<&[u8]>) -> u32 {
    text.and_then(|text| std::str::from_utf8(text).ok())
        .and_then(|text| text.parse().ok())
        .unwrap_or(0)
}

/// The patches while they come in, with an eye on how long they get.
struct Patches {
    of: Vec<Patch>,
    kept: usize,
    /// The one that was over the limit for all.
    last: usize,
}

#[derive(Clone, Default)]
struct Patch {
    text: Vec<u8>,
    is_too_long: bool,
}

impl Patches {
    fn new(files: usize) -> Self {
        Self {
            of: vec![Patch::default(); files],
            kept: 0,
            last: 0,
        }
    }

    fn add(&mut self, file: usize, line: &[u8]) {
        if self.of[file].is_too_long || self.are_too_many() {
            return;
        }
        let patch = &mut self.of[file];
        self.last = file;
        if patch.text.len() + line.len() > MAX_PATCH_BYTES {
            self.kept -= patch.text.len();
            *patch = Patch {
                text: Vec::new(),
                is_too_long: true,
            };
            return;
        }
        patch.text.extend_from_slice(line);
        self.kept += line.len();
    }

    fn are_too_many(&self) -> bool {
        self.kept > MAX_PATCHES_BYTES
    }

    fn into_texts(mut self) -> impl Iterator<Item = String> {
        // Half a patch would look like a whole one.
        if self.are_too_many() {
            self.of[self.last].text.clear();
        }
        self.of.into_iter().map(|patch| {
            let text = String::from_utf8_lossy(&patch.text);
            text.strip_suffix('\n').unwrap_or(&text).to_string()
        })
    }
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::git_test_repo::TestRepo;
    use super::*;
    use std::os::unix::fs::symlink;
    use std::time::{SystemTime, UNIX_EPOCH};

    /// Without their ids, which one test of its own looks at.
    async fn changes(repo: &TestRepo) -> Vec<FileChange> {
        let mut files = with_ids(repo).await;
        for file in &mut files {
            file.id.clear();
        }
        files
    }

    async fn with_ids(repo: &TestRepo) -> Vec<FileChange> {
        get_git_changes_since(repo.as_text(), "origin/main".to_string())
            .await
            .unwrap()
    }

    fn change(path: &str, added: u32, removed: u32, patch: &str) -> FileChange {
        FileChange {
            path: path.to_string(),
            added,
            removed,
            is_deleted: false,
            patch: patch.to_string(),
            id: String::new(),
        }
    }

    fn deleted(path: &str, removed: u32, patch: &str) -> FileChange {
        FileChange {
            is_deleted: true,
            ..change(path, 0, removed, patch)
        }
    }

    #[tokio::test]
    async fn shows_what_is_committed_what_is_not_and_what_is_new() {
        let repo = TestRepo::new();
        assert_eq!(changes(&repo).await, []);
        repo.write("first.txt", "one\n2\nthree\n");
        repo.commit("work");
        repo.write("first.txt", "one\n2\n3\n");
        repo.write("new.txt", "new\n");
        assert_eq!(
            changes(&repo).await,
            [
                change(
                    "first.txt",
                    2,
                    2,
                    "@@ -1,3 +1,3 @@\n one\n-two\n-three\n+2\n+3"
                ),
                change("new.txt", 1, 0, "@@ -0,0 +1 @@\n+new"),
            ]
        );
        // From a folder inside it is the same.
        repo.write("inside/a.txt", "a\n");
        let inside = format!("{}/inside", repo.as_text());
        let from_inside = get_git_changes_since(inside, "origin/main".to_string()).await;
        assert_eq!(from_inside.unwrap(), with_ids(&repo).await);
    }

    #[tokio::test]
    async fn leaves_out_what_others_did_meanwhile() {
        let repo = TestRepo::new();
        repo.write("mine.txt", "mine\n");
        repo.commit("mine");
        repo.git(&["switch", "-q", "main"]);
        repo.write("theirs.txt", "theirs\n");
        repo.commit("theirs");
        repo.git(&["push", "-q", "origin", "main"]);
        repo.git(&["switch", "-q", "hq/work"]);
        let paths: Vec<_> = changes(&repo).await.into_iter().map(|c| c.path).collect();
        assert_eq!(paths, ["mine.txt"]);
    }

    #[tokio::test]
    async fn copes_with_every_kind_of_change() {
        let repo = TestRepo::new();
        repo.write("gone.txt", "gone\n");
        repo.write("old name.txt", "1\n2\n3\n4\n5\n6\n7\n8\n");
        repo.write("picture.bin", [0_u8, 1, 2]);
        repo.write("gone.bin", [0_u8, 1, 2]);
        repo.write("link", "a file\n");
        repo.write("run.sh", "echo\n");
        repo.write("both.txt", "a\n");
        repo.commit("start");
        repo.git(&["push", "-q", "origin", "HEAD:main"]);

        fs::remove_file(repo.path().join("gone.txt")).unwrap();
        fs::remove_file(repo.path().join("gone.bin")).unwrap();
        repo.write("new.bin", [0_u8, 3, 4]);
        repo.git(&["mv", "old name.txt", "näme \"new\"\t.txt"]);
        repo.write("picture.bin", [0_u8, 1, 3]);
        fs::remove_file(repo.path().join("link")).unwrap();
        symlink("first.txt", repo.path().join("link")).unwrap();
        repo.git(&["update-index", "--chmod=+x", "run.sh"]);
        std::process::Command::new("chmod")
            .args(["+x", "run.sh"])
            .current_dir(repo.path())
            .status()
            .unwrap();
        // A folder where a file was.
        fs::remove_file(repo.path().join("both.txt")).unwrap();
        repo.write("both.txt/inside.txt", "b\n");
        repo.write("[a] *.txt", "diff --git a/x b/x\n@@ -1 +1 @@\n");
        repo.write("empty.txt", "");
        repo.write("no end.txt", "no end");
        symlink("nowhere", repo.path().join("new link")).unwrap();
        repo.write(".gitignore", "*.log\n");
        repo.write("noise.log", "noise\n");

        let mut found = changes(&repo).await;
        found.sort_by(|a, b| a.path.cmp(&b.path));
        let mut wanted = [
            change(".gitignore", 1, 0, "@@ -0,0 +1 @@\n+*.log"),
            change(
                "[a] *.txt",
                2,
                0,
                "@@ -0,0 +1,2 @@\n+diff --git a/x b/x\n+@@ -1 +1 @@",
            ),
            deleted("both.txt", 1, "@@ -1 +0,0 @@\n-a"),
            change("both.txt/inside.txt", 1, 0, "@@ -0,0 +1 @@\n+b"),
            change("empty.txt", 0, 0, ""),
            deleted("gone.bin", 0, ""),
            deleted("gone.txt", 1, "@@ -1 +0,0 @@\n-gone"),
            change(
                "link",
                1,
                1,
                "@@ -1 +0,0 @@\n-a file\n@@ -0,0 +1 @@\n+first.txt\n\\ No newline at end of file",
            ),
            change(
                "new link",
                1,
                0,
                "@@ -0,0 +1 @@\n+nowhere\n\\ No newline at end of file",
            ),
            change(
                "no end.txt",
                1,
                0,
                "@@ -0,0 +1 @@\n+no end\n\\ No newline at end of file",
            ),
            change("näme \"new\"\t.txt", 0, 0, ""),
            change("new.bin", 0, 0, ""),
            change("picture.bin", 0, 0, ""),
            change("run.sh", 0, 0, ""),
        ];
        wanted.sort_by(|a, b| a.path.cmp(&b.path));
        assert_eq!(found, wanted);
    }

    #[tokio::test]
    async fn names_the_content_also_where_no_lines_are_shown() {
        let repo = TestRepo::new();
        fs::remove_file(repo.path().join("first.txt")).unwrap();
        repo.write("huge.txt", "0123456789\n".repeat(500_000));
        repo.write("index.txt", "index 1..2\n");
        repo.write("picture.bin", [0_u8, 1, 2]);
        let ids: Vec<_> = with_ids(&repo).await.into_iter().map(|c| c.id).collect();
        let id = |file| repo.git(&["hash-object", file]);
        assert_eq!(
            ids,
            [
                String::new(),
                id("huge.txt"),
                id("index.txt"),
                id("picture.bin"),
            ]
        );
    }

    #[tokio::test]
    async fn changes_nothing_by_looking() {
        let repo = TestRepo::new();
        repo.write("first.txt", "one\n");
        repo.git(&["add", "first.txt"]);
        repo.write("first.txt", "one\ntwo\n");
        repo.write("new.txt", "new\n");
        let state = || {
            (
                fs::read(repo.path().join(".git/index")).unwrap(),
                fs::metadata(repo.path().join(".git/index"))
                    .unwrap()
                    .modified()
                    .unwrap(),
                repo.git(&["count-objects"]),
                repo.git(&["--no-optional-locks", "status", "--porcelain"]),
            )
        };
        let before = state();
        assert_eq!(changes(&repo).await.len(), 2);
        assert_eq!(state(), before);
        assert!(!repo.path().join(".git/index.lock").exists());
    }

    /// Git compares whole seconds. An edit right after a commit, with the same length, is
    /// only seen when the copy of the index keeps its time.
    #[tokio::test]
    async fn sees_an_edit_in_the_second_of_the_commit() {
        let repo = TestRepo::new();
        let part_of_second = || {
            let now = SystemTime::now().duration_since(UNIX_EPOCH).unwrap();
            now.subsec_millis()
        };
        while part_of_second() > 100 {
            tokio::time::sleep(Duration::from_millis(5)).await;
        }
        repo.write("quick.txt", "a\n");
        repo.commit("quick");
        repo.write("quick.txt", "b\n");
        repo.git(&["push", "-q", "origin", "HEAD:main"]);
        tokio::time::sleep(Duration::from_millis(1_100)).await;
        assert_eq!(
            changes(&repo).await,
            [change("quick.txt", 1, 1, "@@ -1 +1 @@\n-a\n+b")]
        );
    }

    #[tokio::test]
    async fn shows_both_versions_while_they_are_put_together() {
        let repo = TestRepo::new();
        repo.write("first.txt", "mine\n");
        repo.commit("mine");
        repo.git(&["switch", "-q", "-c", "theirs", "origin/main"]);
        repo.write("first.txt", "theirs\n");
        repo.commit("theirs");
        repo.git(&["switch", "-q", "hq/work"]);
        let merged = std::process::Command::new("git")
            .args(["merge", "-q", "theirs"])
            .current_dir(repo.path())
            .output()
            .unwrap();
        assert!(!merged.status.success());
        let found = changes(&repo).await;
        assert_eq!(found.len(), 1, "{found:?}");
        assert!(found[0].patch.contains("+<<<<<<< HEAD"), "{found:?}");
        assert!(found[0].patch.contains("+theirs"), "{found:?}");
    }

    #[tokio::test]
    async fn leaves_out_the_lines_when_there_are_too_many() {
        let repo = TestRepo::new();
        repo.write("a.txt", "0123456789\n".repeat(30_000));
        repo.write("b.txt", "short\n");
        repo.write("huge.txt", "0123456789\n".repeat(500_000));
        assert_eq!(
            changes(&repo).await,
            [
                change("a.txt", 30_000, 0, ""),
                change("b.txt", 1, 0, "@@ -0,0 +1 @@\n+short"),
                change("huge.txt", 0, 0, ""),
            ]
        );
    }

    #[tokio::test]
    async fn copes_with_very_many_files() {
        let repo = TestRepo::new();
        let text = "0123456789\n".repeat(1_000);
        for number in 0..3_000 {
            repo.write(&format!("many/{number:04}.txt"), &text);
        }
        let found = changes(&repo).await;
        assert_eq!(found.len(), 3_000);
        assert!(found.iter().all(|file| file.added == 1_000));
        let kept: usize = found.iter().map(|file| file.patch.len()).sum();
        assert!(kept > MAX_PATCHES_BYTES / 2 && kept <= MAX_PATCHES_BYTES);
        // Whole ones first, then none.
        let whole = found.iter().take_while(|f| !f.patch.is_empty()).count();
        assert!(found[..whole]
            .iter()
            .all(|f| f.patch.len() == found[0].patch.len()));
        assert!(found[whole..].iter().all(|f| f.patch.is_empty()));
    }

    #[tokio::test]
    async fn reads_the_same_whatever_the_person_has_set() {
        let repo = TestRepo::new();
        for (name, value) in [
            ("diff.noprefix", "true"),
            ("diff.mnemonicPrefix", "true"),
            ("diff.external", "false"),
            ("diff.renames", "false"),
            ("diff.autoRefreshIndex", "false"),
            ("color.ui", "always"),
            ("color.diff", "always"),
            ("core.quotePath", "true"),
            ("diff.relative", "true"),
            ("diff.submodule", "log"),
        ] {
            repo.git(&["config", name, value]);
        }
        repo.write("first.txt", "one\ntwo\n");
        repo.write("ü/new.txt", "new\n");
        assert_eq!(
            changes(&repo).await,
            [
                change("first.txt", 0, 1, "@@ -1,3 +1,2 @@\n one\n two\n-three"),
                change("ü/new.txt", 1, 0, "@@ -0,0 +1 @@\n+new"),
            ]
        );
    }

    #[tokio::test]
    async fn leaves_out_a_repository_inside_this_one() {
        let repo = TestRepo::new();
        repo.write("other/a.txt", "a\n");
        repo.git(&["-C", "other", "init", "-q"]);
        repo.write("new.txt", "new\n");
        let found = changes(&repo).await;
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].path, "new.txt");
    }

    #[tokio::test]
    async fn says_when_it_does_not_know_the_start() {
        let repo = TestRepo::new();
        for base in ["origin/nothing", "", "--output=owned", "main..hq/work"] {
            let error = get_git_changes_since(repo.as_text(), base.to_string())
                .await
                .unwrap_err();
            assert!(error.contains("not known"), "{error}");
        }
        assert!(!repo.path().join("owned").exists());
        repo.git(&["switch", "-q", "--orphan", "alone"]);
        repo.write("alone.txt", "alone\n");
        repo.commit("alone");
        let error = get_git_changes_since(repo.as_text(), "origin/main".to_string()).await;
        assert!(error.unwrap_err().contains("nothing in common"));
    }
}
