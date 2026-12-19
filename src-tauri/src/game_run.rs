//! Lifecycle of one game run: who owns the process slot, how a run ended, and
//! what has to be cleaned up. `launcher.rs` wires this to Tauri, presence,
//! hotswap, telemetry and Discord.

use std::future::Future;
use std::io::BufRead;
use std::time::Duration;

/// Limit for each best-effort step (Discord, user id) right after the spawn.
pub const STARTUP_LIMIT: Duration = Duration::from_secs(10);

pub trait GameChild {
    /// `Ok(None)` = running; `Ok(Some(code))` = exited, with no code when a
    /// signal killed it.
    fn poll_exit(&mut self) -> std::io::Result<Option<Option<i32>>>;
}

impl GameChild for std::process::Child {
    fn poll_exit(&mut self) -> std::io::Result<Option<Option<i32>>> {
        Ok(self.try_wait()?.map(|status| status.code()))
    }
}

/// The game in the process slot, tagged with the launch generation that
/// started it so a monitor never acts on a newer launch's game.
pub struct RunningGame<C = std::process::Child> {
    pub run: u64,
    pub child: C,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RunEnd {
    Exited(Option<i32>),
    /// Stop emptied the slot (and a newer launch may have refilled it).
    StoppedByPlayer,
}

/// `None` while `run` is still running. Empties the slot when its own game has
/// exited; a slot owned by another run is left alone.
pub fn poll_run<C: GameChild>(slot: &mut Option<RunningGame<C>>, run: u64) -> Option<RunEnd> {
    let game = match slot {
        Some(game) if game.run == run => game,
        _ => return Some(RunEnd::StoppedByPlayer),
    };
    let code = match game.child.poll_exit() {
        Ok(None) => return None,
        Ok(Some(code)) => code,
        Err(_) => None,
    };
    *slot = None;
    Some(RunEnd::Exited(code))
}

#[derive(Debug, PartialEq, Eq)]
pub struct CleanupPlan {
    /// Stop is not a crash, so it never locks hotswap.
    pub update_crash_lock: bool,
    /// `kill_game` already emitted `game-stopped` and cleared the playing id.
    pub emit_stopped: bool,
}

impl RunEnd {
    pub fn cleanup(self) -> CleanupPlan {
        let exited = matches!(self, RunEnd::Exited(_));
        CleanupPlan { update_crash_lock: exited, emit_stopped: exited }
    }

    /// Level and text of the closing line in the launch log.
    pub fn log_line(self) -> (&'static str, String) {
        match self {
            RunEnd::StoppedByPlayer => ("INFO", "Minecraft was stopped by the player".to_string()),
            RunEnd::Exited(Some(0)) => ("INFO", "Minecraft closed normally (exit code 0)".to_string()),
            RunEnd::Exited(Some(code)) => (
                "ERROR",
                format!("Minecraft closed with exit code {code}. Look above and in crash-reports/ for the cause."),
            ),
            RunEnd::Exited(None) => ("WARN", "Minecraft was stopped".to_string()),
        }
    }
}

/// True when no launch or game owns the launcher, so state shared between runs
/// (Discord status, hotswap sessions) may be reset.
pub fn may_reset_shared(playing: Option<&str>) -> bool {
    playing.is_none()
}

/// Calls `on_line` for each line until EOF or a read error. Invalid UTF-8 is
/// replaced, so one bad byte can't stop the pipe from being read.
pub fn drain_lines(mut reader: impl BufRead, mut on_line: impl FnMut(&str)) {
    let mut buf = Vec::new();
    while matches!(reader.read_until(b'\n', &mut buf), Ok(n) if n > 0) {
        let line = buf.strip_suffix(b"\n").unwrap_or(&buf);
        let line = line.strip_suffix(b"\r").unwrap_or(line);
        on_line(&String::from_utf8_lossy(line));
        buf.clear();
    }
}

/// Runs `work` on a blocking thread and waits at most `limit` for it. Discord's
/// IPC blocks without yielding, so a plain `timeout` around it never fires.
pub async fn run_blocking_bounded(limit: Duration, work: impl FnOnce() + Send + 'static) {
    let _ = tokio::time::timeout(limit, tokio::task::spawn_blocking(work)).await;
}

/// Runs both best-effort steps at once, each limited to `limit`.
/// `queue_launch` always runs once the user-id step ends or times out.
pub async fn run_startup(
    limit: Duration,
    discord: impl FnOnce() + Send + 'static,
    user_id: impl Future<Output = ()>,
    queue_launch: impl FnOnce(),
) {
    let launch_event = async {
        let _ = tokio::time::timeout(limit, user_id).await;
        queue_launch();
    };
    tokio::join!(run_blocking_bounded(limit, discord), launch_event);
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Fake(std::io::Result<Option<Option<i32>>>);
    impl GameChild for Fake {
        fn poll_exit(&mut self) -> std::io::Result<Option<Option<i32>>> {
            match &self.0 {
                Ok(v) => Ok(*v),
                Err(_) => Err(std::io::Error::other("gone")),
            }
        }
    }
    fn slot(run: u64, child: Fake) -> Option<RunningGame<Fake>> {
        Some(RunningGame { run, child })
    }

    #[test]
    fn own_running_game_keeps_its_slot() {
        let mut s = slot(1, Fake(Ok(None)));
        assert_eq!(poll_run(&mut s, 1), None);
        assert!(s.is_some());
    }

    #[test]
    fn own_exit_empties_the_slot() {
        let mut s = slot(1, Fake(Ok(Some(Some(3)))));
        assert_eq!(poll_run(&mut s, 1), Some(RunEnd::Exited(Some(3))));
        assert!(s.is_none());
        let mut broken = slot(1, Fake(Err(std::io::Error::other("gone"))));
        assert_eq!(poll_run(&mut broken, 1), Some(RunEnd::Exited(None)));
        assert!(broken.is_none());
    }

    #[test]
    fn empty_or_newer_slot_means_the_player_stopped_this_run() {
        let mut empty: Option<RunningGame<Fake>> = None;
        assert_eq!(poll_run(&mut empty, 1), Some(RunEnd::StoppedByPlayer));
        let mut newer = slot(2, Fake(Ok(Some(Some(0)))));
        assert_eq!(poll_run(&mut newer, 1), Some(RunEnd::StoppedByPlayer));
        assert!(newer.is_some(), "a newer game must not be reaped");
    }

    #[test]
    fn cleanup_depends_on_how_the_run_ended() {
        assert_eq!(RunEnd::Exited(Some(1)).cleanup(), CleanupPlan { update_crash_lock: true, emit_stopped: true });
        assert_eq!(RunEnd::StoppedByPlayer.cleanup(), CleanupPlan { update_crash_lock: false, emit_stopped: false });
        assert_eq!(RunEnd::StoppedByPlayer.log_line(), ("INFO", "Minecraft was stopped by the player".to_string()));
        assert_eq!(RunEnd::Exited(Some(0)).log_line(), ("INFO", "Minecraft closed normally (exit code 0)".to_string()));
        assert_eq!(RunEnd::Exited(Some(1)).log_line().0, "ERROR");
        assert_eq!(RunEnd::Exited(None).log_line(), ("WARN", "Minecraft was stopped".to_string()));
    }

    #[test]
    fn shared_state_is_kept_for_a_newer_launch() {
        assert!(may_reset_shared(None));
        assert!(!may_reset_shared(Some("pack")));
    }

    #[test]
    fn draining_survives_invalid_utf8() {
        let mut lines = Vec::new();
        drain_lines(&b"one\r\n\xff\xfe\nlast"[..], |l| lines.push(l.to_string()));
        assert_eq!(lines, ["one", "\u{fffd}\u{fffd}", "last"]);
    }

    #[tokio::test]
    async fn hung_startup_steps_are_bounded_and_still_queue_the_launch() {
        let queued = std::cell::Cell::new(false);
        let work = run_startup(
            std::time::Duration::from_millis(20),
            || {},
            std::future::pending(),
            || queued.set(true),
        );
        tokio::time::timeout(std::time::Duration::from_secs(5), work).await.expect("bounded");
        assert!(queued.get());
    }

    #[tokio::test]
    async fn a_blocking_discord_call_neither_delays_the_launch_event_nor_the_end() {
        let started = std::time::Instant::now();
        let queued_after = std::cell::Cell::new(None);
        run_startup(
            std::time::Duration::from_millis(20),
            || std::thread::sleep(std::time::Duration::from_millis(600)),
            std::future::ready(()),
            || queued_after.set(Some(started.elapsed())),
        )
        .await;
        let limit = std::time::Duration::from_millis(400);
        assert!(queued_after.get().expect("queued") < limit);
        assert!(started.elapsed() < limit);
    }
}
