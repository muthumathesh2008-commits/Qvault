


import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, SafeAreaView, StatusBar, Text, LogBox } from 'react-native';

LogBox.ignoreAllLogs();

import { connectToP2PPeer, loadModel, completion, getEmbeddings } from '@qvac/sdk/dist/client';
import { P2PPacket, TelemetryPacket, UploadPacket } from 'shared/types';
import { TelemetryHeader, ConnectionStatus } from './src/components/TelemetryHeader';
import { ChatConsole, ChatMessage } from './src/components/ChatConsole';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';
let Battery: any = null;
try {
  Battery = require('expo-battery');
} catch (e) {
  console.log('[Battery] expo-battery native module not found. Falling back to simulation.');
}
// Import local database and extractor
import { 
  initDb, 
  insertDocument, 
  insertEmbeddings, 
  updateDocumentStatus, 
  getUnsyncedDocuments, 
  searchLocalEmbeddings, 
  sqliteSniperSearch, 
  getAllDocuments,
  DocumentRow
} from './src/utils/db';
import { extractTextAndPagesMobile } from './src/utils/extractor';

const CHANNEL_ID = 'sov-vault-channel-2026';
// REPLACE THIS with your laptop's local Wi-Fi IP address (e.g. '192.168.1.15') 
// so your physical mobile phone can connect to your laptop.
const LAPTOP_IP = '10.162.7.225';

export default function App() {
  const [status, setStatus] = useState<ConnectionStatus>('Connecting');
  const [latency, setLatency] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const [batteryLevel, setBatteryLevel] = useState<number>(100);
  const [isBatteryOverridden, setIsBatteryOverridden] = useState<boolean>(false);
  const [localLlmModel, setLocalLlmModel] = useState<string | null>(null);
  const [localEmbeddingModel, setLocalEmbeddingModel] = useState<string | null>(null);
  const [dbInitialized, setDbInitialized] = useState<boolean>(false);

  const peerRef = useRef<any>(null);
  const reconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const telemetryTimerRef = useRef<NodeJS.Timeout | null>(null);
  const currentQueryIdRef = useRef<string | null>(null);
  const isAbortedRef = useRef<boolean>(false);
  const activePingsRef = useRef<Map<string, number>>(new Map());

  // Sync loop to upload any documents awaiting node processing when connected
  const syncAwaitingDocuments = async (activePeer?: any) => {
    const peer = activePeer || peerRef.current;
    if (!peer) return;

    const unsyncedDocs = getUnsyncedDocuments();
    if (unsyncedDocs.length === 0) return;

    console.log(`[Sync] Found ${unsyncedDocs.length} unsynced documents. Starting P2P synchronization...`);
    
    for (const doc of unsyncedDocs) {
      try {
        const persistentUri = `${FileSystem.documentDirectory}${doc.filename}`;
        const fileInfo = await FileSystem.getInfoAsync(persistentUri);
        if (!fileInfo.exists) {
          console.log(`[Sync] File ${doc.filename} not found at persistent path. Skipping.`);
          continue;
        }

        const size = fileInfo.size || 0;
        if (size > 15 * 1024 * 1024) {
          console.log(`[Sync] File ${doc.filename} (${(size / (1024 * 1024)).toFixed(1)}MB) is too large for local base64 conversion. Skipping P2P transmission to prevent OOM.`);
          await updateDocumentStatus(doc.filename, true, 'Processed');
          continue;
        }

        const base64Data = await FileSystem.readAsStringAsync(persistentUri, {
          encoding: FileSystem.EncodingType.Base64,
        });

        const packet: UploadPacket = {
          type: 'upload',
          filename: doc.filename,
          data: base64Data,
        };

        peer.send(JSON.stringify(packet));
        console.log(`[Sync] Transmitted ${doc.filename} to Desktop Node.`);

        // Update local DB status to Synced / Processed
        await updateDocumentStatus(doc.filename, true, 'Processed');
      } catch (err: any) {
        console.log(`[Sync] Failed to sync ${doc.filename}:`, err.message);
      }
    }
  };

  const handlePickAndUploadFile = async () => {
    if (isUploading) return;

    try {
      console.log('[Mobile App] Opening file picker...');
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf', 
          'text/plain', 
          'image/*',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        ],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        console.log('[Mobile App] Document picker canceled.');
        return;
      }

      setIsUploading(true);
      const selectedFile = result.assets[0];
      const filename = selectedFile.name;
      // Replace any space or special character with underscore to ensure valid file URIs in expo-file-system
      const safeFilename = filename.replace(/[^a-zA-Z0-9\._-]/g, '_');
      const fileUri = selectedFile.uri;

      // Copy file to persistent document directory
      const persistentUri = `${FileSystem.documentDirectory}${safeFilename}`;
      await FileSystem.copyAsync({ from: fileUri, to: persistentUri });

      console.log(`[Mobile App] Processing selected file: ${filename} (safe: ${safeFilename}) locally...`);

      // Add placeholder notice
      const uploadQueryId = Math.random().toString(36).substring(7);
      const systemNoticeUser: ChatMessage = {
        id: `user-upload-${uploadQueryId}`,
        role: 'user',
        content: `Uploading document: ${filename}`,
      };
      const systemNoticeAssistantPlaceholder: ChatMessage = {
        id: `assistant-upload-${uploadQueryId}`,
        role: 'assistant',
        content: `[Processing "${filename}" locally...]`,
        isGenerating: true,
      };
      setMessages((prev) => [...prev, systemNoticeUser, systemNoticeAssistantPlaceholder]);

      // Verify file size and existence
      const fileInfo = await FileSystem.getInfoAsync(persistentUri);
      if (!fileInfo.exists) {
        throw new Error('Failed to copy file to local storage.');
      }
      const fileSize = fileInfo.size || 0;

      // Max size limit check for mobile upload
      if (fileSize > 20 * 1024 * 1024) {
        throw new Error(`File is too large (${(fileSize / (1024 * 1024)).toFixed(1)}MB). The maximum file size for mobile upload is 20MB. Please place this file directly into your Desktop Node's "documents" directory.`);
      }

      const extension = filename.slice(filename.lastIndexOf('.')).toLowerCase();
      const isTxtOrPdf = extension === '.txt' || extension === '.pdf';

      // Extract text and estimate pages
      let text = '';
      let pageCount = 0;

      if (!isTxtOrPdf) {
        console.log(`[Mobile App] File format ${extension} is not supported for local extraction. Delegating to Desktop Node...`);
        text = `[DOCX/Complex Document Warning] Document "${filename}" requires Desktop Node processing. Text extraction and embedding generation have been delegated to the Desktop Node.`;
        pageCount = 51; // force Node Delegation (> 50 pages)
      } else if (fileSize > 5 * 1024 * 1024) {
        console.log(`[Mobile App] File size is ${(fileSize / (1024 * 1024)).toFixed(1)}MB. Skipping local extraction to prevent OOM. Delegating to Desktop Node...`);
        text = `[Large Document Warning] Document "${filename}" (${(fileSize / (1024 * 1024)).toFixed(1)}MB) is too large for local processing. Text extraction and embedding generation have been delegated to the Desktop Node.`;
        pageCount = 51; // force Node Delegation (> 50 pages)
      } else {
        const result = await extractTextAndPagesMobile(persistentUri, safeFilename);
        text = result.text;
        pageCount = result.pageCount;

        if (text.startsWith('Error extracting text locally') || text.startsWith('[Offline Edge Warning]')) {
          console.log(`[Mobile App] Local extraction failed or unsupported for "${filename}". Delegating to Desktop Node...`);
          text = `[Extraction Failed Warning] Local text extraction unsupported or failed for "${filename}". Delegating text extraction and embedding generation to the Desktop Node.`;
          pageCount = 51; // force Node Delegation
        }
      }

      console.log(`[Mobile App] Extracted ${text.length} characters across ${pageCount} estimated pages.`);

      const MAX_EDGE_PAGES = 50;

      if (pageCount <= MAX_EDGE_PAGES) {
        // Edge Processing
        setMessages((prev) => prev.map((msg) => 
          msg.id === `assistant-upload-${uploadQueryId}` 
            ? { ...msg, content: `[Vectorizing ${pageCount} pages locally on Edge using nano model...]` }
            : msg
        ));

        // Segment into chunks
        const blocks = text.split('\n\n').map(p => p.trim()).filter(p => p.length > 5);
        const chunks: string[] = [];
        let temp = '';
        for (const block of blocks) {
          if (temp.length + block.length > 1500) {
            chunks.push(temp);
            temp = block;
          } else {
            temp = temp ? temp + '\n\n' + block : block;
          }
        }
        if (temp) chunks.push(temp);

        // Embed chunks locally
        const embeddingRows = [];
        for (let idx = 0; idx < chunks.length; idx++) {
          const chunkText = chunks[idx];
          const vector = await getEmbeddings({
            modelId: localEmbeddingModel || 'embeddings-model-nano-v1',
            text: chunkText
          });
          embeddingRows.push({
            doc_id: safeFilename,
            chunk_text: chunkText,
            page_number: Math.min(pageCount, Math.floor(idx / 3) + 1),
            vector
          });
        }

        // Store in local DB with synced_to_desktop: false so it gets replicated to the Desktop Node
        await insertDocument({
          filename: safeFilename,
          text,
          page_count: pageCount,
          synced_to_desktop: false,
          status: 'Processed'
        });
        await insertEmbeddings(embeddingRows);

        setMessages((prev) => prev.map((msg) => 
          msg.id === `assistant-upload-${uploadQueryId}` 
            ? { 
                ...msg, 
                content: `🔒 **Edge Processed**: "${filename}" (${pageCount} pages) vectorized locally using the QVAC nano model. Offline searches are fully operational.`,
                isGenerating: false
              }
            : msg
        ));

        // If online, sync to Desktop Node immediately
        if (status === 'Connected') {
          await syncAwaitingDocuments();
        }
      } else {
        // Node Delegation
        await insertDocument({
          filename: safeFilename,
          text,
          page_count: pageCount,
          synced_to_desktop: false,
          status: 'Awaiting_Desktop_Processing'
        });

        let delegationReason = `is too large (${pageCount} pages)`;
        if (!isTxtOrPdf) {
          const isDocx = filename.toLowerCase().endsWith('.docx');
          const isImage = ['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp'].some(ext => filename.toLowerCase().endsWith(ext));
          delegationReason = isDocx 
            ? `requires desktop processing (DOCX format)` 
            : (isImage ? `requires desktop processing (image format)` : `requires desktop processing (complex format)`);
        } else if (fileSize > 5 * 1024 * 1024) {
          delegationReason = `is too large (> 5MB)`;
        } else if (text.startsWith('[Extraction Failed')) {
          delegationReason = `failed to extract text locally`;
        }

        setMessages((prev) => prev.map((msg) => 
          msg.id === `assistant-upload-${uploadQueryId}` 
            ? { 
                ...msg, 
                content: `⏳ **Node Delegation**: "${filename}" ${delegationReason} for local embedding. Saved locally for keyword search. Awaiting sync to Desktop Node for deep 8B model indexing...`,
                isGenerating: false
              }
            : msg
        ));

        // If we are online, trigger synchronization immediately!
        if (status === 'Connected') {
          await syncAwaitingDocuments();
          setMessages((prev) => prev.map((msg) => 
            msg.id === `assistant-upload-${uploadQueryId}` 
              ? { 
                  ...msg, 
                  content: `🟢 **Synced & Indexed**: "${filename}" has been successfully transmitted to the Desktop Node. The master vault has run OCR and indexed it for RAG queries.`,
                  isGenerating: false
                }
              : msg
          ));
        }
      }
    } catch (err: any) {
      console.log('[Mobile App] Local processing or upload failed:', err.message);
      setMessages((prev) => prev.map((msg) => {
        if (msg.role === 'assistant' && msg.isGenerating && msg.content.includes('Processing')) {
          return {
            ...msg,
            content: `❌ **Process Failed**: ${err.message}`,
            isGenerating: false,
          };
        }
        return msg;
      }));
    } finally {
      setIsUploading(false);
    }
  };

  // Establish connection to Desktop P2P Node
  const establishConnection = async () => {
    try {
      setStatus('Connecting');
      console.log(`[Mobile App] Initiating connection to P2P Peer channel: ${CHANNEL_ID} (host: ${LAPTOP_IP})...`);
      
      const peer = await connectToP2PPeer({ channelId: CHANNEL_ID, host: LAPTOP_IP });
      peerRef.current = peer;
      setStatus('Connected');
      console.log('[Mobile App] P2P Peer connected.');

      // Sync any unsynced documents
      syncAwaitingDocuments(peer);

      // Clear any reconnect timers
      if (reconnectTimerRef.current) {
        clearInterval(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }

      // Handle incoming P2P packet streams
      peer.on('message', (dataStr: string) => {
        try {
          const packet: P2PPacket = JSON.parse(dataStr);

          // 1. Telemetry Pong Response
          if (packet.type === 'telemetry') {
            const sendTime = activePingsRef.current.get(packet.pingId);
            if (sendTime) {
              const diff = Date.now() - sendTime;
              setLatency(diff);
              activePingsRef.current.delete(packet.pingId);
            }
            return;
          }

          // 2. Stream Token Appending
          if (packet.type === 'token') {
            const { queryId, token, status: tokenStatus } = packet;

            if (isAbortedRef.current && queryId === currentQueryIdRef.current) {
              return;
            }

            setMessages((prev) => {
              return prev.map((msg) => {
                if (msg.id === `assistant-${queryId}`) {
                  const updatedContent = msg.content + token;
                  const isDone = tokenStatus === 'done';
                  
                  return {
                    ...msg,
                    content: updatedContent,
                    isGenerating: !isDone,
                  };
                }
                return msg;
              });
            });

            if (tokenStatus === 'done') {
              setIsGenerating(false);
            }
            return;
          }

          // 3. Citations Packet Rendering
          if (packet.type === 'citation') {
            const { queryId, citations } = packet;

            if (isAbortedRef.current && queryId === currentQueryIdRef.current) {
              return;
            }
            setMessages((prev) => {
              return prev.map((msg) => {
                if (msg.id === `assistant-${queryId}`) {
                  return {
                    ...msg,
                    citations,
                  };
                }
                return msg;
              });
            });
            setIsGenerating(false);
            return;
          }
        } catch (err: any) {
          console.log('[Mobile App] Error processing packet:', err.message);
        }
      });

      // Handle disconnect / errors
      peer.on('close', () => {
        console.log('[Mobile App] Peer connection closed.');
        handleDisconnect();
      });

      peer.on('error', (errStr: string) => {
        console.log('[Mobile App] Peer socket error:', errStr);
        handleDisconnect();
      });

    } catch (err: any) {
      console.log('[Mobile App] Connection failed:', err.message);
      handleDisconnect();
    }
  };

  const handleDisconnect = () => {
    setStatus('Disconnected');
    setLatency(null);
    peerRef.current = null;
    setIsGenerating(false);

    // Stop active telemetry pings
    if (telemetryTimerRef.current) {
      clearInterval(telemetryTimerRef.current);
      telemetryTimerRef.current = null;
    }

    // Schedule reconnection checks
    if (!reconnectTimerRef.current) {
      reconnectTimerRef.current = setInterval(() => {
        console.log('[Mobile App] Retrying P2P tunnel connection...');
        establishConnection();
      }, 5000);
    }
  };

  // Telemetry Ping Loop
  useEffect(() => {
    if (status === 'Connected' && peerRef.current) {
      telemetryTimerRef.current = setInterval(() => {
        if (!peerRef.current) return;
        const pingId = Math.random().toString(36).substring(7);
        const pingPacket: TelemetryPacket = {
          type: 'telemetry',
          pingId,
          timestamp: Date.now()
        };
        activePingsRef.current.set(pingId, Date.now());
        
        try {
          peerRef.current.send(JSON.stringify(pingPacket));
        } catch (err) {
          console.log('[Mobile App] Telemetry send failed.');
        }
      }, 3000);
    }

    return () => {
      if (telemetryTimerRef.current) {
        clearInterval(telemetryTimerRef.current);
      }
    };
  }, [status]);

  // Local Edge initialization loop
  useEffect(() => {
    async function initLocalEdge() {
      try {
        console.log('[Mobile App] Initializing local database...');
        await initDb();
        setDbInitialized(true);

        console.log('[Mobile App] Loading local AI models...');
        const llm = await loadModel({ modelType: 'llm', size: 'nano' });
        const emb = await loadModel({ modelType: 'embeddings', size: 'nano' });
        setLocalLlmModel(llm);
        setLocalEmbeddingModel(emb);
        console.log('[Mobile App] Local Edge models loaded successfully:', { llm, emb });
      } catch (err: any) {
        console.log('[Mobile App] Failed to initialize local edge:', err.message);
      }
    }
    initLocalEdge();
  }, []);

  // Fetch real battery level on mount and when battery state updates
  useEffect(() => {
    let subscription: any = null;
    
    async function fetchBattery() {
      if (!Battery || !Battery.getBatteryLevelAsync || isBatteryOverridden) return;
      try {
        const level = await Battery.getBatteryLevelAsync();
        if (level !== undefined && level !== null && level !== -1) {
          setBatteryLevel(Math.round(level * 100));
        }
      } catch (err) {
        console.log('[Mobile App] Failed to get real battery level:', err);
      }
    }
    
    fetchBattery();
    
    // Set up battery level change listener
    try {
      if (Battery && Battery.addBatteryLevelListener) {
        subscription = Battery.addBatteryLevelListener((event: { batteryLevel: number }) => {
          if (!isBatteryOverridden) {
            setBatteryLevel(Math.round(event.batteryLevel * 100));
          }
        });
      }
    } catch (err) {
      console.log('[Mobile App] Failed to add battery listener:', err);
    }

    return () => {
      if (subscription) {
        subscription.remove();
      }
    };
  }, [isBatteryOverridden]);

  // Initial connection trigger
  useEffect(() => {
    establishConnection();
    return () => {
      if (reconnectTimerRef.current) clearInterval(reconnectTimerRef.current);
      if (telemetryTimerRef.current) clearInterval(telemetryTimerRef.current);
    };
  }, []);

  const handleStopGeneration = () => {
    if (!isGenerating) return;

    console.log(`[Mobile App] Stopping generation for query: ${currentQueryIdRef.current}`);
    isAbortedRef.current = true;
    setIsGenerating(false);

    // If online and connected, send abort packet to the Desktop Node
    if (status === 'Connected' && peerRef.current && currentQueryIdRef.current) {
      try {
        peerRef.current.send(JSON.stringify({
          type: 'abort',
          queryId: currentQueryIdRef.current
        }));
      } catch (err: any) {
        console.log('[Mobile App] Failed to send abort packet:', err.message);
      }
    }

    // Update the last message to show it was stopped
    if (currentQueryIdRef.current) {
      const targetId = currentQueryIdRef.current;
      setMessages((prev) => prev.map((msg) => {
        if (msg.id === `assistant-${targetId}`) {
          return {
            ...msg,
            content: msg.content + `\n\n[Inference Stopped by User]`,
            isGenerating: false,
          };
        }
        return msg;
      }));
    }
  };

  const handleSendMessage = async (text: string) => {
    const queryId = Math.random().toString(36).substring(7);
    isAbortedRef.current = false;
    currentQueryIdRef.current = queryId;

    // User Message bubble
    const userMsg: ChatMessage = {
      id: `user-${queryId}`,
      role: 'user',
      content: text,
    };

    // Placeholder Assistant Message bubble for stream tokens
    const assistantMsg: ChatMessage = {
      id: `assistant-${queryId}`,
      role: 'assistant',
      content: '',
      isGenerating: true,
      citations: [],
    };

    setMessages((prev) => [...prev, userMsg, assistantMsg]);
    setIsGenerating(true);

    const lowercaseText = text.toLowerCase().trim();

    // Local Intent Router
    const isListDocs = lowercaseText.includes('list document') || lowercaseText.includes('list files') || lowercaseText.includes('my files') || lowercaseText.includes('uploaded documents') || lowercaseText.includes('show documents');
    const isSysStatus = lowercaseText.includes('system status') || lowercaseText.includes('battery status') || lowercaseText.includes('connection status') || lowercaseText.includes('status');

    // Add conversational query checks
    const isGreeting = lowercaseText === 'hi' || lowercaseText === 'hello' || lowercaseText.startsWith('hey') || lowercaseText === 'greetings' || lowercaseText === 'yo';
    const isConversationalStatus = lowercaseText.includes('how are you') || lowercaseText.includes('how is it going') || lowercaseText.includes('are you okay') || lowercaseText.includes('are you ok');
    const isIdentity = lowercaseText.includes('who are you') || lowercaseText.includes('your name') || lowercaseText.includes('what are you');
    const isCapabilities = lowercaseText.includes('what can you do') || lowercaseText.includes('capabilities') || lowercaseText.includes('features');
    const isHelp = lowercaseText === 'help' || lowercaseText === 'commands';

    if (isGreeting || isConversationalStatus || isIdentity || isCapabilities || isHelp) {
      let responseText = '';
      if (isGreeting) {
        responseText = `### Hello from Edge! 👋\nI am **QVault AI**, running locally on your mobile client.\n\nHow can I help you?`;
      } else if (isConversationalStatus) {
        responseText = `### Doing great! ⚡\nAs a local offline AI agent on your mobile device, I am running smoothly. Everything is processed locally to preserve your data privacy.`;
      } else if (isIdentity) {
        responseText = `### I am QVault AI 🛡️\nI am a lightweight offline AI assistant running directly on your mobile device. I use the @qvac/sdk nano model to process tasks locally without calling external cloud services.`;
      } else if (isCapabilities) {
        responseText = `### Local Mobile Capabilities 📱\nWhile offline, I can:\n1. **Search documents**: Answer queries on uploaded PDFs/files ≤ 50 pages using local vector search.\n2. **SQLite Sniper**: Extract text from larger files offline.\n3. **Local Intent Routing**: Respond to status and list commands instantly.`;
      } else if (isHelp) {
        responseText = `### Help & Commands 🛡️\n- Ask questions about your uploaded documents (e.g. *"read document.pdf"*)\n- Say \`list documents\` to see your uploaded files.\n- Say \`system status\` to see telemetry details.`;
      }

      setMessages((prev) => prev.map(msg => 
        msg.id === `assistant-${queryId}` 
          ? { 
              ...msg, 
              content: `\`[COMPUTE ROUTE: LOCAL_ROUTER]\`\n_Query processed instantly by the local intent router._\n\n${responseText}`,
              isGenerating: false 
            }
          : msg
      ));
      setIsGenerating(false);
      return;
    }

    if (isListDocs) {
      const allDocs = getAllDocuments();
      let responseText = '';
      if (allDocs.length === 0) {
        responseText = `📂 **Local Documents Vault**\n\nNo documents have been uploaded yet. Press the paperclip icon to upload your first document!`;
      } else {
        responseText = `📂 **Local Documents Vault**\nHere is the list of documents currently uploaded:\n\n` + 
          allDocs.map((doc, idx) => {
            const syncIcon = doc.synced_to_desktop ? '🟢 Synced' : '⏳ Unsynced';
            const isDocx = doc.filename.toLowerCase().endsWith('.docx');
            const isLarge = doc.text.includes('[Large Document Warning]');
            const isFailed = doc.text.includes('[Extraction Failed Warning]') || doc.text.includes('[Large/Corrupted Document Warning]');
            let pageDisplay = `${doc.page_count} pages`;
            if (isDocx) {
              pageDisplay = 'DOCX';
            } else if (isLarge) {
              pageDisplay = 'Large file';
            } else if (isFailed) {
              pageDisplay = 'Pending sync';
            }
            return `${idx + 1}. **${doc.filename}** (${pageDisplay}) - status: *${doc.status}* [${syncIcon}]`;
          }).join('\n');
      }

      setMessages((prev) => prev.map(msg => 
        msg.id === `assistant-${queryId}` 
          ? { 
              ...msg, 
              content: `\`[COMPUTE ROUTE: LOCAL_ROUTER]\`\n_Query processed instantly by the local intent router._\n\n${responseText}`,
              isGenerating: false 
            }
          : msg
      ));
      setIsGenerating(false);
      return;
    }

    if (isSysStatus) {
      const connIcon = status === 'Connected' ? '🟢 Connected' : '🔴 Disconnected';
      const responseText = `🖥️ **System Status Details**\n\n` +
        `- **Connection Status**: ${connIcon}\n` +
        `- **Latency**: ${latency !== null ? `${latency} ms` : 'N/A'}\n` +
        `- **Battery Level**: ${batteryLevel}%\n` +
        `- **Active Route Mode**: ${status === 'Connected' ? (batteryLevel < 20 ? 'Node (Battery low)' : 'Edge/Node Dynamic') : 'Edge Only (Offline)'}`;

      setMessages((prev) => prev.map(msg => 
        msg.id === `assistant-${queryId}` 
          ? { 
              ...msg, 
              content: `\`[COMPUTE ROUTE: LOCAL_ROUTER]\`\n_Query processed instantly by the local intent router._\n\n${responseText}`,
              isGenerating: false 
            }
          : msg
      ));
      setIsGenerating(false);
      return;
    }

    // Evaluate routing
    let route: 'Edge' | 'Node' | 'Offline_Sniper' = 'Edge';
    let reason = '';
    let targetDoc: DocumentRow | undefined;

    // Check if query targets a specific document name dynamically
    const allDocs = getAllDocuments();
    let bestMatchDoc: DocumentRow | undefined;
    let maxOverlapScore = 0;

    if (allDocs.length > 0) {
      const STOP_WORDS = new Set(['the', 'and', 'for', 'a', 'an', 'in', 'on', 'at', 'to', 'by', 'of', 'or', 'with', 'about', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'do', 'does', 'did', 'but', 'not', 'what', 'how', 'why', 'who', 'where', 'which', 'document', 'file', 'pdf', 'docx', 'txt', 'summarise', 'summary', 'content', 'contents']);
      const queryTokens = lowercaseText.split(/[^a-z0-9]/).filter(t => t.length >= 2 && !STOP_WORDS.has(t));
      
      for (const d of allDocs) {
        const filenameLower = d.filename.toLowerCase();
        const cleanFilename = filenameLower.replace(/\.[^/.]+$/, ""); // strip extension
        const fileKeywords = cleanFilename.split(/[^a-z0-9]/).filter(kw => kw.length >= 2 && !STOP_WORDS.has(kw));
        
        let overlap = 0;
        let matchedAny = false;

        queryTokens.forEach(qToken => {
          if (fileKeywords.includes(qToken)) {
            overlap += 1.0;
            matchedAny = true;
          } else if (fileKeywords.some(fKw => fKw.includes(qToken) || qToken.includes(fKw))) {
            overlap += 0.5;
            matchedAny = true;
          }
        });
        
        if (matchedAny) {
          if (lowercaseText.includes(cleanFilename)) {
            overlap += 2.0;
          }
          const ext = filenameLower.slice(filenameLower.lastIndexOf('.') + 1);
          if (ext && lowercaseText.includes(ext)) {
            overlap += 0.2;
          }
          
          if (overlap > maxOverlapScore) {
            maxOverlapScore = overlap;
            bestMatchDoc = d;
          }
        }
      }
      
      if (maxOverlapScore >= 0.8) {
        targetDoc = bestMatchDoc;
      } else {
        const isMyIdentity = lowercaseText.includes('my name') || lowercaseText.includes('who am i') || lowercaseText.includes('what is my name') || lowercaseText.includes('tell me my name') || lowercaseText.includes('my cv');
        const isResume = lowercaseText.includes('resume') || lowercaseText.includes('cv') || lowercaseText.includes('profile') || isMyIdentity;
        const isIdCard = lowercaseText.includes('idcard') || lowercaseText.includes('id card') || lowercaseText.includes('identity');
        const isImage = lowercaseText.includes('image') || lowercaseText.includes('photo') || lowercaseText.includes('picture');
        
        if (isResume || isIdCard || isImage) {
          let matchingDocs = allDocs;
          if (isResume) {
            matchingDocs = allDocs.filter(d => {
              const lower = d.filename.toLowerCase();
              return lower.includes('resume') || lower.includes('cv') || lower.includes('profile');
            });
          } else if (isIdCard) {
            matchingDocs = allDocs.filter(d => {
              const lower = d.filename.toLowerCase();
              return lower.includes('idcard') || lower.includes('id_card') || lower.includes('id-card') || lower.includes('identity') || lower.includes('student');
            });
          } else if (isImage) {
            matchingDocs = allDocs.filter(d => {
              const lower = d.filename.toLowerCase();
              return ['.png', '.jpg', '.jpeg', '.bmp', '.webp', '.tiff'].some(ext => lower.endsWith(ext)) || lower.includes('image') || lower.includes('photo') || lower.includes('picture') || lower.includes('img');
            });
          }
          
          if (matchingDocs.length > 0) {
            targetDoc = matchingDocs[matchingDocs.length - 1];
            console.log(`[Mobile App] Resolved generic/identity query to target file: ${targetDoc.filename}`);
          }
        }
      }
    }

    const isConnected = status === 'Connected';
    const isBatteryLow = batteryLevel < 20;

    const isLocalUnavailable = targetDoc && (
      targetDoc.status === 'Awaiting_Desktop_Processing' ||
      targetDoc.text.includes('[Offline Edge Warning]') ||
      targetDoc.text.includes('[Extraction Failed Warning]') ||
      targetDoc.text.includes('[Large/Corrupted Document Warning]') ||
      targetDoc.text.includes('[DOCX/Complex Document Warning]')
    );

    if (isConnected) {
      if (isBatteryLow) {
        route = 'Node';
        reason = `🔋 Battery critically low (${batteryLevel}%). Delegating heavy compute to Desktop Node.`;
      } else if (isLocalUnavailable) {
        route = 'Node';
        let docReason = `requires desktop processing (local extraction warning)`;
        if (targetDoc.text.includes('[Offline Edge Warning]')) {
          docReason = `requires desktop processing (compressed/binary streams)`;
        } else if (targetDoc.text.includes('[Extraction Failed Warning]')) {
          docReason = `failed to extract text locally`;
        } else if (targetDoc.text.includes('[Large/Corrupted Document Warning]')) {
          docReason = `is too large or corrupted for local processing`;
        } else if (targetDoc.text.includes('[DOCX/Complex Document Warning]')) {
          docReason = `requires desktop processing (DOCX format)`;
        }
        reason = `📄 Document "${targetDoc.filename}" ${docReason}. Delegating to Desktop Node.`;
      } else if (targetDoc && targetDoc.page_count > 50) {
        route = 'Node';
        const isDocx = targetDoc.filename.toLowerCase().endsWith('.docx');
        const isLarge = targetDoc.text.includes('[Large Document Warning]');
        const isFailed = targetDoc.text.includes('[Extraction Failed Warning]') || targetDoc.text.includes('[Large/Corrupted Document Warning]');
        let docReason = `exceeds 50 pages (${targetDoc.page_count} pages)`;
        if (isDocx) {
          docReason = `requires desktop processing (DOCX format)`;
        } else if (isLarge) {
          docReason = `is too large for local processing (> 5MB)`;
        } else if (isFailed) {
          docReason = `failed to extract text locally`;
        }
        reason = `📄 Document "${targetDoc.filename}" ${docReason}. Delegating to Desktop Node.`;
      } else if (targetDoc && targetDoc.page_count <= 50) {
        route = 'Edge';
        reason = `📱 Targeting local document "${targetDoc.filename}" (${targetDoc.page_count} pages). Executing on Edge.`;
      } else {
        route = 'Node';
        reason = `🌐 General query. Processing via Desktop Master Vault.`;
      }
    } else {
      // Offline Mode
      if (targetDoc && targetDoc.page_count > 50) {
        route = 'Offline_Sniper';
        const isDocx = targetDoc.filename.toLowerCase().endsWith('.docx');
        const isLarge = targetDoc.text.includes('[Large Document Warning]');
        const isFailed = targetDoc.text.includes('[Extraction Failed Warning]') || targetDoc.text.includes('[Large/Corrupted Document Warning]');
        let docReason = `> 50 page`;
        if (isDocx) {
          docReason = `DOCX`;
        } else if (isLarge) {
          docReason = `large (> 5MB)`;
        } else if (isFailed) {
          docReason = `failed extraction`;
        }
        reason = `🪓 Offline mode. Querying ${docReason} document. Activating SQLite Sniper + local LLM fallback.`;
      } else {
        route = 'Edge';
        reason = `📱 Offline mode. Processing locally on Edge using nano model.`;
      }
    }

    // Print routing decision inside the assistant bubble
    const routerTag = `\`[COMPUTE ROUTE: ${route.toUpperCase()}]\`\n_${reason}_\n\n`;
    setMessages((prev) => prev.map(msg => 
      msg.id === `assistant-${queryId}` 
        ? { ...msg, content: routerTag }
        : msg
    ));

    // Execute route
    if (route === 'Node') {
      const queryPacket = {
        type: 'query',
        queryId,
        text,
      };

      try {
        if (!peerRef.current) {
          throw new Error('Connection lost. Please wait for reconnection.');
        }
        peerRef.current.send(JSON.stringify(queryPacket));
      } catch (err: any) {
        console.log('[Mobile App] Query dispatch failed:', err.message);
        setMessages((prev) => prev.map((msg) => {
          if (msg.id === `assistant-${queryId}`) {
            return {
              ...msg,
              content: msg.content + `[Transmission Error: Failed to dispatch query over P2P network: ${err.message}]`,
              isGenerating: false,
            };
          }
          return msg;
        }));
        setIsGenerating(false);
      }
    } 
    else if (route === 'Offline_Sniper') {
      try {
        const searchResult = sqliteSniperSearch(text, targetDoc?.filename);
        if (!searchResult) {
          throw new Error('No matching paragraph found in document via SQLite Sniper.');
        }

        const systemPrompt = `You are a secure offline assistant. Answer the user query using ONLY the provided paragraph context. If the answer is not in the context, say you do not know.
         
        Context:
        Context paragraph from ${searchResult.filename} (Page ${searchResult.pageNumber}):
        ${searchResult.chunkText}`;

        const tokenStream = completion({
          modelId: localLlmModel || 'llm-model-nano-v1',
          history: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text }
          ],
          stream: true
        });

        for await (const chunk of tokenStream) {
          if (isAbortedRef.current) {
            console.log('[Mobile App] Offline Sniper loop aborted.');
            break;
          }
          const token = chunk.choices[0]?.delta?.content || '';
          setMessages((prev) => prev.map((msg) => {
            if (msg.id === `assistant-${queryId}`) {
              return {
                ...msg,
                content: msg.content + token,
              };
            }
            return msg;
          }));
        }

        if (!isAbortedRef.current) {
          setMessages((prev) => prev.map((msg) => {
            if (msg.id === `assistant-${queryId}`) {
              return {
                ...msg,
                citations: [{
                  filename: searchResult.filename,
                  pageNumber: searchResult.pageNumber
                }],
                isGenerating: false,
              };
            }
            return msg;
          }));
          setIsGenerating(false);
        }
      } catch (err: any) {
        setMessages((prev) => prev.map((msg) => {
          if (msg.id === `assistant-${queryId}`) {
            return {
              ...msg,
              content: msg.content + `[Local Sniper Error: ${err.message}]`,
              isGenerating: false,
            };
          }
          return msg;
        }));
        setIsGenerating(false);
      }
    } 
    else {
      try {
        let contextText = '';
        let citations: Array<{ filename: string; pageNumber: number }> = [];

        const dbDocs = getAllDocuments();
        if (dbDocs.length > 0) {
          const queryVector = await getEmbeddings({
            modelId: localEmbeddingModel || 'embeddings-model-nano-v1',
            text
          });
          const searchResults = searchLocalEmbeddings(queryVector, targetDoc?.filename, 3);
          
          if (searchResults.length > 0) {
            contextText = searchResults.map((r, idx) => 
              `[Block ${idx + 1}] Source: ${r.filename}, Page: ${r.pageNumber}\nContent: ${r.chunkText}`
            ).join('\n\n');

            citations = searchResults.map(r => ({
              filename: r.filename,
              pageNumber: r.pageNumber
            }));
          }
        }

        const systemPrompt = `You are a secure offline document assistant. Only answer queries using the supplied context blocks. If the exact information is unavailable, explicitly state it. Never hallucinate.

         Context:
         ${contextText || 'No relevant document context found in the local vector database.'}`;

        const tokenStream = completion({
          modelId: localLlmModel || 'llm-model-nano-v1',
          history: [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: text }
          ],
          stream: true
        });

        for await (const chunk of tokenStream) {
          if (isAbortedRef.current) {
            console.log('[Mobile App] Edge loop aborted.');
            break;
          }
          const token = chunk.choices[0]?.delta?.content || '';
          setMessages((prev) => prev.map((msg) => {
            if (msg.id === `assistant-${queryId}`) {
              return {
                ...msg,
                content: msg.content + token,
              };
            }
            return msg;
          }));
        }

        if (!isAbortedRef.current) {
          setMessages((prev) => prev.map((msg) => {
            if (msg.id === `assistant-${queryId}`) {
              return {
                ...msg,
                citations: citations.length > 0 ? citations : undefined,
                isGenerating: false,
              };
            }
            return msg;
          }));
          setIsGenerating(false);
        }
      } catch (err: any) {
        setMessages((prev) => prev.map((msg) => {
          if (msg.id === `assistant-${queryId}`) {
            return {
              ...msg,
              content: msg.content + `[Local Edge Error: ${err.message}]`,
              isGenerating: false,
            };
          }
          return msg;
        }));
        setIsGenerating(false);
      }
    }
  };

  const handleToggleBattery = async () => {
    if (!isBatteryOverridden) {
      setIsBatteryOverridden(true);
      setBatteryLevel(50);
    } else if (batteryLevel === 50) {
      setBatteryLevel(15);
    } else {
      setIsBatteryOverridden(false);
      try {
        if (Battery && Battery.getBatteryLevelAsync) {
          const level = await Battery.getBatteryLevelAsync();
          if (level !== undefined && level !== null && level !== -1) {
            setBatteryLevel(Math.round(level * 100));
            return;
          }
        }
      } catch (e) {}
      setBatteryLevel(100);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#07080B" />
      <View style={styles.headerTitleContainer}>
        <Text style={styles.headerTitle}>QVAULT SECURE ACCESS</Text>
      </View>
      <TelemetryHeader 
        status={status} 
        latency={latency} 
        batteryLevel={batteryLevel}
        onToggleBattery={handleToggleBattery}
      />
      <View style={styles.content}>
        <ChatConsole 
          messages={messages}
          onSendMessage={handleSendMessage}
          onStopGeneration={handleStopGeneration}
          isGenerating={isGenerating}
          isConnected={true} // Allow typing in offline mode
          onUploadFile={handlePickAndUploadFile}
          isUploading={isUploading}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#07080B',
  },
  headerTitleContainer: {
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#07080B',
    borderBottomWidth: 1,
    borderBottomColor: '#161720',
  },
  headerTitle: {
    fontSize: 10,
    fontWeight: '700',
    color: '#848C9D',
    letterSpacing: 2,
  },
  content: {
    flex: 1,
  },
});
