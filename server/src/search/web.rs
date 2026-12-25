//! What the routes answered by the search, blocks, notes and documents modules share: the
//! workspace database and Python's error answers.
//!
//! The front (crate::front) has already applied the page and secret checks; a route here reads
//! its request and answers a JSON value or a `Failure` the front sends as `{"error"}`.

use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use rusqlite::{Connection, OpenFlags};

pub use crate::modules::Failure;
use crate::target::{parse_target, Target};

pub fn fail(status: u16, message: impl Into<String>) -> Failure {
    Failure { status, message: message.into() }
}

pub fn internal() -> Failure {
    fail(500, "Local operation failed; inspect CLI diagnostics")
}

/// Python's answer to a `sqlite3.OperationalError` (busy, locked, unreadable, an SQL error) and to anything else.
pub fn database(error: &rusqlite::Error) -> Failure {
    use rusqlite::ErrorCode::*;
    match error {
        rusqlite::Error::SqliteFailure(failure, _) if matches!(failure.code,
            Unknown | PermissionDenied | OperationAborted | DatabaseBusy | DatabaseLocked | ReadOnly
            | OperationInterrupted | SystemIoFailure | DiskFull | CannotOpen | FileLockingProtocolFailed | SchemaChanged) =>
            fail(503, "Local workspace is busy or unavailable; try again"),
        rusqlite::Error::SqlInputError { .. } => fail(503, "Local workspace is busy or unavailable; try again"),
        _ => internal(),
    }
}

impl From<super::docs::Failure> for Failure {
    fn from(failure: super::docs::Failure) -> Self {
        match failure {
            super::docs::Failure::Database(error) => database(&error),
            super::docs::Failure::Data(reason) => {
                eprintln!("rika-server search: {reason}");
                internal()
            }
        }
    }
}

/// The workspace database, opened as `kitty.db.connect` opens it and kept open between answers
/// (opening one parses the whole schema). Writers take SQLite's lock (`BEGIN IMMEDIATE`), which
/// the worker's writers wait for with the same 5 s busy timeout.
pub struct Database {
    path: PathBuf,
    connection: Mutex<Option<Connection>>,
}

static DATABASE: OnceLock<Database> = OnceLock::new();

/// The one database of this front (the worker's, which the front migrated).
pub fn workspace(path: &Path) -> &'static Database {
    DATABASE.get_or_init(|| Database { path: path.to_owned(), connection: Mutex::new(None) })
}

impl Database {
    /// Run `body` on the connection; a connection that failed is dropped and reopened next time.
    pub fn with<T>(&self, body: impl FnOnce(&Connection) -> Result<T, Failure>) -> Result<T, Failure> {
        let mut held = self.connection.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        if held.is_none() {
            *held = Some(open(&self.path).map_err(|error| database(&error))?);
        }
        let conn = held.as_ref().expect("opened above");
        let outcome = body(conn);
        if !conn.is_autocommit() {
            // A body that failed inside its own transaction never leaves it open.
            let _ = conn.execute_batch("ROLLBACK");
        }
        outcome
    }
}

pub fn open(path: &Path) -> rusqlite::Result<Connection> {
    let conn = Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_WRITE | OpenFlags::SQLITE_OPEN_NO_MUTEX)?;
    conn.busy_timeout(Duration::from_millis(5000))?;
    conn.execute_batch("PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL;")?;
    Ok(conn)
}

/// The query the worker would have seen (a spent link ticket removed).
pub fn query_of(forward_target: &str) -> Result<Target, Failure> {
    parse_target(forward_target).map_err(|invalid| fail(invalid.0, invalid.1))
}
