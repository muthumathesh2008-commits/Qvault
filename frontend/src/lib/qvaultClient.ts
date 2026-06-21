/**
 * QVault P2P Client
 *
 * Connects the web frontend to the local desktop daemon via WebSocket
 * on the QVAC P2P channel protocol (same as the mobile client).
 *
 * Channel: sov-vault-channel-2026
 * Port:    22966  (derived from channel hash, range 10000-30000)
 */

export const CHANNEL_ID = 'sov-vault-channel-2026';
export const P2P_PORT = 22966;
export const P2P_HOST = 'localhost';
export const WS_URL = `ws://${P2P_HOST}:${P2P_PORT}`;

// ─── Packet Types (mirrors shared/types.ts) ────────────────────────────────

export interface QueryPacket {
  type: 'query';
  queryId: string;
  text: string;
}

export interface AbortPacket {
  type: 'abort';
  queryId: string;
}

export interface UploadPacket {
  type: 'upload';
  filename: string;
  data: string; // base64
}

export interface TelemetryPacket {
  type: 'telemetry';
  pingId: string;
  timestamp: number;
}

export interface StreamTokenPacket {
  type: 'token';
  queryId: string;
  token: string;
  status: 'generating' | 'done';
}

export interface CitationPacket {
  type: 'citation';
  queryId: string;
  citations: Array<{ filename: string; pageNumber: number }>;
}

export type InboundPacket = StreamTokenPacket | CitationPacket | TelemetryPacket;

// ─── Client State ──────────────────────────────────────────────────────────

type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'error';

type MessageHandler = (pkt: InboundPacket) => void;
type StateHandler = (state: ConnectionState) => void;

class QVaultP2PClient {
  private ws: WebSocket | null = null;
  private state: ConnectionState = 'disconnected';
  private messageHandlers: Set<MessageHandler> = new Set();
  private stateHandlers: Set<StateHandler> = new Set();
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  getState(): ConnectionState {
    return this.state;
  }

  isConnected(): boolean {
    return this.state === 'connected' && this.ws?.readyState === WebSocket.OPEN;
  }

  onMessage(handler: MessageHandler): () => void {
    this.messageHandlers.add(handler);
    return () => this.messageHandlers.delete(handler);
  }

  onStateChange(handler: StateHandler): () => void {
    this.stateHandlers.add(handler);
    return () => this.stateHandlers.delete(handler);
  }

  private emit(pkt: InboundPacket) {
    this.messageHandlers.forEach(h => h(pkt));
  }

  private setState(s: ConnectionState) {
    this.state = s;
    this.stateHandlers.forEach(h => h(s));
  }

  connect(): Promise<void> {
    if (this.state === 'connected' || this.state === 'connecting') {
      return Promise.resolve();
    }

    return new Promise((resolve, reject) => {
      this.setState('connecting');
      console.log(`[QVault Web] Connecting to desktop daemon at ${WS_URL}...`);

      try {
        this.ws = new WebSocket(WS_URL);
      } catch (e) {
        this.setState('error');
        reject(new Error('Failed to create WebSocket'));
        return;
      }

      const timeout = setTimeout(() => {
        if (this.state !== 'connected') {
          this.ws?.close();
          this.setState('error');
          reject(new Error('Connection timeout — desktop daemon may not be running'));
        }
      }, 6000);

      this.ws.onopen = () => {
        clearTimeout(timeout);
        console.log('[QVault Web] Connected to desktop daemon ✓');
        this.setState('connected');
        resolve();
      };

      this.ws.onmessage = (event) => {
        try {
          const pkt: InboundPacket = JSON.parse(event.data);
          this.emit(pkt);
        } catch {
          console.warn('[QVault Web] Received non-JSON message:', event.data);
        }
      };

      this.ws.onerror = () => {
        clearTimeout(timeout);
        this.setState('error');
        reject(new Error(`Cannot reach desktop daemon at ${WS_URL}. Make sure it is running.`));
      };

      this.ws.onclose = () => {
        if (this.state === 'connected') {
          console.log('[QVault Web] Desktop daemon connection closed.');
          this.setState('disconnected');
        }
      };
    });
  }

  disconnect() {
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.ws?.close();
    this.ws = null;
    this.setState('disconnected');
  }

  send(packet: QueryPacket | AbortPacket | UploadPacket | TelemetryPacket): boolean {
    if (!this.isConnected()) return false;
    this.ws!.send(JSON.stringify(packet));
    return true;
  }

  /** Send a query and stream tokens back via a callback */
  query(opts: {
    text: string;
    onToken: (token: string) => void;
    onDone: () => void;
    onCitations?: (citations: CitationPacket['citations']) => void;
    onError?: (err: string) => void;
  }): () => void {
    const queryId = `web-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const unsubscribe = this.onMessage((pkt) => {
      if (pkt.type === 'token' && pkt.queryId === queryId) {
        if (pkt.status === 'done') {
          opts.onDone();
          unsubscribe();
        } else {
          opts.onToken(pkt.token);
        }
      } else if (pkt.type === 'citation' && pkt.queryId === queryId) {
        opts.onCitations?.(pkt.citations);
      }
    });

    const sent = this.send({ type: 'query', queryId, text: opts.text });
    if (!sent) {
      opts.onError?.('Not connected to desktop daemon');
      unsubscribe();
    }

    // Return abort function
    return () => {
      this.send({ type: 'abort', queryId });
      unsubscribe();
    };
  }

  /** Upload a File to the desktop vault via P2P */
  async uploadFile(file: File): Promise<boolean> {
    if (!this.isConnected()) return false;
    return new Promise((resolve) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        const base64 = (e.target?.result as string).split(',')[1] ?? '';
        const sent = this.send({ type: 'upload', filename: file.name, data: base64 });
        resolve(sent);
      };
      reader.onerror = () => resolve(false);
      reader.readAsDataURL(file);
    });
  }
}

// Singleton client instance shared across the app
export const qvaultClient = new QVaultP2PClient();
