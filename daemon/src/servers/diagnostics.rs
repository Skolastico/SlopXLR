use serde::Serialize;
use std::collections::VecDeque;
use std::fs;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::time::SystemTime;

#[derive(Clone, Debug, Serialize)]
struct DiagnosticEvent {
    time: String,
    kind: &'static str,
    message: String,
}

#[derive(Clone, Default, Debug, Serialize)]
pub(super) struct DiagnosticSummary {
    pub(super) mini_connected: Option<bool>,
    previous_sessions: VecDeque<SessionCounts>,
    #[serde(skip_serializing_if = "Option::is_none")]
    latency: Option<Latency>,
    last_usb_issue: Option<DiagnosticEvent>,
    recovery: Option<DiagnosticEvent>,
    recovery_seconds: Option<u64>,
    events: VecDeque<DiagnosticEvent>,
    log_available: bool,
    session_start: Option<String>,
    disconnects: usize,
    usb_errors: usize,
}

#[derive(Clone, Debug, Serialize)]
struct SessionCounts {
    start: String,
    disconnects: usize,
    usb_errors: usize,
}

#[derive(Clone, Debug, Serialize)]
struct Latency {
    total: u64,
    failed: u64,
    samples: usize,
    p95_ms: f64,
    max_ms: f64,
}

impl DiagnosticSummary {
    pub(super) fn include_latency(&mut self) {
        let stats = goxlr_usb::latency::snapshot();
        self.latency = (stats.samples != 0).then_some(Latency {
            total: stats.total,
            failed: stats.failed,
            samples: stats.samples,
            p95_ms: stats.p95_ms,
            max_ms: stats.max_ms,
        });
    }
}

struct Snapshot {
    source: PathBuf,
    size: u64,
    modified: Option<SystemTime>,
    offset: u64,
    anchor: Vec<u8>,
    complete: DiagnosticSummary,
    visible: DiagnosticSummary,
}

#[derive(Default)]
pub(super) struct Diagnostics {
    snapshot: Option<Snapshot>,
}

impl Diagnostics {
    pub(super) fn read(&mut self, path: &Path) -> DiagnosticSummary {
        self.read_file(path).unwrap_or_else(|_| {
            self.snapshot = None;
            DiagnosticSummary::default()
        })
    }

    fn read_file(&mut self, path: &Path) -> std::io::Result<DiagnosticSummary> {
        let mut file = fs::File::open(path)?;
        let meta = file.metadata()?;
        let modified = meta.modified().ok();
        let size = meta.len();
        let mut report = DiagnosticSummary {
            log_available: true,
            ..Default::default()
        };
        let mut offset = 0;
        if let Some(old) = &self.snapshot
            && old.source == path
        {
            if old.size == size && modified.is_some() && old.modified == modified {
                return Ok(old.visible.clone());
            }
            // Check the bytes just before the cursor before assuming append-only growth.
            if size > old.size && old.offset > 0 {
                file.seek(SeekFrom::Start(old.offset - old.anchor.len() as u64))?;
                let mut anchor = vec![0; old.anchor.len()];
                file.read_exact(&mut anchor)?;
                if anchor == old.anchor {
                    offset = old.offset;
                    report = old.complete.clone();
                }
            }
        }
        file.seek(SeekFrom::Start(offset))?;
        let mut bytes = Vec::new();
        (&mut file).take(size - offset).read_to_end(&mut bytes)?;
        let complete = bytes.iter().rposition(|b| *b == b'\n').map_or(0, |i| i + 1);
        append(&mut report, &String::from_utf8_lossy(&bytes[..complete]));
        offset += complete as u64;
        // Count a final unterminated line only in the response. It may still be growing.
        let mut visible = report.clone();
        append(&mut visible, &String::from_utf8_lossy(&bytes[complete..]));
        let mut anchor = vec![0; offset.min(128) as usize];
        file.seek(SeekFrom::Start(offset - anchor.len() as u64))?;
        file.read_exact(&mut anchor)?;
        self.snapshot = Some(Snapshot {
            source: path.to_owned(),
            size,
            modified,
            offset,
            anchor,
            complete: report,
            visible: visible.clone(),
        });
        Ok(visible)
    }
}

#[cfg(test)]
fn summarize(log: &str) -> DiagnosticSummary {
    let mut report = DiagnosticSummary::default();
    append(&mut report, log);
    report
}

fn append(report: &mut DiagnosticSummary, log: &str) {
    for line in log.lines() {
        if line
            .get(8..)
            .is_some_and(|s| s.starts_with(" [INFO] Starting GoXLR Daemon v"))
        {
            let mut history = std::mem::take(&mut report.previous_sessions);
            if let Some(start) = report.session_start.take() {
                if history.len() == 5 {
                    history.pop_front();
                }
                history.push_back(SessionCounts {
                    start,
                    disconnects: report.disconnects,
                    usb_errors: report.usb_errors,
                });
            }
            let time = &line[..8];
            let session = line
                .split_once(" | ")
                .map_or_else(|| time.to_owned(), |(_, date)| format!("{date} {time}"));
            *report = DiagnosticSummary {
                log_available: true,
                session_start: Some(session),
                previous_sessions: history,
                ..Default::default()
            };
            continue;
        }
        let event = if is_usb_issue(line) {
            report.usb_errors += 1;
            let issue = diagnostic_event(line, "issue");
            report.last_usb_issue = Some(issue.clone());
            report.recovery = None;
            report.recovery_seconds = None;
            issue
        } else if line.contains("] Device Disconnected") {
            report.disconnects += 1;
            diagnostic_event(line, "disconnect")
        } else if let Some(kind) = diagnostic_recovery(line) {
            let ready = diagnostic_event(line, kind);
            if let Some(issue) = &report.last_usb_issue
                && report.recovery.is_none()
            {
                report.recovery_seconds = diagnostic_elapsed_seconds(&issue.time, &ready.time);
                report.recovery = Some(ready.clone());
            }
            ready
        } else {
            continue;
        };
        if report.events.len() == 12 {
            report.events.pop_front();
        }
        report.events.push_back(event);
    }
}

fn is_usb_issue(line: &str) -> bool {
    line.contains("Invalid USB response")
        || line.contains("TSTATUS_")
        || line.contains("Timeout Awaiting Response")
        || line.contains("No USB response")
        || line.contains("USB response channel has closed")
        || line.contains("USB event handle invalidated")
        || line.contains("Error Reading Event")
        || line.contains("USB session has ended")
        || (line.contains("USB command") && line.contains(" failed;"))
        || (line.contains("USB response for") && line.contains(" failed;"))
}

fn diagnostic_recovery(line: &str) -> Option<&'static str> {
    if line.contains("USB protocol counter resynchronized") {
        Some("resync")
    } else if line.contains("] GoXLR ready, profiles applied in ") {
        Some("ready")
    } else {
        None
    }
}

fn diagnostic_event(line: &str, kind: &'static str) -> DiagnosticEvent {
    let time = line
        .get(..8)
        .filter(|time| time.as_bytes().get(2) == Some(&b':'))
        .unwrap_or("");
    let message = line
        .split_once("] ")
        .map(|(_, message)| message)
        .unwrap_or(line)
        .trim();
    DiagnosticEvent {
        time: time.to_owned(),
        kind,
        message: message.to_owned(),
    }
}

fn diagnostic_elapsed_seconds(start: &str, end: &str) -> Option<u64> {
    let parse = |time: &str| {
        let mut parts = time.split(':').map(str::parse::<u64>);
        Some(parts.next()?.ok()? * 3600 + parts.next()?.ok()? * 60 + parts.next()?.ok()?)
    };
    let start = parse(start)?;
    let end = parse(end)?;
    let seconds = if end >= start {
        end - start
    } else {
        end + 24 * 3600 - start
    };
    (seconds <= 30 * 60).then_some(seconds)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sessions_do_not_share_failures_and_recovery_crosses_midnight() {
        let log = "17:12:18 [WARN] TSTATUS_TIMEOUT\n23:45:00 [INFO] Starting GoXLR Daemon v1\n23:45:01 [INFO] [M] GoXLR ready, profiles applied in 981 ms";
        let clean = summarize(log);
        assert!(clean.last_usb_issue.is_none() && clean.recovery.is_none());
        let report = summarize(&format!(
            "{log}\n23:59:58 [WARN] TSTATUS_INVALID_DEVICE_STATE\n23:59:59 [INFO] [M] Device Disconnected\n00:00:01 [INFO] [M] GoXLR ready, profiles applied in 1234 ms"
        ));
        assert_eq!(report.session_start.as_deref(), Some("23:45:00"));
        assert_eq!(
            (
                report.usb_errors,
                report.disconnects,
                report.recovery_seconds
            ),
            (1, 1, Some(3))
        );
    }

    #[test]
    fn appending_split_lines_does_not_duplicate_errors_across_sessions() -> anyhow::Result<()> {
        use std::io::Write;
        let path = std::env::temp_dir().join(format!("slop-tail-{}.log", std::process::id()));
        let mut cache = Diagnostics::default();
        fs::write(
            &path,
            "23:59:49 [INFO] Starting GoXLR Daemon v1 | 2026-12-10\n23:59:58 [WARN] TSTATUS_TIME",
        )?;
        assert_eq!(cache.read(&path).usb_errors, 1);
        let mut file = fs::OpenOptions::new().append(true).open(&path)?;
        file.write_all(b"OUT\n23:59:59 [INFO] [M] Device Disconnected\n")?;
        assert_eq!(cache.read(&path).usb_errors, 1);
        file.write_all(b"00:02:00 [INFO] Starting GoXLR Daemon v1 | 2026-12-11\n")?;
        drop(file);
        let next = cache.read(&path);
        assert_eq!(
            (next.usb_errors, next.disconnects, next.events.len()),
            (0, 0, 0)
        );
        let old = &next.previous_sessions[0];
        assert_eq!(old.start, "2026-12-10 23:59:49");
        assert_eq!((old.usb_errors, old.disconnects), (1, 1));
        fs::write(&path, "00:02:03 [WARN] TSTATUS_TIMEOUT\n".repeat(12))?;
        assert_eq!(cache.read(&path).usb_errors, 12);
        fs::remove_file(path)?;
        Ok(())
    }

    #[test]
    fn cache_tracks_writes_and_rotation_and_limits_the_visible_history() -> anyhow::Result<()> {
        let path = std::env::temp_dir().join(format!("slop-diag-{}.log", std::process::id()));
        let mut cache = Diagnostics::default();
        fs::write(&path, "10:00:00 [WARN] TSTATUS_TIMEOUT\n".repeat(20))?;
        let report = cache.read(&path);
        assert_eq!((report.usb_errors, report.events.len()), (20, 12));
        assert_eq!(cache.read(&path).usb_errors, 20);
        fs::write(&path, "10:01:00 [INFO] Starting GoXLR Daemon v1\n")?;
        assert_eq!(cache.read(&path).usb_errors, 0);
        fs::remove_file(&path)?;
        assert!(!cache.read(&path).log_available);
        Ok(())
    }
}
