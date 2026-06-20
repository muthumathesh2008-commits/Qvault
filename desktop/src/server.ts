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

  const listener = createP2PListener({ channelId });

  listener.on('connection', (peer: P2PPeer) => {
    console.log(`[P2P Server] Mobile client peer connected.`);

    peer.on('message', async (dataStr: string) => {
      try {
        const packet: P2PPacket = JSON.parse(dataStr);
        console.log(`[P2P Server] Received packet type: ${packet.type}`);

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

          // 1. Retrieve top 3 chunks from similarity search
          const matchingChunks = await ragSearch({
            modelId: embeddingModelId,
            query: queryText,
            limit: 3
          });

          console.log(`[P2P Server] Found ${matchingChunks.length} matching contexts.`);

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

            // Stream completion done signal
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

          } catch (err: any) {
            console.error(`[P2P Server] Error generating LLM completion:`, err.message);
            // Send error message as a token
            const errPacket: StreamTokenPacket = {
              type: 'token',
              queryId,
              token: `\n\n[Error: Local LLM failed to generate response: ${err.message}]`,
              status: 'done'
            };
            peer.send(JSON.stringify(errPacket));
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
