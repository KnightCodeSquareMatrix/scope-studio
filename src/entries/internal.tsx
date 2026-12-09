import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../styles/globals.css";
import requirementsData from "../data/requirements.json";
import { ScopeStudioApp } from "../components/ScopeStudioApp";
import { createInternalPlugin } from "../internal/InternalPlugin";
import { loadRemoteInternalMeta, saveRemoteInternalMeta } from "../internal/internalRemote";
import { initialInternalOverlay } from "../internal/internalXlsxPlugin";
import { loadRemoteDoc, saveRemoteDoc } from "../lib/remoteStorage";
import type { ScopeDocument } from "../types/scope";

const rootEl = document.getElementById("root");
if (rootEl) {
  createRoot(rootEl).render(
    <StrictMode>
      <ScopeStudioApp
        initialDoc={requirementsData as ScopeDocument}
        storageKey="scope_studio_internal_v5"
        initialOverlay={initialInternalOverlay}
        buildInternalPlugin={createInternalPlugin}
        loadRemoteState={async () => {
          const [docRes, metaRes] = await Promise.all([loadRemoteDoc(), loadRemoteInternalMeta()]);
          if (!docRes) return null;
          if (!metaRes) {
            throw new Error("内部评估接口不可用，已中止加载以防混用本地旧评估");
          }
          return {
            doc: docRes.doc,
            internalMap: metaRes.internalMap,
            updatedAt: docRes.updatedAt,
            docRevision: docRes.revision,
            metaRevision: metaRes.revision,
          };
        }}
        saveRemoteState={async ({
          doc,
          internalMap,
          docDirty,
          metaDirty,
          docRevision,
          metaRevision,
          onDocSaved,
        }) => {
          let nextDocRev = docRevision;
          let nextMetaRev = metaRevision;
          let updatedAt: string | undefined;
          let savedDoc = doc;

          if (docDirty || !metaDirty) {
            const docRes = await saveRemoteDoc(doc, docRevision);
            nextDocRev = docRes.revision;
            updatedAt = docRes.updatedAt;
            savedDoc = docRes.doc;
            onDocSaved?.(docRes.revision, docRes.updatedAt, docRes.doc);
          }

          if (metaDirty) {
            try {
              const metaRes = await saveRemoteInternalMeta(internalMap, metaRevision);
              nextMetaRev = metaRes.revision;
              updatedAt = metaRes.updatedAt;
            } catch (error) {
              const reason = error instanceof Error ? error.message : "内部评估写入失败";
              if (docDirty) {
                throw new Error(`业务范围已保存，但内部评估保存失败（请刷新同步或重试）：${reason}`);
              }
              throw error;
            }
          }

          return {
            updatedAt,
            docRevision: nextDocRev,
            metaRevision: nextMetaRev,
            doc: savedDoc,
          };
        }}
      />
    </StrictMode>,
  );
}
