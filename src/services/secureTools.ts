import { invoke } from "@tauri-apps/api/core";
import { open } from "@tauri-apps/plugin-dialog";

export type CommandMode = "disabled" | "allowlist";
export type LocalToolsConfig = {
  file_access_enabled: boolean;
  command_mode: CommandMode;
  allowed_commands: string[];
};
export type CommandResult = { stdout: string; stderr: string; truncated: boolean };

export const getLocalToolsConfig = () => invoke<LocalToolsConfig>("get_local_tools_config");
export const setLocalToolsConfig = (config: LocalToolsConfig) =>
  invoke<void>("set_local_tools_config", { config });
export const authorizeLocalFile = (path: string) =>
  invoke<string>("authorize_local_file", { path });
export const revokeLocalFile = (path: string) => invoke<void>("revoke_local_file", { path });
export const readLocalFile = (path: string) => invoke<string>("read_local_file", { path });
export const executeLocalCommand = (program: string, args: string[], confirmed: boolean) =>
  invoke<CommandResult>("execute_local_command", {
    request: { program, args, confirmed },
  });

export async function chooseAndAuthorizeFile(): Promise<string | null> {
  const selected = await open({ multiple: false, directory: false });
  if (!selected || Array.isArray(selected)) return null;
  return authorizeLocalFile(selected);
}
