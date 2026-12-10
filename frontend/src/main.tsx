import React from "react";
import ReactDOM from "react-dom/client";
import { MeshProvider } from "@meshsdk/react";
import "./index.css";
import App from "./App";
import { StoreProvider } from "./lib/store";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <MeshProvider>
      <StoreProvider>
        <App />
      </StoreProvider>
    </MeshProvider>
  </React.StrictMode>,
);
