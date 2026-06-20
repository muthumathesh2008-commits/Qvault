import * as path from 'path';
import { loadModel } from '@qvac/sdk';
import { startWatcher } from './watcher';
import { startP2PServer } from './server';

const CHANNEL_ID = 'sov-vault-channel-2026';
const WATCH_DIR = path.join(process.cwd(), 'documents');

async function main() {
  console.log('====================================================');
  console.log('      QVault AI (SovereignVault) Desktop Node       ');
  console.log('====================================================');

  try {
    // 1. Initialize local AI models via QVAC SDK
    const embeddingModelId = await loadModel({ modelType: 'embeddings' });
    const llmModelId = await loadModel({ modelType: 'llm' });

    // 2. Start Document Ingest Pipeline (Watcher)
    console.log(`[Main] Watcher Target Directory: ${WATCH_DIR}`);
    startWatcher(WATCH_DIR, embeddingModelId);

    // 3. Start P2P Query Pipeline (Server)
    console.log(`[Main] P2P Channel: ${CHANNEL_ID}`);
    startP2PServer(CHANNEL_ID, embeddingModelId, llmModelId);

    console.log('[Main] Desktop Daemon fully operational.');
    console.log('[Main] Drop PDF or TXT documents into the "./documents" directory to index.');

  } catch (err: any) {
    console.error('[Main] Fatal Error during Desktop Node initialization:', err.message);
    process.exit(1);
  }
}

main();
