//! Why Git did not commit or push, in words that say what to do about it. Git and GitHub
//! write for people who know them, and mostly name something other than the reason first.

use crate::services::ansi::strip_ansi;

/// Of what a hook printed the end, where the reason is. The rest can be a whole test run.
const MAX_LINES: usize = 15;

pub(super) struct Refusal {
    pub said: String,
    /// Whether the project has checks of its own for this step.
    pub has_hook: bool,
}

/// What to look for, and what it means. The first one that is found counts.
type Reasons = &'static [(&'static [&'static str], &'static str)];

const NOT_COMMITTED: Reasons = &[
    (
        // The second one when something was committed in the middle of sending.
        &["index.lock", "cannot lock ref"],
        "Something else is using Git in this folder. Try again in a moment",
    ),
    (
        &["Please tell me who you are", "empty ident name", "no name was given"],
        "Git does not know your name yet. Open a terminal, run git config --global user.name \"Your name\" and send it again",
    ),
    (
        &["failed to sign", "signing failed"],
        "This computer is set to sign what you commit, and that did not work. Try git commit in a terminal, where you can unlock your key",
    ),
    (
        &["No space left on device"],
        "This computer has no space left",
    ),
];

pub(super) const SOMEBODY_ELSE: &str = "Somebody else sent something to this branch meanwhile. Nothing was overwritten. Get their work into this folder first and then send it again";

const NOT_PUSHED: Reasons = &[
    (
        &["(non-fast-forward)", "(fetch first)", "(stale info)"],
        SOMEBODY_ELSE,
    ),
    (
        &["Push cannot contain secrets", "GITHUB PUSH PROTECTION"],
        "GitHub found a password or key in the changes and refused them. Take it out and send it again",
    ),
    (
        &["GH007"],
        "GitHub refused this because the commits show an email address that you keep private there. Set the one GitHub gives you with git config user.email, and send it again",
    ),
    (
        &["GH001"],
        "One of the files is larger than GitHub takes",
    ),
    (
        &["without `workflow` scope"],
        "Your sign-in to GitHub on this computer may not change the project's automatic checks (.github/workflows). Open a terminal, run gh auth refresh --scopes workflow and send it again",
    ),
    (
        &["Host key verification failed"],
        "This computer has not talked to GitHub this way before. Open a terminal, run ssh -T git@github.com, answer its question and send it again",
    ),
    (
        &["Permission denied (publickey"],
        "GitHub did not get a key from this computer. After a restart it is often locked. Open a terminal, run ssh-add and send it again",
    ),
    (
        &[
            "could not read Username",
            "could not read Password",
            "terminal prompts disabled",
            "Authentication failed",
            "Invalid username or",
        ],
        "This computer is not signed in to GitHub. Open a terminal, run gh auth login and send it again",
    ),
    (
        &[
            "Repository not found",
            "The requested URL returned error: 403",
            "Write access to repository not granted",
            "ERROR: Permission to",
            "remote: Permission to",
        ],
        "You may not send anything to this repository. Ask its owner for write access on GitHub",
    ),
    (
        &[
            "Could not resolve host",
            "Network is unreachable",
            "No route to host",
            "Operation timed out",
            "Connection timed out",
            "Connection refused",
            "Connection reset",
            "Failed to connect",
            "Couldn't connect to server",
        ],
        "GitHub cannot be reached. Check the internet connection and send it again",
    ),
];

pub(super) fn why_not_committed(refusal: &Refusal) -> String {
    if let Some(words) = known(NOT_COMMITTED, &refusal.said) {
        return words;
    }
    with_what_was_said(
        refusal.has_hook,
        "The changes could not be committed",
        refusal,
    )
}

pub(super) fn why_not_pushed(refusal: &Refusal) -> String {
    // Git asks the project's checks after it has reached GitHub and before it sends anything.
    // So nothing went wrong on the way then, and what a check prints can be about anything.
    let is_from_hook = refusal.has_hook
        && refusal.said.contains("failed to push some refs")
        && !refusal.said.contains("rejected]");
    if !is_from_hook {
        if let Some(words) = known(NOT_PUSHED, &refusal.said) {
            return words;
        }
    }
    with_what_was_said(is_from_hook, "This could not be sent to GitHub", refusal)
}

fn known(reasons: Reasons, said: &str) -> Option<String> {
    reasons
        .iter()
        .find(|(signs, _)| signs.iter().any(|sign| said.contains(sign)))
        .map(|(_, words)| words.to_string())
}

fn with_what_was_said(is_from_hook: bool, otherwise: &str, refusal: &Refusal) -> String {
    let first = if is_from_hook {
        "The project's own checks refused this"
    } else {
        otherwise
    };
    let lines: Vec<String> = refusal
        .said
        .lines()
        .map(strip_ansi)
        .filter(|line| !line.trim().is_empty())
        .collect();
    if lines.is_empty() {
        return first.to_string();
    }
    let end = lines[lines.len().saturating_sub(MAX_LINES)..].join("\n");
    format!("{first}:\n{end}")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pushed(said: &str) -> String {
        why_not_pushed(&Refusal {
            said: said.to_string(),
            has_hook: false,
        })
    }

    /// As Git and GitHub say it.
    #[test]
    fn says_what_to_do_about_what_github_says() {
        for (said, wanted) in [
            (
                "git@github.com: Permission denied (publickey).\nfatal: Could not read from remote repository.\n\nPlease make sure you have the correct access rights\nand the repository exists.",
                "run ssh-add",
            ),
            (
                "Host key verification failed.\nfatal: Could not read from remote repository.",
                "ssh -T",
            ),
            (
                "ssh: Could not resolve hostname github.com: nodename nor servname provided, or not known\nfatal: Could not read from remote repository.",
                "internet connection",
            ),
            (
                "ssh: connect to host github.com port 22: Network is unreachable",
                "internet connection",
            ),
            (
                "fatal: unable to access 'https://github.com/a/b.git/': Failed to connect to github.com port 443 after 75000 ms: Couldn't connect to server",
                "internet connection",
            ),
            (
                "fatal: could not read Username for 'https://github.com': terminal prompts disabled",
                "gh auth login",
            ),
            (
                "ERROR: Permission to a/b.git denied to someone.\nfatal: Could not read from remote repository.",
                "write access",
            ),
            (
                "ERROR: Repository not found.\nfatal: Could not read from remote repository.",
                "write access",
            ),
            (
                "To github.com:a/b.git\n ! [rejected]        hq/x -> hq/x (fetch first)\nerror: failed to push some refs to 'github.com:a/b.git'",
                "Nothing was overwritten",
            ),
            (
                "remote: error: GH013: Repository rule violations found for refs/heads/hq/x.\nremote: - GITHUB PUSH PROTECTION\nremote:   - Push cannot contain secrets\n ! [remote rejected] hq/x -> hq/x (push declined due to repository rule violations)",
                "password or key",
            ),
            (
                " ! [remote rejected] hq/x -> hq/x (refusing to allow an OAuth App to create or update workflow `.github/workflows/ci.yml` without `workflow` scope)",
                "gh auth refresh",
            ),
        ] {
            let words = pushed(said);
            assert!(words.contains(wanted), "{said}\n=> {words}");
            assert!(!words.contains("fatal"), "{words}");
        }
    }

    #[test]
    fn shows_the_end_of_what_nobody_foresaw() {
        let said: String = (0..100).map(|line| format!("line {line}\n")).collect();
        let words = pushed(&said);
        assert!(words.starts_with("This could not be sent to GitHub:\nline 85\n"));
        assert!(words.ends_with("line 99"));
        assert_eq!(pushed(" \n"), "This could not be sent to GitHub");
    }
}
