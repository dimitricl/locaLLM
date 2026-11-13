import { useEffect, useState } from "react";
import {
  chooseAndAuthorizeFile,
  executeLocalCommand,
  getLocalToolsConfig,
  readLocalFile,
  type LocalToolsConfig,
} from "../services/secureTools";

export function useLocalTools() {
  const [localTools, setLocalTools] = useState<LocalToolsConfig>({
    file_access_enabled: true,
    command_mode: "disabled",
    allowed_commands: [],
  });
  const [selectedFiles, setSelectedFiles] = useState<string[]>([]);
  const [toolCommand, setToolCommand] = useState("");
  const [toolOutput, setToolOutput] = useState("");
  const [toolError, setToolError] = useState("");

  useEffect(() => {
    void getLocalToolsConfig()
      .then(setLocalTools)
      .catch((error) => setToolError(String(error)));
  }, []);

  async function handleChooseLocalFile() {
    setToolError("");
    try {
      const path = await chooseAndAuthorizeFile();
      if (path)
        setSelectedFiles((current) => (current.includes(path) ? current : [...current, path]));
    } catch (error) {
      setToolError(String(error));
    }
  }

  async function handleReadLocalFile(path: string) {
    setToolError("");
    try {
      setToolOutput(await readLocalFile(path));
    } catch (error) {
      setToolError(String(error));
    }
  }

  async function handleRunLocalCommand() {
    const [program, ...args] = toolCommand.trim().split(/\s+/);
    if (!program) return;
    if (
      !window.confirm(
        `Autoriser l’exécution de « ${toolCommand} » ?\nCette commande ne vient pas automatiquement du modèle.`,
      )
    )
      return;
    setToolError("");
    setToolOutput("");
    try {
      const result = await executeLocalCommand(program, args, true);
      setToolOutput(
        `${result.stdout}${result.stderr ? `\n[stderr]\n${result.stderr}` : ""}${result.truncated ? "\n[sortie tronquée]" : ""}`,
      );
    } catch (error) {
      setToolError(String(error));
    }
  }

  return {
    localTools,
    setLocalTools,
    selectedFiles,
    setSelectedFiles,
    toolCommand,
    setToolCommand,
    toolOutput,
    setToolOutput,
    toolError,
    setToolError,
    handleChooseLocalFile,
    handleReadLocalFile,
    handleRunLocalCommand,
  };
}
