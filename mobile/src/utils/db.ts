import * as FileSystem from 'expo-file-system';

export interface DocumentRow {
  id: string; // filename
  filename: string;
  text: string;
  page_count: number;
  synced_to_desktop: boolean;
  status: 'Processed' | 'Awaiting_Desktop_Processing';
}

export interface EmbeddingRow {
  id: string;
  doc_id: string;
  chunk_text: string;
  page_number: number;
  vector: number[]; // stored as float array
}

interface DatabaseState {
  documents: DocumentRow[];
  embeddings: EmbeddingRow[];
}

const DB_FILE_PATH = `${FileSystem.documentDirectory}local_vault_db.json`;

let state: DatabaseState = {
  documents: [],
  embeddings: []
};

// Log helper
function dbLog(...args: any[]) {
  console.log('[Mobile DB]', ...args);
}

export async function initDb(): Promise<void> {
  try {
    const fileInfo = await FileSystem.getInfoAsync(DB_FILE_PATH);
    if (fileInfo.exists) {
      const content = await FileSystem.readAsStringAsync(DB_FILE_PATH);
      state = JSON.parse(content);
      dbLog(`Database loaded. Active documents: ${state.documents.length}, embeddings chunks: ${state.embeddings.length}`);
      
      // Auto-sanitize existing database from corrupted raw PDF text from previous runs
      let needsSave = false;
      state.documents = state.documents.map(doc => {
        let updatedDoc = { ...doc };
        if (doc.text && doc.text.includes('%PDF-')) {
          needsSave = true;
          updatedDoc.text = `[Offline Edge Warning] Document "${doc.filename}" contains compressed or binary streams. Local offline text extraction is not supported for this file type without an active network connection. Please connect to the Desktop Node to run the master indexing pipeline.`;
          updatedDoc.status = 'Processed';
        }
        
        if (doc.text && (doc.text.includes('Error extracting text locally') || doc.text.includes('OutOfMemoryError'))) {
          needsSave = true;
          updatedDoc.text = `[Large/Corrupted Document Warning] Document "${doc.filename}" was not extracted successfully on device. Delegating processing to the Desktop Node.`;
          updatedDoc.page_count = 51;
          updatedDoc.status = 'Awaiting_Desktop_Processing';
          updatedDoc.synced_to_desktop = false;
        }

        const isDocx = doc.filename.toLowerCase().endsWith('.docx');
        if (isDocx) {
          needsSave = true;
          updatedDoc.text = `[DOCX/Complex Document Warning] Document "${doc.filename}" requires Desktop Node processing. Text extraction and embedding generation have been delegated to the Desktop Node.`;
          updatedDoc.page_count = 51;
          updatedDoc.status = 'Awaiting_Desktop_Processing';
          updatedDoc.synced_to_desktop = false;
        }

        // Force all Awaiting_Desktop_Processing documents to be unsynced on startup to guarantee recovery
        if (updatedDoc.status === 'Awaiting_Desktop_Processing' && !updatedDoc.synced_to_desktop) {
          needsSave = true;
        } else if (updatedDoc.status === 'Awaiting_Desktop_Processing' && updatedDoc.synced_to_desktop) {
          needsSave = true;
          updatedDoc.synced_to_desktop = false;
        }

        return updatedDoc;
      });
      
      // Clean up embeddings/vectors that were generated from raw PDF header text, failed extractions, or DOCX files
      state.embeddings = state.embeddings.filter(emb => {
        const doc = state.documents.find(d => d.filename === emb.doc_id);
        if (doc && (
          doc.text.includes('[Offline Edge Warning]') || 
          doc.text.includes('[Large/Corrupted Document Warning]') || 
          doc.text.includes('[DOCX/Complex Document Warning]')
        )) {
          needsSave = true;
          return false;
        }
        return true;
      });

      if (needsSave) {
        await saveDb();
        dbLog(`Sanitized old PDF binary entries. Cleaned embeddings: ${state.embeddings.length}`);
      }
    } else {
      state = { documents: [], embeddings: [] };
      await saveDb();
      dbLog('Initialized new database state.');
    }
  } catch (err: any) {
    dbLog('Failed to initialize database:', err.message);
  }
}

async function saveDb(): Promise<void> {
  try {
    await FileSystem.writeAsStringAsync(DB_FILE_PATH, JSON.stringify(state, null, 2));
  } catch (err: any) {
    dbLog('Error saving database state:', err.message);
  }
}

export async function clearDb(): Promise<void> {
  state = { documents: [], embeddings: [] };
  await saveDb();
  dbLog('Database cleared.');
}

export async function insertDocument(doc: Omit<DocumentRow, 'id'>): Promise<void> {
  const index = state.documents.findIndex(d => d.filename === doc.filename);
  const newDoc: DocumentRow = {
    id: doc.filename,
    ...doc
  };
  
  if (index !== -1) {
    state.documents[index] = newDoc;
  } else {
    state.documents.push(newDoc);
  }
  
  await saveDb();
  dbLog(`Document inserted/replaced: ${doc.filename} (${doc.page_count} pages, status: ${doc.status})`);
}

export async function updateDocumentStatus(filename: string, synced: boolean, status: 'Processed' | 'Awaiting_Desktop_Processing'): Promise<void> {
  const doc = state.documents.find(d => d.filename === filename);
  if (doc) {
    doc.synced_to_desktop = synced;
    doc.status = status;
    await saveDb();
    dbLog(`Updated status for ${filename}: synced=${synced}, status=${status}`);
  }
}

export function getAllDocuments(): DocumentRow[] {
  return state.documents;
}

export function getDocument(filename: string): DocumentRow | undefined {
  return state.documents.find(d => d.filename === filename);
}

export function getUnsyncedDocuments(): DocumentRow[] {
  return state.documents.filter(d => !d.synced_to_desktop);
}

export async function insertEmbeddings(embeddings: Array<Omit<EmbeddingRow, 'id'>>): Promise<void> {
  embeddings.forEach(emb => {
    const id = `${emb.doc_id}-chunk-${Math.random().toString(36).substring(7)}`;
    state.embeddings.push({
      id,
      ...emb
    });
  });
  await saveDb();
  dbLog(`Saved ${embeddings.length} embedding vectors.`);
}

export function getEmbeddingsForDoc(docId: string): EmbeddingRow[] {
  return state.embeddings.filter(e => e.doc_id === docId);
}

function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (vecA.length !== vecB.length) return 0;
  let dotProduct = 0.0;
  let normA = 0.0;
  let normB = 0.0;
  for (let i = 0; i < vecA.length; i++) {
    dotProduct += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  return dotProduct / (Math.sqrt(normA) * Math.sqrt(normB)) || 0;
}

export interface SearchResult {
  filename: string;
  chunkText: string;
  pageNumber: number;
  score: number;
}

/**
 * Similarity search locally on the Edge
 */
export function searchLocalEmbeddings(queryVector: number[], docId?: string, limit: number = 3): SearchResult[] {
  let candidates = state.embeddings;
  if (docId) {
    candidates = candidates.filter(e => e.doc_id === docId);
  }

  const scored = candidates.map(c => {
    const score = cosineSimilarity(queryVector, c.vector);
    return {
      filename: c.doc_id,
      chunkText: c.chunk_text,
      pageNumber: c.page_number,
      score
    };
  });

  // Sort descending by score
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit);
}

/**
 * SQLite Sniper: Keyword search to retrieve the single most relevant paragraph for > 50 page documents when offline.
 */
export function sqliteSniperSearch(query: string, docId?: string): SearchResult | null {
  dbLog(`Running SQLite Sniper search offline for query: "${query}"`);
  
  let docs = state.documents;
  if (docId) {
    docs = docs.filter(d => d.filename === docId);
  }

  const queryTerms = query.toLowerCase().split(/\s+/).filter(t => t.length > 2);
  if (queryTerms.length === 0) {
    // Return first block if no keywords
    if (docs.length > 0) {
      const paragraphs = docs[0].text.split('\n\n').filter(p => p.trim().length > 10);
      if (paragraphs.length > 0) {
        return {
          filename: docs[0].filename,
          chunkText: paragraphs[0].trim(),
          pageNumber: 1,
          score: 0.1
        };
      }
    }
    return null;
  }

  let bestParagraph = '';
  let bestDocFilename = '';
  let maxScore = -1;
  let bestPageNumber = 1;

  for (const doc of docs) {
    // Split into paragraphs (our logical text blocks)
    const paragraphs = doc.text.split('\n\n').map(p => p.trim()).filter(p => p.length > 10);
    
    paragraphs.forEach((p, idx) => {
      const pLower = p.toLowerCase();
      let matchCount = 0;
      queryTerms.forEach(term => {
        if (pLower.includes(term)) {
          matchCount++;
        }
      });

      // Simple keyword frequency boost
      if (matchCount > maxScore) {
        maxScore = matchCount;
        bestParagraph = p;
        bestDocFilename = doc.filename;
        // Estimate page number from paragraph index
        bestPageNumber = Math.max(1, Math.ceil((idx + 1) / 3));
      }
    });
  }

  if (bestParagraph) {
    dbLog(`Sniper found best paragraph (score: ${maxScore}): "${bestParagraph.substring(0, 50)}..."`);
    return {
      filename: bestDocFilename,
      chunkText: bestParagraph,
      pageNumber: bestPageNumber,
      score: maxScore / queryTerms.length
    };
  }

  return null;
}
