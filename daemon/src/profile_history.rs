use crate::files::library_file_path;
use anyhow::{Result, bail};
use chrono::Utc;
use std::fs;
use std::path::Path;
use tempfile::NamedTempFile;

// Only explicit profile saves create revisions. The last-known-good startup
// backup lives separately and must never be rotated here.
pub fn snapshot(library: &Path, backups: &Path, name: &str, extension: &str) -> Result<()> {
    let source = library_file_path(library, name, extension)?;
    if !source.try_exists()? {
        return Ok(());
    }
    fs::create_dir_all(backups.join("history"))?;
    let dir = history_dir(backups, name, extension)?;
    fs::create_dir_all(&dir)?;
    let revisions = revisions(&dir, extension)?;
    let data = fs::read(source)?;
    if let Some(last) = revisions.last()
        && fs::read(last)? == data
    {
        return Ok(());
    }
    let mut pending = NamedTempFile::new_in(&dir)?;
    std::io::Write::write_all(&mut pending, &data)?;
    pending.as_file().sync_all()?;
    let stamp = Utc::now().format("%Y%m%d%H%M%S%9f");
    pending.persist_noclobber(dir.join(format!("{stamp}.{extension}")))?;
    for old in revisions.iter().rev().skip(4) {
        fs::remove_file(old)?;
    }
    Ok(())
}

fn history_dir(backups: &Path, name: &str, extension: &str) -> Result<std::path::PathBuf> {
    let history = backups.join("history");
    if !history.canonicalize()?.starts_with(backups.canonicalize()?) {
        bail!("Invalid history directory");
    }
    let dir = library_file_path(&history, name, extension)?;
    Ok(dir)
}

fn revisions(dir: &Path, extension: &str) -> Result<Vec<std::path::PathBuf>> {
    let mut revisions: Vec<_> = fs::read_dir(dir)?
        .filter_map(Result::ok)
        .filter(|entry| entry.file_type().is_ok_and(|kind| kind.is_file()))
        .map(|entry| entry.path())
        .filter(|path| {
            path.extension().is_some_and(|ext| ext == extension)
                && path
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .is_some_and(|s| s.len() == 23 && s.bytes().all(|c| c.is_ascii_digit()))
        })
        .collect();
    revisions.sort();
    Ok(revisions)
}

pub fn recover_copy(
    library: &Path,
    backups: &Path,
    name: &str,
    copy: &str,
    microphone: bool,
) -> Result<()> {
    let extension = if microphone {
        "goxlrMicProfile"
    } else {
        "goxlr"
    };
    let target = library_file_path(library, copy, extension)?;
    if target.try_exists()? {
        bail!("Já existe um perfil com este nome. Escolhe outro nome.");
    }
    let missing = || anyhow::anyhow!("Ainda não há versões anteriores deste perfil.");
    if !backups.join("history").try_exists()? {
        return Err(missing());
    }
    let dir = history_dir(backups, name, extension)?;
    if !dir.try_exists()? {
        return Err(missing());
    }
    let latest = revisions(&dir, extension)?.pop().ok_or_else(missing)?;
    let bytes = fs::read(latest)?;
    let input = std::io::Cursor::new(&bytes);
    if microphone {
        crate::mic_profile::MicProfileAdapter::from_reader(copy.into(), input)?;
    } else {
        crate::profile::ProfileAdapter::from_reader(copy.into(), input)?;
    }
    let mut pending = NamedTempFile::new_in(library)?;
    std::io::Write::write_all(&mut pending, &bytes)?;
    pending.as_file().sync_all()?;
    pending.persist_noclobber(target)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn history_preserves_five_distinct_revisions_and_separates_microphones() -> Result<()> {
        let root = tempfile::tempdir()?;
        let dir = root.path();
        for ext in ["goxlr", "goxlrMicProfile"] {
            let path = dir.join(format!("Studio.{ext}"));
            for n in 0..7 {
                fs::write(&path, [n])?;
                snapshot(dir, dir, "Studio", ext)?;
                snapshot(dir, dir, "Studio", ext)?;
            }
            let mut versions = fs::read_dir(dir.join("history").join(format!("Studio.{ext}")))?
                .map(|entry| fs::read(entry?.path()))
                .collect::<std::io::Result<Vec<_>>>()?;
            versions.sort();
            assert_eq!(versions, [[2], [3], [4], [5], [6]]);
        }
        Ok(())
    }
}
