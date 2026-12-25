//! Releases of HQ's screens that the app downloaded and shows in place of the ones it was
//! built with.
//!
//! HQ is released many times a day and almost always only its screens change. People used
//! to need a new installer for each of those, and got a whole app of 330 MB for a few
//! changed files. Now the app takes just those files from HQ's server and starts with them.
//!
//! - Screens in this app can read files and start programs, so only a release signed with
//!   the key that belongs to `hq-update-key.pub` is taken, and every file must have the
//!   hash that it names. HQ's server, or someone in between, cannot put in anything else.
//! - Never an older release than the one that runs: an old one is signed as well.
//! - Not one that needs something this app does not offer (`shell-offers.json`). That one
//!   needs a new installer.
//! - A release whose screens do not come up is left out after `MAX_STARTS` tries, and the
//!   app starts with the last one that did, or else with the ones it was built with. A bad
//!   one would lock people out otherwise, and out of the next update too.
//!
//! What is chosen when the app starts stays until it is closed, so windows never mix two
//! releases. Nothing here is used by a development build, whose screens come from Vite.

use crate::services::atomic_file::write_bytes_atomically;
use base64::Engine as _;
use minisign_verify::{PublicKey, Signature};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};
use tauri::utils::assets::{AssetKey, AssetsIter, CspHash};
use tauri::{Assets, Runtime};

const PUBLIC_KEY: &str = include_str!("../../hq-update-key.pub");
const OFFERS: &str = include_str!("../../shell-offers.json");
const DIRECTORY: &str = "hq-release";
const MAX_STARTS: u32 = 3;

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq, Eq)]
pub struct ReleaseFile {
    pub sha256: String,
    pub size: u64,
}

/// `release-files.json` of a build, see scripts/release/client/describe.mjs.
#[derive(Clone, Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Release {
    pub id: String,
    /// When the code it was made from was committed: which of two is the newer one.
    pub committed_at: u64,
    needs: BTreeSet<String>,
    files: BTreeMap<String, ReleaseFile>,
    scripts: BTreeMap<String, Vec<String>>,
}

/// A release as it came, so that its signature can be checked again at each start.
#[derive(Clone, Deserialize, Serialize)]
struct Signed {
    release: String,
    signature: String,
}

/// How often each release was started since its screens last came up. Of one that came up
/// nothing is left here, and one that had its tries stays: it is neither started nor offered
/// again.
type Starts = BTreeMap<String, u32>;

fn gave_up_on(starts: &Starts, id: &str) -> bool {
    starts.get(id).is_some_and(|count| *count >= MAX_STARTS)
}

/// What the app can do with a release.
#[derive(Debug, Serialize, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Offer {
    /// Nothing: it is not newer, did not start here before, or this app takes none.
    Nothing,
    /// It needs more than this app offers.
    NeedsInstaller,
    /// It can be installed once these files are there.
    Installable {
        files: BTreeMap<String, ReleaseFile>,
    },
}

fn from_base64(text: &str, what: &str) -> Result<String, String> {
    base64::engine::general_purpose::STANDARD
        .decode(text.trim())
        .ok()
        .and_then(|bytes| String::from_utf8(bytes).ok())
        .ok_or_else(|| format!("The {what} cannot be read"))
}

/// A release whose signature is right.
struct Checked {
    signed: Signed,
    release: Release,
}

fn check(signed: Signed, key: &str) -> Result<Checked, String> {
    let key = PublicKey::decode(&from_base64(key, "key for updates")?)
        .map_err(|error| format!("The key for updates cannot be used: {error}"))?;
    let signature = Signature::decode(&from_base64(&signed.signature, "signature")?)
        .map_err(|error| format!("The signature cannot be used: {error}"))?;
    key.verify(signed.release.as_bytes(), &signature, false)
        .map_err(|error| format!("The release is not signed by Bolster HQ: {error}"))?;
    let release = serde_json::from_str(&signed.release)
        .map_err(|error| format!("The release cannot be read: {error}"))?;
    Ok(Checked { signed, release })
}

fn sha256(data: &[u8]) -> String {
    hex::encode(Sha256::digest(data))
}

/// Where downloaded releases are kept: which one is installed, how its starts went, the last
/// one that came up, and the files by their hash, so that a file two releases share is there
/// once.
struct Store {
    directory: PathBuf,
}

impl Store {
    fn installed(&self) -> PathBuf {
        self.directory.join("installed.json")
    }
    fn last_good(&self) -> PathBuf {
        self.directory.join("last-good.json")
    }
    fn starts(&self) -> PathBuf {
        self.directory.join("starts.json")
    }
    fn files(&self) -> PathBuf {
        self.directory.join("files")
    }
    fn file(&self, sha256: &str) -> PathBuf {
        self.files().join(sha256)
    }

    fn has(&self, file: &ReleaseFile) -> bool {
        fs::metadata(self.file(&file.sha256)).is_ok_and(|m| m.is_file() && m.len() == file.size)
    }

    fn read_json<T: serde::de::DeserializeOwned>(path: &Path) -> Option<T> {
        serde_json::from_slice(&fs::read(path).ok()?).ok()
    }

    fn write_json(&self, path: &Path, value: &impl Serialize) -> Result<(), String> {
        let bytes = serde_json::to_vec(value).map_err(|error| error.to_string())?;
        self.write(path, &bytes)
    }

    fn write(&self, path: &Path, bytes: &[u8]) -> Result<(), String> {
        fs::create_dir_all(self.files())
            .and_then(|()| write_bytes_atomically(path, bytes))
            .map_err(|error| format!("The update cannot be stored: {error}"))
    }

    fn read_starts(&self) -> Starts {
        Self::read_json(&self.starts()).unwrap_or_default()
    }

    /// Deletes files that are not of this release.
    fn keep_only(&self, release: Option<&Release>) {
        let wanted: BTreeSet<&str> = release
            .iter()
            .flat_map(|r| r.files.values().map(|f| f.sha256.as_str()))
            .collect();
        for entry in fs::read_dir(self.files()).into_iter().flatten().flatten() {
            if !entry
                .file_name()
                .to_str()
                .is_some_and(|n| wanted.contains(n))
            {
                let _ = fs::remove_file(entry.path());
            }
        }
    }
}

/// The screens the app was built with.
struct BuiltIn {
    id: String,
    committed_at: u64,
    /// Where a file with this hash is. Not pages: the build changes those on their way in.
    paths: HashMap<String, String>,
}

impl BuiltIn {
    fn of(release: Release) -> Self {
        let paths = release
            .files
            .into_iter()
            .filter(|(path, _)| !path.ends_with(".html"))
            .map(|(path, file)| (file.sha256, path))
            .collect();
        Self {
            id: release.id,
            committed_at: release.committed_at,
            paths,
        }
    }
}

/// Which screens this app shows, and how it gets newer ones.
pub struct HqReleases {
    key: String,
    offers: BTreeSet<String>,
    store: Store,
    /// None when the app cannot take releases: a development build, or one without a key.
    built_in: Option<BuiltIn>,
    /// The downloaded release that this app started with, if any.
    running: Option<Checked>,
    why_not_installed: Option<String>,
    /// The one that was looked at last.
    pending: Mutex<Option<Checked>>,
}

impl HqReleases {
    /// Decides which screens the app starts with.
    ///
    /// @param built_in `release-files.json` of the screens in the app
    fn start(directory: PathBuf, key: &str, offers: &str, built_in: Option<&[u8]>) -> Self {
        let built_in = built_in
            .filter(|_| !key.trim().is_empty())
            .and_then(|bytes| serde_json::from_slice(bytes).ok())
            .map(BuiltIn::of);
        let mut releases = Self {
            key: key.to_string(),
            offers: serde_json::from_str(offers).unwrap_or_default(),
            store: Store { directory },
            built_in,
            running: None,
            why_not_installed: None,
            pending: Mutex::new(None),
        };
        (releases.running, releases.why_not_installed) = releases.choose();
        releases
    }

    /// The release to start with: the installed one or else the last good one. And why the
    /// installed one is not it.
    fn choose(&self) -> (Option<Checked>, Option<String>) {
        if self.built_in.is_none() || !self.store.installed().exists() {
            return (None, None);
        }
        let starts = self.store.read_starts();
        // Where nothing can be written, starts cannot be counted either, and a release that
        // does not come up would be tried for ever.
        if let Err(error) = self.store.write_json(&self.store.starts(), &starts) {
            return (None, Some(error));
        }
        let mut why_not = None;
        for path in [self.store.installed(), self.store.last_good()] {
            match self.read(&path) {
                Ok(found) if !gave_up_on(&starts, &found.release.id) => {
                    return (Some(found), why_not);
                }
                Ok(found) => {
                    let id = found.release.id;
                    why_not.get_or_insert(format!("the screens of {id} did not come up"));
                }
                Err(why) => {
                    why_not.get_or_insert(why);
                }
            }
        }
        (None, why_not)
    }

    /// A release that is here, when this app can start with it.
    fn read(&self, path: &Path) -> Result<Checked, String> {
        let signed: Signed = Store::read_json(path).ok_or("the release cannot be read")?;
        let checked = check(signed, &self.key)?;
        let release = &checked.release;
        // A newer installer has newer screens than what was downloaded before it.
        if self
            .built_in
            .as_ref()
            .is_none_or(|b| release.committed_at <= b.committed_at)
        {
            return Err(format!("{} is not newer than the app itself", release.id));
        }
        if !release.needs.is_subset(&self.offers) {
            return Err(format!("{} needs a newer app", release.id));
        }
        if !self.missing(release).is_empty() {
            return Err(format!("files of {} are missing", release.id));
        }
        Ok(checked)
    }

    /// Counts this start. Only once the app is up, and not when it chooses: on Windows a
    /// second one gives way to the one that is open, and three of those would have been
    /// three failed starts.
    fn count_start(&self) {
        match self.running() {
            Some(running) => log::info!("[hq-release] started with {}", running.id),
            None => log::info!("[hq-release] started with the screens of the app"),
        }
        // Said here because there is no log yet when the app chooses.
        if let Some(why) = &self.why_not_installed {
            log::warn!("[hq-release] not with the installed ones: {why}");
        }
        if let Some(running) = self.running() {
            let mut starts = self.store.read_starts();
            *starts.entry(running.id.clone()).or_default() += 1;
            if let Err(error) = self.store.write_json(&self.store.starts(), &starts) {
                log::warn!("[hq-release] {error}");
            }
        }
    }

    fn running(&self) -> Option<&Release> {
        self.running.as_ref().map(|running| &running.release)
    }

    fn is_built_in(&self, file: &ReleaseFile) -> bool {
        self.built_in
            .as_ref()
            .is_some_and(|b| b.paths.contains_key(&file.sha256))
    }

    fn missing(&self, release: &Release) -> BTreeMap<String, ReleaseFile> {
        release
            .files
            .iter()
            .filter(|(_, file)| !self.is_built_in(file) && !self.store.has(file))
            .map(|(path, file)| (path.clone(), file.clone()))
            .collect()
    }

    /// Looks at a release that HQ's server has. Once it is `Installable`, its files go in
    /// with `add`, and then `install`.
    pub fn look_at(&self, release: String, signature: String) -> Result<Offer, String> {
        let Some(built_in) = &self.built_in else {
            return Ok(Offer::Nothing);
        };
        let checked = check(Signed { release, signature }, &self.key)?;
        let release = &checked.release;
        let (id, committed_at) = match self.running() {
            Some(running) => (&running.id, running.committed_at),
            None => (&built_in.id, built_in.committed_at),
        };
        if release.committed_at <= committed_at
            || release.id == *id
            || gave_up_on(&self.store.read_starts(), &release.id)
        {
            return Ok(Offer::Nothing);
        }
        if !release.needs.is_subset(&self.offers) {
            return Ok(Offer::NeedsInstaller);
        }
        let files = self.missing(release);
        *self.pending.lock().map_err(|e| e.to_string())? = Some(checked);
        Ok(Offer::Installable { files })
    }

    /// Takes one file of the release that was looked at last.
    pub fn add(&self, data: &[u8]) -> Result<(), String> {
        let hash = sha256(data);
        let pending = self.pending.lock().map_err(|e| e.to_string())?;
        let is_wanted = pending
            .as_ref()
            .is_some_and(|p| p.release.files.values().any(|f| f.sha256 == hash));
        if !is_wanted {
            return Err("This file is not part of the update".to_string());
        }
        self.store.write(&self.store.file(&hash), data)
    }

    /// The app starts with the release that was looked at last from its next start on.
    pub fn install(&self) -> Result<(), String> {
        let pending = self.pending.lock().map_err(|e| e.to_string())?;
        let Checked { signed, release } = pending.as_ref().ok_or("There is no update")?;
        if !self.missing(release).is_empty() {
            return Err("Some files of the update are missing".to_string());
        }
        self.store.write_json(&self.store.installed(), signed)
    }

    /// The screens came up. What earlier releases left is deleted now and not before,
    /// because until now they could still have been needed.
    pub fn came_up(&self) {
        if self.built_in.is_none() {
            return;
        }
        if let Err(error) = self.remember_good() {
            log::warn!("[hq-release] {error}");
            return;
        }
        // An update that is on its way would lose its files, when a window reloads.
        let Ok(pending) = self.pending.lock() else {
            return;
        };
        if pending.is_none() {
            self.store.keep_only(self.running());
        }
    }

    fn remember_good(&self) -> Result<(), String> {
        let Some(running) = &self.running else {
            return Ok(());
        };
        let mut starts = self.store.read_starts();
        // Said before: windows open and reload.
        if starts.remove(&running.release.id).is_none() {
            return Ok(());
        }
        // Not a copy of what is installed, which can already be the next release.
        self.store
            .write_json(&self.store.last_good(), &running.signed)?;
        self.store.write_json(&self.store.starts(), &starts)
    }
}

/// Gives the windows their files: those of the release the app started with, or else the
/// ones it was built with.
struct HqAssets<R: Runtime> {
    built_in: Box<dyn Assets<R>>,
    releases: Arc<HqReleases>,
}

impl<R: Runtime> Assets<R> for HqAssets<R> {
    fn setup(&self, app: &tauri::App<R>) {
        self.built_in.setup(app);
        self.releases.count_start();
    }

    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        let Some(release) = self.releases.running() else {
            return self.built_in.get(key);
        };
        let file = release.files.get(key.as_ref().trim_start_matches('/'))?;
        let built_in = self.releases.built_in.as_ref()?;
        if let Some(path) = built_in.paths.get(&file.sha256) {
            return self.built_in.get(&AssetKey::from(path.as_str()));
        }
        let stored = self.releases.store.file(&file.sha256);
        let data = fs::read(&stored).ok()?;
        // Someone, or a bad disk, may have changed it since it was stored. Without it the
        // next start uses other screens and is offered this release again, which mends it.
        if sha256(&data) != file.sha256 {
            log::error!("[hq-release] {} was changed", key.as_ref());
            let _ = fs::remove_file(stored);
            return None;
        }
        Some(Cow::Owned(data))
    }

    fn iter(&self) -> Box<AssetsIter<'_>> {
        self.built_in.iter()
    }

    fn csp_hashes(&self, html_path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        let Some(release) = self.releases.running() else {
            return self.built_in.csp_hashes(html_path);
        };
        let page = html_path.as_ref().trim_start_matches('/');
        Box::new(
            release
                .scripts
                .get(page)
                .into_iter()
                .flatten()
                .map(|hash| CspHash::Script(hash)),
        )
    }
}

/// Puts downloaded screens in front of the ones in the app. Before the app is built, since
/// its windows ask for their files as soon as they are there.
pub fn use_releases<R: Runtime>(context: &mut tauri::Context<R>) -> Arc<HqReleases> {
    struct None_;
    impl<R: Runtime> Assets<R> for None_ {
        fn get(&self, _: &AssetKey) -> Option<Cow<'_, [u8]>> {
            None
        }
        fn iter(&self) -> Box<AssetsIter<'_>> {
            Box::new(std::iter::empty())
        }
        fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
            Box::new(std::iter::empty())
        }
    }

    let built_in = context.set_assets(Box::new(None_));
    // Where Tauri keeps the app's data too. Its own function needs a running app.
    let directory = dirs::data_dir().map(|d| d.join(&context.config().identifier).join(DIRECTORY));
    let described = built_in.get(&AssetKey::from("release-files.json"));
    let releases = Arc::new(HqReleases::start(
        directory.clone().unwrap_or_default(),
        PUBLIC_KEY,
        OFFERS,
        described
            .as_deref()
            .filter(|_| directory.is_some() && !tauri::is_dev()),
    ));
    drop(described);
    context.set_assets(Box::new(HqAssets {
        built_in,
        releases: releases.clone(),
    }));
    releases
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::{tempdir, TempDir};

    /// Made by scripts/release/client/make-test-releases.mjs.
    #[derive(Deserialize)]
    struct Fixtures {
        key: String,
        releases: HashMap<String, Fixture>,
    }
    #[derive(Clone, Deserialize)]
    struct Fixture {
        release: String,
        signature: String,
        files: BTreeMap<String, String>,
    }

    struct App {
        fixtures: Fixtures,
        directory: TempDir,
        built_in: &'static str,
        offers: &'static str,
    }

    impl App {
        fn new() -> Self {
            Self {
                fixtures: serde_json::from_str(include_str!("hq_release_fixtures.json")).unwrap(),
                directory: tempdir().unwrap(),
                built_in: "builtIn",
                offers: r#"["command:a", "command:b"]"#,
            }
        }
        fn release(&self, name: &str) -> Fixture {
            self.fixtures.releases[name].clone()
        }
        fn open(&self) -> HqReleases {
            HqReleases::start(
                self.directory.path().join("hq"),
                &self.fixtures.key,
                self.offers,
                Some(self.release(self.built_in).release.as_bytes()),
            )
        }
        fn start(&self) -> HqReleases {
            let releases = self.open();
            releases.count_start();
            releases
        }
        fn look_at(&self, app: &HqReleases, name: &str) -> Result<Offer, String> {
            let Fixture {
                release, signature, ..
            } = self.release(name);
            app.look_at(release, signature)
        }
        /// What HQ's screens do.
        fn update(&self, app: &HqReleases, name: &str) -> Vec<String> {
            let Ok(Offer::Installable { files }) = self.look_at(app, name) else {
                panic!("{name} cannot be installed");
            };
            for path in files.keys() {
                app.add(self.release(name).files[path].as_bytes()).unwrap();
            }
            app.install().unwrap();
            files.into_keys().collect()
        }
        fn id(&self, name: &str) -> String {
            let release: Release = serde_json::from_str(&self.release(name).release).unwrap();
            release.id
        }
    }

    fn running(app: &HqReleases) -> Option<String> {
        app.running().map(|r| r.id.clone())
    }

    /// The files in the app. As in a real one, pages are not what the release says.
    struct InApp(BTreeMap<String, String>);
    impl Assets<tauri::Wry> for InApp {
        fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
            let path = key.as_ref().trim_start_matches('/');
            let text = self.0.get(path)?;
            Some(if path.ends_with(".html") {
                Cow::Borrowed(b"the page in the app")
            } else {
                Cow::Borrowed(text.as_bytes())
            })
        }
        fn iter(&self) -> Box<AssetsIter<'_>> {
            Box::new(std::iter::empty())
        }
        fn csp_hashes(&self, _: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
            Box::new(std::iter::once(CspHash::Script("of the app")))
        }
    }

    fn shown(app: &App, releases: HqReleases) -> (Vec<Option<String>>, Vec<String>) {
        let assets = HqAssets::<tauri::Wry> {
            built_in: Box::new(InApp(app.release(app.built_in).files)),
            releases: Arc::new(releases),
        };
        let page = AssetKey::from("index.html");
        let files = [
            "index.html",
            "assets/old.js",
            "assets/new.js",
            "assets/same.txt",
        ]
        .map(|path| assets.get(&AssetKey::from(path)))
        .map(|data| data.map(|d| String::from_utf8(d.into_owned()).unwrap()));
        let scripts = assets
            .csp_hashes(&page)
            .map(|h| h.hash().to_string())
            .collect();
        (files.to_vec(), scripts)
    }

    #[test]
    fn shows_what_is_in_the_app_until_there_is_something_newer() {
        let app = App::new();
        let (files, scripts) = shown(&app, app.start());
        assert_eq!(files[0].as_deref(), Some("the page in the app"));
        assert_eq!(files[1].as_deref(), Some("old();"));
        assert_eq!(files[2], None);
        assert_eq!(scripts, ["of the app"]);
    }

    #[test]
    fn starts_with_a_downloaded_release() {
        let app = App::new();
        let before = app.start();
        // Not what the app has already.
        assert_eq!(
            app.update(&before, "newer"),
            ["assets/new.js", "index.html"]
        );
        // Windows that are open keep what they have.
        assert_eq!(running(&before), None);

        let after = app.start();
        assert_eq!(running(&after), Some(app.id("newer")));
        assert_eq!(app.look_at(&after, "newer").unwrap(), Offer::Nothing);
        let (files, scripts) = shown(&app, after);
        let newer = app.release("newer").files;
        assert_eq!(files[0].as_ref(), newer.get("index.html"));
        assert_eq!(files[1], None);
        assert_eq!(files[2].as_deref(), Some("new();"));
        assert_eq!(files[3].as_deref(), Some("the same in every release"));
        assert_eq!(scripts.len(), 1);
        assert!(app.release("newer").release.contains(&scripts[0]));
    }

    #[test]
    fn takes_only_what_is_signed() {
        let app = App::new();
        let releases = app.start();
        assert!(app.look_at(&releases, "foreign").is_err());
        let Fixture {
            release, signature, ..
        } = app.release("newer");
        let changed = release.replace("\"committedAt\":2000", "\"committedAt\":9000");
        assert_ne!(changed, release);
        assert!(releases.look_at(changed, signature.clone()).is_err());
        assert!(releases.look_at(release, String::new()).is_err());
        assert!(releases.install().is_err());

        app.look_at(&releases, "newer").unwrap();
        assert!(releases.add(b"something else").is_err());
        assert!(releases.install().is_err());
    }

    #[test]
    fn one_changed_on_the_disk_is_not_started() {
        let app = App::new();
        app.update(&app.start(), "newer");
        let releases = app.start();
        let installed = releases.store.installed();
        let text = fs::read_to_string(&installed).unwrap();
        fs::write(&installed, text.replace("command:a", "command:b")).unwrap();
        assert_eq!(running(&app.start()), None);

        fs::write(&installed, text).unwrap();
        assert!(running(&app.start()).is_some());
        // The same size, so only its content tells.
        let file = releases.store.file(&sha256(b"new();"));
        fs::write(&file, "bad();").unwrap();
        let releases = app.start();
        releases.came_up();
        assert_eq!(shown(&app, releases).0[2], None);
        // From then on it is one that is missing, and can be had again.
        assert_eq!(running(&app.start()), None);
        assert_eq!(app.update(&app.start(), "newer"), ["assets/new.js"]);
    }

    #[test]
    fn never_goes_back() {
        let mut app = App::new();
        assert_eq!(app.look_at(&app.start(), "older").unwrap(), Offer::Nothing);
        app.update(&app.start(), "newer");
        assert_eq!(
            app.look_at(&app.start(), "builtIn").unwrap(),
            Offer::Nothing
        );
        // A later release with the same screens is no update.
        assert_eq!(app.look_at(&app.start(), "again").unwrap(), Offer::Nothing);
        // An installer that is newer than what was downloaded.
        app.built_in = "newest";
        let releases = app.start();
        assert_eq!(running(&releases), None);
        assert_eq!(app.look_at(&releases, "newer").unwrap(), Offer::Nothing);
    }

    #[test]
    fn says_when_the_app_itself_is_too_old() {
        let mut app = App::new();
        let releases = app.start();
        assert_eq!(
            app.look_at(&releases, "needsMore").unwrap(),
            Offer::NeedsInstaller
        );
        assert!(releases.install().is_err());
        app.offers = r#"["command:a", "command:new"]"#;
        app.update(&app.start(), "needsMore");
        assert!(running(&app.start()).is_some());
        // An older app was installed over it.
        app.offers = r#"["command:a"]"#;
        assert_eq!(running(&app.start()), None);
    }

    #[test]
    fn leaves_out_a_release_that_does_not_come_up() {
        let app = App::new();
        app.update(&app.start(), "newer");
        for _ in 0..MAX_STARTS {
            assert_eq!(running(&app.start()), Some(app.id("newer")));
        }
        for _ in 0..2 {
            let releases = app.start();
            assert_eq!(running(&releases), None);
            releases.came_up();
            assert_eq!(app.look_at(&releases, "newer").unwrap(), Offer::Nothing);
        }
        app.update(&app.start(), "newest");
        for _ in 0..MAX_STARTS + 2 {
            let releases = app.start();
            assert_eq!(running(&releases), Some(app.id("newest")));
            releases.came_up();
        }
    }

    #[test]
    fn one_that_gives_way_to_an_open_app_is_no_start() {
        let app = App::new();
        app.update(&app.start(), "newer");
        for _ in 0..MAX_STARTS * 2 {
            assert!(running(&app.open()).is_some());
        }
    }

    #[test]
    fn a_release_that_came_up_once_can_fail_later() {
        let app = App::new();
        app.update(&app.start(), "newer");
        app.start().came_up();
        for _ in 0..MAX_STARTS {
            assert!(running(&app.start()).is_some());
        }
        let releases = app.start();
        assert_eq!(running(&releases), None);
        assert!(releases
            .why_not_installed
            .unwrap()
            .contains("did not come up"));
    }

    #[test]
    fn the_last_good_one_can_fail_too() {
        let app = App::new();
        app.update(&app.start(), "newer");
        let releases = app.start();
        app.update(&releases, "newest");
        releases.came_up();
        for name in ["newest", "newer"] {
            for _ in 0..MAX_STARTS {
                assert_eq!(running(&app.start()), Some(app.id(name)));
            }
        }
        assert_eq!(running(&app.start()), None);
    }

    #[test]
    fn goes_back_to_the_last_one_that_came_up() {
        let app = App::new();
        app.update(&app.start(), "newer");
        app.start().came_up();
        app.update(&app.start(), "newest");
        // Its screens say so only after the next one is installed, as a new window would.
        let releases = app.start();
        app.update(&releases, "newest2");
        releases.came_up();
        for _ in 0..MAX_STARTS {
            assert_eq!(running(&app.start()), Some(app.id("newest2")));
        }
        for _ in 0..MAX_STARTS + 2 {
            let releases = app.start();
            assert_eq!(running(&releases), Some(app.id("newest")));
            releases.came_up();
            assert_eq!(app.look_at(&releases, "newest2").unwrap(), Offer::Nothing);
            assert!(shown(&app, releases).0[0].is_some());
        }
    }

    #[test]
    fn deletes_what_no_release_needs_any_more() {
        let app = App::new();
        app.update(&app.start(), "newer");
        app.update(&app.start(), "newest");
        let releases = app.start();
        let count = || fs::read_dir(releases.store.files()).unwrap().count();
        assert_eq!(count(), 4);
        releases.came_up();
        assert_eq!(count(), 2);
        assert!(shown(&app, app.start()).0[0].is_some());
    }

    #[test]
    fn a_window_that_reloads_does_not_disturb_an_update() {
        let app = App::new();
        let releases = app.start();
        app.look_at(&releases, "newer").unwrap();
        for text in app.release("newer").files.values() {
            releases.add(text.as_bytes()).unwrap();
            releases.came_up();
        }
        releases.install().unwrap();
        releases.came_up();
        assert_eq!(running(&app.start()), Some(app.id("newer")));
    }

    #[test]
    fn takes_none_without_a_key_or_in_development() {
        let app = App::new();
        let directory = app.directory.path().join("hq");
        let built_in = app.release("builtIn").release;
        for releases in [
            HqReleases::start(directory.clone(), "", app.offers, Some(built_in.as_bytes())),
            HqReleases::start(directory.clone(), &app.fixtures.key, app.offers, None),
        ] {
            assert_eq!(app.look_at(&releases, "newer").unwrap(), Offer::Nothing);
            releases.came_up();
            assert!(!directory.exists());
        }
    }

    #[test]
    fn knows_every_command_of_the_app() {
        let offers: BTreeSet<String> = serde_json::from_str(OFFERS).unwrap();
        assert!(offers.contains("command:look_at_hq_release"));
    }
}
