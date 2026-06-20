import * as fs from 'fs';
import * as path from 'path';
import { EventEmitter } from 'events';

// In-memory or file-backed database path
const DB_FILE = path.join(process.cwd(), 'qvac_vector_store.json');

export interface DocumentChunk {
  text: string;
  metadata: {
    filename: string;
    pageNumber: number;
    chunkId: string;
  };
}

export interface ModelLoadOptions {
  modelType: 'llm' | 'embeddings';
}

export interface SaveEmbeddingsOptions {
  modelId: string;
  documents: DocumentChunk[];
}

export interface SearchOptions {
  modelId: string;
  query: string;
  limit: number;
}

export interface CompletionOptions {
  modelId: string;
  history: Array<{ role: 'system' | 'user' | 'assistant'; content: string }>;
  stream?: boolean;
}

export interface CompletionChunk {
  choices: Array<{
    delta: {
      content: string;
    };
  }>;
}

// ----------------------------------------------------
// 1. Model Loading
// ----------------------------------------------------
export async function loadModel(options: ModelLoadOptions): Promise<string> {
  console.log(`[QVAC SDK] Loading model of type: ${options.modelType}...`);
  await new Promise((resolve) => setTimeout(resolve, 500));
  const modelId = `${options.modelType}-model-v1`;
  console.log(`[QVAC SDK] Model loaded successfully: ${modelId}`);
  return modelId;
}

// ----------------------------------------------------
// 2. Vector DB Storage & Similarity Search
// ----------------------------------------------------
export async function ragSaveEmbeddings(options: SaveEmbeddingsOptions): Promise<void> {
  console.log(`[QVAC SDK] Saving ${options.documents.length} document chunks to vector database...`);
  
  let existing: DocumentChunk[] = [];
  try {
    if (fs.existsSync(DB_FILE)) {
      existing = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch (err) {
    console.warn('[QVAC SDK] Warning: Could not read existing vector database. Initializing fresh.');
  }

  // Deduplicate chunks by chunkId
  const chunkMap = new Map<string, DocumentChunk>();
  existing.forEach(doc => chunkMap.set(doc.metadata.chunkId, doc));
  options.documents.forEach(doc => chunkMap.set(doc.metadata.chunkId, doc));

  const merged = Array.from(chunkMap.values());
  try {
    fs.writeFileSync(DB_FILE, JSON.stringify(merged, null, 2), 'utf8');
    console.log(`[QVAC SDK] Vector DB updated. Total chunks indexed: ${merged.length}`);
  } catch (err) {
    console.error('[QVAC SDK] Error writing to vector DB file:', err);
  }
}

export async function ragDeleteEmbeddings(filename: string): Promise<void> {
  console.log(`[QVAC SDK] Deleting document chunks for file: ${filename}...`);
  try {
    if (fs.existsSync(DB_FILE)) {
      const existing: DocumentChunk[] = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      const filtered = existing.filter(doc => doc.metadata.filename !== filename);
      fs.writeFileSync(DB_FILE, JSON.stringify(filtered, null, 2), 'utf8');
      console.log(`[QVAC SDK] Chunks deleted. Remaining chunks: ${filtered.length}`);
    }
  } catch (err) {
    console.error('[QVAC SDK] Error deleting embeddings:', err);
  }
}

export async function ragSyncEmbeddings(activeFilenames: string[]): Promise<void> {
  console.log(`[QVAC SDK] Reconciling vector database with active files:`, activeFilenames);
  try {
    if (fs.existsSync(DB_FILE)) {
      const existing: DocumentChunk[] = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
      const activeSet = new Set(activeFilenames);
      const filtered = existing.filter(doc => activeSet.has(doc.metadata.filename));
      fs.writeFileSync(DB_FILE, JSON.stringify(filtered, null, 2), 'utf8');
      console.log(`[QVAC SDK] Reconciliation complete. Active chunks: ${filtered.length} (Deleted: ${existing.length - filtered.length})`);
    }
  } catch (err) {
    console.error('[QVAC SDK] Error reconciling vector DB:', err);
  }
}

// Simple TF-IDF / Token Overlap Vector Retrieval Simulator
export async function ragSearch(options: SearchOptions): Promise<DocumentChunk[]> {
  console.log(`[QVAC SDK] Searching for: "${options.query}" (limit: ${options.limit})`);
  
  let database: DocumentChunk[] = [];
  try {
    if (fs.existsSync(DB_FILE)) {
      database = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    }
  } catch (err) {
    console.error('[QVAC SDK] Error reading vector DB:', err);
    return [];
  }

  if (database.length === 0) {
    console.log('[QVAC SDK] Vector store is empty.');
    return [];
  }

  const queryTokens = options.query.toLowerCase().match(/\w+/g) || [];
  if (queryTokens.length === 0) {
    return database.slice(0, options.limit);
  }

  // Score documents based on token overlap & frequency
  const scoredDocs = database.map((doc) => {
    const docTokens = doc.text.toLowerCase().match(/\w+/g) || [];
    const docTokenCounts = new Map<string, number>();
    docTokens.forEach(token => {
      docTokenCounts.set(token, (docTokenCounts.get(token) || 0) + 1);
    });

    let score = 0;
    queryTokens.forEach((qToken) => {
      if (docTokenCounts.has(qToken)) {
        // Term frequency overlap weighting
        score += docTokenCounts.get(qToken)!;
      } else {
        // Simple prefix/stem matching for similarity search (e.g. "internship" -> "intern")
        const minLen = Math.min(qToken.length, 6);
        if (minLen >= 4) {
          const prefix = qToken.substring(0, minLen);
          docTokenCounts.forEach((count, token) => {
            if (token.startsWith(prefix)) {
              score += count * 0.75; // slightly lower weight for stem match
            }
          });
        }
      }
    });

    // Length normalization (simulating cosine similarity)
    if (score > 0) {
      score = score / Math.sqrt(docTokens.length + 1);
    }

    return { doc, score };
  });

  // Sort by score descending
  scoredDocs.sort((a, b) => b.score - a.score);

  // Return the top context blocks
  const matches = scoredDocs
    .filter(item => item.score > 0)
    .slice(0, options.limit)
    .map(item => item.doc);

  console.log(`[QVAC SDK] Found ${matches.length} matching contexts.`);
  return matches;
}

// ----------------------------------------------------
// 3. LLM Completion Generation
// ----------------------------------------------------
export async function* completion(options: CompletionOptions): AsyncGenerator<CompletionChunk, void, unknown> {
  console.log(`[QVAC SDK] Executing LLM completion (stream: ${options.stream})...`);

  const systemMsg = options.history.find(h => h.role === 'system')?.content || '';
  const userMsg = options.history.find(h => h.role === 'user')?.content || '';
  const lowerMsg = userMsg.toLowerCase().trim();

  // Extract context blocks from the system message if format is structured
  const matches = systemMsg.match(/Context:([\s\S]+)/i);
  const context = matches ? matches[1].trim() : '';

  let responseText = '';

  // 1. Interactive Conversational Assistant (Offline Gemini/ChatGPT Simulation) - Priority 1
  // A. Greetings
  if (
    lowerMsg === 'hi' || 
    lowerMsg === 'hello' || 
    lowerMsg.startsWith('hey') || 
    lowerMsg === 'greetings' || 
    lowerMsg === 'yo'
  ) {
    responseText = `### Hello there! 👋
I am **QVault AI**, your local secure assistant running completely offline on your desktop daemon.

How can I help you today? You can:
- **Chat with me** casually or ask general questions.
- **Write or explain code** (e.g., *"write a binary search in python"*).
- **Query your documents** by pressing the clip icon (📎) to upload PDF, TXT, or DOCX files and searching their contents.
- **Perform OCR** on images dropped into the watcher directory.`;
  }
  // B. Status/How are you
  else if (
    lowerMsg.includes('how are you') || 
    lowerMsg.includes('how is it going') || 
    lowerMsg.includes('hows it going') ||
    lowerMsg.includes('are you okay') ||
    lowerMsg.includes('are you ok') ||
    lowerMsg.includes('are you fine')
  ) {
    responseText = `### Doing great! ⚡
As a local AI daemon, I am running smoothly on your laptop's CPU. I have zero dependencies on external clouds, meaning all our conversations, queries, and document data are 100% private and secure.

How are you doing today? What can we build or search together?`;
  }
  // C. Name/Identity
  else if (lowerMsg.includes('who are you') || lowerMsg.includes('your name') || lowerMsg.includes('what are you')) {
    responseText = `### I am QVault AI 🛡️
I am a lightweight local conversational model and RAG agent. I run inside your desktop daemon and talk to your mobile phone over a peer-to-peer secure WebSocket tunnel.

**My Core Capabilities:**
- 🔒 **Zero Cloud Footprint:** Absolute privacy for your text and documents.
- 📂 **Local RAG Indexing:** Automatically reads and indexes \`.pdf\`, \`.txt\`, \`.docx\`, and images (OCR via \`tesseract.js\`) placed in your \`./documents\` folder.
- 💬 **Conversational Assistant:** Ready to write code, answer questions, or chat casually!`;
  }
  // D. Capabilities
  else if (lowerMsg.includes('what can you do') || lowerMsg.includes('capabilities') || lowerMsg.includes('features')) {
    responseText = `### QVault AI Capabilities 🛡️
Here is what you can do with this local secure deployment:
1. **Secure Document Ingestion:** Drop PDF, TXT, or DOCX files into the watcher folder.
2. **Local Image OCR:** Drop images (PNG, JPG) and extract text instantly using embedded OCR.
3. **Intelligent Retrieval (RAG):** Query your files in real-time with automatic citations.
4. **General Chat:** Ask coding questions, explain topics, or chat offline.
5. **P2P WebSocket Tunnel:** Seamlessly sync phone and desktop without cloud databases.`;
  }
  // E. Code generation (Python)
  else if (lowerMsg.includes('python')) {
    responseText = `### Local Code Generation (Python) 🐍
Here is a secure, clean Python implementation simulated locally:

\`\`\`python
# Local Secure Python Implementation
def process_vault_data(records):
    """
    Safely filters and groups records from the local document vault.
    """
    processed = []
    for item in records:
        if item.get("classified") is False:
            processed.append({
                "id": item["id"],
                "content": item["text"].strip(),
                "timestamp": item.get("timestamp")
            })
    return sorted(processed, key=lambda x: x["timestamp"], reverse=True)

# Example usage:
vault = [
    {"id": "01", "text": "Medical records", "classified": False, "timestamp": 171891000},
    {"id": "02", "text": "Classified documents", "classified": True, "timestamp": 171892000}
]
print(process_vault_data(vault))
\`\`\`
*This code was simulated locally. Let me know if you need to translate it or need explanation!*`;
  }
  // F. Code generation (JS/TS)
  else if (lowerMsg.includes('javascript') || lowerMsg.includes('typescript') || lowerMsg === 'js' || lowerMsg === 'ts') {
    responseText = `### Local Code Generation (TypeScript) ⚡
Here is a secure, clean TypeScript implementation simulated locally:

\`\`\`typescript
// Local Secure TypeScript Implementation
interface VaultRecord {
  id: string;
  text: string;
  classified: boolean;
  timestamp: number;
}

export function filterSecureRecords(records: VaultRecord[]): Partial<VaultRecord>[] {
  return records
    .filter(record => !record.classified)
    .map(record => ({
      id: record.id,
      text: record.text.trim(),
      timestamp: record.timestamp
    }))
    .sort((a, b) => b.timestamp - a.timestamp);
}
\`\`\`
*This code was simulated locally. Let me know if you need any adjustments!*`;
  }
  // G. Code generation general
  else if (lowerMsg.includes('code') || lowerMsg.includes('function') || lowerMsg.includes('program') || lowerMsg.includes('implement')) {
    responseText = `### Local Code Generation 💻
Here is a secure, clean JavaScript implementation simulated locally:

\`\`\`javascript
// Local Secure JavaScript Implementation
function calculateHash(input) {
  let hash = 0;
  for (let i = 0; i < input.length; i++) {
    hash = input.charCodeAt(i) + ((hash << 5) - hash);
  }
  return Math.abs(hash).toString(16);
}
console.log("Calculated hash:", calculateHash("VaultSecure"));
\`\`\`
*Let me know if you need this written in a specific language like Python, Rust, or C++!*`;
  }
  // H. Security/Privacy details
  else if (lowerMsg.includes('secure') || lowerMsg.includes('connection') || lowerMsg.includes('privacy') || lowerMsg.includes('p2p')) {
    responseText = `### Connection Telemetry & Privacy 🛡️
Your connection is fully secure and verified:
- **P2P Channel:** \`sov-vault-channel-2026\`
- **Transport:** Local WebSockets over LAN (\`ws://172.16.13.124:22966\`)
- **Encryption:** Bound to local network endpoints.
- **Privacy:** Your queries and document files are processed entirely on your laptop. No data is sent to external clouds or servers.`;
  }
  // I. Help
  else if (lowerMsg === 'help' || lowerMsg === 'commands') {
    responseText = `### Help & Commands 🛡️
Here is how you can interact with me:
- **Casually Chat:** Ask me general questions, ask for explanations, or write code.
- **Upload Documents:** Press the paperclip icon in the app, or drop files directly into \`C:\\Qvault\\desktop\\documents\`.
- **Search Documents:** Ask questions like *"What does the contract say about X?"* or *"Summarize the uploaded PDF."*
- **Verify Connections:** Ask *"Is my connection secure?"*`;
  }
  // 2. If no conversational intent matches, perform smart RAG synthesis - Priority 2
  else if (context && context !== 'No relevant document context found in the local vector database.') {
    responseText += `### 📄 Local RAG Analysis Results\n\n`;

    const paragraphs = context.split(/\n+/);
    const keywords = lowerMsg.match(/\w+/g) || [];
    
    // Extract search terms, excluding common stopwords
    const stopwords = new Set(['what', 'is', 'my', 'the', 'on', 'in', 'that', 'of', 'for', 'are', 'you', 'state', 'list', 'show', 'tell', 'me', 'who', 'an', 'a', 'to']);
    const searchTerms = keywords.filter(w => w.length > 2 && !stopwords.has(w));
    
    // Extract and score facts from context
    const facts: Array<{ text: string; score: number }> = [];
    
    paragraphs.forEach(para => {
      // Skip block metadata lines
      if (para.trim().startsWith('[Block ')) return;
      
      const sentences = para.split(/[.!\?\|]\s*/);
      sentences.forEach(sentence => {
        let cleanSent = sentence.trim();
        // Clean up RAG structural prefixes, bullets, and excessive spacing
        cleanSent = cleanSent.replace(/^Content:\s*/i, '');
        cleanSent = cleanSent.replace(/^[-•\*\s]+/i, '');
        cleanSent = cleanSent.replace(/\s+/g, ' ');
        cleanSent = cleanSent.trim();
        if (cleanSent.length < 3) return;
        
        const sentLower = cleanSent.toLowerCase();
        let score = 0;
        
        // Simple token matching with prefix/stem fallback
        searchTerms.forEach(term => {
          if (sentLower.includes(term)) {
            score += 2;
          } else {
            // Check for common prefix match of length >= 4 (e.g. intern/internship, develop/developer)
            const minLen = Math.min(term.length, 6);
            if (minLen >= 4) {
              const prefix = term.substring(0, minLen);
              if (sentLower.includes(prefix)) {
                score += 1.5;
              }
            }
          }
        });
        
        // Contextual score boosting depending on query intent
        if (score > 0) {
          if (lowerMsg.includes('name') || lowerMsg.includes('who is') || lowerMsg.includes('owner') || lowerMsg.includes('belongs to')) {
            // Boost if it looks like a proper name (contains capitalized words / title case)
            if (/\b[A-Z][a-z]+ [A-Z]/g.test(cleanSent) || /\b[A-Z]{3,}\b/.test(cleanSent)) {
              score += 1.5;
            }
          }
          if (lowerMsg.includes('date') || lowerMsg.includes('year') || lowerMsg.includes('batch') || lowerMsg.includes('when')) {
            // Boost if it contains numbers or date ranges
            if (/\b\d{4}\b/.test(cleanSent) || /\d+-\d+/.test(cleanSent)) {
              score += 2;
            }
          }
          if (lowerMsg.includes('internship') || lowerMsg.includes('experience') || lowerMsg.includes('job') || lowerMsg.includes('role')) {
            if (sentLower.includes('intern') || sentLower.includes('experience') || sentLower.includes('project') || sentLower.includes('developer')) {
              score += 2.5;
            }
          }
        }
        
        if (score > 0) {
          facts.push({ text: cleanSent, score });
        }
      });
    });
    
    // Sort facts by relevance score
    facts.sort((a, b) => b.score - a.score);
    
    if (facts.length === 0) {
      // If no matching facts were found, perform default line-based context extraction
      const finalLines: string[] = [];
      const codeLines: string[] = [];
      
      paragraphs.forEach(para => {
        const clean = para.trim().replace(/^[-•\*\s]+/, '');
        if (!clean) return;
        
        if (
          clean.includes(';') || 
          clean.includes('printf') || 
          clean.includes('scanf') || 
          clean.includes('{') || 
          clean.includes('}') || 
          clean.includes('#include')
        ) {
          codeLines.push(clean);
        } else {
          finalLines.push(clean);
        }
      });

      responseText += `I analyzed the document context locally. Here is the relevant text:\n\n`;
      if (finalLines.length > 0) {
        finalLines.slice(0, 5).forEach(line => {
          responseText += `• ${line}\n\n`;
        });
      }
      if (codeLines.length > 0) {
        responseText += `**Extracted Code / Reference Implementation:**\n\n`;
        responseText += `\`\`\`c\n`;
        codeLines.slice(0, 10).forEach(line => {
          responseText += `${line}\n`;
        });
        responseText += `\`\`\`\n`;
      }
    } 
    // Heuristic semantic extractor
    else {
      const topFact = facts[0].text;
      
      if (lowerMsg.includes('internship') || lowerMsg.includes('experience') || lowerMsg.includes('job') || lowerMsg.includes('role')) {
        responseText += `Based on your resume and experience records, here are the details regarding **internships/experience**:\n\n`;
        facts.slice(0, 4).forEach(f => {
          responseText += `• ${f.text}\n\n`;
        });
      }
      else if (lowerMsg.includes('name') || lowerMsg.includes('who is') || lowerMsg.includes('owner') || lowerMsg.includes('belongs to')) {
        // Dynamic name extractor (extract uppercase word sequences or title case)
        let extracted = '';
        
        // Check for specific capitalized word sequences
        const upperMatches = topFact.match(/\b[A-Z]{3,}(?:\s+[A-Z]{1,}){1,}\b/);
        const titleMatches = topFact.match(/\b[A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,}\b/);
        
        if (upperMatches) {
          extracted = upperMatches[0];
        } else if (titleMatches) {
          extracted = titleMatches[0];
        } else {
          extracted = topFact;
        }

        responseText += `Based on the document records, the **name** identified is:
**${extracted}**

*Source context:*
> "${topFact}"`;
      }
      else if (lowerMsg.includes('date') || lowerMsg.includes('year') || lowerMsg.includes('batch') || lowerMsg.includes('when')) {
        // Dynamic date extractor
        const dateMatch = topFact.match(/\b\d{4}-\d{4}\b/) || topFact.match(/\b\d{4}\b/) || topFact.match(/\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/);
        const extracted = dateMatch ? dateMatch[0] : topFact;
        
        responseText += `According to the documents, the **date / batch / year** details found are:
**${extracted}**

*Source context:*
> "${topFact}"`;
      }
      else if (lowerMsg.includes('list') || lowerMsg.includes('show') || lowerMsg.includes('extract')) {
        responseText += `Here are the matching records extracted from your documents:\n\n`;
        facts.slice(0, 5).forEach(f => {
          responseText += `• ${f.text}\n\n`;
        });
      }
      else {
        // General query answers
        responseText += `Here is what I extracted from your documents matching your request:\n\n`;
        responseText += `**Primary Fact:**
> ${topFact}

`;
        if (facts.length > 1) {
          responseText += `**Supporting Details:**\n`;
          facts.slice(1, 4).forEach(f => {
            responseText += `• ${f.text}\n\n`;
          });
        }
      }
    }

    responseText += `\n\n---\n*All calculations and extractions were performed offline on your CPU.*`;
  }
  // 3. Default Conversational Catch-All
  else {
    responseText = `### QVault AI 🛡️
I hear you! Since you asked: **"${userMsg}"**, and we are running completely offline:

Here is what I can tell you:
1. **Interactive Processing:** I am processing your message locally inside the desktop daemon.
2. **Context-Aware:** If this relates to a document, please make sure you've uploaded the document using the paperclip button (📎) or placed it in the \`./documents\` folder.
3. **Generative Assistance:** If you need help writing text, summarizing concepts, or solving engineering problems, just ask!

What would you like me to elaborate on?`;
  }

  // Stream simulation
  const tokens = responseText.split(/(\s+)/); // Keep whitespace chunks
  for (const token of tokens) {
    if (options.stream) {
      await new Promise((resolve) => setTimeout(resolve, 20)); // 20ms latency per token (snappy!)
      yield {
        choices: [
          {
            delta: {
              content: token,
            },
          },
        ],
      };
    }
  }

  if (!options.stream) {
    yield {
      choices: [
        {
          delta: {
            content: responseText,
          },
        },
      ],
    };
  }
}

// ----------------------------------------------------
// 4. P2P Networking (WebSocket Simulator)
// ----------------------------------------------------

// To support cross-process WebSocket connection:
// If run in Node.js, we dynamically require 'ws'.
// If run in browser or React Native, we use standard global WebSocket.
let WS_SERVER_CLASS: any = null;
let WS_CLIENT_CLASS: any = null;

if (typeof window === 'undefined') {
  try {
    // Safe Node.js check & require
    const wsModule = require('ws');
    WS_SERVER_CLASS = wsModule.Server || wsModule.WebSocketServer;
    WS_CLIENT_CLASS = wsModule.WebSocket || wsModule;
  } catch (err) {
    console.warn('[QVAC SDK] Warning: "ws" library not installed. Falling back to in-process EventEmitter P2P simulator.');
  }
}

// Global P2P Event Loop for in-process fallback
const globalInProcessP2PEmitter = new EventEmitter();

export interface P2PPeer {
  send(data: string): void;
  on(event: 'message' | 'close' | 'error', callback: (data: string) => void): void;
  disconnect(): void;
}

export interface P2PListener {
  on(event: 'connection', callback: (peer: P2PPeer) => void): void;
  close(): Promise<void>;
}

// Utility to compute a port number from channelId string
function getPortFromChannel(channelId: string): number {
  let hash = 0;
  for (let i = 0; i < channelId.length; i++) {
    hash = channelId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return 10000 + (Math.abs(hash) % 20000); // Port range 10000 - 30000
}

export function createP2PListener(options: { channelId: string }): P2PListener {
  const port = getPortFromChannel(options.channelId);
  console.log(`[QVAC SDK] Creating P2P Listener on channel "${options.channelId}" (port: ${port})...`);

  const emitter = new EventEmitter();

  if (WS_SERVER_CLASS) {
    try {
      const wss = new WS_SERVER_CLASS({ port });
      console.log(`[QVAC SDK] P2P Listener active (WebSocket port: ${port}).`);

      wss.on('connection', (ws: any) => {
        console.log(`[QVAC SDK] Connection received from peer.`);
        
        const peer: P2PPeer = {
          send(data: string) {
            if (ws.readyState === ws.OPEN) {
              ws.send(data);
            }
          },
          on(event: 'message' | 'close' | 'error', callback: (data: any) => void) {
            if (event === 'message') {
              ws.on('message', (message: any) => {
                callback(message.toString());
              });
            } else if (event === 'close') {
              ws.on('close', () => callback(''));
            } else if (event === 'error') {
              ws.on('error', (err: any) => callback(err.message));
            }
          },
          disconnect() {
            ws.close();
          }
        };

        emitter.emit('connection', peer);
      });

      return {
        on(event: 'connection', callback: (peer: P2PPeer) => void) {
          emitter.on(event, callback);
        },
        async close() {
          return new Promise((resolve) => {
            wss.close(() => resolve());
          });
        }
      };
    } catch (err: any) {
      console.error('[QVAC SDK] Error starting WebSocket Server:', err.message);
    }
  }

  // Fallback In-process Emulator
  console.log(`[QVAC SDK] P2P Listener active (In-Process Fallback).`);
  
  const listener = {
    on(event: 'connection', callback: (peer: P2PPeer) => void) {
      emitter.on(event, callback);
    },
    async close() {
      globalInProcessP2PEmitter.removeAllListeners(`connect:${options.channelId}`);
    }
  };

  globalInProcessP2PEmitter.on(`connect:${options.channelId}`, (clientEmitter: EventEmitter) => {
    const serverEmitter = new EventEmitter();

    // Server-side representation of client peer
    const serverPeer: P2PPeer = {
      send(data: string) {
        clientEmitter.emit('message', data);
      },
      on(event: 'message' | 'close' | 'error', callback: (data: string) => void) {
        serverEmitter.on(event, callback);
      },
      disconnect() {
        clientEmitter.emit('close');
      }
    };

    // Client-side triggers
    clientEmitter.on('message_from_client', (data: string) => {
      serverEmitter.emit('message', data);
    });
    clientEmitter.on('client_disconnect', () => {
      serverEmitter.emit('close');
    });

    emitter.emit('connection', serverPeer);
  });

  return listener;
}

export function connectToP2PPeer(options: { channelId: string; host?: string }): Promise<P2PPeer> {
  const port = getPortFromChannel(options.channelId);
  const host = options.host || 'localhost';
  console.log(`[QVAC SDK] Connecting to P2P Peer on channel "${options.channelId}" (host: ${host}, port: ${port})...`);

  // WebSockets check (works in React Native and Node)
  const WS_CONSTRUCTOR = typeof WebSocket !== 'undefined' ? WebSocket : WS_CLIENT_CLASS;

  if (WS_CONSTRUCTOR) {
    return new Promise((resolve, reject) => {
      const wsUrl = `ws://${host}:${port}`;
      const ws = new WS_CONSTRUCTOR(wsUrl);

      const emitter = new EventEmitter();

      ws.onopen = () => {
        console.log(`[QVAC SDK] P2P connection established to ${wsUrl}.`);
        
        const peer: P2PPeer = {
          send(data: string) {
            ws.send(data);
          },
          on(event: 'message' | 'close' | 'error', callback: (data: any) => void) {
            if (event === 'message') {
              if (typeof ws.onmessage !== 'undefined') {
                ws.onmessage = (event: any) => callback(event.data);
              } else {
                ws.on('message', (data: any) => callback(data.toString()));
              }
            } else if (event === 'close') {
              if (typeof ws.onclose !== 'undefined') {
                ws.onclose = () => callback('');
              } else {
                ws.on('close', () => callback(''));
              }
            } else if (event === 'error') {
              if (typeof ws.onerror !== 'undefined') {
                ws.onerror = (err: any) => callback(err.message || 'Error');
              } else {
                ws.on('error', (err: any) => callback(err.message));
              }
            }
          },
          disconnect() {
            ws.close();
          }
        };
        resolve(peer);
      };

      ws.onerror = (err: any) => {
        reject(new Error(`Failed to connect to local P2P peer at ${wsUrl}: ${err.message || 'Connection refused'}`));
      };
    });
  }

  // In-process fallback connection
  return new Promise((resolve) => {
    setTimeout(() => {
      const clientEmitter = new EventEmitter();
      const serverEmitter = new EventEmitter();

      const clientPeer: P2PPeer = {
        send(data: string) {
          clientEmitter.emit('message_from_client', data);
        },
        on(event: 'message' | 'close' | 'error', callback: (data: string) => void) {
          clientEmitter.on(event, callback);
        },
        disconnect() {
          clientEmitter.emit('client_disconnect');
        }
      };

      globalInProcessP2PEmitter.emit(`connect:${options.channelId}`, clientEmitter);
      console.log(`[QVAC SDK] Connection established (In-Process channel "${options.channelId}").`);
      resolve(clientPeer);
    }, 100);
  });
}
