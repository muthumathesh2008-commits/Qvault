import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, View, SafeAreaView, StatusBar, Text } from 'react-native';
import { connectToP2PPeer } from '@qvac/sdk/src/client';
import { P2PPacket, TelemetryPacket, UploadPacket } from 'shared/types';
import { TelemetryHeader, ConnectionStatus } from './src/components/TelemetryHeader';
import { ChatConsole, ChatMessage } from './src/components/ChatConsole';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system';

const CHANNEL_ID = 'sov-vault-channel-2026';
// REPLACE THIS with your laptop's local Wi-Fi IP address (e.g. '192.168.1.15') 
// so your physical mobile phone can connect to your laptop.
const LAPTOP_IP = '172.16.13.124';

export default function App() {
  const [status, setStatus] = useState<ConnectionStatus>('Connecting');
  const [latency, setLatency] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [isUploading, setIsUploading] = useState(false);

  const peerRef = useRef<any>(null);
  const reconnectTimerRef = useRef<NodeJS.Timeout | null>(null);
  const telemetryTimerRef = useRef<NodeJS.Timeout | null>(null);
  const activePingsRef = useRef<Map<string, number>>(new Map());

  const handlePickAndUploadFile = async () => {
    if (!peerRef.current || status !== 'Connected' || isUploading) return;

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
      const fileUri = selectedFile.uri;

      console.log(`[Mobile App] Selected file: ${filename}. Reading file contents...`);

      // Add a status notice to the chat
      const uploadQueryId = Math.random().toString(36).substring(7);
      const systemNoticeUser: ChatMessage = {
        id: `user-upload-${uploadQueryId}`,
        role: 'user',
        content: `Uploading document: ${filename}`,
      };

      const systemNoticeAssistantPlaceholder: ChatMessage = {
        id: `assistant-upload-${uploadQueryId}`,
        role: 'assistant',
        content: `[Uploading "${filename}" to secure desktop node...]`,
        isGenerating: true,
      };

      setMessages((prev) => [...prev, systemNoticeUser, systemNoticeAssistantPlaceholder]);

      // Read file content as base64
      const fileData = await FileSystem.readAsStringAsync(fileUri, {
        encoding: FileSystem.EncodingType.Base64,
      });

      if (!peerRef.current) {
        throw new Error('Connection lost while selecting document.');
      }

      console.log(`[Mobile App] File size read successfully. Uploading over secure P2P tunnel...`);

      // Send the packet
      const packet: UploadPacket = {
        type: 'upload',
        filename,
        data: fileData,
      };

      peerRef.current.send(JSON.stringify(packet));
      console.log(`[Mobile App] File upload packet dispatched successfully.`);

      // Update message bubbles
      setMessages((prev) => {
        return prev.map((msg) => {
          if (msg.id === `assistant-upload-${uploadQueryId}`) {
            return {
              ...msg,
              content: `🛡️ **Upload Complete**: Secure document "${filename}" has been transmitted to your desktop. The background indexing watcher will now process and index it.`,
              isGenerating: false,
            };
          }
          return msg;
        });
      });
    } catch (err: any) {
      console.error('[Mobile App] File picker or upload failed:', err.message);
      // Update with error
      setMessages((prev) => {
        return prev.map((msg) => {
          if (msg.role === 'assistant' && msg.isGenerating && msg.content.includes('Uploading')) {
            return {
              ...msg,
              content: `❌ **Upload Failed**: ${err.message}`,
              isGenerating: false,
            };
          }
          return msg;
        });
      });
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
          console.error('[Mobile App] Error processing packet:', err.message);
        }
      });

      // Handle disconnect / errors
      peer.on('close', () => {
        console.log('[Mobile App] Peer connection closed.');
        handleDisconnect();
      });

      peer.on('error', (errStr: string) => {
        console.error('[Mobile App] Peer socket error:', errStr);
        handleDisconnect();
      });

    } catch (err: any) {
      console.warn('[Mobile App] Connection failed:', err.message);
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
          console.warn('[Mobile App] Telemetry send failed.');
        }
      }, 3000);
    }

    return () => {
      if (telemetryTimerRef.current) {
        clearInterval(telemetryTimerRef.current);
      }
    };
  }, [status]);

  // Initial connection trigger
  useEffect(() => {
    establishConnection();
    return () => {
      if (reconnectTimerRef.current) clearInterval(reconnectTimerRef.current);
      if (telemetryTimerRef.current) clearInterval(telemetryTimerRef.current);
    };
  }, []);

  const handleSendMessage = (text: string) => {
    if (!peerRef.current || status !== 'Connected') return;

    const queryId = Math.random().toString(36).substring(7);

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

    // Transmit query string over the P2P secure tunnel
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
      console.error('[Mobile App] Query dispatch failed:', err.message);
      
      // Update assistant bubble with error
      setMessages((prev) => {
        return prev.map((msg) => {
          if (msg.id === `assistant-${queryId}`) {
            return {
              ...msg,
              content: '[Transmission Error: Failed to dispatch query over P2P network.]',
              isGenerating: false,
            };
          }
          return msg;
        });
      });
      setIsGenerating(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar barStyle="light-content" backgroundColor="#07080B" />
      <View style={styles.headerTitleContainer}>
        <Text style={styles.headerTitle}>QVAULT SECURE ACCESS</Text>
      </View>
      <TelemetryHeader status={status} latency={latency} />
      <View style={styles.content}>
        <ChatConsole 
          messages={messages}
          onSendMessage={handleSendMessage}
          isGenerating={isGenerating}
          isConnected={status === 'Connected'}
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
