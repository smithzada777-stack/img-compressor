import { useState, useRef } from 'react'
import JSZip from 'jszip'
import './App.css'

function App() {
  const [files, setFiles] = useState([])
  const [isProcessing, setIsProcessing] = useState(false)
  const [dragActive, setDragActive] = useState(false)
  const [targetSize, setTargetSize] = useState(null) // null, 300000, 500000, 1000000

  const fileInputRef = useRef(null)

  // Helper to format bytes
  const formatBytes = (bytes, decimals = 2) => {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const dm = decimals < 0 ? 0 : decimals;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(dm)) + ' ' + sizes[i];
  }

  const handleDrag = (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (!targetSize) {
      alert("Por favor, selecione uma meta de tamanho primeiro!");
      return;
    }
    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      await handleFiles(e.dataTransfer.files);
    }
  };

  const handleFiles = async (fileList) => {
    if (!targetSize) {
      alert("Por favor, selecione uma meta de tamanho primeiro!");
      return;
    }

    // Convert FileList to Array
    const newFiles = Array.from(fileList).filter(file => file.type.startsWith('image/'));

    // Check limit considering existing files
    if (files.length + newFiles.length > 10) {
      alert("Máximo de 10 arquivos permitidos por vez.");
      return;
    }

    // Initialize these files in state
    const filesToProcess = newFiles.map(file => ({
      id: Math.random().toString(36).substr(2, 9),
      originalFile: file,
      status: 'pending', // pending, processing, done, error
      compressedBlob: null,
      compressedUrl: null,
      originalSize: file.size,
      compressedSize: 0,
      savings: 0,
      finalQuality: 0,
    }));

    setFiles(prev => [...prev, ...filesToProcess]);

    // Trigger processing
    processQueue(filesToProcess);
  }

  const processQueue = async (queue) => {
    setIsProcessing(true);

    for (let i = 0; i < queue.length; i++) {
      const item = queue[i];

      setFiles(prev => prev.map(f => f.id === item.id ? { ...f, status: 'processing' } : f));

      try {
        // Pass the targetSize to the compressor
        const result = await compressImage(item.originalFile, targetSize);

        setFiles(prev => prev.map(f => {
          if (f.id === item.id) {
            return {
              ...f,
              status: 'done',
              compressedBlob: result.blob,
              compressedUrl: URL.createObjectURL(result.blob),
              compressedSize: result.blob.size,
              savings: ((item.originalSize - result.blob.size) / item.originalSize) * 100,
              finalQuality: result.quality
            }
          }
          return f;
        }));
      } catch (error) {
        console.error("Erro ao comprimir", item.originalFile.name, error);
        setFiles(prev => prev.map(f => f.id === item.id ? { ...f, status: 'error' } : f));
      }
    }

    setIsProcessing(false);
  }

  // Iterative compression function
  const compressImage = async (file, maxBytes) => {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.src = URL.createObjectURL(file);

      img.onload = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0);

        let minQ = 0.1;
        let maxQ = 0.95;
        let quality = 0.9;
        let attempts = 0;
        let bestBlob = null;

        // Simple heuristic loop to find best quality under maxBytes
        // We will try max 5 times to avoid infinite loops and being too slow

        const tryCompress = (q) => {
          return new Promise(r => canvas.toBlob(b => r(b), 'image/webp', q));
        };

        // First attempt at decent quality
        let blob = await tryCompress(quality);

        // If it's already smaller, great! But if it's WAY smaller, maybe we could have used better quality?
        // Since user wants "tamanho exato ja" (limit), we prioritize keeping under the limit.
        // But if we start with 0.9 and it fits, that's the best we can do.

        if (blob.size > maxBytes) {
          // It's too big, we need to reduce quality aggressively
          while (blob.size > maxBytes && quality > 0.1 && attempts < 8) {
            quality -= 0.1; // Reduce by 10% each step
            blob = await tryCompress(quality);
            attempts++;
          }
        }

        // Final sanity check - if even at 0.1 it is too big, we return it anyway but user will see size.
        // Or we could resize dimensions, but user didn't ask for resize yet, just compression.

        if (blob) {
          resolve({ blob, quality });
        } else {
          reject(new Error("Falha na compressão"));
        }
      };

      img.onerror = reject;
    });
  };

  const downloadFile = (fileItem) => {
    if (!fileItem.compressedUrl) return;
    const link = document.createElement('a');
    link.href = fileItem.compressedUrl;
    const originalName = fileItem.originalFile.name.replace(/\.[^/.]+$/, "");
    link.download = `${originalName}_otimizado.webp`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  const downloadAll = async () => {
    const zip = new JSZip();
    const completedFiles = files.filter(f => f.status === 'done');
    if (completedFiles.length === 0) return;

    completedFiles.forEach(f => {
      const originalName = f.originalFile.name.replace(/\.[^/.]+$/, "");
      zip.file(`${originalName}_otimizado.webp`, f.compressedBlob);
    });

    const content = await zip.generateAsync({ type: "blob" });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(content);
    link.download = "imagens_otimizadas.zip";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  // Calculate totals
  const totalOriginal = files.reduce((acc, curr) => acc + curr.originalSize, 0);
  const totalCompressed = files.reduce((acc, curr) => acc + (curr.compressedSize || 0), 0);
  const finishedFiles = files.filter(f => f.status === 'done');
  const totalOriginalFinished = finishedFiles.reduce((acc, curr) => acc + curr.originalSize, 0);
  const totalSavedBytes = totalOriginalFinished - totalCompressed;
  const totalSavedPercent = totalOriginalFinished > 0 ? (totalSavedBytes / totalOriginalFinished) * 100 : 0;

  const pendingCount = files.filter(f => f.status === 'pending' || f.status === 'processing').length;
  const finishedCount = finishedFiles.length;
  const totalCount = files.length;

  return (
    <div className="container">
      <div className="header">
        <h1>Compressor WebP Inteligente</h1>
        <p>Configuração atual: {targetSize ? <span style={{ color: '#00bf63', fontWeight: 'bold' }}>{targetSize === 1000000 ? 'Máx 1MB' : targetSize === 500000 ? 'Média 500KB' : 'Alta Performance 300KB'}</span> : 'Selecione uma meta abaixo'}</p>
      </div>

      {!targetSize && (
        <div className="mode-selector">
          <h3>Qual o tamanho alvo por imagem?</h3>
          <div className="mode-buttons">
            <button className="mode-btn" onClick={() => setTargetSize(300000)}>
              <span className="mode-title">Alta Performance</span>
              <span className="mode-desc">~300KB (Ideal para Web)</span>
            </button>
            <button className="mode-btn" onClick={() => setTargetSize(500000)}>
              <span className="mode-title">Equilibrado</span>
              <span className="mode-desc">~500KB (Boa Qualidade)</span>
            </button>
            <button className="mode-btn" onClick={() => setTargetSize(1000000)}>
              <span className="mode-title">Qualidade Máxima</span>
              <span className="mode-desc">Até 1MB (Limite Seguro)</span>
            </button>
          </div>
        </div>
      )}

      {targetSize && (
        <>
          <div className="progress-info">
            {pendingCount > 0 ? (
              <p>Processando imagens: Faltam <b>{pendingCount}</b> de <b>{totalCount}</b></p>
            ) : totalCount > 0 ? (
              <p style={{ color: '#00bf63' }}>Todas as {totalCount} imagens foram processadas!</p>
            ) : null}
          </div>

          <div
            className="upload-section"
            onDragEnter={handleDrag}
            onDragLeave={handleDrag}
            onDragOver={handleDrag}
            onDrop={handleDrop}
            style={{ borderColor: dragActive ? 'var(--accent-color)' : '#444' }}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept="image/*"
              className="file-input"
              onChange={(e) => handleFiles(e.target.files)}
            />
            <button className="upload-btn" onClick={() => fileInputRef.current.click()}>
              Adicionar Imagens (Máx 10)
            </button>
            <p style={{ marginTop: 20, color: '#666' }}>
              Meta configurada: <b>{targetSize / 1000}KB</b><br />
              <span style={{ fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => { setFiles([]); setTargetSize(null); }}>Alterar Meta</span>
            </p>
          </div>
        </>
      )}

      {files.length > 0 && (
        <>
          <div className="stats-grid">
            <div className="stat-card original">
              <span className="stat-label">Peso Original</span>
              <div className="stat-value">{formatBytes(totalOriginal)}</div>
              <span className="stat-sub">Antes da compressão</span>
            </div>

            <div className="stat-arrow">➜</div>

            <div className="stat-card final">
              <span className="stat-label">Peso Final</span>
              <div className="stat-value">{formatBytes(totalCompressed)}</div>
              <span className="stat-sub">Pronto para o site</span>
            </div>

            <div className="stat-card saved">
              <span className="stat-label">Você Economizou</span>
              <div className="stat-value">
                {formatBytes(totalSavedBytes)}
              </div>
              <div className="stat-badge">
                -{totalSavedPercent.toFixed(1)}%OFF
              </div>
            </div>
          </div>

          <div className="file-list">
            {files.map((file, index) => (
              <div key={file.id} className={`file-item ${file.status}`}>
                <div className="file-index">#{index + 1}</div>
                <img
                  src={URL.createObjectURL(file.originalFile)}
                  alt="preview"
                  className="preview-img"
                />

                <div className="file-info">
                  <h4>{file.originalFile.name}</h4>
                  <span className="file-meta">
                    {file.status === 'done' ? (
                      <span style={{ color: '#00bf63' }}>Concluído (Q: {Math.round(file.finalQuality * 100)}%)</span>
                    ) : file.status === 'processing' ? (
                      <span style={{ color: '#e50914' }}>Processando...</span>
                    ) : (
                      'Fila de espera'
                    )}
                  </span>
                </div>

                <div className="size-info">
                  <div className="badge badge-original">{formatBytes(file.originalSize)}</div>
                </div>

                <div className="size-info">
                  {file.status === 'done' && (
                    <div className={`badge badge-new ${file.compressedSize > targetSize ? 'warning' : ''}`}>
                      {formatBytes(file.compressedSize)}
                    </div>
                  )}
                </div>

                <div className="actions">
                  {file.status === 'done' && (
                    <button className="action-btn" onClick={() => downloadFile(file)}>
                      <span>Baixar</span>
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>

          {finishedFiles.length > 0 && (
            <div className="finish-area">
              <button className="reset-btn" onClick={() => { setFiles([]); setTargetSize(null) }}>
                Começar Novo Lote
              </button>
              <button className="action-btn download-all" onClick={downloadAll}>
                Baixar Pack Completo (.ZIP)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  )
}

export default App
