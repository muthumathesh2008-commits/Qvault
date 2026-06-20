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
