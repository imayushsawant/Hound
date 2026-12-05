import { QuickAdd } from "./QuickAdd";
import { Workspace } from "./components/Workspace";

export function App() {
  if (window.location.hash === "#quick-add") {
    return <QuickAdd />;
  }
  return <Workspace />;
}

export default App;
