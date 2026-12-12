use crate::button_actions::{
    ActionReport, ApplicationBinding, ApplicationModeStatus, ButtonLayer, LayerRuntime,
    assign_application_slots, validate_application_bindings,
};
use crate::mic_profile::DEFAULT_MIC_PROFILE_NAME;
use crate::profile::DEFAULT_PROFILE_NAME;
use anyhow::{Context, Result};
use directories::ProjectDirs;
use goxlr_ipc::{FirmwareSource, GoXLRCommand, LogLevel};
use goxlr_types::VodMode;
use goxlr_types::VodMode::Routable;
use log::{debug, error, info};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::fs::{File, create_dir_all};
use std::io::ErrorKind;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tokio::sync::{RwLock, watch};

#[derive(Debug, Clone)]
pub struct SettingsHandle {
    path: PathBuf,
    data_dir: PathBuf,
    settings: Arc<RwLock<Settings>>,
    saved_settings: Arc<RwLock<Settings>>,
    button_runtime: Arc<RwLock<HashMap<String, LayerRuntime>>>,
    action_reports: Arc<RwLock<HashMap<String, ActionReport>>>,
    control_updates: watch::Sender<()>,
    application_runtime: Arc<RwLock<HashMap<String, ApplicationModeStatus>>>,
    application_routes:
        Arc<RwLock<HashMap<String, Vec<crate::application_audio::ApplicationRouteStatus>>>>,
}

enum Paths {
    Profiles,
    MicProfiles,
    Samples,
    Presets,
    Icons,
    Logs,
    Backups,
}

impl AsRef<Path> for Paths {
    fn as_ref(&self) -> &Path {
        match self {
            Paths::Profiles => Path::new("profiles"),
            Paths::MicProfiles => Path::new("mic-profiles"),
            Paths::Samples => Path::new("samples"),
            Paths::Presets => Path::new("presets"),
            Paths::Icons => Path::new("icons"),
            Paths::Logs => Path::new("logs"),
            Paths::Backups => Path::new("backups"),
        }
    }
}

impl SettingsHandle {
    pub async fn load(path: PathBuf) -> Result<SettingsHandle> {
        // This is only used for defaults
        let proj_dirs = ProjectDirs::from("org", "GoXLR-on-Linux", "GoXLR-Utility")
            .context("Couldn't find project directories")?;
        let data_dir = proj_dirs.data_dir();

        let mut settings = Settings::read(&path)?.unwrap_or_else(|| {
            error!("Unable to Load the Settings File, configuring default.");

            Settings {
                show_tray_icon: Some(true),
                selected_locale: None,
                tts_enabled: Some(false),
                allow_network_access: Some(false),
                macos_handle_aggregates: None,
                profile_directory: None,
                mic_profile_directory: None,
                samples_directory: None,
                presets_directory: None,
                icons_directory: None,
                logs_directory: None,
                backup_directory: None,
                log_level: Some(LogLevel::Debug),
                open_ui_on_launch: None,
                activate: None,
                firmware_source: None,
                devices: Some(Default::default()),
                sample_gain: Some(Default::default()),
                button_layers: HashMap::new(),
                application_bindings: HashMap::new(),
            }
        });

        // Forward compatibility, if the configured path is the same as the default path
        // remove the configured path (all path lookups will return the default if not set)
        if let Some(profiles) = &settings.profile_directory
            && profiles == &data_dir.join(Paths::Profiles)
        {
            info!("Clearing 'Default' Profiles Directory configuration..");
            settings.profile_directory = None;
        }

        if let Some(ref mic_profiles) = settings.mic_profile_directory
            && mic_profiles == &data_dir.join(Paths::MicProfiles)
        {
            info!("Clearing 'Default' Mic Profiles Directory configuration..");
            settings.mic_profile_directory = None;
        }

        if let Some(ref samples) = settings.samples_directory
            && samples == &data_dir.join(Paths::Samples)
        {
            info!("Clearing 'Default' Samples Directory configuration..");
            settings.samples_directory = None;
        }

        if let Some(ref presets) = settings.presets_directory
            && presets == &data_dir.join(Paths::Presets)
        {
            info!("Clearing 'Default' Presets Directory configuration..");
            settings.presets_directory = None;
        }

        if let Some(ref icons) = settings.icons_directory
            && icons == &data_dir.join(Paths::Icons)
        {
            info!("Clearing 'Default' Icon Directory configuration..");
            settings.icons_directory = None;
        }

        if let Some(ref logs) = settings.logs_directory
            && logs == &data_dir.join(Paths::Logs)
        {
            info!("Clearing 'Default' Logs Directory configuration..");
            settings.logs_directory = None;
        }

        if settings.log_level.is_none() {
            settings.log_level = Some(LogLevel::Debug);
        }

        if settings.open_ui_on_launch.is_none() {
            settings.open_ui_on_launch = Some(false);
        }

        if settings.firmware_source.is_none() {
            settings.firmware_source = Some(Default::default());
        }

        if settings.show_tray_icon.is_none() {
            settings.show_tray_icon = Some(true);
        }

        if settings.tts_enabled.is_none() {
            settings.tts_enabled = Some(false);
        }

        if settings.allow_network_access.is_none() {
            settings.allow_network_access = Some(false);
        }

        if settings.macos_handle_aggregates.is_none() {
            settings.macos_handle_aggregates = Some(true);
        }

        if settings.devices.is_none() {
            settings.devices = Some(Default::default());
        }

        let handle = SettingsHandle {
            path,
            data_dir: data_dir.to_path_buf(),
            saved_settings: Arc::new(RwLock::new(settings.clone())),
            settings: Arc::new(RwLock::new(settings)),
            button_runtime: Arc::new(RwLock::new(HashMap::new())),
            action_reports: Arc::new(RwLock::new(HashMap::new())),
            control_updates: watch::channel(()).0,
            application_runtime: Arc::new(RwLock::new(HashMap::new())),
            application_routes: Arc::new(RwLock::new(HashMap::new())),
        };
        handle.save().await?;
        Ok(handle)
    }

    pub async fn save(&self) -> Result<()> {
        let mut settings = self.settings.write().await;
        if let Err(e) = settings.write(&self.path) {
            error!(
                "Couldn't save settings to {}: {}",
                self.path.to_string_lossy(),
                e
            );
            *settings = self.saved_settings.read().await.clone();
            return Err(e).context(format!("Couldn't save settings to {}", self.path.display()));
        }
        *self.saved_settings.write().await = settings.clone();
        Ok(())
    }

    pub async fn get_button_layer(&self, serial: &str) -> ButtonLayer {
        self.settings
            .read()
            .await
            .button_layers
            .get(serial)
            .cloned()
            .unwrap_or_default()
    }

    pub async fn get_button_runtime(&self, serial: &str) -> LayerRuntime {
        self.button_runtime
            .read()
            .await
            .get(serial)
            .copied()
            .unwrap_or_default()
    }

    pub async fn get_action_report(&self, serial: &str) -> Option<ActionReport> {
        self.action_reports.read().await.get(serial).cloned()
    }

    pub async fn set_action_report(&self, serial: &str, report: ActionReport) {
        let mut values = self.action_reports.write().await;
        if values.get(serial) != Some(&report) {
            values.insert(serial.to_owned(), report);
            self.control_updates.send_replace(());
        }
    }

    pub fn subscribe_control_updates(&self) -> watch::Receiver<()> {
        self.control_updates.subscribe()
    }

    pub async fn set_button_runtime(&self, serial: &str, runtime: LayerRuntime) {
        let mut values = self.button_runtime.write().await;
        if values.get(serial) != Some(&runtime) {
            values.insert(serial.to_owned(), runtime);
            self.control_updates.send_replace(());
        }
    }

    pub async fn set_button_layer(&self, serial: String, layer: ButtonLayer) -> Result<()> {
        layer.validate()?;
        let mut settings = self.settings.write().await;
        let previous = settings.button_layers.insert(serial.clone(), layer);
        if let Err(error) = settings.write(&self.path) {
            if let Some(previous) = previous {
                settings.button_layers.insert(serial, previous);
            } else {
                settings.button_layers.remove(&serial);
            }
            return Err(error);
        }
        *self.saved_settings.write().await = settings.clone();
        self.control_updates.send_replace(());
        Ok(())
    }

    pub async fn get_application_bindings(&self, serial: &str) -> Vec<ApplicationBinding> {
        let mut bindings = self
            .settings
            .read()
            .await
            .application_bindings
            .get(serial)
            .cloned()
            .unwrap_or_default();
        assign_application_slots(&mut bindings);
        bindings
    }

    pub async fn set_application_bindings(
        &self,
        serial: String,
        mut bindings: Vec<ApplicationBinding>,
    ) -> Result<()> {
        validate_application_bindings(&bindings)?;
        assign_application_slots(&mut bindings);
        let mut settings = self.settings.write().await;
        let previous = settings
            .application_bindings
            .insert(serial.clone(), bindings);
        if let Err(error) = settings.write(&self.path) {
            if let Some(previous) = previous {
                settings.application_bindings.insert(serial, previous);
            } else {
                settings.application_bindings.remove(&serial);
            }
            return Err(error);
        }
        *self.saved_settings.write().await = settings.clone();
        self.control_updates.send_replace(());
        Ok(())
    }

    pub async fn get_application_runtime(&self, serial: &str) -> ApplicationModeStatus {
        self.application_runtime
            .read()
            .await
            .get(serial)
            .cloned()
            .unwrap_or_default()
    }

    pub async fn get_application_routes(
        &self,
        serial: &str,
    ) -> Vec<crate::application_audio::ApplicationRouteStatus> {
        self.application_routes
            .read()
            .await
            .get(serial)
            .cloned()
            .unwrap_or_default()
    }

    pub async fn set_application_routes(
        &self,
        serial: &str,
        routes: Vec<crate::application_audio::ApplicationRouteStatus>,
    ) {
        self.application_routes
            .write()
            .await
            .insert(serial.to_owned(), routes);
    }

    pub async fn set_application_runtime(&self, serial: &str, runtime: ApplicationModeStatus) {
        let mut values = self.application_runtime.write().await;
        if values.get(serial) != Some(&runtime) {
            values.insert(serial.to_owned(), runtime);
            self.control_updates.send_replace(());
        }
    }

    fn get_default_path(&self, suffix: Paths) -> PathBuf {
        self.data_dir.join(suffix)
    }

    pub async fn get_show_tray_icon(&self) -> bool {
        let settings = self.settings.read().await;
        settings.show_tray_icon.unwrap()
    }

    pub async fn set_show_tray_icon(&self, enabled: bool) {
        let mut settings = self.settings.write().await;
        settings.show_tray_icon = Some(enabled);
    }

    pub async fn get_firmware_source(&self) -> FirmwareSource {
        let settings = self.settings.read().await;
        settings.firmware_source.unwrap()
    }

    pub async fn set_firmware_source(&self, source: FirmwareSource) {
        let mut settings = self.settings.write().await;
        settings.firmware_source = Some(source);
    }

    pub async fn get_selected_locale(&self) -> Option<String> {
        let settings = self.settings.read().await;
        settings.selected_locale.clone()
    }

    pub async fn set_selected_locale(&self, locale: Option<String>) {
        let mut settings = self.settings.write().await;
        settings.selected_locale = locale;
    }

    pub async fn get_tts_enabled(&self) -> Option<bool> {
        // If the TTS feature isn't compiled in, we shouldn't return a value here..
        #[cfg(feature = "tts")]
        {
            let settings = self.settings.read().await;
            return Some(settings.tts_enabled.unwrap());
        }

        // Because whether we get here is defined by a feature, clippy can't be completely
        // objective on the matter, so we allow the behaviour.
        #[allow(unreachable_code)]
        None
    }

    pub async fn set_tts_enabled(&self, enabled: bool) {
        let mut settings = self.settings.write().await;
        settings.tts_enabled = Some(enabled);
    }

    pub async fn get_allow_network_access(&self) -> bool {
        let settings = self.settings.read().await;
        settings.allow_network_access.unwrap()
    }

    pub async fn set_allow_network_access(&self, enabled: bool) {
        let mut settings = self.settings.write().await;
        settings.allow_network_access = Some(enabled);
    }

    pub async fn set_macos_handle_aggregates(&self, enabled: bool) {
        let mut settings = self.settings.write().await;
        settings.macos_handle_aggregates = Some(enabled);
    }

    pub async fn get_macos_handle_aggregates(&self) -> bool {
        let settings = self.settings.read().await;
        settings.macos_handle_aggregates.unwrap()
    }

    pub async fn get_profile_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.profile_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::Profiles)
        }
    }

    pub async fn get_mic_profile_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.mic_profile_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::MicProfiles)
        }
    }

    pub async fn get_samples_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.samples_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::Samples)
        }
    }

    pub async fn get_presets_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.presets_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::Presets)
        }
    }

    pub async fn get_icons_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.icons_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::Icons)
        }
    }

    pub async fn get_log_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.logs_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::Logs)
        }
    }

    pub async fn get_backup_directory(&self) -> PathBuf {
        let settings = self.settings.read().await;
        if let Some(directory) = settings.backup_directory.clone() {
            directory
        } else {
            self.get_default_path(Paths::Backups)
        }
    }

    pub async fn set_log_level(&self, level: LogLevel) {
        let mut settings = self.settings.write().await;
        settings.log_level = Some(level);
    }

    pub async fn get_log_level(&self) -> LogLevel {
        let settings = self.settings.read().await;
        settings.log_level.clone().unwrap_or(LogLevel::Info)
    }

    pub async fn get_open_ui_on_launch(&self) -> bool {
        let settings = self.settings.read().await;
        settings.open_ui_on_launch.unwrap_or(false)
    }
    pub async fn set_open_ui_on_launch(&self, enable: bool) {
        let mut settings = self.settings.write().await;
        settings.open_ui_on_launch = Some(enable);
    }

    pub async fn get_activate(&self) -> Option<String> {
        let settings = self.settings.read().await;
        settings.activate.clone()
    }

    #[allow(dead_code)]
    pub async fn set_activate(&self, activate: Option<String>) {
        let mut settings = self.settings.write().await;
        settings.activate = activate;
    }

    pub async fn get_device_profile_name(&self, device_serial: &str) -> Option<String> {
        let settings = self.settings.read().await;
        settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.profile.clone())
    }

    pub async fn get_device_mic_profile_name(&self, device_serial: &str) -> Option<String> {
        let settings = self.settings.read().await;
        settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.mic_profile.clone())
    }

    pub async fn get_device_shutdown_commands(&self, device_serial: &str) -> Vec<GoXLRCommand> {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.shutdown_commands.clone());

        if let Some(value) = value {
            return value;
        }
        vec![]
    }

    pub async fn get_device_sleep_commands(&self, device_serial: &str) -> Vec<GoXLRCommand> {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.sleep_commands.clone());

        if let Some(value) = value {
            return value;
        }
        vec![]
    }

    pub async fn get_device_wake_commands(&self, device_serial: &str) -> Vec<GoXLRCommand> {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.wake_commands.clone());

        if let Some(value) = value {
            return value;
        }
        vec![]
    }

    pub async fn get_device_sampler_pre_buffer(&self, device_serial: &str) -> u16 {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.sampler_pre_buffer.unwrap_or(0));
        if let Some(value) = value {
            return value;
        }
        0
    }

    pub async fn get_device_hold_time(&self, device_serial: &str) -> u16 {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.hold_delay.unwrap_or(500));

        if let Some(value) = value {
            return value;
        }
        500
    }

    // I absolutely hate this naming.. O_O
    pub async fn get_device_chat_mute_mutes_mic_to_chat(&self, device_serial: &str) -> bool {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.chat_mute_mutes_mic_to_chat.unwrap_or(true));

        if let Some(value) = value {
            return value;
        }
        true
    }

    pub async fn get_device_lock_faders(&self, device_serial: &str) -> bool {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.lock_faders.unwrap_or(true));

        if let Some(value) = value {
            return value;
        }
        true
    }

    pub async fn get_enable_monitor_with_fx(&self, device_serial: &str) -> bool {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.enable_monitor_with_fx.unwrap_or(false));
        if let Some(value) = value {
            return value;
        }
        false
    }

    pub async fn get_device_vod_mode(&self, device_serial: &str) -> VodMode {
        let settings = self.settings.read().await;
        let value = settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.vod_mode.unwrap_or(Routable));

        if let Some(value) = value {
            return value;
        }
        Routable
    }

    pub async fn get_sampler_reset_on_clear(&self, device_serial: &str) -> bool {
        let settings = self.settings.read().await;
        settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.sampler_reset_on_clear.unwrap_or(true))
            .unwrap_or(true)
    }

    pub async fn get_sampler_fade_duration(&self, device_serial: &str) -> u32 {
        let settings = self.settings.read().await;
        settings
            .devices
            .as_ref()
            .unwrap()
            .get(device_serial)
            .map(|d| d.sampler_fade_duration.unwrap_or(500))
            .unwrap_or(500)
    }

    pub async fn get_sample_gain_percent(&self, name: String) -> u8 {
        let settings = self.settings.read().await;
        if let Some(gain) = &settings.sample_gain {
            if let Some(percent) = gain.get(&*name) {
                return *percent;
            }
            return 100;
        }
        100
    }

    /// This exists so we don't have to repeatedly lock / unlock the struct to get individual
    /// gain values. We can simply clone off the list, and let it be handled elsewhere.
    pub async fn get_sample_gain_list(&self) -> HashMap<String, u8> {
        let settings = self.settings.read().await;
        if let Some(gain) = &settings.sample_gain {
            return gain.clone();
        }
        HashMap::default()
    }

    pub async fn set_device_profile_name(&self, device_serial: &str, profile_name: &str) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        profile_name.clone_into(&mut entry.profile);
    }

    pub async fn set_device_mic_profile_name(&self, device_serial: &str, mic_profile_name: &str) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        mic_profile_name.clone_into(&mut entry.mic_profile);
    }

    pub async fn set_device_shutdown_commands(
        &self,
        device_serial: &str,
        commands: Vec<GoXLRCommand>,
    ) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        commands.clone_into(&mut entry.shutdown_commands);
    }

    pub async fn set_device_sleep_commands(
        &self,
        device_serial: &str,
        commands: Vec<GoXLRCommand>,
    ) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        commands.clone_into(&mut entry.sleep_commands);
    }

    pub async fn set_device_wake_commands(&self, device_serial: &str, commands: Vec<GoXLRCommand>) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        commands.clone_into(&mut entry.wake_commands);
    }

    pub async fn set_device_sampler_pre_buffer(&self, device_serial: &str, duration: u16) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.sampler_pre_buffer = Some(duration);
    }

    pub async fn set_device_mute_hold_duration(&self, device_serial: &str, duration: u16) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.hold_delay = Some(duration);
    }

    pub async fn set_device_vc_mute_also_mute_cm(&self, device_serial: &str, setting: bool) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.chat_mute_mutes_mic_to_chat = Some(setting);
    }

    pub async fn set_device_lock_faders(&self, device_serial: &str, setting: bool) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.lock_faders = Some(setting);
    }

    pub async fn set_enable_monitor_with_fx(&self, device_serial: &str, setting: bool) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.enable_monitor_with_fx = Some(setting);
    }

    pub async fn set_device_vod_mode(&self, device_serial: &str, setting: VodMode) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.vod_mode = Some(setting);
    }

    pub async fn set_sampler_reset_on_clear(&self, device_serial: &str, setting: bool) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.sampler_reset_on_clear = Some(setting);
    }

    #[allow(dead_code)]
    pub async fn set_sampler_fade_duration(&self, device_serial: &str, duration: u32) {
        let mut settings = self.settings.write().await;
        let entry = settings
            .devices
            .as_mut()
            .unwrap()
            .entry(device_serial.to_owned())
            .or_insert_with(DeviceSettings::default);
        entry.sampler_fade_duration = Some(duration);
    }

    pub async fn set_sample_gain_percent(&self, name: String, value: u8) {
        let mut settings = self.settings.write().await;
        if settings.sample_gain.is_none() {
            settings.sample_gain.replace(HashMap::default());
        }

        let entry = settings.sample_gain.as_mut().unwrap().entry(name);
        entry.and_modify(|v| *v = value).or_insert(value);
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Settings {
    #[serde(default)]
    button_layers: HashMap<String, ButtonLayer>,
    #[serde(default)]
    application_bindings: HashMap<String, Vec<ApplicationBinding>>,
    show_tray_icon: Option<bool>,
    selected_locale: Option<String>,
    tts_enabled: Option<bool>,
    allow_network_access: Option<bool>,
    macos_handle_aggregates: Option<bool>,
    profile_directory: Option<PathBuf>,
    mic_profile_directory: Option<PathBuf>,
    samples_directory: Option<PathBuf>,
    presets_directory: Option<PathBuf>,
    icons_directory: Option<PathBuf>,
    logs_directory: Option<PathBuf>,
    backup_directory: Option<PathBuf>,
    log_level: Option<LogLevel>,
    open_ui_on_launch: Option<bool>,
    activate: Option<String>,
    firmware_source: Option<FirmwareSource>,
    devices: Option<HashMap<String, DeviceSettings>>,
    sample_gain: Option<HashMap<String, u8>>,
}

impl Settings {
    pub fn read(path: &Path) -> Result<Option<Settings>> {
        match File::open(path) {
            Ok(reader) => {
                let settings = serde_json::from_reader(reader);

                match settings {
                    Ok(settings) => Ok(Some(settings)),
                    Err(_) => {
                        // Something's gone wrong loading the settings, rather than immediately
                        // exiting, we'll try to backup the original file, and reload the defaults.
                        let mut backup = PathBuf::from(path);
                        backup.set_extension(".failed");

                        let copy_result = fs::copy(path, backup);
                        println!("{copy_result:?}");

                        println!("Error Loading configuration, loading defaults.");
                        Ok(None)
                    }
                }
            }
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
            Err(error) => Err(error).context(format!(
                "Could not open daemon settings file for reading at {}",
                path.to_string_lossy()
            )),
        }
    }

    pub fn write(&self, path: &Path) -> Result<()> {
        debug!("Saving Settings");
        if let Some(parent) = path.parent()
            && let Err(e) = create_dir_all(parent)
            && e.kind() != ErrorKind::AlreadyExists
        {
            return Err(e).context(format!(
                "Could not create settings directory at {}",
                parent.to_string_lossy()
            ))?;
        }

        let mut tmp_file_name = path.to_path_buf();
        tmp_file_name.set_extension("tmp");
        if tmp_file_name.exists() {
            debug!("Temporary file already exists? Removing.");
            fs::remove_file(&tmp_file_name)?;
        }

        debug!("Creating Temporary Save File: {:?}", tmp_file_name);
        let temp_file = File::create(&tmp_file_name)?;
        serde_json::to_writer_pretty(&temp_file, self)?;
        temp_file.sync_all()?;
        drop(temp_file);

        debug!("Save Complete and synced, renaming to {:?}", path);
        debug!("Renaming {:?} to {:?}", tmp_file_name, path);
        fs::rename(tmp_file_name, path)?;

        debug!("Settings Saved.");
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(default)]
struct DeviceSettings {
    profile: String,
    mic_profile: String,

    hold_delay: Option<u16>,
    sampler_pre_buffer: Option<u16>,

    // 'Voice Chat Mute All Also Mutes Mic to Chat Mic' O_O
    chat_mute_mutes_mic_to_chat: Option<bool>,

    // Disables the Movement of the Faders when Muting to All (full device only)
    lock_faders: Option<bool>,

    // Enable Monitoring when FX are Enabled
    enable_monitor_with_fx: Option<bool>,

    // Clear Sample Settings when Clearing Button
    sampler_reset_on_clear: Option<bool>,

    // The time it takes for a sample to fade out
    sampler_fade_duration: Option<u32>,

    // VoD 'Mode'
    vod_mode: Option<VodMode>,

    // 'Shutdown' commands..
    shutdown_commands: Vec<GoXLRCommand>,
    sleep_commands: Vec<GoXLRCommand>,
    wake_commands: Vec<GoXLRCommand>,
}

impl Default for DeviceSettings {
    fn default() -> Self {
        DeviceSettings {
            profile: DEFAULT_PROFILE_NAME.to_owned(),
            mic_profile: DEFAULT_MIC_PROFILE_NAME.to_owned(),

            hold_delay: Some(500),
            sampler_pre_buffer: None,
            chat_mute_mutes_mic_to_chat: Some(true),
            lock_faders: Some(false),
            enable_monitor_with_fx: Some(false),
            sampler_reset_on_clear: Some(true),
            sampler_fade_duration: Some(500),

            vod_mode: Some(Routable),

            shutdown_commands: vec![],
            sleep_commands: vec![],
            wake_commands: vec![],
        }
    }
}

#[cfg(test)]
mod button_layer_tests {
    use super::*;
    use crate::button_actions::ButtonAction;

    #[tokio::test]
    async fn save_failure_is_reported_and_restores_the_last_committed_settings() -> Result<()> {
        let root = std::env::temp_dir().join(format!("slopxlr-save-test-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos()));
        let path = root.join("settings.json");
        let handle = SettingsHandle::load(path.clone()).await?;
        handle.set_log_level(LogLevel::Info).await;
        handle.save().await?;
        let mut layer = ButtonLayer::default();
        layer.enabled = true;
        handle.set_button_layer("TEST".into(), layer).await?;
        let executable = root.join("player.exe");
        std::fs::write(&executable, b"test fixture, never executed")?;
        let bindings = vec![ApplicationBinding { name: "Player".into(), executable: executable.to_string_lossy().into_owned(),
            channel: goxlr_types::ChannelName::Music, slot: Some(0), reset_volume: 50, colour: "#009dff".into() }];
        handle.set_application_bindings("TEST".into(), bindings.clone()).await?;
        let original = std::fs::read(&path)?;
        std::fs::create_dir(path.with_extension("tmp"))?;
        assert!(SettingsHandle::load(path.clone()).await.is_err());
        handle.set_log_level(LogLevel::Trace).await;
        assert!(handle.save().await.is_err());
        assert_eq!(handle.get_log_level().await, LogLevel::Info);
        assert!(handle.get_button_layer("TEST").await.enabled);
        assert_eq!(handle.get_application_bindings("TEST").await, bindings);
        assert_eq!(std::fs::read(&path)?, original);
        std::fs::remove_dir(path.with_extension("tmp"))?;
        handle.set_log_level(LogLevel::Trace).await;
        handle.save().await?;
        assert_eq!(SettingsHandle::load(path).await?.get_log_level().await, LogLevel::Trace);
        std::fs::remove_dir_all(root)?;
        Ok(())
    }

    #[cfg(windows)]
    #[tokio::test]
    async fn failed_replacement_keeps_the_existing_settings_file() -> Result<()> {
        use std::os::windows::fs::OpenOptionsExt;
        let root = std::env::temp_dir().join(format!("slopxlr-save-lock-{}-{}", std::process::id(),
            std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH)?.as_nanos()));
        let path = root.join("settings.json");
        let handle = SettingsHandle::load(path.clone()).await?;
        let original = std::fs::read(&path)?;
        let previous_level = handle.get_log_level().await;
        // FILE_SHARE_READ denies replacement while allowing the original bytes to be inspected.
        let lock = std::fs::OpenOptions::new().read(true).share_mode(1).open(&path)?;
        handle.set_log_level(LogLevel::Trace).await;
        assert!(handle.save().await.is_err());
        assert_eq!(std::fs::read(&path)?, original);
        assert_eq!(handle.get_log_level().await, previous_level);
        drop(lock);
        handle.set_log_level(LogLevel::Trace).await;
        handle.save().await?;
        assert_eq!(SettingsHandle::load(path).await?.get_log_level().await, LogLevel::Trace);
        std::fs::remove_dir_all(root)?;
        Ok(())
    }

    #[tokio::test]
    async fn old_settings_load_and_actions_survive_restart_without_losing_device_settings()
    -> Result<()> {
        let unique = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)?
            .as_nanos();
        let path = std::env::temp_dir().join(format!(
            "goxlr-buttons-{}-{unique}.json",
            std::process::id()
        ));
        std::fs::write(
            &path,
            r#"{"devices":{"TEST":{"profile":"My Profile","mic_profile":"DEFAULT"}},"log_level":"Info"}"#,
        )?;
        let handle = SettingsHandle::load(path.clone()).await?;
        let mut updates = handle.subscribe_control_updates();
        let runtime = LayerRuntime::default();
        handle.set_button_runtime("TEST", runtime).await;
        assert!(updates.has_changed()?);
        updates.borrow_and_update();
        handle.set_button_runtime("TEST", runtime).await;
        assert!(!updates.has_changed()?);
        handle.set_button_runtime("TEST", LayerRuntime { active: true, page: 1 }).await;
        assert!(updates.has_changed()?);
        updates.borrow_and_update();
        let apps = ApplicationModeStatus::default();
        handle.set_application_runtime("TEST", apps.clone()).await;
        assert!(updates.has_changed()?);
        updates.borrow_and_update();
        handle.set_application_runtime("TEST", apps).await;
        assert!(!updates.has_changed()?);
        handle.set_application_runtime("TEST", ApplicationModeStatus { active: true, page: 2, ..Default::default() }).await;
        assert!(updates.has_changed()?);
        assert!(!handle.get_button_layer("TEST").await.enabled);
        let mut layer = ButtonLayer {
            enabled: true,
            ..Default::default()
        };
        layer.pages[0].actions[0] = ButtonAction::LoadProfile {
            profile: "Default".into(),
        };
        handle.set_button_layer("TEST".into(), layer).await?;
        let reloaded = SettingsHandle::load(path.clone()).await?;
        assert!(reloaded.get_button_layer("TEST").await.enabled);
        assert!(matches!(
            reloaded.get_button_layer("TEST").await.pages[0].actions[0],
            ButtonAction::LoadProfile { ref profile } if profile == "Default"
        ));
        assert_eq!(
            reloaded.get_device_profile_name("TEST").await.as_deref(),
            Some("My Profile")
        );
        let mut invalid = reloaded.get_button_layer("TEST").await;
        invalid.pages[0].actions[0] = ButtonAction::LoadProfile {
            profile: "../outside".into(),
        };
        assert!(
            reloaded
                .set_button_layer("TEST".into(), invalid)
                .await
                .is_err()
        );
        assert!(matches!(
            reloaded.get_button_layer("TEST").await.pages[0].actions[0],
            ButtonAction::LoadProfile { ref profile } if profile == "Default"
        ));
        std::fs::remove_file(path)?;
        Ok(())
    }
}
