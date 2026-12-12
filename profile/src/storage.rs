use anyhow::Result;
use std::fs::File;
use std::path::Path;
use tempfile::NamedTempFile;

pub(crate) fn replace(path: &Path, write: impl FnOnce(&File) -> Result<()>) -> Result<()> {
    let dir = path.parent().unwrap_or_else(|| Path::new("."));
    let pending = NamedTempFile::new_in(dir)?;
    write(pending.as_file())?;
    pending.as_file().sync_all()?;
    pending.persist(path)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{fs, io::Write};

    #[test]
    fn interrupted_save_preserves_the_original_and_unrelated_files() -> Result<()> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("Studio.goxlr");
        let other = path.with_extension("tmp");
        fs::write(&path, "original")?;
        fs::write(&other, "other")?;
        assert!(
            replace(&path, |mut out| {
                out.write_all(b"partial")?;
                anyhow::bail!("disk full")
            })
            .is_err()
        );
        assert_eq!(fs::read(&path)?, b"original");
        replace(&path, |mut out| Ok(out.write_all(b"complete")?))?;
        assert_eq!(fs::read(&path)?, b"complete");
        assert_eq!(fs::read(other)?, b"other");
        assert_eq!(fs::read_dir(directory.path())?.count(), 2);
        Ok(())
    }
}
