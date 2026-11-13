import { Suspense, lazy } from "react";
import "highlight.js/styles/github-dark.css";
import "./App.css";
import { useAppController } from "./hooks/useAppController";
import { Sidebar } from "./components/Sidebar";
import { Topbar } from "./components/Topbar";
const SettingsView = lazy(() =>
  import("./components/SettingsView").then((m) => ({ default: m.SettingsView })),
);
import { ChatView } from "./components/ChatView";

function App() {
  const c = useAppController();
  return (
    <main className="app-shell">
      <Sidebar c={c} />
      <section className="workspace">
        <Topbar c={c} />
        {c.view === "settings" ? (
          <Suspense fallback={null}>
            <SettingsView c={c} />
          </Suspense>
        ) : (
          <ChatView c={c} />
        )}
      </section>
    </main>
  );
}

export default App;
