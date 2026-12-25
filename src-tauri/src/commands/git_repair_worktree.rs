//! Bringing a work folder and the person's copy of the repository together again after that
//! copy was moved. Each of the two knows the other by its place, so Git takes the folder for
//! no repository at all then, and what an agent did in it could not be sent, nor the folder
//! be taken away.
//!
//! Only these two places are written. The files, the branch and what is committed stay as
//! they are, and a folder that is whole is left alone.

use super::git::{
    require_nonempty, resolve_repo_path, run_git_success_async, GIT_READ_COMMAND_TIMEOUT,
};

/// @param path where the person's copy is now. Another copy of the same repository does not
///   know the folder, and that is an error
#[tauri::command]
pub async fn git_repair_worktree(path: String, worktree_path: String) -> Result<(), String> {
    let copy = resolve_repo_path(&path)?;
    let folder = require_nonempty(&worktree_path, "Worktree path")?;
    let args = ["worktree", "repair", "--", &folder];
    run_git_success_async(&copy, &args, GIT_READ_COMMAND_TIMEOUT).await?;
    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use super::super::git_changes_since::get_git_changes_since;
    use super::super::git_test_repo::TestRepo;
    use super::*;

    #[tokio::test]
    async fn finds_the_folder_again_after_the_copy_was_moved() {
        let repo = TestRepo::new();
        let around = repo.path().parent().unwrap().to_path_buf();
        let place = |name: &str| around.join(name).to_str().unwrap().to_string();
        let folder = place("work-worktrees/a");
        repo.git(&["worktree", "add", "-q", "-b", "hq/a", &folder]);
        std::fs::write(format!("{folder}/new.txt"), "new\n").unwrap();
        repo.git(&["clone", "-q", "../origin.git", "../another"]);
        std::fs::rename(repo.path(), place("moved")).unwrap();

        let changes = || get_git_changes_since(folder.clone(), "origin/main".to_string());
        assert!(changes().await.is_err());
        let repair = |copy: &str| git_repair_worktree(place(copy), folder.clone());
        assert!(repair("work").await.is_err());
        assert!(repair("another").await.is_err());
        repair("moved").await.unwrap();
        let found = changes().await.unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].path, "new.txt");
        // Once more changes nothing.
        repair("moved").await.unwrap();
        assert_eq!(changes().await.unwrap(), found);
    }
}
