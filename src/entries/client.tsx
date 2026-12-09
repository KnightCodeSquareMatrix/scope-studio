import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/globals.css";
import requirementsData from "../data/requirements.json";
import { ScopeStudioApp } from "../components/ScopeStudioApp";
import { loadRemoteDoc, saveRemoteDoc } from "../lib/remoteStorage";
import { downloadClientXlsx } from "../lib/xlsx";
import type { ScopeDocument } from "../types/scope";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ScopeStudioApp
        initialDoc={requirementsData as ScopeDocument}
        storageKey="scope_studio_client_v5"
        onExportXlsx={downloadClientXlsx}
        loadRemoteState={async () => {
          const res = await loadRemoteDoc();
          if (!res) return null;
          return { doc: res.doc, updatedAt: res.updatedAt, docRevision: res.revision };
        }}
        saveRemoteState={async ({ doc, docRevision }) => {
          const res = await saveRemoteDoc(doc, docRevision);
          return { updatedAt: res.updatedAt, docRevision: res.revision, doc: res.doc };
        }}
      />
    </StrictMode>,
  );
}
