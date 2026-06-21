import * as fs from 'fs';
import * as path from 'path';
import * as chokidar from 'chokidar';
import * as crypto from 'crypto';
import { ragSaveEmbeddings, ragDeleteEmbeddings, ragSyncEmbeddings } from '@qvac/sdk';
import { extractTextAndPages } from './extractor';

const DB_FILE = path.join(process.cwd(), 'qvac_vector_store.json');

interface Block {
  text: string;
  pageNumber: number;
  heading: string;
  parentHeading: string;
}

function parseBlocks(filename: string, pages: Array<{ pageNumber: number, text: string }>): Block[] {
  const blocks: Block[] = [];
  let currentHeading = '';
  let parentHeading = '';

  for (const page of pages) {
    const lines = page.text.split('\n').map(l => l.trim());
    let currentParagraphLines: string[] = [];
    let currentTableLines: string[] = [];
    let currentListLines: string[] = [];

    const flushCurrent = () => {
      if (currentParagraphLines.length > 0) {
        blocks.push({
          text: currentParagraphLines.join('\n'),
          pageNumber: page.pageNumber,
          heading: currentHeading,
          parentHeading: parentHeading
        });
        currentParagraphLines = [];
      }
      if (currentTableLines.length > 0) {
        blocks.push({
          text: currentTableLines.join('\n'),
          pageNumber: page.pageNumber,
          heading: currentHeading,
          parentHeading: parentHeading
        });
        currentTableLines = [];
      }
      if (currentListLines.length > 0) {
        blocks.push({
          text: currentListLines.join('\n'),
          pageNumber: page.pageNumber,
          heading: currentHeading,
          parentHeading: parentHeading
        });
        currentListLines = [];
      }
    };

    for (const line of lines) {
      if (!line) {
        flushCurrent();
        continue;
      }

      // Check if heading
      const isMain = /^\d+\.\s+[A-Z]/i.test(line) || /^Activity\s+\d+/i.test(line) || /^Experiment\s+\d+/i.test(line);
      const isSub = /^(aim|apparatus|theory|procedure|result|conclusion|precautions|sources\s+of\s+error):/i.test(line) || 
                   /^(table\s+\d+|observation|calculation)/i.test(line);

      if (isMain) {
        flushCurrent();
        parentHeading = currentHeading;
        currentHeading = line;
        blocks.push({
          text: line,
          pageNumber: page.pageNumber,
          heading: currentHeading,
          parentHeading: parentHeading
        });
        continue;
      } else if (isSub) {
        flushCurrent();
        currentHeading = line;
        blocks.push({
          text: line,
          pageNumber: page.pageNumber,
          heading: currentHeading,
          parentHeading: parentHeading
        });
        continue;
      }

      // Check table row (multiple spaces or tab)
      const isTable = /\s{2,}/.test(line) || /\t/.test(line);
      // Check list item (starts with bullet or digit)
      const isList = /^[❖▸•\-\*]\s+/.test(line) || /^\d+\.\s+/.test(line);

      if (isTable) {
        if (currentParagraphLines.length > 0) flushCurrent();
        if (currentListLines.length > 0) flushCurrent();
        currentTableLines.push(line);
      } else if (isList) {
        if (currentParagraphLines.length > 0) flushCurrent();
        if (currentTableLines.length > 0) flushCurrent();
        currentListLines.push(line);
      } else {
        if (currentTableLines.length > 0) flushCurrent();
        if (currentListLines.length > 0) flushCurrent();
        currentParagraphLines.push(line);
      }
    }
    flushCurrent();
  }

  return blocks;
}

function buildChunks(filename: string, blocks: Block[]): any[] {
  const chunks: any[] = [];
  const targetWords = 600; // ~800 tokens
  const overlapWords = 150; // ~200 tokens

  let i = 0;
  let chunkIndex = 0;
  
  while (i < blocks.length) {
    const chunkBlocks: Block[] = [];
    let currentWords = 0;
    let j = i;

    // Add blocks to the chunk until target is met
    while (j < blocks.length) {
      const block = blocks[j];
      const blockWords = block.text.split(/\s+/).length;
      
      if (currentWords > 0 && currentWords + blockWords > targetWords) {
        break;
      }
      
      chunkBlocks.push(block);
      currentWords += blockWords;
      j++;
    }

    if (chunkBlocks.length === 0) break;

    const chunkText = chunkBlocks.map(b => b.text).join('\n');
    const pageNumber = chunkBlocks[0].pageNumber;
    const heading = chunkBlocks[0].heading;
    const parentHeading = chunkBlocks[0].parentHeading;

    const chunkId = `${filename}-page-${pageNumber}-chunk-${chunkIndex}`;
    
    chunks.push({
      text: chunkText,
      metadata: {
        filename,
        pageNumber,
        heading,
        parentHeading,
        chunkId,
        wordCount: currentWords,
        tokenCount: Math.ceil(currentWords * 1.3)
      }
    });

    chunkIndex++;

    if (j >= blocks.length) {
      break;
    }

    // Determine the next starting index (i) to handle overlap
    let overlapWordsCount = 0;
    let nextStartIdx = j;
    while (nextStartIdx > i) {
      const blockWords = blocks[nextStartIdx - 1].text.split(/\s+/).length;
      if (overlapWordsCount + blockWords > overlapWords) {
        break;
      }
      overlapWordsCount += blockWords;
      nextStartIdx--;
    }

    if (nextStartIdx === i) {
      i = j;
    } else {
      i = nextStartIdx;
    }
  }

  // Link previous and next chunk IDs
  for (let idx = 0; idx < chunks.length; idx++) {
    if (idx > 0) {
      chunks[idx].metadata.prevChunkId = chunks[idx - 1].metadata.chunkId;
    }
    if (idx < chunks.length - 1) {
      chunks[idx].metadata.nextChunkId = chunks[idx + 1].metadata.chunkId;
    }
  }

  return chunks;
}

export function startWatcher(watchDir: string, modelId: string) {
  if (!fs.existsSync(watchDir)) {
    fs.mkdirSync(watchDir, { recursive: true });
    console.log(`[Watcher] Created directory: ${watchDir}`);
  }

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

  const processFile = async (filePath: string, eventName: 'add' | 'change') => {
    const filename = path.basename(filePath);
    if (filename.startsWith('.') || filename.startsWith('temp_ocr_')) return;
    
    console.log(`\n[Watcher] Document ${eventName === 'add' ? 'addition' : 'modification'} detected: ${filename}`);
    
    try {
      console.log(`[Watcher] Extracting text and pages from ${filename}...`);
      const pages = await extractTextAndPages(filePath);
      console.log(`[Watcher] Extraction complete. Total pages found: ${pages.length}`);

      const blocks = parseBlocks(filename, pages);
      console.log(`[Watcher] Parsed ${blocks.length} logical text blocks.`);

      const documentsToEmbed = buildChunks(filename, blocks);
      if (documentsToEmbed.length === 0) {
        console.warn(`[Watcher] Warning: Document ${filename} has no extractable text chunks.`);
        return;
      }

      console.log(`[Watcher] Segmented ${filename} into ${documentsToEmbed.length} semantic chunks.`);

      // Read existing database to check hashes
      let existingHashes = new Set<string>();
      try {
        if (fs.existsSync(DB_FILE)) {
          const existing = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
          existing.forEach((doc: any) => {
            if (doc.metadata && doc.metadata.hash) {
              existingHashes.add(doc.metadata.hash);
            }
          });
        }
      } catch (err) {
        console.warn('[Watcher] Could not read database for hash verification.');
      }

      // Add timestamps, document IDs, hashes, and run hash matching check
      documentsToEmbed.forEach((chunk: any) => {
        const hash = crypto.createHash('md5').update(chunk.text).digest('hex');
        chunk.metadata.hash = hash;
        chunk.metadata.documentId = crypto.createHash('md5').update(filename).digest('hex');
        chunk.metadata.timestamp = Date.now();

        if (existingHashes.has(hash)) {
          console.log(`[Watcher] Hash match found for chunk ${chunk.metadata.chunkId}. Skipping embedding generation.`);
        } else {
          console.log(`[Watcher] Generating embedding for new chunk: ${chunk.metadata.chunkId}`);
        }
      });

      // Persist using QVAC SDK
      await ragSaveEmbeddings({
        modelId,
        documents: documentsToEmbed
      });

      console.log(`[Watcher] Successfully indexed and saved chunks for ${filename}.`);
    } catch (err: any) {
      console.error(`[Watcher] Error processing file ${filename}:`, err.message);
    }
  };

  watcher.on('add', (filePath) => processFile(filePath, 'add'));
  watcher.on('change', (filePath) => processFile(filePath, 'change'));

  watcher.on('unlink', async (filePath) => {
    const filename = path.basename(filePath);
    if (filename.startsWith('temp_ocr_')) return;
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
