//! Passive timings of logical USB requests, including any transport recovery.
use std::sync::Mutex;
use std::time::Duration;

#[derive(Default)]
struct Window {
    times: std::collections::VecDeque<Duration>,
    total: u64,
    failed: u64,
}

const LIMIT: usize = 256;
static WINDOW: std::sync::LazyLock<Mutex<Window>> = std::sync::LazyLock::new(Default::default);

impl Window {
    fn push(&mut self, time: Duration, failed: bool) {
        if self.times.len() == LIMIT {
            self.times.pop_front();
        }
        self.times.push_back(time);
        self.total += 1;
        self.failed += u64::from(failed);
    }
}

pub(crate) fn record(time: Duration, failed: bool) {
    if let Ok(mut window) = WINDOW.lock() {
        window.push(time, failed);
    }
}

#[derive(Default, Debug)]
pub struct Latency {
    pub total: u64,
    pub failed: u64,
    pub samples: usize,
    pub p95_ms: f64,
    pub max_ms: f64,
}

pub fn snapshot() -> Latency {
    let Ok(window) = WINDOW.lock() else {
        return Latency::default();
    };
    let (total, failed) = (window.total, window.failed);
    let times = window.times.iter().copied().collect();
    drop(window);
    summarize(total, failed, times)
}

fn summarize(total: u64, failed: u64, mut times: Vec<Duration>) -> Latency {
    if times.is_empty() {
        return Latency::default();
    }
    times.sort_unstable();
    let samples = times.len();
    Latency {
        total,
        failed,
        samples,
        p95_ms: times[(samples * 95).div_ceil(100) - 1].as_secs_f64() * 1000.0,
        max_ms: times[samples - 1].as_secs_f64() * 1000.0,
    }
}

#[test]
fn rolling_percentile_excludes_old_samples_but_keeps_failure_count() {
    let mut window = Window::default();
    window.push(Duration::from_secs(3), true);
    for ms in (1..=256).rev() {
        window.push(Duration::from_millis(ms), false);
    }
    let report = summarize(window.total, window.failed, window.times.into());
    assert_eq!((report.total, report.failed, report.samples), (257, 1, 256));
    assert_eq!(report.p95_ms.round(), 244.0);
    assert_eq!(report.max_ms.round(), 256.0);
}
