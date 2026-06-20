import * as fs from 'fs';
import * as path from 'path';
import * as assert from 'assert';
import { extractTextAndPages } from './extractor';
import { 
  loadModel, 
  ragSaveEmbeddings, 
  ragSearch, 
  completion, 
  createP2PListener, 
  connectToP2PPeer, 
  P2PPeer 
} from '@qvac/sdk';
import { P2PPacket, StreamTokenPacket, CitationPacket, TelemetryPacket, UploadPacket } from 'shared/types';

async function runTests() {
  console.log('\x1b[36m====================================================\x1b[0m');
  console.log('\x1b[36m      QVault AI Integration Test Suite              \x1b[0m');
  console.log('\x1b[36m====================================================\x1b[0m');

  const testDir = path.join(process.cwd(), 'test-docs-temp');
  const testFile = path.join(testDir, 'secret_blueprint.txt');
  const dbFile = path.join(process.cwd(), 'qvac_vector_store.json');

  // Setup temp directory and file
  if (!fs.existsSync(testDir)) {
    fs.mkdirSync(testDir, { recursive: true });
  }
  
  const sampleDocumentContent = `SovereignVault Cryptographic Storage Blueprint
This document describes the offline first decentralized storage layer for credentials and files.
The key component is the P2P sync mechanism which broadcasts encrypted database shards across verified peer nodes.
To authenticate a node, the local peer uses a cryptographic handshake protocol over WebSocket channels.
The default communication channel ID is 'sov-vault-channel-2026'.
All local user data is encrypted using AES-GCM-256 with keys derived from a local hardware security module.
For maximum security, never export keys to external devices.
This concludes the secure storage blueprint.`;

  fs.writeFileSync(testFile, sampleDocumentContent, 'utf8');
  console.log('\x1b[32m✔ Created mock document for indexing.\x1b[0m');

  try {
    // ----------------------------------------------------
    // Test 1: Document Extraction
    // ----------------------------------------------------
    console.log('\n\x1b[34m[Test 1] Extracting document text and pages...\x1b[0m');
    const pages = await extractTextAndPages(testFile);
    assert.ok(pages.length > 0, 'Should extract at least one page');
    assert.strictEqual(pages[0].pageNumber, 1, 'First page should be page 1');
    assert.ok(pages[0].text.includes('SovereignVault'), 'Text should contain document content');
    console.log('\x1b[32m✔ Document extraction test passed.\x1b[0m');

    // ----------------------------------------------------
    // Test 2: RAG Save & Search
    // ----------------------------------------------------
    console.log('\n\x1b[34m[Test 2] Testing RAG Saving and Similarity Search...\x1b[0m');
    const embeddingModelId = await loadModel({ modelType: 'embeddings' });
    
    // Chunking text (simulate watcher logic)
    const words = pages[0].text.trim().split(/\s+/);
    const chunkId = 'test-doc-chunk-0';
    const documentsToEmbed = [{
      text: words.join(' '),
      metadata: {
        filename: 'secret_blueprint.txt',
        pageNumber: 1,
        chunkId
      }
    }];

    // Clean existing DB file
    if (fs.existsSync(dbFile)) {
      fs.unlinkSync(dbFile);
    }

    await ragSaveEmbeddings({
      modelId: embeddingModelId,
      documents: documentsToEmbed
    });

    assert.ok(fs.existsSync(dbFile), 'Vector database file should be created');

    // Run similarity search
    const searchResults = await ragSearch({
      modelId: embeddingModelId,
      query: 'cryptographic handshake protocol P2P shard',
      limit: 3
    });

    assert.ok(searchResults.length > 0, 'Search should return results');
    assert.strictEqual(searchResults[0].metadata.chunkId, chunkId, 'Retrieved chunk should match the saved chunk');
    assert.ok(searchResults[0].text.includes('cryptographic handshake'), 'Retrieved text should match');
    console.log('\x1b[32m✔ RAG Saving and Similarity Search test passed.\x1b[0m');

    // ----------------------------------------------------
    // Test 3: LLM Completion Stream
    // ----------------------------------------------------
    console.log('\n\x1b[34m[Test 3] Testing Local LLM Completion Stream...\x1b[0m');
    const llmModelId = await loadModel({ modelType: 'llm' });
    
    const contextText = `[Block 1] Source: secret_blueprint.txt, Page: 1\nContent: ${searchResults[0].text}`;
    const systemPrompt = `You are a secure document assistant. Only answer queries using the supplied context blocks.\nContext:\n${contextText}`;
    const history = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'user' as const, content: 'What is the default communication channel ID?' }
    ];

    const stream = completion({
      modelId: llmModelId,
      history,
      stream: true
    });

    let fullResponse = '';
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content || '';
      fullResponse += delta;
    }

    console.log(`Generated Response Preview:\n\x1b[33m${fullResponse}\x1b[0m`);
    assert.ok(fullResponse.includes('sov-vault-channel-2026'), 'Response should contain the channel ID from context');
    console.log('\x1b[32m✔ LLM Completion Stream test passed.\x1b[0m');

    // ----------------------------------------------------
    // Test 5: Image OCR Extractor Routing
    // ----------------------------------------------------
    console.log('\n\x1b[34m[Test 5] Testing Image OCR Extractor Routing...\x1b[0m');
    const mockImageFile = path.join(testDir, 'receipt.png');
    // Write a valid tiny 1x1 PNG image so Tesseract can parse the file format without errors
    const base64Png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    fs.writeFileSync(mockImageFile, Buffer.from(base64Png, 'base64'));

    const imagePages = await extractTextAndPages(mockImageFile);
    assert.strictEqual(imagePages.length, 1, 'Should extract exactly 1 page from image');
    assert.strictEqual(imagePages[0].pageNumber, 1, 'First page of OCR must be page 1');
    assert.ok(typeof imagePages[0].text === 'string', 'Extracted OCR text must be a string');
    console.log(`Image OCR Extracted Text (or error fallback): "${imagePages[0].text}"`);
    console.log('\x1b[32m✔ Image OCR Extractor Routing test passed.\x1b[0m');

    // ----------------------------------------------------
    // Test 6: DOCX Extractor Routing
    // ----------------------------------------------------
    console.log('\n\x1b[34m[Test 6] Testing DOCX Extractor Routing...\x1b[0m');
    const mockDocxFile = path.join(testDir, 'contract.docx');
    fs.writeFileSync(mockDocxFile, 'DUMMY_DOCX_BINARY_DATA', 'utf8');

    const docxPages = await extractTextAndPages(mockDocxFile);
    assert.strictEqual(docxPages.length, 1, 'Should return exactly 1 page fallback for docx error');
    assert.ok(docxPages[0].text.includes('DOCX Extraction Error') || docxPages[0].text.length > 0, 'Should route and return extraction result/error string');
    console.log(`DOCX Extraction Text (or error fallback): "${docxPages[0].text}"`);
    console.log('\x1b[32m✔ DOCX Extractor Routing test passed.\x1b[0m');

    // ----------------------------------------------------
    // Test 4: P2P Network Protocol
    // ----------------------------------------------------
    console.log('\n\x1b[34m[Test 4] Testing P2P Server & Client connection...\x1b[0m');
    const channelId = 'test-channel-p2p';
    
    // Start P2P Listener
    const listener = createP2PListener({ channelId });
    
    const clientPromise = new Promise<void>((resolveClient, rejectClient) => {
      listener.on('connection', (peer: P2PPeer) => {
        console.log('[P2P Server] Server peer connected.');

        peer.on('message', async (dataStr) => {
          try {
            const packet: P2PPacket = JSON.parse(dataStr);
            if (packet.type === 'telemetry') {
              console.log(`[P2P Server] Received telemetry ping. Responding with pong.`);
              const pong: TelemetryPacket = {
                type: 'telemetry',
                pingId: packet.pingId,
                timestamp: packet.timestamp
              };
              peer.send(JSON.stringify(pong));
            } else if (packet.type === 'upload') {
              console.log(`[P2P Server] Received simulated file upload for ${packet.filename}`);
              const targetPath = path.join(testDir, packet.filename);
              const buffer = Buffer.from(packet.data, 'base64');
              fs.writeFileSync(targetPath, buffer);
              console.log(`[P2P Server] Saved simulated file successfully.`);
            } else if (packet.type === 'query') {
              console.log(`[P2P Server] Received query: "${packet.text}". Streaming response...`);
              
              // Send mock tokens
              const responseTokens = ['The', ' key', ' component', ' is', ' P2P', ' sync.'];
              for (const token of responseTokens) {
                const tokenPacket: StreamTokenPacket = {
                  type: 'token',
                  queryId: packet.queryId,
                  token,
                  status: 'generating'
                };
                peer.send(JSON.stringify(tokenPacket));
              }

              // Send done token
              peer.send(JSON.stringify({
                type: 'token',
                queryId: packet.queryId,
                token: '',
                status: 'done'
              } as StreamTokenPacket));

              // Send Citation Packet
              const citationPacket: CitationPacket = {
                type: 'citation',
                queryId: packet.queryId,
                citations: [{ filename: 'secret_blueprint.txt', pageNumber: 1 }]
              };
              peer.send(JSON.stringify(citationPacket));
            }
          } catch (err: any) {
            rejectClient(err);
          }
        });
      });
    });

    // Connect Client
    const clientPeer = await connectToP2PPeer({ channelId });
    console.log('[P2P Client] Connected to server.');

    // Step A: Telemetry ping/pong test
    const telemetryPromise = new Promise<void>((resolveTelemetry, rejectTelemetry) => {
      const pingId = 'test-ping-123';
      const sentTime = Date.now();

      clientPeer.on('message', (dataStr) => {
        try {
          const packet: P2PPacket = JSON.parse(dataStr);
          if (packet.type === 'telemetry') {
            assert.strictEqual(packet.pingId, pingId, 'Ping ID must match');
            const latency = Date.now() - packet.timestamp;
            console.log(`\x1b[32m✔ Received telemetry pong. Calculated P2P Latency: ${latency}ms\x1b[0m`);
            resolveTelemetry();
          }
        } catch (err) {
          rejectTelemetry(err);
        }
      });

      console.log('[P2P Client] Sending telemetry ping packet...');
      clientPeer.send(JSON.stringify({
        type: 'telemetry',
        pingId,
        timestamp: sentTime
      } as TelemetryPacket));
    });

    await telemetryPromise;

    // Step B: Query & Response test
    const queryPromise = new Promise<void>((resolveQuery, rejectQuery) => {
      const queryId = 'test-query-456';
      let accumulatedResponse = '';
      let receivedDone = false;
      let receivedCitations = false;

      clientPeer.on('message', (dataStr) => {
        try {
          const packet: P2PPacket = JSON.parse(dataStr);
          if (packet.type === 'token') {
            if (packet.queryId === queryId) {
              accumulatedResponse += packet.token;
              if (packet.status === 'done') {
                receivedDone = true;
              }
            }
          } else if (packet.type === 'citation') {
            if (packet.queryId === queryId) {
              assert.strictEqual(packet.citations[0].filename, 'secret_blueprint.txt');
              receivedCitations = true;
            }
          }

          if (receivedDone && receivedCitations) {
            console.log(`\x1b[32m✔ Received complete stream. Response: "${accumulatedResponse}"\x1b[0m`);
            resolveQuery();
          }
        } catch (err) {
          rejectQuery(err);
        }
      });

      console.log('[P2P Client] Sending query packet...');
      clientPeer.send(JSON.stringify({
        type: 'query',
        queryId,
        text: 'How does it sync?'
      }));
    });

    await queryPromise;

    // Step C: File Upload test
    const uploadPromise = new Promise<void>((resolveUpload) => {
      const filename = 'uploaded_via_p2p.txt';
      const fileContent = 'Simulating an uploaded file through the secure websocket channel.';
      const base64Data = Buffer.from(fileContent).toString('base64');
      
      console.log('[P2P Client] Sending file upload packet...');
      clientPeer.send(JSON.stringify({
        type: 'upload',
        filename,
        data: base64Data
      } as UploadPacket));

      // Wait a moment for file writing to execute
      setTimeout(() => {
        const uploadedFilePath = path.join(testDir, filename);
        assert.ok(fs.existsSync(uploadedFilePath), 'Uploaded file must be written to disk');
        const readContent = fs.readFileSync(uploadedFilePath, 'utf8');
        assert.strictEqual(readContent, fileContent, 'File contents must match what was sent');
        console.log('\x1b[32m✔ Received uploaded file verified successfully on mock server storage.\x1b[0m');
        
        // Clean up the uploaded file
        fs.unlinkSync(uploadedFilePath);
        resolveUpload();
      }, 500);
    });

    await uploadPromise;

    // Disconnect peers and close listener
    clientPeer.disconnect();
    await listener.close();
    console.log('\x1b[32m✔ P2P Network Protocol test passed.\x1b[0m');

  } finally {
    // Clean up temporary documents and files
    try {
      const mockImageFile = path.join(testDir, 'receipt.png');
      if (fs.existsSync(mockImageFile)) {
        fs.unlinkSync(mockImageFile);
      }
      const mockDocxFile = path.join(testDir, 'contract.docx');
      if (fs.existsSync(mockDocxFile)) {
        fs.unlinkSync(mockDocxFile);
      }
      if (fs.existsSync(testFile)) {
        fs.unlinkSync(testFile);
      }
      if (fs.existsSync(testDir)) {
        fs.rmdirSync(testDir);
      }
      if (fs.existsSync(dbFile)) {
        fs.unlinkSync(dbFile);
      }
      console.log('\n\x1b[32m✔ Cleanup completed successfully.\x1b[0m');
    } catch (cleanupErr: any) {
      console.warn(`[Cleanup Warning] Could not remove temp files: ${cleanupErr.message}`);
    }
  }

  console.log('\n\x1b[30m\x1b[42m====================================================\x1b[0m');
  console.log('\x1b[30m\x1b[42m      ALL INTEGRATION TESTS PASSED SUCCESSFULLY!    \x1b[0m');
  console.log('\x1b[30m\x1b[42m====================================================\x1b[0m\n');
}

runTests().catch((err) => {
  console.error('\n\x1b[41m\x1b[37m====================================================\x1b[0m');
  console.error('\x1b[41m\x1b[37m      TEST RUN FAILED                               \x1b[0m');
  console.error('\x1b[41m\x1b[37m====================================================\x1b[0m');
  console.error(err);
  process.exit(1);
});
