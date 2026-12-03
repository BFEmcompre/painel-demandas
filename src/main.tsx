  import { createRoot } from "react-dom/client";
  import App from "./app/App.tsx";
  import "./styles/index.css";
  // Skin "Clean" — carregada por último para sobrepor theme.css e index.css.
  import "./styles/clean.css";

  createRoot(document.getElementById("root")!).render(<App />);
