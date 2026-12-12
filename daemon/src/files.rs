/*
This is simply a struct that manages and returns a list of files in various directories.

This will trigger mpsc events whenever a

This has been created as a separate mod primarily because profile.rs is big enough, and
secondly because it's managing different types of files
 */

use std::collections::BTreeMap;
use std::ffi::OsString;
use std::fs;
use std::fs::{File, create_dir_all};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use anyhow::{Context, Result, anyhow, bail};
// use futures::channel::mpsc::{channel, Receiver};
// use futures::{SinkExt, StreamExt};
use log::{debug, info, warn};

use glob::glob;
use goxlr_ipc::PathTypes;
use notify::event::{CreateKind, ModifyKind, RemoveKind, RenameMode};
use notify::{Config, Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use tokio::sync::mpsc;
use tokio::sync::mpsc::{Receiver, Sender};

use crate::{SettingsHandle, Shutdown};

// This should probably be handled with an EnumSet..
#[derive(Debug, Clone)]
pub struct FilePaths {
    pub profiles: PathBuf,
    pub mic_profiles: PathBuf,
    pub presets: PathBuf,
    pub icons: PathBuf,
    pub samples: PathBuf,
    pub backups: PathBuf,
}

#[derive(Debug)]
pub struct FileManager {
    paths: FilePaths,
}

impl FileManager {
    pub async fn new(settings: &SettingsHandle) -> Self {
        let paths = FileManager::get_file_paths_from_settings(settings).await;
        FileManager::create_paths(&paths);

        Self { paths }
    }

    pub async fn get_file_paths_from_settings(settings: &SettingsHandle) -> FilePaths {
        FilePaths {
            profiles: settings.get_profile_directory().await,
            mic_profiles: settings.get_mic_profile_directory().await,
            presets: settings.get_presets_directory().await,
            icons: settings.get_icons_directory().await,
            samples: settings.get_samples_directory().await,
            backups: settings.get_backup_directory().await,
        }
    }

    pub fn create_paths(paths: &FilePaths) {
        if !paths.profiles.exists() {
            if let Err(e) = create_path(&paths.profiles) {
                warn!("Unable to Create Path: {:?}, {}", paths.profiles, e);
            } else if let Err(e) = extract_defaults(PathTypes::Profiles, &paths.profiles) {
                warn!("Unable to Extract Default Profiles: {}", e);
            }
        }

        // Microphone Path..
        if !&paths.mic_profiles.exists() {
            if let Err(e) = create_path(&paths.mic_profiles) {
                warn!("Unable to Create Path: {:?}, {}", paths.mic_profiles, e);
            } else if let Err(e) = extract_defaults(PathTypes::MicProfiles, &paths.mic_profiles) {
                warn!("Unable to Extract Default Mic Profiles {}", e);
            }
        }

        // Presets Path..
        if !&paths.presets.exists() {
            if let Err(e) = create_path(&paths.presets) {
                warn!("Unable to Create Path: {:?}, {}", paths.presets, e);
            } else if let Err(e) = extract_defaults(PathTypes::Presets, &paths.presets) {
                warn!("Unable to Extract Default Presets: {}", e);
            }
        }

        // Icons..
        if !&paths.icons.exists() {
            if let Err(e) = create_path(&paths.icons) {
                warn!("Unable to Create Path: {:?}, {}", paths.icons, e);
            } else if let Err(e) = extract_defaults(PathTypes::Icons, &paths.icons) {
                warn!("Unable to Extract Default Icons: {}", e);
            }
        }

        // This will create the Samples and Samples/Recorded directories
        let recorded_path = &paths.samples.join("Recorded");
        if !recorded_path.exists()
            && let Err(e) = create_path(recorded_path)
        {
            warn!("Unable to Create Path: {:?}, {}", recorded_path, e);
        }

        if !&paths.backups.exists()
            && let Err(e) = create_path(&paths.backups)
        {
            warn!("Unable to Create Path: {:?}, {}", paths.backups, e);
        }
    }

    pub fn get_profiles(&mut self) -> Vec<String> {
        let path = self.paths.profiles.clone();
        let extension = ["goxlr"].to_vec();
        self.get_files_from_path(path, extension, false)
    }

    pub fn get_mic_profiles(&mut self) -> Vec<String> {
        let path = self.paths.mic_profiles.clone();
        let extension = ["goxlrMicProfile"].to_vec();

        self.get_files_from_path(path, extension, false)
    }

    pub fn get_presets(&mut self) -> Vec<String> {
        let path = self.paths.presets.clone();
        let extension = ["preset"].to_vec();

        self.get_files_from_path(path, extension, false)
    }

    pub fn get_samples(&mut self) -> BTreeMap<String, String> {
        let base_path = self.paths.samples.clone();
        let mut files = BTreeMap::new();
        let mut pending = vec![base_path.clone()];
        while let Some(folder) = pending.pop() {
            let Ok(entries) = folder.read_dir() else { continue };
            for entry in entries.flatten() {
                let Ok(kind) = entry.file_type() else { continue };
                let path = entry.path();
                if kind.is_dir() {
                    pending.push(path);
                } else if kind.is_file() && path.extension().and_then(|ext| ext.to_str()).is_some_and(|ext|
                    ["wav", "mp3", "ogg", "flac"].iter().any(|allowed| ext.eq_ignore_ascii_case(allowed))
                ) && let Ok(relative) = path.strip_prefix(&base_path) {
                    files.insert(relative.to_string_lossy().into_owned(), entry.file_name().to_string_lossy().into_owned());
                }
            }
        }
        files
    }

    pub fn get_icons(&mut self) -> Vec<String> {
        let path = self.paths.icons.clone();
        let extension = ["gif", "jpg", "png"].to_vec();

        self.get_files_from_path(path, extension, true)
    }

    fn get_files_from_path(
        &self,
        path: PathBuf,
        extensions: Vec<&str>,
        with_extension: bool,
    ) -> Vec<String> {
        let mut result = self.get_files_from_drive(path, extensions.clone(), with_extension);
        result.sort_by_key(|a| a.to_lowercase());
        result.dedup();
        result
    }

    fn get_files_from_drive(
        &self,
        path: PathBuf,
        extensions: Vec<&str>,
        with_extension: bool,
    ) -> Vec<String> {
        if let Ok(list) = path.read_dir() {
            return list
                .filter_map(|entry| {
                    entry
                        .ok()
                        // Make sure this has an extension..
                        .filter(|e| e.path().extension().is_some())
                        // Is it the extension we're looking for?
                        .filter(|e| {
                            let path = e.path();
                            let os_ext = path.extension().unwrap();
                            for extension in extensions.clone() {
                                if extension == os_ext {
                                    return true;
                                }
                            }
                            false
                        })
                        // Get the File Name..
                        .and_then(|e| {
                            if with_extension {
                                e.path()
                                    .file_name()
                                    .and_then(|n| n.to_str().map(String::from))
                            } else {
                                e.path().file_stem().and_then(
                                    // Convert it to a String..
                                    |n| n.to_str().map(String::from),
                                )
                            }
                        })
                    // Collect the result.
                })
                .collect::<Vec<String>>();
        }

        Vec::new()
    }
    pub fn paths(&self) -> &FilePaths {
        &self.paths
    }
}

pub async fn spawn_file_notification_service(
    paths: FilePaths,
    sender: Sender<PathTypes>,
    mut shutdown_signal: Shutdown,
) -> Result<()> {
    let watcher = create_watcher();
    if let Err(error) = watcher {
        warn!("Error Creating the File Watcher, aborting: {:?}", error);
        bail!("Error Creating the File Watcher: {:?}", error);
    }

    // Create the worker..
    let (mut watcher, mut rx) = watcher.unwrap();

    // Add the Paths to the Watcher..
    if let Err(error) = watcher.watch(&paths.profiles, RecursiveMode::NonRecursive) {
        warn!("Unable to Monitor Profiles Path: {:?}", error);
    }
    if let Err(error) = watcher.watch(&paths.mic_profiles, RecursiveMode::NonRecursive) {
        warn!("Unable to Monitor the Microphone Profile Path {:?}", error);
    }
    if let Err(error) = watcher.watch(&paths.presets, RecursiveMode::NonRecursive) {
        warn!("Unable to Monitor the Presets Path: {:?}", error)
    }
    if let Err(error) = watcher.watch(&paths.icons, RecursiveMode::NonRecursive) {
        warn!("Unable to monitor the Icons Path: {:?}", error);
    }
    if let Err(error) = watcher.watch(&paths.samples, RecursiveMode::Recursive) {
        warn!("Unable to Monitor the Samples Path: {:?}", error);
    }

    // Wait for any changes..
    loop {
        tokio::select! {
            () = shutdown_signal.recv() => {
                debug!("Shutdown Signal Received.");
                break;
            },
            result = rx.recv() => {
                if let Some(result) = result {
                    match result {
                        Ok(event) => {
                            match event.kind {
                                // Triggered on the Creation of a file / folder..
                                EventKind::Create(CreateKind::File) |
                                EventKind::Create(CreateKind::Folder) |
                                EventKind::Create(CreateKind::Any) |

                                // Triggered on the Removal of a File / Folder
                                EventKind::Remove(RemoveKind::File) |
                                EventKind::Remove(RemoveKind::Folder) |
                                EventKind::Remove(RemoveKind::Any) |

                                // Triggered on Rename / Move of a file
                                EventKind::Modify(ModifyKind::Name(RenameMode::From)) |
                                EventKind::Modify(ModifyKind::Name(RenameMode::To)) |
                                EventKind::Modify(ModifyKind::Name(RenameMode::Both)) => {

                                    let path = &event.paths[0];
                                    if path.starts_with(&paths.profiles) {
                                        let _ = sender.send(PathTypes::Profiles).await;
                                        continue;
                                    }

                                    if path.starts_with(&paths.mic_profiles) {
                                        let _ = sender.send(PathTypes::MicProfiles).await;
                                        continue;
                                    }

                                    if path.starts_with(&paths.icons) {
                                        let _ = sender.send(PathTypes::Icons).await;
                                        continue;
                                    }

                                    if path.starts_with(&paths.presets) {
                                        let _ = sender.send(PathTypes::Presets).await;
                                        continue;
                                    }

                                    if path.starts_with(&paths.samples) {
                                        let _ = sender.send(PathTypes::Samples).await;
                                        continue;
                                    }
                                },

                                _ => {
                                    // Do nothing, not our kind of event!
                                }
                            }
                        },
                        Err(error) => {
                            warn!("Error Reading File Event: {:?}", error);
                        }
                    }
                }
            }
        }
    }
    Ok(())
}

fn create_watcher() -> notify::Result<(RecommendedWatcher, Receiver<notify::Result<Event>>)> {
    let (tx, rx) = mpsc::channel(1);

    let watcher = RecommendedWatcher::new(
        move |res| {
            let _ = tx.blocking_send(res);
        },
        Config::default(),
    )?;

    Ok((watcher, rx))
}

pub fn find_file_in_path(path: PathBuf, file: PathBuf) -> Option<PathBuf> {
    if file.is_absolute() || file.components().any(|p| matches!(p, std::path::Component::ParentDir | std::path::Component::Prefix(_) | std::path::Component::RootDir)) { return None; }
    let root = path.canonicalize().ok()?;
    let direct = root.join(&file);
    if let Ok(found) = direct.canonicalize() {
        if found.starts_with(&root) && found.is_file() { return Some(found); }
        return None;
    }
    // Older profiles only stored a basename. Keep resolving those recursively.
    let base = glob::Pattern::escape(&path.to_string_lossy().replace('\\', "/"));
    let name = glob::Pattern::escape(&file.to_string_lossy().replace('\\', "/"));
    glob(&format!("{base}/**/{name}")).ok()?.filter_map(Result::ok)
        .filter_map(|p| p.canonicalize().ok()).find(|p| p.starts_with(&root) && p.is_file())
}

pub fn create_path(path: &Path) -> Result<()> {
    if !path.exists() {
        // Attempt to create the profile directory..
        if let Err(e) = create_dir_all(path) {
            Err(e).context(format!("Could not create path {}", path.to_string_lossy()))?;
        } else {
            info!("Created Path: {}", path.to_string_lossy());
        }
    }
    Ok(())
}

pub fn library_file_path(directory: &Path, name: &str, extension: &str) -> Result<PathBuf> {
    if name.trim().is_empty()
        || matches!(name, "." | "..")
        || name.chars().any(|c| c.is_control() || r#"/\:<>"|?*"#.contains(c))
    {
        bail!("Invalid library file name: {name}");
    }
    let root = directory.canonicalize()?;
    let path = root.join(format!("{name}.{extension}"));
    if path.symlink_metadata().is_ok() && !path.canonicalize()?.starts_with(&root) {
        bail!("Library file is outside the configured directory");
    }
    Ok(path)
}

pub fn protect_active_profile(directory: &Path, active: &str, requested: &str, extension: &str) -> Result<()> {
    let source = library_file_path(directory, active, extension)?;
    let target = library_file_path(directory, requested, extension)?;
    if source == target || (source.try_exists()? && target.try_exists()? && same_file::is_same_file(source, target)?) {
        bail!("Unable to Remove Active Profile!");
    }
    Ok(())
}

pub fn can_create_new_file(path: PathBuf) -> Result<()> {
    if let Some(parent) = path.parent()
        && !parent.exists()
    {
        bail!("Parent Directory doesn't exist");
    }

    if path.exists() {
        return Err(anyhow!("File already exists."));
    }

    // Attempt to create a file in the path, throw an error if fails..
    File::create_new(&path)?;

    // Remove the file again.
    fs::remove_file(&path)?;

    Ok(())
}

const DEFAULTS_BINARY: &str = "goxlr-defaults";
pub fn extract_defaults(file_type: PathTypes, path: &Path) -> Result<()> {
    let binary_name = if cfg!(target_os = "windows") {
        format!("{DEFAULTS_BINARY}.exe")
    } else {
        String::from(DEFAULTS_BINARY)
    };

    let mut binary_path = None;

    // There are three possible places to check for this, the CWD, the binary WD, and $PATH
    let cwd = std::env::current_dir()?.join(binary_name.clone());
    if cwd.exists() {
        binary_path.replace(cwd);
    }

    if binary_path.is_none()
        && let Some(parent) = std::env::current_exe()?.parent()
    {
        let bin = parent.join(binary_name.clone());
        if bin.exists() {
            binary_path.replace(bin);
        }
    }

    let final_bin = if let Some(path) = binary_path {
        path.into_os_string()
    } else {
        OsString::from(binary_name)
    };

    let file_type = match file_type {
        PathTypes::Profiles => "profiles",
        PathTypes::MicProfiles => "mic-profiles",
        PathTypes::Presets => "presets",
        PathTypes::Icons => "icons",
        _ => bail!("Invalid File Type Specified"),
    };

    let command = Command::new(final_bin)
        .arg(file_type)
        .arg(path)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .output();

    match command {
        Ok(output) => {
            if !output.status.success()
                && let Some(code) = output.status.code()
            {
                bail!("Unable to extract defaults, Error Code: {}", code);
            }
        }
        Err(error) => {
            bail!("Unable to run Default extractor: {}", error);
        }
    }
    Ok(())
}

#[cfg(test)]
mod sample_path_tests {
    use super::*;
    #[test]
    fn library_handles_literal_folder_names_uppercase_and_missing_files() -> Result<()> {
        let temp = tempfile::tempdir()?;
        let root = temp.path().join("audio [set]");
        fs::create_dir_all(root.join("voice"))?;
        fs::write(root.join("voice/test.WAV"), b"audio")?;
        fs::write(root.join("test.txt"), b"ignore")?;
        let mut manager = FileManager { paths: FilePaths {
            samples: root.clone(), icons: root.clone(), profiles: root.clone(),
            mic_profiles: root.clone(), backups: root.clone(), presets: root.clone(),
        }};
        let files = manager.get_samples();
        assert_eq!(files.len(), 1);
        assert_eq!(files[&Path::new("voice").join("test.WAV").to_string_lossy().to_string()], "test.WAV");
        fs::rename(&root, temp.path().join("offline"))?;
        assert!(manager.get_samples().is_empty());
        Ok(())
    }

    #[test]
    fn nested_samples_are_literal_and_cannot_leave_the_library() {
        let root = std::env::temp_dir().join(format!("goxlr-sample-path-{}-{}",std::process::id(),std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_nanos()));
        std::fs::create_dir_all(root.join("folder")).unwrap();
        std::fs::write(root.join("folder/sound[1].wav"),b"test").unwrap();
        assert_eq!(find_file_in_path(root.clone(),PathBuf::from("folder/sound[1].wav")),Some(root.join("folder/sound[1].wav").canonicalize().unwrap()));
        assert!(find_file_in_path(root.clone(),PathBuf::from("sound[1].wav")).is_some());
        assert!(find_file_in_path(root.clone(),PathBuf::from("../settings.json")).is_none());
        assert!(find_file_in_path(root.clone(),root.join("folder/sound[1].wav")).is_none());
        std::fs::remove_dir_all(root).unwrap();
    }
}
