import * as fs from 'fs';
import * as path from 'path';
import { createP2PListener, ragSearch, completion, P2PPeer } from '@qvac/sdk';
import { P2PPacket, StreamTokenPacket, CitationPacket, TelemetryPacket } from 'shared/types';

export function startP2PServer(channelId: string, embeddingModelId: string, llmModelId: string) {
  console.log(`[P2P Server] Starting listener on channel "${channelId}"...`);

  const watchDir = path.join(process.cwd(), 'documents');
  if (!fs.existsSync(watchDir)) {
    fs.mkdirSync(watchDir, { recursive: true });
  }

  const activeQueries = new Set<string>();
  const listener = createP2PListener({ channelId });

  listener.on('connection', (peer: P2PPeer) => {
    console.log(`[P2P Server] Mobile client peer connected.`);

    peer.on('message', async (dataStr: string) => {
      try {
        const packet: P2PPacket = JSON.parse(dataStr);
        console.log(`[P2P Server] Received packet type: ${packet.type}`);

        if (packet.type === 'abort') {
          const { queryId } = packet;
          console.log(`[P2P Server] Abort request received for query: ${queryId}`);
          activeQueries.delete(queryId);
          return;
        }

        if (packet.type === 'telemetry') {
          // Respond immediately with the same pingId to calculate latency
          const pong: TelemetryPacket = {
            type: 'telemetry',
            pingId: packet.pingId,
            timestamp: packet.timestamp
          };
          peer.send(JSON.stringify(pong));
          return;
        }

        if (packet.type === 'upload') {
          const { filename, data } = packet;
          console.log(`[P2P Server] Received file upload request for: ${filename}`);
          try {
            const targetPath = path.join(watchDir, filename);
            const buffer = Buffer.from(data, 'base64');
            fs.writeFileSync(targetPath, buffer);
            console.log(`[P2P Server] File saved successfully: ${targetPath}`);
          } catch (err: any) {
            console.error(`[P2P Server] Error writing uploaded file:`, err.message);
          }
          return;
        }

        if (packet.type === 'query') {
          const { queryId, text: queryText } = packet;
          console.log(`[P2P Server] Processing user query [${queryId}]: "${queryText}"`);
          activeQueries.add(queryId);

          // Intercept greetings, status, identity, and capabilities
          const lowerText = queryText.toLowerCase().trim();
          const isGreeting = lowerText === 'hi' || lowerText === 'hello' || lowerText.startsWith('hey') || lowerText === 'greetings' || lowerText === 'yo';
          const isStatus = lowerText.includes('how are you') || lowerText.includes('how is it going') || lowerText.includes('are you okay') || lowerText.includes('are you ok');
          const isIdentity = lowerText.includes('who are you') || lowerText.includes('your name') || lowerText.includes('what are you');
          const isHelp = lowerText === 'help' || lowerText === 'commands';

          if (isGreeting || isStatus || isIdentity || isHelp) {
            let responseText = '';
            if (isGreeting) {
              responseText = `### Hello from Desktop! 👋\nI am the **QVault AI Master Vault** agent, running on your desktop node using the deep 8B model.\n\nHow can I help you today?`;
            } else if (isStatus) {
              responseText = `### All systems operational! ⚡\nI am running smoothly on your desktop node. Connectivity, P2P network bridge, and background watcher indexing tasks are active and healthy.`;
            } else if (isIdentity) {
              responseText = `### QVault AI Master Agent 🛡️\nI am the secure desktop node agent running the 8B parameter model. I handle large-scale indexing, complex format parsing, OCR fallbacks, and multi-document hybrid RAG searches.`;
            } else if (isHelp) {
              responseText = `### Help & Commands 🛡️\n- Ask questions about your secure vault documents.\n- Upload documents from mobile or drop them into the desktop \`documents\` folder.\n- Say \`list documents\` on mobile to view active files.`;
            }

            const tokens = responseText.split(/(\s+)/);
            for (const token of tokens) {
              if (!activeQueries.has(queryId)) break;
              const tokenPacket: StreamTokenPacket = {
                type: 'token',
                queryId,
                token,
                status: 'generating'
              };
              peer.send(JSON.stringify(tokenPacket));
              await new Promise(r => setTimeout(r, 20));
            }
            if (activeQueries.has(queryId)) {
              peer.send(JSON.stringify({
                type: 'token',
                queryId,
                token: '',
                status: 'done'
              }));
              console.log(`[P2P Server] Intercepted query [${queryId}] with greeting/status response.`);
            }
            activeQueries.delete(queryId);
            return;
          }

          try {
            // 1. Retrieve top 3 chunks from similarity search
            const matchingChunks = await ragSearch({
              modelId: embeddingModelId,
              query: queryText,
              limit: 3
            });

            console.log(`[P2P Server] Found ${matchingChunks.length} matching contexts.`);

            // Check if query was aborted during search
            if (!activeQueries.has(queryId)) {
              console.log(`[P2P Server] Query ${queryId} was aborted before completion started.`);
              return;
            }

            // 2. Format Context Blocks & System Prompt
            const contextText = matchingChunks.map((chunk, index) => {
              return `[Block ${index + 1}] Source: ${chunk.metadata.filename}, Page: ${chunk.metadata.pageNumber}\nContent: ${chunk.text}`;
            }).join('\n\n');

            const systemPrompt = `You are a secure document assistant. Only answer queries using the supplied context blocks. If the exact information is unavailable, explicitly state it. Never hallucinate.

Context:
${contextText || 'No relevant document context found in the local vector database.'}`;

            const history = [
              { role: 'system' as const, content: systemPrompt },
              { role: 'user' as const, content: queryText }
            ];

            // 3. Generate response tokens using QVAC SDK and stream back
            console.log(`[P2P Server] Executing completion stream for ${queryId}...`);
            try {
              const tokenStream = completion({
                modelId: llmModelId,
                history,
                stream: true
              });

              for await (const chunk of tokenStream) {
                if (!activeQueries.has(queryId)) {
                  console.log(`[P2P Server] Aborting completion stream for ${queryId} (cancelled by user).`);
                  break;
                }
                const token = chunk.choices[0]?.delta?.content || '';
                if (token) {
                  const tokenPacket: StreamTokenPacket = {
                    type: 'token',
                    queryId,
                    token,
                    status: 'generating'
                  };
                  peer.send(JSON.stringify(tokenPacket));
                }
              }

              // Stream completion done signal if not aborted
              if (activeQueries.has(queryId)) {
                const donePacket: StreamTokenPacket = {
                  type: 'token',
                  queryId,
                  token: '',
                  status: 'done'
                };
                peer.send(JSON.stringify(donePacket));
                console.log(`[P2P Server] Stream completed for ${queryId}.`);

                // 4. Send Citation Packet containing sources used
                const citations = matchingChunks.map((chunk) => ({
                  filename: chunk.metadata.filename,
                  pageNumber: chunk.metadata.pageNumber
                }));

                // Deduplicate citations by filename + pageNumber
                const uniqueCitations = citations.filter((item, index, self) =>
                  self.findIndex(t => t.filename === item.filename && t.pageNumber === item.pageNumber) === index
                );

                const citationPacket: CitationPacket = {
                  type: 'citation',
                  queryId,
                  citations: uniqueCitations
                };
                
                peer.send(JSON.stringify(citationPacket));
                console.log(`[P2P Server] Sent citations block for ${queryId}.`);
              }

            } catch (err: any) {
              console.error(`[P2P Server] Error generating LLM completion:`, err.message);
              // Send error message as a token if not aborted
              if (activeQueries.has(queryId)) {
                const errPacket: StreamTokenPacket = {
                  type: 'token',
                  queryId,
                  token: `\n\n[Error: Local LLM failed to generate response: ${err.message}]`,
                  status: 'done'
                };
                peer.send(JSON.stringify(errPacket));
              }
            }
          } finally {
            activeQueries.delete(queryId);
          }
        }
      } catch (err: any) {
        console.error('[P2P Server] Failed to parse peer packet:', err.message);
      }
    });

    peer.on('close', () => {
      console.log(`[P2P Server] Mobile client disconnected.`);
    });
  });

  return listener;
}
