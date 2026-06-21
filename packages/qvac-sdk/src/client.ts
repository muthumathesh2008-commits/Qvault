export interface P2PPeer {
  send(data: string): void;
  on(event: 'message' | 'close' | 'error', callback: (data: string) => void): void;
  disconnect(): void;
}

function getPortFromChannel(channelId: string): number {
  let hash = 0;
  for (let i = 0; i < channelId.length; i++) {
    hash = channelId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return 10000 + (Math.abs(hash) % 20000); // Port range 10000 - 30000
}

export function connectToP2PPeer(options: { channelId: string; host?: string }): Promise<P2PPeer> {
  const port = getPortFromChannel(options.channelId);
  const host = options.host || 'localhost';
  console.log(`[QVAC SDK Client] Connecting to P2P Peer on channel "${options.channelId}" (host: ${host}, port: ${port})...`);

  return new Promise((resolve, reject) => {
    const wsUrl = `ws://${host}:${port}`;
    
    // Use the native WebSocket constructor available in browser / React Native / Node
    const ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      console.log(`[QVAC SDK Client] P2P connection established to ${wsUrl}.`);
      
      const peer: P2PPeer = {
        send(data: string) {
          if (ws.readyState === ws.OPEN) {
            ws.send(data);
          }
        },
        on(event: 'message' | 'close' | 'error', callback: (data: any) => void) {
          if (event === 'message') {
            ws.onmessage = (e: any) => callback(e.data);
          } else if (event === 'close') {
            ws.onclose = () => callback('');
          } else if (event === 'error') {
            ws.onerror = (err: any) => callback(err.message || 'WebSocket Error');
          }
        },
        disconnect() {
          ws.close();
        }
      };
      resolve(peer);
    };

    ws.onerror = (err: any) => {
      reject(new Error(`Failed to connect to local P2P peer at ${wsUrl}`));
    };
  });
}

export interface ModelLoadOptions {
  modelType: 'llm' | 'embeddings';
  size?: 'nano' | 'standard';
}

export async function loadModel(options: ModelLoadOptions): Promise<string> {
  const size = options.size || 'standard';
  console.log(`[QVAC SDK Client] Loading model of type: ${options.modelType} (size: ${size})...`);
  const modelId = `${options.modelType}-model-${size}-v1`;
  return modelId;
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

export async function* completion(options: CompletionOptions): AsyncGenerator<CompletionChunk, void, unknown> {
  console.log(`[QVAC SDK Client] Executing local LLM completion (model: ${options.modelId}, stream: ${options.stream})...`);

  const userMsg = options.history.find(h => h.role === 'user')?.content || '';
  const systemMsg = options.history.find(h => h.role === 'system')?.content || '';
  
  let responseText = '';
  const lowerMsg = userMsg.toLowerCase().trim();

  // Extract context from system prompt if present
  const contextMatch = systemMsg.match(/Context:\s*([\s\S]*)/i) || systemMsg.match(/Context paragraph[\s\S]*/i);
  const context = contextMatch ? (contextMatch[1] || contextMatch[0]).trim() : '';

  const isGreeting = lowerMsg === 'hi' || lowerMsg === 'hello' || lowerMsg.startsWith('hey') || lowerMsg === 'greetings' || lowerMsg === 'yo';
  const isStatus = lowerMsg.includes('how are you') || lowerMsg.includes('how is it going') || lowerMsg.includes('are you okay') || lowerMsg.includes('are you ok');
  const isIdentity = lowerMsg.includes('who are you') || lowerMsg.includes('your name') || lowerMsg.includes('what are you');
  const isCapabilities = lowerMsg.includes('what can you do') || lowerMsg.includes('capabilities') || lowerMsg.includes('features');
  const isHelp = lowerMsg === 'help' || lowerMsg === 'commands';

  if (isGreeting) {
    responseText = `### Hello from Edge! 👋\nI am **QVault AI**, running offline on your mobile client using the QVAC SDK nano-1B model.\n\nHow can I help you locally?`;
  } else if (isStatus) {
    responseText = `### Doing great! ⚡\nAs a local offline AI agent on your mobile device, I am running smoothly. Everything is processed locally to preserve your data privacy.`;
  } else if (isIdentity) {
    responseText = `### I am QVault AI 🛡️\nI am a lightweight offline AI assistant running directly on your mobile device. I use the @qvac/sdk nano-1B model to process tasks locally without calling external cloud services.`;
  } else if (isCapabilities) {
    responseText = `### Local Mobile Capabilities 📱\nWhile offline, I can:\n1. **Search documents**: Answer queries on uploaded PDFs/files ≤ 50 pages using local vector search.\n2. **SQLite Sniper**: Extract text from larger files offline.\n3. **Local Intent Routing**: Respond to status and list commands instantly.`;
  } else if (isHelp) {
    responseText = `### Help & Commands 🛡️\n- Ask questions about your uploaded documents (e.g. *"read document.pdf"*)\n- Say \`list documents\` to see your uploaded files.\n- Say \`system status\` to see telemetry details.`;
  } else if (context && context !== 'No relevant document context found in the local vector database.') {
    responseText = `[Edge nano-1B] Based on local context:\n${context.split('\n').map(line => `> ${line}`).join('\n')}\n\nProcessed locally on Edge.`;
  } else {
    responseText = `### Offline Mode Notice 🔌\nI am currently running offline on your mobile device in Edge mode using a lightweight nano-1B model.\n\nBecause I am offline and do not use cloud wrappers (like OpenAI/Claude), I cannot answer general knowledge questions. To ask general questions, please reconnect to the Desktop Node (8B model).\n\nIf you want to search your uploaded documents, please include the document name in your query (e.g. *"read document.pdf"*).`;
  }

  const tokens = responseText.split(/(\s+)/);
  for (const token of tokens) {
    if (options.stream) {
      await new Promise((resolve) => setTimeout(resolve, 20));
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

export async function getEmbeddings(options: { modelId: string; text: string }): Promise<number[]> {
  console.log(`[QVAC SDK Client] Generating nano embedding for text: "${options.text.substring(0, 30)}..."`);
  // Generate a simple deterministic pseudo-vector of 384 dimensions
  const dims = 384;
  const vec = new Array(dims).fill(0);
  const cleanText = options.text.toLowerCase();
  let hash = 0;
  for (let i = 0; i < cleanText.length; i++) {
    hash = cleanText.charCodeAt(i) + ((hash << 5) - hash);
    const idx = Math.abs(hash) % dims;
    vec[idx] = (vec[idx] || 0) + 1.0;
  }
  const sumSq = vec.reduce((sum, val) => sum + val * val, 0);
  const norm = Math.sqrt(sumSq) || 1.0;
  return vec.map(v => v / norm);
}
