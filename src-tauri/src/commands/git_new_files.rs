//! New files, which Git does not know yet: which of them belong to the work. The same for
//! what is shown and for what is sent, so that nobody sends a file they were not shown.

use super::git::{EnvSource, GIT_STATUS_COMMAND_TIMEOUT};
use super::git_run::{GitRun, NO_HOOKS};
use std::path::Path;

/// The new files of a repository that it does not ignore, seen from its top folder `root`.
/// As bytes, because a name need not be text.
///
/// A folder that is a repository itself, such as other work that an agent put inside this
/// one, is left out. Git would add it as a pointer that nobody else can follow.
pub(super) async fn new_files(root: &Path, env_source: EnvSource) -> Result<Vec<Vec<u8>>, String> {
    let mut files = list_files(root, &["--others", "--exclude-standard"], env_source).await?;
    files.retain(|file| !file.ends_with(b"/"));
    Ok(files)
}

/// @param which options of `git ls-files`
pub(super) async fn list_files(
    root: &Path,
    which: &[&str],
    env_source: EnvSource,
) -> Result<Vec<Vec<u8>>, String> {
    let listed = GitRun {
        path: root,
        args: &[&NO_HOOKS[..], &["ls-files", "-z"], which].concat(),
        env: &[],
        input: &[],
        env_source,
        limit: GIT_STATUS_COMMAND_TIMEOUT,
    }
    .bytes()
    .await?;
    if !listed.status.success() {
        return Err(format!(
            "The files in this folder could not be listed: {}",
            listed.said.trim()
        ));
    }
    Ok(listed
        .read
        .split(|byte| *byte == 0)
        .filter(|file| !file.is_empty())
        .map(<[u8]>::to_vec)
        .collect())
}
