import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1';

const LAYER_ORDER = [
  'static_analysis',
  'history_analysis',
  'duplication_analysis',
  'architecture_analysis',
  'decision_analysis',
];

function layerLabel(layer) {
  return layer
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

async function fetchApi(path) {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    credentials: 'include',
  });
  const payload = await response.json();

  if (!response.ok) {
    throw new Error(payload?.error?.message || 'Request failed');
  }

  return payload.data;
}

function App() {
  const [runs, setRuns] = useState([]);
  const [snapshot, setSnapshot] = useState(null);
  const [selectedRunId, setSelectedRunId] = useState('latest');
  const [selectedFilePath, setSelectedFilePath] = useState(null);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadInitial();
  }, []);

  useEffect(() => {
    if (!snapshot?.files?.length) {
      setSelectedFilePath(null);
      return;
    }

    const selectedStillExists = snapshot.files.some(
      (file) => file.file_path === selectedFilePath,
    );
    if (!selectedStillExists) {
      setSelectedFilePath(snapshot.files[0].file_path);
    }
  }, [snapshot, selectedFilePath]);

  async function loadInitial() {
    setLoading(true);
    setError(null);
    try {
      const [runsData, snapshotData] = await Promise.all([
        fetchApi('/scan-visualization/runs'),
        fetchApi('/scan-visualization/runs/latest'),
      ]);
      setRuns(runsData.runs || []);
      setSnapshot(snapshotData.snapshot);
      setSelectedRunId(snapshotData.snapshot?.scan_id || 'latest');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  async function loadRun(scanId) {
    setLoading(true);
    setError(null);
    setSelectedRunId(scanId);
    try {
      const data = await fetchApi(
        scanId === 'latest'
          ? '/scan-visualization/runs/latest'
          : `/scan-visualization/runs/${scanId}`,
      );
      setSnapshot(data.snapshot);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  const files = snapshot?.files || [];
  const filteredFiles = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    if (!normalizedQuery) {
      return files;
    }
    return files.filter((file) =>
      file.file_path.toLowerCase().includes(normalizedQuery),
    );
  }, [files, query]);

  const selectedFile = files.find(
    (file) => file.file_path === selectedFilePath,
  );
  const layerCount = new Set((snapshot?.records || []).map((record) => record.layer)).size;

  return (
    <main className="app-shell">
      <header className="topbar">
        <div>
          <p className="eyebrow">RefactorIQ developer tool</p>
          <h1>Scan Visualization</h1>
        </div>

        <div className="run-controls">
          <label htmlFor="run-select">Scan run</label>
          <select
            id="run-select"
            value={selectedRunId}
            onChange={(event) => loadRun(event.target.value)}
          >
            <option value="latest">Latest</option>
            {runs.map((run) => (
              <option key={run.scan_id} value={run.scan_id}>
                {run.scan_id.slice(0, 8)} - {new Date(run.captured_at).toLocaleString()}
              </option>
            ))}
          </select>
          <button type="button" onClick={loadInitial}>
            Refresh
          </button>
        </div>
      </header>

      {error ? <div className="banner error">{error}</div> : null}
      {loading ? <div className="banner">Loading scan data...</div> : null}

      <section className="stats-grid" aria-label="Scan summary">
        <Stat label="Files" value={files.length} />
        <Stat label="Vectors" value={snapshot?.records?.length || 0} />
        <Stat label="Layers" value={layerCount} />
        <Stat
          label="Circular groups"
          value={snapshot?.circular_dependencies?.length || 0}
        />
      </section>

      <section className="workspace">
        <aside className="file-pane">
          <div className="pane-heading">
            <h2>Files</h2>
            <span>{filteredFiles.length}</span>
          </div>
          <input
            className="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Filter files"
          />
          <div className="file-list">
            {filteredFiles.map((file) => (
              <button
                type="button"
                className={
                  file.file_path === selectedFilePath
                    ? 'file-row selected'
                    : 'file-row'
                }
                key={file.file_path}
                onClick={() => setSelectedFilePath(file.file_path)}
              >
                <span>{file.file_path}</span>
                <small>{file.layers.length} layers</small>
              </button>
            ))}
            {!filteredFiles.length ? (
              <div className="empty-state">No files match this filter.</div>
            ) : null}
          </div>
        </aside>

        <section className="detail-pane">
          {selectedFile ? (
            <FileDetails file={selectedFile} />
          ) : (
            <div className="empty-state">No file selected.</div>
          )}
        </section>
      </section>

      <section className="lower-grid">
        <CodebaseLayers layers={snapshot?.codebase_layers || []} />
        <CircularDependencies
          dependencies={snapshot?.circular_dependencies || []}
        />
      </section>
    </main>
  );
}

function Stat({ label, value }) {
  return (
    <div className="stat">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function FileDetails({ file }) {
  const orderedLayers = [...file.layers].sort(compareLayers);
  return (
    <>
      <div className="detail-heading">
        <p className="eyebrow">Selected file</p>
        <h2>{file.file_path}</h2>
      </div>
      <div className="layer-stack">
        {orderedLayers.map((layer) => (
          <LayerPanel key={layer.id} layer={layer} />
        ))}
      </div>
    </>
  );
}

function CodebaseLayers({ layers }) {
  return (
    <section className="section-block">
      <div className="section-heading">
        <h2>Codebase Layers</h2>
        <span>{layers.length}</span>
      </div>
      {layers.length ? (
        <div className="layer-stack compact">
          {[...layers].sort(compareLayers).map((layer) => (
            <LayerPanel key={layer.id} layer={layer} />
          ))}
        </div>
      ) : (
        <div className="empty-state">No codebase-level vectors yet.</div>
      )}
    </section>
  );
}

function CircularDependencies({ dependencies }) {
  return (
    <section className="section-block">
      <div className="section-heading">
        <h2>Circular Metadata</h2>
        <span>{dependencies.length}</span>
      </div>
      {dependencies.length ? (
        <div className="dependency-list">
          {dependencies.map((dependency, index) => (
            <article className="dependency" key={`${dependency.layer}-${index}`}>
              <div>
                <strong>{layerLabel(dependency.layer)}</strong>
                <span>{dependency.nodes.length} nodes</span>
              </div>
              <pre>{JSON.stringify(dependency, null, 2)}</pre>
            </article>
          ))}
        </div>
      ) : (
        <div className="empty-state">No circular dependency metadata found.</div>
      )}
    </section>
  );
}

function LayerPanel({ layer }) {
  const metricEntries = Object.entries(layer.metrics || {});
  const hasMetadata = Object.keys(layer.metadata || {}).length > 0;

  return (
    <article className="layer-panel">
      <div className="layer-header">
        <div>
          <h3>{layerLabel(layer.layer)}</h3>
          <p>{metricEntries.length} metrics</p>
        </div>
        {layer.errors?.length ? (
          <span className="error-pill">{layer.errors.length} errors</span>
        ) : (
          <span className="ok-pill">ok</span>
        )}
      </div>

      {metricEntries.length ? (
        <dl className="metrics-grid">
          {metricEntries.map(([key, value]) => (
            <div key={key}>
              <dt>{key}</dt>
              <dd>{formatMetricValue(value)}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="empty-state small">No metrics reported.</div>
      )}

      {layer.errors?.length ? (
        <div className="error-list">
          {layer.errors.map((error, index) => (
            <p key={`${error}-${index}`}>{error}</p>
          ))}
        </div>
      ) : null}

      {hasMetadata ? (
        <details className="metadata">
          <summary>Metadata</summary>
          <pre>{JSON.stringify(layer.metadata, null, 2)}</pre>
        </details>
      ) : null}
    </article>
  );
}

function compareLayers(a, b) {
  const aIndex = LAYER_ORDER.indexOf(a.layer);
  const bIndex = LAYER_ORDER.indexOf(b.layer);
  return (aIndex === -1 ? 99 : aIndex) - (bIndex === -1 ? 99 : bIndex);
}

function formatMetricValue(value) {
  if (typeof value === 'number') {
    return Number.isInteger(value) ? value : value.toFixed(3);
  }
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'boolean') {
    return value ? 'true' : 'false';
  }
  if (typeof value === 'object') {
    return JSON.stringify(value);
  }
  return String(value);
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
