use super::*;
use crate::services::process::{pid_t_from_u32, process_is_alive};
use std::fs;
use std::net::TcpListener;
use std::time::Instant;
use tempfile::{tempdir, TempDir};

/// Starts a server and something beside it, as a real project does.
///
/// Not Python's `http.server`: before it answers, it asks the network for the name of this
/// computer. On GitHub's Macs that took longer than these tests wait.
const SERVER: &str = r#"
echo "started in $PWD"
echo "a warning" >&2
echo x >> starts
sleep 300 &
echo $! >> pids
python3 -c '
import sys, socketserver
socketserver.TCPServer.allow_reuse_address = True
address = ("127.0.0.1", int(sys.argv[1]))
socketserver.TCPServer(address, socketserver.BaseRequestHandler).serve_forever()
' "$1" &
echo $! >> pids
wait
"#;

struct Project(TempDir);

impl Project {
    fn new(script: &str, port: u16) -> Self {
        let folder = tempdir().unwrap();
        fs::create_dir(folder.path().join(".bolster")).unwrap();
        fs::write(folder.path().join("try.sh"), script).unwrap();
        let plan =
            format!(r#"{{ "run": ["sh", "try.sh", "{port}"], "url": "http://127.0.0.1:{port}" }}"#);
        fs::write(folder.path().join(".bolster/try.json"), plan).unwrap();
        Self(folder)
    }

    fn folder(&self) -> &str {
        self.0.path().to_str().unwrap()
    }

    fn lines(&self, file: &str) -> Vec<String> {
        let text = fs::read_to_string(self.0.path().join(file)).unwrap_or_default();
        text.lines().map(str::to_string).collect()
    }

    fn is_anything_left(&self) -> bool {
        self.lines("pids")
            .iter()
            .any(|pid| process_is_alive(pid_t_from_u32(pid.parse().unwrap()).unwrap()))
    }
}

fn free_port() -> u16 {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    listener.local_addr().unwrap().port()
}

async fn start(tryouts: &Tryouts, project: &Project) -> Result<Tryout, NotStarted> {
    tryouts
        .start(project.folder(), || async { std::env::vars().collect() })
        .await
}

async fn until(what: impl Fn() -> String, is_so: impl Fn() -> bool) {
    let deadline = Instant::now() + Duration::from_secs(20);
    while !is_so() {
        assert!(Instant::now() < deadline, "never happened: {}", what());
        tokio::time::sleep(Duration::from_millis(20)).await;
    }
}

async fn until_it_is(tryouts: &Tryouts, project: &Project, state: TryoutState) -> Tryout {
    let now = || tryouts.get(project.folder()).unwrap();
    // With what it printed, because on another computer nobody can look.
    until(
        || format!("{state:?}, {:?}", now()),
        || now().state == state,
    )
    .await;
    now()
}

#[tokio::test]
async fn runs_until_it_is_stopped_and_leaves_nothing() {
    let tryouts = Tryouts::default();
    let project = Project::new(SERVER, free_port());
    assert!(Tryouts::is_offered(project.folder()));
    assert_eq!(tryouts.get(project.folder()), None);

    let first = start(&tryouts, &project).await.unwrap();
    assert_eq!(first.state, TryoutState::Starting);
    let running = until_it_is(&tryouts, &project, TryoutState::Running).await;
    let folder = dunce::canonicalize(project.folder()).unwrap();
    assert!(running
        .log
        .contains(&format!("started in {}", folder.display())));
    assert!(running.log.contains("a warning"));

    // The same one, however the folder is written.
    let again = tryouts
        .start(&format!("{}/.bolster/..", project.folder()), || async {
            Vec::new()
        })
        .await;
    assert_eq!(again.unwrap().state, TryoutState::Running);
    assert_eq!(project.lines("starts").len(), 1);

    tryouts.stop(project.folder()).await.unwrap();
    assert!(!project.is_anything_left());
    assert!(TcpListener::bind(
        running
            .url
            .trim_start_matches("http://")
            .trim_end_matches('/')
    )
    .is_ok());
    assert_eq!(tryouts.get(project.folder()), None);
    tryouts.stop(project.folder()).await.unwrap();

    start(&tryouts, &project).await.unwrap();
    until_it_is(&tryouts, &project, TryoutState::Running).await;
    tryouts.stop(project.folder()).await.unwrap();
    assert!(!project.is_anything_left());
}

#[tokio::test]
async fn pressed_twice_it_starts_once() {
    let tryouts = Tryouts::default();
    let project = Project::new(SERVER, free_port());
    let (first, second) = tokio::join!(start(&tryouts, &project), start(&tryouts, &project));
    assert!(first.is_ok() && second.is_ok());
    until_it_is(&tryouts, &project, TryoutState::Running).await;
    assert_eq!(project.lines("starts").len(), 1);
    tryouts.stop(project.folder()).await.unwrap();
}

#[tokio::test]
async fn stopped_while_it_starts_it_does_not_run_on() {
    let tryouts = Tryouts::default();
    let project = Project::new(SERVER, free_port());
    let slow = tryouts.start(project.folder(), || async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        std::env::vars().collect()
    });
    let stop = async {
        tokio::time::sleep(Duration::from_millis(50)).await;
        tryouts.stop(project.folder()).await
    };
    let (started, stopped) = tokio::join!(slow, stop);
    assert!(started.is_ok() && stopped.is_ok());
    assert_eq!(tryouts.get(project.folder()), None);
    assert!(!project.is_anything_left());
}

#[tokio::test]
async fn quitting_ends_also_what_does_not_want_to() {
    let tryouts = Tryouts::default();
    let stubborn = "trap '' TERM\necho $$ >> pids\nsleep 300 &\necho $! >> pids\nwait\nsleep 300\n";
    let projects = [
        Project::new(stubborn, free_port()),
        Project::new(SERVER, free_port()),
    ];
    for project in &projects {
        start(&tryouts, project).await.unwrap();
        until(
            || "it has started".to_string(),
            || project.lines("pids").len() == 2,
        )
        .await;
    }
    let before = Instant::now();
    tryouts.stop_all();
    assert!(before.elapsed() < QUIT_GRACE * 3);
    assert!(projects.iter().all(|project| !project.is_anything_left()));

    let refused = start(&tryouts, &projects[0]).await.unwrap_err();
    assert_eq!(refused, "Bolster HQ is closing".to_string().into());
}

#[tokio::test]
async fn when_the_command_ends_it_is_over() {
    let tryouts = Tryouts::default();
    let script = "sleep 300 &\necho $! >> pids\necho no >&2\nexit 3\n";
    let project = Project::new(script, free_port());
    start(&tryouts, &project).await.unwrap();
    let ended = until_it_is(&tryouts, &project, TryoutState::Stopped).await;
    assert!(ended.log.starts_with("no"), "{}", ended.log);
    assert!(ended.log.contains("exit status: 3"), "{}", ended.log);
    assert!(!project.is_anything_left());

    // It can be mended and started again.
    fs::write(project.0.path().join("try.sh"), SERVER).unwrap();
    start(&tryouts, &project).await.unwrap();
    until_it_is(&tryouts, &project, TryoutState::Running).await;
    tryouts.stop(project.folder()).await.unwrap();
}

#[tokio::test]
async fn leaves_another_program_at_its_address_alone() {
    let tryouts = Tryouts::default();
    let other = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = other.local_addr().unwrap().port();
    let project = Project::new(SERVER, port);
    let refused = start(&tryouts, &project).await.unwrap_err();
    assert!(refused.message.contains("Another program"), "{refused:?}");
    assert_eq!(refused.taken_url, Some(format!("http://127.0.0.1:{port}/")));
    assert_eq!(refused.other_folder, None);
    assert!(project.lines("starts").is_empty());
    assert_eq!(tryouts.get(project.folder()), None);
    assert!(other.accept().is_ok());
}

#[tokio::test]
async fn says_which_other_change_is_being_tried() {
    let tryouts = Tryouts::default();
    let port = free_port();
    let (first, second) = (Project::new(SERVER, port), Project::new(SERVER, port));
    let name = first.0.path().file_name().unwrap().to_str().unwrap();
    // As the screens write it, which need not be how the computer does: on a Mac the folder
    // for tests is a link, and theirs may be too.
    let written = format!("{}/.bolster/..", first.folder());
    let started = tryouts.start(&written, || async { std::env::vars().collect() });
    started.await.unwrap();
    // Also while nothing answers there yet.
    let refused = start(&tryouts, &second).await.unwrap_err();
    assert!(refused.message.contains(name), "{refused:?}");
    assert_eq!(refused.other_folder.as_deref(), Some(written.as_str()));
    assert_eq!(refused.taken_url, None);
    until_it_is(&tryouts, &first, TryoutState::Running).await;
    let refused = start(&tryouts, &second).await.unwrap_err();
    assert_eq!(refused.other_folder.as_deref(), Some(written.as_str()));

    tryouts.stop(first.folder()).await.unwrap();
    start(&tryouts, &second).await.unwrap();
    until_it_is(&tryouts, &second, TryoutState::Running).await;
    tryouts.stop(second.folder()).await.unwrap();
}

#[tokio::test]
async fn says_why_it_cannot_start() {
    let tryouts = Tryouts::default();
    let folder = tempdir().unwrap();
    let path = folder.path().to_str().unwrap();
    assert!(!Tryouts::is_offered(path));
    assert!(!Tryouts::is_offered("somewhere"));
    let no_environment = || async { Vec::new() };
    let refused = tryouts.start(path, no_environment).await.unwrap_err();
    assert!(refused.message.contains("is missing"), "{refused:?}");
    let refused = tryouts
        .start("somewhere", no_environment)
        .await
        .unwrap_err();
    assert!(refused.message.contains("no folder"), "{refused:?}");

    fs::create_dir(folder.path().join(".bolster")).unwrap();
    let plan = r#"{ "run": ["not-a-program-anywhere"], "url": "http://localhost:1" }"#;
    fs::write(folder.path().join(".bolster/try.json"), plan).unwrap();
    let refused = tryouts.start(path, no_environment).await.unwrap_err();
    assert!(
        refused.message.contains("not-a-program-anywhere"),
        "{refused:?}"
    );
    assert_eq!((refused.other_folder, refused.taken_url), (None, None));
}

/// The screens read these names, and a wrong one would only show while somebody uses it.
#[test]
fn the_screens_can_read_why_it_did_not_start() {
    let refused = NotStarted {
        message: "Something is there".to_string(),
        other_folder: Some("/work".to_string()),
        taken_url: Some("http://127.0.0.1:1540/".to_string()),
    };
    assert_eq!(
        serde_json::to_value(refused).unwrap(),
        serde_json::json!({
            "message": "Something is there",
            "otherFolder": "/work",
            "takenUrl": "http://127.0.0.1:1540/",
        })
    );
}
