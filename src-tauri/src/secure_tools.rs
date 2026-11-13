//! Explicitly bounded local tools. This module is deliberately not exposed to
//! model providers: every operation is initiated by the frontend and requires
//! an explicit user decision.

use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs,
    io::Read,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    sync::Mutex,
    thread::JoinHandle,
    time::{Duration, Instant},
};
use tauri::State;

pub const MAX_FILE_BYTES: u64 = 512 * 1024;
pub const MAX_OUTPUT_BYTES: usize = 64 * 1024;
pub const MAX_COMMAND_ARGS: usize = 16;
pub const MAX_COMMAND_RUNTIME: Duration = Duration::from_secs(10);
const FORBIDDEN_SHELLS: &[&str] = &[
    "ash",
    "bash",
    "cmd",
    "command",
    "csh",
    "fish",
    "ksh",
    "powershell",
    "pwsh",
    "sh",
    "zsh",
];

#[derive(Debug, Clone, Default, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum CommandMode {
    #[default]
    Disabled,
    Allowlist,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct LocalToolsConfig {
    pub file_access_enabled: bool,
    pub command_mode: CommandMode,
    pub allowed_commands: Vec<String>,
}

impl Default for LocalToolsConfig {
    fn default() -> Self {
        Self {
            file_access_enabled: true,
            command_mode: CommandMode::Disabled,
            allowed_commands: Vec::new(),
        }
    }
}

#[derive(Debug, Default)]
pub struct LocalToolsState {
    config: Mutex<LocalToolsConfig>,
    selected_files: Mutex<HashSet<PathBuf>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CommandRequest {
    pub program: String,
    pub args: Vec<String>,
    /// This must only be set by a user-confirmation UI, never by model output.
    pub confirmed: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct CommandResult {
    pub stdout: String,
    pub stderr: String,
    pub truncated: bool,
}

fn validate_program(program: &str) -> Result<(), String> {
    if program.is_empty()
        || program.len() > 64
        || program.contains('/')
        || program.contains('\\')
        || program.contains('\0')
        || program.chars().any(|c| c.is_whitespace())
    {
        return Err("Command must be a basename without paths, whitespace, or shell syntax".into());
    }
    if FORBIDDEN_SHELLS.contains(&program) {
        return Err("Shell interpreters cannot be enabled as local tools".into());
    }
    Ok(())
}

fn validate_request(request: &CommandRequest, config: &LocalToolsConfig) -> Result<(), String> {
    if !request.confirmed {
        return Err("Command execution requires explicit confirmation in the UI".into());
    }
    if config.command_mode == CommandMode::Disabled {
        return Err("Local command execution is disabled".into());
    }
    validate_program(&request.program)?;
    if request.args.len() > MAX_COMMAND_ARGS {
        return Err(format!(
            "Commands are limited to {MAX_COMMAND_ARGS} arguments"
        ));
    }
    if request
        .args
        .iter()
        .any(|arg| arg.len() > 4096 || arg.contains('\0'))
    {
        return Err("Command arguments are invalid or too long".into());
    }
    if !config
        .allowed_commands
        .iter()
        .any(|allowed| allowed == &request.program)
    {
        return Err(format!(
            "Command '{}' is not on the allowlist",
            request.program
        ));
    }
    Ok(())
}

fn bounded_text(bytes: &[u8]) -> (String, bool) {
    let truncated = bytes.len() > MAX_OUTPUT_BYTES;
    let end = bytes.len().min(MAX_OUTPUT_BYTES);
    (
        String::from_utf8_lossy(&bytes[..end]).into_owned(),
        truncated,
    )
}

fn capture_output<R: Read + Send + 'static>(mut reader: R) -> JoinHandle<(Vec<u8>, bool)> {
    std::thread::spawn(move || {
        let mut captured = Vec::with_capacity(MAX_OUTPUT_BYTES.min(8192));
        let mut buffer = [0_u8; 8192];
        let mut truncated = false;
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(read) => {
                    if captured.len() < MAX_OUTPUT_BYTES {
                        let remaining = MAX_OUTPUT_BYTES - captured.len();
                        let keep = read.min(remaining);
                        captured.extend_from_slice(&buffer[..keep]);
                        if keep < read {
                            truncated = true;
                        }
                    } else {
                        truncated = true;
                    }
                }
                Err(_) => {
                    truncated = true;
                    break;
                }
            }
        }
        (captured, truncated)
    })
}

fn path_is_selected(selected: &HashSet<PathBuf>, requested: &Path) -> bool {
    selected.contains(requested)
}

#[tauri::command]
pub fn get_local_tools_config(state: State<'_, LocalToolsState>) -> LocalToolsConfig {
    state
        .config
        .lock()
        .expect("local tools mutex poisoned")
        .clone()
}

#[tauri::command]
pub fn set_local_tools_config(
    state: State<'_, LocalToolsState>,
    config: LocalToolsConfig,
) -> Result<(), String> {
    if config.allowed_commands.len() > 32 {
        return Err("The command allowlist is limited to 32 entries".into());
    }
    for command in &config.allowed_commands {
        validate_program(command)?;
    }
    *state
        .config
        .lock()
        .map_err(|_| "Local tools state unavailable")? = config;
    Ok(())
}

/// Authorizes exactly one canonical file selected by the user. It does not
/// authorize its parent directory or any other file.
#[tauri::command]
pub fn authorize_local_file(
    state: State<'_, LocalToolsState>,
    path: String,
) -> Result<String, String> {
    if !state
        .config
        .lock()
        .map_err(|_| "Local tools state unavailable")?
        .file_access_enabled
    {
        return Err("Local file access is disabled".into());
    }
    let canonical = fs::canonicalize(Path::new(&path))
        .map_err(|_| "The selected file does not exist or is inaccessible".to_string())?;
    let metadata = fs::metadata(&canonical).map_err(|_| "Could not inspect selected file")?;
    if !metadata.is_file() {
        return Err("Only regular files can be selected".into());
    }
    if metadata.len() > MAX_FILE_BYTES {
        return Err("Selected file exceeds the 512 KiB limit".into());
    }
    state
        .selected_files
        .lock()
        .map_err(|_| "Local tools state unavailable")?
        .insert(canonical.clone());
    Ok(canonical.to_string_lossy().into_owned())
}

#[tauri::command]
pub fn revoke_local_file(state: State<'_, LocalToolsState>, path: String) -> Result<(), String> {
    let canonical = fs::canonicalize(Path::new(&path)).map_err(|_| "File not found".to_string())?;
    state
        .selected_files
        .lock()
        .map_err(|_| "Local tools state unavailable")?
        .remove(&canonical);
    Ok(())
}

#[tauri::command]
pub fn read_local_file(state: State<'_, LocalToolsState>, path: String) -> Result<String, String> {
    if !state
        .config
        .lock()
        .map_err(|_| "Local tools state unavailable")?
        .file_access_enabled
    {
        return Err("Local file access is disabled".into());
    }
    let canonical = fs::canonicalize(Path::new(&path)).map_err(|_| "File not found".to_string())?;
    let selected = state
        .selected_files
        .lock()
        .map_err(|_| "Local tools state unavailable")?;
    if !path_is_selected(&selected, &canonical) {
        return Err("File was not explicitly selected by the user".into());
    }
    let metadata = fs::metadata(&canonical).map_err(|_| "Could not inspect file")?;
    if metadata.len() > MAX_FILE_BYTES {
        return Err("File exceeds the 512 KiB limit".into());
    }
    let bytes = fs::read(&canonical).map_err(|_| "Could not read selected file".to_string())?;
    if bytes.contains(&0) {
        return Err("Binary files are not supported".into());
    }
    String::from_utf8(bytes).map_err(|_| "Selected file is not valid UTF-8".into())
}

#[tauri::command]
pub fn execute_local_command(
    request: CommandRequest,
    state: State<'_, LocalToolsState>,
) -> Result<CommandResult, String> {
    let config = state
        .config
        .lock()
        .map_err(|_| "Local tools state unavailable")?
        .clone();
    validate_request(&request, &config)?;

    // Command is invoked directly: no shell, interpolation, or PATH expansion
    // based on model text beyond the OS's normal executable lookup.
    let mut child = Command::new(&request.program)
        .args(&request.args)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|error| format!("Could not start command: {error}"))?;
    let stdout_reader = child
        .stdout
        .take()
        .ok_or_else(|| "Could not capture command stdout".to_string())?;
    let stderr_reader = child
        .stderr
        .take()
        .ok_or_else(|| "Could not capture command stderr".to_string())?;
    let stdout_thread = capture_output(stdout_reader);
    let stderr_thread = capture_output(stderr_reader);
    let started = Instant::now();
    loop {
        if child
            .try_wait()
            .map_err(|error| format!("Could not inspect command: {error}"))?
            .is_some()
        {
            child
                .wait()
                .map_err(|error| format!("Could not collect command status: {error}"))?;
            let (stdout_bytes, out_truncated) = stdout_thread
                .join()
                .map_err(|_| "Could not collect command stdout".to_string())?;
            let (stderr_bytes, err_truncated) = stderr_thread
                .join()
                .map_err(|_| "Could not collect command stderr".to_string())?;
            let (stdout, _) = bounded_text(&stdout_bytes);
            let (stderr, _) = bounded_text(&stderr_bytes);
            return Ok(CommandResult {
                stdout,
                stderr,
                truncated: out_truncated || err_truncated,
            });
        }
        if started.elapsed() >= MAX_COMMAND_RUNTIME {
            let _ = child.kill();
            let _ = child.wait();
            let _ = stdout_thread.join();
            let _ = stderr_thread.join();
            return Err("Command timed out after 10 seconds".into());
        }
        std::thread::sleep(Duration::from_millis(25));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn config() -> LocalToolsConfig {
        LocalToolsConfig {
            file_access_enabled: true,
            command_mode: CommandMode::Allowlist,
            allowed_commands: vec!["printf".into()],
        }
    }

    #[test]
    fn rejects_shell_paths_and_unallowlisted_commands() {
        let mut request = CommandRequest {
            program: "sh".into(),
            args: vec!["-c".into(), "echo unsafe".into()],
            confirmed: true,
        };
        assert!(validate_request(&request, &config()).is_err());
        request.program = "printf".into();
        request.confirmed = false;
        assert!(validate_request(&request, &config()).is_err());
        request.confirmed = true;
        request.program = "../printf".into();
        assert!(validate_request(&request, &config()).is_err());
        request.program = "sh".into();
        assert!(
            validate_request(
                &request,
                &LocalToolsConfig {
                    allowed_commands: vec!["sh".into()],
                    ..config()
                }
            )
            .is_err()
        );
    }

    #[test]
    fn disabled_mode_always_rejects_even_confirmed_commands() {
        let request = CommandRequest {
            program: "printf".into(),
            args: vec![],
            confirmed: true,
        };
        assert!(validate_request(&request, &LocalToolsConfig::default()).is_err());
    }

    #[test]
    fn output_is_bounded() {
        let (_, truncated) = bounded_text(&vec![b'x'; MAX_OUTPUT_BYTES + 1]);
        assert!(truncated);
    }

    #[test]
    fn file_selection_is_exact_and_does_not_authorize_parent_or_sibling() {
        let selected = HashSet::from([PathBuf::from("/tmp/project/notes.txt")]);
        assert!(path_is_selected(
            &selected,
            Path::new("/tmp/project/notes.txt")
        ));
        assert!(!path_is_selected(&selected, Path::new("/tmp/project")));
        assert!(!path_is_selected(
            &selected,
            Path::new("/tmp/project/other.txt")
        ));
    }
}
