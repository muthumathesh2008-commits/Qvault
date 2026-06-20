import * as fs from 'fs';
import * as path from 'path';
import * as chokidar from 'chokidar';
import { ragSaveEmbeddings, ragDeleteEmbeddings, ragSyncEmbeddings } from '@qvac/sdk';
import { extractTextAndPages } from './extractor';

interface WordWithMeta {
  word: string;
  pageNumber: number;
}

export function startWatcher(watchDir: string, modelId: string) {
  // Ensure the watch directory exists
  if (!fs.existsSync(watchDir)) {
    fs.mkdirSync(watchDir, { recursive: true });
    console.log(`[Watcher] Created directory: ${watchDir}`);
  }

  // Reconcile vector store with physical files on start
  try {
    const files = fs.readdirSync(watchDir).filter(f => !f.startsWith('.'));
    ragSyncEmbeddings(files);
  } catch (err: any) {
    console.error(`[Watcher] Startup reconciliation failed:`, err.message);
  }

  console.log(`[Watcher] Initializing file watcher on directory: ${watchDir}...`);
  const watcher = chokidar.watch(watchDir, {
    persistent: true,
    ignoreInitial: false,
    awaitWriteFinish: {
      stabilityThreshold: 1000,
      pollInterval: 100
    }
  });

  watcher.on('add', async (filePath) => {
    const filename = path.basename(filePath);
    // Ignore hidden files or directories
    if (filename.startsWith('.')) return;
    
    console.log(`\n[Watcher] New document detected: ${filename}`);
    
    try {
      console.log(`[Watcher] Extracting text and pages from ${filename}...`);
      const pages = await extractTextAndPages(filePath);
      console.log(`[Watcher] Extraction complete. Total pages found: ${pages.length}`);

      // Group document text by lines to preserve layout (newlines) inside each chunk
      const documentsToEmbed = [];
      for (const page of pages) {
        const lines = page.text.split('\n')
          .map(line => line.trim())
          .filter(line => line.length > 0);

        if (lines.length === 0) continue;

        // Group every 6 lines together to form a chunk, with a 2-line overlap
        const chunkSize = 6;
        const overlap = 2;
        const step = chunkSize - overlap; // 4

        for (let i = 0; i < lines.length; i += step) {
          const chunkLines = lines.slice(i, i + chunkSize);
          if (chunkLines.length === 0) break;

          const chunkText = chunkLines.join('\n');
          const chunkId = `${filename}-page-${page.pageNumber}-chunk-${Math.floor(i / step)}`;

          documentsToEmbed.push({
            text: chunkText,
            metadata: {
              filename,
              pageNumber: page.pageNumber,
              chunkId
            }
          });

          if (i + chunkSize >= lines.length) {
            break;
          }
        }
      }

      if (documentsToEmbed.length === 0) {
        console.warn(`[Watcher] Warning: Document ${filename} has no extractable text chunks.`);
        return;
      }

      console.log(`[Watcher] Segmented ${filename} into ${documentsToEmbed.length} chunks.`);

      // Persist the output vectors using QVAC SDK
      await ragSaveEmbeddings({
        modelId,
        documents: documentsToEmbed
      });

      console.log(`[Watcher] Successfully embedded and saved chunks for ${filename}.`);
    } catch (err: any) {
      console.error(`[Watcher] Error processing file ${filename}:`, err.message);
    }
  });

  watcher.on('unlink', async (filePath) => {
    const filename = path.basename(filePath);
    console.log(`\n[Watcher] Document deletion detected: ${filename}`);
    try {
      await ragDeleteEmbeddings(filename);
    } catch (err: any) {
      console.error(`[Watcher] Error deleting embeddings for ${filename}:`, err.message);
    }
  });

  watcher.on('error', (error) => {
    console.error(`[Watcher] Watcher encountered an error:`, error.message);
  });

  return watcher;
}
